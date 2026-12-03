// The sync key and the two Gists (feature E, E.3). The key lives in its
// own secret Gist (SYNC_KEY_FILE), apart from the data Gist: a Gist's
// address shows all its files, so one shared link never gives both. Each
// device reads the key once when it connects and keeps a copy in the
// manager's storage (readLocalKey), with the key Gist's ETag, so a check
// that nothing moved costs no download.
// - Two devices setting up at once: the oldest key Gist wins, and a later
//   pair is deleted by whoever finds it (`findKey`). Every device keeps
//   its whole list, so nothing is lost: the next sync merges it in.
// - The key Gist deleted: `checkKey` says 'gone'; another may already be
//   there (`setUpKey` finds it), or the user is asked to start afresh.
// - The data Gist deleted: `recreateDataGist`.
import {GM_deleteValue, GM_getValue, GM_setValue} from '$';
import {
  SYNC_DATA_GIST_DESCRIPTION,
  SYNC_DATA_README,
  SYNC_KEY_FILE,
  SYNC_KEY_GIST_DESCRIPTION,
  SYNC_KEY_VALUE,
} from '../../config';
import {SyncFileError, isSecret, newSecret, type SyncSecret} from './cipher';
import {GitHubError} from './github';
import {
  createGist,
  deleteGist,
  findGistsWithFile,
  readGist,
  writeGistFiles,
} from './gist';

/** The key and where its Gists are, as a device keeps it. */
export type SyncKey = SyncSecret & {
  keyGistId: string;
  dataGistId: string;
  /** The key Gist's ETag when it was last read; '' for none. */
  etag: string;
};

/** The key file's `format`, and the one `version` this script writes. */
const KEY_FORMAT = 'pfp-sync-key';
const KEY_VERSION = 1;
const GIST_ID_PATTERN = /^[0-9A-Za-z]{1,64}$/;

const KEY_NOTE =
  "Danbooru Personal Favorite Pages' sync key. With it, the synced list " +
  'in your other secret Gist can be read: never share this Gist or its link.';

const DATA_README = `# Danbooru Personal Favorite Pages: synced list

This secret Gist holds the Personal Favorite Pages userscript's synced
lists, one encrypted file for each Danbooru account. The key that opens
them is in another secret Gist of yours (${SYNC_KEY_FILE}).

The script reads and writes these files: do not edit them, and do not
share this Gist or its link. Sync is turned off in the script's Help &
Settings.
`;

/** @return The key file's text. */
function keyFileText(secret: SyncSecret, dataGistId: string): string {
  return `${JSON.stringify(
    {
      format: KEY_FORMAT,
      version: KEY_VERSION,
      keyId: secret.keyId,
      secret: secret.secret,
      dataGistId,
      note: KEY_NOTE,
    },
    null,
    2,
  )}\n`;
}

/**
 * @param text A key file's text.
 * @return The key and the data Gist's id; SyncFileError 'version' for a
 *     key file from a newer script, 'format' for anything else unusable.
 */
function parseKeyFile(text: string): SyncSecret & {dataGistId: string} {
  let file: Record<string, unknown>;
  try {
    file = JSON.parse(text) ?? {};
  } catch {
    throw new SyncFileError('format');
  }
  if (file.format !== KEY_FORMAT || typeof file.version !== 'number') {
    throw new SyncFileError('format');
  }
  if (file.version > KEY_VERSION) throw new SyncFileError('version');
  if (
    file.version !== KEY_VERSION ||
    !isSecret(file) ||
    typeof file.dataGistId !== 'string' ||
    !GIST_ID_PATTERN.test(file.dataGistId)
  ) {
    throw new SyncFileError('format');
  }
  return {
    keyId: file.keyId as string,
    secret: file.secret as string,
    dataGistId: file.dataGistId,
  };
}

const sameKey = (a: SyncKey, b: SyncKey) =>
  a.keyId === b.keyId &&
  a.secret === b.secret &&
  a.dataGistId === b.dataGistId &&
  a.keyGistId === b.keyGistId;

/**
 * @param token
 * @param keyGistId
 * @param etag
 * @return The key the Gist holds now; null when the Gist or its key file
 *     is gone; 'unchanged' when it has not changed since `etag`.
 */
async function readKeyGist(
  token: string,
  keyGistId: string,
  etag = '',
): Promise<SyncKey | null | 'unchanged'> {
  let gist;
  try {
    gist = await readGist(token, keyGistId, etag);
  } catch (err) {
    if (err instanceof GitHubError && err.failure === 'missing') return null;
    throw err;
  }
  if (!gist) return 'unchanged';
  const text = gist.files.get(SYNC_KEY_FILE);
  if (text === undefined) return null;
  return {...parseKeyFile(text), keyGistId: gist.id, etag: gist.etag};
}

/** What the key Gist says about a device's copy of the key. */
export type KeyCheck =
  /** As the copy has it (its ETag may be newer). */
  | {state: 'same'; key: SyncKey}
  /** Another key, or another data Gist: use this one from now on. */
  | {state: 'changed'; key: SyncKey}
  /** The key Gist or its file was deleted. */
  | {state: 'gone'};

/**
 * Reads the key Gist with the copy's ETag: one request, no download when
 * nothing changed.
 * @param token
 * @param key This device's copy.
 * @return What changed. Throws GitHubError when GitHub does not answer
 *     it, SyncFileError when the key file is not one this script can use.
 */
export async function checkKey(token: string, key: SyncKey): Promise<KeyCheck> {
  const now = await readKeyGist(token, key.keyGistId, key.etag);
  if (now === 'unchanged') return {state: 'same', key};
  if (!now) return {state: 'gone'};
  return {state: sameKey(now, key) ? 'same' : 'changed', key: now};
}

/**
 * Finds the key another device made: the oldest Gist holding a key file.
 * A later one is the loser of two devices setting up at once; it and its
 * data Gist are deleted.
 * @param token
 * @return The key, or null when the user has none.
 */
export async function findKey(token: string): Promise<SyncKey | null> {
  let found: SyncKey | null = null;
  for (const summary of await findGistsWithFile(token, SYNC_KEY_FILE)) {
    let key;
    try {
      key = await readKeyGist(token, summary.id);
    } catch (err) {
      // The user's own file of that name, or one edited by hand: left be.
      if (err instanceof SyncFileError && err.problem === 'format') continue;
      throw err;
    }
    if (!key || key === 'unchanged') continue;
    if (!found) {
      found = key;
    } else {
      if (key.dataGistId !== found.dataGistId) {
        await deleteGist(token, key.dataGistId);
      }
      await deleteGist(token, key.keyGistId);
    }
  }
  return found;
}

/**
 * Makes a new key, the data Gist and the key Gist, then looks again: of
 * two devices doing this at once, the oldest key Gist wins.
 * @param token
 * @return The key to use, and whether it is the new one (not an older
 *     one found).
 */
async function createKey(
  token: string,
): Promise<{key: SyncKey; made: boolean}> {
  const secret = newSecret();
  const data = await createGist(token, SYNC_DATA_GIST_DESCRIPTION, {
    [SYNC_DATA_README]: DATA_README,
  });
  let keyGist;
  try {
    keyGist = await createGist(token, SYNC_KEY_GIST_DESCRIPTION, {
      [SYNC_KEY_FILE]: keyFileText(secret, data.id),
    });
  } catch (err) {
    await deleteGist(token, data.id).catch(() => {});
    throw err;
  }
  // GitHub's list may not show a Gist made a moment ago: then it is ours.
  const key = (await findKey(token)) ?? {
    ...secret,
    keyGistId: keyGist.id,
    dataGistId: data.id,
    etag: '',
  };
  return {key, made: key.keyGistId === keyGist.id};
}

/**
 * The first step of connecting a device: the user's key if there is one
 * (another device made it), else a new one.
 * @param token
 * @return The key, and whether this device made it (nothing is synced
 *     yet: the first sync uploads this device's list).
 */
export async function setUpKey(
  token: string,
): Promise<{key: SyncKey; made: boolean}> {
  const found = await findKey(token);
  return found ? {key: found, made: false} : createKey(token);
}

/**
 * After the key Gist was deleted and the user chose to start afresh from
 * this device's list: the old data Gist cannot be opened by anyone, so it
 * goes too (as far as GitHub lets it), then a key is set up as on a first
 * connection (another device may have started afresh already).
 * @param token
 * @param old This device's copy of the deleted key.
 */
export async function startAfresh(
  token: string,
  old: SyncKey,
): Promise<{key: SyncKey; made: boolean}> {
  await deleteGist(token, old.dataGistId).catch(() => {});
  return setUpKey(token);
}

/**
 * After the data Gist was deleted: makes a new one and writes its id into
 * the key file, reading the key Gist just before and after (writes cannot
 * be conditional), so that of two devices doing this at once, both end
 * up with the one the key file names.
 * @param token
 * @param key This device's copy, naming the deleted data Gist.
 * @return The key Gist's answer: 'changed' with the new data Gist (or
 *     another key), or 'gone'.
 */
export async function recreateDataGist(
  token: string,
  key: SyncKey,
): Promise<KeyCheck> {
  const before = await checkKey(token, {...key, etag: ''});
  if (before.state !== 'same') return before;
  const data = await createGist(token, SYNC_DATA_GIST_DESCRIPTION, {
    [SYNC_DATA_README]: DATA_README,
  });
  let after: KeyCheck;
  try {
    await writeGistFiles(token, key.keyGistId, {
      [SYNC_KEY_FILE]: keyFileText(before.key, data.id),
    });
    after = await checkKey(token, {...key, etag: ''});
  } catch (err) {
    await deleteGist(token, data.id).catch(() => {});
    if (err instanceof GitHubError && err.failure === 'missing') {
      return {state: 'gone'};
    }
    throw err;
  }
  if (after.state === 'gone' || after.key.dataGistId !== data.id) {
    await deleteGist(token, data.id).catch(() => {});
  }
  return after;
}

/** @return This device's copy of the key; null when there is none. */
export function readLocalKey(): SyncKey | null {
  const value: unknown = GM_getValue(SYNC_KEY_VALUE, null);
  if (!value || typeof value !== 'object') return null;
  const copy = value as Record<string, unknown>;
  if (
    !isSecret(copy) ||
    [copy.keyGistId, copy.dataGistId].some(
      id => typeof id !== 'string' || !GIST_ID_PATTERN.test(id),
    ) ||
    typeof copy.etag !== 'string'
  ) {
    return null;
  }
  return {
    keyId: copy.keyId as string,
    secret: copy.secret as string,
    keyGistId: copy.keyGistId as string,
    dataGistId: copy.dataGistId as string,
    etag: copy.etag,
  };
}

/** Keeps the key on this device, in the manager's storage. */
export function saveLocalKey(key: SyncKey): void {
  GM_setValue(SYNC_KEY_VALUE, {
    keyId: key.keyId,
    secret: key.secret,
    keyGistId: key.keyGistId,
    dataGistId: key.dataGistId,
    etag: key.etag,
  });
}

/** Forgets this device's copy of the key (turning sync off). */
export function forgetLocalKey(): void {
  GM_deleteValue(SYNC_KEY_VALUE);
}
