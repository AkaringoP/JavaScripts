// Feature C: which saved pages can be watched for new items, and the
// addresses that ask Danbooru about them (danbooru/danbooru `03c4210`,
// checked on danbooru.donmai.us in C.0). A post search or list is
// watched itself; a tag's wiki page or an artist's page through the
// posts with its tag (user decision 2026-12-03).
import {
  META_WIKI_PREFIXES,
  POST_ORDER_METATAGS,
  POST_SEARCH_PATTERN,
  QUERY_LIMIT,
  SITE_ORIGIN,
  TRUTHY_PATTERN,
  WATCH_START_SAMPLE,
  WATCHABLE_LISTS,
} from '../config';
import {targetOf, wikiTagOf} from './target';
import {classify, SanitizedUrl, sanitizeUrl} from './url';
import type {User} from './user';

/** Why a page cannot be watched (shown next to the switch). */
export const WATCH_PROBLEMS = Object.freeze({
  notList:
    'Only post searches, lists, and the wiki or artist page of a tag ' +
    'can be watched.',
  notTag: 'This wiki page is not about a tag.',
  notById: 'This list is not in the order its items were made.',
  order: 'Only the newest-first order can be watched.',
  random:
    'A random pick cannot be watched. To watch its new posts, save this ' +
    'search without random.',
  byPost:
    'Comments grouped by post cannot be watched. Search them, or list ' +
    'them by comment.',
  single: 'This opens a single page, not a list.',
  selfFirst:
    'This list puts your account first. To watch its new items, save this ' +
    'list without current_user_first.',
});

/**
 * Why no other address of a page could be watched either: such a page has
 * no bell, as a page of another kind has none (user decision, 2026-12-04:
 * a faint bell that could never ring only puzzled). The other reasons say
 * what to change, under a faint bell.
 */
const LASTING_PROBLEMS: readonly string[] = [
  WATCH_PROBLEMS.notList,
  WATCH_PROBLEMS.notTag,
  WATCH_PROBLEMS.notById,
  WATCH_PROBLEMS.single,
];

/**
 * @param problem What `watchProblem` says of a page.
 * @return Whether no change to the page's address would let it be watched.
 */
export function isLastingProblem(problem: string): boolean {
  return LASTING_PROBLEMS.includes(problem);
}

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
 * A post search's query as Danbooru takes it: `tags`, or `post[tags]`
 * when there is no `tags` (PostsController#post_set, danbooru/danbooru
 * 03c4210; final review R30).
 * @param params
 */
function postQueryOf(params: URLSearchParams): string {
  return params.get('tags') ?? params.get('post[tags]') ?? '';
}

/**
 * A post search's metatags, its terms read about as Danbooru's parser
 * reads them (post_query/parser.rb, danbooru/danbooru 03c4210; final
 * review R30): a term starts after spaces, brackets and the `-` or `~`
 * before it; a quoted value ends at its closing quote, where the next
 * term may start with no space; a bare one at a space, without the
 * brackets that close a group. Any `name:` term counts, whatever the
 * name (`re:zero` too): only some names are looked for.
 * @param query
 * @return Each metatag's name, lower case, and value.
 */
function metatagsOf(
  query: string,
): {name: string; value: string; text: string}[] {
  const metatags: {name: string; value: string; text: string}[] = [];
  let rest = query;
  for (;;) {
    const lead = /^[\s()~-]*/.exec(rest)![0];
    // A `-` or `~` right before the term, kept for `text`.
    const sign = /[~-]*$/.exec(lead)![0];
    rest = rest.slice(lead.length);
    if (!rest) return metatags;
    const metatag =
      /^([A-Za-z0-9_]+):(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(\S*))/.exec(
        rest,
      );
    if (metatag) {
      const [whole, name, double, single, bare] = metatag;
      const closing = bare === undefined ? '' : /\)*$/.exec(bare)![0];
      metatags.push({
        name: name.toLowerCase(),
        value: double ?? single ?? bare.slice(0, bare.length - closing.length),
        text: sign + whole.slice(0, whole.length - closing.length),
      });
      rest = rest.slice(whole.length);
    } else {
      rest = rest.replace(/^\S+/, '');
    }
  }
}

/**
 * The search terms that pick the same posts as an order metatag, newest
 * first: `ordfav:` and the rest are filters too (Post's `ordfav_matches`
 * joins the user's favorites; danbooru/danbooru 03c4210, pre-release
 * check P3). `ordvote:` takes downvotes as well; `upvote:` is the usual
 * meaning.
 */
const ORDER_FILTERS: Readonly<Record<string, string>> = Object.freeze({
  ordfav: 'fav',
  ordfavgroup: 'favgroup',
  ordpool: 'pool',
  ordvote: 'upvote',
});

/**
 * @param query A post search.
 * @return What its order metatags make of it, or null when it stays
 *     newest first. The order says what to change to watch the search
 *     (user request, 2026-12-04): which `order:` terms to leave out and
 *     what to put for an order that filters too, each named as typed;
 *     then Danbooru lists it newest first (PostQueryBuilder#posts,
 *     danbooru/danbooru bbd9f40).
 */
function postOrderProblem(query: string): string | null {
  const leave = new Set<string>();
  const swaps = new Map<string, string>();
  for (const {name, value, text} of metatagsOf(query)) {
    if (name === 'random') return WATCH_PROBLEMS.random;
    if (name === 'order') {
      if (value.toLowerCase() !== 'id_desc') leave.add(text);
    } else if (POST_ORDER_METATAGS.includes(name)) {
      swaps.set(text, text.replace(/[A-Za-z0-9_]+/, ORDER_FILTERS[name]));
    }
  }
  const changes = [
    leave.size ? `without ${[...leave].join(' and ')}` : '',
    swaps.size
      ? 'with ' +
        [...swaps]
          .map(([from, to]) => `${to} in place of ${from}`)
          .join(' and ')
      : '',
  ].filter(Boolean);
  return changes.length
    ? `${WATCH_PROBLEMS.order} To watch its new posts, save this search ` +
        `${changes.join(', and ')}.`
    : null;
}

/**
 * @param url A stored address.
 * @return The tag a wiki page is about, or '' when it is no tag's page:
 *     a page by id (`/wiki_pages/123`) or a meta wiki (`help:`…).
 */
function watchedTagOf(url: string): string {
  const tag = wikiTagOf(url);
  if (!tag) return '';
  return META_WIKI_PREFIXES.some(prefix => tag.startsWith(prefix)) ? '' : tag;
}

/**
 * Why a saved page cannot be watched for new items, if it cannot: a post
 * search or a list in WATCHABLE_LISTS, newest first, or a tag's wiki or
 * artist page.
 * @param url A stored address.
 * @return Null when it can be watched; otherwise one of WATCH_PROBLEMS,
 *     the order's with what to leave out to watch the page.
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
    return postOrderProblem(postQueryOf(params));
  }
  const orders = WATCHABLE_LISTS.get(path);
  if (!orders) return WATCH_PROBLEMS.notById;
  const order = params.get('search[order]');
  if (order && !orders.includes(order)) {
    return (
      `${WATCH_PROBLEMS.order} To watch its new items, save this list ` +
      'without its order.'
    );
  }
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
  const words = postQueryOf(params).trim().split(/\s+/);
  return words.length === 1 ? words[0].toLowerCase() : '';
}

/**
 * The address that asks Danbooru for the ids of a watched page's newest
 * items: its JSON, from the first page, newest first. A post search also
 * asks whether each post is deleted or banned (isShownPost). Without
 * `redirect`, which the artist search box adds: Danbooru answers it with
 * the first item's own page when the answer holds one item
 * (ApplicationController#redirect_to_show, danbooru/danbooru 03c4210;
 * final review R28), and a check asks for one.
 * @param url A post search or list (watchedSearchUrl).
 * @param limit How many items.
 * @return An absolute address, its query percent-encoded (Danbooru's
 *     front refuses a bare `<` or `>`).
 */
export function watchCheckUrl(url: string, limit: number): string {
  const posts = POST_SEARCH_PATTERN.test(parse(url).path);
  const address = new URL(url, SITE_ORIGIN);
  address.pathname = `${posts ? '/posts' : parse(url).path}.json`;
  for (const name of ['page', 'limit', 'only', 'redirect']) {
    address.searchParams.delete(name);
  }
  address.searchParams.set('limit', String(limit));
  address.searchParams.set('only', posts ? 'id,is_deleted,is_banned' : 'id');
  return address.href;
}

/**
 * How many items a check or a visit asks for: a post search's newest
 * WATCH_START_SAMPLE, as some of them may be hidden (isShownPost), a
 * list's newest one.
 * @param url A post search or list (watchedSearchUrl).
 */
export function checkSample(url: string): number {
  return POST_SEARCH_PATTERN.test(parse(url).path) ? WATCH_START_SAMPLE : 1;
}

/**
 * The values of a `status:` or `is:` metatag that make the gallery show
 * deleted posts, negated or not (PostSets::Post#has_status_metatag?).
 */
const STATUSES_SHOWING_DELETED: readonly string[] = Object.freeze([
  'all',
  'any',
  'active',
  'unmoderated',
  'modqueue',
  'deleted',
  'appealed',
]);

/**
 * Whether Danbooru's gallery shows a post of a watched search's answer.
 * The JSON lists deleted and banned posts; the gallery hides a deleted
 * one unless the account shows deleted posts or the search names a
 * status, and a banned one from all but approvers (PostPreviewComponent,
 * PostSets::Post#show_deleted?, danbooru/danbooru 03c4210; seen on the
 * site, 2026-12-04). NEW for a hidden post opened "No posts found" (final
 * review R27). A list's items are all shown.
 * @param url The search (watchedSearchUrl).
 * @param user
 * @param post The post's `is_deleted` and `is_banned`.
 */
export function isShownPost(
  url: string,
  user: User,
  post: {deleted: boolean; banned: boolean},
): boolean {
  const {path, params} = parse(url);
  if (!POST_SEARCH_PATTERN.test(path)) return true;
  const statusShown = () =>
    metatagsOf(postQueryOf(params)).some(
      ({name, value}) =>
        (name === 'status' || name === 'is') &&
        STATUSES_SHOWING_DELETED.includes(value.toLowerCase()),
    );
  return (
    (!post.banned || Boolean(user.isApprover)) &&
    (!post.deleted || Boolean(user.showDeletedPosts) || statusShown())
  );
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
 * search (`id:` is outside the tag limit; a search with `or` in brackets
 * first, as `or` binds loosest: `cat or dog id:>N` is `cat or (dog
 * id:>N)`, post_query/parser.rb, danbooru/danbooru 03c4210, final review
 * R26), `search[id_gt]=N` to a list (alongside any `search[id]` of the
 * page's own). From the first page.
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
    const tags = postQueryOf(params).trim();
    const query = /(?:^|\s)or(?:\s|$)/i.test(tags) ? `(${tags})` : tags;
    params.delete('post[tags]');
    params.set('tags', `${query} id:>${seenId}`.trim());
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
