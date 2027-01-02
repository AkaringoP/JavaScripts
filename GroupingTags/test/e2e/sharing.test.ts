/**
 * @fileoverview Scenarios of the shared groups: what comes from the server,
 * what goes there, and what happens when it does not take them.
 */
import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import type {Browser} from 'playwright-core';

import {FakeServer, TAG_STRING, launch, openPost} from './harness';
import type {PostPage, Scenario, ServerRequest} from './harness';

let browser: Browser;
let post: PostPage;

beforeAll(async () => {
  browser = await launch();
});
afterAll(() => browser.close());
afterEach(() => post.close());

const isSave = ({path}: ServerRequest) => path.endsWith('/groups');

/** A server that refuses every save. */
function refusing(
  answer: 'no answer' | {status: number; body: unknown},
): FakeServer {
  const server = new FakeServer();
  server.refuse = request => (isSave(request) ? answer : null);
  return server;
}

async function open(scenario: Scenario = {}) {
  post = await openPost(browser, scenario);
}

/** Types a group into the box and sends the form. */
async function submitGroup(text = 'Face[blush ') {
  await post.focusBox();
  await post.type(text);
  await post.submit();
}

async function expectSent() {
  await expect.poll(() => post.sent).toHaveLength(1);
}

const dialog = () => post.page.locator('.grouping-tags-dialog');
const press = (name: string) =>
  dialog().getByRole('button', {name, exact: true}).click();

const toast = () => post.page.locator('.grouping-tags-toast');
async function expectToast(type: 'success' | 'warn' | 'error', text = '') {
  await expect.poll(() => toast().textContent()).toContain(text);
  expect(await toast().getAttribute('class')).toContain(`gt-${type}`);
}

describe('the groups of the server', () => {
  it('come into the box and the circles of a page already drawn', async () => {
    await open({saved: {Face: ['blush']}});
    await expect.poll(post.text).toContain('Face[ blush ]');
    await expect
      .poll(() => post.circle('blush').getAttribute('title'))
      .toBe('Group: Face');
    expect(await post.status()).toBe('');
    expect(post.server.requests).toMatchObject([{method: 'GET', token: null}]);
  });

  it('wait for a user who is typing, and keep what they typed', async () => {
    const server = new FakeServer();
    await open({server, saved: {Face: ['blush']}});
    await expect.poll(post.text).toContain('Face[ blush ]');
    await post.focusBox();
    await post.type('Hair[bow ');
    server.add({Face: ['blush', 'smile']});
    await submitGroup('');
    await expectSent();
    expect(server.newest).toEqual({Face: ['blush', 'smile'], Hair: ['bow']});
  });

  it('are shown from the copy in this browser while it does not answer', async () => {
    const server = new FakeServer();
    await open({server, saved: {Face: ['blush']}});
    await expect.poll(post.text).toContain('Face[ blush ]');
    server.refuse = () => 'no answer';
    await post.reload();
    await expect.poll(post.text).toContain('Face[ blush ]');
    expect(await post.toasts()).toEqual([]);
  });

  it('are not asked for with the script switched off', async () => {
    await open({isOff: true, saved: {Face: ['blush']}});
    await post.page.waitForTimeout(300);
    expect(post.server.requests).toEqual([]);
    await post.page.locator('.grouping-tags-switch input').click();
    await expect.poll(post.text).toContain('Face[ blush ]');
  });
});

describe('a submit', () => {
  it('shares the groups it changes, with the version they came from', async () => {
    await open({saved: {Face: ['blush']}});
    await expect.poll(post.text).toContain('Face[ blush ]');
    await submitGroup('Hair[bow ');
    await expectSent();
    expect(post.server.saves).toMatchObject([
      {
        body: {base: 1, groups: {Face: ['blush'], Hair: ['bow']}},
        token: 'good',
      },
    ]);
  });

  it('asks the server nothing when only tags change', async () => {
    await open({isUnverified: true, saved: {Face: ['blush', 'smile']}});
    await expect.poll(post.text).toContain('Face[ blush smile ]');
    // A tag added, and one of the group taken off the post.
    await post.setText('new_tag Face[ blush ]');
    await post.submit();
    await expectSent();
    expect(post.sent[0].split(/\s+/).filter(Boolean)).toEqual([
      'new_tag',
      'blush',
    ]);
    expect(post.server.saves).toEqual([]);
  });

  it('shows two groups as one when their names differ in case', async () => {
    await open({saved: {Mei: ['blush'], mei: ['bow']}});
    await expect.poll(post.text).toContain('Mei[ blush bow ]');
    // Seeing them as one is no change of the user.
    await post.setText('new_tag Mei[ blush bow ]');
    await post.submit();
    await expectSent();
    expect(post.server.saves).toEqual([]);
  });

  it('spells a group as the user changed it in the box', async () => {
    await open({saved: {mei: ['blush']}});
    await expect.poll(post.text).toContain('mei[ blush ]');
    await post.setText('Mei[ blush ]');
    await post.submit();
    await expectSent();
    expect(post.server.saves[0].body).toMatchObject({groups: {Mei: ['blush']}});
  });

  it('is held back by more groups than a post can have', async () => {
    const names = Array.from({length: 51}, (_, i) => `G${i}[ blush ]`);
    await open();
    await post.setText(`${TAG_STRING}\n${names.join(' ')}`);
    await post.submit();
    await expect
      .poll(post.toasts)
      .toEqual([expect.stringContaining('50 groups at most')]);
    expect(post.sent).toEqual([]);
    expect(post.server.saves).toEqual([]);
  });
});

describe('a change in the sidebar', () => {
  it('is not said to be unshared while it is on its way', async () => {
    await open({saved: {Face: ['blush']}});
    await expect.poll(post.groups).not.toBeNull();
    await post.page.evaluate(() => {
      const said: string[] = [];
      Object.assign(window, {said});
      new MutationObserver(() => {
        const text = document.querySelector(
          '.grouping-tags-status',
        )?.textContent;
        if (text) said.push(text);
      }).observe(document.querySelector('#tag-list')!, {
        childList: true,
        subtree: true,
      });
    });
    await post.circle('smile').click();
    await post.press('1', 'Enter');
    await expect.poll(post.groups).toEqual({Face: ['blush', 'smile']});
    await expect.poll(() => post.server.saves.length).toBe(1);
    expect(
      await post.page.evaluate(
        () => (window as unknown as {said: string[]}).said,
      ),
    ).toEqual([]);
  });
});

describe('a server that does not take the groups', () => {
  it('holds no tags back, and gets them on the next visit', async () => {
    const server = refusing('no answer');
    await open({server});
    await submitGroup();
    await expectSent();
    expect(post.sent[0]).toContain('blush');

    await post.reload();
    await expect.poll(post.status).toBe('Not shared yetTry again');
    await expect.poll(post.text).toContain('Face[ blush ]');

    server.refuse = () => null;
    server.add({Hair: ['bow']});
    await post.reload();
    await expect.poll(post.groups).toEqual({Face: ['blush'], Hair: ['bow']});
    await expect.poll(post.status).toBe('');
  });

  it('says why to a blocked user, and is not asked by itself again', async () => {
    const server = refusing({
      status: 403,
      body: {error: 'blocked', reason: 'spam', expires_at: 1_900_000_000},
    });
    await open({server});
    await submitGroup();
    await expectSent();
    await post.reload();
    await expect
      .poll(post.status)
      .toBe(
        'Not shared: your account is blocked from sharing (spam), until 2030-03-17',
      );
    expect(server.saves).toHaveLength(1);
    expect(
      await post.page.locator('.grouping-tags-status.gt-warn').count(),
    ).toBe(1);
  });

  it('offers a blocked user another try once the block is over', async () => {
    const server = refusing({
      status: 403,
      body: {error: 'blocked', reason: 'spam', expires_at: 1_000_000_000},
    });
    await open({server});
    await submitGroup();
    await expectSent();
    await post.reload();
    await expect.poll(post.status).toContain('until 2001-09-09Try again');
  });

  it('is told of by a circle, which keeps the group', async () => {
    await open({server: refusing({status: 503, body: {error: 'busy'}})});
    await post.newGroup('blush', 'Face');
    await expect
      .poll(post.toasts)
      .toEqual([expect.stringContaining('Kept in this browser')]);
    expect(await post.circle('blush').getAttribute('title')).toBe(
      'Group: Face',
    );
    expect(await post.status()).toBe('Not shared yetTry again');
  });
});

describe('a user who is not verified', () => {
  it('is told in a few lines, with the rest for who opens it', async () => {
    await open({isUnverified: true});
    await submitGroup();
    await dialog().waitFor();
    const how = dialog().locator('details');
    expect(await how.evaluate(el => (el as HTMLDetailsElement).open)).toBe(
      false,
    );
    expect(await how.locator('summary').textContent()).toBe(
      'How the verification works',
    );
    expect(await dialog().textContent()).toContain(
      '"Cancel" goes back without saving.',
    );
    expect(await dialog().getByRole('button').allTextContents()).toEqual([
      'Cancel',
      'Keep in this browser only',
      'Verify and share',
    ]);
  });

  it('verifies with a DMail, and the submit goes on', async () => {
    await open({isUnverified: true});
    await submitGroup();
    await press('Verify and share');
    await expectSent();
    expect(post.dmails.map(({method}) => method)).toEqual(['POST', 'PUT']);
    expect(post.dmails[0].body).toMatchObject({
      dmail: {to_id: 20, body: expect.stringContaining('hit-verify:code-1')},
    });
    expect(post.server.saves).toMatchObject([{token: 'new'}]);
    expect(post.groups()).toEqual({Face: ['blush']});
    // The submit left the page before the toast could be read.
    await post.reload();
    await expect
      .poll(post.toasts)
      .toEqual([expect.stringContaining('Account verified')]);
    await expectToast('success');
    await post.reload();
    expect(await post.toasts()).toEqual([]);
  });

  it('may cancel: nothing is sent and the box stays as it is', async () => {
    await open({isUnverified: true});
    await submitGroup();
    await press('Cancel');
    await dialog().waitFor({state: 'detached'});
    await post.page.waitForTimeout(200);
    expect(post.sent).toEqual([]);
    expect(await post.text()).toContain('Face[ blush');
    expect(await post.status()).toBe('');
    await post.submit();
    await dialog().waitFor();
  });

  it('may keep the groups in this browser, and share them later', async () => {
    await open({isUnverified: true});
    await submitGroup();
    await press('Keep in this browser only');
    await expectSent();
    expect(post.server.saves).toEqual([]);

    await post.reload();
    await expect.poll(post.status).toBe('Only in this browserShare');
    // Not asked again by an edit.
    await post.newGroup('bow', 'Hair');
    await expect
      .poll(() => post.circle('bow').getAttribute('title'))
      .toBe('Group: Hair');
    expect(await dialog().count()).toBe(0);

    await post.page.locator('.grouping-tags-status button').click();
    await press('Verify and share');
    await expect.poll(post.groups).toEqual({Face: ['blush'], Hair: ['bow']});
    await expect.poll(post.status).toBe('');
  });

  it('is asked again when the server refuses an old token', async () => {
    const server = new FakeServer();
    server.refuse = request =>
      isSave(request) && request.token === 'good'
        ? {status: 401, body: {error: 'unauthorized'}}
        : null;
    await open({server});
    await submitGroup();
    await press('Verify and share');
    await expectSent();
    expect(server.newest).toEqual({Face: ['blush']});
  });

  it('is told why a verification failed', async () => {
    const server = new FakeServer();
    server.refuse = ({path}) =>
      path === '/v1/auth/verify'
        ? {status: 403, body: {error: 'account_too_new'}}
        : null;
    await open({server, isUnverified: true});
    await submitGroup();
    await press('Verify and share');
    await expect
      .poll(() => dialog().locator('[role=status]').textContent())
      .toContain('seven days after sign-up');
    await expectToast('error', 'Not verified. Accounts can share groups');
    // The DMail goes all the same.
    await expect.poll(() => post.dmails).toHaveLength(2);
    await press('Keep in this browser only');
    await expectSent();
  });

  it('is told when another try can help', async () => {
    const server = new FakeServer();
    server.refuse = ({path}) =>
      path === '/v1/auth/challenge' ? 'no answer' : null;
    await open({server, isUnverified: true});
    await post.newGroup('blush', 'Face');
    await press('Verify and share');
    await expectToast('warn', 'Not verified yet. The server did not answer');
    // A click closes it, with the window still open.
    await toast().click();
    await toast().waitFor({state: 'detached'});
    server.refuse = () => null;
    await press('Try again');
    await expectToast('success', 'Account verified');
    await expect.poll(post.groups).toEqual({Face: ['blush']});
  });

  it('keeps groups in this browser without an account', async () => {
    await open({viewer: null});
    await post.newGroup('blush', 'Face');
    await expect.poll(post.status).toBe('Only in this browser');
    expect(post.server.saves).toEqual([]);
  });
});

describe('groups from before there was a server', () => {
  it('are shown, and shared with a change of the groups only', async () => {
    await open({old: {Old: ['smile']}});
    await expect.poll(post.status).toBe('Only in this browserShare');
    await expect.poll(post.text).toContain('Old[ smile ]');
    await post.submit();
    await expectSent();
    expect(post.server.saves).toEqual([]);

    await post.reload();
    await submitGroup();
    await expect.poll(() => post.sent).toHaveLength(2);
    expect(post.groups()).toEqual({Old: ['smile'], Face: ['blush']});
  });

  it('are no change of the groups when they were kept as typed', async () => {
    await open({old: {Old: ['Smile', 'smile', 'BLUSH']}, isUnverified: true});
    await expect.poll(post.text).toContain('Old[ smile blush ]');
    await post.submit();
    await expectSent();
    expect(await dialog().count()).toBe(0);
    expect(post.server.saves).toEqual([]);
  });

  it('give way to the ones on the server', async () => {
    await open({old: {Old: ['smile']}, saved: {Face: ['blush']}});
    await expect.poll(post.text).toContain('Face[ blush ]');
    expect(await post.text()).not.toContain('Old[');
    expect(await post.status()).toBe('');
  });

  it('are not offered to share when another user made them', async () => {
    await open({old: {Old: ['smile']}, isImported: true});
    await expect.poll(post.status).toBe('Only in this browser');
  });
});
