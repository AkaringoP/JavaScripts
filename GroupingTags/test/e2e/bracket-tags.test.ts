/**
 * @fileoverview Scenarios of Danbooru's tags with a bracket in their name,
 * which begin like a group when they are typed.
 */
import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import type {Browser} from 'playwright-core';

import {TAG_STRING, launch, openPost} from './harness';
import type {PostPage, Scenario} from './harness';

let browser: Browser;
let post: PostPage;

beforeAll(async () => {
  browser = await launch();
});
afterAll(() => browser.close());
afterEach(() => post.close());

/** Opens the post with the caret at the end of the tag box. */
async function open(scenario?: Scenario) {
  post = await openPost(browser, scenario);
  await post.focusBox();
}

const offered = () =>
  post.page.locator('.grouping-tags-toast-actions button').allTextContents();
const typed = async () => (await post.box()).slice(TAG_STRING.length);

describe('a tag with a bracket', () => {
  it('is offered for the group its name made, and takes its place', async () => {
    await open();
    await post.type('00_qan[');
    expect(await typed()).toBe('00_qan[ | ] ');
    await expect
      .poll(offered)
      .toEqual(['00_qan[t]', '00_qan[t]_full_saber', '00_qan[t]_(cosplay)']);
    expect(await post.toasts()).toEqual([
      'Did you mean a tag?' + (await offered()).join(''),
    ]);

    await post.page.getByRole('button', {name: '00_qan[t]_full_saber'}).click();
    expect(await typed()).toBe('00_qan[t]_full_saber |');
    await expect.poll(post.toasts).toEqual([]);
    // The box kept the focus, for the next tag.
    await post.type('x');
    expect(await typed()).toBe('00_qan[t]_full_saber x|');
  });

  it('comes of the group when it is typed to its end', async () => {
    await open();
    await post.type('00_qan[');
    await expect.poll(offered).toHaveLength(3);
    await post.type('t');
    expect(await typed()).toBe('00_qan[ t| ] ');
    expect(await offered()).toHaveLength(3);
    await post.type(']');
    expect(await typed()).toBe('00_qan[t]|');
    await expect.poll(post.toasts).toEqual([]);
    await post.type('_full_saber ');
    expect(await typed()).toBe('00_qan[t]_full_saber |');
    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(post.sent[0]).toBe(TAG_STRING + '00_qan[t]_full_saber ');
    expect(post.groups()).toBeNull();
  });

  it('is a group again after an undo, and stays one', async () => {
    await open();
    await post.type('00_qan[t]');
    await expect.poll(typed).toBe('00_qan[t]|');
    await post.press('Control+z');
    expect(await post.text()).toBe(TAG_STRING + '00_qan[ t ] ');
    await post.press('ArrowRight', 'ArrowLeft');
    expect(await post.text()).toBe(TAG_STRING + '00_qan[ t ] ');
  });

  it('is asked about once for a name', async () => {
    await open();
    await post.type('00_qan[');
    await expect.poll(offered).toHaveLength(3);
    await post.type('smile');
    // A group after all.
    await expect.poll(post.toasts).toEqual([]);
    await post.press('Control+a', 'Backspace');
    await post.type('00_qan[');
    expect(await post.box()).toBe('00_qan[ | ] ');
    await post.page.waitForTimeout(300);
    expect(await post.toasts()).toEqual([]);
    expect(post.requests.filter(path => path === '/tags.json')).toHaveLength(1);
  });

  it('is not made of a group whose text no tag begins with', async () => {
    await open();
    await post.type('Face[new_tag]');
    await post.page.waitForTimeout(300);
    expect(await typed()).toBe('Face[ new_tag ]| ');
    expect(await post.toasts()).toEqual([]);
  });

  it('stays a group when Danbooru does not name its tags', async () => {
    await open({noBracketTags: true});
    await post.type('00_qan[t]');
    await post.page.waitForTimeout(300);
    expect(await typed()).toBe('00_qan[ t ]| ');
    expect(await post.toasts()).toEqual([]);
  });

  it('is typed as it is after an underscore', async () => {
    await open();
    await post.type('haison_shoujo_[ni]_gaiden ');
    expect(await typed()).toBe('haison_shoujo_[ni]_gaiden |');
    expect(post.requests).not.toContain('/tags.json');
    await post.type('haison_shoujo[');
    expect(await typed()).toBe('haison_shoujo_[ni]_gaiden haison_shoujo[ | ] ');
    await post.page.waitForTimeout(300);
    expect(await post.toasts()).toEqual([]);
  });

  it('is typed as it is by a keyboard that names no keys', async () => {
    await open();
    await post.page.keyboard.insertText('haison_shoujo_');
    await post.page.keyboard.insertText('[');
    expect(await typed()).toBe('haison_shoujo_[|');
  });

  it('comes of the group for a keyboard that names no keys', async () => {
    await open();
    for (const key of ['00_qan', '[', 't', ']']) {
      await post.page.keyboard.insertText(key);
    }
    await expect.poll(typed).toBe('00_qan[t]|');
  });

  it('is typed as it is inside a group', async () => {
    await open();
    await post.type('G[00_qan[t] bow ');
    // Both are tags of the post, and came from their lines.
    expect(await post.box()).toMatch(/ G\[ 00_qan\[t\] bow \| \] $/);
    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(post.groups()).toEqual({G: ['00_qan[t]', 'bow']});
  });

  it('gives way to a group whose name ends with an underscore', async () => {
    await open({saved: {odd_: ['blush']}});
    await post.type('odd_[');
    await expect.poll(post.box).toMatch(/odd_\[ blush \| \]/);
  });
});
