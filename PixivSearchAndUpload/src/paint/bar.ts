import type {Judgement} from '../judge';
import {OWN_ATTRIBUTE} from '../scan/tile';
import type {Tile} from '../scan/tile';
import {BAR_CLASS, SEGMENT_CLASS, STRIP_CLASS, SUMMARY_CLASS} from './style';

/** What a bar shows, to tell whether it has to change. */
function keyOf(judgement: Judgement, segments: readonly Judgement[]): string {
  return [
    judgement.verdict,
    judgement.label,
    judgement.rechecking,
    ...segments.map(segment => `${segment.verdict}:${segment.label}`),
  ].join('|');
}

/** A bar not yet showing anything. */
function createBar(tile: Tile): HTMLElement {
  const bar = document.createElement('span');
  bar.setAttribute(OWN_ATTRIBUTE, '');
  bar.className = `${BAR_CLASS} ${tile.kind === 'summary' ? SUMMARY_CLASS : STRIP_CLASS}`;
  bar.setAttribute('role', 'img');
  return bar;
}

/** A segment showing a judgement. */
function createSegment(judgement: Judgement): HTMLElement {
  const segment = document.createElement('span');
  segment.className = SEGMENT_CLASS;
  segment.dataset['state'] = judgement.verdict;
  // Read out by a tap on an artwork page's summary.
  segment.dataset['label'] = judgement.label;
  return segment;
}

/**
 * Where the bar of a tile goes: inside the cell of a thumbnail or a page,
 * next to the cell of a summary.
 */
function parentOf(tile: Tile): Node | null {
  return tile.kind === 'summary' ? tile.cell.parentNode : tile.cell;
}

/**
 * Shows judgements as bars on the tiles. The page is touched only when what
 * a bar shows changes, or when the page removed the bar.
 */
export class Painter {
  private readonly prepare: () => void;
  /** The bar put on each cell, and what it shows. */
  private readonly bars = new WeakMap<
    HTMLElement,
    {readonly bar: HTMLElement; key: string}
  >();

  /**
   * Adds nothing to the page until the first bar.
   * @param prepare Adds the script's style to the page, once.
   */
  constructor(prepare: () => void) {
    this.prepare = prepare;
  }

  /**
   * Shows a judgement on a tile, in one segment or in the segments given
   * (a summary's pages).
   */
  show(
    tile: Tile,
    judgement: Judgement,
    segments: readonly Judgement[] = [judgement],
  ): void {
    const key = keyOf(judgement, segments);
    const placed = this.intact(tile) ? this.bars.get(tile.cell) : undefined;
    if (placed?.key === key) {
      return;
    }
    this.prepare();
    const bar = placed?.bar ?? createBar(tile);
    bar.dataset['state'] = judgement.verdict;
    bar.toggleAttribute('data-rechecking', judgement.rechecking);
    bar.setAttribute('aria-label', judgement.label);
    // The same segments are kept where their number is: a change of state
    // is then a repaint, not a new layout of the list.
    if (bar.children.length === segments.length) {
      segments.forEach((segment, i) => {
        const element = bar.children[i];
        if (element instanceof HTMLElement) {
          element.dataset['state'] = segment.verdict;
          element.dataset['label'] = segment.label;
        }
      });
    } else {
      bar.replaceChildren(...segments.map(createSegment));
    }
    if (placed === undefined) {
      // A bar the page moved elsewhere goes; the new one takes its place.
      this.hide(tile);
      if (tile.kind === 'summary') {
        tile.cell.before(bar);
      } else {
        tile.cell.append(bar);
      }
    }
    this.bars.set(tile.cell, {bar, key});
  }

  /**
   * Whether a tile's bar is where it was put. True for a tile without one:
   * there is nothing to put back.
   */
  intact(tile: Tile): boolean {
    const placed = this.bars.get(tile.cell);
    return placed === undefined || placed.bar.parentNode === parentOf(tile);
  }

  /** Takes a tile's bar away. */
  hide(tile: Tile): void {
    this.bars.get(tile.cell)?.bar.remove();
    this.bars.delete(tile.cell);
  }
}
