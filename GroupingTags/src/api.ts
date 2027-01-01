/**
 * @fileoverview Requests to the two servers: the one that holds the groups,
 * and the one of Highlight Important Tags, which signs users in for both.
 */
import {GM_xmlhttpRequest} from '$';

import {checkGroups} from './core/rules';
import type {ServerState} from './core/shared';
import type {Groups} from './parser';

const GROUPS_ORIGIN = 'https://groupingtags-api.akaringop.workers.dev';
const SIGN_IN_ORIGIN = 'https://hit-api.akaringop.workers.dev';

/** A submit waits for a save no longer than this. */
const TIMEOUT_MS = 5000;
/** The server waits for Danbooru up to 8 s, twice. */
const SIGN_IN_TIMEOUT_MS = 20_000;

/** An answer. Status 0: there was none. */
export interface Answer {
  status: number;
  /** What the server said, or an empty object. */
  body: Record<string, unknown>;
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
        resolve({status, body: isObject ? (parsed as Answer['body']) : {}});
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

/** A request to the server that signs users in. */
export function askSignIn(
  route: 'challenge' | 'verify',
  body: object,
): Promise<Answer> {
  const url = `${SIGN_IN_ORIGIN}/v1/auth/${route}`;
  return request('POST', url, SIGN_IN_TIMEOUT_MS, body);
}
