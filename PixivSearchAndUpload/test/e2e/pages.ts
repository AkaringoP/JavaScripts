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
