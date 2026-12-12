// Pages built from the markup excerpts, and helpers to run the script on
// them, shared by the scenarios.
import type {Browser, Page} from 'playwright-core';

import {answerDanbooru, pixivPost, pixivSource} from './danbooru-stub';
import type {StubPost} from './danbooru-stub';
import {
  dateOf,
  excerpt,
  renderNode,
  thumbnails,
  withArtworkId,
} from './fixtures';
import type {FixtureNode} from './fixtures';
import {FIREFOX_PHONE, openPixiv, runUserscript} from './harness';
import type {Profile, Responder, Session} from './harness';

/** Orders IDs as text, to compare sets of them. */
export function byText(a: string, b: string): number {
  return a.localeCompare(b);
}

/** The artwork IDs asked for on Danbooru, in order, without repeats. */
export function askedIds(session: Session): string[] {
  const asked = session.requests.flatMap(request => {
    const tags = new URL(request.url).searchParams.get('tags') ?? '';
    return /pixiv:([\d,]+)/.exec(tags)?.[1]?.split(',') ?? [];
  });
  return [...new Set(asked)];
}

/** The artwork IDs of the cells the script marked, in page order. */
export async function markedIds(page: Page): Promise<string[]> {
  return page.$$eval('[data-pdsu-artwork]', cells =>
    cells.map(cell => cell.getAttribute('data-pdsu-artwork') ?? ''),
  );
}

/** How to open a page for run(). */
export interface RunOptions {
  /** The site, when it is not www.pixiv.net. */
  readonly origin?: string;
  readonly path?: string;
  readonly profile?: Profile;
  /** The posts on Danbooru. None when left out. */
  readonly posts?: readonly StubPost[];
  /** Answers instead of the Danbooru stand-in. */
  readonly responder?: Responder;
  /** Whether to install Playwright's clock (see OpenOptions). */
  readonly clock?: boolean;
  /**
   * What the manager's storage holds at first. Left out, it holds a check of
   * the account another tab has just made, which found nothing wrong: the
   * scenarios about lookups need no /profile.json.
   */
  readonly store?: Readonly<Record<string, unknown>>;
}

/** A check of the account just made by another tab, all well. */
export function freshAccount(): Record<string, unknown> {
  return {
    account: JSON.stringify({
      host: 'https://danbooru.donmai.us/',
      at: Date.now(),
      anonymous: false,
      safeMode: false,
    }),
  };
}

/** Opens a page, runs the script, and waits for its first lookups. */
export async function run(
  browser: Browser,
  body: string,
  options: RunOptions = {},
): Promise<Session> {
  const site = {posts: options.posts ?? []};
  const session = await openPixiv(browser, {
    body,
    ...(options.origin === undefined ? {} : {origin: options.origin}),
    path: options.path ?? '/bookmark_new_illust.php',
    profile: options.profile ?? FIREFOX_PHONE,
    clock: options.clock ?? false,
    store: options.store ?? freshAccount(),
    responder:
      options.responder ??
      (request => ({kind: 'reply', ...answerDanbooru(request.url, site)})),
  });
  await runUserscript(session);
  await session.page.waitForTimeout(800);
  return session;
}

/** A list of the touch app, as on the following feed. */
export function touchList(cells: string): string {
  return `<div class="works-grid-list grid"><div><div><span>${cells}</span></div></div></div>`;
}

/** A grid of the Next.js app, as on tag search. */
export function nextGrid(cells: string): string {
  return `<div style="display:flex;flex-wrap:wrap;width:378px">${cells}</div>`;
}

/** A page of thumbnails and the artworks they show. */
export interface Layout {
  readonly name: string;
  readonly body: string;
  /** Artworks shown, one entry per thumbnail. */
  readonly ids: readonly string[];
}

/** Copies of an excerpt for artworks from `first`, wrapped as a list. */
export function layoutOf(
  name: string,
  nodes: readonly FixtureNode[],
  wrap: (cells: string) => string,
  perNode = 1,
): Layout {
  const parts = nodes.map((node, i) => thumbnails(node, 200000000 + i * 10, 2));
  return {
    name,
    body: wrap(parts.map(part => part.html).join('')),
    ids: parts.flatMap(part =>
      part.ids.flatMap(id => Array<string>(perNode).fill(id)),
    ),
  };
}

/** One page for each kind of list thumbnail, two thumbnails of each kind. */
export const LAYOUTS: readonly Layout[] = [
  layoutOf(
    'touch app, three columns',
    [
      excerpt('touch-list', 'one page, no badge'),
      excerpt('touch-list', 'R-18, several pages'),
      excerpt('touch-list', 'custom thumbnail'),
    ],
    touchList,
  ),
  layoutOf(
    'touch app, two columns with one not loaded',
    [
      excerpt('touch-list-ranking', 'loaded'),
      excerpt(
        'touch-list-ranking',
        'not loaded yet: img.thumb holds a data: placeholder',
      ),
    ],
    touchList,
  ),
  layoutOf(
    'touch app, a ugoira',
    [excerpt('touch-list-ugoira', 'ugoira')],
    touchList,
  ),
  layoutOf(
    'touch app, old list of the R-18 lists',
    [excerpt('touch-old-list', 'one item')],
    cells =>
      `<ul class="imglist modethumbnail" style="margin:0;padding:0;list-style:none">${cells}</ul>`,
  ),
  layoutOf(
    'Next.js app, tag search grid',
    [
      excerpt('next-grid', 'R-18, several pages'),
      excerpt('next-grid', 'one page, no badge'),
      excerpt('next-grid', 'not loaded yet: a figure in place of the img'),
    ],
    nextGrid,
  ),
  layoutOf(
    'Next.js app, home carousel',
    [
      excerpt('next-home', 'carousel item, loaded'),
      excerpt('next-home', 'carousel item, not loaded yet'),
    ],
    cells =>
      `<ul style="display:flex;overflow-x:auto;margin:0;padding:0">${cells}</ul>`,
  ),
  layoutOf(
    'Next.js app, home feed card of one page',
    [
      excerpt(
        'next-home',
        'feed card, one page, cut down to its links and images',
      ),
    ],
    cells => cells,
  ),
  layoutOf(
    'Next.js app, home feed card of three pages',
    [
      excerpt(
        'next-home',
        'feed card, several pages in a row with counters, cut down likewise',
      ),
    ],
    cells => cells,
    3,
  ),
];

/** A list of the desktop app: a wrapping row, as on the following feed. */
export function pcList(cells: string): string {
  return `<ul style="display:flex;flex-wrap:wrap;gap:24px;width:1224px;margin:0;padding:0;list-style:none">${cells}</ul>`;
}

/** One desktop page for each kind of list thumbnail, two of each kind. */
export const PC_LAYOUTS: readonly Layout[] = [
  layoutOf(
    'desktop, following feed',
    [
      excerpt('pc-list', 'following: one page, no badge'),
      excerpt('pc-list', 'following: R-18, several pages'),
      excerpt('pc-list', 'following: custom thumbnail, several pages'),
      excerpt(
        'pc-list',
        'following: not loaded yet, a figure in place of the img, several pages',
      ),
    ],
    pcList,
  ),
  layoutOf(
    'desktop, tag search',
    [
      excerpt('pc-tags', 'tag search: one page, no badge'),
      excerpt(
        'pc-tags',
        'tag search: not loaded yet, a figure in place of the img',
      ),
    ],
    pcList,
  ),
  layoutOf(
    'desktop, ranking',
    [
      excerpt('pc-ranking', 'rank 1: several pages'),
      excerpt('pc-ranking', 'rank 4: one page'),
    ],
    cells =>
      `<ol style="display:flex;flex-wrap:wrap;gap:40px;width:1100px;margin:0;padding:0;list-style:none">${cells}</ol>`,
  ),
  layoutOf(
    'desktop, home grid',
    [
      excerpt('pc-home', 'grid thumbnail, loaded'),
      excerpt('pc-home', 'grid thumbnail, not loaded yet'),
    ],
    pcList,
  ),
];

/** The desktop artwork page excerpts, by what they show. */
export const PC_VIEWS = {
  single: excerpt('pc-artwork', 'one page'),
  multi: excerpt('pc-artwork', 'eight pages, before they are shown'),
  expanded: excerpt(
    'pc-artwork',
    'eight pages, shown: the first three of them',
  ),
  ugoira: excerpt('pc-artwork', 'ugoira: a canvas, no img'),
} as const;

/**
 * A desktop artwork page excerpt as artwork `id`, with its path. Each
 * excerpt names its own stand-in artwork, on its page root.
 */
export function pcArtworkPage(
  view: FixtureNode,
  id: number,
): {body: string; path: string} {
  const shown = /illust\/(\d+)/.exec(JSON.stringify(view))?.[1];
  if (shown === undefined) {
    throw new Error('the excerpt names no artwork');
  }
  return {
    body: renderNode(withArtworkId(view, shown, String(id))),
    path: `/artworks/${String(id)}`,
  };
}

/** The stand-in ID of the artwork the artwork page excerpts show. */
export const SHOWN = '100000001';

/** The artwork page excerpts, by what they show. */
export const VIEWS = {
  single: excerpt('touch-artwork-single', 'details view down to the reactions'),
  multi: excerpt('touch-artwork-multi', 'details view down to the reactions'),
  expanded: excerpt(
    'touch-artwork-pages',
    'details view after "See all", down to the reactions',
  ),
  ugoira: excerpt('touch-artwork-ugoira', 'details view down to the reactions'),
} as const;

/** The touch app's two viewers, which open over an artwork page. */
export const VIEWERS = {
  /** "#big_<page>": one picture to zoom. It replaces the details view. */
  zoom: excerpt('touch-viewer-big', 'the viewer'),
  /** "#manga": the pages of a work, one under the other. */
  pages: excerpt(
    'touch-viewer-manga',
    'the viewer, cut down to its images and controls',
  ),
} as const;

/**
 * Where the zoom viewer keeps its controls: along the bottom of the screen,
 * about 70px high. This is from a screenshot of the phone: the capture of
 * the viewer recorded no boxes.
 */
const ZOOM_LAYOUT =
  '<style>.zoom-controls{position:fixed;left:0;right:0;bottom:0;height:70px}</style>';

/** The zoom viewer showing page `page` (from 0) of artwork `id`. */
export function zoomViewer(id: number, page = 0): {body: string; path: string} {
  const viewer = renderNode(withArtworkId(VIEWERS.zoom, SHOWN, String(id)));
  return {
    body: ZOOM_LAYOUT + viewer.replaceAll('_p0', `_p${String(page)}`),
    path: `/artworks/${String(id)}#big_${String(page)}`,
  };
}

/** The vertical viewer showing the three pages of artwork `id`. */
export function pagesViewer(id: number): {body: string; path: string} {
  return {
    body: renderNode(withArtworkId(VIEWERS.pages, SHOWN, String(id))),
    path: `/artworks/${String(id)}#manga`,
  };
}

/**
 * Opens the zoom viewer over an artwork page, as a tap on its picture does:
 * the viewer takes the place of the details view, and the address gets a
 * fragment.
 */
export async function openZoom(
  page: Page,
  id: number,
  pageOfWork = 0,
): Promise<void> {
  const viewer = zoomViewer(id, pageOfWork);
  await page.evaluate(
    ([html, address]) => {
      const view = document.querySelector('.illust-details-view');
      view?.insertAdjacentHTML('afterend', html);
      view?.remove();
      history.pushState(null, '', address);
    },
    [viewer.body, viewer.path] as const,
  );
  await page.waitForTimeout(800);
}

/** Closes the zoom viewer: the details view is back, the fragment gone. */
export async function closeZoom(page: Page, view: string): Promise<void> {
  await page.evaluate(html => {
    const viewer = document.querySelector('.illust-details-big');
    viewer?.insertAdjacentHTML('afterend', html);
    viewer?.remove();
    history.pushState(null, '', location.pathname);
  }, view);
  await page.waitForTimeout(800);
}

/** The revision the excerpts show. */
export function shownDate(view: FixtureNode): string {
  const date = dateOf(view);
  if (date === null) {
    throw new Error('the excerpt shows no dated picture');
  }
  return date;
}

/** An artwork page excerpt as artwork `id`, with its path. */
export function artworkPage(
  view: FixtureNode,
  id: number,
): {body: string; path: string} {
  return {
    body: renderNode(withArtworkId(view, SHOWN, String(id))),
    path: `/artworks/${String(id)}`,
  };
}

/** Posts of pages of artwork `id`, in the version the excerpts show. */
export function postsOf(id: number, pages: readonly number[]): StubPost[] {
  const date = shownDate(VIEWS.single);
  return pages.map(page =>
    pixivPost(id * 10 + page, id, page, {
      source: pixivSource(id, page, date),
    }),
  );
}

/**
 * Shows or hides the tab, as a switch to another tab does: the page sees
 * its visibility change.
 */
export async function setShown(page: Page, shown: boolean): Promise<void> {
  await page.evaluate(visible => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (visible ? 'visible' : 'hidden'),
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, shown);
}

/**
 * Reloads the page and runs the script again, as the manager does; the
 * manager's storage stays.
 */
export async function reload(session: Session): Promise<void> {
  await session.page.reload();
  await runUserscript(session);
  await session.page.waitForTimeout(800);
}

/**
 * Chooses a menu entry that reloads the page, and runs the script again on
 * the page that loads.
 */
export async function chooseAndReload(
  session: Session,
  label: string,
): Promise<void> {
  await Promise.all([
    session.page.waitForEvent('load'),
    session.page
      .evaluate(chosen => {
        window.pdsuTest.choose(chosen);
      }, label)
      // The page goes away under the call.
      .catch(() => undefined),
  ]);
  await runUserscript(session);
  await session.page.waitForTimeout(800);
}
