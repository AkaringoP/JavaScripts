import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {pixivPost, pixivSource} from './danbooru-stub';
import type {StubPost} from './danbooru-stub';
import {dateOf, excerpt, thumbnails} from './fixtures';
import {launch} from './harness';
import type {Session} from './harness';
import {freshAccount, reload, run, setShown, touchList} from './pages';

let browser: Browser;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

const ONE = excerpt('touch-list', 'one page, no badge');

/** A list of three works, the second of them on Danbooru. */
function list(first: number): {body: string; posts: StubPost[]} {
  const {html, ids} = thumbnails(ONE, first, 3);
  const found = Number(ids[1] ?? '');
  return {
    body: touchList(html),
    posts: [
      pixivPost(1, found, 0, {
        source: pixivSource(found, 0, dateOf(ONE) ?? ''),
      }),
    ],
  };
}

/** The state each thumbnail's bar shows, in page order. */
async function states(page: Page): Promise<(string | null)[]> {
  return page.$$eval(
    '[data-pdsu-artwork] > .pdsu-bar > .pdsu-bar-seg',
    segments => segments.map(segment => segment.getAttribute('data-state')),
  );
}

/** What the manager's storage holds now. */
async function storeOf(session: Session): Promise<Record<string, unknown>> {
  return session.page.evaluate(() => ({...window.pdsuTest.store}));
}

/**
 * A tab that was answered about the list and wrote its answers, and what
 * the manager's storage held then.
 */
async function answered(
  first: number,
): Promise<{session: Session; store: Record<string, unknown>}> {
  const {body, posts} = list(first);
  const session = await run(browser, body, {posts});
  // The answers are written a while after they came.
  await session.page.waitForTimeout(2_000);
  return {session, store: await storeOf(session)};
}

/** A store whose answers were given `ms` earlier than they were. */
function aged(
  store: Record<string, unknown>,
  ms: number,
): Record<string, unknown> {
  const answers = store['answers'];
  return {
    ...freshAccount(),
    answers:
      typeof answers === 'string'
        ? answers.replace(
            /"t":\d+/g,
            at => `"t":${String(Number(at.slice(4)) - ms)}`,
          )
        : answers,
  };
}

describe('the answers every tab shares', () => {
  it('are shown at once on a page loaded again, which asks nothing', async () => {
    const {session} = await answered(9100);
    expect(await states(session.page)).toEqual(['missing', 'found', 'missing']);
    expect(session.requests).toHaveLength(1);
    await reload(session);
    expect(await states(session.page)).toEqual(['missing', 'found', 'missing']);
    expect(session.requests).toHaveLength(1);
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('are shown at once in another tab, which asks nothing', async () => {
    const first = await answered(9200);
    await first.session.close();
    expect(typeof first.store['answers']).toBe('string');
    const {body, posts} = list(9200);
    const second = await run(browser, body, {posts, store: first.store});
    expect(await states(second.page)).toEqual(['missing', 'found', 'missing']);
    expect(second.requests).toHaveLength(0);
    await second.close();
  });

  it('are written before the tab is hidden, without waiting', async () => {
    const {body, posts} = list(9300);
    const session = await run(browser, body, {posts});
    expect((await storeOf(session))['answers']).toBeUndefined();
    await setShown(session.page, false);
    expect(typeof (await storeOf(session))['answers']).toBe('string');
    await session.close();
  });

  it('are asked for again once they are more than half an hour old', async () => {
    const first = await answered(9400);
    await first.session.close();
    const {body, posts} = list(9400);
    const second = await run(browser, body, {
      posts,
      store: aged(first.store, 31 * 60_000),
    });
    expect(second.requests).toHaveLength(1);
    expect(await states(second.page)).toEqual(['missing', 'found', 'missing']);
    await second.close();
  });

  it('show a work missing ten minutes ago at once, and it is looked up again; one found is not', async () => {
    const first = await answered(9500);
    await first.session.close();
    const {body, posts} = list(9500);
    const {ids} = thumbnails(ONE, 9500, 3);
    const second = await run(browser, body, {
      posts,
      store: aged(first.store, 11 * 60_000),
    });
    expect(await states(second.page)).toEqual(['missing', 'found', 'missing']);
    const asked = second.requests.map(request =>
      new URL(request.url).searchParams.get('tags'),
    );
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(ids[0] ?? 'none');
    expect(asked[0]).toContain(ids[2] ?? 'none');
    expect(asked[0]).not.toContain(ids[1] ?? 'none');
    await second.close();
  });

  it('are those of the Danbooru set only', async () => {
    const first = await answered(9600);
    await first.session.close();
    const {body, posts} = list(9600);
    const second = await run(browser, body, {
      posts,
      store: {...first.store, danbooru: 'https://testbooru.donmai.us/'},
    });
    // Asked of the other Danbooru (and so is who is logged in there).
    expect(
      second.requests
        .filter(request => request.url.includes('/posts.json'))
        .map(request => new URL(request.url).hostname),
    ).toEqual(['testbooru.donmai.us']);
    await second.close();
  });
});
