/**
 * @fileoverview Rules for marks that need no database: limits, tag checks,
 * undo and the merged history. See TASK.md, section 5.
 */

export type Slot = 'uploader' | 'community';
export type Action = 'add' | 'remove' | 'move';
export type Cause = 'user' | 'undo' | 'prune' | 'admin' | 'revert';

export type ErrorCode =
  | 'invalid_tag'
  | 'tag_not_on_post'
  | 'uploader_slot_locked'
  | 'already_marked'
  | 'slots_full'
  | 'not_marked'
  | 'invalid_replace';

export const LIMITS: Readonly<Record<Slot, number>> = {
  uploader: 3,
  community: 7,
};

/** How long after removing a mark its remover can bring it back unchanged. */
export const UNDO_WINDOW_S = 3600;

/** How far apart one user's events can be and still show as one entry. */
export const HISTORY_WINDOW_S = 3600;

/** Danbooru's own limit (app/logical/tag_name_validator.rb). */
export const MAX_TAG_LENGTH = 170;

export interface Mark {
  tag: string;
  slot: Slot;
  user_id: number;
  created_at: number;
}

export interface MarkEvent {
  id: number;
  post_id: number;
  tag: string;
  slot: Slot;
  action: Action;
  cause: Cause;
  user_id: number;
  mark_user_id: number;
  mark_created_at: number;
  created_at: number;
}

/** What the Worker learned from Danbooru about a post. */
export interface Post {
  id: number;
  uploaderId: number;
  tags: ReadonlySet<string>;
}

export function otherSlot(slot: Slot): Slot {
  return slot === 'uploader' ? 'community' : 'uploader';
}

/** Danbooru tags are lower case, contain no whitespace and are 1–170 long. */
export function isValidTag(tag: string): boolean {
  return (
    tag.length > 0 &&
    tag.length <= MAX_TAG_LENGTH &&
    !/\s/.test(tag) &&
    tag === tag.toLowerCase()
  );
}

/** Checks the parts of an add that need only the post. */
export function checkAdd(
  post: Post,
  tag: string,
  slot: Slot,
  userId: number,
): ErrorCode | null {
  if (!isValidTag(tag)) return 'invalid_tag';
  if (!post.tags.has(tag)) return 'tag_not_on_post';
  if (slot === 'uploader' && userId !== post.uploaderId) {
    return 'uploader_slot_locked';
  }
  return null;
}

/**
 * Checks `replace` on an add: it must name an asleep uploader mark of the
 * user's own, and the add must go to the uploader slot.
 */
export function checkReplace(
  marks: readonly Mark[],
  replace: string,
  slot: Slot,
  post: Post,
  userId: number,
): ErrorCode | null {
  const mark = marks.find(m => m.tag === replace);
  const valid =
    slot === 'uploader' &&
    mark !== undefined &&
    mark.slot === 'uploader' &&
    mark.user_id === userId &&
    !post.tags.has(replace);
  return valid ? null : 'invalid_replace';
}

/** Checks the parts of a move that need only the post. */
export function checkMove(
  post: Post | null,
  tag: string,
  target: Slot,
  userId: number,
): ErrorCode | null {
  if (!isValidTag(tag)) return 'invalid_tag';
  if (target === 'community') return null;
  if (post === null || userId !== post.uploaderId) {
    return 'uploader_slot_locked';
  }
  return post.tags.has(tag) ? null : 'tag_not_on_post';
}

/** Community marks whose tag is no longer on the post. */
export function staleCommunityTags(
  marks: readonly Mark[],
  post: Post,
): string[] {
  return marks
    .filter(m => m.slot === 'community' && !post.tags.has(m.tag))
    .map(m => m.tag);
}

/**
 * The mark to bring back when a user adds a tag whose last event is their
 * own removal of it, less than an hour ago. A removed uploader mark comes
 * back as one only for the uploader.
 */
export function undoMark(
  last: MarkEvent | null,
  userId: number,
  uploaderId: number,
  now: number,
): Mark | null {
  if (
    last === null ||
    last.action !== 'remove' ||
    last.user_id !== userId ||
    (last.cause !== 'user' && last.cause !== 'admin') ||
    now - last.created_at >= UNDO_WINDOW_S ||
    (last.slot === 'uploader' && userId !== uploaderId)
  ) {
    return null;
  }
  return {
    tag: last.tag,
    slot: last.slot,
    user_id: last.mark_user_id,
    created_at: last.mark_created_at,
  };
}

export interface HistoryEntry {
  user_id: number;
  from: number;
  to: number;
  added: Array<{tag: string; slot: Slot}>;
  removed: Array<{tag: string; slot: Slot}>;
  converted: Array<{tag: string; from: Slot; to: Slot}>;
}

/** Where a tag stood just before and just after an event. */
function beforeAndAfter(e: MarkEvent): [Slot | null, Slot | null] {
  switch (e.action) {
    case 'add':
      return [null, e.slot];
    case 'remove':
      return [e.slot, null];
    case 'move':
      return [otherSlot(e.slot), e.slot];
  }
}

/** One entry with the net result of a run of events. */
function summarize(group: readonly MarkEvent[]): HistoryEntry {
  const net = new Map<string, [Slot | null, Slot | null]>();
  for (const e of group) {
    const [before, after] = beforeAndAfter(e);
    const first = net.has(e.tag) ? net.get(e.tag)![0] : before;
    net.set(e.tag, [first, after]);
  }
  const changes = [...net].filter(([, [before, after]]) => before !== after);
  return {
    user_id: group[0].user_id,
    from: group[0].created_at,
    to: group[group.length - 1].created_at,
    added: changes
      .filter(([, [before]]) => before === null)
      .map(([tag, [, after]]) => ({tag, slot: after as Slot})),
    removed: changes
      .filter(([, [, after]]) => after === null)
      .map(([tag, [before]]) => ({tag, slot: before as Slot})),
    converted: changes
      .filter(([, [before, after]]) => before !== null && after !== null)
      .map(([tag, [before, after]]) => ({
        tag,
        from: before as Slot,
        to: after as Slot,
      })),
  };
}

/**
 * Merges events the way Danbooru merges post versions: a run of events by one
 * user within an hour of the run's first event becomes one entry with the net
 * result. An event by someone else ends the run. Entries with no net change
 * are left out. A prune shows as user 0 (a clean-up), apart from the add
 * that caused it. `events` must be in id order; the result is newest first.
 */
export function mergeHistory(events: readonly MarkEvent[]): HistoryEntry[] {
  const shown = events.map(e => (e.cause === 'prune' ? {...e, user_id: 0} : e));
  const groups = shown.reduce<MarkEvent[][]>((acc, e) => {
    const last = acc[acc.length - 1];
    const joins =
      last !== undefined &&
      last[0].user_id === e.user_id &&
      e.created_at - last[0].created_at < HISTORY_WINDOW_S;
    return joins ? [...acc.slice(0, -1), [...last, e]] : [...acc, [e]];
  }, []);
  return groups
    .map(summarize)
    .filter(h => h.added.length + h.removed.length + h.converted.length > 0)
    .reverse();
}
