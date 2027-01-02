/**
 * @fileoverview Requests to the two servers: the one that holds the groups,
 * and the one of Highlight Important Tags, which signs users in for both.
 */
import {GM_xmlhttpRequest} from '$';

import type {HistoryEntry} from './core/history';
import {totalsFrom} from './core/overview';
import type {Totals} from './core/overview';
import {LIMITS, checkGroups} from './core/rules';
import type {ServerState} from './core/shared';
import {OUTCOMES} from './core/uploads';
import type {Outcome, Upload} from './core/uploads';
import type {Groups} from './parser';

const GROUPS_ORIGIN = 'https://groupingtags-api.akaringop.workers.dev';
const SIGN_IN_ORIGIN = 'https://hit-api.akaringop.workers.dev';

/** A submit waits for a save no longer than this. */
const TIMEOUT_MS = 5000;
/** Nothing waits for an upload or a revert, which write up to 50 posts. */
const UPLOAD_TIMEOUT_MS = 20_000;
/** The server waits for Danbooru up to 8 s, twice. */
const SIGN_IN_TIMEOUT_MS = 20_000;

/** An answer. Status 0: there was none. */
export interface Answer {
  status: number;
  /** What the server said, or an empty object. */
  body: Record<string, unknown>;
  /** What it said, when that was a list. */
  list?: unknown[];
}

function request(
  method: 'GET' | 'POST',
  url: string,
  timeout: number,
  body?: object,
  token?: string,
): Promise<Answer> {
  const headers: Record<string, string> = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return new Promise(resolve => {
    const noAnswer = () => resolve({status: 0, body: {}});
    GM_xmlhttpRequest({
      method,
      url,
      headers,
      data: body && JSON.stringify(body),
      timeout,
      // The servers use no cookies.
      anonymous: true,
      onload: ({status, responseText}) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(responseText);
        } catch {
          // Not from the server itself, but from something before it: the
          // status says enough.
        }
        const isObject = typeof parsed === 'object' && parsed !== null;
        resolve({
          status,
          body: isObject ? (parsed as Answer['body']) : {},
          list: Array.isArray(parsed) ? parsed : undefined,
        });
      },
      onerror: noAnswer,
      ontimeout: noAnswer,
      onabort: noAnswer,
    });
  });
}

/** A post's state out of an answer, null when it is not one. */
function stateFrom(value: unknown): ServerState | null {
  if (typeof value !== 'object' || value === null) return null;
  const {version, groups} = value as Record<string, unknown>;
  const checked = checkGroups(groups);
  if (!Number.isSafeInteger(version) || !checked.ok) return null;
  return {version: version as number, groups: checked.groups};
}

/** The post's groups on the server, null when it did not say. */
export async function fetchState(postId: number): Promise<ServerState | null> {
  const url = `${GROUPS_ORIGIN}/v1/posts/${postId}`;
  const {status, body} = await request('GET', url, TIMEOUT_MS);
  return status === 200 ? stateFrom(body) : null;
}

/**
 * Sends the groups as the user wants them.
 *
 * @param base The version they were made from.
 * @returns The answer, and the post's state in it: a refusal has one too.
 */
export async function sendGroups(
  postId: number,
  base: number,
  groups: Groups,
  token: string,
): Promise<Answer & {state: ServerState | null}> {
  const url = `${GROUPS_ORIGIN}/v1/posts/${postId}/groups`;
  const answer = await request('POST', url, TIMEOUT_MS, {base, groups}, token);
  const {status, body} = answer;
  return {...answer, state: stateFrom(status === 200 ? body : body['state'])};
}

/** An entry of the history out of an answer, null when it is not one. */
function entryFrom(value: Answer['body']): HistoryEntry | null {
  const {id, version, user_id: userId, cause, created_at: createdAt} = value;
  const checked = checkGroups(value['groups']);
  const isGood =
    checked.ok &&
    [id, userId, createdAt].every(Number.isSafeInteger) &&
    (version === null || Number.isSafeInteger(version)) &&
    ['save', 'upload', 'revert'].includes(cause as string);
  return isGood
    ? ({
        id,
        version,
        userId,
        cause,
        createdAt,
        groups: checked.groups,
      } as HistoryEntry)
    : null;
}

/**
 * Who changed the post's groups, newest first.
 *
 * @param before Only entries from before this one, null for the newest.
 * @returns null when the server did not say.
 */
export async function fetchHistory(
  postId: number,
  before: number | null,
): Promise<{entries: HistoryEntry[]; isLast: boolean} | null> {
  const query = before === null ? '' : `?before=${before}`;
  const url = `${GROUPS_ORIGIN}/v1/posts/${postId}/history${query}`;
  const {status, list} = await request('GET', url, TIMEOUT_MS);
  if (status !== 200 || !list) return null;
  const entries = list.map(value => entryFrom(value as Answer['body']));
  if (entries.includes(null)) return null;
  return {
    entries: entries as HistoryEntry[],
    isLast: list.length < LIMITS.historyPage,
  };
}

/** How many take part, null when the server did not say. */
export async function fetchTotals(): Promise<Totals | null> {
  const url = `${GROUPS_ORIGIN}/v1/stats`;
  const {status, body} = await request('GET', url, TIMEOUT_MS);
  return status === 200 ? totalsFrom(body) : null;
}

/** A request only admins may make. Without a body it only reads. */
export function askAdmin(
  route: string,
  token: string,
  body?: object,
): Promise<Answer> {
  const url = `${GROUPS_ORIGIN}/v1/admin/${route}`;
  const method = body ? 'POST' : 'GET';
  return request(method, url, UPLOAD_TIMEOUT_MS, body, token);
}

/** What became of each post, null when the answer does not say. */
function outcomesFrom(value: unknown): Map<number, Outcome> | null {
  if (!Array.isArray(value)) return null;
  const outcomes = new Map<number, Outcome>();
  for (const {post_id: id, outcome} of value as Array<Answer['body']>) {
    const known = OUTCOMES.find(name => name === outcome);
    if (!Number.isSafeInteger(id) || !known) return null;
    outcomes.set(id as number, known);
  }
  return outcomes;
}

/**
 * Sends the groups posts had in this browser before there was a server.
 *
 * @returns The answer, and what became of each post when it took them.
 */
export async function sendUploads(
  uploads: Upload[],
  token: string,
): Promise<Answer & {outcomes: Map<number, Outcome> | null}> {
  const posts = uploads.map(({postId, groups}) => ({post_id: postId, groups}));
  const answer = await request(
    'POST',
    `${GROUPS_ORIGIN}/v1/uploads`,
    UPLOAD_TIMEOUT_MS,
    {posts},
    token,
  );
  const isTaken = answer.status === 200;
  return {
    ...answer,
    outcomes: isTaken ? outcomesFrom(answer.body['posts']) : null,
  };
}

/** A request to the server that signs users in. */
export function askSignIn(
  route: 'challenge' | 'verify',
  body: object,
): Promise<Answer> {
  const url = `${SIGN_IN_ORIGIN}/v1/auth/${route}`;
  return request('POST', url, SIGN_IN_TIMEOUT_MS, body);
}
