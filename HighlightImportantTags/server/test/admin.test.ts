import {env} from 'cloudflare:workers';
import {describe, expect, it} from 'vitest';
import {issueToken} from '../src/auth';
import {Danbooru} from '../src/danbooru';
import {handle} from '../src/index';
import {addMark, moveMark, readState, removeMark} from '../src/store';
import {Post} from '../src/rules';

const SECRET = 'test-secret-of-at-least-32-characters';
const ADMIN = 10;
const NOW = 1_800_000_000;
const db = env.DB;

const noDanbooru: Danbooru = {
  getPost: async () => ({ok: false, reason: 'unavailable'}),
  getDmail: async () => ({ok: false, reason: 'unavailable'}),
  getUser: async () => ({ok: false, reason: 'unavailable'}),
};

async function call(
  method: string,
  path: string,
  body?: unknown,
  opts: {userId?: number; issuedAt?: number; now?: number} = {},
) {
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  if (opts.userId !== 0) {
    const {token} = await issueToken(
      SECRET,
      opts.userId ?? ADMIN,
      opts.issuedAt ?? NOW,
    );
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await handle(
    new Request(`https://hit.test/v1/admin${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    {danbooru: noDanbooru, now: () => opts.now ?? NOW},
  );
  return {
    status: res.status,
    body: (await res.json()) as Record<string, unknown>,
  };
}

const post: Post = {
  id: 1,
  uploaderId: 1,
  tags: new Set('a b c d e f g h i j'.split(' ')),
};
const add = (
  tag: string,
  userId: number,
  slot: 'uploader' | 'community' = 'community',
  now = NOW,
) => addMark(db, {post, tag, slot, userId, now});
const tags = async () =>
  (await readState(db, 1)).tags.map(m => [m.tag, m.slot, m.user_id]).sort();

describe('access', () => {
  it('needs an admin token from the last day', async () => {
    expect(
      (await call('GET', '/overview', undefined, {userId: 0})).status,
    ).toBe(401);
    expect(
      (await call('GET', '/overview', undefined, {userId: 20})).body,
    ).toEqual({
      error: 'not_admin',
    });
    const stale = await call('GET', '/overview', undefined, {
      issuedAt: NOW - 86401,
    });
    expect(stale).toEqual({status: 401, body: {error: 'fresh_token_required'}});
    expect((await call('GET', '/overview')).status).toBe(200);
  });
});

describe('blocks and freeze', () => {
  it('blocks for a number of days or until lifted, and unblocks', async () => {
    const res = await call('POST', '/blocks', {
      user_id: 20,
      reason: 'Spam',
      days: 3,
    });
    expect(res.body).toEqual({
      user_id: 20,
      reason: 'Spam',
      created_by: ADMIN,
      created_at: NOW,
      expires_at: NOW + 3 * 86400,
    });
    await call('POST', '/blocks', {user_id: 21, reason: 'Vandalism'});
    const blocks = (await call('GET', '/overview')).body.blocks as Array<{
      user_id: number;
    }>;
    expect(blocks.map(b => b.user_id).sort()).toEqual([20, 21]);
    expect((await call('DELETE', '/blocks/20')).body).toEqual({
      user_id: 20,
      removed: true,
    });
    expect(
      (await call('POST', '/blocks', {user_id: 20, reason: ''})).status,
    ).toBe(400);
    expect(
      (await call('POST', '/blocks', {user_id: 20, reason: 'x', days: -1}))
        .status,
    ).toBe(400);
  });

  it('does not block an admin', async () => {
    expect(
      await call('POST', '/blocks', {user_id: ADMIN, reason: 'Oops'}),
    ).toEqual({status: 400, body: {error: 'cannot_block_admin'}});
    const {results} = await db.prepare('SELECT * FROM blocks').all();
    expect(results).toEqual([]);
  });

  it('answers 400 for an id that is not a user', async () => {
    expect(await call('GET', '/users/0')).toEqual({
      status: 400,
      body: {error: 'invalid_request'},
    });
    expect((await call('DELETE', '/blocks/0')).status).toBe(400);
    expect((await call('GET', '/posts/0/events')).status).toBe(400);
  });

  it('turns the freeze on and off', async () => {
    expect((await call('POST', '/freeze', {on: true})).body).toEqual({
      frozen: true,
    });
    expect((await call('GET', '/overview')).body.frozen).toBe(true);
    await call('POST', '/freeze', {on: false});
    expect((await call('GET', '/overview')).body.frozen).toBe(false);
  });
});

describe('overview and user detail', () => {
  it('counts the last days by day, user and post', async () => {
    await add('a', 20);
    await add('b', 20);
    await removeMark(db, {
      postId: 1,
      tag: 'a',
      userId: 21,
      isAdmin: false,
      now: NOW,
    });
    const o = (await call('GET', '/overview?days=7')).body;
    expect(o.daily).toEqual([
      {day: '2027-01-15', adds: 2, removes: 1, moves: 0, others_removed: 1},
    ]);
    expect(o.top_writers).toEqual([
      {user_id: 20, n: 2},
      {user_id: 21, n: 1},
    ]);
    expect(o.top_removers).toEqual([{user_id: 21, n: 1}]);
    expect(o.busiest_posts).toEqual([{post_id: 1, n: 3}]);

    const u = (await call('GET', '/users/21')).body;
    expect(u.counts).toMatchObject({events: 1, removes: 1, others_removed: 1});
    expect((u.recent as unknown[]).length).toBe(1);
    expect((await call('GET', '/posts/1/events')).body).toHaveLength(3);
  });

  it('leaves out what happened before the period', async () => {
    await add('a', 20, 'community', NOW - 8 * 86400);
    await db
      .prepare(
        "INSERT INTO auth_events (user_id, outcome, ip_hash, net_hash, created_at) VALUES (20, 'ok', 'h', 'h', ?), (21, 'ok', 'h', 'h', ?)",
      )
      .bind(NOW - 8 * 86400, NOW)
      .run();
    await add('b', 21);
    const o = (await call('GET', '/overview?days=7')).body;
    expect(o.daily).toEqual([
      {day: '2027-01-15', adds: 1, removes: 0, moves: 0, others_removed: 0},
    ]);
    expect(o.top_writers).toEqual([{user_id: 21, n: 1}]);
    expect(o.auth).toEqual([{day: '2027-01-15', outcome: 'ok', n: 1}]);
    const empty = (
      await call('GET', '/overview?days=1', undefined, {
        now: NOW + 3 * 86400,
        issuedAt: NOW + 3 * 86400,
      })
    ).body;
    expect(empty.daily).toEqual([]);
  });

  it("counts a user's removals without the marks their adds pruned", async () => {
    await add('a', 30, 'community', NOW - 1000);
    await addMark(db, {
      post: {...post, tags: new Set(['b'])},
      tag: 'b',
      slot: 'community',
      userId: 20,
      now: NOW - 100,
    });
    const u = (await call('GET', '/users/20')).body;
    expect(u.counts).toMatchObject({
      events: 2,
      adds: 1,
      removes: 0,
      others_removed: 0,
    });
  });

  it("lists a user's latest changes first", async () => {
    await add('a', 20, 'community', NOW - 10);
    await add('b', 20, 'community', NOW - 100);
    const recent = (await call('GET', '/users/20')).body.recent as Array<{
      tag: string;
    }>;
    expect(recent.map(e => e.tag)).toEqual(['a', 'b']);
  });
});

describe('revert', () => {
  it('undoes adds, removals and moves since a time, and logs them as revert', async () => {
    await add('a', 30, 'community', NOW - 1000);
    await add('b', 1, 'uploader', NOW - 1000);
    await add('c', 30, 'community', NOW - 1000);
    // The vandal (20) adds d, removes a, and the uploader's mark is left alone.
    await add('d', 20, 'community', NOW - 100);
    await removeMark(db, {
      postId: 1,
      tag: 'a',
      userId: 20,
      isAdmin: false,
      now: NOW - 90,
    });
    await removeMark(db, {
      postId: 1,
      tag: 'c',
      userId: 20,
      isAdmin: false,
      now: NOW - 80,
    });

    const preview = (
      await call('POST', '/reverts', {
        user_id: 20,
        since: NOW - 500,
        dry_run: true,
      })
    ).body;
    expect((preview.items as Array<{tag: string}>).map(i => i.tag)).toEqual([
      'd',
      'a',
      'c',
    ]);
    expect(await tags()).toEqual([
      ['b', 'uploader', 1],
      ['d', 'community', 20],
    ]);

    const done = (
      await call('POST', '/reverts', {user_id: 20, since: NOW - 500})
    ).body;
    expect(
      (done.items as Array<{outcome: string}>).map(i => i.outcome),
    ).toEqual(['reverted', 'reverted', 'reverted']);
    expect(done.cursor).toBeNull();
    expect(await tags()).toEqual([
      ['a', 'community', 30],
      ['b', 'uploader', 1],
      ['c', 'community', 30],
    ]);
    const restored = (await readState(db, 1)).tags.find(m => m.tag === 'a');
    expect(restored?.created_at).toBe(NOW - 1000);
    const {results} = await db
      .prepare(
        "SELECT tag, action, user_id FROM events WHERE cause = 'revert' ORDER BY id",
      )
      .all();
    expect(results).toEqual([
      {tag: 'd', action: 'remove', user_id: ADMIN},
      {tag: 'a', action: 'add', user_id: ADMIN},
      {tag: 'c', action: 'add', user_id: ADMIN},
    ]);

    // Running it again changes nothing.
    const again = (
      await call('POST', '/reverts', {user_id: 20, since: NOW - 500})
    ).body;
    expect(again.items).toEqual([]);
  });

  it('puts a move back, with the earlier owner', async () => {
    await add('a', 30, 'community', NOW - 1000);
    await moveMark(db, {
      postId: 1,
      post,
      tag: 'a',
      target: 'uploader',
      userId: 1,
      now: NOW - 100,
    });
    await call('POST', '/reverts', {user_id: 1, since: NOW - 500});
    expect(await tags()).toEqual([['a', 'community', 30]]);
  });

  it('leaves a tag alone that someone else changed afterwards', async () => {
    await add('a', 30, 'community', NOW - 1000);
    await removeMark(db, {
      postId: 1,
      tag: 'a',
      userId: 20,
      isAdmin: false,
      now: NOW - 100,
    });
    await add('a', 31, 'community', NOW - 50);
    const res = (
      await call('POST', '/reverts', {user_id: 20, since: NOW - 500})
    ).body;
    expect(res).toMatchObject({items: [], skipped: 1});
    expect(await tags()).toEqual([['a', 'community', 31]]);
  });

  it('cannot be shielded by a second account', async () => {
    await add('a', 30, 'community', NOW - 1000);
    await removeMark(db, {
      postId: 1,
      tag: 'a',
      userId: 20,
      isAdmin: false,
      now: NOW - 100,
    });
    await add('a', 21, 'community', NOW - 90);
    await removeMark(db, {
      postId: 1,
      tag: 'a',
      userId: 21,
      isAdmin: false,
      now: NOW - 80,
    });
    const res = (
      await call('POST', '/reverts', {user_id: 20, since: NOW - 500})
    ).body;
    expect(res).toMatchObject({skipped: 0});
    expect((res.items as Array<{outcome: string}>).map(i => i.outcome)).toEqual(
      ['reverted'],
    );
    expect(await tags()).toEqual([['a', 'community', 30]]);
  });

  it('undoes the marks pruned by the reverted user', async () => {
    await add('a', 30, 'community', NOW - 1000);
    const without: Post = {...post, tags: new Set('b c'.split(' '))};
    await addMark(db, {
      post: without,
      tag: 'b',
      slot: 'community',
      userId: 20,
      now: NOW - 100,
    });
    expect(await tags()).toEqual([['b', 'community', 20]]);
    await call('POST', '/reverts', {user_id: 20, since: NOW - 500});
    expect(await tags()).toEqual([['a', 'community', 30]]);
  });

  it('previews a revert of many tags', async () => {
    for (let i = 0; i < 60; i++) {
      await addMark(db, {
        post: {...post, id: 100 + i, tags: new Set(['a'])},
        tag: 'a',
        slot: 'community',
        userId: 20,
        now: NOW - 100,
      });
    }
    const preview = await call('POST', '/reverts', {
      user_id: 20,
      since: NOW - 500,
      dry_run: true,
    });
    expect(preview.status).toBe(200);
    expect((preview.body.items as unknown[]).length).toBe(60);
  });

  it('frees the slots first, so a removed mark fits again', async () => {
    for (const tag of 'a b c d e f g'.split(' ')) {
      await add(tag, 20, 'community', NOW - 1000);
    }
    await removeMark(db, {
      postId: 1,
      tag: 'a',
      userId: 30,
      isAdmin: false,
      now: NOW - 100,
    });
    await add('h', 30, 'community', NOW - 90);
    const res = (
      await call('POST', '/reverts', {user_id: 30, since: NOW - 500})
    ).body;
    expect(
      (res.items as Array<{tag: string; outcome: string}>).map(i => [
        i.tag,
        i.outcome,
      ]),
    ).toEqual([
      ['a', 'reverted'],
      ['h', 'reverted'],
    ]);
    expect((await tags()).map(t => t[0])).toEqual('a b c d e f g'.split(' '));
  });

  it('reports a mark that no longer fits, and leaves it as it is', async () => {
    await add('a', 30, 'community', NOW - 1000);
    await removeMark(db, {
      postId: 1,
      tag: 'a',
      userId: 20,
      isAdmin: false,
      now: NOW - 100,
    });
    for (const tag of 'b c d e f g h'.split(' '))
      await add(tag, 31, 'community', NOW - 50);
    const res = (
      await call('POST', '/reverts', {user_id: 20, since: NOW - 500})
    ).body;
    expect((res.items as Array<{outcome: string}>).map(i => i.outcome)).toEqual(
      ['slots_full'],
    );
    expect((await tags()).length).toBe(7);
  });

  it('runs in pieces, each request continuing after the last', async () => {
    const many: Post = {
      id: 2,
      uploaderId: 1,
      tags: new Set(Array.from({length: 20}, (_, i) => `t${i}`)),
    };
    for (let i = 0; i < 20; i++) {
      await addMark(db, {
        post: {...many, id: 100 + i},
        tag: `t${i}`,
        slot: 'community',
        userId: 20,
        now: NOW - 100,
      });
    }
    const first = (
      await call('POST', '/reverts', {user_id: 20, since: NOW - 500})
    ).body;
    expect((first.items as unknown[]).length).toBe(8);
    expect(first.remaining).toBe(12);
    const second = (
      await call('POST', '/reverts', {
        user_id: 20,
        since: NOW - 500,
        cursor: first.cursor,
      })
    ).body;
    expect((second.items as unknown[]).length).toBe(8);
    const third = (
      await call('POST', '/reverts', {
        user_id: 20,
        since: NOW - 500,
        cursor: second.cursor,
      })
    ).body;
    expect((third.items as unknown[]).length).toBe(4);
    expect(third.cursor).toBeNull();
    const {results} = await db
      .prepare('SELECT COUNT(*) AS n FROM important_tags')
      .all<{n: number}>();
    expect(results[0].n).toBe(0);
  });
});
