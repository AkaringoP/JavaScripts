// Saved pages of aliased tags (phase 2, T2.4 #10; Resolved 49, 51; B.5a).
// When a tag is aliased, Danbooru gives its wiki and its artist entry to
// the new tag (TagMover, danbooru/danbooru 317f586) but does not redirect
// the old wiki address, which then reads "This wiki page does not exist."
// under a notice naming the new tag (wiki_pages/show,
// TagRelationshipsComponent). An artist's saved pages follow on their
// own: the wiki to the new tag's wiki, an artist entry merged into
// another to that one. Any other wiki page stays, and the alias is noted
// in page_state until the user answers it (Replace, Keep, Remove): a
// general, copyright or character tag aliased away is a decision about
// what the tag means, and the user may want the old page (B.5a). This
// happens in the list page's daily check (for a wiki page never checked,
// the next time the list opens) and when the old wiki is opened.
import {
  ARTIST_PATH,
  LOG_PREFIX,
  QUERY_LIMIT,
  SEARCH_LIST_MAX,
  TAG_CATEGORY,
  TITLE_MAX,
} from '../config';
import {clampText} from '../model/title';
import {wikiPathOf, wikiTagOf} from '../model/target';
import type {CheckScope, PageState} from '../model/page-state';
import type {PageRecord} from '../model/record';
import {queryLength, sanitizeUrl, type SanitizedUrl} from '../model/url';
import type {UserId} from '../model/user';
import {recordAliases, type AliasResult} from '../storage/page-state';
import {getPageByUrl, updatePage} from '../storage/pages';
import {claimDailyCheck, restoreDailyCheckTime} from '../storage/settings';
import {countOf} from '../ui/text';
import {batches, getRows} from './danbooru-api';

const CATEGORIES = new Set<number>(Object.values(TAG_CATEGORY));

/** An active alias, as /tag_aliases.json gives it. */
export interface Alias {
  /** The new tag. */
  to: string;
  /**
   * The new tag's category (TAG_CATEGORY), which Danbooru gives both tags
   * when the alias is approved (TagMover#move_tag_category!); null when
   * the answer had none.
   */
  category: number | null;
}

/** What a daily step did, for the list page to tell in one toast. */
export interface StepOutcome {
  /** Whether any saved page or its state changed. */
  changed: boolean;
  /** Sentences for the toast. */
  notes: string[];
}

/** The part of a saved page a move needs. */
type Movable = Pick<PageRecord, 'id' | 'title'>;

/**
 * A name in title case, as Danbooru's String#startcase writes it in page
 * titles: underscores as spaces, every run of letters capitalized.
 * @param name e.g. avoiding_eye_contact
 * @return e.g. Avoiding Eye Contact
 */
function startCase(name: string): string {
  return name
    .replace(/_/g, ' ')
    .replace(
      /(?<![a-z'])[a-z]+/gi,
      word => word[0].toUpperCase() + word.slice(1).toLowerCase(),
    );
}

/** @return The title Danbooru gives a tag's wiki page (wiki_pages/show). */
const wikiTitleFor = (tag: string) => `${startCase(tag)} Wiki`;

/** @return The title Danbooru gives an artist's page (artists/show). */
const artistTitleFor = (name: string) => `${startCase(name)} | Artist Profile`;

/**
 * Moves a saved page to a new address. A title that was the one Danbooru
 * gave the old page follows the new name; one the user wrote stays, as
 * does the memo, and so do the page's id, place and pin.
 * @param userId
 * @param saved
 * @param path The new address.
 * @param titles Danbooru's titles of the old page and the new one.
 * @return False when the new address is saved already: then both are
 *     left as they are.
 */
async function movePage(
  userId: UserId,
  saved: Movable,
  path: string,
  [oldTitle, newTitle]: [string, string],
): Promise<boolean> {
  const target = sanitizeUrl(path);
  if (!target.ok || (await getPageByUrl(userId, target.url))) return false;
  const changes: {url: string; title?: string} = {url: target.url};
  if (saved.title.toLowerCase() === oldTitle.toLowerCase()) {
    changes.title = clampText(newTitle, TITLE_MAX);
  }
  await updatePage(userId, saved.id, changes);
  return true;
}

/**
 * @param tag
 * @return The address of the tag's wiki page, as it is saved.
 */
export function wikiPageUrl(tag: string): SanitizedUrl | null {
  const checked = sanitizeUrl(wikiPathOf(tag));
  return checked.ok ? checked.url : null;
}

/**
 * Moves a saved wiki page on to the tag its tag was aliased to: the
 * daily check and the old page do this for an artist's wiki, and B.6's
 * Replace for any other.
 * @param userId
 * @param saved The saved entry for the old tag's wiki.
 * @param oldTag
 * @param newTag
 * @return False when the new tag's wiki is saved already: then both are
 *     left as they are.
 */
export function moveAliasedWiki(
  userId: UserId,
  saved: Movable,
  oldTag: string,
  newTag: string,
): Promise<boolean> {
  return movePage(userId, saved, wikiPathOf(newTag), [
    wikiTitleFor(oldTag),
    wikiTitleFor(newTag),
  ]);
}

/**
 * Once a day the list page asks Danbooru which saved wiki pages are about
 * tags aliased since (Resolved 51). An artist's wiki moves on to the new
 * tag; any other is noted for the user to answer, as is an artist's
 * whose new wiki is saved already. A wiki page no longer aliased loses
 * its note. A few hundred tags go in one request, and none at all when
 * nothing saved is a wiki page; a failed check is tried again the next
 * time the list opens. On other days only the wiki pages never checked
 * are asked about, so a new one does not show EMPTY for a day instead of
 * its alias; so too in the `unchecked` scope, which claims no day.
 * @param userId
 * @param saved The account's saved pages.
 * @param states Their states: which were never checked.
 * @param scope The day's round, or only the pages never checked.
 */
export async function checkWikiAliases(
  userId: UserId,
  saved: readonly PageRecord[],
  states: ReadonlyMap<string, PageState>,
  scope: CheckScope = 'daily',
): Promise<StepOutcome> {
  const done: StepOutcome = {changed: false, notes: []};
  /** Saved wiki pages and their tags. */
  const wikis = saved
    .map(page => ({page, tag: wikiTagOf(page.url)}))
    .filter(({tag}) => tag);
  if (!wikis.length) return done;
  let last: number | null = null;
  try {
    // Claimed before asking, so a second tab opening the list meanwhile
    // does not check too (and report the moves as "saved already").
    if (scope === 'daily') {
      last = await claimDailyCheck(userId, 'alias', Date.now());
    }
  } catch (err) {
    console.warn(LOG_PREFIX, 'wiki alias check unavailable', err);
    return done;
  }
  const asked =
    last === null
      ? wikis.filter(({page}) => !states.get(page.id)?.check)
      : wikis;
  if (!asked.length) return done;
  try {
    const aliases = await fetchAliases([...new Set(asked.map(w => w.tag))]);
    const moved: string[] = [];
    const noted: AliasResult[] = [];
    for (const {page, tag} of asked) {
      const alias = aliases.get(tag);
      if (
        alias?.category === TAG_CATEGORY.artist &&
        (await moveAliasedWiki(userId, page, tag, alias.to))
      ) {
        moved.push(`${tag} → ${alias.to}`);
      } else {
        noted.push({id: page.id, url: page.url, to: alias ? alias.to : null});
      }
    }
    const changed = await recordAliases(userId, noted);
    done.changed = moved.length > 0 || changed.length > 0;
    if (moved.length) {
      done.notes.push(
        `Moved ${countOf(moved.length, 'artist wiki page')} to ` +
          `${moved.length === 1 ? 'the tag it was' : 'the tags they were'} ` +
          `aliased to: ${listSome(moved)}.`,
      );
    }
  } catch (err) {
    console.warn(LOG_PREFIX, 'wiki alias check failed', err);
    // Try again the next time the list opens.
    if (last !== null) {
      restoreDailyCheckTime(userId, 'alias', last).catch(() => {});
    }
  }
  return done;
}

/**
 * Asks /tag_aliases.json which of `tags` are aliased (active aliases
 * only), with the new tag's category. Tag names cannot hold spaces, so
 * they go space-separated.
 * @param tags
 * @return The alias by old tag.
 */
export async function fetchAliases(
  tags: string[],
): Promise<Map<string, Alias>> {
  const aliases = new Map<string, Alias>();
  for (const batch of batches(
    tags,
    // Counted as sent: a parenthesis takes three characters (%28).
    tag => queryLength(tag) + queryLength(' '),
    SEARCH_LIST_MAX,
  )) {
    const params = new URLSearchParams({
      'search[antecedent_name_space]': batch.join(' '),
      'search[status]': 'active',
      only: 'antecedent_name,consequent_name,consequent_tag[category]',
      limit: String(QUERY_LIMIT),
    });
    for (const row of await getRows(`/tag_aliases.json?${params}`)) {
      const {
        antecedent_name: from,
        consequent_name: to,
        consequent_tag: tag,
      } = (row || {}) as {
        antecedent_name?: unknown;
        consequent_name?: unknown;
        consequent_tag?: {category?: unknown} | null;
      };
      if (
        typeof from === 'string' &&
        typeof to === 'string' &&
        to &&
        from !== to
      ) {
        const category = tag ? tag.category : undefined;
        aliases.set(from, {
          to,
          category: CATEGORIES.has(category as number)
            ? (category as number)
            : null,
        });
      }
    }
  }
  return aliases;
}

/** A saved artist page of an artist merged into another. */
export interface MergedArtist {
  page: Movable;
  /** The old artist's name. */
  from: string;
  /** The name its tag was aliased to. */
  to: string;
}

/**
 * Saved artist pages of artists merged into another when their tag was
 * aliased (TagMover#merge_artists! marks the old one deleted) move on to
 * the artist they were merged into, found by name: one request for a few
 * hundred names. An artist renamed instead keeps its id and needs no
 * move. With no artist under the new name, the page stays (deleted).
 * @param userId
 * @param merged
 * @return What moved, as "old → new".
 */
export async function moveMergedArtists(
  userId: UserId,
  merged: readonly MergedArtist[],
): Promise<string[]> {
  if (!merged.length) return [];
  const ids = await fetchArtistIds([...new Set(merged.map(m => m.to))]);
  const moved: string[] = [];
  for (const {page, from, to} of merged) {
    const id = ids.get(to);
    if (
      id !== undefined &&
      (await movePage(userId, page, `${ARTIST_PATH}${id}`, [
        artistTitleFor(from),
        artistTitleFor(to),
      ]))
    ) {
      moved.push(`${from} → ${to}`);
    }
  }
  return moved;
}

/**
 * @param names Artist names (tag names, so no spaces).
 * @return The id of the artist that is not deleted, by name.
 */
async function fetchArtistIds(
  names: readonly string[],
): Promise<Map<string, number>> {
  const ids = new Map<string, number>();
  for (const batch of batches(
    names,
    name => queryLength(name) + queryLength(' '),
    SEARCH_LIST_MAX,
  )) {
    const params = new URLSearchParams({
      'search[name_space]': batch.join(' '),
      'search[is_deleted]': 'false',
      only: 'id,name',
      limit: String(QUERY_LIMIT),
    });
    for (const row of await getRows(`/artists.json?${params}`)) {
      const {id, name} = (row || {}) as {id?: unknown; name?: unknown};
      if (Number.isSafeInteger(id) && (id as number) > 0) {
        if (typeof name === 'string') ids.set(name, id as number);
      }
    }
  }
  return ids;
}

/**
 * @param items
 * @return The first three, then how many more.
 */
export function listSome(items: string[]): string {
  const shown = items.slice(0, 3).join(', ');
  return items.length > 3 ? `${shown} and ${items.length - 3} more` : shown;
}
