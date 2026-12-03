/**
 * @fileoverview What may stop a write: a freeze, a block, the requests per
 * minute, or one of the per-user limits in TASK.md, section 6.
 *
 * `preflight` answers early, with the reason and the time to wait. The
 * limits are also checked by `limitGate`, the first statement of the write's
 * own batch: D1 runs one batch at a time, so requests sent together cannot
 * pass a limit.
 */

import {Mark, MarkEvent, Slot} from './rules';
import {PostState, stateOf, stateStatement} from './store';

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
/** Write requests per user, refused ones included. */
export const REQUESTS_PER_MINUTE = 30;
export const REQUESTS_PER_DAY = 1000;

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
  /** A move's target slot. */
  slot?: Slot;
  /** Events the write logs in the user's name: 2 for an add that replaces. */
  events?: number;
  now: number;
}

/** Writes by a user that count toward their limits: their own clicks. */
const OWN = "cause IN ('user', 'undo')";
/**
 * Removals of marks that someone else added. Moving someone's mark into the
 * uploader slot counts too: it takes the mark out of the community's hands.
 */
const REMOVES_OTHERS =
  "mark_user_id != user_id AND (action = 'remove' AND cause IN ('user', 'admin') OR action = 'move' AND slot = 'uploader' AND cause = 'user')";
/**
 * An undo that brought back someone else's mark whose removal is inside the
 * window too; it cancels that removal out.
 */
const undoesRemovalSince = (since: string) =>
  "cause = 'undo' AND mark_user_id != user_id AND EXISTS (" +
  'SELECT 1 FROM events r WHERE r.post_id = e.post_id AND r.tag = e.tag ' +
  `AND r.user_id = e.user_id AND r.id < e.id AND r.action = 'remove' AND r.created_at > ${since})`;

interface Counter {
  window: Window;
  counts: string;
  cancels?: (since: string) => string;
  /** Whether every event of the write counts, not just the write. */
  perEvent?: boolean;
}

const COUNTERS: readonly Counter[] = [
  ...ALL_WRITES.map(window => ({window, counts: OWN, perEvent: true})),
  ...OTHERS_REMOVALS.map(window => ({
    window,
    counts: REMOVES_OTHERS,
    cancels: undoesRemovalSince,
  })),
  {window: SAME_TAG, counts: `${OWN} AND post_id = ?3 AND tag = ?4`},
];
const LONGEST = Math.max(...COUNTERS.map(c => c.window.seconds));

/**
 * One row with `n<i>` and `oldest<i>` per counter, over the user's events of
 * the longest window. Parameters: ?1 user, ?2 now, ?3 post, ?4 tag, ?5 kind,
 * ?6 a move's target slot; in the gate, ?7 the write's events.
 */
const COUNTS_SQL =
  'SELECT ' +
  COUNTERS.map((c, i) => {
    const since = `?2 - ${c.window.seconds}`;
    const inside = `created_at > ${since} AND (${c.counts})`;
    const n = c.cancels
      ? `COALESCE(SUM(CASE WHEN ${inside} THEN 1 WHEN created_at > ${since} AND (${c.cancels(since)}) THEN -1 END), 0)`
      : `COUNT(CASE WHEN ${inside} THEN 1 END)`;
    return `${n} AS n${i}, MIN(CASE WHEN ${inside} THEN created_at END) AS oldest${i}`;
  }).join(', ') +
  ` FROM events e WHERE user_id = ?1 AND created_at > ?2 - ${LONGEST}`;

type Counts = Record<string, number | null>;

/** Whether the write takes a mark someone else owns away (see REMOVES_OTHERS). */
const REMOVES_OTHERS_MARK =
  "((?5 = 'remove' OR ?5 = 'move' AND ?6 = 'uploader') AND EXISTS (SELECT 1 FROM important_tags WHERE post_id = ?3 AND tag = ?4 AND user_id != ?1))";

const CAP_REACHED = COUNTERS.map((c, i) => {
  const reached = `n${i} + ${c.perEvent ? '?7' : '1'} > ${c.window.max}`;
  return c.counts === REMOVES_OTHERS
    ? `(${REMOVES_OTHERS_MARK} AND ${reached})`
    : reached;
}).join(' OR ');

function bindCheck(
  statement: D1PreparedStatement,
  c: WriteCheck,
  ...more: unknown[]
) {
  return statement.bind(
    c.userId,
    c.now,
    c.postId,
    c.tag,
    c.kind,
    c.slot ?? null,
    ...more,
  );
}

/**
 * The first statement of a write's batch. It fails, and with it the whole
 * batch, when one of the user's limits is reached: subtracting 1 from the
 * smallest integer but one overflows.
 */
export function limitGate(db: D1Database, c: WriteCheck): D1PreparedStatement {
  return bindCheck(
    db.prepare(
      `SELECT abs(-9223372036854775807 - (SELECT ${CAP_REACHED} FROM (${COUNTS_SQL})))`,
    ),
    c,
    c.events ?? 1,
  );
}

export function isGateError(error: unknown): boolean {
  return error instanceof Error && /integer overflow/.test(error.message);
}

function countsStatement(db: D1Database, c: WriteCheck) {
  return bindCheck(
    db.prepare(
      `SELECT *, ${REMOVES_OTHERS_MARK} AS removes_others FROM (${COUNTS_SQL})`,
    ),
    c,
  );
}

function overLimit(c: WriteCheck, counts: Counts): Refusal | null {
  const now = c.now;
  const i = COUNTERS.findIndex(
    (counter, j) =>
      (counts[`n${j}`] ?? 0) + (counter.perEvent ? (c.events ?? 1) : 1) >
        counter.window.max &&
      (counter.counts !== REMOVES_OTHERS || counts.removes_others === 1),
  );
  if (i < 0) return null;
  const {window} = COUNTERS[i];
  const oldest = counts[`oldest${i}`] ?? now;
  return {
    error: 'rate_limited',
    limit: window.name,
    retry_after: Math.max(1, oldest + window.seconds - now),
  };
}

/** Names the limit that stopped a write's batch. */
export async function limitReached(
  db: D1Database,
  c: WriteCheck,
): Promise<Refusal> {
  const counts = await countsStatement(db, c).first<Counts>();
  // The gate saw a limit; a second later a window may have moved on.
  return (
    overLimit(c, counts ?? {}) ?? {
      error: 'rate_limited',
      limit: ALL_WRITES[0].name,
      retry_after: 1,
    }
  );
}

export interface Preflight {
  refusal: Refusal | null;
  state: PostState;
  /** The last event on this tag of the post, for an add's undo. */
  last: MarkEvent | null;
}

/**
 * Counts the request and reads what a write needs first: whether it may run,
 * the post's marks and, for an add, the tag's last event. One batch. Admins
 * are not limited or counted.
 */
export async function preflight(
  db: D1Database,
  c: WriteCheck,
): Promise<Preflight> {
  const minute = Math.floor(c.now / 60);
  const day = Math.floor(c.now / 86400);
  const lastEvent = db
    .prepare(
      'SELECT * FROM events WHERE post_id = ? AND tag = ? ORDER BY id DESC LIMIT 1',
    )
    .bind(c.postId, c.tag);
  const checks = [
    // One row a day, so a refused request writes no new row.
    db
      .prepare(
        'INSERT INTO request_counts (user_id, day, minute, per_minute, per_day) VALUES (?1, ?2, ?3, 1, 1) ' +
          'ON CONFLICT (user_id, day) DO UPDATE SET ' +
          'per_minute = CASE WHEN minute = excluded.minute THEN per_minute + 1 ELSE 1 END, ' +
          'minute = excluded.minute, per_day = per_day + 1 ' +
          'WHERE per_day < ?5 AND (minute != excluded.minute OR per_minute < ?4) RETURNING per_minute',
      )
      .bind(c.userId, day, minute, REQUESTS_PER_MINUTE, REQUESTS_PER_DAY),
    db
      .prepare(
        'SELECT per_day FROM request_counts WHERE user_id = ? AND day = ?',
      )
      .bind(c.userId, day),
    db.prepare("SELECT value FROM settings WHERE key = 'writes_frozen'"),
    db
      .prepare(
        'SELECT reason, expires_at FROM blocks WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)',
      )
      .bind(c.userId, c.now),
    countsStatement(db, c),
  ];
  const [marks, ...rest] = await db.batch([
    stateStatement(db, c.postId),
    ...(c.kind === 'add' ? [lastEvent] : []),
    ...(c.isAdmin ? [] : checks),
  ]);
  const last =
    c.kind === 'add'
      ? ((rest.shift()!.results[0] as MarkEvent | undefined) ?? null)
      : null;
  const state = stateOf(c.postId, marks.results as Mark[]);
  const answer = (refusal: Refusal | null) => ({refusal, state, last});
  if (c.isAdmin) return answer(null);

  const [counted, requests, frozen, block, counts] = rest;
  if ((frozen.results[0] as {value?: string} | undefined)?.value === '1') {
    return answer({error: 'writes_frozen'});
  }
  const blocked = block.results[0] as
    {reason: string; expires_at: number | null} | undefined;
  if (blocked) return answer({error: 'blocked', ...blocked});
  if (counted.results.length === 0) {
    const perDay = (requests.results[0] as {per_day: number}).per_day;
    return answer(
      perDay >= REQUESTS_PER_DAY
        ? {
            error: 'rate_limited',
            limit: 'requests_per_day',
            retry_after: (day + 1) * 86400 - c.now,
          }
        : {
            error: 'rate_limited',
            limit: 'requests_per_minute',
            retry_after: (minute + 1) * 60 - c.now,
          },
    );
  }
  return answer(overLimit(c, counts.results[0] as Counts));
}

/** Run daily: request counts are needed for a day. */
export async function deleteOldRequestCounts(
  db: D1Database,
  now: number,
): Promise<void> {
  await db
    .prepare('DELETE FROM request_counts WHERE day < ?')
    .bind(Math.floor(now / 86400))
    .run();
}
