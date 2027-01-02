/**
 * @fileoverview Scenarios of the sidebar: the circles, their menu and the
 * Groups view.
 */
import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import type {Browser} from 'playwright-core';

import {launch, openPost} from './harness';
import type {PostPage} from './harness';

let browser: Browser;
let post: PostPage;

beforeAll(async () => {
  browser = await launch();
});
afterAll(() => browser.close());
afterEach(() => post.close());

const menu = () => post.page.locator('.grouping-tags-menu');
const bar = () => post.page.locator('.grouping-tags-pick-bar');

/** The names of the tags in the sidebar, from top to bottom. */
const rows = () =>
  post.page
    .locator('#tag-list li[data-tag-name]')
    .evaluateAll(list => list.map(li => li.getAttribute('data-tag-name')));

describe('the menu of a circle', () => {
  it('opens under its circle, which it marks, and closes on a second click', async () => {
    post = await openPost(browser);
    const circle = post.circle('blush');
    await circle.click();
    const menuBox = (await menu().boundingBox())!;
    const circleBox = (await circle.boundingBox())!;
    expect(menuBox.y).toBeGreaterThanOrEqual(circleBox.y + circleBox.height);
    await expect
      .poll(() => circle.getAttribute('class'))
      .toContain('gt-active');

    await circle.click();
    await expect.poll(() => menu().count()).toBe(0);
    expect(await post.page.locator('.gt-active').count()).toBe(0);
  });

  it('opens for a keyboard, and leaves it at the circle', async () => {
    post = await openPost(browser, {saved: {Mei: ['blush']}});
    const circle = post.circle('blush');
    await expect
      .poll(() => circle.getAttribute('aria-label'))
      .toBe('Groups of blush: Mei');
    await circle.focus();
    await post.press('Enter');
    await expect.poll(() => menu().count()).toBe(1);
    expect(await circle.getAttribute('aria-expanded')).toBe('true');

    await post.press('Space');
    await post.type('Face');
    // The first makes the group, the second says it has all its tags.
    await post.press('Enter');
    await expect.poll(() => bar().count()).toBe(1);
    await post.press('Enter');
    await expect.poll(post.groups).toEqual({Mei: ['blush'], Face: ['blush']});
    await expect
      .poll(() =>
        post.page.evaluate(() =>
          document.activeElement?.getAttribute('aria-label'),
        ),
      )
      .toBe('Groups of blush: Mei, Face');
  });

  it('makes a group with Space, a name and Enter', async () => {
    post = await openPost(browser);
    await post.circle('blush').click();
    const key = menu().locator('.grouping-tags-menu-key').last();
    expect(await key.textContent()).toBe('Space');
    await post.press('Space');
    // The key that makes the group now.
    expect(await key.textContent()).toBe('Enter');
    await post.type('Mei');
    await post.press('Enter');
    await bar().getByText('Done').click();
    await expect.poll(post.groups).toEqual({Mei: ['blush']});
    await expect
      .poll(() => post.circle('blush').getAttribute('title'))
      .toBe('Group: Mei');
    await expect.poll(post.text).toContain('Mei[ blush ]');
  });

  it('refuses a name with a space', async () => {
    post = await openPost(browser);
    await post.circle('blush').click();
    await post.press('Space');
    await post.type('Mei 2');
    await post.press('Enter');
    await expect
      .poll(post.toasts)
      .toEqual([expect.stringContaining('A group name has')]);
    expect(await menu().count()).toBe(1);
    expect(await post.groups()).toBeNull();
  });

  it('shows the names of the groups, and takes 1 to 9 for them', async () => {
    post = await openPost(browser, {
      saved: {Acc: ['bow'], Hair: ['long_hair']},
    });
    await post.circle('blush').click();
    expect(
      await menu().locator('.grouping-tags-menu-name').allTextContents(),
    ).toEqual(['Acc', 'Hair', 'New Group']);

    await post.press('1', '2', 'Enter');
    await expect.poll(post.groups).toEqual({
      Acc: ['blush', 'bow'],
      Hair: ['blush', 'long_hair'],
    });

    await post.circle('blush').click();
    await post.press('1', 'Enter');
    await expect.poll(post.groups).toEqual({
      Acc: ['bow'],
      Hair: ['blush', 'long_hair'],
    });
  });

  it('saves nothing after Esc', async () => {
    post = await openPost(browser, {saved: {Acc: ['bow']}});
    await post.circle('blush').click();
    await post.press('1', 'Escape');
    await expect.poll(() => menu().count()).toBe(0);
    expect(await post.groups()).toEqual({Acc: ['bow']});
  });

  it('saves when another circle is clicked, and opens that one', async () => {
    post = await openPost(browser, {saved: {Acc: ['bow']}});
    await post.circle('blush').click();
    await post.press('1');
    await post.circle('smile').click();
    await expect.poll(post.groups).toEqual({Acc: ['blush', 'bow']});
    await expect
      .poll(() => post.circle('smile').getAttribute('class'))
      .toContain('gt-active');
    await expect.poll(() => menu().count()).toBe(1);
  });

  it('brings along what the tag implies, and takes it out again', async () => {
    post = await openPost(browser);
    await post.newGroup('frilled_corset', 'Outfit');
    await expect.poll(post.groups).toEqual({
      Outfit: ['corset', 'frilled_corset', 'frills'],
    });

    await post.circle('frilled_corset').click();
    await post.press('1', 'Enter');
    await expect.poll(post.groups).toBeNull();
  });

  it('leaves an implied tag that another tag of the group implies', async () => {
    post = await openPost(browser, {
      saved: {Outer: ['black_jacket', 'jacket', 'open_jacket']},
    });
    await post.circle('black_jacket').click();
    await post.press('1', 'Enter');
    await expect.poll(post.groups).toEqual({Outer: ['jacket', 'open_jacket']});
  });

  it('has a Done button on a phone, which makes the group typed', async () => {
    post = await openPost(browser, {isPhone: true});
    await post.circle('blush').tap();
    await menu().locator('> .grouping-tags-menu-row').tap();
    await menu().locator('.grouping-tags-menu-input').fill('Face');
    await menu().locator('.grouping-tags-menu-close').tap();
    await post.circle('smile').tap();
    const done = bar().getByText('Done');
    // For a finger.
    expect((await done.boundingBox())!.height).toBeGreaterThanOrEqual(36);
    await done.tap();
    await expect.poll(post.groups).toEqual({Face: ['blush', 'smile']});
  });

  it('asks which tags a new group gets, and saves them at once', async () => {
    post = await openPost(browser, {saved: {Mei: ['smile']}});
    const shared = post.server.requests.length;
    await post.circle('blush').click();
    await post.press('Space');
    await post.type('Face');
    await post.press('Enter');
    await expect.poll(() => bar().innerText()).toContain('1 tag');
    await menu().waitFor({state: 'detached'});
    expect(await post.circle('blush').getAttribute('aria-pressed')).toBe(
      'true',
    );

    // A circle is a switch now, and opens no menu.
    const smile = post.circle('smile');
    expect(await smile.getAttribute('aria-pressed')).toBe('false');
    await smile.click();
    await post.circle('bow').click();
    await post.circle('bow').click();
    expect(await menu().count()).toBe(0);
    expect(await smile.getAttribute('aria-pressed')).toBe('true');
    expect(await smile.getAttribute('aria-label')).toBe(
      'smile: in the group Face',
    );
    expect(await bar().innerText()).toContain('2 tags');
    // Nothing is saved while tags are picked.
    expect(post.groups()).toEqual({Mei: ['smile']});

    await bar().getByText('Done').click();
    await expect
      .poll(post.groups)
      .toEqual({Mei: ['smile'], Face: ['blush', 'smile']});
    await expect.poll(() => bar().count()).toBe(0);
    expect(post.server.requests.length - shared).toBe(1);
    // The circles are what they were.
    await expect
      .poll(() => smile.getAttribute('title'))
      .toBe('Groups: Mei, Face');
    await smile.click();
    await expect.poll(() => menu().count()).toBe(1);
  });

  it('makes no group when the picking is left', async () => {
    post = await openPost(browser);
    for (const leave of [
      () => bar().getByText('Cancel').click(),
      () => post.press('Escape'),
    ]) {
      await post.circle('blush').click();
      await post.press('Space');
      await post.type('Face');
      await post.press('Enter');
      await post.circle('smile').click();
      await leave();
      await expect.poll(() => bar().count()).toBe(0);
      expect(
        await post.circle('smile').getAttribute('aria-pressed'),
      ).toBeNull();
    }
    expect(post.groups()).toBeNull();

    // Nor one without a tag.
    await post.circle('blush').click();
    await post.press('Space');
    await post.type('Face');
    await post.press('Enter');
    await post.circle('blush').click();
    expect(await bar().innerText()).toContain('no tags');
    expect(await bar().getByText('Done').isDisabled()).toBe(true);
  });

  it('shows what a picked tag brings, which cannot go alone', async () => {
    post = await openPost(browser);
    await post.circle('blush').click();
    await post.press('Space');
    await post.type('Outfit');
    await post.press('Enter');
    await post.circle('frilled_corset').click();
    await expect
      .poll(() => post.circle('frills').getAttribute('aria-pressed'))
      .toBe('true');
    expect(await bar().innerText()).toContain('4 tags');

    await post.circle('frills').click();
    await expect
      .poll(post.toasts)
      .toEqual([expect.stringContaining('frills comes with frilled_corset')]);
    expect(await post.circle('frills').getAttribute('aria-pressed')).toBe(
      'true',
    );

    await post.circle('frilled_corset').click();
    expect(await post.circle('frills').getAttribute('aria-pressed')).toBe(
      'false',
    );
    await bar().getByText('Done').click();
    await expect.poll(post.groups).toEqual({Outfit: ['blush']});
  });

  it('picks the tags of a group from its heading', async () => {
    post = await openPost(browser, {
      saved: {Hair: ['bow', 'long_hair'], Outfit: ['corset']},
    });
    const pick = post.page.locator('.grouping-tags-heading-pick:visible');
    // The view by tag has no place for a group.
    expect(await pick.count()).toBe(0);
    await post.page
      .locator('.grouping-tags-view-switch select')
      .selectOption('groups');
    expect(await pick.count()).toBe(2);
    expect(await pick.first().getAttribute('aria-label')).toBe(
      'Pick the tags of Hair',
    );
    // Not text of the heading.
    expect(
      await post.page.locator('#tag-list h3.gt-group').allTextContents(),
    ).toEqual(['Hair', 'Outfit']);

    await pick.first().click();
    await expect.poll(() => bar().innerText()).toContain('2 tags');
    // One group at a time.
    expect(await pick.count()).toBe(0);
    expect(await post.circle('bow').getAttribute('aria-pressed')).toBe('true');
    expect(await post.circle('corset').getAttribute('aria-pressed')).toBe(
      'false',
    );
    await post.circle('bow').click();
    await post.circle('blush').click();
    await bar().getByText('Done').click();
    await expect
      .poll(post.groups)
      .toEqual({Hair: ['blush', 'long_hair'], Outfit: ['corset']});
    await expect.poll(() => pick.count()).toBe(2);

    // All taken out: the group is gone.
    await pick.first().click();
    await post.circle('blush').first().click();
    await post.circle('long_hair').first().click();
    expect(await bar().innerText()).toContain('no tags');
    await bar().getByText('Done').click();
    await expect.poll(post.groups).toEqual({Outfit: ['corset']});
  });

  it('opens in sight on a phone with a page wider than it', async () => {
    post = await openPost(browser, {isPhone: true});
    await post.page.evaluate(() => {
      document.body.style.minWidth = `${innerWidth * 1.15}px`;
      document.body.style.paddingBlock = '100vh';
    });
    const circle = post.circle('blush');
    // Above the end of what is in sight, with no room for the menu.
    await circle.evaluate(el => {
      const {bottom} = el.getBoundingClientRect();
      scrollBy(0, bottom - visualViewport!.height + 5);
    });
    const [layout, sight] = await post.page.evaluate(() => [
      innerHeight,
      visualViewport!.height,
    ]);
    expect(layout).toBeGreaterThan(sight);
    await circle.tap();
    // It grows into its place.
    await post.page.locator('.grouping-tags-menu.gt-open').waitFor();
    await expect
      .poll(async () => (await menu().boundingBox())!.height)
      .toBe(await menu().evaluate(el => (el as HTMLElement).offsetHeight));
    const box = (await menu().boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(sight);
  });
});

describe('the Groups view', () => {
  it('has a group made since the page was drawn', async () => {
    post = await openPost(browser);
    await post.newGroup('blush', 'Face');
    await post.page
      .locator('.grouping-tags-view-switch select')
      .selectOption('groups');
    expect(
      await post.page.locator('#tag-list h3:visible').allTextContents(),
    ).toEqual(['Artist', 'Copyright', 'Face', 'Ungrouped', 'Meta']);

    await post.newGroup('smile', 'Mood');
    await expect
      .poll(() => post.page.locator('#tag-list h3:visible').allTextContents())
      .toEqual(['Artist', 'Copyright', 'Face', 'Mood', 'Ungrouped', 'Meta']);
  });

  it('is the view of the next post too, once chosen', async () => {
    post = await openPost(browser, {saved: {Hair: ['bow']}});
    const view = post.page.locator('.grouping-tags-view-switch select');
    expect(await view.inputValue()).toBe('default');
    await view.selectOption('groups');
    await post.reload();
    await expect.poll(() => view.inputValue()).toBe('groups');
    await expect
      .poll(() => post.page.locator('#tag-list h3:visible').allTextContents())
      .toContain('Hair');

    await view.selectOption('default');
    await post.reload();
    await post.page.waitForTimeout(200);
    expect(await view.inputValue()).toBe('default');
  });

  it('shows the tags by group, and Default puts them back', async () => {
    post = await openPost(browser, {
      saved: {Hair: ['bow', 'long_hair'], Outfit: ['bow', 'corset']},
    });
    const before = await rows();
    const view = post.page.locator('.grouping-tags-view-switch select');

    await view.selectOption('groups');
    const headings = post.page.locator('#tag-list h3:visible');
    expect(await headings.allTextContents()).toEqual([
      'Artist',
      'Copyright',
      'Hair',
      'Outfit',
      'Ungrouped',
      'Meta',
    ]);
    // The color of a group is in the line under its name, which is read.
    expect(
      await headings
        .nth(2)
        .evaluate(el => [
          (el as HTMLElement).style.color,
          getComputedStyle(el).color === getComputedStyle(document.body).color,
          getComputedStyle(el).borderBottomColor !==
            getComputedStyle(el.parentElement!.lastElementChild!).color,
        ]),
    ).toEqual(['', true, true]);

    await view.selectOption('default');
    expect(await rows()).toEqual(before);
  });
});
