/**
 * @fileoverview The window that asks a user to verify their account before
 * their first groups are shared.
 */
import {makeButton, makeDialog} from './dialog';
import {
  attemptWait,
  freshToken,
  runVerification,
  setKeepsPrivate,
  storedToken,
} from './sign-in';
import type {Failure, Verified} from './sign-in';
import {showToast} from './toast';

/** What the user chose, or the token of a verification that passed. */
export type SignInChoice = {token: string} | 'keep' | 'cancel';

/** What the verification is for. */
type Purpose = 'share' | 'restore' | 'admin';

/** What the window says first, and the toast once it passed. */
const WORDS: Record<
  Purpose,
  {title: string; text: string; done: string; verify: string}
> = {
  share: {
    title: 'Share your groups?',
    verify: 'Verify and share',
    text:
      'Groups are shared: everyone who uses Grouping Tags sees them and can change them. ' +
      'What you change is kept in a public history with your Danbooru user id.',
    done: 'Account verified. Groups you change are shared from now on.',
  },
  restore: {
    title: 'Verify your account',
    verify: 'Verify',
    text:
      'Everyone who uses Grouping Tags sees the groups you restore. ' +
      'The change is kept in a public history with your Danbooru user id.',
    done: 'Account verified. Groups you change are shared from now on.',
  },
  admin: {
    title: 'Verify your account',
    verify: 'Verify',
    text: 'The admin tools need a verification from the last 24 hours.',
    done: 'Account verified.',
  },
};

/** What the verification does to the account: always in sight. */
const DMAIL =
  'To verify your account, the script sends one DMail from you to yourself.';

/** The rest, for who wants to know: the window is to be read at a glance. */
const HOW = [
  'The DMail has a one-time code. The server checks it, and the script moves the DMail ' +
    'to your deleted ones. If you get emails for new DMails, Danbooru also emails you a copy.',
  'The server gets the code and nothing else: no password, no API key, no cookie. ' +
    'You stay verified in this browser for 90 days.',
];

/** What the two other buttons do, where there are three. */
const KEEP =
  '"Keep in this browser only" saves your groups for you alone, until you share them. ' +
  '"Cancel" goes back without saving.';

function paragraph(text: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.textContent = text;
  return p;
}

/** The closed part of the window that says how the verification works. */
function howItWorks(): HTMLDetailsElement {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'How the verification works';
  details.append(summary, ...HOW.map(paragraph));
  return details;
}

function formatWait(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

function tellFailure({error, isPassing}: Failure): void {
  if (isPassing) showToast(`Not verified yet. ${error}`, 'warn');
  else showToast(`Not verified. ${error}`, 'error');
}

function openDialog(userId: number, purpose: Purpose): Promise<SignInChoice> {
  const {dialog, body, setStatus, actions} = makeDialog(WORDS[purpose].title, [
    WORDS[purpose].text,
    DMAIL,
  ]);
  body.append(howItWorks());
  if (purpose === 'share') body.append(paragraph(KEEP));
  const verify = makeButton(WORDS[purpose].verify, 'primary');
  const keep = makeButton('Keep in this browser only', 'outline');
  const cancel = makeButton('Cancel', 'outline');
  // Else the window opens with the line that unfolds marked.
  cancel.autofocus = true;
  actions.append(cancel, ...(purpose === 'share' ? [keep] : []), verify);

  const checkWait = (before = '') => {
    const wait = attemptWait();
    if (wait === 0) return;
    verify.remove();
    setStatus(
      `${before} You have tried several times already. Try again in ${formatWait(wait)}.`.trim(),
      true,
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
    running = runVerification(userId, text => setStatus(text));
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
    setStatus(result.error, true);
    tellFailure(result);
    checkWait(result.error);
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
export function askToSignIn(
  userId: number,
  purpose: Purpose = 'share',
): Promise<SignInChoice> {
  asking ??= openDialog(userId, purpose)
    .then(choice => {
      if (choice !== 'cancel') setKeepsPrivate(userId, choice === 'keep');
      if (typeof choice === 'object') {
        // A submit goes on at once and leaves the page.
        showToast(WORDS[purpose].done, 'success', {isCarried: true});
      }
      return choice;
    })
    .finally(() => {
      asking = null;
    });
  return asking;
}

/** The user's token, after asking them when that is needed. */
export async function tokenFor(
  userId: number,
  purpose: Purpose,
): Promise<string | null> {
  const stored = purpose === 'admin' ? freshToken : storedToken;
  // An admin's verification is never the first of a browser: with a token
  // changes are shared, and only the other windows say so.
  if (purpose === 'admin' && !storedToken(userId)) return null;
  if (!stored(userId)) await askToSignIn(userId, purpose);
  return stored(userId);
}
