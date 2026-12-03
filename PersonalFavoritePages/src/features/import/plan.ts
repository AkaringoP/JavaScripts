// Import: planning what a file would do (phase 2, T2.4 #7; PLAN D10).
// Pure: no DOM, no storage. Works on copies of the records it is given.
import {SORT_STEP} from '../../config';
import {
  isActive,
  isPinned,
  isTagMemoOn,
  isWatched,
  PageRecord,
  withWatch,
} from '../../model/record';
import {classify} from '../../model/url';
import type {UserId} from '../../model/user';
import {newId} from '../../storage/db';
import type {AddEntry, SyncEntry} from './parse';

/** What a Sync import would do. `removed` holds the titles it removes. */
export type SyncPlan = {
  puts: PageRecord[];
  deletes: string[];
  counts: Record<string, number>;
  removed: string[];
};

/** What an Add import would do: it only ever adds. */
export type AddPlan = {
  puts: PageRecord[];
  deletes: string[];
  counts: Record<string, number>;
};

export type ImportPlan = SyncPlan | AddPlan;

/**
 * A record of this account built from a checked import entry (or from a
 * local record), with only the fields records have.
 * @param userId
 * @param source
 * @param overrides
 */
export function importRecord(
  userId: UserId,
  source: Omit<PageRecord, 'userId' | 'type' | 'tagMemo' | 'watch'> & {
    tagMemo?: boolean;
    watch?: boolean;
  },
  overrides: Partial<PageRecord> = {},
): PageRecord {
  // `type` follows on the next line, from the URL the record ends up with.
  const record = {
    id: source.id,
    userId,
    url: source.url,
    title: source.title,
    memo: source.memo,
    sortOrder: source.sortOrder,
    pinned: source.pinned === true,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    deletedAt: source.deletedAt,
    ...(source.tagMemo === false ? {tagMemo: false} : {}),
    ...(source.watch === true ? {watch: true} : {}),
    ...overrides,
  } as PageRecord;
  record.type = classify(record.url);
  // Only a page that is not removed, at an address that can be watched.
  return withWatch(record);
}

/**
 * @param a
 * @param b
 * @return Whether the two hold the same content.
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

/**
 * A file from before A2 has no `tagMemo`: the record here keeps its own
 * (A2.2), however new the file's copy is.
 * @param entry
 * @param local The record here it merges with.
 * @return An override for importRecord.
 */
function keptTagMemo(entry: SyncEntry, local: PageRecord): Partial<PageRecord> {
  return entry.tagMemo === undefined && local.tagMemo === false
    ? {tagMemo: false}
    : {};
}

/**
 * A file from before v2.3 has no `watch`: the record here keeps its own
 * (feature C), however new the file's copy is.
 * @param entry
 * @param local The record here it merges with.
 * @return An override for importRecord.
 */
function keptWatch(entry: SyncEntry, local: PageRecord): Partial<PageRecord> {
  return entry.watch === undefined && isWatched(local) ? {watch: true} : {};
}

/**
 * Sync mode (D10): record by record, the newer `updatedAt` wins, title,
 * memo, place, pin and removal alike. A removal newer than the page
 * removes it here; a page removed here later than the file's copy stays
 * removed, so a round trip never brings it back. The same page saved
 * separately on two devices becomes one record, under the id saved
 * first. A URL change that would collide with another saved page is left
 * out. Pure: works on copies.
 * @param userId
 * @param local Every record of the account.
 * @param incoming Checked Sync entries.
 * @return `removed` holds the titles of the pages it would remove.
 */
export function planSync(
  userId: UserId,
  local: PageRecord[],
  incoming: SyncEntry[],
): SyncPlan {
  const byId = new Map(
    local.map((record): [string, PageRecord] => [record.id, record]),
  );
  const byUrl = new Map(
    local.map((record): [string, PageRecord] => [record.url, record]),
  );
  const puts = new Map<string, PageRecord>();
  const deletes = new Set<string>();
  const counts: Record<string, number> = {
    added: 0,
    updated: 0,
    removed: 0,
    unchanged: 0,
    conflicts: 0,
  };
  const removed: string[] = [];
  const put = (record: PageRecord, previous: PageRecord | null) => {
    if (previous && byUrl.get(previous.url) === previous) {
      byUrl.delete(previous.url);
    }
    byId.set(record.id, record);
    byUrl.set(record.url, record);
    deletes.delete(record.id);
    puts.set(record.id, record);
  };
  const drop = (record: PageRecord) => {
    byId.delete(record.id);
    if (byUrl.get(record.url) === record) byUrl.delete(record.url);
    puts.delete(record.id);
    deletes.add(record.id);
  };
  const tally = (before: PageRecord, after: PageRecord) => {
    if (!isActive(before) && isActive(after)) {
      counts.added++;
    } else if (isActive(before) && !isActive(after)) {
      counts.removed++;
      removed.push(before.title);
    } else {
      counts.updated++;
    }
  };
  for (const entry of incoming) {
    const own = byId.get(entry.id) || null;
    const holder = byUrl.get(entry.url) || null;
    if (!own && holder) {
      // Saved on two devices before they met: one record, under the id
      // saved first, with the newer content.
      const newer = entry.updatedAt > holder.updatedAt ? entry : holder;
      const firstId = entry.createdAt < holder.createdAt ? entry.id : holder.id;
      const next = importRecord(userId, newer, {
        id: firstId,
        createdAt: Math.min(entry.createdAt, holder.createdAt),
        updatedAt: Math.max(entry.updatedAt, holder.updatedAt),
        ...(newer === entry
          ? {...keptTagMemo(entry, holder), ...keptWatch(entry, holder)}
          : {}),
      });
      if (firstId === holder.id && sameContent(holder, next)) {
        counts.unchanged++;
        continue;
      }
      if (firstId !== holder.id) drop(holder);
      put(next, firstId === holder.id ? holder : null);
      tally(holder, next);
      continue;
    }
    if (!own) {
      // A removal of a page never saved here has nothing to remove.
      if (!isActive(entry)) {
        counts.unchanged++;
        continue;
      }
      put(importRecord(userId, entry), null);
      counts.added++;
      continue;
    }
    if (entry.updatedAt <= own.updatedAt) {
      counts.unchanged++;
      continue;
    }
    if (holder && holder.id !== own.id) {
      if (isActive(holder)) {
        counts.conflicts++;
        continue;
      }
      // Only an old removal holds that URL: it gives way.
      drop(holder);
    }
    const next = importRecord(userId, entry, {
      createdAt: Math.min(own.createdAt, entry.createdAt),
      ...keptTagMemo(entry, own),
      ...keptWatch(entry, own),
    });
    if (sameContent(own, next)) {
      counts.unchanged++;
      continue;
    }
    put(next, own);
    tally(own, next);
  }
  return {puts: [...puts.values()], deletes: [...deletes], counts, removed};
}

/**
 * Add mode (D10): another account's pages, or a Share export, only ever
 * add to this list. Pages saved here already are skipped and nothing
 * here changes. New pages get new ids, are not pinned whatever the file
 * says (Resolved 52), and go in as a block, in the file's order, right
 * under the pinned pages. A page removed here earlier comes back under
 * its old id.
 * @param userId
 * @param local Every record of the account.
 * @param incoming Checked Add entries.
 * @param options `skip` holds the URLs left unticked in the preview.
 */
export function planAdd(
  userId: UserId,
  local: PageRecord[],
  incoming: AddEntry[],
  {
    includeMemos,
    skip,
    now,
  }: {includeMemos: boolean; skip: Set<string>; now: number},
): AddPlan {
  const byUrl = new Map(
    local.map((record): [string, PageRecord] => [record.url, record]),
  );
  const saved = (entry: AddEntry) => {
    const holder = byUrl.get(entry.url);
    // Boolean(holder) has just said it is there.
    return Boolean(holder) && isActive(holder as PageRecord);
  };
  const chosen = incoming.filter(
    entry => !saved(entry) && !skip.has(entry.url),
  );
  const top = local.reduce((min, record) => Math.min(min, record.sortOrder), 0);
  const puts = chosen.map((entry, i) => {
    const old = byUrl.get(entry.url);
    return importRecord(userId, {
      id: old ? old.id : newId(),
      url: entry.url,
      title: entry.title,
      memo: includeMemos ? entry.memo : '',
      sortOrder: top - SORT_STEP * (chosen.length - i),
      pinned: false,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  });
  return {
    puts,
    deletes: [],
    counts: {
      added: puts.length,
      already: incoming.filter(saved).length,
    },
  };
}

/**
 * @param local Every record of the account.
 * @param plan From planSync or planAdd.
 * @return How many pages would be saved after the plan, to keep
 *     within ENTRY_LIMIT (Resolved 53).
 */
export function savedAfter(local: PageRecord[], plan: ImportPlan): number {
  const {added = 0, removed = 0} = plan.counts;
  return local.filter(isActive).length + added - removed;
}
