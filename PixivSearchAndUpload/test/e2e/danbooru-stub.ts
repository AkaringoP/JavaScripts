// A stand-in for Danbooru's read API, as far as the userscript uses it.
// It follows the Danbooru source (danbooru/danbooru at bbd9f40) where the
// script depends on the behaviour: what a search returns, in which order,
// how it is paged and limited, and what an error looks like.

/** A post, with every field the userscript may ask for. */
export interface StubPost {
  readonly id: number;
  readonly pixiv_id: number | null;
  readonly source: string;
  readonly is_deleted: boolean;
  readonly is_banned: boolean;
  readonly tag_string_meta: string;
  readonly rating: string;
  readonly score: number;
}

/** What the stub knows: the posts on the site and who is asking. */
export interface DanbooruData {
  readonly posts: readonly StubPost[];
  /** The search-term limit of the account: 2 logged out, 3 for a Member. */
  readonly tagLimit?: number;
  /** The body of /profile.json. Logged out when left out. */
  readonly profile?: Readonly<Record<string, unknown>>;
}

/** An HTTP answer. */
export interface StubAnswer {
  readonly status: number;
  readonly body: string;
}

/** PostSets::Post::MAX_PER_PAGE. */
const MAX_PER_PAGE = 200;
/** Danbooru.config.posts_per_page. */
const DEFAULT_PER_PAGE = 20;
/** RangeParser::MAX_ITEMS: a longer list matches nothing. */
const MAX_LIST_ITEMS = 1000;
/** Metatags that do not count against the search-term limit. */
const FREE_METATAGS = new Set(['status', 'pixiv', 'pixiv_id', 'limit', 'id']);

const ANONYMOUS = {id: null, name: 'Anonymous', level: 0, tag_query_limit: 2};

/** Danbooru's JSON for a failed request. */
function failure(status: number, error: string, message: string): StubAnswer {
  return {status, body: JSON.stringify({success: false, error, message})};
}

/** The search terms of a "tags" parameter, split as Danbooru does. */
function terms(tags: string): string[] {
  return tags.split(/\s+/).filter(term => term !== '');
}

/**
 * Whether a post matches "pixiv:<list>". A list longer than Danbooru allows,
 * or with an item that is not a number, matches nothing.
 */
function pixivMatcher(list: string): (post: StubPost) => boolean {
  const items = list.split(',');
  if (items.length > MAX_LIST_ITEMS || !items.every(i => /^\d+$/.test(i))) {
    return () => false;
  }
  const ids = new Set(items.map(Number));
  return post => post.pixiv_id !== null && ids.has(post.pixiv_id);
}

/** The posts of one page, newest first, as Danbooru pages them. */
function page(
  posts: readonly StubPost[],
  pageParam: string,
  limit: number,
): readonly StubPost[] {
  const sorted = [...posts].sort((a, b) => b.id - a.id);
  const before = /^b(\d+)$/.exec(pageParam);
  if (before !== null) {
    const below = Number(before[1]);
    return sorted.filter(post => post.id < below).slice(0, limit);
  }
  const asked = Number.parseInt(pageParam, 10);
  const number = Number.isNaN(asked) ? 1 : Math.max(asked, 1);
  return sorted.slice((number - 1) * limit, number * limit);
}

/** A post reduced to the fields named in "only", or whole without it. */
function pick(post: StubPost, only: string | null): Record<string, unknown> {
  const fields: Record<string, unknown> = {...post};
  if (only === null) {
    return fields;
  }
  const wanted = new Set(only.split(','));
  return Object.fromEntries(
    Object.entries(fields).filter(([name]) => wanted.has(name)),
  );
}

/** Answers GET /posts.json. */
function answerPosts(params: URLSearchParams, data: DanbooruData): StubAnswer {
  const query = terms(params.get('tags') ?? '');
  const counted = query.filter(term => {
    const metatag = /^-?~?(\w+):/.exec(term);
    return metatag === null || !FREE_METATAGS.has(metatag[1] ?? '');
  });
  const tagLimit = data.tagLimit ?? 2;
  if (counted.length > tagLimit) {
    return failure(
      422,
      'PostQuery::TagLimitError',
      `You cannot search for more than ${tagLimit} tags at a time.`,
    );
  }
  let found = data.posts;
  if (!query.includes('status:any')) {
    found = found.filter(post => !post.is_deleted);
  }
  for (const term of query) {
    const pixiv = /^pixiv(?:_id)?:(.*)$/.exec(term);
    if (pixiv !== null) {
      found = found.filter(pixivMatcher(pixiv[1] ?? ''));
    }
  }
  const asked = Number.parseInt(params.get('limit') ?? '', 10);
  const limit = Math.min(
    Math.max(Number.isNaN(asked) ? DEFAULT_PER_PAGE : asked, 1),
    MAX_PER_PAGE,
  );
  const only = params.get('only');
  const shown = page(found, params.get('page') ?? '1', limit);
  return {
    status: 200,
    body: JSON.stringify(shown.map(post => pick(post, only))),
  };
}

/**
 * Answers a GET request to Danbooru.
 * @param url The full address requested.
 * @param data The posts on the site and the account asking.
 */
export function answerDanbooru(url: string, data: DanbooruData): StubAnswer {
  const parsed = new URL(url);
  if (parsed.pathname === '/posts.json') {
    return answerPosts(parsed.searchParams, data);
  }
  if (parsed.pathname === '/profile.json') {
    return {status: 200, body: JSON.stringify(data.profile ?? ANONYMOUS)};
  }
  return failure(404, 'ActionController::RoutingError', 'Not found.');
}

/**
 * The address of an original pixiv image, as Danbooru stores it as a post's
 * source.
 * @param pixivId The number of the artwork on pixiv.
 * @param pageIndex The page, from 0.
 * @param date The revision, "YYYY/MM/DD/hh/mm/ss".
 */
export function pixivSource(
  pixivId: number,
  pageIndex: number,
  date: string,
): string {
  return `https://i.pximg.net/img-original/img/${date}/${String(pixivId)}_p${String(pageIndex)}.png`;
}

/**
 * A post as Danbooru stores one uploaded from pixiv: the source is the
 * original image, with the page in its name.
 * @param id The number of the post on Danbooru.
 * @param pixivId The number of the artwork on pixiv.
 * @param pageIndex The page of the artwork, from 0.
 * @param more Fields to set differently.
 */
export function pixivPost(
  id: number,
  pixivId: number,
  pageIndex = 0,
  more: Partial<StubPost> = {},
): StubPost {
  return {
    id,
    pixiv_id: pixivId,
    source: pixivSource(pixivId, pageIndex, '2024/01/02/03/04/05'),
    is_deleted: false,
    is_banned: false,
    tag_string_meta: 'commentary_request highres',
    rating: 'g',
    score: 0,
    ...more,
  };
}
