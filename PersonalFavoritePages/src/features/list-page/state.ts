// The list view's shared state: what its parts (view, selection, row
// menu, drag) read and write (task L).
import type {SortDir, SortMode} from '../../config';
import {hasNewItems, type WatchState} from '../../model/page-state';
import {isWatched, type ActiveRecord} from '../../model/record';
import {describeStatus, type PageStatus} from '../../model/status';
import type {User} from '../../model/user';
import {app} from '../../registry';
import {makeElement} from '../../ui/dom';
import {defaultOrder} from '../order';
import {pageNumberFromUrl} from './address';

/** @return Rows per list page (Resolved 30; Settings, 2026-12-03). */
export function pageSize(): number {
  return app.settings.pageSize;
}

/** What the list view's parts share; only view.ts writes to it. */
export interface ListState {
  readonly user: User;
  /** The table and paginator, replaced on every render. */
  readonly content: HTMLElement;
  pages: ActiveRecord[];
  /** How the pages that have a stored state show, by id (feature B). */
  statuses: Map<string, PageStatus>;
  /** Where watching stands, by page id (feature C). */
  watches: Map<string, WatchState>;
  /** Watched pages past the first WATCH_LIMIT: not checked. */
  unchecked: Set<string>;
  /** Cached artist names, for the new posts of watched artist pages. */
  artistNames: Map<number, string>;
  /** Whether `pages` holds the stored list yet. */
  loaded: boolean;
  mode: SortMode;
  dir: SortDir;
  query: string;
  /** "Stale only": just the pages that are dimmed, struck or asking. */
  staleOnly: boolean;
  /** "New only": just the watched pages with new items (feature C). */
  newOnly: boolean;
  /** The list page shown, 1-based; kept in the address as ?page=. */
  pageNumber: number;
  /** Set while a move is being written, so moves never overlap. */
  committing: boolean;
}

/**
 * @param user
 * @return The state of a list view just built.
 */
export function createListState(user: User): ListState {
  const {mode, dir}: {mode: SortMode; dir: SortDir} = defaultOrder();
  return {
    user,
    content: makeElement('div', {className: 'pfp-list'}),
    pages: [],
    statuses: new Map(),
    watches: new Map(),
    unchecked: new Set(),
    artistNames: new Map(),
    loaded: false,
    mode,
    dir,
    query: '',
    staleOnly: false,
    newOnly: false,
    pageNumber: pageNumberFromUrl(),
    committing: false,
  };
}

const NO_STATUS = describeStatus(undefined);

/**
 * @param state
 * @param id A page id.
 * @return How the page shows.
 */
export function statusOf(state: ListState, id: string): PageStatus {
  return state.statuses.get(id) || NO_STATUS;
}

/**
 * @param state
 * @param page
 * @return Whether the page is watched and its last check found new items.
 */
export function hasNews(state: ListState, page: ActiveRecord): boolean {
  return isWatched(page) && hasNewItems(state.watches.get(page.id));
}

/**
 * @param state
 * @return Position of the first row shown in the order.
 */
export function pageOffset(state: ListState): number {
  return (state.pageNumber - 1) * pageSize();
}

/**
 * Rows move (drag, ⋯ moves) only in the custom order with no
 * filter: in a filtered part of the list, where a row lands among the
 * hidden ones is undefined (PLAN D8). "Stale only" and "New only" are
 * filters too.
 * @param state
 */
export function canMoveRows(state: ListState): boolean {
  return (
    state.mode === 'custom' &&
    !state.query.trim() &&
    !state.staleOnly &&
    !state.newOnly
  );
}

/**
 * @param state
 * @return The rows of the table on view.
 */
export function tableRows(state: ListState): HTMLElement[] {
  return [...state.content.querySelectorAll<HTMLElement>('tbody > tr.pfp-row')];
}
