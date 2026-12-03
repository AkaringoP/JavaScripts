/**
 * @fileoverview `POST /v1/posts/{id}/tags`: add, remove or move a mark.
 *
 * Order: token, the request's form and tag names, then the freeze, block,
 * requests per minute and limits (`preflight`), then Danbooru when the
 * operation needs the post, then the store, whose batch checks the limits
 * again. Every answer, a refusal included, carries the post's current state
 * so the script can redraw.
 */

import {Caller} from './auth';
import {Danbooru} from './danbooru';
import {
  Refusal,
  WriteCheck,
  isGateError,
  limitGate,
  limitReached,
  preflight,
} from './limits';
import {ErrorCode, Post, Slot, isValidTag} from './rules';
import {
  PostState,
  WriteResult,
  addMark,
  moveMark,
  readState,
  removeMark,
} from './store';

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

function refused(refusal: Refusal, state: PostState): Response {
  const {error, ...extra} = refusal;
  return answer(REFUSAL_STATUS[error], error, state, extra);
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
  if (!isValidTag(tag)) return answer(422, 'invalid_tag', await state());
  if (typeof replace === 'string' && !isValidTag(replace)) {
    return answer(422, 'invalid_replace', await state());
  }

  // Admin powers need a token from the last day; an older one acts as a user.
  const isAdmin = who.freshAdmin;
  const check: WriteCheck = {
    userId: who.userId,
    isAdmin,
    postId,
    tag,
    kind: op,
    slot: op === 'move' ? (slot as Slot) : undefined,
    events: replace === undefined ? 1 : 2,
    now,
  };
  const pre = await preflight(db, check);
  if (pre.refusal) return refused(pre.refusal, pre.state);
  if (op === 'add' && pre.state.tags.some(m => m.tag === tag)) {
    return answer(409, 'already_marked', pre.state);
  }
  if (op === 'move' && !pre.state.tags.some(m => m.tag === tag)) {
    return answer(404, 'not_marked', pre.state);
  }

  const post = op === 'remove' ? null : await fetchPost(danbooru, postId);
  if (post === 'post_not_found') return answer(404, post, pre.state);
  if (post === 'danbooru_unavailable') return answer(502, post, pre.state);

  const gate = isAdmin ? undefined : limitGate(db, check);
  let result: WriteResult;
  try {
    result =
      op === 'add'
        ? await addMark(db, {
            post: post as Post,
            tag,
            slot: slot as Slot,
            userId: who.userId,
            now,
            replace: replace as string | undefined,
            known: {marks: pre.state.tags, last: pre.last},
            gate,
          })
        : op === 'remove'
          ? await removeMark(db, {
              postId,
              tag,
              userId: who.userId,
              isAdmin,
              now,
              gate,
            })
          : await moveMark(db, {
              post: post as Post,
              tag,
              target: slot as Slot,
              userId: who.userId,
              now,
              known: pre.state.tags,
              gate,
            });
  } catch (error) {
    if (!isGateError(error)) throw error;
    return refused(await limitReached(db, check), await state());
  }

  return result.ok
    ? Response.json(result.state)
    : answer(STATUS[result.error], result.error, result.state);
}
