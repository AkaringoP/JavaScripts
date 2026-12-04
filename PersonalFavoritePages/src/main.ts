// The userscript's entry: the boot wire. Every other module holds only
// declarations at its top level, so nothing runs before this file's body
// (phase 2, T2.6): document-start work first, then the lifecycle hooks,
// then init once the document is parsed.
import {
  BACKDROP_GRACE_MS,
  DEFAULT_SETTINGS,
  LIST_PATH,
  REJECT_MESSAGES,
  SORT_STEP,
  TAG_CATEGORY,
} from './config';
import {
  app,
  notifyPagesChanged,
  overlayClosers,
  runAll,
  stateRefreshers,
} from './registry';
import {exposeForTests} from './debug';
import {
  artistIdOf,
  canHoldWatch,
  newItemsUrl,
  searchedTag,
  unreadTopicsPath,
  WATCH_PROBLEMS,
  watchCheckUrl,
  watchedSearchUrl,
  watchProblem,
} from './model/watch';
import {runDocumentStart} from './boot/document-start';
import {exportData, exportFileName} from './features/export';
import {applyImport} from './features/import/apply';
import {countJsonValues, parseImport} from './features/import/parse';
import {planAdd, planSync} from './features/import/plan';
import {initListPage} from './features/list-page';
import {listPageHref, pageNumberFromUrl} from './features/list-page/address';
import {
  movePage,
  moveRequest,
  placeMove,
  planMove,
  sortOrderBetween,
} from './features/list-page/move';
import {titleBeforeList} from './features/list-page/title';
import {closePopover} from './features/popover';
import {closeSaveDialog, makeField} from './features/save-dialog';
import {
  flagLabel,
  matchMemos,
  sortFlags,
  splitTagInput,
  tagFromSavedUrl,
} from './features/tag-memo/parse';
import {fetchArtistNames, fetchTagCategories} from './features/tag-memo/lookup';
import {
  buildMemoIndex,
  knownCategories,
  lookUpCategories,
} from './features/tag-memo/memo-index';
import {fetchAliases, wikiPageUrl} from './features/wiki-alias';
import {updateAliasedWiki} from './integrations/alias';
import {checkCurrentPage} from './integrations/current-page';
import {loadSettings, onGlobalKeydown} from './integrations/hotkeys';
import {initMessageMenus} from './integrations/message-menu';
import {initNavItem} from './integrations/navbar';
import {initProfileRow} from './integrations/profile';
import {initShortcutsHelp} from './integrations/shortcuts';
import {initSiteMapLink} from './integrations/sitemap';
import {initTagFlags} from './integrations/tag-flags';
import {
  latestByDefault,
  localDate,
  openableUrl,
  withLatest,
} from './model/latest';
import {filterPages, sortPages, typeOfUrl} from './model/order';
import {clampMemo, cleanText, suggestTitle} from './model/title';
import {classify, routedPath, sanitizeUrl} from './model/url';
import {getCurrentUser} from './model/user';
import {
  hasNewItems,
  isWatchDue,
  readTargetState,
  showsNew,
} from './model/page-state';
import {describeStatus} from './model/status';
import {targetOf, wikiTagOf} from './model/target';
import {
  openDB,
  pageWriteListeners,
  requestToPromise,
  withStore,
} from './storage/db';
import {checkPageStates} from './features/page-status';
import {checkWatches, readOnVisit, startWatching} from './features/watch-check';
import {
  claimTopicCheck,
  claimWatchCheck,
  keepAlias,
  listNewItemPages,
  listPageStates,
  markTopicRead,
  markWatchSeen,
  recordAliases,
  recordChecks,
  recordUnreadTopics,
  recordWatchCheck,
  recordWatchVisit,
} from './storage/page-state';
import {readTagCache, writeTagCache} from './storage/tag-cache';
import {
  countPages,
  deletePage,
  deletePages,
  removePages,
  restorePages,
  findSavedPage,
  getPageByUrl,
  listAllRecords,
  listPagesAt,
  listPages,
  purgeTombstones,
  reorderPages,
  savePage,
  setPagePinned,
  unwatchPage,
  updatePage,
  watchPage,
} from './storage/pages';
import {
  claimDailyCheck,
  claimSync,
  finishSync,
  getSettings,
  readSettings,
  readSyncState,
  renewSyncClaim,
  isSyncHintDismissed,
  dismissSyncHint,
  restoreDailyCheckTime,
  saveSettings,
} from './storage/settings';
import {ensureStyles, isHtmlDocument, makeElement} from './ui/dom';
import {hideToast} from './ui/toast';
import {
  SyncFileError,
  dataFileName,
  unseal,
  seal,
  sealedKeyId,
} from './features/sync/cipher';
import {
  forgetConnection,
  isSyncAllowed,
  isTokenShaped,
  readConnection,
  saveConnection,
  tombstoneTtl,
} from './features/sync/connection';
import {GitHubError, failureOf} from './features/sync/github';
import {
  connectAccount,
  expiryOf,
  readGitHubUser,
} from './features/sync/connect';
import {requestDeviceCode, waitForToken} from './features/sync/device-flow';
import {syncErrorText, tokenExpiryText} from './features/sync/messages';
import {openSyncDialog} from './features/sync/onboarding';
import {startAfreshFor, turnOffSync} from './features/sync/actions';
import {openTurnOffDialog, outcomeText} from './features/sync/settings-section';
import {isSyncDue, startSync, syncAccount} from './features/sync/run';
import {
  checkKey,
  findKey,
  forgetLocalKey,
  readLocalKey,
  locateDataGist,
  saveLocalKey,
  setUpKey,
  startAfresh,
} from './features/sync/key';
import {
  createGist,
  deleteGist,
  findGistsWithFile,
  gistFileStore,
  isOwnSecret,
  readGist,
  writeGistFiles,
} from './features/sync/gist';

// The script runs at document-start (boot/document-start.ts); everything
// else waits for the parsed document.
runDocumentStart();

// ==========================================================================
// === Lifecycle (PLAN D11, Resolved 16) ====================================
// ==========================================================================

function init(): void {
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
  if (location.pathname === LIST_PATH) void initListPage(user);
  if (!user) return;
  initNavItem(user);
  initMessageMenus(user);
  void initTagFlags(user);
  void initProfileRow(user);
  initSiteMapLink();
  initShortcutsHelp();
  void updateAliasedWiki(user);
  const here = checkCurrentPage();
  if (here.ok) void readOnVisit(user, here.url);
  startSync(user);
}

// Close overlays before the page goes into the bfcache, and re-read saved
// state when it comes back (another page may have changed the list).
window.addEventListener('pagehide', () => runAll(overlayClosers));
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  runAll(overlayClosers);
  runAll(stateRefreshers);
});

// Test builds only (vite build --mode test): the names the tests reach
// (test/harness.mjs). A production build drops this branch and the hook.
if (import.meta.env.MODE === 'test') {
  exposeForTests({
    startAfreshFor,
    turnOffSync,
    openTurnOffDialog,
    outcomeText,
    connectAccount,
    expiryOf,
    readGitHubUser,
    requestDeviceCode,
    waitForToken,
    syncErrorText,
    tokenExpiryText,
    openSyncDialog,
    isTokenShaped,
    isSyncHintDismissed,
    dismissSyncHint,
    GitHubError,
    SyncFileError,
    forgetConnection,
    isSyncDue,
    readConnection,
    saveConnection,
    startSync,
    tombstoneTtl,
    syncAccount,
    checkKey,
    createGist,
    dataFileName,
    findKey,
    forgetLocalKey,
    unseal,
    readLocalKey,
    locateDataGist,
    saveLocalKey,
    seal,
    sealedKeyId,
    setUpKey,
    startAfresh,
    deleteGist,
    failureOf,
    findGistsWithFile,
    gistFileStore,
    readGist,
    writeGistFiles,
    BACKDROP_GRACE_MS,
    DEFAULT_SETTINGS,
    LIST_PATH,
    REJECT_MESSAGES,
    SORT_STEP,
    TAG_CATEGORY,
    WATCH_PROBLEMS,
    applyImport,
    artistIdOf,
    buildMemoIndex,
    canHoldWatch,
    checkCurrentPage,
    checkPageStates,
    checkWatches,
    claimDailyCheck,
    claimTopicCheck,
    claimWatchCheck,
    clampMemo,
    cleanText,
    classify,
    countJsonValues,
    countPages,
    deletePage,
    deletePages,
    removePages,
    restorePages,
    describeStatus,
    exportData,
    exportFileName,
    fetchAliases,
    wikiPageUrl,
    fetchArtistNames,
    fetchTagCategories,
    filterPages,
    flagLabel,
    findSavedPage,
    getCurrentUser,
    claimSync,
    finishSync,
    readSyncState,
    renewSyncClaim,
    isSyncAllowed,
    isOwnSecret,
    openDB,
    pageWriteListeners,
    stateRefreshers,
    getPageByUrl,
    getSettings,
    hasNewItems,
    isWatchDue,
    knownCategories,
    initNavItem,
    keepAlias,
    latestByDefault,
    listAllRecords,
    listNewItemPages,
    listPageHref,
    listPageStates,
    listPages,
    listPagesAt,
    localDate,
    lookUpCategories,
    makeElement,
    makeField,
    markTopicRead,
    markWatchSeen,
    matchMemos,
    movePage,
    moveRequest,
    placeMove,
    planMove,
    newItemsUrl,
    notifyPagesChanged,
    openableUrl,
    pageNumberFromUrl,
    parseImport,
    planAdd,
    planSync,
    purgeTombstones,
    readSettings,
    readTagCache,
    readOnVisit,
    readTargetState,
    recordAliases,
    recordChecks,
    recordUnreadTopics,
    recordWatchCheck,
    recordWatchVisit,
    reorderPages,
    requestToPromise,
    restoreDailyCheckTime,
    routedPath,
    sanitizeUrl,
    savePage,
    searchedTag,
    saveSettings,
    setPagePinned,
    showsNew,
    sortFlags,
    sortOrderBetween,
    sortPages,
    splitTagInput,
    startWatching,
    suggestTitle,
    tagFromSavedUrl,
    targetOf,
    typeOfUrl,
    unreadTopicsPath,
    unwatchPage,
    updatePage,
    watchCheckUrl,
    watchPage,
    watchProblem,
    watchedSearchUrl,
    withLatest,
    wikiTagOf,
    withStore,
    writeTagCache,
    get titleBeforeList() {
      return titleBeforeList;
    },
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, {once: true});
} else {
  init();
}
