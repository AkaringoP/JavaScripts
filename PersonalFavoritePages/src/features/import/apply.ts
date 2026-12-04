// Import: writing the plan (phase 2, T2.4 #7; PLAN D10).
import {
  ENTRY_LIMIT,
  FULL_ERROR,
  STORE_PAGE_STATE,
  STORE_PAGES,
  STORE_SETTINGS,
} from '../../config';
import type {User} from '../../model/user';
import {newId, requestToPromise, withStores} from '../../storage/db';
import {isWatched, type PageRecord} from '../../model/record';
import type {PageState} from '../../model/page-state';
import {
  forgetPageState,
  handOnPageState,
  noteNewItems,
  putWatchState,
} from '../../storage/page-state';
import {getAllForUser, listAllRecords} from '../../storage/pages';
import type {ReadImport} from './parse';
import {planAdd, planSync, savedAfter} from './plan';

/**
 * Applies an import in one transaction, planned again on what is stored
 * at that moment (another tab may have changed it since the preview). A
 * record id that belongs to another account on this browser is never
 * written over: such a page gets a new id. A page deleted for good or
 * given another address loses its state (feature B), and one no longer
 * watched its starting point (feature C); a record that takes the place
 * of one here at the same address takes its state over. Any failure
 * leaves the list as it was.
 *
 * The plan is made once before, without a write transaction: an import
 * that changes nothing (most syncs) then writes nothing, and nobody is
 * told the list changed (pageWriteListeners).
 * @param user
 * @param parsed What parseImport returned.
 * @param options Add mode.
 * @return The counts.
 */
export async function applyImport(
  user: User,
  parsed: ReadImport,
  options: {includeMemos: boolean; skip: Set<string>},
): Promise<Record<string, number>> {
  const planFor = (local: PageRecord[]) =>
    parsed.mode === 'sync'
      ? planSync(user.id, local, parsed.pages)
      : planAdd(user.id, local, parsed.pages, {...options, now: Date.now()});
  const first = planFor(await listAllRecords(user.id));
  if (!first.puts.length && !first.deletes.length) return first.counts;
  return withStores(
    [STORE_PAGES, STORE_PAGE_STATE, STORE_SETTINGS],
    'readwrite',
    async (store, state, settings) => {
      const local = await getAllForUser(store, user.id);
      const plan = planFor(local);
      if (savedAfter(local, plan) > ENTRY_LIMIT) throw new Error(FULL_ERROR);
      const own = new Map(local.map(record => [record.id, record]));
      const ownByUrl = new Map(local.map(record => [record.url, record]));
      const deleted = new Set(plan.deletes.filter(id => own.has(id)));
      const moved = plan.puts
        .filter(record => {
          const before = own.get(record.id);
          return before !== undefined && before.url !== record.url;
        })
        .map(record => record.id);
      // Each step's requests are made all at once and then waited for
      // together: a wait per request is a turn of the event loop, and
      // 10,000 of them took seconds (final review R37). A transaction
      // answers its requests in the order made.
      // An address is one record's at a time (the unique index), so every
      // record that leaves its address goes first: two pages may swap
      // addresses, or one take the address another just left.
      await Promise.all(
        [...deleted, ...moved].map(id => requestToPromise(store.delete(id))),
      );
      // A record id that is another account's on this browser.
      const taken = await Promise.all(
        plan.puts.map(
          async record =>
            !own.has(record.id) &&
            (await requestToPromise(store.get(record.id))) !== undefined,
        ),
      );
      const written = plan.puts.map((record, i) => {
        // What this device had for the page: the record itself, or the
        // one that gave way to it at the same address.
        const stood = ownByUrl.get(record.url);
        const before =
          own.get(record.id) ||
          (stood && deleted.has(stood.id) ? stood : undefined);
        if (taken[i]) record.id = newId();
        return {record, before};
      });
      await Promise.all(
        written.map(({record}) => requestToPromise(store.put(record))),
      );
      const handed = new Map<string, PageState>();
      await Promise.all(
        written.map(async ({record, before}) => {
          if (!before) return;
          // The same page under another id (saved on two devices) keeps
          // what this device learned about its address.
          if (before.id !== record.id) {
            const moved = await handOnPageState(
              state,
              user.id,
              before.id,
              record.id,
            );
            if (moved) handed.set(record.id, moved);
          }
          // A watch turned off (or removed) on another device drops this
          // device's starting point too (feature C).
          if (isWatched(before) && !isWatched(record)) {
            await putWatchState(state, user.id, record.id, null);
          }
        }),
      );
      await noteNewItems(settings, user.id, handed);
      await forgetPageState(state, [...deleted, ...moved]);
      return plan.counts;
    },
  );
}
