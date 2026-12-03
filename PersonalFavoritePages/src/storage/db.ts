// The IndexedDB connection and its transaction helper (phase 2, T2.4 #4).
// Every public storage function takes the account id explicitly and reads
// through a per-user index, so no code path can see another account's
// records (PLAN D2-3). Deletions are tombstones (deletedAt) so they can
// travel through Sync exports (PLAN D1-6, Resolved 9).
import {
  DB_NAME,
  DB_VERSION,
  LOG_PREFIX,
  STORE_PAGE_STATE,
  STORE_PAGES,
  STORE_SETTINGS,
} from '../config';

let dbPromise: Promise<IDBDatabase> | null = null;

/**
 * Called after every committed read-write transaction over the pages
 * store, whoever wrote: sync (feature E, E.4) follows the list's changes
 * from here rather than from each place that changes it.
 */
export const pageWriteListeners = new Set<() => void>();

/** Opens the database once per page and reuses the connection. */
export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    // Each step adds only what is missing, so an older database keeps its
    // records and a new one gets everything at once.
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PAGES)) {
        const pages = db.createObjectStore(STORE_PAGES, {keyPath: 'id'});
        pages.createIndex('by_user', 'userId');
        pages.createIndex('by_user_url', ['userId', 'url'], {unique: true});
        pages.createIndex('by_user_created', ['userId', 'createdAt']);
        pages.createIndex('by_user_order', ['userId', 'sortOrder']);
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, {keyPath: 'key'});
      }
      // Version 2 (feature B).
      if (!db.objectStoreNames.contains(STORE_PAGE_STATE)) {
        const state = db.createObjectStore(STORE_PAGE_STATE, {keyPath: 'id'});
        state.createIndex('by_user', 'userId');
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // A newer version of the script is upgrading the schema in another
      // tab: let go so that tab is not blocked.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
    request.onblocked = () => {
      console.warn(LOG_PREFIX, 'database upgrade blocked by another tab');
    };
  });
  return dbPromise;
}

/** @return Settles with the request's result or error. */
export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Runs `work` in a single transaction over one store; see withStores.
 * @param storeName
 * @param mode 'readonly' or 'readwrite'.
 * @param work
 */
export function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => T | Promise<T>,
): Promise<T> {
  return withStores([storeName], mode, work);
}

/**
 * Runs `work` in a single transaction over `storeNames`, handing it the
 * stores in that order, and resolves with its return value once the
 * transaction has committed. If `work` throws, the transaction is aborted
 * so partial writes roll back. `work` may await IndexedDB requests but
 * nothing else, or the transaction auto-commits early.
 * @param storeNames
 * @param mode 'readonly' or 'readwrite'.
 * @param work
 */
export async function withStores<T>(
  storeNames: readonly string[],
  mode: IDBTransactionMode,
  work: (...stores: IDBObjectStore[]) => T | Promise<T>,
): Promise<T> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([...storeNames], mode);
    let result: T;
    let failed = false;
    tx.oncomplete = () => {
      if (failed) return;
      resolve(result);
      if (mode === 'readwrite' && storeNames.includes(STORE_PAGES)) {
        for (const listener of pageWriteListeners) {
          try {
            listener();
          } catch (err) {
            console.error(LOG_PREFIX, err);
          }
        }
      }
    };
    tx.onabort = () => {
      if (!failed) reject(tx.error || new Error('transaction aborted'));
    };
    Promise.resolve()
      .then(() => work(...storeNames.map(name => tx.objectStore(name))))
      .then(
        value => {
          result = value;
        },
        err => {
          failed = true;
          try {
            tx.abort();
          } catch {
            // Already finished; nothing left to roll back.
          }
          reject(err);
        },
      );
  });
}

/** @return A random record id, stable across devices. */
export function newId(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
