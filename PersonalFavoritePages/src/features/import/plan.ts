// Import: planning what a file would do (phase 2, T2.4 #7; PLAN D10).
// Pure: no DOM, no storage. Works on copies of the records it is given.
import {SORT_STEP} from '../../config';
import {
  isActive,
  isPinned,
  isTagMemoOn,
  isWatched,
  PageRecord,
  sameContent,
  withWatch,
} from '../../model/record';
import {cleanMemo, cleanTitle} from '../../model/title';
import {classify} from '../../model/url';
import type {UserId} from '../../model/user';
import {newId} from '../../storage/db';
import type {AddEntry, SyncEntry} from './parse';

/** A page as a Sync preview names it. */
export type PlannedPage = {title: string; url: string};

/**
 * A saved page a Sync import would change: as it is here, as it would
 * be, and what else changes (memo, pin, order, memo flag, watch).
 */
export type PlannedChange = {
  before: PlannedPage;
  after: PlannedPage;
  fields: string[];
};

/**
 * What a Sync import would do, with the pages it adds, changes and
 * removes for the preview to list (final review R12: anyone can write a
 * file that reads as this account's Backup).
 */
export type SyncPlan = {
  puts: PageRecord[];
  deletes: string[];
  counts: Record<string, number>;
  added: PlannedPage[];
  changed: PlannedChange[];
  removed: PlannedPage[];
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
 * A file from before A2 has no `tagMemo`, and one from before v2.3 no
 * `watch`: the record here keeps its own (A2.2, feature C), however new
 * the file's copy is.
 * @param entry
 * @param local The record here it replaces.
 * @return An override for importRecord.
 */
function keptFields(entry: SyncEntry, local: PageRecord): Partial<PageRecord> {
  return {
    ...(entry.tagMemo === undefined && local.tagMemo === false
      ? {tagMemo: false}
      : {}),
    ...(entry.watch === undefined && isWatched(local) ? {watch: true} : {}),
  };
}

/**
 * Orders two records that changed in the same millisecond, the same way
 * on every device: by their content, read as an import reads it.
 * @param record
 */
function tieKey(record: PageRecord): string {
  return JSON.stringify([
    record.deletedAt,
    record.url,
    cleanTitle(record.title),
    cleanMemo(record.memo),
    record.sortOrder,
    isPinned(record),
    isTagMemoOn(record),
    isWatched(record),
    record.createdAt,
    record.id,
  ]);
}

/**
 * @param a
 * @param b
 * @return Whether `a` changed later than `b`; a tie falls the same way
 *     whichever is asked first.
 */
function changedLater(a: PageRecord, b: PageRecord): boolean {
  return a.updatedAt !== b.updatedAt
    ? a.updatedAt > b.updatedAt
    : tieKey(a) > tieKey(b);
}

/**
 * Sync mode (D10): the list here and the file become one list, the same
 * whichever side merges and in whatever order the file lists its
 * records.
 * 1. Each record is the side that changed last (`updatedAt`), whole:
 *    title, memo, address, place, pin and removal alike. A removal newer
 *    than the page removes it here; a page removed here later than the
 *    file's copy stays removed, so a round trip never brings it back. A
 *    removal of a page this device never had is kept too, so this device
 *    can pass it on.
 * 2. Each address is held by one record, the one that changed last. The
 *    others give way: the same page saved separately on two devices, a
 *    page moved onto an address another holds, an old removal there. A
 *    record that loses the address it moved to goes back to the one it
 *    had before, where either side still has it there; with nowhere to
 *    go it is dropped.
 * Pure: works on copies.
 * @param userId
 * @param local Every record of the account.
 * @param incoming Checked Sync entries.
 * @return Also the pages it would add, change and remove.
 */
export function planSync(
  userId: UserId,
  local: PageRecord[],
  incoming: SyncEntry[],
): SyncPlan {
  const own = new Map(
    local.map((record): [string, PageRecord] => [record.id, record]),
  );
  const entries = new Map(
    incoming.map((entry): [string, SyncEntry] => [entry.id, entry]),
  );
  // 1. By id: what each record could be, the later side first.
  const sides = new Map(
    local.map((record): [string, PageRecord[]] => [record.id, [record]]),
  );
  for (const entry of incoming) {
    const mine = own.get(entry.id);
    const theirs = importRecord(
      userId,
      entry,
      mine ? keptFields(entry, mine) : {},
    );
    sides.set(
      entry.id,
      !mine
        ? [theirs]
        : changedLater(theirs, mine)
          ? [theirs, mine]
          : [mine, theirs],
    );
  }
  // 2. By address. Each record asks for the address of its later side;
  // the address goes to whoever changed last, and the one turned away
  // asks again with its other side. Which record asks first does not
  // change who ends where (deferred acceptance).
  const byUrl = new Map<string, PageRecord>();
  const asking = [...sides.keys()];
  while (asking.length) {
    // `asking` holds ids of `sides` only.
    const id = asking.pop()!;
    const record = sides.get(id)!.shift();
    if (!record) continue;
    const holder = byUrl.get(record.url);
    if (holder && !changedLater(record, holder)) {
      asking.push(id);
      continue;
    }
    byUrl.set(record.url, record);
    if (holder) asking.push(holder.id);
  }
  // The records that stay, this device's first, then the file's in its
  // order (the order they are written in).
  const placed = new Map(
    [...byUrl.values()].map((record): [string, PageRecord] => [
      record.id,
      record,
    ]),
  );
  const kept = new Map<string, PageRecord>();
  const ownByUrl = new Map(
    local.map((record): [string, PageRecord] => [record.url, record]),
  );
  for (const id of sides.keys()) {
    const record = placed.get(id);
    if (!record) continue;
    // An old file's entry that took the address of another record here
    // keeps that record's switches, as it would its own.
    const entry = entries.get(id);
    const before = ownByUrl.get(record.url);
    kept.set(
      id,
      entry && before && before.id !== id && !own.has(id)
        ? importRecord(userId, record, keptFields(entry, before))
        : record,
    );
  }
  // What that changes here.
  const counts: Record<string, number> = {
    added: 0,
    updated: 0,
    removed: 0,
    unchanged: 0,
  };
  const added: PlannedPage[] = [];
  const changed: PlannedChange[] = [];
  const removed: PlannedPage[] = [];
  const tally = (before: PageRecord | null, after: PageRecord | null) => {
    const [was, is] = [before, after].map(
      record => record !== null && isActive(record),
    );
    // `was` and `is` have just said which of the two are there.
    if (!was && is) {
      counts.added++;
      added.push(plannedPage(after!));
    } else if (was && !is) {
      counts.removed++;
      removed.push(plannedPage(before!));
    } else if (was && is && !sameContent(before!, after!)) {
      counts.updated++;
      changed.push({
        before: plannedPage(before!),
        after: plannedPage(after!),
        fields: changedFields(before!, after!),
      });
    }
  };
  const puts: PageRecord[] = [];
  const replaced = new Set<string>();
  for (const record of kept.values()) {
    const mine = own.get(record.id) || null;
    // A record new here may stand where another stood: to the user, that
    // page changed.
    const stoodThere = ownByUrl.get(record.url);
    const before =
      mine || (stoodThere && !kept.has(stoodThere.id) ? stoodThere : null);
    if (before && !mine) replaced.add(before.id);
    tally(before, record);
    if (
      !mine ||
      !sameContent(mine, record) ||
      mine.updatedAt !== record.updatedAt
    ) {
      puts.push(record);
    }
  }
  const deletes = local
    .filter(record => !kept.has(record.id))
    .map(record => {
      if (!replaced.has(record.id)) tally(record, null);
      return record.id;
    });
  counts.unchanged = Math.max(
    0,
    incoming.length - counts.added - counts.updated - counts.removed,
  );
  return {puts, deletes, counts, added, changed, removed};
}

/** @param record */
function plannedPage(record: PageRecord): PlannedPage {
  return {title: record.title, url: record.url};
}

/**
 * What a change touches besides the title and the address, which the
 * preview shows before and after.
 * @param before
 * @param after
 * @return Field names as the preview says them.
 */
function changedFields(before: PageRecord, after: PageRecord): string[] {
  return [
    before.memo !== after.memo && 'memo',
    isPinned(before) !== isPinned(after) && 'pin',
    before.sortOrder !== after.sortOrder && 'order',
    isTagMemoOn(before) !== isTagMemoOn(after) && 'memo flag',
    isWatched(before) !== isWatched(after) && 'watch',
  ].filter((name): name is string => typeof name === 'string');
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
