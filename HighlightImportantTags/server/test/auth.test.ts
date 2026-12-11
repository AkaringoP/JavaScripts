import {env} from 'cloudflare:workers';
import {describe, expect, it} from 'vitest';
import {
  AuthEnv,
  CHALLENGE_TTL_S,
  IP_ATTEMPTS_PER_HOUR,
  NET_ATTEMPTS_PER_HOUR,
  TOKEN_TTL_S,
  adminIds,
  caller,
  checkSelfDmail,
  deleteOldAttempts,
  hashIp,
  ipKey,
  issueChallenge,
  netKey,
  issueToken,
  readChallenge,
  readToken,
  verify,
} from '../src/auth';
import {Danbooru, DanbooruDmail, Fetched} from '../src/danbooru';

const SECRET = 'test-secret-of-at-least-32-characters';
const NOW = 1_800_000_000;
const ME = 701499;
const OLD_ACCOUNT = '2020-01-01T00:00:00.000-05:00';

function iso(seconds: number, offset = '+09:00'): string {
  const shift = offset === '+09:00' ? 9 * 3600 : -5 * 3600;
  return new Date((seconds + shift) * 1000).toISOString().replace('Z', offset);
}

function selfDmail(
  challenge: string,
  at = NOW + 5,
  userId = ME,
): DanbooruDmail {
  return {
    id: 1,
    owner_id: userId,
    from_id: userId,
    to_id: userId,
    body: `Highlight Important Tags verification\n\nhit-verify:${challenge}`,
    created_at: iso(at),
  };
}

function fakeDanbooru(
  dmail: Fetched<DanbooruDmail>,
  createdAt = OLD_ACCOUNT,
  isBanned = false,
): Danbooru & {calls: number} {
  const fake = {
    calls: 0,
    getPost: async () => ({ok: false, reason: 'unavailable'}) as const,
    getDmail: async () => {
      fake.calls++;
      return dmail;
    },
    getUser: async (id: number) => {
      fake.calls++;
      return {
        ok: true,
        value: {id, created_at: createdAt, is_banned: isBanned},
      } as const;
    },
  };
  return fake;
}

function authEnv(danbooru: Danbooru): AuthEnv {
  return {db: env.DB, danbooru, secret: SECRET, admins: new Set([10])};
}

describe('challenges', () => {
  it('round-trips and expires after ten minutes', async () => {
    const c = await issueChallenge(SECRET, ME, NOW);
    expect(await readChallenge(SECRET, c, NOW + 60)).toEqual({
      userId: ME,
      issuedAt: NOW,
    });
    expect(await readChallenge(SECRET, c, NOW + CHALLENGE_TTL_S + 1)).toBe(
      'challenge_expired',
    );
  });

  it('rejects a changed payload, another secret, and a token used as a challenge', async () => {
    const c = await issueChallenge(SECRET, ME, NOW);
    const [, mac] = c.split('.');
    const forged = `${btoa(`1:${NOW}`).replace(/=+$/, '')}.${mac}`;
    expect(await readChallenge(SECRET, forged, NOW)).toBe('invalid_challenge');
    expect(await readChallenge('other', c, NOW)).toBe('invalid_challenge');
    const {token} = await issueToken(SECRET, ME, NOW);
    expect(await readChallenge(SECRET, token, NOW)).toBe('invalid_challenge');
    expect(await readChallenge(SECRET, 'garbage', NOW)).toBe(
      'invalid_challenge',
    );
  });
});

describe('tokens', () => {
  it('round-trips until it expires', async () => {
    const {token, payload} = await issueToken(SECRET, ME, NOW);
    expect(payload).toEqual({uid: ME, iat: NOW, exp: NOW + TOKEN_TTL_S});
    expect(await readToken(SECRET, token, NOW + 1)).toEqual(payload);
    expect(await readToken(SECRET, token, NOW + TOKEN_TTL_S)).toBeNull();
  });

  it('rejects tampering, another secret, and a challenge used as a token', async () => {
    const {token} = await issueToken(SECRET, ME, NOW);
    const [body, mac] = token.split('.');
    const other = btoa(
      JSON.stringify({uid: 10, iat: NOW, exp: NOW + 99}),
    ).replace(/=+$/, '');
    expect(await readToken(SECRET, `${other}.${mac}`, NOW)).toBeNull();
    expect(await readToken(SECRET, `${body}.${mac}x`, NOW)).toBeNull();
    expect(await readToken('other', token, NOW)).toBeNull();
    expect(
      await readToken(SECRET, await issueChallenge(SECRET, ME, NOW), NOW),
    ).toBeNull();
  });

  it('reads the caller from the Authorization header', async () => {
    const admins = adminIds('10, 11');
    const {token} = await issueToken(SECRET, 10, NOW);
    const req = new Request('https://hit.test', {
      headers: {Authorization: `Bearer ${token}`},
    });
    expect(await caller(req, SECRET, admins, NOW + 60)).toEqual({
      userId: 10,
      isAdmin: true,
      freshAdmin: true,
    });
    expect((await caller(req, SECRET, admins, NOW + 86401))?.freshAdmin).toBe(
      false,
    );
    expect(
      await caller(new Request('https://hit.test'), SECRET, admins, NOW),
    ).toBeNull();
  });
});

describe('checkSelfDmail', () => {
  it('accepts a DMail to yourself with the challenge, in any time zone', async () => {
    const c = await issueChallenge(SECRET, ME, NOW);
    expect(checkSelfDmail(selfDmail(c), c, ME, NOW)).toBe(true);
    const anonymous = {...selfDmail(c), created_at: iso(NOW + 5, '-05:00')};
    expect(checkSelfDmail(anonymous, c, ME, NOW)).toBe(true);
  });

  it('rejects a DMail to someone else, another challenge, or one older than the challenge', async () => {
    const c = await issueChallenge(SECRET, ME, NOW);
    expect(
      checkSelfDmail({...selfDmail(c), to_id: 5, owner_id: 5}, c, ME, NOW),
    ).toBe(false);
    expect(checkSelfDmail({...selfDmail(c), from_id: 5}, c, ME, NOW)).toBe(
      false,
    );
    const other = await issueChallenge(SECRET, ME, NOW - 1);
    expect(checkSelfDmail(selfDmail(other), c, ME, NOW)).toBe(false);
    expect(checkSelfDmail(selfDmail(c, NOW - 120), c, ME, NOW)).toBe(false);
  });
});

describe('verify', () => {
  async function attempt(danbooru: Danbooru, ip = '192.0.2.1', userId = ME) {
    const challenge = await issueChallenge(SECRET, userId, NOW);
    const d = danbooru as Danbooru & {
      dmailFor?: (c: string, uid: number) => void;
    };
    d.dmailFor?.(challenge, userId);
    return verify(
      authEnv(danbooru),
      {challenge, dmailId: 1, dmailKey: 'k', ip},
      NOW + 5,
    );
  }

  function goodDanbooru(createdAt = OLD_ACCOUNT, isBanned = false) {
    const d = fakeDanbooru(
      {ok: false, reason: 'unavailable'},
      createdAt,
      isBanned,
    );
    return Object.assign(d, {
      dmailFor(c: string, uid: number) {
        d.getDmail = async () => {
          d.calls++;
          return {ok: true, value: selfDmail(c, NOW + 5, uid)};
        };
      },
    });
  }

  async function outcomes(): Promise<string[]> {
    const {results} = await env.DB.prepare(
      'SELECT outcome FROM auth_events ORDER BY id',
    ).all<{outcome: string}>();
    return results.map(r => r.outcome);
  }

  it('issues a token for a DMail to yourself, and an admin role for admins', async () => {
    const result = await attempt(goodDanbooru());
    expect(result).toMatchObject({
      ok: true,
      role: 'user',
      expires_at: NOW + 5 + TOKEN_TTL_S,
    });
    const admin = await attempt(goodDanbooru(), '192.0.2.2', 10);
    expect(admin).toMatchObject({ok: true, role: 'admin'});
    expect(await outcomes()).toEqual(['ok', 'ok']);
  });

  it('refuses accounts under seven days old, with the date they qualify', async () => {
    const createdAt = iso(NOW - 86400);
    const result = await attempt(goodDanbooru(createdAt));
    expect(result).toEqual({
      ok: false,
      error: 'account_too_new',
      detail: {eligible_at: NOW - 86400 + 7 * 86400},
    });
  });

  it('refuses banned and blocked users', async () => {
    expect(await attempt(goodDanbooru(OLD_ACCOUNT, true))).toMatchObject({
      error: 'dmail_rejected',
    });
    await env.DB.prepare("INSERT INTO blocks VALUES (?, 'Spam', 10, ?, NULL)")
      .bind(ME, NOW)
      .run();
    expect(await attempt(goodDanbooru(), '192.0.2.9')).toMatchObject({
      error: 'blocked',
      detail: {reason: 'Spam', expires_at: null},
    });
  });

  it('tells a block and its reason only to the blocked user', async () => {
    await env.DB.prepare("INSERT INTO blocks VALUES (?, 'Spam', 10, ?, NULL)")
      .bind(ME, NOW)
      .run();
    const stranger = await attempt(
      fakeDanbooru({ok: false, reason: 'forbidden'}),
    );
    expect(stranger).toEqual({ok: false, error: 'dmail_rejected'});
  });

  it('gives no token when Danbooru answers without a usable sign-up date', async () => {
    const result = await attempt(goodDanbooru('not a date'));
    expect(result.ok).toBe(false);
  });

  it('reports Danbooru being unreachable separately from a bad DMail', async () => {
    expect(
      await attempt(fakeDanbooru({ok: false, reason: 'unavailable'})),
    ).toMatchObject({
      error: 'danbooru_unavailable',
    });
    expect(
      await attempt(fakeDanbooru({ok: false, reason: 'forbidden'})),
    ).toMatchObject({
      error: 'dmail_rejected',
    });
  });

  it('stops after twenty attempts an hour from one IP, before asking Danbooru', async () => {
    expect(IP_ATTEMPTS_PER_HOUR).toBe(20);
    for (let i = 0; i < IP_ATTEMPTS_PER_HOUR; i++) {
      await attempt(
        fakeDanbooru({ok: false, reason: 'forbidden'}),
        '192.0.2.1',
        1000 + i,
      );
    }
    const danbooru = goodDanbooru();
    expect(await attempt(danbooru)).toMatchObject({error: 'too_many_attempts'});
    expect(danbooru.calls).toBe(0);
    expect(await attempt(goodDanbooru(), '192.0.2.2')).toMatchObject({
      ok: true,
    });
  });

  it('writes nothing for an attempt over the limit', async () => {
    for (let i = 0; i < 40; i++) {
      await attempt(fakeDanbooru({ok: false, reason: 'forbidden'}));
    }
    expect(await outcomes()).toHaveLength(IP_ATTEMPTS_PER_HOUR);
  });

  it('holds the limit for attempts sent at the same moment', async () => {
    const danbooru = fakeDanbooru({ok: false, reason: 'forbidden'});
    const results = await Promise.all(
      Array.from({length: 40}, () => attempt(danbooru)),
    );
    expect(danbooru.calls).toBe(IP_ATTEMPTS_PER_HOUR);
    expect(
      results.filter(r => !r.ok && r.error === 'too_many_attempts'),
    ).toHaveLength(40 - IP_ATTEMPTS_PER_HOUR);
  });

  it('stops after a hundred attempts an hour from one IPv6 /48', async () => {
    expect(NET_ATTEMPTS_PER_HOUR).toBe(100);
    for (let i = 0; i < NET_ATTEMPTS_PER_HOUR / 10; i++) {
      for (let j = 0; j < 10; j++) {
        await attempt(
          fakeDanbooru({ok: false, reason: 'forbidden'}),
          `2001:db8:1:${i.toString(16)}::1`,
        );
      }
    }
    expect(await attempt(goodDanbooru(), '2001:db8:1:ff::1')).toMatchObject({
      error: 'too_many_attempts',
    });
    expect(await attempt(goodDanbooru(), '2001:db8:2:ff::1')).toMatchObject({
      ok: true,
    });
  });

  it("does not let a stranger's failures stop a user", async () => {
    for (let i = 0; i < 5; i++) {
      await attempt(fakeDanbooru({ok: false, reason: 'forbidden'}), '6.6.6.6');
    }
    expect(await attempt(goodDanbooru(), '203.0.113.1')).toMatchObject({
      ok: true,
    });
  });

  it('lets a user through after Danbooru was slow several times', async () => {
    for (let i = 0; i < 5; i++) {
      await attempt(fakeDanbooru({ok: false, reason: 'unavailable'}));
    }
    expect(await attempt(goodDanbooru())).toMatchObject({ok: true});
  });

  it('turns away a bad or expired challenge without a query or Danbooru', async () => {
    const danbooru = goodDanbooru();
    const result = await verify(
      authEnv(danbooru),
      {challenge: 'nope.nope', dmailId: 1, dmailKey: 'k', ip: '192.0.2.1'},
      NOW,
    );
    expect(result).toMatchObject({error: 'invalid_challenge'});
    const old = await issueChallenge(SECRET, ME, NOW - CHALLENGE_TTL_S - 10);
    expect(
      await verify(
        authEnv(danbooru),
        {challenge: old, dmailId: 1, dmailKey: 'k', ip: '192.0.2.1'},
        NOW,
      ),
    ).toMatchObject({error: 'challenge_expired'});
    expect(danbooru.calls).toBe(0);
    expect(await outcomes()).toEqual([]);
  });
});

describe('deleteOldAttempts', () => {
  it('deletes attempts older than 30 days and keeps the rest', async () => {
    const insert = (at: number) =>
      env.DB.prepare(
        "INSERT INTO auth_events (user_id, outcome, ip_hash, net_hash, created_at) VALUES (1, 'ok', 'h', 'h', ?)",
      ).bind(at);
    await env.DB.batch([
      insert(NOW - 31 * 86400),
      insert(NOW - 29 * 86400),
      insert(NOW),
    ]);
    await deleteOldAttempts(env.DB, NOW);
    const {results} = await env.DB.prepare(
      'SELECT created_at FROM auth_events ORDER BY created_at',
    ).all<{created_at: number}>();
    expect(results.map(r => r.created_at)).toEqual([NOW - 29 * 86400, NOW]);
  });
});

describe('ipKey', () => {
  it('keeps an IPv4 address and cuts an IPv6 address to its /64', () => {
    expect(ipKey('192.0.2.1')).toBe('192.0.2.1');
    expect(ipKey('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2');
    expect(ipKey('2001:db8:1:2::9')).toBe('2001:db8:1:2');
    expect(ipKey('2001:DB8:0001:0002:ffff::')).toBe('2001:db8:1:2');
    expect(ipKey('2001:db8::1')).toBe('2001:db8:0:0');
    expect(ipKey('::ffff:192.0.2.1')).toBe('192.0.2.1');
    expect(ipKey('2001:db8:1:3::1')).not.toBe(ipKey('2001:db8:1:2::1'));
  });
});

describe('hashIp', () => {
  it('changes from one day to the next', async () => {
    const today = await hashIp(SECRET, '192.0.2.1', NOW);
    expect(await hashIp(SECRET, '192.0.2.1', NOW + 60)).toBe(today);
    expect(await hashIp(SECRET, '192.0.2.1', NOW + 86400)).not.toBe(today);
    expect(today).not.toContain('192');
  });
});

describe('netKey', () => {
  it('keeps an IPv4 address and cuts an IPv6 address to its /48', () => {
    expect(netKey('192.0.2.1')).toBe('192.0.2.1');
    expect(netKey('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1');
    expect(netKey('2001:db8::1')).toBe('2001:db8:0');
    expect(netKey('::ffff:192.0.2.1')).toBe('192.0.2.1');
  });
});
