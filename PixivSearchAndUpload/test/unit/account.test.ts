import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {
  ACCOUNT_MAX_AGE_MS,
  ACCOUNT_PROBLEM_AGE_MS,
  AccountCheck,
  readProfile,
} from '../../src/account';
import type {Account} from '../../src/account';
import type {FetchResult} from '../../src/lookup/response';

const BASE = 'https://danbooru.donmai.us/';
const START = 1_000_000_000;

beforeEach(() => {
  vi.useFakeTimers({now: START});
});

afterEach(() => {
  vi.useRealTimers();
});

/** A profile answer. */
function profile(body: unknown, status = 200): FetchResult {
  return {kind: 'response', status, text: JSON.stringify(body)};
}

const LOGGED_IN = profile({id: 7, enable_safe_mode: false});

describe('readProfile', () => {
  it('reads who is asking and whether safe mode is on', () => {
    expect(readProfile(profile({id: null, enable_safe_mode: false}))).toEqual({
      anonymous: true,
      safeMode: false,
    });
    expect(readProfile(LOGGED_IN)).toEqual({anonymous: false, safeMode: false});
    expect(readProfile(profile({id: 7, enable_safe_mode: true}))).toEqual({
      anonymous: false,
      safeMode: true,
    });
  });

  it('reads nothing from anything but a profile', () => {
    const answers: FetchResult[] = [
      {kind: 'network'},
      {kind: 'timeout'},
      profile({id: 7}, 403),
      profile({id: 7}, 500),
      {kind: 'response', status: 200, text: '<html>'},
      profile([]),
      profile({name: 'x'}),
    ];
    expect(answers.map(readProfile)).toEqual(answers.map(() => null));
  });
});

/** An account check over a fake Danbooru and store, and what it did. */
interface Rig {
  readonly check: AccountCheck;
  readonly asked: string[];
  readonly found: Account[];
  readonly store: {value: unknown};
  readonly page: {visible: boolean; online: boolean};
  answer: FetchResult;
}

/** Sets up an account check with what the store holds at first. */
function rig(initial?: unknown): Rig {
  const store = {value: initial};
  const page = {visible: true, online: true};
  const r: Rig = {
    check: new AccountCheck(
      {
        fetch: async url => {
          r.asked.push(url);
          return Promise.resolve(r.answer);
        },
        isVisible: () => page.visible,
        isOnline: () => page.online,
        found: account => {
          r.found.push(account);
        },
      },
      {
        read: () => store.value,
        write: value => {
          store.value = value;
        },
      },
      BASE,
    ),
    asked: [],
    found: [],
    store,
    page,
    answer: LOGGED_IN,
  };
  return r;
}

/** A check stored by another tab. */
function stored(more: Record<string, unknown> = {}): string {
  return JSON.stringify({
    host: BASE,
    at: START - 60_000,
    anonymous: false,
    safeMode: false,
    ...more,
  });
}

/** Lets the check's promise settle, and time pass. */
async function wait(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

describe('AccountCheck', () => {
  it('checks the account at start, tells what it found and stores it', async () => {
    const r = rig();
    r.answer = profile({id: null, enable_safe_mode: false});
    r.check.returned();
    await wait();
    expect(r.asked).toEqual([`${BASE}profile.json`]);
    expect(r.found).toEqual([{anonymous: true, safeMode: false}]);
    expect(JSON.parse(String(r.store.value))).toEqual({
      host: BASE,
      at: START,
      anonymous: true,
      safeMode: false,
    });
  });

  it('takes a recent check from another tab that found nothing wrong', async () => {
    const r = rig(stored());
    r.check.returned();
    r.check.returned();
    await wait();
    expect(r.asked).toEqual([]);
    expect(r.found).toEqual([]);
  });

  it.each([
    {what: 'the account logged out', value: {anonymous: true}},
    {what: 'safe mode on', value: {safeMode: true}},
  ])(
    'takes a check from another tab that found $what in the last five minutes, and tells nothing',
    async ({value}) => {
      const r = rig(stored(value));
      r.check.returned();
      await wait();
      expect(r.asked).toEqual([]);
      expect(r.found).toEqual([]);
    },
  );

  it.each(
    [
      [
        'found the account logged out over five minutes ago',
        stored({anonymous: true, at: START - ACCOUNT_PROBLEM_AGE_MS - 1}),
      ],
      [
        'found safe mode on over five minutes ago',
        stored({safeMode: true, at: START - ACCOUNT_PROBLEM_AGE_MS - 1}),
      ],
      [
        'is older than ten minutes',
        stored({at: START - ACCOUNT_MAX_AGE_MS - 1}),
      ],
      ['comes from the future', stored({at: START + 1_000})],
      ['was made for another Danbooru', stored({host: 'https://example.com/'})],
      ['is not a check', '{"at": "x"}'],
      ['is not JSON', 'nope'],
    ].map(([what, value]) => ({what, value})),
  )('checks again when the stored check $what', async ({value}) => {
    const r = rig(value);
    r.check.returned();
    await wait();
    expect(r.asked).toHaveLength(1);
  });

  it('waits for the tab to be shown, and for the network', async () => {
    const r = rig();
    r.page.visible = false;
    r.check.returned();
    r.page.visible = true;
    r.page.online = false;
    r.check.returned();
    await wait();
    expect(r.asked).toEqual([]);
    r.page.online = true;
    r.check.returned();
    await wait();
    expect(r.asked).toHaveLength(1);
  });

  it('checks again on a return only after ten minutes when all was well', async () => {
    const r = rig();
    r.check.returned();
    await wait();
    r.check.returned();
    await wait(ACCOUNT_MAX_AGE_MS);
    r.check.returned();
    await wait();
    expect(r.asked).toHaveLength(1);
    await wait(1);
    r.check.returned();
    await wait();
    expect(r.asked).toHaveLength(2);
  });

  it('checks again on a return five minutes after it found the account logged out', async () => {
    const r = rig();
    r.answer = profile({id: null});
    r.check.returned();
    await wait();
    r.check.returned();
    await wait(ACCOUNT_PROBLEM_AGE_MS);
    r.check.returned();
    await wait();
    expect(r.asked).toHaveLength(1);
    await wait(1);
    r.check.returned();
    await wait();
    expect(r.asked).toHaveLength(2);
  });

  it('checks again on returns every five minutes while something is wrong', async () => {
    const r = rig();
    r.answer = profile({id: 7, enable_safe_mode: true});
    r.check.returned();
    await wait(ACCOUNT_PROBLEM_AGE_MS + 1);
    r.check.returned();
    await wait();
    expect(r.asked).toHaveLength(2);
    // Safe mode was switched off meanwhile.
    r.answer = LOGGED_IN;
    await wait(ACCOUNT_PROBLEM_AGE_MS + 1);
    r.check.returned();
    await wait();
    r.check.returned();
    await wait();
    expect(r.asked).toHaveLength(3);
    expect(r.found.at(-1)).toEqual({anonymous: false, safeMode: false});
  });

  it('keeps nothing from a check that failed, and tries again on a return', async () => {
    const r = rig();
    r.answer = {kind: 'network'};
    r.check.returned();
    await wait();
    expect(r.found).toEqual([]);
    expect(r.store.value).toBeUndefined();
    r.answer = LOGGED_IN;
    r.check.returned();
    await wait();
    expect(r.asked).toHaveLength(2);
    expect(r.found).toHaveLength(1);
  });

  it('sends one check at a time', async () => {
    const r = rig();
    r.check.returned();
    r.check.returned();
    r.check.returned();
    await wait();
    expect(r.asked).toHaveLength(1);
  });

  it("takes another tab's later check over its own", async () => {
    const r = rig();
    r.answer = profile({id: null});
    r.check.returned();
    await wait();
    await wait(60_000);
    // Another tab logged in and checked since.
    r.store.value = stored({at: START + 30_000});
    r.check.returned();
    await wait();
    expect(r.asked).toHaveLength(1);
  });
});
