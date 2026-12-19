import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru} from './danbooru-stub';
import {excerpt, thumbnails} from './fixtures';
import {launch} from './harness';
import type {Session, StubReply, StubRequest} from './harness';
import {byText, run, setShown, touchList} from './pages';

let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

const DANBOORU = 'https://danbooru.donmai.us/';

/** A page of two thumbnails. */
function list(): string {
  return touchList(
    thumbnails(excerpt('touch-list', 'one page, no badge'), 900, 2).html,
  );
}

/** Answers as Danbooru, with this profile, and posts.json as given. */
function answering(
  profile: Readonly<Record<string, unknown>>,
  posts: (request: StubRequest) => StubReply = request => ({
    kind: 'reply',
    ...answerDanbooru(request.url, {posts: []}),
  }),
): (request: StubRequest) => StubReply {
  return request =>
    request.url.includes('/profile.json')
      ? {kind: 'reply', ...answerDanbooru(request.url, {posts: [], profile})}
      : posts(request);
}

/** The toast on screen, if any. */
async function toast(
  page: Page,
): Promise<{text: string; href: string | null} | null> {
  return page.evaluate(() => {
    const element = document.querySelector('.pdsu-toast');
    return element === null || getComputedStyle(element).display === 'none'
      ? null
      : {
          text: element.textContent,
          href: element.getAttribute('href'),
        };
  });
}

/** The account checks the script made. */
function profileChecks(session: Session): number {
  return session.requests.filter(r => r.url.includes('/profile.json')).length;
}

const LOGGED_OUT = {id: null, enable_safe_mode: false};
const SAFE_MODE = {id: 7, enable_safe_mode: true};
const ALL_WELL = {id: 7, enable_safe_mode: false};

describe('the account', () => {
  it('is checked when no other tab checked it lately, and all is well: nothing is said', async () => {
    const session = await run(browser, list(), {
      store: {},
      responder: answering(ALL_WELL),
    });
    expect(profileChecks(session)).toBe(1);
    expect(await toast(session.page)).toBeNull();
    await session.close();
  });

  it('is checked once the page shows its first artwork, not before', async () => {
    const session = await run(browser, touchList(''), {
      store: {},
      responder: answering(LOGGED_OUT),
    });
    expect(profileChecks(session)).toBe(0);
    await session.page.evaluate(
      html => {
        document
          .querySelector('.works-grid-list span')
          ?.insertAdjacentHTML('beforeend', html);
      },
      thumbnails(excerpt('touch-list', 'one page, no badge'), 910, 2).html,
    );
    await session.page.waitForTimeout(800);
    expect(profileChecks(session)).toBe(1);
    // More thumbnails ask nothing more, though the account is logged out.
    await session.page.evaluate(
      html => {
        document
          .querySelector('.works-grid-list span')
          ?.insertAdjacentHTML('beforeend', html);
      },
      thumbnails(excerpt('touch-list', 'one page, no badge'), 920, 2).html,
    );
    await session.page.waitForTimeout(800);
    expect(profileChecks(session)).toBe(1);
    await session.close();
  });

  it('is not checked when another tab found it fine in the last ten minutes', async () => {
    const session = await run(browser, list(), {
      responder: answering(LOGGED_OUT),
    });
    expect(profileChecks(session)).toBe(0);
    await session.close();
  });

  it("a toast acts on the user's tap only, and opens its own page whatever the page writes on it", async () => {
    const session = await run(browser, list(), {
      store: {},
      responder: answering(LOGGED_OUT),
    });
    expect((await toast(session.page))?.href).toBe(`${DANBOORU}login`);
    await session.page.evaluate(() => {
      const element = document.querySelector<HTMLAnchorElement>('.pdsu-toast');
      if (element !== null) {
        element.href = 'https://elsewhere.example/d';
        element.click();
      }
    });
    expect(await session.page.evaluate(() => window.pdsuTest.opened)).toEqual(
      [],
    );
    // The click of the page's did not take it away either.
    expect(await toast(session.page)).not.toBeNull();
    expect(session.page.context().pages()).toHaveLength(1);
    await session.page.locator('.pdsu-toast').tap();
    expect(await session.page.evaluate(() => window.pdsuTest.opened)).toEqual([
      `${DANBOORU}login`,
    ]);
    expect(await toast(session.page)).toBeNull();
    await session.close();
  });

  it('logged out: says so once, with a link to log in', async () => {
    const session = await run(browser, list(), {
      store: {},
      responder: answering(LOGGED_OUT),
    });
    const shown = await toast(session.page);
    expect(shown?.text).toContain('Not logged in to Danbooru');
    expect(shown?.href).toBe(`${DANBOORU}login`);
    // Tapping it opens the page and takes it away.
    await session.page.locator('.pdsu-toast').tap();
    expect(await session.page.evaluate(() => window.pdsuTest.opened)).toEqual([
      `${DANBOORU}login`,
    ]);
    expect(await toast(session.page)).toBeNull();
    // Believed for five minutes: not checked again on a return.
    await setShown(session.page, false);
    await setShown(session.page, true);
    await session.page.waitForTimeout(500);
    expect(profileChecks(session)).toBe(1);
    expect(await toast(session.page)).toBeNull();
    await session.close();
  });

  it.each([
    {what: 'logged out', anonymous: true, safeMode: false},
    {what: 'in safe mode', anonymous: false, safeMode: true},
  ])(
    'is not checked, and nothing is said, when another tab found it $what in the last five minutes',
    async ({anonymous, safeMode}) => {
      const session = await run(browser, list(), {
        store: {
          account: JSON.stringify({
            host: DANBOORU,
            at: Date.now() - 60_000,
            anonymous,
            safeMode,
          }),
        },
        responder: answering(anonymous ? LOGGED_OUT : SAFE_MODE),
      });
      await session.page.waitForTimeout(500);
      expect(profileChecks(session)).toBe(0);
      expect(await toast(session.page)).toBeNull();
      await session.close();
    },
  );

  it('in safe mode: says works not rated General show as missing', async () => {
    const session = await run(browser, list(), {
      store: {},
      responder: answering(SAFE_MODE),
    });
    const shown = await toast(session.page);
    expect(shown?.text).toContain('safe mode');
    expect(shown?.href).toBe(`${DANBOORU}settings`);
    await session.close();
  });
});

describe('a block', () => {
  it('says to open Danbooru once', async () => {
    const session = await run(browser, list(), {
      responder: answering(ALL_WELL, () => ({
        kind: 'reply',
        status: 403,
        body: '<html>Just a moment...</html>',
      })),
    });
    const shown = await toast(session.page);
    expect(shown?.text).toContain('Danbooru blocked');
    expect(shown?.href).toBe(DANBOORU);
    await session.close();
  });
});

describe('the toasts', () => {
  it('come one after the other, each for eight seconds', async () => {
    const session = await run(browser, list(), {
      store: {},
      clock: true,
      responder: answering(LOGGED_OUT, () => ({
        kind: 'reply',
        status: 403,
        body: '',
      })),
    });
    const first = (await toast(session.page))?.text ?? '';
    await session.page.clock.runFor(8_100);
    await session.page.waitForTimeout(100);
    const second = (await toast(session.page))?.text ?? '';
    expect([first, second].sort(byText)).toEqual([
      expect.stringContaining('Danbooru blocked'),
      expect.stringContaining('Not logged in'),
    ]);
    // The second stays its own eight seconds.
    await session.page.clock.runFor(4_000);
    await session.page.waitForTimeout(100);
    expect((await toast(session.page))?.text).toBe(second);
    await session.page.clock.runFor(4_100);
    await session.page.waitForTimeout(100);
    expect(await toast(session.page)).toBeNull();
    await session.close();
  });

  it('show the next for its eight seconds when one is tapped away', async () => {
    const session = await run(browser, list(), {
      store: {},
      clock: true,
      responder: answering(LOGGED_OUT, () => ({
        kind: 'reply',
        status: 403,
        body: '',
      })),
    });
    await session.page.clock.runFor(2_000);
    await session.page.waitForTimeout(100);
    await session.page.locator('.pdsu-toast').tap();
    const next = (await toast(session.page))?.text;
    expect(next).toBeDefined();
    // Past the first toast's own eight seconds, the next is still there.
    await session.page.clock.runFor(7_000);
    await session.page.waitForTimeout(100);
    expect((await toast(session.page))?.text).toBe(next);
    await session.page.clock.runFor(1_200);
    await session.page.waitForTimeout(100);
    expect(await toast(session.page)).toBeNull();
    await session.close();
  });

  it('wait while the tab is hidden', async () => {
    let release: (() => void) | null = null;
    const session = await run(browser, list(), {
      store: {},
      responder: async request => {
        if (request.url.includes('/profile.json')) {
          await new Promise<void>(resolve => {
            release = resolve;
          });
        }
        return answering(LOGGED_OUT)(request);
      },
    });
    await setShown(session.page, false);
    const answer = release as (() => void) | null;
    answer?.();
    await session.page.waitForTimeout(500);
    expect(await toast(session.page)).toBeNull();
    await setShown(session.page, true);
    await session.page.waitForTimeout(300);
    expect((await toast(session.page))?.text).toContain('Not logged in');
    await session.close();
  });

  it('sit near the bottom of the screen, clear of its edge', async () => {
    const session = await run(browser, list(), {
      store: {},
      responder: answering(LOGGED_OUT),
    });
    const box = await session.page.locator('.pdsu-toast').boundingBox();
    const viewport = session.page.viewportSize();
    const width = viewport?.width ?? 0;
    const height = viewport?.height ?? 0;
    expect(box).not.toBeNull();
    expect(box?.x).toBeGreaterThanOrEqual(8);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width - 8);
    // The bottom 60px stay free.
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(height - 64);
    await session.close();
  });
});
