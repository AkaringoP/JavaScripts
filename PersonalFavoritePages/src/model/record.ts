// A saved page as IndexedDB stores it (phase 2, T2.4 #4).
import type {UserId} from './user';
import type {SanitizedUrl} from './url';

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
 * @param page A record, or an object with its `pinned` field.
 * @return Whether it is pinned to the top (Resolved 52).
 */
export function isPinned(page: {pinned?: unknown}): boolean {
  return page.pinned === true;
}
