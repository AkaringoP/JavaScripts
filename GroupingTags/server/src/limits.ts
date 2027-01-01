/**
 * @fileoverview What may stop a write besides a block: a freeze, the number
 * of a user's requests, saves and uploads, and the uploads of everyone
 * together.
 */

import {LIMITS} from '../../src/core/rules';

export const REQUESTS_PER_MINUTE = 30;
export const REQUESTS_PER_DAY = 1000;
export const SAVES = [
  {name: 'saves_per_10_minutes', max: 30, seconds: 600},
  {name: 'saves_per_day', max: 300, seconds: 86400},
] as const;
export const UPLOADS_PER_DAY = LIMITS.uploadsPerDay;
/**
 * Of all users. Past 100,000 written rows a day every query of the Cloudflare
 * account fails until midnight UTC, those of hit-api too. An upload writes
 * three rows a post.
 */
export const ALL_UPLOADS_PER_DAY = 20_000;
/** The row of `usage` that counts for everyone. */
const EVERYONE = 0;

export type Refusal =
  | {error: 'writes_frozen'}
  | {error: 'rate_limited'; limit: string; retry_after: number};

export interface Writer {
  userId: number;
  /** An admin with a fresh token: no limits, and a freeze does not stop them. */
  isAdmin: boolean;
}

const dayOf = (now: number) => Math.floor(now / 86400);
const untilTomorrow = (now: number) => (dayOf(now) + 1) * 86400 - now;

/**
 * Counts the request, says whether it may go on, and runs the statements the
 * write reads first, all in one batch.
 */
export async function preflight(
  db: D1Database,
  who: Writer,
  now: number,
  reads: D1PreparedStatement[] = [],
): Promise<{refusal: Refusal | null; results: D1Result[]}> {
  if (who.isAdmin) {
    const results = reads.length === 0 ? [] : await db.batch(reads);
    return {refusal: null, results};
  }
  const minute = Math.floor(now / 60);
  const [counted, requests, frozen, ...results] = await db.batch([
    // One row a day, so a refused request writes no new row.
    db
      .prepare(
        'INSERT INTO usage (user_id, day, minute, per_minute, requests, uploads) VALUES (?1, ?2, ?3, 1, 1, 0) ' +
          'ON CONFLICT (user_id, day) DO UPDATE SET ' +
          'per_minute = CASE WHEN minute = excluded.minute THEN per_minute + 1 ELSE 1 END, ' +
          'minute = excluded.minute, requests = requests + 1 ' +
          'WHERE requests < ?5 AND (minute != excluded.minute OR per_minute < ?4) RETURNING requests',
      )
      .bind(
        who.userId,
        dayOf(now),
        minute,
        REQUESTS_PER_MINUTE,
        REQUESTS_PER_DAY,
      ),
    db
      .prepare('SELECT requests FROM usage WHERE user_id = ? AND day = ?')
      .bind(who.userId, dayOf(now)),
    db.prepare("SELECT value FROM settings WHERE key = 'writes_frozen'"),
    ...reads,
  ]);
  const refuse = (refusal: Refusal) => ({refusal, results});
  if (frozen.results.length > 0) return refuse({error: 'writes_frozen'});
  if (counted.results.length > 0) return {refusal: null, results};
  const today = (requests.results[0] as {requests: number}).requests;
  return refuse(
    today >= REQUESTS_PER_DAY
      ? {
          error: 'rate_limited',
          limit: 'requests_per_day',
          retry_after: untilTomorrow(now),
        }
      : {
          error: 'rate_limited',
          limit: 'requests_per_minute',
          retry_after: (minute + 1) * 60 - now,
        },
  );
}

/**
 * SQL that is true while the user may save. It is a condition of the save's
 * own INSERT, so that requests sent together cannot pass the limits.
 */
export function maySaveSql(user: string, now: string): string {
  return SAVES.map(
    ({max, seconds}) =>
      `(SELECT COUNT(*) FROM versions WHERE user_id = ${user} AND cause = 'save' AND created_at > ${now} - ${seconds}) < ${max}`,
  ).join(' AND ');
}

/** Names the limit that stopped a save. */
export async function saveLimitReached(
  db: D1Database,
  userId: number,
  now: number,
): Promise<Refusal> {
  const counts = await db.batch<{n: number; oldest: number | null}>(
    SAVES.map(({seconds}) =>
      db
        .prepare(
          "SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM versions WHERE user_id = ? AND cause = 'save' AND created_at > ?",
        )
        .bind(userId, now - seconds),
    ),
  );
  // The longest one that is reached: it is the one to wait for.
  const i = SAVES.findLastIndex(
    ({max}, j) => (counts[j].results[0]?.n ?? 0) >= max,
  );
  const {name, seconds} = SAVES[Math.max(i, 0)];
  const oldest = counts[Math.max(i, 0)].results[0]?.oldest ?? now;
  return {
    error: 'rate_limited',
    limit: name,
    retry_after: Math.max(1, oldest + seconds - now),
  };
}

/**
 * Takes `posts` from what may be uploaded today, by the user and by everyone,
 * or from neither. An admin's uploads count for everyone only.
 */
export async function takeUploads(
  db: D1Database,
  who: Writer,
  posts: number,
  now: number,
): Promise<Refusal | null> {
  const day = dayOf(now);
  const own =
    '(SELECT uploads FROM usage WHERE user_id = ?1 AND day = ?2) + ?3 <= ?4';
  const forAll = db
    .prepare(
      'INSERT INTO usage (user_id, day, minute, per_minute, requests, uploads) ' +
        `SELECT ${EVERYONE}, ?2, 0, 0, 0, ?3 WHERE ?6 OR ${own} ` +
        'ON CONFLICT (user_id, day) DO UPDATE SET uploads = uploads + excluded.uploads ' +
        'WHERE uploads + excluded.uploads <= ?5',
    )
    .bind(
      who.userId,
      day,
      posts,
      UPLOADS_PER_DAY,
      ALL_UPLOADS_PER_DAY,
      who.isAdmin ? 1 : 0,
    );
  if (who.isAdmin) {
    const {meta} = await forAll.run();
    return meta.changes === 1 ? null : tooManyUploads(false, now);
  }
  const [all, , used] = await db.batch<{uploads: number}>([
    forAll,
    // Under the condition that the statement before it took them.
    db
      .prepare(
        'UPDATE usage SET uploads = uploads + ? WHERE user_id = ? AND day = ? AND changes() = 1',
      )
      .bind(posts, who.userId, day),
    db
      .prepare('SELECT uploads FROM usage WHERE user_id = ? AND day = ?')
      .bind(who.userId, day),
  ]);
  return all.meta.changes === 1
    ? null
    : tooManyUploads(used.results[0].uploads + posts > UPLOADS_PER_DAY, now);
}

function tooManyUploads(isOwn: boolean, now: number): Refusal {
  return {
    error: 'rate_limited',
    limit: isOwn ? 'uploads_per_day' : 'all_uploads_per_day',
    retry_after: untilTomorrow(now),
  };
}

/** Run daily: the counts are needed for a day. */
export async function deleteOldUsage(
  db: D1Database,
  now: number,
): Promise<void> {
  await db.prepare('DELETE FROM usage WHERE day < ?').bind(dayOf(now)).run();
}
