// Sync's part of Help & Settings → Settings (feature E, E.6): turning it
// on, and, once on, whose GitHub it syncs through, when it last did, and
// connecting again when the token expires or was refused. E.7 adds
// syncing now, turning it off and the last error.
import type {User} from '../../model/user';
import {overlays} from '../../registry';
import {readSyncState} from '../../storage/settings';
import {makeElement} from '../../ui/dom';
import {readConnection, syncTokenFor} from './connection';
import {tokenExpiryText} from './messages';
import {openSyncDialog} from './onboarding';

/**
 * @param user
 * @return The section, filled in once the sync state has been read.
 */
export function makeSyncSection(user: User): HTMLElement {
  const section = makeElement('div', {
    className: 'pfp-setting pfp-setting-choice pfp-sync-setting',
  });
  const open = (reconnect: boolean) =>
    makeElement('button', {
      type: 'button',
      text: reconnect ? 'Connect again…' : 'Turn on…',
      onclick: () => {
        // One window at a time: Help & Settings gives way.
        overlays.dialogClose?.();
        openSyncDialog(user, {reconnect});
      },
    });
  const draw = async () => {
    const on = Boolean(syncTokenFor(user.id));
    const notes: HTMLElement[] = [];
    const note = (text: string, className = 'pfp-setting-note') =>
      notes.push(makeElement('span', {className, text}));
    let button: HTMLElement | null = open(false);
    if (on) {
      const login = readConnection()?.login;
      const state = await readSyncState(user.id);
      note(
        `Through ${login ? `GitHub's ${login}` : 'your GitHub account'}. ` +
          (state.syncedAt
            ? `Last synced ${new Date(state.syncedAt).toLocaleString()}.`
            : 'Not synced yet.'),
      );
      const expiry = tokenExpiryText(user.id);
      if (expiry) note(expiry, 'pfp-setting-note pfp-sync-warning');
      if (state.error === 'auth' && !expiry) {
        note(
          'GitHub refused the token: connect again.',
          'pfp-setting-note pfp-sync-warning',
        );
      }
      button = expiry || state.error === 'auth' ? open(true) : null;
    } else {
      note(
        'Keeps this list the same on your devices, through two secret ' +
          'Gists in your own GitHub account. While it is off, nothing ' +
          'leaves this browser.',
      );
    }
    section.replaceChildren(
      makeElement('span', {className: 'pfp-setting-text'}, [
        makeElement('span', {
          className: 'pfp-setting-name',
          text: on ? 'Sync through GitHub: on' : 'Sync through GitHub',
        }),
        ...notes,
      ]),
      ...(button ? [button] : []),
    );
  };
  void draw();
  return section;
}
