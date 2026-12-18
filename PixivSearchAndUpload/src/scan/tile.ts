import {parseArtworkPage, parsePixivImage} from '../pixiv-url';
import {pageOriginal} from '../upload';
import {sameBox} from './geometry';

/** Marks the script's own elements, which scans pass over. */
export const OWN_ATTRIBUTE = 'data-pdsu-own';

/**
 * What a tile is:
 * - a thumbnail of an artwork in a list, in any of pixiv's three markups
 *   (see the README): a link to the artwork's page that holds its picture;
 * - the main picture of the artwork an artwork page shows;
 * - a page of that artwork, once "See all" lists them;
 * - the summary of that artwork, above its row of reactions;
 * - the picture of that artwork in the zoom viewer;
 * - a page of that artwork in the vertical viewer.
 */
export type TileKind =
  'thumbnail' | 'main' | 'page' | 'summary' | 'zoomed' | 'viewed';

/** Something on the page that shows the state of an artwork. */
export interface Tile {
  readonly kind: TileKind;
  /**
   * The element it is found by: the link of a thumbnail or a page, the
   * picture of a main picture or of the zoom viewer, the row of reactions
   * of a summary, the box of a page of the vertical viewer.
   */
  readonly key: Element;
  readonly artworkId: string;
  /**
   * The element the state is shown on: for a thumbnail, a main picture or a
   * page, a box the size of the picture; for a summary, the part of the
   * details view it goes above, which holds the row of reactions; for the
   * zoom viewer's picture, the viewer (its button is fixed to the screen).
   */
  readonly cell: HTMLElement;
  /**
   * The address of the picture its upload button uploads; null for the
   * whole work (a list thumbnail stands for it).
   */
  readonly picture: string | null;
  /** The revision's date, when the picture's address names it. */
  readonly date: string | null;
  /** Pages of the work: the number on its badge, or 1 without a badge. */
  readonly pageCount: number;
  /**
   * The page it stands for, from 0, when it shows one page of a work (a
   * page after "See all"; the Next.js home feed shows a work's pages in a
   * row, each with a counter "2 /3"); null when it stands for the whole
   * work.
   */
  readonly pageOfWork: number | null;
  /** What the tile was read from: a different one means a reused element. */
  readonly signature: string;
}

/** What a cell's badges say about the work's pages. */
export interface PageInfo {
  readonly pageCount: number;
  readonly pageOfWork: number | null;
}

/** The texts in an element, in order. */
function textsIn(element: HTMLElement): string[] {
  const texts: string[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.textContent?.trim() ?? '';
    if (text !== '') {
      texts.push(text);
    }
  }
  return texts;
}

/** Whether a text is part of a page badge: a number, or "/3". */
function isBadge(text: string): boolean {
  return /^\/?\s*\d+(\s*\/\s*\d+)?$/.test(text);
}

/**
 * Reads the page badges in a cell: a counter ("2" "/3" or "1/4") makes the
 * thumbnail one page of a work, a number alone is the work's page count.
 * The badge for one page is left out by pixiv. Other texts ("R-18") are
 * passed over.
 *
 * With `besides`, a cell without a badge is read beside it: a desktop
 * ranking's link is the picture's box and nothing more, and the badge lies
 * next to the link. Only for such a cell: the touch app's ranking keeps
 * the rank, a number alone, next to its cell.
 */
export function readPageInfo(cell: HTMLElement, besides = false): PageInfo {
  const inside = textsIn(cell);
  // Next to the cell, an element that holds a link is something else: a
  // title, a name.
  const texts =
    inside.some(isBadge) || !besides
      ? inside
      : Array.from(cell.parentElement?.children ?? [])
          .filter(
            sibling =>
              sibling !== cell &&
              sibling instanceof HTMLElement &&
              sibling.querySelector('a') === null,
          )
          .flatMap(sibling =>
            sibling instanceof HTMLElement ? textsIn(sibling) : [],
          );
  for (const [i, text] of texts.entries()) {
    const joined = /^\d+$/.test(text) ? `${text}${texts[i + 1] ?? ''}` : text;
    const counter = /^(\d+)\s*\/\s*(\d+)$/.exec(joined);
    if (counter !== null) {
      return {
        pageCount: Number(counter[2]),
        pageOfWork: Number(counter[1]) - 1,
      };
    }
  }
  const count = texts.find(text => /^\d+$/.test(text));
  return {pageCount: count === undefined ? 1 : Number(count), pageOfWork: null};
}

/**
 * What a link shows now. The touch app keeps elements and changes their
 * addresses when it moves between artworks; the Next.js app swaps a
 * placeholder for the picture once it comes near the screen. Whether a
 * link in the list of pages is a page depends on the artwork the page
 * shows, so the signature of a link whose address has that artwork's
 * number names it.
 */
export function tileSignature(
  link: HTMLAnchorElement,
  currentArtworkId: string | null,
): string {
  const href = link.getAttribute('href') ?? '';
  // Pictures by their addresses, placeholders as empty entries.
  const pictures = Array.from(
    link.querySelectorAll('img, figure'),
    picture => picture.getAttribute('src') ?? '',
  );
  const shown =
    currentArtworkId !== null && href.includes(currentArtworkId)
      ? currentArtworkId
      : '';
  return `${shown}|${href}|${pictures.join(' ')}`;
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

/** The touch app's pages of the artwork shown, listed by "See all". */
const PAGE_CELL = '.manga-page';
/** The box of an artwork page's main picture, which may hold a link. */
export const MAIN_BOX = '.work-main-image';
/**
 * The header of a desktop tag page, whose picture stands for the tag and
 * links to an artwork: no thumbnail of a list.
 */
const TAG_HEADER = '[data-ga4-label="header"]';

/**
 * Reads a link to the artwork the page shows, inside the list of its pages
 * after "See all", as that page. A page not shown yet has a small picture of
 * itself in place ("c/100x100/…_p2_…"), which names the page too.
 *
 * The picture is the image that names a page of the artwork, wherever it is
 * in the link: Upload To Danbooru puts its own button, with an image of its
 * icon, first in the link. The page is uploaded by the original the touch
 * app gives beside the picture (data-big), the placeholder's too.
 */
function readPage(
  link: HTMLAnchorElement,
  artworkId: string,
  signature: string,
): Tile | null {
  const found = Array.from(link.querySelectorAll('img')).flatMap(img => {
    const address = img.getAttribute('src') ?? '';
    const named = parsePixivImage(address);
    return named?.artworkId === artworkId && named.page !== null
      ? [{img, address, named, page: named.page}]
      : [];
  })[0];
  if (found === undefined) {
    return null;
  }
  const {img: picture, address, named, page} = found;
  // The page's own box, which holds the one page, rather than a box matched
  // to the picture's size: should the two ever differ, the match would be
  // the link, which is inline and has no room to draw in.
  const cell = link.closest<HTMLElement>(PAGE_CELL) ?? findCell(picture, link);
  return {
    kind: 'page',
    key: link,
    artworkId,
    cell,
    picture: pageOriginal(address, picture.getAttribute('data-big')),
    date: named.date,
    pageCount:
      cell.parentElement?.querySelectorAll(`:scope > ${PAGE_CELL}`).length ?? 1,
    pageOfWork: page,
    signature,
  };
}

/**
 * Reads a link as a thumbnail, or as a page of the artwork shown. Null when
 * it is neither: a link to another kind of page, a link on the main picture
 * (the artwork page reads that itself), a link in the list of pages to
 * another artwork (the artwork page left behind, while the touch app
 * catches up with the address), or one with no picture of an artwork (a
 * title, a profile image).
 *
 * A thumbnail of the artwork shown is one like any other: the artist's
 * other works, under the picture, list the work itself too.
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
  if (artworkId === null) {
    return null;
  }
  if (link.closest(MAIN_BOX) !== null || link.closest(TAG_HEADER) !== null) {
    return null;
  }
  if (link.closest(PAGE_CELL) !== null) {
    return artworkId === currentArtworkId
      ? readPage(link, artworkId, signature)
      : null;
  }
  const images = Array.from(link.querySelectorAll('img'));
  const artworkImages = images.flatMap(img => {
    const named = parsePixivImage(img.getAttribute('src') ?? '');
    return named === null ? [] : [{img, named}];
  });
  const own = artworkImages.find(({named}) => named.artworkId === artworkId);
  const picture =
    own?.img ??
    artworkImages[0]?.img ??
    images.find(isPlaceholder) ??
    link.querySelector('figure');
  if (picture === null) {
    return null;
  }
  const cell = findCell(picture, link);
  return {
    kind: 'thumbnail',
    key: link,
    artworkId,
    cell,
    picture: null,
    date: own?.named.date ?? null,
    ...readPageInfo(cell, cell === link),
    signature,
  };
}
