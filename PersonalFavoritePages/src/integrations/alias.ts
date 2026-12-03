// Aliased wiki pages, when the old page is opened (phase 2, T2.4 #11;
// Resolved 49, 51; B.5a). The rules and the daily check of the list are
// in features/wiki-alias.ts.
import {ALIAS_NOTICE, LOG_PREFIX, TAG_CATEGORY} from '../config';
import {moveAliasedWiki} from '../features/wiki-alias';
import {wikiTagOf} from '../model/target';
import {sanitizeUrl} from '../model/url';
import type {User} from '../model/user';
import {notifyPagesChanged} from '../registry';
import {recordAliases} from '../storage/page-state';
import {getPageByUrl} from '../storage/pages';
import {describeError} from '../ui/dom';
import {showToast} from '../ui/toast';

/**
 * On an old tag's wiki page, the notice under "This wiki page does not
 * exist." names the new tag, in its category's colour. A saved entry for
 * an artist's wiki moves there; any other is noted as aliased, with no
 * request, so the list and the panel show it at once.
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
  const artist =
    link?.classList.contains(`tag-type-${TAG_CATEGORY.artist}`) === true;
  const here = sanitizeUrl(location.href);
  const oldTag = here.ok ? wikiTagOf(here.url) : '';
  if (!here.ok || !newTag || !oldTag || newTag === oldTag) return;
  try {
    const saved = await getPageByUrl(user.id, here.url);
    if (!saved) return;
    if (artist && (await moveAliasedWiki(user.id, saved, oldTag, newTag))) {
      showToast(
        `Favorite Pages: moved to ${newTag}, the tag this one ` +
          'was aliased to.',
        {long: true},
      );
      notifyPagesChanged();
      return;
    }
    // Left for the user to answer, as is an artist's wiki whose new
    // wiki is saved already.
    const changed = await recordAliases(user.id, [
      {id: saved.id, url: saved.url, to: newTag},
    ]);
    if (changed.length) notifyPagesChanged();
    if (artist) {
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
