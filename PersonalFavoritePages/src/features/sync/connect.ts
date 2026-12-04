// Turning sync on for an account (feature E, E.6): the token checked,
// the key found or made, the connection saved, then the first sync. Any
// step that fails, or a window closed on the way, leaves the browser as
// it was: no token, no key, no Gists this device made. (Pages the first
// sync merged in stay: they are the account's own.)
import {LOG_PREFIX} from '../../config';
import type {User} from '../../model/user';
import {isActive} from '../../model/record';
import {listAllRecords} from '../../storage/pages';
import {
  finishSync,
  forgetSyncState,
  readSyncState,
  type SyncState,
} from '../../storage/settings';
import {SyncFileError} from './cipher';
import {
  forgetConnection,
  readConnection,
  saveConnection,
  type SyncConnection,
} from './connection';
import {GitHubError, callApi, jsonOf} from './github';
import {deleteGist} from './gist';
import {
  forgetLocalKey,
  readLocalKey,
  saveLocalKey,
  setUpKey,
  type SyncKey,
} from './key';
import {syncAccount} from './run';

/** The GitHub account behind a token, and when the token expires. */
export type GitHubUser = {login: string; gitHubId: number; expiresAt: number};

/**
 * @param header GitHub-Authentication-Token-Expiration, as E.0 saw it:
 *     `2026-12-10 15:51:32 UTC`.
 * @return ms since the epoch; 0 when there is none or it does not read.
 */
export function expiryOf(header: string | undefined): number {
  const match = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) UTC$/.exec(
    (header ?? '').trim(),
  );
  return match ? Date.parse(`${match[1]}T${match[2]}Z`) || 0 : 0;
}

/**
 * Checks a token on GitHub (GET /user): it works, and a classic one has
 * the `gist` scope (a fine-grained one shows its Gists permission only
 * when it is used).
 * @param token
 * @return Whose it is and when it expires; GitHubError otherwise.
 */
export async function readGitHubUser(token: string): Promise<GitHubUser> {
  const answer = await callApi(token, 'GET', '/user');
  const scopes = answer.headers.get('x-oauth-scopes');
  if (
    scopes !== undefined &&
    !scopes.split(',').some(scope => scope.trim() === 'gist')
  ) {
    throw new GitHubError('permission', answer.status, 'no gist scope', {
      permission: 'gist',
    });
  }
  const body = jsonOf(answer) as {login?: unknown; id?: unknown} | null;
  const id = body?.id;
  // Its Gists are told by this id: without one, none could be taken.
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    throw new GitHubError('invalid', answer.status, 'no account id');
  }
  return {
    login: typeof body?.login === 'string' ? body.login.slice(0, 100) : '',
    gitHubId: id,
    expiresAt: expiryOf(
      answer.headers.get('github-authentication-token-expiration'),
    ),
  };
}

/** How turning sync on ended. */
export type ConnectResult =
  | {
      ok: true;
      /** This device made the Gists (nothing was synced before). */
      made: boolean;
      /** What the first sync changed here. */
      counts: Record<string, number>;
      /** Pages saved here after it. */
      saved: number;
    }
  | {
      ok: false;
      /** A SyncError ('auth', 'permission', 'corrupt'…) or 'cancelled'. */
      error: string;
      retryAt?: number;
      permission?: string;
    };

/** @return The failure as a ConnectResult. */
function failed(err: unknown): ConnectResult {
  if (err instanceof GitHubError) {
    return {
      ok: false,
      error: err.failure,
      retryAt: err.extra.retryAt,
      permission: err.extra.permission,
    };
  }
  if (err instanceof SyncFileError) return {ok: false, error: err.problem};
  console.warn(LOG_PREFIX, 'connecting failed', err);
  return {ok: false, error: 'error'};
}

/**
 * Turns sync on for the account: with `token` on a browser not connected
 * yet (or connecting again), or with the browser's connection when
 * another account has it on.
 * @param user
 * @param token The new token; null to use the browser's connection.
 * @param isCancelled Whether the window was closed meanwhile.
 */
export async function connectAccount(
  user: User,
  token: string | null,
  isCancelled: () => boolean,
): Promise<ConnectResult> {
  const before = readConnection();
  const beforeKey = readLocalKey();
  let beforeState: SyncState | null = null;
  let made: SyncKey | null = null;
  let connection: SyncConnection | null = null;
  // Whether anything was saved here yet.
  let saved = false;
  // Puts the browser back as it was, and deletes the pair of Gists this
  // device made a moment ago (the key first: a device that reads it
  // meanwhile makes no data Gist for it).
  const undo = async () => {
    if (!saved || !connection) return;
    if (before) saveConnection(before);
    else forgetConnection();
    if (beforeKey) saveLocalKey(beforeKey);
    else forgetLocalKey();
    await forgetSyncState(user.id).catch(() => {});
    if (beforeState?.syncedAt) {
      const {syncedAt, hash, error, fails, retryAt} = beforeState;
      await finishSync(user.id, {
        syncedAt,
        hash,
        error,
        fails,
        retryAt,
      }).catch(() => {});
    }
    if (made) {
      await deleteGist(connection.token, made.keyGistId).catch(() => {});
      await deleteGist(connection.token, made.dataGistId).catch(() => {});
    }
  };
  // Whatever fails, the storage included, ends as a result: the window
  // waits on it (final review R9).
  try {
    // Connecting again: the account's sync, put back if this fails.
    beforeState = await readSyncState(user.id);
    if (token === null) {
      if (!before || !beforeKey) return {ok: false, error: 'auth'};
      connection = before;
    } else {
      const gitHubUser = await readGitHubUser(token);
      if (isCancelled()) return {ok: false, error: 'cancelled'};
      // Connecting again through the same GitHub account (a token about
      // to expire) keeps the browser's other accounts on; through another
      // one, they are left to be turned on again.
      const same = before?.gitHubId === gitHubUser.gitHubId;
      connection = {
        token,
        accounts: same ? before!.accounts.filter(id => id !== user.id) : [],
        ...gitHubUser,
      };
      const setUp = await setUpKey({token, owner: gitHubUser.gitHubId});
      if (setUp.made) made = setUp.key;
      saved = true;
      saveLocalKey(setUp.key);
    }
    saved = true;
    if (isCancelled()) {
      await undo();
      return {ok: false, error: 'cancelled'};
    }
    saveConnection({
      ...connection,
      accounts: [...connection.accounts, user.id],
    });
    await forgetSyncState(user.id);
    const outcome = await syncAccount(user, 'now');
    if (outcome.state === 'synced' && !isCancelled()) {
      const records = await listAllRecords(user.id);
      return {
        ok: true,
        made: made !== null,
        counts: outcome.counts,
        saved: records.filter(isActive).length,
      };
    }
    await undo();
    if (isCancelled()) return {ok: false, error: 'cancelled'};
    return {
      ok: false,
      error: outcome.state === 'failed' ? outcome.error : 'error',
    };
  } catch (err) {
    await undo();
    return isCancelled() ? {ok: false, error: 'cancelled'} : failed(err);
  }
}
