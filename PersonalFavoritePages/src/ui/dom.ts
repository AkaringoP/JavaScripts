// DOM helpers shared by every UI piece (phase 2, T2.4 #5). Nothing here
// touches the page until a function is called.
import GLOBAL_CSS from '../styles.css?inline';
import {
  BACKDROP_GRACE_MS,
  ENTRY_LIMIT,
  FULL_ERROR,
  MOBILE_QUERY,
  OVERLAY_CLOSE_LIMIT_MS,
  REJECT_MESSAGES,
  STYLE_ID,
  TOAST_ID,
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

/** @return Whether a dialog or popover of ours is open (`showOverlay`). */
export function isOverlayOpen(): boolean {
  return document.querySelector('.pfp-overlay:not(.pfp-closing)') !== null;
}

/**
 * @param overlay A window's backdrop (`.pfp-overlay`).
 * @return Whether it is open and not on its way out, so that its close
 *     runs once.
 */
export function isShown(overlay: HTMLElement): boolean {
  return overlay.isConnected && !overlay.classList.contains('pfp-closing');
}

// Marks what holdPageBehind made inert, so only that is let go.
const HELD = 'data-pfp-held';

/**
 * While a modal window of ours is open, everything else on the page is
 * inert (user request, 2026-12-04): the browser's find in page then
 * finds the window's words only (Chrome leaves inert content out), and
 * neither a screen reader nor Tab goes behind it. A window under another
 * is held too. What was inert before stays so; the toast stays live, so
 * Undo works. Run whenever a window comes or goes.
 */
function holdPageBehind(): void {
  const modals = document.querySelectorAll<HTMLElement>(
    '.pfp-overlay.pfp-modal:not(.pfp-closing)',
  );
  const top = modals[modals.length - 1];
  for (const node of document.querySelectorAll(`[${HELD}]`)) {
    node.removeAttribute(HELD);
    // A closing window stays inert on its way out (hideOverlay).
    if (!node.classList.contains('pfp-closing')) node.removeAttribute('inert');
  }
  if (!top) return;
  for (const node of document.body.children) {
    if (node === top || node.id === TOAST_ID || node.hasAttribute('inert')) {
      continue;
    }
    node.setAttribute('inert', '');
    node.setAttribute(HELD, '');
  }
}

/**
 * Puts a window of ours on the page; its CSS fades it in (user decision,
 * 2026-12-04). One still fading out goes at once, and this one then
 * shows without the fade: going from one window to the next stays
 * instant, and the backdrop does not flicker.
 * @param overlay The window's backdrop (`.pfp-overlay`).
 * @param modal Whether the page behind is held while it is open
 *     (`holdPageBehind`); not for the quick panel, which is read beside
 *     the page.
 */
export function showOverlay(overlay: HTMLElement, modal = true): void {
  const leaving = document.querySelectorAll('.pfp-overlay.pfp-closing');
  if (leaving.length) overlay.classList.add('pfp-instant');
  for (const old of leaving) old.remove();
  overlay.classList.toggle('pfp-modal', modal);
  document.body.appendChild(overlay);
  holdPageBehind();
}

/**
 * Takes a window of ours away: its CSS fades it out, and it is removed
 * when that ends. Meanwhile it takes no input and no longer counts as
 * open (`isOverlayOpen`, `holdKeys`), so the focus goes back and another
 * window can open at once. Without an animation (jsdom, no stylesheet)
 * it goes at once.
 * @param overlay The window's backdrop (`.pfp-overlay`).
 */
export function hideOverlay(overlay: HTMLElement): void {
  overlay.classList.remove('pfp-instant');
  overlay.classList.add('pfp-closing');
  // Keys must not reach it on the way out, wherever the focus goes next.
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && overlay.contains(focused)) {
    focused.blur();
  }
  overlay.inert = true;
  // Before the caller puts the focus back behind it.
  holdPageBehind();
  const fading =
    typeof overlay.getAnimations === 'function' ? overlay.getAnimations() : [];
  if (!fading.length) {
    overlay.remove();
    return;
  }
  const remove = () => overlay.remove();
  void Promise.all(fading.map(animation => animation.finished)).then(
    remove,
    remove,
  );
  setTimeout(remove, OVERLAY_CLOSE_LIMIT_MS);
}

/**
 * @param container
 * @return What Tab reaches in `container`, in order: not disabled, not
 *     taken out of the order (`tabindex="-1"`, as the tabs not chosen
 *     in Help & Settings), not hidden, not inside a folded <details>
 *     (final review R46: the first of them was taken for a tab Tab never
 *     reaches, so Shift+Tab left the window).
 */
export function tabbables(container: Element): HTMLElement[] {
  const controls = container.querySelectorAll<HTMLElement>(
    'input:not([type="hidden"]), textarea, select, button, a[href], ' +
      'summary, [tabindex]',
  );
  return [...controls].filter(node => {
    // `disabled` is undefined on links and summaries.
    const disabled = (node as {disabled?: boolean}).disabled === true;
    if (node.tabIndex < 0 || disabled || node.closest('[hidden]')) {
      return false;
    }
    // A group of radio buttons is one stop, as the browser tabs: the
    // ticked one, or the first when none is (pre-release check P6: Shift+Tab
    // from Export's second choice left the window).
    if (node instanceof HTMLInputElement && node.type === 'radio') {
      const group = [...controls].filter(
        other =>
          other instanceof HTMLInputElement &&
          other.type === 'radio' &&
          other.name === node.name &&
          other.form === node.form,
      ) as HTMLInputElement[];
      const stop = group.find(radio => radio.checked) ?? group[0];
      if (node.name && stop !== node) return false;
    }
    const folded = node.closest('details:not([open])');
    return (
      !folded || (node.tagName === 'SUMMARY' && node.parentElement === folded)
    );
  });
}

/** Keeps Tab inside `container` while a modal is open. */
export function trapFocus(event: KeyboardEvent, container: Element): void {
  const focusable = tabbables(container);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  // The window itself (a click on its text) or a control Tab does not
  // reach: Tab goes on from the ends.
  if (!focusable.includes(document.activeElement as HTMLElement)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * Keeps the keys for a window of ours while it is open, when the focus
 * has left it for the page behind (a click on the page, a focused
 * button that turned disabled): Esc closes it, Tab goes back into it,
 * and nothing reaches Danbooru's shortcuts or ours (final review R44: a
 * key meant for the memo could turn the page). Only the topmost window
 * does this; keys inside a window are its own to handle.
 * @param overlay The window's backdrop (`.pfp-overlay`).
 * @param onEscape
 * @return Stops it.
 */
export function holdKeys(
  overlay: HTMLElement,
  onEscape: () => void,
): () => void {
  const onKey = (event: KeyboardEvent) => {
    const open = document.querySelectorAll('.pfp-overlay:not(.pfp-closing)');
    if (open[open.length - 1] !== overlay) return;
    const target = event.target;
    if (target instanceof Node && overlay.contains(target)) return;
    event.stopPropagation();
    if (event.isComposing) return;
    // Nor does Enter or Space press what has the focus behind it
    // (pre-release check P6). Other keys keep the browser's own uses.
    if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
    if (event.key === 'Escape') {
      event.preventDefault();
      onEscape();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      const focusable = tabbables(overlay);
      focusable[event.shiftKey ? focusable.length - 1 : 0]?.focus();
    }
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}

/**
 * Keeps the press that opened a window from answering it (pre-release
 * check P5): a mouse's or a finger's click on one of its buttons or on its
 * backdrop within BACKDROP_GRACE_MS of opening (the second half of a
 * double click or a double tap), and Enter held down on one of its
 * buttons (the key repeats), press nothing. A click from the keyboard
 * (`detail` 0) and a new press of Enter answer at once.
 * @param overlay The window's backdrop (`.pfp-overlay`), just opened.
 * @return Whether a click on the backdrop is too soon to count.
 */
export function holdEarlyPresses(
  overlay: HTMLElement,
): (event: MouseEvent) => boolean {
  const openedAt = Date.now();
  const tooSoon = (event: MouseEvent) =>
    event.detail > 0 && Date.now() - openedAt < BACKDROP_GRACE_MS;
  const onButton = (event: Event) =>
    event.target instanceof Element && event.target.closest('button') !== null;
  overlay.addEventListener(
    'click',
    event => {
      if (!tooSoon(event) || !onButton(event)) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
  overlay.addEventListener(
    'keydown',
    event => {
      if (event.key === 'Enter' && event.repeat && onButton(event)) {
        event.preventDefault();
      }
    },
    true,
  );
  return tooSoon;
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
