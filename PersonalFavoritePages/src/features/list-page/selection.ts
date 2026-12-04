// The list page's selection: row ticks, the select-all box, "Select all
// N" across list pages and removing the selected rows (task L; Resolved
// 32, 50, 54).
import {LOG_PREFIX} from '../../config';
import type {ActiveRecord} from '../../model/record';
import {notifyPagesChanged} from '../../registry';
import {removePages} from '../../storage/pages';
import {askToConfirm} from '../../ui/confirm';
import {describeError, makeElement} from '../../ui/dom';
import {makeSelectBox} from '../../ui/icons';
import {countOf} from '../../ui/text';
import {showToast} from '../../ui/toast';
import {removeSavedPage, showRemoved} from '../remove-page';
import {tableRows} from './state';
import type {ListState} from './state';

/** The list's selection: its two lines, the row ticks and their sync. */
export interface Selection {
  /** The select-all line: box, count, bulk actions. */
  summary: HTMLElement;
  /** Under it: "Select all N", then "All N ... are selected". */
  banner: HTMLElement;
  /**
   * A render's matches: the count line's text, every match's id and the
   * ids going on view. Ticks out of view are dropped unless every match
   * is selected.
   */
  setMatches(countText: string, matchIds: string[], shownIds: string[]): void;
  /** A row's tick, in its select box. */
  makeTick(page: ActiveRecord): HTMLElement;
  /** Syncs the ticks, the select-all box and the count line. */
  sync(): void;
}

/**
 * @param state
 * @return The selection's elements and handles.
 */
export function createSelection(state: ListState): Selection {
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
        for (const row of tableRows(state)) selected.add(row.dataset.id!);
        offerAll = matchIds.length > tableRows(state).length;
      } else {
        selected.clear();
        offerAll = false;
      }
      updateSelection();
    },
  });
  // Desktop: "6 saved pages", then "2 saved pages selected". Phone
  // (Resolved 50):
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
  // Under the count line: "All 20 on this list page are selected. Select
  // all 37 matching saved pages", then "All 37 matching saved pages are
  // selected, on every list page."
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
  // "N saved pages selected" and the bulk actions show.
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

  /**
   * @param text
   * @param ids
   * @param shownIds
   */
  function setMatches(text: string, ids: string[], shownIds: string[]) {
    countText = text;
    // Every match stays selected across turned pages and orders, until
    // the matches themselves change (a filter, a removal). Otherwise a
    // turned page, new filter or removal takes rows out of view, and
    // their ticks go with them.
    matchIds = ids;
    if (
      allMatching &&
      (selected.size !== matchIds.length ||
        !matchIds.every(id => selected.has(id)))
    ) {
      allMatching = false;
    }
    if (!allMatching) {
      offerAll = false;
      const shown = new Set(shownIds);
      for (const id of selected) {
        if (!shown.has(id)) selected.delete(id);
      }
    }
  }

  /**
   * @param page
   * @return The row's tick, in its select box.
   */
  function makeTick(page: ActiveRecord): HTMLElement {
    const tick = makeElement('input', {
      type: 'checkbox',
      className: 'pfp-select',
      'aria-label': `Select "${page.title}"`,
      onchange: () => {
        if (allMatching) {
          // Out of "every match": back to the ticks on this page, so
          // nothing out of sight stays selected (Resolved 54).
          allMatching = false;
          const visible = new Set(tableRows(state).map(tr => tr.dataset.id));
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
    return makeSelectBox(tick);
  }

  /**
   * Syncs the ticks, the select-all box and the count line with
   * `selected`.
   */
  function updateSelection() {
    const rows = tableRows(state);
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
      : `${allMatching ? 'All ' : ''}${countOf(count, 'saved page')} selected`;
    countNarrow.textContent = !count
      ? countText
      : `${count} / ${allMatching ? matchIds.length : rows.length}`;
    bulkActions.hidden = count === 0;
    summary.classList.toggle('pfp-has-selection', count > 0);
    // The line that offers, then confirms, every match (Resolved 54).
    const what = state.query.trim() ? 'matching saved page' : 'saved page';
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
          `All ${countOf(count, what)} are selected, on every list page.`;
    } else if (offering) {
      bannerText.textContent =
        `All ${rows.length} on this list page are ` + 'selected.';
      // prettier-ignore
      selectEveryMatch.textContent =
          `Select all ${countOf(matchIds.length, what)}`;
    }
  }

  function clearSelection(): void {
    selected.clear();
    allMatching = false;
    offerAll = false;
  }

  async function removeSelected() {
    const ids = [...selected];
    if (!ids.length) return;
    // One ticked is one removal: its title, "Don't ask again" and the
    // Settings switch, as from its row (user decision, 2026-12-04).
    const only = ids.length === 1 && state.pages.find(p => p.id === ids[0]);
    if (only) {
      if (await removeSavedPage(state.user.id, only)) clearSelection();
      return;
    }
    // Say how many are out of sight (Resolved 54).
    const visible = new Set(tableRows(state).map(row => row.dataset.id));
    const elsewhere = ids.filter(id => !visible.has(id)).length;
    const more = !elsewhere
      ? undefined
      : `${elsewhere} of them ${elsewhere === 1 ? 'is' : 'are'} on ` +
        'other list pages.';
    // Several at once always ask, whatever "Ask before removing a page"
    // says (final review R41).
    const {confirmed} = await askToConfirm({
      text: `Remove ${countOf(ids.length, 'saved page')} from Favorite Pages?`,
      detail: more,
      confirm: 'Remove',
      danger: true,
    });
    if (!confirmed) return;
    try {
      const removal = await removePages(state.user.id, ids);
      showRemoved(
        state.user.id,
        removal,
        `Removed ${countOf(removal.pages.length, 'saved page')}.`,
      );
    } catch (err) {
      console.error(LOG_PREFIX, err);
      showToast(describeError(err), {error: true});
    }
    clearSelection();
    notifyPagesChanged();
  }

  return {
    summary,
    banner: selectBanner,
    setMatches,
    makeTick,
    sync: updateSelection,
  };
}
