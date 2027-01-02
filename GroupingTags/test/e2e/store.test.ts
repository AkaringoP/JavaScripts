/**
 * @fileoverview Scenarios of the saved groups: two tabs, the tag box and the
 * sidebar at once, and a browser that cannot read or save them.
 */
import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import type {Browser} from 'playwright-core';

import {TAG_STRING, launch, openPost} from './harness';
import type {PostPage} from './harness';

let browser: Browser;
let post: PostPage;
let newer: PostPage | undefined;

beforeAll(async () => {
  browser = await launch();
});
afterAll(() => browser.close());
afterEach(async () => {
  await newer?.close();
  newer = undefined;
  await post.close();
});

/** Opens the post, then saves a group in a second tab. */
async function openThenSaveElsewhere() {
  post = await openPost(browser);
  newer = await openPost(browser, {sameBrowserAs: post});
  await newer.newGroup('blush', 'Mei');
  await expect.poll(post.groups).toEqual({Mei: ['blush']});
}

describe('a group saved in another tab', () => {
  it('stays when this tab sends its tags', async () => {
    await openThenSaveElsewhere();
    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(await post.groups()).toEqual({Mei: ['blush']});
  });

  it('stays when this tab saves a group it typed', async () => {
    await openThenSaveElsewhere();
    await post.focusBox();
    await post.type('Hair[bow ');
    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(await post.groups()).toEqual({Mei: ['blush'], Hair: ['bow']});
  });

  it('stays when a circle of this tab saves', async () => {
    await openThenSaveElsewhere();
    await post.newGroup('bow', 'Hair');
    await expect.poll(post.groups).toEqual({Mei: ['blush'], Hair: ['bow']});
  });
});

describe('the tag box and the sidebar', () => {
  it('keep a group typed and not saved yet when a circle saves', async () => {
    post = await openPost(browser);
    await post.focusBox();
    await post.type('Mei[blush ');
    await post.newGroup('corset', 'Outfit');
    await expect.poll(post.text).toContain('Outfit[ corset ]');
    expect(await post.text()).toContain('Mei[ blush ]');

    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(await post.groups()).toEqual({Mei: ['blush'], Outfit: ['corset']});
  });

  it('leave a group taken out of the box out when a circle saves', async () => {
    post = await openPost(browser, {saved: {Mei: ['blush']}});
    await expect.poll(post.text).toContain('Mei[ blush ]');
    await post.setText(TAG_STRING);
    await post.newGroup('corset', 'Outfit');
    await expect.poll(post.text).toContain('Outfit[ corset ]');
    expect(await post.text()).not.toContain('Mei[');

    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(await post.groups()).toEqual({Outfit: ['corset']});
  });

  it('delete the groups the user took out of the box', async () => {
    post = await openPost(browser, {saved: {Mei: ['blush']}});
    await expect.poll(post.text).toContain('Mei[ blush ]');
    await post.setText(TAG_STRING);
    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    await expect.poll(post.groups).toBeNull();
  });
});

describe('a browser that cannot save the groups', () => {
  it('holds the submit back, with the groups still in the box', async () => {
    post = await openPost(browser);
    await post.focusBox();
    await post.type('Mei[blush ');
    await post.breakSaving();
    await post.submit();
    await expect
      .poll(post.toasts)
      .toEqual([expect.stringContaining('the groups could not be kept')]);
    expect(post.sent).toEqual([]);
    expect(await post.text()).toContain('Mei[ blush');
  });

  it('says so when a circle cannot save', async () => {
    post = await openPost(browser);
    await post.breakSaving();
    await post.newGroup('blush', 'Mei');
    await expect
      .poll(post.toasts)
      .toEqual([expect.stringContaining("could not save this post's groups")]);
    // The window asks again, with the same choice: another try, or none.
    const picker = post.page.locator('.grouping-tags-pick');
    await picker.waitFor();
    expect(await picker.locator('input[value="blush"]').isChecked()).toBe(true);
    await picker.getByRole('button', {name: 'Cancel'}).click();
    expect(await post.circle('blush').getAttribute('class')).toContain(
      'gt-ghost',
    );
  });
});

describe('a browser that cannot read the old groups', () => {
  it('keeps no change, which would take their place', async () => {
    post = await openPost(browser, {cannotReadOld: true});
    await post.focusBox();
    await post.type('Mei[blush ');
    await post.submit();
    await expect
      .poll(post.toasts)
      .toContainEqual(expect.stringContaining('the groups could not be kept'));
    expect(post.sent).toEqual([]);
    expect(post.server.saves).toEqual([]);
  });
});

describe('a browser that cannot read the groups', () => {
  it('says so once, shows no circles and leaves the groups as they are', async () => {
    post = await openPost(browser, {
      saved: {Mei: ['blush']},
      cannotRead: true,
    });
    await expect
      .poll(post.toasts)
      .toEqual([expect.stringContaining("could not read this post's groups")]);
    expect(await post.page.locator('.grouping-tags-indicator').count()).toBe(0);

    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(await post.groups()).toEqual({Mei: ['blush']});
  });
});
