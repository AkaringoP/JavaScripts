// Tag memo flags (A2.4, A2.5): the two same-origin lookups the flags
// need, batched like the alias check so an address stays well under
// request-line limits. Danbooru's search rules are from danbooru/danbooru
// 8980b0a, the code danbooru.donmai.us ran on 2026-12-03:
// `search[id]=1,2` is RangeParser's list (1000 at most),
// `search[name_space]` is an exact match on names split at spaces (tag
// names have none, 500 at most since 8f97937), `only` trims the fields,
// and `limit` goes up to 1000.
import {
  ALIAS_QUERY_MAX_CHARS,
  SEARCH_LIST_MAX,
  TAG_CATEGORY,
} from '../../config';
import {queryLength} from '../../model/url';

/** Danbooru's page-size and id-list ceiling. */
const LOOKUP_LIMIT = 1000;

const CATEGORIES = new Set<number>(Object.values(TAG_CATEGORY));

/**
 * @param items
 * @param cost Characters an item adds to the address.
 * @param most Items Danbooru takes in the list.
 * @return Groups whose cost stays under ALIAS_QUERY_MAX_CHARS, of at most
 *     `most` items each.
 */
function batches<T>(
  items: readonly T[],
  cost: (item: T) => number,
  most: number,
): T[][] {
  const out: T[][] = [];
  let size = 0;
  for (const item of items) {
    const itemCost = cost(item);
    const batch = out[out.length - 1];
    if (
      batch &&
      size + itemCost <= ALIAS_QUERY_MAX_CHARS &&
      batch.length < most
    ) {
      batch.push(item);
      size += itemCost;
    } else {
      out.push([item]);
      size = itemCost;
    }
  }
  return out;
}

/**
 * @param path With its query.
 * @return The rows of a JSON list answer.
 */
async function getRows(path: string): Promise<unknown[]> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: {Accept: 'application/json'},
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) throw new Error('unexpected response');
  return rows;
}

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
    LOOKUP_LIMIT,
  )) {
    const params = new URLSearchParams({
      'search[id]': batch.join(','),
      only: 'id,name',
      limit: String(LOOKUP_LIMIT),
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
      limit: String(LOOKUP_LIMIT),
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
