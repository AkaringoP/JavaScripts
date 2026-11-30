import {GM_addStyle, GM_getValue, GM_openInTab, GM_setValue} from '$';

import {AccountCheck} from './account';
import {isMobileBrowser, readBrowserInfo} from './gate';
import {judge, judgeSegments} from './judge';
import type {Subject} from './judge';
import {gmFetch} from './lookup/gm-fetch';
import {Lookup} from './lookup/lookup';
import {managerXhr} from './lookup/manager-xhr';
import type {FetchResult} from './lookup/response';
import {Painter} from './paint/bar';
import {Buttons, FixedButton} from './paint/button';
import {STYLE} from './paint/style';
import {Toaster} from './paint/toast';
import {parseArtworkPage} from './pixiv-url';
import {Rechecker, isStale} from './recheck';
import {Scanner} from './scan/scanner';
import type {Tile} from './scan/tile';
import {LIKE_BUTTON} from './scan/work';
import {fixedAction, uploadUrl} from './upload';

/** Where artworks are looked up. A setting comes with the menu (T9). */
const DANBOORU_URL = 'https://danbooru.donmai.us/';
/** Where the uploads watched are stored, for every pixiv tab. */
const WATCH_KEY = 'watch';
/** Where the last check of the account is stored, for every pixiv tab. */
const ACCOUNT_KEY = 'account';

/** The manager's storage under a key, which every pixiv tab shares. */
function storeOf(key: string): {
  read: () => unknown;
  write: (value: string) => void;
} {
  return {
    read: () => GM_getValue<unknown>(key),
    write: value => {
      GM_setValue(key, value);
    },
  };
}

/** What a tile stands for, to judge it. */
function subjectOf(tile: Tile): Subject {
  return {pageCount: tile.pageCount, page: tile.pageOfWork, date: tile.date};
}

/**
 * Starts the script in a page of www.pixiv.net.
 *
 * Until the desktop pages are supported the script does nothing there: it
 * neither reads nor changes the page, so it can stay installed next to the
 * scripts used on a desktop.
 */
function main(): void {
  if (!isMobileBrowser(readBrowserInfo(navigator))) {
    console.info(`[PDSU] v${PDSU_VERSION} idle: not a mobile browser`);
    return;
  }
  // Tells other scripts, and the tests, which version runs in the page.
  document.documentElement.dataset['pdsu'] = PDSU_VERSION;
  console.info(`[PDSU] v${PDSU_VERSION} loaded`);

  // The style goes in with the first thing shown, through the manager,
  // which a page's content security policy does not stop.
  let styled = false;
  const prepare = (): void => {
    if (!styled) {
      GM_addStyle(STYLE);
      styled = true;
    }
  };
  const open = (url: string): void => {
    GM_openInTab(url, {active: true, setParent: true});
  };
  // The scanner, the lookup and the painters need each other: the lookup
  // asks how far an artwork's thumbnails are, the scanner hands it the
  // artworks it finds, both ask for thumbnails to be painted, and the
  // buttons and the rechecks ask the lookup to look again.
  let scanner: Scanner | null = null;
  let lookup: Lookup | null = null;
  const isShown = (): boolean => document.visibilityState === 'visible';
  const isOnline = (): boolean => navigator.onLine;
  const fetch = async (url: string): Promise<FetchResult> =>
    gmFetch(managerXhr, url);
  // Looks an artwork shown in the page up again; false when none went out.
  const refresh = (id: string): boolean => lookup?.refresh(id) ?? false;
  const rechecker = new Rechecker(
    {
      postCount: id => lookup?.get(id)?.posts.length ?? 0,
      refresh,
      isVisible: isShown,
    },
    storeOf(WATCH_KEY),
  );
  const toaster = new Toaster(prepare, open, DANBOORU_URL, isShown);
  const account = new AccountCheck(
    {
      fetch,
      isVisible: isShown,
      isOnline,
      found: ({anonymous, safeMode}) => {
        if (anonymous) {
          toaster.show('anonymous');
        }
        if (safeMode) {
          toaster.show('safe-mode');
        }
      },
    },
    storeOf(ACCOUNT_KEY),
    DANBOORU_URL,
  );
  // The account matters once the page shows an artwork: a page without one
  // sends nothing.
  let accountWanted = false;
  // An upload is watched, to be looked up again on the return to the tab.
  const upload = (url: string, id: string): void => {
    rechecker.watch(id);
    open(url);
  };
  const painter = new Painter(prepare);
  const buttons = new Buttons(prepare, upload);
  const fixed = new FixedButton(prepare, open, upload, id => {
    lookup?.retry(id);
  });
  const paint = (tile: Tile): void => {
    const {artworkId} = tile;
    const entry = lookup?.get(artworkId);
    const subject = subjectOf(tile);
    const whole = judge(entry, subject);
    if (tile.kind === 'summary') {
      painter.show(tile, whole, judgeSegments(entry, subject));
      fixed.show(
        artworkId,
        fixedAction(DANBOORU_URL, artworkId, entry, whole),
        whole,
      );
      return;
    }
    // The main picture has no bar: the summary shows its state.
    if (tile.kind !== 'main') {
      painter.show(tile, whole);
    }
    buttons.show(
      tile,
      uploadUrl(DANBOORU_URL, artworkId, tile.picture),
      whole.verdict === 'found',
    );
  };
  lookup = new Lookup(
    {
      fetch,
      distance: id => scanner?.distance(id) ?? null,
      range: () => window.innerHeight,
      isVisible: isShown,
      isOnline,
      onChange: ids => {
        for (const id of ids) {
          scanner?.tilesOf(id).forEach(paint);
        }
        // An artwork's reason is a block only after a lookup was blocked.
        const blocked = ids.some(id => lookup?.get(id)?.reason === 'blocked');
        if (blocked) {
          toaster.show('blocked');
        }
      },
    },
    DANBOORU_URL,
  );
  scanner = new Scanner({
    found: tiles => {
      lookup.want(tiles.map(tile => tile.artworkId));
      if (!accountWanted) {
        accountWanted = true;
        account.returned();
      }
      // A work missing or partly posted long ago may be posted by now.
      const now = Date.now();
      tiles
        .filter(tile => {
          const entry = lookup.get(tile.artworkId);
          return isStale(entry, judge(entry, subjectOf(tile)), now);
        })
        .forEach(tile => lookup.refresh(tile.artworkId));
    },
    lost: tile => {
      painter.hide(tile);
      buttons.hide(tile);
      if (tile.kind === 'summary') {
        fixed.hide();
      }
    },
    scanned: () => {
      // Paints new thumbnails and puts back bars the page removed; otherwise
      // touches nothing.
      for (const tile of scanner?.allTiles() ?? []) {
        paint(tile);
      }
    },
    moved: () => {
      lookup.wake();
    },
    returned: () => {
      lookup.resume();
      rechecker.returned();
      if (accountWanted) {
        account.returned();
      }
      toaster.returned();
    },
  });
  scanner.start();
  // D5: a like on the artwork page looks the work up again.
  document.addEventListener(
    'click',
    event => {
      const id = parseArtworkPage(location.href);
      if (
        id !== null &&
        event.target instanceof Element &&
        event.target.closest(LIKE_BUTTON) !== null
      ) {
        refresh(id);
      }
    },
    {capture: true},
  );
}

main();
