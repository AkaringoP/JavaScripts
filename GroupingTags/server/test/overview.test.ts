import {describe, expect, it} from 'vitest';
import {ADMIN, NOW, get, post, seed} from './helpers';

/** NOW is 2027-01-15 08:00 UTC. */
const DAY = 86_400;

const overview = async (query = '') =>
  (await get(`/v1/admin/overview${query}`, {user: ADMIN})).body;

describe('the overview', () => {
  it('is for admins', async () => {
    expect((await get('/v1/admin/overview')).status).toBe(401);
    expect((await get('/v1/admin/overview', {user: 1})).status).toBe(403);
  });

  it('is all zeros before anyone took part', async () => {
    expect(await overview()).toEqual({
      days: 7,
      frozen: false,
      total: {changes: 0, people: 0, posts: 0, saves: 0, uploads: 0},
      period: {changes: 0, people: 0, posts: 0, newcomers: 0},
      daily: [],
      top_users: [],
      top_posts: [],
      latest: [],
    });
  });

  it('counts people, posts and changes, in all and in the days', async () => {
    const none = {};
    await seed([
      // Before the seven days: the last second of 2027-01-08.
      {post: 1, version: 1, user: 1, at: NOW - 6 * DAY - 8 * 3600 - 1},
      {post: 2, version: 1, user: 2, at: NOW - 20 * DAY},
      // The first second of the seven days.
      {post: 1, version: 2, user: 1, at: NOW - 6 * DAY - 8 * 3600},
      {post: 3, version: 1, user: 3, cause: 'upload', at: NOW - DAY},
      {post: 1, version: null, user: 3, cause: 'upload', at: NOW - DAY},
      {post: 1, version: 3, user: 3},
      // An admin who made no groups takes no part.
      {post: 3, version: 2, user: ADMIN, cause: 'revert', groups: none},
    ]);
    const body = await overview('?days=7');
    expect(body).toMatchObject({
      // Post 3 has no groups any more.
      total: {changes: 7, people: 3, posts: 2, saves: 4, uploads: 2},
      period: {changes: 5, people: 2, posts: 2, newcomers: 1},
      daily: [
        {day: '2027-01-15', saves: 1, uploads: 0, reverts: 1, people: 1},
        {day: '2027-01-14', saves: 0, uploads: 2, reverts: 0, people: 1},
        {day: '2027-01-09', saves: 1, uploads: 0, reverts: 0, people: 1},
      ],
      top_users: [
        {user_id: 3, saves: 1, uploads: 2},
        {user_id: 1, saves: 1, uploads: 0},
      ],
      top_posts: [
        {post_id: 3, changes: 2, people: 2},
        {post_id: 1, changes: 2, people: 2},
      ],
    });
    expect(await overview('?days=30')).toMatchObject({
      period: {changes: 7, people: 3, newcomers: 3},
    });
  });

  it('has one line for the uploads of a user on a day', async () => {
    const upload = (id: number, user: number, at: number) =>
      ({post: id, version: 1, user, cause: 'upload', at}) as const;
    await seed([
      upload(1, 1, NOW - DAY),
      upload(2, 1, NOW - 60),
      upload(3, 1, NOW - 50),
      {post: 4, version: 1, user: 1},
      {post: 4, version: 2, user: 1},
      upload(5, 2, NOW),
    ]);
    expect((await overview()).latest).toMatchObject([
      {user_id: 2, cause: 'upload', posts: 1, post_id: 5},
      {user_id: 1, cause: 'save', posts: 1, post_id: 4},
      {user_id: 1, cause: 'save', posts: 1, post_id: 4},
      {user_id: 1, cause: 'upload', posts: 2, created_at: NOW - 50},
      {user_id: 1, cause: 'upload', posts: 1, created_at: NOW - DAY},
    ]);
  });

  it('takes odd numbers of days as 7, and 90 at most', async () => {
    for (const [asked, days] of [
      ['x', 7],
      ['-1', 7],
      ['0', 7],
      ['90', 90],
      ['5000', 90],
    ]) {
      expect((await overview(`?days=${asked}`)).days).toBe(days);
    }
  });

  it('says whether the changes are stopped', async () => {
    await post('/v1/admin/freeze', {on: true}, {user: ADMIN});
    expect((await overview()).frozen).toBe(true);
  });
});
