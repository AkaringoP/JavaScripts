// The hotkeys and what they do (phase 2, T2.4 #11; PLAN D7).
import {LIST_HOTKEY, LOG_PREFIX, REJECT_MESSAGES, SAVE_HOTKEY} from '../config';
import type {Hotkey} from '../config';
import {openPopover} from '../features/popover';
import {openSaveDialog} from '../features/save-dialog';
import {findArtistTwin} from '../features/tag-memo/artist-twin';
import {getCurrentUser} from '../model/user';
import {suggestTitle} from '../model/title';
import {app, notifyPagesChanged} from '../registry';
import {defaultSaveUrl, findSavedPage, savePage} from '../storage/pages';
import {getSettings} from '../storage/settings';
import {describeError, isOverlayOpen} from '../ui/dom';
import {formatHotkey, isHotkeyEvent, matchesHotkey} from '../ui/keys';
import {showToast} from '../ui/toast';
import {checkCurrentPage} from './current-page';

/**
 * Each hotkey and what it does. `run` returns whether it reacted; a key
 * that did nothing (e.g. logged out) is left alone.
 */
const HOTKEY_ACTIONS: readonly {
  hotkey: Readonly<Hotkey>;
  run: () => boolean;
}[] = Object.freeze([
  {hotkey: SAVE_HOTKEY, run: saveCurrentPage},
  {hotkey: LIST_HOTKEY, run: openPopover},
]);

export function onGlobalKeydown(event: KeyboardEvent): void {
  if (!isHotkeyEvent(event)) return;
  const action = HOTKEY_ACTIONS.find(({hotkey}) =>
    matchesHotkey(event, hotkey),
  );
  if (action && !isDanbooruShortcut(action.hotkey) && action.run()) {
    event.preventDefault();
  }
}

/**
 * Whether the page has Danbooru's own shortcut on this key: a link whose
 * `data-shortcut` names it, which Danbooru clicks on that key whatever
 * the script does (shortcuts.js), such as the upload page's Dock to
 * Bottom (shift+b) and Dock to Left (shift+l)
 * (upload_post_component.html.erb, danbooru/danbooru 03c4210). The
 * script gives way there; its navbar buttons still work (final review
 * R24, user decision 2026-12-04).
 * @param hotkey
 */
function isDanbooruShortcut(hotkey: Readonly<Hotkey>): boolean {
  const keys = formatHotkey(hotkey).toLowerCase();
  return [...document.querySelectorAll('[data-shortcut]')].some(element =>
    element.getAttribute('data-shortcut')!.split(/\s+/).includes(keys),
  );
}

/**
 * The save hotkey: opens the dialog for the page being viewed.
 * @return False for logged-out visitors, who get no reaction at
 *     all (PLAN D2-2).
 */
export function saveCurrentPage(): boolean {
  const checked = checkCurrentPage();
  if (checked.ok) {
    void openSaveDialog({url: checked.url, title: suggestTitle(checked.url)});
  } else if (checked.reason === 'loggedOut') {
    return false;
  } else {
    showToast(REJECT_MESSAGES[checked.reason], {error: true});
  }
  return true;
}

/**
 * Saves the page being viewed without the dialog: title suggested, no
 * memo, a forum topic or report following its latest state like the
 * dialog's default. A page that is already saved opens the dialog
 * instead, so a slip never removes or overwrites anything (Resolved 47).
 * @return Whether it saved.
 */
export async function quickSaveCurrentPage(): Promise<boolean> {
  const checked = checkCurrentPage();
  if (!checked.ok) {
    saveCurrentPage();
    return false;
  }
  const user = getCurrentUser();
  if (!user || isOverlayOpen()) return false;
  try {
    const url = defaultSaveUrl(checked.url, app.settings.openLatest);
    // Saved already, or its artist saved as the other page (A2): the
    // dialog asks instead, so a slip never saves twice or overwrites.
    if (
      (await findSavedPage(user.id, checked.url)) ||
      (await findArtistTwin(user.id, url, Date.now()))
    ) {
      saveCurrentPage();
      return false;
    }
    await savePage(user.id, {url, title: suggestTitle(checked.url)});
    showToast('Saved to Favorite Pages.');
    notifyPagesChanged();
    return true;
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
    return false;
  }
}

export async function loadSettings(): Promise<void> {
  try {
    app.settings = await getSettings();
  } catch (err) {
    console.warn(LOG_PREFIX, 'settings unavailable, using defaults', err);
  }
}
