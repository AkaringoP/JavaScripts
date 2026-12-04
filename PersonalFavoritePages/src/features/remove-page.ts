// Removing one saved page after asking: the list page's row and ⋯ menu,
// the ALIASED chip, the tag memo panel (A2.11) and the save dialog's
// Remove say and do the same.
import {LOG_PREFIX} from '../config';
import type {ActiveRecord} from '../model/record';
import type {UserId} from '../model/user';
import {app, notifyPagesChanged} from '../registry';
import {deletePage} from '../storage/pages';
import {saveSettings} from '../storage/settings';
import {askToConfirm} from '../ui/confirm';
import {describeError} from '../ui/dom';
import {showToast} from '../ui/toast';

/** The toast once a page is removed. */
export const REMOVED_TEXT = 'Removed from Favorite Pages.';

/**
 * Asks before one page is removed, unless the user said not to (final
 * review R41, user decision 2026-12-04: one question for every single
 * removal, with "Don't ask again", which Settings turns back on).
 * @param title The page's title.
 * @return Whether to remove it, and whether "Don't ask again" was just
 *     ticked (the toast after the removal says where to undo it).
 */
export async function confirmRemoval(
  title: string,
): Promise<{remove: boolean; stoppedAsking: boolean}> {
  await app.settingsReady;
  if (!app.settings.confirmRemove) return {remove: true, stoppedAsking: false};
  const answer = await askToConfirm({
    text: `Remove "${title}" from Favorite Pages?`,
    confirm: 'Remove',
    danger: true,
    askAgain: true,
  });
  if (!answer.confirmed) return {remove: false, stoppedAsking: false};
  if (answer.dontAsk) {
    app.settings = {...app.settings, confirmRemove: false};
    saveSettings({confirmRemove: false}).catch(err => {
      console.error(LOG_PREFIX, err);
      app.settings = {...app.settings, confirmRemove: true};
    });
  }
  return {remove: true, stoppedAsking: answer.dontAsk};
}

/**
 * @param stoppedAsking
 * @return What the toast says once a page is removed.
 */
export function removedText(stoppedAsking: boolean): string {
  return stoppedAsking
    ? `${REMOVED_TEXT} Help & Settings can turn the question back on.`
    : REMOVED_TEXT;
}

/**
 * Asks, then turns the page into a tombstone, says so, and lets every
 * view of the list catch up.
 * @param userId
 * @param page
 * @return Whether the removal was confirmed.
 */
export async function removeSavedPage(
  userId: UserId,
  page: Pick<ActiveRecord, 'id' | 'title'>,
): Promise<boolean> {
  const {remove, stoppedAsking} = await confirmRemoval(page.title);
  if (!remove) return false;
  try {
    await deletePage(userId, page.id);
    showToast(removedText(stoppedAsking));
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
  }
  notifyPagesChanged();
  return true;
}
