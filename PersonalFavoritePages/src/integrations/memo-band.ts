// Memo band (A1) (phase 2, T2.4 #11).
// A saved page shows its memo in a band at the top of Danbooru's content,
// so "why did I save this?" is answered where it is asked. One line until
// it is clicked; Hide puts it away until the page is left; Help turns it
// off for good. The memo may come from another user's file: text only,
// links left as text.
import {ALIAS_BAND_ID, LOG_PREFIX, MEMO_BAND_ID} from '../config';
import {app} from '../registry';
import {makeElement} from '../ui/dom';
import {makeIcon} from '../ui/icons';
import {saveCurrentPage} from './hotkeys';

/** The band and how to put a memo in it. */
interface MemoBand {
  element: HTMLElement;
  show: (memo: string) => void;
}

/** The band, once made; updated in place so focus stays where it is. */
let memoBand: MemoBand | null = null;
/** Set by Hide: the band stays away until the next page load. */
let memoBandHidden = false;
/** Whether a missing #page has been reported, so it is only once. */
let memoBandWarned = false;

/**
 * @return The band and how to put a memo in it.
 */
function createMemoBand(): MemoBand {
  let memo = '';
  let expanded = false;
  const text = makeElement('span', {className: 'pfp-memo-band-text'});
  const toggle = makeElement(
    'button',
    {
      type: 'button',
      className: 'pfp-memo-band-toggle',
      onclick: () => {
        expanded = !expanded;
        draw();
      },
    },
    [makeIcon('bookmark'), text],
  );
  const action = (label: string, name: string, onclick: () => void) =>
    makeElement('button', {
      type: 'button',
      className: 'pfp-memo-band-action',
      title: name,
      'aria-label': name,
      text: label,
      onclick,
    });
  const element = makeElement(
    'div',
    {
      id: MEMO_BAND_ID,
      className: 'pfp-memo-band pfp-saved',
      role: 'note',
      'aria-label': 'Favorite Pages memo',
    },
    [
      toggle,
      action('Edit', 'Edit memo', () => saveCurrentPage()),
      action('Hide', 'Hide memo', () => {
        memoBandHidden = true;
        element.remove();
      }),
    ],
  );

  /** Shut, the first line, with an ellipsis when more lines follow. */
  function draw(): void {
    const lines = memo.split('\n');
    text.textContent = expanded
      ? memo
      : lines.length > 1
        ? `${lines[0]} …`
        : lines[0];
    element.classList.toggle('pfp-memo-band-open', expanded);
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.title = expanded
      ? 'Show the first line only'
      : 'Show the whole memo';
  }

  return {
    element,
    show(next) {
      memo = next;
      draw();
    },
  };
}

/**
 * Shows `memo` in the band as the first thing in Danbooru's #page (after
 * the alias band, when that is there), or
 * takes the band away when there is none to show.
 * @param memo The saved page's memo; empty when the page is not
 *     saved.
 */
export function showMemoBand(memo: string): void {
  if (!memo || memoBandHidden || !app.settings.showMemoBand) {
    if (memoBand) memoBand.element.remove();
    return;
  }
  const page = document.getElementById('page');
  if (!page) {
    if (!memoBandWarned) {
      console.warn(LOG_PREFIX, '#page not found; the memo is not shown');
      memoBandWarned = true;
    }
    return;
  }
  memoBand = memoBand || createMemoBand();
  memoBand.show(memo);
  // Under the alias band, which asks for a decision (B.6).
  const above = document.getElementById(ALIAS_BAND_ID);
  if (above && above.parentElement === page) {
    if (above.nextElementSibling !== memoBand.element) {
      above.after(memoBand.element);
    }
  } else if (page.firstElementChild !== memoBand.element) {
    page.prepend(memoBand.element);
  }
}
