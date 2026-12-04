// Key hints drawn as Danbooru draws them (phase 2, T2.4 #8).
import type {Hotkey} from '../config';
import {isOverlayOpen, makeElement} from './dom';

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

/**
 * Matches by physical key (`code`) so the Korean IME, which reports ㅠ for
 * Shift+B, still triggers it (Resolved 16).
 * @param event
 * @param hotkey
 */
export function matchesHotkey(
  event: KeyboardEvent,
  hotkey: Readonly<Hotkey> | null,
): boolean {
  return (
    Boolean(hotkey) &&
    event.code === hotkey!.code &&
    event.shiftKey === hotkey!.shiftKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.metaKey
  );
}

/**
 * @param target
 * @return Whether keys typed there are text input.
 */
function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    ((target as HTMLElement).isContentEditable ||
      target.closest('input, textarea, select') !== null)
  );
}

/**
 * @param event
 * @return Whether a hotkey may act on this key press: not while
 *     typing, composing, repeating or with one of our overlays or a
 *     modal window of Danbooru's open. Danbooru's modals (the `?` key's
 *     shortcuts, the saved search window) are jQuery UI's, which take the
 *     focus back from anything outside them (jquery-ui 1.14.2 dialog.js,
 *     _allowInteraction; shortcuts.js, danbooru/danbooru 03c4210): a
 *     window of ours over one could not be typed in (final review R31).
 */
export function isHotkeyEvent(event: KeyboardEvent): boolean {
  return (
    !event.repeat &&
    !event.isComposing &&
    !event.defaultPrevented &&
    !isTypingTarget(event.target) &&
    !isOverlayOpen() &&
    !document.querySelector('.ui-widget-overlay')
  );
}
