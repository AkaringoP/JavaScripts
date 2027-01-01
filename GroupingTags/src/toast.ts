/**
 * @fileoverview Short messages in the corner of the screen, for something
 * that just happened. A fact that stays true is written where it applies.
 */

/** Green, brown for trouble that passes by itself, and red. */
export type ToastType = 'success' | 'warn' | 'error';

/** Long enough to read: bounds, and the time a character takes. */
const MIN_MS = 5000;
const MAX_MS = 10_000;
const MS_PER_CHARACTER = 80;
/** What is left once the pointer leaves, or the tab is looked at again. */
const REST_MS = 2000;
/** As long as the transition of .grouping-tags-toast. */
const LEAVE_MS = 300;

const CARRIED_KEY = 'grouping_tags_toast';
/** A page that took longer to come is not the one the toast was for. */
const CARRIED_MS = 30_000;

interface Carried {
  message: string;
  type: ToastType;
  at: number;
}

/** Where toasts go. Everything outside an open window cannot be used. */
function container(): HTMLElement {
  const windows = document.querySelectorAll('.grouping-tags-dialog[open]');
  const parent = windows[windows.length - 1] ?? document.body;
  const found = parent.querySelector<HTMLElement>(
    ':scope > .grouping-tags-toasts',
  );
  if (found) return found;
  const el = document.createElement('div');
  el.className = 'grouping-tags-toasts';
  parent.append(el);
  return el;
}

/**
 * Shows a message for as long as it takes to read. A click closes it.
 *
 * @param options.isCarried Shows it again on the next page when this one is
 *     left before its time is over, as a submit does.
 */
export function showToast(
  message: string,
  type: ToastType,
  {isCarried = false} = {},
): void {
  const parent = container();
  for (const shown of parent.children) {
    if (shown.textContent === message) shown.remove();
  }
  const toast = document.createElement('div');
  toast.className = `grouping-tags-toast gt-${type}`;
  // A window says itself what went wrong: not to be read out twice.
  if (parent.parentElement === document.body) {
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  }
  toast.textContent = message;
  parent.append(toast);
  // In the next frame, for the transition to run.
  requestAnimationFrame(() => toast.classList.add('gt-shown'));

  const carry = () => {
    const carried: Carried = {message, type, at: Date.now()};
    sessionStorage.setItem(CARRIED_KEY, JSON.stringify(carried));
  };
  if (isCarried) window.addEventListener('pagehide', carry);

  let timer = 0;
  const closeIn = (ms: number) => {
    clearTimeout(timer);
    timer = window.setTimeout(close, ms);
  };
  const close = () => {
    clearTimeout(timer);
    if (document.hidden) {
      document.addEventListener('visibilitychange', () => closeIn(REST_MS), {
        once: true,
      });
      return;
    }
    window.removeEventListener('pagehide', carry);
    toast.classList.remove('gt-shown');
    setTimeout(() => toast.remove(), LEAVE_MS);
  };
  toast.addEventListener('click', close);
  toast.addEventListener('pointerenter', () => clearTimeout(timer));
  toast.addEventListener('pointerleave', () => closeIn(REST_MS));
  closeIn(
    Math.min(MAX_MS, Math.max(MIN_MS, message.length * MS_PER_CHARACTER)),
  );
}

/** Shows the toast that the page before had no time for. */
export function showCarriedToast(): void {
  const saved = sessionStorage.getItem(CARRIED_KEY);
  if (!saved) return;
  sessionStorage.removeItem(CARRIED_KEY);
  const {message, type, at} = JSON.parse(saved) as Carried;
  if (Date.now() - at < CARRIED_MS) showToast(message, type);
}
