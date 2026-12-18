import {OWN_ATTRIBUTE} from '../scan/tile';
import type {SearchLinks, TipLine} from './line';
import {HOVER_CLASS, HOVER_LINE_CLASS} from './style';

/** Room kept between the tip, what it is about, and the screen's edge. */
const GAP_PX = 4;
/** How long the pointer rests on a line before its tip shows. */
const SHOW_MS = 500;
/** How long the tip waits for the pointer to come onto it. */
const LEAVE_MS = 250;

/**
 * A plain link of the tip, which opens in a new tab when clicked: the
 * browser's own, held back by it as any page's link is.
 */
function linkTo(text: string, url: string): HTMLAnchorElement {
  const link = document.createElement('a');
  link.textContent = text;
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

/** What a tip says. */
export interface TipContent {
  readonly lines: readonly TipLine[];
  readonly links: SearchLinks | null;
}

/**
 * Where a tip goes across the screen, under what it is about: lined up with
 * its left, or in its middle when it is wider than the tip (the line under
 * a picture of an artwork page, whose words are in the middle); inside the
 * screen, GAP_PX from its edges.
 * @param at The box of what the tip is about.
 * @param at.left Its left edge on the screen.
 * @param at.width How wide it is.
 * @param tipWidth How wide the tip is.
 * @param screenWidth The screen's width, without its scroll bar.
 */
export function tipLeft(
  at: {readonly left: number; readonly width: number},
  tipWidth: number,
  screenWidth: number,
): number {
  const wanted =
    at.width > tipWidth ? at.left + (at.width - tipWidth) / 2 : at.left;
  return Math.max(GAP_PX, Math.min(wanted, screenWidth - tipWidth - GAP_PX));
}

/**
 * The desktop's tip for a thumbnail's line, shown while the pointer is on
 * the line or on the tip, once it has rested on the line a moment: its
 * lines of words, each post's linking to the
 * post, then the picture's searches (PD5) as links, which open in a new
 * tab only when clicked. One tip at a
 * time. An element taken out of the page under the pointer tells nobody
 * the pointer left it: settle() takes its tip away. A scroll takes it away
 * too (scrolled()).
 */
export class HoverTip {
  private readonly prepare: () => void;
  private element: HTMLElement | null = null;
  /** What the tip shown is about. */
  private at: Element | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The tip waiting for the pointer to rest. */
  private waiting: ReturnType<typeof setTimeout> | null = null;

  /**
   * Adds nothing to the page until the first tip.
   * @param prepare Adds the script's style to the page, once.
   */
  constructor(prepare: () => void) {
    this.prepare = prepare;
  }

  /**
   * Shows a tip under, or above, an element once the pointer has rested on
   * it; at once when the tip shown is already about it.
   * @param at What the tip is about.
   * @param content What the tip says, read when it shows.
   */
  show(at: Element, content: () => TipContent): void {
    this.wait();
    if (this.at === at) {
      this.paint(at, content());
      return;
    }
    this.waiting = setTimeout(() => {
      this.waiting = null;
      if (at.isConnected) {
        this.paint(at, content());
      }
    }, SHOW_MS);
  }

  /** The pointer left what the tip is about: it goes unless it comes onto the tip. */
  leave(): void {
    this.wait();
    this.stay();
    this.timer = setTimeout(() => {
      this.hide();
    }, LEAVE_MS);
  }

  /**
   * The page scrolled: what the tip is about moved away from it. Takes it
   * away, and one waiting for the pointer to rest.
   */
  scrolled(): void {
    this.wait();
    this.hide();
  }

  /** Takes the tip away when what it is about is gone from the page. */
  settle(): void {
    if (this.at?.isConnected === false) {
      this.hide();
    }
  }

  /** Draws the tip. */
  private paint(at: Element, content: TipContent): void {
    this.prepare();
    this.stay();
    this.at = at;
    const element = this.element ?? this.create();
    const lines = content.lines.map(({post, text}) => {
      const line = document.createElement('div');
      line.className = HOVER_LINE_CLASS;
      if (post === null) {
        line.textContent = text;
      } else {
        line.append(linkTo(post.text, post.url));
        if (text !== '') {
          line.append(` · ${text}`);
        }
      }
      return line;
    });
    const links =
      content.links === null
        ? []
        : [
            linkTo('IQDB', content.links.iqdb),
            linkTo('SauceNAO', content.links.saucenao),
          ];
    const searches = document.createElement('div');
    searches.append(...links);
    element.replaceChildren(...lines, ...(links.length > 0 ? [searches] : []));
    element.toggleAttribute('data-shown', true);
    const box = at.getBoundingClientRect();
    const tip = element.getBoundingClientRect();
    const below = box.bottom + GAP_PX;
    const fits = below + tip.height <= window.innerHeight - GAP_PX;
    element.style.left = `${String(tipLeft(box, tip.width, document.documentElement.clientWidth))}px`;
    element.style.top = `${String(fits ? below : Math.max(GAP_PX, box.top - tip.height - GAP_PX))}px`;
  }

  /** Takes the tip away. */
  private hide(): void {
    this.stay();
    this.at = null;
    this.element?.toggleAttribute('data-shown', false);
  }

  /** Keeps the tip. */
  private stay(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Drops a tip still waiting. */
  private wait(): void {
    if (this.waiting !== null) {
      clearTimeout(this.waiting);
      this.waiting = null;
    }
  }

  /** The tip, in the page. */
  private create(): HTMLElement {
    const element = document.createElement('div');
    element.setAttribute(OWN_ATTRIBUTE, '');
    element.className = HOVER_CLASS;
    element.setAttribute('role', 'tooltip');
    element.addEventListener('pointerenter', () => {
      this.stay();
    });
    element.addEventListener('pointerleave', () => {
      this.leave();
    });
    document.body.append(element);
    this.element = element;
    return element;
  }
}
