// The list page's view: filter, sort, selection, paginator, row menu and
// the pointer drag (phase 2, T2.4 #10; PLAN D5, D8).
import {LOG_PREFIX, SORT_MODES, SWIPE_START_PX} from '../../config';
import type {SortDir, SortMode} from '../../config';
import {openableUrl} from '../../model/latest';
import {filterPages, sortPages} from '../../model/order';
import {isPinned} from '../../model/record';
import type {ActiveRecord} from '../../model/record';
import {classify, toSitePath} from '../../model/url';
import type {User} from '../../model/user';
import {notifyPagesChanged} from '../../registry';
import {
  deletePage,
  deletePages,
  listPages,
  setPagePinned,
} from '../../storage/pages';
import {
  describeError,
  isMobileLayout,
  makeElement,
  prefersReducedMotion,
} from '../../ui/dom';
import {makeIcon, makeSelectBox} from '../../ui/icons';
import {countOf} from '../../ui/text';
import {showToast} from '../../ui/toast';
import {defaultOrder, emptyListMessage, rememberOrder} from '../order';
import {openSaveDialog} from '../save-dialog';
import {listPageHref, pageNumberFromUrl} from './address';
import {movePage} from './move';

/** Rows per list page (Resolved 30). */
const PAGE_SIZE = 20;
/** Page numbers shown either side of the current one, as on Danbooru. */
const PAGER_WINDOW = 4;
/** Distance from the viewport edge that scrolls the page while dragging. */
const DRAG_EDGE_PX = 48;
const DRAG_SCROLL_PX = 12;
/**
 * How long a finger or pen rests on ≡ before its row lifts. Moving sooner
 * scrolls the page instead, so a swipe that happens to start on ≡ is not a
 * drag (user request, 2026-12-02). The mouse drags at once.
 */
const DRAG_HOLD_MS = 250;
/** A little longer than the 150ms slide transition in GLOBAL_CSS. */
const SETTLE_MS = 170;
/** Space between a row's ⋯ button and its menu. */
const MENU_GAP_PX = 4;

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

/** A row being moved: where every row sits, and where this one goes. */
interface MoveStart {
  row: HTMLElement;
  slots: Array<{row: HTMLElement; top: number; height: number}>;
  from: number;
  to: number;
  min: number;
  max: number;
}

/** A row lifted by the pointer (see startDrag). */
interface Move extends MoveStart {
  dragging: boolean;
  pointerId: number;
  startY: number;
  y: number;
  frame: number;
}

/** What a ⋯ menu entry does; a null entry is a separator. */
interface RowAction {
  label: string;
  enabled: boolean;
  run: () => unknown;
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
  let pages: ActiveRecord[] = [];
  /** Whether `pages` holds the stored list yet. */
  let loaded = false;
  let {mode, dir}: {mode: SortMode; dir: SortDir} = defaultOrder();
  let query = '';
  /** The list page shown, 1-based; kept in the address as ?page=. */
  let pageNumber = pageNumberFromUrl();
  /** Row drag in progress; null when none. */
  let move: Move | null = null;
  /** A finger resting on ≡ until DRAG_HOLD_MS lifts its row; or null. */
  let hold: {
    pointerId: number;
    x: number;
    y: number;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  /** Set while a move is being written, so moves never overlap. */
  let committing = false;
  /**
   * Ids of the rows ticked for removal: rows on view, or every match
   * once "Select all N" is pressed, which the line above the table then
   * says, so nothing unseen is removed unannounced (Resolved 32, 54).
   */
  const selected = new Set<string>();
  /** The count line's text while nothing is selected. */
  let countText = '';
  // Selecting across list pages, as Gmail does (Resolved 54): ticking
  // the select-all box on one page of a longer list offers "Select all
  // N" (`offerAll`); pressing it fills `selected` with every row the
  // filter matches, on any page (`allMatching`). Unticking any row goes
  // back to this page's ticks, so no selection is ever out of sight
  // without the line above the table saying so.
  let allMatching = false;
  let offerAll = false;
  /** Ids of every row the filter matches. */
  let matchIds: string[] = [];

  const sortSelect = makeElement(
    'select',
    {
      id: 'pfp-sort',
      className: 'pfp-sort',
      onchange: () => {
        // The options are SORT_MODES' values.
        mode = sortSelect.value as SortMode;
        dir = SORT_MODES.find(({value}) => value === mode)!.dir;
        rememberOrder(mode, dir);
        resetPage();
      },
    },
    SORT_MODES.map(({value, label}) =>
      makeElement('option', {value, text: label}),
    ),
  );
  sortSelect.value = mode;
  const dirButton = makeElement('button', {
    type: 'button',
    className: 'pfp-sort-dir',
    onclick: () => {
      dir = dir === 'asc' ? 'desc' : 'asc';
      rememberOrder(mode, dir);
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
      query = filterInput.value;
      resetPage();
    },
  });
  // Only the box itself selects: the line around it (the phone's "Select
  // all" and the count across the whole width) is no label, so a tap
  // meant for the list does not tick every row (user request, 2026-12-02).
  const selectAll = makeElement('input', {
    type: 'checkbox',
    className: 'pfp-select-all',
    'aria-label': 'Select all',
    onchange: () => {
      allMatching = false;
      if (selectAll.checked) {
        for (const row of tableRows()) selected.add(row.dataset.id!);
        offerAll = matchIds.length > tableRows().length;
      } else {
        selected.clear();
        offerAll = false;
      }
      updateSelection();
    },
  });
  // Desktop: "6 items", then "2 items selected". Phone (Resolved 50):
  // "Select all" by the box and the count at the line's end, "2 / 6"
  // while rows are ticked.
  const countWide = makeElement('span', {className: 'pfp-count-wide'});
  const countNarrow = makeElement('span', {className: 'pfp-count-narrow'});
  const countLabel = makeElement('span', {className: 'pfp-summary-text'}, [
    countWide,
    countNarrow,
  ]);
  const bulkActions = makeElement('span', {className: 'pfp-bulk-actions'}, [
    makeElement('button', {
      type: 'button',
      className: 'pfp-remove-selected button-outline-danger',
      text: 'Remove selected',
      onclick: removeSelected,
    }),
    makeElement('button', {
      type: 'button',
      className: 'pfp-clear-selection',
      text: 'Clear',
      onclick: () => {
        selected.clear();
        allMatching = false;
        offerAll = false;
        updateSelection();
      },
    }),
  ]);
  // Under the count line: "All 20 on this page are selected. Select all
  // 37 matching items", then "All 37 matching items are selected."
  const selectEveryMatch = makeElement('button', {
    type: 'button',
    className: 'pfp-link-button',
    onclick: () => {
      selected.clear();
      for (const id of matchIds) selected.add(id);
      allMatching = true;
      offerAll = false;
      updateSelection();
    },
  });
  const bannerText = makeElement('span');
  const selectBanner = makeElement(
    'p',
    {
      className: 'pfp-select-banner',
      hidden: true,
    },
    [bannerText, ' ', selectEveryMatch],
  );
  // Beside the select-all box, the count; with rows ticked it turns into
  // "N items selected" and the bulk actions show.
  const summary = makeElement('div', {className: 'pfp-summary'}, [
    makeElement('span', {className: 'pfp-select-all-line'}, [
      makeSelectBox(selectAll),
      makeElement('span', {
        className: 'pfp-select-all-text',
        text: 'Select all',
      }),
      countLabel,
    ]),
    bulkActions,
  ]);
  const content = makeElement('div', {className: 'pfp-list'});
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
    summary,
    selectBanner,
    content,
  ]);

  /** Back to the first page after the sort or filter changed. */
  function resetPage() {
    pageNumber = 1;
    history.replaceState(history.state, '', listPageHref(1));
    render();
  }

  /**
   * A paginator click: one history step per page, like Danbooru's own
   * page links, and back to the top as a page load would be.
   * @param n
   */
  function goToPage(n: number) {
    pageNumber = n;
    history.pushState(null, '', listPageHref(n));
    render();
    window.scrollTo(0, 0);
  }

  /**
   * The paginator's ellipsis: asks for a page number, as Danbooru does,
   * and turns to it; a number past either end goes to that end, and
   * anything that is not a number does nothing.
   * @param last
   */
  function jumpToPage(last: number) {
    const answer = window.prompt(`Jump to page (1–${last}):`);
    if (answer === null) return;
    const n = Number.parseInt(answer.trim(), 10);
    if (!Number.isFinite(n)) return;
    const target = Math.min(Math.max(n, 1), last);
    if (target !== pageNumber) goToPage(target);
  }

  function showPageFromUrl() {
    const next = pageNumberFromUrl();
    // Back from the phone drawer's own history entry (Resolved 46) keeps
    // the address, and the list as it is.
    if (next === pageNumber) return;
    pageNumber = next;
    if (!move) render();
  }

  /** The q key: straight to typing a filter, caret at the end. */
  function focusFilter() {
    filterInput.focus();
    const end = filterInput.value.length;
    filterInput.setSelectionRange(end, end);
  }

  async function reload() {
    try {
      pages = await listPages(user.id);
    } catch (err) {
      console.error(LOG_PREFIX, err);
      content.replaceChildren(
        makeElement('p', {
          className: 'pfp-page-message',
          text: describeError(err),
        }),
      );
      return;
    }
    loaded = true;
    if (!move) render();
  }

  function render() {
    // The rows it belongs to are about to be replaced.
    closeRowMenu();
    const draggable = canMoveRows();
    const matches = filterPages(sortPages(pages, mode, dir), query);
    const lastPage = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
    // Past the end (an old address, or rows removed meanwhile): show the
    // last page. Only once loaded, or the empty first render would lose
    // the page asked for.
    if (loaded && pageNumber > lastPage) {
      pageNumber = lastPage;
      history.replaceState(history.state, '', listPageHref(pageNumber));
    }
    const offset = (pageNumber - 1) * PAGE_SIZE;
    const shown = matches.slice(offset, offset + PAGE_SIZE);
    dirButton.disabled = mode === 'custom';
    dirButton.textContent = dir === 'asc' ? '↑' : '↓';
    dirButton.setAttribute(
      'aria-label',
      dir === 'asc' ? 'Ascending order' : 'Descending order',
    );
    // "items", not "pages": the paginator below has pages of its own.
    const total = `${pages.length} ${pages.length === 1 ? 'item' : 'items'}`;
    countText =
      matches.length === pages.length ? total : `${matches.length} of ${total}`;
    // Every match stays selected across turned pages and orders, until
    // the matches themselves change (a filter, a removal). Otherwise a
    // turned page, new filter or removal takes rows out of view, and
    // their ticks go with them.
    matchIds = matches.map(page => page.id);
    if (
      allMatching &&
      (selected.size !== matchIds.length ||
        !matchIds.every(id => selected.has(id)))
    ) {
      allMatching = false;
    }
    if (!allMatching) {
      offerAll = false;
      const shownIds = new Set(shown.map(page => page.id));
      for (const id of selected) {
        if (!shownIds.has(id)) selected.delete(id);
      }
    }

    if (!shown.length) {
      content.replaceChildren(
        makeElement('p', {
          className: 'pfp-page-message',
          text: pages.length
            ? 'No pages match the filter.'
            : emptyListMessage(),
        }),
      );
      updateSelection();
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
    content.replaceChildren(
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
      makePager(pageNumber, lastPage),
    );
    updateSelection();
  }

  /**
   * Syncs the ticks, the select-all box and the count line with
   * `selected`.
   */
  function updateSelection() {
    const rows = tableRows();
    let onPage = 0;
    for (const row of rows) {
      const ticked = selected.has(row.dataset.id!);
      if (ticked) onPage++;
      row.classList.toggle('pfp-row-selected', ticked);
      row.querySelector<HTMLInputElement>('.pfp-select')!.checked = ticked;
    }
    const count = selected.size;
    selectAll.disabled = rows.length === 0;
    selectAll.checked = onPage > 0 && onPage === rows.length;
    selectAll.indeterminate = onPage > 0 && onPage < rows.length;
    countWide.textContent = !count
      ? countText
      : `${allMatching ? 'All ' : ''}${countOf(count, 'item')} selected`;
    countNarrow.textContent = !count
      ? countText
      : `${count} / ${allMatching ? matchIds.length : rows.length}`;
    bulkActions.hidden = count === 0;
    summary.classList.toggle('pfp-has-selection', count > 0);
    // The line that offers, then confirms, every match (Resolved 54).
    const what = query.trim() ? 'matching item' : 'item';
    const offering =
      !allMatching &&
      offerAll &&
      rows.length > 0 &&
      onPage === rows.length &&
      matchIds.length > rows.length;
    selectBanner.hidden = !allMatching && !offering;
    selectEveryMatch.hidden = !offering;
    if (allMatching) {
      // prettier-ignore
      bannerText.textContent =
          `All ${countOf(count, what)} are selected, on every page.`;
    } else if (offering) {
      bannerText.textContent =
        `All ${rows.length} on this page are ` + 'selected.';
      // prettier-ignore
      selectEveryMatch.textContent =
          `Select all ${countOf(matchIds.length, what)}`;
    }
  }

  async function removeSelected() {
    const ids = [...selected];
    if (!ids.length) return;
    // Say how many are out of sight (Resolved 54).
    const visible = new Set(tableRows().map(row => row.dataset.id));
    const elsewhere = ids.filter(id => !visible.has(id)).length;
    const more = !elsewhere
      ? ''
      : ` ${elsewhere} of them ${elsewhere === 1 ? 'is' : 'are'} on ` +
        'other list pages.';
    if (
      !window.confirm(
        `Remove ${countOf(ids.length, 'item')} from ` +
          `Favorite Pages?${more}`,
      )
    ) {
      return;
    }
    try {
      const count = await deletePages(user.id, ids);
      showToast(`Removed ${countOf(count, 'item')}.`);
    } catch (err) {
      console.error(LOG_PREFIX, err);
      showToast(describeError(err), {error: true});
    }
    selected.clear();
    allMatching = false;
    offerAll = false;
    notifyPagesChanged();
  }

  /**
   * Danbooru's numbered paginator with its own classes, so it looks the
   * same in every theme: arrows, the first and last page, PAGER_WINDOW
   * pages either side of the current one and an ellipsis for each gap.
   * Phones show only the first, current and last page (desktop-only /
   * mobile-only), as on Danbooru. An ellipsis asks for a page to jump to,
   * as Danbooru's does (paginator_component.js), but turns the page in
   * place instead of loading it again.
   * @param current
   * @param last
   */
  function makePager(current: number, last: number): HTMLElement {
    const left = Math.max(2, current - PAGER_WINDOW);
    const right = Math.min(last - 1, current + PAGER_WINDOW);
    const gap = (mobileOnly: boolean) =>
      makeElement(
        'button',
        {
          type: 'button',
          className: mobileOnly
            ? 'paginator-ellipsis mobile-only'
            : 'paginator-ellipsis',
          'aria-label': 'Jump to page',
          title: 'Jump to page',
          onclick: (event: Event) => {
            // Danbooru's own handler sits on the document for the same class
            // and would load the page again: this one answers instead.
            event.preventDefault();
            event.stopPropagation();
            jumpToPage(last);
          },
        },
        [makeIcon('more')],
      );
    const number = (n: number) => {
      if (n === current) {
        return makeElement('span', {
          className: 'paginator-current font-bold',
          'aria-current': 'page',
          text: String(n),
        });
      }
      const edge = n === 1 || n === last;
      return makePageLink(
        n,
        edge ? 'paginator-page' : 'paginator-page desktop-only',
        String(n),
      );
    };
    const arrow = (n: number, name: 'prev' | 'next', label: string) =>
      n >= 1 && n <= last
        ? makePageLink(n, `paginator-${name}`, makeIcon(name), label)
        : makeElement('span', {className: `paginator-${name}`}, [
            makeIcon(name),
          ]);

    const items = [arrow(current - 1, 'prev', 'Previous page'), number(1)];
    if (left === 2 && current > 2) items.push(gap(true));
    if (left > 2) items.push(gap(false));
    for (let n = left; n <= right; n++) items.push(number(n));
    if (right < last - 1) items.push(gap(false));
    if (right === last - 1 && current < last - 1) items.push(gap(true));
    if (last > 1) items.push(number(last));
    items.push(arrow(current + 1, 'next', 'Next page'));
    return makeElement(
      'div',
      {
        className:
          'paginator numbered-paginator mt-8 mb-4 space-x-2 ' +
          'flex justify-center items-center pfp-paginator',
        role: 'navigation',
        'aria-label': 'Pages',
      },
      items,
    );
  }

  /**
   * A real link, so middle-click and Ctrl+click open that page in a new
   * tab; a plain click turns the page in place.
   * @param n
   * @param className
   * @param content
   * @param label
   */
  function makePageLink(
    n: number,
    className: string,
    content: string | Node,
    label?: string,
  ): HTMLElement {
    return makeElement(
      'a',
      {
        className: className,
        href: listPageHref(n),
        'aria-label': label,
        onclick: (event: MouseEvent) => {
          if (
            event.button !== 0 ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            event.altKey
          ) {
            return;
          }
          event.preventDefault();
          goToPage(n);
        },
      },
      [content],
    );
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
    // Bars at the row's right end, next to ⋯ (Resolved 50), for dragging
    // only: out of the Tab order, as no key works on it (Resolved 59).
    const handle = draggable
      ? makeElement(
          'button',
          {
            type: 'button',
            className: 'pfp-handle',
            tabindex: -1,
            title: 'Drag to move',
            'aria-label': `Drag to move "${page.title}"`,
            onpointerdown: (event: PointerEvent) => onHandleDown(event, row),
            // A finger resting still may otherwise get the browser's menu.
            oncontextmenu: (event: Event) => {
              if (hold || move) event.preventDefault();
            },
          },
          [makeIcon('lines')],
        )
      : null;
    // Once the row has lifted, the finger's moves drag it instead of
    // scrolling the page (≡ lets vertical swipes scroll: pan-y).
    if (handle) {
      handle.addEventListener(
        'touchmove',
        event => {
          if (move && move.dragging) event.preventDefault();
        },
        {passive: false},
      );
    }
    const tick = makeElement('input', {
      type: 'checkbox',
      className: 'pfp-select',
      'aria-label': `Select "${page.title}"`,
      onchange: () => {
        if (allMatching) {
          // Out of "every match": back to the ticks on this page, so
          // nothing out of sight stays selected (Resolved 54).
          allMatching = false;
          const visible = new Set(tableRows().map(tr => tr.dataset.id));
          for (const id of selected) {
            if (!visible.has(id)) selected.delete(id);
          }
        }
        offerAll = false;
        if (tick.checked) {
          selected.add(page.id);
        } else {
          selected.delete(page.id);
        }
        updateSelection();
      },
    });
    row.append(
      makeElement('td', {className: 'pfp-col-select'}, [makeSelectBox(tick)]),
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
              toggleRowMenu(event.currentTarget as HTMLElement, page.id),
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
    if (move || committing) return;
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
    const row = tableRows().find(candidate => candidate.dataset.id === page.id);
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
    committing = true;
    let saved = true;
    try {
      const ordered = sortPages(pages, 'custom', 'asc');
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
      committing = false;
    }
    return saved;
  }

  /**
   * Rows move (drag, ⋯ moves) only in the custom order with no
   * filter: in a filtered part of the list, where a row lands among the
   * hidden ones is undefined (PLAN D8).
   */
  function canMoveRows() {
    return mode === 'custom' && !query.trim();
  }

  /**
   * Where the part a position belongs to (the pinned pages, or the rest)
   * starts and ends in the custom order (Resolved 52).
   * @param ordered Pages in custom order.
   * @param index
   * @return Inclusive positions.
   */
  function partBounds(
    ordered: ActiveRecord[],
    index: number,
  ): {start: number; end: number} {
    const pinnedCount = ordered.filter(isPinned).length;
    return isPinned(ordered[index])
      ? {start: 0, end: pinnedCount - 1}
      : {start: pinnedCount, end: ordered.length - 1};
  }

  /** @return Position of the first row shown in the order. */
  function pageOffset() {
    return (pageNumber - 1) * PAGE_SIZE;
  }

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
   * @param id The row's page id.
   */
  function toggleRowMenu(button: HTMLElement, id: string) {
    const wasOpen = rowMenu !== null && rowMenu.button === button;
    closeRowMenu();
    if (!wasOpen && !move && !committing) openRowMenu(button, id);
  }

  /**
   * Previous / next page put the row on the last / first place of that
   * page, pushing that page's row there into this one; top and bottom
   * are the ends of the whole list. The view stays on this page. The
   * phone layout hides the row's ✎ ✕, so Edit and Remove lead the menu
   * there (Resolved 43).
   * @param button
   * @param id
   */
  function openRowMenu(button: HTMLElement, id: string) {
    const page = pages.find(candidate => candidate.id === id);
    if (!page) return;
    // Closing first hands the focus back to ⋯, where the dialog (or the
    // confirm) returns it.
    const rowActions = isMobileLayout()
      ? [
          {
            label: 'Edit',
            enabled: true,
            run: () => {
              closeRowMenu({restoreFocus: true});
              void openSaveDialog({url: page.url, editable: true});
            },
          },
          {
            label: 'Remove',
            enabled: true,
            run: () => {
              closeRowMenu({restoreFocus: true});
              void removePage(page);
            },
          },
        ]
      : [];
    const moveActions = canMoveRows() ? rowMoveActions(id) : [];
    const actions =
      rowActions.length && moveActions.length
        ? [...rowActions, null, ...moveActions]
        : [...rowActions, ...moveActions];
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
   * The ⋯ menu's moves for a row, as in Resolved 31; null entries are
   * separators.
   * @param id
   */
  function rowMoveActions(id: string): Array<RowAction | null> {
    const ordered = sortPages(pages, 'custom', 'asc');
    const from = ordered.findIndex(page => page.id === id);
    if (from < 0) return [];
    // Moves stay within the row's part, pinned or not (Resolved 52).
    const {start, end} = partBounds(ordered, from);
    const offset = pageOffset();
    const action = (
      label: string,
      enabled: boolean,
      to: number,
      done: string,
    ): RowAction => ({
      label,
      enabled,
      run: () => sendRow(from, to, done),
    });
    // "of list": the whole list's ends, not this page's; under the
    // pinned pages for the rest.
    const part = isPinned(ordered[from]) ? 'pinned pages' : 'list';
    return [
      action(
        'Move to previous page',
        offset - 1 >= start,
        offset - 1,
        `Moved to page ${pageNumber - 1}.`,
      ),
      action(
        'Move to next page',
        offset + PAGE_SIZE <= end,
        offset + PAGE_SIZE,
        `Moved to page ${pageNumber + 1}.`,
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

  /**
   * Under the button, right edges aligned (the button is the last thing
   * in the row); above it when there is no room below.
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
    const left = Math.max(MENU_GAP_PX, anchor.right - size.width);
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

  /**
   * Runs a menu move, then hands the keyboard to the row that took the
   * moved row's place on this page.
   * @param from
   * @param to
   * @param done Toast text.
   */
  async function sendRow(from: number, to: number, done: string) {
    const place = from - pageOffset();
    closeRowMenu();
    if (move || committing) return;
    if (await commitMove(from, to)) showToast(done);
    const rows = tableRows();
    const row = rows[Math.min(place, rows.length - 1)];
    const next = row && row.querySelector<HTMLElement>('.pfp-row-menu-button');
    if (next) next.focus({preventScroll: true});
  }

  // --- Moving rows (PLAN D8-2, D8-3, Resolved 22) ---
  // A move lifts the row and slides it with transforms only; the DOM
  // order stays put until the row has settled into its gap, and then
  // changes in the same frame the transforms are cleared, so nothing
  // jumps. Row positions are taken once, in page coordinates, so they
  // stay valid while the page auto-scrolls.

  function tableRows() {
    return [...content.querySelectorAll<HTMLElement>('tbody > tr.pfp-row')];
  }

  /**
   * Lifts `row` and records where every row sits.
   * @param row
   * @return The move: row, slots, from, to.
   */
  function beginMove(row: HTMLElement): MoveStart {
    const rows = tableRows();
    const scrollTop = window.scrollY;
    const slots = rows.map(candidate => {
      const rect = candidate.getBoundingClientRect();
      return {row: candidate, top: rect.top + scrollTop, height: rect.height};
    });
    const table = content.querySelector('table');
    if (table) table.classList.add('pfp-table-sorting');
    row.classList.add('pfp-row-dragging');
    const from = rows.indexOf(row);
    // The rows of its own part (pinned or not) it may move among.
    const pinned = row.classList.contains('pfp-row-pinned');
    const own = rows.map(
      candidate => candidate.classList.contains('pfp-row-pinned') === pinned,
    );
    return {
      row,
      slots,
      from,
      to: from,
      min: own.indexOf(true),
      max: own.lastIndexOf(true),
    };
  }

  /**
   * Slides the neighbours to open a gap at `move.to`.
   * @param move
   * @return Offset that puts the moved row into the gap.
   */
  function layoutMove(move: MoveStart): number {
    const self = move.slots[move.from];
    move.slots.forEach((slot, i) => {
      let shift = 0;
      if (move.from < i && i <= move.to) shift = -self.height;
      if (move.to <= i && i < move.from) shift = self.height;
      if (i !== move.from) {
        slot.row.style.transform = shift ? `translateY(${shift}px)` : '';
      }
    });
    const target = move.slots[move.to];
    const top =
      move.to > move.from
        ? target.top + target.height - self.height
        : target.top;
    return top - self.top;
  }

  /**
   * Animates the moved row into its gap (or home, when `to` equals
   * `from`), then commits the DOM order.
   * @param move
   * @param onDone
   */
  function settleMove(move: MoveStart, onDone: () => void) {
    const offset = layoutMove(move);
    move.row.classList.add('pfp-row-settling');
    move.row.style.transform = offset ? `translateY(${offset}px)` : '';
    setTimeout(
      () => {
        finishMove(move);
        onDone();
      },
      prefersReducedMotion() ? 0 : SETTLE_MS,
    );
  }

  function finishMove(move: MoveStart) {
    // Dropping the transition class first means clearing the transforms
    // below cannot animate.
    const table = content.querySelector('table');
    if (table) table.classList.remove('pfp-table-sorting');
    for (const {row} of move.slots) row.style.transform = '';
    move.row.classList.remove('pfp-row-dragging', 'pfp-row-settling');
    if (move.to !== move.from && move.row.isConnected) {
      const rows = move.slots.map(({row}) => row);
      rows.splice(move.from, 1);
      rows.splice(move.to, 0, move.row);
      move.row.parentNode!.append(...rows);
    }
  }

  // Pointer Events cover mouse, touch and pen with one code path. The
  // mouse lifts a row as soon as ≡ is pressed. A finger or pen must rest
  // on ≡ for DRAG_HOLD_MS first: ≡ lets vertical swipes scroll the page
  // (touch-action: pan-y), so one that moves sooner, or that the browser
  // takes for a scroll (pointercancel), is left to scroll; once the row
  // has lifted, ≡'s touchmove listener keeps the page still. The lifted
  // row follows the pointer; the gap opens where its centre has passed a
  // neighbour's midpoint. Dragging is the only way to move a row a place
  // or two; the arrow keys on the handle were dropped as too many steps to
  // reach (Resolved 59), and the ⋯ menu takes rows to other list pages or
  // to either end.

  /**
   * @param event A press on ≡.
   * @param row
   */
  function onHandleDown(event: PointerEvent, row: HTMLElement) {
    if (move || committing || hold || event.button !== 0) return;
    const handle = event.currentTarget as Element;
    if (event.pointerType === 'mouse') {
      event.preventDefault();
      startDrag(row, handle, event.pointerId, event.clientY);
      return;
    }
    hold = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      timer: setTimeout(() => {
        const {pointerId, y} = hold!;
        endHold();
        startDrag(row, handle, pointerId, y);
      }, DRAG_HOLD_MS),
    };
    document.addEventListener('pointermove', onHoldMove);
    document.addEventListener('pointerup', endHold);
    document.addEventListener('pointercancel', endHold);
  }

  /** A finger that wanders off ≡ before the row lifts is scrolling. */
  function onHoldMove(event: PointerEvent) {
    if (!hold || event.pointerId !== hold.pointerId) return;
    if (
      Math.hypot(event.clientX - hold.x, event.clientY - hold.y) >
      SWIPE_START_PX
    ) {
      endHold();
      return;
    }
    hold.y = event.clientY;
  }

  /** Lets go of a waiting hold: lifted, released early, or scrolling. */
  function endHold() {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold = null;
    document.removeEventListener('pointermove', onHoldMove);
    document.removeEventListener('pointerup', endHold);
    document.removeEventListener('pointercancel', endHold);
  }

  /**
   * Lifts `row`. Drags stay within the list page shown.
   * @param row
   * @param handle Its ≡, which takes the pointer.
   * @param pointerId
   * @param clientY Where the pointer is now.
   */
  function startDrag(
    row: HTMLElement,
    handle: Element,
    pointerId: number,
    clientY: number,
  ) {
    if (move || committing || !row.isConnected) return;
    try {
      handle.setPointerCapture(pointerId);
    } catch {
      // Not supported: the document listeners below still see the moves.
    }
    // The fields Move adds to MoveStart are set right below.
    move = beginMove(row) as Move;
    Object.assign(move, {
      dragging: true,
      pointerId,
      startY: clientY + window.scrollY,
      y: clientY,
      frame: 0,
    });
    document.addEventListener('pointermove', onDragMove);
    document.addEventListener('pointerup', onDragEnd);
    document.addEventListener('pointercancel', cancelDrag);
    document.addEventListener('keydown', onDragKeydown, true);
    move!.frame = requestAnimationFrame(autoScroll);
  }

  function trackPointer() {
    const self = move!.slots[move!.from];
    const offset = move!.y + window.scrollY - move!.startY;
    const centre = self.top + self.height / 2 + offset;
    let to = move!.from;
    move!.slots.forEach((slot, i) => {
      const middle = slot.top + slot.height / 2;
      if (i > move!.from && middle < centre) to = Math.max(to, i);
      if (i < move!.from && middle > centre) to = Math.min(to, i);
    });
    move!.to = Math.min(Math.max(to, move!.min), move!.max);
    layoutMove(move!);
    move!.row.style.transform = `translateY(${offset}px)`;
  }

  function isDragEvent(event: PointerEvent): boolean {
    return move !== null && move.dragging && event.pointerId === move.pointerId;
  }

  function onDragMove(event: PointerEvent) {
    if (!isDragEvent(event)) return;
    move!.y = event.clientY;
    trackPointer();
  }

  function autoScroll() {
    if (!move || !move.dragging) return;
    if (move.y < DRAG_EDGE_PX) {
      window.scrollBy(0, -DRAG_SCROLL_PX);
      trackPointer();
    } else if (move.y > window.innerHeight - DRAG_EDGE_PX) {
      window.scrollBy(0, DRAG_SCROLL_PX);
      trackPointer();
    }
    move.frame = requestAnimationFrame(autoScroll);
  }

  function releasePointer() {
    document.removeEventListener('pointermove', onDragMove);
    document.removeEventListener('pointerup', onDragEnd);
    document.removeEventListener('pointercancel', cancelDrag);
    document.removeEventListener('keydown', onDragKeydown, true);
    cancelAnimationFrame(move!.frame);
    move!.dragging = false;
  }

  function onDragEnd(event: PointerEvent) {
    if (!isDragEvent(event)) return;
    releasePointer();
    const {from, to} = move!;
    const offset = pageOffset();
    settleMove(move!, () => {
      move = null;
      if (from !== to) void commitMove(offset + from, offset + to);
    });
  }

  /** Pointer cancelled or Esc: every row slides back home. */
  function cancelDrag() {
    if (!move || !move.dragging) return;
    releasePointer();
    move.to = move.from;
    settleMove(move, () => {
      move = null;
    });
  }

  function onDragKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    cancelDrag();
  }

  render();
  return {
    element,
    reload,
    focusFilter,
    showPageFromUrl,
    closeMenu: closeRowMenu,
  };
}
