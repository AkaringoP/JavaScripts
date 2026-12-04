// Sync's part of Help & Settings → Settings (feature E, E.6–E.7). Off:
// what it does, and Turn on. On: whose GitHub it syncs through, the last
// sync and the last error, Sync now, Turn off, and what the error asks
// for: connecting again (a token refused or about to expire), starting
// afresh (the key Gist deleted) or the stale device's choice.
import {GITHUB_APPS_PAGE, LOG_PREFIX} from '../../config';
import {isUserEvent} from '../../debug';
import type {ActiveRecord} from '../../model/record';
import type {User} from '../../model/user';
import {overlays} from '../../registry';
import {readSyncState} from '../../storage/settings';
import {describeError, makeElement} from '../../ui/dom';
import {askToConfirm} from '../../ui/confirm';
import {openModal} from '../../ui/modal';
import {countOf} from '../../ui/text';
import {showToast} from '../../ui/toast';
import {startAfreshFor, turnOffSync} from './actions';
import {isSyncAllowed, readConnection, syncTokenFor} from './connection';
import {GitHubError} from './github';
import {syncErrorText, tokenExpiryText} from './messages';
import {openSyncDialog} from './onboarding';
import {syncAccount, type StaleChoice, type SyncOutcome} from './run';

/** Errors a new token answers. */
const NEEDS_TOKEN = new Set(['auth', 'permission']);

/**
 * @param outcome
 * @return What a sync the user asked for did, for a toast; null when it
 *     failed (the row says why).
 */
export function outcomeText(outcome: SyncOutcome): string | null {
  switch (outcome.state) {
    case 'off':
      return 'Sync is off.';
    case 'skipped':
      // Not due: only GitHub's own wait holds up a sync asked for.
      return outcome.why === 'busy'
        ? 'Another tab is syncing this list: try again in a moment.'
        : syncErrorText('rate', {retryAt: outcome.retryAt});
    case 'failed':
      return null;
    default: {
      const {added = 0, updated = 0, removed = 0} = outcome.counts;
      const here = [
        added && `${added} added`,
        updated && `${updated} updated`,
        removed && `${removed} removed`,
      ].filter(Boolean);
      return here.length
        ? `Synced: ${here.join(', ')} here.`
        : 'Synced: nothing changed here.';
    }
  }
}

/**
 * A handler for what deletes something (the Gists, pages the synced list
 * lacks): it runs for the person's own click or key only, never for an
 * event a script on the page made up (final review R17).
 */
/**
 * Asks before "Follow the synced list" removes pages here (final review
 * R45), naming how many and the first few.
 * @param pages
 * @return Whether to remove them.
 */
async function confirmDrop(pages: readonly ActiveRecord[]): Promise<boolean> {
  const named = pages.slice(0, 3).map(page => `"${page.title}"`);
  const more = pages.length - named.length;
  const answer = await askToConfirm({
    text: `Remove ${countOf(pages.length, 'saved page')} that the synced list lacks?`,
    detail:
      `${named.join(', ')}${more ? ` and ${more.toLocaleString('en')} more` : ''}. ` +
      "They haven't changed here since this device last synced. Merge " +
      'all keeps them instead.',
    confirm: 'Remove them',
    danger: true,
  });
  return answer.confirmed;
}

const byUser =
  (handler: () => unknown) =>
  (event: Event): void => {
    if (isUserEvent(event)) void handler();
  };

/**
 * @param user
 * @param options `back` reopens Help & Settings: the windows the row
 *     opens go back to it on Cancel. `focus` puts the focus on the row's
 *     first button once it is drawn (coming back that way).
 * @return The section, filled in once the sync state has been read.
 */
export function makeSyncSection(
  user: User,
  {back, focus = false}: {back?: () => void; focus?: boolean} = {},
): HTMLElement {
  const section = makeElement('div', {
    className: 'pfp-setting pfp-sync-setting',
  });
  let busy = false;
  const button = (
    text: string,
    onclick: (event: Event) => void,
    className = '',
  ): HTMLButtonElement =>
    makeElement('button', {type: 'button', text, className, onclick});
  /** Help & Settings gives way to another window: one at a time. */
  const handOver = (open: () => void) => () => {
    overlays.dialogClose?.();
    open();
  };
  /**
   * Runs a sync the user asked for, then says what it did.
   * @param work
   * @param declined Whether the user said no to it on the way: then
   *     nothing failed, and nothing is said (pre-release check P12).
   */
  const run =
    (work: () => Promise<SyncOutcome>, declined = () => false) =>
    async () => {
      if (busy) return;
      busy = true;
      for (const each of section.querySelectorAll('button')) {
        each.disabled = true;
      }
      void draw();
      try {
        const outcome = await work();
        if (declined()) return;
        const said = outcomeText(outcome);
        if (said) showToast(said);
        else showToast('Sync failed: see Settings.', {error: true});
      } catch (err) {
        console.warn(LOG_PREFIX, err);
        showToast(
          err instanceof GitHubError
            ? syncErrorText(err.failure, err.extra)
            : describeError(err),
          {error: true},
        );
      } finally {
        busy = false;
        void draw();
      }
    };
  const syncNow = (stale?: StaleChoice) => {
    // A no to Follow's question stops the sync before anything is merged.
    let declined = false;
    const ask = async (pages: readonly ActiveRecord[]) => {
      declined = !(await confirmDrop(pages));
      return !declined;
    };
    return run(
      () => {
        declined = false;
        return syncAccount(
          user,
          'now',
          stale === 'drop' ? {stale, confirmDrop: ask} : stale ? {stale} : {},
        );
      },
      () => declined,
    );
  };

  async function draw(): Promise<void> {
    const on = Boolean(syncTokenFor(user.id));
    const notes: HTMLElement[] = [];
    const note = (text: string, className = 'pfp-setting-note') =>
      notes.push(makeElement('span', {className, text}));
    const warn = (text: string) =>
      note(text, 'pfp-setting-note pfp-sync-warning');
    const buttons: HTMLButtonElement[] = [];
    if (!isSyncAllowed()) {
      note('Sync runs on https pages only: open this page over https.');
    } else if (!on) {
      note(
        'Keeps this list the same on your devices, through two secret ' +
          'Gists in your own GitHub account. While it is off, nothing ' +
          'leaves this browser.',
      );
      buttons.push(
        button(
          'Turn on…',
          handOver(() => openSyncDialog(user, {back})),
        ),
      );
    } else {
      const login = readConnection()?.login;
      const state = await readSyncState(user.id);
      note(
        `Through ${login ? `GitHub's ${login}` : 'your GitHub account'}. ` +
          (busy
            ? 'Syncing…'
            : state.syncedAt
              ? `Last synced ${new Date(state.syncedAt).toLocaleString()}.`
              : 'Not synced yet.'),
      );
      const expiry = tokenExpiryText(user.id);
      if (expiry) warn(expiry);
      if (state.error && !(expiry && NEEDS_TOKEN.has(state.error))) {
        warn(syncErrorText(state.error, {retryAt: state.retryAt}));
      }
      if (expiry || NEEDS_TOKEN.has(state.error)) {
        buttons.push(
          button(
            'Connect again…',
            handOver(() => openSyncDialog(user, {reconnect: true, back})),
            'button-primary',
          ),
        );
      }
      if (state.error === 'keyGone') {
        note(
          'Start afresh makes a new key and encrypted list from the ' +
            "list here (or joins the ones another device made); it can't " +
            'open the old list, which goes. Your other devices then ' +
            'start afresh the same way.',
        );
        buttons.push(
          button(
            'Start afresh',
            byUser(run(() => startAfreshFor(user))),
            'button-primary',
          ),
        );
      } else if (state.error === 'stale') {
        note(
          'Pages removed on your other devices over a year ago may be ' +
            'missing from the synced list. Merge all: such pages come ' +
            'back, here and on your devices. Follow the synced list: ' +
            "pages here that it lacks, and that haven't changed here " +
            'since this device last synced, are removed.',
        );
        buttons.push(
          button('Merge all', syncNow('merge'), 'button-primary'),
          // It removes pages: not the look of Merge all (final review
          // R45), and it asks with how many first (confirmDrop).
          button(
            'Follow the synced list',
            byUser(syncNow('drop')),
            'button-outline-danger',
          ),
        );
      } else {
        buttons.push(button('Sync now', syncNow()));
      }
      buttons.push(
        button(
          'Turn off…',
          handOver(() => openTurnOffDialog(user, {back})),
        ),
      );
    }
    for (const each of buttons) each.disabled = busy;
    section.replaceChildren(
      makeElement('span', {className: 'pfp-setting-text'}, [
        makeElement('span', {
          className: 'pfp-setting-name',
          text: on ? 'Sync through GitHub: on' : 'Sync through GitHub',
        }),
        ...notes,
      ]),
      makeElement('span', {className: 'pfp-sync-buttons'}, buttons),
    );
    if (focus) {
      focus = false;
      // After the modal's own first focus, and once the row is in it.
      window.setTimeout(() => buttons[0]?.focus());
    }
  }
  void draw();
  return section;
}

/**
 * Asks before turning sync off for the account, and whether the Gists
 * go too.
 * @param user
 * @param back Runs when the user cancels (back to Help & Settings).
 */
export function openTurnOffDialog(
  user: User,
  {back}: {back?: () => void} = {},
): void {
  const connection = readConnection();
  if (!connection || !syncTokenFor(user.id)) return;
  const others = connection.accounts.filter(id => id !== user.id).length;
  const box = makeElement('input', {
    type: 'checkbox',
    name: 'deleteGists',
    onchange: () => {
      turnOff.textContent = box.checked ? 'Turn off and delete' : 'Turn off';
      turnOff.className = box.checked ? 'button-danger' : 'button-primary';
    },
  });
  const error = makeElement('p', {
    className: 'pfp-field-error',
    role: 'alert',
    hidden: true,
  });
  const turnOff = makeElement('button', {
    type: 'button',
    className: 'button-primary',
    text: 'Turn off',
    onclick: byUser(async () => {
      turnOff.disabled = true;
      box.disabled = true;
      error.hidden = true;
      const deleteGists = box.checked;
      try {
        await turnOffSync(user, {deleteGists});
      } catch (err) {
        console.warn(LOG_PREFIX, err);
        error.textContent = `${
          err instanceof GitHubError
            ? syncErrorText(err.failure, err.extra)
            : describeError(err)
        } Sync is still on.`;
        error.hidden = false;
        turnOff.disabled = false;
        box.disabled = false;
        return;
      }
      close?.();
      showToast(
        deleteGists
          ? 'Sync is off, and the Gists were deleted.'
          : 'Sync is off.',
      );
    }),
  });
  const para = (text: string, className = '') =>
    makeElement('p', {className, text});
  const close = openModal({
    heading: 'Turn off sync',
    body: [
      makeElement('div', {className: 'pfp-sync'}, [
        para(
          `Sync stops for ${user.name || 'this account'} on this browser. ` +
            'The list here stays as it is.' +
            (others
              ? ` ${countOf(others, 'other Danbooru account')} on this ` +
                `browser ${others === 1 ? 'keeps' : 'keep'} syncing.`
              : ''),
        ),
        makeElement('label', {className: 'pfp-check pfp-sync-choice'}, [
          box,
          makeElement('span', {className: 'pfp-setting-text'}, [
            makeElement('span', {text: 'Also delete the two Gists'}),
            makeElement('span', {
              className: 'pfp-field-note',
              text:
                'Every device and account stops syncing, and the synced ' +
                'list is gone from GitHub. The lists on your devices stay.',
            }),
          ]),
        ]),
        error,
        makeElement('p', {className: 'pfp-sync-note'}, [
          'PFP Sync can still reach your Gists until you revoke it in ',
          makeElement('a', {
            href: GITHUB_APPS_PAGE,
            target: '_blank',
            rel: 'noopener noreferrer',
            text: "GitHub's Applications settings",
          }),
          ' (or delete the token you made).',
        ]),
      ]),
    ],
    buttons: [turnOff],
    onCancel: back,
    // Not the box: a Space there would ask for the Gists' deletion
    // (final review R49).
    focus: turnOff,
  });
}
