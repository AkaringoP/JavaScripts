import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru, pixivPost, pixivSource} from './danbooru-stub';
import type {StubPost} from './danbooru-stub';
import {dateOf, excerpt, renderNode, withArtworkId} from './fixtures';
import type {FixtureNode} from './fixtures';
import {launch} from './harness';
import type {StubReply} from './harness';
import {askedIds, run} from './pages';

let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

/** The stand-in ID of the artwork the artwork page excerpts show. */
const SHOWN = '100000001';

/** The artwork page excerpts, by what they show. */
const VIEWS = {
  single: excerpt('touch-artwork-single', 'details view down to the reactions'),
  multi: excerpt('touch-artwork-multi', 'details view down to the reactions'),
  expanded: excerpt(
    'touch-artwork-pages',
    'details view after "See all", down to the reactions',
  ),
  ugoira: excerpt('touch-artwork-ugoira', 'details view down to the reactions'),
} as const;

/** The revision the excerpts show. */
function shownDate(view: FixtureNode): string {
  const date = dateOf(view);
  if (date === null) {
    throw new Error('the excerpt shows no dated picture');
  }
  return date;
}

/** An artwork page excerpt as artwork `id`, with its path. */
function artworkPage(
  view: FixtureNode,
  id: number,
): {body: string; path: string} {
  return {
    body: renderNode(withArtworkId(view, SHOWN, String(id))),
    path: `/artworks/${String(id)}`,
  };
}

/** Posts of pages of artwork `id`, in the version the excerpts show. */
function postsOf(id: number, pages: readonly number[]): StubPost[] {
  const date = shownDate(VIEWS.single);
  return pages.map(page =>
    pixivPost(id * 10 + page, id, page, {
      source: pixivSource(id, page, date),
    }),
  );
}

/** What the summary bar shows; null without one. */
interface Summary {
  readonly state: string | null;
  readonly label: string | null;
  readonly segments: readonly string[];
}

/** Reads the summary bars in the page. */
async function summaries(page: Page): Promise<Summary[]> {
  return page.$$eval('.pdsu-summary', bars =>
    bars.map(bar => ({
      state: bar.getAttribute('data-state'),
      label: bar.getAttribute('aria-label'),
      segments: [...bar.children].map(
        segment => segment.getAttribute('data-state') ?? '',
      ),
    })),
  );
}

/** What the bars on the pages after "See all" show, in page order. */
async function pageBars(
  page: Page,
): Promise<{state: string | null; label: string | null}[]> {
  return page.$$eval('.manga-page', pages =>
    pages.map(element => {
      const bar = element.querySelector(':scope > .pdsu-bar');
      return {
        state: bar?.getAttribute('data-state') ?? null,
        label: bar?.getAttribute('aria-label') ?? null,
      };
    }),
  );
}

describe('the summary bar', () => {
  it.each(Object.entries(VIEWS).map(([name, view]) => ({name, view})))(
    'goes between the picture and the reactions: $name',
    async ({view}) => {
      const {body, path} = artworkPage(view, 700);
      const session = await run(browser, body, {path});
      const problems = await session.page.evaluate(() => {
        const found: string[] = [];
        const bars = document.querySelectorAll('.pdsu-summary');
        const row = document.querySelector('.work-interactions');
        const picture = document.querySelector(
          '.work-main-image, .manga-pages',
        );
        const details = document.querySelector('.illust-details-view');
        if (
          bars.length !== 1 ||
          row === null ||
          picture === null ||
          details === null
        ) {
          return [`${String(bars.length)} summaries`];
        }
        const bar = bars[0]?.getBoundingClientRect();
        const below = row.getBoundingClientRect();
        const above = picture.getBoundingClientRect();
        // The test page has no pixiv style sheet: the row is not inset as
        // on the phone, so the bar is held to the view's width.
        const across = details.getBoundingClientRect();
        if (bar === undefined) {
          return ['no box'];
        }
        if (bar.top < above.bottom || bar.bottom > below.top) {
          found.push(`bar ${String(bar.top)}-${String(bar.bottom)}`);
        }
        if (bar.left < across.left + 8 || bar.right > across.right - 8) {
          found.push('not inset in the view');
        }
        if (bar.height < 6) {
          found.push('too thin');
        }
        if (document.querySelector('.work-main-image .pdsu-bar') !== null) {
          found.push('a bar on the main picture');
        }
        return found;
      });
      expect(problems).toEqual([]);
      expect(askedIds(session)).toEqual(['700']);
      expect(session.errors).toEqual([]);
      await session.close();
    },
  );

  it('shows a work of one page in one segment', async () => {
    const {body, path} = artworkPage(VIEWS.single, 701);
    const session = await run(browser, body, {path, posts: postsOf(701, [0])});
    expect(await summaries(session.page)).toEqual([
      {state: 'found', label: 'On Danbooru', segments: ['found']},
    ]);
    await session.close();
  });

  it('shows a ugoira in one segment, its archive posted', async () => {
    const {body, path} = artworkPage(VIEWS.ugoira, 702);
    const archive = `https://i.pximg.net/img-zip-ugoira/img/${shownDate(VIEWS.ugoira)}/702_ugoira1920x1080.zip`;
    const posts = [pixivPost(7020, 702, 0, {source: archive})];
    const session = await run(browser, body, {path, posts});
    expect(await summaries(session.page)).toEqual([
      {state: 'found', label: 'On Danbooru', segments: ['found']},
    ]);
    await session.close();
  });

  it('shows a work that Danbooru has only in an older version as revised', async () => {
    const {body, path} = artworkPage(VIEWS.single, 710);
    const posts = [
      pixivPost(7100, 710, 0, {
        source: pixivSource(710, 0, '1999/01/02/03/04/05'),
      }),
    ];
    const session = await run(browser, body, {path, posts});
    expect(await summaries(session.page)).toEqual([
      {
        state: 'revised',
        label: 'On Danbooru, but an older version (1999-01-02)',
        segments: ['revised'],
      },
    ]);
    await session.close();
  });

  it('shows nothing while the details view has no picture of the artwork', async () => {
    const {body, path} = artworkPage(VIEWS.single, 711);
    const session = await run(browser, body, {path});
    expect(await summaries(session.page)).toHaveLength(1);
    await session.page.evaluate(() => {
      document.querySelector('img.work-thumb')?.remove();
    });
    // A removal is seen by the next poll.
    await session.page.waitForTimeout(2500);
    expect(await summaries(session.page)).toEqual([]);
    await session.close();
  });

  it('shows each page of a work in its own segment', async () => {
    const {body, path} = artworkPage(VIEWS.multi, 703);
    const session = await run(browser, body, {
      path,
      posts: postsOf(703, [0, 2]),
    });
    expect(await summaries(session.page)).toEqual([
      {
        state: 'partial',
        label: '2 of 4 pages on Danbooru: 1, 3',
        segments: ['found', 'missing', 'found', 'missing'],
      },
    ]);
    await session.close();
  });
});

describe('the pages after "See all"', () => {
  it('each get a bar that judges only that page', async () => {
    const {body, path} = artworkPage(VIEWS.expanded, 704);
    const session = await run(browser, body, {
      path,
      posts: postsOf(704, [0, 2]),
    });
    expect(await pageBars(session.page)).toEqual([
      {state: 'found', label: 'Page 1 is on Danbooru'},
      {state: 'missing', label: 'Page 2 is not on Danbooru (other pages are)'},
      {state: 'found', label: 'Page 3 is on Danbooru'},
      {state: 'missing', label: 'Page 4 is not on Danbooru (other pages are)'},
    ]);
    // The work's pages are counted from the page list once the counter is
    // gone.
    expect((await summaries(session.page))[0]?.segments).toEqual([
      'found',
      'missing',
      'found',
      'missing',
    ]);
    expect(askedIds(session)).toEqual(['704']);
    await session.close();
  });

  it('are counted once "See all" lists them, even when the picture goes first', async () => {
    const id = 716;
    const before = artworkPage(VIEWS.multi, id);
    const session = await run(browser, before.body, {
      path: before.path,
      posts: postsOf(id, [0, 2]),
    });
    expect((await summaries(session.page))[0]?.segments).toHaveLength(4);
    // A scan may come between the main picture going and the pages coming.
    await session.page.evaluate(() => {
      document.querySelector('.work-main-image')?.remove();
    });
    await session.page.waitForTimeout(2500);
    expect(await summaries(session.page)).toEqual([]);
    const pages = renderNode(
      withArtworkId(
        excerpt('touch-artwork-pages', 'the pages'),
        SHOWN,
        String(id),
      ),
    );
    await session.page.evaluate(html => {
      document
        .querySelector('.illust-details-view .swipe-detector')
        ?.insertAdjacentHTML('afterbegin', html);
    }, pages);
    await session.page.waitForTimeout(800);
    const states = ['found', 'missing', 'found', 'missing'];
    expect((await summaries(session.page))[0]?.segments).toEqual(states);
    expect((await pageBars(session.page)).map(bar => bar.state)).toEqual(
      states,
    );
    await session.close();
  });
});

describe('moving between artworks', () => {
  it('takes the summary away until the page shows the next artwork, then shows that', async () => {
    const {body, path} = artworkPage(VIEWS.single, 705);
    const session = await run(browser, body, {path, posts: postsOf(705, [0])});
    expect((await summaries(session.page))[0]?.state).toBe('found');
    // The touch app changes the address first, then its elements.
    await session.page.evaluate(() => {
      history.pushState(null, '', '/artworks/706');
    });
    await session.page.waitForTimeout(2500);
    expect(await summaries(session.page)).toEqual([]);
    await session.page.evaluate(() => {
      const img = document.querySelector('img.work-thumb');
      img?.setAttribute('data-tx', '706');
      img?.setAttribute(
        'src',
        img.getAttribute('src')?.replace('/705_p0', '/706_p0') ?? '',
      );
      document
        .querySelector('.work-main-image a')
        ?.setAttribute('href', '/artworks/706');
    });
    await session.page.waitForTimeout(800);
    expect(await summaries(session.page)).toEqual([
      {state: 'missing', label: 'Not on Danbooru', segments: ['missing']},
    ]);
    expect(askedIds(session)).toEqual(['705', '706']);
    await session.close();
  });

  it('takes the bars of the pages away when the page moves on after "See all"', async () => {
    const {body, path} = artworkPage(VIEWS.expanded, 712);
    const session = await run(browser, body, {path});
    expect(await summaries(session.page)).toHaveLength(1);
    expect(
      (await pageBars(session.page)).every(bar => bar.state !== null),
    ).toBe(true);
    await session.page.evaluate(() => {
      history.pushState(null, '', '/artworks/713');
    });
    await session.page.waitForTimeout(2500);
    expect(await summaries(session.page)).toEqual([]);
    expect(await pageBars(session.page)).toEqual(
      Array.from(Array(4), () => ({state: null, label: null})),
    );
    expect(askedIds(session)).toEqual(['712']);
    await session.close();
  });

  it('does not compare versions with the picture of the artwork left behind', async () => {
    const {body, path} = artworkPage(VIEWS.single, 714);
    // Danbooru has the next artwork only in an older version.
    const posts = [
      pixivPost(7150, 715, 0, {
        source: pixivSource(715, 0, '1999/01/02/03/04/05'),
      }),
    ];
    const session = await run(browser, body, {path, posts});
    await session.page.evaluate(() => {
      history.pushState(null, '', '/artworks/715');
      document.querySelector('img.work-thumb')?.setAttribute('data-tx', '715');
    });
    await session.page.waitForTimeout(800);
    // The picture is still the last artwork's: versions are not compared.
    expect((await summaries(session.page))[0]?.state).toBe('found');
    await session.page.evaluate(() => {
      const img = document.querySelector('img.work-thumb');
      img?.setAttribute(
        'src',
        img.getAttribute('src')?.replace('/714_p0', '/715_p0') ?? '',
      );
    });
    await session.page.waitForTimeout(800);
    expect((await summaries(session.page))[0]?.state).toBe('revised');
    await session.close();
  });

  it('waits for the picture before judging a page whose link moved on', async () => {
    const {body, path} = artworkPage(VIEWS.expanded, 717);
    const session = await run(browser, body, {path});
    // The links follow the address first; the pictures come later.
    await session.page.evaluate(() => {
      history.pushState(null, '', '/artworks/718');
      document.querySelectorAll('.manga-page a').forEach(link => {
        link.setAttribute('href', '/artworks/718');
      });
    });
    await session.page.waitForTimeout(800);
    const states = async (): Promise<(string | null)[]> =>
      (await pageBars(session.page)).map(bar => bar.state);
    expect(await states()).toEqual([null, null, null, null]);
    await session.page.evaluate(() => {
      document.querySelectorAll('.manga-page img').forEach(img => {
        img.setAttribute(
          'src',
          img.getAttribute('src')?.replace('/717_', '/718_') ?? '',
        );
      });
    });
    await session.page.waitForTimeout(800);
    expect(await states()).toEqual([
      'missing',
      'missing',
      'missing',
      'missing',
    ]);
    expect(askedIds(session)).toEqual(['717', '718']);
    await session.close();
  });

  it('takes the summary away on leaving the artwork page', async () => {
    const {body, path} = artworkPage(VIEWS.single, 707);
    const session = await run(browser, body, {path});
    expect(await summaries(session.page)).toHaveLength(1);
    await session.page.evaluate(() => {
      history.pushState(null, '', '/');
    });
    await session.page.waitForTimeout(2500);
    expect(await summaries(session.page)).toEqual([]);
    await session.close();
  });
});

describe('after a failed lookup (M10)', () => {
  /** Fails the first `failures` requests, then answers as Danbooru. */
  function failing(
    failures: number,
    posts: readonly StubPost[],
  ): (request: {url: string}) => StubReply {
    let left = failures;
    return request => {
      if (left > 0) {
        left -= 1;
        return {kind: 'error'};
      }
      return {kind: 'reply', ...answerDanbooru(request.url, {posts})};
    };
  }

  it('shows the answer of the first retry, 1.5 s on', async () => {
    const {body, path} = artworkPage(VIEWS.single, 708);
    const session = await run(browser, body, {
      path,
      responder: failing(1, postsOf(708, [0])),
    });
    await session.page.waitForTimeout(2000);
    expect((await summaries(session.page))[0]?.state).toBe('found');
    expect(session.requests).toHaveLength(2);
    await session.close();
  });

  it('shows the failure, then the answer of the next retry, 30 s on', async () => {
    const {body, path} = artworkPage(VIEWS.single, 709);
    const session = await run(browser, body, {
      path,
      clock: true,
      responder: failing(2, postsOf(709, [0])),
    });
    await session.page.waitForTimeout(2000);
    expect((await summaries(session.page))[0]?.state).toBe('failed');
    await session.page.clock.runFor(31_000);
    await session.page.waitForTimeout(500);
    expect((await summaries(session.page))[0]?.state).toBe('found');
    expect(session.requests).toHaveLength(3);
    await session.close();
  });
});
