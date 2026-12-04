// Feature B: the list page's daily checks of what saved pages point at.
// Each kind at most once a day per browser and account (claimDailyCheck),
// in batches (danbooru-api.ts), the answers kept in page_state
// (recordChecks). A page never checked at its address (saved, edited or
// moved since its kind's check, or brought in by a sync: the labels are
// this device's own) is asked about the next time the list or the panel
// opens, whatever the day, and at once when a sync brings it in while
// either is open (user request, 2026-12-04). Danbooru's behaviour is from danbooru/danbooru
// 317f586 (TASK B.1): posts, pools, comments, forum topics and artists
// come back deleted with is_deleted; a deleted forum post, a topic above
// the account's level and a BUR whose post was deleted are left out for
// accounts below Moderator. So what an answer leaves out is `missing`,
// hidden or gone, never "deleted" — except for tags, where it means the
// wiki page is not about a tag, and nothing is shown. Saved pages of
// aliased tags are seen to first (wiki-alias.ts), so a page moved on is
// checked at its new address; what moved is told in one toast.
import {
  BUR_STATUSES,
  LOG_PREFIX,
  POST_QUERY_LIMIT,
  QUERY_LIMIT,
  SEARCH_LIST_MAX,
  TAG_CATEGORY,
  type BurStatus,
  type TargetKind,
} from '../config';
import type {TargetState} from '../model/page-state';
import {targetOf, type Target} from '../model/target';
import {queryLength} from '../model/url';
import type {User, UserId} from '../model/user';
import type {CheckScope, ListRead, PageState} from '../model/page-state';
import type {ActiveRecord, PageRecord} from '../model/record';
import {sortPages} from '../model/order';
import {describeStatus} from '../model/status';
import {notifyPagesChanged} from '../registry';
import {listPageStates, recordChecks} from '../storage/page-state';
import {listPages} from '../storage/pages';
import {claimDailyCheck, restoreDailyCheckTime} from '../storage/settings';
import {
  readTagCache,
  writeTagCache,
  type TagCacheUpdate,
} from '../storage/tag-cache';
import {countOf} from '../ui/text';
import {batches, getRows} from './danbooru-api';
import {
  checkWikiAliases,
  listSome,
  moveMergedArtists,
  type StepOutcome,
} from './wiki-alias';

/** What a check found about one target, before its time is added. */
type Findings = Omit<TargetState, 'checkedAt'>;

type Key = Target['key'];

/** A check's answer: findings by key, and what the flags' cache can use. */
interface Answer extends TagCacheUpdate {
  findings: Map<Key, Findings>;
}

type Row = Record<string, unknown>;

/** The kinds in the order they are asked about. */
const ORDER: readonly TargetKind[] = [
  'post',
  'pool',
  'forumTopic',
  'forumPost',
  'comment',
  'artist',
  'bur',
  'tag',
];

const STATUSES = new Set<unknown>(BUR_STATUSES);
const CATEGORIES = new Set<unknown>(Object.values(TAG_CATEGORY));

/** The most pages of pending BURs asked for (1,000 rows each). */
const MAX_BUR_PAGES = 10;

const asRow = (row: unknown): Row =>
  row && typeof row === 'object' ? (row as Row) : {};
const isId = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;

/** @return Only the flags that hold, so a stored check stays small. */
function flags(found: Findings): Findings {
  return Object.fromEntries(
    Object.entries(found).filter(([, value]) => value !== undefined),
  ) as Findings;
}

/**
 * Asks one list about numbered records, in batches.
 * @param path e.g. /pools.json
 * @param param The parameter that takes the ids.
 * @param ids
 * @param only The fields wanted.
 * @param options `more` parameters, `most` ids a request takes (and rows
 *     a page holds), `wrap` around the comma-joined ids.
 * @return Every row of every answer.
 */
async function rowsFor(
  path: string,
  param: string,
  ids: readonly number[],
  only: string,
  {
    more = {},
    most = QUERY_LIMIT,
    wrap = (list: string) => list,
  }: {
    more?: Record<string, string>;
    most?: number;
    wrap?: (list: string) => string;
  } = {},
): Promise<Row[]> {
  const rows: Row[] = [];
  for (const batch of batches(
    ids,
    id => String(id).length + queryLength(','),
    most,
  )) {
    const params = new URLSearchParams({
      [param]: wrap(batch.join(',')),
      ...more,
      only,
      limit: String(most),
    });
    rows.push(...(await getRows(`${path}?${params}`)).map(asRow));
  }
  return rows;
}

/**
 * @param rows
 * @param idField
 * @param read The findings of one row.
 * @return Findings by the rows' ids.
 */
function byId(
  rows: readonly Row[],
  idField: string,
  read: (row: Row) => Findings,
): Map<Key, Findings> {
  const found = new Map<Key, Findings>();
  for (const row of rows) {
    if (isId(row[idField])) found.set(row[idField], flags(read(row)));
  }
  return found;
}

const deleted = (row: Row): Findings => ({
  deleted: row.is_deleted === true || undefined,
});

/** A BUR row's status, when Danbooru gave a known one. */
const burStatus = (row: Row): BurStatus | undefined =>
  STATUSES.has(row.status) ? (row.status as BurStatus) : undefined;

async function checkPosts(ids: readonly number[]): Promise<Answer> {
  // `id:1,2` is free of the tag limit (PostQuery::UNLIMITED_METATAGS);
  // a space would make each id its own term. Deleted posts come back:
  // only the HTML gallery hides them.
  const rows = await rowsFor(
    '/posts.json',
    'tags',
    ids,
    'id,is_deleted,is_banned',
    {
      most: POST_QUERY_LIMIT,
      wrap: list => `id:${list}`,
    },
  );
  return {
    findings: byId(rows, 'id', row => ({
      ...deleted(row),
      banned: row.is_banned === true || undefined,
    })),
  };
}

async function checkPools(ids: readonly number[]): Promise<Answer> {
  const rows = await rowsFor('/pools.json', 'search[id]', ids, 'id,is_deleted');
  return {findings: byId(rows, 'id', deleted)};
}

async function checkComments(ids: readonly number[]): Promise<Answer> {
  const rows = await rowsFor(
    '/comments.json',
    'search[id]',
    ids,
    'id,is_deleted',
  );
  return {findings: byId(rows, 'id', deleted)};
}

/** Topics: deleted, locked, and their pending BURs (one more request). */
async function checkForumTopics(ids: readonly number[]): Promise<Answer> {
  const rows = await rowsFor(
    '/forum_topics.json',
    'search[id]',
    ids,
    'id,is_deleted,is_locked',
  );
  const pending = await pendingBurs(ids);
  return {
    findings: byId(rows, 'id', row => ({
      ...deleted(row),
      locked: row.is_locked === true || undefined,
      pendingBurs: pending.get(row.id as number),
    })),
  };
}

/**
 * @param topicIds
 * @return Pending BURs by topic, for the topics that have any.
 */
async function pendingBurs(
  topicIds: readonly number[],
): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  for (const batch of batches(
    topicIds,
    id => String(id).length + queryLength(','),
    QUERY_LIMIT,
  )) {
    // A full page may have more after it.
    for (let page = 1; page <= MAX_BUR_PAGES; page++) {
      const params = new URLSearchParams({
        'search[forum_topic_id]': batch.join(','),
        'search[status]': 'pending',
        only: 'forum_topic_id',
        limit: String(QUERY_LIMIT),
        page: String(page),
      });
      const rows = (await getRows(`/bulk_update_requests.json?${params}`)).map(
        asRow,
      );
      for (const {forum_topic_id: id} of rows) {
        if (isId(id)) counts.set(id, (counts.get(id) || 0) + 1);
      }
      if (rows.length < QUERY_LIMIT) break;
    }
  }
  return counts;
}

/** Forum posts: deleted (only Moderators see those), and the BUR made. */
async function checkForumPosts(ids: readonly number[]): Promise<Answer> {
  const rows = await rowsFor(
    '/forum_posts.json',
    'search[id]',
    ids,
    'id,is_deleted',
  );
  // A post makes at most one BUR (ForumPost has_one); one quoted with
  // [bur:N] is not linked to it.
  const burs = await rowsFor(
    '/bulk_update_requests.json',
    'search[forum_post_id]',
    ids,
    'forum_post_id,status',
  );
  const made = new Map<unknown, BurStatus | undefined>(
    burs.map(row => [row.forum_post_id, burStatus(row)]),
  );
  return {
    findings: byId(rows, 'id', row => ({
      ...deleted(row),
      bur: made.get(row.id),
    })),
  };
}

/**
 * Artists: deleted, banned, and the new name of one merged into another
 * when its tag was aliased (TagMover#move_artist!). The names also
 * refresh the flags' cache.
 */
async function checkArtists(ids: readonly number[]): Promise<Answer> {
  const rows = await rowsFor(
    '/artists.json',
    'search[id]',
    ids,
    'id,name,is_deleted,is_banned,tag_alias[consequent_name]',
  );
  const artists = new Map<number, string>();
  for (const {id, name} of rows) {
    if (isId(id) && typeof name === 'string' && name) {
      artists.set(id, name.toLowerCase());
    }
  }
  return {
    artists,
    findings: byId(rows, 'id', row => {
      const alias = asRow(row.tag_alias).consequent_name;
      return {
        ...deleted(row),
        banned: row.is_banned === true || undefined,
        aliasedTo:
          row.is_deleted === true && typeof alias === 'string' && alias
            ? alias
            : undefined,
      };
    }),
  };
}

async function checkBurs(ids: readonly number[]): Promise<Answer> {
  const rows = await rowsFor(
    '/bulk_update_requests.json',
    'search[id]',
    ids,
    'id,status',
  );
  return {findings: byId(rows, 'id', row => ({bur: burStatus(row)}))};
}

/**
 * Wiki pages, by their tag: deprecated, or on no posts. A title that is
 * no tag is not in the answer. The categories also refresh the flags'
 * cache.
 */
async function checkTags(tags: readonly string[]): Promise<Answer> {
  const findings = new Map<Key, Findings>();
  const categories = new Map<string, number>();
  for (const batch of batches(
    tags,
    tag => queryLength(tag) + queryLength(' '),
    SEARCH_LIST_MAX,
  )) {
    const params = new URLSearchParams({
      'search[name_space]': batch.join(' '),
      only: 'name,category,is_deprecated,post_count',
      limit: String(QUERY_LIMIT),
    });
    for (const row of (await getRows(`/tags.json?${params}`)).map(asRow)) {
      const {name, category} = row;
      if (typeof name !== 'string' || !name) continue;
      findings.set(
        name,
        flags({
          deprecated: row.is_deprecated === true || undefined,
          empty: row.post_count === 0 || undefined,
        }),
      );
      if (CATEGORIES.has(category)) categories.set(name, category as number);
    }
  }
  return {findings, categories};
}

const CHECKS: Record<TargetKind, (keys: readonly Key[]) => Promise<Answer>> = {
  post: keys => checkPosts(keys as number[]),
  pool: keys => checkPools(keys as number[]),
  forumTopic: keys => checkForumTopics(keys as number[]),
  forumPost: keys => checkForumPosts(keys as number[]),
  comment: keys => checkComments(keys as number[]),
  artist: keys => checkArtists(keys as number[]),
  bur: keys => checkBurs(keys as number[]),
  tag: keys => checkTags(keys as string[]),
};

/** A saved page and what it points at. */
interface Checked extends Pick<PageRecord, 'id' | 'url' | 'title'> {
  target: Target;
  /** Never checked at this address: saved, edited or moved since. */
  unchecked: boolean;
}

/**
 * Saved pages of artists merged into another move on to that one
 * (moveMergedArtists); the check found which by their `aliasedTo`.
 * @param userId
 * @param pages The saved artist pages.
 * @param answer
 * @return What moved, for the toast.
 */
async function followMergedArtists(
  userId: UserId,
  pages: readonly Checked[],
  answer: Answer,
): Promise<string[]> {
  const merged = pages.flatMap(page => {
    const to = answer.findings.get(page.target.key)?.aliasedTo;
    const from = answer.artists?.get(page.target.key as number);
    return to && from ? [{page, from, to}] : [];
  });
  return moveMergedArtists(userId, merged);
}

/**
 * @param moved What followMergedArtists moved.
 * @return The note on them, if any.
 */
function mergedNotes(moved: readonly string[]): string[] {
  return moved.length
    ? [
        `Moved ${countOf(moved.length, 'artist page')} to ` +
          `${moved.length === 1 ? 'the artist it was' : 'the artists they were'} ` +
          `merged into: ${listSome([...moved])}.`,
      ]
    : [];
}

/**
 * The most targets a kind's check asks about before it stores what it
 * found: about one request's worth (its batch), so a page left while a
 * long check runs keeps what was answered, and the next run asks about
 * the rest only (pre-release check P4: 1,000 pages a panel opened checked
 * nothing to the end, visit after visit).
 */
function recordChunk(kind: TargetKind): number {
  if (kind === 'post') return POST_QUERY_LIMIT;
  return kind === 'tag' ? SEARCH_LIST_MAX : QUERY_LIMIT;
}

/**
 * Refreshes what the tag memo flags cached, for the artists and tags it
 * holds already: a renamed artist does not keep its old name for the
 * cache's seven days. Nothing new is added.
 */
async function refreshTagCache(
  userId: UserId,
  answer: Answer,
  now: number,
): Promise<void> {
  if (!answer.artists?.size && !answer.categories?.size) return;
  const cache = await readTagCache(userId, now);
  const artists = new Map(
    [...(answer.artists || [])].filter(
      ([id]) => cache.artists.has(id) || cache.unnamedArtists.has(id),
    ),
  );
  const categories = new Map(
    [...(answer.categories || [])].filter(([tag]) => cache.categories.has(tag)),
  );
  if (artists.size || categories.size) {
    await writeTagCache(userId, {artists, categories}, now);
  }
}

/**
 * Checks one kind: all its pages when its day has come, else only the
 * pages never checked.
 * @param userId
 * @param kind
 * @param pages The account's saved pages of that kind.
 */
async function checkKind(
  userId: UserId,
  kind: TargetKind,
  pages: readonly Checked[],
  scope: CheckScope,
): Promise<StepOutcome> {
  const none: StepOutcome = {changed: false, notes: []};
  let last: number | null = null;
  try {
    // Claimed before asking, so a second tab opening the list meanwhile
    // does not ask too.
    if (scope === 'daily') {
      last = await claimDailyCheck(userId, kind, Date.now());
    }
  } catch (err) {
    console.warn(LOG_PREFIX, `${kind} check unavailable`, err);
    return none;
  }
  // Not its day, or only those wanted: the pages never checked. Two tabs
  // opening the list together may both ask about those; the day's check
  // stays one tab's.
  const asked = last === null ? pages.filter(page => page.unchecked) : pages;
  if (!asked.length) return none;
  const keys = [...new Set(asked.map(page => page.target.key))];
  const size = recordChunk(kind);
  const moved: string[] = [];
  let changed = false;
  for (let start = 0; start < keys.length; start += size) {
    const part = new Set(keys.slice(start, start + size));
    const partPages = asked.filter(page => part.has(page.target.key));
    const now = Date.now();
    let answer: Answer;
    try {
      answer = await CHECKS[kind]([...part]);
      // Before the findings are stored: a page that moved keeps none of
      // its old target's (recordChecks skips a changed address).
      if (kind === 'artist') {
        moved.push(...(await followMergedArtists(userId, partPages, answer)));
      }
      const recorded = await recordChecks(
        userId,
        partPages.map(({id, url, target}) => ({
          id,
          url,
          check: {
            checkedAt: now,
            ...(answer.findings.get(target.key) ||
              (kind === 'tag' ? {} : {missing: true})),
          },
        })),
      );
      changed ||= recorded.length > 0;
    } catch (err) {
      console.warn(LOG_PREFIX, `${kind} check failed`, err);
      // The day's check is tried again the next time the list opens;
      // the parts stored so far stay.
      if (last !== null) {
        restoreDailyCheckTime(userId, kind, last).catch(() => {});
      }
      break;
    }
    await refreshTagCache(userId, answer, now).catch(err =>
      console.warn(LOG_PREFIX, 'tag cache refresh failed', err),
    );
  }
  const notes = mergedNotes(moved);
  return {changed: changed || notes.length > 0, notes};
}

/** Characters of a title a toast quotes. */
const TITLE_IN_TOAST = 40;

/**
 * The toast's word on pages that went stale in this run (B.6), changed on
 * Danbooru or checked for the first time: once, as the next run finds
 * them stale already.
 * @param userId
 * @param saved The pages checked (the checks change states only).
 * @param before The states before the run.
 */
async function newlyStale(
  userId: UserId,
  saved: readonly ActiveRecord[],
  before: ReadonlyMap<string, PageState>,
): Promise<StepOutcome> {
  const after = await listPageStates(userId);
  // As the list shows them: pinned first, then the custom order.
  const stale = sortPages(saved, 'custom', 'asc').filter(
    ({id}) =>
      describeStatus(after.get(id)).stale &&
      !describeStatus(before.get(id)).stale,
  );
  if (!stale.length) return {changed: false, notes: []};
  const titles = stale.map(({title}) => {
    const chars = Array.from(title);
    return chars.length > TITLE_IN_TOAST
      ? `${chars.slice(0, TITLE_IN_TOAST - 1).join('')}…`
      : title;
  });
  return {
    changed: false,
    notes: [
      `${countOf(stale.length, 'saved page')} ` +
        `${stale.length === 1 ? 'needs' : 'need'} a look: ` +
        `${listSome(titles)}. The Stale filter lists them.`,
    ],
  };
}

/**
 * The daily checks of the account's saved pages, in the background: the
 * aliases of saved wiki pages, then one kind after another. Kinds with
 * nothing saved are not asked about (nor claimed). Pages never checked
 * are asked about whatever the day, so a page saved, edited or moved
 * since its kind's check shows its state the next time the list opens.
 * A failed kind is tried again the next time the list opens; the others
 * keep their answers. A tab's runs go one after another, so two of them
 * (the list page's and the panel's, say) never ask about the same page.
 * @param user
 * @param read The list as the caller read it just before, if it did.
 * @param scope The day's round, or only the pages never checked.
 * @return `read`: the pages and states the checks started from, after
 *     any alias moves, for the watch checks that follow (their watches
 *     are as stored), null when the list could not be read. `notes`:
 *     what the run did on its own (pages moved to their new address) and
 *     the pages that went stale, for the line above the list (final
 *     review R42: a toast went before it was read).
 */
export function checkPageStates(
  user: User,
  read?: ListRead,
  scope: CheckScope = 'daily',
): Promise<{read: ListRead | null; notes: string[]}> {
  // Behind another run, what the caller read is out of date by the time
  // this one starts.
  const fresh = queued ? undefined : read;
  queued++;
  const run = queue
    .then(() => runChecks(user, fresh, scope))
    .finally(() => {
      queued--;
    });
  queue = run.catch(() => {});
  return run;
}

/** This tab's runs of the checks, one after another. */
let queue: Promise<unknown> = Promise.resolve();
/** Runs waiting or running. */
let queued = 0;

/**
 * One run of checkPageStates.
 * @param user
 * @param read
 * @param scope
 */
async function runChecks(
  user: User,
  read: ListRead | undefined,
  scope: CheckScope,
): Promise<{read: ListRead | null; notes: string[]}> {
  const outcomes: StepOutcome[] = [];
  let checked: ListRead | null = null;
  try {
    const before = read ? read.states : await listPageStates(user.id);
    let saved = read ? read.pages : await listPages(user.id);
    const aliases = await checkWikiAliases(user.id, saved, before, scope);
    outcomes.push(aliases);
    // A wiki page moved on has lost its state: it is checked as new.
    let states = before;
    if (aliases.changed) {
      saved = await listPages(user.id);
      states = await listPageStates(user.id);
    }
    checked = {pages: saved, states};
    const byKind = new Map<TargetKind, Checked[]>();
    for (const {id, url, title} of saved) {
      const target = targetOf(url);
      if (!target) continue;
      const pages = byKind.get(target.kind) || [];
      pages.push({id, url, title, target, unchecked: !states.get(id)?.check});
      byKind.set(target.kind, pages);
    }
    for (const kind of ORDER) {
      const pages = byKind.get(kind);
      if (pages) outcomes.push(await checkKind(user.id, kind, pages, scope));
    }
    if (outcomes.some(outcome => outcome.changed)) {
      outcomes.push(await newlyStale(user.id, saved, before));
    }
  } catch (err) {
    console.warn(LOG_PREFIX, 'page checks unavailable', err);
  }
  if (outcomes.some(outcome => outcome.changed)) notifyPagesChanged();
  return {read: checked, notes: outcomes.flatMap(outcome => outcome.notes)};
}
