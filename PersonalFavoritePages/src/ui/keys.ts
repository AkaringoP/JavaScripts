// Key hints drawn as Danbooru draws them (phase 2, T2.4 #8).
import type {Hotkey} from '../config';
import {makeElement} from './dom';

/**
 * @param hotkey
 * @return The keys in Danbooru's own markup:
 *     <kbd class="key">shift</kbd>+<kbd class="key">b</kbd>.
 */
export function hotkeyKeys(hotkey: Hotkey): (Node | string)[] {
  const kbd = (text: string) => makeElement('kbd', {className: 'key', text});
  const key = kbd(hotkey.code.replace(/^(?:Key|Digit)/, '').toLowerCase());
  return hotkey.shiftKey ? [kbd('shift'), '+', key] : [key];
}

/**
 * @param hotkey
 * @return E.g. "Shift+B".
 */
export function formatHotkey(hotkey: Hotkey): string {
  const key = hotkey.code.replace(/^(?:Key|Digit)/, '');
  return hotkey.shiftKey ? `Shift+${key}` : key;
}
