import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru, pixivPost, pixivSource} from './danbooru-stub';
import type {StubPost} from './danbooru-stub';
import {dateOf, excerpt, thumbnails} from './fixtures';
import {launch} from './harness';
import type {StubReply, StubRequest} from './harness';
import {
  VIEWS,
  artworkPage,
  askedIds,
  postsOf,
  run,
  setShown,
  touchList,
  zoomViewer,
} from './pages';

let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

/** A Danbooru whose posts a scenario changes, as uploads would. */
function danbooru(): {
  posts: StubPost[];
  answer: (request: StubRequest) => StubReply;
} {
  const posts: StubPost[] = [];
  return {
    posts,
    answer: request => ({
      kind: 'reply',
      ...answerDanbooru(request.url, {posts}),
    }),
  };
}

/** The upload button on an artwork page's picture. */
const MAIN_BUTTON = '.work-main-image .pdsu-upload';

/** What an artwork page shows: its summary and its picture's button. */
async function shown(page: Page): Promise<{
  summary: string | null;
  segments: string[];
  rechecking: boolean;
  posted: boolean;
}> {
  return page.evaluate(() => {
    const summary = document.querySelector('.pdsu-summary');
    return {
      summary: summary?.getAttribute('data-state') ?? null,
      segments: [...(summary?.children ?? [])].map(
        segment => segment.getAttribute('data-state') ?? '',
      ),
      rechecking: summary?.hasAttribute('data-rechecking') ?? false,
      posted:
        document
          .querySelector('.work-main-image .pdsu-upload')
          ?.hasAttribute('data-posted') ?? false,
    };
  });
}

describe('after an upload', () => {
  it('looks the work up again on the return to the tab, and shows it everywhere', async () => {
    const site = danbooru();
    const {body, path} = artworkPage(VIEWS.single, 800);
    const session = await run(browser, body, {path, responder: site.answer});
    expect((await shown(session.page)).summary).toBe('missing');
    await session.page.locator(MAIN_BUTTON).tap();
    // The upload tab opens in front; the user posts the work there.
    await setShown(session.page, false);
    site.posts.push(...postsOf(800, [0]));
    await session.page.waitForTimeout(1500);
    // Nothing goes out from a hidden tab.
    expect(session.requests).toHaveLength(1);
    await setShown(session.page, true);
    await session.page.waitForTimeout(800);
    expect(session.requests).toHaveLength(2);
    expect(await shown(session.page)).toEqual({
      summary: 'found',
      segments: ['found'],
      rechecking: false,
      posted: true,
    });
    await session.close();
  });

  it('keeps the last answer shown, pulsing, while it is looked up again', async () => {
    const site = danbooru();
    let held: ((reply: StubReply) => void) | null = null;
    const session = await run(browser, artworkPage(VIEWS.multi, 801).body, {
      path: '/artworks/801',
      responder: async request =>
        held === null && site.posts.length > 0
          ? new Promise<StubReply>(resolve => {
              held = resolve;
            })
          : site.answer(request),
    });
    await session.page.locator('.pdsu-upload').first().tap();
    await setShown(session.page, false);
    site.posts.push(...postsOf(801, [0, 1, 2, 3]));
    await setShown(session.page, true);
    await session.page.waitForTimeout(500);
    expect(await shown(session.page)).toEqual({
      summary: 'missing',
      segments: ['missing', 'missing', 'missing', 'missing'],
      rechecking: true,
      posted: false,
    });
    const pulsing = await session.page
      .locator('.pdsu-summary > .pdsu-bar-seg')
      .first()
      .evaluate(segment => getComputedStyle(segment).animationName);
    expect(pulsing).toBe('pdsu-pulse');
    const release = held as ((reply: StubReply) => void) | null;
    release?.(site.answer(session.requests[1] ?? {url: '', method: 'GET'}));
    await session.page.waitForTimeout(500);
    expect(await shown(session.page)).toMatchObject({
      summary: 'found',
      rechecking: false,
    });
    await session.close();
  });

  it('looks again 5, 20 and 60 s after the return, until the post is there', async () => {
    const site = danbooru();
    const session = await run(browser, artworkPage(VIEWS.single, 802).body, {
      path: '/artworks/802',
      clock: true,
      responder: site.answer,
    });
    await session.page.locator(MAIN_BUTTON).tap();
    await setShown(session.page, false);
    await setShown(session.page, true);
    await session.page.waitForTimeout(500);
    expect(session.requests).toHaveLength(2);
    await session.page.clock.runFor(5_000);
    await session.page.waitForTimeout(300);
    expect(session.requests).toHaveLength(3);
    // Posted only now, slowly.
    site.posts.push(...postsOf(802, [0]));
    await session.page.clock.runFor(15_000);
    await session.page.waitForTimeout(300);
    expect(session.requests).toHaveLength(4);
    expect((await shown(session.page)).summary).toBe('found');
    // Found: no more lookups.
    await session.page.clock.runFor(60_000);
    await session.page.waitForTimeout(300);
    expect(session.requests).toHaveLength(4);
    await session.close();
  });

  it('looks the picture up again after an upload from the zoom viewer, its button pulsing', async () => {
    const site = danbooru();
    let held: ((reply: StubReply) => void) | null = null;
    const {body, path} = zoomViewer(804);
    const session = await run(browser, body, {
      path,
      responder: async request =>
        held === null && site.posts.length > 0
          ? new Promise<StubReply>(resolve => {
              held = resolve;
            })
          : site.answer(request),
    });
    const fixed = session.page.locator('.pdsu-fixed');
    expect(await fixed.getAttribute('data-action')).toBe('upload');
    await fixed.tap();
    await setShown(session.page, false);
    site.posts.push(...postsOf(804, [0]));
    await setShown(session.page, true);
    await session.page.waitForTimeout(500);
    // The last answer stays while it is asked again.
    expect(await fixed.getAttribute('data-action')).toBe('upload');
    expect(await fixed.getAttribute('data-rechecking')).toBe('');
    expect(
      await fixed.evaluate(button => getComputedStyle(button).animationName),
    ).toBe('pdsu-pulse');
    const release = held as ((reply: StubReply) => void) | null;
    release?.(site.answer(session.requests[1] ?? {url: '', method: 'GET'}));
    await session.page.waitForTimeout(500);
    expect(await fixed.getAttribute('data-action')).toBe('open');
    expect(await fixed.getAttribute('data-rechecking')).toBeNull();
    await session.close();
  });

  it('drops the round button address when a lookup again fails', async () => {
    let failing = false;
    const site = danbooru();
    const {body, path} = zoomViewer(803);
    const session = await run(browser, body, {
      path,
      responder: request =>
        failing ? {kind: 'reply', status: 404, body: ''} : site.answer(request),
    });
    await session.page.locator('.pdsu-fixed').tap();
    await setShown(session.page, false);
    failing = true;
    await setShown(session.page, true);
    await session.page.waitForTimeout(800);
    const fixed = session.page.locator('.pdsu-fixed');
    expect(await fixed.getAttribute('data-action')).toBe('retry');
    expect(await fixed.getAttribute('href')).toBeNull();
    await session.close();
  });

  it('watches the upload of a list thumbnail too', async () => {
    const site = danbooru();
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      810,
      3,
    );
    const session = await run(browser, touchList(html), {
      responder: site.answer,
    });
    await session.page.locator('.pdsu-upload').nth(1).tap();
    await setShown(session.page, false);
    await setShown(session.page, true);
    await session.page.waitForTimeout(800);
    expect(askedIds(session).filter(id => id === ids[1])).toHaveLength(1);
    expect(session.requests).toHaveLength(2);
    expect(
      new URL(session.requests[1]?.url ?? '').searchParams.get('tags'),
    ).toBe(`status:any pixiv:${ids[1] ?? ''}`);
    await session.close();
  });

  it('does not look up again a work nobody uploaded', async () => {
    const site = danbooru();
    const session = await run(browser, artworkPage(VIEWS.single, 804).body, {
      path: '/artworks/804',
      responder: site.answer,
    });
    await setShown(session.page, false);
    await setShown(session.page, true);
    await session.page.waitForTimeout(800);
    expect(session.requests).toHaveLength(1);
    await session.close();
  });
});

describe('other rechecks', () => {
  it('looks the work up again when its like button is tapped (D5)', async () => {
    const site = danbooru();
    const session = await run(browser, artworkPage(VIEWS.single, 820).body, {
      path: '/artworks/820',
      responder: site.answer,
    });
    // Other buttons of the row do nothing.
    await session.page
      .locator('.work-interactions-panel-item.gtm-work-interactions-share')
      .tap();
    await session.page.waitForTimeout(500);
    expect(session.requests).toHaveLength(1);
    site.posts.push(...postsOf(820, [0]));
    await session.page.locator('.work-interactions-like').tap();
    await session.page.waitForTimeout(800);
    expect(session.requests).toHaveLength(2);
    expect((await shown(session.page)).summary).toBe('found');
    await session.close();
  });

  it('asks again for a missing work shown again after ten minutes, not for one found', async () => {
    const site = danbooru();
    const one = excerpt('touch-list', 'one page, no badge');
    const {html, ids} = thumbnails(one, 830, 2);
    const [missing, found] = [ids[0] ?? '', ids[1] ?? ''];
    site.posts.push(
      pixivPost(1, Number(found), 0, {
        source: pixivSource(Number(found), 0, dateOf(one) ?? ''),
      }),
    );
    const session = await run(browser, touchList(html), {
      clock: true,
      responder: site.answer,
    });
    expect(session.requests).toHaveLength(1);
    // The list goes and comes back with new elements, as on a return to it.
    const remount = async (): Promise<void> => {
      await session.page.evaluate(() => {
        const list = document.querySelector('.works-grid-list span');
        const copy = list?.cloneNode(true);
        if (!(copy instanceof Element) || list === null) {
          return;
        }
        copy.querySelectorAll('[data-pdsu-own]').forEach(own => {
          own.remove();
        });
        document.body.dataset['saved'] = copy.innerHTML;
        list.replaceChildren();
      });
      // The next poll sees the thumbnails gone.
      await session.page.clock.runFor(2_500);
      await session.page.evaluate(() => {
        const list = document.querySelector('.works-grid-list span');
        if (list !== null) {
          list.innerHTML = document.body.dataset['saved'] ?? '';
        }
      });
      await session.page.clock.runFor(1_000);
      await session.page.waitForTimeout(300);
    };
    await remount();
    // Shown again within ten minutes: nothing is asked again.
    expect(session.requests).toHaveLength(1);
    await session.page.clock.runFor(10 * 60_000);
    await remount();
    expect(session.requests).toHaveLength(2);
    expect(
      new URL(session.requests[1]?.url ?? '').searchParams.get('tags'),
    ).toBe(`status:any pixiv:${missing}`);
    await session.close();
  });
});
