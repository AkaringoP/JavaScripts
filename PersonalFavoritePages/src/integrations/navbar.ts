// Navbar item (PLAN D9-B) (phase 2, T2.4 #11).
import {
  DOUBLE_CLICK_MS,
  LIST_HOTKEY,
  LIST_PATH,
  LONG_PRESS_MS,
  LOG_PREFIX,
  NAV_LINK_ID,
  NAV_PANEL_ID,
  NAV_SAVE_ID,
  QUICK_SAVED_MS,
  REJECT_MESSAGES,
  SWIPE_START_PX,
} from '../config';
import type {RejectReason} from '../config';
import {openPopover} from '../features/popover';
import type {ActiveRecord} from '../model/record';
import type {User} from '../model/user';
import {app, stateRefreshers} from '../registry';
import {listNewItemPages} from '../storage/page-state';
import {findSavedPage} from '../storage/pages';
import {isMobileLayout, makeElement} from '../ui/dom';
import {makeIcon} from '../ui/icons';
import {formatHotkey} from '../ui/keys';
import {checkCurrentPage} from './current-page';
import {quickSaveCurrentPage, saveCurrentPage} from './hotkeys';
import {showMemoBand} from './memo-band';

/**
 * Shows on the save button whether the page is saved: a filled bookmark
 * and an edit label once it is, the reason when the page cannot be saved.
 * The click still runs, so touch users see the reason too.
 * @param button
 * @param saved
 * @param blockedReason
 */
function showSavedState(
  button: HTMLElement,
  saved: boolean,
  blockedReason: RejectReason | null,
): void {
  const label = blockedReason
    ? REJECT_MESSAGES[blockedReason]
    : saved
      ? 'Edit this page in Favorite Pages'
      : 'Save this page to Favorite Pages';
  button.classList.toggle('pfp-saved', saved);
  button.classList.toggle('pfp-blocked', blockedReason !== null);
  button.title = label;
  button.setAttribute('aria-label', label);
}

/**
 * Keeps the save button and the memo band in step with the list: now,
 * and after every save, removal or bfcache restore. Both come from the
 * one lookup the button needs anyway (A1), so the band costs no extra
 * storage read or request.
 * @param user
 * @param button
 */
function trackCurrentPage(user: User, button: HTMLElement): void {
  const update = async () => {
    const checked = checkCurrentPage();
    let saved: ActiveRecord | null = null;
    if (checked.ok) {
      try {
        saved = await findSavedPage(user.id, checked.url);
      } catch (err) {
        console.error(LOG_PREFIX, err);
      }
    }
    showSavedState(button, saved !== null, checked.ok ? null : checked.reason);
    await app.settingsReady;
    showMemoBand(saved ? saved.memo : '');
  };
  stateRefreshers.add(update);
  void update();
}

/**
 * A dot on the panel button while a saved page shows NEW (feature C: a
 * watched page's new items, an unread forum topic): from what is stored,
 * so no page view asks Danbooru. Kept in step as the list changes (a
 * check, a visit, a watch turned off), like the save button.
 * @param user
 * @param button The panel button.
 */
function trackNewItems(user: User, button: HTMLElement): void {
  const update = async () => {
    let fresh = false;
    try {
      fresh = (await listNewItemPages(user.id)).length > 0;
    } catch (err) {
      console.warn(LOG_PREFIX, 'new items unavailable', err);
    }
    button.classList.toggle('pfp-has-new', fresh);
    const label = 'Open the Favorite Pages panel';
    const news = fresh ? ': some pages show NEW' : '';
    button.title = `${label} (${formatHotkey(LIST_HOTKEY)})${news}`;
    button.setAttribute('aria-label', label + news);
  };
  stateRefreshers.add(update);
  void update();
}

/**
 * Wires the navbar save button: a click opens the dialog; a mouse
 * double-click (the dialog waits DOUBLE_CLICK_MS to tell) or a touch held
 * for LONG_PRESS_MS saves at once (Resolved 47). Taps, pens and the
 * keyboard open the dialog immediately.
 * @param button
 */
function addQuickSave(button: HTMLElement): void {
  let clickTimer: ReturnType<typeof setTimeout> | 0 = 0;
  let holdTimer: ReturnType<typeof setTimeout> | 0 = 0;
  let pointerType = '';
  let held = false;
  let start: {x: number; y: number} | null = null;
  let flashTimer: ReturnType<typeof setTimeout> | 0 = 0;
  const stopHold = () => {
    clearTimeout(holdTimer);
    holdTimer = 0;
    button.classList.remove('pfp-pressing');
    start = null;
  };
  // Firefox on Android ignores navigator.vibrate (turned off there since
  // 2020), so a flash on the button is what tells the finger it saved.
  const quickSave = async () => {
    if (!(await quickSaveCurrentPage())) return;
    clearTimeout(flashTimer);
    button.classList.add('pfp-quick-saved');
    flashTimer = setTimeout(
      () => button.classList.remove('pfp-quick-saved'),
      QUICK_SAVED_MS,
    );
  };
  button.style.setProperty('--pfp-hold-ms', `${LONG_PRESS_MS}ms`);
  button.addEventListener('pointerdown', event => {
    pointerType = event.pointerType;
    held = false;
    // Settings can turn quick save off: a hold is then just a press.
    if (event.pointerType !== 'touch' || !app.settings.quickSave) return;
    stopHold();
    start = {x: event.clientX, y: event.clientY};
    button.classList.add('pfp-pressing');
    holdTimer = setTimeout(() => {
      stopHold();
      held = true;
      if (navigator.vibrate) navigator.vibrate(30);
      void quickSave();
    }, LONG_PRESS_MS);
  });
  button.addEventListener('pointermove', event => {
    // A finger that wandered off is scrolling, not holding.
    if (
      start &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) >
        SWIPE_START_PX
    ) {
      stopHold();
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
    button.addEventListener(type, stopHold);
  }
  // A long touch makes the browser offer its context menu.
  button.addEventListener('contextmenu', event => {
    if (pointerType === 'touch') event.preventDefault();
  });
  button.addEventListener('click', event => {
    if (held) {
      // The release after a quick save is not a tap.
      held = false;
      return;
    }
    // Keyboard clicks have detail 0 and no pointer type worth waiting on;
    // without quick save there is no second click to wait for.
    if (
      pointerType !== 'mouse' ||
      event.detail === 0 ||
      !app.settings.quickSave
    ) {
      saveCurrentPage();
      return;
    }
    if (clickTimer) {
      clearTimeout(clickTimer);
      clickTimer = 0;
      void quickSave();
      return;
    }
    clickTimer = setTimeout(() => {
      clickTimer = 0;
      saveCurrentPage();
    }, DOUBLE_CLICK_MS);
  });
}

/**
 * The Favorite Pages items in Danbooru's main menu, right after "More »":
 * a button that saves the page being viewed, a button that opens the
 * quick list, and the link to the list page. On a desktop they sit in
 * that order; the phone menu puts the panel button at the row's right end
 * and slides the list in from the right (Resolved 38, 39). The phone menu
 * shows the same #main-menu, so this one insertion covers both
 * (Resolved 13).
 * @param user
 */
export function initNavItem(user: User): void {
  if (document.getElementById(NAV_LINK_ID)) return;
  const menu = document.getElementById('main-menu');
  if (!menu) {
    console.warn(LOG_PREFIX, 'navbar #main-menu not found');
    return;
  }
  const onList = location.pathname === LIST_PATH;
  const link = makeElement('a', {
    id: NAV_LINK_ID,
    // Danbooru's nav_link_to classes; "current font-bold" marks the page
    // being viewed.
    className: onList ? 'py-1.5 px-3 current font-bold' : 'py-1.5 px-3',
    href: LIST_PATH,
    text: 'Favorite Pages',
  });
  // The list itself cannot be saved, so it gets no button.
  const button = onList
    ? null
    : makeElement(
        'button',
        {
          type: 'button',
          id: NAV_SAVE_ID,
          className: 'pfp-nav-button pfp-nav-save',
        },
        [makeIcon('bookmark')],
      );
  if (button) addQuickSave(button);
  // How the panel button was pressed: a tap leaves the filter unfocused,
  // so the on-screen keyboard does not cover half the panel.
  let panelPointer = '';
  const panelButton = makeElement(
    'button',
    {
      type: 'button',
      id: NAV_PANEL_ID,
      className: 'pfp-nav-button pfp-nav-panel',
      title: `Open the Favorite Pages panel (${formatHotkey(LIST_HOTKEY)})`,
      'aria-label': 'Open the Favorite Pages panel',
      'aria-haspopup': 'dialog',
      onpointerdown: (event: PointerEvent) => {
        panelPointer = event.pointerType;
      },
      onclick: () => {
        // In the phone menu it slides in from the right; on a desktop it is
        // the same popover as the hotkey's.
        openPopover({
          drawer: isMobileLayout(),
          focusFilter: panelPointer !== 'touch',
        });
        panelPointer = '';
      },
    },
    [makeIcon('list')],
  );
  // Desktop: save, panel, link (Resolved 38, 39). The phone menu moves the
  // panel button to the row's right end with CSS order.
  const item = makeElement('span', {className: 'pfp-nav-item'}, [
    button,
    panelButton,
    link,
  ]);
  const more = document.getElementById('nav-more');
  if (more) {
    more.after(item);
    // Danbooru marks "More »" as current on every static page, and the
    // list is drawn over its static 404 page.
    if (onList) more.classList.remove('current', 'font-bold');
  } else {
    console.warn(LOG_PREFIX, 'navbar "More »" not found');
    menu.appendChild(item);
  }
  if (button) trackCurrentPage(user, button);
  trackNewItems(user, panelButton);
}
