/**
 * @fileoverview Scenarios of the button that shares all groups from before
 * there was a server.
 */
import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import type {Browser} from 'playwright-core';

import {FakeServer, POST_ID, launch, openPost} from './harness';
import type {PostPage, Scenario} from './harness';

let browser: Browser;
let post: PostPage;

beforeAll(async () => {
  browser = await launch();
});
afterAll(() => browser.close());
afterEach(() => post.close());

const COMMAND = 'Share old groups…';

/** Groups of `n` other posts. */
const elsewhere = (n: number) =>
  Object.fromEntries(
    Array.from({length: n}, (_, i) => [i + 1, {Old: ['smile']}]),
  );

async function open(scenario: Scenario) {
  post = await openPost(browser, scenario);
}

const dialog = () => post.page.locator('.grouping-tags-dialog');
const press = (name: string) =>
  dialog().getByRole('button', {name, exact: true}).click();
const shareAll = () =>
  post.page
    .locator('.grouping-tags-status')
    .getByRole('button', {name: 'Share all…'});
const expectText = (text: string) =>
  expect.poll(() => dialog().textContent()).toContain(text);

describe('sharing all old groups', () => {
  it('asks first, sends them, and says how it ended', async () => {
    const server = new FakeServer();
    Object.assign(server.outcomes, {1: 'kept', 2: 'kept', 3: 'same'});
    await open({server, old: {Old: ['smile']}, oldElsewhere: elsewhere(60)});
    await shareAll().click();
    await expectText('groups of 61 posts');
    expect(server.uploads).toEqual([]);

    await press('Share 61 posts');
    await expectText('Your old groups are shared');
    await expectText('58 posts: everyone sees your groups now.');
    await expectText('2 posts: other groups were there and stay.');
    await expectText('1 post: the groups were there already.');
    expect(server.uploads.map(ids => ids.length)).toEqual([50, 11]);
    expect(server.uploads.flat()).toContain(POST_ID);

    await press('Close');
    await expect.poll(post.status).toBe('');
    expect(await post.text()).toContain('Old[ smile ]');
    await post.reload();
    await expect.poll(post.status).toBe('');
    await post.page.waitForTimeout(200);
    expect(await post.commands()).toEqual([]);
  });

  it('can be cancelled before anything is sent', async () => {
    await open({old: {Old: ['smile']}, oldElsewhere: elsewhere(2)});
    await shareAll().click();
    await press('Cancel');
    await dialog().waitFor({state: 'detached'});
    expect(post.server.uploads).toEqual([]);
    expect(await shareAll().count()).toBe(1);
  });

  it('is in the menu of the manager on a post without old groups', async () => {
    await open({oldElsewhere: elsewhere(1)});
    await expect.poll(post.commands).toEqual([COMMAND]);
    expect(await shareAll().count()).toBe(0);
    await post.runCommand(COMMAND);
    await press('Share 1 post');
    await expectText('1 post: everyone sees your groups now.');
    await press('Close');
    await dialog().waitFor({state: 'detached'});
    await post.runCommand(COMMAND);
    await expect
      .poll(post.toasts)
      .toEqual(['There are no old groups left to share.']);
  });

  it('is offered again when the server lost what it had', async () => {
    const server = new FakeServer();
    await open({server, old: {Old: ['smile']}, oldElsewhere: elsewhere(2)});
    await shareAll().click();
    await press('Share 3 posts');
    await expectText('Your old groups are shared');
    await press('Close');
    await dialog().waitFor({state: 'detached'});
    await post.reload();
    await post.page.waitForTimeout(200);
    expect(await shareAll().count()).toBe(0);

    server.versions.length = 0;
    // This visit learns it, and the next one offers them.
    await post.reload();
    await expect.poll(post.status).toContain('Only in this browser');
    await post.reload();
    await shareAll().click();
    await expectText('groups of 3 posts');
  });

  it('is not offered with one old post, or without an account', async () => {
    await open({old: {Old: ['smile']}});
    await expect.poll(post.commands).toEqual([COMMAND]);
    expect(await post.status()).toBe('Only in this browserShare');
    await post.close();
    await open({
      viewer: null,
      old: {Old: ['smile']},
      oldElsewhere: elsewhere(2),
    });
    await expect.poll(post.status).toBe('Only in this browser');
    await post.page.waitForTimeout(200);
    expect(await post.commands()).toEqual([]);
  });

  it('asks an unverified user to verify first', async () => {
    await open({isUnverified: true, oldElsewhere: elsewhere(2)});
    await expect.poll(post.commands).toEqual([COMMAND]);
    await post.runCommand(COMMAND);
    await press('Verify and share');
    await press('Share 2 posts');
    await expectText('Your old groups are shared');
  });

  it('goes on where it stopped', async () => {
    const server = new FakeServer();
    server.refuse = ({path}) =>
      path === '/v1/uploads' && server.uploads.length > 1
        ? {
            status: 429,
            body: {error: 'rate_limited', limit: 'uploads_per_day'},
          }
        : null;
    await open({server, oldElsewhere: elsewhere(70)});
    await expect.poll(post.commands).toEqual([COMMAND]);
    await post.runCommand(COMMAND);
    await press('Share 70 posts');
    await expectText('Not all old groups are shared yet');
    await expectText('takes no more today');
    await expectText('20 posts left to share');
    await press('Close');

    server.refuse = () => null;
    await post.reload();
    await expect.poll(post.commands).toEqual([COMMAND]);
    await post.runCommand(COMMAND);
    await press('Share 20 posts');
    await expectText('Your old groups are shared');
    const ids = server.uploads.slice(2).flat();
    expect(Math.min(...ids)).toBe(51);
  });

  it('can be stopped while it runs', async () => {
    const server = new FakeServer();
    await open({server, oldElsewhere: elsewhere(120)});
    await expect.poll(post.commands).toEqual([COMMAND]);
    // The first request hangs until the user pressed Stop.
    let letGo = () => {};
    const held = new Promise<void>(resolve => (letGo = resolve));
    const answer = server.answer.bind(server);
    server.answer = (async (request: Parameters<typeof answer>[0]) => {
      const answered = answer(request);
      if (request.path === '/v1/uploads') await held;
      return answered;
    }) as unknown as typeof answer;
    await post.runCommand(COMMAND);
    await press('Share 120 posts');
    await press('Stop');
    await expectText('Stopping…');
    letGo();
    await expectText('you stopped it. 70 posts left to share.');
    expect(server.uploads).toHaveLength(1);
  });
});
