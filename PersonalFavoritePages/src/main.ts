// @ts-nocheck
// The v1.x userscript's body, moved here whole for the TypeScript
// conversion (phase 2, T2.1). Modules are taken out of it one at a time
// (T2.4); the type check and lint skip this file until it is emptied
// (T2.8).
import {
  exposeForTests,
} from './debug';

import {
  EXPORT_HOTKEY,
  IMPORT_HOTKEY,
  LOG_PREFIX,
  LIST_PATH,
  TITLE_MAX,
  SORT_STEP,
  DEFAULT_SETTINGS,
  SAVABLE_FORM_PATTERN,
  ERROR_ACTIONS,
  FORM_ACTIONS,
  REJECT_MESSAGES,
  TITLE_SUFFIX_PATTERN,
  FORUM_TOPIC_PATTERN,
  FORUM_POSTS_PER_PAGE,
  FORUM_LIMIT_MAX,
  ALIAS_NOTICE,
  LIST_CLOAK_ID,
  LIST_CLOAK_CSS,
  LATEST_CLOAK_ID,
  LATEST_CLOAK_CSS,
  NAV_LINK_ID,
  NAV_SAVE_ID,
  NAV_PANEL_ID,
  MEMO_BAND_ID,
  SWIPE_START_PX,
  DOUBLE_CLICK_MS,
  LONG_PRESS_MS,
  QUICK_SAVED_MS,
} from './config';
import GLOBAL_CSS from './styles.css?inline';
import {
  sanitizeUrl,
  classify,
} from './model/url';
import {
  getCurrentUser,
} from './model/user';
import {
  clampText,
  suggestTitle,
} from './model/title';
import {
  isReportUrl,
  isLatest,
  localDate,
  latestByDefault,
  openableUrl,
  withLatest,
} from './model/latest';
import {
  requestToPromise,
  withStore,
} from './storage/db';
import {
  listPages,
  listAllRecords,
  getPageByUrl,
  findSavedPage,
  defaultSaveUrl,
  countPages,
  savePage,
  updatePage,
  deletePage,
  deletePages,
  purgeTombstones,
  reorderPage,
  setPagePinned,
  renumberAll,
} from './storage/pages';
import {
  getSettings,
  readSettings,
  saveSettings,
  claimAliasCheck,
  restoreAliasCheckTime,
} from './storage/settings';
import {
  app,
  overlays,
  stateRefreshers,
  overlayClosers,
  runAll,
  notifyPagesChanged,
} from './registry';
import {
  isHtmlDocument,
  injectStyles,
  ensureStyles,
  makeElement,
  isMobileLayout,
  isOverlayOpen,
  describeError,
} from './ui/dom';
import {
  showToast,
  hideToast,
} from './ui/toast';
import {
  makeIcon,
} from './ui/icons';
import {
  countJsonValues,
  parseImport,
} from './features/import/parse';
import {
  planSync,
  planAdd,
} from './features/import/plan';
import {
  applyImport,
} from './features/import/apply';
import {
  closeSaveDialog,
  openSaveDialog,
  makeField,
} from './features/save-dialog';
import {
  exportData,
  exportFileName,
} from './features/export';
import {
  sortPages,
  typeOfUrl,
  filterPages,
} from './model/order';
import {
  hotkeyKeys,
  formatHotkey,
  isHotkeyEvent,
  matchesHotkey,
} from './ui/keys';
import {
  closePopover,
  openPopover,
} from './features/popover';
import {
  pageNumberFromUrl,
  listPageHref,
} from './features/list-page/address';
import {
  sortOrderBetween,
  movePage,
} from './features/list-page/move';
import {
  initListPage,
} from './features/list-page';
import {
  titleBeforeList,
  retitleListPage,
} from './features/list-page/title';
import {
  fetchAliases,
  moveAliasedWiki,
  wikiTagOf,
} from './features/wiki-alias';

// ==========================================================================
// === Model (PLAN D2, D3, D13) =============================================
// ==========================================================================

/**
 * Whether the page being viewed can be saved, and its URL if so. Adds the
 * checks that only make sense for an open page (PLAN D13-5).
 * @return {!UrlCheck}
 */
function checkCurrentPage() {
  // JSON / XML documents have no Danbooru body attributes, so the account
  // cannot be confirmed there (PLAN D13). Tampermonkey on Whale does run
  // on them (measured), so this reason does reach the user.
  if (!isHtmlDocument()) {
    return {ok: false, reason: 'notHtml'};
  }
  if (!getCurrentUser()) return {ok: false, reason: 'loggedOut'};
  const checked = sanitizeUrl(location.href);
  if (!checked.ok) return checked;
  const {controller, action} = document.body.dataset;
  if (controller === 'static' && ERROR_ACTIONS.has(action)) {
    return {ok: false, reason: 'errorPage'};
  }
  if (FORM_ACTIONS.has(action) &&
      !SAVABLE_FORM_PATTERN.test(new URL(checked.url).pathname)) {
    return {ok: false, reason: 'form'};
  }
  return checked;
}

// ==========================================================================
// === Save dialog (PLAN D4) ================================================
// ==========================================================================

// ==========================================================================
// === Quick-jump popover (PLAN D7) =========================================
// ==========================================================================

// ==========================================================================
// === Hotkeys (PLAN D7) ====================================================
// ==========================================================================


/**
 * Which setting holds each hotkey, and what it does. `run` returns whether
 * it reacted; a key that did nothing (e.g. logged out) is left alone.
 */
const HOTKEY_ACTIONS = Object.freeze([
  {settingKey: 'hotkeySave', run: saveCurrentPage},
  {settingKey: 'hotkeyList', run: openPopover},
]);

/** @param {!KeyboardEvent} event */
function onGlobalKeydown(event) {
  if (!isHotkeyEvent(event)) return;
  const action = HOTKEY_ACTIONS.find(
      ({settingKey}) => matchesHotkey(event, app.settings[settingKey]));
  if (action && action.run()) event.preventDefault();
}

/**
 * The save hotkey: opens the dialog for the page being viewed.
 * @return {boolean} False for logged-out visitors, who get no reaction at
 *     all (PLAN D2-2).
 */
function saveCurrentPage() {
  const checked = checkCurrentPage();
  if (checked.ok) {
    openSaveDialog({url: checked.url, title: suggestTitle(checked.url)});
  } else if (checked.reason === 'loggedOut') {
    return false;
  } else {
    showToast(REJECT_MESSAGES[checked.reason], {error: true});
  }
  return true;
}

/**
 * Saves the page being viewed without the dialog: title suggested, no
 * memo, a forum topic or report following its latest state like the
 * dialog's default. A page that is already saved opens the dialog
 * instead, so a slip never removes or overwrites anything (Resolved 47).
 * @return {!Promise<boolean>} Whether it saved.
 */
async function quickSaveCurrentPage() {
  const checked = checkCurrentPage();
  if (!checked.ok) {
    saveCurrentPage();
    return false;
  }
  const user = getCurrentUser();
  if (!user || isOverlayOpen()) return false;
  try {
    if (await findSavedPage(user.id, checked.url)) {
      saveCurrentPage();
      return false;
    }
    await savePage(user.id, {
      url: defaultSaveUrl(checked.url), title: suggestTitle(checked.url),
    });
    showToast('Saved to Favorite Pages.');
    notifyPagesChanged();
    return true;
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
    return false;
  }
}

async function loadSettings() {
  try {
    app.settings = await getSettings();
  } catch (err) {
    console.warn(LOG_PREFIX, 'settings unavailable, using defaults', err);
  }
}

// ==========================================================================
// === List page (PLAN D5, D8) ==============================================
// ==========================================================================

/** Danbooru's keyboard shortcuts page, and our box on it (or its copy). */
const SHORTCUTS_PATH = '/static/keyboard_shortcuts';
const SHORTCUTS_SECTION_CLASS = 'pfp-shortcuts';
// ==========================================================================
// === Export (PLAN D10) ====================================================
// ==========================================================================

// ==========================================================================
// === Help (Resolved 58) ===================================================
// ==========================================================================

// ==========================================================================
// === Profile row (PLAN D6) ================================================
// ==========================================================================

/**
 * /profile renders the same page as /users/<own id> without redirecting
 * (Resolved 8).
 * @param {{id: number}} user
 * @return {boolean}
 */
function isOwnProfile(user) {
  if (location.pathname === '/profile') return true;
  const match = /^\/users\/(\d+)$/.exec(location.pathname);
  return match !== null && Number(match[1]) === user.id;
}

/**
 * Adds "Favorite Pages: N" under Favorite Groups in the statistics table.
 * @param {{id: number}} user
 * @return {!Promise<void>}
 */
async function initProfileRow(user) {
  if (!isOwnProfile(user)) return;
  const table = /** @type {?HTMLTableElement} */ (
      document.querySelector('table.user-statistics'));
  if (!table) {
    console.warn(LOG_PREFIX, 'profile statistics table not found');
    return;
  }
  let row = table.querySelector('tr.pfp-profile-row');
  if (!row) {
    const labelled = (label) => [...table.querySelectorAll('tr')].find(
        (tr) => tr.querySelector('th')?.textContent.trim() === label);
    const anchor = labelled('Favorite Groups') || labelled('Favorites');
    row = makeElement('tr', {className: 'pfp-profile-row'}, [
      makeElement('th', {text: 'Favorite Pages'}),
      makeElement('td', {}, [
        makeElement('a', {href: LIST_PATH, text: '…'}),
      ]),
    ]);
    if (anchor) {
      anchor.after(row);
    } else {
      console.warn(LOG_PREFIX, 'Favorite Groups row not found');
      (table.tBodies[0] || table).appendChild(row);
    }
  }
  const link = row.querySelector('a');
  const update = async () => {
    try {
      link.textContent = String(await countPages(user.id));
    } catch (err) {
      console.error(LOG_PREFIX, err);
    }
  };
  stateRefreshers.add(update);
  await update();
}

// ==========================================================================
// === Keyboard shortcuts page (Resolved 56) ================================
// ==========================================================================

/**
 * Danbooru's keyboard shortcuts get a "Favorite Pages" box after
 * "Favorite Groups", built like the boxes around it, with the keys as
 * they are set now: on the page itself (/static/keyboard_shortcuts), and
 * in the window the ? key opens over any page, which Danbooru fills
 * from that page's HTML into a jQuery UI dialog appended to <body>
 * (shortcuts.js, Shortcuts.keyboard_shortcuts). The list page's q is
 * left out: it is Danbooru's own "Focus search box", which the list's
 * filter answers.
 */
function initShortcutsHelp() {
  if (location.pathname === SHORTCUTS_PATH) addShortcutsBox(document);
  new MutationObserver((records) => {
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
 * @param {!Document|!Element} root The shortcuts page, or the ? window.
 * @return {!Promise<void>}
 */
async function addShortcutsBox(root) {
  const heading = [...root.querySelectorAll('h2')].find(
      (node) => node.textContent.trim() === 'Favorite Groups');
  // Any other dialog: not the shortcuts.
  if (!heading || !heading.parentElement) return;
  await app.settingsReady;
  if (root.querySelector(`.${SHORTCUTS_SECTION_CLASS}`)) return;
  const item = (hotkey, text) =>
    makeElement('li', {}, [...hotkeyKeys(hotkey), ` ${text}`]);
  heading.parentElement.after(makeElement('div', {
    className: SHORTCUTS_SECTION_CLASS,
  }, [
    makeElement('h2', {text: 'Favorite Pages'}),
    makeElement('ul', {className: 'space-y-2'}, [
      item(app.settings.hotkeySave, 'Save this page (or edit it)'),
      item(app.settings.hotkeyList, 'Open the Favorite Pages panel'),
      item(EXPORT_HOTKEY, 'Export (list page)'),
      item(IMPORT_HOTKEY, 'Import (list page)'),
    ]),
  ]));
}

// ==========================================================================
// === Site map link (PLAN D9-E) ============================================
// ==========================================================================

/**
 * Lists the page in the site map's Profile section (/static/site_map, the
 * navbar's "More »"), right under "Favorite groups" (Resolved 21).
 */
function initSiteMapLink() {
  if (location.pathname !== '/static/site_map') return;
  if (document.querySelector('.pfp-sitemap-link')) return;
  const heading = [...document.querySelectorAll('ul > li > h2')]
      .find((h2) => h2.textContent.trim() === 'Profile');
  const list = heading && heading.closest('ul');
  if (!list) {
    console.warn(LOG_PREFIX, 'site map Profile section not found');
    return;
  }
  const item = makeElement('li', {className: 'pfp-sitemap-link'}, [
    makeElement('a', {href: LIST_PATH, text: 'Favorite pages'}),
  ]);
  const groups = list.querySelector('a[href="/favorite_groups"]');
  if (groups) {
    groups.closest('li').after(item);
  } else {
    console.warn(LOG_PREFIX, 'site map "Favorite groups" link not found');
    list.appendChild(item);
  }
}

// ==========================================================================
// === Navbar item (PLAN D9-B) ==============================================
// ==========================================================================

/**
 * Shows on the save button whether the page is saved: a filled bookmark
 * and an edit label once it is, the reason when the page cannot be saved.
 * The click still runs, so touch users see the reason too.
 * @param {!HTMLElement} button
 * @param {boolean} saved
 * @param {?string} blockedReason A REJECT_MESSAGES key.
 */
function showSavedState(button, saved, blockedReason) {
  const label = blockedReason ? REJECT_MESSAGES[blockedReason] :
      saved ? 'Edit this page in Favorite Pages' :
      'Save this page to Favorite Pages';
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
 * @param {{id: number}} user
 * @param {!HTMLElement} button
 */
function trackCurrentPage(user, button) {
  const update = async () => {
    const checked = checkCurrentPage();
    /** @type {?Object} */
    let saved = null;
    if (checked.ok) {
      try {
        saved = await findSavedPage(user.id, checked.url);
      } catch (err) {
        console.error(LOG_PREFIX, err);
      }
    }
    showSavedState(
        button, saved !== null, checked.ok ? null : checked.reason);
    await app.settingsReady;
    showMemoBand(saved ? saved.memo : '');
  };
  stateRefreshers.add(update);
  update();
}

/**
 * Wires the navbar save button: a click opens the dialog; a mouse
 * double-click (the dialog waits DOUBLE_CLICK_MS to tell) or a touch held
 * for LONG_PRESS_MS saves at once (Resolved 47). Taps, pens and the
 * keyboard open the dialog immediately.
 * @param {!HTMLElement} button
 */
function addQuickSave(button) {
  let clickTimer = 0;
  let holdTimer = 0;
  let pointerType = '';
  let held = false;
  let start = null;
  let flashTimer = 0;
  const stopHold = () => {
    clearTimeout(holdTimer);
    holdTimer = 0;
    button.classList.remove('pfp-pressing');
    start = null;
  };
  // Firefox on Android ignores navigator.vibrate (turned off there since
  // 2020), so a flash on the button is what tells the finger it saved.
  const quickSave = async () => {
    if (!await quickSaveCurrentPage()) return;
    clearTimeout(flashTimer);
    button.classList.add('pfp-quick-saved');
    flashTimer = setTimeout(
        () => button.classList.remove('pfp-quick-saved'), QUICK_SAVED_MS);
  };
  button.style.setProperty('--pfp-hold-ms', `${LONG_PRESS_MS}ms`);
  button.addEventListener('pointerdown', (event) => {
    pointerType = event.pointerType;
    held = false;
    if (event.pointerType !== 'touch') return;
    stopHold();
    start = {x: event.clientX, y: event.clientY};
    button.classList.add('pfp-pressing');
    holdTimer = setTimeout(() => {
      stopHold();
      held = true;
      if (navigator.vibrate) navigator.vibrate(30);
      quickSave();
    }, LONG_PRESS_MS);
  });
  button.addEventListener('pointermove', (event) => {
    // A finger that wandered off is scrolling, not holding.
    if (start && Math.hypot(
        event.clientX - start.x, event.clientY - start.y) > SWIPE_START_PX) {
      stopHold();
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
    button.addEventListener(type, stopHold);
  }
  // A long touch makes the browser offer its context menu.
  button.addEventListener('contextmenu', (event) => {
    if (pointerType === 'touch') event.preventDefault();
  });
  button.addEventListener('click', (event) => {
    if (held) {
      // The release after a quick save is not a tap.
      held = false;
      return;
    }
    // Keyboard clicks have detail 0 and no pointer type worth waiting on.
    if (pointerType !== 'mouse' || event.detail === 0) {
      saveCurrentPage();
      return;
    }
    if (clickTimer) {
      clearTimeout(clickTimer);
      clickTimer = 0;
      quickSave();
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
 * @param {{id: number}} user
 */
function initNavItem(user) {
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
  const button = onList ? null : makeElement('button', {
    type: 'button',
    id: NAV_SAVE_ID,
    className: 'pfp-nav-button pfp-nav-save',
  }, [makeIcon('bookmark')]);
  if (button) addQuickSave(button);
  // How the panel button was pressed: a tap leaves the filter unfocused,
  // so the on-screen keyboard does not cover half the panel.
  let panelPointer = '';
  const panelButton = makeElement('button', {
    'type': 'button',
    'id': NAV_PANEL_ID,
    'className': 'pfp-nav-button pfp-nav-panel',
    'title': 'Open the Favorite Pages panel',
    'aria-label': 'Open the Favorite Pages panel',
    'aria-haspopup': 'dialog',
    'onpointerdown': (event) => {
      panelPointer = event.pointerType;
    },
    'onclick': () => {
      // In the phone menu it slides in from the right; on a desktop it is
      // the same popover as the hotkey's.
      openPopover({
        drawer: isMobileLayout(),
        focusFilter: panelPointer !== 'touch',
      });
      panelPointer = '';
    },
  }, [makeIcon('list')]);
  app.settingsReady.then(() => {
    panelButton.title = 'Open the Favorite Pages panel ' +
        `(${formatHotkey(app.settings.hotkeyList)})`;
  });
  // Desktop: save, panel, link (Resolved 38, 39). The phone menu moves the
  // panel button to the row's right end with CSS order.
  const item = makeElement('span', {className: 'pfp-nav-item'},
      [button, panelButton, link]);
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
}

// ==========================================================================
// === Memo band (A1) =======================================================
// ==========================================================================
// A saved page shows its memo in a band at the top of Danbooru's content,
// so "why did I save this?" is answered where it is asked. One line until
// it is clicked; Hide puts it away until the page is left; Help turns it
// off for good. The memo may come from another user's file: text only,
// links left as text.

/** The band, once made; updated in place so focus stays where it is. */
let memoBand = null;
/** Set by Hide: the band stays away until the next page load. */
let memoBandHidden = false;
/** Whether a missing #page has been reported, so it is only once. */
let memoBandWarned = false;

/**
 * @return {{element: !HTMLElement, show: function(string): void}} The
 *     band and how to put a memo in it.
 */
function createMemoBand() {
  let memo = '';
  let expanded = false;
  const text = makeElement('span', {className: 'pfp-memo-band-text'});
  const toggle = makeElement('button', {
    type: 'button',
    className: 'pfp-memo-band-toggle',
    onclick: () => {
      expanded = !expanded;
      draw();
    },
  }, [makeIcon('bookmark'), text]);
  const action = (label, name, onclick) => makeElement('button', {
    'type': 'button',
    'className': 'pfp-memo-band-action',
    'title': name,
    'aria-label': name,
    'text': label,
    onclick,
  });
  const element = makeElement('div', {
    'id': MEMO_BAND_ID,
    'className': 'pfp-memo-band pfp-saved',
    'role': 'note',
    'aria-label': 'Favorite Pages memo',
  }, [
    toggle,
    action('Edit', 'Edit memo', () => saveCurrentPage()),
    action('Hide', 'Hide memo', () => {
      memoBandHidden = true;
      element.remove();
    }),
  ]);

  /** Shut, the first line, with an ellipsis when more lines follow. */
  function draw() {
    const lines = memo.split('\n');
    text.textContent = expanded ? memo :
        lines.length > 1 ? `${lines[0]} …` : lines[0];
    element.classList.toggle('pfp-memo-band-open', expanded);
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.title = expanded ? 'Show the first line only' :
        'Show the whole memo';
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
 * Shows `memo` in the band as the first thing in Danbooru's #page, or
 * takes the band away when there is none to show.
 * @param {string} memo The saved page's memo; empty when the page is not
 *     saved.
 */
function showMemoBand(memo) {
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
  if (page.firstElementChild !== memoBand.element) {
    page.prepend(memoBand.element);
  }
}

// ==========================================================================
// === Message menu item (PLAN D9-C) ========================================
// ==========================================================================
// Forum posts and comments each have a "…" menu (Danbooru's
// PopupMenuComponent: div.popup-menu > a.popup-menu-button +
// ul.popup-menu-content). Its tippy, delegated from <body>, takes that very
// <ul> as its content when the menu first opens and keeps it from then on,
// so an item added to the <ul> before then is part of the menu. Adding it
// as the button is pressed also covers messages that arrive or get
// re-rendered later (Show more comments, votes, edits) without watching
// the DOM (Resolved 13). While a message is being edited, its DText editor
// sits inside it with popup menus of its own (Insert image, Insert emoji,
// more formatting): only the menu holding the message's Copy Link is its
// "…" menu.

/** A menu button inside a forum post or comment: its "…", or an editor's. */
const MESSAGE_MENU_BUTTON = 'article.forum-post a.popup-menu-button, ' +
    'article.comment a.popup-menu-button';
const MESSAGE_SAVE_LABEL = 'Save to Favorite Pages';
const MESSAGE_EDIT_LABEL = 'Edit in Favorite Pages';
/** Length of the message text put in a new entry's memo (Resolved 35). */
const EXCERPT_MAX = 100;
/** Block-level DText output, kept apart by a space in an excerpt. */
const EXCERPT_BLOCKS =
    'p, div, li, tr, pre, h1, h2, h3, h4, h5, h6, details, summary';

/**
 * Our item in each "…" menu that has one, by the menu (div.popup-menu).
 * @type {!WeakMap<!Element, {link: !HTMLElement, url: string}>}
 */
const messageMenuItems = new WeakMap();

/**
 * What a "…" menu's message is saved as (PLAN D9-C-2, Resolved 35): the
 * URL Danbooru's Copy Link gives, which leads to that one message, a
 * title saying where it was written and by whom, and the start of its
 * text as the memo.
 * @param {!HTMLElement} article article.forum-post or article.comment.
 * @return {?{path: string, title: string, memo: string, copyLink: string}}
 */
function describeMessage(article) {
  const pageTitle = document.title.replace(TITLE_SUFFIX_PATTERN, '').trim();
  let match = /^forum_post_(\d+)$/.exec(article.id);
  if (match && article.matches('.forum-post')) {
    // Forum posts are only shown on their topic's page, titled after it.
    const topic = FORUM_TOPIC_PATTERN.test(location.pathname) && pageTitle;
    return {
      path: `/forum_posts/${match[1]}`,
      title: messageTitle(topic || `forum #${match[1]}`, article),
      memo: messageExcerpt(article),
      copyLink: 'a.forum-post-copy-link',
    };
  }
  match = /^comment_(\d+)$/.exec(article.id);
  if (match && article.matches('.comment')) {
    const postId = article.dataset.postId;
    // On the post's own page its title (tags and artist); elsewhere, as
    // in /comments, its number.
    const post = postId &&
        (location.pathname === `/posts/${postId}` && pageTitle ||
         `post #${postId}`);
    return {
      path: `/comments/${match[1]}`,
      title: messageTitle(post || `comment #${match[1]}`, article),
      memo: messageExcerpt(article),
      copyLink: 'a.comment-copy-link',
    };
  }
  return null;
}

/**
 * "<where> — <author>'s comment". A long context gives way so the author
 * always shows.
 * @param {string} context The topic, post or message it belongs to.
 * @param {!Element} article
 * @return {string}
 */
function messageTitle(context, article) {
  const author = article.querySelector('.author-name a.user');
  const name = author ? author.textContent.trim() : '';
  if (!name) return clampText(context, TITLE_MAX);
  const suffix = ` — ${name}'s comment`;
  return clampText(context, TITLE_MAX - suffix.length) + suffix;
}

/**
 * The start of a message's own words, on one line: quotes of earlier
 * messages are left out and spoilers stay hidden (Resolved 35).
 * @param {!Element} article
 * @return {string}
 */
function messageExcerpt(article) {
  const body = article.querySelector(':scope > .content > .prose');
  if (!body) return '';
  // Copied into an inert document, where embedded images do not load.
  const copy = document.implementation.createHTMLDocument('')
      .importNode(body, true);
  for (const quote of copy.querySelectorAll('blockquote')) quote.remove();
  for (const spoiler of copy.querySelectorAll('.spoiler')) {
    spoiler.replaceWith(' [spoiler] ');
  }
  for (const br of copy.querySelectorAll('br')) br.replaceWith(' ');
  for (const block of copy.querySelectorAll(EXCERPT_BLOCKS)) {
    block.append(' ');
  }
  const chars = Array.from(copy.textContent.replace(/\s+/g, ' ').trim());
  if (chars.length <= EXCERPT_MAX) return chars.join('');
  return `${chars.slice(0, EXCERPT_MAX).join('').trimEnd()}…`;
}

/**
 * Adds "Save to Favorite Pages" under the menu's Copy Link. A menu
 * without the message's Copy Link is not its "…" menu (an editor's, see
 * above) and gets nothing.
 * @param {!Element} menu div.popup-menu.
 * @param {!HTMLElement} button Its button.
 * @return {?{link: !HTMLElement, url: string}}
 */
function addMessageMenuItem(menu, button) {
  // No list here means tippy already took it: the menu was opened before
  // this script was ready.
  const list = menu.querySelector('ul.popup-menu-content');
  const message = list && describeMessage(
      button.closest('article.forum-post, article.comment'));
  const copyItem =
      message && list.querySelector(message.copyLink)?.closest('li');
  const checked = copyItem && sanitizeUrl(message.path);
  if (!checked || !checked.ok) return null;
  const icon = makeIcon('bookmark');
  // Danbooru's own menu icon classes size it like the icons around it.
  icon.classList.add('icon', 'svg-icon');
  const link = makeElement('a', {
    href: '#',
    role: 'button',
    className: 'pfp-message-save',
    onclick: (event) => {
      event.preventDefault();
      // The dialog hands focus back to what had it when it opened; the
      // item itself leaves the page as Danbooru closes the menu.
      button.focus({preventScroll: true});
      openSaveDialog(
          {url: checked.url, title: message.title, memo: message.memo});
    },
    onkeydown: (event) => {
      if (event.key !== ' ') return;
      event.preventDefault();
      event.currentTarget.click();
    },
  }, [icon, ' ', makeElement('span', {text: MESSAGE_SAVE_LABEL})]);
  copyItem.after(
      makeElement('li', {className: 'pfp-message-menu-item'}, [link]));
  return {link, url: checked.url};
}

/**
 * Shows on the item whether its message is saved.
 * @param {{id: number}} user
 * @param {{link: !HTMLElement, url: string}} entry
 * @return {!Promise<void>}
 */
async function refreshMessageMenuItem(user, {link, url}) {
  let saved = false;
  try {
    saved = (await getPageByUrl(user.id, url)) !== null;
  } catch (err) {
    console.error(LOG_PREFIX, err);
  }
  link.classList.toggle('pfp-saved', saved);
  link.lastChild.textContent =
      saved ? MESSAGE_EDIT_LABEL : MESSAGE_SAVE_LABEL;
}

/**
 * Adds the item to a message's "…" menu as it is being opened, or brings
 * the label of the one already there up to date.
 * @param {{id: number}} user
 * @param {!Event} event
 */
function onMessageMenuPress(user, event) {
  const button = event.target instanceof Element ?
      event.target.closest(MESSAGE_MENU_BUTTON) : null;
  const menu = button && button.closest('.popup-menu');
  if (!menu) return;
  let entry = messageMenuItems.get(menu);
  if (!entry) {
    entry = addMessageMenuItem(menu, /** @type {!HTMLElement} */ (button));
    if (!entry) return;
    messageMenuItems.set(menu, entry);
  }
  refreshMessageMenuItem(user, entry);
}

/** @param {{id: number}} user */
function initMessageMenus(user) {
  const onPress = (event) => onMessageMenuPress(user, event);
  // Capture phase on the document runs ahead of tippy's listeners on
  // <body>: pointerdown for mouse and touch hold, click for Enter on a
  // focused "…" button.
  document.addEventListener('pointerdown', onPress, true);
  document.addEventListener('click', onPress, true);
}

// ==========================================================================
// === Aliased wiki pages (Resolved 49, 51) =================================
// ==========================================================================
// When a tag is aliased, Danbooru moves its wiki to the new tag but does
// not redirect the old address, which then reads "This wiki page does not
// exist." (wiki_pages/show, tag_relationships/_alias_and_implication_list).
// A saved entry for the old address moves on to the new tag's wiki: when
// the old page is opened, and in the list page's daily check.

/**
 * On an old tag's wiki page, the notice under "This wiki page does not
 * exist." names the new tag: a saved entry for this page moves there.
 * @param {{id: number}} user
 * @return {!Promise<void>}
 */
async function updateAliasedWiki(user) {
  const {controller, action} = document.body.dataset;
  if (controller !== 'wiki-pages' || action !== 'show') return;
  const notice = [
    ...document.querySelectorAll('#wiki-page-body > p.fineprint'),
  ].find((p) => p.textContent.trim().startsWith(ALIAS_NOTICE));
  const link = notice && notice.querySelector('a.wiki-link');
  const newTag = link ? link.textContent.trim() : '';
  const here = sanitizeUrl(location.href);
  const oldTag = here.ok ? wikiTagOf(here.url) : '';
  if (!newTag || !oldTag || newTag === oldTag) return;
  try {
    const saved = await getPageByUrl(user.id, here.url);
    if (!saved) return;
    if (await moveAliasedWiki(user.id, saved, oldTag, newTag)) {
      showToast(`Favorite Pages: moved to ${newTag}, the tag this one ` +
          'was aliased to.', {long: true});
      notifyPagesChanged();
    } else {
      showToast(`This tag was aliased to ${newTag}, which is already ` +
          'in Favorite Pages.', {long: true});
    }
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
  }
}

// ==========================================================================
// === Latest forum page and report end (Resolved 34, 48) ===================
// ==========================================================================

/**
 * Moves a topic opened as ?page=last on to its newest page. Runs at
 * document-start: the topic's post count comes from a small JSON request
 * while Danbooru's page 1 is still loading, and the page number follows
 * Danbooru's own "page N" link (ForumTopic#last_page). Wherever the link
 * was opened from (list, popover, new tab), this is where it lands.
 */
function openLatestForumPage() {
  const match = FORUM_TOPIC_PATTERN.exec(location.pathname);
  if (!match || !isLatest(location.href)) return;
  injectStyles(LATEST_CLOAK_ID, LATEST_CLOAK_CSS);
  const here = new URL(location.href);
  const limit = here.searchParams.get('limit');
  const perPage = limit ?
      Math.min(Math.max(parseInt(limit, 10) || 0, 1), FORUM_LIMIT_MAX) :
      FORUM_POSTS_PER_PAGE;
  const uncloak = () => document.getElementById(LATEST_CLOAK_ID)?.remove();
  // Page 1 is what Danbooru is showing already: only the address changes.
  const stay = () => {
    here.searchParams.delete('page');
    history.replaceState(history.state, '', here.href);
    uncloak();
    // Without <html> yet, injectStyles adds the cloak only once it
    // appears; this catches that late one too.
    document.addEventListener('DOMContentLoaded', uncloak, {once: true});
  };
  fetch(`/forum_topics/${match[1]}.json?only=response_count`, {
    credentials: 'same-origin',
    headers: {Accept: 'application/json'},
  }).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }).then(({response_count: count}) => {
    if (!Number.isFinite(count)) throw new Error('no response_count');
    const page = Math.max(Math.ceil(count / perPage), 1);
    if (page === 1) {
      stay();
      return;
    }
    here.searchParams.set('page', String(page));
    location.replace(here.href);
  }).catch((err) => {
    console.warn(LOG_PREFIX, 'latest forum page unavailable', err);
    stay();
    const report = () => showToast(
        'Could not find the latest page; showing page 1.', {error: true});
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', report, {once: true});
    } else {
      report();
    }
  });
}

/**
 * Moves a report opened with search[to]=latest on to tomorrow's end date
 * (Resolved 48). The script's own links already carry the date
 * (openableUrl); this catches the address typed, pasted or opened from
 * elsewhere. No lookup is needed, so it moves at once.
 */
function openLatestReport() {
  if (!isReportUrl(location.href) || !isLatest(location.href)) return;
  location.replace(openableUrl(location.href));
}

// ==========================================================================
// === Lifecycle (PLAN D11, Resolved 16) ====================================
// ==========================================================================
function init() {
  overlayClosers.add(closeSaveDialog);
  overlayClosers.add(closePopover);
  overlayClosers.add(hideToast);
  // Registered on JSON documents too, so the save key can explain why it
  // does nothing there.
  document.addEventListener('keydown', onGlobalKeydown);
  app.settingsReady = loadSettings();
  if (!isHtmlDocument()) return;
  ensureStyles();
  const user = getCurrentUser();
  // The list page also answers logged-out visitors (with a message).
  if (location.pathname === LIST_PATH) initListPage(user);
  if (!user) return;
  initNavItem(user);
  initMessageMenus(user);
  initProfileRow(user);
  initSiteMapLink();
  initShortcutsHelp();
  updateAliasedWiki(user);
}

// Close overlays before the page goes into the bfcache, and re-read saved
// state when it comes back (another page may have changed the list).
window.addEventListener('pagehide', () => runAll(overlayClosers));
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  runAll(overlayClosers);
  runAll(stateRefreshers);
});

// Test builds only (vite build --mode test): the names the tests reach
// (test/harness.mjs). A production build drops this branch and debug.ts.
if (import.meta.env.MODE === 'test') {
  exposeForTests({
    DEFAULT_SETTINGS, LIST_PATH, REJECT_MESSAGES, SORT_STEP, applyImport,
    checkCurrentPage, claimAliasCheck, classify, countJsonValues, countPages,
    deletePage, deletePages, exportData, exportFileName, fetchAliases,
    filterPages, findSavedPage, getCurrentUser, getPageByUrl, getSettings,
    initNavItem, latestByDefault, listAllRecords, listPageHref, listPages,
    localDate, makeElement, makeField, movePage, notifyPagesChanged,
    openableUrl, pageNumberFromUrl, parseImport, planAdd, planSync,
    purgeTombstones, readSettings, renumberAll, reorderPage, requestToPromise,
    restoreAliasCheckTime, sanitizeUrl, savePage, saveSettings, setPagePinned,
    sortOrderBetween, sortPages, suggestTitle, typeOfUrl, updatePage,
    withLatest, withStore,
    get titleBeforeList() {
      return titleBeforeList;
    },
  });
}

// The script runs at document-start so the list page can hide Danbooru's
// 404 content before it is ever painted (Resolved 25); everything else
// waits for the parsed document.
if (location.pathname === LIST_PATH) {
  injectStyles(LIST_CLOAK_ID, LIST_CLOAK_CSS);
  retitleListPage();
}
openLatestForumPage();
openLatestReport();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, {once: true});
} else {
  init();
}
