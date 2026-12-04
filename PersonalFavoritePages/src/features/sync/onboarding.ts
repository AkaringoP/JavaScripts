// The window that turns sync on (feature E, E.6), three steps: what it
// does, connecting GitHub (its device code, or a pasted token), then the
// first sync's result. It can be closed at any step, and then leaves
// nothing behind (connectAccount). The aim: no choices to puzzle over on
// GitHub's pages, and the next thing to do right there when a step fails.
import {
  GITHUB_CLASSIC_TOKEN_PAGE,
  GITHUB_TOKEN_PAGE,
  LOG_PREFIX,
} from '../../config';
import type {User} from '../../model/user';
import {makeElement} from '../../ui/dom';
import {openModal} from '../../ui/modal';
import {countOf} from '../../ui/text';
import {showToast} from '../../ui/toast';
import {connectAccount, type ConnectResult} from './connect';
import {
  isSyncAllowed,
  isTokenShaped,
  readConnection,
  syncTokenFor,
} from './connection';
import {DeviceFlowError, requestDeviceCode, waitForToken} from './device-flow';
import {GitHubError} from './github';
import {syncErrorText} from './messages';

const HEADING = 'Sync through GitHub';
/**
 * Marks Open GitHub, the step first-timers stall on: it glows until
 * pressed (styles.css). The first screen's button does not (user,
 * 2026-12-04).
 */
const NEXT = 'pfp-sync-next';

/** A link that opens on GitHub in a new tab. */
const gitHubLink = (href: string, text: string, className = '') =>
  makeElement('a', {
    href,
    target: '_blank',
    rel: 'noopener noreferrer',
    className,
    text,
  });

/** A button that looks like a link, for the way not taken. */
const linkButton = (text: string, onclick: () => void) =>
  makeElement('button', {
    type: 'button',
    className: 'pfp-link-button',
    text,
    onclick,
  });

/**
 * Opens the window that turns sync on for the account.
 * @param user
 * @param options `reconnect`: sync is on and its token expires or was
 *     refused, so a new token, through the same steps. `back` runs when
 *     the user cancels before the end (back to Help & Settings); Close at
 *     the end closes the window only.
 * @return Nothing; does nothing when sync is on already (unless
 *     `reconnect`), another window is open, or the page is not an https
 *     one.
 */
export function openSyncDialog(
  user: User,
  {reconnect = false, back}: {reconnect?: boolean; back?: () => void} = {},
): void {
  if (!isSyncAllowed()) return;
  if (Boolean(syncTokenFor(user.id)) !== reconnect) return;
  // The browser's connection, when another account has sync on: this
  // account joins it with one press.
  let connected = reconnect ? null : readConnection();
  // Why that connection's token was refused, once it was: a new one is
  // asked for, as on a first time.
  let refused = '';
  // Each step is read out as it shows (final review R51).
  const view = makeElement('div', {
    className: 'pfp-sync',
    'aria-live': 'polite',
  });
  const actions = makeElement('span', {className: 'pfp-sync-actions'});
  let closed = false;
  let done = false;
  // Each step bumps it; an answer for an earlier step is dropped.
  let step = 0;
  const close = openModal({
    heading: HEADING,
    body: [view],
    buttons: [actions],
    onClose: () => {
      closed = true;
      step++;
    },
    onCancel: () => {
      if (!done) back?.();
    },
  });
  if (!close) return;
  const closeButton = view
    .closest('form')
    ?.querySelector<HTMLButtonElement>(
      '.pfp-dialog-buttons > button:last-child',
    );

  const show = (content: Node[], buttons: Node[] = []) => {
    step++;
    view.replaceChildren(...content);
    actions.replaceChildren(...buttons);
    const first = actions.querySelector('button, a') as HTMLElement | null;
    (view.querySelector('input') ?? first)?.focus();
    return step;
  };
  const para = (text: string, className = '') =>
    makeElement('p', {className, text});

  function explain(): void {
    if (connected) {
      show(
        [
          para(
            `This browser syncs through GitHub${
              connected.login ? ` (${connected.login})` : ''
            } for another Danbooru account. Turn it on for ` +
              `${user.name || 'this account'} too?`,
          ),
          para(
            "This account's list gets a file of its own in the same " +
              'encrypted Gist.',
            'pfp-sync-note',
          ),
        ],
        [
          makeElement('button', {
            type: 'button',
            className: 'button-primary',
            text: 'Turn on',
            onclick: () => void finish(null),
          }),
        ],
      );
      return;
    }
    const intro = reconnect
      ? [
          para(
            'Connect GitHub again to keep syncing: the token sync uses ' +
              'has expired, is about to, or was revoked. Your Gists and ' +
              'your list stay as they are.',
          ),
        ]
      : refused
        ? [
            para(refused),
            para(
              'That is the token this browser syncs with. Connect ' +
                'GitHub again to turn sync on for ' +
                `${user.name || 'this account'}; the same GitHub account ` +
                "keeps this browser's other Danbooru accounts syncing.",
              'pfp-sync-note',
            ),
          ]
        : [
            para(
              'Keeps this list the same on your devices, through your own ' +
                'GitHub account (a free one will do).',
            ),
            points(),
          ];
    show(
      [...intro, linkButton('Use a token instead', () => pasteToken())],
      [
        makeElement('button', {
          type: 'button',
          className: 'button-primary',
          text: 'Connect with GitHub',
          onclick: () => void deviceCode(),
        }),
      ],
    );
  }

  function points(): HTMLElement {
    return makeElement('ul', {className: 'pfp-sync-points'}, [
      // What a Gist is, for someone who has never met one (final review
      // R52).
      makeElement('li', {
        text:
          'Two secret Gists are made in your GitHub account: your ' +
          'list, encrypted, and the key that opens it. A Gist is a ' +
          'small file GitHub keeps for you.',
      }),
      makeElement('li', {
        text:
          'Only you can change or delete them. A secret Gist opens ' +
          'for anyone who has its link: never share those links.',
      }),
      makeElement('li', {
        text:
          'Your list leaves this browser only for those Gists, and ' +
          'only while sync is on.',
      }),
      makeElement('li', {
        text:
          'Each device connects once, the same way; it finds the ' +
          'list your other devices synced.',
      }),
    ]);
  }

  /** Step 2: GitHub's device code. */
  async function deviceCode(): Promise<void> {
    const mine = show([para('Asking GitHub for a code…')]);
    let grant;
    try {
      grant = await requestDeviceCode();
    } catch (err) {
      if (mine === step) failure(err, deviceCode);
      return;
    }
    if (mine !== step) return;
    const code = grant.userCode;
    const copy = (copied: () => void, failed: () => void) =>
      navigator.clipboard.writeText(code).then(copied, failed);
    const openGitHub = gitHubLink(
      grant.page,
      'Open GitHub',
      `button-primary pfp-button-link ${NEXT}`,
    );
    // The code goes along on the clipboard; it stays shown here too, for
    // typing (pasting on a phone may fill GitHub's first box only).
    openGitHub.addEventListener('click', () => {
      openGitHub.classList.remove(NEXT);
      void copy(
        () => showToast('Code copied'),
        () => {},
      );
    });
    const shown = show(
      [
        para('Enter this code on GitHub, then approve "PFP Sync":'),
        makeElement('p', {className: 'pfp-sync-code', text: code}),
        para(
          'GitHub asks for access to your Gists only, and notes that ' +
            'PFP Sync is not its own app: it is this script. This window ' +
            'waits for you (the code works for 15 minutes).',
          'pfp-sync-note',
        ),
        linkButton('Use a token instead', () => pasteToken()),
      ],
      [
        openGitHub,
        makeElement('button', {
          type: 'button',
          text: 'Copy code',
          onclick: () =>
            void copy(
              () => showToast('Code copied'),
              () => showToast('Could not copy: type the code', {error: true}),
            ),
        }),
      ],
    );
    let token: string;
    try {
      token = await waitForToken(grant, () => closed || shown !== step);
    } catch (err) {
      if (shown !== step) return;
      if (err instanceof DeviceFlowError) {
        show(
          [
            para(
              err.end === 'denied'
                ? 'You declined on GitHub. Nothing was connected.'
                : 'The code expired before it was approved.',
            ),
          ],
          [
            makeElement('button', {
              type: 'button',
              className: 'button-primary',
              text: err.end === 'denied' ? 'Try again' : 'Get a new code',
              onclick: () => void deviceCode(),
            }),
          ],
        );
      } else {
        failure(err, deviceCode);
      }
      return;
    }
    if (shown === step) await finish(token);
  }

  /** Step 2, the other way: a token made on GitHub's page. */
  function pasteToken(message = ''): void {
    // A password field, so the token is not shown; `new-password` keeps
    // a password manager from filling in the one it has for this site
    // (final review R16).
    const input = makeElement('input', {
      type: 'password',
      name: 'token',
      autocomplete: 'new-password',
      autocapitalize: 'off',
      spellcheck: 'false',
      'aria-label': 'Token',
      placeholder: 'github_pat_… or ghp_…',
    });
    const error = makeElement('p', {
      className: 'pfp-field-error',
      role: 'alert',
      text: message,
      hidden: !message,
    });
    const submit = () => {
      const token = input.value.trim();
      if (!isTokenShaped(token)) {
        error.textContent =
          'This is not a GitHub token: one starts with github_pat_ or ghp_.';
        error.hidden = false;
        input.focus();
        return;
      }
      void finish(token);
    };
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        submit();
      }
    });
    show(
      [
        para(
          "Make a token on GitHub's page (the name and the Gists " +
            'permission are filled in: pick an expiry, then Generate ' +
            'token), copy it, and paste it here.',
        ),
        makeElement('p', {className: 'pfp-sync-links'}, [
          gitHubLink(GITHUB_TOKEN_PAGE, "Open GitHub's token page"),
          ' (or a ',
          gitHubLink(GITHUB_CLASSIC_TOKEN_PAGE, 'classic token'),
          ')',
        ]),
        makeElement('label', {className: 'pfp-field'}, [
          makeElement('span', {text: 'Token'}),
          input,
        ]),
        error,
        para(
          'The token stays in your userscript manager on this device.',
          'pfp-sync-note',
        ),
        linkButton('Connect with GitHub instead', () => void deviceCode()),
      ],
      [
        makeElement('button', {
          type: 'button',
          className: 'button-primary',
          text: 'Connect',
          onclick: submit,
        }),
      ],
    );
  }

  /** Step 3: the Gists, the connection and the first sync. */
  async function finish(token: string | null): Promise<void> {
    const mine = show([
      para('Connecting…'),
      para(
        'Finding or making your Gists, then syncing this list. This ' +
          'takes a few seconds.',
        'pfp-sync-note',
      ),
    ]);
    const result = await connectAccount(user, token, () => closed).catch(
      (err): ConnectResult => {
        console.warn(LOG_PREFIX, err);
        return {ok: false, error: 'error'};
      },
    );
    if (mine !== step) return;
    if (!result.ok) {
      const needsToken =
        result.error === 'auth' || result.error === 'permission';
      // A token just given that GitHub turns away was most likely
      // pasted short, not revoked (final review R51).
      const said =
        token !== null && result.error === 'auth'
          ? 'GitHub did not accept this token. If you pasted it, check ' +
            'that it was copied whole and has not expired.'
          : syncErrorText(result.error, result);
      if (token === null && needsToken) {
        // The browser's token no longer works, so this account cannot
        // join through it (final review R9: Try again led back to the
        // same press): the steps of a first connection, with a new one.
        connected = null;
        refused = syncErrorText(result.error, result);
        explain();
        return;
      }
      const again = () =>
        token === null
          ? explain()
          : needsToken
            ? pasteToken(said)
            : void finish(token);
      show(
        [para(said)],
        [
          makeElement('button', {
            type: 'button',
            className: 'button-primary',
            text: 'Try again',
            onclick: again,
          }),
        ],
      );
      return;
    }
    const added = result.counts.added ?? 0;
    show([
      reconnect
        ? para('Connected again: sync goes on as before.')
        : para(
            result.made || !added
              ? `Sync is on: ${countOf(result.saved, 'saved page')} synced.`
              : `Sync is on: your synced list was found, and ${countOf(
                  added,
                  'saved page',
                )} added here (${countOf(result.saved, 'saved page')} in all).`,
          ),
      ...(reconnect
        ? []
        : [
            para(
              'On your other devices, open Help & Settings → Settings ' +
                'and connect with GitHub the same way.',
              'pfp-sync-note',
            ),
          ]),
    ]);
    done = true;
    if (closeButton) closeButton.textContent = 'Close';
    closeButton?.focus();
  }

  /** A failed request: what happened, and a button to try `retry` again. */
  function failure(err: unknown, retry: () => void): void {
    if (!(err instanceof GitHubError)) console.warn(LOG_PREFIX, err);
    show(
      [
        para(
          err instanceof GitHubError
            ? syncErrorText(err.failure, err.extra)
            : syncErrorText('error'),
        ),
      ],
      [
        makeElement('button', {
          type: 'button',
          className: 'button-primary',
          text: 'Try again',
          onclick: retry,
        }),
      ],
    );
  }

  explain();
}
