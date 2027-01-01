/**
 * @fileoverview The window that asks a user to verify their account before
 * their first groups are shared.
 */
import {attemptWait, runVerification} from './sign-in';
import type {Failure, Verified} from './sign-in';
import {showToast} from './toast';

/** What the user chose, or the token of a verification that passed. */
export type SignInChoice = {token: string} | 'keep' | 'cancel';

const PARAGRAPHS = [
  'Groups are shared: everyone who uses Grouping Tags sees them and can change them. ' +
    'What you change is kept in a public history with your Danbooru user id.',
  'To know which account you are, the script sends a DMail from your account to yourself ' +
    'with a one-time code, has the server check it, and moves it to your deleted DMails. ' +
    'If you get emails for new DMails, Danbooru also emails you a copy.',
  'For this the server gets the code and nothing else: no password, no API key, no cookie. ' +
    'You stay verified in this browser for 90 days.',
];

function formatWait(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

function button(text: string, className: string): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = className;
  el.textContent = text;
  return el;
}

function tellFailure({error, isPassing}: Failure): void {
  if (isPassing) showToast(`Not verified yet. ${error}`, 'warn');
  else showToast(`Not verified. ${error}`, 'error');
}

function openDialog(userId: number): Promise<SignInChoice> {
  const dialog = document.createElement('dialog');
  dialog.className = 'grouping-tags-dialog';
  const title = document.createElement('h2');
  title.id = 'grouping-tags-dialog-title';
  title.textContent = 'Share your groups?';
  dialog.setAttribute('aria-labelledby', title.id);
  const texts = PARAGRAPHS.map(text => {
    const p = document.createElement('p');
    p.textContent = text;
    return p;
  });
  const status = document.createElement('p');
  status.className = 'grouping-tags-dialog-status';
  status.setAttribute('role', 'status');

  const verify = button('Verify', 'button-primary button-sm');
  const keep = button(
    'Keep in this browser',
    'button-outline-primary button-sm',
  );
  const cancel = button('Cancel', 'button-outline-primary button-sm');
  const actions = document.createElement('div');
  actions.className = 'grouping-tags-dialog-actions';
  actions.append(cancel, keep, verify);
  dialog.append(title, ...texts, status, actions);

  const showError = (text: string) => {
    status.textContent = text;
    status.classList.add('gt-error');
  };
  const checkWait = () => {
    const wait = attemptWait();
    if (wait === 0) return;
    verify.remove();
    showError(
      `${status.textContent} You have tried several times already. Try again in ${formatWait(wait)}.`.trim(),
    );
  };
  checkWait();

  let choice: SignInChoice = 'cancel';
  let running: Promise<Verified> | null = null;
  const closeWith = (chosen: SignInChoice) => {
    choice = chosen;
    dialog.close();
  };
  // The user's own clicks only, not ones another script makes: each of the
  // two decides what is published in their name.
  keep.addEventListener('click', e => e.isTrusted && closeWith('keep'));
  cancel.addEventListener('click', () => closeWith('cancel'));
  verify.addEventListener('click', async e => {
    if (!e.isTrusted) return;
    for (const el of [verify, keep, cancel]) el.disabled = true;
    status.classList.remove('gt-error');
    running = runVerification(userId, text => {
      status.textContent = text;
    });
    const result = await running;
    running = null;
    // Closed by the browser meanwhile: the listener below has the result.
    if (!dialog.open) return;
    if ('token' in result) {
      closeWith(result);
      return;
    }
    for (const el of [verify, keep, cancel]) el.disabled = false;
    verify.textContent = 'Try again';
    showError(result.error);
    tellFailure(result);
    checkWait();
  });

  return new Promise(resolve => {
    dialog.addEventListener('cancel', e => {
      // Esc would drop the change while the DMail is on its way.
      if (running) e.preventDefault();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (!running) {
        resolve(choice);
        return;
      }
      // A second Esc cannot be stopped. The run still decides, and its error
      // has no window left to be shown in.
      void running.then(result => {
        if ('token' in result) {
          resolve(result);
          return;
        }
        tellFailure(result);
        resolve('cancel');
      });
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

let asking: Promise<SignInChoice> | null = null;

/** Asks the user, in one window however many places want to know. */
export function askToSignIn(userId: number): Promise<SignInChoice> {
  asking ??= openDialog(userId)
    .then(choice => {
      if (typeof choice === 'object') {
        // A submit goes on at once and leaves the page.
        showToast(
          'Account verified. Groups you change are shared from now on.',
          'success',
          {isCarried: true},
        );
      }
      return choice;
    })
    .finally(() => {
      asking = null;
    });
  return asking;
}
