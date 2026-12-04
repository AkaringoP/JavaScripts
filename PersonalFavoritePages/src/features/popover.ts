// The quick-jump popover and the phone drawer (phase 2, T2.4 #9; PLAN D7).
import {
  DRAWER_SLIDE_MS,
  LIST_PATH,
  LOG_PREFIX,
  POPOVER_ID,
  POPOVER_LIMIT,
  POPOVER_LIST_ID,
  SORT_MODES,
  SWIPE_CLOSE_SHARE,
  SWIPE_FLICK_SPEED,
  SWIPE_START_PX,
} from '../config';
import type {SortMode} from '../config';
import {openableUrl} from '../model/latest';
import {filterPages, sortPages} from '../model/order';
import {showsNew, type PageState} from '../model/page-state';
import {isPinned} from '../model/record';
import type {ActiveRecord} from '../model/record';
import {describeStatus} from '../model/status';
import {classify, sanitizeUrl, toSitePath} from '../model/url';
import {getCurrentUser} from '../model/user';
import type {User} from '../model/user';
import {watchedNoun} from '../model/watch';
import {app, overlays, stateRefreshers, syncArrivals} from '../registry';
import {listPageStates} from '../storage/page-state';
import {findSavedPage, listPages} from '../storage/pages';
import {
  describeError,
  ensureStyles,
  fitToVisualViewport,
  hideOverlay,
  holdKeys,
  isOverlayOpen,
  isShown,
  keepTouches,
  makeElement,
  prefersReducedMotion,
  showOverlay,
  trapFocus,
} from '../ui/dom';
import {makeIcon} from '../ui/icons';
import {makeNewChip, makeStatusChips} from '../ui/status';
import {openHelpDialog} from './help';
import {defaultOrder, emptyListMessage, rememberOrder} from './order';
import {checkPageStates} from './page-status';
import {checkWatches} from './watch-check';
import {tokenExpiryText} from './sync/messages';
import {
  cachedArtistNames,
  isPlainClick,
  markNewItemsSeen,
  newItemsHref,
} from './watch-view';

/** One option of the panel. */
interface Entry {
  page: ActiveRecord;
  /** Where it goes. */
  href: string;
  /** In the "New" group at the top (feature C). */
  fresh: boolean;
  /** Opens only the page's new items, which reads them. */
  marks: boolean;
}

/** For pagehide and bfcache restores: never touches the history. */
export function closePopover(): void {
  if (overlays.popoverClose) overlays.popoverClose({leaveHistory: true});
}

/**
 * The list hotkey: a command-palette list of the account's pages. Typing
 * filters it, the arrow keys pick one, Enter goes there and Shift+Enter
 * opens it in a new tab. On a saved page the pick starts at that page.
 * The popover opens before the pages are read, so nothing typed in the
 * meantime reaches the page underneath.
 * @param options `drawer` slides the
 *     same list in from the right (the phone menu, Resolved 39);
 *     `focusFilter` false keeps a tap from raising the on-screen keyboard.
 * @return Whether it opened.
 */
export function openPopover({
  drawer = false,
  focusFilter = true,
}: {drawer?: boolean; focusFilter?: boolean} = {}): boolean {
  const user = getCurrentUser();
  if (!user || isOverlayOpen()) return false;
  renderPopover(user, {drawer, focusFilter});
  return true;
}

function renderPopover(
  user: User,
  {drawer, focusFilter}: {drawer: boolean; focusFilter: boolean},
): void {
  ensureStyles();
  const returnFocus = document.activeElement;
  /** In the default order; null until loaded. */
  let pages: ActiveRecord[] | null = null;
  /** The pages' stored states, by id (features B and C). */
  let states = new Map<string, PageState>();
  /** Cached artist names, for the new posts of watched artist pages. */
  let artistNames = new Map<number, string>();
  /** What is listed, in option order, and the options. */
  let shown: Entry[] = [];
  let options: HTMLElement[] = [];
  let selected = -1;
  /** The saved page being viewed, as the save button finds it. */
  let currentId: string | null = null;
  // Hover selects only when the pointer really moves, so an option that
  // keyboard scrolling slides under a resting pointer is not picked.
  let lastPointer: {x: number; y: number} | null = null;

  const filterInput = makeElement('input', {
    type: 'search',
    className: 'pfp-popover-filter',
    placeholder: 'Filter by title, memo or URL',
    autocomplete: 'off',
    spellcheck: 'false',
    role: 'combobox',
    'aria-label': 'Filter favorite pages',
    'aria-autocomplete': 'list',
    'aria-expanded': 'true',
    'aria-controls': POPOVER_LIST_ID,
    oninput: () => render(),
  });
  // The order the list is in; starts as the remembered one and follows
  // what is picked here or on the list page (Resolved 37).
  let {mode, dir} = defaultOrder();
  const sortSelect = makeElement(
    'select',
    {
      className: 'pfp-popover-sort',
      'aria-label': 'Sort by',
      onchange: () => {
        // The options are SORT_MODES values.
        mode = sortSelect.value as SortMode;
        dir = SORT_MODES.find(({value}) => value === mode)!.dir;
        applyOrder();
      },
    },
    SORT_MODES.map(({value, label}) =>
      makeElement('option', {value, text: label}),
    ),
  );
  // What the order chip shows; the select lies unseen over it, as on
  // the list page (user request, 2026-12-04).
  const sortLabel = makeElement('span', {className: 'pfp-sort-label'});
  const dirButton = makeElement(
    'button',
    {
      type: 'button',
      className: 'pfp-popover-dir pfp-sort-dir',
      onclick: () => {
        dir = dir === 'asc' ? 'desc' : 'asc';
        applyOrder();
      },
    },
    [makeIcon('up')],
  );
  const list = makeElement('div', {
    id: POPOVER_LIST_ID,
    className: 'pfp-popover-list',
    role: 'listbox',
    'aria-label': 'Favorite pages',
    onpointermove: onPointerMove,
    onclick: onOptionClick,
    onauxclick: onOptionAuxClick,
    // Options never hold the focus (the keys work from the filter); a
    // browser that focuses one anyway, e.g. for a context menu, gives it
    // straight back.
    onfocusin: () => filterInput.focus(),
  });
  const message = makeElement('p', {className: 'pfp-popover-message'});
  // Sync's token runs out within the week (feature E, E.6).
  const expiry = tokenExpiryText(user.id);
  const manage = makeElement('a', {
    className: 'pfp-popover-manage',
    href: LIST_PATH,
    text: 'Manage →',
  });
  const keyHint = (keys: string[], label: string) =>
    makeElement('span', {}, [
      ...keys.map(key => makeElement('kbd', {text: key})),
      ` ${label}`,
    ]);
  const panel = makeElement(
    'div',
    {
      className: drawer ? 'pfp-popover pfp-drawer' : 'pfp-popover',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Favorite Pages',
      // Holds the focus when the filter is left alone (opened by a tap).
      tabindex: -1,
      onkeydown: onKeydown,
      // Keeps the focus in the filter when an option or the panel itself is
      // pressed; a click on an option still follows its link.
      // (A select must get its press, or it would never open.)
      onmousedown: (event: MouseEvent) => {
        if (event.target !== filterInput && event.target !== sortSelect) {
          event.preventDefault();
        }
      },
    },
    [
      // A press takes it to the place it names (final review R51).
      ...(expiry
        ? [
            makeElement('button', {
              type: 'button',
              className: 'pfp-popover-notice',
              text: expiry,
              onclick: () => {
                close();
                void openHelpDialog({tab: 'settings', toSync: true});
              },
            }),
          ]
        : []),
      makeElement('div', {className: 'pfp-popover-bar'}, [
        makeElement('span', {className: 'pfp-search'}, [
          makeIcon('search'),
          filterInput,
        ]),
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
      list,
      message,
      makeElement('div', {className: 'pfp-popover-footer'}, [
        makeElement('span', {className: 'pfp-popover-keys'}, [
          keyHint(['↑', '↓'], 'select'),
          keyHint(['Enter'], 'open'),
          keyHint(['Shift', 'Enter'], 'new tab'),
          keyHint(['Esc'], 'close'),
        ]),
        // The drawer has no Esc key, and a tap beside it is easy to miss
        // (final review R49).
        drawer
          ? makeElement('button', {
              type: 'button',
              className: 'pfp-popover-close',
              text: 'Close',
              onclick: () => close(),
            })
          : null,
        manage,
      ]),
    ],
  );
  // Same backdrop rule as the save dialog: press and release on it.
  let pressedBackdrop = false;
  const overlay = makeElement(
    'div',
    {
      id: POPOVER_ID,
      className: drawer
        ? 'pfp-overlay pfp-popover-overlay pfp-drawer-overlay'
        : 'pfp-overlay pfp-popover-overlay',
      onpointerdown: (event: PointerEvent) => {
        pressedBackdrop = event.target === overlay;
      },
      onclick: (event: MouseEvent) => {
        if (pressedBackdrop && event.target === overlay) close();
      },
    },
    [panel],
  );

  function setMessage(text: string) {
    message.textContent = text;
    message.hidden = !text;
  }

  /**
   * Reads the pages; again, keeping the pick, when the list changed while
   * the panel is open (a check found new items, say).
   * @param again
   */
  async function load(again = false) {
    try {
      if (!again) {
        await app.settingsReady;
        ({mode, dir} = defaultOrder());
        showOrder();
      }
      const here = sanitizeUrl(location.href);
      const [saved, stored, names, current] = await Promise.all([
        listPages(user.id),
        // The panel is still worth showing without them.
        listPageStates(user.id).catch(err => {
          console.warn(LOG_PREFIX, 'page states unavailable', err);
          return new Map<string, PageState>();
        }),
        cachedArtistNames(user.id),
        here.ok
          ? findSavedPage(user.id, here.url).catch(err => {
              console.warn(LOG_PREFIX, 'current page lookup failed', err);
              return null;
            })
          : null,
      ]);
      pages = sortPages(saved, mode, dir);
      currentId = current ? current.id : null;
      states = stored;
      artistNames = names;
      // Once the list shows, with what it read: started together, the
      // two reads of 10,000 pages took 650 ms (final review R40). The
      // pages never checked here, such as those a sync brought in, as
      // the list page would (user request, 2026-12-04; the day's round
      // stays the list page's), and the watches beside them, not after:
      // a long check held NEW back (pre-release check P4). A watch whose
      // page moves meanwhile is not recorded (recordWatchCheck).
      if (!again) {
        const read = {pages: saved, states};
        void checkPageStates(user, read, 'unchecked');
        void checkWatches(user, undefined, read);
      }
    } catch (err) {
      console.error(LOG_PREFIX, err);
      setMessage(describeError(err));
      return;
    }
    render(again);
  }

  /** Whether a page shows NEW (showsNew). */
  function hasNews(page: ActiveRecord): boolean {
    return showsNew(page, states.get(page.id));
  }

  function showOrder() {
    sortSelect.value = mode;
    sortLabel.textContent = SORT_MODES.find(({value}) => value === mode)!.label;
    dirButton.disabled = mode === 'custom';
    dirButton.classList.toggle('pfp-sort-desc', dir === 'desc');
    dirButton.setAttribute(
      'aria-label',
      dir === 'asc' ? 'Ascending order' : 'Descending order',
    );
  }

  /** The order was changed here: re-sort, remember it, keep typing. */
  function applyOrder() {
    showOrder();
    rememberOrder(mode, dir);
    (focusFilter ? filterInput : panel).focus({preventScroll: true});
    if (pages === null) return;
    pages = sortPages(pages, mode, dir);
    render();
  }

  /**
   * @param keep Whether the pick stays where it is, when it is still
   *     listed.
   */
  function render(keep = false) {
    if (pages === null) return;
    const kept = keep ? shown[selected] : undefined;
    const typed = filterInput.value.trim() !== '';
    const matches = filterPages(pages, filterInput.value);
    // Feature C: while nothing is typed, the pages that show NEW come
    // first again: watched pages open only their new items, unread forum
    // topics open as saved (opening them reads them). Settings can leave
    // them in their place, with the label only (user request,
    // 2026-12-04).
    const fresh: Entry[] =
      typed || !app.settings.newFirst
        ? []
        : pages.filter(hasNews).map(page => {
            const href = newItemsHref(
              page.url,
              states.get(page.id)?.watch,
              artistNames,
            );
            return {
              page,
              href: href ?? openableUrl(page.url),
              fresh: true,
              marks: href !== null,
            };
          });
    shown = [
      ...fresh,
      ...matches.slice(0, POPOVER_LIMIT).map(page => ({
        page,
        href: openableUrl(page.url),
        fresh: false,
        marks: false,
      })),
    ];
    options = shown.map(makeOption);
    list.replaceChildren(
      ...(fresh.length
        ? [
            makeElement(
              'div',
              {
                className: 'pfp-option-group',
                role: 'group',
                'aria-label': 'New',
              },
              [
                makeElement('div', {
                  className: 'pfp-option-group-label',
                  'aria-hidden': 'true',
                  text: 'New',
                }),
                ...options.slice(0, fresh.length),
              ],
            ),
          ]
        : []),
      ...options.slice(fresh.length),
    );
    // The pin column takes room only while something is pinned.
    list.classList.toggle(
      'pfp-has-pinned',
      shown.some(entry => isPinned(entry.page)),
    );
    manage.textContent = `Manage (${pages.length.toLocaleString('en')}) →`;
    const hidden = matches.length - (shown.length - fresh.length);
    if (!pages.length) {
      setMessage(emptyListMessage());
    } else if (!matches.length) {
      setMessage('No pages match the filter.');
    } else {
      setMessage(
        hidden
          ? `…and ${hidden.toLocaleString('en')} more (refine the filter)`
          : '',
      );
    }
    const still = kept
      ? shown.findIndex(
          entry => entry.page.id === kept.page.id && entry.fresh === kept.fresh,
        )
      : -1;
    if (still >= 0) {
      select(still, false);
      return;
    }
    // The page being viewed while nothing is typed (user request,
    // 2026-12-03), else the first option.
    const here = typed
      ? -1
      : shown.findIndex(entry => !entry.fresh && entry.page.id === currentId);
    select(here >= 0 ? here : shown.length ? 0 : -1);
  }

  /**
   * Options are links, so the browser's own middle-click, Ctrl+click and
   * link preview work on them; the focus stays in the filter.
   * @param entry
   * @param index
   */
  function makeOption(entry: Entry, index: number): HTMLElement {
    const {page} = entry;
    const status = describeStatus(states.get(page.id));
    return makeElement(
      'a',
      {
        id: `${POPOVER_LIST_ID}-${index}`,
        className: [
          'pfp-option',
          status.dim ? 'pfp-option-dim' : '',
          status.strike ? 'pfp-option-strike' : '',
        ]
          .filter(Boolean)
          .join(' '),
        role: 'option',
        href: entry.href,
        tabindex: -1,
        'aria-selected': 'false',
        'aria-current': !entry.fresh && page.id === currentId ? 'page' : null,
      },
      [
        makeElement('span', {className: 'pfp-option-head'}, [
          makeElement('span', {
            className: 'pfp-option-title',
            text: page.title,
          }),
          makeElement('span', {
            className: 'pfp-chip',
            text: classify(page.url),
          }),
          // A pin for a pinned page, a blank of the same width otherwise,
          // so the chips stay in a column (Resolved 52). Last in the line,
          // so the pins line up whatever the chip's length. Pinning itself
          // is on the list page.
          isPinned(page)
            ? makeElement(
                'span',
                {
                  className: 'pfp-option-pin',
                  role: 'img',
                  'aria-label': 'Pinned',
                  title: 'Pinned',
                },
                [makeIcon('pin')],
              )
            : makeElement('span', {
                className: 'pfp-option-pin pfp-option-pin-off',
              }),
        ]),
        // The chips lead the address line, so the title keeps its room.
        // A "New" option shows the address of its new items.
        makeElement('span', {className: 'pfp-option-url'}, [
          makeStatusChips(
            status,
            undefined,
            hasNews(page) ? [makeNewChip(watchedNoun(page.url))] : [],
          ),
          toSitePath(entry.marks ? entry.href : page.url),
        ]),
        // One line, cut short; the tooltip shows it whole, as the list
        // page's does (user request, 2026-12-04).
        page.memo
          ? makeElement('span', {
              className: 'pfp-option-memo',
              title: page.memo,
              text: page.memo,
            })
          : null,
      ],
    );
  }

  /**
   * @param index -1 for none.
   * @param scroll Whether to bring the option into view.
   */
  function select(index: number, scroll = true) {
    if (options[selected]) {
      options[selected].setAttribute('aria-selected', 'false');
    }
    selected = index;
    const option = options[index];
    if (!option) {
      filterInput.removeAttribute('aria-activedescendant');
      return;
    }
    option.setAttribute('aria-selected', 'true');
    filterInput.setAttribute('aria-activedescendant', option.id);
    if (scroll) revealOption(option);
  }

  /**
   * Brings an option into view by scrolling the list alone. Not
   * scrollIntoView: that also scrolls every ancestor, and while the
   * phone drawer slides in it scrolled the overlay sideways, which made
   * the panel jump into place and then drift (Resolved 44).
   * @param option
   */
  function revealOption(option: HTMLElement) {
    const box = list.getBoundingClientRect();
    const rect = option.getBoundingClientRect();
    if (rect.top < box.top) {
      list.scrollTop -= box.top - rect.top;
    } else if (rect.bottom > box.bottom) {
      list.scrollTop += rect.bottom - box.bottom;
    }
  }

  /** @param step 1 or -1; wraps around at either end. */
  function moveSelection(step: number) {
    if (!shown.length) return;
    select((selected + step + shown.length) % shown.length);
  }

  /**
   * @param index
   * @param newTab
   */
  function go(index: number, newTab: boolean) {
    const entry = shown[index];
    if (!entry) return;
    const url = entry.href;
    if (newTab) {
      close();
      if (entry.marks) void markNewItemsSeen(user, entry.page);
      // Opened from a later task: Chromium reads the modifier keys of the
      // event being handled, and a held Shift would turn the tab into a
      // new window, as Shift+click does. The key press still counts as
      // user activation then, so the popup blocker lets it through.
      setTimeout(() => window.open(url, '_blank', 'noopener'));
    } else if (entry.marks) {
      // Read before leaving, so the leaving cannot cut the write short.
      void markNewItemsSeen(user, entry.page, {leaving: true}).then(() =>
        navigate(url),
      );
    } else {
      // Stays open until the page unloads; pagehide closes it before the
      // page can enter the bfcache.
      navigate(url);
    }
  }

  // --- Phone drawer and the back button (Resolved 46) ---
  // Opening the drawer adds a history entry for the same address, so
  // Android's Back closes the drawer instead of leaving the page. Closing
  // it any other way takes that entry away again, and a link followed from
  // the drawer takes its place, so Back never has a dead press.

  /** Whether the drawer's history entry is the current one. */
  let historyEntry = false;

  function onPopState() {
    if (!historyEntry) return;
    historyEntry = false;
    close();
  }

  function navigate(url: string) {
    if (historyEntry) {
      historyEntry = false;
      location.replace(url);
    } else {
      location.assign(url);
    }
  }

  /**
   * A plain tap on a link in the drawer (an option, Manage) navigates
   * like Enter does; new-tab clicks keep the browser's own handling.
   * @param event
   */
  function onDrawerLinkClick(event: MouseEvent) {
    const link =
      event.target instanceof Element
        ? event.target.closest<HTMLAnchorElement>('a[href]')
        : null;
    if (
      !link ||
      !historyEntry ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(link.href);
  }

  /**
   * The option tapped or clicked takes the highlight, so it shows which
   * page is opening while it loads; a finger never moves the highlight on
   * its way, as a mouse does (user request, 2026-12-02).
   * @param event
   */
  function onOptionClick(event: MouseEvent) {
    const option =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('.pfp-option')
        : null;
    if (!option) return;
    const index = options.indexOf(option);
    select(index, false);
    // A "New" option reads the page's new items as it opens them.
    if (!shown[index]?.marks || event.defaultPrevented) return;
    if (isPlainClick(event)) {
      event.preventDefault();
      go(index, false);
    } else if (event.button === 0) {
      void markNewItemsSeen(user, shown[index].page);
    }
  }

  /** A middle click opens a "New" option in a new tab: that reads it. */
  function onOptionAuxClick(event: MouseEvent) {
    const option =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('.pfp-option')
        : null;
    const entry = option ? shown[options.indexOf(option)] : undefined;
    if (entry?.marks && event.button === 1) {
      void markNewItemsSeen(user, entry.page);
    }
  }

  function onPointerMove(event: PointerEvent) {
    const {clientX: x, clientY: y} = event;
    if (lastPointer && lastPointer.x === x && lastPointer.y === y) return;
    lastPointer = {x, y};
    const option =
      event.target instanceof Element
        ? event.target.closest('.pfp-option')
        : null;
    if (option) select(options.indexOf(option as HTMLElement), false);
  }

  function onKeydown(event: KeyboardEvent) {
    // Keep Danbooru's shortcuts and our own hotkeys out of the popover.
    event.stopPropagation();
    // Enter also confirms an IME composition; that one is not ours.
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      trapFocus(event, panel);
    } else if (event.target !== filterInput) {
      return;
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveSelection(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(selected, event.shiftKey);
    }
  }

  let stopFitting = () => {};
  let stopKeys = () => {};

  /**
   * @param options `leaveHistory` is true when the
   *     page is being left: the drawer's history entry stays as it is.
   */
  function close({leaveHistory = false}: {leaveHistory?: boolean} = {}) {
    // A swipe closes once its slide ends; Back may have closed it first.
    if (!isShown(overlay)) return;
    stopFitting();
    stopKeys();
    stateRefreshers.delete(refresh);
    syncArrivals.delete(checkArrivals);
    window.removeEventListener('popstate', onPopState);
    // A swipe stopped the opening slide (`animation: none`); the
    // closing one takes over from where the drawer is.
    panel.style.removeProperty('animation');
    hideOverlay(overlay);
    overlays.popoverClose = null;
    if (historyEntry && !leaveHistory) {
      historyEntry = false;
      history.back();
    }
    if (returnFocus instanceof HTMLElement && returnFocus.isConnected) {
      returnFocus.focus({preventScroll: true});
    }
  }

  /** The list changed while the panel is open. */
  function refresh() {
    void load(true);
  }

  /** A sync brought pages in while the panel is open. */
  function checkArrivals() {
    void checkPageStates(user, undefined, 'unchecked');
  }

  setMessage('');
  showOrder();
  overlays.popoverClose = close;
  stateRefreshers.add(refresh);
  syncArrivals.add(checkArrivals);
  keepTouches(overlay);
  showOverlay(overlay, false);
  stopFitting = fitToVisualViewport(overlay);
  // Its keys stay its own when the focus has left it (final review R44).
  stopKeys = holdKeys(overlay, () => close());
  if (drawer) {
    // Still inside the tap that opened it: a history entry added without
    // a user gesture may be skipped by Back.
    history.pushState(history.state, '');
    historyEntry = true;
    window.addEventListener('popstate', onPopState);
    panel.addEventListener('click', onDrawerLinkClick);
    addSwipeToClose(panel, () => close());
  }
  (focusFilter ? filterInput : panel).focus({preventScroll: true});
  void load();
}

/**
 * Swiping the phone drawer back to the right closes it (Resolved 46).
 * The drawer follows the finger; let go past a third of its width, or
 * with a flick, and it slides out, otherwise it slides back. Up and down
 * stay the list's scroll (touch-action: pan-y), and a swipe starting in
 * the filter or the order picker is left to them.
 * @param panel
 * @param onClose
 */
function addSwipeToClose(panel: HTMLElement, onClose: () => void): void {
  let swipe: {
    id: number;
    x: number;
    y: number;
    t: number;
    dx: number;
    active: boolean;
  } | null = null;
  let leaving = false;
  let swallowClick = false;
  const settle = (transform: string, then?: () => void) => {
    panel.classList.add('pfp-drawer-settling');
    panel.style.transform = transform;
    setTimeout(
      () => {
        panel.classList.remove('pfp-drawer-settling');
        if (then) then();
      },
      prefersReducedMotion() ? 0 : DRAWER_SLIDE_MS,
    );
  };
  panel.addEventListener('pointerdown', event => {
    swallowClick = false;
    if (
      leaving ||
      event.pointerType === 'mouse' ||
      !event.isPrimary ||
      !(event.target instanceof Element) ||
      event.target.closest('input, select, textarea')
    ) {
      return;
    }
    swipe = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      t: event.timeStamp,
      dx: 0,
      active: false,
    };
  });
  panel.addEventListener('pointermove', event => {
    if (!swipe || event.pointerId !== swipe.id) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    if (!swipe.active) {
      if (Math.abs(dx) < SWIPE_START_PX && Math.abs(dy) < SWIPE_START_PX) {
        return;
      }
      // Up, down or to the left: not a close.
      if (dx <= 0 || Math.abs(dy) > Math.abs(dx)) {
        swipe = null;
        return;
      }
      swipe.active = true;
      try {
        panel.setPointerCapture(event.pointerId);
      } catch {
        // The pointer is already gone; the moves still arrive here.
      }
      // The opening slide must not fight the finger.
      panel.style.animation = 'none';
    }
    swipe.dx = Math.max(0, dx);
    panel.style.transform = `translateX(${swipe.dx}px)`;
  });
  const end = (event: PointerEvent) => {
    if (!swipe || event.pointerId !== swipe.id) return;
    const {active, dx, t} = swipe;
    swipe = null;
    if (!active) return;
    swallowClick = true;
    const flick = dx / Math.max(1, event.timeStamp - t) >= SWIPE_FLICK_SPEED;
    if (
      event.type === 'pointerup' &&
      (dx >= panel.offsetWidth * SWIPE_CLOSE_SHARE || flick)
    ) {
      leaving = true;
      settle('translateX(100%)', onClose);
    } else {
      settle('');
    }
  };
  panel.addEventListener('pointerup', end);
  panel.addEventListener('pointercancel', end);
  // A swipe that ends over a link is not a tap on it.
  panel.addEventListener(
    'click',
    event => {
      if (!swallowClick) return;
      swallowClick = false;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
}
