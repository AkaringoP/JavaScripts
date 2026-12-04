// The list page: takes over Danbooru's 404 at LIST_PATH (phase 2, T2.4 #10;
// PLAN D5, D8).
import {
  EXPORT_HOTKEY,
  FILTER_HOTKEY,
  IMPORT_HOTKEY,
  LOG_PREFIX,
  LIST_PATH,
  SUBNAV_NEW_ID,
} from '../../config';
import type {Hotkey} from '../../config';
import type {User} from '../../model/user';
import {
  app,
  overlayClosers,
  stateRefreshers,
  syncArrivals,
} from '../../registry';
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
import type {ListView, PageAction} from './view';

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
      // Danbooru's own Login link, back to this page after (navbar at
      // danbooru 03c4210; final review R51).
      const back = new URLSearchParams({url: LIST_PATH});
      root.replaceChildren(
        makeElement('p', {className: 'pfp-page-message'}, [
          makeElement('a', {href: `/login?${back}`, text: 'Log in'}),
          ' to use Favorite Pages.',
        ]),
      );
      return;
    }
    const actions = listActions(user);
    // Before the wait, so the header does not shift once the list shows.
    initListSubnav(actions);
    initImportDrop(user);
    await app.settingsReady;
    const view = createListView(user, actions);
    root.replaceChildren(view.element);
    stateRefreshers.add(view.reload);
    overlayClosers.add(() => view.closeMenu());
    // Pages a sync brings in are checked at once, not at the next visit:
    // their labels are this device's own (user request, 2026-12-04).
    syncArrivals.add(() => {
      void checkPageStates(user, undefined, 'unchecked').then(({notes}) =>
        view.showNotes(notes),
      );
    });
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
    void afterDrawn(user, view);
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
 * @param view The list, as drawn; its line above the list says what the
 *     checks did.
 */
async function afterDrawn(user: User, view: ListView): Promise<void> {
  try {
    // The time of the last purge (0 for none), or null when not due.
    if ((await claimDailyCheck(user.id, 'purge', Date.now())) !== null) {
      await purgeTombstones(user.id, tombstoneTtl(user.id));
    }
  } catch (err) {
    console.warn(LOG_PREFIX, 'tombstone purge failed', err);
  }
  const {read, notes} = await checkPageStates(user, view.read());
  view.showNotes(notes);
  await checkWatches(user, undefined, read ?? undefined);
}

/**
 * @param user
 * @return The list page's actions: New, Export, Import, Help & Settings.
 */
function listActions(user: User): PageAction[] {
  return [
    {
      text: 'New',
      title: 'Add a page by its URL',
      run: () => openSaveDialog({editable: true}),
      whenEmpty: true,
      primary: true,
    },
    {
      text: 'Export',
      title: 'Save your list to a file or the clipboard. Shortcut is e',
      run: () => openExportDialog(user),
    },
    {
      text: 'Import',
      title:
        'Add or merge pages from an export (file or pasted text). ' +
        'Shortcut is i',
      run: () => openImportDialog(user),
      whenEmpty: true,
    },
    {
      text: 'Help & Settings',
      title: 'How Favorite Pages works',
      run: () => openHelpDialog(),
    },
  ];
}

/**
 * Page actions for the list page, in a subnav like the ones on Danbooru's
 * index pages ("New", "Help", ...), apart from the view settings in the
 * page (Resolved 32). Danbooru's 404 page has no subnav, so one is made
 * with Danbooru's id and classes under the main menu. On phones it sits
 * in the menu, as on every Danbooru page (and in the page itself).
 * @param actions
 */
function initListSubnav(actions: readonly PageAction[]): void {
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
    ...actions.map((action, i) =>
      makeElement('button', {
        type: 'button',
        // The first is New.
        id: i === 0 ? SUBNAV_NEW_ID : null,
        className: 'pfp-subnav-action py-1.5 px-3',
        title: action.title,
        text: action.text,
        onclick: action.run,
      }),
    ),
  );
}
