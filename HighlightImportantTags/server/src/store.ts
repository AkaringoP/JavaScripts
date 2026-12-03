/**
 * @fileoverview Reads and writes marks in D1.
 *
 * Each write is one `db.batch()`, which D1 runs as one transaction. Every
 * statement that changes something carries its own condition, so a check
 * made in an earlier call cannot go stale, and its history event is written
 * under the same condition.
 */

import {
  ErrorCode,
  LIMITS,
  Mark,
  MarkEvent,
  Post,
  Slot,
  checkAdd,
  checkMove,
  checkReplace,
  isValidTag,
  mergeHistory,
  otherSlot,
  staleCommunityTags,
  undoMark,
  HistoryEntry,
} from './rules';

export interface PostState {
  post_id: number;
  tags: Mark[];
  limits: typeof LIMITS;
}

export type WriteResult =
  | {ok: true; state: PostState}
  | {ok: false; error: ErrorCode; state: PostState};

const STATE_SQL =
  'SELECT tag, slot, user_id, created_at FROM important_tags ' +
  'WHERE post_id = ? ORDER BY created_at, tag';

const EVENT_COLUMNS =
  'post_id, tag, slot, action, cause, user_id, mark_user_id, ' +
  'mark_created_at, created_at';

/** How many recent events the history is merged from. */
const HISTORY_SCAN = 200;

export function stateOf(postId: number, rows: Mark[]): PostState {
  return {post_id: postId, tags: rows, limits: LIMITS};
}

export function stateStatement(
  db: D1Database,
  postId: number,
): D1PreparedStatement {
  return db.prepare(STATE_SQL).bind(postId);
}

/**
 * Runs a write's statements after the limit gate, if there is one, and
 * returns their results without the gate's.
 */
async function runWrite<T>(
  db: D1Database,
  gate: D1PreparedStatement | undefined,
  statements: D1PreparedStatement[],
): Promise<Array<D1Result<T>>> {
  const results = await db.batch<T>(
    gate === undefined ? statements : [gate, ...statements],
  );
  return gate === undefined ? results : results.slice(1);
}

export async function readState(
  db: D1Database,
  postId: number,
): Promise<PostState> {
  const {results} = await stateStatement(db, postId).all<Mark>();
  return stateOf(postId, results);
}

export async function readHistory(
  db: D1Database,
  postId: number,
  limit = 50,
): Promise<HistoryEntry[]> {
  const {results} = await db
    .prepare(
      `SELECT * FROM (SELECT * FROM events WHERE post_id = ? ORDER BY id DESC LIMIT ${HISTORY_SCAN}) ORDER BY id`,
    )
    .bind(postId)
    .all<MarkEvent>();
  return mergeHistory(results).slice(0, limit);
}

async function failure(
  db: D1Database,
  postId: number,
  error: ErrorCode,
): Promise<WriteResult> {
  return {ok: false, error, state: await readState(db, postId)};
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Error && /UNIQUE constraint failed/.test(error.message)
  );
}

/**
 * Removes stale community marks, logging each as a `prune` by the user whose
 * add caused it, so a revert of that user puts them back.
 */
function pruneStatements(
  db: D1Database,
  postId: number,
  tags: readonly string[],
  actorId: number,
  now: number,
): D1PreparedStatement[] {
  if (tags.length === 0) return [];
  const where = `post_id = ? AND slot = 'community' AND tag IN (${tags.map(() => '?').join(', ')})`;
  return [
    db
      .prepare(
        `INSERT INTO events (${EVENT_COLUMNS}) SELECT post_id, tag, slot, 'remove', 'prune', ?, user_id, created_at, ? FROM important_tags WHERE ${where}`,
      )
      .bind(actorId, now, postId, ...tags),
    db
      .prepare(`DELETE FROM important_tags WHERE ${where}`)
      .bind(postId, ...tags),
  ];
}

/**
 * Removes one mark if `allowed` holds for it, logging the removal first under
 * the same condition. `allowed` is SQL over the mark's columns; its
 * parameters follow the post id and tag.
 */
function removeStatements(
  db: D1Database,
  postId: number,
  tag: string,
  allowed: string,
  allowedParams: unknown[],
  cause: 'user' | 'admin',
  actorId: number,
  now: number,
): D1PreparedStatement[] {
  const where = `post_id = ? AND tag = ? AND (${allowed})`;
  return [
    db
      .prepare(
        `INSERT INTO events (${EVENT_COLUMNS}) SELECT post_id, tag, slot, 'remove', ?, ?, user_id, created_at, ? FROM important_tags WHERE ${where}`,
      )
      .bind(cause, actorId, now, postId, tag, ...allowedParams),
    db
      .prepare(`DELETE FROM important_tags WHERE ${where}`)
      .bind(postId, tag, ...allowedParams),
  ];
}

export interface AddRequest {
  post: Post;
  tag: string;
  slot: Slot;
  userId: number;
  now: number;
  /** An asleep uploader mark of the user's own to drop in the same step. */
  replace?: string;
  /** The post's marks and the tag's last event, if already read. */
  known?: {marks: Mark[]; last: MarkEvent | null};
  /** The limit gate, first in the batch; none for admins. */
  gate?: D1PreparedStatement;
}

/** The post's marks and the last event on one of its tags. */
async function readKnown(
  db: D1Database,
  postId: number,
  tag: string,
): Promise<{marks: Mark[]; last: MarkEvent | null}> {
  const [marks, last] = await db.batch<Mark | MarkEvent>([
    stateStatement(db, postId),
    db
      .prepare(
        'SELECT * FROM events WHERE post_id = ? AND tag = ? ORDER BY id DESC LIMIT 1',
      )
      .bind(postId, tag),
  ]);
  return {
    marks: marks.results as Mark[],
    last: (last.results[0] as MarkEvent | undefined) ?? null,
  };
}

/**
 * Adds a mark. Prunes stale community marks first. If the user removed this
 * tag within the hour, the mark comes back as it was instead, if its old slot
 * has room, unless it replaces an asleep uploader mark: then it is always a
 * new uploader mark.
 */
export async function addMark(
  db: D1Database,
  req: AddRequest,
): Promise<WriteResult> {
  const {post, tag, slot, userId, now, replace} = req;
  const checked = checkAdd(post, tag, slot, userId);
  if (checked) return failure(db, post.id, checked);

  const {marks, last} = req.known ?? (await readKnown(db, post.id, tag));

  if (marks.some(m => m.tag === tag)) {
    return {ok: false, error: 'already_marked', state: stateOf(post.id, marks)};
  }
  if (replace !== undefined) {
    const replaceError = checkReplace(marks, replace, slot, post, userId);
    if (replaceError) {
      return {ok: false, error: replaceError, state: stateOf(post.id, marks)};
    }
  }

  const stale = staleCommunityTags(marks, post);
  const kept = marks.filter(m => !stale.includes(m.tag));
  const undone =
    replace === undefined ? undoMark(last, userId, post.uploaderId, now) : null;
  // An undo whose old slot has filled up since is a new mark in the asked one.
  const restored =
    undone !== null &&
    kept.filter(m => m.slot === undone.slot).length < LIMITS[undone.slot]
      ? undone
      : null;
  const mark: Mark = restored ?? {tag, slot, user_id: userId, created_at: now};
  const statements = [
    ...pruneStatements(db, post.id, stale, userId, now),
    ...(replace === undefined
      ? []
      : removeStatements(
          db,
          post.id,
          replace,
          "slot = 'uploader' AND user_id = ?",
          [userId],
          'user',
          userId,
          now,
        )),
  ];
  const insertIndex = statements.length;
  statements.push(
    db
      .prepare(
        'INSERT INTO important_tags (post_id, tag, slot, user_id, created_at) ' +
          'SELECT ?1, ?2, ?3, ?4, ?5 ' +
          'WHERE (SELECT COUNT(*) FROM important_tags WHERE post_id = ?1 AND slot = ?3) < ?6',
      )
      .bind(
        post.id,
        tag,
        mark.slot,
        mark.user_id,
        mark.created_at,
        LIMITS[mark.slot],
      ),
    db
      .prepare(
        `INSERT INTO events (${EVENT_COLUMNS}) ` +
          "SELECT post_id, tag, slot, 'add', ?, ?, user_id, created_at, ? FROM important_tags " +
          'WHERE post_id = ? AND tag = ? AND user_id = ? AND created_at = ? AND changes() = 1',
      )
      .bind(
        restored ? 'undo' : 'user',
        userId,
        now,
        post.id,
        tag,
        mark.user_id,
        mark.created_at,
      ),
    stateStatement(db, post.id),
  );

  try {
    const results = await runWrite<Mark>(db, req.gate, statements);
    const state = stateOf(post.id, results[results.length - 1].results);
    return results[insertIndex].meta.changes === 1
      ? {ok: true, state}
      : {ok: false, error: 'slots_full', state};
  } catch (error) {
    if (isUniqueViolation(error)) {
      return failure(db, post.id, 'already_marked');
    }
    throw error;
  }
}

export interface RemoveRequest {
  postId: number;
  tag: string;
  userId: number;
  isAdmin: boolean;
  now: number;
  gate?: D1PreparedStatement;
}

/**
 * Removes a mark. A community mark can be removed by anyone, an uploader mark
 * only by its owner, any mark by an admin. Removing a mark that is not there
 * is not an error.
 */
export async function removeMark(
  db: D1Database,
  req: RemoveRequest,
): Promise<WriteResult> {
  const {postId, tag, userId, isAdmin, now} = req;
  if (!isValidTag(tag)) return failure(db, postId, 'invalid_tag');

  const results = await runWrite<Mark>(db, req.gate, [
    ...removeStatements(
      db,
      postId,
      tag,
      "slot = 'community' OR user_id = ? OR ?",
      [userId, isAdmin ? 1 : 0],
      isAdmin ? 'admin' : 'user',
      userId,
      now,
    ),
    stateStatement(db, postId),
  ]);
  const state = stateOf(postId, results[2].results);
  const locked =
    results[1].meta.changes === 0 && state.tags.some(m => m.tag === tag);
  return locked
    ? {ok: false, error: 'uploader_slot_locked', state}
    : {ok: true, state};
}

export interface MoveRequest {
  post: Post;
  tag: string;
  target: Slot;
  userId: number;
  now: number;
  /** The post's marks, if already read. */
  known?: Mark[];
  gate?: D1PreparedStatement;
}

/**
 * Turns a mark into the other kind. Only the uploader can: a move to the
 * uploader slot is checked against the post, a move to the community slot
 * against the mark's owner. The mark keeps its date and the uploader owns it.
 * Prunes stale community marks first, as an add does.
 */
export async function moveMark(
  db: D1Database,
  req: MoveRequest,
): Promise<WriteResult> {
  const {post, tag, target, userId, now} = req;
  const postId = post.id;
  const checked = checkMove(post, tag, target, userId);
  if (checked) return failure(db, postId, checked);

  const where =
    'post_id = ?1 AND tag = ?2 AND slot = ?3 ' +
    "AND (?4 = 'uploader' OR user_id = ?5) " +
    'AND (SELECT COUNT(*) FROM important_tags WHERE post_id = ?1 AND slot = ?4) < ?6';
  const params = [
    postId,
    tag,
    otherSlot(target),
    target,
    userId,
    LIMITS[target],
  ];
  const marks = req.known ?? (await readState(db, postId)).tags;
  const prunes = pruneStatements(
    db,
    postId,
    staleCommunityTags(marks, post),
    userId,
    now,
  );
  const results = await runWrite<Mark>(db, req.gate, [
    ...prunes,
    db
      .prepare(
        `INSERT INTO events (${EVENT_COLUMNS}) ` +
          `SELECT post_id, tag, ?4, 'move', 'user', ?5, user_id, created_at, ?7 FROM important_tags WHERE ${where}`,
      )
      .bind(...params, now),
    db
      .prepare(
        `UPDATE important_tags SET slot = ?4, user_id = ?5 WHERE ${where}`,
      )
      .bind(...params),
    stateStatement(db, postId),
  ]);
  const state = stateOf(postId, results[results.length - 1].results);
  if (results[prunes.length + 1].meta.changes === 1) return {ok: true, state};

  const mark = state.tags.find(m => m.tag === tag);
  if (mark === undefined) return {ok: false, error: 'not_marked', state};
  if (mark.slot === target) return {ok: true, state};
  if (target === 'community' && mark.user_id !== userId) {
    return {ok: false, error: 'uploader_slot_locked', state};
  }
  return {ok: false, error: 'slots_full', state};
}
