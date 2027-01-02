/**
 * @fileoverview What the server lets its admins do: take back what a user
 * changed, and stop all changes. Blocks are set on the admin page of
 * Highlight Important Tags, for both scripts.
 */
import {GM_registerMenuCommand} from '$';

import {askAdmin} from './api';
import type {Answer} from './api';
import {makeButton, makeDialog} from './dialog';
import {dropToken, isAdmin, noteStale} from './sign-in';
import {tokenFor} from './sign-in-dialog';
import {showToast} from './toast';

/** An answer, or why there is none to use. */
type Told = Answer | string;

/**
 * Asks the server as an admin, after a verification when that is needed.
 *
 * @param body What to do. Without it the route is only read.
 */
export async function ask(
  adminId: number,
  route: string,
  body?: object,
): Promise<Told> {
  const token = await tokenFor(adminId, 'admin');
  if (!token) return 'your account was not verified';
  const answer = await askAdmin(route, token, body);
  const error = answer.body['error'];
  if (answer.status === 200) return answer;
  if (error === 'fresh_token_required') {
    noteStale(adminId);
    return 'your verification is older than a day. Try again to verify';
  }
  if (answer.status === 401) {
    dropToken(adminId, token);
    return 'your account has to be verified again';
  }
  if (error === 'not_admin') return 'your account is not an admin';
  return 'the server did not answer';
}

/** Changes of a user that are to be taken back. */
export interface Revert {
  userId: number;
  /** Unix seconds. */
  since: number;
}

/** How many posts a revert changes. */
export interface Reverted {
  posts: number;
  /** Posts left as they are: without the changes their groups are too many. */
  tooLarge: number;
}

/**
 * Takes the changes back, or only counts the posts it would change.
 *
 * @param progress Is told of the posts so far.
 * @returns The posts, or why it stopped.
 */
export async function revertUser(
  adminId: number,
  {userId, since}: Revert,
  isDryRun: boolean,
  progress: (posts: number) => void,
): Promise<Reverted | string> {
  const done: Reverted = {posts: 0, tooLarge: 0};
  let cursor: unknown = 0;
  do {
    const answer = await ask(adminId, 'reverts', {
      user_id: userId,
      since,
      cursor,
      dry_run: isDryRun,
    });
    if (typeof answer === 'string') return answer;
    const {posts, too_large: tooLarge, cursor: next} = answer.body;
    // Anything but a later post or null would never end the loop.
    const isLater = Number.isSafeInteger(next) && Number(next) > Number(cursor);
    if (!Array.isArray(posts) || !(next === null || isLater)) {
      return 'the answer of the server could not be read';
    }
    done.posts += posts.length;
    if (Array.isArray(tooLarge)) done.tooLarge += tooLarge.length;
    cursor = next;
    progress(done.posts);
  } while (cursor !== null);
  return done;
}

/**
 * Asks the admin, and stops or allows the changes of everyone.
 *
 * @param onDone Is called once it is done.
 */
export function openFreezeDialog(
  adminId: number,
  on: boolean,
  onDone?: () => void,
): void {
  const {dialog, setStatus, actions} = makeDialog(
    on ? 'Stop all changes?' : 'Allow changes again?',
    [
      on
        ? 'Nobody but an admin can change or share groups until you allow it again. ' +
          'Everyone still sees them, and changes wait in the browsers they were made in.'
        : 'Everyone can change and share groups again.',
    ],
  );
  const cancel = makeButton('Cancel', 'outline');
  const go = makeButton(on ? 'Stop all changes' : 'Allow changes', 'primary');
  actions.append(cancel, go);
  cancel.addEventListener('click', () => dialog.close());
  go.addEventListener('click', async e => {
    // Not a click another script makes: it counts for everyone.
    if (!e.isTrusted) return;
    go.disabled = true;
    const answer = await ask(adminId, 'freeze', {on});
    go.disabled = false;
    if (typeof answer === 'string') {
      setStatus(`Not done: ${answer}.`, true);
      return;
    }
    dialog.close();
    showToast(
      on ? 'All changes are stopped.' : 'Changes are allowed again.',
      'success',
    );
    onDone?.();
  });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/** Puts the commands for everyone's changes into the manager's menu. */
export function addAdminCommands(viewerId: number | null): void {
  if (viewerId === null || !isAdmin(viewerId)) return;
  GM_registerMenuCommand('Admin: stop all changes…', () =>
    openFreezeDialog(viewerId, true),
  );
  GM_registerMenuCommand('Admin: allow changes…', () =>
    openFreezeDialog(viewerId, false),
  );
}
