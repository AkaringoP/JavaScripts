import {parseArtworkPage, parsePixivImage} from '../pixiv-url';
import {MAIN_BOX, readPageInfo} from './tile';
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
/** The main picture of the details view. */
export const MAIN_IN_VIEW = `${VIEW} ${MAIN_PICTURE}`;
/** The like button in its row of reactions (D5: a like looks it up again). */
export const LIKE_BUTTON = `${VIEW} .work-interactions-like`;
/** The pages after "See all", one picture each. */
const PAGES = '.manga-page';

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
  // A page's picture is the image in it that is pixiv's: Upload To Danbooru
  // puts an image of its icon in each page as well.
  const pages = Array.from(view.querySelectorAll(PAGES)).flatMap(page => {
    const picture = Array.from(page.querySelectorAll('img')).find(
      img => parsePixivImage(img.getAttribute('src') ?? '') !== null,
    );
    return picture === undefined ? [] : [picture];
  });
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
    picture: null,
    date: named?.date ?? null,
    pageCount: box === null ? pages.length : readPageInfo(box).pageCount,
    pageOfWork: null,
    signature,
  };
}

/**
 * What the main picture shows now: the artwork of the address and of the
 * picture, and the picture's address.
 */
export function mainSignature(img: Element, currentArtworkId: string): string {
  return [
    currentArtworkId,
    img.getAttribute('data-tx') ?? '',
    img.getAttribute('src') ?? '',
  ].join('|');
}

/**
 * Reads the main picture of the artwork an artwork page shows, which gets
 * an upload button but no bar: the summary shows its state. It stands for
 * the whole work, of one page or of several: until "See all" lists the
 * pages, each with a button of its own, it is the one way to upload the
 * work. Null until it shows that artwork.
 */
export function readMain(
  img: Element,
  currentArtworkId: string,
  signature: string,
): Tile | null {
  const cell = img.closest<HTMLElement>(MAIN_BOX);
  if (img.getAttribute('data-tx') !== currentArtworkId || cell === null) {
    return null;
  }
  const address = img.getAttribute('src') ?? '';
  const named = parsePixivImage(address);
  const own = named?.artworkId === currentArtworkId ? named : null;
  const {pageCount} = readPageInfo(cell);
  // A work of one page is uploaded by its picture, which names the page and
  // its revision; a work of several by its artwork page, all its pages.
  return {
    kind: 'main',
    key: img,
    artworkId: currentArtworkId,
    cell,
    picture: pageCount > 1 ? null : address,
    date: own?.date ?? null,
    pageCount,
    pageOfWork: null,
    signature,
  };
}
