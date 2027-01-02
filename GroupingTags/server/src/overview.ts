/**
 * @fileoverview The numbers of the admin page: how many people take part, and
 * what they do. Everything is counted from the changes themselves. Who only
 * looks at groups is not known here.
 */

const DAY = 86_400;
const MAX_DAYS = 90;
const TOP = 10;
const LATEST = 50;
/** The newest changes the latest ones are made from: a user's uploads of a day. */
const LATEST_FROM = 5000;

/** What a user did of their own accord. A revert is an admin's. */
const OWN = "cause != 'revert'";

/** The days asked for, 7 when not said. */
export function daysOf(text: string | null): number {
  const days = Number(text ?? 7);
  return Number.isInteger(days) && days > 0 ? Math.min(days, MAX_DAYS) : 7;
}

/**
 * The changes of the last days, in UTC and with today as the last one.
 *
 * The totals read the whole table, twice. That is for a page only admins open.
 */
export async function overview(
  db: D1Database,
  days: number,
  now: number,
): Promise<object> {
  const since = (Math.floor(now / DAY) - days + 1) * DAY;
  // Ids grow with the time, so the days are the end of the table. An index
  // on the time would be one more row to write for every change.
  const last = await db
    .prepare(
      'SELECT id FROM versions WHERE created_at < ? ORDER BY id DESC LIMIT 1',
    )
    .bind(since)
    .first<{id: number}>();
  const after = last?.id ?? 0;
  const inDays = 'FROM versions NOT INDEXED WHERE id > ?1';

  const [
    total,
    groups,
    period,
    newcomers,
    daily,
    users,
    posts,
    latest,
    frozen,
  ] = await db.batch([
    db.prepare(
      'SELECT COUNT(*) AS changes, ' +
        `COUNT(DISTINCT CASE WHEN ${OWN} THEN user_id END) AS people FROM versions`,
    ),
    // The groups are the ones of the row with the highest version.
    db.prepare(
      "SELECT COUNT(*) AS posts FROM (SELECT groups, MAX(version) FROM versions WHERE version IS NOT NULL GROUP BY post_id) WHERE groups != '{}'",
    ),
    db
      .prepare(
        `SELECT COUNT(*) AS changes, COUNT(DISTINCT CASE WHEN ${OWN} THEN user_id END) AS people, ` +
          `COUNT(DISTINCT CASE WHEN version IS NOT NULL THEN post_id END) AS posts ${inDays}`,
      )
      .bind(after),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM (SELECT DISTINCT user_id ${inDays} AND ${OWN}) u WHERE NOT EXISTS ` +
          "(SELECT 1 FROM versions v WHERE v.user_id = u.user_id AND v.cause IN ('save', 'upload') AND v.created_at < ?2)",
      )
      .bind(after, since),
    db
      .prepare(
        "SELECT date(created_at, 'unixepoch') AS day, SUM(cause = 'save') AS saves, " +
          "SUM(cause = 'upload') AS uploads, SUM(cause = 'revert') AS reverts, " +
          `COUNT(DISTINCT CASE WHEN ${OWN} THEN user_id END) AS people ` +
          `${inDays} GROUP BY day ORDER BY day DESC`,
      )
      .bind(after),
    db
      .prepare(
        "SELECT user_id, SUM(cause = 'save') AS saves, SUM(cause = 'upload') AS uploads " +
          `${inDays} AND ${OWN} GROUP BY user_id ORDER BY COUNT(*) DESC, user_id LIMIT ${TOP}`,
      )
      .bind(after),
    db
      .prepare(
        'SELECT post_id, COUNT(*) AS changes, COUNT(DISTINCT user_id) AS people ' +
          `${inDays} AND version IS NOT NULL GROUP BY post_id ORDER BY changes DESC, post_id DESC LIMIT ${TOP}`,
      )
      .bind(after),
    // Uploads and reverts come by the hundred: one line a user and day.
    db.prepare(
      'SELECT MAX(id) AS id, MAX(post_id) AS post_id, COUNT(*) AS posts, user_id, cause, MAX(created_at) AS created_at ' +
        `FROM (SELECT * FROM versions ORDER BY id DESC LIMIT ${LATEST_FROM}) ` +
        `GROUP BY user_id, cause, CASE cause WHEN 'save' THEN id ELSE created_at / ${DAY} END ` +
        `ORDER BY 1 DESC LIMIT ${LATEST}`,
    ),
    db.prepare("SELECT value FROM settings WHERE key = 'writes_frozen'"),
  ]);

  const first = (result: D1Result) => result.results[0] as object;
  return {
    days,
    frozen: frozen.results.length > 0,
    total: {...first(total), ...first(groups)},
    period: {
      ...first(period),
      newcomers: (first(newcomers) as {n: number}).n,
    },
    daily: daily.results,
    top_users: users.results,
    top_posts: posts.results,
    latest: latest.results,
  };
}
