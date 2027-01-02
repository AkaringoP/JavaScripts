/**
 * @fileoverview Scenarios of the switch that turns the script on and off: the
 * page follows it at once, without being loaded again.
 */
import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import type {Browser} from 'playwright-core';

import {TAG_STRING, launch, openPost} from './harness';
import type {PostPage, Scenario} from './harness';

const SAVED = {Mei: ['blush'], Hair: ['blush', 'bow']};

let browser: Browser;
let post: PostPage;
beforeAll(async () => {
  browser = await launch();
});
afterEach(() => post.close());
afterAll(() => browser.close());

async function open(scenario: Scenario): Promise<void> {
  post = await openPost(browser, {saved: SAVED, ...scenario});
}

const flip = () => post.page.locator('.grouping-tags-switch input').click();
const count = (selector: string) => post.page.locator(selector).count();
/** The sidebar's HTML. A changed class list loses the spaces at its end. */
const sidebar = () =>
  post.page
    .locator('#tag-list')
    .evaluate(el => el.innerHTML.replace(/ +"/g, '"'));

describe('the switch', () => {
  it('shows everything on a page that was opened with it off', async () => {
    await open({isOff: true});
    const before = await sidebar();
    expect(await count('.gh-container, .grouping-tags-view-switch')).toBe(0);

    await flip();
    await expect.poll(post.text).toContain('Mei[ blush ]');
    await expect.poll(() => count('.grouping-tags-indicator.gt-multi')).toBe(1);
    expect(await count('.grouping-tags-indicator.gt-single')).toBe(1);
    expect(await count('.grouping-tags-view-switch')).toBe(1);
    expect(await count('#post-history-tag-groups:visible')).toBe(1);
    // The colors of the box do not wait, as they do for a user who types.
    await expect
      .poll(() => post.page.locator('.gh-visible span').allTextContents(), {
        timeout: 1000,
      })
      .toEqual(['Mei[', ']', 'Hair[', ']']);

    await flip();
    await expect.poll(post.text).toBe(TAG_STRING);
    expect(await sidebar()).toBe(before);
    expect(await count('#post-history-tag-groups:visible')).toBe(0);
    await expect.poll(() => count('.gh-backdrop span')).toBe(0);

    await flip();
    await expect.poll(() => count('.grouping-tags-indicator.gt-multi')).toBe(1);
    await post.circle('smile').click();
    await post.press('1', 'Enter');
    await expect.poll(() => post.groups()?.['Hair']).toContain('smile');
  });

  it('takes the view by group away, and brings it back', async () => {
    await open({});
    await post.page
      .locator('.grouping-tags-view-switch select')
      .selectOption('groups');
    expect(await count('#grouping-tags-custom-list h3')).toBe(3);
    await flip();
    expect(await count('#grouping-tags-custom-list')).toBe(0);
    expect(await count('.grouping-tags-hidden')).toBe(0);
    await flip();
    await expect.poll(() => count('#grouping-tags-custom-list h3')).toBe(3);
  });

  it("colors the groups in Danbooru's own colored box", async () => {
    await open({isOff: true});
    // What Danbooru does: an overlay drawn anew after each change.
    await post.page.evaluate(() => {
      const box =
        document.querySelector<HTMLTextAreaElement>('#post_tag_string')!;
      const frame = document.createElement('div');
      frame.className = 'colored-tag-input';
      const overlay = document.createElement('div');
      overlay.className = 'colored-tag-input-overlay';
      box.replaceWith(frame);
      frame.append(overlay, box);
      const draw = () => overlay.replaceChildren(box.value);
      box.addEventListener('input', draw);
      draw();
    });
    const colored = () =>
      post.page.locator('.colored-tag-input-overlay span').allTextContents();
    await flip();
    await expect.poll(colored).toEqual(['Mei[', ']', 'Hair[', ']']);
    await flip();
    await expect.poll(colored).toEqual([]);
    await flip();
    await expect.poll(colored).toHaveLength(4);
  });
});
