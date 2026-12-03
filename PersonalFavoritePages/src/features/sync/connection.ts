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

export type SyncConnection = {
  token: string;
  /** The Danbooru account ids sync is on for. */
  accounts: number[];
  /** The GitHub account, for the Settings tab ('' when unknown). */
  login: string;
  /** When the token stops working (ms since the epoch); 0 for never. */
  expiresAt: number;
};

/** Any of GitHub's token formats: letters, digits and underscores only. */
const TOKEN_SHAPE = /^\w{4,255}$/;

/** @return Whether the text can be a token (and sent in a header). */
export function isTokenShaped(text: string): boolean {
  return TOKEN_SHAPE.test(text);
}

/** @return The connection; null when there is none or it is malformed. */
export function readConnection(): SyncConnection | null {
  // A manager without the grant (or none): no sync, and nothing breaks.
  if (typeof GM_getValue !== 'function') return null;
  const value: unknown = GM_getValue(SYNC_CONNECTION_VALUE, null);
  if (!value || typeof value !== 'object') return null;
  const {token, accounts, login, expiresAt} = value as Record<string, unknown>;
  if (typeof token !== 'string' || !isTokenShaped(token)) return null;
  return {
    token,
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
  connection: Pick<SyncConnection, 'token' | 'accounts'> &
    Partial<SyncConnection>,
): void {
  GM_setValue(SYNC_CONNECTION_VALUE, {
    token: connection.token,
    accounts: [...new Set(connection.accounts)],
    login: connection.login ?? '',
    expiresAt: connection.expiresAt ?? 0,
  });
}

export function forgetConnection(): void {
  GM_deleteValue(SYNC_CONNECTION_VALUE);
}

/** @return How long the account's tombstones are kept on this device. */
export function tombstoneTtl(userId: UserId): number {
  return syncTokenFor(userId) ? SYNC_TOMBSTONE_TTL_MS : TOMBSTONE_TTL_MS;
}

/** @return The token when sync is on for the account, else null. */
export function syncTokenFor(userId: UserId): string | null {
  const connection = readConnection();
  return connection?.accounts.includes(userId) ? connection.token : null;
}
