import type {Browser} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import pkg from '../../package.json' with {type: 'json'};

import {answerDanbooru, pixivPost} from './danbooru-stub';
import {chooseAndReload} from './pages';
import {
  CHROME_DESKTOP,
  CHROME_PHONE,
  FIREFOX_DESKTOP,
  FIREFOX_PHONE,
  launch,
  openPixiv,
  runUserscript,
} from './harness';

let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

describe('the gate', () => {
  it.each([FIREFOX_PHONE, CHROME_PHONE])(
    'starts in $name and marks the page with its version',
    async profile => {
      const session = await openPixiv(browser, {profile});
      await runUserscript(session);
      const marker = await session.page.evaluate(
        () => document.documentElement.dataset['pdsu'],
      );
      expect(marker).toBe(pkg.version);
      expect(session.logs).toContain(`[PDSU] v${pkg.version} loaded`);
      expect(session.requests).toEqual([]);
      expect(session.errors).toEqual([]);
      await session.close();
    },
  );

  it.each([FIREFOX_DESKTOP, CHROME_DESKTOP])(
    'leaves the page alone in $name, with the desktop pages switched off',
    async profile => {
      const session = await openPixiv(browser, {
        profile,
        path: '/artworks/1',
        store: {desktopPages: false},
      });
      const before = await session.page.evaluate(
        () => window.pdsuTest.mutations,
      );
      await runUserscript(session);
      await session.page.waitForTimeout(500);
      const after = await session.page.evaluate(() => ({
        marker: document.documentElement.dataset['pdsu'],
        mutations: window.pdsuTest.mutations,
      }));
      expect(after.marker).toBeUndefined();
      expect(after.mutations).toBe(before);
      expect(session.logs).toContain(
        `[PDSU] v${pkg.version} idle: the desktop pages are switched off`,
      );
      expect(session.requests).toEqual([]);
      // The one thing it adds: the switch, in the manager's menu.
      expect(
        await session.page.evaluate(() => [...window.pdsuTest.menu]),
      ).toEqual(['PC pages: off']);
      expect(session.errors).toEqual([]);
      await session.close();
    },
  );

  it('runs on a desktop as installed, stops when the desktop pages are switched off, and starts again when they are switched on', async () => {
    const session = await openPixiv(browser, {
      profile: CHROME_DESKTOP,
      path: '/artworks/1',
    });
    await runUserscript(session);
    const state = async (): Promise<unknown> =>
      session.page.evaluate(() => ({
        marker: document.documentElement.dataset['pdsu'],
        stored: window.pdsuTest.store['desktopPages'],
        menu: [...window.pdsuTest.menu],
      }));
    // No like switch: a like on a desktop's artwork page is not watched.
    const running = [
      'Danbooru: danbooru.donmai.us',
      'Legend',
      'Upload buttons on lists: on',
      // The measuring build's.
      'Upload timings',
      'PC pages: on',
    ];
    expect(await state()).toEqual({
      marker: pkg.version,
      stored: undefined,
      menu: running,
    });
    expect(session.logs).toContain(`[PDSU] v${pkg.version} loaded`);
    await chooseAndReload(session, 'PC pages: on');
    expect(await state()).toEqual({
      marker: undefined,
      stored: false,
      menu: ['PC pages: off'],
    });
    await chooseAndReload(session, 'PC pages: off');
    expect(await state()).toEqual({
      marker: pkg.version,
      stored: true,
      menu: running,
    });
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('offers no desktop switch on a phone', async () => {
    const session = await openPixiv(browser, {profile: FIREFOX_PHONE});
    await runUserscript(session);
    expect(
      await session.page.evaluate(() =>
        window.pdsuTest.menu.some(label => label.startsWith('PC pages')),
      ),
    ).toBe(false);
    await session.close();
  });
});

describe('the harness', () => {
  it('answers a Danbooru lookup made through GM_xmlhttpRequest', async () => {
    const site = {posts: [pixivPost(10, 111, 0), pixivPost(11, 222, 0)]};
    const session = await openPixiv(browser, {
      responder: request => ({
        kind: 'reply',
        ...answerDanbooru(request.url, site),
      }),
    });
    const url =
      'https://danbooru.donmai.us/posts.json?limit=200&only=id,pixiv_id' +
      '&tags=status:any+pixiv:111';
    // Evaluated as text, the way the bundle reaches the page: the stand-in
    // is called as a userscript calls the manager's function.
    const answer = await session.page.evaluate(
      `new Promise(resolve => GM_xmlhttpRequest({
        url: ${JSON.stringify(url)},
        onload: r => resolve(r.status + ' ' + r.responseText),
      }))`,
    );
    expect(answer).toBe('200 [{"id":10,"pixiv_id":111}]');
    expect(session.requests).toEqual([{url, method: 'GET'}]);
    await session.close();
  });
});
