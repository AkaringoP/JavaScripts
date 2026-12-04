// Moving a page in the custom order (phase 2, T2.4 #10; PLAN D8).
import {SORT_STEP} from '../../config';
import {isPinned} from '../../model/record';
import type {ActiveRecord} from '../../model/record';
import type {UserId} from '../../model/user';
import {reorderPages} from '../../storage/pages';

/**
 * sortOrder for a page dropped between two neighbours (either may be null
 * at an end), or null when there is no number left between the two: they
 * share a place (two devices each put a page there), or were halved down
 * to the last digit (PLAN D8-4).
 * @param before
 * @param after
 */
export function sortOrderBetween(
  before: Pick<ActiveRecord, 'sortOrder'> | null,
  after: Pick<ActiveRecord, 'sortOrder'> | null,
): number | null {
  if (!before && !after) return 0;
  if (!before) return after!.sortOrder - SORT_STEP;
  if (!after) return before.sortOrder + SORT_STEP;
  const middle = before.sortOrder + (after.sortOrder - before.sortOrder) / 2;
  return middle > before.sortOrder && middle < after.sortOrder ? middle : null;
}

/**
 * Where the part a position belongs to (the pinned pages, or the rest)
 * starts and ends in the custom order (Resolved 52).
 * @param ordered Pages in custom order.
 * @param index
 * @return Inclusive positions.
 */
export function partBounds(
  ordered: ActiveRecord[],
  index: number,
): {start: number; end: number} {
  const pinnedCount = ordered.filter(isPinned).length;
  return isPinned(ordered[index])
    ? {start: 0, end: pinnedCount - 1}
    : {start: pinnedCount, end: ordered.length - 1};
}

/**
 * The places a move gives out. Normally the moved page's alone: the
 * middle of the gap it was dropped in. With no room there, the pages
 * around the drop are spaced out again, as few as it takes to leave each
 * at least one apart; the rest of the list keeps its places, so a sync
 * carries a handful of records, not the list.
 * @param group The moved page's part of the list, in custom order.
 * @param from
 * @param to Index in the part after the move.
 * @return Page ids with their new sortOrder.
 */
export function planMove(
  group: ActiveRecord[],
  from: number,
  to: number,
): Array<[id: string, sortOrder: number]> {
  const moved = group[from];
  const line = group.filter((_, i) => i !== from);
  line.splice(to, 0, moved);
  const direct = sortOrderBetween(line[to - 1] || null, line[to + 1] || null);
  if (direct !== null) return [[moved.id, direct]];
  // Pages start..end get new places between the two that stay put.
  let start = to;
  let end = to;
  const low = () => (start > 0 ? line[start - 1].sortOrder : null);
  const high = () => (end < line.length - 1 ? line[end + 1].sortOrder : null);
  const cramped = () => {
    const [a, b] = [low(), high()];
    return a !== null && b !== null && (b - a) / (end - start + 2) < 1;
  };
  // One more page on each side in turn; an end of the part has room
  // without limit, so reaching one ends it.
  for (let i = 0; cramped(); i++) {
    if (i % 2 === 0) {
      start--;
    } else {
      end++;
    }
  }
  const [a, b] = [low(), high()];
  const count = end - start + 1;
  const place = (k: number) => {
    if (a !== null && b !== null) return a + ((b - a) / (count + 1)) * (k + 1);
    if (a !== null) return a + SORT_STEP * (k + 1);
    if (b !== null) return b - SORT_STEP * (count - k);
    return SORT_STEP * k;
  };
  return line
    .slice(start, end + 1)
    .map((page, k): [string, number] => [page.id, place(k)]);
}

/**
 * A move as the user made it: the page `id` goes right before or right
 * after the page `target`. Named by ids, so a list read again while the
 * move was made (another tab, a sync) cannot make it move another page
 * (final review R19).
 */
export interface MoveRequest {
  id: string;
  target: string;
  side: 'before' | 'after';
}

/**
 * @param ids The pages in the order the move was made on.
 * @param from
 * @param to Where the page at `from` goes, in the same order.
 * @return The move as ids: down puts it after the page at `to`, up
 *     before it.
 */
export function moveRequest(
  ids: readonly string[],
  from: number,
  to: number,
): MoveRequest {
  return {id: ids[from], target: ids[to], side: to > from ? 'after' : 'before'};
}

/**
 * Where a move puts its page in the list as it is now.
 * @param ordered Pages in custom order.
 * @param request
 * @return The page's part and its positions there for movePage; null
 *     when either page is gone or the two are in different parts now.
 */
export function placeMove(
  ordered: ActiveRecord[],
  {id, target, side}: MoveRequest,
): {group: ActiveRecord[]; from: number; to: number} | null {
  const from = ordered.findIndex(page => page.id === id);
  const at = ordered.findIndex(page => page.id === target);
  if (
    from < 0 ||
    at < 0 ||
    from === at ||
    isPinned(ordered[from]) !== isPinned(ordered[at])
  ) {
    return null;
  }
  const {start, end} = partBounds(ordered, from);
  // The target's place once the moved page is out of the line.
  const targetAt = (at > from ? at - 1 : at) - start;
  return {
    group: ordered.slice(start, end + 1),
    from: from - start,
    to: side === 'after' ? targetAt + 1 : targetAt,
  };
}

/**
 * Moves the page at `from` to position `to` within its part of the
 * custom order: the pinned pages, or the rest. Pages never cross from
 * one part to the other by a move (Resolved 52).
 * @param userId
 * @param group The moved page's part, in custom order.
 * @param from
 * @param to Index in the part after the move.
 */
export async function movePage(
  userId: UserId,
  group: ActiveRecord[],
  from: number,
  to: number,
): Promise<void> {
  if (from === to) return;
  await reorderPages(userId, planMove(group, from, to));
}
