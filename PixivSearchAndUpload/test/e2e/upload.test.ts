import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru, pixivPost, pixivSource} from './danbooru-stub';
import type {StubPost} from './danbooru-stub';
import {dateOf, excerpt, thumbnails} from './fixtures';
import {FIREFOX_DESKTOP, launch} from './harness';
import type {StubReply} from './harness';
import {LAYOUTS, VIEWS, artworkPage, postsOf, run, touchList} from './pages';

let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

const DANBOORU = 'https://danbooru.donmai.us/';

/** The address that uploads a whole artwork. */
function wholeWork(id: string): string {
  const url = new URL('uploads/new', DANBOORU);
  url.searchParams.set('url', `https://www.pixiv.net/artworks/${id}`);
  return url.href;
}

/** The address that uploads one picture of an artwork. */
function onePicture(id: string, picture: string): string {
  const url = new URL('uploads/new', DANBOORU);
  url.searchParams.set('url', picture);
  url.searchParams.set('ref', `https://www.pixiv.net/artworks/${id}`);
  return url.href;
}

/**
 * What each image button shows with a finger on it, in page order: a button
 * has its address from the moment it is touched.
 */
async function buttons(
  page: Page,
): Promise<{href: string | null; posted: boolean; picture: string | null}[]> {
  return page.$$eval('.pdsu-upload', found =>
    found.map(button => ({
      href: button.dispatchEvent(new PointerEvent('pointerdown'))
        ? button.getAttribute('href')
        : null,
      posted: button.hasAttribute('data-posted'),
      picture:
        button.parentElement?.querySelector('img')?.getAttribute('src') ?? null,
    })),
  );
}

/** The addresses the script opened in new tabs. */
async function opened(page: Page): Promise<string[]> {
  return page.evaluate(() => [...window.pdsuTest.opened]);
}

describe('the upload buttons of list thumbnails', () => {
  it.each(LAYOUTS)(
    'sit in the top-left corner and upload the whole work: $name',
    async layout => {
      const session = await run(browser, layout.body);
      const problems = await session.page.evaluate(() => {
        const found: string[] = [];
        for (const cell of document.querySelectorAll('[data-pdsu-artwork]')) {
          const own = cell.querySelectorAll(':scope > .pdsu-upload');
          const box = cell.getBoundingClientRect();
          const button = own[0]?.getBoundingClientRect();
          if (own.length !== 1 || button === undefined) {
            found.push(`${String(own.length)} buttons`);
            continue;
          }
          if (button.left - box.left > 6 || button.top - box.top > 6) {
            found.push('not in the top-left corner');
          }
          if (button.width < 40 || button.height < 40) {
            found.push('a touch target under 40px');
          }
          if (button.right > box.right || button.bottom > box.bottom) {
            found.push('outside the thumbnail');
          }
        }
        return found;
      });
      expect(problems).toEqual([]);
      const hrefs = (await buttons(session.page)).map(b => b.href);
      expect(hrefs).toEqual(layout.ids.map(wholeWork));
      expect(session.errors).toEqual([]);
      await session.close();
    },
  );

  it('open the upload in a new tab, once per 1.5 s, and not the artwork', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      600,
      2,
    );
    const session = await run(browser, touchList(html));
    const before = session.page.url();
    // pixiv's apps follow taps with listeners above the thumbnail (React
    // listens at its root).
    await session.page.evaluate(() => {
      document.body.addEventListener('click', () => {
        document.body.dataset['routed'] = 'yes';
      });
    });
    const button = session.page.locator('.pdsu-upload').first();
    await button.tap();
    await button.tap();
    expect(await opened(session.page)).toEqual([wholeWork(ids[0] ?? '')]);
    await session.page.waitForTimeout(1600);
    await button.tap();
    expect(await opened(session.page)).toHaveLength(2);
    // The tap reaches neither the thumbnail's link nor the button's own: the
    // manager opens the tab.
    expect(session.page.url()).toBe(before);
    expect(
      await session.page.evaluate(() => document.body.dataset['routed']),
    ).toBeUndefined();
    expect(session.page.context().pages()).toHaveLength(1);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('become links when a finger comes down, in time for a long press', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      640,
      3,
    );
    const session = await run(browser, touchList(html));
    const all = session.page.locator('.pdsu-upload');
    const links = session.page.locator('.pdsu-upload[href]');
    // Chromium follows every link of a page across the screen: buttons that
    // are links cost a long list as much again as pixiv's own links do.
    expect(await all.count()).toBe(3);
    expect(await links.count()).toBe(0);
    // Without an address an "a" is no link to a screen reader: it is told.
    expect(await all.first().getAttribute('role')).toBe('link');
    const box = await all.nth(1).boundingBox();
    const client = await session.page.context().newCDPSession(session.page);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{x: (box?.x ?? 0) + 20, y: (box?.y ?? 0) + 20}],
    });
    expect(await all.nth(1).getAttribute('href')).toBe(wholeWork(ids[1] ?? ''));
    expect(await links.count()).toBe(1);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchCancel',
      touchPoints: [],
    });
    expect(await opened(session.page)).toEqual([]);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('upload the work their thumbnail comes to show, touched before or not', async () => {
    const {html} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      650,
      2,
    );
    const session = await run(browser, touchList(html));
    const all = session.page.locator('.pdsu-upload');
    await all.first().dispatchEvent('pointerdown');
    expect(await all.first().getAttribute('href')).toBe(wholeWork('650'));
    await session.page.evaluate(() => {
      for (const link of document.querySelectorAll('a.thumbnail-link')) {
        const href = link.getAttribute('href') ?? '';
        link.setAttribute('href', href.replace('/artworks/', '/artworks/9'));
      }
    });
    await session.page.waitForFunction(
      () =>
        document
          .querySelector('.pdsu-upload')
          ?.getAttribute('href')
          ?.includes('9650') === true,
    );
    // The one that was a link is one to the new work; the other is still
    // none, and uploads the new work as well.
    expect(await all.first().getAttribute('href')).toBe(wholeWork('9650'));
    expect(await all.nth(1).getAttribute('href')).toBeNull();
    await all.nth(1).tap();
    expect(await opened(session.page)).toEqual([wholeWork('9651')]);
    await session.close();
  });

  it('show a ring when the work is on Danbooru', async () => {
    const one = excerpt('touch-list', 'one page, no badge');
    const {html} = thumbnails(one, 610, 2);
    const source = pixivSource(611, 0, dateOf(one) ?? '');
    const session = await run(browser, touchList(html), {
      posts: [pixivPost(1, 611, 0, {source})],
    });
    expect((await buttons(session.page)).map(b => b.posted)).toEqual([
      false,
      true,
    ]);
    await session.close();
  });
});

describe('the upload buttons of an artwork page', () => {
  it('upload the picture shown of a work of one page', async () => {
    const {body, path} = artworkPage(VIEWS.single, 620);
    const session = await run(browser, body, {path, posts: postsOf(620, [0])});
    const [button, ...rest] = await buttons(session.page);
    expect(rest).toEqual([]);
    expect(button?.posted).toBe(true);
    expect(button?.href).toBe(onePicture('620', button?.picture ?? ''));
    expect(button?.picture).toContain('/620_p0_');
    const inside = await session.page.evaluate(
      () => document.querySelector('.work-main-image > .pdsu-upload') !== null,
    );
    expect(inside).toBe(true);
    await session.close();
  });

  it.each([
    [[1], false],
    [[0], true],
  ] as const)(
    'upload the first page shown of a work of several pages (posted: %j)',
    async (pages, posted) => {
      const {body, path} = artworkPage(VIEWS.multi, 621);
      const session = await run(browser, body, {
        path,
        posts: postsOf(621, pages),
      });
      const [button] = await buttons(session.page);
      expect(button?.picture).toContain('/621_p0_');
      expect(button?.href).toBe(onePicture('621', button?.picture ?? ''));
      // The ring is for page 1, whatever other pages are posted.
      expect(button?.posted).toBe(posted);
      await session.close();
    },
  );

  it('upload a ugoira as a whole work', async () => {
    const {body, path} = artworkPage(VIEWS.ugoira, 622);
    const session = await run(browser, body, {path});
    expect((await buttons(session.page)).map(b => b.href)).toEqual([
      wholeWork('622'),
    ]);
    await session.close();
  });

  it('upload each page after "See all", the ones not shown yet as well', async () => {
    const {body, path} = artworkPage(VIEWS.expanded, 623);
    const session = await run(browser, body, {
      path,
      posts: postsOf(623, [0, 2]),
    });
    const found = await buttons(session.page);
    expect(found.map(b => b.picture?.match(/_p(\d)_/)?.[1])).toEqual([
      '0',
      '1',
      '2',
      '3',
    ]);
    expect(found.map(b => b.href)).toEqual(
      found.map(b => onePicture('623', b.picture ?? '')),
    );
    expect(found.map(b => b.posted)).toEqual([true, false, true, false]);
    await session.close();
  });
});

describe('the fixed button of an artwork page', () => {
  /** What the fixed button shows; null without one. */
  async function fixed(
    page: Page,
  ): Promise<{state: string; action: string; href: string | null} | null> {
    return page.evaluate(() => {
      const button = document.querySelector('.pdsu-fixed');
      return button === null
        ? null
        : {
            state: button.getAttribute('data-state') ?? '',
            action: button.getAttribute('data-action') ?? '',
            href: button.getAttribute('href'),
          };
    });
  }

  it('sits in the bottom-left corner of the screen, 44px', async () => {
    const {body, path} = artworkPage(VIEWS.single, 630);
    const session = await run(browser, body, {path});
    const box = await session.page.locator('.pdsu-fixed').boundingBox();
    const viewport = session.page.viewportSize();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.x).toBeLessThan(24);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(
      (viewport?.height ?? 0) - 24,
    );
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
      viewport?.height ?? 0,
    );
    await session.close();
  });

  it('opens the post of a work found once', async () => {
    const {body, path} = artworkPage(VIEWS.single, 631);
    const session = await run(browser, body, {path, posts: postsOf(631, [0])});
    expect(await fixed(session.page)).toEqual({
      state: 'found',
      action: 'open',
      href: `${DANBOORU}posts/6310`,
    });
    await session.page.locator('.pdsu-fixed').tap();
    expect(await opened(session.page)).toEqual([`${DANBOORU}posts/6310`]);
    await session.close();
  });

  it('searches the posts of a work found more than once', async () => {
    const {body, path} = artworkPage(VIEWS.multi, 632);
    const session = await run(browser, body, {
      path,
      posts: postsOf(632, [0, 1, 2, 3]),
    });
    const href = (await fixed(session.page))?.href ?? '';
    expect(new URL(href).searchParams.get('tags')).toBe('pixiv:632 status:any');
    await session.close();
  });

  it.each([
    ['missing', []],
    ['partial', [0]],
  ] as const)('uploads the whole work when it is %s', async (state, pages) => {
    const {body, path} = artworkPage(VIEWS.multi, 633);
    const session = await run(browser, body, {
      path,
      posts: postsOf(633, pages),
    });
    expect(await fixed(session.page)).toEqual({
      state,
      action: 'upload',
      href: wholeWork('633'),
    });
    await session.page.locator('.pdsu-fixed').tap();
    expect(await opened(session.page)).toEqual([wholeWork('633')]);
    await session.close();
  });

  it('tries a failed lookup again', async () => {
    const posts: StubPost[] = postsOf(634, [0]);
    let failures = 2;
    const session = await run(browser, artworkPage(VIEWS.single, 634).body, {
      path: '/artworks/634',
      responder: (request): StubReply => {
        if (failures > 0) {
          failures -= 1;
          return {kind: 'error'};
        }
        return {kind: 'reply', ...answerDanbooru(request.url, {posts})};
      },
    });
    await session.page.waitForTimeout(2000);
    expect(await fixed(session.page)).toEqual({
      state: 'failed',
      action: 'retry',
      href: null,
    });
    await session.page.locator('.pdsu-fixed').tap();
    await session.page.waitForTimeout(500);
    expect((await fixed(session.page))?.state).toBe('found');
    expect(session.requests).toHaveLength(3);
    expect(await opened(session.page)).toEqual([]);
    await session.close();
  });

  it('does nothing while the lookup runs', async () => {
    const session = await run(browser, artworkPage(VIEWS.single, 635).body, {
      path: '/artworks/635',
      responder: async () => new Promise<StubReply>(() => undefined),
    });
    expect(await fixed(session.page)).toEqual({
      state: 'checking',
      action: 'wait',
      href: null,
    });
    await session.page.locator('.pdsu-fixed').tap();
    expect(await opened(session.page)).toEqual([]);
    await session.close();
  });

  it('follows the page to the next artwork, and goes when it leaves', async () => {
    const {body, path} = artworkPage(VIEWS.single, 636);
    const session = await run(browser, body, {path, posts: postsOf(636, [0])});
    expect((await fixed(session.page))?.state).toBe('found');
    await session.page.evaluate(() => {
      history.pushState(null, '', '/artworks/637');
      const img = document.querySelector('img.work-thumb');
      img?.setAttribute('data-tx', '637');
      img?.setAttribute(
        'src',
        img.getAttribute('src')?.replace('/636_p0', '/637_p0') ?? '',
      );
    });
    await session.page.waitForTimeout(800);
    expect(await fixed(session.page)).toEqual({
      state: 'missing',
      action: 'upload',
      href: wholeWork('637'),
    });
    expect(await session.page.locator('.pdsu-fixed > svg').count()).toBe(1);
    await session.page.evaluate(() => {
      history.pushState(null, '', '/');
    });
    await session.page.waitForTimeout(2500);
    expect(await fixed(session.page)).toBeNull();
    await session.close();
  });
});

describe('keeping the buttons right', () => {
  it('changes nothing on an artwork page while nothing changes', async () => {
    const {body, path} = artworkPage(VIEWS.expanded, 660);
    const session = await run(browser, body, {path, posts: postsOf(660, [1])});
    const before = await session.page.evaluate(() => window.pdsuTest.mutations);
    await session.page.waitForTimeout(4500);
    expect(await session.page.evaluate(() => window.pdsuTest.mutations)).toBe(
      before,
    );
    await session.close();
  });

  it('drops the address of the last artwork when the next one fails', async () => {
    const posts = postsOf(661, [0]);
    const session = await run(browser, artworkPage(VIEWS.single, 661).body, {
      path: '/artworks/661',
      responder: (request): StubReply =>
        request.url.includes('662')
          ? {kind: 'reply', status: 404, body: ''}
          : {kind: 'reply', ...answerDanbooru(request.url, {posts})},
    });
    await session.page.evaluate(() => {
      history.pushState(null, '', '/artworks/662');
      const img = document.querySelector('img.work-thumb');
      img?.setAttribute('data-tx', '662');
      img?.setAttribute(
        'src',
        img.getAttribute('src')?.replace('/661_p0', '/662_p0') ?? '',
      );
    });
    await session.page.waitForTimeout(800);
    const button = session.page.locator('.pdsu-fixed');
    expect(await button.getAttribute('data-action')).toBe('retry');
    expect(await button.getAttribute('href')).toBeNull();
    await session.close();
  });

  it('takes the button off a thumbnail that stops being one', async () => {
    const {html} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      670,
      2,
    );
    const session = await run(browser, touchList(html));
    await session.page.evaluate(() => {
      history.pushState(null, '', '/artworks/670');
    });
    await session.page.waitForTimeout(2500);
    expect(await session.page.locator('.pdsu-upload').count()).toBe(1);
    await session.close();
  });
});

describe('next to Upload To Danbooru', () => {
  /** Adds Upload To Danbooru's button before each list link. */
  async function addTheirButtons(page: Page): Promise<void> {
    await page.evaluate(() => {
      for (const link of document.querySelectorAll(
        '.works-item a.thumbnail-link',
      )) {
        const button = document.createElement('a');
        button.className =
          'ex-utb-upload-button ex-utb-upload-button-absolute ex-utb-upload-button-bottom-left';
        button.href = 'https://danbooru.donmai.us/uploads/new';
        link.before(button);
      }
    });
  }

  /** Whether each of their buttons is shown. */
  async function theirsShown(page: Page): Promise<boolean[]> {
    return page.$$eval('.ex-utb-upload-button', found =>
      found.map(button => getComputedStyle(button).display !== 'none'),
    );
  }

  it('hides its buttons on a phone, where this script has its own', async () => {
    const {html} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      640,
      2,
    );
    const session = await run(browser, touchList(html));
    await addTheirButtons(session.page);
    expect(await theirsShown(session.page)).toEqual([false, false]);
    await session.close();
  });

  it('leaves them alone on a desktop, where this script does nothing', async () => {
    const {html} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      650,
      2,
    );
    const session = await run(browser, touchList(html), {
      profile: FIREFOX_DESKTOP,
    });
    await addTheirButtons(session.page);
    expect(await theirsShown(session.page)).toEqual([true, true]);
    await session.close();
  });
});
