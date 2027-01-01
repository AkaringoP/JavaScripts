/**
 * @fileoverview Scenarios of the tag box: typing groups, and what a submit
 * sends and saves.
 */
import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import type {Browser} from 'playwright-core';

import {LINES, TAG_COUNT, TAG_STRING, launch, openPost} from './harness';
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

/** The line of the general tags, as the tag box has it now. */
async function generalLine(): Promise<string> {
  return (await post.text()).split('\n')[3].trim();
}

const without = (line: string, ...tags: string[]) =>
  line
    .split(' ')
    .filter(tag => !tags.includes(tag))
    .join(' ');

describe('typing a group', () => {
  it('completes the brackets and leaves them with Tab', async () => {
    await open();
    await post.type('Mei[');
    expect(await post.box()).toBe(TAG_STRING + 'Mei[ | ] ');
    await post.type('new_tag ');
    await post.press('Tab');
    await post.type('x');
    await expect.poll(post.box).toMatch(/Mei\[ new_tag +\] x\|$/);
  });

  it('goes to the group that has the name already', async () => {
    await open({saved: {Mei: ['blush']}});
    await expect.poll(post.text).toContain('Mei[ blush ]');
    await post.focusBox();
    await post.type('Mei[');
    await expect.poll(post.box).toMatch(/Mei\[ blush +\| \]/);
    expect((await post.text()).match(/Mei\[/g)).toHaveLength(1);
  });

  it('completes the brackets for a keyboard that names no keys', async () => {
    await open();
    for (const letter of 'Mei[') await post.page.keyboard.insertText(letter);
    await expect.poll(post.box).toBe(TAG_STRING + 'Mei[ | ] ');
  });

  it('leaves the keys alone in another field', async () => {
    await open();
    await post.page.locator('#post_source').focus();
    await post.type('a[b]');
    expect(await post.page.locator('#post_source').inputValue()).toBe('a[b]');
  });

  it("keeps Danbooru's counter at the number of tags", async () => {
    await open();
    const counter = post.page.locator('.tag-count');
    await post.type('Mei[blush ');
    await expect
      .poll(() => counter.textContent())
      .toBe(`${TAG_COUNT} / 20 tags`);
  });
});

describe('a tag typed into a group', () => {
  it('is taken from the tags outside, and undo brings it back', async () => {
    await open();
    await post.type('Mei[blush ');
    await expect.poll(generalLine).toBe(without(LINES.general, 'blush'));
    expect(await post.box()).toMatch(/Mei\[ blush \| \] $/);

    await post.press('Control+z');
    await expect.poll(generalLine).toBe(LINES.general);
    // The copy typed into the group stays, and is not a reason to take the
    // tag again when the caret moves.
    await post.press('ArrowLeft');
    await post.page.waitForTimeout(200);
    expect(await generalLine()).toBe(LINES.general);
  });

  it('stays outside while it is half typed', async () => {
    await open();
    await post.type('Mei[blus');
    await post.type('h_stickers ');
    await expect.poll(post.box).toMatch(/Mei\[ blush_stickers \| \]/);
    expect(await generalLine()).toBe(LINES.general);
  });

  it('moves when the autocomplete writes it', async () => {
    await open();
    await post.type('Mei[blu');
    // Danbooru's autocomplete sets the text and sends only a jQuery event.
    await post.page
      .locator('#post_tag_string')
      .evaluate((box: HTMLTextAreaElement) => {
        const end = box.selectionStart;
        box.value = box.value.slice(0, end) + 'sh ' + box.value.slice(end);
        box.setSelectionRange(end + 3, end + 3);
      });
    await expect.poll(generalLine).toBe(without(LINES.general, 'blush'));
  });

  it('brings along what it implies, step by step', async () => {
    await open();
    await post.type('Mei[katana ');
    await expect.poll(post.box).toMatch(/Mei\[ katana sword weapon \| \]/);
    expect(await generalLine()).toBe(
      without(LINES.general, 'katana', 'sword', 'weapon'),
    );
  });

  it('puts an implied tag into each group that has a tag implying it', async () => {
    await open();
    await post.type('Mei[black_jacket ');
    await post.press('Tab');
    await post.type('Fuyuko[open_jacket ');
    await expect
      .poll(post.text)
      .toMatch(/Mei\[ black_jacket jacket +\] Fuyuko\[ open_jacket jacket +\]/);
  });

  it('brings no tag the post does not have', async () => {
    await open({implications: {blush: ['not_on_the_post']}});
    await post.type('Mei[blush ');
    await expect.poll(generalLine).toBe(without(LINES.general, 'blush'));
    expect(await post.text()).not.toContain('not_on_the_post');
  });

  it('moves alone when Danbooru does not say what it implies', async () => {
    await open({implications: 'no answer'});
    await post.type('Mei[katana ');
    await expect.poll(generalLine).toBe(without(LINES.general, 'katana'));
    expect(await post.box()).toMatch(/Mei\[ katana \| \]/);
  });
});

describe('a submit', () => {
  it("sends the tags on Danbooru's lines and saves the groups", async () => {
    await open();
    await post.type('Mei[blush new_tag ');
    await post.submit();
    await expect
      .poll(() => post.sent)
      .toEqual([
        [
          LINES.artist,
          LINES.copyright,
          LINES.character,
          without(LINES.general, 'blush'),
          LINES.meta,
          'blush new_tag ',
        ].join(' \n'),
      ]);
    expect(await post.groups()).toEqual({Mei: ['blush', 'new_tag']});
    expect(post.requests.filter(path => path.startsWith('/posts'))).toEqual([]);
  });

  it('puts the saved groups back into the box of the next visit', async () => {
    await open({saved: {Mei: ['smile', 'blush'], Gone: ['not_on_the_post']}});
    await expect
      .poll(post.text)
      .toBe(
        [
          LINES.artist,
          LINES.copyright,
          LINES.character,
          without(LINES.general, 'blush', 'smile'),
          LINES.meta,
        ].join(' \n') + '\n\nMei[ smile blush ] ',
      );
  });

  it('keeps a tag with brackets a tag', async () => {
    await open({saved: {Mei: ['blush']}});
    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(post.sent[0]).toContain('00_qan[t] ');
  });

  it('waits when a group is not closed', async () => {
    await open();
    await post.setText(TAG_STRING + 'Mei[ blush');
    await post.submit();
    await expect
      .poll(post.toasts)
      .toEqual([expect.stringContaining('"Mei[" is not a group')]);
    expect(post.sent).toEqual([]);
  });

  it('waits when a group holds an artist', async () => {
    await open();
    await post.type('Mei[some_artist ');
    await post.submit();
    await expect
      .poll(post.toasts)
      .toEqual([expect.stringContaining('cannot be in a group: some_artist')]);
    expect(post.sent).toEqual([]);
  });

  it('shows the groups again when the script is switched back on', async () => {
    await open({saved: {Mei: ['blush']}});
    await expect.poll(post.text).toContain('Mei[ blush ]');
    const slider = post.page.locator('.grouping-tags-slider');
    await slider.click();
    await expect.poll(post.text).not.toContain('Mei[');
    await slider.click();
    await expect.poll(post.text).toContain('Mei[ blush ]');
  });

  it('sends the text as it is with the script switched off', async () => {
    await open({saved: {Mei: ['blush']}});
    await expect.poll(post.text).toContain('Mei[ blush ]');
    await post.page.locator('.grouping-tags-slider').click();
    await expect.poll(post.text).not.toContain('[ ');
    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(await post.groups()).toEqual({Mei: ['blush']});
  });
});
