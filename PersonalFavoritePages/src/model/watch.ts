// Feature C: which saved pages can be watched for new items, and the
// addresses that ask Danbooru about them (danbooru/danbooru `03c4210`,
// checked on danbooru.donmai.us in C.0).
import {
  POST_ORDER_METATAG_PATTERN,
  POST_SEARCH_PATTERN,
  SITE_ORIGIN,
  TRUTHY_PATTERN,
  WATCHABLE_LISTS,
} from '../config';
import {classify, SanitizedUrl, sanitizeUrl} from './url';

/** Why a page cannot be watched (shown next to the switch). */
export const WATCH_PROBLEMS = Object.freeze({
  notList: 'Only post searches and lists can be watched.',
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
 * Why a saved page cannot be watched for new items, if it cannot: only a
 * post search or a list in WATCHABLE_LISTS, newest first.
 * @param url A stored address.
 * @return Null when it can be watched; otherwise one of WATCH_PROBLEMS.
 */
export function watchProblem(url: string): string | null {
  const type = classify(url);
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
 * The address that asks Danbooru for the ids of a watched page's newest
 * items: its JSON, from the first page, newest first.
 * @param url A stored address that can be watched.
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
 * The page with only the items after `seenId`: `id:>N` added to a post
 * search (`id:` is outside the tag limit), `search[id_gt]=N` to a list
 * (alongside any `search[id]` of the page's own). From the first page.
 * @param url A stored address that can be watched.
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
