import {OWN_ATTRIBUTE} from '../scan/tile';
import {TIP_CLASS} from './style';

/** How long a tip stays. */
export const TIP_MS = 2_500;
/** How long a mouse rests on a segment before its tip shows. */
const REST_MS = 500;
/** The space between a tip and its segment, and the screen's edges. */
const GAP_PX = 6;

/**
 * Reads out a segment of an artwork page's summary when it is tapped: its
 * words, above it (below when there is no room), for TIP_MS, or until the
 * page scrolls or something else is touched. A mouse that rests on a
 * segment for REST_MS gets its tip too, for as long as it stays there.
 */
export class Tips {
  private readonly prepare: () => void;
  private element: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The segment the mouse is on, and its wait to rest there. */
  private hovered: Element | null = null;
  private resting: ReturnType<typeof setTimeout> | null = null;

  /**
   * Adds nothing to the page until the first tip.
   * @param prepare Adds the script's style to the page, once.
   */
  constructor(prepare: () => void) {
    this.prepare = prepare;
  }

  /** Shows a segment's words next to it. */
  show(segment: Element): void {
    this.prepare();
    const element = this.element ?? this.create();
    element.textContent = segment.getAttribute('data-label');
    element.toggleAttribute('data-shown', true);
    const at = segment.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    const centred = at.left + at.width / 2 - box.width / 2;
    const room = document.documentElement.clientWidth - box.width - GAP_PX;
    const above = at.top - box.height - GAP_PX;
    element.style.left = `${String(Math.max(GAP_PX, Math.min(centred, room)))}px`;
    element.style.top = `${String(above >= GAP_PX ? above : at.bottom + GAP_PX)}px`;
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    // Under the mouse it stays until the mouse leaves.
    this.timer =
      segment === this.hovered
        ? null
        : setTimeout(() => {
            this.hide();
          }, TIP_MS);
  }

  /** The mouse came onto a segment: its tip once it rests there. */
  enter(segment: Element): void {
    this.leave();
    this.hovered = segment;
    this.resting = setTimeout(() => {
      this.resting = null;
      if (segment.isConnected) {
        this.show(segment);
      }
    }, REST_MS);
  }

  /** The mouse left the segment it was on. */
  leave(): void {
    if (this.resting !== null) {
      clearTimeout(this.resting);
      this.resting = null;
    }
    if (this.hovered !== null) {
      this.hovered = null;
      this.hide();
    }
  }

  /** Takes the tip away. */
  hide(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = null;
    this.element?.toggleAttribute('data-shown', false);
  }

  /** The tip, in the page; the segment carries the words for screen readers. */
  private create(): HTMLElement {
    const element = document.createElement('div');
    element.setAttribute(OWN_ATTRIBUTE, '');
    element.className = TIP_CLASS;
    element.setAttribute('aria-hidden', 'true');
    document.body.append(element);
    this.element = element;
    return element;
  }
}
