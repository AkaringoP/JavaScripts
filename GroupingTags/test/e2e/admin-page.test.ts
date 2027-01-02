/**
 * @fileoverview Scenarios of the admin page at /gt_admin.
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
  server.overview = days => ({
    days,
    frozen: server.frozen,
    total: {people: 1234, posts: 56, changes: 7890},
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
  post = await openPost(browser, {isAdminPage: true, ...scenario});
}

const root = () => post.page.locator('.grouping-tags-admin');
const section = (name: string) =>
  root().locator('section', {
    has: post.page.getByRole('heading', {name, exact: true}),
  });
const press = (name: string) =>
  post.page.getByRole('button', {name, exact: true}).click();
const expectText = (text: string) =>
  expect.poll(() => root().textContent()).toContain(text);

describe('the admin page', () => {
  it('shows who takes part and what they do', async () => {
    const server = busyServer();
    await open({server, isAdmin: true});
    await expect
      .poll(() => section('All time').locator('dl > div').allTextContents())
      .toEqual(['People1,234', 'Posts with groups56', 'Changes7,890']);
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
    expect(await post.page.title()).toBe('Grouping Tags admin | Danbooru');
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

  it('asks to verify first, and again when that was not done', async () => {
    const server = busyServer();
    server.role = 'admin';
    await open({server, isUnverified: true});
    await press('Cancel');
    await expectText('cannot be shown: your account was not verified.');
    await press('Try again');
    await press('Verify');
    await expectText('1,234');
    expect(server.requests.at(-1)).toMatchObject({token: 'new'});
  });

  it('shows nothing to others', async () => {
    const server = busyServer();
    server.refuse = () => ({status: 403, body: {error: 'not_admin'}});
    await open({server});
    await expectText('cannot be shown: your account is not an admin.');
    await post.close();
    await open({viewer: null});
    await expectText('Log in to see this page.');
    expect(post.server.requests).toEqual([]);
  });

  it('says when the answer is none it knows', async () => {
    await open({isAdmin: true});
    await expectText('the answer of the server could not be read');
  });
});
