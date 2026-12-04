// A list row's ⋯ menu (task L): moves to other list pages (Resolved 31),
// and on a phone Edit / Remove as well (Resolved 43).
import {sortPages} from '../../model/order';
import {isPinned} from '../../model/record';
import {makeElement} from '../../ui/dom';
import {moveRequest, partBounds} from './move';
import type {MoveRequest} from './move';
import {pageOffset, pageSize} from './state';
import type {ListState} from './state';

/** Space between a row's ⋯ button and its menu. */
const MENU_GAP_PX = 4;

/** What a ⋯ menu entry does; a null entry is a separator. */
export interface RowAction {
  label: string;
  enabled: boolean;
  run: () => unknown;
}

/** The ⋯ menu of the list's rows; at most one is open. */
export interface RowMenu {
  /**
   * ⋯ pressed: closes the open menu; unless it was this button's, opens
   * this button's with `actions()` (nothing opens for an empty list).
   */
  toggle(button: HTMLElement, actions: () => Array<RowAction | null>): void;
  close(options?: {restoreFocus?: boolean}): void;
}

/** @return The row menu: at most one is open at a time. */
export function createRowMenu(): RowMenu {
  // --- Row menu: moves to other list pages (Resolved 31), and on a phone
  // Edit / Remove as well (Resolved 43) ---
  // The ⋯ button opens a small menu in Danbooru's popup-menu style. It
  // sits on <body>, placed under the button, so the table cannot clip it.
  // Danbooru's own menu script only binds the buttons present at load,
  // so this one is ours.

  let rowMenu: {button: HTMLElement; menu: HTMLElement} | null = null;

  /**
   * @param options Focus goes back
   *     to the ⋯ button, for Esc and Tab.
   */
  function closeRowMenu({restoreFocus = false} = {}) {
    if (!rowMenu) return;
    const {button, menu} = rowMenu;
    rowMenu = null;
    menu.remove();
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutsidePointer, true);
    window.removeEventListener('resize', onMenuResize);
    if (restoreFocus && button.isConnected) button.focus();
  }

  /**
   * @param button
   * @param actions
   */
  function toggleRowMenu(
    button: HTMLElement,
    actions: () => Array<RowAction | null>,
  ) {
    const wasOpen = rowMenu !== null && rowMenu.button === button;
    closeRowMenu();
    if (!wasOpen) openRowMenu(button, actions());
  }

  /**
   * @param button
   * @param actions
   */
  function openRowMenu(button: HTMLElement, actions: Array<RowAction | null>) {
    if (!actions.length) return;
    const menu = makeElement(
      'div',
      {
        className: 'pfp-menu',
        role: 'menu',
        'aria-label': button.getAttribute('aria-label'),
        tabindex: -1,
        onkeydown: onMenuKeydown,
      },
      actions.map(action =>
        action
          ? makeElement('button', {
              type: 'button',
              className: 'pfp-menu-item',
              role: 'menuitem',
              disabled: !action.enabled,
              text: action.label,
              onclick: action.run,
            })
          : makeElement('div', {
              className: 'pfp-menu-separator',
              role: 'separator',
            }),
      ),
    );
    document.body.appendChild(menu);
    placeRowMenu(menu, button);
    rowMenu = {button, menu};
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutsidePointer, true);
    window.addEventListener('resize', onMenuResize);
    (menuItems(menu)[0] || menu).focus();
  }

  /**
   * Under the button, right edges aligned (⋯ is the last thing in the
   * row); left edges aligned when that would leave the window (a status
   * chip under a title, B.6); above it when there is no room below.
   * @param menu
   * @param button
   */
  function placeRowMenu(menu: HTMLElement, button: HTMLElement) {
    const anchor = button.getBoundingClientRect();
    const size = menu.getBoundingClientRect();
    const fitsBelow =
      anchor.bottom + MENU_GAP_PX + size.height <= window.innerHeight;
    const fitsAbove = anchor.top - MENU_GAP_PX - size.height >= 0;
    const top =
      !fitsBelow && fitsAbove
        ? anchor.top - MENU_GAP_PX - size.height
        : anchor.bottom + MENU_GAP_PX;
    const rightAligned = anchor.right - size.width;
    const left = Math.max(
      MENU_GAP_PX,
      rightAligned >= MENU_GAP_PX ? rightAligned : anchor.left,
    );
    menu.style.top = `${top + window.scrollY}px`;
    menu.style.left = `${left + window.scrollX}px`;
  }

  /**
   * @param menu
   * @return The menu's enabled items.
   */
  function menuItems(menu: Element): HTMLElement[] {
    return [
      ...menu.querySelectorAll<HTMLElement>('.pfp-menu-item:not(:disabled)'),
    ];
  }

  function onMenuKeydown(event: KeyboardEvent) {
    // Keep Danbooru's shortcuts and ours (q, Shift+B, ...) out of it.
    event.stopPropagation();
    const items = menuItems(event.currentTarget as Element);
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (i: number) => {
      if (items.length) items[(i + items.length) % items.length].focus();
    };
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      closeRowMenu({restoreFocus: true});
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusAt(index + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusAt(index < 0 ? -1 : index - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusAt(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusAt(-1);
    }
  }

  function onOutsidePointer(event: Event) {
    if (
      !rowMenu ||
      rowMenu.menu.contains(event.target as Node) ||
      rowMenu.button.contains(event.target as Node)
    ) {
      return;
    }
    closeRowMenu();
  }

  function onMenuResize() {
    closeRowMenu();
  }

  return {toggle: toggleRowMenu, close: closeRowMenu};
}

/**
 * The ⋯ menu's moves for a row, as in Resolved 31, with one place up or
 * down first (final review R47: without a drag there was no small
 * step); null entries are separators.
 * @param state
 * @param id
 * @param send Runs a move: from, to and the toast text.
 */
export function moveActions(
  state: ListState,
  id: string,
  send: (request: MoveRequest, from: number, done: string) => unknown,
): Array<RowAction | null> {
  const ordered = sortPages(state.pages, 'custom', 'asc');
  const from = ordered.findIndex(page => page.id === id);
  if (from < 0) return [];
  // Moves stay within the row's part, pinned or not (Resolved 52).
  const {start, end} = partBounds(ordered, from);
  const offset = pageOffset(state);
  const action = (
    label: string,
    enabled: boolean,
    to: number,
    done: string,
  ): RowAction => ({
    label,
    enabled,
    run: () =>
      send(
        moveRequest(
          ordered.map(page => page.id),
          from,
          to,
        ),
        from,
        done,
      ),
  });
  // "of list": the whole list's ends, not this page's; under the
  // pinned pages for the rest.
  const part = isPinned(ordered[from]) ? 'pinned pages' : 'list';
  return [
    action('Move up', from > start, from - 1, 'Moved up.'),
    action('Move down', from < end, from + 1, 'Moved down.'),
    null,
    action(
      'Move to previous list page',
      offset - 1 >= start,
      offset - 1,
      `Moved to list page ${state.pageNumber - 1}.`,
    ),
    action(
      'Move to next list page',
      offset + pageSize() <= end,
      offset + pageSize(),
      `Moved to list page ${state.pageNumber + 1}.`,
    ),
    null,
    action(
      `Move to top of ${part}`,
      from > start,
      start,
      `Moved to the top of the ${part}.`,
    ),
    action(
      `Move to bottom of ${part}`,
      from < end,
      end,
      `Moved to the bottom of the ${part}.`,
    ),
  ];
}
