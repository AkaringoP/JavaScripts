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
 * @param page A record, or an object with its `pinned` field.
 * @return Whether it is pinned to the top (Resolved 52).
 */
export function isPinned(page: {pinned?: unknown}): boolean {
  return page.pinned === true;
}
