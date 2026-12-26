import type {Browser, Page} from 'playwright-core';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {answerDanbooru, pixivPost, pixivSource} from './danbooru-stub';
import type {StubPost} from './danbooru-stub';
import {dateOf, excerpt, thumbnails} from './fixtures';
import {launch} from './harness';
import type {Session, StubReply, StubRequest} from './harness';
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

/** What each thumbnail's bar says, in page order. */
async function labels(page: Page): Promise<(string | null)[]> {
  return page.$$eval('[data-pdsu-artwork] > .pdsu-bar', bars =>
    bars.map(bar => bar.getAttribute('aria-label')),
  );
}

/** The artworks a request asks for. */
function idsOf(request: StubRequest | undefined): Set<string> {
  const tags = new URL(request?.url ?? 'about:blank').searchParams.get('tags');
  return new Set(/pixiv:([\d,]+)/.exec(tags ?? '')?.[1]?.split(',') ?? []);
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
  it('are shown at once on a page loaded again, which asks only for the works not found', async () => {
    const {session} = await answered(9100);
    const {ids} = thumbnails(ONE, 9100, 3);
    expect(await states(session.page)).toEqual(['missing', 'found', 'missing']);
    expect(session.requests).toHaveLength(1);
    await reload(session);
    expect(await states(session.page)).toEqual(['missing', 'found', 'missing']);
    expect(session.requests).toHaveLength(2);
    expect(idsOf(session.requests[1])).toEqual(
      new Set([ids[0] ?? '', ids[2] ?? '']),
    );
    expect(session.errors).toEqual([]);
    await session.close();
  });

  it('are shown in another tab before Danbooru answers it', async () => {
    const first = await answered(9200);
    await first.session.close();
    expect(typeof first.store['answers']).toBe('string');
    const {body} = list(9200);
    const second = await run(browser, body, {
      store: first.store,
      // Danbooru never answers.
      responder: async () => new Promise<StubReply>(() => undefined),
    });
    expect(await states(second.page)).toEqual(['missing', 'found', 'missing']);
    await second.close();
  });

  it('ask nothing for a page whose works were all found', async () => {
    const {html, ids} = thumbnails(ONE, 9250, 2);
    const posts = ids.map((id, i) =>
      pixivPost(i + 1, Number(id), 0, {
        source: pixivSource(Number(id), 0, dateOf(ONE) ?? ''),
      }),
    );
    const session = await run(browser, touchList(html), {posts});
    await session.page.waitForTimeout(2_000);
    await reload(session);
    expect(await states(session.page)).toEqual(['found', 'found']);
    expect(session.requests).toHaveLength(1);
    await session.close();
  });

  it('do not hide the pages posted since, on a page loaded again soon after', async () => {
    // A work of several pages, looked up between the posts of its pages.
    const several = excerpt('touch-list', 'R-18, several pages');
    const {html, ids} = thumbnails(several, 9270, 1);
    const id = Number(ids[0] ?? '');
    const post = (page: number): StubPost =>
      pixivPost(page + 1, id, page, {
        source: pixivSource(id, page, dateOf(several) ?? ''),
      });
    const posts = [post(1)];
    const session = await run(browser, touchList(html), {
      responder: request => ({
        kind: 'reply',
        ...answerDanbooru(request.url, {posts}),
      }),
    });
    await session.page.waitForTimeout(2_000);
    expect(await labels(session.page)).toEqual([
      expect.stringMatching(/^1 of \d+ pages on Danbooru: 2/),
    ]);
    posts.push(post(2));
    await reload(session);
    expect(await labels(session.page)).toEqual([
      expect.stringMatching(/^2 of \d+ pages on Danbooru: 2, 3/),
    ]);
    expect(session.requests).toHaveLength(2);
    await session.close();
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
