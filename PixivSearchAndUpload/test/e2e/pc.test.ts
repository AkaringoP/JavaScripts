import type {Browser, Locator, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru, pixivPost, pixivSource} from './danbooru-stub';
import type {StubPost} from './danbooru-stub';
import {
  artworkIdOf,
  dateOf,
  excerpt,
  renderNode,
  thumbnails,
  withArtworkId,
} from './fixtures';
import {CHROME_PC, launch} from './harness';
import type {Session, StubReply} from './harness';
import {
  PC_LAYOUTS,
  PC_VIEWS,
  freshAccount,
  pcArtworkPage,
  pcList,
  postsOf,
  run,
  touchList,
} from './pages';

let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

/** Every desktop page built from the excerpts, with its path. */
const PAGES = [
  ...PC_LAYOUTS.map(layout => ({
    name: layout.name,
    body: layout.body,
    path: '/bookmark_new_illust.php',
  })),
  ...Object.entries(PC_VIEWS).map(([name, view]) => ({
    name: `desktop artwork page, ${name}`,
    ...pcArtworkPage(view, 990),
  })),
];

/** The store of a desktop whose user switched the desktop pages off. */
const SWITCHED_OFF = {...freshAccount(), desktopPages: false};

describe('the desktop pages built from the P0 capture', () => {
  it.each(PC_LAYOUTS)(
    'lay each picture out at its captured size: $name',
    async layout => {
      const session = await run(browser, layout.body, {
        profile: CHROME_PC,
        store: SWITCHED_OFF,
      });
      const boxes = await session.page.$$eval(
        'a[href*="/artworks/"] img, a[href*="/artworks/"] figure',
        pictures =>
          pictures.map(picture => {
            const box = picture.getBoundingClientRect();
            return box.width > 0 && box.height > 0;
          }),
      );
      expect(boxes.length).toBeGreaterThanOrEqual(layout.ids.length);
      expect(boxes.every(Boolean)).toBe(true);
      await session.close();
    },
  );

  it.each(Object.entries(PC_VIEWS))(
    'show the artwork page with its pictures linking to the originals: %s',
    async (name, view) => {
      const {body, path} = pcArtworkPage(view, 991);
      const session = await run(browser, body, {
        path,
        profile: CHROME_PC,
        store: SWITCHED_OFF,
      });
      const originals = await session.page.$$eval(
        'figure a[href*="/img-original/"] > img',
        images =>
          images.map(img => {
            const box = img.getBoundingClientRect();
            return (
              box.width > 300 &&
              (img.getAttribute('src') ?? '').includes('/991_p')
            );
          }),
      );
      expect(originals.every(Boolean)).toBe(true);
      expect(originals.length).toBe(
        {single: 1, multi: 1, expanded: 3, ugoira: 0}[name] ?? -1,
      );
      await session.close();
    },
  );
});

describe('the desktop pages, with the desktop pages switched off', () => {
  it.each(PAGES)('are left alone: $name', async page => {
    const session = await run(browser, page.body, {
      path: page.path,
      profile: CHROME_PC,
      store: SWITCHED_OFF,
      posts: postsOf(990, [0]),
    });
    const before = await session.page.evaluate(() => window.pdsuTest.mutations);
    await session.page.waitForTimeout(500);
    expect(
      await session.page.evaluate(() => ({
        marker: document.documentElement.dataset['pdsu'],
        own: document.querySelectorAll('[data-pdsu-own]').length,
        mutations: window.pdsuTest.mutations,
      })),
    ).toEqual({marker: undefined, own: 0, mutations: before});
    expect(session.requests).toEqual([]);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('are not left alone as installed: the desktop pages are on until switched off', async () => {
    const page = PAGES[0];
    expect(page).toBeDefined();
    const session = await run(browser, page?.body ?? '', {
      path: page?.path ?? '/',
      profile: CHROME_PC,
    });
    expect(
      await session.page.evaluate(
        () => document.documentElement.dataset['pdsu'],
      ),
    ).toBeDefined();
    await session.close();
  });
});

/** The store of a desktop whose user switched the desktop pages on. */
const SWITCHED_ON = {...freshAccount(), desktopPages: true};

/** Posts of pages of an artwork, in the version a desktop excerpt shows. */
function postsShown(
  id: string,
  pages: readonly number[],
  first: number,
  date: string,
): StubPost[] {
  return pages.map((page, i) =>
    pixivPost(first + i, Number(id), page, {
      source: pixivSource(Number(id), page, date),
    }),
  );
}

/** What each thumbnail shows under its picture, in page order. */
async function lines(session: Session): Promise<
  {
    id: string;
    text: string;
    state: string | null;
    label: string;
    below: boolean;
  }[]
> {
  return session.page.$$eval('[data-pdsu-artwork]', cells =>
    cells.map(cell => {
      // The line is in the cell, or follows it or a box around it.
      const own = cell.querySelector(':scope > .pdsu-line');
      let line: Element | null = own;
      for (
        let box: Element | null = cell;
        line === null && box !== null && box.tagName !== 'LI';
        box = box.parentElement
      ) {
        const next = box.nextElementSibling;
        line = next?.classList.contains('pdsu-line') === true ? next : null;
      }
      // Not scrollIntoView on the line: it would scroll a box that cuts
      // the line off until the line showed.
      window.scrollBy(0, cell.getBoundingClientRect().top - 200);
      const picture = cell.getBoundingClientRect();
      const box = line?.getBoundingClientRect();
      const hit =
        box === undefined
          ? null
          : document.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2,
            );
      return {
        id: cell.getAttribute('data-pdsu-artwork') ?? '',
        text: line?.textContent ?? '',
        state: line?.getAttribute('data-state') ?? null,
        label: line?.getAttribute('aria-label') ?? '',
        // Right under the picture, at least as wide, and seen: a box
        // around a picture cuts off what hangs out of it, as pixiv's
        // thumbnails do.
        below:
          box !== undefined &&
          hit === line &&
          box.top - picture.bottom >= -1 &&
          box.top - picture.bottom <= 8 &&
          box.height >= 15 &&
          box.width >= picture.width - 1,
      };
    }),
  );
}

describe('the desktop lists, with the desktop pages switched on', () => {
  it.each(PC_LAYOUTS)(
    'put a line of words under each picture, and no strip: $name',
    async layout => {
      // The version the layout's first picture shows.
      const date =
        /i\.pximg\.net\/[^"]*?\/img\/(\d{4}(?:\/\d{2}){5})\//.exec(
          layout.body,
        )?.[1] ?? null;
      expect(date).not.toBeNull();
      const [first, second] = layout.ids;
      const posts = [
        ...postsShown(first ?? '', [0, 1, 2, 3, 4, 5, 6, 7], 500, date ?? ''),
        ...postsShown(second ?? '', [0], 600, date ?? ''),
      ];
      const session = await run(browser, layout.body, {
        path: '/bookmark_new_illust.php',
        profile: CHROME_PC,
        store: SWITCHED_ON,
        posts,
      });
      const shown = await lines(session);
      expect(shown.map(line => line.id)).toEqual(layout.ids);
      expect(shown.every(line => line.below)).toBe(true);
      expect(shown.every(line => line.label !== '')).toBe(true);
      // The first artwork has a post for each of up to eight pages: found
      // in several posts. The others: no posts at all.
      expect(shown[0]?.state).toBe('found');
      expect(shown[0]?.text).toMatch(/^post #500$|^\(\d sources\)$/);
      expect(shown.slice(2).every(line => line.text === '(no sources)')).toBe(
        true,
      );
      expect(await session.page.locator('.pdsu-strip').count()).toBe(0);
      expect(session.errors).toEqual([]);
      await session.close();
    },
  );

  it('words a work of one page with its post, as Pixiv Image Searches and Stuff did', async () => {
    const layout = PC_LAYOUTS[0];
    const date = dateOf(excerpt('pc-list', 'following: one page, no badge'));
    const id = layout?.ids[0] ?? '';
    const session = await run(browser, layout?.body ?? '', {
      path: '/bookmark_new_illust.php',
      profile: CHROME_PC,
      store: SWITCHED_ON,
      posts: postsShown(id, [0], 700, date ?? ''),
    });
    expect((await lines(session))[0]).toMatchObject({
      text: 'post #700',
      state: 'found',
      label: 'On Danbooru',
    });
    await session.close();
  });

  it('read the page count of a ranking, which lies beside the picture', async () => {
    const layout = PC_LAYOUTS.find(found => found.name === 'desktop, ranking');
    const date = dateOf(excerpt('pc-ranking', 'rank 1: several pages'));
    const id = layout?.ids[0] ?? '';
    const session = await run(browser, layout?.body ?? '', {
      path: '/ranking.php',
      profile: CHROME_PC,
      store: SWITCHED_ON,
      posts: postsShown(id, [0], 800, date ?? ''),
    });
    // Rank 1 has two pages; one is posted.
    expect((await lines(session))[0]).toMatchObject({
      text: 'post #800 · 1/2',
      state: 'partial',
      label: '1 of 2 pages on Danbooru: 1',
    });
    await session.close();
  });

  it('put the line over the bottom edge of a picture whose link cuts off around it: a feed card of the home page', async () => {
    const item = excerpt('pc-home', 'feed card carousel item, not loaded yet');
    const html = renderNode(withArtworkId(item, artworkIdOf(item), '7100'));
    const session = await run(
      browser,
      `<div style="width:420px">${html}</div>`,
      {
        path: '/',
        profile: CHROME_PC,
        store: SWITCHED_ON,
        posts: postsShown('7100', [0], 900, '2000/01/01/00/00/01'),
      },
    );
    // The item is the first of the work's two pages.
    expect(await lines(session)).toMatchObject([
      {id: '7100', text: 'post #900', state: 'found'},
    ]);
    const seen = await session.page.evaluate(() => {
      const line = document.querySelector('.pdsu-line');
      const cell = line?.parentElement;
      if (line === null || cell === null || cell === undefined) {
        return null;
      }
      const box = line.getBoundingClientRect();
      const picture = cell.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return {
        hit: hit === line,
        inside:
          box.height >= 12 &&
          Math.abs(box.bottom - picture.bottom) <= 1 &&
          Math.abs(box.width - picture.width) <= 1,
      };
    });
    expect(seen).toEqual({hit: true, inside: true});
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it.each([
    ['side column: the works before and after', 2],
    ["the artist's works: the strip, cut to three items", 3],
    ['related works: the first two', 2],
  ])(
    'show the line under each thumbnail of an artwork page: %s',
    async (what, count) => {
      const session = await run(
        browser,
        renderNode(excerpt('pc-artwork-lists', what)),
        {path: '/artworks/100000005', profile: CHROME_PC, store: SWITCHED_ON},
      );
      const shown = await lines(session);
      expect(shown.length).toBe(count);
      expect(shown.map(line => line.text)).toEqual(
        shown.map(() => '(no sources)'),
      );
      // pixiv keeps each cell alone in a box of its size that cuts off.
      expect(shown.map(line => line.below)).toEqual(shown.map(() => true));
      // The artist's strip scrolls sideways only. Its items lie in a box
      // of a set height with 16px under them: a taller line would reach
      // past it, under the strip's scroll bar or into a scroll bar of its
      // own.
      expect(
        await session.page.$$eval(
          '.pdsu-line',
          found =>
            found.filter(line => {
              const nav = line.closest('nav');
              const box =
                nav !== null && getComputedStyle(nav).overflowY !== 'visible'
                  ? nav.firstElementChild?.getBoundingClientRect()
                  : undefined;
              return (
                box !== undefined &&
                line.getBoundingClientRect().bottom > box.bottom + 0.5
              );
            }).length,
        ),
      ).toBe(0);
      expect(session.errors).toEqual([]);
      await session.close();
    },
  );

  it('write "(no sources)" in plain red', async () => {
    const layout = PC_LAYOUTS[0];
    const session = await run(browser, layout?.body ?? '', {
      path: '/bookmark_new_illust.php',
      profile: CHROME_PC,
      store: SWITCHED_ON,
    });
    const colours = await session.page.$$eval(
      '.pdsu-line[data-state="missing"]',
      found => found.map(line => getComputedStyle(line).color),
    );
    expect(colours.length).toBeGreaterThan(0);
    expect(new Set(colours)).toEqual(new Set(['rgb(255, 0, 0)']));
    await session.close();
  });

  it("leave the tag's header picture on tag search alone", async () => {
    const header = excerpt(
      'pc-tags',
      "the tag's header: its picture, linking to an artwork",
    );
    const headerId = artworkIdOf(header);
    const layout = PC_LAYOUTS.find(
      found => found.name === 'desktop, tag search',
    );
    const session = await run(
      browser,
      renderNode(header) + (layout?.body ?? ''),
      {path: '/tags/s9/artworks', profile: CHROME_PC, store: SWITCHED_ON},
    );
    // The list under it is drawn as ever.
    expect((await lines(session)).map(line => line.id)).toEqual(layout?.ids);
    expect(
      await session.page.evaluate(id => {
        const link = document.querySelector(`a[href="/artworks/${id}"]`);
        const box = link?.closest('[data-ga4-label="header"]');
        return {
          marked: link?.closest('[data-pdsu-artwork]') !== null,
          ours: box?.querySelectorAll('[data-pdsu-own]').length ?? -1,
          after: box?.nextElementSibling?.className ?? '',
        };
      }, headerId),
    ).toEqual({marked: false, ours: 0, after: ''});
    // Nor is it looked up.
    expect(
      session.requests.some(request => request.url.includes(headerId)),
    ).toBe(false);
    await session.close();
  });

  it('say they are searching while the lookup runs', async () => {
    const layout = PC_LAYOUTS[0];
    const session = await run(browser, layout?.body ?? '', {
      path: '/bookmark_new_illust.php',
      profile: CHROME_PC,
      store: SWITCHED_ON,
      responder: async () => new Promise<StubReply>(() => undefined),
    });
    const shown = await lines(session);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every(line => line.text === 'Searching...')).toBe(true);
    await session.close();
  });

  it('get a line more than half a screen away only with its answer, or once it comes close', async () => {
    const layout = PC_LAYOUTS[0];
    // The list starts 1,500px down a screen of 911: within the screen
    // height at which it is looked up, and more than half a screen away.
    const body = `<div style="height:1500px"></div>${layout?.body ?? ''}`;
    const waiting = await run(browser, body, {
      path: '/bookmark_new_illust.php',
      profile: CHROME_PC,
      store: SWITCHED_ON,
      responder: async () => new Promise<StubReply>(() => undefined),
    });
    expect(waiting.requests).toHaveLength(1);
    /** The words of every line in the page. */
    const words = async (session: Session): Promise<(string | null)[]> =>
      session.page.$$eval('.pdsu-line', all =>
        all.map(line => line.textContent),
      );
    const count = layout?.ids.length ?? 0;
    expect(await words(waiting)).toEqual([]);
    expect(await waiting.page.locator('.pdsu-upload').count()).toBe(0);
    await waiting.page.evaluate(() => {
      window.scrollBy(0, 400);
    });
    await waiting.page.waitForTimeout(500);
    expect(await words(waiting)).toEqual(Array(count).fill('Searching...'));
    await waiting.close();
    // Answered: the lines are there without a scroll.
    const answered = await run(browser, body, {
      path: '/bookmark_new_illust.php',
      profile: CHROME_PC,
      store: SWITCHED_ON,
    });
    expect(await words(answered)).toEqual(Array(count).fill('(no sources)'));
    expect(answered.errors).toEqual([]);
    await answered.close();
  });

  it.each(PC_LAYOUTS)(
    'leave their lines and buttons under what pixiv lays over the page: $name',
    async layout => {
      const session = await run(browser, layout.body, {
        path: '/bookmark_new_illust.php',
        profile: CHROME_PC,
        store: SWITCHED_ON,
      });
      // A panel over the list, as weak as one can be: pixiv's own had its
      // z-index below the lines' 5 (the owner's picture, 2027-01-01).
      const above = await session.page.evaluate(() => {
        const cover = document.createElement('div');
        cover.style.cssText = 'position:fixed;inset:0;background:#fff';
        document.body.append(cover);
        return [...document.querySelectorAll('.pdsu-line, .pdsu-upload')].map(
          own => {
            const {left, top, width, height} = own.getBoundingClientRect();
            return (
              document.elementFromPoint(left + width / 2, top + height / 2) ===
              cover
            );
          },
        );
      });
      expect(above).toHaveLength(2 * layout.ids.length);
      expect(new Set(above)).toEqual(new Set([true]));
      await session.close();
    },
  );

  it('put the line between a picture and its title, moving the title down by its height at most', async () => {
    for (const layout of PC_LAYOUTS) {
      const tops = async (session: Session): Promise<[boolean, number][]> =>
        session.page.$$eval('a[href*="/artworks/"]', links =>
          links.map((link): [boolean, number] => {
            const picture = link.querySelector('img, figure');
            return [
              picture !== null,
              (picture ?? link).getBoundingClientRect().top,
            ];
          }),
        );
      const off = await run(browser, layout.body, {
        path: '/bookmark_new_illust.php',
        profile: CHROME_PC,
        store: SWITCHED_OFF,
      });
      const before = await tops(off);
      await off.close();
      const on = await run(browser, layout.body, {
        path: '/bookmark_new_illust.php',
        profile: CHROME_PC,
        store: SWITCHED_ON,
      });
      const after = await tops(on);
      expect(after.length).toBe(before.length);
      const moves = after.map(
        ([picture, top], i) => [picture, top - (before[i]?.[1] ?? 0)] as const,
      );
      // The title under a picture moves down by the line's 16px at most.
      // No picture moves here, where the boxes keep their captured
      // heights; on pixiv the rows below move down with the titles.
      expect(moves.filter(([picture]) => picture).map(([, by]) => by)).toEqual(
        moves.filter(([picture]) => picture).map(() => 0),
      );
      const titles = moves.filter(([picture]) => !picture).map(([, by]) => by);
      expect(titles.length).toBeGreaterThan(0);
      expect(titles.every(by => by > 0 && by <= 16)).toBe(true);
      await on.close();
    }
  });
});

/** The version the desktop artwork page excerpts show. */
const SHOWN_DATE = dateOf(PC_VIEWS.single) ?? '';

/** Danbooru's upload page for one picture of artwork `id`. */
function onePicture(id: number, picture: string): string {
  const url = new URL('uploads/new', 'https://danbooru.donmai.us/');
  url.searchParams.set('url', picture);
  url.searchParams.set('ref', `https://www.pixiv.net/artworks/${String(id)}`);
  return url.href;
}

/** Danbooru's upload page for the whole of artwork `id`. */
function wholeWork(id: number): string {
  const url = new URL('uploads/new', 'https://danbooru.donmai.us/');
  url.searchParams.set('url', `https://www.pixiv.net/artworks/${String(id)}`);
  return url.href;
}

/** Opens a desktop artwork page, switched on, with posts of some pages. */
async function artwork(
  view: keyof typeof PC_VIEWS,
  id: number,
  pages: readonly number[],
): Promise<Session> {
  const {body, path} = pcArtworkPage(PC_VIEWS[view], id);
  const date = dateOf(PC_VIEWS[view]) ?? SHOWN_DATE;
  return run(browser, body, {
    path,
    profile: CHROME_PC,
    store: SWITCHED_ON,
    posts: postsShown(String(id), pages, id * 10, date),
  });
}

/**
 * What each picture of the artwork page shows: the words under it, and
 * what its upload button uploads (read with a pointer down on it).
 */
async function shownPictures(
  page: Page,
): Promise<{text: string; state: string | null; upload: string | null}[]> {
  return page.$$eval('main figure a[href*="/img-original/"]', links =>
    links.map(link => {
      const holder = link.parentElement;
      const line =
        holder?.querySelector(':scope > .pdsu-line') ??
        link.querySelector('.pdsu-line');
      const button = link.querySelector<HTMLAnchorElement>('.pdsu-upload');
      button?.dispatchEvent(new PointerEvent('pointerdown'));
      return {
        text: line?.textContent ?? '',
        state: line?.getAttribute('data-state') ?? null,
        upload: button?.getAttribute('href') ?? null,
      };
    }),
  );
}

/** The segments of the summary, above the row of reactions. */
async function summary(page: Page): Promise<string[] | null> {
  return page.evaluate(() => {
    const bar = document.querySelector('.pdsu-summary');
    if (bar === null) {
      return null;
    }
    // Between the picture and the row of reactions.
    const row = document.querySelector('.gtm-main-bookmark');
    const figure = document.querySelector('main figure');
    // In the order of the page: the picture, the summary, the row.
    const order = [...document.querySelectorAll('*')];
    const placed =
      row !== null &&
      figure !== null &&
      order.indexOf(figure) < order.indexOf(bar) &&
      order.indexOf(bar) < order.indexOf(row);
    return placed
      ? [...bar.children].map(seg => seg.getAttribute('data-state') ?? '')
      : ['misplaced'];
  });
}

describe('a desktop artwork page, with the desktop pages switched on', () => {
  it('words a work of one page under its picture, and uploads that picture', async () => {
    const session = await artwork('single', 1001, [0]);
    const [shown, ...rest] = await shownPictures(session.page);
    expect(rest).toEqual([]);
    expect(shown?.text).toBe('post #10010');
    const original = await session.page
      .locator('main figure a[href*="/img-original/"]')
      .getAttribute('href');
    expect(shown?.upload).toBe(onePicture(1001, original ?? ''));
    expect(await summary(session.page)).toEqual(['found']);
    expect(await session.page.locator('.pdsu-strip').count()).toBe(0);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('reads a segment of the summary out while the pointer rests on it, with a hand to click', async () => {
    // With the pages shown: before, pixiv's "show all" lies over the summary.
    const session = await artwork('expanded', 1003, [0, 2]);
    const shown = async (): Promise<string | null> =>
      session.page.evaluate(
        () =>
          document.querySelector('.pdsu-tip[data-shown]')?.textContent ?? null,
      );
    const segment = session.page
      .locator('.pdsu-summary > .pdsu-bar-seg')
      .nth(1);
    expect(
      await segment.evaluate(element => getComputedStyle(element).cursor),
    ).toBe('pointer');
    // Only once the pointer rests there, and for as long as it does.
    await segment.hover();
    await session.page.waitForTimeout(250);
    expect(await shown()).toBeNull();
    await session.page.waitForTimeout(450);
    expect(await shown()).toBe('Page 2 is not on Danbooru (other pages are)');
    await session.page.waitForTimeout(2_800);
    expect(await shown()).not.toBeNull();
    // It goes when the pointer leaves.
    await session.page.mouse.move(5, 5);
    await session.page.waitForTimeout(100);
    expect(await shown()).toBeNull();
    await session.close();
  });

  it('leaves the one picture shown without a line, and uploads the whole work, before its pages are shown', async () => {
    const session = await artwork('multi', 1002, [0, 3]);
    // pixiv lays its "show all" button over what lies above the row of
    // reactions, a line there included; the summary says it page by page.
    expect(await shownPictures(session.page)).toEqual([
      {text: '', state: null, upload: wholeWork(1002)},
    ]);
    expect(await session.page.locator('main .pdsu-line').count()).toBe(0);
    expect(await summary(session.page)).toEqual([
      'found',
      'missing',
      'missing',
      'found',
      'missing',
      'missing',
      'missing',
      'missing',
    ]);
    await session.close();
  });

  it('words each page under its picture once the pages are shown, and uploads each page', async () => {
    const session = await artwork('expanded', 1003, [0, 2]);
    const shown = await shownPictures(session.page);
    expect(shown.map(picture => picture.text)).toEqual([
      'post #10030',
      '(no sources)',
      'post #10031',
    ]);
    const originals = await session.page.$$eval(
      'main figure a[href*="/img-original/"]',
      links => links.map(link => link.getAttribute('href') ?? ''),
    );
    expect(shown.map(picture => picture.upload)).toEqual(
      originals.map(original => onePicture(1003, original)),
    );
    expect(await summary(session.page)).toHaveLength(8);
    await session.close();
  });

  it("puts each page's button in its picture's corner, where it is narrower than its box, and keeps it there", async () => {
    // The captured pages: the second and third are narrower than their box,
    // in its middle (x 455 in a box from 341); the capture has no CSS to
    // centre them.
    const {body, path} = pcArtworkPage(PC_VIEWS.expanded, 1003);
    const session = await run(
      browser,
      `<style>main figure a { justify-content: center; }</style>${body}`,
      {
        path,
        profile: CHROME_PC,
        store: SWITCHED_ON,
        posts: postsShown(
          '1003',
          [0, 2],
          10030,
          dateOf(PC_VIEWS.expanded) ?? SHOWN_DATE,
        ),
      },
    );
    /** Each button's corner against its picture's, in whole pixels. */
    const corners = async (): Promise<number[][]> =>
      session.page.$$eval('main figure a[href*="/img-original/"]', links =>
        links.map(link => {
          const picture = link.querySelector('img')?.getBoundingClientRect();
          const button = link
            .querySelector('.pdsu-upload')
            ?.getBoundingClientRect();
          return [
            Math.round((button?.left ?? 0) - (picture?.left ?? 0)) + 0,
            Math.round((button?.top ?? 0) - (picture?.top ?? 0)) + 0,
          ];
        }),
      );
    const offsets = await session.page.$$eval(
      'main figure a[href*="/img-original/"]',
      links =>
        links.map(link =>
          Math.round(
            (link.querySelector('img')?.getBoundingClientRect().left ?? 0) -
              link.getBoundingClientRect().left,
          ),
        ),
    );
    expect(offsets.map(offset => offset > 50)).toEqual([false, true, true]);
    expect(await corners()).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    // pixiv sizes its pictures to the window: one drawn narrower.
    await session.page.evaluate(() => {
      const img = document.querySelectorAll<HTMLElement>(
        'main figure a[href*="/img-original/"] img',
      )[1];
      if (img !== undefined) {
        img.style.width = '400px';
      }
    });
    await session.page.waitForTimeout(200);
    expect(await corners()).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    await session.close();
  });

  it("lets pixiv's row of reactions pass over the lines of the pages as the page scrolls", async () => {
    const {body, path} = pcArtworkPage(PC_VIEWS.expanded, 9800);
    const session = await run(browser, body, {
      path,
      profile: CHROME_PC,
      store: SWITCHED_ON,
    });
    // The row sticks to the bottom of the window, over the pictures. The
    // excerpt has no scroll to do that with: the row is put over the line.
    const over = await session.page.evaluate(() => {
      const row = document
        .querySelector('main .gtm-main-bookmark')
        ?.closest<HTMLElement>('[style*="sticky"]');
      const line = document.querySelector('.pdsu-line');
      if (row === null || row === undefined || line === null) {
        return null;
      }
      const middle = (element: Element): number => {
        const {top, height} = element.getBoundingClientRect();
        return top + height / 2;
      };
      row.style.marginTop = `${String(middle(line) - middle(row))}px`;
      line.scrollIntoView({block: 'center'});
      const at = line.getBoundingClientRect();
      const top = document.elementFromPoint(
        at.left + at.width / 2,
        at.top + at.height / 2,
      );
      return {
        apart: Math.round(Math.abs(middle(line) - middle(row))),
        covered: row.contains(top),
      };
    });
    expect(over).toEqual({apart: 0, covered: true});
    await session.close();
  });

  it("lays each page's line under its picture, as wide as it, and keeps it so", async () => {
    const {body, path} = pcArtworkPage(PC_VIEWS.expanded, 1003);
    const session = await run(
      browser,
      `<style>main figure a { justify-content: center; }</style>${body}`,
      {
        path,
        profile: CHROME_PC,
        store: SWITCHED_ON,
        posts: postsShown(
          '1003',
          [0, 2],
          10030,
          dateOf(PC_VIEWS.expanded) ?? SHOWN_DATE,
        ),
      },
    );
    /** Each line's left edge and width against its picture's, in pixels. */
    const spans = async (): Promise<number[][]> =>
      session.page.$$eval('main figure a[href*="/img-original/"]', links =>
        links.map(link => {
          const picture = link.querySelector('img')?.getBoundingClientRect();
          const line =
            link.nextElementSibling?.matches('.pdsu-line') === true
              ? link.nextElementSibling.getBoundingClientRect()
              : undefined;
          return [
            Math.round((line?.left ?? -1) - (picture?.left ?? 0)) + 0,
            Math.round((line?.width ?? -1) - (picture?.width ?? 0)) + 0,
          ];
        }),
      );
    await session.page.waitForTimeout(200);
    expect(await spans()).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    // pixiv sizes its pictures to the window: one drawn narrower.
    await session.page.evaluate(() => {
      const img = document.querySelectorAll<HTMLElement>(
        'main figure a[href*="/img-original/"] img',
      )[1];
      if (img !== undefined) {
        img.style.width = '400px';
      }
    });
    await session.page.waitForTimeout(200);
    expect(await spans()).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    await session.close();
  });

  it("shows a page's tip under the middle of its line, where the words are", async () => {
    const session = await artwork('expanded', 1003, [0, 2]);
    const line = session.page.locator('main .pdsu-line').nth(1);
    // Scrolled to first: a scroll takes a tip away.
    await line.scrollIntoViewIfNeeded();
    await session.page.waitForTimeout(200);
    await line.hover();
    await session.page.waitForTimeout(700);
    const centres = await session.page.evaluate(() => {
      const tip = document
        .querySelector('.pdsu-hover[data-shown]')
        ?.getBoundingClientRect();
      const under = document
        .querySelectorAll('main .pdsu-line')[1]
        ?.getBoundingClientRect();
      return tip === undefined || under === undefined
        ? null
        : [
            Math.round(tip.left + tip.width / 2),
            Math.round(under.left + under.width / 2),
          ];
    });
    expect(centres?.[0]).toBeCloseTo(centres?.[1] ?? -1, -1);
    await session.close();
  });

  it('counts the post whose source names no page under each page', async () => {
    const {body, path} = pcArtworkPage(PC_VIEWS.expanded, 1005);
    const session = await run(browser, body, {
      path,
      profile: CHROME_PC,
      store: SWITCHED_ON,
      posts: [
        pixivPost(10050, 1005, 0, {
          source: 'https://www.pixiv.net/artworks/1005',
        }),
      ],
    });
    const shown = await shownPictures(session.page);
    expect(shown.map(picture => [picture.text, picture.state])).toEqual([
      ['post #10050 · some pages', 'partial'],
      ['post #10050 · some pages', 'partial'],
      ['post #10050 · some pages', 'partial'],
    ]);
    await session.close();
  });

  it('uploads a ugoira as a whole work, from a button on its canvas', async () => {
    const session = await artwork('ugoira', 1004, []);
    const upload = await session.page.evaluate(() => {
      const button = document.querySelector<HTMLAnchorElement>(
        'main figure .pdsu-upload',
      );
      button?.dispatchEvent(new PointerEvent('pointerdown'));
      return button?.getAttribute('href') ?? null;
    });
    expect(upload).toBe(wholeWork(1004));
    expect(await summary(session.page)).toEqual(['missing']);
    await session.close();
  });
});

describe('the desktop viewer, with the desktop pages switched on', () => {
  it('gives each page an upload button that shows its state on its ring', async () => {
    const id = 1005;
    const page = pcArtworkPage(PC_VIEWS.expanded, id);
    const viewer = renderNode(
      withArtworkId(
        excerpt('pc-viewer', 'the viewer'),
        // The viewer was recorded on another artwork than the page's.
        /\/(\d+)_p\d+\./.exec(
          JSON.stringify(excerpt('pc-viewer', 'the viewer')),
        )?.[1] ?? '',
        String(id),
      ),
    );
    const date = dateOf(excerpt('pc-viewer', 'the viewer')) ?? SHOWN_DATE;
    // The viewer covers the screen (the recording keeps no styles; the
    // user's screen showed it so).
    const overlay = `<div style="position:fixed;inset:0;overflow:auto;z-index:10">${viewer}</div>`;
    const session = await run(browser, page.body + overlay, {
      path: `${page.path}#1`,
      profile: CHROME_PC,
      store: SWITCHED_ON,
      posts: postsShown(String(id), [1], 900, date),
    });
    const shown = await session.page.$$eval('a[data-page]', links =>
      links.map(link => {
        const button = link.querySelector<HTMLAnchorElement>('.pdsu-upload');
        button?.dispatchEvent(new PointerEvent('pointerdown'));
        return {
          page: link.getAttribute('data-page'),
          state: button?.getAttribute('data-state') ?? null,
          upload: button?.getAttribute('href') ?? null,
          original: link.getAttribute('href') ?? '',
        };
      }),
    );
    expect(shown.length).toBeGreaterThanOrEqual(3);
    expect(shown.map(link => link.state)).toEqual(
      shown.map(link => (link.page === '2' ? 'found' : 'missing')),
    );
    expect(shown.map(link => link.upload)).toEqual(
      shown.map(link => onePicture(id, link.original)),
    );
    await session.close();
  });
});

describe('the line of a desktop thumbnail, with the desktop pages switched on', () => {
  /** A following feed whose first artwork has `posts` on Danbooru. */
  async function feed(
    pages: readonly number[],
    responder?: (url: string) => StubReply | null,
  ): Promise<{session: Session; id: string}> {
    const layout = PC_LAYOUTS[0];
    const date = dateOf(excerpt('pc-list', 'following: one page, no badge'));
    const id = layout?.ids[0] ?? '';
    const posts = postsShown(id, pages, 3000, date ?? '').map(post => ({
      ...post,
      rating: 's',
      score: 42,
    }));
    const site = {posts};
    const session = await run(browser, layout?.body ?? '', {
      path: '/bookmark_new_illust.php',
      profile: CHROME_PC,
      store: SWITCHED_ON,
      ...(responder === undefined
        ? {posts}
        : {
            responder: request =>
              responder(request.url) ?? {
                kind: 'reply',
                ...answerDanbooru(request.url, site),
              },
          }),
    });
    return {session, id};
  }

  /** The first line in the page. */
  function firstLine(session: Session): Locator {
    return session.page.locator('.pdsu-line').first();
  }

  it('opens the post with a click, and nothing else', async () => {
    const {session} = await feed([0]);
    await session.page.evaluate(() => {
      document.body.addEventListener('click', () => {
        document.body.dataset['reached'] = 'yes';
      });
    });
    const before = session.page.url();
    await firstLine(session).click();
    expect(
      await session.page.evaluate(() => [...window.pdsuTest.opened]),
    ).toEqual(['https://danbooru.donmai.us/posts/3000']);
    expect(session.page.url()).toBe(before);
    expect(
      await session.page.evaluate(() => document.body.dataset['reached']),
    ).toBeUndefined();
    await session.close();
  });

  it("acts on the user's own click only", async () => {
    const {session} = await feed([0]);
    await session.page.evaluate(() => {
      const line = document.querySelector<HTMLElement>('.pdsu-line');
      line?.click();
      line?.dispatchEvent(
        new MouseEvent('auxclick', {
          bubbles: true,
          cancelable: true,
          button: 1,
        }),
      );
    });
    expect(
      await session.page.evaluate(() => [...window.pdsuTest.opened]),
    ).toEqual([]);
    await session.close();
  });

  it('opens a search of the posts when there are several', async () => {
    const {session, id} = await feed([0, 1]);
    await firstLine(session).click();
    const url = new URL('posts', 'https://danbooru.donmai.us/');
    url.searchParams.set('tags', `pixiv:${id} status:any`);
    expect(
      await session.page.evaluate(() => [...window.pdsuTest.opened]),
    ).toEqual([url.href]);
    await session.close();
  });

  it('acts for the artwork its thumbnail shows now, when pixiv reuses the thumbnail for another with the same words', async () => {
    const node = excerpt('pc-list', 'following: one page, no badge');
    const date = dateOf(node) ?? '';
    const both = thumbnails(node, 7001, 2);
    const session = await run(browser, pcList(both.html), {
      path: '/bookmark_new_illust.php',
      profile: CHROME_PC,
      store: SWITCHED_ON,
      posts: [
        ...postsShown('7001', [0, 1], 100, date),
        ...postsShown('7002', [0, 1], 200, date),
      ],
    });
    expect((await lines(session)).map(line => line.text)).toEqual([
      '(2 sources)',
      '(2 sources)',
    ]);
    // The first thumbnail's elements now show the second artwork.
    await session.page.evaluate(() => {
      const first = document.querySelector('[data-pdsu-artwork="7001"]');
      const item = first?.closest('li') ?? first?.parentElement;
      for (const element of item?.querySelectorAll('*') ?? []) {
        for (const {name, value} of Array.from(element.attributes)) {
          if (!name.startsWith('data-pdsu') && value.includes('7001')) {
            element.setAttribute(name, value.replaceAll('7001', '7002'));
          }
        }
      }
    });
    await session.page.waitForTimeout(800);
    expect((await lines(session)).map(line => line.id)).toEqual([
      '7002',
      '7002',
    ]);
    await firstLine(session).click();
    const url = new URL('posts', 'https://danbooru.donmai.us/');
    url.searchParams.set('tags', 'pixiv:7002 status:any');
    expect(
      await session.page.evaluate(() => [...window.pdsuTest.opened]),
    ).toEqual([url.href]);
    await session.close();
  });

  it('opens nothing for a work not on Danbooru', async () => {
    const {session} = await feed([]);
    await firstLine(session).click();
    expect(
      await session.page.evaluate(() => [...window.pdsuTest.opened]),
    ).toEqual([]);
    await session.close();
  });

  it('looks a failed work up again with a click', async () => {
    let failing = true;
    const {session} = await feed([0], url =>
      failing && url.includes('/posts.json') ? {kind: 'error'} : null,
    );
    await session.page.waitForTimeout(2500);
    expect(await firstLine(session).getAttribute('data-state')).toBe('failed');
    failing = false;
    await firstLine(session).click();
    await session.page.waitForTimeout(800);
    expect(await firstLine(session).textContent()).toBe('post #3000');
    await session.close();
  });

  it('asks Danbooru for the rating and the score', async () => {
    const {session} = await feed([0]);
    const only = new URL(session.requests[0]?.url ?? 'x:/').searchParams.get(
      'only',
    );
    expect(only?.split(',')).toEqual(
      expect.arrayContaining(['rating', 'score']),
    );
    await session.close();
  });

  it('shows a tip on hover: the state, the posts, and IQDB and SauceNAO for the picture', async () => {
    const {session} = await feed([0]);
    await firstLine(session).hover();
    await session.page.waitForTimeout(700);
    const tip = await session.page.evaluate(() => {
      const element = document.querySelector('.pdsu-hover[data-shown]');
      return element === null
        ? null
        : {
            text: [...element.querySelectorAll('.pdsu-hover-line')].map(
              line => line.textContent,
            ),
            links: [...element.querySelectorAll('a')].map(link => ({
              text: link.textContent,
              href: link.getAttribute('href'),
              target: link.getAttribute('target'),
              rel: link.getAttribute('rel'),
            })),
          };
    });
    const thumb = await session.page
      .locator('[data-pdsu-artwork] img')
      .first()
      .getAttribute('src');
    const searched = (thumb ?? '')
      .replace(/\/c\/[^/]+\/(?:custom-thumb|img-master)\//, '/img-master/')
      .replace(/_(?:square|custom)1200\./, '_master1200.');
    expect(tip).toEqual({
      text: ['On Danbooru', 'post #3000 · page 1 · Sensitive · score 42'],
      links: [
        {
          text: 'post #3000',
          href: 'https://danbooru.donmai.us/posts/3000',
          target: '_blank',
          rel: 'noopener noreferrer',
        },
        {
          text: 'IQDB',
          href: `https://danbooru.donmai.us/iqdb_queries?url=${encodeURIComponent(searched)}`,
          target: '_blank',
          rel: 'noopener noreferrer',
        },
        {
          text: 'SauceNAO',
          href: `https://saucenao.com/search.php?db=999&url=${encodeURIComponent(searched)}`,
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      ],
    });
    // It stays while the pointer goes onto it, to reach its links.
    await session.page.locator('.pdsu-hover a').first().hover();
    await session.page.waitForTimeout(400);
    expect(await session.page.locator('.pdsu-hover[data-shown]').count()).toBe(
      1,
    );
    // And goes when the pointer leaves it.
    await session.page.mouse.move(5, 5);
    await session.page.waitForTimeout(400);
    expect(await session.page.locator('.pdsu-hover[data-shown]').count()).toBe(
      0,
    );
    await session.close();
  });

  it('shows its tip only after the pointer rests on a line', async () => {
    const {session} = await feed([0, 1]);
    const shown = async (): Promise<number> =>
      session.page.locator('.pdsu-hover[data-shown]').count();
    // A pointer passing over a line shows nothing.
    await firstLine(session).hover();
    await session.page.waitForTimeout(250);
    expect(await shown()).toBe(0);
    await session.page.mouse.move(5, 5);
    await session.page.waitForTimeout(700);
    expect(await shown()).toBe(0);
    // One that rests there does.
    await firstLine(session).hover();
    await session.page.waitForTimeout(700);
    expect(await shown()).toBe(1);
    // Coming back from the tip to its line keeps it, with no wait.
    await session.page.locator('.pdsu-hover a').first().hover();
    await firstLine(session).hover();
    await session.page.waitForTimeout(350);
    expect(await shown()).toBe(1);
    await session.close();
  });

  it('opens a post of the tip when its "post #" is clicked', async () => {
    const {session} = await feed([0, 1]);
    await firstLine(session).hover();
    await session.page.waitForTimeout(700);
    const link = session.page.locator('.pdsu-hover a', {hasText: 'post #3001'});
    const [tab] = await Promise.all([
      session.page.context().waitForEvent('page'),
      link.click(),
    ]);
    expect(tab.url()).toBe('https://danbooru.donmai.us/posts/3001');
    await session.close();
  });

  it('takes its tip away when the page scrolls under it', async () => {
    const {session} = await feed([0]);
    // Room to scroll: the feed built from the excerpt fills one screen.
    await session.page.evaluate(() => {
      const room = document.createElement('div');
      room.style.height = '2000px';
      document.body.append(room);
    });
    await firstLine(session).hover();
    await session.page.waitForTimeout(700);
    expect(await session.page.locator('.pdsu-hover[data-shown]').count()).toBe(
      1,
    );
    await session.page.mouse.wheel(0, 150);
    await session.page.waitForTimeout(150);
    expect(await session.page.evaluate(() => window.scrollY)).toBeGreaterThan(
      0,
    );
    await session.page.waitForTimeout(150);
    expect(await session.page.locator('.pdsu-hover[data-shown]').count()).toBe(
      0,
    );
    await session.close();
  });

  it('writes its words on plain black, which every colour stands out from by 4.5:1', async () => {
    const {session} = await feed([0]);
    expect(
      await firstLine(session).evaluate(
        element => getComputedStyle(element).backgroundColor,
      ),
    ).toBe('rgb(0, 0, 0)');
    await session.close();
  });

  it('takes its tip away when pixiv takes the thumbnail away under the pointer', async () => {
    const {session} = await feed([0]);
    await firstLine(session).hover();
    await session.page.waitForTimeout(700);
    expect(await session.page.locator('.pdsu-hover[data-shown]').count()).toBe(
      1,
    );
    // The list is drawn again: the pointer has not moved.
    await session.page.evaluate(() => {
      document.querySelector('.pdsu-line')?.closest('ul')?.remove();
    });
    await session.page.waitForTimeout(600);
    expect(await session.page.locator('.pdsu-hover[data-shown]').count()).toBe(
      0,
    );
    await session.close();
  });
});

describe('the upload buttons on a desktop, with the desktop pages switched on', () => {
  /** A following feed, and the address its first button uploads. */
  async function feedWithButton(): Promise<{
    session: Session;
    upload: string;
    id: string;
  }> {
    const layout = PC_LAYOUTS[0];
    const id = layout?.ids[0] ?? '';
    const session = await run(browser, layout?.body ?? '', {
      path: '/bookmark_new_illust.php',
      profile: CHROME_PC,
      store: SWITCHED_ON,
    });
    const upload = new URL('uploads/new', 'https://danbooru.donmai.us/');
    upload.searchParams.set('url', `https://www.pixiv.net/artworks/${id}`);
    return {session, upload: upload.href, id};
  }

  /** What was opened, and whether in front. */
  async function opened(page: Page): Promise<[string, boolean][]> {
    return page.evaluate(() =>
      window.pdsuTest.opened.map((url, i): [string, boolean] => [
        url,
        window.pdsuTest.openedInFront[i] ?? false,
      ]),
    );
  }

  it('are 32px for a mouse, show a hand, grow and darken under it, and give way while pressed', async () => {
    const {session} = await feedWithButton();
    const button = session.page.locator('.pdsu-upload').first();
    const box = await button.boundingBox();
    expect([box?.width, box?.height]).toEqual([32, 32]);
    // The disc inside the button is what darkens.
    const disc = button.locator('svg');
    // Off every button first: the first one sits in the page's top-left
    // corner, where the mouse may start (it does on the CI's runner), so
    // it starts there here too.
    await button.hover();
    await session.page.waitForTimeout(300);
    const away = await session.page.evaluate(() => [
      window.innerWidth - 5,
      window.innerHeight - 5,
    ]);
    await session.page.mouse.move(away[0] ?? 0, away[1] ?? 0);
    expect(
      await session.page.evaluate(
        ([x, y]) =>
          document.elementFromPoint(x ?? 0, y ?? 0)?.closest('.pdsu-upload') ??
          null,
        away,
      ),
    ).toBeNull();
    // The disc goes back to its size over a short time.
    await session.page.waitForTimeout(300);
    const before = await disc.evaluate(
      element => getComputedStyle(element).backgroundColor,
    );
    const still = await disc.boundingBox();
    await button.hover();
    const under = await disc.evaluate(
      element => getComputedStyle(element).backgroundColor,
    );
    expect(under).not.toBe(before);
    expect(
      await button.evaluate(element => getComputedStyle(element).cursor),
    ).toBe('pointer');
    // The disc grows over a short time.
    await session.page.waitForTimeout(300);
    const grown = await disc.boundingBox();
    expect(grown?.width ?? 0).toBeGreaterThan((still?.width ?? 0) + 2);
    await session.page.mouse.down();
    await session.page.waitForTimeout(300);
    const pressed = await disc.boundingBox();
    expect(pressed?.width ?? 0).toBeLessThan((grown?.width ?? 0) - 2);
    await session.close();
  });

  it('open the upload in front with a click, and behind with a middle click or Ctrl', async () => {
    const {session, upload} = await feedWithButton();
    const before = session.page.url();
    const button = session.page.locator('.pdsu-upload').first();
    await button.click();
    await session.page.waitForTimeout(1600);
    await button.click({button: 'middle'});
    await session.page.waitForTimeout(1600);
    await button.click({modifiers: ['Control']});
    expect(await opened(session.page)).toEqual([
      [upload, true],
      [upload, false],
      [upload, false],
    ]);
    expect(session.page.url()).toBe(before);
    expect(session.page.context().pages()).toHaveLength(1);
    await session.close();
  });

  it('watch the work when the browser menu opens the link', async () => {
    const {session, upload, id} = await feedWithButton();
    const button = session.page.locator('.pdsu-upload').first();
    await button.click({button: 'right'});
    expect(await button.getAttribute('href')).toBe(upload);
    const watched = await session.page.evaluate(() => {
      const raw = window.pdsuTest.store['watch'];
      return typeof raw === 'string' ? raw : '';
    });
    expect(watched).toContain(`"${id}"`);
    await session.close();
  });

  it('take the keyboard: Tab reaches them, Enter uploads', async () => {
    const {session, upload} = await feedWithButton();
    const button = session.page.locator('.pdsu-upload').first();
    expect(await button.getAttribute('tabindex')).toBe('0');
    await button.focus();
    await session.page.keyboard.press('Enter');
    expect(await opened(session.page)).toEqual([[upload, true]]);
    const ring = await button.evaluate(
      element => getComputedStyle(element).outlineStyle,
    );
    expect(ring).not.toBe('none');
    await session.close();
  });

  it('upload once for an Enter held down, or pressed twice in a row', async () => {
    const {session, upload} = await feedWithButton();
    await session.page.locator('.pdsu-upload').first().focus();
    // A key held down repeats.
    await session.page.keyboard.down('Enter');
    await session.page.keyboard.down('Enter');
    await session.page.keyboard.down('Enter');
    await session.page.keyboard.up('Enter');
    await session.page.keyboard.press('Enter');
    expect(await opened(session.page)).toEqual([[upload, true]]);
    await session.close();
  });
});

describe('a return to a desktop window that stayed shown, with the desktop pages switched on', () => {
  /** A feed whose first work gets posted after its upload is opened. */
  async function uploaded(
    profile: typeof CHROME_PC,
  ): Promise<{session: Session; post: () => void}> {
    const layout = PC_LAYOUTS[0];
    const id = layout?.ids[0] ?? '';
    const date = dateOf(excerpt('pc-list', 'following: one page, no badge'));
    const site: {posts: StubPost[]} = {posts: []};
    const session = await run(browser, layout?.body ?? '', {
      path: '/bookmark_new_illust.php',
      profile,
      store: SWITCHED_ON,
      responder: request => ({
        kind: 'reply',
        ...answerDanbooru(request.url, site),
      }),
    });
    await session.page.locator('.pdsu-upload').first().click();
    return {
      session,
      post: () => {
        site.posts.push(...postsShown(id, [0], 5000, date ?? ''));
      },
    };
  }

  /** The lookups sent so far. */
  function lookups(session: Session): number {
    return session.requests.filter(request =>
      request.url.includes('/posts.json'),
    ).length;
  }

  it('looks the upload up again when the window gets the focus back', async () => {
    const {session, post} = await uploaded(CHROME_PC);
    const before = lookups(session);
    post();
    await session.page.evaluate(() => {
      window.dispatchEvent(new FocusEvent('focus'));
    });
    await session.page.waitForTimeout(800);
    expect(lookups(session)).toBe(before + 1);
    expect(await session.page.locator('.pdsu-line').first().textContent()).toBe(
      'post #5000',
    );
    await session.close();
  });

  it('looks the upload up again when the mouse comes back over the page', async () => {
    const {session, post} = await uploaded(CHROME_PC);
    const before = lookups(session);
    post();
    await session.page.evaluate(() => {
      document.documentElement.dispatchEvent(
        new PointerEvent('pointerenter', {pointerType: 'mouse'}),
      );
    });
    await session.page.waitForTimeout(800);
    expect(lookups(session)).toBe(before + 1);
    await session.close();
  });

  it('asks once for a focus and the mouse coming back together', async () => {
    const {session, post} = await uploaded(CHROME_PC);
    const before = lookups(session);
    post();
    await session.page.evaluate(() => {
      window.dispatchEvent(new FocusEvent('focus'));
      document.documentElement.dispatchEvent(
        new PointerEvent('pointerenter', {pointerType: 'mouse'}),
      );
      window.dispatchEvent(new FocusEvent('focus'));
    });
    await session.page.waitForTimeout(800);
    expect(lookups(session)).toBe(before + 1);
    await session.close();
  });
});

describe('a return to a phone tab that stayed shown', () => {
  it('is not one: a focus asks nothing', async () => {
    const layout = PC_LAYOUTS[0];
    const site: {posts: StubPost[]} = {posts: []};
    const session = await run(
      browser,
      touchList(
        thumbnails(excerpt('touch-list', 'one page, no badge'), 7100, 1).html,
      ),
      {
        responder: request => ({
          kind: 'reply',
          ...answerDanbooru(request.url, site),
        }),
      },
    );
    expect(layout).toBeDefined();
    await session.page.locator('.pdsu-upload').first().tap();
    const before = session.requests.length;
    await session.page.evaluate(() => {
      window.dispatchEvent(new FocusEvent('focus'));
    });
    await session.page.waitForTimeout(800);
    expect(session.requests.length).toBe(before);
    await session.close();
  });
});

describe('the legend and the messages on a desktop, with the desktop pages switched on', () => {
  /** A desktop list, switched on, with a store. */
  async function desktopList(
    store: Readonly<Record<string, unknown>> = SWITCHED_ON,
  ): Promise<Session> {
    return run(browser, PC_LAYOUTS[0]?.body ?? '', {
      path: '/bookmark_new_illust.php',
      profile: CHROME_PC,
      store,
    });
  }

  it('shows the lines in the legend, with what a click and a hover do', async () => {
    const session = await desktopList();
    await session.page.evaluate(() => {
      window.pdsuTest.choose('Legend');
    });
    const legend = await session.page.evaluate(() => {
      const panel = document.querySelector('.pdsu-legend');
      return {
        samples: [...(panel?.querySelectorAll('.pdsu-line') ?? [])].map(
          sample => [sample.getAttribute('data-state'), sample.textContent],
        ),
        bars: panel?.querySelectorAll('.pdsu-strip').length ?? -1,
        text: panel?.textContent ?? '',
      };
    });
    expect(legend.samples).toEqual([
      ['found', 'post #123'],
      ['partial', 'post #123 · 1/3'],
      ['revised', 'post #123 · older'],
      ['missing', '(no sources)'],
      ['failed', '(error)'],
      ['checking', 'Searching...'],
    ]);
    expect(legend.bars).toBe(0);
    expect(legend.text).toContain('Click a line');
    expect(legend.text).toContain('IQDB');
    expect(legend.text).toContain('Click to close');
    expect(legend.text).not.toContain('Tap');
    // Escape closes it, as a click does.
    await session.page.keyboard.press('Escape');
    expect(await session.page.locator('.pdsu-legend').count()).toBe(0);
    await session.close();
  });

  it("words a toast for a mouse, and keeps it clear of pixiv's corner", async () => {
    const session = await desktopList({desktopPages: true});
    await session.page.waitForTimeout(500);
    const toast = await session.page.evaluate(() => {
      const element = document.querySelector('.pdsu-toast[data-shown]');
      if (element === null) {
        return null;
      }
      const box = element.getBoundingClientRect();
      return {
        text: element.textContent,
        cursor: getComputedStyle(element).cursor,
        // pixiv's fixed corner: x 1801-1905, y 791-911 of 1920x911.
        clear: box.right < 1801 || box.bottom < 791,
        centred: Math.abs((box.left + box.right) / 2 - innerWidth / 2) < 20,
      };
    });
    expect(toast).toEqual({
      text: 'Not logged in to Danbooru: uploads need an account. Click to log in.',
      cursor: 'pointer',
      clear: true,
      centred: true,
    });
    await session.close();
  });
});
