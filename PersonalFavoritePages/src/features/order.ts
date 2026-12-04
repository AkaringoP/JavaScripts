// The order the lists start in, and the text of an empty list (phase 2,
// T2.4 #9).
import {LOG_PREFIX, SAVE_HOTKEY, SORT_MODES} from '../config';
import type {SortDir, SortMode} from '../config';
import {app} from '../registry';
import {saveSettings} from '../storage/settings';
import {isMobileLayout} from '../ui/dom';
import {formatHotkey} from '../ui/keys';

/**
 * The order the list page and the popover start in (PLAN D8).
 */
export function defaultOrder(): {mode: SortMode; dir: SortDir} {
  const known = SORT_MODES.some(
    ({value}) => value === app.settings.defaultSort,
  );
  const mode = known ? app.settings.defaultSort : SORT_MODES[0].value;
  return {mode, dir: mode === 'custom' ? 'asc' : app.settings.defaultSortDir};
}

/**
 * Remembers the order last picked, on the list page or in the popover, as
 * the one both start in next time (Resolved 37). A failed write only means
 * the choice lasts until the page is left.
 * @param mode A SORT_MODES value.
 * @param dir 'asc' or 'desc'.
 */
export function rememberOrder(mode: SortMode, dir: SortDir): void {
  app.settings = {...app.settings, defaultSort: mode, defaultSortDir: dir};
  saveSettings({defaultSort: mode, defaultSortDir: dir}).catch(err =>
    console.warn(LOG_PREFIX, 'could not save the order', err),
  );
}

/**
 * @return What an account with no saved pages is told: a phone has no
 *     keys to press, and its save button is in the menu (final review
 *     R43).
 */
export function emptyListMessage(): string {
  return isMobileLayout()
    ? 'No favorite pages yet. On any page, open the menu and tap the ' +
        'bookmark beside Favorite Pages to save it.'
    : `No favorite pages yet. Press ${formatHotkey(SAVE_HOTKEY)} on any ` +
        'page, or click the bookmark in the navbar, to save it.';
}
