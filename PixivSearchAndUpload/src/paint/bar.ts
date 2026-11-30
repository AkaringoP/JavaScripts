import type {Judgement} from '../judge';
import {OWN_ATTRIBUTE} from '../scan/tile';
import type {Tile} from '../scan/tile';
import {BAND_OPACITY, PALETTE} from './palette';

/** The class of a thumbnail's bar. */
const BAR_CLASS = 'pdsu-bar';

/**
 * The bars' style. A bar lies on a band of black along the bottom of the
 * picture, short of the bottom-right corner where pixiv puts its bookmark
 * button. It takes no taps: they reach the thumbnail. Each state has its own
 * shape as well as colour.
 */
const BAR_CSS = `
  .${BAR_CLASS} {
    position: absolute;
    left: 6px;
    right: 40px;
    bottom: 6px;
    z-index: 5;
    display: flex;
    box-sizing: content-box;
    height: 6px;
    margin: 0;
    padding: 3px;
    border-radius: 6px;
    background: rgba(0, 0, 0, ${String(BAND_OPACITY)});
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35);
    pointer-events: none;
  }
  .${BAR_CLASS} > .pdsu-bar-seg {
    display: block;
    flex: 1 1 auto;
    box-sizing: border-box;
    height: 100%;
    border-radius: 3px;
  }
  .${BAR_CLASS}[data-state="found"] > .pdsu-bar-seg {
    background: ${PALETTE.found};
  }
  .${BAR_CLASS}[data-state="partial"] > .pdsu-bar-seg {
    background: repeating-linear-gradient(
      135deg, ${PALETTE.partial} 0 3px, transparent 3px 6px);
  }
  .${BAR_CLASS}[data-state="revised"] > .pdsu-bar-seg {
    border-radius: 0;
    background: linear-gradient(${PALETTE.revised} 0 2px, transparent 2px 4px,
      ${PALETTE.revised} 4px);
  }
  .${BAR_CLASS}[data-state="missing"] > .pdsu-bar-seg {
    box-shadow: inset 0 0 0 2px ${PALETTE.missing};
  }
  .${BAR_CLASS}[data-state="failed"] > .pdsu-bar-seg {
    background: repeating-linear-gradient(
      90deg, ${PALETTE.failed} 0 4px, transparent 4px 10px);
  }
  .${BAR_CLASS}[data-state="checking"] > .pdsu-bar-seg {
    background: linear-gradient(${PALETTE.checking}, ${PALETTE.checking})
      center / 100% 2px no-repeat;
  }
  .${BAR_CLASS}[data-state="checking"] > .pdsu-bar-seg {
    animation: pdsu-pulse 0.8s ease-in-out infinite alternate;
  }
  @keyframes pdsu-pulse {
    from { opacity: 1; }
    to { opacity: 0.35; }
  }
  @media (prefers-reduced-motion: reduce) {
    .${BAR_CLASS}[data-state="checking"] > .pdsu-bar-seg {
      animation: none;
    }
  }
`;

/** What a bar shows, to tell whether it has to change. */
function keyOf(judgement: Judgement): string {
  return `${judgement.verdict}|${judgement.label}`;
}

/** A bar not yet showing anything. */
function createBar(): HTMLElement {
  const bar = document.createElement('span');
  bar.setAttribute(OWN_ATTRIBUTE, '');
  bar.className = BAR_CLASS;
  bar.setAttribute('role', 'img');
  const segment = document.createElement('span');
  segment.className = 'pdsu-bar-seg';
  bar.append(segment);
  return bar;
}

/**
 * Shows judgements as bars on the thumbnails' cells. The page is touched
 * only when what a bar shows changes, or when the page removed the bar.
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

  /** Shows a judgement on a thumbnail. */
  show(tile: Tile, judgement: Judgement): void {
    const key = keyOf(judgement);
    const existing = tile.cell.querySelector<HTMLElement>(
      `:scope > .${BAR_CLASS}`,
    );
    if (existing?.dataset['key'] === key) {
      return;
    }
    if (!this.styled) {
      this.addStyle(BAR_CSS);
      this.styled = true;
    }
    const bar = existing ?? createBar();
    bar.dataset['key'] = key;
    bar.dataset['state'] = judgement.verdict;
    bar.setAttribute('aria-label', judgement.label);
    if (existing === null) {
      tile.cell.append(bar);
    }
  }

  /** Takes a thumbnail's bar away. */
  hide(tile: Tile): void {
    tile.cell.querySelector(`:scope > .${BAR_CLASS}`)?.remove();
  }
}
