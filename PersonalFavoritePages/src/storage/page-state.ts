// The page_state store (feature B): what the daily checks learned about
// each saved page, keyed by the page's id. A state follows its page: it
// goes when the record is deleted for good and when the page's address
// changes, since it described the old address. This device's own: never
// exported.
import {requestToPromise} from './db';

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
