// Feature C: which saved pages can be watched for new items, and the
// addresses that ask Danbooru about them (danbooru/danbooru `03c4210`,
// checked on danbooru.donmai.us in C.0). A post search or list is
// watched itself; a tag's wiki page or an artist's page through the
// posts with its tag (user decision 2026-12-03).
import {
  META_WIKI_PREFIXES,
  POST_ORDER_METATAG_PATTERN,
  POST_SEARCH_PATTERN,
  QUERY_LIMIT,
  SITE_ORIGIN,
  TRUTHY_PATTERN,
  WATCHABLE_LISTS,
} from '../config';
import {targetOf, wikiTagOf} from './target';
import {classify, SanitizedUrl, sanitizeUrl} from './url';

/** Why a page cannot be watched (shown next to the switch). */
export const WATCH_PROBLEMS = Object.freeze({
  notList:
    'Only post searches, lists, and the wiki or artist page of a tag ' +
    'can be watched.',
  notTag: 'This wiki page is not about a tag.',
  notById: 'This list is not in the order its items were made.',
  order: 'Only the newest-first order can be watched.',
  random: 'A random pick cannot be watched.',
  byPost:
    'Comments grouped by post cannot be watched. Search them, or list ' +
    'them by comment.',
  single: 'This opens a single page, not a list.',
  selfFirst: 'This list puts your account first.',
});

/** A saved address read as the parts the rules look at. */
function parse(url: string): {path: string; params: URLSearchParams} {
  const {pathname, searchParams} = new URL(url, SITE_ORIGIN);
  return {path: pathname.replace(/\/+$/, '') || '/', params: searchParams};
}

/** @return Whether Danbooru reads the parameter as true. */
function truthy(value: string | null): boolean {
  return value !== null && TRUTHY_PATTERN.test(value);
}

/**
 * @param tags A post search.
 * @return What its order metatags make of it, or null when it stays
 *     newest first.
 */
function postOrderProblem(tags: string): string | null {
  for (const word of tags.split(/\s+/)) {
    const metatag = POST_ORDER_METATAG_PATTERN.exec(word);
    if (!metatag) continue;
    const [, name, value] = metatag;
    if (name.toLowerCase() === 'random') return WATCH_PROBLEMS.random;
    if (
      name.toLowerCase() !== 'order' ||
      value.replace(/"/g, '').toLowerCase() !== 'id_desc'
    ) {
      return WATCH_PROBLEMS.order;
    }
  }
  return null;
}

/**
 * @param url A stored address.
 * @return The tag a wiki page is about, or '' when it is no tag's page:
 *     a page by id (`/wiki_pages/123`) or a meta wiki (`help:`…).
 */
function watchedTagOf(url: string): string {
  const path = new URL(url, SITE_ORIGIN).pathname;
  const tag = wikiTagOf(url);
  if (!tag || /^\/wiki_pages\/\d+$/.test(path)) return '';
  return META_WIKI_PREFIXES.some(prefix => tag.startsWith(prefix)) ? '' : tag;
}

/**
 * Why a saved page cannot be watched for new items, if it cannot: a post
 * search or a list in WATCHABLE_LISTS, newest first, or a tag's wiki or
 * artist page.
 * @param url A stored address.
 * @return Null when it can be watched; otherwise one of WATCH_PROBLEMS.
 */
export function watchProblem(url: string): string | null {
  const type = classify(url);
  if (type === 'artist') return null;
  if (type === 'wiki') return watchedTagOf(url) ? null : WATCH_PROBLEMS.notTag;
  if (type !== 'post-search' && type !== 'list') return WATCH_PROBLEMS.notList;
  const {path, params} = parse(url);
  if (type === 'post-search') {
    if (truthy(params.get('random'))) return WATCH_PROBLEMS.random;
    if (params.get('md5')) return WATCH_PROBLEMS.single;
    // A `date:` or `age:` search is in creation order, which for posts is
    // id order (user decision 2026-12-03).
    return postOrderProblem(params.get('tags') || '');
  }
  const orders = WATCHABLE_LISTS.get(path);
  if (!orders) return WATCH_PROBLEMS.notById;
  const order = params.get('search[order]');
  if (order && !orders.includes(order)) return WATCH_PROBLEMS.order;
  if (path === '/comments') {
    // Danbooru's HTML lists comments by post unless asked for them by
    // comment or searched; its JSON always lists them by comment.
    const groupBy = params.get('group_by');
    const searched = [...params].some(
      ([name, value]) => name.startsWith('search[') && value !== '',
    );
    if (groupBy === null ? !searched : groupBy !== 'comment') {
      return WATCH_PROBLEMS.byPost;
    }
  }
  if (path === '/users') {
    if (params.get('name')) return WATCH_PROBLEMS.single;
    if (truthy(params.get('search[current_user_first]'))) {
      return WATCH_PROBLEMS.selfFirst;
    }
  }
  return null;
}

/**
 * Whether a saved address may be watched.
 * @param url A stored address.
 */
export function canHoldWatch(url: string): boolean {
  return watchProblem(url) === null;
}

/**
 * @param url A stored address.
 * @return The artist an artist page is about, or null for another page.
 */
export function artistIdOf(url: string): number | null {
  const target = targetOf(url);
  return target?.kind === 'artist' ? target.key : null;
}

/**
 * @param url A stored address.
 * @return What the new items of the page, watched, are called: posts,
 *     but items for a list.
 */
export function watchedNoun(url: string): 'posts' | 'items' {
  return classify(url) === 'list' ? 'items' : 'posts';
}

/**
 * @param tag A tag name.
 * @return The search for the posts with it, through the save gate.
 */
function postsWith(tag: string): SanitizedUrl {
  const address = new URL('/posts', SITE_ORIGIN);
  address.searchParams.set('tags', tag);
  const checked = sanitizeUrl(address.href);
  if (!checked.ok) throw new Error(`not savable: ${checked.reason}`);
  return checked.url;
}

/**
 * The post search or list whose new items a watched page shows: the page
 * itself, or for a tag's wiki or artist page the posts with its tag
 * (Danbooru reads an aliased tag in a search as the tag it is aliased to,
 * `PostQuery#replace_aliases`).
 * @param url A stored address that can be watched.
 * @param artistName An artist page's name, which its address lacks.
 * @return The address, or null for an artist page whose name is not known
 *     and for a page that cannot be watched.
 */
export function watchedSearchUrl(
  url: string,
  artistName?: string,
): SanitizedUrl | null {
  if (!canHoldWatch(url)) return null;
  const type = classify(url);
  if (type === 'wiki') return postsWith(watchedTagOf(url));
  if (type === 'artist') {
    return artistName && !/\s/.test(artistName) ? postsWith(artistName) : null;
  }
  const checked = sanitizeUrl(url);
  return checked.ok ? checked.url : null;
}

/**
 * The tag whose newest posts a post search shows, when it is the search a
 * tag's wiki or artist page is watched through (decision 5): one tag,
 * newest first, on its first page.
 * @param url A sanitized address.
 * @return The tag, lower case, or '' for any other page.
 */
export function searchedTag(url: string): string {
  const {path, params} = parse(url);
  if (!POST_SEARCH_PATTERN.test(path) || !canHoldWatch(url)) return '';
  const page = params.get('page');
  if (page !== null && page !== '1') return '';
  const words = (params.get('tags') || '').trim().split(/\s+/);
  return words.length === 1 ? words[0].toLowerCase() : '';
}

/**
 * The address that asks Danbooru for the ids of a watched page's newest
 * items: its JSON, from the first page, newest first.
 * @param url A post search or list (watchedSearchUrl).
 * @param limit How many items.
 * @return An absolute address, its query percent-encoded (Danbooru's
 *     front refuses a bare `<` or `>`).
 */
export function watchCheckUrl(url: string, limit: number): string {
  const {path} = parse(url);
  const address = new URL(url, SITE_ORIGIN);
  address.pathname = `${POST_SEARCH_PATTERN.test(path) ? '/posts' : path}.json`;
  for (const name of ['page', 'limit', 'only']) {
    address.searchParams.delete(name);
  }
  address.searchParams.set('limit', String(limit));
  address.searchParams.set('only', 'id');
  return address.href;
}

/**
 * The request for which of some forum topics the account has not read
 * since they were last updated (decision 3; `ForumTopic.search`'s
 * `is_read`, the filter behind the forum's own "New" label, danbooru
 * `bbd9f40`). Topics hidden from the account are left out, so they never
 * show as unread.
 * @param ids Topic ids, at most QUERY_LIMIT (batches).
 * @return A site path.
 */
export function unreadTopicsPath(ids: readonly number[]): string {
  const params = new URLSearchParams({
    'search[id]': ids.join(','),
    'search[is_read]': 'false',
    only: 'id',
    limit: String(QUERY_LIMIT),
  });
  return `/forum_topics.json?${params}`;
}

/**
 * The page with only the items after `seenId`: `id:>N` added to a post
 * search (`id:` is outside the tag limit), `search[id_gt]=N` to a list
 * (alongside any `search[id]` of the page's own). From the first page.
 * @param url A post search or list (watchedSearchUrl).
 * @param seenId The last item seen.
 * @return The address, through the save gate.
 */
export function newItemsUrl(url: string, seenId: number): SanitizedUrl {
  const {path} = parse(url);
  const address = new URL(url, SITE_ORIGIN);
  const params = address.searchParams;
  params.delete('page');
  if (POST_SEARCH_PATTERN.test(path)) {
    params.set('tags', `${params.get('tags') || ''} id:>${seenId}`.trim());
  } else {
    const own = Number(params.get('search[id_gt]'));
    params.set(
      'search[id_gt]',
      String(Number.isSafeInteger(own) ? Math.max(own, seenId) : seenId),
    );
  }
  const checked = sanitizeUrl(address.href);
  if (!checked.ok) throw new Error(`not savable: ${checked.reason}`);
  return checked.url;
}
