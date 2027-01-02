/**
 * @fileoverview The totals anyone may ask for: how many people take part, on
 * how many posts, with how many changes.
 *
 * Counting reads the whole table, and Cloudflare allows an account so many
 * rows a day, for every Worker together. So it is done once an hour however
 * many ask, and the numbers are kept in `settings`.
 */

const EVERY = 3600;
const KEY = 'stats';

/** What a user did of their own accord. A revert is an admin's. */
export const OWN = "cause != 'revert'";

export interface Totals {
  /** Who ever saved or uploaded groups. */
  people: number;
  /** Posts that have groups now. */
  posts: number;
  changes: number;
  saves: number;
  uploads: number;
}

/** Counts now. Two rows are read for each version there is. */
export async function countTotals(db: D1Database): Promise<Totals> {
  const [changes, posts] = await db.batch<Totals>([
    db.prepare(
      `SELECT COUNT(DISTINCT CASE WHEN ${OWN} THEN user_id END) AS people, COUNT(*) AS changes, ` +
        "COUNT(CASE cause WHEN 'save' THEN 1 END) AS saves, COUNT(CASE cause WHEN 'upload' THEN 1 END) AS uploads FROM versions",
    ),
    // The groups are the ones of the row with the highest version.
    db.prepare(
      "SELECT COUNT(*) AS posts FROM (SELECT groups, MAX(version) FROM versions WHERE version IS NOT NULL GROUP BY post_id) WHERE groups != '{}'",
    ),
  ]);
  return {...changes.results[0], ...posts.results[0]};
}

/** The totals, as they were within the last hour. */
export async function readStats(
  db: D1Database,
  now: number,
): Promise<Totals & {counted_at: number}> {
  const row = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind(KEY)
    .first<{value: string}>();
  const kept = row && (JSON.parse(row.value) as Totals & {counted_at: number});
  if (kept) {
    if (kept.counted_at > now - EVERY) return kept;
    // One of the requests that come now counts. The others get the old ones.
    const {meta} = await db
      .prepare(
        "UPDATE settings SET value = json_set(value, '$.counted_at', ?1) WHERE key = ?2 AND value ->> 'counted_at' = ?3",
      )
      .bind(now, KEY, kept.counted_at)
      .run();
    if (meta.changes === 0) return kept;
  }
  const stats = {...(await countTotals(db)), counted_at: now};
  await db
    .prepare('INSERT OR REPLACE INTO settings VALUES (?, ?)')
    .bind(KEY, JSON.stringify(stats))
    .run();
  return stats;
}
