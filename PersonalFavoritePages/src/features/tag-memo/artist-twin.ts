// An artist saved twice (A2, user request 2026-12-02): as its artist page
// (/artists/<id>) and as its wiki page (/wiki_pages/<name>). Danbooru
// pairs them by name: WikiPage has_one :artist with the artist's name as
// the wiki page's title (danbooru/danbooru bbd9f40 wiki_page.rb). Saving
// one says when the other is saved already: the save dialog before
// saving, a quick save in its toast. Nothing is refused.
import {LOG_PREFIX} from '../../config';
import type {ActiveRecord} from '../../model/record';
import type {UserId} from '../../model/user';
import {listPages} from '../../storage/pages';
import {showToast} from '../../ui/toast';
import {artistNames} from './memo-index';
import {tagFromSavedUrl} from './parse';

/** The other page of an artist saved twice, and what kind it is. */
export interface ArtistTwin {
  page: ActiveRecord;
  kind: 'artist' | 'wiki';
}

/**
 * The account's other saved page for the same artist as `url`: its
 * artist page for a wiki page, its wiki page for an artist page. Names
 * come from the tag memo cache, or one lookup.
 * @param userId
 * @param url A sanitized URL, saved or about to be.
 * @param now
 * @return Null for any other page, or when there is no twin (or the
 *     artist's name cannot be found).
 */
export async function findArtistTwin(
  userId: UserId,
  url: string,
  now: number,
): Promise<ArtistTwin | null> {
  const about = tagFromSavedUrl(url);
  if (!about) return null;
  const saved = (await listPages(userId)).flatMap(page => {
    const tag = tagFromSavedUrl(page.url);
    return tag && tag.kind !== about.kind ? [{page, tag}] : [];
  });
  if (!saved.length) return null;
  if (about.kind === 'artist') {
    const name = (await artistNames(userId, [about.id], now)).get(about.id);
    const twin = saved.find(
      ({tag}) => tag.kind === 'wiki' && name !== undefined && tag.tag === name,
    );
    return twin ? {page: twin.page, kind: 'wiki'} : null;
  }
  const ids = saved.flatMap(({tag}) => (tag.kind === 'artist' ? [tag.id] : []));
  const names = await artistNames(userId, ids, now);
  const twin = saved.find(
    ({tag}) => tag.kind === 'artist' && names.get(tag.id) === about.tag,
  );
  return twin ? {page: twin.page, kind: 'artist'} : null;
}

/**
 * @param twin
 * @return e.g. `This artist is also saved as its artist page: "ZUN".`
 */
export function twinMessage(twin: ArtistTwin): string {
  return (
    `This artist is also saved as its ${twin.kind} page: ` +
    `"${twin.page.title}".`
  );
}

/**
 * After a save without the dialog (quick save): the toast says so when
 * the artist's other page is saved too.
 * @param userId
 * @param url The saved URL.
 */
export async function tellArtistTwin(
  userId: UserId,
  url: string,
): Promise<void> {
  try {
    const twin = await findArtistTwin(userId, url, Date.now());
    if (twin) {
      showToast(`Saved to Favorite Pages. ${twinMessage(twin)}`, {long: true});
    }
  } catch (err) {
    console.warn(LOG_PREFIX, 'artist twin check failed', err);
  }
}
