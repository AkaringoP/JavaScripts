import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru} from './danbooru-stub';
import {
  artworkIdOf,
  excerpt,
  renderNode,
  thumbnails,
  withArtworkId,
} from './fixtures';
import {launch, openPixiv, runUserscript} from './harness';
import type {StubReply} from './harness';
import {
  VIEWS,
  artworkPage,
  askedIds,
  freshAccount,
  nextGrid,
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

/** A list of `count` thumbnails, three to a row: 126 px a row. */
function longList(first: number, count: number): string {
  return touchList(
    thumbnails(excerpt('touch-list', 'one page, no badge'), first, count).html,
  );
}

/**
 * How many cells start within three screens below the screen, or above
 * that: those the script draws on when one comes near.
 */
async function withinReach(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      [...document.querySelectorAll('[data-pdsu-artwork]')].filter(
        cell => cell.getBoundingClientRect().top <= 4 * window.innerHeight,
      ).length,
  );
}

/** How many cells are marked, and how many of them have a bar. */
async function drawn(page: Page): Promise<{cells: number; bars: number}> {
  return page.evaluate(() => ({
    cells: document.querySelectorAll('[data-pdsu-artwork]').length,
    bars: document.querySelectorAll('[data-pdsu-artwork] > .pdsu-bar').length,
  }));
}

describe('a long list', () => {
  it('gets bars and buttons a few screens ahead only, the rest as they come near', async () => {
    // 60 rows: 7,560 px on a screen of 675.
    const session = await run(browser, longList(1000, 180));
    const atFirst = await drawn(session.page);
    expect(atFirst.cells).toBe(180);
    // The screen and three more below it: 21 rows of the 60.
    expect(atFirst.bars).toBe(63);
    expect(atFirst.bars).toBe(await withinReach(session.page));
    expect(await session.page.locator('.pdsu-upload').count()).toBe(
      atFirst.bars,
    );
    await session.page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
    });
    await session.page.waitForTimeout(800);
    const last = await session.page.evaluate(() => {
      const cells = [...document.querySelectorAll('[data-pdsu-artwork]')];
      return cells
        .slice(-3)
        .map(cell =>
          cell.querySelector(':scope > .pdsu-bar')?.getAttribute('data-state'),
        );
    });
    expect(last).toEqual(['missing', 'missing', 'missing']);
    // Those passed far above keep what they had; the middle was never near.
    const atLast = await drawn(session.page);
    expect(atLast.bars).toBeGreaterThan(atFirst.bars);
    expect(atLast.bars).toBeLessThan(180);
    await session.close();
  });

  it('runs no animation farther away', async () => {
    // Danbooru never answers: everything asked for stays "checking".
    const session = await run(browser, longList(2000, 180), {
      responder: async () => new Promise<StubReply>(() => undefined),
    });
    const pulsing = await session.page.evaluate(
      () => document.getAnimations().length,
    );
    const bars = (await drawn(session.page)).bars;
    expect(pulsing).toBe(bars);
    expect(pulsing).toBe(await withinReach(session.page));
    await session.close();
  });

  it('is asked for a few screens ahead only, in one request', async () => {
    const session = await run(browser, longList(3000, 180));
    expect(askedIds(session)).toHaveLength(await withinReach(session.page));
    expect(session.requests).toHaveLength(1);
    await session.close();
  });

  it('waits until a thumbnail is one screen away before it draws on the next few screens', async () => {
    const session = await run(browser, longList(3600, 180));
    const atFirst = (await drawn(session.page)).bars;
    // Where the first cell not drawn on is, from the top of the page.
    const next = await session.page.evaluate(() => {
      const waiting = [...document.querySelectorAll('[data-pdsu-artwork]')]
        .filter(cell => cell.querySelector(':scope > .pdsu-bar') === null)
        .map(cell => cell.getBoundingClientRect().top + window.scrollY);
      return Math.min(...waiting);
    });
    const scrollTo = async (top: number): Promise<void> => {
      await session.page.evaluate(y => {
        window.scrollTo(0, y);
      }, top);
      await session.page.waitForTimeout(600);
    };
    const screen = session.page.viewportSize()?.height ?? 0;
    // A little more than a screen below the screen: nothing happens.
    await scrollTo(next - 2 * screen - 20);
    expect((await drawn(session.page)).bars).toBe(atFirst);
    expect(session.requests).toHaveLength(1);
    // Within a screen: everything down to three screens below is drawn on.
    await scrollTo(next - 2 * screen + 20);
    const now = await drawn(session.page);
    expect(now.bars).toBeGreaterThan(atFirst);
    expect(now.bars).toBe(await withinReach(session.page));
    expect(session.requests).toHaveLength(2);
    await session.close();
  });

  it('is drawn on a few times a second, however fast it scrolls', async () => {
    // 200 rows. Each time the script draws, the browser lays the list out
    // again, the whole of it: pixiv's lists are one run of inline boxes.
    const session = await run(browser, longList(8000, 600));
    const bursts = await session.page.evaluate(async () => {
      let count = 0;
      new MutationObserver(records => {
        const drew = records.some(record =>
          [...record.addedNodes].some(
            node => node instanceof Element && node.matches('.pdsu-bar'),
          ),
        );
        count += drew ? 1 : 0;
      }).observe(document.body, {childList: true, subtree: true});
      // 4,000 px a second for two seconds: a row comes near every other
      // frame.
      const from = performance.now();
      await new Promise<void>(resolve => {
        const step = (): void => {
          const elapsed = performance.now() - from;
          window.scrollTo(0, elapsed * 4);
          if (elapsed < 2_000) {
            requestAnimationFrame(step);
          } else {
            resolve();
          }
        };
        requestAnimationFrame(step);
      });
      return count;
    });
    // 8,000 px in steps of two screens or more.
    expect(bursts).toBeGreaterThanOrEqual(3);
    expect(bursts).toBeLessThanOrEqual(8);
    await session.close();
  });
});

describe('a carousel', () => {
  it('is drawn on a few screens to the side, the rest as it scrolls', async () => {
    // Thirty items in a row that scrolls sideways, 169 px each.
    const items = thumbnails(
      excerpt('next-home', 'carousel item, loaded'),
      7000,
      30,
    ).html.replaceAll('<li ', '<li data-item ');
    const session = await run(
      browser,
      '<style>[data-item]{flex:none}</style>' +
        `<ul style="display:flex;overflow-x:auto;margin:0;padding:0;width:378px">${items}</ul>`,
    );
    // Those that start within 2,025 px of the screen's edge: 15.
    expect(askedIds(session)).toHaveLength(15);
    expect((await drawn(session.page)).bars).toBe(15);
    await session.page.evaluate(() => {
      document.querySelector('ul')?.scrollBy(1_500, 0);
    });
    await session.page.waitForTimeout(800);
    expect((await drawn(session.page)).bars).toBeGreaterThan(15);
    await session.close();
  });
});

describe('keeping the page as it is', () => {
  it('updates a bar in place when its picture arrives', async () => {
    const lazy = excerpt(
      'next-grid',
      'not loaded yet: a figure in place of the img',
    );
    const html = renderNode(withArtworkId(lazy, artworkIdOf(lazy), '4001'));
    const session = await run(browser, nextGrid(html));
    // Marks the elements drawn, to tell them from new ones later.
    await session.page.evaluate(() => {
      for (const own of document.querySelectorAll('.pdsu-bar, .pdsu-upload')) {
        own.setAttribute('data-kept', '');
      }
      const figure = document.querySelector('[data-pdsu-artwork] figure');
      const img = document.createElement('img');
      img.src =
        'https://i.pximg.net/c/250x250_80_a2/img-master/img/2000/01/01/00/00/09/4001_p0_square1200.jpg';
      img.style.cssText =
        'position:absolute;left:0;top:0;width:126px;height:126px';
      figure?.replaceWith(img);
    });
    await session.page.waitForTimeout(800);
    const same = await session.page.evaluate(() => [
      document.querySelector('.pdsu-bar')?.hasAttribute('data-kept'),
      document.querySelector('.pdsu-upload')?.hasAttribute('data-kept'),
      document.querySelectorAll('.pdsu-bar').length,
    ]);
    expect(same).toEqual([true, true, 1]);
    await session.close();
  });

  it('puts a bar back at once when the page takes it away', async () => {
    const session = await run(browser, longList(4100, 6));
    await session.page.evaluate(() => {
      document.querySelector('.pdsu-bar')?.remove();
      document.querySelector('.pdsu-upload')?.remove();
    });
    // Well within the 2 s of the poll.
    await session.page.waitForTimeout(500);
    expect(await drawn(session.page)).toEqual({cells: 6, bars: 6});
    expect(await session.page.locator('.pdsu-upload').count()).toBe(6);
    await session.close();
  });
});

describe('what the page does to its links', () => {
  it('draws again on a list the page took out and put back', async () => {
    const session = await run(browser, longList(4200, 6));
    await session.page.evaluate(async () => {
      const list = document.querySelector('.works-grid-list');
      const parent = list?.parentNode;
      list?.remove();
      await new Promise(resolve => setTimeout(resolve, 400));
      if (list !== null) {
        parent?.append(list);
      }
    });
    await session.page.waitForTimeout(800);
    expect(await drawn(session.page)).toEqual({cells: 6, bars: 6});
    expect(await session.page.locator('.pdsu-upload').count()).toBe(6);
    // Known already: nothing is asked again.
    expect(session.requests).toHaveLength(1);
    await session.close();
  });

  it('takes a link as a thumbnail once it gets its picture', async () => {
    const session = await run(browser, longList(4300, 3));
    // A link with a title only, as under a carousel item: no thumbnail.
    await session.page.evaluate(() => {
      const link = document.createElement('a');
      link.href = '/artworks/4399';
      link.id = 'late';
      link.textContent = 'title';
      link.style.cssText = 'display:block;position:relative;width:126px';
      document.body.append(link);
    });
    await session.page.waitForTimeout(500);
    expect((await drawn(session.page)).cells).toBe(3);
    await session.page.evaluate(() => {
      const img = document.createElement('img');
      img.src =
        'https://i.pximg.net/c/250x250_80_a2/img-master/img/2000/01/01/00/00/09/4399_p0_square1200.jpg';
      img.style.cssText = 'display:block;width:126px;height:126px';
      document.querySelector('#late')?.replaceChildren(img);
    });
    await session.page.waitForTimeout(800);
    expect(await drawn(session.page)).toEqual({cells: 4, bars: 4});
    expect(askedIds(session)).toContain('4399');
    await session.close();
  });

  it('stops taking a link as a thumbnail when it points elsewhere', async () => {
    const session = await run(browser, longList(4400, 3));
    await session.page.evaluate(() => {
      document.querySelector('.works-item a')?.setAttribute('href', '/users/1');
    });
    await session.page.waitForTimeout(500);
    expect(await drawn(session.page)).toEqual({cells: 2, bars: 2});
    expect(await session.page.locator('.pdsu-upload').count()).toBe(2);
    await session.close();
  });
});

describe('a long session', () => {
  it('asks nothing on the way back to a list it has seen (M5)', async () => {
    const list = longList(5000, 6);
    const view = artworkPage(VIEWS.single, 5900);
    const session = await run(browser, list);
    expect(session.requests).toHaveLength(1);
    // The touch app moves to an artwork in the page: the list goes, the
    // artwork's view comes.
    await session.page.evaluate(html => {
      history.pushState(null, '', '/artworks/5900');
      document.body.innerHTML = html;
    }, view.body);
    await session.page.waitForTimeout(800);
    expect(session.requests).toHaveLength(2);
    // And back: the list is drawn anew, with new elements.
    await session.page.evaluate(html => {
      history.pushState(null, '', '/bookmark_new_illust.php');
      document.body.innerHTML = html;
    }, list);
    await session.page.waitForTimeout(800);
    expect(session.requests).toHaveLength(2);
    const states = await session.page.$$eval(
      '[data-pdsu-artwork] > .pdsu-bar',
      bars => bars.map(bar => bar.getAttribute('data-state')),
    );
    expect(states).toEqual(Array<string>(6).fill('missing'));
    await session.close();
  });

  it('keeps no timer but its poll when there is nothing to do', async () => {
    const session = await openPixiv(browser, {
      path: '/bookmark_new_illust.php',
      body: longList(6000, 180),
      store: freshAccount(),
      responder: request => ({
        kind: 'reply',
        ...answerDanbooru(request.url, {posts: []}),
      }),
    });
    // Counts the timers the script has running.
    await session.page.evaluate(`(() => {
      const running = {timeouts: new Set(), intervals: new Set()};
      const {setTimeout, clearTimeout, setInterval, clearInterval} = window;
      window.setTimeout = (handler, delay, ...rest) => {
        const id = setTimeout(() => {
          running.timeouts.delete(id);
          handler(...rest);
        }, delay);
        running.timeouts.add(id);
        return id;
      };
      window.clearTimeout = id => {
        running.timeouts.delete(id);
        clearTimeout(id);
      };
      window.setInterval = (handler, delay, ...rest) => {
        const id = setInterval(handler, delay, ...rest);
        running.intervals.add(id);
        return id;
      };
      window.clearInterval = id => {
        running.intervals.delete(id);
        clearInterval(id);
      };
      window.pdsuTimers = () => [running.timeouts.size, running.intervals.size];
    })()`);
    await runUserscript(session);
    await session.page.waitForTimeout(1500);
    expect(await session.page.evaluate('window.pdsuTimers()')).toEqual([0, 1]);
    // Scrolling by itself starts none that stays.
    await session.page.evaluate(() => {
      window.scrollBy(0, 300);
    });
    await session.page.waitForTimeout(1500);
    expect(await session.page.evaluate('window.pdsuTimers()')).toEqual([0, 1]);
    await session.close();
  });
});
