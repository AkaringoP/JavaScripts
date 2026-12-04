// The pages store: every function takes the account id and reads through
// a per-user index (phase 2, T2.4 #4).
import {
  ENTRY_LIMIT,
  FULL_ERROR,
  SITE_ORIGIN,
  SORT_STEP,
  STORE_PAGE_STATE,
  STORE_PAGES,
  TOMBSTONE_TTL_MS,
  WATCH_LIMIT,
} from '../config';
import {latestByDefault, latestKind, withLatest} from '../model/latest';
import {isSeenId} from '../model/page-state';
import {
  ActiveRecord,
  isActive,
  isPinned,
  isWatched,
  PageRecord,
  sameContent,
  withTagMemo,
  withWatch,
} from '../model/record';
import {cleanMemo, cleanTitle, fallbackTitle} from '../model/title';
import {classify, SanitizedUrl, sanitizeUrl} from '../model/url';
import type {UserId} from '../model/user';
import {canHoldWatch} from '../model/watch';
import {newId, requestToPromise, withStore, withStores} from './db';
import {forgetPageState, putWatchState} from './page-state';

/** @return All records of the account. */
export function getAllForUser(
  store: IDBObjectStore,
  userId: UserId,
): Promise<PageRecord[]> {
  return requestToPromise(
    store.index('by_user').getAll(IDBKeyRange.only(userId)),
  );
}

/** @return The record saved under `url`, tombstone or not. */
export async function getRecordByUrl(
  store: IDBObjectStore,
  userId: UserId,
  url: SanitizedUrl,
): Promise<PageRecord | null> {
  const record = await requestToPromise(
    store.index('by_user_url').get([userId, url]),
  );
  return record || null;
}

/**
 * The sortOrder that puts an entry above everything else (PLAN D8: new
 * entries go to the top, Resolved 7).
 */
export async function topSortOrder(
  store: IDBObjectStore,
  userId: UserId,
): Promise<number> {
  const range = IDBKeyRange.bound([userId, -Infinity], [userId, Infinity]);
  const cursor = await requestToPromise(
    store.index('by_user_order').openCursor(range),
  );
  return cursor ? cursor.value.sortOrder - SORT_STEP : 0;
}

/**
 * Validates a URL through the single save gate (PLAN D13).
 * @param url
 * @return The sanitized URL.
 */
export function requireSavableUrl(url: string): SanitizedUrl {
  const checked = sanitizeUrl(url);
  if (!checked.ok) throw new Error(`url rejected: ${checked.reason}`);
  return checked.url;
}

/** @return Active pages, in no particular order. */
export function listPages(userId: UserId): Promise<ActiveRecord[]> {
  return withStore(STORE_PAGES, 'readonly', async store =>
    (await getAllForUser(store, userId)).filter(isActive),
  );
}

/**
 * The account's saved pages under one path, through the address index,
 * so the rest of the list is not read.
 * @param userId
 * @param path e.g. `/wiki_pages/`
 */
export function listPagesAt(
  userId: UserId,
  path: string,
): Promise<ActiveRecord[]> {
  const prefix = SITE_ORIGIN + path;
  return withStore(STORE_PAGES, 'readonly', async store => {
    const records: PageRecord[] = await requestToPromise(
      store
        .index('by_user_url')
        .getAll(
          IDBKeyRange.bound([userId, prefix], [userId, `${prefix}\uffff`]),
        ),
    );
    return records.filter(isActive);
  });
}

/** Every record including tombstones, for Sync export and import (D10). */
export function listAllRecords(userId: UserId): Promise<PageRecord[]> {
  return withStore(STORE_PAGES, 'readonly', store =>
    getAllForUser(store, userId),
  );
}

/**
 * @param userId
 * @param url A sanitized URL.
 * @return The active page saved under `url`, or null.
 */
export function getPageByUrl(
  userId: UserId,
  url: SanitizedUrl,
): Promise<ActiveRecord | null> {
  return withStore(STORE_PAGES, 'readonly', async store => {
    const record = await getRecordByUrl(store, userId, url);
    return record && isActive(record) ? record : null;
  });
}

/**
 * The account's saved entry for `url`. On a forum topic page this falls
 * back to the topic's latest-page entry, so the topic counts as saved on
 * whichever page it is open (Resolved 34); a report likewise falls back
 * to its latest-date entry, whatever end date it shows (Resolved 48).
 * @param userId
 * @param url A sanitized URL.
 */
export async function findSavedPage(
  userId: UserId,
  url: SanitizedUrl,
): Promise<ActiveRecord | null> {
  const exact = await getPageByUrl(userId, url);
  if (exact || !latestKind(url)) return exact;
  const latest = withLatest(url, true);
  return latest === url ? null : getPageByUrl(userId, latest);
}

/**
 * What saving the page being viewed stores by default: following its
 * newest state where it can (latestByDefault), as the dialog's box
 * starts out.
 * @param url A sanitized URL.
 */
export function defaultSaveUrl(
  url: SanitizedUrl,
  openLatest = true,
): SanitizedUrl {
  return openLatest && latestByDefault(url) ? withLatest(url, true) : url;
}

/** @return Number of active pages. */
export async function countPages(userId: UserId): Promise<number> {
  return (await listPages(userId)).length;
}

/**
 * Saves `url` for the account. Creates a record, revives the URL's
 * tombstone (keeping its id so other devices merge it), or, when another
 * tab saved the same URL first, updates that record instead of failing on
 * the unique index. New and revived entries go to the top (Resolved 7).
 * Title and memo are cleaned as an import cleans them (cleanText). A save
 * that changes nothing writes nothing, so the record's `updatedAt` stays
 * and no sync follows.
 * @param userId
 * @param fields
 * @return The stored record.
 */
export async function savePage(
  userId: UserId,
  {
    url,
    title,
    memo = '',
    tagMemo,
  }: {url: string; title: string; memo?: string; tagMemo?: boolean},
): Promise<PageRecord> {
  const cleanUrl = requireSavableUrl(url);
  const now = Date.now();
  const values = {
    url: cleanUrl,
    title: cleanTitle(title) || fallbackTitle(cleanUrl),
    memo: cleanMemo(memo),
    type: classify(cleanUrl),
  };
  return withStore(STORE_PAGES, 'readwrite', async store => {
    const existing = await getRecordByUrl(store, userId, cleanUrl);
    let record: PageRecord;
    if (existing && isActive(existing)) {
      record = withTagMemo({...existing, ...values, updatedAt: now}, tagMemo);
      if (sameContent(existing, record)) return existing;
    } else {
      // A new page (or one back from removal) needs room (Resolved 53);
      // editing a saved one does not. The records are counted first, so
      // the list is read only when removals may be what fills it (final
      // review R40).
      const records = await requestToPromise(
        store.index('by_user').count(IDBKeyRange.only(userId)),
      );
      if (
        records >= ENTRY_LIMIT &&
        (await getAllForUser(store, userId)).filter(isActive).length >=
          ENTRY_LIMIT
      ) {
        throw new Error(FULL_ERROR);
      }
      // Unpinned, so it lands just under the pinned pages, which are
      // shown first whatever their sortOrder (Resolved 52).
      const placement = {
        sortOrder: await topSortOrder(store, userId),
        pinned: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      // Saved again, a removed page starts unwatched, as a new one does.
      record = withWatch(
        existing
          ? {...existing, ...values, ...placement}
          : {id: newId(), userId, ...values, ...placement},
        false,
      );
    }
    // Only when the dialog asked: a quick save leaves it as it was.
    record = withTagMemo(record, tagMemo);
    await requestToPromise(store.put(record));
    return record;
  });
}

/**
 * Edits an active page. A new URL goes through the save gate; if another
 * active page already uses it the edit is refused, and if a tombstone holds
 * it the tombstone is dropped so the unique index stays satisfied. A new
 * URL also clears the page's state, and the dropped tombstone's. An edit
 * that changes nothing writes nothing (the record's `updatedAt` stays).
 * @param userId
 * @param id
 * @param changes
 * @return The stored record.
 */
export async function updatePage(
  userId: UserId,
  id: string,
  changes: {url?: string; title?: string; memo?: string; tagMemo?: boolean},
): Promise<PageRecord> {
  const newUrl =
    changes.url === undefined ? null : requireSavableUrl(changes.url);
  return withStores(
    [STORE_PAGES, STORE_PAGE_STATE],
    'readwrite',
    async (store, state) => {
      const record: PageRecord | undefined = await requestToPromise(
        store.get(id),
      );
      if (!record || record.userId !== userId || !isActive(record)) {
        throw new Error('page not found');
      }
      const next = {...record, updatedAt: Date.now()};
      if (newUrl !== null && newUrl !== record.url) {
        const holder = await getRecordByUrl(store, userId, newUrl);
        if (holder && isActive(holder)) throw new Error('url already saved');
        if (holder) await requestToPromise(store.delete(holder.id));
        await forgetPageState(state, holder ? [id, holder.id] : [id]);
        next.url = newUrl;
        next.type = classify(newUrl);
      }
      if (changes.title !== undefined) {
        next.title = cleanTitle(changes.title) || fallbackTitle(next.url);
      }
      if (changes.memo !== undefined) {
        next.memo = cleanMemo(changes.memo);
      }
      // An address that cannot be watched drops the watch; its starting
      // point went with the old address's state.
      const stored = withWatch(withTagMemo(next, changes.tagMemo));
      if (sameContent(record, stored)) return record;
      await requestToPromise(store.put(stored));
      return stored;
    },
  );
}

/** What watchPage did. */
export type WatchOutcome = 'watching' | 'gone' | 'unwatchable' | 'full';

/**
 * Starts watching a saved post search or list for new items (feature C),
 * with the newest item Danbooru gave as this device's starting point;
 * that request counts as the page's latest check here.
 * One transaction: the page must still be the account's, not removed and
 * at the address that was asked about, and the account watches at most
 * WATCH_LIMIT pages. A page watched already keeps its starting point.
 * @param userId
 * @param page The page, at the address that was asked about.
 * @param seenId The newest item's id there, 0 when it had none.
 * @return 'watching', or why not.
 */
export async function watchPage(
  userId: UserId,
  page: {id: string; url: string},
  seenId: number,
): Promise<WatchOutcome> {
  if (!isSeenId(seenId)) throw new Error('not an item id');
  return withStores(
    [STORE_PAGES, STORE_PAGE_STATE],
    'readwrite',
    async (store, state): Promise<WatchOutcome> => {
      const record: PageRecord | undefined = await requestToPromise(
        store.get(page.id),
      );
      if (
        !record ||
        record.userId !== userId ||
        !isActive(record) ||
        record.url !== page.url
      ) {
        return 'gone';
      }
      if (isWatched(record)) return 'watching';
      if (!canHoldWatch(record.url)) return 'unwatchable';
      const all = await getAllForUser(store, userId);
      const watched = all.filter(other => isActive(other) && isWatched(other));
      if (watched.length >= WATCH_LIMIT) return 'full';
      await requestToPromise(
        store.put(withWatch({...record, updatedAt: Date.now()}, true)),
      );
      await putWatchState(state, userId, record.id, {
        seenId,
        checkedAt: Date.now(),
      });
      return 'watching';
    },
  );
}

/**
 * Stops watching a page and forgets this device's starting point, in one
 * transaction. The change syncs like an edit.
 * @param userId
 * @param id
 * @return False when the page is gone or was not watched.
 */
export function unwatchPage(userId: UserId, id: string): Promise<boolean> {
  return withStores(
    [STORE_PAGES, STORE_PAGE_STATE],
    'readwrite',
    async (store, state) => {
      const record: PageRecord | undefined = await requestToPromise(
        store.get(id),
      );
      if (
        !record ||
        record.userId !== userId ||
        !isActive(record) ||
        !isWatched(record)
      ) {
        return false;
      }
      await requestToPromise(
        store.put(withWatch({...record, updatedAt: Date.now()}, false)),
      );
      await putWatchState(state, userId, id, null);
      return true;
    },
  );
}

/** Deletes a page by turning it into a tombstone (PLAN D1-6). */
export async function deletePage(userId: UserId, id: string): Promise<void> {
  await deletePages(userId, [id]);
}

/**
 * Deletes several pages in one transaction, all or none (Resolved 32).
 * Ids of other accounts or of pages already deleted are skipped. A
 * removed page is no longer watched (feature C).
 * @param userId
 * @param ids
 * @return How many pages were deleted.
 */
export async function deletePages(
  userId: UserId,
  ids: string[],
): Promise<number> {
  return (await removePages(userId, ids)).pages.length;
}

/** What a removal took away, so Undo can put it back. */
export interface Removal {
  /** The records as they were before the removal. */
  pages: PageRecord[];
  /** The removal's time: the tombstones' `deletedAt` and `updatedAt`. */
  at: number;
}

/**
 * Deletes several pages as deletePages does.
 * @param userId
 * @param ids
 * @return The records removed, as they were, and when.
 */
export function removePages(userId: UserId, ids: string[]): Promise<Removal> {
  return withStores(
    [STORE_PAGES, STORE_PAGE_STATE],
    'readwrite',
    async (store, state) => {
      const now = Date.now();
      // Asked all at once, not one after another: each wait is a turn of
      // the event loop, and 10,000 of them took seconds (final review
      // R37). A transaction answers its requests in the order made.
      const records: Array<PageRecord | undefined> = await Promise.all(
        [...new Set(ids)].map(id => requestToPromise(store.get(id))),
      );
      const removed = records.filter(
        (record): record is PageRecord =>
          record !== undefined && record.userId === userId && isActive(record),
      );
      await Promise.all([
        // A removal keeps neither title nor memo (final review R8):
        // nothing reads them, and a synced account carries its removals
        // a year, in every file it writes.
        ...removed.map(record =>
          requestToPromise(
            store.put(
              withWatch({
                ...record,
                title: fallbackTitle(record.url),
                memo: '',
                deletedAt: now,
                updatedAt: now,
              }),
            ),
          ),
        ),
        ...removed
          .filter(isWatched)
          .map(record => putWatchState(state, userId, record.id, null)),
      ]);
      return {pages: removed, at: now};
    },
  );
}

/**
 * Undoes a removal (user request, 2026-12-04): puts back each page as it
 * was, title, memo, place, pin and watch, with a new `updatedAt`, so a
 * sync carries it back too. Only a tombstone nothing touched since is put
 * back: one saved again, synced over or purged is left as it is. A watch
 * comes back without its starting point, which the next check takes.
 * @param userId
 * @param removal What removePages answered.
 * @return How many pages came back.
 */
export function restorePages(
  userId: UserId,
  removal: Removal,
): Promise<number> {
  return withStore(STORE_PAGES, 'readwrite', async store => {
    const now = Math.max(Date.now(), removal.at + 1);
    const records: Array<PageRecord | undefined> = await Promise.all(
      removal.pages.map(page => requestToPromise(store.get(page.id))),
    );
    const back = removal.pages.filter((page, i) => {
      const record = records[i];
      return (
        page.userId === userId &&
        record !== undefined &&
        record.userId === userId &&
        record.url === page.url &&
        record.deletedAt === removal.at &&
        record.updatedAt === removal.at
      );
    });
    if (!back.length) return 0;
    // Room, as for a page saved anew: the tombstones are among the
    // records counted, so only a list near the limit is read.
    const counted = await requestToPromise(
      store.index('by_user').count(IDBKeyRange.only(userId)),
    );
    if (
      counted > ENTRY_LIMIT &&
      (await getAllForUser(store, userId)).filter(isActive).length +
        back.length >
        ENTRY_LIMIT
    ) {
      throw new Error(FULL_ERROR);
    }
    await Promise.all(
      back.map(page =>
        requestToPromise(
          store.put(withWatch({...page, deletedAt: null, updatedAt: now})),
        ),
      ),
    );
    return back.length;
  });
}

/**
 * Hard-deletes tombstones older than `olderThanMs`, with their state.
 * Looks first without a write transaction: there is rarely anything to
 * purge, and a write to the pages store tells every listener the list
 * changed (pageWriteListeners).
 * @param userId
 * @param olderThanMs
 * @return How many tombstones were removed.
 */
export async function purgeTombstones(
  userId: UserId,
  olderThanMs: number = TOMBSTONE_TTL_MS,
): Promise<number> {
  const cutoff = Date.now() - olderThanMs;
  const expiredOf = (records: PageRecord[]) =>
    records.filter(
      // A tombstone always has its deletedAt.
      record => !isActive(record) && record.deletedAt! <= cutoff,
    );
  if (!expiredOf(await listAllRecords(userId)).length) return 0;
  return withStores(
    [STORE_PAGES, STORE_PAGE_STATE],
    'readwrite',
    async (store, state) => {
      // Read again: another tab may have purged, or saved one again.
      const expired = expiredOf(await getAllForUser(store, userId));
      await Promise.all(
        expired.map(record => requestToPromise(store.delete(record.id))),
      );
      await forgetPageState(
        state,
        expired.map(record => record.id),
      );
      return expired.length;
    },
  );
}

/**
 * Gives pages new places in the custom order (PLAN D8-4), in one
 * transaction, all or none. Only a page whose place changes is written,
 * with a new `updatedAt`, so the move wins a later Sync merge and the
 * pages left where they were stay as other devices have them.
 * @param userId
 * @param places Page ids with their new sortOrder.
 */
export function reorderPages(
  userId: UserId,
  places: Array<[id: string, sortOrder: number]>,
): Promise<void> {
  return withStore(STORE_PAGES, 'readwrite', async store => {
    const now = Date.now();
    for (const [id, sortOrder] of places) {
      const record: PageRecord | undefined = await requestToPromise(
        store.get(id),
      );
      if (!record || record.userId !== userId || !isActive(record)) {
        throw new Error('page not found');
      }
      if (record.sortOrder === sortOrder) continue;
      await requestToPromise(store.put({...record, sortOrder, updatedAt: now}));
    }
  });
}

/**
 * Pins a page to the top of the list or unpins it (Resolved 52). It goes
 * next to where the two parts meet: a newly pinned page to the end of
 * the pinned ones, an unpinned one to the start of the rest.
 * @return The stored record.
 */
export function setPagePinned(
  userId: UserId,
  id: string,
  pinned: boolean,
): Promise<PageRecord> {
  return withStore(STORE_PAGES, 'readwrite', async store => {
    const all = await getAllForUser(store, userId);
    const record = all.find(candidate => candidate.id === id);
    if (!record || !isActive(record)) throw new Error('page not found');
    if (isPinned(record) === pinned) return record;
    const orders = all
      .filter(
        page => isActive(page) && page.id !== id && isPinned(page) === pinned,
      )
      .map(page => page.sortOrder);
    let sortOrder = record.sortOrder;
    if (orders.length) {
      sortOrder = pinned
        ? Math.max(...orders) + SORT_STEP
        : Math.min(...orders) - SORT_STEP;
    }
    const next = {...record, pinned, sortOrder, updatedAt: Date.now()};
    await requestToPromise(store.put(next));
    return next;
  });
}
