import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru} from './danbooru-stub';
import {excerpt, thumbnails} from './fixtures';
import {launch} from './harness';
import type {Session, StubRequest} from './harness';
import {
  VIEWS,
  artworkPage,
  chooseAndReload,
  postsOf,
  reload,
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

/** A page of two thumbnails. */
function list(): string {
  return touchList(
    thumbnails(excerpt('touch-list', 'one page, no badge'), 950, 2).html,
  );
}

/** The menu's labels. */
async function menu(page: Page): Promise<string[]> {
  return page.evaluate(() => [...window.pdsuTest.menu]);
}

/** Chooses a menu entry. */
async function choose(page: Page, label: string): Promise<void> {
  await page.evaluate(chosen => {
    window.pdsuTest.choose(chosen);
  }, label);
  await page.waitForTimeout(300);
}

/** The text of the toast on screen, if any. */
async function toastText(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const element = document.querySelector('.pdsu-toast[data-shown]');
    return element?.textContent ?? null;
  });
}

/** The hosts the lookups went to. */
function hosts(session: Session): string[] {
  return [
    ...new Set(
      session.requests
        .filter((r: StubRequest) => r.url.includes('/posts.json'))
        .map(r => new URL(r.url).host),
    ),
  ];
}

describe('the menu', () => {
  it('offers the Danbooru, the legend and the two switches', async () => {
    const session = await run(browser, list());
    expect(await menu(session.page)).toEqual([
      'Danbooru: danbooru.donmai.us',
      'Legend',
      'Upload buttons on lists: on',
      'Like looks the work up again: on',
      // The measuring build's.
      'Upload timings',
    ]);
    await session.close();
  });

  it('changes the Danbooru, which the page uses once reloaded', async () => {
    const session = await run(browser, list());
    session.page.once('dialog', dialog => {
      void dialog.accept(' testbooru.donmai.us ');
    });
    await chooseAndReload(session, 'Danbooru: danbooru.donmai.us');
    expect(await menu(session.page)).toContain('Danbooru: testbooru.donmai.us');
    expect(hosts(session)).toEqual([
      'danbooru.donmai.us',
      'testbooru.donmai.us',
    ]);
    const button = session.page.locator('.pdsu-upload').first();
    await button.dispatchEvent('pointerdown');
    const href = await button.getAttribute('href');
    expect(href?.startsWith('https://testbooru.donmai.us/uploads/new')).toBe(
      true,
    );
    await session.close();
  });

  it('keeps the Danbooru when the address typed is not one, and says how to write it', async () => {
    const session = await run(browser, list());
    session.page.once('dialog', dialog => {
      void dialog.accept('ftp://nope');
    });
    await choose(session.page, 'Danbooru: danbooru.donmai.us');
    expect(await toastText(session.page)).toContain(
      'https://danbooru.donmai.us',
    );
    await reload(session);
    expect(await menu(session.page)).toContain('Danbooru: danbooru.donmai.us');
    await session.close();
  });

  it('keeps the Danbooru when the question is cancelled', async () => {
    const session = await run(browser, list());
    session.page.once('dialog', dialog => {
      void dialog.dismiss();
    });
    await choose(session.page, 'Danbooru: danbooru.donmai.us');
    expect(session.page.url()).toContain('/bookmark_new_illust.php');
    expect(await toastText(session.page)).toBeNull();
    expect(await menu(session.page)).toContain('Danbooru: danbooru.donmai.us');
    await session.close();
  });

  it('turns the list buttons off and on at once, and remembers', async () => {
    const session = await run(browser, list());
    const count = async (): Promise<number> =>
      session.page.locator('.pdsu-upload').count();
    expect(await count()).toBe(2);
    await choose(session.page, 'Upload buttons on lists: on');
    expect(await count()).toBe(0);
    expect(await toastText(session.page)).toContain('off');
    expect(await menu(session.page)).toContain('Upload buttons on lists: off');
    // The confirmation opens nothing when tapped.
    await session.page.locator('.pdsu-toast').tap();
    expect(await session.page.evaluate(() => window.pdsuTest.opened)).toEqual(
      [],
    );
    await reload(session);
    expect(await count()).toBe(0);
    await choose(session.page, 'Upload buttons on lists: off');
    expect(await count()).toBe(2);
    await session.close();
  });

  it('leaves the buttons of an artwork page on when the list buttons are off', async () => {
    const {body, path} = artworkPage(VIEWS.single, 960);
    const session = await run(browser, body, {path});
    await choose(session.page, 'Upload buttons on lists: on');
    expect(await session.page.locator('.pdsu-upload').count()).toBe(1);
    await session.close();
  });

  it('turns the like recheck off', async () => {
    const {body, path} = artworkPage(VIEWS.single, 961);
    const session = await run(browser, body, {
      path,
      responder: request => ({
        kind: 'reply',
        ...answerDanbooru(request.url, {posts: postsOf(961, [])}),
      }),
    });
    await choose(session.page, 'Like looks the work up again: on');
    expect(await menu(session.page)).toContain(
      'Like looks the work up again: off',
    );
    await session.page.locator('.work-interactions-like').tap();
    await session.page.waitForTimeout(500);
    expect(session.requests).toHaveLength(1);
    await session.close();
  });
});

describe('the legend', () => {
  it('shows each state by its shape and words, until tapped', async () => {
    const session = await run(browser, list());
    await choose(session.page, 'Legend');
    await choose(session.page, 'Legend');
    expect(await session.page.locator('.pdsu-legend').count()).toBe(1);
    const rows = await session.page.$$eval('.pdsu-legend .pdsu-bar', bars =>
      bars.map(bar => ({
        state: bar.querySelector('.pdsu-bar-seg')?.getAttribute('data-state'),
        words: bar.parentElement?.textContent.trim() ?? '',
      })),
    );
    expect(rows.map(row => row.state)).toEqual([
      'found',
      'partial',
      'revised',
      'missing',
      'failed',
      'checking',
    ]);
    expect(rows.every(row => row.words.length > 0)).toBe(true);
    await session.page.locator('.pdsu-legend').tap();
    expect(await session.page.locator('.pdsu-legend').count()).toBe(0);
    await session.close();
  });

  it('closes with a tap beside it, which goes no further', async () => {
    const session = await run(browser, list());
    await session.page.evaluate(() => {
      document.addEventListener('click', event => {
        event.preventDefault();
        document.body.dataset['reached'] = 'yes';
      });
    });
    await choose(session.page, 'Legend');
    // A spot beside the panel on the page itself, none of the script's.
    const spot = await session.page.evaluate(() => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const panel = document.querySelector('.pdsu-legend');
      return (
        [
          [w - 4, 4],
          [w - 4, h - 4],
          [4, h - 4],
          [w / 2, 4],
          [w / 2, h - 4],
        ].find(([x, y]) => {
          const at = document.elementFromPoint(x ?? 0, y ?? 0);
          return (
            at !== null &&
            panel?.contains(at) === false &&
            at.closest('[data-pdsu-own]') === null
          );
        }) ?? null
      );
    });
    expect(spot).not.toBeNull();
    const [x, y] = spot ?? [0, 0];
    await session.page.touchscreen.tap(x ?? 0, y ?? 0);
    expect(await session.page.locator('.pdsu-legend').count()).toBe(0);
    expect(
      await session.page.evaluate(() => document.body.dataset['reached']),
    ).toBeUndefined();
    // The next tap is the page's again (later, so it is no double tap).
    await session.page.waitForTimeout(600);
    await session.page.touchscreen.tap(x ?? 0, y ?? 0);
    expect(
      await session.page.evaluate(() => document.body.dataset['reached']),
    ).toBe('yes');
    await session.close();
  });

  it('stays on a phone held sideways, and scrolls within', async () => {
    const session = await run(browser, list());
    await session.page.setViewportSize({width: 675, height: 378});
    await choose(session.page, 'Legend');
    const fit = await session.page.evaluate(() => {
      const panel = document.querySelector('.pdsu-legend');
      if (panel === null) {
        return null;
      }
      const box = panel.getBoundingClientRect();
      return {
        inside: box.top >= 0 && box.bottom <= window.innerHeight,
        scrolls:
          panel.scrollHeight > panel.clientHeight &&
          getComputedStyle(panel).overflowY === 'auto',
      };
    });
    expect(fit).toEqual({inside: true, scrolls: true});
    await session.close();
  });
});

describe('the tips', () => {
  /** The tip on screen, if any. */
  async function tip(page: Page): Promise<string | null> {
    return page.evaluate(() => {
      const element = document.querySelector('.pdsu-tip[data-shown]');
      return element?.textContent ?? null;
    });
  }

  it("tell a summary segment's words for 2.5 s when it is tapped", async () => {
    const {body, path} = artworkPage(VIEWS.multi, 970);
    const session = await run(browser, body, {
      path,
      posts: postsOf(970, [0, 2]),
    });
    const segment = session.page
      .locator('.pdsu-summary > .pdsu-bar-seg')
      .nth(1);
    await segment.tap();
    expect(await tip(session.page)).toBe(
      'Page 2 is not on Danbooru (other pages are)',
    );
    // Shown just above the segment, inside the screen.
    const placed = await session.page.evaluate(() => {
      const shown = document
        .querySelector('.pdsu-tip')
        ?.getBoundingClientRect();
      const at = document
        .querySelectorAll('.pdsu-summary > .pdsu-bar-seg')[1]
        ?.getBoundingClientRect();
      return shown === undefined || at === undefined
        ? null
        : {
            gap: at.top - shown.bottom,
            inside:
              shown.left >= 6 &&
              shown.right <= document.documentElement.clientWidth - 6,
          };
    });
    expect(placed?.gap).toBeGreaterThanOrEqual(0);
    expect(placed?.gap).toBeLessThanOrEqual(12);
    expect(placed?.inside).toBe(true);
    // A tap again starts the 2.5 s over.
    await session.page.waitForTimeout(2_000);
    await segment.tap();
    await session.page.waitForTimeout(1_000);
    expect(await tip(session.page)).not.toBeNull();
    await session.page.waitForTimeout(2_700);
    expect(await tip(session.page)).toBeNull();
    await session.close();
  });

  it('stay inside the screen at its edge, and go on a scroll', async () => {
    const {body, path} = artworkPage(VIEWS.multi, 971);
    const session = await run(browser, body, {
      path,
      posts: postsOf(971, [1]),
    });
    await session.page.locator('.pdsu-summary > .pdsu-bar-seg').first().tap();
    expect(await tip(session.page)).toBe(
      'Page 1 is not on Danbooru (other pages are)',
    );
    const left = await session.page.evaluate(
      () => document.querySelector('.pdsu-tip')?.getBoundingClientRect().left,
    );
    expect(left).toBeGreaterThanOrEqual(6);
    await session.page.evaluate(() => {
      window.scrollBy(0, 100);
    });
    await session.page.waitForTimeout(200);
    expect(await tip(session.page)).toBeNull();
    await session.close();
  });

  it('go when something else is touched', async () => {
    const {body, path} = artworkPage(VIEWS.multi, 973);
    const session = await run(browser, body, {path});
    await session.page.locator('.pdsu-summary > .pdsu-bar-seg').first().tap();
    expect(await tip(session.page)).not.toBeNull();
    await session.page.locator('.work-interactions-panel-item').last().tap();
    expect(await tip(session.page)).toBeNull();
    await session.close();
  });

  it('take a tap a little above or below a thin segment', async () => {
    const {body, path} = artworkPage(VIEWS.multi, 972);
    const session = await run(browser, body, {path});
    const hit = await session.page.evaluate(() => {
      const segment = document.querySelector('.pdsu-summary > .pdsu-bar-seg');
      const box = segment?.getBoundingClientRect();
      if (segment === null || box === undefined) {
        return [];
      }
      const x = box.left + box.width / 2;
      return [box.top - 8, box.bottom + 4].map(
        y => document.elementFromPoint(x, y) === segment,
      );
    });
    expect(hit).toEqual([true, true]);
    await session.close();
  });
});
