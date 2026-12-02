// Keyboard shortcuts page (Resolved 56) (phase 2, T2.4 #11).
import {
  EXPORT_HOTKEY,
  IMPORT_HOTKEY,
  LIST_HOTKEY,
  SAVE_HOTKEY,
} from '../config';
import type {Hotkey} from '../config';
import {makeElement} from '../ui/dom';
import {hotkeyKeys} from '../ui/keys';

/** Danbooru's keyboard shortcuts page, and our box on it (or its copy). */
const SHORTCUTS_PATH = '/static/keyboard_shortcuts';
const SHORTCUTS_SECTION_CLASS = 'pfp-shortcuts';

/**
 * Danbooru's keyboard shortcuts get a "Favorite Pages" box after
 * "Favorite Groups", built like the boxes around it: on the page itself
 * (/static/keyboard_shortcuts), and in the window the ? key opens over
 * any page, which Danbooru fills from that page's HTML into a jQuery UI
 * dialog appended to <body> (shortcuts.js, Shortcuts.keyboard_shortcuts).
 * The list page's q is left out: it is Danbooru's own "Focus search box",
 * which the list's filter answers.
 */
export function initShortcutsHelp(): void {
  if (location.pathname === SHORTCUTS_PATH) addShortcutsBox(document);
  new MutationObserver(records => {
    for (const {addedNodes} of records) {
      for (const node of addedNodes) {
        if (node instanceof Element && node.classList.contains('ui-dialog')) {
          addShortcutsBox(node);
        }
      }
    }
  }).observe(document.body, {childList: true});
}

/**
 * @param root The shortcuts page, or the ? window.
 */
function addShortcutsBox(root: Document | Element): void {
  const heading = [...root.querySelectorAll('h2')].find(
    node => node.textContent!.trim() === 'Favorite Groups',
  );
  // Any other dialog: not the shortcuts.
  if (!heading || !heading.parentElement) return;
  if (root.querySelector(`.${SHORTCUTS_SECTION_CLASS}`)) return;
  const item = (hotkey: Hotkey, text: string) =>
    makeElement('li', {}, [...hotkeyKeys(hotkey), ` ${text}`]);
  heading.parentElement.after(
    makeElement(
      'div',
      {
        className: SHORTCUTS_SECTION_CLASS,
      },
      [
        makeElement('h2', {text: 'Favorite Pages'}),
        makeElement('ul', {className: 'space-y-2'}, [
          item(SAVE_HOTKEY, 'Save this page (or edit it)'),
          item(LIST_HOTKEY, 'Open the Favorite Pages panel'),
          item(EXPORT_HOTKEY, 'Export (list page)'),
          item(IMPORT_HOTKEY, 'Import (list page)'),
        ]),
      ],
    ),
  );
}
