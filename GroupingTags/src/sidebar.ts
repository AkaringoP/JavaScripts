import {GM_getValue, GM_setValue} from '$';

import {groupColors} from './colors';
import {implications, withImplied, withoutImplied} from './core/implications';
import {readTagCategories, sortGroupTags} from './core/tag-sorter';
import type {Outcome, PostGroups} from './post-groups';
import {GROUP_NAME, emptyGroups, findName} from './parser';
import {askTags} from './pick-popover';
import type {Groups} from './parser';
import {showToast} from './toast';
import {detectDarkTheme, reportStoreError} from './utils';

/** The line of the menu that makes a new group. */
interface NewGroupRow {
  row: HTMLElement;
  /** Turns the line's text into a field. */
  open: () => void;
  /** Makes the group of the name in the field: false when it is no name. */
  submit: () => boolean;
}

/** Whether keys typed at the element are text. */
function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input, textarea, select'))
  );
}

/** The groups each tag is in. */
function groupsByTag(groups: Groups): Groups {
  const byTag = emptyGroups();
  for (const [name, tags] of Object.entries(groups)) {
    for (const tag of tags) (byTag[tag] ??= []).push(name);
  }
  return byTag;
}

/** Where the view chosen last is kept: `default` or `groups`. */
const VIEW_KEY = 'grouping_tags_view';

/**
 * The circles left of the tags in the sidebar: one shows the tag's group by
 * its color, and opens a menu that puts the tag into groups without the edit
 * form. Also the view of the sidebar that lists the tags by group.
 */
export class SidebarInjector {
  /** Shares the old groups of every post, null when there are no others. */
  private shareAll: (() => void) | null = null;

  /** Whether the circles are in the page. */
  private isShown = false;

  constructor(
    private readonly checkEnabled: () => boolean,
    private readonly postGroups: PostGroups,
  ) {
    postGroups.onChange(() => {
      if (this.isShown) this.injectIndicators();
    });
  }

  /** The post's groups as they are shown. */
  private get allGroups(): Groups {
    return this.postGroups.groups;
  }

  /** Puts the circles and the view switch into the sidebar. */
  async show() {
    // No circles for groups that could not be read: they would show a post
    // without groups.
    if (!(await this.postGroups.load())) return;
    // Switched off while the groups were read.
    if (!this.checkEnabled()) return;
    this.isShown = true;
    this.injectIndicators();
  }

  /** Leaves the sidebar as Danbooru drew it. */
  hide() {
    this.closeMenu?.();
    this.isShown = false;
    this.renderDefaultView();
    document
      .querySelectorAll('.grouping-tags-view-switch, .grouping-tags-indicator')
      .forEach(el => el.remove());
    document
      .querySelectorAll('.grouping-tags-item')
      .forEach(row => row.classList.remove('grouping-tags-item'));
  }

  /** The switch between Danbooru's view of the tags and the one by group. */
  private addViewSwitch(tagList: Element) {
    if (tagList.querySelector('.grouping-tags-view-switch')) return;

    const select = document.createElement('select');
    for (const [value, text] of [
      ['default', 'View: Default'],
      ['groups', 'View: Groups'],
    ]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      select.append(option);
    }
    // The view the user chose last, on whatever post: the circles are drawn
    // after this, and with them the view by group.
    if (GM_getValue<string>(VIEW_KEY, 'default') === 'groups')
      select.value = 'groups';
    select.addEventListener('change', () => {
      GM_setValue(VIEW_KEY, select.value);
      if (select.value === 'groups') this.renderGroupView();
      else this.renderDefaultView();
    });

    const container = document.createElement('div');
    container.className = 'grouping-tags-view-switch';
    const status = document.createElement('span');
    status.className = 'grouping-tags-status';
    container.append(select, status);
    tagList.prepend(container);
  }

  /** Says beside the view switch that only this browser has the groups. */
  private showStatus() {
    const line = document.querySelector('.grouping-tags-status');
    if (!line) return;
    const {status} = this.postGroups;
    line.replaceChildren(status?.text ?? '');
    line.classList.toggle('gt-warn', status?.isWarning === true);
    if (!status?.button) return;
    const addButton = (text: string, run: () => void) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.addEventListener('click', e => {
        // Not a click another script makes: it publishes in the user's name.
        if (e.isTrusted) run();
      });
      line.append(button);
    };
    addButton(
      status.button,
      () => void this.save(() => this.postGroups.share()),
    );
    if (status.isOld && this.shareAll) addButton('Share all…', this.shareAll);
  }

  /** Puts a button for all old groups beside the one for this post's. */
  offerShareAll(run: (() => void) | null) {
    this.shareAll = run;
    this.showStatus();
  }

  /** Runs what changes the groups, and says what came in its way. */
  private async save(run: () => Promise<Outcome>): Promise<Outcome | null> {
    try {
      const outcome = await run();
      if (outcome.kind === 'invalid') {
        showToast(`Not saved: ${outcome.message}.`, 'error');
      } else if (outcome.kind === 'not-shared') {
        showToast(
          `Kept in this browser, but not shared: ${outcome.message}.`,
          'error',
        );
      }
      return outcome;
    } catch (error) {
      reportStoreError('save', error);
      return null;
    }
  }

  /** Draws the circles, and the view by group when that is the one shown. */
  private injectIndicators() {
    const tagList = document.querySelector('#tag-list');
    if (tagList) {
      tagList.classList.toggle('grouping-tags-dark', detectDarkTheme());
      this.addViewSwitch(tagList);
      this.showStatus();
    }

    const byTag = groupsByTag(this.allGroups);
    const colors = this.colors();
    // Characters and general tags: the others cannot be in a group.
    const rows = document.querySelectorAll<HTMLElement>(
      'li[data-tag-name]:is(.tag-type-0, .tag-type-4)',
    );
    for (const row of rows) {
      // Room for the circle, which is placed in the row.
      row.classList.add('grouping-tags-item');
      this.createButton(row, byTag[row.dataset.tagName!] ?? [], colors);
    }

    const select = document.querySelector<HTMLSelectElement>(
      '.grouping-tags-view-switch select',
    );
    if (select?.value === 'groups') this.renderGroupView();
  }

  private originalParents: Map<
    HTMLElement,
    {parent: HTMLElement; nextSibling: Node | null}
  > = new Map();

  /**
   * Danbooru's own headings and lists of the characters and the general tags.
   * Both carry the category's class, whatever the heading says: it is
   * "Character" when there is one.
   */
  private nativeSections(): HTMLElement[] {
    const container = document.getElementById('grouping-tags-custom-list');
    return [
      ...document.querySelectorAll<HTMLElement>(
        '#tag-list .character-tag-list, #tag-list .general-tag-list',
      ),
    ].filter(section => !container?.contains(section));
  }

  /** Puts the tags back where Danbooru had them. */
  private renderDefaultView() {
    // Backwards: the place of a tag is given by the one after it, which may
    // have been moved later.
    for (const [li, {parent, nextSibling}] of [
      ...this.originalParents,
    ].reverse()) {
      parent.insertBefore(li, nextSibling);
    }
    this.originalParents.clear();

    // What is left in the list by group are copies, for tags in more than one.
    document.getElementById('grouping-tags-custom-list')?.remove();
    for (const section of this.nativeSections()) {
      section.classList.remove('grouping-tags-hidden');
    }
  }

  /** Lists the characters and the general tags by group. */
  private renderGroupView() {
    // From Danbooru's view: a row's place there is noted when it is moved.
    this.renderDefaultView();

    const groups = this.allGroups;
    const colors = this.colors();
    const container = document.createElement('div');
    container.id = 'grouping-tags-custom-list';
    const first = this.nativeSections()[0];
    if (first) first.before(container);
    else document.querySelector('#tag-list')?.append(container);

    const moved = new Set<string>();

    /**
     * Moves the tag's row into the list, or a copy of it when another group
     * has the row already.
     * @returns Whether the tag has a row that may be in a group.
     */
    const moveOrCopy = (tag: string, list: HTMLElement): boolean => {
      const row = document.querySelector<HTMLElement>(
        `#tag-list li[data-tag-name="${CSS.escape(tag)}"]`,
      );
      if (!row?.matches('.tag-type-0, .tag-type-4')) return false;

      if (!moved.has(tag)) {
        this.originalParents.set(row, {
          parent: row.parentElement!,
          nextSibling: row.nextSibling,
        });
        list.append(row);
        moved.add(tag);
        return true;
      }

      // A copy has no listeners: its circle is made anew.
      const copy = row.cloneNode(true) as HTMLElement;
      const names = Object.keys(groups).filter(g => groups[g].includes(tag));
      this.createButton(copy, names, colors);
      list.append(copy);
      return true;
    };

    /** A heading with its tags, left out when none of them has a row. */
    const addSection = (heading: string, tags: string[], color?: string) => {
      const header = document.createElement('h3');
      header.className = 'grouping-tags-heading';
      header.textContent = heading;
      const list = document.createElement('ul');
      // Danbooru's class, for the look of its lists.
      list.className = 'general-tag-list';
      const shown = tags.filter(tag => moveOrCopy(tag, list));
      // The characters first, for the one gap between them and the rest:
      // groups from before there was a server are kept in the order typed.
      list.prepend(...list.querySelectorAll(':scope > .tag-type-4'));
      // The line has the group's color, not the text: many of the colors
      // are too light to read on the page.
      if (color) {
        header.classList.add('gt-group');
        header.style.setProperty('--group-color', color);
        header.append(this.createPickButton(heading, shown));
      }
      if (shown.length > 0) container.append(header, list);
    };

    for (const name of Object.keys(groups).sort()) {
      addSection(name, groups[name], colors.get(name));
    }
    const grouped = new Set(Object.values(groups).flat());
    const ungrouped = [
      ...document.querySelectorAll<HTMLElement>('li[data-tag-name]'),
    ]
      .map(row => row.dataset.tagName!)
      .filter(tag => !grouped.has(tag));
    addSection('Ungrouped', ungrouped);

    // The lists just emptied, with their headings.
    for (const section of this.nativeSections()) {
      section.classList.add('grouping-tags-hidden');
    }
  }

  /** The color of each group of the post, and of one more about to be made. */
  private colors(newName?: string): Map<string, string> {
    const names = Object.keys(this.allGroups);
    if (newName) names.push(newName);
    return groupColors(names, detectDarkTheme());
  }

  /** Draws the circle of a tag's row anew. */
  private createButton(
    li: HTMLElement,
    groupNames: string[],
    colors: Map<string, string>,
  ) {
    const existing = li.querySelector('.grouping-tags-indicator');
    // Asked before it goes: the keyboard is to stay at the circle.
    const hadFocus = existing !== null && existing === document.activeElement;
    existing?.remove();

    // Not a button element: Danbooru styles every one of those.
    const btn = document.createElement('span');
    btn.className = 'grouping-tags-indicator';
    btn.setAttribute('role', 'button');
    btn.tabIndex = 0;
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-expanded', 'false');
    const tag = li.dataset.tagName ?? '';
    btn.setAttribute(
      'aria-label',
      `Groups of ${tag}: ${groupNames.join(', ') || 'none'}`,
    );
    if (groupNames.length === 0) {
      btn.classList.add('gt-ghost');
      btn.title = 'No Group (Click to add?)';
    } else if (groupNames.length > 1) {
      btn.classList.add('gt-multi');
      btn.title = `Groups: ${groupNames.join(', ')}`;
    } else {
      btn.classList.add('gt-single');
      btn.title = `Group: ${groupNames[0]}`;
      btn.style.backgroundColor = colors.get(groupNames[0])!;
    }

    li.prepend(btn);
    // Another menu's save draws the circles anew while this one's is open.
    if (existing && existing === this.menuButton) this.markMenuButton(btn);
    if (hadFocus) btn.focus();

    btn.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      // Space would scroll the page.
      e.preventDefault();
      btn.click();
    });

    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const tagName = li.dataset.tagName;
      if (!tagName) return;
      this.toggleGroupMenu(btn, tagName);
    });
  }

  /**
   * A line of the menu: a circle and what stands beside it.
   *
   * @param key The key that does the same as a click, if there is one.
   */
  private createMenuRow(
    text: string,
    key: string,
  ): {
    row: HTMLElement;
    circle: HTMLElement;
    label: HTMLElement;
    hint: HTMLElement;
  } {
    const row = document.createElement('div');
    row.className = 'grouping-tags-menu-row';
    const circle = document.createElement('span');
    circle.className = 'grouping-tags-menu-circle';
    const label = document.createElement('span');
    label.className = 'grouping-tags-menu-name';
    label.textContent = text;
    // A long name is cut short.
    label.title = text;
    const hint = document.createElement('kbd');
    hint.className = 'grouping-tags-menu-key';
    hint.textContent = key;
    row.append(circle, label, hint);
    return {row, circle, label, hint};
  }

  /**
   * The line that makes a new group: a click turns its text into a field.
   *
   * @param onName Called with a valid name.
   */
  private createNewGroupRow(onName: (name: string) => void): NewGroupRow {
    const {row, circle, label, hint} = this.createMenuRow('New Group', 'Space');
    circle.classList.add('gt-plus');

    const input = document.createElement('input');
    input.className = 'grouping-tags-menu-input';
    input.placeholder = 'Name';
    input.autocomplete = 'off';
    input.autocapitalize = 'off';
    input.spellcheck = false;
    input.enterKeyHint = 'done';

    const open = () => {
      if (input.isConnected) return;
      label.replaceWith(input);
      // The key that makes the group, while Space is a letter of the field.
      hint.textContent = 'Enter';
      input.focus();
    };
    const reset = () => {
      input.value = '';
      input.replaceWith(label);
      hint.textContent = 'Space';
      circle.className = 'grouping-tags-menu-circle gt-plus';
      row.style.removeProperty('--group-color');
    };
    const submit = () => {
      const name = input.value.trim();
      if (!name) return true;
      if (GROUP_NAME.test(name)) {
        onName(name);
        return true;
      }
      input.classList.add('gt-invalid');
      showToast(
        'A group name has letters, numbers, _ and - only, and no spaces.',
        'error',
      );
      return false;
    };

    row.addEventListener('click', open);
    input.addEventListener('input', () => {
      input.classList.remove('gt-invalid');
      const name = input.value.trim();
      circle.classList.toggle('gt-plus', !name);
      circle.classList.toggle('gt-selected', !!name);
      // The color the group will have.
      if (name) {
        const group = findName(this.allGroups, name) ?? name;
        row.style.setProperty('--group-color', this.colors(group).get(group)!);
      } else {
        row.style.removeProperty('--group-color');
      }
    });
    input.addEventListener('keydown', e => {
      if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') reset();
      else if (input.value.trim() && submit()) this.closeMenu?.();
    });
    return {row, open, submit};
  }

  /** The circle the open menu belongs to. */
  private menuButton: HTMLElement | null = null;
  /** Saves and closes the open menu. */
  private closeMenu: (() => void) | null = null;

  /** Marks the circle the menu is about, and no other. */
  private markMenuButton(btn: HTMLElement | null) {
    this.menuButton?.classList.remove('gt-active');
    this.menuButton?.setAttribute('aria-expanded', 'false');
    btn?.classList.add('gt-active');
    btn?.setAttribute('aria-expanded', 'true');
    this.menuButton = btn;
  }

  private toggleGroupMenu(btn: HTMLElement, tagName: string) {
    const opened = this.menuButton;
    this.closeMenu?.();
    // The same circle again only closes its menu.
    if (opened === btn) return;
    this.markMenuButton(btn);

    const menu = document.createElement('div');
    menu.className = 'grouping-tags-menu';
    let hadFocus = false;
    menu.addEventListener('focusin', () => {
      hadFocus = true;
    });
    menu.classList.toggle('gt-dark', detectDarkTheme());

    // The groups the tag is in: as the menu shows them, and as it opened.
    const selectedGroups = new Set(
      Object.keys(this.allGroups).filter(name =>
        this.allGroups[name].includes(tagName),
      ),
    );
    const selectedBefore = new Set(selectedGroups);
    // Asked now, so that the answer is there when the menu closes.
    const postTags = readTagCategories();
    const implicationsReady = implications.load(postTags.keys());

    let isClosed = false;
    const saveAndClose = async () => {
      // Once: a second close would ask for the tags of a new group again.
      if (isClosed) return;
      isClosed = true;
      document.removeEventListener('click', outsideClickListener);
      document.removeEventListener('keydown', onKeyDown, true);
      this.closeMenu = null;
      // The field of a new name goes with the menu: the keyboard stays at
      // the circle, unless the user went on to something else.
      const active = document.activeElement;
      if (hadFocus && (active === document.body || menu.contains(active))) {
        this.menuButton?.focus({preventScroll: true});
      }
      this.markMenuButton(null);

      menu.classList.remove('gt-open');

      // As long as the transition of .grouping-tags-menu.
      setTimeout(() => menu.remove(), 300);

      if (newName !== null) {
        void this.pickTags(
          newName,
          [tagName],
          () => this.circleOf(tagName),
          'start',
        );
      }

      await implicationsReady;

      // What the user changed in the menu, whatever the groups are by now:
      // another menu or another tab may have saved since it opened.
      const toggled = [
        ...new Set([...selectedGroups, ...selectedBefore]),
      ].filter(name => selectedGroups.has(name) !== selectedBefore.has(name));
      if (toggled.length === 0) return;

      const change = (saved: Groups) => {
        for (const name of toggled) {
          const group = findName(saved, name) ?? name;
          const tags = saved[group] ?? [];
          saved[group] = selectedGroups.has(name)
            ? withImplied(
                tags,
                tagName,
                implications.impliedBy(tagName),
                postTags,
              )
            : withoutImplied(tags, tagName, tag => implications.impliedBy(tag));
        }
        sortGroupTags(saved, postTags);
        return saved;
      };
      await this.save(() => this.postGroups.change(change));
    };

    this.closeMenu = () => void saveAndClose();

    // A click on a circle does not get here: it closes the menu itself.
    const outsideClickListener = (e: MouseEvent) => {
      // The path, as the click may have taken its target out of the menu: the
      // text of the last line becomes a field.
      if (!e.composedPath().includes(menu)) void saveAndClose();
    };
    // After the click that opened the menu is over: it would close it.
    setTimeout(() => {
      // A tab in the background runs this late, and the menu may be closed.
      if (!isClosed) document.addEventListener('click', outsideClickListener);
    }, 0);

    // In the next frame, for the transition to run.
    requestAnimationFrame(() => menu.classList.add('gt-open'));

    const list = document.createElement('div');
    list.className = 'grouping-tags-menu-list';
    const colors = this.colors();
    const names = Object.keys(this.allGroups).sort();
    const rows = names.map((name, i) => {
      const {row, circle} = this.createMenuRow(name, i < 9 ? `${i + 1}` : '');
      row.style.setProperty('--group-color', colors.get(name)!);
      circle.classList.toggle('gt-selected', selectedGroups.has(name));
      // Saved when the menu closes.
      row.addEventListener('click', () => {
        if (!selectedGroups.delete(name)) selectedGroups.add(name);
        circle.classList.toggle('gt-selected', selectedGroups.has(name));
      });
      return row;
    });
    list.append(...rows);

    // A name no group has: its tags are picked once the menu is closed.
    let newName: string | null = null;
    const newGroup = this.createNewGroupRow(name => {
      const existing = findName(this.allGroups, name);
      if (existing !== undefined) selectedGroups.add(existing);
      else newName = name;
    });

    // An arrow above the groups, or "Done" under them on a touch screen.
    const closeRow = document.createElement('div');
    closeRow.className = 'grouping-tags-menu-close';
    closeRow.title = 'Save & Close';
    closeRow.addEventListener('click', () => {
      // A phone's keyboard may have no Enter: a name typed counts too.
      if (newGroup.submit()) void saveAndClose();
    });
    menu.append(closeRow, list, newGroup.row);

    // Before the page's own shortcuts, which wait while the menu is open.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTextField(e.target)) return;
      const row = /^[1-9]$/.test(e.key) ? rows[Number(e.key) - 1] : undefined;
      if (row) {
        if (!e.repeat) row.click();
        row.scrollIntoView({block: 'nearest'});
      } else if (e.key === ' ') {
        newGroup.open();
      } else if (e.key === 'Enter') {
        void saveAndClose();
      } else if (e.key === 'Escape') {
        selectedGroups.clear();
        selectedBefore.forEach(name => selectedGroups.add(name));
        void saveAndClose();
      } else {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    document.addEventListener('keydown', onKeyDown, true);

    // On the body, so that no list of the page cuts it off.
    document.body.appendChild(menu);

    // Under the circle, which stays in sight to show whose menu it is. Over it
    // when the screen ends below.
    const gap = 5;
    const circle = btn.getBoundingClientRect();
    const height = menu.offsetHeight + gap;
    // What is in sight: on a phone `innerHeight` is larger when the page is
    // wider than the screen, or zoomed in.
    const sight = window.visualViewport;
    const start = sight?.offsetTop ?? 0;
    const end = start + (sight?.height ?? window.innerHeight);
    const isOver = circle.bottom + height > end && circle.top - height > start;
    const top = isOver ? circle.top - height : circle.bottom + gap;
    // The circles of the menu stand in one line with the tag's.
    const first = newGroup.row.firstElementChild as HTMLElement;
    const inMenu = first.offsetLeft + first.offsetWidth / 2;
    const left = Math.min(
      circle.left + circle.width / 2 - inMenu,
      document.documentElement.clientWidth - menu.offsetWidth,
    );
    menu.style.top = `${top + window.scrollY}px`;
    menu.style.left = `${Math.max(0, left) + window.scrollX}px`;
    menu.classList.toggle('gt-over', isOver);
  }

  /** The circle of a tag: the first, where the view by group has copies. */
  private circleOf(tag: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(
      `#tag-list li[data-tag-name="${CSS.escape(tag)}"] > .grouping-tags-indicator`,
    );
  }

  /**
   * The button of a group's heading in the view by group: it asks which tags
   * the group has, as the heading stands for the group and a circle for its
   * tag.
   *
   * @param tags The tags of the group that have a row.
   */
  private createPickButton(name: string, tags: readonly string[]) {
    // Not a button element: Danbooru styles every one of those. Its plus
    // is drawn by the style, so that the heading's text is the name alone.
    const btn = document.createElement('span');
    btn.className = 'grouping-tags-heading-pick';
    btn.setAttribute('role', 'button');
    btn.tabIndex = 0;
    btn.title = `Pick the tags of ${name}`;
    btn.setAttribute('aria-label', btn.title);
    btn.addEventListener('click', () => {
      void this.pickTags(
        name,
        tags,
        () =>
          document.querySelector<HTMLElement>(
            `.grouping-tags-heading-pick[aria-label="${CSS.escape(btn.title)}"]`,
          ),
        'end',
      );
    });
    btn.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      // Space would scroll the page.
      e.preventDefault();
      e.stopPropagation();
      btn.click();
    });
    return btn;
  }

  /**
   * Asks in a small window which tags the group has, and saves the answer as one
   * change. A save that is not kept asks again, with the same choice.
   *
   * @param first The tags picked at the start: the one whose menu made the
   *     group, or those an older group has.
   * @param back What the window opens beside, where the keyboard goes
   *     afterwards.
   */
  private async pickTags(
    name: string,
    first: readonly string[],
    back: () => HTMLElement | null,
    side: 'start' | 'end',
  ) {
    const postTags = readTagCategories();
    const isNew = findName(this.allGroups, name) === undefined;
    const ready = implications.load(postTags.keys());
    const before = new Set(isNew ? [] : first);
    let picked = first;
    for (;;) {
      const answer = await askTags({
        name,
        color: this.colors(name).get(name)!,
        tags: postTags,
        picked,
        isNew,
        impliedBy: tag =>
          implications.impliedBy(tag).filter(implied => postTags.has(implied)),
        ready,
        anchor: back,
        side,
      });
      if (!answer) break;
      await ready;
      let tags: string[] = [];
      for (const tag of answer) {
        tags = withImplied(tags, tag, implications.impliedBy(tag), postTags);
      }
      // What the user changed here, whatever the group is by now: another
      // tab may have saved since.
      const now = new Set(tags);
      const added = tags.filter(tag => !before.has(tag));
      const removed = new Set([...before].filter(tag => !now.has(tag)));
      if (added.length === 0 && removed.size === 0) break;
      const change = (saved: Groups) => {
        const group = findName(saved, name) ?? name;
        const kept = (saved[group] ?? []).filter(tag => !removed.has(tag));
        saved[group] = [...new Set([...kept, ...added])];
        sortGroupTags(saved, postTags);
        return saved;
      };
      const outcome = await this.save(() => this.postGroups.change(change));
      if (outcome?.kind === 'done' || outcome?.kind === 'not-shared') break;
      picked = answer;
    }
    // The window gave it back to an element that a save has drawn anew.
    if (document.activeElement === document.body) {
      back()?.focus({preventScroll: true});
    }
  }
}
