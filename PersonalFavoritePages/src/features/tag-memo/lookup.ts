// Tag memo flags (A2.4, A2.5): the two same-origin lookups the flags
// need, batched like every Danbooru request (danbooru-api.ts) so an
// address stays well under request-line limits. Tag names have no
// spaces, so they go space-separated in `search[name_space]`.
import {QUERY_LIMIT, SEARCH_LIST_MAX, TAG_CATEGORY} from '../../config';
import {queryLength} from '../../model/url';
import {batches, getRows} from '../danbooru-api';

const CATEGORIES = new Set<number>(Object.values(TAG_CATEGORY));

/**
 * Artists' names: the tag an artist page is about.
 * @param ids
 * @return Name by id, lower case; ids Danbooru does not know are left out.
 */
export async function fetchArtistNames(
  ids: readonly number[],
): Promise<Map<number, string>> {
  const names = new Map<number, string>();
  const unique = [...new Set(ids)];
  for (const batch of batches(
    unique,
    id => String(id).length + queryLength(','),
    QUERY_LIMIT,
  )) {
    const params = new URLSearchParams({
      'search[id]': batch.join(','),
      only: 'id,name',
      limit: String(QUERY_LIMIT),
    });
    for (const row of await getRows(`/artists.json?${params}`)) {
      const {id, name} = (row || {}) as {id?: unknown; name?: unknown};
      if (Number.isSafeInteger(id) && typeof name === 'string' && name) {
        names.set(id as number, name.toLowerCase());
      }
    }
  }
  return names;
}

/**
 * Tags' categories, for the tags with memos whose category the page
 * does not show.
 * @param tags
 * @return Category by tag; tags Danbooru does not know are left out.
 */
export async function fetchTagCategories(
  tags: readonly string[],
): Promise<Map<string, number>> {
  const categories = new Map<string, number>();
  const unique = [...new Set(tags)];
  for (const batch of batches(
    unique,
    tag => queryLength(tag) + queryLength(' '),
    SEARCH_LIST_MAX,
  )) {
    const params = new URLSearchParams({
      'search[name_space]': batch.join(' '),
      only: 'name,category',
      limit: String(QUERY_LIMIT),
    });
    for (const row of await getRows(`/tags.json?${params}`)) {
      const {name, category} = (row || {}) as {
        name?: unknown;
        category?: unknown;
      };
      if (typeof name === 'string' && CATEGORIES.has(category as number)) {
        categories.set(name, category as number);
      }
    }
  }
  return categories;
}
