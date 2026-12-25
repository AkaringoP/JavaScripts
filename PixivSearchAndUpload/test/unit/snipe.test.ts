import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import type {FetchResult} from '../../src/lookup/response';
import {
  SNIPE_CHECK_MS,
  SNIPE_SLOWEST_MS,
  SnipeWatch,
  isPixivSource,
  readAssetPost,
} from '../../src/snipe';

/** An answer with a body. */
function answer(body: unknown, status = 200): FetchResult {
  return {kind: 'response', status, text: JSON.stringify(body)};
}

describe('readAssetPost', () => {
  it('reads the post made of the file', () => {
    expect(readAssetPost(answer({id: 7, post: {id: 99}}))).toBe(99);
  });

  it.each([
    {what: 'no post field', body: {id: 7}},
    {what: 'a post that is null', body: {id: 7, post: null}},
  ])('reads $what as no post yet', ({body}) => {
    expect(readAssetPost(answer(body))).toBeNull();
  });

  const unreadable: readonly {what: string; result: FetchResult}[] = [
    {what: 'a refusal', result: answer({success: false}, 403)},
    {what: 'a missing file', result: answer({}, 404)},
    {what: 'a list', result: answer([{id: 7}])},
    {what: 'a post without a number', result: answer({id: 7, post: {id: 'x'}})},
    {
      what: 'a page that is no JSON',
      result: {kind: 'response', status: 200, text: '<html>'},
    },
    {what: 'no answer', result: {kind: 'network'}},
    {what: 'a late answer', result: {kind: 'timeout'}},
  ];
  it.each(unreadable)('cannot tell from $what', ({result}) => {
    expect(readAssetPost(result)).toBeUndefined();
  });
});

describe('isPixivSource', () => {
  it.each([
    'https://i.pximg.net/img-original/img/2024/05/06/07/08/09/123_p0.png',
    'https://i.pximg.net/img-zip-ugoira/img/2024/05/06/07/08/09/123_ugoira1920x1080.zip',
    'https://www.pixiv.net/artworks/123',
  ])('takes %s as from pixiv', source => {
    expect(isPixivSource(source)).toBe(true);
  });

  it.each([
    '',
    'https://x.com/someone/status/123',
    'https://pbs.twimg.com/media/abc.jpg',
    'https://www.pixiv.net/users/123',
    'not an address',
  ])('takes %j as from elsewhere', source => {
    expect(isPixivSource(source)).toBe(false);
  });
});

/** A watch over a fake upload form, and what it did. */
interface Rig {
  readonly watch: SnipeWatch;
  /** What Danbooru answers, in turn; the last one from then on. */
  readonly answers: (number | null | undefined)[];
  readonly page: {visible: boolean};
  readonly asked: number[];
  readonly sniped: number[];
}

/** Sets a watch up; each answer takes `latency` ms. */
function rig(answers: (number | null | undefined)[], latency = 0): Rig {
  const page = {visible: true};
  const asked: number[] = [];
  const sniped: number[] = [];
  const watch = new SnipeWatch({
    postOf: async () => {
      asked.push(Date.now());
      const next = answers.length > 1 ? answers.shift() : answers[0];
      if (latency > 0) {
        await new Promise(resolve => setTimeout(resolve, latency));
      }
      return next;
    },
    isVisible: () => page.visible,
    sniped: postId => {
      sniped.push(postId);
    },
  });
  return {watch, answers, page, asked, sniped};
}

/** Lets time pass, and what is due in it happen. */
async function wait(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
  vi.useFakeTimers({now: 1_000_000});
});

afterEach(() => {
  vi.useRealTimers();
});

describe('SnipeWatch', () => {
  it('asks at once, then every 2 s while the file is no post', async () => {
    const r = rig([null]);
    r.watch.start();
    await wait(SNIPE_CHECK_MS * 3 + 10);
    expect(r.asked.map(at => at - 1_000_000)).toEqual([
      0,
      SNIPE_CHECK_MS,
      SNIPE_CHECK_MS * 2,
      SNIPE_CHECK_MS * 3,
    ]);
    expect(r.sniped).toEqual([]);
  });

  it('tells once when the file becomes a post, and asks no more', async () => {
    const r = rig([null, null, 99]);
    r.watch.start();
    await wait(SNIPE_CHECK_MS * 10);
    expect(r.sniped).toEqual([99]);
    expect(r.asked).toHaveLength(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('asks nothing more at a return once it has told', async () => {
    const r = rig([null, 99]);
    r.watch.start();
    await wait(SNIPE_CHECK_MS + 10);
    expect(r.sniped).toEqual([99]);
    r.watch.returned();
    await wait(SNIPE_CHECK_MS * 3);
    expect(r.sniped).toEqual([99]);
    expect(r.asked).toHaveLength(2);
  });

  it('says nothing of a file that was a post already', async () => {
    const r = rig([99]);
    r.watch.start();
    await wait(SNIPE_CHECK_MS * 5);
    expect(r.sniped).toEqual([]);
    expect(r.asked).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('says nothing of the post the user makes', async () => {
    const r = rig([null, 99]);
    r.watch.start();
    await wait(10);
    r.watch.submitted();
    await wait(SNIPE_CHECK_MS * 5);
    expect(r.sniped).toEqual([]);
    expect(r.asked).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('says nothing when the form is submitted while an answer is on its way', async () => {
    const r = rig([null, 99], 500);
    r.watch.start();
    await wait(SNIPE_CHECK_MS + 600);
    // The second answer, with the post in it, is on its way.
    expect(r.asked).toHaveLength(2);
    r.watch.submitted();
    await wait(SNIPE_CHECK_MS * 5);
    expect(r.sniped).toEqual([]);
    expect(r.asked).toHaveLength(2);
  });

  it('asks nothing from a hidden tab, and goes on at the return', async () => {
    const r = rig([null, null, 99]);
    r.watch.start();
    await wait(10);
    r.page.visible = false;
    await wait(SNIPE_CHECK_MS * 5);
    expect(r.asked).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    r.page.visible = true;
    r.watch.returned();
    await wait(SNIPE_CHECK_MS + 10);
    expect(r.asked).toHaveLength(3);
    expect(r.sniped).toEqual([99]);
  });

  it('does not ask twice at a return while it is asking or waiting', async () => {
    const r = rig([null], 300);
    r.watch.start();
    r.watch.returned();
    await wait(400);
    r.watch.returned();
    await wait(SNIPE_CHECK_MS);
    expect(r.asked).toHaveLength(2);
  });

  it('goes on after an answer it could not read, without taking it as no post', async () => {
    const r = rig([undefined, undefined, 99]);
    r.watch.start();
    await wait(SNIPE_CHECK_MS * 10);
    // Never seen without a post: the post may have been there all along.
    expect(r.asked).toHaveLength(3);
    expect(r.sniped).toEqual([]);
  });

  it('waits twice as long after each answer it could not read, up to a minute, and 2 s again after one it could', async () => {
    const r = rig([...Array<undefined>(7), null, null]);
    r.watch.start();
    await wait(5 * 60 * 1000);
    expect(r.asked.slice(1, 9).map((at, i) => at - (r.asked[i] ?? 0))).toEqual([
      4_000,
      8_000,
      16_000,
      32_000,
      SNIPE_SLOWEST_MS,
      SNIPE_SLOWEST_MS,
      SNIPE_SLOWEST_MS,
      SNIPE_CHECK_MS,
    ]);
  });

  it('asks less often the longer the form stays open: every 10 s after five minutes, every minute after half an hour', async () => {
    const r = rig([null]);
    r.watch.start();
    await wait(60 * 60 * 1000);
    const gaps = new Map<number, number>();
    for (const [i, at] of r.asked.slice(1).entries()) {
      const since = (r.asked[i] ?? 0) - 1_000_000;
      const gap = at - (r.asked[i] ?? 0);
      // Minutes since the form opened: from 0, 5 or 30.
      const from = [30, 5, 0].find(m => since >= m * 60 * 1000) ?? 0;
      expect([from, gap]).toEqual([from, gaps.get(from) ?? gap]);
      gaps.set(from, gap);
    }
    expect(Object.fromEntries(gaps)).toEqual({
      0: SNIPE_CHECK_MS,
      5: 10_000,
      30: SNIPE_SLOWEST_MS,
    });
    // 150 asks in the first five minutes, 150 to half an hour, 30 after.
    expect(r.asked).toHaveLength(331);
  });

  it('asks one at a time, however slow the answers', async () => {
    const r = rig([null], SNIPE_CHECK_MS * 2);
    r.watch.start();
    await wait(SNIPE_CHECK_MS * 2 - 10);
    expect(r.asked).toHaveLength(1);
    await wait(SNIPE_CHECK_MS + 20);
    expect(r.asked).toHaveLength(2);
  });
});
