import {env} from 'cloudflare:workers';
import {createScheduledController} from 'cloudflare:test';
import {describe, expect, it} from 'vitest';
import worker from '../src/index';
import {ADMIN, NOW, OLD_ADMIN, get, post, save, seed} from './helpers';

const VANDAL = 5;
const revert = (body: object) =>
  post(
    '/v1/admin/reverts',
    {user_id: VANDAL, since: NOW, ...body},
    {
      user: ADMIN,
    },
  );

describe('admin routes', () => {
  it('need an admin with a token from the last day', async () => {
    const as = async (user?: number) =>
      (await post('/v1/admin/freeze', {on: true}, {user})).body.error;
    expect(await as()).toBe('unauthorized');
    expect(await as(1)).toBe('not_admin');
    expect(await as(OLD_ADMIN)).toBe('fresh_token_required');
    expect((await post('/v1/admin/x', {}, {user: ADMIN})).status).toBe(404);
  });

  it("list a user's changes", async () => {
    await save(7, 0, {A: ['x']}, {user: VANDAL});
    const {body} = await get(`/v1/admin/users/${VANDAL}/versions`, {
      user: ADMIN,
    });
    expect(body).toMatchObject([{post_id: 7, version: 1, cause: 'save'}]);
  });
});

describe('a revert', () => {
  it("takes the user's changes back and leaves what others did later", async () => {
    await seed([
      {post: 1, version: 1, user: 1, groups: {A: ['a', 'b']}, at: NOW - 50},
      {post: 1, version: 2, user: VANDAL, groups: {Bad: ['a']}},
      {post: 1, version: 3, user: 2, groups: {Bad: ['a'], B: ['c']}},
      {post: 1, version: 4, user: VANDAL, groups: {Bad: ['a'], B: ['c', 'j']}},
      {post: 2, version: 1, user: VANDAL, groups: {Bad: ['a']}},
      {post: 3, version: 1, user: VANDAL, groups: {Ok: ['a']}, at: NOW - 50},
    ]);
    const dry = await revert({dry_run: true});
    expect(dry.body).toMatchObject({
      dry_run: true,
      posts: [1, 2],
      cursor: null,
    });
    expect((await get('/v1/posts/1')).body.version).toBe(4);

    expect((await revert({})).body).toMatchObject({posts: [1, 2]});
    expect((await get('/v1/posts/1')).body).toMatchObject({
      version: 5,
      groups: {A: ['a', 'b'], B: ['c']},
      user_id: ADMIN,
    });
    expect((await get('/v1/posts/2')).body).toMatchObject({groups: {}});
    expect((await get('/v1/posts/3')).body).toMatchObject({version: 1});
    // Again: nothing is left to take back.
    expect((await revert({})).body).toMatchObject({
      posts: [],
      unchanged: [1, 2],
    });
  });

  it('leaves a post whose groups would be too many', async () => {
    const named = (from: number, to: number) =>
      Object.fromEntries(
        Array.from({length: to - from}, (_, i) => [`G${from + i}`, ['x']]),
      );
    await seed([
      {post: 1, version: 1, user: 1, groups: named(0, 50), at: NOW - 50},
      {post: 1, version: 2, user: VANDAL, groups: named(10, 50)},
      {post: 1, version: 3, user: 2, groups: named(10, 60)},
      {post: 2, version: 1, user: VANDAL, groups: {Bad: ['a']}},
    ]);
    for (const dry_run of [true, false]) {
      expect((await revert({dry_run})).body).toMatchObject({
        posts: [2],
        too_large: [1],
        unchanged: [1],
      });
    }
    expect((await get('/v1/posts/1')).body.version).toBe(3);
  });

  it('goes on from its cursor', async () => {
    await seed(
      Array.from({length: 60}, (_, i) => ({
        post: i + 1,
        version: 1,
        user: VANDAL,
      })),
    );
    const first = (await revert({})).body;
    expect(first.posts).toHaveLength(50);
    expect(first.cursor).toBe(50);
    const second = (await revert({cursor: first.cursor})).body;
    expect(second.posts).toHaveLength(10);
    expect(second.cursor).toBeNull();
  });
});

describe('the Worker', () => {
  it('takes JSON only, and not too much of it', async () => {
    const send = (type: string, body: string) =>
      worker.fetch(
        new Request('https://api.test/v1/posts/1/groups', {
          method: 'POST',
          headers: {'Content-Type': type},
          body,
        }),
        env,
      );
    expect((await send('text/plain', '{}')).status).toBe(415);
    expect((await send('application/json', ' '.repeat(50_000))).status).toBe(
      413,
    );
    const res = await send('application/json', 'no json');
    expect(res.status).toBe(401);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('deletes old counts every day', async () => {
    await save(7, 0, {A: ['x']});
    const run = (now: number) =>
      worker.scheduled(
        createScheduledController({scheduledTime: now * 1000}),
        env,
      );
    const count = () =>
      env.DB.prepare('SELECT COUNT(*) AS n FROM usage').first('n');
    await run(NOW);
    expect(await count()).toBe(1);
    await run(NOW + 86400);
    expect(await count()).toBe(0);
  });
});
