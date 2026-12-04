// The toast: a short message at the top right (phase 2, T2.4 #5).
import {
  TOAST_ACTION_MS,
  TOAST_CHAR_MS,
  TOAST_ERROR_MS,
  TOAST_ID,
  TOAST_MAX_MS,
  TOAST_MS,
} from '../config';
import {ensureStyles, makeElement} from './dom';

// setTimeout returns a Node-typed handle here, a number in the browser.
let toastTimer: ReturnType<typeof setTimeout> | number = 0;
// How long the toast stays once the pointer or the focus leaves it.
let restMs = TOAST_MS;

/** A button on a toast, such as Undo. */
export interface ToastAction {
  label: string;
  run: () => void;
}

/** Puts the toast away once restMs is over. */
function restartTimer(): void {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, restMs);
}

/**
 * @param message
 * @param least The shortest time it stays.
 * @return How long a toast stays: long enough to read it (final review
 *     R42), within its least and TOAST_MAX_MS.
 */
export function toastDuration(message: string, least: number): number {
  const reading = 1000 + Array.from(message).length * TOAST_CHAR_MS;
  return Math.min(TOAST_MAX_MS, Math.max(least, reading));
}

/**
 * Shows a short message at the top right; a new one replaces the last.
 * It stays as long as it takes to read, and while the pointer is on it;
 * a click or tap puts it away. Works on JSON documents too, where
 * Danbooru's styles are absent.
 * @param message
 * @param options `long` keeps a notice up at least as long as an error.
 *     `action` adds a button (Undo), which runs it and puts the toast
 *     away; the toast then stays at least TOAST_ACTION_MS, and while the
 *     button has the focus.
 */
export function showToast(
  message: string,
  {
    error = false,
    long = false,
    action,
  }: {error?: boolean; long?: boolean; action?: ToastAction} = {},
): void {
  ensureStyles();
  let toast = document.getElementById(TOAST_ID);
  if (!toast) {
    toast = makeElement('div', {
      id: TOAST_ID,
      className: 'pfp-toast',
      role: 'status',
      'aria-live': 'polite',
      onclick: hideToast,
      // Held while read; the time starts over, short, once left.
      onpointerenter: () => clearTimeout(toastTimer),
      onpointerleave: restartTimer,
      onfocusin: () => clearTimeout(toastTimer),
      onfocusout: restartTimer,
    });
    document.body.appendChild(toast);
  }
  const button =
    action &&
    makeElement('button', {
      type: 'button',
      className: 'pfp-toast-action',
      text: action.label,
      onclick: (event: MouseEvent) => {
        event.stopPropagation();
        hideToast();
        action.run();
      },
    });
  toast.replaceChildren(
    makeElement('span', {className: 'pfp-toast-text', text: message}),
    ...(button ? [button] : []),
  );
  toast.classList.toggle('pfp-toast-error', error);
  toast.classList.toggle('pfp-toast-with-action', Boolean(button));
  restMs = button ? TOAST_ERROR_MS : TOAST_MS;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(
    hideToast,
    toastDuration(
      message,
      button ? TOAST_ACTION_MS : error || long ? TOAST_ERROR_MS : TOAST_MS,
    ),
  );
}

export function hideToast(): void {
  clearTimeout(toastTimer);
  const toast = document.getElementById(TOAST_ID);
  if (toast) toast.remove();
}
