// Aliased wiki pages: the on-visit move (phase 2, T2.4 #11; Resolved 49,
// 51). The daily check of the list is in features/wiki-alias.ts.
import {ALIAS_NOTICE, LOG_PREFIX} from '../config';
import {moveAliasedWiki} from '../features/wiki-alias';
import {wikiTagOf} from '../model/target';
import {sanitizeUrl} from '../model/url';
import type {User} from '../model/user';
import {notifyPagesChanged} from '../registry';
import {getPageByUrl} from '../storage/pages';
import {describeError} from '../ui/dom';
import {showToast} from '../ui/toast';

/**
 * On an old tag's wiki page, the notice under "This wiki page does not
 * exist." names the new tag: a saved entry for this page moves there.
 * @param user
 */
export async function updateAliasedWiki(user: User): Promise<void> {
  const {controller, action} = document.body.dataset;
  if (controller !== 'wiki-pages' || action !== 'show') return;
  const notice = [
    ...document.querySelectorAll('#wiki-page-body > p.fineprint'),
  ].find(p => p.textContent!.trim().startsWith(ALIAS_NOTICE));
  const link = notice && notice.querySelector('a.wiki-link');
  const newTag = link ? link.textContent!.trim() : '';
  const here = sanitizeUrl(location.href);
  const oldTag = here.ok ? wikiTagOf(here.url) : '';
  if (!here.ok || !newTag || !oldTag || newTag === oldTag) return;
  try {
    const saved = await getPageByUrl(user.id, here.url);
    if (!saved) return;
    if (await moveAliasedWiki(user.id, saved, oldTag, newTag)) {
      showToast(
        `Favorite Pages: moved to ${newTag}, the tag this one ` +
          'was aliased to.',
        {long: true},
      );
      notifyPagesChanged();
    } else {
      showToast(
        `This tag was aliased to ${newTag}, which is already ` +
          'in Favorite Pages.',
        {long: true},
      );
    }
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
  }
}
