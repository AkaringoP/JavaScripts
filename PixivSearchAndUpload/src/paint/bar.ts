import type {Judgement} from '../judge';
import {OWN_ATTRIBUTE} from '../scan/tile';
import type {Tile} from '../scan/tile';
import {BAND_OPACITY, PALETTE} from './palette';

/** The class of every bar. */
const BAR_CLASS = 'pdsu-bar';
/** The class of an artwork page's summary bar, which is not over a picture. */
const SUMMARY_CLASS = 'pdsu-summary';
/** The class of a segment of a bar. */
const SEGMENT_CLASS = 'pdsu-bar-seg';

/**
 * The bars' style. A bar over a picture lies on a band of black along its
 * bottom, short of the bottom-right corner where pixiv puts its bookmark
 * button. A summary sits above the row of reactions instead. Bars take no
 * taps: they reach the picture. Each state has its own shape as well as
 * colour, on each segment.
 */
const BAR_CSS = `
  .${BAR_CLASS} {
    position: absolute;
    left: 6px;
    right: 40px;
    bottom: 6px;
    z-index: 5;
    display: flex;
    gap: 3px;
    box-sizing: content-box;
    height: 6px;
    margin: 0;
    padding: 3px;
    border-radius: 6px;
    background: rgba(0, 0, 0, ${String(BAND_OPACITY)});
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35);
    pointer-events: none;
  }
  .${BAR_CLASS}.${SUMMARY_CLASS} {
    position: relative;
    left: auto;
    right: auto;
    bottom: auto;
    margin: 0 12px 8px;
  }
  .${SEGMENT_CLASS} {
    display: block;
    flex: 1 1 auto;
    box-sizing: border-box;
    height: 100%;
    border-radius: 3px;
  }
  .${SEGMENT_CLASS}[data-state="found"] {
    background: ${PALETTE.found};
  }
  .${SEGMENT_CLASS}[data-state="partial"] {
    background: repeating-linear-gradient(
      135deg, ${PALETTE.partial} 0 3px, transparent 3px 6px);
  }
  .${SEGMENT_CLASS}[data-state="revised"] {
    border-radius: 0;
    background: linear-gradient(${PALETTE.revised} 0 2px, transparent 2px 4px,
      ${PALETTE.revised} 4px);
  }
  .${SEGMENT_CLASS}[data-state="missing"] {
    box-shadow: inset 0 0 0 2px ${PALETTE.missing};
  }
  .${SEGMENT_CLASS}[data-state="failed"] {
    background: repeating-linear-gradient(
      90deg, ${PALETTE.failed} 0 4px, transparent 4px 10px);
  }
  .${SEGMENT_CLASS}[data-state="checking"] {
    background: linear-gradient(${PALETTE.checking}, ${PALETTE.checking})
      center / 100% 2px no-repeat;
    animation: pdsu-pulse 0.8s ease-in-out infinite alternate;
  }
  @keyframes pdsu-pulse {
    from { opacity: 1; }
    to { opacity: 0.35; }
  }
  @media (prefers-reduced-motion: reduce) {
    .${SEGMENT_CLASS}[data-state="checking"] {
      animation: none;
    }
  }
`;

/** What a bar shows, to tell whether it has to change. */
function keyOf(judgement: Judgement, segments: readonly Judgement[]): string {
  return [
    judgement.verdict,
    judgement.label,
    ...segments.map(segment => segment.verdict),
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
  private readonly addStyle: (css: string) => void;
  private styled = false;

  /**
   * Adds nothing to the page until the first bar.
   * @param addStyle The manager's GM_addStyle, which a page's content
   *     security policy does not stop.
   */
  constructor(addStyle: (css: string) => void) {
    this.addStyle = addStyle;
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
    if (!this.styled) {
      this.addStyle(BAR_CSS);
      this.styled = true;
    }
    const bar = existing ?? createBar(tile);
    bar.dataset['key'] = key;
    bar.dataset['state'] = judgement.verdict;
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
