// What feature B's daily checks learned about a saved page, as the
// page_state store keeps it under the page's id (storage/page-state.ts).
// Also the user's answer to an alias: what this device remembers about a
// page that no other device needs.
import {BUR_STATUSES, WATCH_CHECK_INTERVAL_MS, type BurStatus} from '../config';
import {isPlainObject} from './json';
import {isWatched, type ActiveRecord} from './record';
import type {UserId} from './user';

/**
 * The account's saved pages and their states as one view read them,
 * handed to the checks that follow so they do not read the list again
 * (final review R35, R40).
 */
export interface ListRead {
  pages: readonly ActiveRecord[];
  states: ReadonlyMap<string, PageState>;
}

/**
 * What a run of the checks asks about: `daily`, the list page's round
 * (each kind once a day, and on other days the pages never checked);
 * `unchecked`, only the pages never checked, with no claim on the day:
 * the panel, and pages a sync brings in (user request, 2026-12-04).
 */
export type CheckScope = 'daily' | 'unchecked';

/** What the last daily check said about a page's target. */
export interface TargetState {
  /** When Danbooru answered. */
  checkedAt: number;
  /**
   * Not in Danbooru's answer: gone for good, or hidden from this account
   * (a deleted forum post, a topic above its level, safe mode).
   */
  missing?: true;
  deleted?: true;
  banned?: true;
  locked?: true;
  /** A tag that can no longer be added (its wiki stays). */
  deprecated?: true;
  /** A tag on no posts, also after a nuke, which leaves no other mark. */
  empty?: true;
  /** A BUR page's status, or that of the BUR a forum post made. */
  bur?: BurStatus;
  /** A forum topic's pending BURs, when it has any. */
  pendingBurs?: number;
  /** An artist merged into another when aliased: the new name. */
  aliasedTo?: string;
}

/**
 * A saved wiki page whose tag was aliased to a tag that is not an
 * artist's (B.5a): it stays where it is until the user picks Replace,
 * Keep or Remove.
 */
export interface WikiAlias {
  /** The new tag. */
  to: string;
  /** Keep was picked for this new tag; another one asks again. */
  kept?: true;
}

/**
 * Where watching a post search or list stands on this device (feature
 * C). Never exported: each device has its own.
 */
export interface WatchState {
  /**
   * The id of the newest item seen here, 0 when there was none; only
   * ever grows. Absent until the first check or visit sets it: a watch
   * that came from another device, or a page whose address changed,
   * starts quietly (decision 4).
   */
  seenId?: number;
  /** The id of the newest item the last check found, 0 for none. */
  topId?: number;
  /** When this device last asked Danbooru, or claimed the asking. */
  checkedAt?: number;
}

/** One page_state row. */
export interface PageState {
  /** The saved page's id. */
  id: string;
  userId: UserId;
  check?: TargetState;
  alias?: WikiAlias;
  watch?: WatchState;
  /**
   * A saved forum topic Danbooru had as unread for the account at the
   * last check (feature C, decision 3): updated after the account last
   * read it. Opening the topic clears it.
   */
  unread?: true;
}

const FLAGS = [
  'missing',
  'deleted',
  'banned',
  'locked',
  'deprecated',
  'empty',
] as const satisfies ReadonlyArray<keyof TargetState>;
const FINDINGS = [...FLAGS, 'bur', 'pendingBurs', 'aliasedTo'] as const;
const STATUSES = new Set<unknown>(BUR_STATUSES);

/**
 * A stored check, with only what is well-formed: damage is dropped, so it
 * cannot break the list.
 * @param raw
 * @return Undefined when there is no usable check.
 */
export function readTargetState(raw: unknown): TargetState | undefined {
  if (!isPlainObject(raw) || !Number.isFinite(raw.checkedAt)) {
    return undefined;
  }
  const state: TargetState = {checkedAt: raw.checkedAt as number};
  for (const flag of FLAGS) {
    if (raw[flag] === true) state[flag] = true;
  }
  if (STATUSES.has(raw.bur)) state.bur = raw.bur as BurStatus;
  const pending = raw.pendingBurs;
  if (Number.isSafeInteger(pending) && (pending as number) > 0) {
    state.pendingBurs = pending as number;
  }
  if (typeof raw.aliasedTo === 'string' && raw.aliasedTo) {
    state.aliasedTo = raw.aliasedTo;
  }
  return state;
}

/**
 * A stored alias, when it is well-formed.
 * @param raw
 */
export function readWikiAlias(raw: unknown): WikiAlias | undefined {
  if (!isPlainObject(raw) || typeof raw.to !== 'string' || !raw.to) {
    return undefined;
  }
  return raw.kept === true ? {to: raw.to, kept: true} : {to: raw.to};
}

/**
 * A stored watch state, when it is well-formed.
 * @param raw
 */
export function readWatchState(raw: unknown): WatchState | undefined {
  if (!isPlainObject(raw)) return undefined;
  const watch: WatchState = {};
  if (isSeenId(raw.seenId)) watch.seenId = raw.seenId;
  if (isSeenId(raw.topId)) watch.topId = raw.topId;
  if (Number.isFinite(raw.checkedAt)) watch.checkedAt = raw.checkedAt as number;
  return Object.keys(watch).length ? watch : undefined;
}

/**
 * @param watch
 * @return Whether the last check found an item newer than the newest
 *     seen here.
 */
export function hasNewItems(watch: WatchState | undefined): boolean {
  return (
    watch?.seenId !== undefined &&
    watch.topId !== undefined &&
    watch.topId > watch.seenId
  );
}

/**
 * @param page A saved page.
 * @param state Its stored state.
 * @return Whether it shows NEW: watched with new items since the last
 *     seen, or a forum topic Danbooru has as unread.
 */
export function showsNew(
  page: {watch?: unknown},
  state: PageState | undefined,
): boolean {
  return (
    (isWatched(page) && hasNewItems(state?.watch)) || state?.unread === true
  );
}

/**
 * @param last When this device last asked, or claimed the asking.
 * @param now
 * @return Whether it is time to ask again: never asked here, asked
 *     WATCH_CHECK_INTERVAL_MS ago or more, or at a time ahead of now (a
 *     clock set back since).
 */
export function isCheckDue(last: number | undefined, now: number): boolean {
  return (
    last === undefined || last > now || now - last >= WATCH_CHECK_INTERVAL_MS
  );
}

/**
 * @param watch
 * @param now
 * @return Whether a watched page is due for a check (isCheckDue).
 */
export function isWatchDue(
  watch: WatchState | undefined,
  now: number,
): boolean {
  return isCheckDue(watch?.checkedAt, now);
}

/**
 * @param value
 * @return Whether it can be a WatchState's `seenId`.
 */
export function isSeenId(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

/** @return Whether two checks found the same, whenever they were made. */
export function sameFindings(a?: TargetState, b?: TargetState): boolean {
  return FINDINGS.every(key => a?.[key] === b?.[key]);
}
