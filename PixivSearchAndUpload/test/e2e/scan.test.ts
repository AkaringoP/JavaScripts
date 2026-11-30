import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru, pixivPost} from './danbooru-stub';
import type {StubPost} from './danbooru-stub';
import {
  artworkIdOf,
  excerpt,
  renderNode,
  thumbnails,
  withArtworkId,
} from './fixtures';
import type {FixtureNode} from './fixtures';
import {FIREFOX_PHONE, launch, openPixiv, runUserscript} from './harness';
import type {Profile, Session} from './harness';

let browser: Browser;

/** Orders IDs as text, to compare sets of them. */
function byText(a: string, b: string): number {
  return a.localeCompare(b);
}

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

/** The artwork IDs asked for on Danbooru, in order, without repeats. */
function askedIds(session: Session): string[] {
  const asked = session.requests.flatMap(request => {
    const tags = new URL(request.url).searchParams.get('tags') ?? '';
    return /pixiv:([\d,]+)/.exec(tags)?.[1]?.split(',') ?? [];
  });
  return [...new Set(asked)];
}

/** The artwork IDs of the cells the script marked, in page order. */
async function markedIds(page: Page): Promise<string[]> {
  return page.$$eval('[data-pdsu-artwork]', cells =>
    cells.map(cell => cell.getAttribute('data-pdsu-artwork') ?? ''),
  );
}

/** Opens a page, runs the script, and waits for its first lookups. */
async function run(
  body: string,
  options: {path?: string; profile?: Profile; posts?: readonly StubPost[]} = {},
): Promise<Session> {
  const site = {posts: options.posts ?? []};
  const session = await openPixiv(browser, {
    body,
    path: options.path ?? '/bookmark_new_illust.php',
    profile: options.profile ?? FIREFOX_PHONE,
    responder: request => ({
      kind: 'reply',
      ...answerDanbooru(request.url, site),
    }),
  });
  await runUserscript(session);
  await session.page.waitForTimeout(800);
  return session;
}

/** A list of the touch app, as on the following feed. */
function touchList(cells: string): string {
  return `<div class="works-grid-list grid"><div><div><span>${cells}</span></div></div></div>`;
}

/** A grid of the Next.js app, as on tag search. */
function nextGrid(cells: string): string {
  return `<div style="display:flex;flex-wrap:wrap;width:378px">${cells}</div>`;
}

/** A page of thumbnails and the artworks they show. */
interface Layout {
  readonly name: string;
  readonly body: string;
  /** Artworks shown, one entry per thumbnail. */
  readonly ids: readonly string[];
}

/** Copies of an excerpt for artworks from `first`, wrapped as a list. */
function layoutOf(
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

const LAYOUTS: readonly Layout[] = [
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

describe('the scan', () => {
  it.each(LAYOUTS)('finds each thumbnail once: $name (M13)', async layout => {
    const session = await run(layout.body);
    expect(await markedIds(session.page)).toEqual(layout.ids);
    expect(askedIds(session).sort(byText)).toEqual(
      [...new Set(layout.ids)].sort(byText),
    );
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it.each(LAYOUTS)(
    'marks a positioned box the size of the picture: $name',
    async layout => {
      const session = await run(layout.body);
      const mismatches = await session.page.$$eval(
        '[data-pdsu-artwork]',
        cells =>
          cells.flatMap(cell => {
            const picture =
              cell.querySelector('img[src*="i.pximg.net"]') ??
              cell.querySelector('img[src^="data:"]') ??
              cell.querySelector('figure');
            if (picture === null) {
              return ['no picture in the cell'];
            }
            const a = cell.getBoundingClientRect();
            const b = picture.getBoundingClientRect();
            const off = [
              a.left - b.left,
              a.top - b.top,
              a.width - b.width,
              a.height - b.height,
            ];
            const position = getComputedStyle(cell).position;
            return off.some(d => Math.abs(d) > 1) || position === 'static'
              ? [`${position} ${off.map(Math.round).join(',')}`]
              : [];
          }),
      );
      expect(await markedIds(session.page)).toHaveLength(layout.ids.length);
      expect(mismatches).toEqual([]);
      await session.close();
    },
  );

  it('finds the same thumbnails with the phone held sideways (M12)', async () => {
    const layout = LAYOUTS[0];
    if (layout === undefined) {
      throw new Error('no layout');
    }
    const sideways: Profile = {
      ...FIREFOX_PHONE,
      name: 'Firefox for Android, sideways',
      context: {...FIREFOX_PHONE.context, viewport: {width: 844, height: 390}},
    };
    const session = await run(layout.body, {profile: sideways});
    expect(await markedIds(session.page)).toEqual(layout.ids);
    await session.close();
  });

  it('ignores links that show no artwork picture (M11)', async () => {
    // The carousel item links its title to the artwork (no picture) and its
    // user icon to the user (a profile image whose number is the user's).
    const carousel = excerpt('next-home', 'carousel item, loaded');
    const session = await run(renderNode(carousel));
    expect(askedIds(session)).toEqual(['100000007']);
    expect(await markedIds(session.page)).toEqual(['100000007']);
    await session.close();
  });

  it("is not misled by the other userscripts' buttons and bars (M18)", async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      300,
      6,
    );
    const session = await run(touchList(html));
    await session.page.evaluate(() => {
      for (const cell of document.querySelectorAll('.works-item > div')) {
        // Upload To Danbooru's button: a link to Danbooru carrying the artwork.
        const button = document.createElement('a');
        button.className =
          'ex-utb-upload-button ex-utb-upload-button-absolute ex-utb-upload-button-bottom-left';
        const link = cell.querySelector('a');
        button.href = `https://danbooru.donmai.us/uploads/new?url=${encodeURIComponent(link?.href ?? '')}`;
        const icon = document.createElement('img');
        icon.className = 'ex-utb-upload-button-icon';
        icon.src = 'data:image/png;base64,AAAA';
        button.append(icon);
        cell.prepend(button);
        link?.setAttribute('ex-utb', '');
        // The pixiv Mod's bar and mark.
        const bar = document.createElement('div');
        bar.className = 'pisas-dummydiv pisas-mobile-bar-abs';
        cell.querySelector('.thumbnail')?.append(bar);
        cell.querySelector('img.thumb')?.setAttribute('pisas', 'done');
      }
    });
    await session.page.waitForTimeout(2500);
    expect(await markedIds(session.page)).toEqual(ids);
    expect(askedIds(session).sort(byText)).toEqual([...ids].sort(byText));
    await session.close();
  });

  it('leaves the pages of the artwork shown to the artwork page', async () => {
    const pages = excerpt('touch-artwork-pages', 'the pages');
    const related = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      400,
      3,
    );
    const session = await run(renderNode(pages) + touchList(related.html), {
      path: '/artworks/100000001',
    });
    expect(await markedIds(session.page)).toEqual(related.ids);
    // The related works sit below the pages, out of range until scrolled to.
    expect(askedIds(session)).toEqual([]);
    await session.page.evaluate(() => {
      document.querySelector('.works-grid-list')?.scrollIntoView();
    });
    await session.page.waitForTimeout(800);
    expect(askedIds(session).sort(byText)).toEqual(
      [...related.ids].sort(byText),
    );
    await session.close();
  });
});

describe('reused and added thumbnails', () => {
  it('looks a reused thumbnail up as the artwork it shows now', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      500,
      3,
    );
    const session = await run(touchList(html));
    // pixiv's touch app moves between artworks in the page and keeps the
    // elements: the first cell now shows artwork 999.
    await session.page.evaluate(() => {
      const item = document.querySelector('.works-item');
      item?.setAttribute('data-tx', '999');
      const link = item?.querySelector('a');
      link?.setAttribute('href', '/artworks/999');
      const img = item?.querySelector('img.thumb');
      img?.setAttribute(
        'src',
        img.getAttribute('src')?.replace(/\/\d+_p0/, '/999_p0') ?? '',
      );
    });
    await session.page.waitForTimeout(800);
    expect(await markedIds(session.page)).toEqual(['999', ids[1], ids[2]]);
    expect(askedIds(session).sort(byText)).toEqual(
      [...ids, '999'].sort(byText),
    );
    await session.close();
  });

  it('keeps a reused thumbnail while its picture catches up with its link', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      550,
      2,
    );
    const session = await run(touchList(html));
    // The link changes first; the picture follows later.
    await session.page.evaluate(() => {
      const item = document.querySelector('.works-item');
      item?.setAttribute('data-tx', '998');
      item?.querySelector('a')?.setAttribute('href', '/artworks/998');
    });
    await session.page.waitForTimeout(800);
    expect(await markedIds(session.page)).toEqual(['998', ids[1]]);
    expect(askedIds(session).sort(byText)).toEqual(
      [...ids, '998'].sort(byText),
    );
    await session.close();
  });

  it('looks thumbnails added later up, as the list grows', async () => {
    const node = excerpt('touch-list', 'one page, no badge');
    const first = thumbnails(node, 600, 3);
    const more = thumbnails(node, 700, 3);
    const session = await run(touchList(first.html));
    await session.page.evaluate(html => {
      document
        .querySelector('.works-grid-list span')
        ?.insertAdjacentHTML('beforeend', html);
    }, more.html);
    await session.page.waitForTimeout(800);
    expect(await markedIds(session.page)).toEqual([...first.ids, ...more.ids]);
    expect(askedIds(session).sort(byText)).toEqual(
      [...first.ids, ...more.ids].sort(byText),
    );
    await session.close();
  });

  it('keeps the same cell when the picture replaces its placeholder', async () => {
    const lazy = excerpt(
      'touch-list-ranking',
      'not loaded yet: img.thumb holds a data: placeholder',
    );
    const session = await run(
      touchList(renderNode(withArtworkId(lazy, artworkIdOf(lazy), '900'))),
    );
    await session.page.evaluate(() => {
      const cell = document.querySelector('[data-pdsu-artwork]');
      cell?.setAttribute('data-test-cell', '');
      document
        .querySelector('img.thumb')
        ?.setAttribute(
          'src',
          'https://i.pximg.net/c/540x540_70/img-master/img/2000/01/01/00/00/01/900_p0_square1200.jpg',
        );
    });
    await session.page.waitForTimeout(800);
    const same = await session.page.$$eval('[data-pdsu-artwork]', cells =>
      cells.map(cell => cell.hasAttribute('data-test-cell')),
    );
    expect(same).toEqual([true]);
    expect(session.requests).toHaveLength(1);
    await session.close();
  });

  it('keeps one lookup when a placeholder turns into the picture', async () => {
    const lazy = excerpt(
      'next-grid',
      'not loaded yet: a figure in place of the img',
    );
    const session = await run(
      nextGrid(renderNode(withArtworkId(lazy, artworkIdOf(lazy), '800'))),
    );
    expect(await markedIds(session.page)).toEqual(['800']);
    await session.page.evaluate(() => {
      const figure = document.querySelector('[data-pdsu-artwork] figure');
      const img = document.createElement('img');
      img.src =
        'https://i.pximg.net/c/250x250_80_a2/img-master/img/2000/01/01/00/00/01/800_p0_square1200.jpg';
      img.style.cssText =
        'position:absolute;left:0;top:0;width:126px;height:126px';
      figure?.replaceWith(img);
    });
    await session.page.waitForTimeout(800);
    expect(await markedIds(session.page)).toEqual(['800']);
    expect(session.requests).toHaveLength(1);
    await session.close();
  });
});

describe('what is looked up when', () => {
  it('asks for thumbnails near the screen first, the rest as they come near', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      1000,
      60,
    );
    const session = await run(touchList(html));
    const near = await session.page.$$eval('[data-pdsu-artwork]', cells =>
      cells
        .filter(
          cell => cell.getBoundingClientRect().top < 2 * window.innerHeight,
        )
        .map(cell => cell.getAttribute('data-pdsu-artwork') ?? ''),
    );
    expect(near.length).toBeLessThan(ids.length);
    expect(askedIds(session).sort(byText)).toEqual([...near].sort(byText));
    // Scrolling down the list, half a screen at a time.
    for (let step = 0; step < 12; step += 1) {
      await session.page.evaluate(() => {
        window.scrollBy(0, window.innerHeight / 2);
      });
      await session.page.waitForTimeout(400);
    }
    expect(askedIds(session).sort(byText)).toEqual([...ids].sort(byText));
    // One request for each stretch that came into range, not one per scroll.
    expect(session.requests.length).toBeLessThan(12);
    await session.close();
  });

  it('marks each thumbnail with the state of its lookup', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      1100,
      3,
    );
    const posts = [pixivPost(1, Number(ids[0]), 0)];
    const session = await run(touchList(html), {posts});
    const states = await session.page.$$eval('[data-pdsu-artwork]', cells =>
      cells.map(cell => cell.getAttribute('data-pdsu-state')),
    );
    expect(states).toEqual(['done', 'done', 'done']);
    await session.close();
  });

  it('sends nothing from a tab that is not shown, and starts when shown (M4)', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      1200,
      3,
    );
    const site = {posts: []};
    const session = await openPixiv(browser, {
      body: touchList(html),
      path: '/bookmark_new_illust.php',
      responder: request => ({
        kind: 'reply',
        ...answerDanbooru(request.url, site),
      }),
    });
    await session.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
    });
    await runUserscript(session);
    await session.page.waitForTimeout(1500);
    expect(session.requests).toEqual([]);
    await session.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await session.page.waitForTimeout(800);
    expect(askedIds(session).sort(byText)).toEqual([...ids].sort(byText));
    await session.close();
  });
});
