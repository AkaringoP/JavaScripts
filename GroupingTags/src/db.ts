/**
 * @fileoverview What this browser keeps of each post's groups (IndexedDB).
 *
 * Two databases. The old one holds the groups made before there was a server
 * and is only read. A tab that still runs a version from then keeps it open,
 * so a change of its form would wait for that tab to close.
 */
import {emptyRow} from './core/shared';
import type {OldGroups, SharedRow} from './core/shared';
import {emptyGroups, normalizeGroups} from './parser';
import type {Groups} from './parser';
import type {PostTagData} from './types';

interface Store {
  database: string;
  name: string;
}
const OLD: Store = {database: 'GroupingTagsDB', name: 'post_tags'};
const SHARED: Store = {database: 'GroupingTagsShared', name: 'posts'};

const opened = new Map<Store, Promise<IDBDatabase>>();

/** Opens a database once for the page, and again after it closed. */
function open(store: Store): Promise<IDBDatabase> {
  const before = opened.get(store);
  if (before) return before;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(store.database, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(store.name, {keyPath: 'postId'});
    };
    request.onsuccess = () => {
      request.result.onclose = () => opened.delete(store);
      resolve(request.result);
    };
    request.onerror = () => {
      // The next call tries again.
      opened.delete(store);
      reject(request.error);
    };
  });
  opened.set(store, opening);
  return opening;
}

async function read<T>(store: Store, postId: number): Promise<T | undefined> {
  const db = await open(store);
  return new Promise((resolve, reject) => {
    const request = db
      .transaction(store.name, 'readonly')
      .objectStore(store.name)
      .get(postId);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

/** Everything a store has. */
async function readAll<T>(store: Store): Promise<T[]> {
  const db = await open(store);
  return new Promise((resolve, reject) => {
    const request = db
      .transaction(store.name, 'readonly')
      .objectStore(store.name)
      .getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}

function oldGroupsOf(row: PostTagData): OldGroups | null {
  const groups: Groups = emptyGroups();
  // In lower case and each tag once, as groups are kept now. An old release
  // kept a tag as it was typed, which is not how the box shows it.
  for (const [name, tags] of Object.entries(normalizeGroups(row.groups))) {
    if (tags.length > 0) groups[name] = tags;
  }
  if (Object.keys(groups).length === 0) return null;
  return {groups, isImported: row.isImported === true};
}

/** The groups the post had in this browser before there was a server. */
export async function readOldGroups(postId: number): Promise<OldGroups | null> {
  const row = await read<PostTagData>(OLD, postId);
  return row ? oldGroupsOf(row) : null;
}

/** The old groups of every post, by the post's id. */
export async function readAllOld(): Promise<Map<number, OldGroups>> {
  const all = new Map<number, OldGroups>();
  for (const row of await readAll<PostTagData>(OLD)) {
    const old = oldGroupsOf(row);
    if (old) all.set(row.postId, old);
  }
  return all;
}

/** How many posts the old database has. */
export async function countOld(): Promise<number> {
  const db = await open(OLD);
  return new Promise((resolve, reject) => {
    const request = db
      .transaction(OLD.name, 'readonly')
      .objectStore(OLD.name)
      .count();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** What the browser keeps of every post, by the post's id. */
export async function readAllRows(): Promise<Map<number, SharedRow>> {
  const rows = await readAll<SharedRow & {postId: number}>(SHARED);
  return new Map(rows.map(row => [row.postId, row]));
}

/** What the browser keeps of the post. */
export async function readRow(postId: number): Promise<SharedRow> {
  return (await read<SharedRow>(SHARED, postId)) ?? emptyRow();
}

/** Forgets of every post that its old groups were sent. */
export async function clearOldSent(): Promise<void> {
  const db = await open(SHARED);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(SHARED.name, 'readwrite');
    const request = transaction.objectStore(SHARED.name).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const {isOldSent, ...row} = cursor.value as SharedRow;
      if (isOldSent && isBlank(row)) cursor.delete();
      else if (isOldSent) cursor.update(row);
      cursor.continue();
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** Whether a row says nothing that an empty one does not. */
function isBlank(row: SharedRow): boolean {
  return (
    !row.mine &&
    !row.isOldReplaced &&
    !row.isOldSent &&
    (row.server?.version ?? 0) === 0
  );
}

/**
 * Changes what the browser keeps of the post, in one transaction: it is read
 * again first, so that what another tab wrote since is not lost.
 *
 * @param change Cannot wait for anything: the transaction ends when nothing
 *     is asked of it. It returns the same object to leave the row alone.
 */
export async function updateRow(
  postId: number,
  change: (row: SharedRow) => SharedRow,
): Promise<SharedRow> {
  const db = await open(SHARED);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(SHARED.name, 'readwrite');
    const store = transaction.objectStore(SHARED.name);
    let after: SharedRow;
    const fail = (error: unknown) =>
      reject(error ?? new Error('The groups were not saved.'));

    const request = store.get(postId);
    request.onsuccess = () => {
      const before = (request.result as SharedRow | undefined) ?? emptyRow();
      try {
        after = change(before);
        if (after === before) return;
        if (isBlank(after)) store.delete(postId);
        else store.put({...after, postId});
      } catch (error) {
        fail(error);
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(after);
    transaction.onerror = () => fail(transaction.error);
    transaction.onabort = () => fail(transaction.error);
  });
}
