// Removing one saved page after asking: the list page's row and ⋯ menu,
// the ALIASED chip, the tag memo panel (A2.11) and the save dialog's
// Remove say and do the same. Every removal's toast offers Undo.
import {LOG_PREFIX} from '../config';
import type {ActiveRecord} from '../model/record';
import type {UserId} from '../model/user';
import {app, notifyPagesChanged} from '../registry';
import {Removal, removePages, restorePages} from '../storage/pages';
import {saveSettings} from '../storage/settings';
import {askToConfirm} from '../ui/confirm';
import {describeError} from '../ui/dom';
import {countOf} from '../ui/text';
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
 * Puts back what a removal took, says so, and lets every view of the
 * list catch up.
 * @param userId
 * @param removal
 */
async function undoRemoval(userId: UserId, removal: Removal): Promise<void> {
  const all = removal.pages.length;
  try {
    const back = await restorePages(userId, removal);
    if (back === all) {
      showToast(
        all === 1
          ? 'Back in Favorite Pages.'
          : `Put back ${countOf(all, 'saved page')}.`,
      );
    } else if (back) {
      showToast(
        `Put back ${back} of ${countOf(all, 'saved page')}; the others ` +
          'changed since they were removed.',
        {long: true},
      );
    } else {
      showToast(
        all === 1
          ? 'Could not undo: the page changed since it was removed.'
          : 'Could not undo: the pages changed since they were removed.',
        {error: true},
      );
    }
    if (back) notifyPagesChanged();
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
  }
}

/**
 * Says what was removed, with Undo (user request, 2026-12-04: with the
 * question turned off, a Remove pressed by mistake had no way back).
 * @param userId
 * @param removal
 * @param message
 */
export function showRemoved(
  userId: UserId,
  removal: Removal,
  message: string,
): void {
  showToast(
    message,
    removal.pages.length
      ? {action: {label: 'Undo', run: () => void undoRemoval(userId, removal)}}
      : {},
  );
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
    const removal = await removePages(userId, [page.id]);
    showRemoved(userId, removal, removedText(stoppedAsking));
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
  }
  notifyPagesChanged();
  return true;
}
