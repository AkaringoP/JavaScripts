/**
 * @fileoverview Identity: one-time challenges, the DMail-to-self check and
 * signed tokens.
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

/** Three runs of the script with their retries (four attempts each) fit. */
export const IP_ATTEMPTS_PER_HOUR = 20;
/**
 * Per IPv6 /48, which one person can get for free from a tunnel broker:
 * without it, 65,536 /64s would each have their own 20.
 */
export const NET_ATTEMPTS_PER_HOUR = 100;
export const ATTEMPTS_KEPT_S = 30 * 86400;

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

/**
 * The first `groups` groups of an IPv6 address, written short; an IPv4
 * address (also one mapped into IPv6) as it is.
 */
function ipPrefix(ip: string, groups: number): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const part = (text: string | undefined) => (text ? text.split(':') : []);
  const all =
    tail === undefined
      ? part(head)
      : [
          ...part(head),
          ...Array(Math.max(0, 8 - part(head).length - part(tail).length)).fill(
            '0',
          ),
          ...part(tail),
        ];
  const prefix = all.slice(0, groups).map(g => parseInt(g, 16));
  return prefix.length === groups && prefix.every(Number.isInteger)
    ? prefix.map(n => n.toString(16)).join(':')
    : ip;
}

/**
 * What the per-address limit counts: an IPv4 address, or the /64 of an IPv6
 * address, which is what one connection usually gets.
 */
export function ipKey(ip: string): string {
  return ipPrefix(ip, 4);
}

/** What the per-network limit counts: an IPv6 /48, or an IPv4 address. */
export function netKey(ip: string): string {
  return ipPrefix(ip, 3);
}

/**
 * Keyed by the day, so hashes from different days cannot be linked. The
 * counts start again at 00:00 UTC with it.
 */
export async function hashIp(
  secret: string,
  key: string,
  now: number,
): Promise<string> {
  const day = new Date(now * 1000).toISOString().slice(0, 10);
  return sign(secret, `ip.${day}`, key);
}

/** Run daily: verification attempts are kept for 30 days. */
export async function deleteOldAttempts(
  db: D1Database,
  now: number,
): Promise<void> {
  await db
    .prepare('DELETE FROM auth_events WHERE created_at < ?')
    .bind(now - ATTEMPTS_KEPT_S)
    .run();
}

export interface ActiveBlock {
  reason: string;
  expires_at: number | null;
}

function activeBlock(
  db: D1Database,
  userId: number,
  now: number,
): Promise<ActiveBlock | null> {
  return db
    .prepare(
      'SELECT reason, expires_at FROM blocks WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)',
    )
    .bind(userId, now)
    .first<ActiveBlock>();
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
 * Checks a verification attempt. A challenge that is not ours or has expired
 * is turned away without a query. Otherwise the attempt takes one of the
 * address's 20 an hour and of its network's 100, in one statement so that
 * attempts sent together cannot pass the limits, and its row gets the
 * outcome at the end. An attempt over a limit writes nothing.
 */
export async function verify(
  env: AuthEnv,
  req: VerifyRequest,
  now: number,
): Promise<VerifyResult> {
  const {db, danbooru, secret} = env;
  const challenge = await readChallenge(secret, req.challenge, now);
  if (typeof challenge === 'string') return {ok: false, error: challenge};
  const {userId} = challenge;

  const reserved = await db
    .prepare(
      `INSERT INTO auth_events (user_id, outcome, ip_hash, net_hash, created_at)
       SELECT ?1, 'pending', ?2, ?3, ?4
       WHERE (SELECT COUNT(*) FROM (SELECT 1 FROM auth_events WHERE ip_hash = ?2 AND created_at > ?5 LIMIT ?6)) < ?6
         AND (SELECT COUNT(*) FROM (SELECT 1 FROM auth_events WHERE net_hash = ?3 AND created_at > ?5 LIMIT ?7)) < ?7
       RETURNING id`,
    )
    .bind(
      userId,
      await hashIp(secret, ipKey(req.ip), now),
      await hashIp(secret, netKey(req.ip), now),
      now,
      now - 3600,
      IP_ATTEMPTS_PER_HOUR,
      NET_ATTEMPTS_PER_HOUR,
    )
    .first<{id: number}>();
  if (reserved === null) return {ok: false, error: 'too_many_attempts'};

  async function done(result: VerifyResult): Promise<VerifyResult> {
    await db
      .prepare('UPDATE auth_events SET outcome = ? WHERE id = ?')
      .bind(result.ok ? 'ok' : result.error, reserved!.id)
      .run();
    return result;
  }
  const failed = (reason: 'not_found' | 'forbidden' | 'unavailable') =>
    done({
      ok: false,
      error:
        reason === 'unavailable' ? 'danbooru_unavailable' : 'dmail_rejected',
    });

  const dmail = await danbooru.getDmail(req.dmailId, req.dmailKey);
  if (!dmail.ok) return failed(dmail.reason);
  if (!checkSelfDmail(dmail.value, req.challenge, userId, challenge.issuedAt)) {
    return done({ok: false, error: 'dmail_rejected'});
  }

  // Only the user gets here, so only they learn about their block.
  const block = await activeBlock(db, userId, now);
  if (block) return done({ok: false, error: 'blocked', detail: {...block}});

  const user = await danbooru.getUser(userId);
  if (!user.ok) return failed(user.reason);
  if (user.value.is_banned !== false) {
    return done({ok: false, error: 'dmail_rejected'});
  }
  const signedUpAt = Date.parse(user.value.created_at) / 1000;
  if (!Number.isFinite(signedUpAt)) return failed('unavailable');
  const eligibleAt = Math.floor(signedUpAt) + MIN_ACCOUNT_AGE_S;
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
  return match ? tokenOwner(match[1], secret, admins, now) : null;
}

async function tokenOwner(
  token: string,
  secret: string,
  admins: ReadonlySet<number>,
  now: number,
): Promise<Caller | null> {
  const payload = await readToken(secret, token, now);
  if (payload === null) return null;
  const isAdmin = admins.has(payload.uid);
  return {
    userId: payload.uid,
    isAdmin,
    freshAdmin: isAdmin && now - payload.iat <= ADMIN_TOKEN_MAX_AGE_S,
  };
}

export interface Identified extends Caller {
  block: ActiveBlock | null;
}

/** For another Worker: whose token it is, and whether they are blocked. */
export async function identify(
  db: D1Database,
  token: string,
  secret: string,
  admins: ReadonlySet<number>,
  now: number,
): Promise<Identified | null> {
  const who = await tokenOwner(token, secret, admins, now);
  if (who === null) return null;
  return {...who, block: await activeBlock(db, who.userId, now)};
}
