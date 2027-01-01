/**
 * @fileoverview Proves to the server which Danbooru account the user has, by
 * a DMail from the account to itself. What comes back is a token, kept per
 * account in the userscript manager.
 */
import {GM_deleteValue, GM_getValue, GM_setValue} from '$';

import {askSignIn} from './api';
import type {Answer} from './api';

/** Verifications a browser may start: [count, window in ms]. */
const ATTEMPTS: ReadonlyArray<[number, number]> = [
  [3, 60 * 60 * 1000],
  [6, 24 * 60 * 60 * 1000],
];
const DAY_MS = ATTEMPTS[1][1];
const ATTEMPTS_KEY = 'grouping_tags_verify_attempts';

/** Waits before the server is asked again about the same DMail. */
const RETRY_MS = [2000, 5000, 15000];

/** Failures that pass: the same user can get through a little later. */
const PASSING = new Set([
  'dmail_limit',
  'dmail_failed',
  'danbooru_unavailable',
  'no_answer',
  'challenge_expired',
  'invalid_challenge',
  'too_many_attempts',
]);

/** What a one-time code of the server looks like. */
const CODE = /^[\w.-]{1,200}$/;

const tokenKey = (userId: number) => `grouping_tags_token.${userId}`;
const privateKey = (userId: number) => `grouping_tags_private.${userId}`;

/** The id of the user the page is drawn for, null when nobody is logged in. */
export function getViewerId(): number | null {
  const id = Number(document.body.dataset['currentUserId']);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** What is kept of a verification. */
interface Saved {
  token: string;
  /** Unix seconds. */
  expiresAt: number;
  /** Shows or hides the admin tools. The server decides what they do. */
  isAdmin: boolean;
  /** Milliseconds. */
  verifiedAt: number;
}

function savedOf(userId: number): Saved | null {
  const saved = GM_getValue<Saved | null>(tokenKey(userId), null);
  // One kept without its time does not say either whether it is an admin's.
  if (typeof saved?.verifiedAt !== 'number') return null;
  // A minute's margin, for a clock that is slow.
  return saved.expiresAt > Date.now() / 1000 + 60 ? saved : null;
}

/** The account's token, null when it has none that is still good. */
export function storedToken(userId: number): string | null {
  return savedOf(userId)?.token ?? null;
}

export function isAdmin(userId: number): boolean {
  return savedOf(userId)?.isAdmin === true;
}

/** Admin tools need a verification of the last day; a little less, here. */
const FRESH_MS = 23.5 * 60 * 60 * 1000;

/** The account's token if it is new enough for the admin tools. */
export function freshToken(userId: number): string | null {
  const saved = savedOf(userId);
  return saved && Date.now() - saved.verifiedAt < FRESH_MS ? saved.token : null;
}

/** Notes that the server found the token too old for the admin tools. */
export function noteStale(userId: number): void {
  const saved = savedOf(userId);
  if (saved) GM_setValue(tokenKey(userId), {...saved, verifiedAt: 0});
}

/** Forgets a token the server refused, unless a newer one took its place. */
export function dropToken(userId: number, token: string): void {
  if (storedToken(userId) === token) GM_deleteValue(tokenKey(userId));
}

/** Whether the user chose to keep their groups in this browser. */
export function keepsPrivate(userId: number): boolean {
  return GM_getValue(privateKey(userId), false);
}

export function setKeepsPrivate(userId: number, keeps: boolean): void {
  if (keeps) GM_setValue(privateKey(userId), true);
  else GM_deleteValue(privateKey(userId));
}

function recentAttempts(): number[] {
  const now = Date.now();
  return GM_getValue<number[]>(ATTEMPTS_KEY, []).filter(t => now - t < DAY_MS);
}

/** How long until another verification may start, in milliseconds, or 0. */
export function attemptWait(): number {
  const now = Date.now();
  const times = recentAttempts().sort((a, b) => a - b);
  const waits = ATTEMPTS.map(([max, span]) => {
    const inSpan = times.filter(t => now - t < span);
    return inSpan.length < max ? 0 : inSpan[inSpan.length - max] + span - now;
  });
  return Math.max(0, ...waits);
}

/** A day, in UTC as everywhere on Danbooru's server. */
function formatDay(seconds: number): string {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

/** What a block says: why, and until when. */
export function blockMessage(body: Answer['body']): string {
  const {reason, expires_at: end} = body;
  const why = typeof reason === 'string' ? ` (${reason})` : '';
  const until = Number.isInteger(end)
    ? `until ${formatDay(end as number)}`
    : 'until lifted';
  return `your account is blocked from sharing${why}, ${until}`;
}

const MESSAGES: Record<string, string> = {
  not_logged_in:
    'Danbooru refused to send the DMail. Check that you are logged in and that your account can send DMails.',
  dmail_limit:
    "Danbooru's DMail limit was reached. Try again in a few minutes.",
  dmail_failed: 'The DMail could not be sent. Try again later.',
  danbooru_unavailable: 'The server could not reach Danbooru. Try again later.',
  no_answer: 'The server did not answer. Try again later.',
  challenge_expired: 'The code expired before it was checked. Start again.',
  invalid_challenge: 'The code was not valid. Start again.',
  dmail_rejected: 'The DMail did not match. Please report this on GitHub.',
  unreadable: 'The answer of the server could not be read.',
  too_many_attempts: 'Too many attempts. Try again later.',
};

function messageOf(error: string, body: Answer['body']): string {
  if (error === 'account_too_new') {
    const from = body['eligible_at'];
    const rule = 'Accounts can share groups seven days after sign-up.';
    return Number.isInteger(from)
      ? `${rule} Yours can from ${formatDay(from as number)}.`
      : rule;
  }
  if (error === 'blocked') {
    const message = blockMessage(body);
    return `${message[0].toUpperCase()}${message.slice(1)}.`;
  }
  return MESSAGES[error] ?? `The verification failed (${error}).`;
}

/** Why a verification did not pass. */
export interface Failure {
  error: string;
  /** Another try can help. */
  isPassing: boolean;
}

function failure(error: string, body: Answer['body'] = {}): Failure {
  return {error: messageOf(error, body), isPassing: PASSING.has(error)};
}

function failureOf({status, body}: Answer): Failure {
  const error = status === 0 ? 'no_answer' : String(body['error'] ?? status);
  return failure(error, body);
}

/** The page of a Firefox content script. */
declare const content: {fetch?: typeof fetch} | undefined;

/**
 * A request to Danbooru as the page makes it. In Firefox a content script's
 * own `fetch` goes out as the extension, which Danbooru's check of the
 * origin refuses.
 */
function danbooruFetch(path: string, init: RequestInit): Promise<Response> {
  const pageFetch =
    typeof content !== 'undefined' && typeof content?.fetch === 'function'
      ? content.fetch.bind(content)
      : fetch;
  const csrf = document.querySelector<HTMLMetaElement>(
    'meta[name="csrf-token"]',
  );
  return pageFetch(`${location.origin}${path}`, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-CSRF-Token': csrf?.content ?? '',
    },
  });
}

/** A DMail as its address needs it. */
interface Dmail {
  id: number;
  key: string;
}

/** Sends the DMail with the code. */
async function sendDmail(
  userId: number,
  code: string,
): Promise<Dmail | Failure> {
  try {
    const res = await danbooruFetch('/dmails.json', {
      method: 'POST',
      body: JSON.stringify({
        dmail: {
          to_id: userId,
          title: 'Grouping Tags verification',
          body:
            'This DMail verifies your account for the Grouping Tags userscript. ' +
            'It is moved to your deleted DMails right after the check.\n\n' +
            // The server looks for this word, whichever script asks.
            `hit-verify:${code}`,
        },
      }),
    });
    if (res.status === 429) return failure('dmail_limit');
    if (res.status === 401 || res.status === 403 || res.redirected) {
      return failure('not_logged_in');
    }
    const dmail = res.ok ? ((await res.json()) as Partial<Dmail>) : null;
    if (Number.isInteger(dmail?.id) && typeof dmail?.key === 'string') {
      return dmail as Dmail;
    }
  } catch (error) {
    console.error('GroupingTags: the DMail could not be sent', error);
  }
  return failure('dmail_failed');
}

/** How a verification ended. */
export type Verified = {token: string} | Failure;

/** Sends the DMail, has the server check it, and deletes it. */
export async function runVerification(
  userId: number,
  progress: (text: string) => void,
): Promise<Verified> {
  progress('Getting a one-time code…');
  const challenge = await askSignIn('challenge', {user_id: userId});
  if (challenge.status !== 200) return failureOf(challenge);
  const code = challenge.body['challenge'];
  if (typeof code !== 'string' || !CODE.test(code)) {
    return failure('invalid_challenge');
  }

  progress('Sending the DMail to yourself…');
  GM_setValue(ATTEMPTS_KEY, [...recentAttempts(), Date.now()]);
  const dmail = await sendDmail(userId, code);
  if ('error' in dmail) return dmail;

  try {
    progress('Checking the DMail…');
    const proof = {challenge: code, dmail_id: dmail.id, dmail_key: dmail.key};
    let answer = await askSignIn('verify', proof);
    for (const wait of RETRY_MS) {
      if (answer.status !== 0 && answer.status !== 502) break;
      progress('Danbooru is slow to answer, trying again…');
      await new Promise(resolve => setTimeout(resolve, wait));
      answer = await askSignIn('verify', proof);
    }
    if (answer.status !== 200) return failureOf(answer);
    const {token, role, expires_at: expiresAt} = answer.body;
    if (typeof token !== 'string' || !Number.isInteger(expiresAt)) {
      return failure('unreadable');
    }
    const saved: Saved = {
      token,
      expiresAt: expiresAt as number,
      isAdmin: role === 'admin',
      verifiedAt: Date.now(),
    };
    GM_setValue(tokenKey(userId), saved);
    return {token};
  } finally {
    // Whether or not the check passed, and even if the tab closes now.
    danbooruFetch(`/dmails/${dmail.id}.json`, {
      method: 'PUT',
      body: JSON.stringify({dmail: {is_deleted: true}}),
      keepalive: true,
    }).catch(error =>
      console.error('GroupingTags: the DMail was not deleted', error),
    );
  }
}
