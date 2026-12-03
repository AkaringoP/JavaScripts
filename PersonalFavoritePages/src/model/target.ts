// What a saved address points at, for feature B's daily checks: a
// numbered record (post, pool, forum topic or post, comment, artist,
// bulk update request) or, for a wiki page, its tag.
import {
  MAX_RECORD_ID,
  TARGET_PATTERNS,
  WIKI_PAGE_PATTERN,
  type TargetKind,
} from '../config';

export type Target =
  {kind: 'tag'; key: string} | {kind: Exclude<TargetKind, 'tag'>; key: number};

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
