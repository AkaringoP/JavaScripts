import {parseArtworkPage, parsePixivImage} from '../pixiv-url';
import {readPageInfo} from './tile';
import type {Tile} from './tile';

/** The touch app's details view of the artwork an artwork page shows. */
const VIEW = '.illust-details-view';
/**
 * Its row of reactions. The summary goes above the part of the view that
 * holds it, which spans the view's whole width.
 */
export const SUMMARY_ROW = `${VIEW} .work-interactions`;
/** Its main picture, until "See all" replaces it with the pages. */
const MAIN_PICTURE = 'img.work-thumb';
/** The box of the main picture, which holds the page counter ("1/4"). */
const MAIN_BOX = '.work-main-image';
/** The pictures of the pages after "See all". */
const PAGE_PICTURES = '.manga-page img';

/**
 * What the details view shows now: the artwork of the address and of the
 * main picture, and that picture's address, which follows its data-tx when
 * the touch app moves between artworks. Once "See all" has replaced the
 * picture, only the address tells another artwork.
 */
export function summarySignature(
  row: Element,
  currentArtworkId: string,
): string {
  const main = row.closest(VIEW)?.querySelector(MAIN_PICTURE);
  return [
    currentArtworkId,
    main?.getAttribute('data-tx') ?? '',
    main?.getAttribute('src') ?? '',
  ].join('|');
}

/**
 * Reads the summary of the artwork an artwork page shows, above its row of
 * reactions. Null until the details view shows that artwork: the touch app
 * changes the address before its elements when it moves between artworks.
 *
 * The page count comes from the counter on the main picture, or, once "See
 * all" has replaced it, from the pages listed.
 */
export function readSummary(
  row: HTMLElement,
  currentArtworkId: string,
  signature: string,
): Tile | null {
  const view = row.closest(VIEW);
  const cell = Array.from(view?.children ?? []).find(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.contains(row),
  );
  if (view === null || cell === undefined) {
    return null;
  }
  const main = view.querySelector(MAIN_PICTURE);
  const pages = Array.from(view.querySelectorAll(PAGE_PICTURES));
  const shown =
    main === null
      ? pages.map(img => parseArtworkPage(img.closest('a')?.href ?? ''))
      : [main.getAttribute('data-tx')];
  if (shown.length === 0 || shown.some(id => id !== currentArtworkId)) {
    return null;
  }
  const named = [...(main === null ? [] : [main]), ...pages]
    .map(img => parsePixivImage(img.getAttribute('src') ?? ''))
    .find(image => image?.artworkId === currentArtworkId);
  const box = view.querySelector<HTMLElement>(MAIN_BOX);
  return {
    kind: 'summary',
    key: row,
    artworkId: currentArtworkId,
    cell,
    date: named?.date ?? null,
    pageCount: box === null ? pages.length : readPageInfo(box).pageCount,
    pageOfWork: null,
    signature,
  };
}
