// The list view's shared state: what its parts (view, selection, row
// menu, drag) read and write (task L).
import type {SortDir, SortMode} from '../../config';
import type {ActiveRecord} from '../../model/record';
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
  /** Whether `pages` holds the stored list yet. */
  loaded: boolean;
  mode: SortMode;
  dir: SortDir;
  query: string;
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
    loaded: false,
    mode,
    dir,
    query: '',
    pageNumber: pageNumberFromUrl(),
    committing: false,
  };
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
 * hidden ones is undefined (PLAN D8).
 * @param state
 */
export function canMoveRows(state: ListState): boolean {
  return state.mode === 'custom' && !state.query.trim();
}

/**
 * @param state
 * @return The rows of the table on view.
 */
export function tableRows(state: ListState): HTMLElement[] {
  return [...state.content.querySelectorAll<HTMLElement>('tbody > tr.pfp-row')];
}
