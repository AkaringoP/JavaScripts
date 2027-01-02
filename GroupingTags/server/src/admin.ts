/**
 * @fileoverview Admin routes under /v1/admin: what a user did, taking it
 * back, the freeze, and the numbers of the admin page. Blocks are set on the admin page of
 * HighlightImportantTags, for both scripts.
 */

import {mergeGroups, sameGroups} from '../../src/core/merge';
import {checkSize, groupsFrom} from '../../src/core/rules';
import {Json, fail, idOf} from './http';
import {Caller} from './identity';
import {daysOf, overview} from './overview';
import {isVersionTaken} from './store';

/** How many posts one request takes back. */
export const REVERT_PIECE = 50;
const VERSIONS_PAGE = 100;
/** How often a piece is planned again when others save one of its posts. */
const TRIES = 3;

interface Row {
  post_id: number;
  version: number;
  user_id: number;
  cause: string;
  groups: string;
  created_at: number;
}

/** The changes of a user that a revert takes back: not an admin's reverts. */
const REVERTED =
  "user_id = ? AND cause IN ('save', 'upload') AND version IS NOT NULL AND created_at >= ?";

async function postsToRevert(
  db: D1Database,
  userId: number,
  since: number,
  cursor: number,
): Promise<{ids: number[]; hasMore: boolean}> {
  const {results} = await db
    .prepare(
      `SELECT DISTINCT post_id FROM versions WHERE ${REVERTED} AND post_id > ? ORDER BY post_id LIMIT ?`,
    )
    .bind(userId, since, cursor, REVERT_PIECE + 1)
    .all<{post_id: number}>();
  const ids = results.map(row => row.post_id);
  return {
    ids: ids.slice(0, REVERT_PIECE),
    hasMore: ids.length > REVERT_PIECE,
  };
}

/** The versions to write, and the posts whose groups would not fit. */
interface Plan {
  posts: Array<{p: number; v: number; g: string}>;
  tooLarge: number[];
}

/** The ids of the posts that changed, and of those that could not. */
interface Done {
  posts: number[];
  tooLarge: number[];
}

/**
 * The next version of each post without the user's changes: from the newest
 * change to the oldest, each is merged the other way round, so that what
 * others did later stays.
 */
async function planRevert(
  db: D1Database,
  userId: number,
  since: number,
  ids: number[],
): Promise<Plan> {
  const {results} = await db
    .prepare(
      'SELECT v.post_id, v.version, v.user_id, v.cause, v.groups, v.created_at ' +
        'FROM json_each(?) j CROSS JOIN versions v ON v.post_id = j.value ' +
        'WHERE v.version IS NOT NULL ORDER BY v.post_id, v.version',
    )
    .bind(JSON.stringify(ids))
    .all<Row>();
  const plan: Plan = {posts: [], tooLarge: []};
  for (const id of ids) {
    const rows = results.filter(row => row.post_id === id);
    const newest = rows[rows.length - 1];
    const before = groupsFrom(newest.groups);
    let groups = before;
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      const isTheirs =
        row.user_id === userId &&
        row.cause !== 'revert' &&
        row.created_at >= since;
      if (!isTheirs) continue;
      groups = mergeGroups(
        groupsFrom(row.groups),
        groupsFrom(rows[i - 1]?.groups),
        groups,
      );
    }
    if (sameGroups(groups, before)) continue;
    // With what others added since, the groups can be more than a post may
    // have. No browser would read them.
    const checked = checkSize(groups);
    if (!checked.ok) plan.tooLarge.push(id);
    else plan.posts.push({p: id, v: newest.version + 1, g: checked.text});
  }
  return plan;
}

/** Reverts one piece; null if busy. */
async function revertPiece(
  db: D1Database,
  adminId: number,
  userId: number,
  since: number,
  ids: number[],
  now: number,
): Promise<Done | null> {
  for (let i = 0; i < TRIES; i++) {
    const {posts: planned, tooLarge} = await planRevert(db, userId, since, ids);
    if (planned.length === 0) return {posts: [], tooLarge};
    try {
      await db
        .prepare(
          'INSERT INTO versions (post_id, version, user_id, cause, groups, created_at) ' +
            "SELECT value ->> 'p', value ->> 'v', ?2, 'revert', value ->> 'g', ?3 FROM json_each(?1)",
        )
        .bind(JSON.stringify(planned), adminId, now)
        .run();
      return {posts: planned.map(({p}) => p), tooLarge};
    } catch (error) {
      if (!isVersionTaken(error)) throw error;
    }
  }
  return null;
}

async function handleRevert(
  db: D1Database,
  adminId: number,
  body: Json,
  now: number,
): Promise<Response> {
  const userId = idOf(body.user_id);
  const {since, cursor = 0} = body;
  if (
    userId === null ||
    !Number.isSafeInteger(since) ||
    !Number.isSafeInteger(cursor)
  ) {
    return fail(400, 'invalid_request');
  }
  const from = since as number;
  const {ids, hasMore} = await postsToRevert(
    db,
    userId,
    from,
    cursor as number,
  );
  const isDryRun = body.dry_run === true;
  let done: Done | null = {posts: [], tooLarge: []};
  if (ids.length > 0 && isDryRun) {
    const plan = await planRevert(db, userId, from, ids);
    done = {posts: plan.posts.map(({p}) => p), tooLarge: plan.tooLarge};
  } else if (ids.length > 0) {
    done = await revertPiece(db, adminId, userId, from, ids, now);
  }
  if (done === null) return fail(503, 'busy');
  const reverted = done.posts;
  return Response.json({
    dry_run: isDryRun,
    posts: reverted,
    too_large: done.tooLarge,
    unchanged: ids.filter(id => !reverted.includes(id)),
    cursor: hasMore ? ids[ids.length - 1] : null,
  });
}

async function userVersions(
  db: D1Database,
  userId: number,
  before: number | null,
): Promise<Response> {
  const {results} = await db
    .prepare(
      'SELECT id, post_id, version, cause, created_at FROM versions ' +
        'WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT ?',
    )
    .bind(userId, before ?? Number.MAX_SAFE_INTEGER, VERSIONS_PAGE)
    .all();
  return Response.json(results);
}

async function setFreeze(db: D1Database, body: Json): Promise<Response> {
  if (typeof body.on !== 'boolean') return fail(400, 'invalid_request');
  await db
    .prepare(
      body.on
        ? "INSERT OR REPLACE INTO settings VALUES ('writes_frozen', '1')"
        : "DELETE FROM settings WHERE key = 'writes_frozen'",
    )
    .run();
  return Response.json({frozen: body.on});
}

const USER_VERSIONS = /^\/v1\/admin\/users\/(\d{1,10})\/versions$/;

export async function handleAdmin(
  method: string,
  url: URL,
  db: D1Database,
  who: Caller | null | 'unavailable',
  body: Json,
  now: number,
): Promise<Response> {
  if (who === 'unavailable') return fail(503, 'auth_unavailable');
  if (who === null) return fail(401, 'unauthorized');
  if (!who.isAdmin) return fail(403, 'not_admin');
  if (!who.freshAdmin) return fail(401, 'fresh_token_required');

  const user = USER_VERSIONS.exec(url.pathname);
  if (method === 'GET' && user !== null) {
    const before = idOf(Number(url.searchParams.get('before')));
    return userVersions(db, Number(user[1]), before);
  }
  switch (`${method} ${url.pathname}`) {
    case 'GET /v1/admin/overview': {
      const days = daysOf(url.searchParams.get('days'));
      return Response.json(await overview(db, days, now));
    }
    case 'POST /v1/admin/reverts':
      return handleRevert(db, who.userId, body, now);
    case 'POST /v1/admin/freeze':
      return setFreeze(db, body);
    default:
      return fail(404, 'not_found');
  }
}
