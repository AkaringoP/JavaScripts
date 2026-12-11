import {env} from 'cloudflare:workers';
import {describe, expect, it} from 'vitest';
import {
  REQUESTS_PER_DAY,
  REQUESTS_PER_MINUTE,
  WriteCheck,
  isGateError,
  limitGate,
  preflight,
} from '../src/limits';

const NOW = 1_800_000_000;
const ALICE = 20;
const BOB = 21;
const db = env.DB;

interface Ev {
  tag?: string;
  slot?: 'uploader' | 'community';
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
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        )
        .bind(
          e.post ?? 1,
          e.tag ?? `t${i}`,
          e.slot ?? 'community',
          e.action ?? 'add',
          e.cause ?? 'user',
          e.user ?? ALICE,
          e.owner ?? e.user ?? ALICE,
          NOW - (e.ago ?? 60),
        ),
    ),
  );
}

function writeCheck(fields: Partial<WriteCheck> = {}): WriteCheck {
  return {
    userId: ALICE,
    isAdmin: false,
    postId: 1,
    tag: 'x',
    kind: 'add',
    now: NOW,
    ...fields,
  };
}

async function check(fields: Partial<WriteCheck> = {}) {
  return (await preflight(db, writeCheck(fields))).refusal;
}

/** Whether the gate statement stops a write batch. */
async function gateStops(fields: Partial<WriteCheck> = {}): Promise<boolean> {
  try {
    await db.batch([limitGate(db, writeCheck(fields))]);
    return false;
  } catch (error) {
    expect(isGateError(error)).toBe(true);
    return true;
  }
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

  it("counts taking someone else's mark into the uploader slot as a removal", async () => {
    await markOwnedBy(BOB);
    await events(20, {action: 'move', owner: BOB, slot: 'uploader', ago: 600});
    const move = {kind: 'move' as const, slot: 'uploader' as const};
    expect(await check(move)).toMatchObject({limit: 'removals_per_hour'});
    expect(await gateStops(move)).toBe(true);
    expect(await gateStops({...move, slot: 'community'})).toBe(false);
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
      tag: 't0',
      ago: 500,
    });
    expect(await check({kind: 'remove'})).toBeNull();
    expect(await gateStops({kind: 'remove'})).toBe(false);
  });

  it('does not count an undo whose removal is older than the window', async () => {
    await markOwnedBy(BOB);
    await events(20, {action: 'remove', owner: BOB, ago: 61 * 60});
    await events(20, {action: 'add', cause: 'undo', owner: BOB, ago: 59 * 60});
    await events(19, {action: 'remove', owner: BOB, post: 2, ago: 600});
    expect(await check({kind: 'remove'})).toBeNull();
    await events(1, {action: 'remove', owner: BOB, post: 3, ago: 600});
    expect(await check({kind: 'remove'})).toMatchObject({
      limit: 'removals_per_hour',
    });
    expect(await gateStops({kind: 'remove'})).toBe(true);
  });
});

describe('the gate in a write batch', () => {
  it('stops the batch at each limit, and only then', async () => {
    await events(29, {ago: 100});
    expect(await gateStops()).toBe(false);
    await events(1, {tag: 'u', ago: 50});
    expect(await gateStops()).toBe(true);
  });

  it("stops a removal of someone else's mark at the removal limit only", async () => {
    await markOwnedBy(BOB);
    await events(20, {action: 'remove', owner: BOB, ago: 600});
    expect(await gateStops({kind: 'remove'})).toBe(true);
    expect(await gateStops({kind: 'add', tag: 'y'})).toBe(false);
    await db.prepare('DELETE FROM important_tags').run();
    await markOwnedBy(ALICE);
    expect(await gateStops({kind: 'remove'})).toBe(false);
  });

  it('counts both events of an add that replaces a mark', async () => {
    await events(29, {ago: 100});
    expect(await gateStops({events: 2})).toBe(true);
    expect(await check({events: 2})).toMatchObject({
      limit: 'writes_per_10_minutes',
    });
    expect(await gateStops()).toBe(false);
  });

  it('stops the fifth change to one tag', async () => {
    await events(4, {tag: 'x'});
    expect(await gateStops()).toBe(true);
    expect(await gateStops({tag: 'y'})).toBe(false);
  });
});

describe('requests per minute', () => {
  it('allows 30 requests a minute, refused ones included, and writes nothing past that', async () => {
    expect(REQUESTS_PER_MINUTE).toBe(30);
    const minute = Math.floor(NOW / 60) * 60;
    for (let i = 0; i < 30; i++) {
      expect(await check({now: minute + 1})).toBeNull();
    }
    expect(await check({now: minute + 20})).toEqual({
      error: 'rate_limited',
      limit: 'requests_per_minute',
      retry_after: 40,
    });
    const {results} = await db
      .prepare(
        'SELECT per_minute, per_day FROM request_counts WHERE user_id = ?',
      )
      .bind(ALICE)
      .all();
    expect(results).toEqual([{per_minute: 30, per_day: 30}]);
    expect(await check({now: minute + 60})).toBeNull();
    expect(await check({userId: BOB, now: minute + 20})).toBeNull();
  });

  it('allows 1,000 requests a day, until the next day in UTC', async () => {
    expect(REQUESTS_PER_DAY).toBe(1000);
    const day = Math.floor(NOW / 86400);
    await db
      .prepare(
        'INSERT INTO request_counts (user_id, day, minute, per_minute, per_day) VALUES (?, ?, 0, 0, 1000)',
      )
      .bind(ALICE, day)
      .run();
    expect(await check()).toEqual({
      error: 'rate_limited',
      limit: 'requests_per_day',
      retry_after: (day + 1) * 86400 - NOW,
    });
    expect(await check({now: (day + 1) * 86400})).toBeNull();
  });

  it('does not count admins', async () => {
    const minute = Math.floor(NOW / 60) * 60;
    for (let i = 0; i < 31; i++) {
      expect(await check({isAdmin: true, now: minute})).toBeNull();
    }
  });
});

describe('what the write needs to know', () => {
  it("returns the post's marks and the tag's last event", async () => {
    await markOwnedBy(BOB);
    await events(1, {tag: 'x', owner: BOB});
    const pre = await preflight(db, writeCheck());
    expect(pre.state.tags).toEqual([
      {tag: 'x', slot: 'community', user_id: BOB, created_at: 0},
    ]);
    expect(pre.last).toMatchObject({tag: 'x', action: 'add'});
    const admin = await preflight(db, writeCheck({isAdmin: true}));
    expect(admin.state.tags).toHaveLength(1);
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
