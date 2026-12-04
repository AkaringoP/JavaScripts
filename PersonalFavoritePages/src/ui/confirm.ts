// A question with two answers, in a window of ours rather than the
// browser's confirm(): it can carry a "Don't ask again" box (final review
// R41, user decision 2026-12-04) and opens over another window of ours
// (the save dialog, Help & Settings), above it.
import {overlayClosers} from '../registry';
import {
  ensureStyles,
  fitToVisualViewport,
  hideOverlay,
  holdEarlyPresses,
  holdKeys,
  isShown,
  keepTouches,
  makeElement,
  showOverlay,
  trapFocus,
} from './dom';

/** What the user answered. */
export type ConfirmAnswer = {
  confirmed: boolean;
  /** "Don't ask again" was ticked (only when offered and confirmed). */
  dontAsk: boolean;
};

let lastId = 0;

/**
 * Asks, and waits for the answer. Esc, Cancel, the backdrop or a page
 * leaving answer no.
 * @param spec `text` the question; `detail` a line under it; `confirm`
 *     the button that says yes (focused, as the browser's OK is);
 *     `cancel` the one that says no; `danger` for what removes
 *     something; `askAgain` offers "Don't ask again".
 * @return The answer.
 */
export function askToConfirm({
  text,
  detail,
  confirm,
  cancel = 'Cancel',
  danger = false,
  askAgain = false,
}: {
  text: string;
  detail?: string;
  confirm: string;
  cancel?: string;
  danger?: boolean;
  askAgain?: boolean;
}): Promise<ConfirmAnswer> {
  ensureStyles();
  const id = `pfp-confirm-${++lastId}`;
  const returnFocus = document.activeElement;
  return new Promise(resolve => {
    const box = askAgain
      ? makeElement('input', {type: 'checkbox', name: 'dontAsk'})
      : null;
    const yes = makeElement('button', {
      type: 'submit',
      className: danger ? 'button-danger' : 'button-primary',
      text: confirm,
    });
    const form = makeElement(
      'form',
      {
        className: 'pfp-dialog pfp-confirm',
        role: 'alertdialog',
        'aria-modal': 'true',
        'aria-labelledby': `${id}-text`,
        'aria-describedby': detail ? `${id}-detail` : null,
        // A click on its text keeps the focus, and the keys, here.
        tabindex: -1,
        novalidate: true,
        onsubmit: (event: Event) => {
          event.preventDefault();
          close(true);
        },
        onkeydown: (event: KeyboardEvent) => {
          // Neither Danbooru's shortcuts nor the window below.
          event.stopPropagation();
          if (event.isComposing) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            close(false);
          } else if (event.key === 'Tab') {
            trapFocus(event, form);
          }
        },
      },
      [
        makeElement('p', {
          id: `${id}-text`,
          className: 'pfp-confirm-text',
          text,
        }),
        detail
          ? makeElement('p', {
              id: `${id}-detail`,
              className: 'pfp-confirm-detail',
              text: detail,
            })
          : null,
        box
          ? makeElement('label', {className: 'pfp-check'}, [
              box,
              makeElement('span', {text: "Don't ask again"}),
            ])
          : null,
        makeElement('div', {className: 'pfp-dialog-buttons'}, [
          yes,
          makeElement('button', {
            type: 'button',
            text: cancel,
            onclick: () => close(false),
          }),
        ]),
      ],
    );
    let pressedBackdrop = false;
    const overlay = makeElement(
      'div',
      {
        id,
        className: 'pfp-overlay pfp-confirm-overlay',
        onpointerdown: (event: PointerEvent) => {
          pressedBackdrop = event.target === overlay;
        },
        onclick: (event: MouseEvent) => {
          if (pressedBackdrop && event.target === overlay && !tooSoon(event)) {
            close(false);
          }
        },
      },
      [form],
    );
    const tooSoon = holdEarlyPresses(overlay);
    const leave = () => close(false);
    let stopFitting = () => {};
    let stopKeys = () => {};

    function close(confirmed: boolean) {
      if (!isShown(overlay)) return;
      stopFitting();
      stopKeys();
      overlayClosers.delete(leave);
      hideOverlay(overlay);
      if (returnFocus instanceof HTMLElement && returnFocus.isConnected) {
        returnFocus.focus({preventScroll: true});
      }
      resolve({confirmed, dontAsk: confirmed && Boolean(box?.checked)});
    }

    overlayClosers.add(leave);
    keepTouches(overlay);
    showOverlay(overlay);
    stopFitting = fitToVisualViewport(overlay);
    stopKeys = holdKeys(overlay, leave);
    yes.focus();
  });
}
