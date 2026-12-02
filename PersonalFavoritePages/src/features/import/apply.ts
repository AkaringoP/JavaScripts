// Import: writing the plan (phase 2, T2.4 #7; PLAN D10).
import {ENTRY_LIMIT, FULL_ERROR, STORE_PAGES} from '../../config';
import type {User} from '../../model/user';
import {newId, requestToPromise, withStore} from '../../storage/db';
import {getAllForUser} from '../../storage/pages';
import type {ReadImport} from './parse';
import {planAdd, planSync, savedAfter} from './plan';

/**
 * Applies an import in one transaction, planned again on what is stored
 * at that moment (another tab may have changed it since the preview). A
 * record id that belongs to another account on this browser is never
 * written over: such a page gets a new id. Any failure leaves the list
 * as it was.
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
  return withStore(STORE_PAGES, 'readwrite', async store => {
    const local = await getAllForUser(store, user.id);
    const plan =
      parsed.mode === 'sync'
        ? planSync(user.id, local, parsed.pages)
        : planAdd(user.id, local, parsed.pages, {...options, now: Date.now()});
    if (savedAfter(local, plan) > ENTRY_LIMIT) throw new Error(FULL_ERROR);
    const own = new Set(local.map(record => record.id));
    for (const id of plan.deletes) {
      if (own.has(id)) await requestToPromise(store.delete(id));
    }
    for (const record of plan.puts) {
      if (
        !own.has(record.id) &&
        (await requestToPromise(store.get(record.id)))
      ) {
        record.id = newId();
      }
      await requestToPromise(store.put(record));
    }
    return plan.counts;
  });
}
