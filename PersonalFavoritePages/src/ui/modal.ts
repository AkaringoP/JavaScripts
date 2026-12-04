// The modal frame shared by Export, Import and Help (phase 2, T2.4 #5).
import {DIALOG_ID} from '../config';
import {overlays} from '../registry';
import {
  ensureStyles,
  fitToVisualViewport,
  isOverlayOpen,
  keepTouches,
  makeElement,
  trapFocus,
} from './dom';

/**
 * A modal in the save dialog's frame, for the list page's Export, Import
 * and Help (D10): the same backdrop rule, Esc, Tab kept inside, fit
 * to the part of the screen that shows, focus handed back on close. It
 * takes the save dialog's slot, so pagehide closes it as well.
 * @param spec Buttons in Danbooru's order
 *     (primary first); Cancel (or `closeText`) is added at the end.
 *     `onClose` runs however the modal closes; `onCancel` after it, only
 *     when the user closed it (Cancel, Esc, the backdrop), not the code
 *     (the returned function, a page leaving).
 * @return Closes the modal; null when another overlay is open already.
 */
export function openModal({
  heading,
  body,
  buttons,
  onClose,
  onCancel,
  closeText = 'Cancel',
}: {
  heading: string;
  body: (Node | null)[];
  buttons: (Node | null)[];
  onClose?: () => void;
  onCancel?: () => void;
  closeText?: string;
}): (() => void) | null {
  if (isOverlayOpen()) return null;
  ensureStyles();
  const returnFocus = document.activeElement;
  const form = makeElement(
    'form',
    {
      className: 'pfp-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'pfp-dialog-heading',
      novalidate: true,
      onsubmit: (event: Event) => event.preventDefault(),
      onkeydown: (event: KeyboardEvent) => {
        // Keep Danbooru's shortcuts and ours out of the modal.
        event.stopPropagation();
        if (event.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          close(true);
        } else if (event.key === 'Tab') {
          trapFocus(event, form);
        }
      },
    },
    [
      makeElement('h2', {
        id: 'pfp-dialog-heading',
        className: 'pfp-dialog-heading',
        text: heading,
      }),
      ...body,
      makeElement('div', {className: 'pfp-dialog-buttons'}, [
        ...buttons,
        makeElement('button', {
          type: 'button',
          text: closeText,
          onclick: () => close(true),
        }),
      ]),
    ],
  );
  // Same backdrop rule as the save dialog: press and release on it.
  let pressedBackdrop = false;
  const overlay = makeElement(
    'div',
    {
      id: DIALOG_ID,
      className: 'pfp-overlay',
      onpointerdown: (event: PointerEvent) => {
        pressedBackdrop = event.target === overlay;
      },
      onclick: (event: MouseEvent) => {
        if (pressedBackdrop && event.target === overlay) close(true);
      },
    },
    [form],
  );
  let stopFitting = () => {};

  function close(byUser = false) {
    if (!overlay.isConnected) return;
    stopFitting();
    overlay.remove();
    overlays.dialogClose = null;
    if (onClose) onClose();
    if (returnFocus instanceof HTMLElement && returnFocus.isConnected) {
      returnFocus.focus({preventScroll: true});
    }
    if (byUser && onCancel) onCancel();
  }

  overlays.dialogClose = () => close();
  keepTouches(overlay);
  document.body.appendChild(overlay);
  stopFitting = fitToVisualViewport(overlay);
  // The first control that shows (a hidden file input cannot take it).
  // Typed as buttons: only hidden, disabled and focus() are read.
  const controls = form.querySelectorAll<HTMLButtonElement>(
    'input, select, textarea, button',
  );
  const first = [...controls].find(node => !node.hidden && !node.disabled);
  if (first) first.focus();
  return () => close();
}
