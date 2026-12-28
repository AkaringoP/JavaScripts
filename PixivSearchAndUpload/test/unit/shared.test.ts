import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import type {PostSummary} from '../../src/lookup/response';
import {
  SHARED_MAX_AGE_MS,
  SHARED_MAX_ENTRIES,
  SHARED_WRITE_DELAY_MS,
  SharedAnswers,
  mergeShared,
  parseShared,
  serializeShared,
} from '../../src/lookup/shared';
import type {SharedAnswer} from '../../src/lookup/shared';

const BASE = 'https://danbooru.donmai.us/';
const START = 1_800_000_000_000;

beforeEach(() => {
  vi.useFakeTimers({now: START});
});

afterEach(() => {
  vi.useRealTimers();
});

/** A post of page `page`. */
function post(id: number, page: number | null = 0): PostSummary {
  return {
    id,
    page,
    date: '2026/12/01/00/00/00',
    ugoira: false,
    deleted: false,
    banned: false,
    badRevision: false,
    rating: 's',
    score: 12,
  };
}

/** An answer given `age` ms ago. */
function answer(age: number, posts: PostSummary[] = []): SharedAnswer {
  return {posts, checkedAt: START - age};
}

/** A stand-in for the manager's storage, which tabs share. */
function storage(): {
  value: unknown;
  writes: number;
  read: () => unknown;
  write: (text: string) => void;
} {
  const store = {
    value: undefined as unknown,
    writes: 0,
    read: (): unknown => store.value,
    write: (text: string): void => {
      store.value = text;
      store.writes += 1;
    },
  };
  return store;
}

describe('serializeShared and parseShared', () => {
  it('give back what was kept: the posts and when they were answered', () => {
    const kept = new Map([
      ['111', answer(1_000, [post(5), post(6, 1)])],
      ['222', answer(2_000)],
    ]);
    expect(parseShared(serializeShared(BASE, kept), BASE, START)).toEqual(kept);
  });

  it('read nothing from what is not a store of answers', () => {
    const one = serializeShared(BASE, new Map([['111', answer(0)]]));
    const others: unknown[] = [
      undefined,
      null,
      7,
      '',
      'not json',
      '[]',
      '{}',
      JSON.stringify({v: 2, base: BASE, answers: {}}),
      JSON.stringify({v: 1, base: BASE, answers: []}),
      one.replace('"v":1', '"v":"1"'),
    ];
    expect(others.map(value => parseShared(value, BASE, START).size)).toEqual(
      others.map(() => 0),
    );
    expect(parseShared(one, BASE, START).size).toBe(1);
  });

  it('read nothing kept for another Danbooru', () => {
    const kept = serializeShared(
      'https://testbooru.donmai.us/',
      new Map([['111', answer(0)]]),
    );
    expect(parseShared(kept, BASE, START).size).toBe(0);
  });

  it('pass over an answer that is not whole, and keep the others', () => {
    const stored = JSON.stringify({
      v: 1,
      base: BASE,
      answers: {
        '111': {t: START - 5, p: []},
        '222': {t: 'now', p: []},
        '333': {t: START - 5},
        '444': {t: START - 5, p: [{id: 'x'}]},
        'not an id': {t: START - 5, p: []},
        '555': {t: START - 5, p: [post(9)]},
      },
    });
    expect([...parseShared(stored, BASE, START).keys()]).toEqual([
      '111',
      '555',
    ]);
  });

  it('pass over an answer older than SHARED_MAX_AGE_MS, or from a time to come', () => {
    const kept = serializeShared(
      BASE,
      new Map([
        ['111', answer(SHARED_MAX_AGE_MS)],
        ['222', answer(SHARED_MAX_AGE_MS + 1)],
        ['333', answer(-1)],
      ]),
    );
    expect([...parseShared(kept, BASE, START).keys()]).toEqual(['111']);
  });
});

describe('mergeShared', () => {
  it('takes the later answer of an artwork, whichever side has it', () => {
    const merged = mergeShared(
      new Map([
        ['111', answer(500)],
        ['222', answer(100, [post(1)])],
      ]),
      new Map([
        ['111', answer(50, [post(2)])],
        ['222', answer(900)],
        ['333', answer(10)],
      ]),
      START,
    );
    expect(merged).toEqual(
      new Map([
        ['333', answer(10)],
        ['111', answer(50, [post(2)])],
        ['222', answer(100, [post(1)])],
      ]),
    );
  });

  it('drops what is older than SHARED_MAX_AGE_MS', () => {
    const merged = mergeShared(
      new Map([['111', answer(SHARED_MAX_AGE_MS + 1)]]),
      new Map([['222', answer(SHARED_MAX_AGE_MS)]]),
      START,
    );
    expect([...merged.keys()]).toEqual(['222']);
  });

  it('keeps the SHARED_MAX_ENTRIES latest answers', () => {
    const stored = new Map(
      Array.from(Array(SHARED_MAX_ENTRIES).keys(), i => [
        String(1000 + i),
        answer(1_000 + i),
      ]),
    );
    const merged = mergeShared(stored, new Map([['1', answer(0)]]), START);
    expect(merged.size).toBe(SHARED_MAX_ENTRIES);
    expect(merged.has('1')).toBe(true);
    // The oldest of those stored gave way.
    expect(merged.has(String(1000 + SHARED_MAX_ENTRIES - 1))).toBe(false);
    expect(merged.has(String(1000 + SHARED_MAX_ENTRIES - 2))).toBe(true);
  });
});

describe('SharedAnswers', () => {
  it('knows what another tab kept, while it is young enough', () => {
    const store = storage();
    store.value = serializeShared(
      BASE,
      new Map([['111', answer(60_000, [post(5)])]]),
    );
    const shared = new SharedAnswers(store, BASE);
    expect(shared.get('111')).toEqual(answer(60_000, [post(5)]));
    expect(shared.get('222')).toBeUndefined();
    vi.advanceTimersByTime(SHARED_MAX_AGE_MS - 60_000 + 1);
    expect(shared.get('111')).toBeUndefined();
  });

  it('writes its answers together, SHARED_WRITE_DELAY_MS after the first', () => {
    const store = storage();
    const shared = new SharedAnswers(store, BASE);
    shared.put('111', answer(0, [post(5)]));
    vi.advanceTimersByTime(SHARED_WRITE_DELAY_MS - 1);
    shared.put('222', answer(0));
    expect(store.writes).toBe(0);
    vi.advanceTimersByTime(1);
    expect(store.writes).toBe(1);
    expect([...parseShared(store.value, BASE, Date.now()).keys()]).toEqual([
      '111',
      '222',
    ]);
    // Nothing more to write: no timer is left.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('adds to what another tab wrote meanwhile, and knows that too', () => {
    const store = storage();
    const shared = new SharedAnswers(store, BASE);
    shared.put('111', answer(0));
    // Another tab writes while this one waits.
    store.value = serializeShared(BASE, new Map([['222', answer(0)]]));
    vi.advanceTimersByTime(SHARED_WRITE_DELAY_MS);
    expect(new Set(parseShared(store.value, BASE, Date.now()).keys())).toEqual(
      new Set(['111', '222']),
    );
    expect(shared.get('222')).toEqual(answer(0));
  });

  it('writes at once when told to, and nothing when it has nothing new', () => {
    const store = storage();
    const shared = new SharedAnswers(store, BASE);
    shared.flush();
    expect(store.writes).toBe(0);
    shared.put('111', answer(0));
    shared.flush();
    expect(store.writes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    shared.flush();
    expect(store.writes).toBe(1);
  });

  it('reads again what the other tabs kept when asked', () => {
    const store = storage();
    const shared = new SharedAnswers(store, BASE);
    expect(shared.get('111')).toBeUndefined();
    store.value = serializeShared(BASE, new Map([['111', answer(0)]]));
    expect(shared.get('111')).toBeUndefined();
    shared.read();
    expect(shared.get('111')).toEqual(answer(0));
  });

  it('knows its own answers before they are written', () => {
    const shared = new SharedAnswers(storage(), BASE);
    shared.put('111', answer(0, [post(5)]));
    expect(shared.get('111')).toEqual(answer(0, [post(5)]));
  });
});
