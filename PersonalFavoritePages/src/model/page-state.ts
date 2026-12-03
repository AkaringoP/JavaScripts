// What feature B's daily checks learned about a saved page, as the
// page_state store keeps it under the page's id (storage/page-state.ts).
import {BUR_STATUSES, type BurStatus} from '../config';
import {isPlainObject} from './json';
import type {UserId} from './user';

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

/** One page_state row. */
export interface PageState {
  /** The saved page's id. */
  id: string;
  userId: UserId;
  check?: TargetState;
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

/** @return Whether two checks found the same, whenever they were made. */
export function sameFindings(a?: TargetState, b?: TargetState): boolean {
  return FINDINGS.every(key => a?.[key] === b?.[key]);
}
