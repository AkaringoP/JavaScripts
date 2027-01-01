/**
 * @fileoverview `POST /v1/posts/{id}/groups`: a user's save.
 *
 * The user's changes, from the version they started from, are brought into
 * the newest version, so two people who edit a post at once both keep their
 * work. Every answer carries the post's groups, a refusal too.
 */

import {mergeGroups, sameGroups} from '../../src/core/merge';
import type {Groups} from '../../src/parser';
import {checkGroups, checkSize, groupsFrom} from '../../src/core/rules';
import {Json, fail} from './http';
import {Caller} from './identity';
import {Refusal, maySaveSql, preflight, saveLimitReached} from './limits';
import {
  VersionRow,
  isVersionTaken,
  newestStatement,
  readNewest,
  readState,
  stateOf,
} from './store';

/** How often a save tries again when others save the same post at once. */
const TRIES = 5;

export const REFUSAL_STATUS: Record<Refusal['error'], number> = {
  writes_frozen: 503,
  rate_limited: 429,
};

/** Who may not write at all, as an answer. */
export function refuseCaller(
  who: Caller | null | 'unavailable',
  extra: object = {},
): Response | null {
  if (who === 'unavailable') return fail(503, 'auth_unavailable', extra);
  if (who === null) return fail(401, 'unauthorized', extra);
  if (who.block !== null) return fail(403, 'blocked', {...who.block, ...extra});
  return null;
}

interface Save {
  postId: number;
  userId: number;
  isAdmin: boolean;
  base: Groups;
  mine: Groups;
  now: number;
}

/** Writes the next version; false when a limit of the user is reached. */
async function addVersion(
  db: D1Database,
  save: Save,
  version: number,
  text: string,
): Promise<boolean> {
  const {meta} = await db
    .prepare(
      'INSERT INTO versions (post_id, version, user_id, cause, groups, created_at) ' +
        `SELECT ?1, ?2, ?3, 'save', ?4, ?5 WHERE ?6 OR (${maySaveSql('?3', '?5')})`,
    )
    .bind(
      save.postId,
      version,
      save.userId,
      text,
      save.now,
      save.isAdmin ? 1 : 0,
    )
    .run();
  return meta.changes === 1;
}

async function writeSave(
  db: D1Database,
  save: Save,
  first: VersionRow | undefined,
): Promise<Response> {
  const {postId, userId, now} = save;
  let newest = first;
  for (let i = 0; i < TRIES; i++) {
    const state = stateOf(postId, newest);
    const merged = checkSize(mergeGroups(save.base, save.mine, state.groups));
    if (!merged.ok) {
      return fail(422, 'invalid_groups', {detail: merged.detail, state});
    }
    if (sameGroups(merged.groups, state.groups)) return Response.json(state);
    const version = state.version + 1;
    try {
      if (!(await addVersion(db, save, version, merged.text))) {
        const {error, ...extra} = await saveLimitReached(db, userId, now);
        return fail(REFUSAL_STATUS[error], error, {...extra, state});
      }
      return Response.json(
        stateOf(postId, {
          version,
          user_id: userId,
          groups: merged.text,
          created_at: now,
        }),
      );
    } catch (error) {
      if (!isVersionTaken(error)) throw error;
      newest = await readNewest(db, postId);
    }
  }
  return fail(503, 'busy', {state: stateOf(postId, newest)});
}

export async function handleSave(
  db: D1Database,
  who: Caller | null | 'unavailable',
  postId: number,
  body: Json,
  now: number,
): Promise<Response> {
  const refuse = async (answer: (extra: object) => Response | null) =>
    answer({state: await readState(db, postId)})!;
  if (who === null || who === 'unavailable' || who.block !== null) {
    return refuse(extra => refuseCaller(who, extra));
  }

  const {base} = body;
  if (!Number.isSafeInteger(base) || (base as number) < 0) {
    return refuse(extra => fail(400, 'invalid_request', extra));
  }
  const checked = checkGroups(body.groups);
  if (!checked.ok) {
    return refuse(extra =>
      fail(422, 'invalid_groups', {detail: checked.detail, ...extra}),
    );
  }

  const writer = {userId: who.userId, isAdmin: who.freshAdmin};
  const {refusal, results} = await preflight(db, writer, now, [
    newestStatement(db, postId),
    db
      .prepare('SELECT groups FROM versions WHERE post_id = ? AND version = ?')
      .bind(postId, base),
  ]);
  const newest = results[0].results[0] as VersionRow | undefined;
  if (refusal !== null) {
    const {error, ...extra} = refusal;
    const state = stateOf(postId, newest);
    return fail(REFUSAL_STATUS[error], error, {...extra, state});
  }
  const from = results[1].results[0] as {groups: string} | undefined;
  if (base !== 0 && from === undefined) {
    return fail(400, 'invalid_request', {state: stateOf(postId, newest)});
  }
  const save = {
    ...writer,
    postId,
    base: groupsFrom(from?.groups),
    mine: checked.groups,
    now,
  };
  return writeSave(db, save, newest);
}
