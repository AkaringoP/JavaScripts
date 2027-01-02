/**
 * @fileoverview Sends the groups from before there was a server, all of this
 * browser's at once. See docs/storage.md.
 */
import {GM_deleteValue, GM_getValue, GM_setValue} from '$';

import {sendUploads} from './api';
import type {Answer} from './api';
import {afterUpload, chooseUploads, packUploads} from './core/uploads';
import type {OldToShare, Outcome, Upload} from './core/uploads';
import {clearOldSent, countOld, readAllOld, readAllRows, updateRow} from './db';
import {blockMessage, dropToken} from './sign-in';

/** How many posts had old groups when none was left to share. */
const NONE_LEFT_KEY = 'grouping_tags_none_left_of';

const NOTHING: OldToShare = {posts: [], imported: 0, isPrivate: 0, broken: 0};

/** What there is to share. */
export async function findOldToShare(): Promise<OldToShare> {
  // Reading thousands of posts takes a good part of a second, and every post
  // page asks. The old groups are only read, so their number tells enough.
  const total = await countOld();
  if (total === 0 || GM_getValue(NONE_LEFT_KEY, 0) === total) return NOTHING;
  const [old, rows] = await Promise.all([readAllOld(), readAllRows()]);
  const found = chooseUploads(old, rows);
  if (found.posts.length === 0) GM_setValue(NONE_LEFT_KEY, total);
  return found;
}

/** The server lost what it was sent: the old groups can be shared again. */
export async function forgetOldSent(): Promise<void> {
  GM_deleteValue(NONE_LEFT_KEY);
  await clearOldSent();
}

/** A longer run is slowed down: the server takes 30 requests a minute. */
const REQUESTS_AT_ONCE = 15;
const PAUSE_MS = 2500;
const TRIES = 3;
const RETRY_MS = 3000;

/** Waits, or returns at once when the user stops. */
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Sends one request, and again when that can help. */
async function sendOne(
  posts: Upload[],
  token: string,
  signal: AbortSignal,
): ReturnType<typeof sendUploads> {
  for (let tries = 1; ; tries++) {
    const answer = await sendUploads(posts, token);
    const {status, body} = answer;
    const isTooFast = status === 429 && body['limit'] === 'requests_per_minute';
    const canRetry = status === 0 || status >= 500 || isTooFast;
    if (!canRetry || tries === TRIES || signal.aborted) return answer;
    const seconds = Number(body['retry_after']);
    await wait(isTooFast && seconds ? seconds * 1000 : RETRY_MS, signal);
    if (signal.aborted) return answer;
  }
}

/** Why the server did not take a request. */
function reasonOf({status, body}: Answer): string {
  if (status === 401) return 'your account has to be verified again';
  if (status === 403) return blockMessage(body);
  if (status === 429) {
    return 'the server takes no more today. Share the rest tomorrow';
  }
  if (body['error'] === 'writes_frozen') {
    return 'the server takes no changes at the moment';
  }
  return 'the server did not answer';
}

export interface UploadResult {
  /** How many posts ended in which way. */
  counts: Record<Outcome, number>;
  /** Why posts are left, null when none is. */
  stopped: string | null;
}

/**
 * Sends the groups. Each request's posts are noted as sent, so the next run
 * goes on where this one ended.
 *
 * @param progress Is told how many posts are through.
 * @param signal Stops it, after the request on its way.
 */
export async function shareOld(
  posts: Upload[],
  user: {id: number; token: string},
  progress: (sent: number) => void,
  signal: AbortSignal,
): Promise<UploadResult> {
  const counts = {applied: 0, kept: 0, same: 0, done: 0, invalid: 0};
  const batches = packUploads(posts);
  let sent = 0;
  for (const [i, batch] of batches.entries()) {
    if (i > 0 && batches.length > REQUESTS_AT_ONCE) {
      await wait(PAUSE_MS, signal);
    }
    if (signal.aborted) return {counts, stopped: 'you stopped it'};
    const answer = await sendOne(batch, user.token, signal);
    const {outcomes} = answer;
    if (!outcomes) {
      if (answer.status === 401) dropToken(user.id, user.token);
      return {counts, stopped: reasonOf(answer)};
    }
    await Promise.all(
      batch.map(async ({postId, groups}) => {
        const outcome = outcomes.get(postId) ?? 'invalid';
        counts[outcome]++;
        if (outcome === 'invalid') return;
        await updateRow(postId, row => afterUpload(row, groups, outcome));
      }),
    );
    sent += batch.length;
    progress(sent);
  }
  return {counts, stopped: null};
}
