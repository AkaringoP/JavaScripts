import {GM_addStyle} from '$';

import {isMobileBrowser, readBrowserInfo} from './gate';
import {judge, judgeSegments} from './judge';
import {gmFetch} from './lookup/gm-fetch';
import {Lookup} from './lookup/lookup';
import {managerXhr} from './lookup/manager-xhr';
import {Painter} from './paint/bar';
import {Scanner} from './scan/scanner';
import type {Tile} from './scan/tile';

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

  const painter = new Painter(css => {
    GM_addStyle(css);
  });
  // The scanner, the lookup and the painter need each other: the lookup asks
  // how far an artwork's thumbnails are, the scanner hands it the artworks
  // it finds, and both ask for thumbnails to be painted.
  let scanner: Scanner | null = null;
  let lookup: Lookup | null = null;
  const paint = (tile: Tile): void => {
    const entry = lookup?.get(tile.artworkId);
    const subject = {
      pageCount: tile.pageCount,
      page: tile.pageOfWork,
      date: tile.date,
    };
    const whole = judge(entry, subject);
    painter.show(
      tile,
      whole,
      tile.kind === 'summary' ? judgeSegments(entry, subject) : [whole],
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
