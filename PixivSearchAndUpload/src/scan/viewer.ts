import {parsePixivImage} from '../pixiv-url';
import type {Tile} from './tile';

/**
 * The touch app's zoom viewer ("#big_<page>"): one picture of the artwork
 * shown, which a tap on the picture opens. It takes the place of the
 * details view.
 */
const ZOOM = '.illust-details-big';
/** The picture it shows, by the address of its original file. */
export const ZOOMED_PICTURE = `${ZOOM} img.scaled-image`;
/** Its controls, along the bottom of the screen. */
export const ZOOM_CONTROLS = `${ZOOM} .zoom-controls`;
/**
 * The touch app's vertical viewer ("#manga"): the pages of a work of
 * several, one under the other.
 */
const PAGES = '#manga-viewer';
/** The box of each of its pages, which holds the page's pictures. */
export const VIEWED_PAGES = `${PAGES} .page-container`;

/** What the zoom viewer shows now, and what is known of the work's pages. */
export function zoomedSignature(
  img: Element,
  currentArtworkId: string,
  pageCount: number | null,
): string {
  return [
    currentArtworkId,
    img.getAttribute('src') ?? '',
    pageCount ?? '',
  ].join('|');
}

/**
 * Reads the picture in the zoom viewer, which the round button stands for.
 * Null until it shows the artwork of the address.
 *
 * It stands for its page of the work, and for the whole work when the work
 * is known to have one page. The viewer itself does not say how many pages
 * there are: `pageCount` is what the artwork page said before the viewer
 * took its place, or null.
 */
export function readZoomed(
  img: Element,
  currentArtworkId: string,
  signature: string,
  pageCount: number | null,
): Tile | null {
  const cell = img.closest<HTMLElement>(ZOOM);
  const address = img.getAttribute('src') ?? '';
  const named = parsePixivImage(address);
  if (cell === null || named?.artworkId !== currentArtworkId) {
    return null;
  }
  const page = pageCount === 1 ? null : named.page;
  return {
    kind: 'zoomed',
    key: img,
    artworkId: currentArtworkId,
    cell,
    picture: address,
    date: named.date,
    pageCount: pageCount ?? (page ?? 0) + 1,
    pageOfWork: page,
    signature,
  };
}

/** The pictures in the box of a page of the vertical viewer. */
function addressesOf(container: Element): string[] {
  return Array.from(
    container.querySelectorAll('img'),
    img => img.getAttribute('src') ?? '',
  );
}

/** What a page of the vertical viewer shows now. */
export function viewedSignature(
  container: Element,
  currentArtworkId: string,
): string {
  return [currentArtworkId, ...addressesOf(container)].join('|');
}

/**
 * Reads a page of the vertical viewer, which gets an upload button for
 * that page and no bar. Its box holds the page's sample and, once loaded,
 * its original: the first of them in the box is the one uploaded. Null
 * until one names a page of the artwork of the address.
 */
export function readViewed(
  container: HTMLElement,
  currentArtworkId: string,
  signature: string,
): Tile | null {
  const found = addressesOf(container)
    .map(address => ({address, named: parsePixivImage(address)}))
    .find(({named}) => named?.artworkId === currentArtworkId);
  const page = found?.named?.page ?? null;
  if (found === undefined || page === null) {
    return null;
  }
  return {
    kind: 'viewed',
    key: container,
    artworkId: currentArtworkId,
    cell: container,
    picture: found.address,
    date: found.named?.date ?? null,
    pageCount:
      container.closest(PAGES)?.querySelectorAll(VIEWED_PAGES).length ?? 1,
    pageOfWork: page,
    signature,
  };
}
