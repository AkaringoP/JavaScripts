// The list page: takes over Danbooru's 404 at LIST_PATH (phase 2, T2.4 #10;
// PLAN D5, D8).
import {
  EXPORT_HOTKEY,
  FILTER_HOTKEY,
  IMPORT_HOTKEY,
  LOG_PREFIX,
  LIST_PATH,
  REJECT_MESSAGES,
  SUBNAV_NEW_ID,
} from '../../config';
import type {Hotkey} from '../../config';
import type {ListRead} from '../../model/page-state';
import type {User} from '../../model/user';
import {app, overlayClosers, stateRefreshers} from '../../registry';
import {purgeTombstones} from '../../storage/pages';
import {claimDailyCheck} from '../../storage/settings';
import {tombstoneTtl} from '../sync/connection';
import {makeElement} from '../../ui/dom';
import {isHotkeyEvent, matchesHotkey} from '../../ui/keys';
import {openExportDialog} from '../export';
import {openHelpDialog} from '../help';
import {initImportDrop, openImportDialog} from '../import/dialog';
import {openSaveDialog} from '../save-dialog';
import {checkPageStates} from '../page-status';
import {checkWatches} from '../watch-check';
import {titleBeforeList} from './title';
import {createListView} from './view';

/**
 * Takes over Danbooru's 404 page at LIST_PATH (PLAN D5). Steps aside if
 * the page is no longer a 404, i.e. Danbooru now owns the route.
 * @param user
 */
export async function initListPage(user: User | null): Promise<void> {
  const root = document.getElementById('a-not-found');
  if (!root) {
    console.warn(
      LOG_PREFIX,
      `${LIST_PATH} is not a 404 page any more;`,
      'the list page is disabled',
    );
    // The page is Danbooru's own now: give it back its title.
    if (titleBeforeList !== null) document.title = titleBeforeList;
    return;
  }
  document.title = 'Favorite Pages | Danbooru';
  try {
    if (!user) {
      root.replaceChildren(
        makeElement('p', {
          className: 'pfp-page-message',
          text: REJECT_MESSAGES.loggedOut,
        }),
      );
      return;
    }
    // Before the wait, so the header does not shift once the list shows.
    initListSubnav(user);
    initImportDrop(user);
    await app.settingsReady;
    const view = createListView(user);
    root.replaceChildren(view.element);
    stateRefreshers.add(view.reload);
    overlayClosers.add(() => view.closeMenu());
    // q, and the subnav's e and i (Resolved 56).
    const listKeys: Array<[Readonly<Hotkey>, () => unknown]> = [
      [FILTER_HOTKEY, () => view.focusFilter()],
      [EXPORT_HOTKEY, () => openExportDialog(user)],
      [IMPORT_HOTKEY, () => openImportDialog(user)],
    ];
    document.addEventListener('keydown', event => {
      if (!isHotkeyEvent(event)) return;
      const entry = listKeys.find(([hotkey]) => matchesHotkey(event, hotkey));
      if (!entry) return;
      // Also keeps the key from being typed into what opens.
      event.preventDefault();
      entry[1]();
    });
    // Back / Forward between list pages (see goToPage).
    window.addEventListener('popstate', view.showPageFromUrl);
    // The list first; what follows reads what it read (final review R35:
    // the first rows of 10,000 waited 1.35 s behind eight reads of the
    // list and the purge).
    await view.reload();
    void afterDrawn(user, view.read());
  } catch (err) {
    // A list that could not be drawn says so, instead of a blank page
    // or a half-drawn one that reads as empty (Resolved 60).
    console.error(LOG_PREFIX, err);
    root.replaceChildren(
      makeElement('p', {
        className: 'pfp-page-message',
        text:
          'Favorite Pages could not be shown. The browser console ' +
          'has the details.',
      }),
    );
  } finally {
    // Lifts LIST_CLOAK_CSS once the list (or a message) is in place.
    root.classList.add('pfp-ready');
  }
}

/**
 * What the list page does once the list shows: removals past their time
 * purged, once a day, then the day's checks, then the watches (a wiki
 * page moved on to a new tag is watched at its new address).
 * @param user
 * @param read What the list read.
 */
async function afterDrawn(user: User, read: ListRead): Promise<void> {
  try {
    // The time of the last purge (0 for none), or null when not due.
    if ((await claimDailyCheck(user.id, 'purge', Date.now())) !== null) {
      await purgeTombstones(user.id, tombstoneTtl(user.id));
    }
  } catch (err) {
    console.warn(LOG_PREFIX, 'tombstone purge failed', err);
  }
  const checked = await checkPageStates(user, read);
  await checkWatches(user, undefined, checked ?? undefined);
}

/**
 * Page actions for the list page, in a subnav like the ones on Danbooru's
 * index pages ("New", "Help", ...), apart from the view settings in the
 * page (Resolved 32). Danbooru's 404 page has no subnav, so one is made
 * with Danbooru's id and classes under the main menu. On phones it sits
 * in the menu, as on every Danbooru page.
 * @param user
 */
function initListSubnav(user: User): void {
  if (document.getElementById(SUBNAV_NEW_ID)) return;
  const nav = document.getElementById('nav');
  if (!nav) {
    console.warn(LOG_PREFIX, 'navbar #nav not found; no list page actions');
    return;
  }
  let subnav = document.getElementById('subnav-menu');
  if (!subnav) {
    subnav = makeElement('div', {
      id: 'subnav-menu',
      className: 'flex flex-wrap items-center px-5 sm:p-2',
    });
    nav.appendChild(subnav);
  }
  subnav.append(
    makeElement('button', {
      type: 'button',
      id: SUBNAV_NEW_ID,
      className: 'pfp-subnav-action py-1.5 px-3',
      title: 'Add a page by its URL',
      text: 'New',
      onclick: () => openSaveDialog({editable: true}),
    }),
    makeElement('button', {
      type: 'button',
      className: 'pfp-subnav-action py-1.5 px-3',
      title: 'Save your list to a file or the clipboard. Shortcut is e',
      text: 'Export',
      onclick: () => openExportDialog(user),
    }),
    makeElement('button', {
      type: 'button',
      className: 'pfp-subnav-action py-1.5 px-3',
      title:
        'Add or merge pages from an export (file or pasted text). ' +
        'Shortcut is i',
      text: 'Import',
      onclick: () => openImportDialog(user),
    }),
    makeElement('button', {
      type: 'button',
      className: 'pfp-subnav-action py-1.5 px-3',
      title: 'How Favorite Pages works',
      text: 'Help & Settings',
      onclick: () => openHelpDialog(),
    }),
  );
}
