// Settings and the alias-check claim, in the settings store (phase 2,
// T2.4 #4).
import {
  ALIAS_CHECK_INTERVAL_MS,
  ALIAS_CHECK_KEY,
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  SORT_MODES,
  STORE_SETTINGS,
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
 * The settings a stored row gives. Only the order last picked (Resolved
 * 37) and the memo band's switch (A1) are ever stored; the hotkeys stay
 * the defaults, as there is no Settings window to change them (Resolved
 * 57). Anything unknown or damaged in the row falls back to its default,
 * so it cannot break the list (Resolved 60).
 * @param stored
 */
export function readSettings(stored: unknown): Settings {
  const row = isPlainObject(stored) ? stored : {};
  const knownSort = SORT_MODES.some(({value}) => value === row.defaultSort);
  const knownDir = ['asc', 'desc'].includes(row.defaultSortDir as string);
  return {
    ...DEFAULT_SETTINGS,
    defaultSort: knownSort
      ? (row.defaultSort as SortMode)
      : DEFAULT_SETTINGS.defaultSort,
    defaultSortDir: knownDir
      ? (row.defaultSortDir as SortDir)
      : DEFAULT_SETTINGS.defaultSortDir,
    showMemoBand:
      typeof row.showMemoBand === 'boolean'
        ? row.showMemoBand
        : DEFAULT_SETTINGS.showMemoBand,
  };
}

/**
 * Stores the order last picked or the memo band's switch, the only
 * settings kept (Resolved 37, A1).
 * @param partial
 * @return The full settings now in effect.
 */
export function saveSettings(
  partial: Partial<
    Pick<Settings, 'defaultSort' | 'defaultSortDir' | 'showMemoBand'>
  >,
): Promise<Settings> {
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
        },
      }),
    );
    return next;
  });
}

/**
 * Claims this browser's daily check of the account's saved wiki pages
 * for aliased tags (Resolved 51): when the last one is a day old, `now`
 * is recorded as its time, in one transaction, so of two tabs opening
 * the list together only one checks (Resolved 60). The time is a row of
 * its own in the settings store, so it never mixes with the settings or
 * travels in an export.
 * @param userId
 * @param now
 * @return The last check's time (0 if never) once claimed; null when the
 *     next check is not due yet.
 */
export function claimAliasCheck(
  userId: UserId,
  now: number,
): Promise<number | null> {
  const key = `${ALIAS_CHECK_KEY}:${userId}`;
  return withStore(STORE_SETTINGS, 'readwrite', async store => {
    const row = await requestToPromise(store.get(key));
    const last = row && Number.isFinite(row.value) ? row.value : 0;
    // A time ahead of now (a clock set back since) holds nothing up.
    if (last <= now && now - last < ALIAS_CHECK_INTERVAL_MS) return null;
    await requestToPromise(store.put({key, value: now}));
    return last;
  });
}

/**
 * Puts back the time claimAliasCheck replaced, after a failed check, so
 * the next list page tries again.
 */
export async function restoreAliasCheckTime(
  userId: UserId,
  time: number,
): Promise<void> {
  await withStore(STORE_SETTINGS, 'readwrite', store =>
    requestToPromise(
      store.put({key: `${ALIAS_CHECK_KEY}:${userId}`, value: time}),
    ),
  );
}
