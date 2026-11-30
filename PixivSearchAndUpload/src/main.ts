import {GM_addStyle, GM_openInTab} from '$';

import {isMobileBrowser, readBrowserInfo} from './gate';
import {judge, judgeSegments} from './judge';
import {gmFetch} from './lookup/gm-fetch';
import {Lookup} from './lookup/lookup';
import {managerXhr} from './lookup/manager-xhr';
import {Painter} from './paint/bar';
import {Buttons, FixedButton} from './paint/button';
import {STYLE} from './paint/style';
import {Scanner} from './scan/scanner';
import type {Tile} from './scan/tile';
import {fixedAction, uploadUrl} from './upload';

/** Where artworks are looked up. A setting comes with the menu (T9). */
const DANBOORU_URL = 'https://danbooru.donmai.us/';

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
  // artworks it finds, both ask for thumbnails to be painted, and the fixed
  // button asks the lookup to try again.
  let scanner: Scanner | null = null;
  let lookup: Lookup | null = null;
  const painter = new Painter(prepare);
  const buttons = new Buttons(prepare, open);
  const fixed = new FixedButton(prepare, open, id => {
    lookup?.retry(id);
  });
  const paint = (tile: Tile): void => {
    const {artworkId} = tile;
    const entry = lookup?.get(artworkId);
    const subject = {
      pageCount: tile.pageCount,
      page: tile.pageOfWork,
      date: tile.date,
    };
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
      fetch: async url => gmFetch(managerXhr, url),
      distance: id => scanner?.distance(id) ?? null,
      range: () => window.innerHeight,
      isVisible: () => document.visibilityState === 'visible',
      isOnline: () => navigator.onLine,
      onChange: ids => {
        for (const id of ids) {
          scanner?.tilesOf(id).forEach(paint);
        }
      },
    },
    DANBOORU_URL,
  );
  scanner = new Scanner({
    found: tiles => {
      lookup.want(tiles.map(tile => tile.artworkId));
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
    },
  });
  scanner.start();
}

main();
