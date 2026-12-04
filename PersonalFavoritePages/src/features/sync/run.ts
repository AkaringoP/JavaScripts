// Sync itself (feature E, E.4): an account's list against its file in the
// data Gist, merged as a Sync import of the account's own export would be
// (planSync, applyImport), with no dialog.
// - When: as a page opens (at most every SYNC_INTERVAL_MS, sooner when
//   the list changed since the last sync), and SYNC_DEBOUNCE_MS after the
//   list changes (pageWriteListeners, counted in the state row). One tab
//   at a time per account (claimSync); a tab that finds another syncing
//   tries again shortly. Whether one is due is read from the state row
//   alone (final review R32).
// - A file unchanged since the last sync, which left the list and the
//   file the same, is not downloaded again (its version is in the state
//   row; final review R39).
// - Read, merge here, then write only when the list here differs from the
//   file, both read as an import reads them (sameAsFile). Gist writes
//   cannot be conditional (E.0), so two devices writing
//   at once can lose one's write from the file; the device keeps its
//   list, finds the file without its change at its next sync, and writes
//   again. Nothing is lost, only late.
// - The key Gist is read first (with its ETag), as an account's file name
//   comes from the key. A file that does not open is never overwritten:
//   the sync stops with the reason.
import {
  FULL_ERROR,
  LOG_PREFIX,
  SYNC_PURGE_MARGIN_MS,
  SYNC_TOMBSTONE_TTL_MS,
} from '../../config';
import {
  SYNC_BACKOFF_MAX_MS,
  SYNC_BUSY_RETRIES,
  SYNC_BUSY_RETRY_MS,
  SYNC_DEBOUNCE_MS,
  SYNC_FILE_MAX_CHARS,
  SYNC_INTERVAL_MS,
  SYNC_LEASE_MS,
  SYNC_RETRY_MS,
} from '../../config';
import type {User} from '../../model/user';
import {notifyPagesChanged, runAll, syncArrivals} from '../../registry';
import {pageWriteListeners} from '../../storage/db';
import {isActive, type ActiveRecord} from '../../model/record';
import {
  deletePages,
  listAllRecords,
  purgeTombstones,
} from '../../storage/pages';
import {
  claimSync,
  finishSync,
  forgetSyncState,
  noteListChange,
  readSyncState,
  renewSyncClaim,
  type SyncState,
} from '../../storage/settings';
import {exportData} from '../export';
import {applyImport} from '../import/apply';
import {canHoldWatch} from '../../model/watch';
import {parseImport, type ParsedImport, type SyncEntry} from '../import/parse';
import {SyncFileError, dataFileName, digest, seal, unseal} from './cipher';
import {syncAccessFor} from './connection';
import {GitHubError, type GitHubAccess} from './github';
import {gistFileStore, type StoredFile, type SyncStore} from './gist';
import {
  checkKey,
  locateDataGist,
  readLocalKey,
  saveLocalKey,
  type SyncKey,
} from './key';

/** Why a sync starts. 'now' is the user asking: no interval, no block. */
export type SyncReason = 'open' | 'change' | 'now';

/**
 * Why a sync stopped, as kept in the state row: a GitHubError's failure,
 * a SyncFileError's problem, 'keyGone' (the key Gist was deleted: the
 * user chooses), 'unreadable' (the file is no Sync export of this
 * account), 'full' (merging would pass ENTRY_LIMIT), 'tooBig' (the list
 * here would make a file no device could read back), 'error' (anything
 * else), 'stale' (this device's last sync is older than the tombstones
 * are kept: the user chooses how to merge).
 */
export type SyncError = string;

/**
 * How a device away longer than SYNC_TOMBSTONE_TTL_MS merges, once the
 * user chose: 'merge' as any other sync (pages removed elsewhere that long
 * ago come back), or 'drop': pages here the file no longer has, unchanged
 * since this device's last sync, were removed elsewhere and go here too.
 */
export type StaleChoice = 'merge' | 'drop';

/**
 * The user's choice for a device away too long, and, for 'drop', the
 * question before the pages go: it is given them, and the sync stops
 * (still waiting for the choice) unless it answers yes (final review
 * R45: they were removed without a word).
 */
export type StaleOptions = {
  stale?: StaleChoice;
  confirmDrop?: (pages: readonly ActiveRecord[]) => Promise<boolean>;
};

/** Errors that wait for the user (reconnect, choose) before trying again. */
const WAITS_FOR_USER = new Set(['auth', 'permission', 'keyGone', 'stale']);

export type SyncOutcome =
  | {state: 'off'}
  /** `retryAt`: GitHub's own wait holds up even a sync the user asked for. */
  | {state: 'skipped'; why: 'busy' | 'not due'; retryAt?: number}
  | {state: 'synced'; wrote: boolean; counts: Record<string, number>}
  | {state: 'failed'; error: SyncError};

/** A sync that stops with a reason for the state row. */
class SyncStop extends Error {
  constructor(
    readonly error: SyncError,
    readonly retryAt = 0,
  ) {
    super(`Sync stopped: ${error}`);
  }
}

/**
 * @return The account's list as its export: the text, its pages, and
 *     their hash.
 */
async function localList(user: User): Promise<{text: string; hash: string}> {
  const data = exportData(user, await listAllRecords(user.id), {
    kind: 'sync',
    includeMemos: true,
  });
  return {
    text: JSON.stringify(data),
    hash: await digest(JSON.stringify(data.pages)),
  };
}

/**
 * Whether the list here and the file hold the same records, both as an
 * import reads them. Comparing the texts would not do: what a file gives
 * is cleaned on the way in (text, times, addresses, by rules that change
 * between versions), so a record kept from before a rule would differ
 * from its own copy in the file for ever, and every device would write
 * its own form in turn. Read the same way, two forms of one record are
 * equal, and what this version cannot read is left in the file alone.
 * The same way is the whole of it (pre-release check P8, P9, P15): the
 * list here goes through parseImport as the file did (two records whose
 * addresses now read the same are one), a watch stands only where the
 * merge would keep it (`withWatch`), and removals about to be purged
 * are left out on both sides.
 * @param here The list here, as parseImport read its export.
 * @param file The file's entries, as parseImport gave them.
 * @param now The time the file was read with.
 */
function sameAsFile(
  here: ParsedImport,
  file: SyncEntry[],
  now: number,
): boolean {
  if (!here.ok || here.mode !== 'sync') return false;
  const purgedFrom = now - SYNC_TOMBSTONE_TTL_MS + SYNC_PURGE_MARGIN_MS;
  const text = (entries: SyncEntry[]) =>
    JSON.stringify(
      entries
        .filter(
          entry => entry.deletedAt === null || entry.deletedAt > purgedFrom,
        )
        .map(entry =>
          entry.watch && (entry.deletedAt !== null || !canHoldWatch(entry.url))
            ? {...entry, watch: false}
            : entry,
        )
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    );
  return text(here.pages) === text(file);
}

/**
 * @param fails Syncs that failed in a row, one at least.
 * @return How long the next waits: SYNC_RETRY_MS, twice as long after
 *     each further failure, up to SYNC_BACKOFF_MAX_MS.
 */
function retryDelay(fails: number): number {
  return Math.min(SYNC_RETRY_MS * 2 ** (fails - 1), SYNC_BACKOFF_MAX_MS);
}

/**
 * @param state The account's state row.
 * @param reason
 * @param now
 * @return Whether a sync is due, from the row alone.
 */
export function isSyncDue(
  state: SyncState,
  reason: SyncReason,
  now: number,
): boolean {
  if (reason === 'now') return true;
  if (WAITS_FOR_USER.has(state.error)) return false;
  // Written since the last sync read the list. A sync's own merge comes
  // before that, so it calls for no other.
  const changed = state.changes !== state.syncedChanges;
  // A time ahead of now (a clock set back) holds nothing up.
  const since = state.triedAt <= now ? now - state.triedAt : Infinity;
  // After a failure every sync but the user's own waits, longer each
  // time: one that keeps failing must not keep trying (a change to the
  // list, its own merge among them, would call the next at once).
  if (state.fails > 0) {
    return (reason === 'open' || changed) && since >= retryDelay(state.fails);
  }
  if (reason === 'change') return changed;
  return since >= SYNC_INTERVAL_MS || (changed && since >= SYNC_RETRY_MS);
}

/** The data file of the account, through the key in hand. */
type Place = {key: SyncKey; store: SyncStore};

async function placeOf(
  access: GitHubAccess,
  key: SyncKey,
  user: User,
): Promise<Place> {
  const {token} = access;
  // Kept for the next sync, but not on a browser that turned sync off
  // while this one ran: the key goes with the connection.
  if (syncAccessFor(user.id)?.token === token) saveLocalKey(key);
  const fileName = await dataFileName(key, user.id);
  return {key, store: gistFileStore(token, key.dataGistId, fileName)};
}

/** The key Gist read (with the copy's ETag): the key to use, or stops. */
async function freshKey(access: GitHubAccess, key: SyncKey): Promise<SyncKey> {
  const check = await checkKey(access, key);
  if (check.state === 'gone') throw new SyncStop('keyGone');
  return check.key;
}

/**
 * Stops a sync that sync was turned off under (here, or in another tab):
 * it makes no Gist and writes nothing from then on.
 */
function mustBeOn(user: User, access: GitHubAccess): void {
  if (syncAccessFor(user.id)?.token !== access.token) throw new SyncStop('off');
}

/**
 * @param access
 * @param key
 * @param user
 * @param since The file's version as the last sync found it.
 * @return The file (its text null when there is none yet), or
 *     'unchanged', from the data Gist this device knows; when it knows
 *     none (a new device, a new tag in the key file) or that Gist is gone,
 *     from the one found for the key's tag, or made (locateDataGist).
 */
async function readFile(
  access: GitHubAccess,
  key: SyncKey,
  user: User,
  since: string,
): Promise<{place: Place; file: StoredFile}> {
  let current = key;
  for (const last of [false, true]) {
    if (current.dataGistId) {
      const place = await placeOf(access, current, user);
      try {
        return {place, file: await place.store.read(since)};
      } catch (err) {
        const gone = err instanceof GitHubError && err.failure === 'missing';
        if (!gone || last) throw err;
      }
    }
    mustBeOn(user, access);
    const located = await locateDataGist(access, current);
    if (!located) throw new SyncStop('keyGone');
    current = located;
  }
  // The Gist just found has gone again: the next sync looks afresh.
  throw new GitHubError('missing', 404, 'data Gist');
}

/**
 * One sync of the account, claimed already.
 * @return Whether it wrote, what merging changed here, and the state row's
 *     fields for the list and the file as it left them.
 */
async function syncClaimed(
  user: User,
  access: GitHubAccess,
  key: SyncKey,
  last: SyncState,
  {stale, confirmDrop}: StaleOptions,
): Promise<
  {wrote: boolean; counts: Record<string, number>} & Pick<
    SyncState,
    'hash' | 'syncedChanges' | 'fileVersion'
  >
> {
  // The key first: a file's name comes from the key, so with an old key
  // the device would look for another file.
  const read = await readFile(
    access,
    await freshKey(access, key),
    user,
    last.fileVersion,
  );
  const {place} = read;
  let counts: Record<string, number> = {};
  const now = Date.now();
  let file: SyncEntry[] | null = null;
  const got = read.file;
  if (got !== 'unchanged' && got.text !== null) {
    const text = await unseal(place.key, user.id, got.text);
    const parsed = parseImport(text, user, now);
    if (!parsed.ok || parsed.mode !== 'sync') {
      throw new SyncStop('unreadable');
    }
    file = parsed.pages;
    // Away longer than removals are kept: the file may lack pages removed
    // elsewhere whose tombstones are gone, and merging would bring them
    // back. The user chooses.
    const away = last.syncedAt > 0 && Date.now() - last.syncedAt;
    if (away && away > SYNC_TOMBSTONE_TTL_MS && !stale) {
      throw new SyncStop('stale');
    }
    const inFile = new Set(parsed.pages.flatMap(page => [page.id, page.url]));
    // Pages here the file has under neither id nor address, unchanged
    // here since this device last synced.
    const lacking = async () =>
      (await listAllRecords(user.id)).filter(
        (record): record is ActiveRecord =>
          isActive(record) &&
          record.updatedAt <= last.syncedAt &&
          !inFile.has(record.id) &&
          !inFile.has(record.url),
      );
    // Asked before anything is merged, so a no leaves the list as it was.
    let dropping = new Set<string>();
    if (stale === 'drop') {
      const gone = await lacking();
      if (gone.length && confirmDrop && !(await confirmDrop(gone))) {
        throw new SyncStop('stale');
      }
      dropping = new Set(gone.map(record => record.id));
    }
    counts = await applyImport(user, parsed, {
      includeMemos: true,
      skip: new Set(),
    });
    if (dropping.size) {
      // Those still lacking after the merge (one changed meanwhile stays).
      const gone = (await lacking()).filter(record => dropping.has(record.id));
      counts.removed =
        (counts.removed ?? 0) +
        (await deletePages(
          user.id,
          gone.map(record => record.id),
        ));
    }
    if ((counts.added ?? 0) + (counts.updated ?? 0) + (counts.removed ?? 0)) {
      notifyPagesChanged();
    }
    if ((counts.added ?? 0) + (counts.updated ?? 0)) runAll(syncArrivals);
  }
  // Every synced device purges at the same age before it writes, so none
  // writes back what another purged.
  await purgeTombstones(user.id, SYNC_TOMBSTONE_TTL_MS);
  // Counted before the list is read: a write after this is a change for
  // the next sync.
  const {changes} = await readSyncState(user.id);
  const local = await localList(user);
  const left = {hash: local.hash, syncedChanges: changes};
  // Read as the file was: to compare, and to see it can be read back.
  let readable: ParsedImport | null = null;
  const readBack = () => (readable ??= parseImport(local.text, user, now));
  // A file unchanged since the last sync, which left the list here the
  // same as the file: merging it again would add nothing, and the list is
  // written only when it changed since.
  const same =
    got === 'unchanged'
      ? local.hash === last.hash
      : file !== null && sameAsFile(readBack(), file, now);
  if (same) {
    const fileVersion = got === 'unchanged' ? last.fileVersion : got.version;
    return {wrote: false, counts, ...left, fileVersion};
  }
  // Never a file no device could read back (final review R8): what an
  // import refuses (too long, too many entries), or more than GitHub
  // gives whole.
  const back = readBack();
  if (!back.ok || back.mode !== 'sync') throw new SyncStop('tooBig');
  const sealed = await seal(place.key, user.id, local.text);
  if (sealed.length > SYNC_FILE_MAX_CHARS) throw new SyncStop('tooBig');
  mustBeOn(user, access);
  await place.store.write(sealed);
  // The file's version after the write is not known: the next sync reads
  // it whole.
  return {wrote: true, counts, ...left, fileVersion: ''};
}

/** @return The reason a failed sync stopped, and when to try again. */
function stopOf(err: unknown): SyncStop {
  if (err instanceof SyncStop) return err;
  if (err instanceof GitHubError) {
    return new SyncStop(err.failure, err.extra.retryAt ?? 0);
  }
  if (err instanceof SyncFileError) return new SyncStop(err.problem);
  if (err instanceof Error && err.message === FULL_ERROR) {
    return new SyncStop('full');
  }
  console.warn(LOG_PREFIX, 'sync failed', err);
  return new SyncStop('error');
}

/**
 * Syncs the account once, if sync is on for it and a sync is due.
 * @param user
 * @param reason
 * @param options The user's choice for a device away too long.
 */
export async function syncAccount(
  user: User,
  reason: SyncReason,
  options: StaleOptions = {},
): Promise<SyncOutcome> {
  const access = syncAccessFor(user.id);
  const key = readLocalKey();
  if (!access || !key) return {state: 'off'};
  let claimedAt = Date.now();
  const claimed = await claimSync(user.id, claimedAt, state =>
    isSyncDue(state, reason, Date.now()),
  );
  if (claimed === 'busy') return {state: 'skipped', why: claimed};
  if (claimed === 'not due') {
    // Only GitHub's own wait holds up a sync the user asked for.
    const retryAt =
      reason === 'now' ? (await readSyncState(user.id)).retryAt : 0;
    return {state: 'skipped', why: claimed, ...(retryAt ? {retryAt} : {})};
  }
  // The claim is kept alive while the sync runs: a slow one (a large
  // list, a slow line) may take longer than the lease, and a tab that
  // was closed mid-sync still frees the account within it.
  const beat = window.setInterval(() => {
    const at = Date.now();
    void renewSyncClaim(user.id, claimedAt, at).then(
      renewed => {
        if (renewed) claimedAt = at;
      },
      () => {},
    );
  }, SYNC_LEASE_MS / 4);
  let outcome: SyncOutcome;
  let result: Parameters<typeof finishSync>[1];
  try {
    const {wrote, counts, ...left} = await syncClaimed(
      user,
      access,
      key,
      claimed,
      options,
    );
    result = {...left, syncedAt: Date.now(), error: ''};
    outcome = {state: 'synced', wrote, counts};
  } catch (err) {
    const stop = stopOf(err);
    result = {error: stop.error, retryAt: stop.retryAt};
    outcome = {state: 'failed', error: stop.error};
  } finally {
    window.clearInterval(beat);
  }
  // Turned off meanwhile (here, or in another tab): nothing is kept of
  // this sync, whose state row went with the connection. Connected again
  // with another token: the row is that connection's.
  const still = syncAccessFor(user.id);
  if (still?.token !== access.token) {
    if (!still) await forgetSyncState(user.id);
    return {state: 'off'};
  }
  await finishSync(user.id, result);
  return outcome;
}

/** Stops the page's startSync, if one runs. */
let stopSync: () => void = () => {};

/**
 * Starts sync on a page: one sync as it opens, and again whenever the tab
 * comes back into view or out of the back-forward cache (a phone keeps
 * tabs for days; isSyncDue keeps both to the same schedule), then one
 * after each change to the list, once it has been quiet SYNC_DEBOUNCE_MS.
 * A sync another tab is running is tried again a little later, and one
 * that failed once its wait is over (retryDelay, or GitHub's own). Each
 * write to the list is counted in the state row at once, so the next
 * sync of any tab knows of it, even when this page is left before its
 * own.
 * It follows the page whether sync is on or not (while it is off each
 * run ends at once, with no request: syncAccount), so a tab that was
 * open when sync was turned on in another starts syncing its changes
 * too. Calling it again starts over.
 * @param user
 * @return Stops following the changes (for tests).
 */
export function startSync(user: User): () => void {
  // Once a page: turning sync off and on again must not follow twice.
  stopSync();
  let timer = 0;
  let retry = 0;
  let running: Promise<unknown> = Promise.resolve();
  const run = (reason: SyncReason, tries: number) => {
    running = running.then(async () => {
      const outcome = await syncAccount(user, reason).catch(err => {
        console.warn(LOG_PREFIX, 'sync failed', err);
        return null;
      });
      if (
        outcome?.state === 'skipped' &&
        outcome.why === 'busy' &&
        tries < SYNC_BUSY_RETRIES
      ) {
        window.clearTimeout(retry);
        retry = window.setTimeout(
          () => run(reason, tries + 1),
          SYNC_BUSY_RETRY_MS,
        );
      }
      if (outcome?.state === 'failed' && !WAITS_FOR_USER.has(outcome.error)) {
        const state = await readSyncState(user.id);
        const at = Math.max(
          state.retryAt,
          state.triedAt + retryDelay(Math.max(1, state.fails)),
        );
        window.clearTimeout(retry);
        retry = window.setTimeout(
          () => run('open', 0),
          Math.min(Math.max(0, at - Date.now()), SYNC_BACKOFF_MAX_MS),
        );
      }
    });
  };
  const onWrite = () => {
    if (syncAccessFor(user.id)) {
      noteListChange(user.id).catch(err =>
        console.warn(LOG_PREFIX, 'sync: a change was not noted', err),
      );
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(() => run('change', 0), SYNC_DEBOUNCE_MS);
  };
  const onShow = (event: Event) => {
    // A first load's pageshow: that sync has run already.
    if (
      event.type === 'pageshow' &&
      !(event as PageTransitionEvent).persisted
    ) {
      return;
    }
    if (document.visibilityState === 'visible') run('open', 0);
  };
  pageWriteListeners.add(onWrite);
  document.addEventListener('visibilitychange', onShow);
  window.addEventListener('pageshow', onShow);
  run('open', 0);
  const stop = () => {
    pageWriteListeners.delete(onWrite);
    document.removeEventListener('visibilitychange', onShow);
    window.removeEventListener('pageshow', onShow);
    window.clearTimeout(timer);
    window.clearTimeout(retry);
    if (stopSync === stop) stopSync = () => {};
  };
  stopSync = stop;
  return stop;
}
