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
  syncTokenFor,
} from './connection';
import {deleteGist} from './gist';
import {
  checkKey,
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
 * account; a failed delete changes nothing here and throws.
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
    // The key Gist names the data Gist in use, which may be newer than
    // this device's copy says.
    const check = await checkKey(connection.token, {...key, etag: ''});
    const current = check.state === 'gone' ? key : check.key;
    await deleteGist(connection.token, current.dataGistId);
    if (check.state !== 'gone') {
      await deleteGist(connection.token, current.keyGistId);
    }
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
 * When the key Gist is there after all, it only syncs: the data Gist it
 * names is never deleted.
 * @param user
 * @return The sync's outcome ('off' when sync is not on).
 */
export async function startAfreshFor(user: User): Promise<SyncOutcome> {
  const token = syncTokenFor(user.id);
  const old = readLocalKey();
  if (!token || !old) return {state: 'off'};
  const check = await checkKey(token, {...old, etag: ''});
  if (check.state === 'gone') {
    const {key} = await startAfresh(token, old);
    saveLocalKey(key);
  }
  return syncAccount(user, 'now');
}
