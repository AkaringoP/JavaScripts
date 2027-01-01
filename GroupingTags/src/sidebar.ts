import {groupColors} from './colors';
import {implications, withImplied, withoutImplied} from './core/implications';
import {readTagCategories, sortGroupTags} from './core/tag-sorter';
import {getPostTagData, savePostTagData} from './db';
import {GROUP_NAME, emptyGroups} from './parser';
import {getPostId, detectDarkTheme, showToast} from './utils';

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

/**
 * SidebarInjector
 *
 * Injects "Bottle Cap" style visual indicators into the sidebar tag list.
 * Allows users to quickly view and manage groups without entering the "Edit" mode.
 *
 * **Features**:
 * - **Caps**: Shows a colored circle for single groups, or a stacked indicator for multiple groups.
 * - **Ghost Buttons**: Shows a transparent button on hover for ungrouped tags to allow quick creation.
 * - **Menu**: Clicking a cap opens a menu with the names of the groups, to toggle them or to make a new one.
 * - **Animations**: Smooth expand/collapse effects for the menu.
 */
export class SidebarInjector {
  private checkEnabled: () => boolean;

  constructor(checkEnabled: () => boolean) {
    this.checkEnabled = checkEnabled;
    void this.init();
  }

  private allGroups: {[key: string]: string[]} = emptyGroups();

  private async init() {
    if (!this.checkEnabled()) return;

    const postId = getPostId();
    if (!postId) return;

    try {
      const data = await getPostTagData(postId);
      this.allGroups = Object.assign(emptyGroups(), data?.groups);
      // Always inject indicators, even if empty (to show Ghost buttons for creation)
      this.injectIndicators(this.allGroups);
    } catch (e) {
      console.error('GroupingTags: Failed to load sidebar data', e);
    }
  }

  private injectIndicators(groups: {[key: string]: string[]}) {
    // Reverse map: tag -> group[]
    const tagToGroups = emptyGroups();
    for (const [groupName, tags] of Object.entries(groups)) {
      tags.forEach(tag => {
        if (!tagToGroups[tag]) tagToGroups[tag] = [];
        tagToGroups[tag].push(groupName);
      });
    }

    // --- VIEW SWITCHER UI ---
    // Insert at the very top of #tag-list to ensure visibility
    const tagListContainer = document.querySelector('#tag-list');

    if (
      tagListContainer &&
      !document.querySelector('.grouping-tags-view-switch')
    ) {
      const switchContainer = document.createElement('div');
      switchContainer.className = 'grouping-tags-view-switch';
      // Create Dropdown
      const select = document.createElement('select');
      select.style.backgroundColor = detectDarkTheme() ? '#333' : '#fff';
      select.style.color = detectDarkTheme() ? '#fff' : '#000';

      const optDefault = document.createElement('option');
      optDefault.value = 'default';
      optDefault.textContent = 'View: Default';

      const optGroups = document.createElement('option');
      optGroups.value = 'groups';
      optGroups.textContent = 'View: Groups';

      select.appendChild(optDefault);
      select.appendChild(optGroups);

      select.addEventListener('change', () => {
        const mode = select.value;
        if (mode === 'groups') {
          this.renderGroupView(groups);
        } else {
          this.renderDefaultView();
        }
      });

      switchContainer.appendChild(select);

      // Prepend to top
      if (tagListContainer.firstChild) {
        tagListContainer.insertBefore(
          switchContainer,
          tagListContainer.firstChild,
        );
      } else {
        tagListContainer.appendChild(switchContainer);
      }
    }
    // -----------------------

    // Default View Injection (Indicators)
    const colors = this.colors();
    const tags = document.querySelectorAll('li[data-tag-name]');

    tags.forEach(li => {
      const tagName = li.getAttribute('data-tag-name');
      if (!tagName) return;

      // Restrict Sidebar Indicators for Artist, Copyright, Meta
      // Danbooru classes: tag-type-1 (Artist), tag-type-3 (Copyright), tag-type-5 (Meta)
      // Allowed: tag-type-0 (General), tag-type-4 (Character)
      if (
        li.classList.contains('tag-type-1') ||
        li.classList.contains('tag-type-3') ||
        li.classList.contains('tag-type-5')
      ) {
        return;
      }

      const myGroups = tagToGroups[tagName] || [];

      // Ensure LI is positioned for absolute child
      const liEl = li as HTMLElement;
      liEl.classList.add('grouping-tags-item');
      liEl.style.position = 'relative';
      if (!liEl.style.paddingLeft || parseInt(liEl.style.paddingLeft) < 20) {
        liEl.style.paddingLeft = '20px';
      }

      this.createButton(liEl, myGroups, colors);
    });

    // If we are currently in Group View, re-render it to update changes
    const currentSelect = document.querySelector(
      '.grouping-tags-view-switch select',
    ) as HTMLSelectElement;
    if (currentSelect && currentSelect.value === 'groups') {
      this.renderGroupView(groups);
    }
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

    const container = document.getElementById('grouping-tags-custom-list');
    if (container) {
      // What is left are copies, for tags in more than one group.
      container.replaceChildren();
      container.style.display = 'none';
    }
    this.nativeSections().forEach(section => (section.style.display = ''));
  }

  private renderGroupView(groups: {[key: string]: string[]}) {
    // SAFETY: Always restore default view first to ensure all LIs are back in their original places
    // before we try to move them again.
    this.renderDefaultView();

    let container = document.getElementById('grouping-tags-custom-list');
    if (!container) {
      container = document.createElement('div');
      container.id = 'grouping-tags-custom-list';
      const first = this.nativeSections()[0];
      if (first) first.before(container);
      else document.querySelector('#tag-list')?.append(container);
    }
    container.style.display = 'block';

    const isDark = detectDarkTheme();
    const allTags = new Set<string>();
    const moved = new Set<string>();

    // Moves the tag's row into the list, or a copy of it when another group
    // has the row already.
    const moveOrCloneLi = (tag: string, targetUl: HTMLElement): boolean => {
      const row = document.querySelector<HTMLElement>(
        `#tag-list li[data-tag-name="${CSS.escape(tag)}"]`,
      );
      if (!row?.matches('.tag-type-0, .tag-type-4')) return false;

      if (!moved.has(tag)) {
        this.originalParents.set(row, {
          parent: row.parentElement!,
          nextSibling: row.nextSibling,
        });
        targetUl.append(row);
        moved.add(tag);
        return true;
      }

      // A copy has no listeners: its circle is made anew.
      const copy = row.cloneNode(true) as HTMLElement;
      const names = Object.keys(groups).filter(g => groups[g].includes(tag));
      this.createButton(copy, names, colors);
      targetUl.append(copy);
      return true;
    };

    // 1. Render Grouped Tags
    const colors = this.colors();
    const sortedGroups = Object.keys(groups).sort();
    sortedGroups.forEach(gName => {
      const tags = groups[gName];

      // Create Section Header
      const header = document.createElement('h3');
      header.textContent = gName;
      const color = colors.get(gName)!;
      header.style.color = color;
      header.style.marginBottom = '2px';
      header.style.marginTop = '10px';
      header.style.borderBottom = `1px solid ${color}`;

      const ul = document.createElement('ul');
      ul.className = 'general-tag-list'; // Styling

      let count = 0;
      tags.forEach(tag => {
        allTags.add(tag);
        if (moveOrCloneLi(tag, ul)) count++;
      });

      // Only append if group has visible tags (Character/General)
      if (count > 0) {
        container.appendChild(header);
        container.appendChild(ul);
      }
    });

    // 2. Render Ungrouped Tags
    const ungroupedHeader = document.createElement('h3');
    ungroupedHeader.textContent = 'Ungrouped';
    ungroupedHeader.style.color = isDark ? '#aaa' : '#555';
    ungroupedHeader.style.marginBottom = '2px';
    ungroupedHeader.style.marginTop = '10px';
    ungroupedHeader.style.borderBottom = '1px solid #777';

    const ulUngrouped = document.createElement('ul');
    ulUngrouped.className = 'general-tag-list';

    let ungroupedCount = 0;
    const allLis = document.querySelectorAll('li[data-tag-name]');
    allLis.forEach(li => {
      const tagName = li.getAttribute('data-tag-name');
      if (tagName && !allTags.has(tagName)) {
        // Try moving (will only move if 0 or 4)
        if (moveOrCloneLi(tagName, ulUngrouped)) ungroupedCount++;
      }
    });

    if (ungroupedCount > 0) {
      container.appendChild(ungroupedHeader);
      container.appendChild(ulUngrouped);
    }

    // 3. Hide the lists just emptied, with their headings
    this.nativeSections().forEach(section => (section.style.display = 'none'));
  }

  /** The color of each group of the post, and of one more about to be made. */
  private colors(newName?: string): Map<string, string> {
    const names = Object.keys(this.allGroups);
    if (newName) names.push(newName);
    return groupColors(names, detectDarkTheme());
  }

  private createButton(
    li: HTMLElement,
    groupNames: string[],
    colors: Map<string, string>,
  ) {
    const existing = li.querySelector('.grouping-tags-indicator');
    if (existing) {
      existing.remove();
    }

    // Find the insertion point (The '?' link)
    // Usually .wiki-link, or the first 'a' that is NOT .search-tag
    let targetLink = li.querySelector('a.wiki-link') as HTMLElement;

    // Fallback: search-tag is the tag name, we want the one BEFORE it.
    if (!targetLink) {
      const searchTag = li.querySelector('a.search-tag');
      if (
        searchTag &&
        searchTag.previousElementSibling &&
        searchTag.previousElementSibling.tagName === 'A'
      ) {
        targetLink = searchTag.previousElementSibling as HTMLElement;
      }
    }

    // If still not found, fallback to search-tag (but user requested left of ?)
    if (!targetLink) {
      targetLink = li.querySelector('a.search-tag') as HTMLElement;
    }

    if (!targetLink) return;

    const btn = document.createElement('span');
    btn.className = 'grouping-tags-indicator';

    const count = groupNames.length;
    const isMulti = count > 1;
    const isDark = detectDarkTheme();

    if (count === 0) {
      // No Group -> Ghost Button
      btn.classList.add('gt-ghost');
      btn.title = 'No Group (Click to add?)'; // Potential future feature
      // No color needed, handled by CSS
    } else if (isMulti) {
      // White (Dark) or Black (Light)
      btn.classList.add('gt-multi');
      btn.title = `Groups: ${groupNames.join(', ')}`;
      btn.style.backgroundColor = isDark ? '#fff' : '#000';
    } else {
      // Single Cap
      btn.style.backgroundColor = colors.get(groupNames[0])!;
      btn.title = `Group: ${groupNames[0]}`;
      btn.classList.add('gt-single');
    }

    // Since we are using absolute positioning on the LI, we just append content.
    // But for accessibility/DOM order, appending at start is fine.
    // Actually, just append it. Position takes care of visual.
    li.insertBefore(btn, li.firstChild);
    // Another menu's save draws the circles anew while this one's is open.
    if (existing && existing === this.menuButton) this.markMenuButton(btn);

    // Add Click Listener for Grouping UI
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      // We need the tag name to know what we are modifying
      // "data-tag-name" is on the li element
      const tagName = li.getAttribute('data-tag-name');
      if (tagName) {
        this.toggleGroupMenu(btn, tagName);
      }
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
    return {row, circle, label};
  }

  /**
   * The line that makes a new group: a click turns its text into a field.
   *
   * @param onName Called with a valid name.
   */
  private createNewGroupRow(onName: (name: string) => void): NewGroupRow {
    const {row, circle, label} = this.createMenuRow('New Group', 'Space');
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
      input.focus();
    };
    const reset = () => {
      input.value = '';
      input.replaceWith(label);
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
    btn?.classList.add('gt-active');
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
    menu.classList.toggle('gt-dark', detectDarkTheme());

    // Local State for Batch Operations
    const selectedGroups = new Set<string>();
    Object.keys(this.allGroups).forEach(gName => {
      if (this.allGroups[gName].includes(tagName)) {
        selectedGroups.add(gName);
      }
    });

    const selectedBefore = new Set(selectedGroups);
    // Asked now, so that the answer is there when the menu closes.
    const postTags = readTagCategories();
    const implicationsReady = implications.load(postTags.keys());

    // Function: Save & Close
    const saveAndClose = async () => {
      // Remove listener to prevent double fire
      document.removeEventListener('click', outsideClickListener);
      document.removeEventListener('keydown', onKeyDown, true);
      this.closeMenu = null;
      this.markMenuButton(null);

      menu.classList.remove('gt-open');

      // Wait for transition to end before removing
      setTimeout(() => {
        menu.remove();
      }, 300); // As long as the transition of .grouping-tags-menu

      await implicationsReady;

      // Compare & Apply Changes. With the menu as it opened, not with the
      // groups: another menu may have changed these since.
      let changed = false;
      Object.keys(this.allGroups).forEach(gName => {
        const isSelected = selectedGroups.has(gName);
        const wasSelected = selectedBefore.has(gName);

        if (isSelected && !wasSelected) {
          this.allGroups[gName] = withImplied(
            this.allGroups[gName],
            tagName,
            implications.impliedBy(tagName),
            postTags,
          );
          changed = true;
        } else if (!isSelected && wasSelected) {
          this.allGroups[gName] = withoutImplied(
            this.allGroups[gName],
            tagName,
            tag => implications.impliedBy(tag),
          );
          changed = true;
        }
      });

      if (changed) {
        // Sort before saving
        const postId = getPostId();
        if (postId) {
          sortGroupTags(this.allGroups, readTagCategories());
          await savePostTagData({
            postId: postId,
            updatedAt: Date.now(),
            isImported: false,
            groups: this.allGroups,
          });
        }
        // Refresh UI
        this.injectIndicators(this.allGroups);

        // Dispatch Event to notify Main Script
        window.dispatchEvent(new CustomEvent('grouping-tags-db-update'));
      }
    };

    this.closeMenu = () => void saveAndClose();

    // A click on a circle does not get here: it closes the menu itself.
    const outsideClickListener = (e: MouseEvent) => {
      // The path, as the click may have taken its target out of the menu: the
      // text of the last line becomes a field.
      if (!e.composedPath().includes(menu)) void saveAndClose();
    };
    // Delay adding listener to prevent immediate triggering by the current click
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

    const newGroup = this.createNewGroupRow(name => {
      this.allGroups[name] ??= [];
      selectedGroups.add(name);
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
    const isOver =
      circle.bottom + height > window.innerHeight && circle.top > height;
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
    if (isOver) menu.style.transformOrigin = 'bottom left';
  }
}
