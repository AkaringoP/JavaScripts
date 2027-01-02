/** @fileoverview The window that asks which tags of the post a group has. */

import {makeButton, makeDialog} from './dialog';

/** The categories whose tags may be in a group, as the window lists them. */
const SECTIONS: ReadonlyArray<[category: number, heading: string]> = [
  [4, 'Character'],
  [0, 'General'],
];

export interface PickQuestion {
  /** The name of the group. */
  name: string;
  color: string;
  /** The tags of the post, with their categories. */
  tags: ReadonlyMap<string, number>;
  /** The tags picked when the window opens. */
  picked: readonly string[];
  /** A group no post has yet: without a tag it is none. */
  isNew: boolean;
  /** The tags of the post that a tag brings, as it implies them. */
  impliedBy(tag: string): string[];
  /** Over when `impliedBy` knows its answers. */
  ready: Promise<unknown>;
}

/**
 * Asks which tags the group has.
 *
 * @returns The tags picked, without those they bring, or null when the
 *     window was left.
 */
export function askTags(question: PickQuestion): Promise<string[] | null> {
  const {name, tags, isNew, impliedBy} = question;
  const picked = new Set(question.picked.filter(tag => tags.has(tag)));
  const {dialog, title, body, setStatus, actions} = makeDialog(
    `Tags of ${name}`,
    [],
  );
  dialog.classList.add('grouping-tags-wide', 'grouping-tags-pick');
  dialog.style.setProperty('--group-color', question.color);
  const circle = document.createElement('span');
  circle.className = 'grouping-tags-menu-circle gt-selected';
  title.prepend(circle);

  const boxes = new Map<string, {box: HTMLInputElement; note: HTMLElement}>();
  const list = document.createElement('div');
  list.className = 'grouping-tags-pick-list';
  for (const [category, heading] of SECTIONS) {
    const names = [...tags.keys()]
      .filter(tag => tags.get(tag) === category)
      .sort();
    if (names.length === 0) continue;
    // Not a fieldset: its legend is no cell of a grid.
    const section = document.createElement('div');
    section.className = `grouping-tags-pick-tags gt-category-${category}`;
    section.setAttribute('role', 'group');
    section.setAttribute('aria-label', heading);
    const legend = document.createElement('div');
    legend.className = 'grouping-tags-pick-heading';
    legend.textContent = heading;
    section.append(legend);
    for (const tag of names) {
      const row = document.createElement('label');
      row.className = 'grouping-tags-pick-row';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = tag;
      const text = document.createElement('span');
      text.className = 'grouping-tags-pick-tag';
      // As Danbooru shows a tag.
      text.textContent = tag.replaceAll('_', ' ');
      const note = document.createElement('small');
      row.append(box, text, note);
      section.append(row);
      boxes.set(tag, {box, note});
      box.addEventListener('change', () => {
        if (box.checked) {
          picked.add(tag);
        } else {
          // What it brought goes with it, unless another tag brings it.
          picked.delete(tag);
          impliedBy(tag).forEach(implied => picked.delete(implied));
        }
        update();
      });
    }
    list.append(section);
  }
  body.append(list);

  const cancel = makeButton('Cancel', 'outline');
  const done = makeButton('Done', 'primary');
  actions.append(cancel, done);

  const update = () => {
    /** Each tag that comes with another, and the tag that brings it. */
    const brought = new Map<string, string>();
    for (const tag of picked) {
      for (const implied of impliedBy(tag)) {
        if (boxes.has(implied)) brought.set(implied, tag);
      }
    }
    let count = 0;
    for (const [tag, {box, note}] of boxes) {
      const bringer = brought.get(tag);
      box.checked = picked.has(tag) || bringer !== undefined;
      // It cannot go alone: the group would bring it back.
      box.disabled = bringer !== undefined;
      note.textContent =
        bringer === undefined ? '' : `with ${bringer.replaceAll('_', ' ')}`;
      if (box.checked) count++;
    }
    setStatus(
      count === 0 ? 'No tags' : `${count} ${count === 1 ? 'tag' : 'tags'}`,
    );
    done.disabled = isNew && count === 0;
  };
  update();
  void question.ready.then(update);

  return new Promise(resolve => {
    let answer: string[] | null = null;
    const finish = () => {
      if (done.disabled) return;
      answer = [...picked];
      dialog.close();
    };
    cancel.addEventListener('click', () => dialog.close());
    done.addEventListener('click', finish);
    dialog.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey) return;
      // A button has Enter for itself.
      if ((e.target as Element).closest('button')) return;
      e.preventDefault();
      finish();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    document.body.append(dialog);
    // Enter after the name's Enter makes a group of the one tag.
    if (isNew) done.autofocus = true;
    dialog.showModal();
  });
}
