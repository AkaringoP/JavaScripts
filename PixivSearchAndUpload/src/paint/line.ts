import type {Judgement, Verdict} from '../judge';
import {OWN_ATTRIBUTE} from '../scan/tile';
import type {Tile} from '../scan/tile';
import {LINE_CLASS} from './style';

/** What the line adds to the posts for a state that is not plainly found. */
const QUALIFIER: Readonly<Partial<Record<Verdict, string>>> = {
  partial: 'some pages',
  revised: 'older version',
};

/**
 * The words of a thumbnail's line on a desktop, in the manner of Pixiv
 * Image Searches and Stuff, which the desktop user is used to: the post,
 * or the number of posts, or "(no sources)". Partly posted works and older
 * versions say so after the posts; the line's colour tells the state too,
 * and its tooltip the whole of it.
 * @param judgement What is known of the work.
 * @param postCount The posts found for it.
 */
export function lineOf(judgement: Judgement, postCount: number): string {
  switch (judgement.verdict) {
    case 'checking':
      return 'Searching...';
    case 'missing':
      return '(no sources)';
    case 'failed':
      return '(error)';
    case 'found':
    case 'partial':
    case 'revised': {
      const posts =
        postCount === 1 && judgement.postId !== null
          ? `post #${String(judgement.postId)}`
          : `(${String(postCount)} source${postCount === 1 ? '' : 's'})`;
      const qualifier = QUALIFIER[judgement.verdict];
      return qualifier === undefined ? posts : `${posts} · ${qualifier}`;
    }
  }
}

/** What a line shows, to tell whether it has to change. */
function keyOf(judgement: Judgement, text: string): string {
  return [judgement.verdict, judgement.label, judgement.rechecking, text].join(
    '|',
  );
}

/**
 * Whether a cell cuts off what goes past its edges: then the line cannot
 * hang below the picture inside it, and goes after it instead.
 */
function clips(cell: HTMLElement): boolean {
  const {overflowX, overflowY} = getComputedStyle(cell);
  return overflowX !== 'visible' || overflowY !== 'visible';
}

/**
 * The desktop's lines under list thumbnails: a line of words under each
 * picture, where Pixiv Image Searches and Stuff put its own. It hangs from
 * the bottom of the picture's cell, in the margin pixiv leaves there, and
 * changes nothing of the layout. A cell that cuts off what goes past it
 * (the home page's grid) gets its line after it instead, which pushes what
 * follows down by the line's height, as the line of Pixiv Image Searches
 * and Stuff did. The page is touched only when what a line shows changes.
 */
export class Lines {
  private readonly prepare: () => void;
  /** The line put for each cell, and what it shows. */
  private readonly lines = new WeakMap<
    HTMLElement,
    {readonly line: HTMLElement; readonly after: boolean; key: string}
  >();

  /**
   * Adds nothing to the page until the first line.
   * @param prepare Adds the script's style to the page, once.
   */
  constructor(prepare: () => void) {
    this.prepare = prepare;
  }

  /**
   * Shows a judgement on a tile's line. With `after`, the line goes after
   * the cell rather than inside it, whatever the cell: under a picture
   * whose box ends where the picture does and cuts off what goes past it.
   */
  show(
    tile: Tile,
    judgement: Judgement,
    postCount: number,
    after = false,
  ): void {
    const text = lineOf(judgement, postCount);
    const key = keyOf(judgement, text);
    const placed = this.intact(tile) ? this.lines.get(tile.cell) : undefined;
    if (placed?.key === key) {
      return;
    }
    this.prepare();
    const placedAfter = placed?.after ?? (after || clips(tile.cell));
    const line = placed?.line ?? document.createElement('span');
    if (placed === undefined) {
      line.setAttribute(OWN_ATTRIBUTE, '');
      line.className = LINE_CLASS;
      line.toggleAttribute('data-after', placedAfter);
    }
    line.dataset['state'] = judgement.verdict;
    line.toggleAttribute('data-rechecking', judgement.rechecking);
    line.textContent = text;
    line.title = judgement.label;
    if (placed === undefined) {
      // A line the page moved elsewhere goes; the new one takes its place.
      this.hide(tile);
      if (placedAfter) {
        tile.cell.after(line);
      } else {
        tile.cell.append(line);
      }
    }
    this.lines.set(tile.cell, {line, after: placedAfter, key});
  }

  /**
   * Whether a tile's line is where it was put. True for a tile without
   * one: there is nothing to put back.
   */
  intact(tile: Tile): boolean {
    const placed = this.lines.get(tile.cell);
    if (placed === undefined) {
      return true;
    }
    return placed.after
      ? placed.line.isConnected && tile.cell.nextElementSibling === placed.line
      : placed.line.parentNode === tile.cell;
  }

  /** Takes a tile's line away. */
  hide(tile: Tile): void {
    this.lines.get(tile.cell)?.line.remove();
    this.lines.delete(tile.cell);
  }
}
