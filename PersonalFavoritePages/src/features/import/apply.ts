// Import: writing the plan (phase 2, T2.4 #7; PLAN D10).
import {
  ENTRY_LIMIT,
  FULL_ERROR,
  STORE_PAGE_STATE,
  STORE_PAGES,
} from '../../config';
import type {User} from '../../model/user';
import {newId, requestToPromise, withStores} from '../../storage/db';
import {isWatched} from '../../model/record';
import {forgetPageState, putWatchState} from '../../storage/page-state';
import {getAllForUser} from '../../storage/pages';
import type {ReadImport} from './parse';
import {planAdd, planSync, savedAfter} from './plan';

/**
 * Applies an import in one transaction, planned again on what is stored
 * at that moment (another tab may have changed it since the preview). A
 * record id that belongs to another account on this browser is never
 * written over: such a page gets a new id. A page deleted for good or
 * given another address loses its state (feature B), and one no longer
 * watched its starting point (feature C). Any failure leaves the list as
 * it was.
 * @param user
 * @param parsed What parseImport returned.
 * @param options Add mode.
 * @return The counts.
 */
export function applyImport(
  user: User,
  parsed: ReadImport,
  options: {includeMemos: boolean; skip: Set<string>},
): Promise<Record<string, number>> {
  return withStores(
    [STORE_PAGES, STORE_PAGE_STATE],
    'readwrite',
    async (store, state) => {
      const local = await getAllForUser(store, user.id);
      const plan =
        parsed.mode === 'sync'
          ? planSync(user.id, local, parsed.pages)
          : planAdd(user.id, local, parsed.pages, {
              ...options,
              now: Date.now(),
            });
      if (savedAfter(local, plan) > ENTRY_LIMIT) throw new Error(FULL_ERROR);
      const own = new Map(local.map(record => [record.id, record]));
      const deleted = [...plan.deletes].filter(id => own.has(id));
      for (const id of deleted) await requestToPromise(store.delete(id));
      for (const record of plan.puts) {
        if (
          !own.has(record.id) &&
          (await requestToPromise(store.get(record.id)))
        ) {
          record.id = newId();
        }
        await requestToPromise(store.put(record));
      }
      const moved = plan.puts
        .filter(record => {
          const before = own.get(record.id);
          return before !== undefined && before.url !== record.url;
        })
        .map(record => record.id);
      await forgetPageState(state, [...deleted, ...moved]);
      // A watch turned off (or removed) on another device drops this
      // device's starting point too (feature C).
      for (const record of plan.puts) {
        const before = own.get(record.id);
        if (before && isWatched(before) && !isWatched(record)) {
          await putWatchState(state, user.id, record.id, null);
        }
      }
      return plan.counts;
    },
  );
}
