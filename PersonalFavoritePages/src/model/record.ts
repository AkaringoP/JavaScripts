// A saved page as IndexedDB stores it (phase 2, T2.4 #4).
import type {UserId} from './user';
import type {SanitizedUrl} from './url';
import {canHoldWatch} from './watch';

/** A record of the `pages` store (CLAUDE.md, Data Model). */
export interface PageRecord {
  id: string;
  userId: UserId;
  url: SanitizedUrl;
  title: string;
  memo: string;
  type: string;
  sortOrder: number;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  /**
   * Whether a wiki or artist page's memo shows as a flag while tagging
   * (A2). Stored only when off, as `false`: absent means on, which is
   * also what records saved before A2 say.
   */
  tagMemo?: false;
  /**
   * Whether a post search or list is watched for new items (feature C).
   * Stored only when on, as `true`, and only on a page that is not
   * removed and whose address can be watched (`canHoldWatch`).
   */
  watch?: true;
}

/** A record that is not a tombstone. */
export type ActiveRecord = PageRecord & {deletedAt: null};

/**
 * @param record Any record.
 * @return Whether the record is not a tombstone.
 */
export function isActive(
  record: Pick<PageRecord, 'deletedAt'>,
): record is ActiveRecord {
  return record.deletedAt === null;
}

/**
 * @param page A record, or an object with its `tagMemo` field.
 * @return Whether its memo shows while tagging (absent means on).
 */
export function isTagMemoOn(page: {tagMemo?: unknown}): boolean {
  return page.tagMemo !== false;
}

/**
 * @param record
 * @param on The switch from the save dialog; undefined leaves it.
 * @return A copy with `tagMemo` stored as the record keeps it.
 */
export function withTagMemo<T extends PageRecord>(
  record: T,
  on: boolean | undefined,
): T {
  if (on === undefined) return record;
  const {tagMemo: _old, ...rest} = record;
  return (on ? rest : {...rest, tagMemo: false}) as T;
}

/**
 * @param page A record, or an object with its `watch` field.
 * @return Whether it is watched for new items (absent means off).
 */
export function isWatched(page: {watch?: unknown}): boolean {
  return page.watch === true;
}

/**
 * @param record
 * @param on Whether it is to be watched; left out, it stays as it is,
 *     though a removed page or an address that cannot be watched always
 *     drops it.
 * @return A copy with `watch` stored as the record keeps it.
 */
export function withWatch<T extends PageRecord>(
  record: T,
  on = isWatched(record),
): T {
  const {watch: _old, ...rest} = record;
  const kept = on && isActive(record) && canHoldWatch(record.url);
  return (kept ? {...rest, watch: true} : rest) as T;
}

/**
 * @param page A record, or an object with its `pinned` field.
 * @return Whether it is pinned to the top (Resolved 52).
 */
export function isPinned(page: {pinned?: unknown}): boolean {
  return page.pinned === true;
}

/**
 * @param a
 * @param b
 * @return Whether the two hold the same content: everything a record
 *     keeps but its id, its account and when it last changed.
 */
export function sameContent(a: PageRecord, b: PageRecord): boolean {
  return (
    a.url === b.url &&
    a.title === b.title &&
    a.memo === b.memo &&
    a.sortOrder === b.sortOrder &&
    isPinned(a) === isPinned(b) &&
    a.deletedAt === b.deletedAt &&
    a.createdAt === b.createdAt &&
    isTagMemoOn(a) === isTagMemoOn(b) &&
    isWatched(a) === isWatched(b)
  );
}
