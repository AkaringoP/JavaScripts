// DOM helpers shared by every UI piece (phase 2, T2.4 #5). Nothing here
// touches the page until a function is called.
import GLOBAL_CSS from '../styles.css?inline';
import {
  ENTRY_LIMIT,
  FULL_ERROR,
  MOBILE_QUERY,
  REJECT_MESSAGES,
  STYLE_ID,
  type RejectReason,
} from '../config';

/** @return False on JSON / XML responses (PLAN D13). */
export function isHtmlDocument(): boolean {
  return document.contentType.includes('html');
}

export function injectStyles(id: string, css: string): void {
  if (document.getElementById(id)) return;
  const parent = document.head || document.documentElement;
  if (!parent) {
    // At document-start even <html> may not exist yet in some managers.
    // Waiting for DOMContentLoaded would be after the first paint, so the
    // style goes in the moment <html> does (Resolved 25).
    const observer = new MutationObserver(() => {
      if (!document.documentElement) return;
      observer.disconnect();
      injectStyles(id, css);
    });
    observer.observe(document, {childList: true});
    return;
  }
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  parent.appendChild(style);
}

export function ensureStyles(): void {
  injectStyles(STYLE_ID, GLOBAL_CSS);
}

/**
 * Builds an element without innerHTML, so saved titles and memos (which
 * may come from another user's file, PLAN D10) always render as text.
 * The return type follows the tag name, so a form control comes back as
 * itself (`.value`, `.checked`) for the type checker.
 * @param tag
 * @param props `className`, `text`, `on<event>` listeners, or
 *     attributes (true sets an empty attribute; false and null are skipped).
 * @param children Null entries are skipped.
 */
export function makeElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  children: (Node | string | null | undefined)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'className') {
      node.className = value as string;
    } else if (key === 'text') {
      node.textContent = value as string;
    } else if (key.startsWith('on')) {
      node.addEventListener(key.slice(2), value as EventListener);
    } else {
      node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  node.append(
    ...children.filter(child => child !== null && child !== undefined),
  );
  return node;
}

/** @return Whether Danbooru shows its phone layout (menu). */
export function isMobileLayout(): boolean {
  return Boolean(window.matchMedia) && window.matchMedia(MOBILE_QUERY).matches;
}

/**
 * Keeps a fixed overlay over the part of the page actually on screen. On
 * phones the on-screen keyboard and pinch zoom shrink and shift the
 * visual viewport while position: fixed follows the layout viewport, so
 * a dialog could sit half under the keyboard or off the side
 * (Resolved 45).
 * @return Stops following.
 */
export function fitToVisualViewport(overlay: HTMLElement): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  const fit = () => {
    Object.assign(overlay.style, {
      inset: 'auto',
      left: `${viewport.offsetLeft}px`,
      top: `${viewport.offsetTop}px`,
      width: `${viewport.width}px`,
      height: `${viewport.height}px`,
    });
  };
  fit();
  viewport.addEventListener('resize', fit);
  viewport.addEventListener('scroll', fit);
  return () => {
    viewport.removeEventListener('resize', fit);
    viewport.removeEventListener('scroll', fit);
  };
}

/** @return Whether the viewer asked the OS for less motion. */
export function prefersReducedMotion(): boolean {
  return (
    Boolean(window.matchMedia) &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Keeps the touches that start in `element` from Danbooru's swipe
 * navigation: on post searches, posts and forum topics it reads
 * touchstart and touchend on document.body and turns a quick sideways
 * swipe into the next or previous page (swipeable.js, danbooru/danbooru
 * 03c4210; final review R23). Pointer events, which the script's own
 * gestures read, still reach the page.
 * @param element
 */
export function keepTouches(element: HTMLElement): void {
  for (const type of ['touchstart', 'touchend'] as const) {
    element.addEventListener(type, event => event.stopPropagation(), {
      passive: true,
    });
  }
}

/** @return Whether a dialog or popover of ours is open. */
export function isOverlayOpen(): boolean {
  return document.querySelector('.pfp-overlay') !== null;
}

/** Keeps Tab inside `container` while a modal is open. */
export function trapFocus(event: KeyboardEvent, container: Element): void {
  // Typed as buttons: only `disabled` (undefined on links) and focus()
  // are read.
  const controls = container.querySelectorAll<HTMLButtonElement>(
    'input, textarea, select, button, a[href]:not([tabindex="-1"])',
  );
  const focusable = [...controls].filter(node => !node.disabled);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * @param err A storage error.
 * @return What to tell the user about it.
 */
export function describeError(err: unknown): string {
  // Whatever was thrown: only message and name are read.
  const thrown = err as {message?: unknown; name?: unknown} | null | undefined;
  const message = String((thrown && thrown.message) || '');
  const rejected = /^url rejected: (\w+)$/.exec(message);
  if (rejected) return REJECT_MESSAGES[rejected[1] as RejectReason] || message;
  if (message === 'url already saved') {
    return 'Another saved page already uses this URL.';
  }
  if (message === 'page not found') return 'This page was already removed.';
  if (message === FULL_ERROR) {
    return (
      `Favorite Pages is full (${ENTRY_LIMIT.toLocaleString('en')} ` +
      'pages). Remove some to save more.'
    );
  }
  if (thrown && thrown.name === 'QuotaExceededError') {
    return 'Browser storage is full.';
  }
  return 'Could not access browser storage.';
}
