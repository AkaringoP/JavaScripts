import {describe, expect, it} from 'vitest';
import {ADMIN, NOW, get, seed} from './helpers';

const stats = async (now = NOW) => (await get('/v1/stats', {now})).body;

describe('the totals', () => {
  it('are for anyone, and name nobody', async () => {
    await seed([
      {post: 1, version: 1, user: 1},
      {post: 1, version: 2, user: 2},
      {post: 2, version: 1, user: 2, cause: 'upload'},
      {post: 2, version: null, user: 1, cause: 'upload'},
      {post: 2, version: 2, user: ADMIN, cause: 'revert', groups: {}},
    ]);
    expect(await stats()).toEqual({
      people: 2,
      posts: 1,
      changes: 5,
      saves: 2,
      uploads: 2,
      counted_at: NOW,
    });
  });

  it('are counted once an hour', async () => {
    expect(await stats()).toMatchObject({changes: 0});
    await seed([{post: 1, version: 1, user: 1}]);
    expect(await stats(NOW + 3599)).toMatchObject({
      changes: 0,
      counted_at: NOW,
    });
    // However many ask at once.
    const all = await Promise.all([1, 2, 3, 4].map(() => stats(NOW + 3600)));
    expect(all.filter(({changes}) => changes === 1).length).toBeGreaterThan(0);
    expect(await stats(NOW + 3601)).toMatchObject({
      changes: 1,
      counted_at: NOW + 3600,
    });
  });
});
