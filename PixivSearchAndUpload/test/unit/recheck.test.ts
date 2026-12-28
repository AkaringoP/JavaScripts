import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import type {Judgement} from '../../src/judge';
import type {Entry} from '../../src/lookup/lookup';
import {
  GLANCE_MAX_CHECKS,
  RECHECK_DELAYS_MS,
  RESULT_MAX_AGE_MS,
  RETURN_GAP_MS,
  Rechecker,
  WATCH_MAX_AGE_MS,
  WATCH_MAX_CHECKS,
  isStale,
} from '../../src/recheck';

beforeEach(() => {
  vi.useFakeTimers({now: 1_000_000});
});

afterEach(() => {
  vi.useRealTimers();
});

/** A rechecker over a fake page and store, and what it did. */
interface Rig {
  readonly rechecker: Rechecker;
  /** Artworks refreshed, in order. */
  readonly refreshed: string[];
  /** Posts known per artwork. */
  readonly posts: Map<string, number>;
  /** Artworks shown in the page; others cannot be refreshed. */
  readonly shown: Set<string>;
  readonly store: {value: unknown; writes: number};
  readonly page: {visible: boolean};
}

/** Sets up a rechecker with what the store holds at first. */
function rig(stored?: unknown): Rig {
  const refreshed: string[] = [];
  const posts = new Map<string, number>();
  const shown = new Set<string>(['111', '222']);
  const store = {value: stored, writes: 0};
  const page = {visible: true};
  const rechecker = new Rechecker(
    {
      postCount: id => posts.get(id) ?? 0,
      refresh: id => {
        if (!shown.has(id)) {
          return false;
        }
        refreshed.push(id);
        return true;
      },
      isVisible: () => page.visible,
    },
    {
      read: () => store.value,
      write: value => {
        store.value = value;
        store.writes += 1;
      },
    },
  );
  return {rechecker, refreshed, posts, shown, store, page};
}

/** The stored watch list, as artwork IDs. */
function storedIds(r: Rig): unknown[] {
  const stored: unknown = JSON.parse(String(r.store.value));
  return Array.isArray(stored)
    ? (stored as unknown[]).map(entry =>
        Array.isArray(entry) ? (entry as unknown[])[0] : null,
      )
    : [];
}

/** Lets time pass. */
async function wait(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

describe('Rechecker: watching uploads', () => {
  it('stores the upload with the time and the posts known then', () => {
    const r = rig();
    r.posts.set('111', 2);
    r.rechecker.watch('111');
    expect(JSON.parse(String(r.store.value))).toEqual([
      ['111', {t0: 1_000_000, n0: 2}],
    ]);
  });

  it('keeps what other tabs stored', () => {
    const r = rig(JSON.stringify([['333', {t0: 999_000, n0: 0}]]));
    r.rechecker.watch('111');
    expect(storedIds(r)).toEqual(['333', '111']);
  });

  it('passes over a stored list it cannot read', () => {
    for (const bad of [
      undefined,
      'not json',
      '{}',
      '[["1", {"t0": "x"}]]',
      '[["1", {"t0": null, "n0": 0}]]',
      '[["1", {"t0": 999000, "n0": "y"}]]',
    ]) {
      const r = rig(bad);
      r.rechecker.watch('111');
      expect(storedIds(r)).toEqual(['111']);
    }
  });
});

describe('Rechecker: after a return to the tab', () => {
  it('looks the uploads up again at once, then 5, 20 and 60 s later', async () => {
    const r = rig();
    r.rechecker.watch('111');
    r.rechecker.returned();
    expect(r.refreshed).toEqual(['111']);
    const times = [0];
    for (const delay of RECHECK_DELAYS_MS) {
      await wait(delay);
      times.push(r.refreshed.length);
    }
    expect(times).toEqual([0, 2, 3, 4]);
    await wait(10 * 60_000);
    expect(r.refreshed).toHaveLength(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops watching an upload once it has more posts', async () => {
    const r = rig();
    r.rechecker.watch('111');
    r.rechecker.watch('222');
    r.rechecker.returned();
    r.posts.set('111', 1);
    await wait(RECHECK_DELAYS_MS[0] ?? 0);
    expect(r.refreshed).toEqual(['111', '222', '222']);
    expect(storedIds(r)).toEqual(['222']);
  });

  it('stops after the last upload is done, without a timer', async () => {
    const r = rig();
    r.rechecker.watch('111');
    r.rechecker.returned();
    r.posts.set('111', 1);
    await wait(RECHECK_DELAYS_MS[0] ?? 0);
    expect(vi.getTimerCount()).toBe(0);
    expect(storedIds(r)).toEqual([]);
  });

  it(`gives up after ${String(WATCH_MAX_CHECKS)} lookups`, async () => {
    const r = rig();
    r.rechecker.watch('111');
    for (let i = 0; i < 5; i++) {
      r.rechecker.returned();
      await wait(60_000);
    }
    expect(r.refreshed).toHaveLength(WATCH_MAX_CHECKS);
    expect(storedIds(r)).toEqual([]);
  });

  it('counts afresh for an upload another tab watches after this one gave up', async () => {
    const r = rig();
    r.rechecker.watch('111');
    for (let i = 0; i < 5; i++) {
      r.rechecker.returned();
      await wait(60_000);
    }
    expect(storedIds(r)).toEqual([]);
    // Opened for upload again, from another tab.
    r.store.value = JSON.stringify([['111', {t0: Date.now(), n0: 0}]]);
    r.rechecker.returned();
    expect(r.refreshed).toHaveLength(WATCH_MAX_CHECKS + 1);
    expect(storedIds(r)).toEqual(['111']);
  });

  it('does not count a pass that could not look the upload up', async () => {
    const r = rig();
    r.rechecker.watch('333');
    for (let i = 0; i < 5; i++) {
      r.rechecker.returned();
      await wait(60_000);
    }
    expect(r.refreshed).toEqual([]);
    expect(storedIds(r)).toEqual(['333']);
    // Shown later, it is looked up.
    r.shown.add('333');
    r.rechecker.returned();
    expect(r.refreshed).toEqual(['333']);
  });

  it('forgets an upload after 30 minutes', async () => {
    const r = rig();
    r.rechecker.watch('333');
    await wait(WATCH_MAX_AGE_MS + 1);
    r.shown.add('333');
    r.rechecker.returned();
    expect(r.refreshed).toEqual([]);
    expect(storedIds(r)).toEqual([]);
  });

  it('rechecks what another tab uploaded', () => {
    const r = rig(JSON.stringify([['222', {t0: 999_000, n0: 0}]]));
    r.rechecker.returned();
    expect(r.refreshed).toEqual(['222']);
  });

  it('sends nothing while the tab is hidden', async () => {
    const r = rig();
    r.rechecker.watch('111');
    r.rechecker.returned();
    r.page.visible = false;
    await wait(60_000);
    expect(r.refreshed).toEqual(['111']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts over on another return', async () => {
    const r = rig();
    r.rechecker.watch('111');
    r.rechecker.returned();
    await wait(3_000);
    r.rechecker.returned();
    expect(r.refreshed).toHaveLength(2);
    // The first ladder's step at 5 s is gone; the new one comes 5 s on.
    await wait(4_000);
    expect(r.refreshed).toHaveLength(2);
    await wait(1_000);
    expect(r.refreshed).toHaveLength(3);
  });

  it('writes the list only when it changed', async () => {
    const r = rig();
    r.rechecker.watch('111');
    r.rechecker.returned();
    await wait(60_000);
    expect(r.store.writes).toBe(1);
  });

  it('gives a new upload of a work watched already its own lookups', async () => {
    const r = rig();
    r.rechecker.watch('111');
    for (let i = 0; i < 2; i++) {
      r.rechecker.returned();
      await wait(60_000);
    }
    r.rechecker.watch('111');
    for (let i = 0; i < 2; i++) {
      r.rechecker.returned();
      await wait(60_000);
    }
    expect(r.refreshed).toHaveLength(16);
    expect(storedIds(r)).toEqual(['111']);
  });

  it('does nothing without uploads', () => {
    const r = rig();
    r.rechecker.returned();
    expect(r.refreshed).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(r.store.value).toBeUndefined();
  });
});

describe('isStale', () => {
  /** An answer of the given age. */
  function answered(age: number): Entry {
    return {
      state: 'done',
      posts: [],
      complete: true,
      checkedAt: 1_000_000 - age,
      tries: 0,
      reason: null,
      small: false,
      remembered: false,
    };
  }

  /** A judgement with this verdict. */
  function judged(verdict: Judgement['verdict']): Judgement {
    return {verdict, label: '', postId: null, rechecking: false};
  }

  it.each(['missing', 'partial', 'revised'] as const)(
    'asks again for a %s answer older than ten minutes',
    verdict => {
      expect(
        isStale(answered(RESULT_MAX_AGE_MS + 1), judged(verdict), 1_000_000),
      ).toBe(true);
      expect(
        isStale(answered(RESULT_MAX_AGE_MS), judged(verdict), 1_000_000),
      ).toBe(false);
    },
  );

  it('asks again for an answer taken over, however new, unless the work was found', () => {
    const taken = {...answered(0), remembered: true};
    expect(
      (['missing', 'partial', 'revised', 'found'] as const).map(verdict =>
        isStale(taken, judged(verdict), 1_000_000),
      ),
    ).toEqual([true, true, true, false]);
  });

  it('keeps a work found, an answer being renewed, and a failure', () => {
    const old = answered(RESULT_MAX_AGE_MS + 1);
    expect(isStale(old, judged('found'), 1_000_000)).toBe(false);
    expect(
      isStale({...old, state: 'pending'}, judged('missing'), 1_000_000),
    ).toBe(false);
    expect(
      isStale({...old, state: 'failed'}, judged('failed'), 1_000_000),
    ).toBe(false);
    expect(isStale(undefined, judged('checking'), 1_000_000)).toBe(false);
  });
});

describe('Rechecker: a glance back while the tab stays shown (a desktop)', () => {
  it('looks the uploads up again once, without a ladder', async () => {
    const r = rig();
    r.rechecker.watch('111');
    r.rechecker.glanced();
    expect(r.refreshed).toEqual(['111']);
    expect(vi.getTimerCount()).toBe(0);
    await wait(60_000);
    expect(r.refreshed).toEqual(['111']);
  });

  it(`does nothing within ${String(RETURN_GAP_MS)} ms of a return's pass, or of another glance's`, async () => {
    const r = rig();
    r.rechecker.watch('111');
    r.rechecker.returned();
    r.rechecker.glanced();
    expect(r.refreshed).toHaveLength(1);
    await wait(RETURN_GAP_MS - 1);
    // The ladder's step at 5 s went out meanwhile, and does not count.
    expect(r.refreshed).toHaveLength(2);
    r.rechecker.glanced();
    expect(r.refreshed).toHaveLength(2);
    await wait(1);
    r.rechecker.glanced();
    expect(r.refreshed).toHaveLength(3);
    r.rechecker.glanced();
    expect(r.refreshed).toHaveLength(3);
  });

  it('does not count a return while nothing is watched (the page coming up is one)', () => {
    const r = rig();
    r.rechecker.returned();
    r.rechecker.watch('111');
    r.rechecker.glanced();
    expect(r.refreshed).toEqual(['111']);
  });

  it('does not count a glance while nothing is watched', () => {
    const r = rig();
    r.rechecker.glanced();
    r.rechecker.watch('111');
    r.rechecker.glanced();
    expect(r.refreshed).toEqual(['111']);
  });

  it(`leaves the upload watched however many glances there are, and stops asking for it after ${String(GLANCE_MAX_CHECKS)}`, async () => {
    const r = rig();
    r.rechecker.watch('111');
    for (let i = 0; i < GLANCE_MAX_CHECKS + 3; i++) {
      r.rechecker.glanced();
      await wait(RETURN_GAP_MS);
    }
    expect(r.refreshed).toHaveLength(GLANCE_MAX_CHECKS);
    expect(storedIds(r)).toEqual(['111']);
    // A return still has all its lookups: the glances took none of them.
    r.rechecker.returned();
    await wait(RECHECK_DELAYS_MS.reduce((sum, delay) => sum + delay, 0));
    expect(r.refreshed).toHaveLength(
      GLANCE_MAX_CHECKS + RECHECK_DELAYS_MS.length + 1,
    );
    expect(storedIds(r)).toEqual(['111']);
  });

  it('gives an upload watched again its glances back', async () => {
    const r = rig();
    r.rechecker.watch('111');
    for (let i = 0; i < GLANCE_MAX_CHECKS; i++) {
      r.rechecker.glanced();
      await wait(RETURN_GAP_MS);
    }
    r.rechecker.glanced();
    expect(r.refreshed).toHaveLength(GLANCE_MAX_CHECKS);
    r.rechecker.watch('111');
    await wait(RETURN_GAP_MS);
    r.rechecker.glanced();
    expect(r.refreshed).toHaveLength(GLANCE_MAX_CHECKS + 1);
  });

  it('sends nothing from a hidden tab, or with nothing watched', () => {
    const r = rig();
    r.rechecker.glanced();
    expect(r.refreshed).toEqual([]);
    r.rechecker.watch('111');
    r.page.visible = false;
    r.rechecker.glanced();
    expect(r.refreshed).toEqual([]);
  });
});

describe('Rechecker: one return told twice', () => {
  it('starts one ladder when a return is told twice at once (pageshow and visibilitychange)', () => {
    const r = rig();
    r.rechecker.watch('111');
    r.rechecker.returned();
    r.rechecker.returned();
    expect(r.refreshed).toEqual(['111']);
  });
});
