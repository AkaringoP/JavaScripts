// Tag memo flags (A2.4, A2.5): the memo index — which tags have memos,
// from the account's saved wiki and artist pages — and each tag's
// category. Read once per page with a tag box, and again whenever a page
// is saved, edited or removed (stateRefreshers).
import {LOG_PREFIX, TAG_CATEGORY} from '../../config';
import {sortPages} from '../../model/order';
import {isTagMemoOn} from '../../model/record';
import type {ActiveRecord} from '../../model/record';
import type {UserId} from '../../model/user';
import {listPagesAt} from '../../storage/pages';
import {readTagCache, writeTagCache} from '../../storage/tag-cache';
import {fetchArtistNames, fetchTagCategories} from './lookup';
import {tagFromSavedUrl} from './parse';

/** A saved page whose memo is about a tag. */
export interface TagMemo {
  page: ActiveRecord;
  /** Where it was saved: the tag's wiki page, or the artist's page. */
  source: 'wiki' | 'artist';
}

/**
 * The account's saved pages that can be about a tag (tagFromSavedUrl):
 * read through the address index, so the rest of the list is not (final
 * review R33: every post page read and sorted the whole list).
 * @param userId
 * @param kinds
 */
export async function listTagPages(
  userId: UserId,
  kinds: ReadonlyArray<'wiki' | 'artist'> = ['wiki', 'artist'],
): Promise<ActiveRecord[]> {
  const paths = {wiki: '/wiki_pages/', artist: '/artists/'};
  const lists = await Promise.all(
    kinds.map(kind => listPagesAt(userId, paths[kind])),
  );
  return lists.flat();
}

/**
 * The account's memos by tag: saved wiki and artist pages with a memo and
 * the switch on (A2.2), in the list's custom order. An artist page counts
 * under the artist's name, which comes from the cache or, once, from
 * Danbooru; one that cannot be named is left out.
 * @param userId
 * @param now
 */
export async function buildMemoIndex(
  userId: UserId,
  now: number,
): Promise<Map<string, TagMemo[]>> {
  const pages = sortPages(await listTagPages(userId), 'custom', 'asc').filter(
    page => page.memo.trim() !== '' && isTagMemoOn(page),
  );
  const about = pages.flatMap(page => {
    const tag = tagFromSavedUrl(page.url);
    return tag ? [{page, tag}] : [];
  });
  const ids = about.flatMap(({tag}) => (tag.kind === 'artist' ? [tag.id] : []));
  const names = ids.length ? await artistNames(userId, ids, now) : new Map();
  const index = new Map<string, TagMemo[]>();
  for (const {page, tag} of about) {
    const name = tag.kind === 'wiki' ? tag.tag : names.get(tag.id);
    if (!name) continue;
    const memos = index.get(name) ?? [];
    memos.push({page, source: tag.kind});
    index.set(name, memos);
  }
  return index;
}

/**
 * @param userId
 * @param ids
 * @param now
 * @return Name by id: cached ones, then the rest in one lookup (cached
 *     for next time, with the ids Danbooru gave no name for). A failed
 *     lookup leaves those artists unnamed.
 */
export async function artistNames(
  userId: UserId,
  ids: number[],
  now: number,
): Promise<Map<number, string>> {
  const {artists, unnamedArtists} = await readTagCache(userId, now);
  const missing = ids.filter(id => !artists.has(id) && !unnamedArtists.has(id));
  if (!missing.length) return artists;
  try {
    const found = await fetchArtistNames(missing);
    for (const [id, name] of found) artists.set(id, name);
    const unnamed = missing.filter(id => !found.has(id));
    await writeTagCache(userId, {artists: found, unnamedArtists: unnamed}, now);
  } catch (err) {
    console.warn(LOG_PREFIX, 'artist names unavailable', err);
  }
  return artists;
}

/**
 * What is known of the flags' categories without asking (A2.5), in this
 * order: the page's own tag links, artist pages (always the artist
 * category), the cache.
 * @param tags The tags that have flags.
 * @param index
 * @param onPage Category by tag, read from the page's tag links.
 * @param cached
 * @return `known` by tag, and the tags still `missing`.
 */
export function knownCategories(
  tags: readonly string[],
  index: ReadonlyMap<string, readonly TagMemo[]>,
  onPage: ReadonlyMap<string, number>,
  cached: ReadonlyMap<string, number>,
): {known: Map<string, number>; missing: string[]} {
  const known = new Map<string, number>();
  const missing: string[] = [];
  for (const tag of tags) {
    const fromArtistPage = (index.get(tag) ?? []).some(
      memo => memo.source === 'artist',
    );
    const category =
      onPage.get(tag) ??
      (fromArtistPage ? TAG_CATEGORY.artist : undefined) ??
      cached.get(tag);
    if (category === undefined) missing.push(tag);
    else known.set(tag, category);
  }
  return {known, missing};
}

/**
 * Asks Danbooru for the categories nothing else gave, once per tag, and
 * keeps them in the cache. Until it answers (or if it fails) those flags
 * are neutral.
 * @param userId
 * @param missing
 * @param now
 * @return Category by tag, for the ones Danbooru knows.
 */
export async function lookUpCategories(
  userId: UserId,
  missing: readonly string[],
  now: number,
): Promise<Map<string, number>> {
  if (!missing.length) return new Map();
  try {
    const found = await fetchTagCategories(missing);
    if (found.size) await writeTagCache(userId, {categories: found}, now);
    return found;
  } catch (err) {
    console.warn(LOG_PREFIX, 'tag categories unavailable', err);
    return new Map();
  }
}
