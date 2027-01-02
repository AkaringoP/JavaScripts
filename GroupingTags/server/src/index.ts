/**
 * @fileoverview Entry point of the groupingtags-api Worker: `handle` routes
 * every request. A daily Cron Trigger deletes old request counts. What it
 * does and why: docs/server.md.
 */

import {handleAdmin} from './admin';
import {LIMITS} from '../../src/core/rules';
import {fail, idOf, readBody} from './http';
import {IdentityService, callerOf} from './identity';
import {deleteOldUsage} from './limits';
import {readStats} from './stats';
import {readHistory, readState} from './store';
import {handleUpload} from './uploads';
import {handleSave} from './writes';

const POST_ROUTE = /^\/v1\/posts\/(\d{1,10})(\/history|\/groups)?$/;

/** Room for the largest groups, and for what JSON may add around them. */
const SAVE_BYTES = LIMITS.bytes + 8 * 1024;

export interface Deps {
  hit: IdentityService;
  /** Unix seconds. */
  now: () => number;
}

/** Every answer: JSON that is never cached and never sniffed. */
export async function handle(
  request: Request,
  env: Pick<Cloudflare.Env, 'DB'>,
  deps: Deps,
): Promise<Response> {
  let res: Response;
  try {
    res = await route(request, env.DB, deps);
  } catch (error) {
    console.error(error);
    res = fail(500, 'internal_error');
  }
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(res.body, {status: res.status, headers});
}

async function route(
  request: Request,
  db: D1Database,
  deps: Deps,
): Promise<Response> {
  const url = new URL(request.url);
  const {method} = request;
  const now = deps.now();

  const isUpload = url.pathname === '/v1/uploads';
  const body =
    method === 'POST'
      ? await readBody(request, isUpload ? LIMITS.uploadBytes : SAVE_BYTES)
      : {};
  if (body instanceof Response) return body;
  const caller = () => callerOf(request, deps.hit);

  if (url.pathname.startsWith('/v1/admin/')) {
    return handleAdmin(method, url, db, await caller(), body, now);
  }
  if (method === 'POST' && isUpload) {
    return handleUpload(db, await caller(), body, now);
  }

  if (method === 'GET' && url.pathname === '/v1/stats') {
    return Response.json(await readStats(db, now));
  }

  const match = POST_ROUTE.exec(url.pathname);
  const postId = idOf(Number(match?.[1]));
  if (match === null || postId === null) return fail(404, 'not_found');
  switch (`${method} ${match[2] ?? ''}`) {
    case 'GET ':
      return Response.json(await readState(db, postId));
    case 'GET /history': {
      const before = idOf(Number(url.searchParams.get('before')));
      return Response.json(await readHistory(db, postId, before));
    }
    case 'POST /groups':
      return handleSave(db, await caller(), postId, body, now);
    default:
      return fail(404, 'not_found');
  }
}

export default {
  fetch(request: Request, env: Cloudflare.Env): Promise<Response> {
    return handle(request, env, {
      hit: env.HIT,
      now: () => Math.floor(Date.now() / 1000),
    });
  },

  async scheduled(controller: ScheduledController, env: Cloudflare.Env) {
    await deleteOldUsage(env.DB, Math.floor(controller.scheduledTime / 1000));
  },
} satisfies ExportedHandler<Cloudflare.Env>;
