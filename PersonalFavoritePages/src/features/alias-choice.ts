// The answer to an alias (B.5a, B.6): a saved wiki page whose tag was
// aliased to a tag that is not an artist's waits for Replace, Keep or
// Remove. The list page's ALIASED chip and ⋯ menu and the band on the old
// wiki page call these, so each answer does the same wherever it is
// given; each place says what happened in its own way.
import {LOG_PREFIX} from '../config';
import type {ActiveRecord} from '../model/record';
import {wikiTagOf} from '../model/target';
import type {UserId} from '../model/user';
import {notifyPagesChanged} from '../registry';
import {keepAlias} from '../storage/page-state';
import {describeError} from '../ui/dom';
import {showToast} from '../ui/toast';
import {removeSavedPage} from './remove-page';
import {moveAliasedWiki} from './wiki-alias';

/** A saved wiki page and the tag its tag was aliased to. */
export interface AliasedPage {
  page: Pick<ActiveRecord, 'id' | 'url' | 'title'>;
  to: string;
}

/**
 * Replace: the saved page moves on to the new tag's wiki (moveAliasedWiki:
 * its title follows when it was Danbooru's, the memo stays).
 * @param userId
 * @param aliased
 * @return 'moved'; 'taken' when the new tag's wiki is saved already;
 *     'failed' when it could not be saved (and the toast says why).
 */
export async function replaceAliased(
  userId: UserId,
  {page, to}: AliasedPage,
): Promise<'moved' | 'taken' | 'failed'> {
  try {
    const moved = await moveAliasedWiki(userId, page, wikiTagOf(page.url), to);
    if (moved) notifyPagesChanged();
    return moved ? 'moved' : 'taken';
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
    return 'failed';
  }
}

/**
 * Keep: the page stays about its old tag and is not asked about again
 * while the alias goes to the same tag.
 * @param userId
 * @param aliased
 * @return 'kept'; 'unchanged' when the page or its alias changed
 *     meanwhile (answered elsewhere); 'failed' when saving failed, said in
 *     a toast, and the question still stands.
 */
export async function keepAliased(
  userId: UserId,
  {page, to}: AliasedPage,
): Promise<'kept' | 'unchanged' | 'failed'> {
  try {
    const kept = await keepAlias(userId, page, to);
    notifyPagesChanged();
    return kept ? 'kept' : 'unchanged';
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
    return 'failed';
  }
}

/**
 * Remove: the usual confirm-and-remove.
 * @param userId
 * @param aliased
 * @return Whether the removal was confirmed.
 */
export function removeAliased(
  userId: UserId,
  {page}: AliasedPage,
): Promise<boolean> {
  return removeSavedPage(userId, page);
}
