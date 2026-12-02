// The list page's view: filter, sort and the table of rows (phase 2,
// T2.4 #10; PLAN D5, D8). The selection, paginator, row menu and pointer
// drag are modules of their own around a shared state object (task L).
import {LOG_PREFIX, SORT_MODES} from '../../config';
import type {SortMode} from '../../config';
import {openableUrl} from '../../model/latest';
import {filterPages, sortPages} from '../../model/order';
import {isPinned} from '../../model/record';
import type {ActiveRecord} from '../../model/record';
import {classify, toSitePath} from '../../model/url';
import type {User} from '../../model/user';
import {notifyPagesChanged} from '../../registry';
import {deletePage, listPages, setPagePinned} from '../../storage/pages';
import {describeError, isMobileLayout, makeElement} from '../../ui/dom';
import {makeIcon} from '../../ui/icons';
import {showToast} from '../../ui/toast';
import {emptyListMessage, rememberOrder} from '../order';
import {openSaveDialog} from '../save-dialog';
import {listPageHref, pageNumberFromUrl} from './address';
import {createRowDrag} from './drag';
import {movePage, partBounds} from './move';
import {makePager} from './pager';
import {createRowMenu, moveActions} from './row-menu';
import type {RowAction} from './row-menu';
import {createSelection} from './selection';
import {
  PAGE_SIZE,
  canMoveRows,
  createListState,
  pageOffset,
  tableRows,
} from './state';

/**
 * @param ms
 * @return A <time> showing the date, full time on hover.
 */
function makeDate(ms: number): HTMLElement {
  const date = new Date(ms);
  return makeElement('time', {
    datetime: date.toISOString(),
    title: date.toLocaleString(),
    text: date.toLocaleDateString(),
  });
}

/** The list view's handle for the page around it. */
export interface ListView {
  element: HTMLElement;
  reload: () => Promise<void>;
  focusFilter: () => void;
  showPageFromUrl: () => void;
  closeMenu: (options?: {restoreFocus?: boolean}) => void;
}

/**
 * Builds the list page: view settings, selection bar, table, paginator
 * and the drag-to-reorder logic.
 * @param user
 */
export function createListView(user: User): ListView {
  const state = createListState(user);
  const selection = createSelection(state);
  const drag = createRowDrag(state, commitMove);
  const rowMenu = createRowMenu();

  const sortSelect = makeElement(
    'select',
    {
      id: 'pfp-sort',
      className: 'pfp-sort',
      onchange: () => {
        // The options are SORT_MODES' values.
        state.mode = sortSelect.value as SortMode;
        state.dir = SORT_MODES.find(({value}) => value === state.mode)!.dir;
        rememberOrder(state.mode, state.dir);
        resetPage();
      },
    },
    SORT_MODES.map(({value, label}) =>
      makeElement('option', {value, text: label}),
    ),
  );
  sortSelect.value = state.mode;
  const dirButton = makeElement('button', {
    type: 'button',
    className: 'pfp-sort-dir',
    onclick: () => {
      state.dir = state.dir === 'asc' ? 'desc' : 'asc';
      rememberOrder(state.mode, state.dir);
      resetPage();
    },
  });
  const filterInput = makeElement('input', {
    type: 'search',
    id: 'pfp-filter',
    className: 'pfp-filter',
    placeholder: 'Title, memo or URL',
    // Danbooru's wording for its own shortcut tooltips.
    title: 'Shortcut is q',
    oninput: () => {
      state.query = filterInput.value;
      resetPage();
    },
  });
  const controlLabel = (control: HTMLElement, text: string) =>
    makeElement('label', {
      className: 'pfp-control-label',
      for: control.id,
      text,
    });

  const element = makeElement('div', {className: 'pfp-page'}, [
    makeElement('h1', {text: 'Favorite Pages'}),
    makeElement('p', {
      className: 'pfp-page-owner',
      text: `Saved by ${user.name}`,
    }),
    // View settings, laid out like Danbooru's search forms: bold labels
    // in a column, one control per line. Page actions ("New") are in
    // the subnav instead (Resolved 32).
    makeElement('div', {className: 'pfp-view-controls'}, [
      controlLabel(filterInput, 'Filter'),
      filterInput,
      controlLabel(sortSelect, 'Order'),
      makeElement('div', {className: 'pfp-sort-row'}, [sortSelect, dirButton]),
    ]),
    selection.summary,
    selection.banner,
    state.content,
  ]);

  /** Back to the first page after the sort or filter changed. */
  function resetPage() {
    state.pageNumber = 1;
    history.replaceState(history.state, '', listPageHref(1));
    render();
  }

  /**
   * A paginator click: one history step per page, like Danbooru's own
   * page links, and back to the top as a page load would be.
   * @param n
   */
  function goToPage(n: number) {
    state.pageNumber = n;
    history.pushState(null, '', listPageHref(n));
    render();
    window.scrollTo(0, 0);
  }

  function showPageFromUrl() {
    const next = pageNumberFromUrl();
    // Back from the phone drawer's own history entry (Resolved 46) keeps
    // the address, and the list as it is.
    if (next === state.pageNumber) return;
    state.pageNumber = next;
    if (!drag.isMoving()) render();
  }

  /** The q key: straight to typing a filter, caret at the end. */
  function focusFilter() {
    filterInput.focus();
    const end = filterInput.value.length;
    filterInput.setSelectionRange(end, end);
  }

  async function reload() {
    try {
      state.pages = await listPages(user.id);
    } catch (err) {
      console.error(LOG_PREFIX, err);
      state.content.replaceChildren(
        makeElement('p', {
          className: 'pfp-page-message',
          text: describeError(err),
        }),
      );
      return;
    }
    state.loaded = true;
    if (!drag.isMoving()) render();
  }

  function render() {
    // The rows it belongs to are about to be replaced.
    rowMenu.close();
    const draggable = canMoveRows(state);
    const matches = filterPages(
      sortPages(state.pages, state.mode, state.dir),
      state.query,
    );
    const lastPage = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
    // Past the end (an old address, or rows removed meanwhile): show the
    // last page. Only once loaded, or the empty first render would lose
    // the page asked for.
    if (state.loaded && state.pageNumber > lastPage) {
      state.pageNumber = lastPage;
      history.replaceState(history.state, '', listPageHref(state.pageNumber));
    }
    const offset = (state.pageNumber - 1) * PAGE_SIZE;
    const shown = matches.slice(offset, offset + PAGE_SIZE);
    dirButton.disabled = state.mode === 'custom';
    dirButton.textContent = state.dir === 'asc' ? '↑' : '↓';
    dirButton.setAttribute(
      'aria-label',
      state.dir === 'asc' ? 'Ascending order' : 'Descending order',
    );
    // "items", not "pages": the paginator below has pages of its own.
    const total = `${state.pages.length} ${
      state.pages.length === 1 ? 'item' : 'items'
    }`;
    selection.setMatches(
      matches.length === state.pages.length
        ? total
        : `${matches.length} of ${total}`,
      matches.map(page => page.id),
      shown.map(page => page.id),
    );

    if (!shown.length) {
      state.content.replaceChildren(
        makeElement('p', {
          className: 'pfp-page-message',
          text: state.pages.length
            ? 'No pages match the filter.'
            : emptyListMessage(),
        }),
      );
      selection.sync();
      return;
    }
    const tbody = makeElement(
      'tbody',
      {},
      shown.map(page => makeRow(page, draggable)),
    );
    const tableClass = draggable
      ? 'pfp-table pfp-table-draggable'
      : 'pfp-table';
    state.content.replaceChildren(
      makeElement(
        'table',
        {
          className: `striped ${tableClass}`,
        },
        [
          makeElement('thead', {}, [
            makeElement('tr', {}, [
              makeElement('th', {
                className: 'pfp-col-select',
                'aria-label': 'Select',
              }),
              makeElement('th', {className: 'pfp-col-title', text: 'Title'}),
              makeElement('th', {
                className: 'pfp-col-pin',
                'aria-label': 'Pinned',
              }),
              makeElement('th', {className: 'pfp-col-type', text: 'Type'}),
              makeElement('th', {className: 'pfp-col-memo', text: 'Memo'}),
              makeElement('th', {className: 'pfp-col-added', text: 'Added'}),
              makeElement('th', {
                className: 'pfp-col-actions',
                'aria-label': 'Actions',
              }),
              // The handle ends the row, as on the phone (Resolved 50).
              draggable
                ? makeElement('th', {
                    className: 'pfp-col-handle',
                    'aria-label': 'Reorder',
                  })
                : null,
            ]),
          ]),
          tbody,
        ],
      ),
      makePager(state.pageNumber, lastPage, {
        goTo: goToPage,
        jump: n => {
          if (n !== state.pageNumber) goToPage(n);
        },
      }),
    );
    selection.sync();
  }

  /**
   * @param page
   * @param draggable
   */
  function makeRow(page: ActiveRecord, draggable: boolean): HTMLElement {
    const row = makeElement('tr', {
      className: isPinned(page) ? 'pfp-row pfp-row-pinned' : 'pfp-row',
      'data-id': page.id,
      // Firefox on Android hands a tap on empty space to a button a few
      // millimetres away, which opened ⋯ from a tap beside it. With a
      // click listener of its own the row counts as tappable, so a tap
      // on its empty part stays there and does nothing.
      onclick: () => {},
    });
    const handle = draggable ? drag.makeHandle(row, page.title) : null;
    row.append(
      makeElement('td', {className: 'pfp-col-select'}, [
        selection.makeTick(page),
      ]),
      makeElement('td', {className: 'pfp-col-title'}, [
        makeElement('a', {
          href: openableUrl(page.url),
          title: page.title,
          text: page.title,
        }),
        makeElement('span', {
          className: 'pfp-row-url',
          text: toSitePath(page.url),
        }),
      ]),
      // The pin, ahead of the type: filled when pinned, a faint
      // outline offering it otherwise (Resolved 52).
      makeElement('td', {className: 'pfp-col-pin'}, [
        makeElement(
          'button',
          {
            type: 'button',
            className: 'pfp-icon-button pfp-pin',
            title: isPinned(page) ? 'Unpin' : 'Pin to top',
            'aria-label': isPinned(page)
              ? `Unpin "${page.title}"`
              : `Pin "${page.title}" to top`,
            'aria-pressed': String(isPinned(page)),
            onclick: () => togglePin(page),
          },
          [makeIcon('pin')],
        ),
      ]),
      makeElement('td', {className: 'pfp-col-type'}, [
        // Computed, not stored: records saved under older type rules
        // still show the current type (Resolved 24).
        makeElement('span', {
          className: 'pfp-chip',
          text: classify(page.url),
        }),
        // Phone only: the memo column gives way to this, which unfolds
        // the whole memo under the title (Resolved 43). Tooltips do not
        // reach a touch screen.
        page.memo
          ? makeElement(
              'button',
              {
                type: 'button',
                className: 'pfp-memo-toggle',
                'aria-expanded': 'false',
                onclick: (event: Event) => {
                  const open = row.classList.toggle('pfp-memo-open');
                  (event.currentTarget as HTMLElement).setAttribute(
                    'aria-expanded',
                    String(open),
                  );
                },
              },
              [makeIcon('memo'), 'Memo'],
            )
          : null,
      ]),
      makeElement('td', {className: 'pfp-col-memo'}, [
        // The line clamp has to sit on an inner element: table cells
        // ignore it. The tooltip shows a clamped memo in full.
        makeElement('span', {
          className: 'pfp-memo-text',
          title: page.memo || null,
          text: page.memo,
        }),
      ]),
      makeElement('td', {className: 'pfp-col-added'}, [
        makeDate(page.createdAt),
      ]),
      makeElement('td', {className: 'pfp-col-actions'}, [
        makeElement(
          'button',
          {
            type: 'button',
            className: 'pfp-icon-button pfp-edit',
            title: 'Edit',
            'aria-label': `Edit "${page.title}"`,
            onclick: () => openSaveDialog({url: page.url, editable: true}),
          },
          [makeIcon('edit')],
        ),
        makeElement(
          'button',
          {
            type: 'button',
            className: 'pfp-icon-button pfp-remove',
            title: 'Remove',
            'aria-label': `Remove "${page.title}"`,
            onclick: () => removePage(page),
          },
          [makeIcon('remove')],
        ),
        // Moves to other list pages, alongside the drag handle; on a
        // phone also Edit and Remove, so it is always there, while ✎ ✕
        // are hidden (Resolved 43).
        makeElement(
          'button',
          {
            type: 'button',
            className: draggable
              ? 'pfp-icon-button pfp-row-menu-button'
              : 'pfp-icon-button pfp-row-menu-button pfp-phone-only',
            title: 'More actions',
            'aria-label': `More actions for "${page.title}"`,
            'aria-haspopup': 'menu',
            'aria-expanded': 'false',
            onclick: (event: Event) =>
              rowMenu.toggle(event.currentTarget as HTMLElement, () =>
                menuActions(page.id),
              ),
          },
          [makeIcon('more')],
        ),
      ]),
      // Last on desktops too (Resolved 50); the phone grid places it
      // by name.
      draggable
        ? makeElement('td', {className: 'pfp-col-handle'}, [handle])
        : '',
    );
    return row;
  }

  /**
   * The pin button: pins or unpins, then the list re-reads, so the row
   * moves to where the pinned pages and the rest meet (Resolved 52).
   * @param page
   */
  async function togglePin(page: ActiveRecord): Promise<void> {
    if (drag.isMoving() || state.committing) return;
    const pinned = !isPinned(page);
    try {
      await setPagePinned(user.id, page.id, pinned);
      showToast(pinned ? 'Pinned to the top.' : 'Unpinned.');
    } catch (err) {
      console.error(LOG_PREFIX, err);
      showToast(describeError(err), {error: true});
    }
    // Nothing else on the page shows the pin, so only the list re-reads.
    await reload();
    // The row was redrawn: keep the keyboard on its pin.
    const row = tableRows(state).find(
      candidate => candidate.dataset.id === page.id,
    );
    const pinButton = row && row.querySelector<HTMLElement>('.pfp-pin');
    if (pinButton && document.activeElement === document.body) {
      pinButton.focus({preventScroll: true});
    }
  }

  async function removePage(page: ActiveRecord): Promise<void> {
    if (!window.confirm(`Remove "${page.title}" from Favorite Pages?`)) {
      return;
    }
    try {
      await deletePage(user.id, page.id);
      showToast('Removed from Favorite Pages.');
    } catch (err) {
      console.error(LOG_PREFIX, err);
      showToast(describeError(err), {error: true});
    }
    notifyPagesChanged();
  }

  /**
   * Saves a new position, then re-reads the list (also on failure, which
   * puts the rows back where the stored order has them). Positions count
   * across all list pages. A row stays within its part, pinned or not
   * (Resolved 52): `to` past the part's end stops at it.
   * @param from Position in the whole custom order.
   * @param to
   * @return Whether the move was saved.
   */
  async function commitMove(from: number, to: number): Promise<boolean> {
    state.committing = true;
    let saved = true;
    try {
      const ordered = sortPages(state.pages, 'custom', 'asc');
      const {start, end} = partBounds(ordered, from);
      const group = ordered.slice(start, end + 1);
      await movePage(
        user.id,
        group,
        from - start,
        Math.min(Math.max(to, start), end) - start,
      );
    } catch (err) {
      saved = false;
      console.error(LOG_PREFIX, err);
      showToast(describeError(err), {error: true});
    }
    try {
      await reload();
    } finally {
      state.committing = false;
    }
    return saved;
  }

  /**
   * The actions of a row's ⋯ menu; none while a move is under way.
   * Previous / next page put the row on the last / first place of that
   * page, pushing that page's row there into this one; top and bottom
   * are the ends of the whole list. The view stays on this page. The
   * phone layout hides the row's ✎ ✕, so Edit and Remove lead the menu
   * there (Resolved 43).
   * @param id The row's page id.
   */
  function menuActions(id: string): Array<RowAction | null> {
    if (drag.isMoving() || state.committing) return [];
    const page = state.pages.find(candidate => candidate.id === id);
    if (!page) return [];
    // Closing first hands the focus back to ⋯, where the dialog (or the
    // confirm) returns it.
    const rowActions = isMobileLayout()
      ? [
          {
            label: 'Edit',
            enabled: true,
            run: () => {
              rowMenu.close({restoreFocus: true});
              void openSaveDialog({url: page.url, editable: true});
            },
          },
          {
            label: 'Remove',
            enabled: true,
            run: () => {
              rowMenu.close({restoreFocus: true});
              void removePage(page);
            },
          },
        ]
      : [];
    const moves = canMoveRows(state) ? moveActions(state, id, sendRow) : [];
    return rowActions.length && moves.length
      ? [...rowActions, null, ...moves]
      : [...rowActions, ...moves];
  }

  /**
   * Runs a menu move, then hands the keyboard to the row that took the
   * moved row's place on this page.
   * @param from
   * @param to
   * @param done Toast text.
   */
  async function sendRow(from: number, to: number, done: string) {
    const place = from - pageOffset(state);
    rowMenu.close();
    if (drag.isMoving() || state.committing) return;
    if (await commitMove(from, to)) showToast(done);
    const rows = tableRows(state);
    const row = rows[Math.min(place, rows.length - 1)];
    const next = row && row.querySelector<HTMLElement>('.pfp-row-menu-button');
    if (next) next.focus({preventScroll: true});
  }

  render();
  return {
    element,
    reload,
    focusFilter,
    showPageFromUrl,
    closeMenu: rowMenu.close,
  };
}
