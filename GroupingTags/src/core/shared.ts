/**
 * @fileoverview What this browser knows of a post's shared groups, and what
 * the user wants them to be when the server does not have that yet.
 *
 * No page and no requests here: `post-groups.ts` does both.
 */
import {emptyGroups} from '../parser';
import type {Groups} from '../parser';
import {mergeGroups, sameGroups} from './merge';

/** A post's groups as the server answers them. Version 0: never had any. */
export interface ServerState {
  version: number;
  groups: Groups;
}

/** Why groups are not shared. */
export interface Hold {
  /**
   * - `waiting`: they are sent when the post is opened again.
   * - `private`: the user chose to keep them in this browser.
   * - `refused`: the server does not take them, for the reason in `message`.
   */
  why: 'waiting' | 'private' | 'refused';
  message?: string;
  /**
   * The user is blocked, until this time in Unix seconds or until an admin
   * lifts it (null): sending again cannot help before.
   */
  blockedUntil?: number | null;
  /** Whose they are: another account of this browser does not send them. */
  userId: number | null;
}

/** What the browser keeps of a post. */
export interface SharedRow {
  /** The newest state the server answered, null before it ever did. */
  server: ServerState | null;
  /** The groups as the user wants them, null when the server has them so. */
  mine: Groups | null;
  hold: Hold | null;
  /**
   * The user changed the groups here since there is a server: the ones from
   * before it are not shown any more.
   */
  isOldReplaced: boolean;
  /** The server got the groups from before it. */
  isOldSent?: boolean;
}

/** Groups this browser kept before there was a server. */
export interface OldGroups {
  groups: Groups;
  /** Another user made them. */
  isImported: boolean;
}

/** What to show of a post. */
export interface View {
  groups: Groups;
  /** Why only this browser has them, null when the server does too. */
  hold: Hold | null;
  /** They are old ones, which nobody asked to share yet. */
  isOld: boolean;
}

export function emptyRow(): SharedRow {
  return {server: null, mine: null, hold: null, isOldReplaced: false};
}

/** A copy whose lists may be changed. */
function copyOf(groups: Groups): Groups {
  const copy = emptyGroups();
  for (const [name, tags] of Object.entries(groups)) copy[name] = [...tags];
  return copy;
}

/** The groups that have a tag. */
function withoutEmpty(groups: Groups): Groups {
  const kept = emptyGroups();
  for (const [name, tags] of Object.entries(groups)) {
    if (tags.length > 0) kept[name] = tags;
  }
  return kept;
}

/**
 * What to show: the user's own groups, or the server's. Old ones only on a
 * post the server has nothing about: a post whose groups were deleted has a
 * version, and shows none.
 */
/** Whether the old groups are the ones in sight. */
function showsOld(row: SharedRow, old: OldGroups | null): old is OldGroups {
  const isNewToServer = (row.server?.version ?? 0) === 0;
  return old !== null && !row.mine && isNewToServer && !row.isOldReplaced;
}

export function viewOf(row: SharedRow, old: OldGroups | null): View {
  if (row.mine) {
    return {groups: copyOf(row.mine), hold: row.hold, isOld: false};
  }
  if (showsOld(row, old)) {
    return {groups: copyOf(old.groups), hold: null, isOld: !row.isOldSent};
  }
  const groups = copyOf(row.server?.groups ?? emptyGroups());
  return {groups, hold: null, isOld: false};
}

/**
 * Applies a change of the user.
 *
 * @param change Gets the groups shown, and returns them as they are to be.
 * @returns The row after it, or the same object when nothing changed.
 */
export function changeRow(
  row: SharedRow,
  old: OldGroups | null,
  change: (groups: Groups) => Groups,
  hold: Hold,
): SharedRow {
  const {groups: before} = viewOf(row, old);
  const after = withoutEmpty(change(copyOf(before)));
  if (sameGroups(before, after)) return row;
  const isShared = sameGroups(after, row.server?.groups ?? emptyGroups());
  return {
    server: row.server,
    mine: isShared ? null : after,
    hold: isShared ? null : hold,
    // Old groups hidden behind the server's were not changed: they can
    // still be shared, into the post's history.
    isOldReplaced: row.isOldReplaced || showsOld(row, old),
  };
}

/**
 * Takes in an answer of the server, with the user's own changes on top.
 *
 * @param known The version this browser had when it asked. Answers may come
 *     in another order than they were given: an older one is left out when a
 *     newer one came since. Else the server went back, as it does when its
 *     database is restored.
 * @param sent The groups the answer is to, when it took them: what the user
 *     changed since then is not in it.
 */
export function takeAnswer(
  row: SharedRow,
  state: ServerState,
  known: number,
  sent?: Groups,
): SharedRow {
  const version = row.server?.version ?? 0;
  if (state.version < version && version !== known) return row;
  if (row.isOldSent && state.version === 0) {
    // The server has nothing any more: the old groups can be shared again.
    row = {...row, isOldSent: false};
  }
  const base = sent ?? row.server?.groups ?? emptyGroups();
  const mine = row.mine && mergeGroups(base, row.mine, state.groups);
  if (!mine || sameGroups(mine, state.groups)) {
    return {...row, server: state, mine: null, hold: null};
  }
  return {...row, server: state, mine};
}
