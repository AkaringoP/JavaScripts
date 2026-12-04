// Tag memo flags (A2.8-A2.10, A2.12): the row's flags, their states and
// how they answer the pointer and the keyboard.
// - Named (raised 4px, the name line under the row): a mouse over it or
//   keyboard focus; on a touch screen, scrubbing (below).
// - Open (raised 8px, the memo panel under the row): a click, Enter or a
//   tap; the flags are big enough to tap straight to the memo (user
//   request, 2026-12-02, over the plan's first-tap-names). One at a time.
//   It closes on its flag again or the panel's close button, never on a
//   tap elsewhere.
// - Scrubbing (touch only): resting ~300ms on a flag, then sliding, names
//   the flag under the finger; the one let go of stays named.
// - The row scrolls sideways when it overflows: the wheel turns into
//   sideways scrolling until an end is reached, and cut-off ends fade.
import {flagLabel} from '../features/tag-memo/parse';
import {flagMeta, makeMemoPanel} from '../features/tag-memo/panel';
import type {PanelFlag} from '../features/tag-memo/panel';
import type {UserId} from '../model/user';
import {keepTouches, makeElement, prefersReducedMotion} from '../ui/dom';
import {makeIcon} from '../ui/icons';

/** A tap moves no further and lasts no longer (DanbooruInsights' tap). */
const TAP_MOVE_PX = 15;
const TAP_MS = 600;
/**
 * The click a browser may send after a scrub or a swipe comes this soon;
 * a later one is a new press.
 */
const SKIP_CLICK_MS = 1000;
/** Resting this long on a flag starts scrubbing. */
const SCRUB_HOLD_MS = 300;
/** Near the row's ends while scrubbing, the row scrolls this fast. */
const SCRUB_EDGE_PX = 28;
const SCRUB_SCROLL_PX = 6;
/**
 * A flag rises out of the baseline and a gone one sinks back, and the row
 * opens and closes, over this long (styles.css has the same 200ms; user
 * request, 2026-12-02).
 */
const FLAG_MOTION_MS = 200;
/** Flags on their way in or out. */
const FLAG_OUT = 'pfp-flag-out';
const FLAG_LEAVING = 'pfp-flag-leaving';

/** One flag: a tag in the box that has memos. */
export type Flag = PanelFlag;

/** The row and how to draw flags in it. */
export interface FlagRow {
  element: HTMLElement;
  render: (flags: readonly Flag[]) => void;
}

/** A pointer pressed on a flag, until it lifts. */
interface Press {
  pointerId: number;
  pointerType: string;
  x: number;
  y: number;
  at: number;
  moved: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
}

/**
 * @param flag
 * @return Its button: the category cap (with the count when two pages
 *     hold memos for it) over the film with the tag's first characters.
 */
function makeFlag(flag: Flag): HTMLElement {
  const count = flag.memos.length;
  return makeElement(
    'button',
    {
      // Never `submit`: the flags sit inside the upload and edit forms.
      type: 'button',
      className: 'pfp-flag',
      'data-category': flag.category ?? 'unknown',
      'data-tag': flag.tag,
      'aria-label': `Memo for ${flag.tag}`,
      'aria-expanded': 'false',
      // Pressing a flag keeps the tag box's focus and caret.
      onmousedown: (event: MouseEvent) => event.preventDefault(),
    },
    [
      makeElement('span', {
        className: 'pfp-flag-cap',
        text: count > 1 ? String(count) : '',
      }),
      makeElement('span', {
        className: 'pfp-flag-label',
        text: flagLabel(flag.tag),
      }),
    ],
  );
}

/**
 * @param userId
 * @param field The tag box.
 * @return The row: a bookmark, the flags on their baseline, the name line
 *     and the memo panel.
 */
export function createFlagRow(
  userId: UserId,
  field: HTMLTextAreaElement,
): FlagRow {
  let flags: readonly Flag[] = [];
  let named: string | null = null;
  let open: string | null = null;
  /** How the last flag was pressed: the name line's hint follows it. */
  let lastPointer = 'mouse';
  let press: Press | null = null;
  let scrubbing: {pointerId: number; x: number; frame: number} | null = null;
  /** Until when the click after a scrub or a non-tap press is ignored. */
  let skipClickUntil = 0;
  /** When the last touch or pen press ended. */
  let touchEndedAt = 0;
  let drawn = '';

  const strip = makeElement('div', {
    className: 'pfp-flag-strip',
    role: 'group',
    'aria-label': 'Favorite Pages memos for these tags',
  });
  const nameLine = makeElement('div', {
    className: 'pfp-flag-name-line',
    hidden: true,
  });
  const panelSlot = makeElement('div', {className: 'pfp-flag-panel-slot'});
  // The inner box is what the row's height opens and closes on.
  const element = makeElement(
    'div',
    {
      id: 'pfp-tag-flags',
      className: 'pfp-tag-flags pfp-empty',
      hidden: true,
    },
    [
      makeElement('div', {className: 'pfp-tag-flags-inner'}, [
        makeElement('div', {className: 'pfp-flag-row'}, [
          makeIcon('bookmark'),
          strip,
        ]),
        nameLine,
        panelSlot,
      ]),
    ],
  );
  // A scrub, or the row scrolled sideways, is no swipe to another post
  // (posts#show's edit form; final review R23).
  keepTouches(element);
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  const motionMs = () => (prefersReducedMotion() ? 0 : FLAG_MOTION_MS);
  /** The flags that are staying (not on their way out). */
  const shownButtons = () => [
    ...strip.querySelectorAll<HTMLElement>(`.pfp-flag:not(.${FLAG_LEAVING})`),
  ];

  /** Opens the row's height when it gets flags, closes it after the last. */
  function setEmpty(empty: boolean) {
    clearTimeout(hideTimer);
    if (!empty) {
      if (element.hidden) {
        element.hidden = false;
        // Lay out the closed row first, so opening it is a transition.
        void element.offsetHeight;
      }
      element.classList.remove('pfp-empty');
      return;
    }
    element.classList.add('pfp-empty');
    hideTimer = setTimeout(() => (element.hidden = true), motionMs());
  }

  /** A flag sinks into the baseline, its place closes, then it goes. */
  function leave(button: HTMLElement) {
    if (button.classList.contains(FLAG_LEAVING)) return;
    button.classList.add(FLAG_LEAVING, FLAG_OUT);
    button.setAttribute('aria-hidden', 'true');
    button.tabIndex = -1;
    setTimeout(() => button.remove(), motionMs());
  }

  /**
   * @param button A flag that stays.
   * @param flag What it shows now: its category and count may change.
   */
  function update(button: HTMLElement, flag: Flag) {
    button.dataset.category = String(flag.category ?? 'unknown');
    const count = flag.memos.length;
    button.querySelector('.pfp-flag-cap')!.textContent =
      count > 1 ? String(count) : '';
  }

  const flagOf = (tag: string | null) =>
    tag === null ? undefined : flags.find(flag => flag.tag === tag);
  const buttonOf = (tag: string | null) =>
    shownButtons().find(button => button.dataset.tag === tag);
  const flagAt = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLElement>('.pfp-flag') : null;

  /** Scrolls the row, not the page, until the flag is in view. */
  function reveal(tag: string | null) {
    const button = buttonOf(tag);
    if (!button) return;
    const left = button.offsetLeft;
    const right = left + button.offsetWidth;
    if (left < strip.scrollLeft) {
      strip.scrollLeft = left;
    } else if (right > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = right - strip.clientWidth;
    }
    fade();
  }

  /** Fades the ends the row's scrolling has cut off. */
  function fade() {
    const max = strip.scrollWidth - strip.clientWidth;
    // Only an overflowing row takes sideways swipes; any other lets a
    // swipe that starts on it scroll the page (user request, 2026-12-02).
    strip.classList.toggle('pfp-overflowing', max > 0);
    strip.classList.toggle('pfp-fade-start', max > 0 && strip.scrollLeft > 0);
    strip.classList.toggle(
      'pfp-fade-end',
      max > 0 && strip.scrollLeft < max - 1,
    );
  }

  /** Puts the flags, the name line and the panel in their states. */
  function show({rebuildPanel = false} = {}) {
    for (const button of shownButtons()) {
      const tag = button.dataset.tag;
      button.dataset.state =
        tag === open ? 'open' : tag === named ? 'named' : '';
      button.setAttribute('aria-expanded', String(tag === open));
    }
    const name = flagOf(named);
    nameLine.hidden = !name || named === open;
    if (name && named !== open) {
      nameLine.replaceChildren(
        makeElement('strong', {
          className: 'pfp-flag-name',
          'data-category': name.category ?? 'unknown',
          text: name.tag,
        }),
        ' ',
        makeElement('span', {className: 'pfp-flag-meta', text: flagMeta(name)}),
        makeElement('span', {
          className: 'pfp-flag-hint',
          text:
            lastPointer === 'mouse'
              ? 'Click to read the memo'
              : 'Tap to read the memo',
        }),
      );
    }
    const openFlag = flagOf(open);
    if (!openFlag) {
      panelSlot.replaceChildren();
    } else if (rebuildPanel || !panelSlot.firstChild) {
      panelSlot.replaceChildren(
        makeMemoPanel(openFlag, {userId, field, close: closePanel}),
      );
    }
  }

  /**
   * The panel's ×: as its flag pressed again, nothing stays picked (no
   * name line; user request, 2026-12-02). From the keyboard, focus goes
   * back to the flag, so Tab carries on from there.
   */
  function closePanel() {
    const button = buttonOf(open);
    const fromKeyboard = panelSlot.contains(document.activeElement);
    setOpen(null);
    setNamed(null);
    if (fromKeyboard && button) button.focus({preventScroll: true});
  }

  function setNamed(tag: string | null) {
    if (tag === named) return;
    named = tag;
    show();
    reveal(tag);
  }

  function setOpen(tag: string | null) {
    open = tag;
    if (tag !== null) named = tag;
    show({rebuildPanel: true});
    reveal(tag);
  }

  // --- Mouse and keyboard (A2.8) ---
  strip.addEventListener('pointerover', event => {
    const button = flagAt(event.target);
    if (button && event.pointerType === 'mouse') {
      setNamed(button.dataset.tag!);
    }
  });
  strip.addEventListener('pointerout', event => {
    const button = flagAt(event.target);
    if (
      button &&
      event.pointerType === 'mouse' &&
      !button.contains(event.relatedTarget as Node | null) &&
      named === button.dataset.tag &&
      document.activeElement !== button
    ) {
      setNamed(null);
    }
  });
  strip.addEventListener('focusin', event => {
    const button = flagAt(event.target);
    // Focus a tap brings is the tap's business (first names, second opens).
    if (button && Date.now() - touchEndedAt > TAP_MS) {
      setNamed(button.dataset.tag!);
    }
  });
  strip.addEventListener('focusout', event => {
    const button = flagAt(event.target);
    if (button && named === button.dataset.tag) setNamed(null);
  });

  // --- Touch: two taps (A2.9) and scrubbing (A2.10) ---
  strip.addEventListener('pointerdown', event => {
    const button = flagAt(event.target);
    if (!button || event.isPrimary === false) return;
    // A new press: a click held back for the last one never came.
    skipClickUntil = 0;
    lastPointer = event.pointerType || 'mouse';
    press = {
      pointerId: event.pointerId,
      pointerType: lastPointer,
      x: event.clientX,
      y: event.clientY,
      at: Date.now(),
      moved: false,
      timer:
        lastPointer === 'mouse'
          ? undefined
          : setTimeout(() => startScrub(button), SCRUB_HOLD_MS),
    };
  });

  function startScrub(button: HTMLElement) {
    if (!press || press.moved) return;
    scrubbing = {pointerId: press.pointerId, x: press.x, frame: 0};
    setNamed(button.dataset.tag!);
    scrubbing.frame = requestAnimationFrame(edgeScroll);
  }

  /** Names the flag under the finger. */
  function scrubTo(x: number, y: number) {
    const button = flagAt(document.elementFromPoint?.(x, y) ?? null);
    if (button && strip.contains(button)) setNamed(button.dataset.tag!);
  }

  /** Near an end of the row, scrubbing scrolls it. */
  function edgeScroll() {
    if (!scrubbing) return;
    const box = strip.getBoundingClientRect();
    if (scrubbing.x < box.left + SCRUB_EDGE_PX) {
      strip.scrollLeft -= SCRUB_SCROLL_PX;
    } else if (scrubbing.x > box.right - SCRUB_EDGE_PX) {
      strip.scrollLeft += SCRUB_SCROLL_PX;
    }
    fade();
    scrubbing.frame = requestAnimationFrame(edgeScroll);
  }

  function endPress() {
    if (press) clearTimeout(press.timer);
    if (press && press.pointerType !== 'mouse') touchEndedAt = Date.now();
    press = null;
    if (scrubbing) {
      cancelAnimationFrame(scrubbing.frame);
      scrubbing = null;
      skipClickUntil = Date.now() + SKIP_CLICK_MS;
    }
  }

  document.addEventListener('pointermove', event => {
    if (!press || event.pointerId !== press.pointerId) return;
    if (scrubbing) {
      scrubbing.x = event.clientX;
      scrubTo(event.clientX, event.clientY);
      return;
    }
    if (
      Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_MOVE_PX
    ) {
      press.moved = true;
      clearTimeout(press.timer);
    }
  });
  document.addEventListener('pointerup', event => {
    if (!press || event.pointerId !== press.pointerId) return;
    // A press too long or too far is no tap (TapTracker, 15px / 600ms).
    if (
      press.pointerType !== 'mouse' &&
      (press.moved || Date.now() - press.at > TAP_MS)
    ) {
      skipClickUntil = Date.now() + SKIP_CLICK_MS;
    }
    endPress();
  });
  document.addEventListener('pointercancel', event => {
    // The browser took the press for a sideways scroll of the row.
    if (press && event.pointerId === press.pointerId) {
      skipClickUntil = Date.now() + SKIP_CLICK_MS;
      endPress();
    }
  });
  // Once scrubbing, the finger's moves name flags instead of scrolling;
  // before that a swipe scrolls the page, or an overflowing row sideways
  // (touch-action in styles.css).
  strip.addEventListener(
    'touchmove',
    event => {
      if (scrubbing) event.preventDefault();
    },
    {passive: false},
  );
  strip.addEventListener('contextmenu', event => {
    if (press && press.pointerType !== 'mouse') event.preventDefault();
  });

  strip.addEventListener('click', event => {
    const button = flagAt(event.target);
    if (!button) return;
    const tag = button.dataset.tag!;
    if (Date.now() < skipClickUntil) {
      skipClickUntil = 0;
      return;
    }
    // A click, Enter, Space or a tap: open, or close an open one. A
    // finger leaves no hover behind, so its flag goes down with it.
    const touch = lastPointer !== 'mouse' && event.detail > 0;
    if (open !== tag) {
      setOpen(tag);
    } else {
      setOpen(null);
      if (touch) setNamed(null);
    }
  });

  // A tap anywhere else puts a named flag down (an open panel stays). The
  // tap itself goes on to whatever it was meant for.
  document.addEventListener(
    'pointerdown',
    event => {
      if (
        event.pointerType !== 'mouse' &&
        named !== null &&
        named !== open &&
        !element.contains(event.target as Node)
      ) {
        setNamed(null);
      }
    },
    true,
  );

  // --- Sideways scrolling (A2.12) ---
  strip.addEventListener(
    'wheel',
    event => {
      const max = strip.scrollWidth - strip.clientWidth;
      if (max <= 0 || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
        return;
      }
      const atEnd =
        (event.deltaY < 0 && strip.scrollLeft <= 0) ||
        (event.deltaY > 0 && strip.scrollLeft >= max - 1);
      // At an end the page scrolls on, as it would without the row.
      if (atEnd) return;
      event.preventDefault();
      strip.scrollLeft += event.deltaY;
      fade();
    },
    {passive: false},
  );
  strip.addEventListener('scroll', fade, {passive: true});
  // The row's width changes with the window, and when the edit dialog
  // takes the form.
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(fade).observe(strip);
  } else {
    window.addEventListener('resize', fade);
  }

  return {
    element,
    render(next) {
      // Redrawn only when something shown changed, so a flag being
      // pressed or hovered is not replaced under the pointer. A page's
      // updatedAt moves with its memo and title, whoever changed them
      // (final review R18: an edited memo stayed old in an open panel).
      const key = JSON.stringify(
        next.map(f => [
          f.tag,
          f.category,
          f.memos.map(m => [m.page.id, m.page.updatedAt]),
        ]),
      );
      if (key === drawn) return;
      drawn = key;
      const before = new Set(flags.map(flag => flag.tag));
      flags = next;
      if (!flagOf(named)) named = null;
      if (!flagOf(open)) open = null;
      // Flags that stay keep their buttons; new ones rise out of the
      // baseline, gone ones sink into it where they stood.
      const old = [...strip.children] as HTMLElement[];
      const kept = new Map(
        old
          .filter(button => !button.classList.contains(FLAG_LEAVING))
          .map(button => [button.dataset.tag!, button]),
      );
      const entering: HTMLElement[] = [];
      const order = flags.map(flag => {
        const button = kept.get(flag.tag);
        if (button) {
          kept.delete(flag.tag);
          update(button, flag);
          return button;
        }
        const added = makeFlag(flag);
        added.classList.add(FLAG_OUT);
        entering.push(added);
        return added;
      });
      for (const button of kept.values()) leave(button);
      // Leaving flags stay after the flag they followed.
      for (const button of old.filter(b =>
        b.classList.contains(FLAG_LEAVING),
      )) {
        let before = button.previousElementSibling;
        while (before && !order.includes(before as HTMLElement)) {
          before = before.previousElementSibling;
        }
        order.splice(
          before ? order.indexOf(before as HTMLElement) + 1 : 0,
          0,
          button,
        );
      }
      order.forEach((button, i) => {
        if (strip.children[i] !== button) {
          strip.insertBefore(button, strip.children[i] ?? null);
        }
      });
      setEmpty(flags.length === 0);
      if (entering.length) {
        // Lay out the closed flags first, so rising is a transition.
        void strip.offsetWidth;
        for (const button of entering) button.classList.remove(FLAG_OUT);
      }
      show({rebuildPanel: true});
      // A flag that just appeared comes into view.
      const added = flags.find(flag => !before.has(flag.tag));
      reveal(added ? added.tag : open);
      fade();
    },
  };
}
