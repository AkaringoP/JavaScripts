/**
 * @fileoverview The small window that asks which tags of the post a group
 * has: one list to scroll, beside what opened it.
 */

import {makeButton} from './dialog';
import {detectDarkTheme} from './utils';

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
  /**
   * What the window opens beside: a circle, or a group's heading. Asked for
   * each time the window is placed: a save draws the circles anew.
   */
  anchor(): HTMLElement | null;
  /**
   * Which side the window has in one line with its anchor: the end for the
   * button at the end of a heading, so that it opens over the sidebar.
   */
  side: 'start' | 'end';
}

/** The window is not made lower than this to spare its anchor. */
const MIN_HEIGHT = 220;

/**
 * Puts the window under its anchor, or over it where there is more room, and
 * makes it as low as the room is: the anchor shows whose window it is.
 */
function place(
  el: HTMLElement,
  anchor: HTMLElement | null,
  side: 'start' | 'end',
) {
  const gap = 5;
  // What is in sight: on a phone `innerHeight` is larger when the page is
  // wider than the screen, zoomed in, or under the keyboard.
  const sight = window.visualViewport;
  const start = (sight?.offsetTop ?? 0) + gap;
  const end =
    (sight?.offsetTop ?? 0) + (sight?.height ?? window.innerHeight) - gap;
  const from = anchor?.getBoundingClientRect() ?? {
    top: start,
    bottom: start,
    left: 0,
    right: 0,
  };
  const under = end - from.bottom - gap;
  const over = from.top - gap - start;
  el.style.maxHeight = '';
  const isOver = el.offsetHeight > under && over > under;
  el.style.maxHeight = `${Math.max(MIN_HEIGHT, isOver ? over : under)}px`;
  const height = el.offsetHeight;
  const wanted = isOver ? from.top - gap - height : from.bottom + gap;
  // Neither has the room: over the anchor then, but whole.
  const top = Math.max(start, Math.min(wanted, end - height));
  const left = Math.min(
    side === 'end' ? from.right - el.offsetWidth : from.left,
    document.documentElement.clientWidth - el.offsetWidth - gap,
  );
  el.style.top = `${top + window.scrollY}px`;
  el.style.left = `${Math.max(gap, left) + window.scrollX}px`;
}

/**
 * Asks which tags the group has. As the menu of a circle, the window is
 * answered by a click outside of it too, and left by Esc.
 *
 * @returns The tags picked, without those they bring, or null when the
 *     window was left.
 */
export function askTags(question: PickQuestion): Promise<string[] | null> {
  const {name, tags, isNew, impliedBy} = question;
  const picked = new Set(question.picked.filter(tag => tags.has(tag)));

  const el = document.createElement('div');
  el.className = 'grouping-tags-pick';
  el.classList.toggle('gt-dark', detectDarkTheme());
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', `Tags of ${name}`);
  el.tabIndex = -1;
  el.style.setProperty('--group-color', question.color);

  const title = document.createElement('div');
  title.className = 'grouping-tags-pick-title';
  const circle = document.createElement('span');
  circle.className = 'grouping-tags-menu-circle gt-selected';
  const label = document.createElement('b');
  label.textContent = name;
  label.title = name;
  const count = document.createElement('span');
  count.className = 'grouping-tags-pick-count';
  count.setAttribute('role', 'status');
  title.append(circle, label, count);

  const boxes = new Map<string, {box: HTMLInputElement; note: HTMLElement}>();
  const list = document.createElement('div');
  list.className = 'grouping-tags-pick-list';
  for (const [category, heading] of SECTIONS) {
    const names = [...tags.keys()]
      .filter(tag => tags.get(tag) === category)
      .sort();
    if (names.length === 0) continue;
    const section = document.createElement('div');
    section.className = `gt-category-${category}`;
    section.setAttribute('role', 'group');
    section.setAttribute('aria-label', heading);
    const header = document.createElement('div');
    header.className = 'grouping-tags-pick-heading';
    header.textContent = heading;
    section.append(header);
    for (const tag of names) {
      const row = document.createElement('label');
      row.className = 'grouping-tags-pick-row';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = tag;
      const text = document.createElement('span');
      text.className = 'grouping-tags-pick-text';
      const shown = document.createElement('span');
      shown.className = 'grouping-tags-pick-tag';
      // As Danbooru shows a tag.
      shown.textContent = tag.replaceAll('_', ' ');
      const note = document.createElement('small');
      text.append(shown, note);
      row.append(box, text);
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

  const actions = document.createElement('div');
  actions.className = 'grouping-tags-pick-actions';
  const cancel = makeButton('Cancel', 'outline');
  const done = makeButton('Done', 'primary');
  actions.append(cancel, done);
  el.append(title, list, actions);

  const update = () => {
    /** Each tag that comes with another, and the tag that brings it. */
    const brought = new Map<string, string>();
    for (const tag of picked) {
      for (const implied of impliedBy(tag)) {
        if (boxes.has(implied)) brought.set(implied, tag);
      }
    }
    let size = 0;
    for (const [tag, {box, note}] of boxes) {
      const bringer = brought.get(tag);
      box.checked = picked.has(tag) || bringer !== undefined;
      // It cannot go alone: the group would bring it back.
      box.disabled = bringer !== undefined;
      note.textContent =
        bringer === undefined ? '' : `with ${bringer.replaceAll('_', ' ')}`;
      if (box.checked) size++;
    }
    count.textContent =
      size === 0 ? 'No tags' : `${size} ${size === 1 ? 'tag' : 'tags'}`;
    done.disabled = isNew && size === 0;
  };
  update();
  void question.ready.then(update);

  return new Promise(resolve => {
    const stay = () => {
      window.visualViewport?.removeEventListener('resize', settle);
      document.removeEventListener('pointerdown', stay, true);
    };
    let isClosed = false;
    const close = (answer: string[] | null) => {
      isClosed = true;
      document.removeEventListener('click', onClickOutside, true);
      document.removeEventListener('keydown', onKeyDown, true);
      stay();
      el.remove();
      resolve(answer);
    };
    // A group without a tag is none: the answer is as good as none.
    const finish = () => close(done.disabled ? null : [...picked]);

    // In the capture phase: a circle keeps its click from the document.
    const onClickOutside = (e: MouseEvent) => {
      if (!e.composedPath().includes(el)) finish();
    };
    // Before the page's own shortcuts, as the keys of the menu.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as Element | null;
      if (e.key === 'Enter' && e.repeat && el.contains(target)) {
        // Still held since it made the name: it is not to press Done too.
      } else if (e.key === 'Escape') {
        close(null);
      } else if (
        e.key === 'Enter' &&
        !target?.closest(
          'button, a, select, textarea, input:not([type=checkbox])',
        )
      ) {
        // Not yet, while the group would be none.
        if (!done.disabled) finish();
      } else {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    cancel.addEventListener('click', () => close(null));
    done.addEventListener('click', finish);
    document.addEventListener('keydown', onKeyDown, true);
    // After the click that opened the window is over: it would close it.
    setTimeout(() => {
      // A tab in the background runs this late, and the window may be gone.
      if (!isClosed) document.addEventListener('click', onClickOutside, true);
    }, 0);

    // On the body, so that no list of the page cuts it off.
    document.body.append(el);
    let isPlaced = false;
    const settle = () => {
      const anchor = question.anchor();
      // Gone with its view: the window stays where it is.
      if (!anchor && isPlaced) return;
      place(el, anchor, question.side);
      isPlaced = true;
    };
    settle();
    // A phone's keyboard, open for the name, goes down only now and leaves
    // more room. Once the user is at it the window stays where it is: a bar of
    // the browser that comes and goes with a scroll changes the room too.
    window.visualViewport?.addEventListener('resize', settle);
    document.addEventListener('pointerdown', stay, true);
    // Enter after the name's Enter makes a group of the one tag. Else Tab
    // goes on to the first tag.
    (isNew ? done : el).focus({preventScroll: true});
  });
}
