// The toast: a short message at the top right (phase 2, T2.4 #5).
import {TOAST_ERROR_MS, TOAST_ID, TOAST_MS} from '../config';
import {ensureStyles, makeElement} from './dom';

// setTimeout returns a Node-typed handle here, a number in the browser.
let toastTimer: ReturnType<typeof setTimeout> | number = 0;

/**
 * Shows a short message at the top right; a new one replaces the last.
 * Works on JSON documents too, where Danbooru's styles are absent.
 * @param message
 * @param options `long` keeps a notice up as long as an error, to be read
 *     in full.
 */
export function showToast(
  message: string,
  {error = false, long = false}: {error?: boolean; long?: boolean} = {},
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
    });
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.toggle('pfp-toast-error', error);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, error || long ? TOAST_ERROR_MS : TOAST_MS);
}

export function hideToast(): void {
  clearTimeout(toastTimer);
  const toast = document.getElementById(TOAST_ID);
  if (toast) toast.remove();
}
