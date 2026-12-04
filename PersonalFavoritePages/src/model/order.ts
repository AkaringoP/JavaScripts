// List ordering (phase 2, T2.4 #8).
import {WATCH_LIMIT} from '../config';
import {classify, toSitePath} from './url';
import {isPinned, isWatched} from './record';
import type {PageRecord} from './record';

/**
 * Remembers the results of a function of the URL alone. The list page
 * filters on every key press and sorts by type with one call per
 * comparison; with 10,000 saved pages, parsing each URL every time took
 * 0.4 s per type sort on a PC and 2-3 s at phone speed (measured
 * 2026-12-02).
 * @param fn Must depend on the URL only.
 */
export function memoByUrl(
  fn: (url: string) => string,
): (url: string) => string {
  const cache = new Map<string, string>();
  return (url: string) => {
    let value = cache.get(url);
    if (value === undefined) {
      value = fn(url);
      cache.set(url, value);
    }
    return value;
  };
}

/** classify, remembered per URL for sorting. */
export const typeOfUrl = memoByUrl(classify);

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/** The fields an order reads. */
type SortableRecord = Pick<
  PageRecord,
  'sortOrder' | 'createdAt' | 'title' | 'url' | 'pinned'
>;

/**
 * Orders pages for display: pinned pages first in every order, then the
 * rest, each part sorted on its own (Resolved 52). The custom order has a
 * single direction: a reversed view of an order you arrange by hand only
 * confuses (PLAN D8).
 * @param pages
 * @param mode A SORT_MODES value.
 * @param dir 'asc' or 'desc'.
 * @return A new array.
 */
export function sortPages<T extends SortableRecord>(
  pages: readonly T[],
  mode: string,
  dir: string,
): T[] {
  const sign = dir === 'desc' ? -1 : 1;
  const comparators: Record<
    string,
    (a: SortableRecord, b: SortableRecord) => number
  > = {
    custom: (a, b) => a.sortOrder - b.sortOrder || b.createdAt - a.createdAt,
    created: (a, b) => sign * (a.createdAt - b.createdAt),
    title: (a, b) => sign * collator.compare(a.title, b.title),
    type: (a, b) =>
      sign * collator.compare(typeOfUrl(a.url), typeOfUrl(b.url)) ||
      collator.compare(a.title, b.title),
  };
  const compare = comparators[mode] || comparators.custom;
  return [...pages].sort(
    (a, b) => Number(isPinned(b)) - Number(isPinned(a)) || compare(a, b),
  );
}

/** toSitePath, remembered per URL for filtering. */
const sitePathOfUrl = memoByUrl(toSitePath);

/**
 * @param pages
 * @param query Matched against title, memo and internal link.
 */
export function filterPages<
  T extends Pick<PageRecord, 'title' | 'memo' | 'url'>,
>(pages: T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return pages;
  return pages.filter(page =>
    [page.title, page.memo, sitePathOfUrl(page.url)].some(text =>
      text.toLowerCase().includes(needle),
    ),
  );
}

/**
 * The watched pages, as their checks take them (feature C): the first
 * WATCH_LIMIT in the custom order are asked about; the rest, which only
 * a Sync can bring, are not.
 * @param pages
 * @return Both parts, in the custom order.
 */
export function splitWatched<
  T extends SortableRecord & Pick<PageRecord, 'watch'>,
>(pages: readonly T[]): {checked: T[]; over: T[]} {
  const watched = sortPages(pages, 'custom', 'asc').filter(isWatched);
  return {
    checked: watched.slice(0, WATCH_LIMIT),
    over: watched.slice(WATCH_LIMIT),
  };
}
