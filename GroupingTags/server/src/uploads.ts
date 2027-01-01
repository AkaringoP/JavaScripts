/**
 * @fileoverview `POST /v1/uploads`: the groups a browser kept before there
 * was a central store, up to 50 posts a request.
 *
 * The first groups on a post win. Others are kept in the history with no
 * version number, where nobody sees them unless they look.
 */

import {sameGroups} from '../../src/core/merge';
import type {Groups} from '../../src/parser';
import {checkGroups, groupsFrom} from '../../src/core/rules';
import {Json, fail, idOf} from './http';
import {Caller} from './identity';
import {preflight, takeUploads} from './limits';
import {REFUSAL_STATUS, refuseCaller} from './writes';

export const POSTS_PER_UPLOAD = 50;

type Outcome =
  /** The post has these groups now. */
  | 'applied'
  /** The post had other groups, or had them deleted: in the history only. */
  | 'kept'
  /** The post has the same groups already. */
  | 'same'
  /** This user sent this post before. */
  | 'done'
  /** The groups break a rule on names or size. */
  | 'invalid';

interface Entry {
  postId: number;
  groups: Groups;
  text: string;
}

/** The request's posts, null where one is invalid; or null for bad form. */
function entriesOf(posts: unknown): Map<number, Entry | null> | null {
  if (!Array.isArray(posts)) return null;
  if (posts.length === 0 || posts.length > POSTS_PER_UPLOAD) return null;
  const entries = new Map<number, Entry | null>();
  for (const post of posts as unknown[]) {
    if (typeof post !== 'object' || post === null) return null;
    const {post_id: id, groups} = post as Json;
    const postId = idOf(id);
    if (postId === null || entries.has(postId)) return null;
    const checked = checkGroups(groups);
    const isUsable = checked.ok && Object.keys(checked.groups).length > 0;
    entries.set(
      postId,
      isUsable ? {postId, groups: checked.groups, text: checked.text} : null,
    );
  }
  return entries;
}

/** The posts' newest groups, and which of them the user sent before. */
function readsFor(
  db: D1Database,
  userId: number,
  ids: string,
): D1PreparedStatement[] {
  // By the post: an index by user would go through all the user ever sent.
  return [
    db
      .prepare(
        'SELECT v.post_id, v.groups FROM json_each(?1) j CROSS JOIN versions v ' +
          'ON v.post_id = j.value AND v.version = ' +
          '(SELECT MAX(version) FROM versions WHERE post_id = j.value)',
      )
      .bind(ids),
    db
      .prepare(
        'SELECT DISTINCT v.post_id FROM json_each(?1) j CROSS JOIN versions v INDEXED BY versions_post ' +
          "ON v.post_id = j.value WHERE v.user_id = ?2 AND v.cause = 'upload'",
      )
      .bind(ids, userId),
  ];
}

/**
 * Writes the uploads in one statement. What the reads before it said is
 * asked again in it: others may have saved one of the posts since.
 */
async function insertUploads(
  db: D1Database,
  userId: number,
  entries: Entry[],
  now: number,
): Promise<Map<number, Outcome>> {
  const rows = entries.map(({postId, text}) => ({p: postId, g: text}));
  const has = (condition: string) =>
    "EXISTS (SELECT 1 FROM versions v INDEXED BY versions_post WHERE v.post_id = value ->> 'p' " +
    `AND ${condition})`;
  const {results} = await db
    .prepare(
      'INSERT INTO versions (post_id, version, user_id, cause, groups, created_at) ' +
        `SELECT value ->> 'p', CASE WHEN ${has('v.version IS NOT NULL')} THEN NULL ELSE 1 END, ` +
        "?2, 'upload', value ->> 'g', ?3 FROM json_each(?1) " +
        `WHERE NOT ${has("v.user_id = ?2 AND v.cause = 'upload'")} ` +
        'RETURNING post_id, version',
    )
    .bind(JSON.stringify(rows), userId, now)
    .all<{post_id: number; version: number | null}>();
  return new Map(
    results.map(row => [
      row.post_id,
      row.version === null ? 'kept' : 'applied',
    ]),
  );
}

export async function handleUpload(
  db: D1Database,
  who: Caller | null | 'unavailable',
  body: Json,
  now: number,
): Promise<Response> {
  if (who === null || who === 'unavailable' || who.block !== null) {
    return refuseCaller(who)!;
  }
  const entries = entriesOf(body.posts);
  if (entries === null) return fail(400, 'invalid_request');

  const writer = {userId: who.userId, isAdmin: who.freshAdmin};
  const ids = JSON.stringify([...entries.keys()]);
  const {refusal, results} = await preflight(
    db,
    writer,
    now,
    readsFor(db, who.userId, ids),
  );
  if (refusal !== null) {
    const {error, ...extra} = refusal;
    return fail(REFUSAL_STATUS[error], error, extra);
  }
  const newest = new Map(
    (results[0].results as Array<{post_id: number; groups: string}>).map(
      row => [row.post_id, groupsFrom(row.groups)],
    ),
  );
  const sent = new Set(
    (results[1].results as Array<{post_id: number}>).map(row => row.post_id),
  );

  const outcomes = new Map<number, Outcome>();
  const toWrite: Entry[] = [];
  for (const [postId, entry] of entries) {
    const theirs = newest.get(postId);
    if (entry === null) outcomes.set(postId, 'invalid');
    else if (sent.has(postId)) outcomes.set(postId, 'done');
    else if (theirs !== undefined && sameGroups(theirs, entry.groups)) {
      outcomes.set(postId, 'same');
    } else toWrite.push(entry);
  }

  if (toWrite.length > 0) {
    const limit = await takeUploads(db, writer, toWrite.length, now);
    if (limit !== null) {
      const {error, ...extra} = limit;
      return fail(REFUSAL_STATUS[error], error, extra);
    }
    const written = await insertUploads(db, who.userId, toWrite, now);
    for (const {postId} of toWrite) {
      // Not written: another tab of this user sent the post in between.
      outcomes.set(postId, written.get(postId) ?? 'done');
    }
  }
  return Response.json({
    posts: [...entries.keys()].map(postId => ({
      post_id: postId,
      outcome: outcomes.get(postId),
    })),
  });
}
