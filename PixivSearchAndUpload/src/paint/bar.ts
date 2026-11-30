import type {Judgement} from '../judge';
import {OWN_ATTRIBUTE} from '../scan/tile';
import type {Tile} from '../scan/tile';
import {BAR_CLASS, SEGMENT_CLASS, SUMMARY_CLASS} from './style';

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
  bar.className =
    tile.kind === 'summary' ? `${BAR_CLASS} ${SUMMARY_CLASS}` : BAR_CLASS;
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
 * The bar of a tile, if it has one: inside the cell of a thumbnail or a
 * page, next to the cell of a summary.
 */
function barOf(tile: Tile): HTMLElement | null {
  return tile.kind === 'summary'
    ? (tile.cell.parentElement?.querySelector<HTMLElement>(
        `:scope > .${SUMMARY_CLASS}`,
      ) ?? null)
    : tile.cell.querySelector<HTMLElement>(`:scope > .${BAR_CLASS}`);
}

/**
 * Shows judgements as bars on the tiles. The page is touched only when what
 * a bar shows changes, or when the page removed the bar.
 */
export class Painter {
  private readonly prepare: () => void;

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
    const existing = barOf(tile);
    if (existing?.dataset['key'] === key) {
      return;
    }
    this.prepare();
    const bar = existing ?? createBar(tile);
    bar.dataset['key'] = key;
    bar.dataset['state'] = judgement.verdict;
    bar.toggleAttribute('data-rechecking', judgement.rechecking);
    bar.setAttribute('aria-label', judgement.label);
    bar.replaceChildren(...segments.map(createSegment));
    if (existing === null) {
      if (tile.kind === 'summary') {
        tile.cell.before(bar);
      } else {
        tile.cell.append(bar);
      }
    }
  }

  /** Takes a tile's bar away. */
  hide(tile: Tile): void {
    barOf(tile)?.remove();
  }
}
