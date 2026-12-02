/**
 * @fileoverview Entry point of the hit-api Worker. Routes are listed in
 * TASK.md, section 5, "Endpoints".
 */

import {handleAdmin} from './admin';
import {adminIds, caller, issueChallenge, verify} from './auth';
import {Danbooru, danbooruClient} from './danbooru';
import {readHistory, readState} from './store';
import {handleWrite} from './writes';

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

async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const value = await request.json();
    return typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : {};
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

export async function handle(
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
  if (needsSecret && (env.TOKEN_SECRET ?? '').length < 32) {
    return fail(503, 'not_configured');
  }

  if (request.method === 'POST' && url.pathname === '/v1/auth/challenge') {
    const userId = positiveInt((await body(request)).user_id);
    if (userId === null) return fail(400, 'invalid_request');
    return json({
      challenge: await issueChallenge(env.TOKEN_SECRET, userId, now),
    });
  }

  if (request.method === 'POST' && url.pathname === '/v1/auth/verify') {
    const b = await body(request);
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
    const b = request.method === 'GET' ? {} : await body(request);
    return (await handleAdmin(request, env.DB, who, url, b, now))!;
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
      return handleWrite(
        env.DB,
        deps.danbooru,
        who,
        postId,
        await body(request),
        now,
      );
    }
    default:
      return fail(404, 'not_found');
  }
}

export default {
  fetch(request: Request, env: Cloudflare.Env): Promise<Response> {
    return handle(request, env, {
      danbooru: danbooruClient(fetch, Number(env.OPERATOR_USER_ID)),
      now: () => Math.floor(Date.now() / 1000),
    });
  },
} satisfies ExportedHandler<Cloudflare.Env>;
