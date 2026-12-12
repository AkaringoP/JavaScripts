import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru, pixivPost, pixivSource} from './danbooru-stub';
import type {StubPost} from './danbooru-stub';
import {
  artworkIdOf,
  dateOf,
  excerpt,
  renderNode,
  withArtworkId,
} from './fixtures';
import type {FixtureNode} from './fixtures';
import {launch} from './harness';
import type {StubReply} from './harness';
import {LAYOUTS, markedIds, nextGrid, run, touchList} from './pages';

let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

/** What the bar of each marked cell shows, in page order. */
interface BarState {
  readonly id: string;
  readonly state: string | null;
  readonly label: string | null;
}

/** Reads the bars of the marked cells. */
async function bars(session: {readonly page: Page}): Promise<BarState[]> {
  return session.page.$$eval('[data-pdsu-artwork]', cells =>
    cells.map(cell => {
      const bar = cell.querySelector(':scope > .pdsu-bar');
      return {
        id: cell.getAttribute('data-pdsu-artwork') ?? '',
        state: bar?.getAttribute('data-state') ?? null,
        label: bar?.getAttribute('aria-label') ?? null,
      };
    }),
  );
}

/** An excerpt as artwork `id`, and the date its picture shows. */
function as(node: FixtureNode, id: number): {html: string; date: string} {
  const date = dateOf(node);
  if (date === null) {
    throw new Error('the excerpt shows no dated picture');
  }
  return {
    html: renderNode(withArtworkId(node, artworkIdOf(node), String(id))),
    date,
  };
}

/** A copy of a node in which the elements of a class hold nothing. */
function withoutChildrenOf(node: FixtureNode, className: string): FixtureNode {
  if (node.a?.['class'] === className) {
    return {...node, c: []};
  }
  return node.c === undefined
    ? node
    : {...node, c: node.c.map(child => withoutChildrenOf(child, className))};
}

/** A post of a page of artwork id, of the given revision. */
function postOf(
  postId: number,
  id: number,
  page: number,
  date: string,
): StubPost {
  return pixivPost(postId, id, page, {source: pixivSource(id, page, date)});
}

describe('the bars', () => {
  it.each(LAYOUTS)(
    'draws a thin strip along the bottom edge of each cell: $name',
    async layout => {
      const session = await run(browser, layout.body);
      const problems = await session.page.evaluate(() => {
        const found: string[] = [];
        for (const cell of document.querySelectorAll('[data-pdsu-artwork]')) {
          const own = cell.querySelectorAll(':scope > .pdsu-bar');
          if (own.length !== 1) {
            found.push(`${String(own.length)} bars`);
            continue;
          }
          // A thumbnail stands for its whole work, in one segment.
          if (own[0]?.children.length !== 1) {
            found.push(`${String(own[0]?.children.length)} segments`);
          }
          const bar = own[0]?.getBoundingClientRect();
          const segment = own[0]?.firstElementChild?.getBoundingClientRect();
          const box = cell.getBoundingClientRect();
          if (bar === undefined || segment === undefined) {
            continue;
          }
          // Flush with the edge, the cell's whole width, and no more than
          // 8px of the picture: the strip the old script drew there was 4.
          const flush =
            Math.abs(bar.left - box.left) <= 1 &&
            Math.abs(bar.right - box.right) <= 1 &&
            Math.abs(bar.bottom - box.bottom) <= 1;
          if (!flush || box.bottom - bar.top > 8 || segment.height < 4) {
            found.push(`bar ${JSON.stringify(bar)} in ${JSON.stringify(box)}`);
          }
        }
        return found;
      });
      expect(await markedIds(session.page)).toHaveLength(layout.ids.length);
      expect(problems).toEqual([]);
      expect(session.errors).toEqual([]);
      await session.close();
    },
  );

  it('takes no taps: they reach the thumbnail', async () => {
    const layout = LAYOUTS[0];
    if (layout === undefined) {
      throw new Error('no layout');
    }
    const session = await run(browser, layout.body);
    const hits = await session.page.$$eval('.pdsu-bar', all =>
      all.map(bar => {
        const r = bar.getBoundingClientRect();
        const hit = document.elementFromPoint(
          r.left + r.width / 2,
          r.top + r.height / 2,
        );
        return hit !== null && !bar.contains(hit);
      }),
    );
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every(Boolean)).toBe(true);
    await session.close();
  });

  it('does not take the rank of a ranking for the page count', async () => {
    // Rank 7, still to load; pixiv leaves the badge out for one page, as
    // in the excerpt 'one page, no badge'.
    const ranked = withoutChildrenOf(
      excerpt(
        'touch-list-ranking',
        'not loaded yet: img.thumb holds a data: placeholder',
      ),
      'status-page-count-container',
    );
    const html = renderNode(withArtworkId(ranked, artworkIdOf(ranked), '520'));
    const session = await run(browser, touchList(html), {
      posts: [postOf(1, 520, 0, '2000/01/01/00/00/01')],
    });
    expect(await bars(session)).toEqual([
      {id: '520', state: 'found', label: 'On Danbooru'},
    ]);
    await session.close();
  });

  it('shows each state by its own shape and says what it means', async () => {
    const one = excerpt('touch-list', 'one page, no badge');
    const four = excerpt('touch-list', 'R-18, several pages');
    const five = excerpt('touch-list', 'custom thumbnail');
    const a = as(one, 501);
    const b = as(four, 502);
    const c = as(one, 503);
    const d = as(one, 504);
    const e = as(five, 505);
    const posts = [
      postOf(1, 501, 0, a.date),
      postOf(2, 502, 0, b.date),
      postOf(3, 502, 1, b.date),
      postOf(4, 504, 0, '2010/01/02/03/04/05'),
      ...[0, 1, 2, 3, 4].map(page => postOf(10 + page, 505, page, e.date)),
    ];
    const session = await run(
      browser,
      touchList(a.html + b.html + c.html + d.html + e.html),
      {posts},
    );
    expect(await bars(session)).toEqual([
      {id: '501', state: 'found', label: 'On Danbooru'},
      {id: '502', state: 'partial', label: '2 of 4 pages on Danbooru: 1, 2'},
      {id: '503', state: 'missing', label: 'Not on Danbooru'},
      {
        id: '504',
        state: 'revised',
        label: 'On Danbooru, but an older version (2010-01-02)',
      },
      {id: '505', state: 'found', label: 'On Danbooru: all 5 pages'},
    ]);
    const shapes = await session.page.$$eval('.pdsu-bar-seg', segments =>
      segments.map(segment => {
        const style = getComputedStyle(segment);
        return `${style.backgroundImage.slice(0, 24)}|${style.backgroundColor}|${style.boxShadow.slice(0, 20)}`;
      }),
    );
    expect(new Set(shapes.slice(0, 4)).size).toBe(4);
    // In a strip 4px high the outline and the double line are 1px, or
    // they would fill it and read as solid.
    const thin = await session.page.$$eval('.pdsu-bar-seg', segments =>
      segments.map(segment => {
        const style = getComputedStyle(segment);
        return {
          state: segment.getAttribute('data-state'),
          height: segment.getBoundingClientRect().height,
          shadow: style.boxShadow,
          image: style.backgroundImage,
        };
      }),
    );
    expect(thin.every(segment => segment.height === 4)).toBe(true);
    expect(thin.find(s => s.state === 'missing')?.shadow).toContain(
      '1px inset',
    );
    expect(thin.find(s => s.state === 'revised')?.image).toContain('1px');
    await session.close();
  });

  it('shows a lookup in progress, then its answer', async () => {
    const one = excerpt('touch-list', 'one page, no badge');
    const a = as(one, 601);
    let release: (reply: StubReply) => void = () => undefined;
    const held = new Promise<StubReply>(resolve => {
      release = resolve;
    });
    const session = await run(browser, touchList(a.html), {
      responder: async () => held,
    });
    expect((await bars(session))[0]?.state).toBe('checking');
    // Marks the bar's segment, to tell it from a new one later.
    await session.page.evaluate(() => {
      document.querySelector('.pdsu-bar-seg')?.setAttribute('data-kept', '');
    });
    release({
      kind: 'reply',
      ...answerDanbooru(
        'https://danbooru.donmai.us/posts.json?tags=pixiv:601',
        {posts: [postOf(1, 601, 0, a.date)]},
      ),
    });
    await session.page.waitForTimeout(300);
    expect((await bars(session))[0]?.state).toBe('found');
    // The answer is written into the segment that was there: a repaint,
    // not a new layout.
    expect(
      await session.page
        .locator('.pdsu-bar-seg[data-kept]')
        .getAttribute('data-state'),
    ).toBe('found');
    await session.close();
  });

  it('shows a failed lookup and why', async () => {
    const one = excerpt('touch-list', 'one page, no badge');
    const session = await run(browser, touchList(as(one, 701).html), {
      responder: () => ({kind: 'reply', status: 404, body: ''}),
    });
    expect(await bars(session)).toEqual([
      {
        id: '701',
        state: 'failed',
        label: 'Lookup failed: Danbooru refused the request',
      },
    ]);
    await session.close();
  });
});

describe('keeping the bars right', () => {
  it('changes nothing in the page while nothing changes', async () => {
    const layout = LAYOUTS[0];
    if (layout === undefined) {
      throw new Error('no layout');
    }
    const session = await run(browser, layout.body);
    const before = await session.page.evaluate(() => window.pdsuTest.mutations);
    // Two polls go by.
    await session.page.waitForTimeout(4500);
    const after = await session.page.evaluate(() => window.pdsuTest.mutations);
    expect(after).toBe(before);
    await session.close();
  });

  it('puts a bar back when the page draws the thumbnail anew', async () => {
    const one = excerpt('touch-list', 'one page, no badge');
    const session = await run(
      browser,
      touchList(as(one, 801).html + as(one, 802).html),
    );
    await session.page.evaluate(() => {
      document.querySelector('.pdsu-bar')?.remove();
    });
    await session.page.waitForTimeout(2500);
    expect((await bars(session)).map(bar => bar.state)).toEqual([
      'missing',
      'missing',
    ]);
    await session.close();
  });

  it('adds its style once, with the first bar', async () => {
    const styles = async (page: Page): Promise<number> =>
      page.$$eval(
        'style',
        found =>
          found.filter(style => style.textContent.includes('.pdsu-bar')).length,
      );
    const empty = await run(browser, '<p>No artworks here.</p>');
    expect(await styles(empty.page)).toBe(0);
    await empty.close();
    const layout = LAYOUTS[0];
    if (layout === undefined) {
      throw new Error('no layout');
    }
    // Each bar was written twice: checking, then the answer.
    const session = await run(browser, layout.body);
    expect(await styles(session.page)).toBe(1);
    await session.close();
  });

  it('keeps the bar on a thumbnail of the artwork the page moves to', async () => {
    const one = excerpt('touch-list', 'one page, no badge');
    const session = await run(
      browser,
      touchList(as(one, 811).html + as(one, 812).html),
    );
    // The touch app moves between artworks in the page; a thumbnail of the
    // artwork it moves to is still one (the artist's other works list the
    // work shown as well).
    await session.page.evaluate(() => {
      history.pushState(null, '', '/artworks/811');
    });
    await session.page.waitForTimeout(2500);
    expect(await markedIds(session.page)).toEqual(['811', '812']);
    expect(await session.page.$$eval('.pdsu-bar', found => found.length)).toBe(
      2,
    );
    expect(session.requests).toHaveLength(1);
    await session.close();
  });

  it('judges each page of a feed card that shows a work page by page', async () => {
    const card = excerpt(
      'next-home',
      'feed card, several pages in a row with counters, cut down likewise',
    );
    const html = renderNode(withArtworkId(card, artworkIdOf(card), '821'));
    // The pages' pictures are still placeholders: versions are not compared.
    const posts = [0, 2].map(page =>
      postOf(1 + page, 821, page, '2020/01/02/03/04/05'),
    );
    const session = await run(browser, html, {posts});
    expect(await bars(session)).toEqual([
      {id: '821', state: 'found', label: 'Page 1 is on Danbooru'},
      {
        id: '821',
        state: 'missing',
        label: 'Page 2 is not on Danbooru (other pages are)',
      },
      {id: '821', state: 'found', label: 'Page 3 is on Danbooru'},
    ]);
    await session.close();
  });

  it('compares versions once the picture arrives, without asking again (M8)', async () => {
    const lazy = excerpt(
      'next-grid',
      'not loaded yet: a figure in place of the img',
    );
    const html = renderNode(withArtworkId(lazy, artworkIdOf(lazy), '901'));
    // The excerpt is a work of two pages; both are posted, in an older version.
    const posts = [0, 1].map(page =>
      postOf(1 + page, 901, page, '2010/01/02/03/04/05'),
    );
    const session = await run(browser, nextGrid(html), {posts});
    // No picture yet: the version cannot be compared.
    expect((await bars(session))[0]?.state).toBe('found');
    await session.page.evaluate(() => {
      const figure = document.querySelector('[data-pdsu-artwork] figure');
      const img = document.createElement('img');
      img.src =
        'https://i.pximg.net/c/250x250_80_a2/img-master/img/2000/01/01/00/00/09/901_p0_square1200.jpg';
      img.style.cssText =
        'position:absolute;left:0;top:0;width:126px;height:126px';
      figure?.replaceWith(img);
    });
    await session.page.waitForTimeout(800);
    expect((await bars(session))[0]?.state).toBe('revised');
    expect(session.requests).toHaveLength(1);
    await session.close();
  });
});
