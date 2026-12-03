// Settings and the daily check claims, in the settings store (phase 2,
// T2.4 #4; feature B).
import {
  DAILY_CHECK_INTERVAL_MS,
  DEFAULT_SETTINGS,
  PAGE_SIZES,
  SETTINGS_KEY,
  SORT_MODES,
  STORE_SETTINGS,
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
