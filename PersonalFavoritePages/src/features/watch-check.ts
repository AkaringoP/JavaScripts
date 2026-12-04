// Feature C, C.3: asking Danbooru whether watched pages have new items.
// Only while the list page or the panel is open, at most the first
// WATCH_LIMIT watched pages in the custom order. Each page is asked about
// at most once every WATCH_CHECK_INTERVAL_MS per browser and the requests
// go one at a time, WATCH_REQUEST_GAP_MS apart across the browser's tabs:
// each page is claimed in a transaction just before it is asked about
// (claimWatchCheck), so two tabs never ask about the same page, and a
// round cut short by leaving the page goes on where it stopped the next
// time. The request is the page's JSON with `limit=1&only=id`
// (watchCheckUrl; C.0), and a post search's newest 20 with whether each
// is deleted or banned, the newest its gallery shows taken (isShownPost,
// final review R27). A tag's wiki page or an artist page is checked
// through the posts with its tag (decision 5); an artist's name comes
// from the tag memo cache or one lookup, and an artist that cannot be
// named is passed over until its next turn. A failed check keeps what
// was stored. C.4: opening a watched page reads it (readOnVisit).
// Saved forum topics (decision 3) need no watch: each round first asks,
// at most once a check interval, which of them the account has not read,
// and opening a topic clears its NEW.
import {
  LOG_PREFIX,
  QUERY_LIMIT,
  WATCH_REQUEST_GAP_MS,
  WATCH_START_SAMPLE,
} from '../config';
import {splitWatched} from '../model/order';
import {isWatchDue, type ListRead} from '../model/page-state';
import {isWatched} from '../model/record';
import {targetOf} from '../model/target';
import {classify, queryLength, type SanitizedUrl} from '../model/url';
import type {User, UserId} from '../model/user';
import {
  artistIdOf,
  canHoldWatch,
  checkSample,
  isShownPost,
  searchedTag,
  unreadTopicsPath,
  watchCheckUrl,
  watchedSearchUrl,
} from '../model/watch';
import {notifyPagesChanged} from '../registry';
import {
  claimTopicCheck,
  claimWatchCheck,
  listPageStates,
  markTopicRead,
  recordUnreadTopics,
  recordWatchCheck,
  recordWatchVisit,
  type Located,
} from '../storage/page-state';
import {
  getPageByUrl,
  listPagesAt,
  listPages,
  watchPage,
  type WatchOutcome,
} from '../storage/pages';
import {readTagCache, writeTagCache} from '../storage/tag-cache';
import {batches, getRows} from './danbooru-api';
import {fetchArtistNames} from './tag-memo/lookup';

/** A watched page, and the request that asks about it. */
interface Watched {
  id: string;
  url: string;
  /**
   * The search or list it is checked through, and the request. Null for
   * an artist page whose artist is not named this time.
   */
  check: {search: string; href: string} | null;
}

/** What turning a watch on did. */
export type StartOutcome =
  | WatchOutcome
  /** Danbooru's answer was not newest first. */
  | 'notInOrder'
  /** Danbooru gave no name for the artist. */
  | 'unnamed';

/** This tab's round of checks, while one runs. */
let running: Promise<void> | null = null;

const sleep = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Artists' names from the tag memo cache, or one lookup for those it
 * lacks (kept in the cache for next time).
 * @param userId
 * @param ids
 * @param now
 * @return The names by id, and whether Danbooru was asked.
 * @throws When Danbooru cannot be asked.
 */
async function artistNamesOf(
  userId: UserId,
  ids: readonly number[],
  now: number,
): Promise<{names: Map<number, string>; asked: boolean}> {
  const {artists, unnamedArtists} = await readTagCache(userId, now);
  const missing = ids.filter(id => !artists.has(id) && !unnamedArtists.has(id));
  if (!missing.length) return {names: artists, asked: false};
  const found = await fetchArtistNames(missing);
  const unnamed = missing.filter(id => !found.has(id));
  await writeTagCache(userId, {artists: found, unnamedArtists: unnamed}, now);
  return {names: new Map([...artists, ...found]), asked: true};
}

/** An item of an answer to a watch request. */
interface Item {
  id: number;
  /** A post's `is_deleted` and `is_banned` (false for a list's items). */
  deleted: boolean;
  banned: boolean;
}

/**
 * @param rows An answer to a watch request.
 * @return The items, in the answer's order.
 * @throws When an item has no id.
 */
function itemsOf(rows: readonly unknown[]): Item[] {
  return rows.map(row => {
    const fields = (row && typeof row === 'object' ? row : {}) as {
      id?: unknown;
      is_deleted?: unknown;
      is_banned?: unknown;
    };
    if (!Number.isSafeInteger(fields.id) || (fields.id as number) <= 0) {
      throw new Error('unexpected response');
    }
    return {
      id: fields.id as number,
      deleted: fields.is_deleted === true,
      banned: fields.is_banned === true,
    };
  });
}

/**
 * @param rows An answer to a watch request.
 * @return The items' ids, in the answer's order.
 * @throws When an item has no id.
 */
function idsOf(rows: readonly unknown[]): number[] {
  return itemsOf(rows).map(item => item.id);
}

/**
 * @param rows The answer to a check of a watched search or list.
 * @param search The search or list (watchedSearchUrl).
 * @param user
 * @return The newest item its page shows; 0 when none of those asked
 *     for is shown, as for an empty list.
 * @throws When an item has no id.
 */
function newestShown(
  rows: readonly unknown[],
  search: string,
  user: User,
): number {
  return itemsOf(rows).find(item => isShownPost(search, user, item))?.id ?? 0;
}

/**
 * The pages a round may ask about, with their requests. Only the artists
 * due for a check are named (one lookup at most), so an artist Danbooru
 * cannot name is asked about once a check interval, not on every round.
 * @param userId
 * @param gapMs Waited after a lookup, before the first check.
 * @param read The list as the caller read it just before, if it did.
 */
async function watchedPages(
  userId: UserId,
  gapMs: number,
  read?: ListRead,
): Promise<Watched[]> {
  const pages = read ? read.pages : await listPages(userId);
  const watched = splitWatched(pages).checked;
  let names = new Map<number, string>();
  const artists = watched.filter(page => artistIdOf(page.url) !== null);
  if (artists.length) {
    const now = Date.now();
    const states = read ? read.states : await listPageStates(userId);
    const due = artists
      .filter(page => isWatchDue(states.get(page.id)?.watch, now))
      .map(page => artistIdOf(page.url)!);
    if (due.length) {
      try {
        const answer = await artistNamesOf(userId, due, now);
        names = answer.names;
        if (answer.asked) await sleep(gapMs);
      } catch (err) {
        console.warn(LOG_PREFIX, 'artist names unavailable', err);
        await sleep(gapMs);
      }
    }
  }
  return watched.map(({id, url}) => {
    const artist = artistIdOf(url);
    const search = watchedSearchUrl(
      url,
      artist === null ? undefined : names.get(artist),
    );
    return {
      id,
      url,
      check: search
        ? {search, href: watchCheckUrl(search, checkSample(search))}
        : null,
    };
  });
}

/**
 * @param userId
 * @param topic Only this topic's pages, when given.
 * @return The account's saved forum topic pages (any page of a topic,
 *     not its JSON), with their topics.
 */
async function savedTopics(
  userId: UserId,
  topic?: number,
): Promise<Array<Located & {topic: number}>> {
  return (await listPagesAt(userId, '/forum_topics/')).flatMap(({id, url}) => {
    const target = targetOf(url);
    return target?.kind === 'forumTopic' &&
      (topic === undefined || target.key === topic)
      ? [{id, url, topic: target.key}]
      : [];
  });
}

/**
 * Asks which saved forum topics the account has not read, when it is
 * this browser's time to (claimTopicCheck): every topic, in as few
 * requests as the address limits allow, `gapMs` apart. Each answer is
 * stored as it comes; a failure stops the check and keeps the rest.
 * @param userId
 * @param gapMs
 */
async function checkTopics(userId: UserId, gapMs: number): Promise<void> {
  const topics = await savedTopics(userId);
  if (!topics.length) return;
  for (;;) {
    const claim = await claimTopicCheck(userId, Date.now(), gapMs);
    if (!claim) return;
    if (claim === true) break;
    await sleep(claim.waitMs);
  }
  const ids = [...new Set(topics.map(({topic}) => topic))];
  for (const batch of batches(
    ids,
    id => String(id).length + queryLength(','),
    QUERY_LIMIT,
  )) {
    try {
      const unread = new Set(idsOf(await getRows(unreadTopicsPath(batch))));
      const asked = new Set(batch);
      const pages = topics.filter(({topic}) => asked.has(topic));
      if (await recordUnreadTopics(userId, pages, unread)) {
        notifyPagesChanged();
      }
    } catch (err) {
      console.warn(LOG_PREFIX, 'forum topic check failed', err);
      return;
    } finally {
      await sleep(gapMs);
    }
  }
}

/**
 * One round: the forum topics, then the watched pages: claim, ask,
 * record, until no page is due; each page once at most.
 */
async function runChecks(
  user: User,
  gapMs: number,
  read?: ListRead,
): Promise<void> {
  await checkTopics(user.id, gapMs);
  const pages = await watchedPages(user.id, gapMs, read);
  if (!pages.length) return;
  const claimed = new Set<string>();
  for (;;) {
    const claim = await claimWatchCheck(
      user.id,
      pages,
      Date.now(),
      gapMs,
      claimed,
    );
    if (!claim) return;
    if ('waitMs' in claim) {
      await sleep(claim.waitMs);
      continue;
    }
    const {page} = claim;
    claimed.add(page.id);
    // An artist not named this time waits for its next turn.
    if (!page.check) continue;
    try {
      const {search, href} = page.check;
      const top = newestShown(await getRows(href), search, user);
      if (await recordWatchCheck(user.id, page, top)) notifyPagesChanged();
    } catch (err) {
      console.warn(LOG_PREFIX, 'watch check failed', err);
    }
  }
}

/**
 * Asks Danbooru about the saved forum topics and the watched pages that
 * are due, in the background; a second call while a round runs in this
 * tab joins it.
 * @param user
 * @param gapMs The least time between two requests.
 * @param read The list as the caller read it just before (the list page,
 *     the panel), so the round does not read it again.
 */
export function checkWatches(
  user: User,
  gapMs = WATCH_REQUEST_GAP_MS,
  read?: ListRead,
): Promise<void> {
  running ??= runChecks(user, gapMs, read)
    .catch(err => console.warn(LOG_PREFIX, 'watch checks unavailable', err))
    .finally(() => {
      running = null;
    });
  return running;
}

/**
 * Turns watching on for a saved page: asks for its newest
 * WATCH_START_SAMPLE items, to see Danbooru gives them newest first
 * (decision 2's second safeguard), and takes the newest as this device's
 * starting point (watchPage).
 * @param user
 * @param page The page, at its stored address.
 * @return 'watching', or why not.
 * @throws When Danbooru cannot be asked.
 */
export async function startWatching(
  user: User,
  page: {id: string; url: string},
): Promise<StartOutcome> {
  if (!canHoldWatch(page.url)) return 'unwatchable';
  const artist = artistIdOf(page.url);
  const name =
    artist === null
      ? undefined
      : (await artistNamesOf(user.id, [artist], Date.now())).names.get(artist);
  const search = watchedSearchUrl(page.url, name);
  if (!search) return 'unnamed';
  const ids = idsOf(await getRows(watchCheckUrl(search, WATCH_START_SAMPLE)));
  if (ids.some((id, i) => i > 0 && id >= ids[i - 1])) return 'notInOrder';
  return watchPage(user.id, page, ids[0] ?? 0);
}

/**
 * The account's watched wiki and artist pages that are watched through
 * the posts with `tag`. Artists are named from the tag memo cache only:
 * a page view asks Danbooru nothing about them.
 * @param userId
 * @param tag
 */
async function pagesWatchedAs(userId: UserId, tag: string): Promise<Located[]> {
  const [wikis, artists] = await Promise.all([
    listPagesAt(userId, '/wiki_pages/'),
    listPagesAt(userId, '/artists/'),
  ]);
  const watched = [...wikis, ...artists].filter(isWatched);
  if (!watched.length) return [];
  const names = artists.some(isWatched)
    ? (await readTagCache(userId, Date.now())).artists
    : new Map<number, string>();
  return watched.filter(({url}) => {
    const artist = artistIdOf(url);
    const search = watchedSearchUrl(
      url,
      artist === null ? undefined : names.get(artist),
    );
    return search !== null && searchedTag(search) === tag;
  });
}

/**
 * Opening any page of a forum topic reads it on Danbooru
 * (`ForumTopic#mark_as_read!`, danbooru `bbd9f40`): the topic's saved
 * pages lose NEW at once (decision 3). No request.
 * @param userId
 * @param topic
 */
async function readTopic(userId: UserId, topic: number): Promise<void> {
  try {
    const pages = await savedTopics(userId, topic);
    if (pages.length && (await markTopicRead(userId, pages))) {
      notifyPagesChanged();
    }
  } catch (err) {
    console.warn(LOG_PREFIX, 'forum topic not read', err);
  }
}

/**
 * Opening a watched page reads it (C.4): the saved post search or list
 * itself, or for a tag's wiki or artist page the posts with its tag on
 * their first page (decision 5; the wiki or artist page itself is not
 * reading). One request finds the newest item, which becomes the last
 * seen. A failure changes nothing. A forum topic is read with no request
 * (readTopic).
 * @param user
 * @param here The page being viewed.
 */
export async function readOnVisit(
  user: User,
  here: SanitizedUrl,
): Promise<void> {
  const target = targetOf(here);
  if (target?.kind === 'forumTopic') return readTopic(user.id, target.key);
  const type = classify(here);
  if ((type !== 'post-search' && type !== 'list') || !canHoldWatch(here)) {
    return;
  }
  try {
    const shown: Located[] = [];
    const saved = await getPageByUrl(user.id, here);
    if (saved && isWatched(saved)) shown.push(saved);
    const tag = searchedTag(here);
    if (tag) shown.push(...(await pagesWatchedAs(user.id, tag)));
    if (!shown.length) return;
    const rows = await getRows(watchCheckUrl(here, checkSample(here)));
    const top = newestShown(rows, here, user);
    const now = Date.now();
    const changed = await Promise.all(
      shown.map(page => recordWatchVisit(user.id, page, top, now)),
    );
    if (changed.some(Boolean)) notifyPagesChanged();
  } catch (err) {
    console.warn(LOG_PREFIX, 'watched page not read', err);
  }
}
