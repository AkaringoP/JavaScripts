import {env} from 'cloudflare:workers';
import {describe, expect, it, vi} from 'vitest';
import {SAVES} from '../src/limits';
import {BLOCKED, ADMIN, NOW, get, post, save, seed} from './helpers';

const countRows = async () =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM versions').first<{
    n: number;
  }>())!.n;

describe('reading', () => {
  it('answers a post without groups', async () => {
    expect(await get('/v1/posts/7')).toEqual({
      status: 200,
      body: {
        post_id: 7,
        version: 0,
        groups: {},
        user_id: null,
        updated_at: null,
      },
    });
  });

  it('needs no account, and answers the newest version', async () => {
    await save(7, 0, {A: ['x']});
    await save(7, 1, {A: ['x', 'y']}, {user: 2, now: NOW + 5});
    expect((await get('/v1/posts/7')).body).toEqual({
      post_id: 7,
      version: 2,
      groups: {A: ['x', 'y']},
      user_id: 2,
      updated_at: NOW + 5,
    });
  });

  it('pages through the history, newest first', async () => {
    await seed(
      Array.from({length: 25}, (_, i) => ({post: 7, version: i + 1, user: 1})),
    );
    const first = (await get('/v1/posts/7/history')).body;
    expect(first.map((v: {version: number}) => v.version)).toEqual(
      Array.from({length: 20}, (_, i) => 25 - i),
    );
    const rest = (await get(`/v1/posts/7/history?before=${first[19].id}`)).body;
    expect(rest.map((v: {version: number}) => v.version)).toEqual([
      5, 4, 3, 2, 1,
    ]);
  });

  it('answers 404 for anything else', async () => {
    for (const path of ['/', '/v1/posts/abc', '/v1/posts/0', '/v1/posts/7/x']) {
      expect((await get(path)).status).toBe(404);
    }
  });
});

describe('a save', () => {
  it('keeps what both of two users did from the same version', async () => {
    await save(7, 0, {A: ['x', 'y']});
    await save(7, 1, {A: ['x', 'y'], B: ['z']}, {user: 2});
    const {body} = await save(7, 1, {A: ['x']}, {user: 3});
    expect(body).toMatchObject({
      version: 3,
      groups: {A: ['x'], B: ['z']},
      user_id: 3,
    });
  });

  it('takes names that differ in case for one group', async () => {
    await save(7, 0, {Mei: ['x']});
    const {body} = await save(7, 0, {mei: ['y']}, {user: 2});
    expect(body).toMatchObject({version: 2, groups: {Mei: ['x', 'y']}});
    // One request can have both, and a user can change how it is spelled.
    await save(8, 0, {Mei: ['x'], mei: ['y']});
    expect((await get('/v1/posts/8')).body.groups).toEqual({Mei: ['x', 'y']});
    await save(8, 1, {mei: ['x', 'y']});
    expect((await get('/v1/posts/8')).body).toMatchObject({
      version: 2,
      groups: {mei: ['x', 'y']},
    });
  });

  it('shows two stored groups as one when their names differ in case', async () => {
    await seed([
      {post: 7, version: 1, user: 1, groups: {Mei: ['x'], mei: ['y']}},
    ]);
    expect((await get('/v1/posts/7')).body.groups).toEqual({Mei: ['x', 'y']});
    // A browser that shows them as one has not changed them.
    const {body} = await save(7, 1, {Mei: ['x', 'y']});
    expect(body.version).toBe(1);
    const changed = await save(7, 1, {Mei: ['y']});
    expect(changed.body).toMatchObject({version: 2, groups: {Mei: ['y']}});
  });

  it('lets several at once through', async () => {
    const answers = await Promise.all(
      [1, 2, 3, 4].map(user => save(7, 0, {[`G${user}`]: ['x']}, {user})),
    );
    expect(answers.map(a => a.status)).toEqual([200, 200, 200, 200]);
    const {body} = await get('/v1/posts/7');
    expect(body.version).toBe(4);
    expect(Object.keys(body.groups).sort()).toEqual(['G1', 'G2', 'G3', 'G4']);
  });

  it('writes nothing when nothing changes', async () => {
    await save(7, 0, {A: ['x', 'y'], B: ['z']});
    const {body} = await save(7, 1, {B: ['z'], A: ['y', 'x']}, {user: 2});
    expect(body).toMatchObject({version: 1, user_id: 1});
    await save(8, 0, {});
    expect(await countRows()).toBe(1);
  });

  it('deletes the groups as a version of its own', async () => {
    await save(7, 0, {A: ['x']});
    expect((await save(7, 1, {})).body).toMatchObject({version: 2, groups: {}});
  });

  it('refuses a version the post never had, and bad groups', async () => {
    await save(7, 0, {A: ['x']});
    for (const base of [2, -1, 1.5, '1', undefined]) {
      const answer = await save(7, base as number, {A: ['y']});
      expect(answer).toMatchObject({
        status: 400,
        body: {error: 'invalid_request', state: {version: 1}},
      });
    }
    expect(await save(7, 1, {A: ['Y']})).toMatchObject({
      status: 422,
      body: {error: 'invalid_groups', detail: 'tag: Y', state: {version: 1}},
    });
  });

  it('refuses a merge that makes too many groups', async () => {
    const fifty = (from: number) =>
      Object.fromEntries(
        Array.from({length: 50}, (_, i) => [`G${from + i}`, ['x']]),
      );
    await save(7, 0, fifty(0));
    expect(await save(7, 0, fifty(50), {user: 2})).toMatchObject({
      status: 422,
      body: {detail: 'too_many_groups'},
    });
  });
});

describe('who may save', () => {
  it('needs a token, and no block', async () => {
    expect(await save(7, 0, {A: ['x']}, {})).toMatchObject({
      status: 401,
      body: {error: 'unauthorized', state: {version: 0}},
    });
    expect(await save(7, 0, {A: ['x']}, {user: BLOCKED})).toMatchObject({
      status: 403,
      body: {error: 'blocked', reason: 'spam', expires_at: null},
    });
    expect(await countRows()).toBe(0);
  });

  it('refuses writes while hit-api does not answer, and still reads', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const hit = {check: () => Promise.reject(new Error('down'))};
    expect(await save(7, 0, {A: ['x']}, {user: 1, hit})).toMatchObject({
      status: 503,
      body: {error: 'auth_unavailable'},
    });
    expect((await get('/v1/posts/7', {hit})).status).toBe(200);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it('stops at a freeze, except for an admin', async () => {
    await post('/v1/admin/freeze', {on: true}, {user: ADMIN});
    expect(await save(7, 0, {A: ['x']})).toMatchObject({
      status: 503,
      body: {error: 'writes_frozen'},
    });
    expect((await save(7, 0, {A: ['x']}, {user: ADMIN})).status).toBe(200);
    await post('/v1/admin/freeze', {on: false}, {user: ADMIN});
    expect((await save(7, 1, {A: ['y']})).status).toBe(200);
  });
});

describe('the limits of a user', () => {
  const many = (n: number, at: number) =>
    seed(
      Array.from({length: n}, (_, i) => ({
        post: 1000 + i,
        version: 1,
        user: 1,
        at,
      })),
    );

  it('stops at 30 saves in ten minutes, also sent together', async () => {
    await many(28, NOW - 100);
    const answers = await Promise.all(
      [1, 2, 3, 4, 5].map(id => save(id, 0, {A: ['x']})),
    );
    expect(answers.filter(a => a.status === 200)).toHaveLength(2);
    expect(answers.find(a => a.status === 429)?.body).toMatchObject({
      error: 'rate_limited',
      limit: 'saves_per_10_minutes',
      retry_after: 500,
    });
    expect((await save(9, 0, {A: ['x']}, {user: 2})).status).toBe(200);
    expect(
      (await save(9, 1, {A: ['y']}, {user: 1, now: NOW + 501})).status,
    ).toBe(200);
  });

  it('stops at 300 saves a day', async () => {
    await many(SAVES[1].max, NOW - 3600);
    expect((await save(7, 0, {A: ['x']})).body).toMatchObject({
      limit: 'saves_per_day',
      retry_after: 86400 - 3600,
    });
  });

  it('stops at 30 requests a minute, refused ones included', async () => {
    for (let i = 0; i < 30; i++) await save(7, 5, {A: ['x']});
    expect((await save(7, 0, {A: ['x']})).body).toMatchObject({
      limit: 'requests_per_minute',
    });
    expect(
      (await save(7, 0, {A: ['x']}, {user: 1, now: NOW + 60})).status,
    ).toBe(200);
  });
});
