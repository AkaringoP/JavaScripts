// Moving a page in the custom order (phase 2, T2.4 #10; PLAN D8).
import {SORT_STEP} from '../../config';
import {isPinned} from '../../model/record';
import type {ActiveRecord} from '../../model/record';
import type {UserId} from '../../model/user';
import {renumberAll, reorderPage} from '../../storage/pages';

/**
 * sortOrder for a page dropped between two neighbours (either may be null
 * at an end), or null when the gap has run out and the list must be
 * renumbered first (PLAN D8-4).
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
  const gap = after.sortOrder - before.sortOrder;
  return gap >= 1 ? before.sortOrder + gap / 2 : null;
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
  const moved = group[from];
  /**
   * @param list
   * @return The pages on either side of the drop.
   */
  const neighbours = (
    list: ActiveRecord[],
  ): [ActiveRecord | null, ActiveRecord | null] => {
    const rest = list.filter(
      page => page.id !== moved.id && isPinned(page) === isPinned(moved),
    );
    return [rest[to - 1] || null, rest[to] || null];
  };
  let sortOrder = sortOrderBetween(...neighbours(group));
  if (sortOrder === null) {
    sortOrder = sortOrderBetween(...neighbours(await renumberAll(userId)));
  }
  await reorderPage(userId, moved.id, sortOrder!);
}
