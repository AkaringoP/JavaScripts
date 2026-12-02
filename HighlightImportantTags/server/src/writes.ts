/**
 * @fileoverview `POST /v1/posts/{id}/tags`: add, remove or move a mark.
 *
 * Order: token, then the freeze, block and rate checks, then Danbooru when
 * the operation needs the post, then the store. Every answer, a refusal
 * included, carries the post's current state so the script can redraw.
 */

import {Caller} from './auth';
import {Danbooru} from './danbooru';
import {Refusal, checkWrite} from './limits';
import {ErrorCode, Post, Slot} from './rules';
import {PostState, addMark, moveMark, readState, removeMark} from './store';

const STATUS: Record<ErrorCode, number> = {
  invalid_tag: 422,
  tag_not_on_post: 422,
  invalid_replace: 422,
  uploader_slot_locked: 403,
  already_marked: 409,
  slots_full: 409,
  not_marked: 404,
};

const MESSAGES: Record<string, string> = {
  invalid_tag: 'That is not a valid tag name.',
  tag_not_on_post: 'That tag is not on this post.',
  invalid_replace: 'Only an asleep uploader mark of your own can be replaced.',
  uploader_slot_locked: 'Only the uploader can change this mark.',
  already_marked: 'That tag is already marked.',
  slots_full: 'All slots of that kind are taken.',
  not_marked: 'That tag is not marked.',
  writes_frozen: 'Changes are paused for now. Try again later.',
  blocked: 'Your account is blocked from making changes.',
  rate_limited: 'Too many changes. Try again later.',
  post_not_found: 'Danbooru has no such post.',
  danbooru_unavailable: 'Danbooru could not be reached. Try again later.',
  unauthorized: 'Verify your account first.',
  invalid_request: 'The request is not valid.',
};

export type WriteBody = Record<string, unknown>;

function answer(
  status: number,
  error: string,
  state: PostState,
  extra: object = {},
): Response {
  return Response.json(
    {error, message: MESSAGES[error], ...extra, state},
    {status},
  );
}

const REFUSAL_STATUS: Record<Refusal['error'], number> = {
  writes_frozen: 503,
  blocked: 403,
  rate_limited: 429,
};

function isSlot(value: unknown): value is Slot {
  return value === 'uploader' || value === 'community';
}

/** The post as the Worker needs it, or the error to answer with. */
async function fetchPost(
  danbooru: Danbooru,
  postId: number,
): Promise<Post | 'post_not_found' | 'danbooru_unavailable'> {
  const res = await danbooru.getPost(postId);
  if (!res.ok) {
    return res.reason === 'not_found'
      ? 'post_not_found'
      : 'danbooru_unavailable';
  }
  return {
    id: res.value.id,
    uploaderId: res.value.uploader_id,
    tags: new Set(res.value.tag_string.split(' ').filter(Boolean)),
  };
}

export async function handleWrite(
  db: D1Database,
  danbooru: Danbooru,
  who: Caller | null,
  postId: number,
  b: WriteBody,
  now: number,
): Promise<Response> {
  const state = () => readState(db, postId);
  if (who === null) return answer(401, 'unauthorized', await state());

  const {op, tag, slot, replace} = b;
  const valid =
    typeof tag === 'string' &&
    ((op === 'add' && isSlot(slot)) ||
      op === 'remove' ||
      (op === 'move' && isSlot(slot))) &&
    (replace === undefined || (op === 'add' && typeof replace === 'string'));
  if (!valid) return answer(400, 'invalid_request', await state());

  // Admin powers need a token from the last day; an older one acts as a user.
  const isAdmin = who.freshAdmin;
  const refusal = await checkWrite(db, {
    userId: who.userId,
    isAdmin,
    postId,
    tag,
    kind: op,
    now,
  });
  if (refusal) {
    const {error, ...extra} = refusal;
    return answer(REFUSAL_STATUS[error], error, await state(), extra);
  }

  const needsPost = op === 'add' || (op === 'move' && slot === 'uploader');
  const post = needsPost ? await fetchPost(danbooru, postId) : null;
  if (post === 'post_not_found') return answer(404, post, await state());
  if (post === 'danbooru_unavailable') return answer(502, post, await state());

  const result =
    op === 'add'
      ? await addMark(db, {
          post: post as Post,
          tag,
          slot: slot as Slot,
          userId: who.userId,
          now,
          replace: replace as string | undefined,
        })
      : op === 'remove'
        ? await removeMark(db, {postId, tag, userId: who.userId, isAdmin, now})
        : await moveMark(db, {
            postId,
            post,
            tag,
            target: slot as Slot,
            userId: who.userId,
            now,
          });

  return result.ok
    ? Response.json(result.state)
    : answer(STATUS[result.error], result.error, result.state);
}
