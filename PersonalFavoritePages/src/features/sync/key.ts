// The sync key and the two Gists (feature E, E.3). The key lives in its
// own secret Gist (SYNC_KEY_FILE), apart from the data Gist, and does not
// say where the data Gist is: the key file holds a random tag, the data
// Gist a file named by that tag, and a device finds it among the user's
// own Gists. So neither Gist's link gives both (final review R11). Each
// device keeps a copy of the key in the manager's storage (readLocalKey),
// with the key Gist's ETag and where it found the data Gist, so a check
// that nothing moved costs one request and no download.
// - Only the user's own secret Gists that are no fork count as either
//   (`isOwnSecret`), and nothing else is ever deleted (final review R10:
//   a key file in a Gist the user forked was taken for the key).
// - Two devices setting up at once: the oldest key Gist wins, and a later
//   pair is deleted by whoever finds it (`findKey`). Every device keeps
//   its whole list, so nothing is lost: the next sync merges it in.
// - The key Gist deleted: `checkKey` says 'gone'; another may already be
//   there (`setUpKey` finds it), or the user is asked to start afresh.
// - The data Gist deleted: `locateDataGist` makes one under a new tag and
//   writes the tag into the key file, which tells the other devices.
import {GM_deleteValue, GM_getValue, GM_setValue} from '$';
import {
  SYNC_DATA_GIST_DESCRIPTION,
  SYNC_DATA_TAG_PREFIX,
  SYNC_DATA_TAG_SUFFIX,
  SYNC_KEY_FILE,
  SYNC_KEY_GIST_DESCRIPTION,
  SYNC_KEY_VALUE,
} from '../../config';
import {
  SyncFileError,
  isSecret,
  newSecret,
  randomHex,
  type SyncSecret,
} from './cipher';
import {GitHubError, type GitHubAccess} from './github';
import {
  createGist,
  deleteGist,
  findGistsWithFile,
  isOwnSecret,
  readGist,
  writeGistFiles,
} from './gist';

/** The key and where its Gists are, as a device keeps it. */
export type SyncKey = SyncSecret & {
  /** Names the data Gist: the file `pfp-sync-<tag>.md` is in it. */
  tag: string;
  keyGistId: string;
  /** The data Gist as this device found it; '' when it has to look. */
  dataGistId: string;
  /** The key Gist's ETag when it was last read; '' for none. */
  etag: string;
};

/** The key as its Gist holds it. */
type KeyGist = Omit<SyncKey, 'dataGistId'>;

/** The key file's `format`, and the one `version` this script writes. */
const KEY_FORMAT = 'pfp-sync-key';
const KEY_VERSION = 1;
const GIST_ID_PATTERN = /^[0-9A-Za-z]{1,64}$/;
const TAG_PATTERN = /^[0-9a-f]{16}$/;
const TAG_BYTES = 8;
/** @return The file in the data Gist that carries the key's tag. */
const tagFile = (tag: string) =>
  `${SYNC_DATA_TAG_PREFIX}${tag}${SYNC_DATA_TAG_SUFFIX}`;

const KEY_NOTE =
  "Danbooru Personal Favorite Pages' sync key. With it, the synced list " +
  'in your other secret Gist can be read: never share this Gist or its link.';

const DATA_README = `# Danbooru Personal Favorite Pages: synced list

This secret Gist holds the Personal Favorite Pages userscript's synced
lists, one encrypted file for each Danbooru account. The key that opens
them is in another secret Gist of yours (${SYNC_KEY_FILE}).

The script reads and writes these files: do not edit, rename or remove
them (this one included: the script finds this Gist by its name), and do
not share this Gist or its link. Sync is turned off in the script's Help
& Settings.
`;

/** @return The key file's text. */
function keyFileText(secret: SyncSecret, tag: string): string {
  return `${JSON.stringify(
    {
      format: KEY_FORMAT,
      version: KEY_VERSION,
      keyId: secret.keyId,
      secret: secret.secret,
      tag,
      note: KEY_NOTE,
    },
    null,
    2,
  )}\n`;
}

/**
 * @param text A key file's text.
 * @return The key and the data Gist's tag; SyncFileError 'version' for a
 *     key file from a newer script, 'format' for anything else unusable.
 */
function parseKeyFile(text: string): SyncSecret & {tag: string} {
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
    typeof file.tag !== 'string' ||
    !TAG_PATTERN.test(file.tag)
  ) {
    throw new SyncFileError('format');
  }
  return {
    keyId: file.keyId as string,
    secret: file.secret as string,
    tag: file.tag,
  };
}

/**
 * @param access
 * @param keyGistId
 * @param etag
 * @return The key the Gist holds now; null when the Gist or its key file
 *     is gone, or the Gist is not the user's own secret one (a fork, one
 *     made public: no key is taken from it); 'unchanged' when it has not
 *     changed since `etag`.
 */
async function readKeyGist(
  access: GitHubAccess,
  keyGistId: string,
  etag = '',
): Promise<KeyGist | null | 'unchanged'> {
  let gist;
  try {
    gist = await readGist(access.token, keyGistId, etag, [SYNC_KEY_FILE]);
  } catch (err) {
    if (err instanceof GitHubError && err.failure === 'missing') return null;
    throw err;
  }
  if (!gist) return 'unchanged';
  const text = gist.files.get(SYNC_KEY_FILE);
  if (text === undefined || !isOwnSecret(gist, access.owner)) return null;
  return {...parseKeyFile(text), keyGistId: gist.id, etag: gist.etag};
}

/** What the key Gist says about a device's copy of the key. */
export type KeyCheck =
  /** As the copy has it (its ETag may be newer). */
  | {state: 'same'; key: SyncKey}
  /** Another key, or another data Gist's tag: use this one from now on. */
  | {state: 'changed'; key: SyncKey}
  /** The key Gist or its file was deleted. */
  | {state: 'gone'};

/**
 * Reads the key Gist with the copy's ETag: one request, no download when
 * nothing changed.
 * @param access
 * @param key This device's copy.
 * @return What changed; a key under another tag has no data Gist yet
 *     (`dataGistId` ''): `locateDataGist` finds it. Throws GitHubError
 *     when GitHub does not answer it, SyncFileError when the key file is
 *     not one this script can use.
 */
export async function checkKey(
  access: GitHubAccess,
  key: SyncKey,
): Promise<KeyCheck> {
  const now = await readKeyGist(access, key.keyGistId, key.etag);
  if (now === 'unchanged') return {state: 'same', key};
  if (!now) return {state: 'gone'};
  const sameTag = now.tag === key.tag;
  return {
    state:
      sameTag && now.keyId === key.keyId && now.secret === key.secret
        ? 'same'
        : 'changed',
    key: {...now, dataGistId: sameTag ? key.dataGistId : ''},
  };
}

/**
 * @param access
 * @param tag
 * @return The user's own secret Gists, forks left out, that hold the
 *     tag's file, oldest first: the data Gist of the key with that tag.
 */
async function findDataGists(
  access: GitHubAccess,
  tag: string,
): Promise<string[]> {
  const found: string[] = [];
  const fileName = tagFile(tag);
  for (const summary of await findGistsWithFile(access.token, fileName)) {
    if (!isOwnSecret(summary, access.owner)) continue;
    // The list does not say what is a fork; the Gist itself does. The
    // accounts' files in it are not fetched for that.
    const gist = await readGist(access.token, summary.id, '', [fileName]).catch(
      err => {
        if (err instanceof GitHubError && err.failure === 'missing') {
          return null;
        }
        throw err;
      },
    );
    if (gist && isOwnSecret(gist, access.owner) && gist.files.has(fileName)) {
      found.push(gist.id);
    }
  }
  return found;
}

/**
 * Finds the key another device made: the oldest of the user's own secret
 * Gists holding a key file. A later one is the loser of two devices
 * setting up at once; it and its data Gist are deleted.
 * @param access
 * @return The key, or null when the user has none.
 */
export async function findKey(access: GitHubAccess): Promise<SyncKey | null> {
  let found: KeyGist | null = null;
  const summaries = await findGistsWithFile(access.token, SYNC_KEY_FILE);
  for (const summary of summaries) {
    if (!isOwnSecret(summary, access.owner)) continue;
    let key;
    try {
      key = await readKeyGist(access, summary.id);
    } catch (err) {
      // The user's own file of that name, or one edited by hand: left be.
      if (err instanceof SyncFileError && err.problem === 'format') continue;
      throw err;
    }
    if (!key || key === 'unchanged') continue;
    if (!found) {
      found = key;
    } else {
      if (key.tag !== found.tag) {
        for (const id of await findDataGists(access, key.tag)) {
          await deleteGist(access.token, id);
        }
      }
      await deleteGist(access.token, key.keyGistId);
    }
  }
  return found ? {...found, dataGistId: ''} : null;
}

/** @return A new data Gist for the tag: its id. */
async function createDataGist(
  access: GitHubAccess,
  tag: string,
): Promise<string> {
  const data = await createGist(access.token, SYNC_DATA_GIST_DESCRIPTION, {
    [tagFile(tag)]: DATA_README,
  });
  return data.id;
}

/**
 * Makes a new key, the data Gist and the key Gist, then looks again: of
 * two devices doing this at once, the oldest key Gist wins, and the
 * other deletes the pair it has just made.
 * @param access
 * @return The key to use, and whether it is the new one (not an older
 *     one found).
 */
async function createKey(
  access: GitHubAccess,
): Promise<{key: SyncKey; made: boolean}> {
  const secret = newSecret();
  const tag = randomHex(TAG_BYTES);
  const dataGistId = await createDataGist(access, tag);
  const dropOwn = async (ids: string[]) => {
    for (const id of ids) await deleteGist(access.token, id).catch(() => {});
  };
  let keyGist;
  try {
    keyGist = await createGist(access.token, SYNC_KEY_GIST_DESCRIPTION, {
      [SYNC_KEY_FILE]: keyFileText(secret, tag),
    });
  } catch (err) {
    await dropOwn([dataGistId]);
    throw err;
  }
  const found = await findKey(access);
  if (found && found.keyGistId !== keyGist.id) {
    // GitHub's list may not have shown this pair to findKey: it goes
    // either way.
    await dropOwn([keyGist.id, dataGistId]);
    return {key: found, made: false};
  }
  // Not in the list yet (a Gist made a moment ago may not be): ours.
  return {
    key: {
      ...secret,
      tag,
      keyGistId: keyGist.id,
      etag: '',
      ...found,
      dataGistId,
    },
    made: true,
  };
}

/**
 * The first step of connecting a device: the user's key if there is one
 * (another device made it), else a new one.
 * @param access
 * @return The key, and whether this device made it (nothing is synced
 *     yet: the first sync uploads this device's list).
 */
export async function setUpKey(
  access: GitHubAccess,
): Promise<{key: SyncKey; made: boolean}> {
  const found = await findKey(access);
  return found ? {key: found, made: false} : createKey(access);
}

/**
 * After the key Gist was deleted and the user chose to start afresh from
 * this device's list: the old data Gist cannot be opened by anyone, so it
 * goes too (as far as GitHub lets it; found by the old key's tag among
 * the user's own Gists, never by an id kept somewhere), then a key is set
 * up as on a first connection (another device may have started afresh
 * already).
 * @param access
 * @param old This device's copy of the deleted key.
 */
export async function startAfresh(
  access: GitHubAccess,
  old: SyncKey,
): Promise<{key: SyncKey; made: boolean}> {
  await deleteDataGists(access, old.tag).catch(() => {});
  return setUpKey(access);
}

/**
 * Deletes the data Gist of the key with this tag (every one, should two
 * devices have made one each).
 * @param access
 * @param tag
 */
export async function deleteDataGists(
  access: GitHubAccess,
  tag: string,
): Promise<void> {
  for (const id of await findDataGists(access, tag)) {
    await deleteGist(access.token, id);
  }
}

/**
 * Where the key's data Gist is, for a device that does not know (a new
 * device, a new tag in the key file) or whose Gist is gone: the oldest
 * of the user's own Gists that holds the tag's file. When there is none
 * it was deleted: a new one is made under a new tag, and the tag written
 * into the key file, reading the key Gist just before and after (writes
 * cannot be conditional), so that of two devices doing this at once both
 * end with the tag the key file holds, and the other deletes the Gist it
 * has just made.
 * @param access
 * @param key This device's copy.
 * @return The key as its Gist has it now, with its data Gist; null when
 *     the key Gist is gone. Throws GitHubError 'missing' when another
 *     device's new data Gist is not in the list yet: the next sync finds
 *     it.
 */
export async function locateDataGist(
  access: GitHubAccess,
  key: SyncKey,
): Promise<SyncKey | null> {
  const before = await checkKey(access, {...key, etag: ''});
  if (before.state === 'gone') return null;
  const [found] = await findDataGists(access, before.key.tag);
  if (found) return {...before.key, dataGistId: found};
  const tag = randomHex(TAG_BYTES);
  const made = await createDataGist(access, tag);
  let after: KeyCheck;
  try {
    await writeGistFiles(access.token, key.keyGistId, {
      [SYNC_KEY_FILE]: keyFileText(before.key, tag),
    });
    after = await checkKey(access, {...before.key, tag, etag: ''});
  } catch (err) {
    await deleteGist(access.token, made).catch(() => {});
    if (err instanceof GitHubError && err.failure === 'missing') return null;
    throw err;
  }
  if (after.state === 'same') return {...after.key, dataGistId: made};
  await deleteGist(access.token, made).catch(() => {});
  if (after.state === 'gone') return null;
  // Another device wrote its tag after this one's: its data Gist.
  const [theirs] = await findDataGists(access, after.key.tag);
  if (!theirs) throw new GitHubError('missing', 404, 'data Gist');
  return {...after.key, dataGistId: theirs};
}

/** @return This device's copy of the key; null when there is none. */
export function readLocalKey(): SyncKey | null {
  const value: unknown = GM_getValue(SYNC_KEY_VALUE, null);
  if (!value || typeof value !== 'object') return null;
  const copy = value as Record<string, unknown>;
  const isId = (id: unknown) =>
    typeof id === 'string' && GIST_ID_PATTERN.test(id);
  if (
    !isSecret(copy) ||
    typeof copy.tag !== 'string' ||
    !TAG_PATTERN.test(copy.tag) ||
    !isId(copy.keyGistId) ||
    !(copy.dataGistId === '' || isId(copy.dataGistId)) ||
    typeof copy.etag !== 'string'
  ) {
    return null;
  }
  return {
    keyId: copy.keyId as string,
    secret: copy.secret as string,
    tag: copy.tag,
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
    tag: key.tag,
    keyGistId: key.keyGistId,
    dataGistId: key.dataGistId,
    etag: key.etag,
  });
}

/** Forgets this device's copy of the key (turning sync off). */
export function forgetLocalKey(): void {
  GM_deleteValue(SYNC_KEY_VALUE);
}
