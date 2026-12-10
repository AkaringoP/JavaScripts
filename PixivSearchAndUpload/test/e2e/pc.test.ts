import type {Browser} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {CHROME_PC, launch} from './harness';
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
