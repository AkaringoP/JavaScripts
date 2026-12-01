import type {Browser} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru, pixivPost, pixivSource} from './danbooru-stub';
import {
  artworkIdOf,
  dateOf,
  excerpt,
  renderNode,
  thumbnails,
  withArtworkId,
} from './fixtures';
import {FIREFOX_PHONE, launch, openPixiv, runUserscript} from './harness';
import type {Profile} from './harness';
import {
  LAYOUTS,
  askedIds,
  byText,
  markedIds,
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

describe('the scan', () => {
  it.each(LAYOUTS)('finds each thumbnail once: $name (M13)', async layout => {
    const session = await run(browser, layout.body);
    expect(await markedIds(session.page)).toEqual(layout.ids);
    expect(askedIds(session).sort(byText)).toEqual(
      [...new Set(layout.ids)].sort(byText),
    );
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it.each(LAYOUTS)(
    'marks a positioned box the size of the picture: $name',
    async layout => {
      const session = await run(browser, layout.body);
      const mismatches = await session.page.$$eval(
        '[data-pdsu-artwork]',
        cells =>
          cells.flatMap(cell => {
            const picture =
              cell.querySelector('img[src*="i.pximg.net"]') ??
              cell.querySelector('img[src^="data:"]') ??
              cell.querySelector('figure');
            if (picture === null) {
              return ['no picture in the cell'];
            }
            const a = cell.getBoundingClientRect();
            const b = picture.getBoundingClientRect();
            const off = [
              a.left - b.left,
              a.top - b.top,
              a.width - b.width,
              a.height - b.height,
            ];
            const position = getComputedStyle(cell).position;
            return off.some(d => Math.abs(d) > 1) || position === 'static'
              ? [`${position} ${off.map(Math.round).join(',')}`]
              : [];
          }),
      );
      expect(await markedIds(session.page)).toHaveLength(layout.ids.length);
      expect(mismatches).toEqual([]);
      await session.close();
    },
  );

  it('finds the same thumbnails with the phone held sideways (M12)', async () => {
    const layout = LAYOUTS[0];
    if (layout === undefined) {
      throw new Error('no layout');
    }
    const sideways: Profile = {
      ...FIREFOX_PHONE,
      name: 'Firefox for Android, sideways',
      context: {...FIREFOX_PHONE.context, viewport: {width: 844, height: 390}},
    };
    const session = await run(browser, layout.body, {profile: sideways});
    expect(await markedIds(session.page)).toEqual(layout.ids);
    await session.close();
  });

  it('ignores links that show no artwork picture (M11)', async () => {
    // The carousel item links its title to the artwork (no picture) and its
    // user icon to the user (a profile image whose number is the user's).
    const carousel = excerpt('next-home', 'carousel item, loaded');
    const session = await run(browser, renderNode(carousel));
    expect(askedIds(session)).toEqual(['100000007']);
    expect(await markedIds(session.page)).toEqual(['100000007']);
    await session.close();
  });

  it("is not misled by the other userscripts' buttons and bars (M18)", async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      300,
      6,
    );
    const session = await run(browser, touchList(html));
    await session.page.evaluate(() => {
      for (const cell of document.querySelectorAll('.works-item > div')) {
        // Upload To Danbooru's button: a link to Danbooru carrying the artwork.
        const button = document.createElement('a');
        button.className =
          'ex-utb-upload-button ex-utb-upload-button-absolute ex-utb-upload-button-bottom-left';
        const link = cell.querySelector('a');
        button.href = `https://danbooru.donmai.us/uploads/new?url=${encodeURIComponent(link?.href ?? '')}`;
        const icon = document.createElement('img');
        icon.className = 'ex-utb-upload-button-icon';
        icon.src = 'data:image/png;base64,AAAA';
        button.append(icon);
        cell.prepend(button);
        link?.setAttribute('ex-utb', '');
        // The pixiv Mod's bar and mark.
        const bar = document.createElement('div');
        bar.className = 'pisas-dummydiv pisas-mobile-bar-abs';
        cell.querySelector('.thumbnail')?.append(bar);
        cell.querySelector('img.thumb')?.setAttribute('pisas', 'done');
      }
    });
    await session.page.waitForTimeout(2500);
    expect(await markedIds(session.page)).toEqual(ids);
    expect(askedIds(session).sort(byText)).toEqual([...ids].sort(byText));
    await session.close();
  });

  it('tells the pages of the artwork shown from the thumbnails below', async () => {
    const pages = excerpt('touch-artwork-pages', 'the pages');
    const one = excerpt('touch-list', 'one page, no badge');
    const related = thumbnails(one, 400, 3);
    // The artist's other works list the artwork shown too: that thumbnail
    // is one like the others, and stands for the whole work.
    const itself = thumbnails(one, 100000001, 1);
    const session = await run(
      browser,
      renderNode(pages) + touchList(related.html + itself.html),
      {
        path: '/artworks/100000001',
      },
    );
    expect(await markedIds(session.page)).toEqual([
      ...Array<string>(4).fill('100000001'),
      ...related.ids,
      '100000001',
    ]);
    const own = await session.page.evaluate(() => {
      const cell = document.querySelector(
        '.works-grid-list [data-pdsu-artwork="100000001"]',
      );
      const button = cell?.querySelector(':scope > .pdsu-upload');
      button?.dispatchEvent(new PointerEvent('pointerdown'));
      return {
        bar: cell
          ?.querySelector(':scope > .pdsu-bar')
          ?.getAttribute('aria-label'),
        segments: cell?.querySelectorAll(':scope > .pdsu-bar > .pdsu-bar-seg')
          .length,
        uploads: new URL(button?.getAttribute('href') ?? 'x:').searchParams.get(
          'url',
        ),
      };
    });
    expect(own).toEqual({
      bar: 'Not on Danbooru',
      segments: 1,
      uploads: 'https://www.pixiv.net/artworks/100000001',
    });
    // The related works sit under the pages, two screens down: looked up
    // with the artwork, in one request.
    expect(askedIds(session).sort(byText)).toEqual(
      ['100000001', ...related.ids].sort(byText),
    );
    expect(session.requests).toHaveLength(1);
    await session.close();
  });
});

describe('reused and added thumbnails', () => {
  it('looks a reused thumbnail up as the artwork it shows now', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      500,
      3,
    );
    const session = await run(browser, touchList(html));
    // pixiv's touch app moves between artworks in the page and keeps the
    // elements: the first cell now shows artwork 999.
    await session.page.evaluate(() => {
      const item = document.querySelector('.works-item');
      item?.setAttribute('data-tx', '999');
      const link = item?.querySelector('a');
      link?.setAttribute('href', '/artworks/999');
      const img = item?.querySelector('img.thumb');
      img?.setAttribute(
        'src',
        img.getAttribute('src')?.replace(/\/\d+_p0/, '/999_p0') ?? '',
      );
    });
    await session.page.waitForTimeout(800);
    expect(await markedIds(session.page)).toEqual(['999', ids[1], ids[2]]);
    expect(askedIds(session).sort(byText)).toEqual(
      [...ids, '999'].sort(byText),
    );
    await session.close();
  });

  it('keeps a reused thumbnail while its picture catches up with its link', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      550,
      2,
    );
    const session = await run(browser, touchList(html));
    // The link changes first; the picture follows later.
    await session.page.evaluate(() => {
      const item = document.querySelector('.works-item');
      item?.setAttribute('data-tx', '998');
      item?.querySelector('a')?.setAttribute('href', '/artworks/998');
    });
    await session.page.waitForTimeout(800);
    expect(await markedIds(session.page)).toEqual(['998', ids[1]]);
    expect(askedIds(session).sort(byText)).toEqual(
      [...ids, '998'].sort(byText),
    );
    await session.close();
  });

  it('looks thumbnails added later up, as the list grows', async () => {
    const node = excerpt('touch-list', 'one page, no badge');
    const first = thumbnails(node, 600, 3);
    const more = thumbnails(node, 700, 3);
    const session = await run(browser, touchList(first.html));
    await session.page.evaluate(html => {
      document
        .querySelector('.works-grid-list span')
        ?.insertAdjacentHTML('beforeend', html);
    }, more.html);
    await session.page.waitForTimeout(800);
    expect(await markedIds(session.page)).toEqual([...first.ids, ...more.ids]);
    expect(askedIds(session).sort(byText)).toEqual(
      [...first.ids, ...more.ids].sort(byText),
    );
    await session.close();
  });

  it('keeps the same cell when the picture replaces its placeholder', async () => {
    const lazy = excerpt(
      'touch-list-ranking',
      'not loaded yet: img.thumb holds a data: placeholder',
    );
    const session = await run(
      browser,
      touchList(renderNode(withArtworkId(lazy, artworkIdOf(lazy), '900'))),
    );
    await session.page.evaluate(() => {
      const cell = document.querySelector('[data-pdsu-artwork]');
      cell?.setAttribute('data-test-cell', '');
      document
        .querySelector('img.thumb')
        ?.setAttribute(
          'src',
          'https://i.pximg.net/c/540x540_70/img-master/img/2000/01/01/00/00/01/900_p0_square1200.jpg',
        );
    });
    await session.page.waitForTimeout(800);
    const same = await session.page.$$eval('[data-pdsu-artwork]', cells =>
      cells.map(cell => cell.hasAttribute('data-test-cell')),
    );
    expect(same).toEqual([true]);
    expect(session.requests).toHaveLength(1);
    await session.close();
  });

  it('keeps one lookup when a placeholder turns into the picture', async () => {
    const lazy = excerpt(
      'next-grid',
      'not loaded yet: a figure in place of the img',
    );
    const session = await run(
      browser,
      nextGrid(renderNode(withArtworkId(lazy, artworkIdOf(lazy), '800'))),
    );
    expect(await markedIds(session.page)).toEqual(['800']);
    await session.page.evaluate(() => {
      const figure = document.querySelector('[data-pdsu-artwork] figure');
      const img = document.createElement('img');
      img.src =
        'https://i.pximg.net/c/250x250_80_a2/img-master/img/2000/01/01/00/00/01/800_p0_square1200.jpg';
      img.style.cssText =
        'position:absolute;left:0;top:0;width:126px;height:126px';
      figure?.replaceWith(img);
    });
    await session.page.waitForTimeout(800);
    expect(await markedIds(session.page)).toEqual(['800']);
    expect(session.requests).toHaveLength(1);
    await session.close();
  });
});

describe('what is looked up when', () => {
  it('asks for thumbnails near the screen first, the rest as they come near', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      1000,
      120,
    );
    const session = await run(browser, touchList(html));
    // The screen and five more below it.
    const near = await session.page.$$eval('[data-pdsu-artwork]', cells =>
      cells
        .filter(
          cell => cell.getBoundingClientRect().top < 6 * window.innerHeight,
        )
        .map(cell => cell.getAttribute('data-pdsu-artwork') ?? ''),
    );
    expect(near.length).toBeLessThan(ids.length);
    expect(askedIds(session).sort(byText)).toEqual([...near].sort(byText));
    // Scrolling down the list, half a screen at a time.
    for (let step = 0; step < 12; step += 1) {
      await session.page.evaluate(() => {
        window.scrollBy(0, window.innerHeight / 2);
      });
      await session.page.waitForTimeout(400);
    }
    expect(askedIds(session).sort(byText)).toEqual([...ids].sort(byText));
    // One request for each stretch of a few screens, not one per scroll.
    expect(session.requests.length).toBeLessThanOrEqual(4);
    await session.close();
  });

  it('shows the answer of each lookup on its thumbnail', async () => {
    const node = excerpt('touch-list', 'one page, no badge');
    const {html, ids} = thumbnails(node, 1100, 3);
    // A post of the version the thumbnail shows.
    const id = Number(ids[0]);
    const posts = [
      pixivPost(1, id, 0, {source: pixivSource(id, 0, dateOf(node) ?? '')}),
    ];
    const session = await run(browser, touchList(html), {posts});
    const states = await session.page.$$eval('[data-pdsu-artwork]', cells =>
      cells.map(cell =>
        cell.querySelector('.pdsu-bar')?.getAttribute('data-state'),
      ),
    );
    expect(states).toEqual(['found', 'missing', 'missing']);
    await session.close();
  });

  it('sends nothing from a tab that is not shown, and starts when shown (M4)', async () => {
    const {html, ids} = thumbnails(
      excerpt('touch-list', 'one page, no badge'),
      1200,
      3,
    );
    const site = {posts: []};
    const session = await openPixiv(browser, {
      body: touchList(html),
      path: '/bookmark_new_illust.php',
      responder: request => ({
        kind: 'reply',
        ...answerDanbooru(request.url, site),
      }),
    });
    await session.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
    });
    await runUserscript(session);
    await session.page.waitForTimeout(1500);
    expect(session.requests).toEqual([]);
    await session.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await session.page.waitForTimeout(800);
    expect(askedIds(session).sort(byText)).toEqual([...ids].sort(byText));
    await session.close();
  });
});
