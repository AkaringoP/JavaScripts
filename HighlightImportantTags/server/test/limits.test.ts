import {env} from 'cloudflare:workers';
import {describe, expect, it} from 'vitest';
import {WriteCheck, checkWrite} from '../src/limits';

const NOW = 1_800_000_000;
const ALICE = 20;
const BOB = 21;
const db = env.DB;

interface Ev {
  tag?: string;
  post?: number;
  action?: 'add' | 'remove' | 'move';
  cause?: 'user' | 'undo' | 'prune' | 'admin' | 'revert';
  user?: number;
  owner?: number;
  ago?: number;
}

/** Inserts events directly, as if earlier writes had happened. */
async function events(n: number, e: Ev = {}): Promise<void> {
  await db.batch(
    Array.from({length: n}, (_, i) =>
      db
        .prepare(
          `INSERT INTO events (post_id, tag, slot, action, cause, user_id, mark_user_id, mark_created_at, created_at)
           VALUES (?, ?, 'community', ?, ?, ?, ?, 0, ?)`,
        )
        .bind(
          e.post ?? 1,
          e.tag ?? `t${i}`,
          e.action ?? 'add',
          e.cause ?? 'user',
          e.user ?? ALICE,
          e.owner ?? e.user ?? ALICE,
          NOW - (e.ago ?? 60),
        ),
    ),
  );
}

function check(fields: Partial<WriteCheck> = {}) {
  return checkWrite(db, {
    userId: ALICE,
    isAdmin: false,
    postId: 1,
    tag: 'x',
    kind: 'add',
    now: NOW,
    ...fields,
  });
}

async function markOwnedBy(userId: number, tag = 'x'): Promise<void> {
  await db
    .prepare("INSERT INTO important_tags VALUES (1, ?, 'community', ?, 0)")
    .bind(tag, userId)
    .run();
}

describe('all writes', () => {
  it('allows 30 writes in ten minutes, then says when to retry', async () => {
    await events(29, {ago: 100});
    expect(await check()).toBeNull();
    await events(1, {tag: 'u', ago: 50});
    expect(await check()).toEqual({
      error: 'rate_limited',
      limit: 'writes_per_10_minutes',
      retry_after: 500,
    });
  });

  it('allows 300 writes a day', async () => {
    await events(299, {ago: 3600});
    expect(await check()).toBeNull();
    await events(1, {tag: 'u', ago: 3600});
    expect(await check()).toMatchObject({limit: 'writes_per_day'});
  });

  it('does not count prunes or other users', async () => {
    await events(30, {cause: 'prune', user: 0});
    await events(30, {user: BOB});
    expect(await check()).toBeNull();
  });
});

describe("removing other users' marks", () => {
  it('allows 20 an hour', async () => {
    await markOwnedBy(BOB);
    await events(19, {action: 'remove', owner: BOB, ago: 600});
    expect(await check({kind: 'remove'})).toBeNull();
    await events(1, {action: 'remove', owner: BOB, tag: 'u', ago: 600});
    expect(await check({kind: 'remove'})).toMatchObject({
      limit: 'removals_per_hour',
    });
  });

  it("only limits removals of someone else's mark", async () => {
    await events(20, {action: 'remove', owner: BOB, ago: 600});
    await markOwnedBy(ALICE);
    expect(await check({kind: 'remove'})).toBeNull();
    expect(await check({kind: 'add', tag: 'y'})).toBeNull();
  });

  it('does not count removals that were undone', async () => {
    await markOwnedBy(BOB);
    await events(20, {action: 'remove', owner: BOB, ago: 600});
    await events(1, {
      action: 'add',
      cause: 'undo',
      owner: BOB,
      tag: 'u',
      ago: 500,
    });
    expect(await check({kind: 'remove'})).toBeNull();
  });
});

describe('same tag on the same post', () => {
  it('allows four changes a day', async () => {
    await events(3, {tag: 'x'});
    expect(await check()).toBeNull();
    await events(1, {tag: 'x'});
    expect(await check()).toMatchObject({limit: 'same_tag_per_day'});
    expect(await check({tag: 'y'})).toBeNull();
    expect(await check({postId: 2})).toBeNull();
  });
});

describe('blocks and freeze', () => {
  it('refuses a blocked user with the reason, until the block ends', async () => {
    await db
      .prepare("INSERT INTO blocks VALUES (?, 'Mass removal', 10, ?, ?)")
      .bind(ALICE, NOW - 10, NOW + 100)
      .run();
    expect(await check()).toEqual({
      error: 'blocked',
      reason: 'Mass removal',
      expires_at: NOW + 100,
    });
    expect(await check({now: NOW + 100})).toBeNull();
  });

  it('refuses everyone while writes are frozen', async () => {
    await db
      .prepare("INSERT INTO settings VALUES ('writes_frozen', '1')")
      .run();
    expect(await check()).toEqual({error: 'writes_frozen'});
    expect(await check({userId: BOB})).toEqual({error: 'writes_frozen'});
  });

  it('does not limit admins', async () => {
    await db
      .prepare("INSERT INTO settings VALUES ('writes_frozen', '1')")
      .run();
    await events(300, {ago: 60});
    expect(await check({isAdmin: true})).toBeNull();
  });
});
