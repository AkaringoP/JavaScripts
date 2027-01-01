/**
 * @fileoverview The window that shares the groups from before there was a
 * server: what would go, the run, and how it ended.
 */
import {LIMITS} from './core/rules';
import type {OldToShare} from './core/uploads';
import {makeButton, makeDialog} from './dialog';
import {findOldToShare, shareOld} from './old-groups';
import type {UploadResult} from './old-groups';
import {storedToken} from './sign-in';
import {askToSignIn} from './sign-in-dialog';
import {showToast} from './toast';
import {reportStoreError} from './utils';

const postsOf = (n: number) =>
  `${n.toLocaleString('en-US')} ${n === 1 ? 'post' : 'posts'}`;

function textsBefore(found: OldToShare): string[] {
  const {posts, imported, isPrivate, broken} = found;
  const texts = [
    `This browser has groups of ${postsOf(posts.length)} from before groups were shared. ` +
      'Everyone who uses Grouping Tags will see them and can change them. ' +
      'They are kept in a public history with your Danbooru user id.',
    'Where a post has other groups by now, those stay, and yours are only in its history. ' +
      'Nothing is deleted from this browser.',
  ];
  const leftOut = [
    imported && `${postsOf(imported)} with groups another user made`,
    isPrivate && `${postsOf(isPrivate)} you chose to keep in this browser`,
    broken && `${postsOf(broken)} with groups the server does not take`,
  ].filter(Boolean);
  if (leftOut.length > 0) texts.push(`Left out: ${leftOut.join(', ')}.`);
  if (posts.length > LIMITS.uploadsPerDay) {
    texts.push(
      `The server takes ${postsOf(LIMITS.uploadsPerDay)} a day. The rest can go tomorrow.`,
    );
  }
  return texts;
}

function textsAfter({counts}: UploadResult): string[] {
  const {applied, kept, invalid} = counts;
  const there = counts.same + counts.done;
  return [
    applied && `${postsOf(applied)}: everyone sees your groups now.`,
    there && `${postsOf(there)}: the groups were there already.`,
    kept &&
      `${postsOf(kept)}: other groups were there and stay. Yours are in the history.`,
    invalid && `${postsOf(invalid)}: the server did not take the groups.`,
  ].filter((text): text is string => Boolean(text));
}

/** Opens the window. Ends when it is closed and nothing runs any more. */
function openDialog(
  found: OldToShare,
  user: {id: number; token: string},
): Promise<void> {
  const {posts} = found;
  const {dialog, title, setTexts, setStatus, actions} = makeDialog(
    'Share your old groups?',
    textsBefore(found),
  );
  const close = makeButton('Cancel', 'outline');
  const share = makeButton(`Share ${postsOf(posts.length)}`, 'primary');
  actions.append(close, share);

  const stop = new AbortController();
  let running: Promise<void> | null = null;

  const run = async () => {
    const bar = document.createElement('progress');
    bar.max = posts.length;
    bar.value = 0;
    bar.setAttribute('aria-label', 'Posts shared');
    actions.before(bar);
    share.remove();
    close.textContent = 'Stop';
    const progress = (sent: number) => {
      bar.value = sent;
      setStatus(`${sent} of ${postsOf(posts.length)}`);
    };
    progress(0);
    let result: UploadResult;
    try {
      result = await shareOld(posts, user, progress, stop.signal);
    } catch (error) {
      reportStoreError('save', error);
      dialog.close();
      return;
    }
    const {counts, stopped} = result;
    const through = Object.values(counts).reduce((sum, n) => sum + n, 0);
    const left = `Stopped: ${stopped}. ${postsOf(posts.length - through)} left to share.`;
    if (!dialog.open) {
      // The browser closed it at a second Esc.
      if (stopped) showToast(left, 'warn');
      else showToast('Your old groups are shared.', 'success');
      return;
    }
    bar.remove();
    title.textContent = stopped
      ? 'Not all old groups are shared yet'
      : 'Your old groups are shared';
    setTexts(textsAfter(result));
    setStatus(stopped ? left : '', stopped !== null);
    close.disabled = false;
    close.textContent = 'Close';
    close.focus();
  };

  const halt = () => {
    stop.abort();
    close.disabled = true;
    setStatus('Stopping…');
  };
  // Not a click another script makes: it publishes in the user's name.
  share.addEventListener('click', e => {
    if (!e.isTrusted || running) return;
    running = run().finally(() => {
      running = null;
    });
  });
  close.addEventListener('click', () => (running ? halt() : dialog.close()));
  dialog.addEventListener('cancel', e => {
    if (!running) return;
    e.preventDefault();
    halt();
  });

  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      stop.abort();
      dialog.remove();
      void (running ?? Promise.resolve()).then(() => resolve());
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

let isOpen = false;

/** Asks the user, and shares what there is. */
export async function shareOldGroups(userId: number): Promise<void> {
  if (isOpen) return;
  isOpen = true;
  try {
    if (!storedToken(userId)) await askToSignIn(userId);
    const token = storedToken(userId);
    if (!token) return;
    // Another tab may have shared them since this page was opened.
    const found = await findOldToShare();
    if (found.posts.length === 0) {
      showToast('There are no old groups left to share.', 'success');
      return;
    }
    await openDialog(found, {id: userId, token});
  } catch (error) {
    reportStoreError('read', error);
  } finally {
    isOpen = false;
  }
}
