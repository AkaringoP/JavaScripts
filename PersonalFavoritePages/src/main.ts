// @ts-nocheck
// The v1.x userscript's body, moved here whole for the TypeScript
// conversion (phase 2, T2.1). Modules are taken out of it one at a time
// (T2.4); the type check and lint skip this file until it is emptied
// (T2.8).
import {
  exposeForTests,
} from './debug';

import {
  LOG_PREFIX,
  LIST_PATH,
  SORT_STEP,
  DEFAULT_SETTINGS,
  REJECT_MESSAGES,
  FORUM_TOPIC_PATTERN,
  FORUM_POSTS_PER_PAGE,
  FORUM_LIMIT_MAX,
  LIST_CLOAK_ID,
  LIST_CLOAK_CSS,
  LATEST_CLOAK_ID,
  LATEST_CLOAK_CSS,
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
import {checkCurrentPage} from './integrations/current-page';
import {loadSettings, onGlobalKeydown} from './integrations/hotkeys';
import {initNavItem} from './integrations/navbar';
import {initMessageMenus} from './integrations/message-menu';
import {initProfileRow} from './integrations/profile';
import {initShortcutsHelp} from './integrations/shortcuts';
import {initSiteMapLink} from './integrations/sitemap';
import {updateAliasedWiki} from './integrations/alias';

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
