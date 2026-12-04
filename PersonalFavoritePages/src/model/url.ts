// Saved URLs: the single gate every one passes (sanitizeUrl), the form the
// UI shows them in, and their page type (PLAN D2, D3, D13). Pure: no DOM,
// no storage (phase 2, T2.4 #2).
import {
  DATA_EXTENSION_PATTERN,
  DENY_RULES,
  ITEM_TYPES,
  NOT_LIST_PATTERN,
  PATH_KEEP_ENCODED,
  PLURAL_PATH_PATTERN,
  POST_DETAIL_PATTERN,
  POST_SEARCH_PATTERN,
  QUERY_KEEP_ENCODED,
  SINGULAR_LIST_PATHS,
  SITE_HOST,
  SITE_ORIGIN,
  STRIPPED_PARAMS,
  TOKEN_PARAMS,
} from '../config';
import type {RejectReason} from '../config';

declare const sanitized: unique symbol;

/**
 * A URL that came out of sanitizeUrl, the only kind ever stored: only
 * sanitizeUrl makes one (T2.5).
 */
export type SanitizedUrl = string & {readonly [sanitized]: true};

/** Result of the save gate: the clean URL, or why there is none. */
export type UrlCheck =
  {ok: true; url: SanitizedUrl} | {ok: false; reason: RejectReason};

/**
 * The single gate every saved URL passes through (PLAN D13): same-site
 * check, deny rules, and clean-up into one canonical form. Query strings
 * are always re-serialized so equal searches compare equal.
 * @param input An absolute URL or a site-relative path.
 */
export function sanitizeUrl(input: unknown): UrlCheck {
  const text = String(
    input === null || input === undefined ? '' : input,
  ).trim();
  if (!text) return {ok: false, reason: 'invalid'};
  let url: URL;
  try {
    url = new URL(text, SITE_ORIGIN);
  } catch {
    return {ok: false, reason: 'invalid'};
  }
  if (url.protocol === 'http:' && url.host === SITE_HOST) {
    url.protocol = 'https:';
  }
  // The scheme as well: a blob: URL made on the site has the site's
  // origin, yet is no Danbooru page (Resolved 60).
  if (url.protocol !== 'https:' || url.origin !== SITE_ORIGIN) {
    return {ok: false, reason: 'external'};
  }
  if (TOKEN_PARAMS.some(name => url.searchParams.has(name))) {
    return {ok: false, reason: 'token'};
  }
  // One canonical path for '/wiki_pages/help:home' and
  // '/wiki_pages/help%3Ahome' (the setter re-encodes what it must).
  url.pathname = decodeReadable(url.pathname, PATH_KEEP_ENCODED);
  const path = routedPath(url.pathname);
  const rule = DENY_RULES.find(
    ({pattern, except}) => pattern.test(path) && !(except && except.test(path)),
  );
  if (rule) return {ok: false, reason: rule.reason};

  const isPostDetail = POST_DETAIL_PATTERN.test(url.pathname);
  const kept = [...url.searchParams].filter(
    ([name, value]) =>
      !STRIPPED_PARAMS.has(name) &&
      !(isPostDetail && name === 'q') &&
      !(name.startsWith('search[') && value.trim() === ''),
  );
  url.search = new URLSearchParams(kept).toString();
  url.hash = '';
  url.username = '';
  url.password = '';
  return {ok: true, url: url.href as SanitizedUrl};
}

/**
 * The path Danbooru's router reads for a URL path: doubled slashes made
 * one, trailing slashes and a final format extension (`.html`, `.json`)
 * dropped, as Rails does before matching a route (final review R13).
 * Used for the save-scope rules only: the saved URL keeps its own form.
 * @param pathname A URL's pathname.
 */
export function routedPath(pathname: string): string {
  const path = pathname
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '')
    // Rails reads any last `.x` as the format, `-` and all (pre-release
    // check P11: `/logout.x-y` got past `[A-Za-z0-9]`).
    .replace(/\.[^/.]+$/, '');
  return path || '/';
}

/**
 * Decodes percent-escapes so a URL part reads naturally, except the
 * characters in `keepEncoded`.
 * @param keepEncoded A global character-class pattern.
 */
export function decodeReadable(text: string, keepEncoded: RegExp): string {
  return text.replace(/(?:%[0-9A-Fa-f]{2})+/g, run => {
    try {
      return decodeURIComponent(run).replace(keepEncoded, char =>
        encodeURIComponent(char),
      );
    } catch {
      return run; // Not valid UTF-8: leave it as it was.
    }
  });
}

/**
 * @param text
 * @return Its length in a query string as URLSearchParams writes it (form
 *     encoding: `(` is `%28`, a comma `%2C`, a space `+`), for requests
 *     batched to fit an address.
 */
export function queryLength(text: string): number {
  return new URLSearchParams({q: text}).toString().length - 2;
}

/**
 * The site-relative "internal link" form of a saved URL, as shown in the
 * UI (e.g. /posts?tags=user:AkaringoP). Feeding it back to sanitizeUrl
 * gives the same saved URL.
 * @param url An absolute same-site URL.
 */
export function toSitePath(url: string): string {
  const {pathname, search} = new URL(url, SITE_ORIGIN);
  return (
    decodeReadable(pathname, PATH_KEEP_ENCODED) +
    decodeReadable(search, QUERY_KEEP_ENCODED)
  );
}

/**
 * Type of a saved URL: 'api', a single-record type (ITEM_TYPES),
 * 'post-search', 'list' (search results and other index pages) or
 * 'other' (PLAN D3, Resolved 24).
 * @param url An absolute or site-relative URL.
 */
export function classify(url: string): string {
  const {pathname, searchParams} = new URL(url, SITE_ORIGIN);
  if (DATA_EXTENSION_PATTERN.test(pathname)) return 'api';
  const path = pathname.replace(/\/+$/, '') || '/';
  const item = ITEM_TYPES.find(([, pattern]) => pattern.test(path));
  if (item) return item[0];
  if (POST_SEARCH_PATTERN.test(path)) return 'post-search';
  const hasSearch = [...searchParams.keys()].some(name =>
    name.startsWith('search['),
  );
  const isIndex =
    SINGULAR_LIST_PATHS.has(path) ||
    (PLURAL_PATH_PATTERN.test(path) && !NOT_LIST_PATTERN.test(path));
  return hasSearch || isIndex ? 'list' : 'other';
}
