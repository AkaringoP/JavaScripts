import {parsePixivImage} from '../pixiv-url';

/** How a request ended, as the userscript manager reported it. */
export type FetchResult =
  | {readonly kind: 'response'; readonly status: number; readonly text: string}
  | {readonly kind: 'network'}
  | {readonly kind: 'timeout'};

/** Why a lookup failed. */
export type FailureReason =
  /** No answer: offline, refused connection, aborted. */
  | 'network'
  | 'timeout'
  /** A 5xx. */
  | 'server'
  /** A 2xx that is not a list of posts: a maintenance page, for one. */
  | 'bad-response'
  /** 401 or 403. Danbooru sends neither for a search: Cloudflare does. */
  | 'blocked'
  /** 429. */
  | 'rate-limited'
  /** Any other 4xx: the request itself is wrong. */
  | 'client'
  /** Danbooru's search-term limit, which pixiv: and status: should not reach. */
  | 'tag-limit'
  /** Even a small batch had more posts than the pages read hold. */
  | 'too-many-posts';

/** A post, reduced to what judging an artwork needs. */
export interface PostSummary {
  readonly id: number;
  /** The page of the artwork, from 0. Null when the source names none. */
  readonly page: number | null;
  /** The revision's date, "YYYY/MM/DD/hh/mm/ss". Null when the source has none. */
  readonly date: string | null;
  /** Whether the source is a ugoira's. */
  readonly ugoira: boolean;
  readonly deleted: boolean;
  readonly banned: boolean;
  /** Tagged has_bad_revision: the artwork was revised after this post. */
  readonly badRevision: boolean;
  /** The rating's letter (g, s, q, e); null when the answer has none. */
  readonly rating: string | null;
  /** The score; null when the answer has none. */
  readonly score: number | null;
}

/** A post and the artwork it was found for. */
export interface FoundPost {
  readonly artworkId: string;
  readonly post: PostSummary;
}

/** One page of a search. */
export interface PostPage {
  /** Posts on the page, readable or not: a full page means there is more. */
  readonly count: number;
  /** The lowest post ID on the page, where the next page starts below. */
  readonly lowestId: number | null;
  /** The posts that could be read, in the order Danbooru sent them. */
  readonly found: readonly FoundPost[];
}

/** What a request came to. */
export type Outcome =
  | {readonly kind: 'posts'; readonly page: PostPage}
  | {
      readonly kind: 'failure';
      readonly reason: FailureReason;
      /** Whether to ask once more at once: 5xx, network error, timeout. */
      readonly retryNow: boolean;
    };

/** Failures that may pass by themselves, and are tried again later. */
const TRANSIENT: ReadonlySet<FailureReason> = new Set<FailureReason>([
  'network',
  'timeout',
  'server',
  'bad-response',
]);

/** Whether a failure is tried again after a while. */
export function isTransient(reason: FailureReason): boolean {
  return TRANSIENT.has(reason);
}

/** A field of an object of unknown shape. */
function field(value: object, name: string): unknown {
  return Object.prototype.hasOwnProperty.call(value, name)
    ? (Reflect.get(value, name) as unknown)
    : undefined;
}

/** The post's ID, when the item has one. */
function idOf(item: unknown): number | null {
  if (typeof item !== 'object' || item === null) {
    return null;
  }
  const id = field(item, 'id');
  return typeof id === 'number' && Number.isInteger(id) ? id : null;
}

/**
 * Reads one item of posts.json. Null when it is not a post found by its
 * pixiv ID with a source.
 */
function readPost(item: unknown): FoundPost | null {
  const id = idOf(item);
  if (id === null || typeof item !== 'object' || item === null) {
    return null;
  }
  const pixivId = field(item, 'pixiv_id');
  const source = field(item, 'source');
  if (typeof pixivId !== 'number' || typeof source !== 'string') {
    return null;
  }
  const meta = field(item, 'tag_string_meta');
  const rating = field(item, 'rating');
  const score = field(item, 'score');
  const image = parsePixivImage(source);
  return {
    artworkId: String(pixivId),
    post: {
      id,
      page: image?.page ?? null,
      date: image?.date ?? null,
      ugoira: image?.ugoira ?? false,
      deleted: field(item, 'is_deleted') === true,
      banned: field(item, 'is_banned') === true,
      badRevision:
        typeof meta === 'string' &&
        meta.split(' ').includes('has_bad_revision'),
      rating: typeof rating === 'string' ? rating : null,
      score: typeof score === 'number' ? score : null,
    },
  };
}

/** Reads a page of posts.json. */
function readPage(items: readonly unknown[]): PostPage {
  const ids = items.map(idOf).filter(id => id !== null);
  return {
    count: items.length,
    lowestId: ids.length === 0 ? null : Math.min(...ids),
    found: items.map(readPost).filter(post => post !== null),
  };
}

/** The parsed body, or undefined when it is not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Sorts the answer to a posts.json request into posts or a failure. */
export function classifyResponse(result: FetchResult): Outcome {
  if (result.kind === 'network' || result.kind === 'timeout') {
    return {kind: 'failure', reason: result.kind, retryNow: true};
  }
  const {status} = result;
  const body = parseJson(result.text);
  if (status === 0) {
    return {kind: 'failure', reason: 'network', retryNow: true};
  }
  if (status >= 200 && status < 300) {
    return Array.isArray(body)
      ? {kind: 'posts', page: readPage(body)}
      : {kind: 'failure', reason: 'bad-response', retryNow: false};
  }
  if (status >= 500) {
    return {kind: 'failure', reason: 'server', retryNow: true};
  }
  if (status === 401 || status === 403) {
    return {kind: 'failure', reason: 'blocked', retryNow: false};
  }
  if (status === 429) {
    return {kind: 'failure', reason: 'rate-limited', retryNow: false};
  }
  if (status >= 400) {
    const error =
      typeof body === 'object' && body !== null
        ? field(body, 'error')
        : undefined;
    const reason =
      error === 'PostQuery::TagLimitError' ? 'tag-limit' : 'client';
    return {kind: 'failure', reason, retryNow: false};
  }
  return {kind: 'failure', reason: 'bad-response', retryNow: false};
}
