import {env} from 'cloudflare:workers';
import {describe, expect, it} from 'vitest';
import {issueChallenge} from '../src/auth';
import {Danbooru} from '../src/danbooru';
import {handle} from '../src/index';

const NOW = 1_800_000_000;
const ME = 701499;

function danbooruFor(challenge: () => string): Danbooru {
  return {
    getPost: async () => ({ok: false, reason: 'unavailable'}),
    getDmail: async () => ({
      ok: true,
      value: {
        id: 1,
        owner_id: ME,
        from_id: ME,
        to_id: ME,
        body: `hit-verify:${challenge()}`,
        created_at: new Date((NOW + 1) * 1000).toISOString(),
      },
    }),
    getUser: async id => ({
      ok: true,
      value: {id, created_at: '2020-01-01T00:00:00Z', is_banned: false},
    }),
  };
}

function post(path: string, body: unknown, danbooru: Danbooru) {
  return handle(
    new Request(`https://hit.test${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: {
        'CF-Connecting-IP': '192.0.2.1',
        'Content-Type': 'application/json',
      },
    }),
    env,
    {danbooru, now: () => NOW},
  );
}

describe('verification routes', () => {
  it('hands out a challenge and turns a matching DMail into a token', async () => {
    let challenge = '';
    const danbooru = danbooruFor(() => challenge);
    const res = await post('/v1/auth/challenge', {user_id: ME}, danbooru);
    challenge = ((await res.json()) as {challenge: string}).challenge;
    expect(challenge).toBe(
      await issueChallenge('test-secret-of-at-least-32-characters', ME, NOW),
    );

    const verified = await post(
      '/v1/auth/verify',
      {challenge, dmail_id: 1, dmail_key: 'k'},
      danbooru,
    );
    expect(verified.status).toBe(200);
    expect(await verified.json()).toMatchObject({ok: true, role: 'user'});
  });

  it('answers 400 for a malformed request and 403 for a rejected DMail', async () => {
    const danbooru = danbooruFor(() => 'other');
    expect(
      (await post('/v1/auth/challenge', {user_id: 'x'}, danbooru)).status,
    ).toBe(400);
    expect(
      (await post('/v1/auth/verify', {challenge: 1}, danbooru)).status,
    ).toBe(400);
    const challenge = await issueChallenge(
      'test-secret-of-at-least-32-characters',
      ME,
      NOW,
    );
    const res = await post(
      '/v1/auth/verify',
      {challenge, dmail_id: 1, dmail_key: 'k'},
      danbooru,
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({error: 'dmail_rejected'});
  });
});

describe('without TOKEN_SECRET', () => {
  it('refuses every POST', async () => {
    const res = await handle(
      new Request('https://hit.test/v1/auth/challenge', {
        method: 'POST',
        body: JSON.stringify({user_id: ME}),
      }),
      {...env, TOKEN_SECRET: ''},
      {danbooru: danbooruFor(() => ''), now: () => NOW},
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({error: 'not_configured'});
  });
});

describe('request bodies', () => {
  const send = (init: RequestInit) =>
    handle(
      new Request('https://hit.test/v1/auth/challenge', {
        method: 'POST',
        ...init,
      }),
      env,
      {danbooru: danbooruFor(() => ''), now: () => NOW},
    );

  it('needs JSON, so a web page cannot post without a preflight', async () => {
    const res = await send({
      body: JSON.stringify({user_id: ME}),
      headers: {'Content-Type': 'text/plain'},
    });
    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({error: 'unsupported_media_type'});
    expect(
      (
        await send({
          body: JSON.stringify({user_id: ME}),
          headers: {'Content-Type': 'application/json; charset=utf-8'},
        })
      ).status,
    ).toBe(200);
  });

  it('stops reading a streamed body after 4 KB', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(1024));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent++;
        if (sent > 100) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const res = await send({
      body: stream,
      headers: {'Content-Type': 'application/json'},
    });
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(20);
  });

  it('refuses a body over 4 KB', async () => {
    const res = await send({
      body: JSON.stringify({user_id: ME, pad: 'x'.repeat(5000)}),
      headers: {'Content-Type': 'application/json'},
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({error: 'too_large'});
  });
});

describe('every answer', () => {
  it('is not cached and not sniffed', async () => {
    const res = await handle(new Request('https://hit.test/v1/posts/1'), env, {
      danbooru: danbooruFor(() => ''),
      now: () => NOW,
    });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('is JSON even when something breaks', async () => {
    const broken = {
      prepare() {
        throw new Error('D1 is down');
      },
    } as unknown as D1Database;
    const res = await handle(
      new Request('https://hit.test/v1/posts/1'),
      {...env, DB: broken},
      {danbooru: danbooruFor(() => ''), now: () => NOW},
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({error: 'internal_error'});
  });
});
