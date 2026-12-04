// The same-origin Danbooru requests of the daily checks and the tag memo
// flags (Resolved 51, A2.4, feature B): with boot/document-start.ts, the
// only module that fetches. Danbooru's search rules are from
// danbooru/danbooru 317f586 (the site ran 8980b0a, an ancestor, on
// 2026-12-03; unchanged at 03c4210, checked 2026-12-04):
// `search[id]=1,2` is RangeParser's list (QUERY_LIMIT at
// most; more gives an empty list), `search[name_space]` is an exact
// match on names split at spaces (SEARCH_LIST_MAX at most; more is a
// 422), `only` trims the fields, and `limit` goes up to QUERY_LIMIT
// (POST_QUERY_LIMIT for posts).
import {QUERY_MAX_CHARS} from '../config';

/**
 * @param items
 * @param cost Characters an item adds to the address, counted as sent
 *     (queryLength).
 * @param most Items Danbooru takes in the list, or one page holds.
 * @return Groups whose cost stays under QUERY_MAX_CHARS, of at most
 *     `most` items each, in the items' order.
 */
export function batches<T>(
  items: readonly T[],
  cost: (item: T) => number,
  most: number,
): T[][] {
  const out: T[][] = [];
  let size = 0;
  for (const item of items) {
    const itemCost = cost(item);
    const batch = out[out.length - 1];
    if (batch && size + itemCost <= QUERY_MAX_CHARS && batch.length < most) {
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
 * @throws On an HTTP error or an answer that is not a list.
 */
export async function getRows(path: string): Promise<unknown[]> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: {Accept: 'application/json'},
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) throw new Error('unexpected response');
  return rows;
}
