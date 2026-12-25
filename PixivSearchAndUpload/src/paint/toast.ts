import {OWN_ATTRIBUTE} from '../scan/tile';
import type {Opener} from './button';
import {TOAST_CLASS, TOAST_CLOSE_CLASS} from './style';

/** What a toast tells. */
export type ToastKind = 'anonymous' | 'safe-mode' | 'blocked';

/** How long a toast stays. */
export const TOAST_MS = 8_000;

/**
 * Each toast's words, what a tap on it does (after "Tap", or "Click" for a
 * mouse), and the Danbooru page it opens.
 */
const TOASTS: Readonly<
  Record<ToastKind, {text: string; then: string; path: string}>
> = {
  anonymous: {
    text: 'Not logged in to Danbooru: uploads need an account.',
    then: 'to log in.',
    path: 'login',
  },
  'safe-mode': {
    text: "Danbooru's safe mode is on: works not rated General show as missing.",
    then: 'for the settings.',
    path: 'settings',
  },
  blocked: {
    text: 'Danbooru blocked the lookups.',
    then: 'to open Danbooru once, then come back.',
    path: '',
  },
};

/** A toast to show: its words, and the page a tap opens, if any. */
interface Message {
  readonly text: string;
  readonly url: string | null;
  /** Whether it stays until it is tapped, with a cross to send it away. */
  readonly sticky: boolean;
}

/**
 * Tells what makes the bars untrustworthy, and confirms a change made from
 * the menu, near the bottom of the screen and clear of its edge: one toast
 * at a time, and only while the tab is shown (one that comes while it is
 * hidden waits for the return). Each kind of problem is told once per tab;
 * a tap opens the Danbooru page that helps, in a new tab. A toast goes
 * after TOAST_MS, except an alert, which stays until it is tapped.
 */
export class Toaster {
  private readonly prepare: () => void;
  private readonly open: Opener;
  private readonly base: string;
  private readonly isVisible: () => boolean;
  private readonly told = new Set<ToastKind>();
  private readonly queue: Message[] = [];
  private element: HTMLAnchorElement | null = null;
  /** Whether a toast is shown now. */
  private showing = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Whether a mouse clicks the toasts rather than a finger tapping them. */
  private clicked = false;

  /**
   * Adds nothing to the page until the first toast.
   * @param prepare Adds the script's style to the page, once.
   * @param open Opens a page in a new tab.
   * @param base The Danbooru the toasts point at.
   * @param isVisible Whether the tab is shown.
   */
  constructor(
    prepare: () => void,
    open: Opener,
    base: string,
    isVisible: () => boolean,
  ) {
    this.prepare = prepare;
    this.open = open;
    this.base = base;
    this.isVisible = isVisible;
  }

  /**
   * Words the toasts for a mouse: "Click to …" where a phone says "Tap".
   */
  forMouse(): void {
    this.clicked = true;
  }

  /** Tells something, unless this tab told it already. */
  show(kind: ToastKind): void {
    if (this.told.has(kind)) {
      return;
    }
    this.told.add(kind);
    const {text, then} = TOASTS[kind];
    this.queue.push({
      text: `${text} ${this.clicked ? 'Click' : 'Tap'} ${then}`,
      url: new URL(TOASTS[kind].path, this.base).href,
      sticky: false,
    });
    this.next();
  }

  /** Says something that needs no page, such as a change made. */
  say(text: string): void {
    this.queue.push({text, url: null, sticky: false});
    this.next();
  }

  /**
   * Tells something the user must not miss: it stays until it is tapped,
   * which opens its page, or sent away by its cross.
   */
  alert(text: string, url: string): void {
    this.queue.push({text, url, sticky: true});
    this.next();
  }

  /** The tab is shown again: shows what waited. */
  returned(): void {
    this.next();
  }

  /** Shows the first toast waiting, unless one is shown or the tab hidden. */
  private next(): void {
    const message = this.queue[0];
    if (message === undefined || this.showing || !this.isVisible()) {
      return;
    }
    this.prepare();
    const element = this.element ?? this.create();
    element.textContent = message.text;
    if (message.url === null) {
      element.removeAttribute('href');
    } else {
      element.href = message.url;
    }
    element.toggleAttribute('data-sticky', message.sticky);
    element.toggleAttribute('data-shown', true);
    this.showing = true;
    if (message.sticky) {
      const cross = document.createElement('span');
      cross.className = TOAST_CLOSE_CLASS;
      cross.setAttribute('role', 'button');
      cross.setAttribute('aria-label', 'Close');
      cross.textContent = '×';
      element.append(cross);
      return;
    }
    this.timer = setTimeout(() => {
      this.done();
    }, TOAST_MS);
  }

  /** Takes the toast shown away, and shows the next. */
  private done(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = null;
    this.showing = false;
    this.element?.toggleAttribute('data-shown', false);
    this.queue.shift();
    this.next();
  }

  /** The toast, in the page; a tap opens its page and takes it away. */
  private create(): HTMLAnchorElement {
    const element = document.createElement('a');
    element.setAttribute(OWN_ATTRIBUTE, '');
    element.className = TOAST_CLASS;
    element.target = '_blank';
    element.rel = 'noopener';
    element.setAttribute('role', 'status');
    element.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      // Only the user's own tap, and the page of the toast shown, not the
      // address on the element: the page can click and write on it.
      const message = this.showing ? this.queue[0] : undefined;
      if (!event.isTrusted || message === undefined) {
        return;
      }
      const crossed =
        event.target instanceof Element &&
        event.target.closest(`.${TOAST_CLOSE_CLASS}`) !== null;
      if (!crossed && message.url !== null) {
        this.open(message.url);
      }
      this.done();
    });
    document.body.append(element);
    this.element = element;
    return element;
  }
}
