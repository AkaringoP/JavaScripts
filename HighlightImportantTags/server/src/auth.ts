/**
 * @fileoverview Identity: one-time challenges, the DMail-to-self check and
 * signed tokens. See TASK.md, section 4.
 *
 * Nothing about a session is stored. A challenge and a token are both a
 * payload with an HMAC-SHA256 signature; the label in the signed text keeps
 * one from being used as the other.
 */

import {Danbooru, DanbooruDmail} from './danbooru';

export const CHALLENGE_TTL_S = 600;
export const TOKEN_TTL_S = 90 * 86400;
export const ADMIN_TOKEN_MAX_AGE_S = 86400;
export const MIN_ACCOUNT_AGE_S = 7 * 86400;
/** Allowed difference between Danbooru's clock and the Worker's. */
const CLOCK_SKEW_S = 60;

export const IP_ATTEMPTS_PER_HOUR = 10;
export const USER_FAILURES_PER_DAY = 5;

export type AuthError =
  | 'invalid_challenge'
  | 'challenge_expired'
  | 'dmail_rejected'
  | 'account_too_new'
  | 'blocked'
  | 'too_many_attempts'
  | 'danbooru_unavailable';

export interface TokenPayload {
  uid: number;
  iat: number;
  exp: number;
}

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  const text = String.fromCharCode(...bytes);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

async function hmac(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    {name: 'HMAC', hash: 'SHA-256'},
    false,
    ['sign'],
  );
  return new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(message)),
  );
}

/** Constant-time comparison of two signatures. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  return a.reduce((diff, byte, i) => diff | (byte ^ b[i]), 0) === 0;
}

async function sign(secret: string, label: string, body: string) {
  return base64url(await hmac(secret, `${label}.${body}`));
}

async function signed(
  secret: string,
  label: string,
  value: string,
): Promise<string | null> {
  const [body, mac, extra] = value.split('.');
  if (!body || !mac || extra !== undefined) return null;
  try {
    const expected = await hmac(secret, `${label}.${body}`);
    if (!sameBytes(expected, fromBase64url(mac))) return null;
    return new TextDecoder().decode(fromBase64url(body));
  } catch {
    return null;
  }
}

export async function issueChallenge(
  secret: string,
  userId: number,
  now: number,
): Promise<string> {
  const body = base64url(encoder.encode(`${userId}:${now}`));
  return `${body}.${await sign(secret, 'challenge', body)}`;
}

export async function readChallenge(
  secret: string,
  challenge: string,
  now: number,
): Promise<{userId: number; issuedAt: number} | AuthError> {
  const text = await signed(secret, 'challenge', challenge);
  const match = text === null ? null : /^(\d+):(\d+)$/.exec(text);
  if (match === null) return 'invalid_challenge';
  const issuedAt = Number(match[2]);
  if (now - issuedAt > CHALLENGE_TTL_S || issuedAt > now + CLOCK_SKEW_S) {
    return 'challenge_expired';
  }
  return {userId: Number(match[1]), issuedAt};
}

export async function issueToken(
  secret: string,
  userId: number,
  now: number,
): Promise<{token: string; payload: TokenPayload}> {
  const payload = {uid: userId, iat: now, exp: now + TOKEN_TTL_S};
  const body = base64url(encoder.encode(JSON.stringify(payload)));
  return {token: `${body}.${await sign(secret, 'token', body)}`, payload};
}

export async function readToken(
  secret: string,
  token: string,
  now: number,
): Promise<TokenPayload | null> {
  const text = await signed(secret, 'token', token);
  if (text === null) return null;
  try {
    const p = JSON.parse(text) as TokenPayload;
    const valid =
      Number.isInteger(p.uid) &&
      Number.isInteger(p.iat) &&
      Number.isInteger(p.exp) &&
      p.exp > now;
    return valid ? p : null;
  } catch {
    return null;
  }
}

/**
 * A DMail proves who sent it only when the user sent it to themself (the
 * recipient of any other DMail holds a key too), it carries this challenge,
 * and it was written after the challenge was issued.
 */
export function checkSelfDmail(
  dmail: DanbooruDmail,
  challenge: string,
  userId: number,
  issuedAt: number,
): boolean {
  const createdAt = Date.parse(dmail.created_at) / 1000;
  return (
    dmail.from_id === userId &&
    dmail.to_id === userId &&
    dmail.owner_id === userId &&
    dmail.body.includes(`hit-verify:${challenge}`) &&
    createdAt >= issuedAt - CLOCK_SKEW_S
  );
}

export function adminIds(list: string | undefined): Set<number> {
  return new Set(
    (list ?? '')
      .split(',')
      .map(s => Number(s.trim()))
      .filter(n => Number.isInteger(n) && n > 0),
  );
}

/** Keyed by the day, so hashes from different days cannot be linked. */
export async function hashIp(
  secret: string,
  ip: string,
  now: number,
): Promise<string> {
  const day = new Date(now * 1000).toISOString().slice(0, 10);
  return sign(secret, `ip.${day}`, ip);
}

export interface VerifyRequest {
  challenge: string;
  dmailId: number;
  dmailKey: string;
  ip: string;
}

export type VerifyResult =
  | {ok: true; token: string; role: 'admin' | 'user'; expires_at: number}
  | {ok: false; error: AuthError; detail?: Record<string, unknown>};

export interface AuthEnv {
  db: D1Database;
  danbooru: Danbooru;
  secret: string;
  admins: ReadonlySet<number>;
}

/**
 * Checks a verification attempt. Limits and the challenge are checked before
 * any request to Danbooru; every attempt is logged with its outcome.
 */
export async function verify(
  env: AuthEnv,
  req: VerifyRequest,
  now: number,
): Promise<VerifyResult> {
  const {db, danbooru, secret} = env;
  const ipHash = await hashIp(secret, req.ip, now);
  const challenge = await readChallenge(secret, req.challenge, now);
  const userId = typeof challenge === 'string' ? 0 : challenge.userId;

  async function done(result: VerifyResult): Promise<VerifyResult> {
    const outcome = result.ok ? 'ok' : result.error;
    await db
      .prepare(
        'INSERT INTO auth_events (user_id, outcome, ip_hash, created_at) VALUES (?, ?, ?, ?)',
      )
      .bind(userId, outcome, ipHash, now)
      .run();
    return result;
  }

  const [byIp, byUser] = await db.batch<{n: number}>([
    db
      .prepare(
        'SELECT COUNT(*) AS n FROM auth_events WHERE ip_hash = ? AND created_at > ?',
      )
      .bind(ipHash, now - 3600),
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM auth_events WHERE user_id = ? AND user_id != 0 AND outcome != 'ok' AND created_at > ?",
      )
      .bind(userId, now - 86400),
  ]);
  if (
    byIp.results[0].n >= IP_ATTEMPTS_PER_HOUR ||
    byUser.results[0].n >= USER_FAILURES_PER_DAY
  ) {
    return done({ok: false, error: 'too_many_attempts'});
  }
  if (typeof challenge === 'string') return done({ok: false, error: challenge});

  const block = await db
    .prepare(
      'SELECT reason, expires_at FROM blocks WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)',
    )
    .bind(userId, now)
    .first<{reason: string; expires_at: number | null}>();
  if (block) return done({ok: false, error: 'blocked', detail: block});

  const dmail = await danbooru.getDmail(req.dmailId, req.dmailKey);
  if (!dmail.ok) {
    return done({
      ok: false,
      error:
        dmail.reason === 'unavailable'
          ? 'danbooru_unavailable'
          : 'dmail_rejected',
    });
  }
  if (!checkSelfDmail(dmail.value, req.challenge, userId, challenge.issuedAt)) {
    return done({ok: false, error: 'dmail_rejected'});
  }

  const user = await danbooru.getUser(userId);
  if (!user.ok) {
    return done({
      ok: false,
      error:
        user.reason === 'unavailable'
          ? 'danbooru_unavailable'
          : 'dmail_rejected',
    });
  }
  if (user.value.is_banned) return done({ok: false, error: 'dmail_rejected'});
  const eligibleAt =
    Math.floor(Date.parse(user.value.created_at) / 1000) + MIN_ACCOUNT_AGE_S;
  if (eligibleAt > now) {
    return done({
      ok: false,
      error: 'account_too_new',
      detail: {eligible_at: eligibleAt},
    });
  }

  const {token, payload} = await issueToken(secret, userId, now);
  const role = env.admins.has(userId) ? 'admin' : 'user';
  return done({ok: true, token, role, expires_at: payload.exp});
}

export interface Caller {
  userId: number;
  isAdmin: boolean;
  /** Admin actions need a token issued in the last day. */
  freshAdmin: boolean;
}

/** Reads `Authorization: Bearer <token>`; null when missing or invalid. */
export async function caller(
  request: Request,
  secret: string,
  admins: ReadonlySet<number>,
  now: number,
): Promise<Caller | null> {
  const match = /^Bearer (\S+)$/.exec(
    request.headers.get('Authorization') ?? '',
  );
  const payload = match ? await readToken(secret, match[1], now) : null;
  if (payload === null) return null;
  const isAdmin = admins.has(payload.uid);
  return {
    userId: payload.uid,
    isAdmin,
    freshAdmin: isAdmin && now - payload.iat <= ADMIN_TOKEN_MAX_AGE_S,
  };
}
