// Profile row (PLAN D6) (phase 2, T2.4 #11).
import {LIST_PATH, LOG_PREFIX} from '../config';
import type {User} from '../model/user';
import {stateRefreshers} from '../registry';
import {countPages} from '../storage/pages';
import {makeElement} from '../ui/dom';

/**
 * /profile renders the same page as /users/<own id> without redirecting
 * (Resolved 8).
 * @param user
 */
function isOwnProfile(user: User): boolean {
  if (location.pathname === '/profile') return true;
  const match = /^\/users\/(\d+)$/.exec(location.pathname);
  return match !== null && Number(match[1]) === user.id;
}

/**
 * Adds "Favorite Pages: N" under Favorite Groups in the statistics table.
 * @param user
 */
export async function initProfileRow(user: User): Promise<void> {
  if (!isOwnProfile(user)) return;
  const table = document.querySelector<HTMLTableElement>(
    'table.user-statistics',
  );
  if (!table) {
    console.warn(LOG_PREFIX, 'profile statistics table not found');
    return;
  }
  let row = table.querySelector('tr.pfp-profile-row');
  if (!row) {
    const labelled = (label: string) =>
      [...table.querySelectorAll('tr')].find(
        tr => tr.querySelector('th')?.textContent!.trim() === label,
      );
    const anchor = labelled('Favorite Groups') || labelled('Favorites');
    row = makeElement('tr', {className: 'pfp-profile-row'}, [
      makeElement('th', {text: 'Favorite Pages'}),
      makeElement('td', {}, [makeElement('a', {href: LIST_PATH, text: '…'})]),
    ]);
    if (anchor) {
      anchor.after(row);
    } else {
      console.warn(LOG_PREFIX, 'Favorite Groups row not found');
      (table.tBodies[0] || table).appendChild(row);
    }
  }
  const link = row.querySelector('a')!;
  const update = async () => {
    try {
      link.textContent = String(await countPages(user.id));
    } catch (err) {
      console.error(LOG_PREFIX, err);
    }
  };
  stateRefreshers.add(update);
  await update();
}
