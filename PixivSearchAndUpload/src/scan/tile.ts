import {parseArtworkPage, parsePixivImage} from '../pixiv-url';
import {sameBox} from './geometry';

/** Marks the script's own elements, which scans pass over. */
export const OWN_ATTRIBUTE = 'data-pdsu-own';

/**
 * A thumbnail of an artwork in a list, in any of pixiv's three markups (see
 * the README): a link to the artwork's page that holds its picture.
 */
export interface Tile {
  readonly link: HTMLAnchorElement;
  readonly artworkId: string;
  /**
   * The element the thumbnail's state is shown on: a positioned box the
   * size of the picture.
   */
  readonly cell: HTMLElement;
  /** The picture, once loaded; null while a placeholder stands in. */
  readonly image: HTMLImageElement | null;
  /** The page shown, from 0, when the picture's address names it. */
  readonly page: number | null;
  /** The revision's date, when the picture's address names it. */
  readonly date: string | null;
  readonly ugoira: boolean;
  /** What the tile was read from: a different one means a reused element. */
  readonly signature: string;
}

/**
 * What a link shows now. The touch app keeps elements and changes their
 * addresses when it moves between artworks; the Next.js app swaps a
 * placeholder for the picture once it comes near the screen.
 */
export function tileSignature(
  link: HTMLAnchorElement,
  currentArtworkId: string | null,
): string {
  const pictures = Array.from(
    link.querySelectorAll('img'),
    img => img.getAttribute('src') ?? '',
  );
  const placeholders = link.querySelectorAll('figure').length;
  return [
    currentArtworkId ?? '',
    link.href,
    pictures.join(' '),
    String(placeholders),
  ].join('|');
}

/** Whether an image is a stand-in for one still to load. */
function isPlaceholder(img: HTMLImageElement): boolean {
  const src = img.getAttribute('src') ?? '';
  return src === '' || src.startsWith('data:') || src.startsWith('blob:');
}

/** Whether an element is positioned, so that it can hold the state. */
function isPositioned(element: Element): boolean {
  return getComputedStyle(element).position !== 'static';
}

/**
 * The cell of a thumbnail: of the positioned elements from the picture up to
 * the link's parent, the outermost one that covers the picture exactly. The
 * same element whether the picture or its placeholder is in place.
 */
function findCell(picture: Element, link: HTMLAnchorElement): HTMLElement {
  const target = picture.getBoundingClientRect();
  const stop = link.parentElement;
  let cell: HTMLElement | null = null;
  let nearest: HTMLElement | null = null;
  for (
    let element = picture.parentElement;
    element !== null;
    element = element.parentElement
  ) {
    if (isPositioned(element)) {
      nearest ??= element;
      if (sameBox(element.getBoundingClientRect(), target)) {
        cell = element;
      }
    }
    if (element === stop) {
      break;
    }
  }
  return cell ?? nearest ?? link;
}

/**
 * Reads a link as a thumbnail. Null when it is not one: a link to another
 * kind of page, to the artwork shown on this page (the artwork page shows
 * those itself), or with no picture of an artwork (a title, a profile
 * image).
 *
 * A picture of another artwork is what a reused element shows for a moment,
 * between the touch app changing its link and its picture: the thumbnail is
 * kept, without the picture's page and revision, until the picture follows.
 */
export function readTile(
  link: HTMLAnchorElement,
  currentArtworkId: string | null,
  signature: string,
): Tile | null {
  const artworkId = parseArtworkPage(link.href);
  if (artworkId === null || artworkId === currentArtworkId) {
    return null;
  }
  const images = Array.from(link.querySelectorAll('img'));
  const artworkImages = images.flatMap(img => {
    const named = parsePixivImage(img.getAttribute('src') ?? '');
    return named === null ? [] : [{img, named}];
  });
  const own = artworkImages.find(({named}) => named.artworkId === artworkId);
  const image = own?.img ?? null;
  const named = own?.named ?? null;
  const picture =
    image ??
    artworkImages[0]?.img ??
    images.find(isPlaceholder) ??
    link.querySelector('figure');
  if (picture === null) {
    return null;
  }
  return {
    link,
    artworkId,
    cell: findCell(picture, link),
    image,
    page: named?.page ?? null,
    date: named?.date ?? null,
    ugoira: named?.ugoira ?? false,
    signature,
  };
}
