import {groupColors} from './colors';
import {implications, withImplied, withoutImplied} from './core/implications';
import {readTagCategories, sortGroupTags} from './core/tag-sorter';
import {getPostTagData, savePostTagData} from './db';
import {GROUP_NAME, emptyGroups} from './parser';
import {getPostId, detectDarkTheme, showToast} from './utils';

/**
 * SidebarInjector
 *
 * Injects "Bottle Cap" style visual indicators into the sidebar tag list.
 * Allows users to quickly view and manage groups without entering the "Edit" mode.
 *
 * **Features**:
 * - **Caps**: Shows a colored circle for single groups, or a stacked indicator for multiple groups.
 * - **Ghost Buttons**: Shows a transparent button on hover for ungrouped tags to allow quick creation.
 * - **Pill Menu**: Clicking a cap opens a floating menu to toggle groups or create new ones.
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

  /** A name shown to the right of a circle of the menu. */
  private createMenuLabel(): HTMLElement {
    const isDark = detectDarkTheme();
    const label = document.createElement('div');
    label.className = 'grouping-tags-menu-label';
    Object.assign(label.style, {
      backgroundColor: isDark ? 'rgba(0,0,0,0.9)' : 'rgba(255,255,255,0.9)',
      color: isDark ? '#fff' : '#000',
      border: `1px solid ${isDark ? '#555' : '#ddd'}`,
    });
    return label;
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

    const isDark = detectDarkTheme();
    const menu = document.createElement('div');
    menu.className = 'grouping-tags-menu';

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
      this.closeMenu = null;
      this.markMenuButton(null);

      // Exit Animation
      menu.style.opacity = '0';
      menu.style.transform = 'scaleY(0)';

      // Wait for transition to end before removing
      setTimeout(() => {
        menu.remove();
      }, 300); // Matches CSS transition duration (0.3s)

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
      if (!menu.contains(e.target as Node)) void saveAndClose();
    };
    // Delay adding listener to prevent immediate triggering by the current click
    setTimeout(
      () => document.addEventListener('click', outsideClickListener),
      0,
    );

    // Style: Floating Pill
    Object.assign(menu.style, {
      position: 'absolute',
      zIndex: '1000',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      backgroundColor: isDark ? '#222' : '#eee',
      borderRadius: '10px',
      padding: '4px',
      boxShadow: '0 2px 8px rgba(0,0,0,0.5)',
      border: `1px solid ${isDark ? '#444' : '#ccc'}`, // Added Border
      // Ensure tooltips can show outside
      overflow: 'visible',

      // Animation Initial State
      opacity: '0',
      transform: 'scaleY(0)',
      transformOrigin: 'top center',
      // Smoother easing and slightly longer duration
      transition:
        'opacity 0.3s ease, transform 0.3s cubic-bezier(0.4, 0.0, 0.2, 1)',
    });

    // Trigger Entry Animation (Next Frame)
    requestAnimationFrame(() => {
      menu.style.opacity = '1';
      menu.style.transform = 'scaleY(1)';
    });

    // 1. Collapse Button (Top) - Acts as "Done/Save"
    const collapseBtn = document.createElement('div');
    collapseBtn.textContent = '⌃'; // Up Arrow
    collapseBtn.title = 'Save & Close';
    Object.assign(collapseBtn.style, {
      cursor: 'pointer',
      fontSize: '12px',
      marginBottom: '4px',
      color: isDark ? '#ccc' : '#555',
      userSelect: 'none',
      lineHeight: '1',
      textAlign: 'center',
      width: '100%',
    });
    collapseBtn.onclick = e => {
      e.stopPropagation();
      void saveAndClose(); // Trigger Batch Save
    };
    menu.appendChild(collapseBtn);

    // 2. Group List
    const allGroupNames = Object.keys(this.allGroups).sort();
    const shouldScroll = allGroupNames.length > 5;

    // Container for groups (Scrollable if needed)
    const listContainer = document.createElement('div');
    Object.assign(listContainer.style, {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      width: shouldScroll ? '18px' : '100%',
    });

    if (shouldScroll) {
      listContainer.classList.add('grouping-tags-scroll-container');
    }

    // One label for all circles, outside their list: a list that scrolls cuts
    // off what stands beside it.
    const nameLabel = this.createMenuLabel();
    const hideName = () => {
      nameLabel.style.opacity = '0';
    };
    listContainer.addEventListener('scroll', hideName);

    const colors = this.colors();
    allGroupNames.forEach(gName => {
      const wrapper = document.createElement('div');

      const circle = document.createElement('div');
      const color = colors.get(gName)!;

      // Helper to update circle style based on state
      const updateCircleStyle = () => {
        const isActive = selectedGroups.has(gName);
        Object.assign(circle.style, {
          width: '16px',
          height: '16px',
          borderRadius: '50%',
          marginBottom: '4px',
          cursor: 'pointer',
          backgroundColor: isActive ? color : 'transparent',
          border: `2px solid ${color}`, // Explicit color
          boxSizing: 'border-box',
          transition: 'transform 0.1s, background-color 0.2s',
          transform: isActive ? 'scale(1.1)' : 'scale(1)',
          flexShrink: '0', // Prevent shrinking in flex container
        });
      };

      updateCircleStyle();

      circle.onmouseenter = () => {
        nameLabel.textContent = gName;
        const middle = circle.getBoundingClientRect();
        nameLabel.style.top = `${
          middle.top + middle.height / 2 - menu.getBoundingClientRect().top
        }px`;
        nameLabel.style.opacity = '1';
      };
      circle.onmouseleave = hideName;

      // CLICK HANDLER: Local toggle only
      circle.onclick = e => {
        e.preventDefault();
        e.stopPropagation();
        // Toggle Local State
        if (selectedGroups.has(gName)) {
          selectedGroups.delete(gName);
        } else {
          selectedGroups.add(gName);
        }
        updateCircleStyle();
      };

      wrapper.appendChild(circle);
      listContainer.appendChild(wrapper);
    });

    menu.appendChild(listContainer);
    menu.appendChild(nameLabel);

    // 3. Add Group Button (+)
    const addWrapper = document.createElement('div');
    addWrapper.style.position = 'relative';

    const addBtn = document.createElement('div');
    addBtn.textContent = '+';
    Object.assign(addBtn.style, {
      width: '16px',
      height: '16px',
      borderRadius: '50%',
      // marginBottom: '4px', // Removed margin for last item
      cursor: 'pointer',
      backgroundColor: 'transparent',
      border: `2px solid ${isDark ? '#555' : '#aaa'}`,
      color: isDark ? '#ccc' : '#555',
      boxSizing: 'border-box',
      // Flex Center
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
      // textAlign: 'center', // Removed in favor of flex
      // lineHeight: '13px', // Removed in favor of flex
      fontSize: '14px',
      fontWeight: 'bold',
      transition: 'background-color 0.2s, color 0.2s',
    });

    // Tooltip / Input Area
    const addLabel = this.createMenuLabel();
    addLabel.textContent = 'New Group';

    addBtn.onmouseenter = () => {
      if (addLabel.tagName === 'DIV') addLabel.style.opacity = '1';
    };
    addBtn.onmouseleave = () => {
      if (addLabel.tagName === 'DIV') addLabel.style.opacity = '0';
    };

    addBtn.onclick = e => {
      e.stopPropagation();

      // Switch to Input Mode
      addBtn.style.display = 'none';

      const input = document.createElement('input');
      Object.assign(input.style, {
        position: 'absolute',
        // Input replaces the label position
        left: '24px',
        top: '50%',
        transform: 'translateY(-50%)',
        width: '100px',
        fontSize: '11px',
        padding: '2px',
        borderRadius: '4px',
        border: `1px solid ${isDark ? '#888' : '#ccc'}`,
        backgroundColor: isDark ? '#333' : '#fff',
        color: isDark ? '#fff' : '#000',
        zIndex: '1002',
      });

      // Show a preview circle that changes color as you type
      addBtn.style.display = 'block';
      addBtn.textContent = ''; // Clear '+'
      addBtn.style.border = '2px solid transparent'; // Reset border for color preview?

      // Function to update preview color
      const updatePreview = () => {
        const val = input.value.trim();
        const color = val
          ? this.colors(val).get(val)!
          : isDark
            ? '#555'
            : '#aaa';
        addBtn.style.backgroundColor = val ? color : 'transparent';
        addBtn.style.border = `2px solid ${val ? color : isDark ? '#555' : '#aaa'}`;
      };

      input.oninput = updatePreview;

      input.onkeydown = async ev => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          ev.stopPropagation();
          const newName = input.value.trim();
          if (newName) {
            // STRICT VALIDATION: Same as parser regex
            // Only allow letters, numbers, underscores, and hyphens.
            if (!GROUP_NAME.test(newName)) {
              showToast(
                "Invalid Name: Spaces are not allowed. Use '_' instead.",
                'error',
              );
              // Shake effect?
              input.style.borderColor = '#d32f2f';
              setTimeout(() => {
                input.style.borderColor = isDark ? '#888' : '#ccc';
              }, 500);
              return;
            }

            // Create & Select
            if (!this.allGroups[newName]) {
              this.allGroups[newName] = [];
            }

            // DO NOT push tagName here. Let saveAndClose detect the change.
            // if (!this.allGroups[newName].includes(tagName)) {
            //    this.allGroups[newName].push(tagName);
            // }

            // Add to local selection just in case we continue editing
            selectedGroups.add(newName);

            // Save immediately (User expectation: Enter -> Save)
            // Trigger batch save logic
            await saveAndClose();
          }
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          // Just revert child
          if (input.parentNode === addWrapper) {
            addWrapper.replaceChild(addLabel, input);
          }
          // Reset Button Style
          addBtn.textContent = '+';
          addBtn.style.backgroundColor = 'transparent';
          addBtn.style.border = `2px solid ${isDark ? '#555' : '#aaa'}`;
          addBtn.style.display = 'flex'; // Restore Flex centering
        }
      };

      // Prevent menu closing on click inside input
      input.onclick = ev => ev.stopPropagation();

      addWrapper.replaceChild(input, addLabel);
      input.focus();
    };

    addWrapper.appendChild(addBtn);
    addWrapper.appendChild(addLabel);
    menu.appendChild(addWrapper);

    // On the body, so that no list of the page cuts it off.
    document.body.appendChild(menu);
    menu.style.width = '20px';

    // Under the circle, which stays in sight to show whose menu it is. Over it
    // when the screen ends below.
    const gap = 5;
    const circle = btn.getBoundingClientRect();
    const height = menu.offsetHeight + gap;
    const isOver =
      circle.bottom + height > window.innerHeight && circle.top > height;
    const top = isOver ? circle.top - height : circle.bottom + gap;
    const left = circle.left + circle.width / 2 - menu.offsetWidth / 2;
    menu.style.top = `${top + window.scrollY}px`;
    menu.style.left = `${Math.max(0, left) + window.scrollX}px`;
    if (isOver) menu.style.transformOrigin = 'bottom center';
  }
}
