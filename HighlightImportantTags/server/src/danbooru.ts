/**
 * @fileoverview The Worker's read-only requests to Danbooru.
 *
 * Every request goes through `fetch` passed in, so tests can answer for
 * Danbooru. A Cloudflare challenge, a 5xx or a timeout all count as
 * "unavailable"; callers answer `502 danbooru_unavailable` for it.
 */

export const DANBOORU_ORIGIN = 'https://danbooru.donmai.us';

/**
 * Danbooru asks programs on hosting providers to name their operator's
 * account as `user #<id>` in the user agent (nonamethanks, forum, 2026).
 */
export function userAgent(operatorId: number): string {
  return `HighlightImportantTags/0.1.0; user #${operatorId}`;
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

export function danbooruClient(
  fetchFn: typeof fetch,
  operatorId: number,
): Danbooru {
  async function get<T>(path: string): Promise<Fetched<T>> {
    try {
      const res = await fetchFn(`${DANBOORU_ORIGIN}${path}`, {
        headers: {
          'User-Agent': userAgent(operatorId),
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return {ok: true, value: (await res.json()) as T};
      if (res.headers.has('cf-mitigated') || res.status >= 500) {
        return {ok: false, reason: 'unavailable'};
      }
      if (res.status === 404) return {ok: false, reason: 'not_found'};
      return {ok: false, reason: 'forbidden'};
    } catch {
      return {ok: false, reason: 'unavailable'};
    }
  }

  return {
    getPost: id => get(`/posts/${id}.json?only=id,uploader_id,tag_string`),
    getDmail: (id, key) =>
      get(
        `/dmails/${id}.json?key=${encodeURIComponent(key)}&only=id,owner_id,from_id,to_id,body,created_at`,
      ),
    getUser: id => get(`/users/${id}.json?only=id,created_at,is_banned`),
  };
}
