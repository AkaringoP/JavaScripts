/**
 * @fileoverview What each version of a post's groups changed. No page and no
 * requests here: `history-dialog.ts` does both.
 */
import {emptyGroups} from '../parser';
import type {Groups} from '../parser';

/** A version of a post's groups, as the server keeps it. */
export interface HistoryEntry {
  id: number;
  /** null: old groups that came when the post had others, and never showed. */
  version: number | null;
  userId: number;
  cause: 'save' | 'upload' | 'revert';
  groups: Groups;
  /** Unix seconds. */
  createdAt: number;
}

/** What happened to one group. */
export interface GroupChange {
  name: string;
  kind: 'new' | 'changed' | 'gone';
  added: string[];
  removed: string[];
}

/** What makes the groups `after` out of `before`. */
export function diffGroups(before: Groups, after: Groups): GroupChange[] {
  const changes: GroupChange[] = [];
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const name of names) {
    const old = before[name] ?? [];
    const now = after[name] ?? [];
    const added = now.filter(tag => !old.includes(tag));
    const removed = old.filter(tag => !now.includes(tag));
    if (added.length + removed.length === 0) continue;
    const kind =
      old.length === 0 ? 'new' : now.length === 0 ? 'gone' : 'changed';
    changes.push({name, kind, added, removed});
  }
  return changes;
}

export interface Described {
  entry: HistoryEntry;
  changes: GroupChange[];
}

/**
 * Says what each entry changed.
 *
 * @param entries Newest first.
 * @param isComplete There are no older ones. Else the list ends before the
 *     first entry whose version before it is not there yet.
 */
export function describeEntries(
  entries: readonly HistoryEntry[],
  isComplete: boolean,
): Described[] {
  const described: Described[] = [];
  for (const [i, entry] of entries.entries()) {
    let before = emptyGroups();
    if (entry.version !== null && entry.version > 1) {
      const previous = entries.slice(i + 1).find(e => e.version !== null);
      if (!previous && !isComplete) break;
      before = previous?.groups ?? before;
    }
    described.push({entry, changes: diffGroups(before, entry.groups)});
  }
  return described;
}
