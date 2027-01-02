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
  // The last one: a group that is typed follows on it.
  return (await post.text())
    .split('\n')[4]
    .split(/ [A-Z]\w*\[/)[0]
    .trim();
}

const without = (line: string, ...tags: string[]) =>
  line
    .split(' ')
    .filter(tag => !tags.includes(tag))
    .join(' ');

describe('what a group keeps', () => {
  it('leaves out tags taken away, metatags and other categories', async () => {
    await open();
    await post.type('Mei[-blush rating:e char:mei_(some_series) art:x bow ');
    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    // Danbooru gets every word.
    const sent = post.sent[0].split(/\s+/);
    for (const word of ['-blush', 'rating:e', 'char:mei_(some_series)']) {
      expect(sent).toContain(word);
    }
    expect(sent).toContain('art:x');
    expect(post.groups()).toEqual({Mei: ['mei_(some_series)', 'bow']});
  });
});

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

  it('takes a closing bracket typed by hand for the one that is there', async () => {
    await open();
    await post.type('Mei[new_tag] next');
    expect(await post.box()).toBe(TAG_STRING + 'Mei[ new_tag ] next| ');
    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(post.sent[0].split(/\s+/)).not.toContain(']');
    expect(post.groups()).toEqual({Mei: ['new_tag']});
  });

  it('takes it so from a keyboard that names no keys', async () => {
    await open();
    for (const key of ['Mei', '[', 'new_tag', ' ', ']', ' ', 'x']) {
      await post.page.keyboard.insertText(key);
    }
    await expect.poll(post.box).toBe(TAG_STRING + 'Mei[ new_tag  ] x| ');
  });

  it('loses its brackets to Backspace while it is empty', async () => {
    await open();
    await post.type('Mei[');
    await post.press('Backspace');
    expect(await post.box()).toBe(TAG_STRING + 'Mei|');
    // A group with tags is deleted letter by letter, as any text.
    await post.setText('a Mei[ x ] b');
    await post.press('ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft');
    await post.press('Backspace');
    expect(await post.box()).toBe('a Mei[ | ] b');
    await post.press('Backspace');
    expect(await post.box()).toBe('a Mei| b');
  });

  it('goes to the group that has the name already', async () => {
    await open({saved: {Mei: ['blush']}});
    await expect.poll(post.text).toContain('Mei[ blush ]');
    await post.focusBox();
    await post.type('Mei[');
    await expect.poll(post.box).toMatch(/Mei\[ blush +\| \]/);
    expect((await post.text()).match(/Mei\[/g)).toHaveLength(1);
  });

  it('takes a name in other letters for the same group', async () => {
    await open({saved: {Mei: ['blush']}});
    await expect.poll(post.text).toContain('Mei[ blush ]');
    await post.focusBox();
    await post.type('mei[');
    await expect.poll(post.box).toMatch(/Mei\[ blush +\| \]/);
    expect((await post.text()).match(/mei\[/gi)).toHaveLength(1);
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

describe('the caret', () => {
  const GROUPS = {Mei: ['blush', 'smile'], Hair: ['bow']};
  const box = () => post.page.locator('#post_tag_string');

  /** Opens the post with its groups in the box and the caret in the text. */
  async function openAt(find: string, offset = 0) {
    await open({saved: GROUPS});
    await expect.poll(post.text).toContain('Hair[ bow ]');
    await box().evaluate(
      (el: HTMLTextAreaElement, [word, by]) => {
        const at = el.value.indexOf(word as string) + (by as number);
        el.focus();
        el.setSelectionRange(at, at);
      },
      [find, offset] as const,
    );
  }

  /** Presses the key until the caret stops, and gives the places it was at. */
  async function walk(key: string, most = 80): Promise<string[]> {
    const places: string[] = [];
    for (let i = 0; i < most; i++) {
      await post.press(key);
      await post.page.waitForTimeout(20);
      const place = await post.box();
      if (place === places[places.length - 1]) break;
      places.push(place);
    }
    return places;
  }

  it('walks right through the groups to the end of the text', async () => {
    await openAt('blush');
    const text = await post.text();
    const places = await walk('ArrowRight');
    expect(places[places.length - 1]).toBe(text + '|');
    expect(await post.text()).toBe(text);
  });

  it('walks left out of a group, past its bracket', async () => {
    await openAt('bow ]', 3);
    const text = await post.text();
    const places = await walk('ArrowLeft', 30);
    expect(places).toContain(text.replace('Hair[', 'Hair|['));
    // Out of the group, on the lines above it.
    const last = places[places.length - 1];
    expect(last.indexOf('|')).toBeLessThan(last.indexOf('Hair'));
    // It never rests right after the bracket, where typing ends the group.
    expect(places.filter(place => place.includes('[|'))).toEqual([]);
    expect(await post.text()).toBe(text);
  });

  it('put right after the bracket by a click goes into the group', async () => {
    await openAt('Hair[', 5);
    await expect.poll(post.box).toContain('Hair[ |bow ]');
  });

  it('gets a space after a letter typed right before the bracket', async () => {
    await openAt('bow ]', 4);
    await post.type('x');
    await expect.poll(post.box).toContain('Hair[ bow x| ]');
  });

  it('is visible when Ctrl and an arrow move it in a box left alone', async () => {
    await openAt('blush');
    const caretColor = () =>
      box().evaluate(el => getComputedStyle(el).caretColor);
    await expect.poll(caretColor, {timeout: 4000}).toBe('rgba(0, 0, 0, 0)');
    await post.press('Control+ArrowRight');
    await expect.poll(caretColor).not.toBe('rgba(0, 0, 0, 0)');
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

describe('the on/off switch', () => {
  it('stands beside the heading of the tag box, as a switch of Danbooru', async () => {
    await open();
    const place = await post.page
      .locator('.grouping-tags-switch')
      .evaluate(el => ({
        before: el.previousElementSibling?.id,
        heading: el.parentElement?.querySelector('label')?.textContent,
        input: el.querySelector('input')?.className,
        label: el.querySelector('label')?.textContent,
      }));
    expect(place).toEqual({
      before: 'open-edit-dialog',
      heading: 'Tags',
      input: 'toggle-switch',
      label: 'Grouping',
    });
  });

  it('starts where the buttons of the Rating row start', async () => {
    await open();
    // The fonts of the machine must not decide whether there is a gap.
    await post.page.addStyleTag({
      content: '.post_rating > label {display: inline-block; width: 200px}',
    });
    const start = (selector: string) =>
      post.page
        .locator(selector)
        .first()
        .evaluate(el => Math.round(el.getBoundingClientRect().left));
    // Hidden and shown again, as when the form is opened.
    const show = (isShown: boolean) =>
      post.page.evaluate(value => {
        document.querySelector<HTMLElement>('#form')!.hidden = !value;
        return new Promise(resolve => requestAnimationFrame(resolve));
      }, isShown);
    await show(false);
    await show(true);
    await expect
      .poll(() => start('.grouping-tags-switch'))
      .toBe(await start('.post_rating .radio'));
  });

  it('is switched by a click on its label', async () => {
    await open({saved: {Mei: ['blush']}});
    await expect.poll(post.text).toContain('Mei[ blush ]');
    await post.page.locator('.grouping-tags-switch label').click();
    await expect.poll(post.text).not.toContain('Mei[');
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
          LINES.meta,
          LINES.general + ' new_tag ',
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
          LINES.meta,
          without(LINES.general, 'blush', 'smile'),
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

  it('does not wait for an artist that was in the group already', async () => {
    await open({saved: {Mei: ['blush', 'some_artist']}});
    await post.type('smile');
    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(await post.toasts()).toEqual([]);
  });

  it('shows the groups again when the script is switched back on', async () => {
    await open({saved: {Mei: ['blush']}});
    await expect.poll(post.text).toContain('Mei[ blush ]');
    const slider = post.page.locator('.grouping-tags-switch input');
    await slider.click();
    await expect.poll(post.text).not.toContain('Mei[');
    await slider.click();
    await expect.poll(post.text).toContain('Mei[ blush ]');
  });

  it('puts every tag back in its place when the script is switched off', async () => {
    const saved = {
      Mei: ['mei_(some_series)', 'blush', 'katana'],
      Fuyuko: ['fuyuko_(some_series)', '00_qan[t]', 'blush', 'weapon'],
    };
    await open({saved});
    await expect.poll(post.text).toContain('Fuyuko[ ');
    const grouped = await post.text();
    const slider = post.page.locator('.grouping-tags-switch input');
    await slider.click();
    await expect.poll(post.text).toBe(TAG_STRING);
    await slider.click();
    await expect.poll(post.text).toBe(grouped);
  });

  it('sends the text as it is with the script switched off', async () => {
    await open({saved: {Mei: ['blush']}});
    await expect.poll(post.text).toContain('Mei[ blush ]');
    await post.page.locator('.grouping-tags-switch input').click();
    await expect.poll(post.text).not.toContain('[ ');
    await post.submit();
    await expect.poll(() => post.sent).toHaveLength(1);
    expect(await post.groups()).toEqual({Mei: ['blush']});
  });
});
