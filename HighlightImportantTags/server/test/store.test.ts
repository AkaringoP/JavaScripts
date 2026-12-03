import {env} from 'cloudflare:workers';
import {describe, expect, it} from 'vitest';
import {Mark, MarkEvent, Post, Slot} from '../src/rules';
import {
  WriteResult,
  addMark,
  moveMark,
  readHistory,
  readState,
  removeMark,
} from '../src/store';

const UPLOADER = 10;
const ALICE = 20;
const BOB = 21;
const T0 = 1_800_000_000;

const db = env.DB;

function postWith(tags: string[], id = 1): Post {
  return {id, uploaderId: UPLOADER, tags: new Set(tags)};
}

const TAGS = 'a b c d e f g h i j k l m'.split(' ');
const post = postWith(TAGS);

function add(
  tag: string,
  userId: number,
  slot: Slot = 'community',
  now = T0,
  p: Post = post,
  replace?: string,
): Promise<WriteResult> {
  return addMark(db, {post: p, tag, slot, userId, now, replace});
}

function remove(tag: string, userId: number, now = T0, isAdmin = false) {
  return removeMark(db, {postId: post.id, tag, userId, isAdmin, now});
}

function move(tag: string, target: Slot, userId: number, now = T0) {
  return moveMark(db, {post, tag, target, userId, now});
}

async function marks(): Promise<Mark[]> {
  return (await readState(db, post.id)).tags;
}

async function events(): Promise<MarkEvent[]> {
  const {results} = await db
    .prepare('SELECT * FROM events ORDER BY id')
    .all<MarkEvent>();
  return results;
}

function error(result: WriteResult): string | null {
  return result.ok ? null : result.error;
}

/** Every mark's latest event put it there, and every gone tag's latest event removed it. */
async function expectMarksMatchEvents(): Promise<void> {
  const current = new Map((await marks()).map(m => [m.tag, m]));
  const latest = new Map((await events()).map(e => [e.tag, e]));
  for (const [tag, e] of latest) {
    const mark = current.get(tag);
    if (mark) {
      expect(e.action === 'add' || e.action === 'move', tag).toBe(true);
      expect(e.slot, tag).toBe(mark.slot);
    } else {
      expect(e.action, tag).toBe('remove');
    }
  }
  for (const tag of current.keys()) expect(latest.has(tag), tag).toBe(true);
}

describe('addMark', () => {
  it('adds a community mark and logs it', async () => {
    const result = await add('a', ALICE);
    expect(result.ok).toBe(true);
    expect(result.state.tags).toEqual([
      {tag: 'a', slot: 'community', user_id: ALICE, created_at: T0},
    ]);
    expect(await events()).toMatchObject([
      {
        tag: 'a',
        action: 'add',
        cause: 'user',
        user_id: ALICE,
        mark_user_id: ALICE,
      },
    ]);
  });

  it("refuses a duplicate, a tag not on the post and another user's uploader slot", async () => {
    await add('a', ALICE);
    expect(error(await add('a', BOB))).toBe('already_marked');
    expect(error(await add('zzz', BOB))).toBe('tag_not_on_post');
    expect(error(await add('b', BOB, 'uploader'))).toBe('uploader_slot_locked');
    expect(await events()).toHaveLength(1);
  });

  it('keeps each kind to its limit, separately', async () => {
    for (const tag of TAGS.slice(0, 7)) await add(tag, ALICE);
    expect(error(await add('h', BOB))).toBe('slots_full');
    for (const tag of ['h', 'i', 'j']) {
      expect((await add(tag, UPLOADER, 'uploader')).ok).toBe(true);
    }
    expect(error(await add('k', UPLOADER, 'uploader'))).toBe('slots_full');
    expect(await marks()).toHaveLength(10);
    await expectMarksMatchEvents();
  });

  it('lets the uploader use community slots too', async () => {
    expect((await add('a', UPLOADER, 'community')).ok).toBe(true);
    expect((await marks())[0]).toMatchObject({
      slot: 'community',
      user_id: UPLOADER,
    });
  });

  it('gives the last slot to one of two users adding at once', async () => {
    for (const tag of TAGS.slice(0, 6)) await add(tag, ALICE);
    const results = await Promise.all([add('g', ALICE), add('h', BOB)]);
    expect(results.map(r => r.ok).sort()).toEqual([false, true]);
    expect(results.map(error).filter(Boolean)).toEqual(['slots_full']);
    expect((await marks()).filter(m => m.slot === 'community')).toHaveLength(7);
    await expectMarksMatchEvents();
  });

  it('logs one event when the same add arrives twice for the last slot', async () => {
    for (const tag of TAGS.slice(0, 6)) await add(tag, ALICE);
    const results = await Promise.all([add('g', BOB), add('g', BOB)]);
    expect(results.filter(r => r.ok)).toHaveLength(1);
    expect((await events()).filter(e => e.tag === 'g')).toHaveLength(1);
    await expectMarksMatchEvents();
  });

  it('leaves no trace of an add that lost a race for the same tag', async () => {
    // Bob's copy of the post no longer has q, so his add would also prune it.
    const alicesPost = postWith([...TAGS, 'q', 't']);
    const bobsPost = postWith([...TAGS, 't']);
    expect((await add('q', ALICE, 'community', T0, alicesPost)).ok).toBe(true);
    const [alice, bob] = await Promise.all([
      add('t', ALICE, 'community', T0, alicesPost),
      add('t', BOB, 'community', T0, bobsPost),
    ]);
    expect([alice.ok, bob.ok].sort()).toEqual([false, true]);
    expect([error(alice), error(bob)]).toContain('already_marked');
    const qStillThere = (await marks()).some(m => m.tag === 'q');
    expect(bob.ok || qStillThere).toBe(true);
    expect((await events()).filter(e => e.tag === 't')).toHaveLength(1);
    await expectMarksMatchEvents();
  });
});

describe('a tag leaving the post', () => {
  it('prunes community marks on the next add, and keeps uploader marks', async () => {
    await add('a', ALICE);
    await add('b', UPLOADER, 'uploader');
    const later = postWith(TAGS.filter(t => t !== 'a' && t !== 'b'));
    expect((await add('c', BOB, 'community', T0 + 10, later)).ok).toBe(true);
    expect((await marks()).map(m => m.tag).sort()).toEqual(['b', 'c']);
    expect(await events()).toContainEqual(
      expect.objectContaining({
        tag: 'a',
        action: 'remove',
        cause: 'prune',
        user_id: BOB,
        mark_user_id: ALICE,
      }),
    );
    await expectMarksMatchEvents();
    const history = await readHistory(db, post.id);
    expect(history.slice(0, 2)).toMatchObject([
      {user_id: BOB, added: [{tag: 'c'}], removed: []},
      {user_id: 0, removed: [{tag: 'a', slot: 'community'}]},
    ]);
  });

  it('counts an asleep uploader mark until the uploader replaces or releases it', async () => {
    for (const tag of ['a', 'b', 'c']) await add(tag, UPLOADER, 'uploader');
    const later = postWith(TAGS.filter(t => t !== 'c'));
    expect(error(await add('d', UPLOADER, 'uploader', T0, later))).toBe(
      'slots_full',
    );

    const replaced = await add('d', UPLOADER, 'uploader', T0, later, 'c');
    expect(replaced.ok).toBe(true);
    expect(replaced.state.tags.map(m => m.tag).sort()).toEqual(['a', 'b', 'd']);

    expect((await remove('d', UPLOADER)).ok).toBe(true);
    expect((await add('e', UPLOADER, 'uploader', T0, later)).ok).toBe(true);
    await expectMarksMatchEvents();
  });

  it('replaces with a new uploader mark, never with an undone community mark', async () => {
    for (const tag of ['a', 'b', 'c']) await add(tag, UPLOADER, 'uploader');
    await add('d', ALICE, 'community', T0);
    await remove('d', UPLOADER, T0 + 1);
    for (const tag of 'e f g h i j k'.split(' ')) await add(tag, BOB);
    const later = postWith(TAGS.filter(t => t !== 'c'));
    const replaced = await add('d', UPLOADER, 'uploader', T0 + 10, later, 'c');
    expect(replaced.ok).toBe(true);
    expect(replaced.state.tags.find(m => m.tag === 'd')).toEqual({
      tag: 'd',
      slot: 'uploader',
      user_id: UPLOADER,
      created_at: T0 + 10,
    });
    expect(replaced.state.tags.some(m => m.tag === 'c')).toBe(false);
    await expectMarksMatchEvents();
  });

  it("refuses to replace a mark that is awake or not the uploader's", async () => {
    for (const tag of ['a', 'b', 'c']) await add(tag, UPLOADER, 'uploader');
    expect(error(await add('d', UPLOADER, 'uploader', T0, post, 'c'))).toBe(
      'invalid_replace',
    );
    expect((await marks()).map(m => m.tag).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('removeMark', () => {
  it('lets anyone remove a community mark, and only the uploader an uploader mark', async () => {
    await add('a', ALICE);
    await add('b', UPLOADER, 'uploader');
    expect((await remove('a', BOB)).ok).toBe(true);
    expect(error(await remove('b', BOB))).toBe('uploader_slot_locked');
    expect((await remove('b', UPLOADER)).ok).toBe(true);
    expect(await marks()).toEqual([]);
    await expectMarksMatchEvents();
  });

  it('lets an admin remove any mark, logged as admin', async () => {
    await add('b', UPLOADER, 'uploader');
    expect((await remove('b', BOB, T0, true)).ok).toBe(true);
    expect((await events()).at(-1)).toMatchObject({
      action: 'remove',
      cause: 'admin',
    });
  });

  it('treats removing a mark that is not there as done', async () => {
    const result = await remove('a', BOB);
    expect(result.ok).toBe(true);
    expect(await events()).toEqual([]);
  });
});

describe('moveMark', () => {
  it('turns a community mark into an uploader mark owned by the uploader', async () => {
    await add('a', ALICE, 'community', T0 - 50);
    const result = await move('a', 'uploader', UPLOADER, T0);
    expect(result.ok).toBe(true);
    expect(result.state.tags[0]).toEqual({
      tag: 'a',
      slot: 'uploader',
      user_id: UPLOADER,
      created_at: T0 - 50,
    });
    expect((await events()).at(-1)).toMatchObject({
      action: 'move',
      slot: 'uploader',
      user_id: UPLOADER,
      mark_user_id: ALICE,
    });
    expect(error(await remove('a', ALICE))).toBe('uploader_slot_locked');
  });

  it("turns the uploader's own mark into a community mark", async () => {
    await add('a', UPLOADER, 'uploader');
    expect((await move('a', 'community', UPLOADER)).ok).toBe(true);
    expect((await remove('a', BOB)).ok).toBe(true);
  });

  it('refuses other users, full targets and missing marks', async () => {
    await add('a', UPLOADER, 'uploader');
    await add('b', ALICE);
    expect(error(await move('a', 'community', ALICE))).toBe(
      'uploader_slot_locked',
    );
    expect(error(await move('b', 'uploader', ALICE))).toBe(
      'uploader_slot_locked',
    );
    expect(error(await move('z', 'uploader', UPLOADER))).toBe(
      'tag_not_on_post',
    );
    expect(error(await move('c', 'community', UPLOADER))).toBe('not_marked');
    for (const tag of ['c', 'd']) await add(tag, UPLOADER, 'uploader');
    expect(error(await move('b', 'uploader', UPLOADER))).toBe('slots_full');
    expect((await move('a', 'uploader', UPLOADER)).ok).toBe(true);
    await expectMarksMatchEvents();
  });

  it('prunes stale community marks first, so a move to community fits', async () => {
    await add('k', UPLOADER, 'uploader');
    for (const tag of 'a b c d e f g'.split(' ')) await add(tag, ALICE);
    const later = postWith(TAGS.filter(t => t !== 'a' && t !== 'b'));
    const result = await moveMark(db, {
      post: later,
      tag: 'k',
      target: 'community',
      userId: UPLOADER,
      now: T0 + 10,
    });
    expect(error(result)).toBeNull();
    expect(result.state.tags.map(m => m.tag).sort()).toEqual(
      'c d e f g k'.split(' '),
    );
    expect((await events()).filter(e => e.cause === 'prune')).toMatchObject([
      {tag: 'a', action: 'remove', user_id: UPLOADER, mark_user_id: ALICE},
      {tag: 'b', action: 'remove', user_id: UPLOADER, mark_user_id: ALICE},
    ]);
    await expectMarksMatchEvents();
  });

  it('prunes stale community marks on a move to the uploader slot too', async () => {
    await add('a', ALICE);
    await add('b', ALICE);
    const later = postWith(TAGS.filter(t => t !== 'b'));
    const result = await moveMark(db, {
      post: later,
      tag: 'a',
      target: 'uploader',
      userId: UPLOADER,
      now: T0 + 10,
    });
    expect(error(result)).toBeNull();
    expect(result.state.tags).toMatchObject([{tag: 'a', slot: 'uploader'}]);
    expect((await events()).filter(e => e.cause === 'prune')).toMatchObject([
      {tag: 'b', user_id: UPLOADER},
    ]);
    await expectMarksMatchEvents();
  });

  it('gives the last slot to one of two moves at once', async () => {
    await add('a', UPLOADER, 'uploader');
    await add('b', UPLOADER, 'uploader');
    await add('c', ALICE);
    await add('d', BOB);
    const results = await Promise.all([
      move('c', 'uploader', UPLOADER),
      move('d', 'uploader', UPLOADER),
    ]);
    expect(results.map(error).sort()).toEqual([null, 'slots_full']);
    expect((await marks()).filter(m => m.slot === 'uploader')).toHaveLength(3);
    await expectMarksMatchEvents();
  });
});

describe('the one-hour window', () => {
  it('restores a mark its remover adds back within the hour', async () => {
    await add('a', ALICE, 'community', T0);
    await remove('a', BOB, T0 + 100);
    const result = await add('a', BOB, 'community', T0 + 200);
    expect(result.state.tags[0]).toEqual({
      tag: 'a',
      slot: 'community',
      user_id: ALICE,
      created_at: T0,
    });
    expect((await events()).at(-1)).toMatchObject({
      cause: 'undo',
      user_id: BOB,
    });
  });

  it('makes a new mark after the hour, or after someone else changed the tag', async () => {
    await add('a', ALICE, 'community', T0);
    await remove('a', BOB, T0);
    await add('a', BOB, 'community', T0 + 3600);
    expect((await marks())[0]).toMatchObject({
      user_id: BOB,
      created_at: T0 + 3600,
    });

    await add('b', ALICE, 'community', T0);
    await remove('b', BOB, T0);
    await add('b', ALICE, 'community', T0 + 1);
    await remove('b', ALICE, T0 + 2);
    await add('b', BOB, 'community', T0 + 3);
    expect((await marks()).find(m => m.tag === 'b')).toMatchObject({
      user_id: BOB,
    });
  });

  it('brings back an uploader mark for the uploader', async () => {
    await add('a', UPLOADER, 'uploader', T0);
    await remove('a', UPLOADER, T0 + 10);
    await add('a', UPLOADER, 'community', T0 + 20);
    expect((await marks())[0]).toMatchObject({
      slot: 'uploader',
      created_at: T0,
    });
  });

  it('adds a new mark in the asked slot when the old mark kind is full', async () => {
    for (const tag of ['a', 'b', 'c']) await add(tag, UPLOADER, 'uploader');
    await remove('a', UPLOADER, T0 + 10);
    await add('d', UPLOADER, 'uploader', T0 + 20);
    const result = await add('a', UPLOADER, 'community', T0 + 30);
    expect(error(result)).toBeNull();
    expect(result.state.tags.find(m => m.tag === 'a')).toEqual({
      tag: 'a',
      slot: 'community',
      user_id: UPLOADER,
      created_at: T0 + 30,
    });
    expect((await events()).at(-1)).toMatchObject({tag: 'a', cause: 'user'});
    await expectMarksMatchEvents();
  });

  it('adds a new uploader mark when the removed community mark has no room', async () => {
    await add('a', ALICE, 'community', T0);
    await remove('a', UPLOADER, T0 + 10);
    for (const tag of 'b c d e f g h'.split(' ')) await add(tag, BOB);
    const result = await add('a', UPLOADER, 'uploader', T0 + 30);
    expect(error(result)).toBeNull();
    expect(result.state.tags.find(m => m.tag === 'a')).toEqual({
      tag: 'a',
      slot: 'uploader',
      user_id: UPLOADER,
      created_at: T0 + 30,
    });
    expect((await events()).at(-1)).toMatchObject({tag: 'a', cause: 'user'});
    await expectMarksMatchEvents();
  });

  it('restores the old mark when the prunes of the same add make room', async () => {
    await add('a', ALICE, 'community', T0);
    await remove('a', BOB, T0 + 10);
    for (const tag of 'b c d e f g h'.split(' ')) await add(tag, ALICE);
    const later = postWith(TAGS.filter(t => t !== 'h'));
    const result = await add('a', BOB, 'community', T0 + 30, later);
    expect(error(result)).toBeNull();
    expect(result.state.tags.find(m => m.tag === 'a')).toEqual({
      tag: 'a',
      slot: 'community',
      user_id: ALICE,
      created_at: T0,
    });
    expect((await events()).at(-1)).toMatchObject({tag: 'a', cause: 'undo'});
    await expectMarksMatchEvents();
  });

  it('shows the merged history, newest first', async () => {
    await add('a', ALICE, 'community', T0);
    await add('b', ALICE, 'community', T0 + 10);
    await remove('b', ALICE, T0 + 20);
    await add('c', BOB, 'community', T0 + 30);
    const history = await readHistory(db, post.id);
    expect(history.map(h => [h.user_id, h.added.map(a => a.tag)])).toEqual([
      [BOB, ['c']],
      [ALICE, ['a']],
    ]);
  });
});
