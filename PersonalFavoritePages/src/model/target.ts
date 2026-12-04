// What a saved address points at, for feature B's daily checks: a
// numbered record (post, pool, forum topic or post, comment, artist,
// bulk update request) or, for a wiki page, its tag.
import {
  MAX_RECORD_ID,
  TARGET_PATTERNS,
  WIKI_PAGE_PATH,
  WIKI_PAGE_PATTERN,
  type TargetKind,
} from '../config';

export type Target =
  {kind: 'tag'; key: string} | {kind: Exclude<TargetKind, 'tag'>; key: number};

/**
 * The tag a wiki page's address names, read as Danbooru reads it
 * (WikiPage.find_by_id_or_title and normalize_title, danbooru/danbooru
 * 03c4210; final review R29): digits alone are the page's id, not a
 * title (a tag of digits is linked as `~300`, wikiPathOf); a title is
 * lower case, without a `~` in front, its spaces one underscore and none
 * at either end.
 * @param url A sanitized URL.
 * @return The tag; empty for a page by id and for other pages.
 */
export function wikiTagOf(url: string): string {
  const match = WIKI_PAGE_PATTERN.exec(new URL(url).pathname);
  if (!match) return '';
  let title: string;
  try {
    title = decodeURIComponent(match[1]);
  } catch {
    return '';
  }
  if (/^\d+$/.test(title)) return '';
  return title
    .toLowerCase()
    .replace(/^~/, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * @param tag A tag name.
 * @return The path Danbooru links the tag's wiki page at
 *     (WikiPage#to_param): `~` before a name of digits alone.
 */
export function wikiPathOf(tag: string): string {
  const prefix = /^\d+$/.test(tag) ? '~' : '';
  return `${WIKI_PAGE_PATH}${prefix}${encodeURIComponent(tag)}`;
}

/**
 * @param url A sanitized URL.
 * @return What the page shows, or null for pages the checks do not
 *     cover (searches, lists, users…) and ids no record can have.
 */
export function targetOf(url: string): Target | null {
  const path = new URL(url).pathname.replace(/\/+$/, '');
  for (const [kind, pattern] of TARGET_PATTERNS) {
    const match = pattern.exec(path);
    if (!match) continue;
    const id = Number(match[1]);
    return Number.isSafeInteger(id) && id > 0 && id <= MAX_RECORD_ID
      ? {kind, key: id}
      : null;
  }
  const tag = wikiTagOf(url);
  return tag ? {kind: 'tag', key: tag} : null;
}
