// What a sync error means to the person, and what to do about it
// (feature E, E.6): one line each, for the connect window now and the
// Settings tab's sync section (E.7).
import {ENTRY_LIMIT, SYNC_EXPIRY_NOTICE_MS} from '../../config';
import type {UserId} from '../../model/user';
import {readConnection, syncTokenFor} from './connection';

/**
 * @param error A SyncError or ConnectResult error.
 * @param extra GitHub's retry time and the permission it named.
 * @return One or two sentences: what happened and what to do.
 */
export function syncErrorText(
  error: string,
  extra: {retryAt?: number; permission?: string} = {},
): string {
  switch (error) {
    case 'network':
      return 'GitHub could not be reached. Check the connection and try again.';
    case 'server':
      return 'GitHub had trouble answering. Try again in a while.';
    case 'auth':
      return 'GitHub did not accept the token: it was revoked or has expired. Connect again.';
    case 'permission':
      return extra.permission === 'gist'
        ? 'The token lacks the "gist" scope. Make a new one with it ticked, or connect with GitHub.'
        : 'The token cannot use your Gists. Give it the Gists permission (Read and write), or connect with GitHub.';
    case 'rate': {
      const when = extra.retryAt
        ? ` until ${new Date(extra.retryAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}`
        : ' a while';
      return `GitHub asks to wait${when} before more requests.`;
    }
    case 'missing':
    case 'invalid':
      return 'GitHub refused a request. Try again later; if it keeps failing, report it at github.com/AkaringoP/JavaScripts/issues.';
    case 'version':
      return 'Your synced list was written by a newer version of Favorite Pages. Update the script, then try again.';
    case 'key':
    case 'corrupt':
    case 'format':
    case 'unreadable':
      return 'Your synced list could not be opened, so nothing was changed or overwritten. Your list here is as it was. If this keeps happening, turn sync off and on again. If that does not help, turn it off with "Also delete the two Gists", then on: the list here becomes the synced list.';
    case 'keyGone':
      return 'The key Gist, which holds the key your synced list is encrypted with, was deleted from your GitHub account.';
    case 'stale':
      return 'This device last synced over a year ago.';
    case 'tooBig':
      return 'Your list is too large to sync as one file. Remove some pages or shorten some memos, then sync again.';
    case 'full':
      return `Merging would pass the ${ENTRY_LIMIT.toLocaleString('en')} pages Favorite Pages keeps. Remove some pages, then try again.`;
    case 'cancelled':
      return 'Stopped. Nothing was connected.';
    default:
      return 'Something went wrong. Nothing was changed; try again.';
  }
}

/**
 * GitHub names a token's expiry only for tokens made on its token pages
 * (E.0); the device flow's never expires.
 * @param userId
 * @param now
 * @return A line about the token when sync is on for the account and its
 *     token expires within SYNC_EXPIRY_NOTICE_MS or has expired; null
 *     otherwise. For the Settings tab and the top of the quick panel.
 */
export function tokenExpiryText(
  userId: UserId,
  now = Date.now(),
): string | null {
  const connection = syncTokenFor(userId) ? readConnection() : null;
  if (!connection?.expiresAt) return null;
  const left = connection.expiresAt - now;
  if (left > SYNC_EXPIRY_NOTICE_MS) return null;
  if (left <= 0) {
    return "Sync's GitHub token has expired: connect again in Help & Settings.";
  }
  const day = new Date(connection.expiresAt).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
  });
  return `Sync's GitHub token expires on ${day}: connect again in Help & Settings before then.`;
}
