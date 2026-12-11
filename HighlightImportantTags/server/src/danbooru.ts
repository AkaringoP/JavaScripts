/**
 * @fileoverview The Worker's read-only requests to Danbooru.
 *
 * Every request goes through `fetch` passed in, so tests can answer for
 * Danbooru. A Cloudflare challenge, a 429, a 5xx, a timeout and an answer of
 * the wrong shape all count as "unavailable"; callers answer
 * `502 danbooru_unavailable` for it.
 */

export const DANBOORU_ORIGIN = 'https://danbooru.donmai.us';

/** The script's version this Worker was last changed with. */
export const VERSION = '0.3.6';

/**
 * Danbooru asks programs on hosting providers to name their operator's
 * account as `user #<id>` in the user agent (nonamethanks, forum, 2026).
 */
export function userAgent(operatorId: number): string {
  return `HighlightImportantTags/${VERSION}; user #${operatorId}`;
}
const TIMEOUT_MS = 8000;

export type Fetched<T> =
  | {ok: true; value: T}
  | {ok: false; reason: 'not_found' | 'forbidden' | 'unavailable'};

export interface DanbooruPost {
  id: number;
  uploader_id: number;
  tag_string: string;
}

export interface DanbooruDmail {
  id: number;
  owner_id: number;
  from_id: number;
  to_id: number;
  body: string;
  created_at: string;
}

export interface DanbooruUser {
  id: number;
  created_at: string;
  is_banned: boolean;
}

export interface Danbooru {
  getPost(id: number): Promise<Fetched<DanbooruPost>>;
  getDmail(id: number, key: string): Promise<Fetched<DanbooruDmail>>;
  getUser(id: number): Promise<Fetched<DanbooruUser>>;
}

type Fields = Record<string, unknown>;

const isObject = (v: unknown): v is Fields =>
  typeof v === 'object' && v !== null;
const isId = (v: unknown) => Number.isSafeInteger(v) && (v as number) > 0;
const isDate = (v: unknown) =>
  typeof v === 'string' && Number.isFinite(Date.parse(v));

function isPost(v: unknown): v is DanbooruPost {
  return (
    isObject(v) &&
    isId(v.id) &&
    isId(v.uploader_id) &&
    typeof v.tag_string === 'string'
  );
}

function isDmail(v: unknown): v is DanbooruDmail {
  return (
    isObject(v) &&
    [v.id, v.owner_id, v.from_id, v.to_id].every(isId) &&
    typeof v.body === 'string' &&
    isDate(v.created_at)
  );
}

function isUser(v: unknown): v is DanbooruUser {
  return (
    isObject(v) &&
    isId(v.id) &&
    isDate(v.created_at) &&
    typeof v.is_banned === 'boolean'
  );
}

export function danbooruClient(
  fetchFn: typeof fetch,
  operatorId: number,
): Danbooru {
  async function get<T>(
    path: string,
    isShape: (v: unknown) => v is T,
  ): Promise<Fetched<T>> {
    try {
      const res = await fetchFn(`${DANBOORU_ORIGIN}${path}`, {
        headers: {
          'User-Agent': userAgent(operatorId),
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) {
        const value: unknown = await res.json();
        return isShape(value)
          ? {ok: true, value}
          : {ok: false, reason: 'unavailable'};
      }
      if (
        res.headers.has('cf-mitigated') ||
        res.status === 429 ||
        res.status >= 500
      ) {
        return {ok: false, reason: 'unavailable'};
      }
      if (res.status === 404) return {ok: false, reason: 'not_found'};
      return {ok: false, reason: 'forbidden'};
    } catch {
      return {ok: false, reason: 'unavailable'};
    }
  }

  return {
    getPost: id =>
      get(`/posts/${id}.json?only=id,uploader_id,tag_string`, isPost),
    getDmail: (id, key) =>
      get(
        `/dmails/${id}.json?key=${encodeURIComponent(key)}&only=id,owner_id,from_id,to_id,body,created_at`,
        isDmail,
      ),
    getUser: id =>
      get(`/users/${id}.json?only=id,created_at,is_banned`, isUser),
  };
}
