import {
  GM_addStyle,
  GM_getValue,
  GM_openInTab,
  GM_registerMenuCommand,
  GM_setValue,
} from '$';

import {AccountCheck} from './account';
import {isMobileBrowser, readBrowserInfo, runsHere} from './gate';
import {judge, judgeSegments} from './judge';
import type {Subject} from './judge';
import {gmFetch} from './lookup/gm-fetch';
import {Lookup} from './lookup/lookup';
import {SharedAnswers} from './lookup/shared';
import {managerXhr} from './lookup/manager-xhr';
import type {FetchResult, PostSummary} from './lookup/response';
import {Painter} from './paint/bar';
import {HoverTip} from './paint/hover';
import {
  Lines,
  lineAction,
  postsCounted,
  searchLinks,
  tipLines,
} from './paint/line';
import {Buttons, FixedButton} from './paint/button';
import {SEGMENT_CLASS, STYLE, SUMMARY_CLASS} from './paint/style';
import {Toaster} from './paint/toast';
import {parseArtworkPage, parsePixivImage} from './pixiv-url';
import {registerDesktopSwitch, registerMenu} from './menu';
import {showLegend} from './paint/legend';
import {Tips} from './paint/tip';
import {RETURN_GAP_MS, Rechecker, isStale} from './recheck';
import {readSettings} from './settings';
import {Scanner} from './scan/scanner';
import type {Tile} from './scan/tile';
import {ZOOM_CONTROLS} from './scan/viewer';
import {LIKE_BUTTON} from './scan/work';
import {SnipeWatch, isPixivSource, readAssetPost} from './snipe';
import {fixedAction, uploadUrl} from './upload';
import {UPLOAD_FORM, blockUpload, readUploadPage} from './upload-page';

/** The site whose pages the bars and buttons are for. */
const PIXIV_HOST = 'www.pixiv.net';
/** Where the uploads watched are stored, for every pixiv tab. */
const WATCH_KEY = 'watch';
/** Where the last check of the account is stored, for every pixiv tab. */
const ACCOUNT_KEY = 'account';
/** Where the answers of the last half hour are stored, for every pixiv tab. */
const ANSWERS_KEY = 'answers';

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

/** Opens a page in a new tab, in front unless asked for behind. */
function open(url: string, inFront = true): void {
  GM_openInTab(url, {active: inFront, setParent: true});
}

/**
 * A desktop's returns that leave the tab shown, which a phone does not
 * have: the window gets the focus back (a click into it, Alt+Tab), or the
 * mouse comes back over the page (an upload posted in a window on another
 * screen). Each looks the uploads up again once (Rechecker.glanced). The
 * focus also tries failed lookups again and lifts a pause, as a return to
 * the tab does (a browser check may have been passed in the other
 * window), but at most once per RETURN_GAP_MS: focus changes are frequent.
 * A page brought back from the browser's cache is a return to the tab.
 */
function watchDesktopReturns(host: {
  readonly isShown: () => boolean;
  readonly resume: () => void;
  readonly returned: () => void;
  readonly glanced: () => void;
}): void {
  let resumedAt = Number.NEGATIVE_INFINITY;
  window.addEventListener('focus', () => {
    if (!host.isShown()) {
      return;
    }
    const now = Date.now();
    if (now - resumedAt >= RETURN_GAP_MS) {
      resumedAt = now;
      host.resume();
    }
    host.glanced();
  });
  document.documentElement.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') {
      host.glanced();
    }
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      host.returned();
    }
  });
}

/**
 * On Danbooru's page for posting an uploaded file: blocks the upload of a
 * pixel-perfect duplicate, and tells when someone else posts the file while
 * the form is open (see SnipeWatch). A blocked file is not watched: nobody
 * can be faster with a post that is not to be made. Only for a file from
 * pixiv: other sites' uploads are other scripts'. The page is neither asked
 * about nor changed otherwise.
 */
function watchUpload(): void {
  const page = readUploadPage(document);
  if (page === null || !isPixivSource(page.source)) {
    return;
  }
  if (page.isIdentical) {
    blockUpload(document, () => {
      GM_addStyle(STYLE);
    });
    return;
  }
  // At once, not with the first toast: the style also hides the notice
  // Upload To Danbooru gives of the same.
  GM_addStyle(STYLE);
  const isShown = (): boolean => document.visibilityState === 'visible';
  const toaster = new Toaster(
    () => undefined,
    open,
    `${location.origin}/`,
    isShown,
  );
  const asset = new URL(
    `media_assets/${page.assetId}.json?only=id,post[id]`,
    `${location.origin}/`,
  ).href;
  const watch = new SnipeWatch({
    postOf: async () => readAssetPost(await gmFetch(managerXhr, asset)),
    isVisible: isShown,
    sniped: postId => {
      toaster.alert(
        `Sniped just now: post #${String(postId)}`,
        new URL(`posts/${String(postId)}`, `${location.origin}/`).href,
      );
    },
  });
  document.addEventListener(
    'submit',
    event => {
      if (
        event.target instanceof Element &&
        event.target.matches(UPLOAD_FORM)
      ) {
        watch.submitted();
      }
    },
    {capture: true},
  );
  document.addEventListener('visibilitychange', () => {
    if (isShown()) {
      watch.returned();
      toaster.returned();
    }
  });
  watch.start();
}

/**
 * Starts the script in a page of www.pixiv.net, or on Danbooru's page for
 * posting an uploaded file.
 *
 * On a desktop the user can switch the desktop pages off from the
 * manager's menu. Then it does nothing there: it neither reads nor changes
 * the page, so it can stay installed next to the scripts used there. The
 * switch is the one thing it adds, on pixiv only.
 */
function main(): void {
  const browser = readBrowserInfo(navigator);
  const desktop = !isMobileBrowser(browser);
  const desktopPages = readSettings(key =>
    GM_getValue<unknown>(key),
  ).desktopPages;
  const menuHost = {
    register: (label: string, run: () => void, id: string): void => {
      GM_registerMenuCommand(label, run, {id});
    },
    write: (key: string, value: unknown): void => {
      GM_setValue(key, value);
    },
    reload: (): void => {
      location.reload();
    },
  };
  if (!runsHere(browser, desktopPages)) {
    console.info(
      `[PDSU] v${PDSU_VERSION} idle: the desktop pages are switched off`,
    );
    if (location.hostname === PIXIV_HOST) {
      registerDesktopSwitch(false, menuHost);
    }
    return;
  }
  // Tells other scripts, and the tests, which version runs in the page.
  document.documentElement.dataset['pdsu'] = PDSU_VERSION;
  console.info(`[PDSU] v${PDSU_VERSION} loaded`);
  if (location.hostname !== PIXIV_HOST) {
    watchUpload();
    return;
  }
  // The Danbooru set in the menu takes effect on a reload; the switches at
  // once.
  let settings = readSettings(key => GM_getValue<unknown>(key));
  const base = settings.danbooruUrl;

  // The style goes in with the first thing shown, through the manager,
  // which a page's content security policy does not stop.
  let styled = false;
  const prepare = (): void => {
    if (!styled) {
      GM_addStyle(STYLE);
      styled = true;
    }
  };
  // The scanner, the lookup and the painters need each other: the lookup
  // asks how far an artwork's tiles are, the scanner hands it the artworks
  // that come near, both ask for tiles to be painted, and the buttons and
  // the rechecks ask the lookup to look again.
  let scanner: Scanner | null = null;
  let lookup: Lookup | null = null;
  // The tiles drawn on: those that came near the viewport at some time.
  // Only they are kept up to date; the others get theirs when they come.
  const painted = new Set<Tile>();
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
  const toaster = new Toaster(prepare, open, base, isShown);
  if (desktop) {
    toaster.forMouse();
  }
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
    base,
  );
  // The account matters once the page shows an artwork: a page without one
  // sends nothing.
  let accountWanted = false;
  // An upload is watched, to be looked up again on the return to the tab.
  const upload = (url: string, id: string, inFront: boolean): void => {
    rechecker.watch(id);
    open(url, inFront);
  };
  const painter = new Painter(prepare);
  // On a desktop a list thumbnail shows its state in a line of words under
  // the picture, where Pixiv Image Searches and Stuff put its own (PD4).
  const hoverTip = new HoverTip(prepare);
  const postsOf = (tile: Tile): PostSummary[] =>
    postsCounted(lookup?.get(tile.artworkId)?.posts ?? [], tile.pageOfWork);
  // The picture a tile's searches take: its own, or the picture of the
  // artwork in its cell.
  const pictureOf = (tile: Tile): string | null =>
    tile.picture ??
    Array.from(tile.cell.querySelectorAll('img'), img =>
      img.getAttribute('src'),
    ).find(src => parsePixivImage(src ?? '')?.artworkId === tile.artworkId) ??
    null;
  const lines = new Lines({
    prepare,
    act: tile =>
      lineAction(
        base,
        tile.artworkId,
        judge(lookup?.get(tile.artworkId), subjectOf(tile)),
        postsOf(tile),
      ),
    open,
    retry: tile => {
      lookup?.retry(tile.artworkId);
    },
    hover: (tile, line) => {
      hoverTip.show(line, () => ({
        lines: tipLines(
          base,
          judge(lookup?.get(tile.artworkId), subjectOf(tile)),
          postsOf(tile),
        ),
        links: searchLinks(base, pictureOf(tile)),
      }));
    },
    leave: () => {
      hoverTip.leave();
    },
  });
  // A desktop's buttons take the keyboard, and watch an upload opened from
  // the browser's link menu.
  const buttons = new Buttons(
    prepare,
    upload,
    desktop
      ? {
          watch: id => {
            rechecker.watch(id);
          },
        }
      : null,
  );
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
      return;
    }
    if (tile.kind === 'zoomed') {
      fixed.show(
        artworkId,
        fixedAction(
          base,
          artworkId,
          entry,
          whole,
          tile.picture,
          tile.pageOfWork,
        ),
        whole,
        document.querySelector(ZOOM_CONTROLS),
      );
      return;
    }
    // The main picture has no bar: the summary shows its state. Nor has a
    // page of the vertical viewer: its button's ring does. On a desktop the
    // one picture shown of a work of several pages has no line either:
    // pixiv lays its "show all" button over what lies above the row of
    // reactions, and the summary says the same page by page.
    if (desktop && tile.kind === 'main' && tile.pageCount > 1) {
      lines.hide(tile);
    } else if (
      desktop &&
      (tile.kind === 'thumbnail' ||
        tile.kind === 'main' ||
        tile.kind === 'page')
    ) {
      const posts = postsOf(tile);
      // A picture of the artwork page fills its box to the bottom, which
      // cuts off what goes past it: the line follows it, as Pixiv Image
      // Searches and Stuff's did.
      lines.show(tile, whole, posts.length, tile.kind !== 'thumbnail');
    } else if (tile.kind === 'thumbnail' || tile.kind === 'page') {
      painter.show(tile, whole);
    }
    if (tile.kind === 'thumbnail' && !settings.listButtons) {
      buttons.hide(tile);
    } else {
      buttons.show(
        tile,
        uploadUrl(base, artworkId, tile.picture),
        whole.verdict === 'found',
        tile.kind === 'viewed' ? whole : null,
      );
    }
  };
  // Thumbnails handed on that are drawn on only with their answer: those
  // not close to the screen, so that the page changes once for them, not
  // once for "checking" and once more for the answer. The pictures of the
  // artwork the page shows are few, and are drawn on at once.
  const awaited = new Set<Tile>();
  // Whether there is something to show for a tile: an answer or a failure,
  // now or before. An answer taken over that is being asked again does not
  // count yet: Danbooru's own is on its way.
  const answered = (tile: Tile): boolean => {
    const entry = lookup?.get(tile.artworkId);
    return (
      entry !== undefined &&
      entry.checkedAt > 0 &&
      !(
        entry.remembered &&
        (entry.state === 'pending' || entry.state === 'loading')
      )
    );
  };
  // Draws on a tile from now on.
  const show = (tile: Tile): void => {
    awaited.delete(tile);
    painted.add(tile);
    paint(tile);
  };
  // Draws on the awaited tiles that came close to the screen meanwhile:
  // their answer is late.
  const showClose = (): void => {
    for (const tile of awaited) {
      if (scanner?.isClose(tile) === true) {
        show(tile);
      }
    }
  };
  // What Danbooru answered in the last half hour, shared by every pixiv
  // tab: a work opened in a new tab, or a page loaded again, shows it at
  // once, and asks again unless the work was found. Written a while after
  // an answer, and before the tab is left.
  const shared = new SharedAnswers(storeOf(ANSWERS_KEY), base);
  document.addEventListener('visibilitychange', () => {
    if (!isShown()) {
      shared.flush();
    }
  });
  window.addEventListener('pagehide', () => {
    shared.flush();
  });
  lookup = new Lookup(
    {
      fetch,
      remembered: id => shared.get(id),
      remember: (id, answer) => {
        shared.put(id, answer);
      },
      distance: id => scanner?.distance(id) ?? null,
      isVisible: isShown,
      isOnline,
      onChange: ids => {
        for (const id of ids) {
          for (const tile of scanner?.tilesOf(id) ?? []) {
            if (painted.has(tile)) {
              paint(tile);
            } else if (awaited.has(tile) && answered(tile)) {
              show(tile);
            }
          }
        }
        // An artwork's reason is a block only after a lookup was blocked.
        const blocked = ids.some(id => lookup?.get(id)?.reason === 'blocked');
        if (blocked) {
          toaster.show('blocked');
        }
      },
    },
    base,
  );
  // Looks up the artworks of these tiles, and those again whose answer is
  // too old or taken over, and may have changed by now.
  const want = (tiles: readonly Tile[]): void => {
    lookup.want(tiles.map(tile => tile.artworkId));
    const now = Date.now();
    tiles
      .filter(tile => {
        const entry = lookup.get(tile.artworkId);
        return isStale(entry, judge(entry, subjectOf(tile)), now);
      })
      .forEach(tile => lookup.refresh(tile.artworkId));
  };
  scanner = new Scanner({
    near: (tiles, close) => {
      want(tiles);
      if (!accountWanted) {
        accountWanted = true;
        account.returned();
      }
      for (const tile of tiles) {
        if (tile.kind !== 'thumbnail' || close.has(tile) || answered(tile)) {
          show(tile);
        } else {
          awaited.add(tile);
        }
      }
    },
    replaced: (previous, next) => {
      // Drawn in place: the cell is the same.
      if (painted.delete(previous)) {
        want([next]);
        show(next);
      } else if (awaited.delete(previous)) {
        want([next]);
        if (next.kind !== 'thumbnail' || answered(next)) {
          show(next);
        } else {
          awaited.add(next);
        }
      }
    },
    lost: tile => {
      awaited.delete(tile);
      painted.delete(tile);
      painter.hide(tile);
      lines.hide(tile);
      buttons.hide(tile);
      if (tile.kind === 'zoomed') {
        fixed.hide();
      }
    },
    scanned: () => {
      // Puts back what the page took away; otherwise touches nothing. The
      // round button follows the viewer's controls, wherever they are now.
      for (const tile of painted) {
        const intact =
          painter.intact(tile) && lines.intact(tile) && buttons.intact(tile);
        if (!intact || tile.kind === 'zoomed') {
          paint(tile);
        }
      }
      showClose();
      hoverTip.settle();
    },
    moved: () => {
      lookup.wake();
      showClose();
    },
    returned: () => {
      shared.read();
      lookup.resume();
      rechecker.returned();
      if (accountWanted) {
        account.returned();
      }
      toaster.returned();
    },
  });
  scanner.start();
  registerMenu(
    settings,
    {
      register: menuHost.register,
      // The manager's menu has no text field: a prompt is the one way to
      // ask for an address from it.
      // eslint-disable-next-line no-alert
      prompt: (message, value) => window.prompt(message, value),
      write: menuHost.write,
      reload: menuHost.reload,
      legend: () => {
        showLegend(prepare, desktop);
      },
      say: text => {
        toaster.say(text);
      },
      changed: next => {
        settings = next;
        painted.forEach(paint);
      },
    },
    desktop,
  );
  if (desktop) {
    registerDesktopSwitch(true, menuHost);
    watchDesktopReturns({
      isShown,
      resume: () => {
        lookup.resume();
      },
      returned: () => {
        lookup.resume();
        rechecker.returned();
      },
      glanced: () => {
        rechecker.glanced();
      },
    });
  }
  const tips = new Tips(prepare);
  const segmentOf = (target: EventTarget | null): Element | null =>
    target instanceof Element
      ? target.closest(`.${SUMMARY_CLASS} > .${SEGMENT_CLASS}`)
      : null;
  document.addEventListener(
    'click',
    event => {
      const segment = segmentOf(event.target);
      if (segment !== null) {
        tips.show(segment);
        return;
      }
      // D5: a like on the artwork page looks the work up again.
      const id = parseArtworkPage(location.href);
      if (
        settings.likeRechecks &&
        id !== null &&
        event.target instanceof Element &&
        event.target.closest(LIKE_BUTTON) !== null
      ) {
        refresh(id);
      }
    },
    {capture: true},
  );
  // On a desktop a segment reads itself out while the mouse rests on it.
  document.addEventListener(
    'pointerover',
    event => {
      const segment = segmentOf(event.target);
      if (event.pointerType === 'mouse' && segment !== null) {
        tips.enter(segment);
      }
    },
    {capture: true},
  );
  document.addEventListener(
    'pointerout',
    event => {
      const segment = segmentOf(event.target);
      if (
        event.pointerType === 'mouse' &&
        segment !== null &&
        segmentOf(event.relatedTarget) !== segment
      ) {
        tips.leave();
      }
    },
    {capture: true},
  );
  // A tip goes when the page scrolls or something else is touched.
  window.addEventListener(
    'scroll',
    () => {
      tips.hide();
      hoverTip.scrolled();
    },
    {capture: true, passive: true},
  );
  document.addEventListener(
    'pointerdown',
    event => {
      if (segmentOf(event.target) === null) {
        tips.hide();
      }
    },
    {capture: true},
  );
}

main();
