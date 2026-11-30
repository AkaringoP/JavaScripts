import {isMobileBrowser, readBrowserInfo} from './gate';
import {gmFetch} from './lookup/gm-fetch';
import {Lookup} from './lookup/lookup';
import {managerXhr} from './lookup/manager-xhr';
import {Scanner} from './scan/scanner';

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

  // The scanner and the lookup need each other: the lookup asks how far an
  // artwork's thumbnails are, the scanner hands it the artworks it finds.
  let scanner: Scanner | null = null;
  const lookup = new Lookup(
    {
      fetch: async url => gmFetch(managerXhr, url),
      distance: id => scanner?.distance(id) ?? null,
      range: () => window.innerHeight,
      isVisible: () => document.visibilityState === 'visible',
      isOnline: () => navigator.onLine,
      onChange: ids => {
        for (const id of ids) {
          const state = lookup.get(id)?.state;
          for (const tile of scanner?.tilesOf(id) ?? []) {
            if (state === undefined) {
              delete tile.cell.dataset['pdsuState'];
            } else {
              tile.cell.dataset['pdsuState'] = state;
            }
          }
        }
      },
    },
    DANBOORU_URL,
  );
  scanner = new Scanner({
    found: ids => {
      lookup.want(ids);
      for (const id of ids) {
        const state = lookup.get(id)?.state;
        for (const tile of scanner?.tilesOf(id) ?? []) {
          if (state !== undefined) {
            tile.cell.dataset['pdsuState'] = state;
          }
        }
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
