/**
 * @fileoverview The groups of each post, kept in this browser (IndexedDB).
 */
import {emptyGroups} from './parser';
import type {Groups} from './parser';
import type {PostTagData} from './types';

const DB_NAME = 'GroupingTagsDB';
const DB_VERSION = 1;
const STORE_NAME = 'post_tags';

let dbPromise: Promise<IDBDatabase> | null = null;

/** Opens the database once for the page, and again after it closed. */
function openDB(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {keyPath: 'postId'});
      }
    };
    request.onsuccess = () => {
      request.result.onclose = () => {
        dbPromise = null;
      };
      resolve(request.result);
    };
    request.onerror = () => {
      // The next call tries again.
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

/** The groups of a saved row, as a copy that may be changed. */
function groupsOf(row: PostTagData | undefined): Groups {
  const groups = emptyGroups();
  for (const [name, tags] of Object.entries(row?.groups ?? {})) {
    groups[name] = [...tags];
  }
  return groups;
}

/** The post's saved groups. A post without any has an object without groups. */
export async function readGroups(postId: number): Promise<Groups> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const request = db
      .transaction(STORE_NAME, 'readonly')
      .objectStore(STORE_NAME)
      .get(postId);
    request.onsuccess = () =>
      resolve(groupsOf(request.result as PostTagData | undefined));
    request.onerror = () => reject(request.error);
  });
}

/**
 * Changes the post's saved groups in one transaction: the groups are read
 * again first, so that what another tab saved since this page read them is
 * not written over.
 *
 * @param change Gets the groups as they are saved now and returns them as
 *     they are to be. It cannot wait for anything: the transaction ends when
 *     nothing is asked of it.
 * @returns The groups as they are saved after the change.
 */
export async function changeGroups(
  postId: number,
  change: (saved: Groups) => Groups,
): Promise<Groups> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    let groups = emptyGroups();
    const fail = (error: unknown) => {
      reject(error ?? new Error('The groups were not saved.'));
    };

    const request = store.get(postId);
    request.onsuccess = () => {
      const row = request.result as PostTagData | undefined;
      const before = JSON.stringify(groupsOf(row));
      try {
        groups = change(groupsOf(row));
        // Unchanged groups are not written: the row keeps its mark of an
        // import from another user's Gist.
        if (JSON.stringify(groups) === before) return;
        if (Object.keys(groups).length === 0) {
          store.delete(postId);
        } else {
          const changed: PostTagData = {
            postId,
            updatedAt: Date.now(),
            isImported: false,
            groups,
          };
          store.put(changed);
        }
      } catch (error) {
        fail(error);
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(groups);
    transaction.onerror = () => fail(transaction.error);
    transaction.onabort = () => fail(transaction.error);
  });
}
