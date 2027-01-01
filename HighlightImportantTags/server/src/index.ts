/**
 * @fileoverview Entry point of the hit-api Worker: `handle` routes every
 * request. A daily Cron Trigger deletes what is kept only for a while.
 */

import {WorkerEntrypoint} from 'cloudflare:workers';
import {handleAdmin} from './admin';
import {
  Identified,
  adminIds,
  caller,
  deleteOldAttempts,
  identify,
  issueChallenge,
  verify,
} from './auth';
import {Danbooru, danbooruClient} from './danbooru';
import {deleteOldRequestCounts} from './limits';
import {readHistory, readState} from './store';
import {handleWrite} from './writes';

const MAX_BODY_BYTES = 4096;

const POST_ROUTE = /^\/v1\/posts\/(\d{1,10})(\/history|\/tags)?$/;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {'Content-Type': 'application/json; charset=utf-8'},
  });
}

function fail(status: number, error: string, extra = {}): Response {
  return json({error, ...extra}, status);
}

const AUTH_STATUS: Record<string, number> = {
  invalid_challenge: 400,
  too_many_attempts: 429,
  danbooru_unavailable: 502,
};

type Json = Record<string, unknown>;

/**
 * A POST's body as an object ({} when it is not one), or the refusal. JSON
 * only: a web page cannot send that to another site without a preflight,
 * which fails, since the API sends no CORS headers.
 */
/**
 * The body's bytes, or null once they pass the limit: reading stops there,
 * so a body sent without a length cannot make the Worker read all of it.
 */
async function readLimited(
  stream: ReadableStream<Uint8Array> | null,
): Promise<Uint8Array | null> {
  if (stream === null) return new Uint8Array();
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  chunks.reduce((at, chunk) => {
    bytes.set(chunk, at);
    return at + chunk.byteLength;
  }, 0);
  return bytes;
}

async function body(request: Request): Promise<Json | Response> {
  const type = request.headers.get('Content-Type') ?? '';
  if (type.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return fail(415, 'unsupported_media_type');
  }
  const tooLarge = () => fail(413, 'too_large');
  if (Number(request.headers.get('Content-Length')) > MAX_BODY_BYTES) {
    return tooLarge();
  }
  const bytes = await readLimited(request.body);
  if (bytes === null) return tooLarge();
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof value === 'object' && value !== null ? (value as Json) : {};
  } catch {
    return {};
  }
}

function positiveInt(value: unknown): number | null {
  return Number.isSafeInteger(value) && (value as number) > 0
    ? (value as number)
    : null;
}

export interface Deps {
  danbooru: Danbooru;
  now: () => number;
}

/** Every answer: JSON that is never cached and never sniffed. */
export async function handle(
  request: Request,
  env: Cloudflare.Env,
  deps: Deps,
): Promise<Response> {
  let res: Response;
  try {
    res = await route(request, env, deps);
  } catch (error) {
    console.error(error);
    res = fail(500, 'internal_error');
  }
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(res.body, {status: res.status, headers});
}

function hasSecret(env: Cloudflare.Env): boolean {
  return (env.TOKEN_SECRET ?? '').length >= 32;
}

async function route(
  request: Request,
  env: Cloudflare.Env,
  deps: Deps,
): Promise<Response> {
  const url = new URL(request.url);
  const now = deps.now();

  // Without the secret anyone could sign tokens, so refuse everything that
  // reads a token or writes.
  const needsSecret =
    request.method !== 'GET' || url.pathname.startsWith('/v1/admin/');
  if (needsSecret && !hasSecret(env)) {
    return fail(503, 'not_configured');
  }

  const b = request.method === 'POST' ? await body(request) : {};
  if (b instanceof Response) return b;

  if (request.method === 'POST' && url.pathname === '/v1/auth/challenge') {
    const userId = positiveInt(b.user_id);
    if (userId === null) return fail(400, 'invalid_request');
    return json({
      challenge: await issueChallenge(env.TOKEN_SECRET, userId, now),
    });
  }

  if (request.method === 'POST' && url.pathname === '/v1/auth/verify') {
    const dmailId = positiveInt(b.dmail_id);
    if (
      typeof b.challenge !== 'string' ||
      typeof b.dmail_key !== 'string' ||
      dmailId === null
    ) {
      return fail(400, 'invalid_request');
    }
    const result = await verify(
      {
        db: env.DB,
        danbooru: deps.danbooru,
        secret: env.TOKEN_SECRET,
        admins: adminIds(env.ADMIN_USER_IDS),
      },
      {
        challenge: b.challenge,
        dmailId,
        dmailKey: b.dmail_key,
        ip: request.headers.get('CF-Connecting-IP') ?? '',
      },
      now,
    );
    if (result.ok) return json(result);
    return fail(AUTH_STATUS[result.error] ?? 403, result.error, result.detail);
  }

  if (url.pathname.startsWith('/v1/admin/')) {
    const admins = adminIds(env.ADMIN_USER_IDS);
    const who = await caller(request, env.TOKEN_SECRET, admins, now);
    return (await handleAdmin(request, env.DB, who, url, b, now, admins))!;
  }

  const match = POST_ROUTE.exec(url.pathname);
  const route = `${request.method} ${match?.[2] ?? ''}`;
  if (match === null) return fail(404, 'not_found');
  const postId = Number(match[1]);
  switch (route) {
    case 'GET ':
      return json(await readState(env.DB, postId));
    case 'GET /history':
      return json(await readHistory(env.DB, postId));
    case 'POST /tags': {
      const admins = adminIds(env.ADMIN_USER_IDS);
      const who = await caller(request, env.TOKEN_SECRET, admins, now);
      return handleWrite(env.DB, deps.danbooru, who, postId, b, now);
    }
    default:
      return fail(404, 'not_found');
  }
}

/**
 * Tells the Worker of another script who a token belongs to, so that both
 * share the sign-in and the block list. Only a Worker of the same account
 * that binds to it (`entrypoint = "Identity"`) can call it: it has no route.
 */
export class Identity extends WorkerEntrypoint<Cloudflare.Env> {
  async check(token: string): Promise<Identified | null> {
    // Without the secret anyone could sign tokens. The caller must not take
    // this for a token that is merely wrong.
    if (!hasSecret(this.env)) throw new Error('not_configured');
    return identify(
      this.env.DB,
      token,
      this.env.TOKEN_SECRET,
      adminIds(this.env.ADMIN_USER_IDS),
      Math.floor(Date.now() / 1000),
    );
  }
}

export default {
  fetch(request: Request, env: Cloudflare.Env): Promise<Response> {
    return handle(request, env, {
      danbooru: danbooruClient(fetch, Number(env.OPERATOR_USER_ID)),
      now: () => Math.floor(Date.now() / 1000),
    });
  },

  async scheduled(controller: ScheduledController, env: Cloudflare.Env) {
    const now = Math.floor(controller.scheduledTime / 1000);
    await Promise.all([
      deleteOldAttempts(env.DB, now),
      deleteOldRequestCounts(env.DB, now),
    ]);
  },
} satisfies ExportedHandler<Cloudflare.Env>;
