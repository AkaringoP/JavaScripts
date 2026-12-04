// The list page's view: filter, sort and the table of rows (phase 2,
// T2.4 #10; PLAN D5, D8). The selection, paginator, row menu and pointer
// drag are modules of their own around a shared state object (task L).
import {
  FILTER_DELAY_FROM,
  FILTER_DELAY_MS,
  LOG_PREFIX,
  SORT_MODES,
  WATCH_LIMIT,
} from '../../config';
import type {SortMode} from '../../config';
import {openableUrl} from '../../model/latest';
import {filterPages, sortPages, splitWatched} from '../../model/order';
import {isPinned, isWatched} from '../../model/record';
import type {ActiveRecord} from '../../model/record';
import {classify, toSitePath} from '../../model/url';
import type {ListRead, PageState} from '../../model/page-state';
import {describeStatus} from '../../model/status';
import type {User} from '../../model/user';
import {WATCH_PROBLEMS, watchedNoun, watchProblem} from '../../model/watch';
import {listPageStates} from '../../storage/page-state';
import {listPages, setPagePinned} from '../../storage/pages';
import {describeError, isMobileLayout, makeElement} from '../../ui/dom';
import {makeIcon} from '../../ui/icons';
import {makeNewChip, makeStatusChips, makeUncheckedChip} from '../../ui/status';
import {countOf} from '../../ui/text';
import {showToast} from '../../ui/toast';
import {keepAliased, removeAliased, replaceAliased} from '../alias-choice';
import {emptyListMessage, rememberOrder} from '../order';
import {removeSavedPage} from '../remove-page';
import {openSaveDialog} from '../save-dialog';
import {
  cachedArtistNames,
  followNewItems,
  newItemsHref,
  toggleWatch,
} from '../watch-view';
import {wikiPageUrl} from '../wiki-alias';
import {listPageHref, pageNumberFromUrl} from './address';
import {createRowDrag} from './drag';
import {movePage, placeMove} from './move';
import type {MoveRequest} from './move';
import {makePager} from './pager';
import {createRowMenu, moveActions} from './row-menu';
import type {RowAction} from './row-menu';
import {createSelection} from './selection';
import {
  pageSize,
  canMoveRows,
  createListState,
  hasNews,
  pageOffset,
  statusOf,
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
  /** What the last reload read. */
  read: () => ListRead;
  focusFilter: () => void;
  showPageFromUrl: () => void;
  closeMenu: (options?: {restoreFocus?: boolean}) => void;
  /** Puts what the day's checks did in the line above the list. */
  showNotes: (notes: readonly string[]) => void;
}

/** One of the list page's actions (New, Export, Import, Help). */
export interface PageAction {
  text: string;
  title: string;
  run: () => void;
  /** Offered by an empty list too. */
  whenEmpty?: boolean;
  /**
   * The page's main action ("New"): a phone shows it beside the filter,
   * where Danbooru's subnav is folded into its menu (final review R43).
   * The others are a tap away in that menu (user request, 2026-12-04).
   */
  primary?: boolean;
}

/**
 * @param action
 * @param className
 * @return The action as a button.
 */
function actionButton(action: PageAction, className = ''): HTMLElement {
  return makeElement('button', {
    type: 'button',
    className,
    title: action.title,
    text: action.text,
    onclick: action.run,
  });
}

/**
 * Builds the list page: view settings, selection bar, table, paginator
 * and the drag-to-reorder logic.
 * @param user
 * @param actions The subnav's actions: a phone shows the primary one in
 *     the page too, and an empty list offers some of them.
 */
export function createListView(
  user: User,
  actions: readonly PageAction[] = [],
): ListView {
  const state = createListState(user);
  const selection = createSelection(state);
  const drag = createRowDrag(state, commitMove);
  const rowMenu = createRowMenu();

  const sortSelect = makeElement(
    'select',
    {
      id: 'pfp-sort',
      className: 'pfp-sort',
      'aria-label': 'Order',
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
  // What the order chip shows; the select lies unseen over it. Set now
  // too, so the chips have their size before the list has loaded.
  const modeLabel = () =>
    SORT_MODES.find(({value}) => value === state.mode)!.label;
  const sortLabel = makeElement('span', {
    className: 'pfp-sort-label',
    text: modeLabel(),
  });
  const dirButton = makeElement(
    'button',
    {
      type: 'button',
      className: 'pfp-sort-dir',
      disabled: state.mode === 'custom',
      onclick: () => {
        state.dir = state.dir === 'asc' ? 'desc' : 'asc';
        rememberOrder(state.mode, state.dir);
        resetPage();
      },
    },
    [makeIcon('up')],
  );
  const filterInput = makeElement('input', {
    type: 'search',
    id: 'pfp-filter',
    className: 'pfp-filter',
    'aria-label': 'Filter',
    placeholder: 'Filter by title, memo or URL',
    // Danbooru's wording for its own shortcut tooltips.
    title: 'Shortcut is q',
    oninput: () => {
      clearTimeout(filterTimer);
      const apply = () => {
        state.query = filterInput.value;
        resetPage();
      };
      if (state.pages.length <= FILTER_DELAY_FROM) apply();
      else filterTimer = setTimeout(apply, FILTER_DELAY_MS);
    },
  });
  // Feature B: only what the daily checks marked (dimmed, struck
  // through, or an alias waiting for an answer).
  const staleBox = makeElement('input', {
    type: 'checkbox',
    id: 'pfp-stale-only',
    onchange: () => {
      state.staleOnly = staleBox.checked;
      resetPage();
    },
  });
  const staleCount = makeElement('span', {className: 'pfp-stale-count'});
  // Feature C: only the watched pages whose last check found new items.
  const newBox = makeElement('input', {
    type: 'checkbox',
    id: 'pfp-new-only',
    onchange: () => {
      state.newOnly = newBox.checked;
      resetPage();
    },
  });
  const newCount = makeElement('span', {className: 'pfp-new-count'});
  /**
   * A filter chip: its checkbox, unseen but in the tab order, then what
   * shows, a tick when on and the count.
   * @param className
   * @param box
   * @param text
   * @param count
   * @param title
   */
  const filterChip = (
    className: string,
    box: HTMLInputElement,
    text: string,
    count: HTMLElement,
    title: string,
  ) =>
    makeElement('label', {className: `pfp-chip-toggle ${className}`, title}, [
      box,
      makeElement('span', {className: 'pfp-view-chip'}, [
        makeIcon('check'),
        text,
        count,
      ]),
    ]);
  const primaryAction = actions.find(action => action.primary);
  let filterTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * The pages in the order shown, kept until the list or the order
   * changes: sorting 10,000 pages on every key of the filter was most of
   * its cost (final review R36).
   */
  let sorted: {
    pages: readonly ActiveRecord[];
    mode: string;
    dir: string;
    list: ActiveRecord[];
  } | null = null;
  const sortedPages = (): ActiveRecord[] => {
    const {pages, mode, dir} = state;
    if (sorted?.pages !== pages || sorted.mode !== mode || sorted.dir !== dir) {
      sorted = {pages, mode, dir, list: sortPages(pages, mode, dir)};
    }
    return sorted.list;
  };
  /** Pages whose watch is being turned on or off. */
  const watchBusy = new Set<string>();
  /** The last reload, for what waits on the list being redrawn. */
  let reloading: Promise<void> = Promise.resolve();

  // The day's checks: what they moved and what went stale, until put
  // away (final review R42: a toast went before it was read).
  const noticeText = makeElement('span', {className: 'pfp-list-notice-text'});
  const notice = makeElement(
    'div',
    {className: 'pfp-list-notice', role: 'status', hidden: true},
    [
      noticeText,
      makeElement('button', {
        type: 'button',
        className: 'pfp-link-button',
        text: 'Dismiss',
        onclick: () => {
          notice.hidden = true;
        },
      }),
    ],
  );

  function showNotes(notes: readonly string[]) {
    if (!notes.length) return;
    noticeText.textContent = notes.join(' ');
    notice.hidden = false;
  }

  const element = makeElement('div', {className: 'pfp-page'}, [
    makeElement('h1', {text: 'Favorite Pages'}),
    makeElement('p', {
      className: 'pfp-page-owner',
      text: `Saved by ${user.name}`,
    }),
    // View settings (user request, 2026-12-04): the filter, with New
    // beside it on a phone; the order and its direction as chips; then
    // New and Stale as filter chips. Page actions are in the subnav
    // (Resolved 32).
    makeElement('div', {className: 'pfp-view-controls'}, [
      makeElement('div', {className: 'pfp-filter-row'}, [
        makeElement('span', {className: 'pfp-search'}, [
          makeIcon('search'),
          filterInput,
        ]),
        primaryAction
          ? makeElement(
              'button',
              {
                type: 'button',
                className: 'button-primary pfp-page-new',
                title: primaryAction.title,
                onclick: primaryAction.run,
              },
              [makeIcon('plus'), primaryAction.text],
            )
          : null,
      ]),
      makeElement('div', {className: 'pfp-sort-row'}, [
        makeElement('span', {className: 'pfp-sort-chip'}, [
          sortSelect,
          makeElement('span', {className: 'pfp-view-chip'}, [
            makeIcon('sort'),
            sortLabel,
            makeIcon('chevron'),
          ]),
        ]),
        dirButton,
      ]),
      makeElement(
        'div',
        {
          className: 'pfp-status-filters',
          role: 'group',
          'aria-label': 'Status',
        },
        [
          // Not "New": that is the subnav's, which adds a page (user
          // decision, 2026-12-04).
          filterChip(
            'pfp-new-only',
            newBox,
            'New items',
            newCount,
            'Only the pages marked NEW',
          ),
          filterChip(
            'pfp-stale-only',
            staleBox,
            'Stale',
            staleCount,
            'Only the pages that need a look',
          ),
        ],
      ),
    ]),
    notice,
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

  function reload(): Promise<void> {
    reloading = load();
    return reloading;
  }

  async function load() {
    try {
      const [pages, states, artistNames] = await Promise.all([
        listPages(user.id),
        // The list is still worth showing without them.
        listPageStates(user.id).catch(err => {
          console.warn(LOG_PREFIX, 'page states unavailable', err);
          return new Map<string, PageState>();
        }),
        cachedArtistNames(user.id),
      ]);
      state.pages = pages;
      state.statuses = new Map(
        [...states].map(([id, pageState]) => [id, describeStatus(pageState)]),
      );
      state.pageStates = states;
      state.unchecked = new Set(splitWatched(pages).over.map(page => page.id));
      state.artistNames = artistNames;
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
    const isStale = (page: ActiveRecord) => statusOf(state, page.id).stale;
    const filtered = filterPages(sortedPages(), state.query);
    const isNew = (page: ActiveRecord) => hasNews(state, page);
    const matches = filtered.filter(
      page =>
        (!state.staleOnly || isStale(page)) && (!state.newOnly || isNew(page)),
    );
    staleCount.textContent = state.pages
      .filter(isStale)
      .length.toLocaleString('en');
    newCount.textContent = state.pages
      .filter(isNew)
      .length.toLocaleString('en');
    const size = pageSize();
    const lastPage = Math.max(1, Math.ceil(matches.length / size));
    // Past the end (an old address, or rows removed meanwhile): show the
    // last page. Only once loaded, or the empty first render would lose
    // the page asked for.
    if (state.loaded && state.pageNumber > lastPage) {
      state.pageNumber = lastPage;
      history.replaceState(history.state, '', listPageHref(state.pageNumber));
    }
    const offset = (state.pageNumber - 1) * size;
    const shown = matches.slice(offset, offset + size);
    sortLabel.textContent = modeLabel();
    dirButton.disabled = state.mode === 'custom';
    dirButton.classList.toggle('pfp-sort-desc', state.dir === 'desc');
    dirButton.setAttribute(
      'aria-label',
      state.dir === 'asc' ? 'Ascending order' : 'Descending order',
    );
    // "saved pages", as everywhere; the paginator's are "list pages"
    // (final review R51).
    const total = countOf(state.pages.length, 'saved page');
    selection.setMatches(
      matches.length === state.pages.length
        ? total
        : `${matches.length.toLocaleString('en')} of ${total}`,
      matches.map(page => page.id),
      shown.map(page => page.id),
    );

    if (!shown.length) {
      const offered = state.pages.length
        ? []
        : actions.filter(action => action.whenEmpty);
      state.content.replaceChildren(
        makeElement('p', {
          className: 'pfp-page-message',
          text: state.pages.length
            ? 'No pages match the filter.'
            : emptyListMessage(),
        }),
        // Something to do from here (final review R43).
        ...(offered.length
          ? [
              makeElement(
                'p',
                {className: 'pfp-empty-actions'},
                offered.map((action, i) =>
                  actionButton(action, i === 0 ? 'button-primary' : ''),
                ),
              ),
            ]
          : []),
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
              makeElement('th', {
                className: 'pfp-col-watch',
                'aria-label': 'Watched',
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
    const status = statusOf(state, page.id);
    const row = makeElement('tr', {
      className: [
        'pfp-row',
        isPinned(page) ? 'pfp-row-pinned' : '',
        status.dim ? 'pfp-row-dim' : '',
        status.strike ? 'pfp-row-strike' : '',
      ]
        .filter(Boolean)
        .join(' '),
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
        makeStatusChips(
          status,
          button => rowMenu.toggle(button, () => aliasActions(page, true)),
          watchChips(page),
        ),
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
      // Feature C: the bell, beside the pin and apart from it.
      makeElement('td', {className: 'pfp-col-watch'}, [makeWatchButton(page)]),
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

  /**
   * A watched page's labels: NEW, a link to only its new items, while its
   * last check found some; "Not checked" past the first WATCH_LIMIT. A
   * saved forum topic's: NEW while Danbooru has it as unread (its title
   * opens it).
   * @param page
   */
  function watchChips(page: ActiveRecord): HTMLElement[] {
    if (!isWatched(page)) {
      return hasNews(state, page) ? [makeNewChip(watchedNoun(page.url))] : [];
    }
    const chips: HTMLElement[] = [];
    if (hasNews(state, page)) {
      const href = newItemsHref(
        page.url,
        state.pageStates.get(page.id)?.watch,
        state.artistNames,
      );
      chips.push(
        makeNewChip(
          watchedNoun(page.url),
          href,
          href ? followNewItems(user, page) : undefined,
        ),
      );
    }
    if (state.unchecked.has(page.id)) {
      chips.push(makeUncheckedChip(WATCH_LIMIT));
    }
    return chips;
  }

  /**
   * The bell of a page that can be watched (feature C), filled while it
   * is. A post search, list or wiki page that cannot be watched gets a
   * faint one that says why; other kinds of page get none.
   * @param page
   */
  function makeWatchButton(page: ActiveRecord): HTMLElement | null {
    const problem = watchProblem(page.url);
    if (problem === WATCH_PROBLEMS.notList) return null;
    const noun = watchedNoun(page.url);
    const on = isWatched(page);
    const busy = watchBusy.has(page.id);
    return makeElement(
      'button',
      {
        type: 'button',
        className: 'pfp-icon-button pfp-watch',
        title: problem
          ? `Cannot be watched: ${problem}`
          : on
            ? state.unchecked.has(page.id)
              ? `Watched for new ${noun}, but not checked: more than ` +
                `${WATCH_LIMIT} pages are watched`
              : `Watching for new ${noun}`
            : `Watch for new ${noun}`,
        'aria-label': problem
          ? `Cannot watch "${page.title}": ${problem}`
          : `Watch "${page.title}" for new ${noun}`,
        'aria-pressed': problem ? null : String(on),
        'aria-disabled': problem ? 'true' : null,
        'aria-busy': busy ? 'true' : null,
        onclick: () => {
          if (problem) {
            showToast(problem);
          } else {
            void toggleRowWatch(page);
          }
        },
      },
      [makeIcon('bell')],
    );
  }

  /**
   * The bell: watching on (which asks Danbooru) or off. The keyboard
   * stays on the row's bell once the list is redrawn.
   * @param page
   */
  async function toggleRowWatch(page: ActiveRecord): Promise<void> {
    if (watchBusy.has(page.id)) return;
    watchBusy.add(page.id);
    for (const row of tableRows(state)) {
      if (row.dataset.id === page.id) {
        row.querySelector('.pfp-watch')?.setAttribute('aria-busy', 'true');
      }
    }
    try {
      // Re-reads the list, with every other view of it.
      await toggleWatch(user, page);
    } finally {
      watchBusy.delete(page.id);
    }
    await reloading;
    const row = tableRows(state).find(
      candidate => candidate.dataset.id === page.id,
    );
    const bell = row && row.querySelector<HTMLElement>('.pfp-watch');
    if (bell && document.activeElement === document.body) {
      bell.focus({preventScroll: true});
    }
  }

  async function removePage(page: ActiveRecord): Promise<void> {
    await removeSavedPage(user.id, page);
  }

  /**
   * Saves a move on the list as it is now, then re-reads the list (also
   * when nothing was saved, which puts the rows back where the stored
   * order has them). A row stays within its part, pinned or not
   * (Resolved 52). The move names its page and where it goes by id: a
   * list read again meanwhile moves that page or none (final review R19).
   * @param request
   * @return Whether the move was saved.
   */
  async function commitMove(request: MoveRequest): Promise<boolean> {
    state.committing = true;
    let saved = true;
    try {
      const place = placeMove(sortPages(state.pages, 'custom', 'asc'), request);
      if (place) {
        await movePage(user.id, place.group, place.from, place.to);
      } else {
        saved = false;
        showToast('The list changed meanwhile, so the page was not moved.');
      }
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
    // Remove is there already on a phone.
    const groups = [aliasActions(page, !rowActions.length), rowActions, moves];
    return groups
      .filter(group => group.length)
      .flatMap((group, i) => (i ? [null, ...group] : group));
  }

  /**
   * The answers to an alias the page's tag waits for, if it does (B.6):
   * the ALIASED chip's menu, and the first part of ⋯.
   * @param page
   * @param withRemove
   */
  function aliasActions(page: ActiveRecord, withRemove: boolean): RowAction[] {
    const to = statusOf(state, page.id).alias;
    if (!to) return [];
    const aliased = {page, to};
    const target = wikiPageUrl(to);
    const taken = !target || state.pages.some(other => other.url === target);
    const answer = (label: string, run: () => unknown): RowAction => ({
      label,
      enabled: true,
      run: () => {
        rowMenu.close({restoreFocus: true});
        void run();
      },
    });
    return [
      taken
        ? {label: `Replace: ${to} is saved already`, enabled: false, run() {}}
        : answer(`Replace with ${to}`, async () => {
            const done = await replaceAliased(user.id, aliased);
            if (done === 'moved') showToast(`Moved to ${to}.`);
            if (done === 'taken') showToast(`${to} is saved already.`);
          }),
      answer('Keep as it is', async () => {
        if ((await keepAliased(user.id, aliased)) === 'kept') {
          showToast('Kept. Not asked again unless the alias changes.');
        }
      }),
      ...(withRemove
        ? [answer('Remove', () => removeAliased(user.id, aliased))]
        : []),
    ];
  }

  /**
   * Runs a menu move, then hands the keyboard to the row that took the
   * moved row's place on this page.
   * @param request
   * @param from The row's position in the whole custom order.
   * @param done Toast text.
   */
  async function sendRow(request: MoveRequest, from: number, done: string) {
    const place = from - pageOffset(state);
    rowMenu.close();
    if (drag.isMoving() || state.committing) return;
    if (await commitMove(request)) showToast(done);
    const rows = tableRows(state);
    const row = rows[Math.min(place, rows.length - 1)];
    const next = row && row.querySelector<HTMLElement>('.pfp-row-menu-button');
    if (next) next.focus({preventScroll: true});
  }

  render();
  return {
    element,
    reload,
    read: () => ({pages: state.pages, states: state.pageStates}),
    focusFilter,
    showPageFromUrl,
    closeMenu: rowMenu.close,
    showNotes,
  };
}
