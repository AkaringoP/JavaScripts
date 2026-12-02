// The list page's number in the address (phase 2, T2.4 #10; Resolved 30).

/** @return The list page number in the address (?page=), or 1. */
export function pageNumberFromUrl(): number {
  const value = Number(new URL(location.href).searchParams.get('page'));
  return Number.isSafeInteger(value) && value > 0 ? value : 1;
}

/**
 * @param pageNumber
 * @return The list address for that page; page 1 has no param.
 */
export function listPageHref(pageNumber: number): string {
  const url = new URL(location.href);
  if (pageNumber > 1) {
    url.searchParams.set('page', String(pageNumber));
  } else {
    url.searchParams.delete('page');
  }
  return url.pathname + url.search;
}
