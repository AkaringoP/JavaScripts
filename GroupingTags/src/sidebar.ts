import {GM_getValue, GM_setValue} from '$';

import {groupColors} from './colors';
import {implications, withImplied, withoutImplied} from './core/implications';
import {readTagCategories, sortGroupTags} from './core/tag-sorter';
import type {Outcome, PostGroups} from './post-groups';
import {GROUP_NAME, emptyGroups} from './parser';
import type {Groups} from './parser';
import {makeButton} from './dialog';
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

/** A group whose tags the user is picking in the sidebar. */
interface Picking {
  name: string;
  color: string;
  /** The tags the user picked. */
  picked: Set<string>;
  /** Those, and the tags of the post they imply. */
  shown: Set<string>;
  /** Draws the circles and the bar after a change. */
  update(): void;
  /** Leaves the picking, with nothing saved by it. */
  end(): void;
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

  constructor(
    private readonly checkEnabled: () => boolean,
    private readonly postGroups: PostGroups,
  ) {
    void this.init();
  }

  /** The post's groups as they are shown. */
  private get allGroups(): Groups {
    return this.postGroups.groups;
  }

  private async init() {
    if (!this.checkEnabled()) return;

    // No circles for groups that could not be read: they would show a post
    // without groups.
    if (!(await this.postGroups.load())) return;
    this.injectIndicators();
    this.postGroups.onChange(() => this.injectIndicators());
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
      if (this.picking) this.togglePick(tagName);
      else this.toggleGroupMenu(btn, tagName);
    });
    this.paintPick(btn, tag);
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
        row.style.setProperty('--group-color', this.colors(name).get(name)!);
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

    const saveAndClose = async () => {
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

      if (newName !== null) this.startPicking(newName, [tagName]);

      await implicationsReady;

      // What the user changed in the menu, whatever the groups are by now:
      // another menu or another tab may have saved since it opened.
      const toggled = [
        ...new Set([...selectedGroups, ...selectedBefore]),
      ].filter(name => selectedGroups.has(name) !== selectedBefore.has(name));
      if (toggled.length === 0) return;

      const change = (saved: Groups) => {
        for (const name of toggled) {
          const tags = saved[name] ?? [];
          saved[name] = selectedGroups.has(name)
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
    setTimeout(
      () => document.addEventListener('click', outsideClickListener),
      0,
    );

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
      if (name in this.allGroups) selectedGroups.add(name);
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

  /**
   * The button of a group's heading in the view by group: the tags of the
   * group are picked from there, as the heading stands for the group and a
   * circle for its tag.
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
      // It goes out of sight: a keyboard goes on at the group's first tag.
      const hadFocus = btn.matches(':focus-visible');
      const list = btn.parentElement?.nextElementSibling;
      this.startPicking(name, tags);
      if (hadFocus) {
        list?.querySelector<HTMLElement>('.grouping-tags-indicator')?.focus();
      }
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

  /** The group whose tags are being picked, null when none is. */
  private picking: Picking | null = null;

  /**
   * Lets the user pick the tags of a group in the sidebar: every circle is a
   * switch of the group's color until the bar at the end of the screen is
   * answered. Nothing is saved before, so that a new group is one change.
   *
   * @param first The tags picked at the start: the one whose menu made the
   *     group, or those an older group has.
   */
  private startPicking(name: string, first: readonly string[]) {
    this.picking?.end();
    const postTags = readTagCategories();
    const isNew = !(name in this.allGroups);
    const color = this.colors(name).get(name)!;
    const picked = new Set(first);
    /** The tags of the post that the picked ones bring, and those. */
    const withAll = () => {
      let tags: string[] = [];
      for (const tag of picked) {
        tags = withImplied(tags, tag, implications.impliedBy(tag), postTags);
      }
      return new Set(tags);
    };
    const before = isNew ? new Set<string>() : withAll();

    const bar = document.createElement('div');
    bar.className = 'grouping-tags-pick-bar';
    bar.classList.toggle('gt-dark', detectDarkTheme());
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', `The tags of the group ${name}`);
    bar.style.setProperty('--group-color', color);
    const circle = document.createElement('span');
    circle.className = 'grouping-tags-menu-circle gt-selected';
    const label = document.createElement('b');
    label.className = 'grouping-tags-pick-name';
    label.textContent = name;
    label.title = name;
    const count = document.createElement('span');
    count.className = 'grouping-tags-pick-count';
    count.setAttribute('aria-live', 'polite');
    const cancel = makeButton('Cancel', 'outline');
    const done = makeButton('Done', 'primary');
    bar.append(circle, label, count, cancel, done);

    let isSaving = false;
    // Noted at a save: a button that cannot be pressed loses the keyboard.
    let hadBarFocus = false;
    const state: Picking = {
      name,
      color,
      picked,
      shown: new Set(),
      end: () => {
        document.removeEventListener('keydown', onKeyDown, true);
        document.body.classList.remove('grouping-tags-picking');
        const hadFocus = hadBarFocus || bar.contains(document.activeElement);
        bar.remove();
        this.picking = null;
        this.injectIndicators();
        // The keyboard goes back to where the picking began.
        if (hadFocus && first.length > 0) {
          document
            .querySelector<HTMLElement>(
              `#tag-list li[data-tag-name="${CSS.escape(first[0])}"] > .grouping-tags-indicator`,
            )
            ?.focus({preventScroll: true});
        }
      },
      update: () => {
        state.shown = withAll();
        const size = state.shown.size;
        count.textContent =
          size === 0 ? 'no tags' : `${size} ${size === 1 ? 'tag' : 'tags'}`;
        // A group without a tag is none: nothing to make.
        done.disabled = isSaving || (isNew && size === 0);
        for (const btn of document.querySelectorAll<HTMLElement>(
          '#tag-list li[data-tag-name] > .grouping-tags-indicator',
        )) {
          this.paintPick(btn, btn.parentElement!.dataset.tagName!);
        }
      },
    };

    const finish = async () => {
      if (done.disabled) return;
      hadBarFocus = bar.contains(document.activeElement);
      isSaving = true;
      state.update();
      await implications.load(postTags.keys());
      // What the user changed here, whatever the group is by now: another
      // tab may have saved since.
      const now = withAll();
      const added = [...now].filter(tag => !before.has(tag));
      const removed = new Set([...before].filter(tag => !now.has(tag)));
      if (added.length === 0 && removed.size === 0) {
        state.end();
        return;
      }
      const change = (saved: Groups) => {
        const kept = (saved[name] ?? []).filter(tag => !removed.has(tag));
        saved[name] = [...new Set([...kept, ...added])];
        sortGroupTags(saved, postTags);
        return saved;
      };
      const outcome = await this.save(() => this.postGroups.change(change));
      isSaving = false;
      if (this.picking !== state) return;
      // Not kept: the choice stays, for another try or for Cancel.
      if (outcome?.kind === 'done' || outcome?.kind === 'not-shared') {
        state.end();
      } else {
        state.update();
        if (hadBarFocus) done.focus({preventScroll: true});
        hadBarFocus = false;
      }
    };

    // Before the page's own shortcuts, as the keys of the menu.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      // A window that asks something has the keys, and so has a field.
      if (isTextField(e.target) || document.querySelector('dialog[open]')) {
        return;
      }
      const target = e.target as Element | null;
      if (e.key === 'Escape') {
        state.end();
      } else if (
        e.key === 'Enter' &&
        !target?.closest('a, button, select, [role="button"]')
      ) {
        void finish();
      } else {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    document.addEventListener('keydown', onKeyDown, true);
    cancel.addEventListener('click', () => state.end());
    done.addEventListener('click', () => void finish());

    this.picking = state;
    document.body.classList.add('grouping-tags-picking');
    document.body.append(bar);
    state.update();
    // Enter after the name's Enter makes a group of the one tag.
    if (isNew) done.focus({preventScroll: true});
    // The answer shows which tags come along with the picked ones.
    void implications.load(postTags.keys()).then(() => {
      if (this.picking === state) state.update();
    });
  }

  /** Picks a tag for the group, or takes it out again. */
  private togglePick(tag: string) {
    const state = this.picking;
    if (!state) return;
    const bringer = [...state.picked].find(
      name => name !== tag && implications.impliedBy(name).includes(tag),
    );
    if (bringer !== undefined) {
      showToast(
        `${tag} comes with ${bringer}: a tag brings what it implies.`,
        'warn',
      );
      return;
    }
    if (!state.picked.delete(tag)) state.picked.add(tag);
    state.update();
  }

  /** Shows on a circle whether its tag is picked, while tags are picked. */
  private paintPick(btn: HTMLElement, tag: string) {
    const state = this.picking;
    if (!state) return;
    const isIn = state.shown.has(tag);
    // What the circle said before comes back when all are drawn anew.
    btn.className = 'grouping-tags-indicator gt-pick';
    btn.classList.toggle('gt-picked', isIn);
    btn.style.backgroundColor = '';
    btn.style.setProperty('--group-color', state.color);
    btn.removeAttribute('aria-haspopup');
    btn.removeAttribute('aria-expanded');
    btn.setAttribute('aria-pressed', String(isIn));
    btn.setAttribute(
      'aria-label',
      `${tag}: ${isIn ? 'in' : 'not in'} the group ${state.name}`,
    );
    btn.title = isIn ? `In ${state.name}` : `Add to ${state.name}`;
  }
}
