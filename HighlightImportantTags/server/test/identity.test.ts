import {createExecutionContext} from 'cloudflare:test';
import {env} from 'cloudflare:workers';
import {describe, expect, it} from 'vitest';
import {issueToken} from '../src/auth';
import {Identity} from '../src/index';

const SECRET = 'test-secret-of-at-least-32-characters';
const now = () => Math.floor(Date.now() / 1000);

function check(token: string, more: Partial<Cloudflare.Env> = {}) {
  return new Identity(createExecutionContext(), {...env, ...more}).check(token);
}

async function tokenOf(userId: number, issuedAt = now()) {
  return (await issueToken(SECRET, userId, issuedAt)).token;
}

async function block(userId: number, expiresAt: number | null) {
  await env.DB.prepare("INSERT INTO blocks VALUES (?, 'spam', 10, 1, ?)")
    .bind(userId, expiresAt)
    .run();
}

describe('Identity, for the Worker of another script', () => {
  it('says whose token it is', async () => {
    expect(await check(await tokenOf(5))).toEqual({
      userId: 5,
      isAdmin: false,
      freshAdmin: false,
      block: null,
    });
  });

  it('tells a fresh admin token from an old one', async () => {
    expect(await check(await tokenOf(10))).toMatchObject({
      isAdmin: true,
      freshAdmin: true,
    });
    expect(await check(await tokenOf(10, now() - 2 * 86400))).toMatchObject({
      isAdmin: true,
      freshAdmin: false,
    });
  });

  it('carries a block that still runs, and no other', async () => {
    await block(5, null);
    await block(6, now() - 1);
    expect((await check(await tokenOf(5)))?.block).toEqual({
      reason: 'spam',
      expires_at: null,
    });
    expect((await check(await tokenOf(6)))?.block).toBeNull();
  });

  it('knows nobody by a wrong or an expired token', async () => {
    const [body] = (await tokenOf(5)).split('.');
    expect(await check(`${body}.AAAA`)).toBeNull();
    expect(await check('')).toBeNull();
    expect(await check(await tokenOf(5, now() - 91 * 86400))).toBeNull();
  });

  it('fails, rather than knowing nobody, without the secret', async () => {
    await expect(check(await tokenOf(5), {TOKEN_SECRET: ''})).rejects.toThrow(
      'not_configured',
    );
  });
});
