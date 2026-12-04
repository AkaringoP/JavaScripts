// Settings and the daily check claims, in the settings store (phase 2,
// T2.4 #4; feature B).
import {
  DAILY_CHECK_INTERVAL_MS,
  DEFAULT_SETTINGS,
  PAGE_SIZES,
  SETTINGS_KEY,
  SORT_MODES,
  STORE_SETTINGS,
  SYNC_HINT_KEY,
  SYNC_INTERVAL_MS,
  SYNC_LEASE_MS,
  type DailyCheckKind,
  type PageSize,
  type Settings,
  type SortDir,
  type SortMode,
} from '../config';
import {isPlainObject} from '../model/json';
import type {UserId} from '../model/user';
import {requestToPromise, withStore} from './db';

/**
 * Settings are per browser, not per account (PLAN D1-3).
 * @return Stored settings over the defaults.
 */
export async function getSettings(): Promise<Settings> {
  const row = await withStore(STORE_SETTINGS, 'readonly', store =>
    requestToPromise(store.get(SETTINGS_KEY)),
  );
  return readSettings(row ? row.value : null);
}

/**
 * The settings a stored row gives: the order last picked (Resolved 37)
 * and what Settings changed. Anything unknown or damaged in the row
 * falls back to its default, so it cannot break the list (Resolved 60).
 * @param stored
 */
export function readSettings(stored: unknown): Settings {
  const row = isPlainObject(stored) ? stored : {};
  const knownSort = SORT_MODES.some(({value}) => value === row.defaultSort);
  const knownDir = ['asc', 'desc'].includes(row.defaultSortDir as string);
  return {
    defaultSort: knownSort
      ? (row.defaultSort as SortMode)
      : DEFAULT_SETTINGS.defaultSort,
    defaultSortDir: knownDir
      ? (row.defaultSortDir as SortDir)
      : DEFAULT_SETTINGS.defaultSortDir,
    showMemoBand: flag(row.showMemoBand, DEFAULT_SETTINGS.showMemoBand),
    showTagFlags: flag(row.showTagFlags, DEFAULT_SETTINGS.showTagFlags),
    quickSave: flag(row.quickSave, DEFAULT_SETTINGS.quickSave),
    openLatest: flag(row.openLatest, DEFAULT_SETTINGS.openLatest),
    newFirst: flag(row.newFirst, DEFAULT_SETTINGS.newFirst),
    confirmRemove: flag(row.confirmRemove, DEFAULT_SETTINGS.confirmRemove),
    pageSize: PAGE_SIZES.includes(row.pageSize as PageSize)
      ? (row.pageSize as PageSize)
      : DEFAULT_SETTINGS.pageSize,
  };
}

/**
 * @param value A stored switch.
 * @param fallback Its default, for anything but true or false.
 */
function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Stores the order last picked (Resolved 37) or a change made in
 * Settings; only known fields are kept.
 * @param partial
 * @return The full settings now in effect.
 */
export function saveSettings(partial: Partial<Settings>): Promise<Settings> {
  return withStore(STORE_SETTINGS, 'readwrite', async store => {
    const row = await requestToPromise(store.get(SETTINGS_KEY));
    const stored = row && isPlainObject(row.value) ? row.value : {};
    const next = readSettings({...stored, ...partial});
    await requestToPromise(
      store.put({
        key: SETTINGS_KEY,
        value: {
          defaultSort: next.defaultSort,
          defaultSortDir: next.defaultSortDir,
          showMemoBand: next.showMemoBand,
          showTagFlags: next.showTagFlags,
          quickSave: next.quickSave,
          openLatest: next.openLatest,
          newFirst: next.newFirst,
          confirmRemove: next.confirmRemove,
          pageSize: next.pageSize,
        },
      }),
    );
    return next;
  });
}

/** @return The settings row key that holds a daily check's last time. */
function dailyCheckKey(userId: UserId, kind: DailyCheckKind): string {
  return `${kind}CheckedAt:${userId}`;
}

/**
 * Claims this browser's daily check of one kind for the account
 * (Resolved 51, feature B): when the last one is a day old, `now` is
 * recorded as its time, in one transaction, so of two tabs opening the
 * list together only one checks (Resolved 60). Each kind has its own
 * time, so one that fails is tried again without the others.
 * @param userId
 * @param kind
 * @param now
 * @return The last check's time (0 if never) once claimed; null when the
 *     next check is not due yet.
 */
export function claimDailyCheck(
  userId: UserId,
  kind: DailyCheckKind,
  now: number,
): Promise<number | null> {
  const key = dailyCheckKey(userId, kind);
  return withStore(STORE_SETTINGS, 'readwrite', async store => {
    const row = await requestToPromise(store.get(key));
    const last = row && Number.isFinite(row.value) ? row.value : 0;
    // A time ahead of now (a clock set back since) holds nothing up.
    if (last <= now && now - last < DAILY_CHECK_INTERVAL_MS) return null;
    await requestToPromise(store.put({key, value: now}));
    return last;
  });
}

/**
 * Puts back the time claimDailyCheck replaced, after a failed check, so
 * the next list page tries again.
 */
export async function restoreDailyCheckTime(
  userId: UserId,
  kind: DailyCheckKind,
  time: number,
): Promise<void> {
  await withStore(STORE_SETTINGS, 'readwrite', store =>
    requestToPromise(
      store.put({key: dailyCheckKey(userId, kind), value: time}),
    ),
  );
}

/**
 * This browser's sync of one account (feature E, E.4), in the settings
 * row `sync:<userId>`: never exported or synced.
 */
export type SyncState = {
  /** When a tab claimed the sync that is running; 0 for none. */
  claimedAt: number;
  /** When the last sync was tried, and when one last went through. */
  triedAt: number;
  syncedAt: number;
  /** The SHA-256 of the list as the last sync left it ('' for none). */
  hash: string;
  /**
   * Writes to the list this browser noted (pageWriteListeners), and how
   * many there were when the last sync that went through read the list:
   * the list changed since when they differ. The schedule reads them, not
   * the list (final review R32: hashing it on every page took 0.4 s at
   * 10,000 pages).
   */
  changes: number;
  syncedChanges: number;
  /**
   * The data file as the last sync that went through found it, when that
   * sync wrote nothing (the store's version; '' after a write): while the
   * file is still that, it holds nothing the list here lacks, and is not
   * downloaded again (final review R39).
   */
  fileVersion: string;
  /** Why the last sync failed ('' when it went through). */
  error: string;
  /** How many syncs in a row failed; the wait grows with it. */
  fails: number;
  /** No sync before this (GitHub's rate limit). */
  retryAt: number;
};

const NO_SYNC: SyncState = {
  claimedAt: 0,
  triedAt: 0,
  syncedAt: 0,
  hash: '',
  changes: 0,
  syncedChanges: 0,
  fileVersion: '',
  error: '',
  fails: 0,
  retryAt: 0,
};

const syncKey = (userId: UserId) => `sync:${userId}`;

/** @return The row's fields, any malformed one at its start value. */
function readSyncRow(value: unknown): SyncState {
  const row = isPlainObject(value) ? value : {};
  const number = (name: keyof SyncState) =>
    Number.isFinite(row[name]) ? (row[name] as number) : 0;
  const text = (name: keyof SyncState) =>
    typeof row[name] === 'string' ? (row[name] as string) : '';
  return {
    claimedAt: number('claimedAt'),
    triedAt: number('triedAt'),
    syncedAt: number('syncedAt'),
    hash: text('hash'),
    changes: number('changes'),
    syncedChanges: number('syncedChanges'),
    fileVersion: text('fileVersion'),
    error: text('error'),
    fails: number('fails'),
    retryAt: number('retryAt'),
  };
}

/** @return This browser's sync state of the account. */
export async function readSyncState(userId: UserId): Promise<SyncState> {
  const row = await withStore(STORE_SETTINGS, 'readonly', store =>
    requestToPromise(store.get(syncKey(userId))),
  );
  return row ? readSyncRow(row.value) : {...NO_SYNC};
}

/**
 * Claims the account's sync for this tab, in one transaction, so of two
 * tabs only one syncs. Not while another tab's claim is younger than
 * SYNC_LEASE_MS (a claim from the future, after the clock went back, is
 * not held to), nor before `retryAt` (up to an hour ahead).
 * @param userId
 * @param now
 * @param due Whether a sync is due, given the state.
 * @return The state before the claim; 'busy' when another tab holds it;
 *     'not due'.
 */
export function claimSync(
  userId: UserId,
  now: number,
  due: (state: SyncState) => boolean,
): Promise<SyncState | 'busy' | 'not due'> {
  return withStore(STORE_SETTINGS, 'readwrite', async store => {
    const row = await requestToPromise(store.get(syncKey(userId)));
    const state = row ? readSyncRow(row.value) : {...NO_SYNC};
    if (
      state.claimedAt &&
      state.claimedAt <= now &&
      now - state.claimedAt < SYNC_LEASE_MS
    ) {
      return 'busy';
    }
    // A retryAt further off than a sync's interval came from a clock since
    // set back (GitHub's limits reset within the hour).
    const waiting =
      state.retryAt > now && state.retryAt - now <= 12 * SYNC_INTERVAL_MS;
    if (waiting || !due(state)) {
      return 'not due';
    }
    await requestToPromise(
      store.put({
        key: syncKey(userId),
        value: {...state, claimedAt: now, triedAt: now},
      }),
    );
    return state;
  });
}

/**
 * Keeps a running sync's claim alive: a sync may take longer than
 * SYNC_LEASE_MS, and a claim that lapsed would let another tab start one
 * beside it.
 * @param userId
 * @param claimedAt The claim as this tab last set it.
 * @param now
 * @return Whether the claim was this tab's still, and is now `now`.
 */
export function renewSyncClaim(
  userId: UserId,
  claimedAt: number,
  now: number,
): Promise<boolean> {
  return withStore(STORE_SETTINGS, 'readwrite', async store => {
    const row = await requestToPromise(store.get(syncKey(userId)));
    if (!row || readSyncRow(row.value).claimedAt !== claimedAt) return false;
    await requestToPromise(
      store.put({key: syncKey(userId), value: {...row.value, claimedAt: now}}),
    );
    return true;
  });
}

/**
 * Ends the claim with what the sync found.
 * @param userId
 * @param result A sync that went through gives `hash`, `syncedAt`,
 *     `syncedChanges` and `fileVersion` and clears `error`; a failed one
 *     gives `error` (and `retryAt`).
 *     `fails` is counted from them (one more after an error, none after
 *     a sync that went through) unless given, to put a state back.
 */
export function finishSync(
  userId: UserId,
  result: Partial<Omit<SyncState, 'claimedAt' | 'triedAt'>>,
): Promise<void> {
  return withStore(STORE_SETTINGS, 'readwrite', async store => {
    const row = await requestToPromise(store.get(syncKey(userId)));
    const state = row ? readSyncRow(row.value) : {...NO_SYNC};
    await requestToPromise(
      store.put({
        key: syncKey(userId),
        value: {
          ...state,
          retryAt: 0,
          fails: result.error ? state.fails + 1 : 0,
          ...result,
          claimedAt: 0,
        },
      }),
    );
  });
}

/**
 * Counts a write to the account's list, for the sync schedule.
 * @param userId
 */
export function noteListChange(userId: UserId): Promise<void> {
  return withStore(STORE_SETTINGS, 'readwrite', async store => {
    const row = await requestToPromise(store.get(syncKey(userId)));
    const state = row ? readSyncRow(row.value) : {...NO_SYNC};
    await requestToPromise(
      store.put({
        key: syncKey(userId),
        value: {...state, changes: state.changes + 1},
      }),
    );
  });
}

/** Forgets the account's sync state (sync turned off, or reconnected). */
export function forgetSyncState(userId: UserId): Promise<void> {
  return withStore(STORE_SETTINGS, 'readwrite', async store => {
    await requestToPromise(store.delete(syncKey(userId)));
  });
}

const hintKey = (userId: UserId) => `${SYNC_HINT_KEY}:${userId}`;

/**
 * @param userId
 * @return Whether the account's hint to turn sync on, shown when its
 *     Backup is imported, was dismissed on this browser (E.6).
 */
export async function isSyncHintDismissed(userId: UserId): Promise<boolean> {
  const row = await withStore(STORE_SETTINGS, 'readonly', store =>
    requestToPromise(store.get(hintKey(userId))),
  );
  return row?.value === true;
}

/** Dismisses that hint for the account, on this browser. */
export function dismissSyncHint(userId: UserId): Promise<void> {
  return withStore(STORE_SETTINGS, 'readwrite', async store => {
    await requestToPromise(store.put({key: hintKey(userId), value: true}));
  });
}
