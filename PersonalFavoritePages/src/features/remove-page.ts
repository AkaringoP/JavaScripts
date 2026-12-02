// Removing one saved page after asking: the list page's row and ⋯ menu,
// and the tag memo panel (A2.11), say and do the same.
import {LOG_PREFIX} from '../config';
import type {ActiveRecord} from '../model/record';
import type {UserId} from '../model/user';
import {notifyPagesChanged} from '../registry';
import {deletePage} from '../storage/pages';
import {describeError} from '../ui/dom';
import {showToast} from '../ui/toast';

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
  if (!window.confirm(`Remove "${page.title}" from Favorite Pages?`)) {
    return false;
  }
  try {
    await deletePage(userId, page.id);
    showToast('Removed from Favorite Pages.');
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
  }
  notifyPagesChanged();
  return true;
}
