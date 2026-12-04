// Sync itself (feature E, E.4): an account's list against its file in the
// data Gist, merged as a Sync import of the account's own export would be
// (planSync, applyImport), with no dialog.
// - When: as a page opens (at most every SYNC_INTERVAL_MS, sooner when
//   the list changed since the last sync), and SYNC_DEBOUNCE_MS after the
//   list changes (pageWriteListeners). One tab at a time per account
//   (claimSync); a tab that finds another syncing tries again shortly.
// - Read, merge here, then write only when the list here differs from the
//   file, both read as an import reads them (sameAsFile). Gist writes
//   cannot be conditional (E.0), so two devices writing
//   at once can lose one's write from the file; the device keeps its
//   list, finds the file without its change at its next sync, and writes
//   again. Nothing is lost, only late.
// - The key Gist is read first (with its ETag), as an account's file name
//   comes from the key. A file that does not open is never overwritten:
//   the sync stops with the reason.
import {FULL_ERROR, LOG_PREFIX, SYNC_TOMBSTONE_TTL_MS} from '../../config';
import {
  SYNC_BACKOFF_MAX_MS,
  SYNC_BUSY_RETRIES,
  SYNC_BUSY_RETRY_MS,
  SYNC_DEBOUNCE_MS,
  SYNC_INTERVAL_MS,
  SYNC_RETRY_MS,
} from '../../config';
import type {User} from '../../model/user';
import {notifyPagesChanged} from '../../registry';
import {pageWriteListeners} from '../../storage/db';
import {isActive} from '../../model/record';
import {
  deletePages,
  listAllRecords,
  purgeTombstones,
} from '../../storage/pages';
import {
  claimSync,
  finishSync,
  readSyncState,
  type SyncState,
} from '../../storage/settings';
import {exportData} from '../export';
import {applyImport} from '../import/apply';
import {parseImport, readImportedPage, type SyncEntry} from '../import/parse';
import {SyncFileError, dataFileName, digest, seal, unseal} from './cipher';
import {syncTokenFor} from './connection';
import {GitHubError} from './github';
import {gistFileStore, type SyncStore} from './gist';
import {
  checkKey,
  readLocalKey,
  recreateDataGist,
  saveLocalKey,
  type SyncKey,
} from './key';

/** Why a sync starts. 'now' is the user asking: no interval, no block. */
export type SyncReason = 'open' | 'change' | 'now';

/**
 * Why a sync stopped, as kept in the state row: a GitHubError's failure,
 * a SyncFileError's problem, 'keyGone' (the key Gist was deleted: the
 * user chooses), 'unreadable' (the file is no Sync export of this
 * account), 'full' (merging would pass ENTRY_LIMIT), 'error' (anything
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

/** Errors that wait for the user (reconnect, choose) before trying again. */
const WAITS_FOR_USER = new Set(['auth', 'permission', 'keyGone', 'stale']);

export type SyncOutcome =
  | {state: 'off'}
  | {state: 'skipped'; why: 'busy' | 'not due'}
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
async function localList(
  user: User,
): Promise<{text: string; pages: unknown[]; hash: string}> {
  const data = exportData(user, await listAllRecords(user.id), {
    kind: 'sync',
    includeMemos: true,
  });
  return {
    text: JSON.stringify(data),
    pages: data.pages,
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
 * @param pages The list here, as its export's pages.
 * @param file The file's entries, as parseImport gave them.
 * @param now The time the file was read with.
 */
function sameAsFile(pages: unknown[], file: SyncEntry[], now: number): boolean {
  const text = (entries: SyncEntry[]) =>
    JSON.stringify(
      [...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    );
  const here = pages.flatMap(raw => {
    const read = readImportedPage(raw, 'sync', now);
    // Sync mode gives whole entries.
    return read.ok && read.page ? [read.page as SyncEntry] : [];
  });
  return text(here) === text(file);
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
 * @param hash The list's hash now.
 * @param now
 * @return Whether a sync is due.
 */
export function isSyncDue(
  state: SyncState,
  reason: SyncReason,
  hash: string,
  now: number,
): boolean {
  if (reason === 'now') return true;
  if (WAITS_FOR_USER.has(state.error)) return false;
  const changed = hash !== state.hash;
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

/**
 * The page's stores, kept so the next sync's read sends the last ETag and
 * an unchanged file costs no download.
 */
const stores = new Map<string, SyncStore>();

async function placeOf(
  token: string,
  key: SyncKey,
  user: User,
): Promise<Place> {
  saveLocalKey(key);
  const fileName = await dataFileName(key, user.id);
  const id = [token, key.dataGistId, fileName].join(' ');
  if (!stores.has(id)) {
    stores.set(id, gistFileStore(token, key.dataGistId, fileName));
  }
  return {
    key,
    store: stores.get(id)!,
  };
}

/** The key Gist read (with the copy's ETag): the key to use, or stops. */
async function freshKey(token: string, key: SyncKey): Promise<SyncKey> {
  const check = await checkKey(token, key);
  if (check.state === 'gone') throw new SyncStop('keyGone');
  return check.key;
}

/**
 * @return The file's text, or null when there is none yet; makes the data
 *     Gist again when it was deleted (moving `place` to it).
 */
async function readFile(
  token: string,
  place: Place,
  user: User,
): Promise<{place: Place; text: string | null}> {
  try {
    return {place, text: await place.store.read()};
  } catch (err) {
    if (!(err instanceof GitHubError && err.failure === 'missing')) throw err;
  }
  const result = await recreateDataGist(token, place.key);
  if (result.state === 'gone') throw new SyncStop('keyGone');
  const next = await placeOf(token, result.key, user);
  return {place: next, text: await next.store.read()};
}

/**
 * One sync of the account, claimed already.
 * @return Whether it wrote, what merging changed here, and the list's
 *     hash as it left it.
 */
async function syncClaimed(
  user: User,
  token: string,
  key: SyncKey,
  last: SyncState,
  stale: StaleChoice | undefined,
): Promise<{wrote: boolean; counts: Record<string, number>; hash: string}> {
  // The key first: a file's name comes from the key, so with an old key
  // the device would look for another file.
  const read = await readFile(
    token,
    await placeOf(token, await freshKey(token, key), user),
    user,
  );
  const {place} = read;
  let counts: Record<string, number> = {};
  const now = Date.now();
  let file: SyncEntry[] | null = null;
  if (read.text !== null) {
    const text = await unseal(place.key, user.id, read.text);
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
    counts = await applyImport(user, parsed, {
      includeMemos: true,
      skip: new Set(),
    });
    if (stale === 'drop') {
      const inFile = new Set(parsed.pages.flatMap(page => [page.id, page.url]));
      const gone = (await listAllRecords(user.id)).filter(
        record =>
          isActive(record) &&
          record.updatedAt <= last.syncedAt &&
          !inFile.has(record.id) &&
          !inFile.has(record.url),
      );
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
  }
  // Every synced device purges at the same age before it writes, so none
  // writes back what another purged.
  await purgeTombstones(user.id, SYNC_TOMBSTONE_TTL_MS);
  const local = await localList(user);
  if (file && sameAsFile(local.pages, file, now)) {
    return {wrote: false, counts, hash: local.hash};
  }
  await place.store.write(await seal(place.key, user.id, local.text));
  return {wrote: true, counts, hash: local.hash};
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
 * @param options `stale`: the user's choice for a device away too long.
 */
export async function syncAccount(
  user: User,
  reason: SyncReason,
  options: {stale?: StaleChoice} = {},
): Promise<SyncOutcome> {
  const token = syncTokenFor(user.id);
  const key = readLocalKey();
  if (!token || !key) return {state: 'off'};
  const {hash} = await localList(user);
  const claimed = await claimSync(user.id, Date.now(), state =>
    isSyncDue(state, reason, hash, Date.now()),
  );
  if (claimed === 'busy' || claimed === 'not due') {
    return {state: 'skipped', why: claimed};
  }
  try {
    const done = await syncClaimed(user, token, key, claimed, options.stale);
    await finishSync(user.id, {
      hash: done.hash,
      syncedAt: Date.now(),
      error: '',
    });
    return {state: 'synced', wrote: done.wrote, counts: done.counts};
  } catch (err) {
    const stop = stopOf(err);
    await finishSync(user.id, {error: stop.error, retryAt: stop.retryAt});
    return {state: 'failed', error: stop.error};
  }
}

/**
 * Starts sync on a page: one sync as it opens, and again whenever the tab
 * comes back into view or out of the back-forward cache (a phone keeps
 * tabs for days; isSyncDue keeps both to the same schedule), then one
 * after each change to the list, once it has been quiet SYNC_DEBOUNCE_MS.
 * A sync another tab is running is tried again a little later, and one
 * that failed once its wait is over (retryDelay, or GitHub's own).
 * @param user
 * @return Stops following the changes (for tests).
 */
export function startSync(user: User): () => void {
  if (!syncTokenFor(user.id)) return () => {};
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
  return () => {
    pageWriteListeners.delete(onWrite);
    document.removeEventListener('visibilitychange', onShow);
    window.removeEventListener('pageshow', onShow);
    window.clearTimeout(timer);
    window.clearTimeout(retry);
  };
}
