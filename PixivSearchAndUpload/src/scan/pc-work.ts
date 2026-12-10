import {parsePixivImage} from '../pixiv-url';
import type {PixivImage} from '../pixiv-url';
import {readPageInfo} from './tile';
import type {Tile} from './tile';

// The desktop's artwork page (see the README's desktop markup): its
// pictures in a figure, each a link to its original, and below the figure
// a row of reactions that holds the bookmark button.

/** The pictures of the artwork, each a link to its original. */
export const PC_PICTURE_LINKS =
  'main figure a[href*="/img-original/"]:not([data-page])';
/** A ugoira, played on a canvas: the figure has no picture of it. */
export const PC_UGOIRA = 'main figure canvas';
/** The bookmark button of the row of reactions under the figure. */
export const PC_BOOKMARK = 'main .gtm-main-bookmark';
/** The pages of the viewer a click on a picture opens. */
export const PC_VIEWED = 'a[data-page][href*="/img-original/"]';

/** The picture of a link: the image in it that names a page of the work. */
function pictureOf(
  link: Element,
  artworkId: string,
): {readonly img: Element; readonly named: PixivImage} | null {
  for (const img of link.querySelectorAll('img')) {
    const named = parsePixivImage(img.getAttribute('src') ?? '');
    if (named?.artworkId === artworkId && named.page !== null) {
      return {img, named};
    }
  }
  return null;
}

/** The figure of an artwork page's pictures, around an element. */
function figureOf(element: Element): HTMLElement | null {
  return element.closest<HTMLElement>('main figure');
}

/** What a picture of the artwork page shows now. */
export function pcPictureSignature(
  link: Element,
  currentArtworkId: string,
  pictures: number,
): string {
  return [
    currentArtworkId,
    pictures,
    link.getAttribute('href') ?? '',
    ...Array.from(
      link.querySelectorAll('img'),
      img => img.getAttribute('src') ?? '',
    ),
  ].join('|');
}

/**
 * Reads a picture of a desktop artwork page. Its link names the original,
 * which is what an upload of that page takes.
 *
 * A work of several pages shows its first picture until its pages are
 * shown: that picture stands for the whole work, as the main picture does
 * on a phone. Once more than one is shown, each is its page. A work of one
 * page is its picture. Null until the picture names a page of the artwork
 * of the address. `pictures` is how many pictures the figure shows.
 */
export function readPcPicture(
  link: HTMLAnchorElement,
  currentArtworkId: string,
  signature: string,
  pictures: number,
): Tile | null {
  const found = pictureOf(link, currentArtworkId);
  const original = parsePixivImage(link.getAttribute('href') ?? '');
  const figure = figureOf(link);
  if (
    found === null ||
    figure === null ||
    original?.artworkId !== currentArtworkId
  ) {
    return null;
  }
  const {pageCount} = readPageInfo(figure, false);
  const whole = pageCount > 1 && pictures <= 1;
  return {
    kind: whole || pageCount <= 1 ? 'main' : 'page',
    key: link,
    artworkId: currentArtworkId,
    cell: link,
    picture: whole ? null : link.href,
    date: found.named.date,
    pageCount,
    pageOfWork: whole || pageCount <= 1 ? null : found.named.page,
    signature,
  };
}

/** What a ugoira's canvas shows now. */
export function pcUgoiraSignature(
  canvas: Element,
  currentArtworkId: string,
): string {
  return [
    currentArtworkId,
    canvas.closest('[data-ga4-entity-id]')?.getAttribute('data-ga4-entity-id'),
  ].join('|');
}

/**
 * Reads a ugoira's canvas on a desktop artwork page: it stands for the
 * whole work, which an upload must take (a frame alone uploads as a still).
 * Null while the page root names another artwork than the address.
 */
export function readPcUgoira(
  canvas: HTMLElement,
  currentArtworkId: string,
  signature: string,
): Tile | null {
  const root = canvas
    .closest('[data-ga4-entity-id]')
    ?.getAttribute('data-ga4-entity-id');
  const cell = canvas.parentElement;
  if (
    cell === null ||
    (root !== undefined &&
      root !== null &&
      root !== `illust/${currentArtworkId}`)
  ) {
    return null;
  }
  return {
    kind: 'main',
    key: canvas,
    artworkId: currentArtworkId,
    cell,
    picture: null,
    date: null,
    pageCount: 1,
    pageOfWork: null,
    signature,
  };
}

/** The figure whose row of reactions holds a bookmark button. */
function viewOf(
  bookmark: Element,
): {readonly figure: HTMLElement; readonly cell: HTMLElement} | null {
  for (
    let cell = bookmark.parentElement;
    cell?.parentElement !== null && cell !== null;
    cell = cell.parentElement
  ) {
    const figure =
      cell.parentElement.querySelector<HTMLElement>(':scope > figure');
    if (figure !== null) {
      return {figure, cell};
    }
  }
  return null;
}

/** What the summary of a desktop artwork page stands for now. */
export function pcSummarySignature(
  bookmark: Element,
  currentArtworkId: string,
): string {
  const view = viewOf(bookmark);
  return [
    currentArtworkId,
    ...Array.from(
      view?.figure.querySelectorAll('img, canvas') ?? [],
      picture => picture.getAttribute('src') ?? picture.tagName,
    ),
  ].join('|');
}

/**
 * Reads the summary of a desktop artwork page, which goes between the
 * figure and the row of reactions. Its pages are counted by the counter
 * on the figure ("1" "/8"), or are one without it. Null until the figure
 * shows the artwork of the address.
 */
export function readPcSummary(
  bookmark: HTMLElement,
  currentArtworkId: string,
  signature: string,
): Tile | null {
  const view = viewOf(bookmark);
  if (view === null) {
    return null;
  }
  const {figure, cell} = view;
  const links = Array.from(figure.querySelectorAll(PC_PICTURE_LINKS));
  const named = links
    .map(link => pictureOf(link, currentArtworkId))
    .find(found => found !== null);
  const ugoira = figure.querySelector('canvas') !== null;
  if (named === undefined && !ugoira) {
    return null;
  }
  return {
    kind: 'summary',
    key: bookmark,
    artworkId: currentArtworkId,
    cell,
    picture: null,
    date: named?.named.date ?? null,
    pageCount: ugoira ? 1 : readPageInfo(figure, false).pageCount,
    pageOfWork: null,
    signature,
  };
}

/** What a page of the desktop viewer shows now. */
export function pcViewedSignature(
  link: Element,
  currentArtworkId: string,
): string {
  return [currentArtworkId, link.getAttribute('href') ?? ''].join('|');
}

/**
 * Reads a page of the desktop viewer: its link names the page's original,
 * which its upload button uploads. Null unless it is a page of the artwork
 * of the address. `pageCount` is the work's pages, as the artwork page
 * said, if known.
 */
export function readPcViewed(
  link: HTMLAnchorElement,
  currentArtworkId: string,
  signature: string,
  pageCount: number | null,
): Tile | null {
  const named = parsePixivImage(link.getAttribute('href') ?? '');
  if (named?.artworkId !== currentArtworkId || named.page === null) {
    return null;
  }
  return {
    kind: 'viewed',
    key: link,
    artworkId: currentArtworkId,
    cell: link,
    picture: link.href,
    date: named.date,
    pageCount: pageCount ?? named.page + 1,
    pageOfWork: named.page,
    signature,
  };
}
