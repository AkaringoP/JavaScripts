/**
 * @fileoverview Scenarios of the sidebar: the circles, their menu and the
 * Groups view.
 */
import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import type {Browser, Locator} from 'playwright-core';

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
const picker = () => post.page.locator('.grouping-tags-pick');
/** The box of a tag in the window that asks for a group's tags. */
const box = (tag: string) => picker().locator(`input[value="${tag}"]`);
/** The line of a tag there. */
const row = (tag: string) =>
  picker().locator(`label:has(input[value="${tag}"])`);
/** How many tags that window says are picked. */
const count = () => picker().locator('.grouping-tags-pick-count').textContent();

/** The names of the tags in the sidebar, from top to bottom. */
const rows = () =>
  post.page
    .locator('#tag-list li[data-tag-name]')
    .evaluateAll(list => list.map(li => li.getAttribute('data-tag-name')));

/** Scrolls a tag's circle to the middle of a screen: no side has the room. */
async function toMiddle(tag: string) {
  const circle = post.circle(tag);
  await post.page.evaluate(() => {
    document.body.style.paddingBlock = '100vh';
  });
  await circle.evaluate(el => {
    scrollBy(0, el.getBoundingClientRect().top - innerHeight / 2);
  });
  return circle;
}

/** A phone's keyboard: less is in sight, and the page does not change. */
function raiseKeyboard() {
  return post.page.evaluate(() => {
    const height = visualViewport!.height;
    let isUp = true;
    Object.defineProperty(visualViewport!, 'height', {
      get: () => (isUp ? height * 0.55 : height),
    });
    Object.assign(window, {
      lowerKeyboard: () => {
        isUp = false;
        visualViewport!.dispatchEvent(new Event('resize'));
      },
    });
  });
}

function lowerKeyboard() {
  return post.page.evaluate(() =>
    (window as unknown as {lowerKeyboard(): void}).lowerKeyboard(),
  );
}

/** The small list is whole in sight, and beside the circle, not on it. */
async function expectBeside(circle: Locator) {
  const at = (await picker().boundingBox())!;
  const from = (await circle.boundingBox())!;
  const {height} = post.page.viewportSize()!;
  expect(at.y).toBeGreaterThanOrEqual(0);
  expect(at.y + at.height).toBeLessThanOrEqual(height);
  const space =
    at.y > from.y ? at.y - from.y - from.height : from.y - at.y - at.height;
  expect(space).toBeGreaterThanOrEqual(0);
  expect(space).toBeLessThan(10);
  // The buttons are in it, whatever its height.
  const done = (await picker()
    .getByRole('button', {name: 'Done'})
    .boundingBox())!;
  expect(done.y + done.height).toBeLessThanOrEqual(at.y + at.height);
}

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
    await picker().waitFor();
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
    await picker().getByRole('button', {name: 'Done'}).click();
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
    await row('smile').tap();
    const done = picker().getByRole('button', {name: 'Done'});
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
    await picker().waitFor();
    expect(await picker().getAttribute('aria-label')).toBe('Tags of Face');
    // A small window by the circle, whole in sight, its tags in one column.
    const [at, from, lefts] = await Promise.all([
      picker().boundingBox(),
      post.circle('blush').boundingBox(),
      picker()
        .locator('input')
        .evaluateAll(all => [
          ...new Set(all.map(el => el.getBoundingClientRect().left)),
        ]),
    ]);
    const screen = post.page.viewportSize()!;
    expect(at!.width).toBeLessThan(300);
    expect(Math.abs(at!.x - from!.x)).toBeLessThan(10);
    expect(at!.y).toBeGreaterThanOrEqual(0);
    expect(at!.y + at!.height).toBeLessThanOrEqual(screen.height);
    expect(lefts).toHaveLength(1);
    expect(await count()).toBe('1 tag');
    // The characters and the general tags of the post, as the circles.
    expect(
      await picker()
        .locator('.grouping-tags-pick-heading, .grouping-tags-pick-tag')
        .allTextContents(),
    ).toEqual([
      'Character',
      '00 qan[t]',
      'fuyuko (some series)',
      'mei (some series)',
      'General',
      ...(await post.page
        .locator('#tag-list li.tag-type-0')
        .evaluateAll(rows =>
          rows.map(row =>
            (row as HTMLElement).dataset.tagName!.replaceAll('_', ' '),
          ),
        )),
    ]);
    expect(await box('blush').isChecked()).toBe(true);
    expect(await box('smile').isChecked()).toBe(false);

    await box('smile').check();
    await box('bow').check();
    await box('bow').uncheck();
    expect(await count()).toBe('2 tags');
    // Nothing is saved before the answer.
    expect(post.groups()).toEqual({Mei: ['smile']});

    await picker().getByRole('button', {name: 'Done'}).click();
    await expect
      .poll(post.groups)
      .toEqual({Mei: ['smile'], Face: ['blush', 'smile']});
    expect(await picker().count()).toBe(0);
    expect(post.server.requests.length - shared).toBe(1);
    await expect
      .poll(() => post.circle('smile').getAttribute('title'))
      .toBe('Groups: Mei, Face');
  });

  it('opens beside its circle once the keyboard of a phone is down', async () => {
    post = await openPost(browser, {isPhone: true});
    const circle = await toMiddle('blush');
    await circle.tap();
    await menu().locator('> .grouping-tags-menu-row').tap();
    await menu().locator('.grouping-tags-menu-input').fill('Face');
    await raiseKeyboard();
    await post.press('Enter');
    await picker().waitFor();
    await lowerKeyboard();
    await expectBeside(circle);
  });

  it('stays beside its circle when the menu changed another group too', async () => {
    post = await openPost(browser, {isPhone: true, saved: {Hair: ['bow']}});
    const circle = await toMiddle('blush');
    const drawnFirst = await circle.elementHandle();
    await circle.tap();
    await menu()
      .locator('.grouping-tags-menu-row', {hasText: 'Hair'})
      .first()
      .tap();
    await menu().locator('> .grouping-tags-menu-row').tap();
    await menu().locator('.grouping-tags-menu-input').fill('Face');
    await raiseKeyboard();
    await post.press('Enter');
    await picker().waitFor();
    // The save of the menu draws the circles anew.
    await post.page.waitForFunction(el => !el!.isConnected, drawnFirst);
    await lowerKeyboard();
    await expectBeside(post.circle('blush'));
  });

  it('is not answered by the Enter of the name while that is held', async () => {
    post = await openPost(browser);
    await post.circle('blush').click();
    await menu().locator('> .grouping-tags-menu-row').click();
    await menu().locator('.grouping-tags-menu-input').fill('Face');
    await post.page.keyboard.down('Enter');
    await picker().waitFor();
    // A key that is down again without having been up repeats.
    await post.page.keyboard.down('Enter');
    await post.page.keyboard.down('Enter');
    await post.page.keyboard.up('Enter');
    expect(await picker().count()).toBe(1);
    expect(post.groups()).toBeNull();
    await post.press('Enter');
    await expect.poll(() => post.groups()).toEqual({Face: ['blush']});
  });

  it('puts the tag into the group that has the name in other letters', async () => {
    post = await openPost(browser, {saved: {Mei: ['bow']}});
    await expect.poll(() => post.circle('bow').count()).toBe(1);
    await post.circle('blush').click();
    await menu().locator('> .grouping-tags-menu-row').click();
    await menu().locator('.grouping-tags-menu-input').fill('mei');
    await post.press('Enter');
    await expect.poll(() => post.groups()).toEqual({Mei: ['blush', 'bow']});
    expect(await picker().count()).toBe(0);
  });

  it('makes no group when the window is left', async () => {
    post = await openPost(browser);
    for (const leave of [
      () => picker().getByRole('button', {name: 'Cancel'}).click(),
      () => post.press('Escape'),
    ]) {
      await post.circle('blush').click();
      await post.press('Space');
      await post.type('Face');
      await post.press('Enter');
      await box('smile').check();
      await leave();
      await picker().waitFor({state: 'detached'});
    }
    expect(post.groups()).toBeNull();

    // Nor one without a tag.
    await post.circle('blush').click();
    await post.press('Space');
    await post.type('Face');
    await post.press('Enter');
    await box('blush').uncheck();
    expect(await count()).toBe('No tags');
    expect(
      await picker().getByRole('button', {name: 'Done'}).isDisabled(),
    ).toBe(true);
    await post.press('Enter');
    expect(await picker().count()).toBe(1);
  });

  it('is answered by a click outside of it, as the menu', async () => {
    post = await openPost(browser);
    await post.circle('blush').click();
    await post.press('Space');
    await post.type('Face');
    await post.press('Enter');
    await box('smile').check();
    // On another circle: its menu opens with the same click.
    await post.circle('2girls').click();
    await expect.poll(post.groups).toEqual({Face: ['blush', 'smile']});
    expect(await picker().count()).toBe(0);
    await expect.poll(() => menu().count()).toBe(1);
  });

  it('shows what a picked tag brings, which cannot go alone', async () => {
    post = await openPost(browser);
    await post.circle('blush').click();
    await post.press('Space');
    await post.type('Outfit');
    await post.press('Enter');
    await box('frills').check();
    await box('frilled_corset').check();
    expect(await count()).toBe('4 tags');
    expect(await box('corset').isChecked()).toBe(true);
    expect(await box('corset').isDisabled()).toBe(true);
    expect(await box('frills').isDisabled()).toBe(true);
    expect(await row('corset').locator('small').textContent()).toBe(
      'with frilled corset',
    );

    // They go with the tag that brought them.
    await box('frilled_corset').uncheck();
    expect(await box('corset').isChecked()).toBe(false);
    expect(await box('frills').isChecked()).toBe(false);
    expect(await box('frills').isDisabled()).toBe(false);
    await box('frilled_corset').check();
    await picker().getByRole('button', {name: 'Done'}).click();
    await expect.poll(post.groups).toEqual({
      Outfit: ['blush', 'corset', 'frilled_corset', 'frills'],
    });
  });

  it('asks for the tags of a group from its heading', async () => {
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

    await pick.first().focus();
    await post.press('Enter');
    await picker().waitFor();
    expect(await picker().getAttribute('aria-label')).toBe('Tags of Hair');
    // Under the button, and from there back over the sidebar: the button is
    // at the heading's end.
    const [at, from] = await Promise.all([
      picker().boundingBox(),
      pick.first().boundingBox(),
    ]);
    expect(at!.x).toBeGreaterThanOrEqual(0);
    expect(at!.x).toBeLessThan(from!.x);
    expect(at!.y).toBeGreaterThanOrEqual(from!.y + from!.height);
    expect(await count()).toBe('2 tags');
    expect(await box('bow').isChecked()).toBe(true);
    expect(await box('corset').isChecked()).toBe(false);
    await box('bow').uncheck();
    await box('blush').check();
    await post.press('Enter');
    await expect
      .poll(post.groups)
      .toEqual({Hair: ['blush', 'long_hair'], Outfit: ['corset']});
    // The keyboard is back at the heading.
    await expect
      .poll(() =>
        post.page.evaluate(() =>
          document.activeElement?.getAttribute('aria-label'),
        ),
      )
      .toBe('Pick the tags of Hair');

    // All taken out: the group is gone.
    await pick.first().click();
    await box('blush').uncheck();
    await box('long_hair').uncheck();
    expect(await count()).toBe('No tags');
    await picker().getByRole('button', {name: 'Done'}).click();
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
    await expect
      .poll(() => post.page.locator('#tag-list h3:visible').allTextContents())
      .toEqual(['Artist', 'Copyright', 'Face', 'Ungrouped', 'Meta']);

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

  it('has a gap between the characters and the general tags', async () => {
    const mei = 'mei_(some_series)';
    post = await openPost(browser, {
      saved: {Hair: ['bow'], Mei: ['blush', mei, 'smile']},
    });
    const before = await rows();
    /** The tags with a gap over them. */
    const apart = () =>
      post.page
        .locator('#tag-list li[data-tag-name]:visible')
        .evaluateAll(all =>
          all
            .filter(el => getComputedStyle(el).marginTop === '8px')
            .map(el => (el as HTMLElement).dataset.tagName),
        );
    expect(await apart()).toEqual([]);

    const view = post.page.locator('.grouping-tags-view-switch select');
    await view.selectOption('groups');
    // In the group with a character, and in what is in no group.
    expect(await apart()).toEqual(['blush', '2girls']);
    expect(
      await post.page
        .locator('#grouping-tags-custom-list ul')
        .nth(1)
        .locator('li')
        .evaluateAll(all => all.map(el => (el as HTMLElement).dataset.tagName)),
    ).toEqual([mei, 'blush', 'smile']);

    await view.selectOption('default');
    expect(await apart()).toEqual([]);
    expect(await rows()).toEqual(before);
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
