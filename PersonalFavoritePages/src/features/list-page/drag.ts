// Moving list rows with the pointer (task L; PLAN D8-2, D8-3, Resolved
// 22, 59).
import {SWIPE_START_PX} from '../../config';
import {makeElement, prefersReducedMotion} from '../../ui/dom';
import {makeIcon} from '../../ui/icons';
import {moveRequest} from './move';
import type {MoveRequest} from './move';
import {tableRows} from './state';
import type {ListState} from './state';

/** Distance from the viewport edge that scrolls the page while dragging. */
const DRAG_EDGE_PX = 48;
const DRAG_SCROLL_PX = 12;
/**
 * How long a finger or pen rests on ≡ before its row lifts. Moving sooner
 * scrolls the page instead, so a swipe that happens to start on ≡ is not a
 * drag (user request, 2026-12-02). The mouse drags at once.
 */
const DRAG_HOLD_MS = 250;
/** A little longer than the 150ms slide transition in styles.css. */
const SETTLE_MS = 170;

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

/** The pointer drag of the list's rows. */
export interface RowDrag {
  /** A row's ≡ (see makeRow's comments, moved here). */
  makeHandle(row: HTMLElement, title: string): HTMLElement;
  /** Whether a row is lifted or settling: no redraw meanwhile. */
  isMoving(): boolean;
}

/**
 * @param state
 * @param commit Saves a move, named by ids.
 * @return The pointer drag of the list's rows.
 */
export function createRowDrag(
  state: ListState,
  commit: (request: MoveRequest) => Promise<boolean>,
): RowDrag {
  /** Row drag in progress; null when none. */
  let move: Move | null = null;
  /** A finger resting on ≡ until DRAG_HOLD_MS lifts its row; or null. */
  let hold: {
    pointerId: number;
    x: number;
    y: number;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;

  /**
   * @param row
   * @param title
   * @return The row's ≡.
   */
  function makeHandle(row: HTMLElement, title: string): HTMLElement {
    // Bars at the row's right end, next to ⋯ (Resolved 50), for dragging
    // only: out of the Tab order, as no key works on it (Resolved 59).
    const handle = makeElement(
      'button',
      {
        type: 'button',
        className: 'pfp-handle',
        tabindex: -1,
        title: 'Drag to move',
        'aria-label': `Drag to move "${title}"`,
        onpointerdown: (event: PointerEvent) => onHandleDown(event, row),
        // A finger resting still may otherwise get the browser's menu.
        oncontextmenu: (event: Event) => {
          if (hold || move) event.preventDefault();
        },
      },
      [makeIcon('lines')],
    );
    // Once the row has lifted, the finger's moves drag it instead of
    // scrolling the page (≡ lets vertical swipes scroll: pan-y).
    handle.addEventListener(
      'touchmove',
      event => {
        if (move && move.dragging) event.preventDefault();
      },
      {passive: false},
    );
    return handle;
  }

  // --- Moving rows (PLAN D8-2, D8-3, Resolved 22) ---
  // A move lifts the row and slides it with transforms only; the DOM
  // order stays put until the row has settled into its gap, and then
  // changes in the same frame the transforms are cleared, so nothing
  // jumps. Row positions are taken once, in page coordinates, so they
  // stay valid while the page auto-scrolls.

  /**
   * Lifts `row` and records where every row sits.
   * @param row
   * @return The move: row, slots, from, to.
   */
  function beginMove(row: HTMLElement): MoveStart {
    const rows = tableRows(state);
    const scrollTop = window.scrollY;
    const slots = rows.map(candidate => {
      const rect = candidate.getBoundingClientRect();
      return {row: candidate, top: rect.top + scrollTop, height: rect.height};
    });
    const table = state.content.querySelector('table');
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
    const table = state.content.querySelector('table');
    if (table) table.classList.remove('pfp-table-sorting');
    for (const {row} of move.slots) row.style.transform = '';
    move.row.classList.remove(
      'pfp-row-dragging',
      'pfp-row-settling',
      'pfp-row-lifted',
    );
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
    if (move || state.committing || hold || event.button !== 0) return;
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
        if (move && move.row === row) signalLift(row);
      }, DRAG_HOLD_MS),
    };
    document.addEventListener('pointermove', onHoldMove);
    document.addEventListener('pointerup', endHold);
    document.addEventListener('pointercancel', endHold);
  }

  /**
   * Tells the finger the row it rests on now moves: the row pops and is
   * ringed until let go (pfp-row-lifted in styles.css), and phones that
   * can buzz once, as the navbar's quick save does (user request,
   * 2026-12-04: nothing showed when the wait was over).
   * @param row
   */
  function signalLift(row: HTMLElement) {
    row.classList.add('pfp-row-lifted');
    if (navigator.vibrate) navigator.vibrate(30);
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
    if (move || state.committing || !row.isConnected) return;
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
    const {from, to, slots} = move!;
    // The rows as the user saw them: the list may have been read again
    // while this one was lifted (no redraw meanwhile).
    const ids = slots.map(slot => slot.row.dataset.id!);
    settleMove(move!, () => {
      move = null;
      if (from !== to) void commit(moveRequest(ids, from, to));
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

  return {makeHandle, isMoving: () => move !== null};
}
