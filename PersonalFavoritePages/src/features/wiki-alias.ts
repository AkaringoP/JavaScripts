// Saved wiki pages of aliased tags (phase 2, T2.4 #10; Resolved 49, 51).
// When a tag is aliased, Danbooru moves its wiki to the new tag but does
// not redirect the old address, which then reads "This wiki page does not
// exist." (wiki_pages/show, tag_relationships/_alias_and_implication_list).
// A saved entry for the old address moves on to the new tag's wiki: when
// the old page is opened, and in the list page's daily check.
import {
  ALIAS_QUERY_LIMIT,
  ALIAS_QUERY_MAX_CHARS,
  LOG_PREFIX,
  SEARCH_LIST_MAX,
  TITLE_MAX,
  WIKI_PAGE_PATH,
  WIKI_PAGE_PATTERN,
} from '../config';
import {clampText} from '../model/title';
import type {PageRecord} from '../model/record';
import {queryLength, sanitizeUrl} from '../model/url';
import type {UserId} from '../model/user';
import type {User} from '../model/user';
import {notifyPagesChanged} from '../registry';
import {getPageByUrl, listPages, updatePage} from '../storage/pages';
import {claimDailyCheck, restoreDailyCheckTime} from '../storage/settings';
import {countOf} from '../ui/text';
import {showToast} from '../ui/toast';

/**
 * @param url A sanitized URL.
 * @return The tag a wiki page is about, as Danbooru writes tag
 *     names (lower case, underscores); empty for other pages.
 */
export function wikiTagOf(url: string): string {
  const match = WIKI_PAGE_PATTERN.exec(new URL(url).pathname);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1])
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_');
  } catch {
    return '';
  }
}

/**
 * A wiki page's suggested title, as Danbooru titles the page: the tag's
 * words, capitalized, then "Wiki" (wiki_pages/show).
 * @param tag e.g. avoiding_eye_contact
 * @return e.g. Avoiding Eye Contact Wiki
 */
function wikiTitleFor(tag: string): string {
  const words = tag
    .replace(/_/g, ' ')
    .replace(
      /(^|\s)(\S)/g,
      (_: string, space: string, first: string) => space + first.toUpperCase(),
    );
  return clampText(`${words} Wiki`, TITLE_MAX);
}

/**
 * Moves a saved wiki page on to the tag its tag was aliased to. A title
 * that was the suggested one follows the new name; one the user wrote
 * stays, as does the memo.
 * @param userId
 * @param saved The saved entry for the old tag's wiki.
 * @param oldTag
 * @param newTag
 * @return False when the new tag's wiki is saved
 *     already: then both are left as they are.
 */
export async function moveAliasedWiki(
  userId: UserId,
  saved: PageRecord,
  oldTag: string,
  newTag: string,
): Promise<boolean> {
  const target = sanitizeUrl(`${WIKI_PAGE_PATH}${encodeURIComponent(newTag)}`);
  if (!target.ok || (await getPageByUrl(userId, target.url))) return false;
  const changes: {url: string; title?: string} = {url: target.url};
  if (saved.title.toLowerCase() === wikiTitleFor(oldTag).toLowerCase()) {
    changes.title = wikiTitleFor(newTag);
  }
  await updatePage(userId, saved.id, changes);
  return true;
}

/**
 * Once a day the list page asks Danbooru which saved wiki pages are about
 * tags aliased since, and moves those entries on, so they need not be
 * opened one by one (Resolved 51). A few hundred tags go in one request,
 * and none at all when nothing saved is a wiki page. It runs in the
 * background; a failed check is tried again the next time the list opens.
 * @param user
 */
export async function checkWikiAliases(user: User): Promise<void> {
  let last;
  try {
    // Claimed before asking, so a second tab opening the list meanwhile
    // does not check too (and report the moves as "saved already").
    last = await claimDailyCheck(user.id, 'alias', Date.now());
  } catch (err) {
    console.warn(LOG_PREFIX, 'wiki alias check unavailable', err);
    return;
  }
  if (last === null) return;
  try {
    /** Saved entries by tag. */
    const wikis = new Map<string, PageRecord[]>();
    for (const page of await listPages(user.id)) {
      const tag = wikiTagOf(page.url);
      if (tag) wikis.set(tag, [...(wikis.get(tag) || []), page]);
    }
    const aliases = wikis.size
      ? await fetchAliases([...wikis.keys()])
      : new Map<string, string>();
    const moved: string[] = [];
    const kept: string[] = [];
    for (const [oldTag, newTag] of aliases) {
      for (const page of wikis.get(oldTag) || []) {
        const done = await moveAliasedWiki(user.id, page, oldTag, newTag);
        (done ? moved : kept).push(`${oldTag} → ${newTag}`);
      }
    }
    if (moved.length) notifyPagesChanged();
    const message = [
      moved.length
        ? `Moved ${countOf(moved.length, 'wiki page')} to ` +
          `the tags they were aliased to: ${listSome(moved)}.`
        : '',
      kept.length
        ? 'Aliased, but the new tag is saved already: ' + `${listSome(kept)}.`
        : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (message) showToast(message, {long: true});
  } catch (err) {
    console.warn(LOG_PREFIX, 'wiki alias check failed', err);
    // Try again the next time the list opens.
    restoreDailyCheckTime(user.id, 'alias', last).catch(() => {});
  }
}

/**
 * Asks /tag_aliases.json which of `tags` are aliased (active aliases
 * only). Tag names cannot hold spaces, so they go space-separated.
 * @param tags
 * @return Old tag to new tag.
 */
export async function fetchAliases(
  tags: string[],
): Promise<Map<string, string>> {
  const batches: string[][] = [];
  let size = 0;
  for (const tag of tags) {
    // Counted as sent: a parenthesis takes three characters (%28).
    const cost = queryLength(tag) + queryLength(' ');
    const batch = batches[batches.length - 1];
    if (
      batch &&
      size + cost <= ALIAS_QUERY_MAX_CHARS &&
      batch.length < SEARCH_LIST_MAX
    ) {
      batch.push(tag);
      size += cost;
    } else {
      batches.push([tag]);
      size = cost;
    }
  }
  const aliases = new Map<string, string>();
  for (const batch of batches) {
    const params = new URLSearchParams({
      'search[antecedent_name_space]': batch.join(' '),
      'search[status]': 'active',
      only: 'antecedent_name,consequent_name',
      limit: String(ALIAS_QUERY_LIMIT),
    });
    const response = await fetch(`/tag_aliases.json?${params}`, {
      credentials: 'same-origin',
      headers: {Accept: 'application/json'},
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('unexpected response');
    for (const {antecedent_name: from, consequent_name: to} of rows) {
      if (
        typeof from === 'string' &&
        typeof to === 'string' &&
        to &&
        from !== to
      ) {
        aliases.set(from, to);
      }
    }
  }
  return aliases;
}

/**
 * @param items
 * @return The first three, then how many more.
 */
function listSome(items: string[]): string {
  const shown = items.slice(0, 3).join(', ');
  return items.length > 3 ? `${shown} and ${items.length - 3} more` : shown;
}
