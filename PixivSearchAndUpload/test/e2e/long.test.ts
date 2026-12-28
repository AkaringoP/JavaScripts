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
  postsOf,
  reload,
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

/** A list of `count` thumbnails, three to a row: 126 px a row. */
function longList(first: number, count: number): string {
  return touchList(
    thumbnails(excerpt('touch-list', 'one page, no badge'), first, count).html,
  );
}

/**
 * How many cells start within five screens below the screen, or above
 * that: those the script draws on when one comes near.
 */
async function withinReach(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      [...document.querySelectorAll('[data-pdsu-artwork]')].filter(
        cell => cell.getBoundingClientRect().top <= 6 * window.innerHeight,
      ).length,
  );
}

/**
 * How many cells are on the screen or within half a screen of it: those
 * drawn on at once, before their answer.
 */
async function closeBy(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      [...document.querySelectorAll('[data-pdsu-artwork]')].filter(cell => {
        const {top, bottom} = cell.getBoundingClientRect();
        return (
          bottom >= -0.5 * window.innerHeight && top <= 1.5 * window.innerHeight
        );
      }).length,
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
    // 100 rows of 131 px on a screen of 675.
    const session = await run(browser, longList(1000, 300));
    const atFirst = await drawn(session.page);
    expect(atFirst.cells).toBe(300);
    // The screen and five more below it: 31 rows of the 100.
    expect(atFirst.bars).toBe(93);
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
    expect(atLast.bars).toBeLessThan(300);
    await session.close();
  });

  it('runs no animation while it waits for Danbooru', async () => {
    // Danbooru never answers: everything asked for stays "checking". A
    // pulse started on each thumbnail that comes near was the largest
    // single cost of the script on a scrolling list.
    const session = await run(browser, longList(2000, 180), {
      responder: async () => new Promise<StubReply>(() => undefined),
    });
    const waiting = await session.page.evaluate(() => ({
      checking: document.querySelectorAll(
        '.pdsu-bar > .pdsu-bar-seg[data-state="checking"]',
      ).length,
      animations: document.getAnimations().length,
    }));
    // Only those close to the screen are drawn on before their answer.
    expect(waiting.checking).toBe(await closeBy(session.page));
    expect(waiting.animations).toBe(0);
    await session.close();
  });

  it('draws on a thumbnail far from the screen only once its answer is there', async () => {
    let release: (reply: StubReply) => void = () => undefined;
    const held = new Promise<StubReply>(resolve => {
      release = resolve;
    });
    const session = await run(browser, longList(2400, 180), {
      responder: async () => held,
    });
    const close = await closeBy(session.page);
    const reach = await withinReach(session.page);
    expect(close).toBeLessThan(reach);
    // Asked for all within reach; drawn on those close by only.
    expect(askedIds(session)).toHaveLength(reach);
    expect((await drawn(session.page)).bars).toBe(close);
    expect(await session.page.locator('.pdsu-upload').count()).toBe(close);
    release({
      kind: 'reply',
      ...answerDanbooru('https://danbooru.donmai.us/posts.json?tags=pixiv:1', {
        posts: [],
      }),
    });
    await session.page.waitForTimeout(400);
    const states = await session.page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '[data-pdsu-artwork] > .pdsu-bar > .pdsu-bar-seg',
        ),
      ].map(segment => segment.getAttribute('data-state')),
    );
    expect(states).toHaveLength(reach);
    expect(new Set(states)).toEqual(new Set(['missing']));
    expect(await session.page.locator('.pdsu-upload').count()).toBe(reach);
    await session.close();
  });

  it('draws on a thumbnail whose answer is late once it comes close to the screen', async () => {
    const session = await run(browser, longList(2600, 180), {
      responder: async () => new Promise<StubReply>(() => undefined),
    });
    const atFirst = (await drawn(session.page)).bars;
    expect(atFirst).toBe(await closeBy(session.page));
    // Two rows on: the next rows come within half a screen.
    await session.page.evaluate(() => {
      window.scrollBy(0, 262);
    });
    await session.page.waitForTimeout(500);
    const now = (await drawn(session.page)).bars;
    expect(now).toBeGreaterThan(atFirst);
    // Those passed keep their bars.
    expect(now).toBeGreaterThanOrEqual(await closeBy(session.page));
    expect(now).toBeLessThan(await withinReach(session.page));
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('pulses on a page loaded again only where the thumbnails are close to the screen', async () => {
    let answers = true;
    const session = await run(browser, longList(2900, 120), {
      responder: async request =>
        answers
          ? {kind: 'reply', ...answerDanbooru(request.url, {posts: []})}
          : // Never answers.
            new Promise<StubReply>(() => undefined),
    });
    await session.page.waitForTimeout(2_000);
    answers = false;
    await reload(session);
    const close = await closeBy(session.page);
    expect(close).toBeLessThan(await withinReach(session.page));
    expect(
      await session.page
        .locator('.pdsu-bar[data-rechecking][data-state="missing"]')
        .count(),
    ).toBe(close);
    expect(await session.page.locator('.pdsu-bar').count()).toBe(close);
    await session.close();
  });

  it('draws on the thumbnails far from the screen when their lookup fails, as failed', async () => {
    const session = await run(browser, longList(2800, 180), {
      responder: () => ({kind: 'reply', status: 404, body: ''}),
    });
    await session.page.waitForTimeout(300);
    const states = await session.page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '[data-pdsu-artwork] > .pdsu-bar > .pdsu-bar-seg',
        ),
      ].map(segment => segment.getAttribute('data-state')),
    );
    expect(states).toHaveLength(await withinReach(session.page));
    expect(new Set(states)).toEqual(new Set(['failed']));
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
    // Within a screen: everything down to five screens below is drawn on.
    await scrollTo(next - 2 * screen + 20);
    const now = await drawn(session.page);
    expect(now.bars).toBeGreaterThan(atFirst);
    expect(now.bars).toBe(await withinReach(session.page));
    expect(session.requests).toHaveLength(2);
    await session.close();
  });

  it('draws on thumbnails that move up when what was above them goes', async () => {
    // Six screens of something else above the list: no thumbnail is near.
    const session = await run(
      browser,
      `<div data-above style="height:4050px"></div>${longList(6500, 300)}`,
    );
    expect((await drawn(session.page)).bars).toBe(0);
    expect(session.requests).toHaveLength(0);
    // The list moves up under the places the script remembers.
    await session.page.evaluate(() => {
      document.querySelector('[data-above]')?.remove();
    });
    await session.page.waitForTimeout(600);
    const now = await drawn(session.page);
    expect(now.bars).toBe(93);
    expect(now.bars).toBe(await withinReach(session.page));
    await session.close();
  });

  it('leaves a thumbnail far down alone when its artwork is answered for one near the screen', async () => {
    // The first artwork again at the end of 100 rows.
    const node = excerpt('touch-list', 'one page, no badge');
    const again = renderNode(withArtworkId(node, artworkIdOf(node), '6700'));
    const session = await run(
      browser,
      touchList(thumbnails(node, 6700, 299).html + again),
    );
    const states = async (): Promise<(string | null)[]> =>
      session.page.$$eval('[data-pdsu-artwork="6700"]', cells =>
        cells.map(
          cell =>
            cell
              .querySelector(':scope > .pdsu-bar')
              ?.getAttribute('data-state') ?? null,
        ),
      );
    expect(await states()).toEqual(['missing', null]);
    await session.page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
    });
    await session.page.waitForTimeout(800);
    // Drawn from what is known: the artwork is not asked for again.
    expect(await states()).toEqual(['missing', 'missing']);
    expect(askedIds(session).filter(id => id === '6700')).toHaveLength(1);
    await session.close();
  });

  it('looks up what was flung past once the page is back at it', async () => {
    const session = await openPixiv(browser, {
      path: '/bookmark_new_illust.php',
      body: longList(6800, 300),
      store: freshAccount(),
      responder: request => ({
        kind: 'reply',
        ...answerDanbooru(request.url, {posts: []}),
      }),
    });
    // The page jumps to its end as soon as the script has drawn, before
    // the lookup goes out: by then the first rows are out of range.
    await session.page.evaluate(() => {
      const observer = new MutationObserver(() => {
        if (document.querySelector('.pdsu-bar') !== null) {
          observer.disconnect();
          window.scrollTo(0, document.body.scrollHeight);
        }
      });
      observer.observe(document.body, {childList: true, subtree: true});
    });
    await runUserscript(session);
    await session.page.waitForTimeout(1_000);
    const first = async (): Promise<string | null> =>
      session.page
        .locator('[data-pdsu-artwork="6800"] > .pdsu-bar')
        .getAttribute('data-state');
    expect(await first()).toBe('checking');
    expect(askedIds(session)).not.toContain('6800');
    await session.page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await session.page.waitForTimeout(800);
    expect(await first()).toBe('missing');
    expect(askedIds(session)).toContain('6800');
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
    // 8,000 px in steps of four screens or more.
    expect(bursts).toBeGreaterThanOrEqual(2);
    expect(bursts).toBeLessThanOrEqual(4);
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
    // Those that start within 3,375 px of the screen's edge: 23.
    expect(askedIds(session)).toHaveLength(23);
    expect((await drawn(session.page)).bars).toBe(23);
    await session.page.evaluate(() => {
      document.querySelector('ul')?.scrollBy(3_000, 0);
    });
    await session.page.waitForTimeout(800);
    expect((await drawn(session.page)).bars).toBeGreaterThan(23);
    await session.close();
  });
});

describe('a carousel above a list', () => {
  it('is followed as it scrolls, though thumbnails of the list are nearer than its next ones', async () => {
    const items = thumbnails(
      excerpt('next-home', 'carousel item, loaded'),
      7100,
      30,
    ).html.replaceAll('<li ', '<li data-item ');
    const session = await run(
      browser,
      '<style>[data-item]{flex:none}</style>' +
        `<ul data-carousel style="display:flex;overflow-x:auto;margin:0;padding:0 0 0 34px;width:344px">${items}</ul>${longList(
          7200,
          150,
        )}`,
    );
    // How far the nearest cell not drawn on is: in the carousel, to the
    // side of the screen, and in the list, below it.
    const nearest = await session.page.evaluate(() => {
      const waiting = [
        ...document.querySelectorAll('[data-pdsu-artwork]'),
      ].filter(cell => cell.querySelector(':scope > .pdsu-bar') === null);
      const gaps = (inside: boolean): number[] =>
        waiting
          .filter(cell => (cell.closest('[data-carousel]') !== null) === inside)
          .map(cell => {
            const box = cell.getBoundingClientRect();
            return inside
              ? box.left - window.innerWidth
              : box.top - window.innerHeight;
          });
      return {
        carousel: Math.min(...gaps(true)),
        list: Math.min(...gaps(false)),
      };
    });
    expect(nearest.list).toBeLessThan(nearest.carousel);
    const inCarousel = session.page.locator('[data-carousel] .pdsu-bar');
    const before = await inCarousel.count();
    expect(before).toBeLessThan(30);
    await session.page.evaluate(() => {
      document.querySelector('[data-carousel]')?.scrollBy(3_000, 0);
    });
    await session.page.waitForTimeout(800);
    expect(await inCarousel.count()).toBeGreaterThan(before);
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

  it('does not scan the page again for what it drew itself', async () => {
    // 100 rows: the script drew on the first 31.
    const session = await run(browser, longList(6200, 300));
    const before = (await drawn(session.page)).bars;
    // A hidden tab has no poll: a scan from here on is one the script's
    // own bars and buttons set off.
    await setShown(session.page, false);
    await session.page.evaluate(`(() => {
      const original = Document.prototype.querySelectorAll;
      window.pdsuScans = 0;
      Document.prototype.querySelectorAll = function (selector) {
        window.pdsuScans += String(selector).includes('/artworks/') ? 1 : 0;
        return original.call(this, selector);
      };
    })()`);
    await session.page.evaluate(() => {
      window.scrollTo(0, 3_500);
    });
    await session.page.waitForTimeout(600);
    expect((await drawn(session.page)).bars).toBeGreaterThan(before);
    expect(await session.page.evaluate('window.pdsuScans')).toBe(0);
    await session.close();
  });

  it('does not scan the page again for what it changes in its own elements', async () => {
    let release: (reply: StubReply) => void = () => undefined;
    const held = new Promise<StubReply>(resolve => {
      release = resolve;
    });
    const {body, path} = zoomViewer(6900);
    const session = await run(browser, body, {
      path,
      responder: async () => held,
    });
    await setShown(session.page, false);
    await session.page.evaluate(`(() => {
      const original = Document.prototype.querySelectorAll;
      window.pdsuScans = 0;
      Document.prototype.querySelectorAll = function (selector) {
        window.pdsuScans += String(selector).includes('/artworks/') ? 1 : 0;
        return original.call(this, selector);
      };
    })()`);
    // The answer gives the round button an address: a change of "href",
    // which the scanner watches for in pixiv's links.
    release({
      kind: 'reply',
      ...answerDanbooru(session.requests[0]?.url ?? '', {
        posts: postsOf(6900, [0]),
      }),
    });
    await session.page.waitForTimeout(500);
    expect(
      await session.page.locator('.pdsu-fixed').getAttribute('href'),
    ).toContain('/posts/');
    expect(await session.page.evaluate('window.pdsuScans')).toBe(0);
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
    // Past the one write of the answers for the other tabs, 2 s after them.
    await session.page.waitForTimeout(2800);
    expect(await session.page.evaluate('window.pdsuTimers()')).toEqual([0, 1]);
    // Scrolling by itself starts none that stays.
    await session.page.evaluate(() => {
      window.scrollBy(0, 300);
    });
    await session.page.waitForTimeout(2800);
    expect(await session.page.evaluate('window.pdsuTimers()')).toEqual([0, 1]);
    await session.close();
  });
});
