import {env} from 'cloudflare:workers';
import {describe, expect, it} from 'vitest';
import {issueToken} from '../src/auth';
import {Danbooru, Fetched, DanbooruPost} from '../src/danbooru';
import {handle} from '../src/index';
import {Mark} from '../src/rules';

/** A success is the state itself; a refusal wraps it with the error. */
interface Reply {
  error?: string;
  tags: Mark[];
  state: {tags: Mark[]};
  [key: string]: unknown;
}

const NOW = 1_800_000_000;
const UPLOADER = 30;
const ALICE = 20;
const ADMIN = 10;

/** How many times the fake Danbooru was asked for a post. */
let postRequests = 0;

function danbooru(
  post: Fetched<DanbooruPost> = {
    ok: true,
    value: {id: 5, uploader_id: UPLOADER, tag_string: 'a b c d e f g h i j'},
  },
): Danbooru {
  return {
    getPost: async id => {
      postRequests++;
      return post.ok ? {ok: true, value: {...post.value, id}} : post;
    },
    getDmail: async () => ({ok: false, reason: 'unavailable'}),
    getUser: async () => ({ok: false, reason: 'unavailable'}),
  };
}

async function write(
  userId: number | null,
  body: unknown,
  opts: {post?: Fetched<DanbooruPost>; issuedAt?: number; postId?: number} = {},
) {
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  if (userId !== null) {
    const {token} = await issueToken(
      'test-secret-of-at-least-32-characters',
      userId,
      opts.issuedAt ?? NOW,
    );
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await handle(
    new Request(`https://hit.test/v1/posts/${opts.postId ?? 5}/tags`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers,
    }),
    env,
    {danbooru: danbooru(opts.post), now: () => NOW},
  );
  return {status: res.status, body: (await res.json()) as Reply};
}

describe('POST /v1/posts/{id}/tags', () => {
  it('needs a valid token', async () => {
    const res = await write(null, {op: 'add', tag: 'a', slot: 'community'});
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      error: 'unauthorized',
      state: {post_id: 5, tags: []},
    });
  });

  it('adds, moves and removes, answering with the new state', async () => {
    const added = await write(ALICE, {op: 'add', tag: 'a', slot: 'community'});
    expect(added.status).toBe(200);
    expect(added.body.tags).toEqual([
      {tag: 'a', slot: 'community', user_id: ALICE, created_at: NOW},
    ]);

    const moved = await write(UPLOADER, {
      op: 'move',
      tag: 'a',
      slot: 'uploader',
    });
    expect(moved.status).toBe(200);
    expect(moved.body.tags[0]).toMatchObject({
      slot: 'uploader',
      user_id: UPLOADER,
    });

    const locked = await write(ALICE, {op: 'remove', tag: 'a'});
    expect(locked.status).toBe(403);
    expect(locked.body).toMatchObject({
      error: 'uploader_slot_locked',
      message: 'Only the uploader can change this mark.',
    });

    const removed = await write(UPLOADER, {op: 'remove', tag: 'a'});
    expect(removed.status).toBe(200);
    expect(removed.body.tags).toEqual([]);
  });

  it('maps store errors to statuses and still returns the state', async () => {
    await write(ALICE, {op: 'add', tag: 'a', slot: 'community'});
    const again = await write(ALICE, {op: 'add', tag: 'a', slot: 'community'});
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('already_marked');
    expect(again.body.state.tags).toHaveLength(1);
    expect(
      (await write(ALICE, {op: 'add', tag: 'zz', slot: 'community'})).status,
    ).toBe(422);
    expect(
      (await write(ALICE, {op: 'add', tag: 'b', slot: 'uploader'})).status,
    ).toBe(403);
  });

  it('adds a new mark when an undo would land in a full slot', async () => {
    for (const tag of ['a', 'b', 'c']) {
      await write(UPLOADER, {op: 'add', tag, slot: 'uploader'});
    }
    await write(UPLOADER, {op: 'remove', tag: 'a'});
    await write(UPLOADER, {op: 'add', tag: 'd', slot: 'uploader'});
    const res = await write(UPLOADER, {op: 'add', tag: 'a', slot: 'community'});
    expect(res.status).toBe(200);
    expect(res.body.tags.find(m => m.tag === 'a')).toMatchObject({
      slot: 'community',
      user_id: UPLOADER,
    });
  });

  it('rejects malformed requests', async () => {
    expect((await write(ALICE, {op: 'add', tag: 'a'})).status).toBe(400);
    expect((await write(ALICE, {op: 'fly', tag: 'a'})).status).toBe(400);
    expect(
      (await write(ALICE, {op: 'remove', tag: 'a', replace: 'b'})).status,
    ).toBe(400);
    expect((await write(ALICE, 'not an object')).status).toBe(400);
  });

  it('answers 404 for a post Danbooru does not have and 502 when Danbooru is down', async () => {
    const missing = await write(
      ALICE,
      {op: 'add', tag: 'a', slot: 'community'},
      {post: {ok: false, reason: 'not_found'}},
    );
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('post_not_found');
    const down = await write(
      ALICE,
      {op: 'add', tag: 'a', slot: 'community'},
      {post: {ok: false, reason: 'unavailable'}},
    );
    expect(down.status).toBe(502);
  });

  it('asks Danbooru for every move, and not for a remove', async () => {
    await write(UPLOADER, {op: 'add', tag: 'a', slot: 'uploader'});
    const down = {post: {ok: false, reason: 'unavailable'} as const};
    postRequests = 0;
    const move = await write(
      UPLOADER,
      {op: 'move', tag: 'a', slot: 'community'},
      down,
    );
    expect(move.status).toBe(502);
    expect(postRequests).toBe(1);
    expect(move.body.state.tags).toMatchObject([{tag: 'a', slot: 'uploader'}]);
    expect((await write(ALICE, {op: 'remove', tag: 'a'}, down)).status).toBe(
      403,
    );
    expect(postRequests).toBe(1);
  });

  it('answers not_marked for a move of an unmarked tag without asking Danbooru', async () => {
    postRequests = 0;
    const res = await write(UPLOADER, {op: 'move', tag: 'a', slot: 'uploader'});
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not_marked');
    expect(postRequests).toBe(0);
  });

  it('prunes stale community marks before a move to community counts them', async () => {
    await write(UPLOADER, {op: 'add', tag: 'a', slot: 'uploader'});
    for (const tag of 'b c d e f g h'.split(' ')) {
      await write(ALICE, {op: 'add', tag, slot: 'community'});
    }
    const later = {
      post: {
        ok: true,
        value: {id: 5, uploader_id: UPLOADER, tag_string: 'a d e f g h'},
      } as const,
    };
    const res = await write(
      UPLOADER,
      {op: 'move', tag: 'a', slot: 'community'},
      later,
    );
    expect(res.status).toBe(200);
    expect(res.body.tags.map(m => m.tag).sort()).toEqual(
      'a d e f g h'.split(' '),
    );
  });

  it('refuses while frozen, while blocked, and over a limit', async () => {
    await env.DB.prepare(
      "INSERT INTO settings VALUES ('writes_frozen', '1')",
    ).run();
    const frozen = await write(ALICE, {op: 'add', tag: 'a', slot: 'community'});
    expect(frozen.status).toBe(503);
    await env.DB.prepare('DELETE FROM settings').run();

    await env.DB.prepare("INSERT INTO blocks VALUES (?, 'Spam', 10, ?, NULL)")
      .bind(ALICE, NOW)
      .run();
    const blocked = await write(ALICE, {
      op: 'add',
      tag: 'a',
      slot: 'community',
    });
    expect(blocked.status).toBe(403);
    expect(blocked.body).toMatchObject({
      error: 'blocked',
      reason: 'Spam',
      expires_at: null,
    });
    await env.DB.prepare('DELETE FROM blocks').run();

    for (const tag of ['a', 'a', 'a', 'a']) {
      await write(ALICE, {op: 'add', tag, slot: 'community'});
      await write(ALICE, {op: 'remove', tag});
    }
    const limited = await write(ALICE, {
      op: 'add',
      tag: 'a',
      slot: 'community',
    });
    expect(limited.status).toBe(429);
    expect(limited.body).toMatchObject({
      error: 'rate_limited',
      limit: 'same_tag_per_day',
    });
  });

  it('lets an admin with a fresh token remove an uploader mark, and not with an old one', async () => {
    await write(UPLOADER, {op: 'add', tag: 'a', slot: 'uploader'});
    const stale = await write(
      ADMIN,
      {op: 'remove', tag: 'a'},
      {issuedAt: NOW - 2 * 86400},
    );
    expect(stale.status).toBe(403);
    const fresh = await write(ADMIN, {op: 'remove', tag: 'a'});
    expect(fresh.status).toBe(200);
  });

  it('checks the tag before anything else', async () => {
    postRequests = 0;
    const long = await write(ALICE, {
      op: 'add',
      tag: 'x'.repeat(300),
      slot: 'community',
    });
    expect(long.status).toBe(422);
    expect(long.body.error).toBe('invalid_tag');
    const spaced = await write(ALICE, {op: 'remove', tag: 'a b'});
    expect(spaced.body.error).toBe('invalid_tag');
    const replace = await write(UPLOADER, {
      op: 'add',
      tag: 'a',
      slot: 'uploader',
      replace: 'Not A Tag',
    });
    expect(replace.status).toBe(422);
    expect(replace.body.error).toBe('invalid_replace');
    expect(postRequests).toBe(0);
  });

  it('answers already_marked without asking Danbooru', async () => {
    await write(ALICE, {op: 'add', tag: 'a', slot: 'community'});
    postRequests = 0;
    const again = await write(
      21,
      {op: 'add', tag: 'a', slot: 'community'},
      {post: {ok: false, reason: 'unavailable'}},
    );
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('already_marked');
    expect(postRequests).toBe(0);
  });

  it('limits requests, refused ones included, before asking Danbooru', async () => {
    postRequests = 0;
    const statuses: number[] = [];
    for (let i = 0; i < 40; i++) {
      statuses.push(
        (await write(ALICE, {op: 'add', tag: 'zz', slot: 'community'})).status,
      );
    }
    expect(statuses.filter(s => s === 422)).toHaveLength(30);
    expect(statuses.slice(30)).toEqual(Array(10).fill(429));
    expect(postRequests).toBe(30);
    const last = await write(ALICE, {op: 'add', tag: 'zz', slot: 'community'});
    expect(last.body).toMatchObject({
      error: 'rate_limited',
      limit: 'requests_per_minute',
    });
  });

  it('holds the removal limit for requests sent at the same moment', async () => {
    await env.DB.batch(
      Array.from({length: 100}, (_, i) =>
        env.DB.prepare(
          "INSERT INTO important_tags VALUES (?, 'a', 'community', 99, 1)",
        ).bind(1000 + i),
      ),
    );
    const results = await Promise.all(
      Array.from({length: 100}, (_, i) =>
        write(ALICE, {op: 'remove', tag: 'a'}, {postId: 1000 + i}),
      ),
    );
    expect(results.filter(r => r.status === 200)).toHaveLength(20);
    expect(
      results.filter(r => r.body.limit === 'removals_per_hour').length,
    ).toBeGreaterThan(0);
    const {results: left} = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM important_tags',
    ).all<{n: number}>();
    expect(left[0].n).toBe(80);
  });

  it('holds the write limit for adds sent at the same moment', async () => {
    await env.DB.batch(
      Array.from({length: 25}, (_, i) =>
        env.DB.prepare(
          `INSERT INTO events (post_id, tag, slot, action, cause, user_id, mark_user_id, mark_created_at, created_at)
           VALUES (?, 'a', 'community', 'add', 'user', ?, ?, 0, ?)`,
        ).bind(2000 + i, ALICE, ALICE, NOW - 60),
      ),
    );
    const results = await Promise.all(
      Array.from({length: 10}, (_, i) =>
        write(
          ALICE,
          {op: 'add', tag: 'a', slot: 'community'},
          {postId: 3000 + i},
        ),
      ),
    );
    expect(results.filter(r => r.status === 200)).toHaveLength(5);
    expect(results.filter(r => r.status === 429)).toHaveLength(5);
    expect(results.find(r => r.status === 429)?.body).toMatchObject({
      error: 'rate_limited',
      limit: 'writes_per_10_minutes',
    });
  });
});
