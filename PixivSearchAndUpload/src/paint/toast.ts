import {OWN_ATTRIBUTE} from '../scan/tile';
import type {Opener} from './button';
import {TOAST_CLASS} from './style';

/** What a toast tells. */
export type ToastKind = 'anonymous' | 'safe-mode' | 'blocked';

/** How long a toast stays. */
export const TOAST_MS = 8_000;

/** Each toast's words, and the Danbooru page a tap opens. */
const TOASTS: Readonly<Record<ToastKind, {text: string; path: string}>> = {
  anonymous: {
    text: 'Not logged in to Danbooru: uploads need an account. Tap to log in.',
    path: 'login',
  },
  'safe-mode': {
    text: "Danbooru's safe mode is on: works not rated General show as missing. Tap for the settings.",
    path: 'settings',
  },
  blocked: {
    text: 'Danbooru blocked the lookups. Tap to open Danbooru once, then come back.',
    path: '',
  },
};

/** A toast to show: its words, and the page a tap opens, if any. */
interface Message {
  readonly text: string;
  readonly url: string | null;
}

/**
 * Tells what makes the bars untrustworthy, and confirms a change made from
 * the menu, near the bottom of the screen above the fixed button: one toast
 * at a time, and only while the tab is shown (one that comes while it is
 * hidden waits for the return). Each kind of problem is told once per tab;
 * a tap opens the Danbooru page that helps, in a new tab.
 */
export class Toaster {
  private readonly prepare: () => void;
  private readonly open: Opener;
  private readonly base: string;
  private readonly isVisible: () => boolean;
  private readonly told = new Set<ToastKind>();
  private readonly queue: Message[] = [];
  private element: HTMLAnchorElement | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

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

  /** Tells something, unless this tab told it already. */
  show(kind: ToastKind): void {
    if (this.told.has(kind)) {
      return;
    }
    this.told.add(kind);
    this.queue.push({
      text: TOASTS[kind].text,
      url: new URL(TOASTS[kind].path, this.base).href,
    });
    this.next();
  }

  /** Says something that needs no page, such as a change made. */
  say(text: string): void {
    this.queue.push({text, url: null});
    this.next();
  }

  /** The tab is shown again: shows what waited. */
  returned(): void {
    this.next();
  }

  /** Shows the first toast waiting, unless one is shown or the tab hidden. */
  private next(): void {
    const message = this.queue[0];
    if (message === undefined || this.timer !== null || !this.isVisible()) {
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
    element.toggleAttribute('data-shown', true);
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
      if (element.hasAttribute('href')) {
        this.open(element.href);
      }
      this.done();
    });
    document.body.append(element);
    this.element = element;
    return element;
  }
}
