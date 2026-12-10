import type {Browser} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {pixivPost, pixivSource} from './danbooru-stub';
import type {StubPost} from './danbooru-stub';
import {dateOf, excerpt} from './fixtures';
import {CHROME_PC, launch} from './harness';
import type {Session, StubReply} from './harness';
import {
  PC_LAYOUTS,
  PC_VIEWS,
  freshAccount,
  pcArtworkPage,
  postsOf,
  run,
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

describe('the desktop pages built from the P0 capture', () => {
  it.each(PC_LAYOUTS)(
    'lay each picture out at its captured size: $name',
    async layout => {
      const session = await run(browser, layout.body, {profile: CHROME_PC});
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
      const session = await run(browser, body, {path, profile: CHROME_PC});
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

  it('start once they are switched on', async () => {
    const page = PAGES[0];
    expect(page).toBeDefined();
    const session = await run(browser, page?.body ?? '', {
      path: page?.path ?? '/',
      profile: CHROME_PC,
      store: {...freshAccount(), desktopPages: true},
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
    title: string;
    below: boolean;
  }[]
> {
  return session.page.$$eval('[data-pdsu-artwork]', cells =>
    cells.map(cell => {
      const line =
        cell.querySelector(':scope > .pdsu-line') ??
        (cell.nextElementSibling?.classList.contains('pdsu-line') === true
          ? cell.nextElementSibling
          : null);
      const picture = cell.getBoundingClientRect();
      const box = line?.getBoundingClientRect();
      return {
        id: cell.getAttribute('data-pdsu-artwork') ?? '',
        text: line?.textContent ?? '',
        state: line?.getAttribute('data-state') ?? null,
        title: line?.getAttribute('title') ?? '',
        // Right under the picture, as wide, and not cut off. A line after
        // a cell that cuts off is in the flow of the list, past its gap.
        below:
          box !== undefined &&
          box.top - picture.bottom >= -1 &&
          box.top - picture.bottom <=
            (line?.hasAttribute('data-after') === true ? 8 : 1) &&
          box.height >= 12 &&
          Math.abs(box.width - picture.width) <= 1,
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
      expect(shown.every(line => line.title !== '')).toBe(true);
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
      title: 'On Danbooru',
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
      text: 'post #800 · some pages',
      state: 'partial',
      title: '1 of 2 pages on Danbooru: 1',
    });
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

  it('leave the layout of a list as it was, except under a picture whose cell cuts off', async () => {
    for (const layout of PC_LAYOUTS) {
      const session = await run(browser, layout.body, {
        path: '/bookmark_new_illust.php',
        profile: CHROME_PC,
      });
      const before = await session.page.$$eval('a[href*="/artworks/"]', links =>
        links.map(link => link.getBoundingClientRect().top),
      );
      await session.close();
      const on = await run(browser, layout.body, {
        path: '/bookmark_new_illust.php',
        profile: CHROME_PC,
        store: SWITCHED_ON,
      });
      const after = await on.page.$$eval('a[href*="/artworks/"]', links =>
        links.map(link => link.getBoundingClientRect().top),
      );
      const moved = layout.name === 'desktop, home grid';
      expect(after.length).toBe(before.length);
      expect(after.some((top, i) => top !== before[i])).toBe(moved);
      await on.close();
    }
  });
});
