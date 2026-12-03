// The page_state store (feature B): what the daily checks learned about
// each saved page, keyed by the page's id. A state follows its page: it
// goes when the record is deleted for good and when the page's address
// changes, since it described the old address. This device's own: never
// exported.
import {STORE_PAGE_STATE, STORE_PAGES} from '../config';
import {isPlainObject} from '../model/json';
import {
  readTargetState,
  sameFindings,
  type PageState,
  type TargetState,
} from '../model/page-state';
import {isActive, type PageRecord} from '../model/record';
import type {UserId} from '../model/user';
import {requestToPromise, withStore, withStores} from './db';

/** What a daily check found for one saved page. */
export interface CheckResult {
  id: string;
  /** The address that was checked. */
  url: string;
  check: TargetState;
}

/**
 * @param raw A stored row.
 * @param userId The account it must belong to.
 * @return The row's usable part, or null for another account's or a
 *     damaged one.
 */
function readPageState(raw: unknown, userId: UserId): PageState | null {
  if (!isPlainObject(raw) || typeof raw.id !== 'string') return null;
  if (raw.userId !== userId) return null;
  const state: PageState = {id: raw.id, userId};
  const check = readTargetState(raw.check);
  if (check) state.check = check;
  return state;
}

/** @return The account's page states by page id. */
export async function listPageStates(
  userId: UserId,
): Promise<Map<string, PageState>> {
  const rows: unknown[] = await withStore(STORE_PAGE_STATE, 'readonly', store =>
    requestToPromise(store.index('by_user').getAll(userId)),
  );
  const states = rows
    .map(row => readPageState(row, userId))
    .filter((state): state is PageState => state !== null);
  return new Map(states.map(state => [state.id, state]));
}

/**
 * Stores what a daily check found, in one transaction with the pages
 * store. A result is kept only while its page is still the account's,
 * not removed, and at the address that was checked: an edit or a removal
 * made while Danbooru was being asked wins.
 * @param userId
 * @param results
 * @return The ids of pages whose findings changed.
 */
export function recordChecks(
  userId: UserId,
  results: readonly CheckResult[],
): Promise<string[]> {
  return withStores(
    [STORE_PAGES, STORE_PAGE_STATE],
    'readwrite',
    async (pages, states) => {
      const changed = await Promise.all(
        results.map(async ({id, url, check}) => {
          const record: PageRecord | undefined = await requestToPromise(
            pages.get(id),
          );
          if (
            !record ||
            record.userId !== userId ||
            !isActive(record) ||
            record.url !== url
          ) {
            return false;
          }
          const before = readPageState(
            await requestToPromise(states.get(id)),
            userId,
          );
          await requestToPromise(
            states.put({...(before || {}), id, userId, check}),
          );
          return !sameFindings(before?.check, check);
        }),
      );
      return results.filter((_, i) => changed[i]).map(result => result.id);
    },
  );
}

/**
 * Forgets what was learned about these pages, inside the caller's
 * transaction (the store must come from it, opened 'readwrite').
 * @param store The page_state store.
 * @param ids Page ids; one with no state is fine.
 */
export async function forgetPageState(
  store: IDBObjectStore,
  ids: Iterable<string>,
): Promise<void> {
  await Promise.all(
    [...new Set(ids)].map(id => requestToPromise(store.delete(id))),
  );
}
