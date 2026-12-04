// This browser's GitHub connection (feature E, E.4): the token and the
// Danbooru accounts that sync through it, in the manager's storage, which
// pages and other scripts cannot read. The key is kept beside it
// (key.ts). One connection serves the browser; an account syncs only once
// sync was turned on for it, so logging in to another account here sends
// nothing of it.
import {GM_deleteValue, GM_getValue, GM_setValue} from '$';
import {
  SYNC_CONNECTION_VALUE,
  SYNC_TOMBSTONE_TTL_MS,
  TOMBSTONE_TTL_MS,
} from '../../config';
import type {UserId} from '../../model/user';
import type {GitHubAccess} from './github';

export type SyncConnection = {
  token: string;
  /** The Danbooru account ids sync is on for. */
  accounts: number[];
  /** The GitHub account's login, for the Settings tab. */
  login: string;
  /**
   * The GitHub account's id: the key and the data are taken only from
   * its own Gists (final review R10).
   */
  gitHubId: number;
  /** When the token stops working (ms since the epoch); 0 for never. */
  expiresAt: number;
};

/**
 * GitHub's token formats (ghp_, gho_, ghu_, ghs_, ghr_, github_pat_):
 * the prefix, then letters, digits and underscores. Anything else is not
 * sent to GitHub: the token field is a password field, and a password
 * manager may fill in the Danbooru password (final review R16).
 */
const TOKEN_SHAPE = /^(?:gh[oprsu]_|github_pat_)\w{4,244}$/;

/** @return Whether the text can be a GitHub token (and sent in a header). */
export function isTokenShaped(text: string): boolean {
  return TOKEN_SHAPE.test(text);
}

/**
 * @return Whether sync may run on this page: an https one. Over http
 *     anyone on the way could have written the page, and with it what
 *     the script's windows are told to do (final review R17; the site's
 *     HSTS keeps browsers off http, and this does not lean on it).
 */
export function isSyncAllowed(): boolean {
  return location.protocol === 'https:';
}

/**
 * @return The connection; null when there is none, it is malformed, or
 *     the page is not an https one.
 */
export function readConnection(): SyncConnection | null {
  return isSyncAllowed() ? storedConnection() : null;
}

/** @return The connection as kept, whatever the page. */
function storedConnection(): SyncConnection | null {
  // A manager without the grant (or none): no sync, and nothing breaks.
  if (typeof GM_getValue !== 'function') return null;
  const value: unknown = GM_getValue(SYNC_CONNECTION_VALUE, null);
  if (!value || typeof value !== 'object') return null;
  const {token, accounts, login, gitHubId, expiresAt} = value as Record<
    string,
    unknown
  >;
  if (typeof token !== 'string' || !isTokenShaped(token)) return null;
  // Without the account's id no Gist can be told to be its own.
  if (!Number.isSafeInteger(gitHubId) || (gitHubId as number) <= 0) return null;
  return {
    token,
    gitHubId: gitHubId as number,
    accounts: Array.isArray(accounts)
      ? accounts.filter(
          (id): id is number => Number.isSafeInteger(id) && id > 0,
        )
      : [],
    login: typeof login === 'string' ? login.slice(0, 100) : '',
    expiresAt:
      typeof expiresAt === 'number' && Number.isFinite(expiresAt)
        ? expiresAt
        : 0,
  };
}

export function saveConnection(
  connection: Pick<SyncConnection, 'token' | 'accounts' | 'gitHubId'> &
    Partial<SyncConnection>,
): void {
  GM_setValue(SYNC_CONNECTION_VALUE, {
    token: connection.token,
    accounts: [...new Set(connection.accounts)],
    login: connection.login ?? '',
    gitHubId: connection.gitHubId,
    expiresAt: connection.expiresAt ?? 0,
  });
}

export function forgetConnection(): void {
  GM_deleteValue(SYNC_CONNECTION_VALUE);
}

/**
 * @return How long the account's tombstones are kept on this device: by
 *     whether sync is on for it, on any page (a page sync does not run on
 *     must not purge sooner than the account's other devices).
 */
export function tombstoneTtl(userId: UserId): number {
  return storedConnection()?.accounts.includes(userId)
    ? SYNC_TOMBSTONE_TTL_MS
    : TOMBSTONE_TTL_MS;
}

/** @return The token when sync is on for the account, else null. */
export function syncTokenFor(userId: UserId): string | null {
  return syncAccessFor(userId)?.token ?? null;
}

/**
 * @return The token and the GitHub account it is, when sync is on for
 *     the account; else null.
 */
export function syncAccessFor(userId: UserId): GitHubAccess | null {
  const connection = readConnection();
  return connection?.accounts.includes(userId)
    ? {token: connection.token, owner: connection.gitHubId}
    : null;
}
