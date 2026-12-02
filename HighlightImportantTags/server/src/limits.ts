/**
 * @fileoverview What may stop a write before it runs: a freeze, a block, or
 * one of the per-user limits in TASK.md, section 6. Counted from `events`
 * before the write's batch, so simultaneous requests can pass a limit by one
 * or two; slot limits and locks, which live in the batch, stay exact.
 */

export interface Window {
  name: string;
  max: number;
  seconds: number;
}

export const ALL_WRITES: readonly Window[] = [
  {name: 'writes_per_10_minutes', max: 30, seconds: 600},
  {name: 'writes_per_day', max: 300, seconds: 86400},
];
export const OTHERS_REMOVALS: readonly Window[] = [
  {name: 'removals_per_hour', max: 20, seconds: 3600},
  {name: 'removals_per_day', max: 60, seconds: 86400},
];
export const SAME_TAG: Window = {
  name: 'same_tag_per_day',
  max: 4,
  seconds: 86400,
};

export type Refusal =
  | {error: 'writes_frozen'}
  | {error: 'blocked'; reason: string; expires_at: number | null}
  | {error: 'rate_limited'; limit: string; retry_after: number};

export interface WriteCheck {
  userId: number;
  isAdmin: boolean;
  postId: number;
  tag: string;
  kind: 'add' | 'remove' | 'move';
  now: number;
}

interface Counted {
  n: number;
  oldest: number | null;
}

/** Writes by a user that count toward their limits: their own clicks. */
const OWN = "user_id = ? AND cause IN ('user', 'undo')";

/**
 * Removals of marks that someone else added. A removal the same user undid
 * within the hour (an add with cause 'undo' of a mark someone else owns)
 * cancels one out.
 */
const OTHERS_REMOVED =
  "user_id = ? AND mark_user_id != user_id AND ((action = 'remove' AND cause IN ('user', 'admin')) OR cause = 'undo')";
const SIGNED_REMOVAL = "CASE WHEN action = 'remove' THEN 1 ELSE -1 END";

function retryAfter(c: Counted, w: Window, now: number): number {
  return Math.max(1, (c.oldest ?? now) + w.seconds - now);
}

function overLimit(
  counts: readonly Counted[],
  windows: readonly Window[],
  now: number,
): Refusal | null {
  const i = windows.findIndex((w, j) => counts[j].n >= w.max);
  if (i < 0) return null;
  return {
    error: 'rate_limited',
    limit: windows[i].name,
    retry_after: retryAfter(counts[i], windows[i], now),
  };
}

/** Returns why this write may not run, or null. Admins are not limited. */
export async function checkWrite(
  db: D1Database,
  c: WriteCheck,
): Promise<Refusal | null> {
  const {userId, postId, tag, kind, now} = c;
  if (c.isAdmin) return null;

  const counted = (sql: string, ...params: unknown[]) =>
    db.prepare(`SELECT ${sql} AND created_at > ?`).bind(userId, ...params);
  const [frozen, block, owner, ...counts] = await db.batch([
    db.prepare("SELECT value FROM settings WHERE key = 'writes_frozen'"),
    db
      .prepare(
        'SELECT reason, expires_at FROM blocks WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)',
      )
      .bind(userId, now),
    db
      .prepare(
        'SELECT user_id FROM important_tags WHERE post_id = ? AND tag = ?',
      )
      .bind(postId, tag),
    ...ALL_WRITES.map(w =>
      counted(
        `COUNT(*) AS n, MIN(created_at) AS oldest FROM events WHERE ${OWN}`,
        now - w.seconds,
      ),
    ),
    ...OTHERS_REMOVALS.map(w =>
      counted(
        `COALESCE(SUM(${SIGNED_REMOVAL}), 0) AS n, MIN(created_at) AS oldest FROM events WHERE ${OTHERS_REMOVED}`,
        now - w.seconds,
      ),
    ),
    counted(
      `COUNT(*) AS n, MIN(created_at) AS oldest FROM events WHERE ${OWN} AND post_id = ? AND tag = ?`,
      postId,
      tag,
      now - SAME_TAG.seconds,
    ),
  ]);

  if ((frozen.results[0] as {value?: string} | undefined)?.value === '1') {
    return {error: 'writes_frozen'};
  }
  const blocked = block.results[0] as
    {reason: string; expires_at: number | null} | undefined;
  if (blocked) return {error: 'blocked', ...blocked};

  const rows = counts.map(r => r.results[0] as Counted);
  const ownerId = (owner.results[0] as {user_id: number} | undefined)?.user_id;
  const removesOthers =
    kind === 'remove' && ownerId !== undefined && ownerId !== userId;
  return (
    overLimit(rows.slice(0, 2), ALL_WRITES, now) ??
    (removesOthers
      ? overLimit(rows.slice(2, 4), OTHERS_REMOVALS, now)
      : null) ??
    overLimit(rows.slice(4, 5), [SAME_TAG], now)
  );
}
