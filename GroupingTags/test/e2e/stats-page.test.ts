/**
 * @fileoverview Scenarios of the page with the numbers at /grouping_tags.
 */
import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import type {Browser} from 'playwright-core';

import {FakeServer, launch, openPost} from './harness';
import type {PostPage, Scenario} from './harness';

let browser: Browser;
let post: PostPage;

beforeAll(async () => {
  browser = await launch();
});
afterAll(() => browser.close());
afterEach(() => post.close());

/** A server whose numbers are the days asked for. */
function busyServer(): FakeServer {
  const server = new FakeServer();
  const total = {
    people: 1234,
    posts: 56,
    changes: 7890,
    saves: 7000,
    uploads: 880,
  };
  server.totals = total;
  server.overview = days => ({
    days,
    frozen: server.frozen,
    total,
    period: {people: 12, newcomers: 3, posts: 45, changes: days},
    daily: [
      {day: '2027-01-15', saves: 30, uploads: 9, reverts: 1, people: 4},
      {day: '2027-01-13', saves: 10, uploads: 0, reverts: 0, people: 2},
    ],
    top_users: [{user_id: 5, saves: 30, uploads: 9}],
    top_posts: [{post_id: 77, changes: 6, people: 3}],
    latest: [
      {post_id: 77, posts: 1, user_id: 5, created_at: 1.8e9, cause: 'save'},
      {post_id: 90, posts: 40, user_id: 6, created_at: 1.8e9, cause: 'upload'},
    ],
  });
  return server;
}

async function open(scenario: Scenario) {
  post = await openPost(browser, {isStatsPage: true, ...scenario});
}

const root = () => post.page.locator('.grouping-tags-stats');
const section = (name: string) =>
  root().locator('section', {
    has: post.page.getByRole('heading', {name, exact: true}),
  });
const press = (name: string) =>
  post.page.getByRole('button', {name, exact: true}).click();
const expectText = (text: string) =>
  expect.poll(() => root().textContent()).toContain(text);

const TOTALS = [
  'People1,234',
  'Posts with groups56',
  'Changes7,8907,000 saves, 880 old groups',
];
const expectTotals = () =>
  expect
    .poll(() => section('All time').locator('dl > div').allTextContents())
    .toEqual(TOTALS);

describe('everyone', () => {
  it('sees how many take part, and no more', async () => {
    for (const viewer of [null, 20]) {
      const server = busyServer();
      await open({server, viewer});
      await expectTotals();
      expect(await root().locator('section').count()).toBe(1);
      expect(await root().getByRole('button').count()).toBe(0);
      expect(server.requests).toMatchObject([{path: '/v1/stats', token: null}]);
      if (viewer === null) await post.close();
    }
  });

  it('is not asked to verify where the browser does not know them', async () => {
    const server = busyServer();
    server.role = 'admin';
    await open({server, isUnverified: true});
    await expectTotals();
    expect(await root().getByRole('button').count()).toBe(0);
    expect(await post.page.getByRole('dialog').count()).toBe(0);
    expect(server.requests.map(({path}) => path)).toEqual(['/v1/stats']);
  });

  it('is told when there is no answer', async () => {
    const server = busyServer();
    server.refuse = () => 'no answer';
    await open({server});
    await expectText('The server did not answer. Try again later.');
  });
});

describe('an admin', () => {
  it('shows who takes part and what they do', async () => {
    const server = busyServer();
    await open({server, isAdmin: true});
    await expectTotals();
    const days = section('Last 7 days').locator('tbody tr');
    expect(await days.allTextContents()).toEqual([
      '2027-01-154030914',
      '2027-01-131010002',
    ]);
    const width = async (row: number) =>
      (await days.nth(row).locator('.gt-bar').boundingBox())!.width;
    expect((await width(0)) / (await width(1))).toBeCloseTo(4, 1);
    await expect
      .poll(() => section('Latest changes').locator('tbody').textContent())
      .toMatch(
        /name_5changed the groups#77.*name_6shared old groups#90 and 39 more/,
      );
    expect(
      await section('Most changed posts')
        .getByRole('link')
        .getAttribute('href'),
    ).toBe('/posts/77');
    // In the colors of their levels, also where a name was known already.
    const classes = (name: string) =>
      root()
        .getByRole('link', {name})
        .evaluateAll(links => links.map(link => link.className));
    expect(await classes('name_5')).toEqual(['user-gold', 'user-gold']);
    expect(await classes('name_6')).toEqual(['user-member']);
    expect(await post.page.title()).toBe('Grouping Tags | Danbooru');
    // Nothing of a post: no switch, no groups asked for.
    expect(server.requests.map(({path}) => path)).toEqual([
      '/v1/admin/overview',
    ]);
  });

  it('shows another period', async () => {
    await open({server: busyServer(), isAdmin: true});
    await section('Last 7 days').waitFor();
    await root().getByLabel('Period').selectOption('Last 30 days');
    await section('Last 30 days').waitFor();
    await expectText('Changes30');
    expect(await root().getByLabel('Period').inputValue()).toBe('30');
  });

  it('stops all changes, and says so', async () => {
    await open({server: busyServer(), isAdmin: true});
    await expectText('Changes are allowed.');
    await press('Stop all changes…');
    await press('Stop all changes');
    await expectText('All changes are stopped.');
    await press('Allow changes…');
    await press('Allow changes');
    await expectText('Changes are allowed.');
  });

  it('verifies again when the server finds that too long ago', async () => {
    const server = busyServer();
    server.role = 'admin';
    server.refuse = ({path, token}) =>
      path.startsWith('/v1/admin/') && token === 'good'
        ? {status: 401, body: {error: 'fresh_token_required'}}
        : null;
    await open({server, isAdmin: true});
    await expectText('older than a day');
    await expectTotals();
    await press('Try again');
    await press('Verify');
    await section('Latest changes').waitFor();
    expect(server.requests.at(-1)).toMatchObject({token: 'new'});
  });

  it('who is none for the server sees what everyone sees', async () => {
    const server = busyServer();
    server.refuse = ({path}) =>
      path.startsWith('/v1/admin/')
        ? {status: 403, body: {error: 'not_admin'}}
        : null;
    await open({server, isAdmin: true});
    await expectText('cannot be shown: your account is not an admin.');
    await expectTotals();
  });

  it('is told when the answer is none it knows', async () => {
    const server = busyServer();
    server.overview = () => ({});
    await open({server, isAdmin: true});
    await expectText('the answer of the server could not be read');
  });
});
