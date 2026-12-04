// What the Settings tab's sync row does once sync is on (feature E, E.7):
// turning it off, with or without the Gists, and starting afresh after
// the key Gist was deleted. Syncing now and the stale choice are
// syncAccount's own ('now', `stale`).
import type {User} from '../../model/user';
import {forgetSyncState} from '../../storage/settings';
import {
  forgetConnection,
  readConnection,
  saveConnection,
  syncAccessFor,
} from './connection';
import {deleteGist} from './gist';
import {
  checkKey,
  deleteDataGists,
  forgetLocalKey,
  readLocalKey,
  saveLocalKey,
  startAfresh,
} from './key';
import {syncAccount, type SyncOutcome} from './run';

/**
 * Turns sync off for the account on this browser. The list here stays.
 * With `deleteGists`, the two Gists go first (every device and account
 * then stops syncing), and the browser forgets its connection for every
 * account; a failed delete changes nothing here and throws. The key Gist
 * goes before the data Gist: a sync running meanwhile, here or on
 * another device, that finds the data Gist gone then finds no key
 * either, and makes no new data Gist (final review R9). Only the user's
 * own secret Gists are deleted: the key Gist as `checkKey` takes it, the
 * data Gist found by the key's tag.
 * @param user
 * @param deleteGists
 */
export async function turnOffSync(
  user: User,
  {deleteGists = false} = {},
): Promise<void> {
  const connection = readConnection();
  const key = readLocalKey();
  if (deleteGists && connection && key) {
    const access = {token: connection.token, owner: connection.gitHubId};
    // The key Gist holds the tag of the data Gist in use, which may be
    // newer than this device's copy says.
    const check = await checkKey(access, {...key, etag: ''});
    const current = check.state === 'gone' ? key : check.key;
    if (check.state !== 'gone') {
      await deleteGist(access.token, current.keyGistId);
    }
    await deleteDataGists(access, current.tag);
  }
  const others = deleteGists
    ? []
    : (connection?.accounts ?? []).filter(id => id !== user.id);
  if (connection && others.length) {
    saveConnection({...connection, accounts: others});
  } else {
    forgetConnection();
    forgetLocalKey();
  }
  await forgetSyncState(user.id);
}

/**
 * After the key Gist was deleted: a new key and data Gist from this
 * device's list, or the ones another device made meanwhile, then a sync.
 * When the key Gist is there after all, it only syncs: its data Gist is
 * never deleted.
 * @param user
 * @return The sync's outcome ('off' when sync is not on).
 */
export async function startAfreshFor(user: User): Promise<SyncOutcome> {
  const access = syncAccessFor(user.id);
  const old = readLocalKey();
  if (!access || !old) return {state: 'off'};
  const check = await checkKey(access, {...old, etag: ''});
  if (check.state === 'gone') {
    const {key} = await startAfresh(access, old);
    saveLocalKey(key);
  }
  return syncAccount(user, 'now');
}
