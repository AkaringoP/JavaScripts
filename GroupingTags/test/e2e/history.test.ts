/**
 * @fileoverview Scenarios of the history of a post's groups: reading it,
 * restoring an earlier state, and the tools of an admin.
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

/** A server where user 2 took a tag out of what user 1 made. */
function twoVersions(): FakeServer {
  const server = new FakeServer();
  server.add({Face: ['blush', 'smile']});
  server.add({Face: ['smile'], Hair: ['bow']});
  server.authors.push(1, 2);
  return server;
}

async function open(scenario: Scenario) {
  post = await openPost(browser, scenario);
  await post.page.locator('#post-history-tag-groups a').click();
}

const dialog = () => post.page.locator('.grouping-tags-wide');
const items = () => dialog().locator('.grouping-tags-history > li');
const press = (name: string, within = dialog()) =>
  within.getByRole('button', {name, exact: true}).click();
const expectStatus = (text: string) =>
  expect
    .poll(() => dialog().locator('[role=status]').textContent())
    .toContain(text);

describe('the history', () => {
  it('says who changed what, newest first, to anyone', async () => {
    const server = twoVersions();
    server.unshown.push({id: 15, user_id: 3, groups: {Old: ['katana']}});
    await open({server, viewer: null});
    await expect.poll(() => items().count()).toBe(3);
    await expect
      .poll(() => items().nth(0).textContent())
      .toMatch(/^name_2 · .* · nowFace −blushHair \(new\) \+bow$/);
    expect(await items().nth(1).textContent()).toMatch(
      /^name_3 · .* · old groups, not shownOld \(new\) \+katana$/,
    );
    expect(await dialog().getByRole('button').allTextContents()).toEqual([
      'Close',
    ]);
    expect(post.requests.filter(path => path === '/users.json')).toHaveLength(
      1,
    );
  });

  it('is read in pages', async () => {
    const server = new FakeServer();
    for (let i = 0; i < 25; i++) server.add({Face: [`tag_${i}`]});
    await open({server});
    await expect.poll(() => items().count()).toBe(19);
    await press('Older');
    await expect.poll(() => items().count()).toBe(25);
    expect(await dialog().getByRole('button', {name: 'Older'}).count()).toBe(0);
  });

  it('says when there is none, or no answer', async () => {
    const server = new FakeServer();
    await open({server});
    await expectStatus('Nobody made groups on this post yet.');
    await press('Close');
    server.refuse = () => 'no answer';
    await post.page.locator('#post-history-tag-groups a').click();
    await expectStatus('could not be loaded');
  });
});

describe('restoring', () => {
  it('shows what it does first, and then changes the page too', async () => {
    const server = twoVersions();
    await open({server});
    await press('Restore…', items().nth(1));
    const question = dialog().locator('.grouping-tags-question');
    expect(await question.textContent()).toContain(
      'Face +blushHair (removed) −bow',
    );
    expect(server.saves).toEqual([]);

    await press('Restore', question);
    await expectStatus('The groups were restored.');
    expect(server.newest).toEqual({Face: ['blush', 'smile']});
    expect(server.saves).toMatchObject([{body: {base: 2}, token: 'good'}]);
    expect(await items().count()).toBe(3);
    await press('Close');
    await expect.poll(post.text).toContain('Face[ blush smile ]');
    expect(await post.text()).not.toContain('Hair[');
  });

  it('asks to verify, without an offer to keep groups private', async () => {
    const server = twoVersions();
    await open({server, isUnverified: true});
    await press('Restore…', items().nth(1));
    await press('Restore', dialog().locator('.grouping-tags-question'));
    const window = post.page.getByRole('dialog', {name: 'Verify your account'});
    await window.waitFor();
    expect(await window.getByRole('button').allTextContents()).toEqual([
      'Cancel',
      'Verify',
    ]);
    await press('Verify', window);
    await expectStatus('The groups were restored.');
    expect(server.newest).toEqual({Face: ['blush', 'smile']});
  });

  it('says why it did not work', async () => {
    const server = twoVersions();
    server.refuse = ({path}) =>
      path.endsWith('/groups')
        ? {status: 503, body: {error: 'writes_frozen'}}
        : null;
    await open({server});
    await press('Restore…', items().nth(1));
    await press('Restore', dialog().locator('.grouping-tags-question'));
    await expectStatus(
      'Not restored: the server takes no changes at the moment.',
    );
    expect(await items().count()).toBe(2);
  });
});

describe('an admin', () => {
  const FREEZE = 'Admin: stop all changes…';

  it('takes back what a user changed, after seeing how much', async () => {
    const server = twoVersions();
    server.reverts = 7;
    server.tooLarge = 2;
    await open({server, isAdmin: true});
    await press('Revert since…', items().nth(0));
    const question = dialog().locator('.grouping-tags-question');
    await expect.poll(() => question.textContent()).toContain('on 7 posts');
    expect(await question.textContent()).toContain(
      '2 posts stay as they are: with what others added since',
    );
    await press('Revert 7 posts', question);
    await expectStatus('Taken back on 7 posts.');
    const sent = server.requests.filter(r => r.path === '/v1/admin/reverts');
    expect(sent.map(({body}) => body)).toMatchObject([
      {user_id: 2, cursor: 0, dry_run: true},
      {user_id: 2, cursor: 0, dry_run: false},
    ]);
    expect(
      await items().nth(0).getByRole('link', {name: 'Block'}).textContent(),
    ).toBe('Block user #2…');
  });

  it('verifies again when the server finds that too long ago', async () => {
    const server = twoVersions();
    server.role = 'admin';
    server.refuse = ({path, token}) =>
      path.startsWith('/v1/admin/') && token === 'good'
        ? {status: 401, body: {error: 'fresh_token_required'}}
        : null;
    await open({server, isAdmin: true});
    await press('Revert since…', items().nth(0));
    await expectStatus('older than a day');
    await press('Revert since…', items().nth(0));
    await press(
      'Verify',
      post.page.getByRole('dialog', {name: 'Verify your account'}),
    );
    await expect
      .poll(() => dialog().locator('.grouping-tags-question').textContent())
      .toContain('nothing to take back');
  });

  it('stops all changes from the menu', async () => {
    const server = twoVersions();
    await open({server, isAdmin: true});
    await press('Close');
    await post.runCommand(FREEZE);
    await post.page
      .getByRole('dialog', {name: 'Stop all changes?'})
      .getByRole('button', {name: 'Stop all changes'})
      .click();
    await expect.poll(post.toasts).toEqual(['All changes are stopped.']);
    expect(server.requests.at(-1)).toMatchObject({
      path: '/v1/admin/freeze',
      body: {on: true},
    });
  });

  it('is the only one who sees the tools', async () => {
    await open({server: twoVersions()});
    await expect.poll(() => items().count()).toBe(2);
    expect(await dialog().textContent()).not.toMatch(/Revert|Block/);
    expect(await post.commands()).toEqual([]);
  });
});
