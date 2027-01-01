/**
 * @fileoverview The groups in D1. `versions` is only ever added to: the
 * highest version of a post is what the post has.
 */

import type {Groups} from '../../src/parser';
import {LIMITS, groupsFrom} from '../../src/core/rules';

export interface VersionRow {
  version: number;
  user_id: number;
  groups: string;
  created_at: number;
}

/** A post's groups, as every answer about the post carries them. */
export interface PostState {
  post_id: number;
  /** 0 when the post never had groups. */
  version: number;
  groups: Groups;
  /** Who made this version, and when. */
  user_id: number | null;
  updated_at: number | null;
}

/** How many versions one answer of the history has. */
export const HISTORY_PAGE = LIMITS.historyPage;

export function stateOf(
  postId: number,
  row: VersionRow | undefined,
): PostState {
  return {
    post_id: postId,
    version: row?.version ?? 0,
    groups: groupsFrom(row?.groups),
    user_id: row?.user_id ?? null,
    updated_at: row?.created_at ?? null,
  };
}

export function newestStatement(
  db: D1Database,
  postId: number,
): D1PreparedStatement {
  return db
    .prepare(
      'SELECT version, user_id, groups, created_at FROM versions ' +
        'WHERE post_id = ? AND version IS NOT NULL ORDER BY version DESC LIMIT 1',
    )
    .bind(postId);
}

export async function readNewest(
  db: D1Database,
  postId: number,
): Promise<VersionRow | undefined> {
  return (await newestStatement(db, postId).first<VersionRow>()) ?? undefined;
}

export async function readState(
  db: D1Database,
  postId: number,
): Promise<PostState> {
  return stateOf(postId, await readNewest(db, postId));
}

export interface HistoryEntry {
  id: number;
  /** null: an upload that is kept and not shown. */
  version: number | null;
  user_id: number;
  cause: 'save' | 'upload' | 'revert';
  groups: Groups;
  created_at: number;
}

/** The changes of a post, newest first, from before the id `before`. */
export async function readHistory(
  db: D1Database,
  postId: number,
  before: number | null,
): Promise<HistoryEntry[]> {
  const {results} = await db
    .prepare(
      'SELECT id, version, user_id, cause, groups, created_at FROM versions ' +
        'WHERE post_id = ? AND id < ? ORDER BY id DESC LIMIT ?',
    )
    .bind(postId, before ?? Number.MAX_SAFE_INTEGER, HISTORY_PAGE)
    .all<HistoryEntry & {groups: string}>();
  return results.map(row => ({...row, groups: groupsFrom(row.groups)}));
}

/** Two requests wrote the same version of a post: the later one failed. */
export function isVersionTaken(error: unknown): boolean {
  return (
    error instanceof Error && /UNIQUE constraint failed/.test(error.message)
  );
}
