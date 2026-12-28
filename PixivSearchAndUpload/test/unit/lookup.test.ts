import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {
  ERROR_BACKOFF_MS,
  FLUSH_GAP_MS,
  Lookup,
  MAX_ENTRIES,
  MAX_IDS_PER_REQUEST,
  PAUSE_MS,
  RETRY_DELAY_MS,
  SMALL_BATCH_IDS,
} from '../../src/lookup/lookup';
import type {LookupHost} from '../../src/lookup/lookup';
import type {FetchResult, PostSummary} from '../../src/lookup/response';
import {answerDanbooru, pixivPost} from '../e2e/danbooru-stub';
import type {StubPost} from '../e2e/danbooru-stub';

const BASE = 'https://danbooru.donmai.us/';
/** How long the stand-in takes to answer a request. */
const ANSWER_MS = 50;

/** What a request asked for. */
interface Asked {
  readonly ids: readonly string[];
  readonly page: string | null;
  readonly at: number;
}

/** What a test switches while a rig runs. */
interface Controls {
  /** Answers instead of the Danbooru stand-in while it returns a result. */
  override: ((asked: Asked) => FetchResult | null) | null;
  visible: boolean;
  online: boolean;
}

/** A Lookup with a page and a Danbooru that a test controls. */
interface Rig {
  readonly lookup: Lookup;
  readonly ctl: Controls;
  /** The requests made so far. */
  readonly asked: Asked[];
  /** Artwork IDs passed to onChange, in order. */
  readonly changed: string[];
  /** Distance of each artwork from the viewport; null: not on the page. */
  readonly distances: Map<string, number | null>;
  /** The posts on Danbooru. */
  readonly posts: StubPost[];
  /** How often the lookup asked whether the tab is shown. */
  readonly visibleChecks: () => number;
  /** What the tabs remember of artworks, as from their shared store. */
  readonly remembered: Map<
    string,
    {readonly posts: readonly PostSummary[]; readonly checkedAt: number}
  >;
  /** The artworks whose answers the lookup gave to be remembered. */
  readonly kept: string[];
}

/** Builds a rig. Every artwork is in view unless a test says otherwise. */
function rig(): Rig {
  const ctl: Controls = {override: null, visible: true, online: true};
  const asked: Asked[] = [];
  const changed: string[] = [];
  const distances = new Map<string, number | null>();
  const posts: StubPost[] = [];
  let visibleChecks = 0;
  const remembered: Rig['remembered'] = new Map();
  const kept: string[] = [];
  const host: LookupHost = {
    remembered: id => remembered.get(id),
    remember: id => {
      kept.push(id);
    },
    fetch: async (url: string): Promise<FetchResult> => {
      const params = new URL(url).searchParams;
      const tags = params.get('tags') ?? '';
      const list = /pixiv:([\d,]+)/.exec(tags)?.[1] ?? '';
      const request = {
        ids: list.split(','),
        page: params.get('page'),
        at: Date.now(),
      };
      asked.push(request);
      await new Promise(resolve => setTimeout(resolve, ANSWER_MS));
      const overridden = ctl.override?.(request) ?? null;
      if (overridden !== null) {
        return overridden;
      }
      const answer = answerDanbooru(url, {posts});
      return {kind: 'response', status: answer.status, text: answer.body};
    },
    distance: (id: string): number | null => {
      const distance = distances.get(id);
      return distance === undefined ? 0 : distance;
    },
    isVisible: (): boolean => {
      visibleChecks += 1;
      return ctl.visible;
    },
    isOnline: () => ctl.online,
    onChange: (artworkIds: readonly string[]): void => {
      changed.push(...artworkIds);
    },
  };
  return {
    lookup: new Lookup(host, BASE),
    ctl,
    asked,
    changed,
    distances,
    posts,
    visibleChecks: () => visibleChecks,
    remembered,
    kept,
  };
}

/** IDs as strings, from first to first + count - 1. */
function ids(first: number, count: number): string[] {
  return Array.from(Array(count).keys(), i => String(first + i));
}

/** An HTTP answer with a status and no useful body. */
function status(code: number): FetchResult {
  return {kind: 'response', status: code, text: ''};
}

/** Lets every timer due in the next ms run. */
async function wait(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Lookup: batches', () => {
  it('splits 250 artworks into three requests, nearest first', async () => {
    const r = rig();
    const wanted = ids(1000, 250);
    // The last one wanted is the nearest, the first the farthest.
    wanted.forEach((id, i) => r.distances.set(id, 250 - i));
    r.lookup.want(wanted);
    await wait(1000);
    expect(r.asked.map(a => a.ids.length)).toEqual([100, 100, 50]);
    expect(r.asked[0]?.ids).toEqual([...wanted].reverse().slice(0, 100));
    expect(wanted.every(id => r.lookup.get(id)?.state === 'done')).toBe(true);
  });

  it('sends one request at a time', async () => {
    const r = rig();
    r.lookup.want(ids(1000, 250));
    await wait(1000);
    const gaps = r.asked.slice(1).map((a, i) => a.at - (r.asked[i]?.at ?? 0));
    expect(gaps.every(gap => gap >= ANSWER_MS)).toBe(true);
  });

  it('asks once for an artwork wanted twice, and not again once answered', async () => {
    const r = rig();
    r.lookup.want(['111']);
    r.lookup.want(['111']);
    await wait(1000);
    r.lookup.want(['111']);
    await wait(1000);
    expect(r.asked).toHaveLength(1);
  });

  it('looks an answered artwork up again, keeping its answer meanwhile', async () => {
    const r = rig();
    r.lookup.want(['111']);
    await wait(1000);
    expect(r.lookup.get('111')?.posts).toEqual([]);
    r.posts.push(pixivPost(1, 111));
    r.changed.length = 0;
    expect(r.lookup.refresh('111')).toBe(true);
    expect(r.lookup.get('111')).toMatchObject({state: 'pending', posts: []});
    expect(r.changed).toEqual(['111']);
    await wait(1000);
    expect(r.asked).toHaveLength(2);
    expect(r.lookup.get('111')?.posts.map(p => p.id)).toEqual([1]);
  });

  it('refreshes nothing that is unknown or already being looked up', async () => {
    const r = rig();
    expect(r.lookup.refresh('111')).toBe(false);
    r.lookup.want(['111']);
    expect(r.lookup.refresh('111')).toBe(false);
    await wait(1000);
    expect(r.asked).toHaveLength(1);
    expect(r.lookup.get('222')).toBeUndefined();
  });

  it('refreshes nothing that has left the page, and keeps its answer', async () => {
    const r = rig();
    r.lookup.want(['111']);
    await wait(1000);
    r.distances.set('111', null);
    expect(r.lookup.refresh('111')).toBe(false);
    await wait(1000);
    expect(r.asked).toHaveLength(1);
    expect(r.lookup.get('111')?.state).toBe('done');
  });

  it('refreshes a failed artwork as well', async () => {
    const r = rig();
    r.ctl.override = () => status(500);
    r.lookup.want(['111']);
    await wait(5000);
    expect(r.lookup.get('111')?.state).toBe('failed');
    r.ctl.override = null;
    expect(r.lookup.refresh('111')).toBe(true);
    await wait(1000);
    expect(r.lookup.get('111')?.state).toBe('done');
  });

  it('files the posts found under their artworks', async () => {
    const r = rig();
    r.posts.push(
      pixivPost(10, 111, 0),
      pixivPost(11, 111, 1, {is_deleted: true}),
      pixivPost(12, 222, 0, {tag_string_meta: 'has_bad_revision'}),
    );
    r.lookup.want(['111', '222', '333']);
    await wait(1000);
    expect(r.lookup.get('111')).toMatchObject({
      state: 'done',
      complete: true,
      posts: [
        {id: 11, page: 1, deleted: true},
        {id: 10, page: 0, deleted: false},
      ],
    });
    expect(r.lookup.get('222')?.posts).toEqual([
      {
        id: 12,
        page: 0,
        date: '2024/01/02/03/04/05',
        ugoira: false,
        deleted: false,
        banned: false,
        badRevision: true,
        rating: 'g',
        score: 0,
      },
    ]);
    expect(r.lookup.get('333')).toMatchObject({state: 'done', posts: []});
    expect(r.changed).toEqual(expect.arrayContaining(['111', '222', '333']));
  });

  it('reads the next page below the lowest post until a page is short', async () => {
    const r = rig();
    for (let i = 0; i < 450; i += 1) {
      r.posts.push(pixivPost(5000 + i, 777, i));
    }
    r.lookup.want(['777', '778']);
    await wait(2000);
    expect(r.asked.map(a => a.page)).toEqual([null, 'b5250', 'b5050']);
    expect(r.lookup.get('777')).toMatchObject({state: 'done', complete: true});
    expect(r.lookup.get('777')?.posts).toHaveLength(450);
    expect(r.lookup.get('778')).toMatchObject({state: 'done', posts: []});
  });
});

describe('Lookup: a batch with too many posts (M3)', () => {
  it('reads ten pages, keeps what it found, and asks again in small batches', async () => {
    const r = rig();
    // 2,400 posts of one artwork: twelve full pages, all newer than the rest.
    for (let i = 0; i < 2400; i += 1) {
      r.posts.push(pixivPost(100000 + i, 1000, i));
    }
    const others = ids(1001, 99);
    others.forEach((id, i) => r.posts.push(pixivPost(1000 + i, Number(id), 0)));
    r.lookup.want(['1000', ...others]);
    await wait(10000);
    const big = r.asked.slice(0, 10);
    expect(big.every(a => a.ids.length === 100)).toBe(true);
    expect(r.asked[10]?.ids).toHaveLength(SMALL_BATCH_IDS);
    expect(r.asked).toHaveLength(10 + Math.ceil(99 / SMALL_BATCH_IDS));
    expect(r.lookup.get('1000')).toMatchObject({
      state: 'done',
      complete: false,
    });
    expect(r.lookup.get('1000')?.posts).toHaveLength(2000);
    expect(others.every(id => r.lookup.get(id)?.state === 'done')).toBe(true);
    expect(others.every(id => r.lookup.get(id)?.posts.length === 1)).toBe(true);
  });

  it('gives up on an artwork a small batch cannot finish either', async () => {
    const r = rig();
    for (let i = 0; i < 2400; i += 1) {
      r.posts.push(pixivPost(100000 + i, 1000, i));
      r.posts.push(pixivPost(200000 + i, 1001, i));
    }
    r.lookup.want(['1000', '1001', '1002']);
    await wait(10000);
    // The first batch fills ten pages with 1001's posts alone.
    expect(r.lookup.get('1001')).toMatchObject({
      state: 'done',
      complete: false,
    });
    expect(r.lookup.get('1000')).toMatchObject({
      state: 'done',
      complete: false,
    });
    expect(r.lookup.get('1002')).toMatchObject({
      state: 'failed',
      reason: 'too-many-posts',
    });
  });
});

describe('Lookup: failures', () => {
  it('pauses for a minute after a block and sends nothing meanwhile (M1)', async () => {
    const r = rig();
    r.ctl.override = () => status(403);
    r.lookup.want(['111']);
    await wait(1000);
    r.lookup.want(['222']);
    await wait(PAUSE_MS - 2000);
    expect(r.asked).toHaveLength(1);
    expect(r.lookup.get('111')).toMatchObject({
      state: 'failed',
      reason: 'blocked',
    });
    // Lookups wanted during the pause go out once it ends.
    r.ctl.override = null;
    await wait(2000);
    expect(r.asked).toHaveLength(2);
    expect(r.lookup.get('222')?.state).toBe('done');
    // A blocked one waits for a return to the tab.
    expect(r.lookup.get('111')?.state).toBe('failed');
    r.lookup.resume();
    await wait(1000);
    expect(r.lookup.get('111')?.state).toBe('done');
  });

  it('pauses for a minute after a 429, then asks again by itself (M1)', async () => {
    const r = rig();
    r.ctl.override = () => status(429);
    r.lookup.want(['111']);
    await wait(PAUSE_MS - 1000);
    expect(r.asked).toHaveLength(1);
    expect(r.lookup.get('111')?.state).toBe('pending');
    r.ctl.override = null;
    await wait(2000);
    expect(r.asked).toHaveLength(2);
    expect(r.lookup.get('111')?.state).toBe('done');
  });

  it('retries a 503 once, and keeps looking up after it (M2)', async () => {
    const r = rig();
    r.ctl.override = () => status(503);
    r.lookup.want(['111']);
    await wait(RETRY_DELAY_MS + 500);
    expect(r.asked).toHaveLength(2);
    expect(r.lookup.get('111')).toMatchObject({
      state: 'failed',
      reason: 'server',
      tries: 1,
    });
    r.ctl.override = null;
    r.lookup.want(['222']);
    await wait(1000);
    expect(r.asked).toHaveLength(3);
    expect(r.lookup.get('222')?.state).toBe('done');
  });

  it('tries a failed artwork again after 30 s, 2 min and 10 min', async () => {
    const r = rig();
    r.ctl.override = () => ({kind: 'network'});
    r.lookup.want(['111']);
    await wait(RETRY_DELAY_MS + 500);
    const times: number[] = [];
    for (const backoff of ERROR_BACKOFF_MS) {
      const before = r.asked.length;
      await wait(backoff + RETRY_DELAY_MS + 500);
      expect(r.asked.length).toBeGreaterThan(before);
      times.push(r.asked[before]?.at ?? 0);
    }
    expect(r.lookup.get('111')).toMatchObject({state: 'failed', tries: 4});
    r.ctl.override = null;
    await wait(ERROR_BACKOFF_MS[2] + 1000);
    expect(r.lookup.get('111')?.state).toBe('done');
    expect(times).toHaveLength(3);
  });

  it('does not wake up while a failed artwork waits for its next try', async () => {
    const r = rig();
    r.ctl.override = () => ({kind: 'network'});
    r.lookup.want(['111']);
    await wait(RETRY_DELAY_MS + 500);
    expect(r.lookup.get('111')?.state).toBe('failed');
    const checks = r.visibleChecks();
    await wait(ERROR_BACKOFF_MS[0] - 5000);
    expect(r.visibleChecks()).toBe(checks);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('pauses after two failed batches in a row', async () => {
    const r = rig();
    r.ctl.override = () => ({kind: 'timeout'});
    r.lookup.want(['111']);
    await wait(RETRY_DELAY_MS + 500);
    r.lookup.want(['222']);
    await wait(RETRY_DELAY_MS + 500);
    expect(r.asked).toHaveLength(4);
    r.lookup.want(['333']);
    await wait(PAUSE_MS - 5000);
    expect(r.asked).toHaveLength(4);
    r.ctl.override = null;
    await wait(6000);
    expect(r.lookup.get('333')?.state).toBe('done');
  });

  it('does not try a refused lookup again, even on a return', async () => {
    const r = rig();
    r.ctl.override = () => status(404);
    r.lookup.want(['111']);
    await wait(1000);
    r.ctl.override = null;
    r.lookup.resume();
    await wait(ERROR_BACKOFF_MS[2] + 1000);
    expect(r.asked).toHaveLength(1);
    expect(r.lookup.get('111')).toMatchObject({
      state: 'failed',
      reason: 'client',
    });
  });

  it('asks again at once when the user retries an artwork, even in a pause', async () => {
    const r = rig();
    r.ctl.override = () => status(403);
    r.lookup.want(['111']);
    await wait(1000);
    expect(r.lookup.get('111')?.reason).toBe('blocked');
    r.ctl.override = null;
    r.changed.length = 0;
    r.lookup.retry('111');
    // Shown as checking again at once.
    expect(r.lookup.get('111')?.state).toBe('pending');
    expect(r.changed).toEqual(['111']);
    await wait(1000);
    expect(r.asked).toHaveLength(2);
    expect(r.lookup.get('111')?.state).toBe('done');
  });

  it('retries a refused lookup too when the user asks', async () => {
    const r = rig();
    r.ctl.override = () => status(404);
    r.lookup.want(['111']);
    await wait(1000);
    r.ctl.override = null;
    r.lookup.retry('111');
    await wait(1000);
    expect(r.asked).toHaveLength(2);
    expect(r.lookup.get('111')?.state).toBe('done');
  });

  it('asks nothing when the user retries an artwork that did not fail', async () => {
    const r = rig();
    r.lookup.want(['111']);
    await wait(1000);
    r.lookup.retry('111');
    r.lookup.retry('222');
    await wait(1000);
    expect(r.asked).toHaveLength(1);
    expect(r.lookup.get('222')).toBeUndefined();
  });

  it('takes a page that is not a list as a failure to try later', async () => {
    const r = rig();
    r.ctl.override = () => ({
      kind: 'response',
      status: 200,
      text: '<html>down</html>',
    });
    r.lookup.want(['111']);
    await wait(1000);
    expect(r.asked).toHaveLength(1);
    expect(r.lookup.get('111')).toMatchObject({
      state: 'failed',
      reason: 'bad-response',
    });
    r.ctl.override = null;
    await wait(ERROR_BACKOFF_MS[0] + 1000);
    expect(r.lookup.get('111')?.state).toBe('done');
  });

  it('fails the whole batch when a later page fails', async () => {
    const r = rig();
    for (let i = 0; i < 250; i += 1) {
      r.posts.push(pixivPost(5000 + i, 777, i));
    }
    r.ctl.override = asked => (asked.page === null ? null : status(404));
    r.lookup.want(['777']);
    await wait(1000);
    expect(r.lookup.get('777')).toMatchObject({
      state: 'failed',
      reason: 'client',
    });
  });
});

describe('Lookup: a long session', () => {
  it('forgets artworks that left the page, oldest first, beyond its cap', async () => {
    const r = rig();
    r.lookup.want(['1', '2', '3']);
    await wait(1000);
    expect(r.lookup.get('1')?.state).toBe('done');
    // Two of them leave the page; the page then fills up to one over the cap.
    r.distances.set('1', null);
    r.distances.set('2', null);
    r.lookup.want(ids(1000, MAX_ENTRIES - 2));
    expect(r.lookup.get('1')).toBeUndefined();
    // No more is forgotten than needed, and nothing that is on the page.
    expect(r.lookup.get('2')?.state).toBe('done');
    expect(r.lookup.get('3')?.state).toBe('done');
    expect(r.lookup.get('1000')).toBeDefined();
  });

  it('keeps every artwork on the page, however many', () => {
    const r = rig();
    const all = ids(1000, MAX_ENTRIES + 50);
    r.lookup.want(all);
    expect(all.every(id => r.lookup.get(id) !== undefined)).toBe(true);
  });

  it('does not forget an artwork whose answer is on its way', async () => {
    const r = rig();
    r.lookup.want(['1']);
    await wait(ANSWER_MS / 2);
    expect(r.lookup.get('1')?.state).toBe('loading');
    r.distances.set('1', null);
    r.lookup.want(ids(1000, MAX_ENTRIES));
    expect(r.lookup.get('1')?.state).toBe('loading');
  });
});

describe('Lookup: when to send', () => {
  it('sends nothing from a tab that is not shown (M4)', async () => {
    const r = rig();
    r.ctl.visible = false;
    r.lookup.want(ids(1000, 5));
    await wait(PAUSE_MS);
    expect(r.asked).toHaveLength(0);
    r.ctl.visible = true;
    r.lookup.resume();
    await wait(1000);
    expect(r.asked).toHaveLength(1);
  });

  it('stops between batches when the tab is hidden, and goes on when shown', async () => {
    const r = rig();
    r.lookup.want(ids(1000, 250));
    // The first request is out; the tab goes to the background.
    await wait(ANSWER_MS / 2);
    r.ctl.visible = false;
    await wait(PAUSE_MS);
    expect(r.asked).toHaveLength(1);
    r.ctl.visible = true;
    r.lookup.resume();
    await wait(1000);
    expect(r.asked).toHaveLength(3);
  });

  it('sends nothing while offline, and goes on when back online', async () => {
    const r = rig();
    r.ctl.online = false;
    r.lookup.want(['111']);
    await wait(PAUSE_MS);
    expect(r.asked).toHaveLength(0);
    r.ctl.online = true;
    r.lookup.resume();
    await wait(1000);
    expect(r.asked).toHaveLength(1);
  });

  it('leaves artworks far from the viewport queued until they come near', async () => {
    const r = rig();
    r.distances.set('111', Number.POSITIVE_INFINITY);
    r.lookup.want(['111', '222']);
    await wait(1000);
    expect(r.asked.map(a => a.ids)).toEqual([['222']]);
    expect(r.lookup.get('111')?.state).toBe('pending');
    // Nothing runs while only far artworks are queued.
    expect(vi.getTimerCount()).toBe(0);
    r.distances.set('111', 300);
    r.lookup.wake();
    await wait(1000);
    expect(r.asked.map(a => a.ids)).toEqual([['222'], ['111']]);
  });

  it('sends a queued artwork when a new thumbnail of it comes in range', async () => {
    const r = rig();
    r.distances.set('111', Number.POSITIVE_INFINITY);
    r.lookup.want(['111']);
    await wait(1000);
    expect(r.asked).toEqual([]);
    // Another thumbnail of the same artwork appears on screen, without a
    // scroll: an artwork page lists its pages above its summary.
    r.distances.set('111', 0);
    r.lookup.want(['111']);
    await wait(1000);
    expect(r.asked.map(a => a.ids)).toEqual([['111']]);
  });

  it('drops an artwork that left the page before it was asked for', async () => {
    const r = rig();
    r.distances.set('111', null);
    r.lookup.want(['111', '222']);
    await wait(1000);
    expect(r.asked.map(a => a.ids)).toEqual([['222']]);
    expect(r.lookup.get('111')).toBeUndefined();
  });

  it('a return to the tab lifts a pause and asks again at once', async () => {
    const r = rig();
    r.ctl.override = () => status(429);
    r.lookup.want(['111']);
    await wait(1000);
    r.ctl.override = null;
    r.lookup.resume();
    await wait(1000);
    expect(r.asked).toHaveLength(2);
    expect(r.lookup.get('111')?.state).toBe('done');
  });

  it('sends the first request at once, with all that was wanted in the same turn', async () => {
    const r = rig();
    const start = Date.now();
    r.lookup.want(['111']);
    r.lookup.want(['222', '333']);
    await wait(1);
    expect(r.asked.map(a => [a.ids, a.at - start])).toEqual([
      [['333', '222', '111'], 0],
    ]);
  });

  it('sends what is wanted while a request is out with the next, as soon as the answer is in', async () => {
    const r = rig();
    const start = Date.now();
    r.lookup.want(['111']);
    await wait(10);
    r.lookup.want(['222']);
    await wait(10);
    r.lookup.want(['333']);
    await wait(1000);
    expect(r.asked.map(a => [a.ids, a.at - start])).toEqual([
      [['111'], 0],
      [['333', '222'], ANSWER_MS],
    ]);
  });

  it('lets FLUSH_GAP_MS pass after a request before one for what is wanted later, one by one', async () => {
    const r = rig();
    const start = Date.now();
    r.lookup.want(['111']);
    // Answered; then artworks come one at a time, as a page fills.
    await wait(ANSWER_MS + 10);
    r.lookup.want(['222']);
    await wait(50);
    r.lookup.want(['333']);
    await wait(1000);
    expect(r.asked.map(a => [a.ids, a.at - start])).toEqual([
      [['111'], 0],
      [['333', '222'], FLUSH_GAP_MS],
    ]);
  });

  it('asks at once for what is wanted long after the last request', async () => {
    const r = rig();
    r.lookup.want(['111']);
    await wait(5000);
    const later = Date.now();
    r.lookup.want(['222']);
    await wait(1);
    expect(r.asked.map(a => a.at)).toEqual([later - 5000, later]);
  });

  it('sets no timer when there is nothing to do', async () => {
    const r = rig();
    r.lookup.want(['111']);
    await wait(1000);
    expect(r.lookup.get('111')?.state).toBe('done');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('Lookup: what the tabs remember', () => {
  it('takes what is remembered of an artwork wanted, and asks only for the others', async () => {
    const r = rig();
    const checkedAt = Date.now() - 60_000;
    r.remembered.set('111', {posts: [], checkedAt});
    r.lookup.want(['111', '222']);
    expect(r.lookup.get('111')).toMatchObject({
      state: 'done',
      posts: [],
      complete: true,
      checkedAt,
    });
    await wait(1000);
    expect(r.asked.map(a => a.ids)).toEqual([['222']]);
  });

  it('asks nothing at all when every artwork wanted is remembered', async () => {
    const r = rig();
    r.remembered.set('111', {posts: [], checkedAt: Date.now()});
    r.lookup.want(['111']);
    await wait(1000);
    expect(r.asked).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps what it knows of an artwork, whatever is remembered of it since', async () => {
    const r = rig();
    r.posts.push(pixivPost(10, 111, 0));
    r.lookup.want(['111']);
    await wait(1000);
    r.remembered.set('111', {posts: [], checkedAt: Date.now()});
    r.lookup.want(['111']);
    expect(r.lookup.get('111')?.posts.map(p => p.id)).toEqual([10]);
  });

  it('looks a remembered artwork up again when asked to', async () => {
    const r = rig();
    r.remembered.set('111', {posts: [], checkedAt: Date.now()});
    r.lookup.want(['111']);
    expect(r.lookup.refresh('111')).toBe(true);
    await wait(1000);
    expect(r.asked.map(a => a.ids)).toEqual([['111']]);
  });

  it('tells an answer taken over from one Danbooru gave this tab', async () => {
    const r = rig();
    r.remembered.set('111', {posts: [], checkedAt: Date.now()});
    r.lookup.want(['111', '222']);
    expect(r.lookup.get('111')?.remembered).toBe(true);
    r.lookup.refresh('111');
    await wait(1000);
    expect(r.lookup.get('111')?.remembered).toBe(false);
    expect(r.lookup.get('222')?.remembered).toBe(false);
  });

  it('gives each answer of Danbooru to be remembered, and not what it only took over', async () => {
    const r = rig();
    r.remembered.set('111', {posts: [], checkedAt: Date.now()});
    r.lookup.want(['111', '222', '333']);
    await wait(1000);
    expect(new Set(r.kept)).toEqual(new Set(['222', '333']));
  });

  it('gives no failure to be remembered', async () => {
    const r = rig();
    r.ctl.override = () => status(404);
    r.lookup.want(['111']);
    await wait(1000);
    expect(r.lookup.get('111')?.state).toBe('failed');
    expect(r.kept).toEqual([]);
  });
});

describe('Lookup: results land only where they were asked from', () => {
  it('does not write into an entry made after the request went out', async () => {
    const r = rig();
    r.posts.push(pixivPost(10, 111, 0));
    r.lookup.want(['111']);
    // The request goes out at once and takes ANSWER_MS.
    await wait(ANSWER_MS / 2);
    // In flight: the artwork is forgotten and wanted anew.
    expect(r.asked).toHaveLength(1);
    r.lookup.forget('111');
    r.posts.push(pixivPost(11, 111, 1));
    r.lookup.want(['111']);
    await wait(ANSWER_MS);
    // The old answer did not land in the new entry; it is asked for itself.
    await wait(1000);
    expect(r.asked).toHaveLength(2);
    expect(r.lookup.get('111')?.posts.map(p => p.id)).toEqual([11, 10]);
  });

  it('keeps the batch size at most MAX_IDS_PER_REQUEST', () => {
    expect(MAX_IDS_PER_REQUEST).toBe(100);
  });
});
