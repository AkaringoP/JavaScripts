/**
 * @fileoverview Admin routes under /v1/admin (TASK.md, section 6): blocks,
 * the freeze, reverting a user's changes, and what the admin pages show.
 *
 * Every route needs an admin token issued in the last day. An older admin
 * token gets 401 fresh_token_required, and the script verifies again.
 */

import {Caller} from './auth';
import {LIMITS, MarkEvent, Slot, otherSlot} from './rules';

/**
 * Plan items one revert request applies: four statements each at most, and
 * a re-read for each that did not apply, so a request stays under the 50
 * queries a Worker may make.
 */
export const REVERT_PIECE = 8;
/** The events a revert of a user's changes puts back. */
const REVERTED_CAUSES = "('user', 'undo', 'admin', 'prune')";
const MAX_BLOCK_DAYS = 3650;
const REASON_MAX = 200;

type Json = Record<string, unknown>;

function json(body: unknown, status = 200): Response {
  return Response.json(body, {status});
}

function fail(status: number, error: string, extra: Json = {}): Response {
  return json({error, ...extra}, status);
}

function positiveInt(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isSafeInteger(n) && (n as number) > 0 ? (n as number) : null;
}

/** A mark as stored, or none. */
interface Row {
  slot: Slot;
  user_id: number;
  created_at: number;
}

/** One tag on one post that a revert would put back. */
export interface RevertItem {
  post_id: number;
  tag: string;
  /** The mark as the reverted user left it. */
  from: Row | null;
  /** The mark before the user's first change in the window. */
  to: Row | null;
  /** The user's first and last event on this tag in the window. */
  first_id: number;
  last_id: number;
}

export type RevertOutcome = 'reverted' | 'changed_since' | 'slots_full';

/** The mark just before an event happened. */
function before(e: MarkEvent): Row | null {
  switch (e.action) {
    case 'add':
      return null;
    case 'remove':
      return {
        slot: e.slot,
        user_id: e.mark_user_id,
        created_at: e.mark_created_at,
      };
    case 'move':
      return {
        slot: otherSlot(e.slot),
        user_id: e.mark_user_id,
        created_at: e.mark_created_at,
      };
  }
}

/** The mark just after an event happened. */
function after(e: MarkEvent): Row | null {
  switch (e.action) {
    case 'add':
      return {
        slot: e.slot,
        user_id: e.mark_user_id,
        created_at: e.mark_created_at,
      };
    case 'remove':
      return null;
    case 'move':
      return {slot: e.slot, user_id: e.user_id, created_at: e.mark_created_at};
  }
}

function sameRow(a: Row | null, b: Row | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.slot === b.slot &&
    a.user_id === b.user_id &&
    a.created_at === b.created_at
  );
}

/** Columns of an event the plan needs, under a prefix. */
const eventColumns = (alias: string) =>
  ['action', 'slot', 'user_id', 'mark_user_id', 'mark_created_at']
    .map(c => `${alias}.${c} AS ${alias}_${c}`)
    .join(', ');

type PlanRow = {
  post_id: number;
  tag: string;
  first_id: number;
  last_id: number;
  t_slot: Slot | null;
  t_user_id: number | null;
  t_created_at: number | null;
} & Record<string, unknown>;

/** The event under a prefix of a plan row, as much of it as the plan needs. */
function eventOf(row: PlanRow, alias: string): MarkEvent {
  const value = (c: string) => row[`${alias}_${c}`];
  return {
    action: value('action'),
    slot: value('slot'),
    user_id: value('user_id'),
    mark_user_id: value('mark_user_id'),
    mark_created_at: value('mark_created_at'),
  } as MarkEvent;
}

/**
 * The tags a revert of `userId`'s changes since `since` would touch, in the
 * order of the user's first change to each, after `cursor`. A tag is put
 * back only while its mark is still as the user left it; one that is in
 * another state now is left out and counted as skipped.
 */
export async function planRevert(
  db: D1Database,
  userId: number,
  since: number,
  cursor: number,
  limit: number,
): Promise<{
  items: RevertItem[];
  skipped: number;
  remaining: number;
  /** The first_id of the last tag looked at, to continue after. */
  cursor: number;
}> {
  const {results} = await db
    .prepare(
      `WITH mine AS (
         SELECT post_id, tag, MIN(id) AS first_id, MAX(id) AS last_id
         FROM events
         WHERE user_id = ?1 AND cause IN ${REVERTED_CAUSES} AND created_at >= ?2
         GROUP BY post_id, tag
       )
       SELECT m.post_id, m.tag, m.first_id, m.last_id, ${eventColumns('f')}, ${eventColumns('l')},
         t.slot AS t_slot, t.user_id AS t_user_id, t.created_at AS t_created_at
       FROM mine m
       JOIN events f ON f.id = m.first_id
       JOIN events l ON l.id = m.last_id
       LEFT JOIN important_tags t ON t.post_id = m.post_id AND t.tag = m.tag
       WHERE m.first_id > ?3 ORDER BY m.first_id`,
    )
    .bind(userId, since, cursor)
    .all<PlanRow>();

  const changed = results
    .map(row => ({
      item: {
        post_id: row.post_id,
        tag: row.tag,
        from: after(eventOf(row, 'l')),
        to: before(eventOf(row, 'f')),
        first_id: row.first_id,
        last_id: row.last_id,
      },
      current:
        row.t_slot === null
          ? null
          : {
              slot: row.t_slot,
              user_id: row.t_user_id!,
              created_at: row.t_created_at!,
            },
    }))
    .filter(({item}) => !sameRow(item.from, item.to));
  const open = changed
    .filter(({item, current}) => sameRow(current, item.from))
    .map(({item}) => item);
  const page = open.slice(0, limit);
  return {
    items: page,
    skipped: changed.length - open.length,
    remaining: open.length - page.length,
    cursor: page.length > 0 ? page[page.length - 1].first_id : cursor,
  };
}

const EVENT_COLUMNS =
  'post_id, tag, slot, action, cause, user_id, mark_user_id, mark_created_at, created_at';

/**
 * Statements that put one tag back. The current row must still be exactly
 * as the reverted user left it, and the old mark must fit its slot, or
 * nothing changes. Events are written under the same conditions.
 */
function revertStatements(
  db: D1Database,
  item: RevertItem,
  adminId: number,
  now: number,
): {statements: D1PreparedStatement[]; deleteAt: number; insertAt: number} {
  const {post_id: postId, tag, from, to} = item;
  const statements: D1PreparedStatement[] = [];
  let deleteAt = -1;
  let insertAt = -1;

  if (from !== null) {
    // Removing `from` may free the slot `to` needs; otherwise `to` must fit.
    const newSlot = to !== null && to.slot !== from.slot ? to.slot : null;
    const where =
      'post_id = ?1 AND tag = ?2 AND slot = ?3 AND user_id = ?4 AND created_at = ?5 ' +
      'AND (?6 IS NULL OR (SELECT COUNT(*) FROM important_tags WHERE post_id = ?1 AND slot = ?6) < ?7)';
    const params = [
      postId,
      tag,
      from.slot,
      from.user_id,
      from.created_at,
      newSlot,
      newSlot === null ? null : LIMITS[newSlot],
    ];
    statements.push(
      db
        .prepare(
          `INSERT INTO events (${EVENT_COLUMNS}) SELECT post_id, tag, slot, 'remove', 'revert', ?8, user_id, created_at, ?9 FROM important_tags WHERE ${where}`,
        )
        .bind(...params, adminId, now),
    );
    deleteAt = statements.length;
    statements.push(
      db.prepare(`DELETE FROM important_tags WHERE ${where}`).bind(...params),
    );
  }

  if (to !== null) {
    insertAt = statements.length;
    statements.push(
      db
        .prepare(
          'INSERT INTO important_tags (post_id, tag, slot, user_id, created_at) ' +
            'SELECT ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM important_tags WHERE post_id = ?1 AND tag = ?2) ' +
            'AND (SELECT COUNT(*) FROM important_tags WHERE post_id = ?1 AND slot = ?3) < ?6',
        )
        .bind(postId, tag, to.slot, to.user_id, to.created_at, LIMITS[to.slot]),
      db
        .prepare(
          `INSERT INTO events (${EVENT_COLUMNS}) SELECT post_id, tag, slot, 'add', 'revert', ?6, user_id, created_at, ?7 FROM important_tags ` +
            'WHERE post_id = ?1 AND tag = ?2 AND slot = ?3 AND user_id = ?4 AND created_at = ?5 AND changes() = 1',
        )
        .bind(postId, tag, to.slot, to.user_id, to.created_at, adminId, now),
    );
  }
  return {statements, deleteAt, insertAt};
}

/**
 * Applies one piece of a revert plan in a single batch. Marks that only go
 * away are removed first, so the slots they free are there for the rest.
 */
export async function applyRevert(
  db: D1Database,
  items: readonly RevertItem[],
  adminId: number,
  now: number,
): Promise<Array<RevertItem & {outcome: RevertOutcome}>> {
  const parts = items.map(item => revertStatements(db, item, adminId, now));
  const order = [true, false].flatMap(removal =>
    items.flatMap((item, i) => ((item.to === null) === removal ? [i] : [])),
  );
  const offsets = new Map(
    order.map((i, k) => [
      i,
      order.slice(0, k).reduce((n, j) => n + parts[j].statements.length, 0),
    ]),
  );
  const all = order.flatMap(i => parts[i].statements);
  const results = all.length > 0 ? await db.batch(all) : [];

  const outcomes = await Promise.all(
    items.map(async (item, i) => {
      const {deleteAt, insertAt} = parts[i];
      const changed = (at: number) =>
        at < 0 || results[offsets.get(i)! + at].meta.changes === 1;
      if (changed(deleteAt) && changed(insertAt)) {
        return {...item, outcome: 'reverted' as const};
      }
      const current = await db
        .prepare(
          'SELECT slot, user_id, created_at FROM important_tags WHERE post_id = ? AND tag = ?',
        )
        .bind(item.post_id, item.tag)
        .first<Row>();
      const outcome: RevertOutcome = sameRow(current ?? null, item.from)
        ? 'slots_full'
        : 'changed_since';
      return {...item, outcome};
    }),
  );
  return outcomes;
}

/**
 * The last id before `since`, or 0. Ids rise with time, so this walks back
 * from the newest row and stops at the first older one; queries for the
 * period then read only its rows, by id.
 */
async function idsBefore(db: D1Database, since: number) {
  const [events, auth] = await db.batch<{id: number}>(
    ['events', 'auth_events'].map(table =>
      db
        .prepare(
          `SELECT id FROM ${table} WHERE created_at < ? ORDER BY id DESC LIMIT 1`,
        )
        .bind(since),
    ),
  );
  return {
    events: events.results[0]?.id ?? 0,
    auth: auth.results[0]?.id ?? 0,
  };
}

async function overview(db: D1Database, days: number, now: number) {
  const since = now - days * 86400;
  const after = await idsBefore(db, since);
  const [daily, auth, writers, removers, posts, blocks, frozen] =
    await db.batch([
      db
        .prepare(
          `SELECT date(created_at, 'unixepoch') AS day,
           SUM(action = 'add') AS adds,
           SUM(action = 'remove') AS removes,
           SUM(action = 'move') AS moves,
           SUM(action = 'remove' AND cause IN ('user', 'admin') AND mark_user_id != user_id) AS others_removed
         FROM events NOT INDEXED WHERE id > ? AND created_at >= ? GROUP BY day ORDER BY day DESC`,
        )
        .bind(after.events, since),
      db
        .prepare(
          `SELECT date(created_at, 'unixepoch') AS day, outcome, COUNT(*) AS n
         FROM auth_events NOT INDEXED WHERE id > ? AND created_at >= ? GROUP BY day, outcome ORDER BY day DESC, n DESC`,
        )
        .bind(after.auth, since),
      db
        .prepare(
          `SELECT user_id, COUNT(*) AS n FROM events NOT INDEXED
         WHERE id > ? AND created_at >= ? AND cause IN ('user', 'undo') GROUP BY user_id ORDER BY n DESC LIMIT 10`,
        )
        .bind(after.events, since),
      db
        .prepare(
          `SELECT user_id, COUNT(*) AS n FROM events NOT INDEXED
         WHERE id > ? AND created_at >= ? AND action = 'remove' AND cause IN ('user', 'admin') AND mark_user_id != user_id
         GROUP BY user_id ORDER BY n DESC LIMIT 10`,
        )
        .bind(after.events, since),
      db
        .prepare(
          `SELECT post_id, COUNT(*) AS n FROM events NOT INDEXED WHERE id > ? AND created_at >= ?
         GROUP BY post_id ORDER BY n DESC LIMIT 10`,
        )
        .bind(after.events, since),
      db
        .prepare(
          'SELECT * FROM blocks WHERE expires_at IS NULL OR expires_at > ? ORDER BY created_at DESC',
        )
        .bind(now),
      db.prepare("SELECT value FROM settings WHERE key = 'writes_frozen'"),
    ]);
  return {
    days,
    frozen: (frozen.results[0] as {value?: string} | undefined)?.value === '1',
    daily: daily.results,
    auth: auth.results,
    top_writers: writers.results,
    top_removers: removers.results,
    busiest_posts: posts.results,
    blocks: blocks.results,
  };
}

async function userDetail(db: D1Database, userId: number, now: number) {
  const week = now - 7 * 86400;
  const [counts, recent, block] = await db.batch([
    db
      .prepare(
        `SELECT COUNT(*) AS events,
           SUM(created_at >= ?2) AS events_7d,
           SUM(action = 'add' AND cause != 'prune') AS adds,
           SUM(action = 'remove' AND cause IN ('user', 'admin')) AS removes,
           SUM(action = 'remove' AND cause IN ('user', 'admin') AND mark_user_id != user_id) AS others_removed
         FROM events WHERE user_id = ?1`,
      )
      .bind(userId, week),
    db
      .prepare(
        'SELECT * FROM events WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 50',
      )
      .bind(userId),
    db
      .prepare(
        'SELECT * FROM blocks WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)',
      )
      .bind(userId, now),
  ]);
  return {
    user_id: userId,
    counts: counts.results[0],
    recent: recent.results,
    block: block.results[0] ?? null,
  };
}

/**
 * Handles /v1/admin/... Returns null when the path is not an admin route.
 */
export async function handleAdmin(
  request: Request,
  db: D1Database,
  who: Caller | null,
  url: URL,
  body: Json,
  now: number,
  admins: ReadonlySet<number>,
): Promise<Response | null> {
  if (!url.pathname.startsWith('/v1/admin/')) return null;
  if (who === null) return fail(401, 'unauthorized');
  if (!who.isAdmin) return fail(403, 'not_admin');
  if (!who.freshAdmin) return fail(401, 'fresh_token_required');

  const path = url.pathname.slice('/v1/admin'.length);
  const route = `${request.method} ${path.replace(/\/\d{1,10}(?=\/|$)/g, '/:id')}`;
  const id = positiveInt(/\/(\d{1,10})(?=\/|$)/.exec(path)?.[1]);
  if (route.includes(':id') && id === null) return fail(400, 'invalid_request');

  switch (route) {
    case 'GET /overview': {
      const days = Math.min(90, positiveInt(url.searchParams.get('days')) ?? 7);
      return json(await overview(db, days, now));
    }
    case 'GET /users/:id':
      return json(await userDetail(db, id!, now));
    case 'GET /posts/:id/events': {
      const {results} = await db
        .prepare(
          'SELECT * FROM events WHERE post_id = ? ORDER BY id DESC LIMIT 200',
        )
        .bind(id)
        .all<MarkEvent>();
      return json(results);
    }
    case 'POST /blocks': {
      const userId = positiveInt(body.user_id);
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      const days =
        body.days === undefined || body.days === null
          ? null
          : positiveInt(body.days);
      if (
        userId === null ||
        reason === '' ||
        reason.length > REASON_MAX ||
        (days !== null && days > MAX_BLOCK_DAYS) ||
        (body.days !== undefined && body.days !== null && days === null)
      ) {
        return fail(400, 'invalid_request');
      }
      // A blocked admin could not verify again and would be locked out.
      if (admins.has(userId)) return fail(400, 'cannot_block_admin');
      const block = {
        user_id: userId,
        reason,
        created_by: who.userId,
        created_at: now,
        expires_at: days === null ? null : now + days * 86400,
      };
      await db
        .prepare(
          'INSERT OR REPLACE INTO blocks (user_id, reason, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
        )
        .bind(
          block.user_id,
          block.reason,
          block.created_by,
          block.created_at,
          block.expires_at,
        )
        .run();
      return json(block);
    }
    case 'DELETE /blocks/:id': {
      const res = await db
        .prepare('DELETE FROM blocks WHERE user_id = ?')
        .bind(id)
        .run();
      return json({user_id: id, removed: res.meta.changes === 1});
    }
    case 'POST /freeze': {
      if (typeof body.on !== 'boolean') return fail(400, 'invalid_request');
      await (body.on
        ? db
            .prepare(
              "INSERT OR REPLACE INTO settings VALUES ('writes_frozen', '1')",
            )
            .run()
        : db.prepare("DELETE FROM settings WHERE key = 'writes_frozen'").run());
      return json({frozen: body.on});
    }
    case 'POST /reverts': {
      const userId = positiveInt(body.user_id);
      const since = Number.isSafeInteger(body.since)
        ? (body.since as number)
        : null;
      const cursor = Number.isSafeInteger(body.cursor)
        ? (body.cursor as number)
        : 0;
      if (userId === null || since === null)
        return fail(400, 'invalid_request');
      if (body.dry_run === true) {
        const plan = await planRevert(db, userId, since, 0, 1000);
        return json({
          dry_run: true,
          items: plan.items,
          skipped: plan.skipped,
          more: plan.remaining,
        });
      }
      const plan = await planRevert(db, userId, since, cursor, REVERT_PIECE);
      const done = await applyRevert(db, plan.items, who.userId, now);
      return json({
        items: done,
        skipped: plan.skipped,
        remaining: plan.remaining,
        cursor: plan.remaining > 0 ? plan.cursor : null,
      });
    }
    default:
      return fail(404, 'not_found');
  }
}
