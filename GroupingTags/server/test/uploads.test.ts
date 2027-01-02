import {env} from 'cloudflare:workers';
import {describe, expect, it} from 'vitest';
import {OUTCOMES, packUploads} from '../../src/core/uploads';
import {ALL_UPLOADS_PER_DAY, UPLOADS_PER_DAY} from '../src/limits';
import {ADMIN, BLOCKED, NOW, get, post, save} from './helpers';

type Posts = Array<[number, object]>;

function upload(posts: Posts, user = 1) {
  return post(
    '/v1/uploads',
    {posts: posts.map(([post_id, groups]) => ({post_id, groups}))},
    {user},
  );
}

async function outcomes(posts: Posts, user = 1) {
  const {body} = await upload(posts, user);
  return body.posts.map((p: {outcome: string}) => p.outcome);
}

const setUploads = (userId: number, uploads: number) =>
  env.DB.prepare('INSERT INTO usage VALUES (?, ?, 0, 0, 0, ?)')
    .bind(userId, Math.floor(NOW / 86400), uploads)
    .run();

describe('an upload', () => {
  it('lets the first groups on a post win', async () => {
    await save(1, 0, {A: ['x']});
    await save(2, 0, {A: ['x']});
    await save(2, 1, {});
    expect(
      await outcomes(
        [
          [1, {Old: ['y']}],
          [2, {Old: ['y']}],
          [3, {New: ['y']}],
          [4, {Bad: ['Y']}],
          [5, {}],
        ],
        2,
      ),
    ).toEqual(['kept', 'kept', 'applied', 'invalid', 'invalid']);
    expect((await get('/v1/posts/1')).body).toMatchObject({
      version: 1,
      groups: {A: ['x']},
    });
    expect((await get('/v1/posts/2')).body).toMatchObject({groups: {}});
    expect((await get('/v1/posts/3')).body).toMatchObject({
      version: 1,
      groups: {New: ['y']},
      user_id: 2,
    });
    expect((await get('/v1/posts/1/history')).body[0]).toMatchObject({
      version: null,
      cause: 'upload',
      groups: {Old: ['y']},
    });
  });

  it('takes the largest requests the script makes', async () => {
    const tags = Array.from({length: 190}, (_, i) => `${i}_`.padEnd(160, 'x'));
    const batches = packUploads(
      Array.from({length: 20}, (_, i) => ({
        postId: 100 + i,
        groups: {Large: tags},
      })),
    );
    expect(batches.length).toBeGreaterThan(1);
    for (const batch of batches) {
      const answers = await outcomes(
        batch.map(({postId, groups}) => [postId, groups]),
      );
      expect(answers).toEqual(batch.map(() => OUTCOMES[0]));
    }
  });

  it('does nothing for the same groups, or a second time', async () => {
    await save(1, 0, {A: ['x', 'y']});
    const posts: Posts = [
      [1, {A: ['y', 'x']}],
      [2, {B: ['z']}],
    ];
    expect(await outcomes(posts, 2)).toEqual(['same', 'applied']);
    expect(await outcomes(posts, 2)).toEqual(['same', 'done']);
    expect(await outcomes([[2, {C: ['z']}]], 3)).toEqual(['kept']);
    expect(await outcomes([[2, {C: ['z']}]], 3)).toEqual(['done']);
  });

  it('can be edited like any version afterwards', async () => {
    await upload([[1, {A: ['x']}]]);
    await upload([[1, {B: ['y']}]], 2);
    expect((await save(1, 1, {A: ['x', 'z']}, {user: 3})).body).toMatchObject({
      version: 2,
    });
  });

  it('refuses a bad form as a whole', async () => {
    const good = {post_id: 1, groups: {A: ['x']}};
    for (const posts of [
      undefined,
      [],
      [null],
      [good, good],
      [{...good, post_id: 0}],
      Array.from({length: 51}, (_, i) => ({...good, post_id: i + 1})),
    ]) {
      expect((await post('/v1/uploads', {posts}, {user: 1})).status).toBe(400);
    }
    expect((await upload([[1, {A: ['x']}]], BLOCKED)).status).toBe(403);
  });
});

describe('the limits of uploads', () => {
  it('stops a user at their own, and takes nothing then', async () => {
    await setUploads(1, UPLOADS_PER_DAY - 1);
    expect(
      (
        await upload([
          [1, {A: ['x']}],
          [2, {A: ['x']}],
        ])
      ).body,
    ).toMatchObject({error: 'rate_limited', limit: 'uploads_per_day'});
    expect(await outcomes([[1, {A: ['x']}]])).toEqual(['applied']);
    expect((await upload([[2, {A: ['x']}]])).status).toBe(429);
    // Posts that need no writing are free.
    expect(await outcomes([[1, {A: ['x']}]])).toEqual(['done']);
  });

  it('stops everyone at the total, an admin too', async () => {
    await setUploads(0, ALL_UPLOADS_PER_DAY - 1);
    expect(await outcomes([[1, {A: ['x']}]])).toEqual(['applied']);
    for (const user of [2, ADMIN]) {
      expect((await upload([[2, {A: ['x']}]], user)).body).toMatchObject({
        limit: 'all_uploads_per_day',
      });
    }
  });
});
