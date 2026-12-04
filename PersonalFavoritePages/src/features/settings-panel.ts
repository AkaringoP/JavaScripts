// The Settings tab of Help & Settings (user request, 2026-12-03): every
// switch the script has, in one place, never folded away inside Help's
// topics. A change is saved at once, for this browser; if saving fails it
// is put back and a toast says why.
import {LOG_PREFIX, PAGE_SIZES} from '../config';
import type {PageSize, Settings} from '../config';
import {getCurrentUser} from '../model/user';
import {app, notifyPagesChanged} from '../registry';
import {saveSettings} from '../storage/settings';
import {describeError, makeElement} from '../ui/dom';
import {showToast} from '../ui/toast';
import {makeSyncSection} from './sync/settings-section';

type Switch =
  | 'showMemoBand'
  | 'showTagFlags'
  | 'quickSave'
  | 'openLatest'
  | 'newFirst'
  | 'confirmRemove';

/** The switches, in the order shown, with what each one does. */
const SWITCHES: ReadonlyArray<{key: Switch; name: string; note: string}> = [
  {
    key: 'showMemoBand',
    name: 'Memo at the top of saved pages',
    note: 'A saved page with a memo shows it in a band above the page.',
  },
  {
    key: 'showTagFlags',
    name: 'Memo flags while tagging',
    note:
      'On the upload page and the tag edit, tags whose wiki or artist ' +
      "page has a memo get a flag. A page's save dialog can still turn " +
      'its own flag off.',
  },
  {
    key: 'quickSave',
    name: 'Quick save',
    note:
      "Double-click the navbar's save button (hold it on a phone) to " +
      'save without the dialog.',
  },
  {
    key: 'openLatest',
    name: 'Latest page and date',
    note:
      'Forum topics are saved to open at their newest page, and reports ' +
      "at their latest date. The save dialog's box can still change it.",
  },
  {
    key: 'newFirst',
    name: 'NEW pages first in the panel',
    note:
      'Pages marked NEW are listed again at the top of the quick panel, ' +
      'under New. Off, they stay in their place with the label.',
  },
  {
    key: 'confirmRemove',
    name: 'Ask before removing a page',
    note: 'Removing one saved page asks first. Removing several always asks.',
  },
];

/**
 * Applies a change now and saves it; on failure the change and the
 * control are put back.
 * @param partial
 * @param undo Puts the control back as it was.
 */
function change(partial: Partial<Settings>, undo: () => void): void {
  const before = app.settings;
  app.settings = {...app.settings, ...partial};
  // The list page redraws with its new number of rows.
  if (partial.pageSize !== undefined) notifyPagesChanged();
  saveSettings(partial).catch(err => {
    console.error(LOG_PREFIX, err);
    app.settings = before;
    undo();
    if (partial.pageSize !== undefined) notifyPagesChanged();
    showToast(describeError(err), {error: true});
  });
}

/**
 * @param name
 * @param note
 * @param control A checkbox goes first; a list (select) goes last.
 * @return One setting: its control, its name and a line on what it does.
 */
function settingRow(
  name: string,
  note: string,
  control: HTMLElement,
): HTMLElement {
  const text = makeElement('span', {className: 'pfp-setting-text'}, [
    makeElement('span', {className: 'pfp-setting-name', text: name}),
    makeElement('span', {className: 'pfp-setting-note', text: note}),
  ]);
  const box = control instanceof HTMLInputElement;
  return makeElement(
    'label',
    {
      className: box
        ? 'pfp-check pfp-setting'
        : 'pfp-setting pfp-setting-choice',
    },
    box ? [control, text] : [text, control],
  );
}

/**
 * @param options For the sync row (makeSyncSection): `back` reopens
 *     Help & Settings, `focusSync` focuses the row.
 * @return The Settings tab's content.
 */
export function makeSettingsPanel({
  back,
  focusSync = false,
}: {back?: () => void; focusSync?: boolean} = {}): HTMLElement {
  const switches = SWITCHES.map(({key, name, note}) => {
    const box = makeElement('input', {
      type: 'checkbox',
      name: key,
      checked: app.settings[key],
      onchange: () => {
        const on = box.checked;
        change({[key]: on}, () => (box.checked = !on));
      },
    });
    return settingRow(name, note, box);
  });
  const rows = makeElement(
    'select',
    {
      name: 'pageSize',
      onchange: () => {
        const before = app.settings.pageSize;
        change({pageSize: Number(rows.value) as PageSize}, () => {
          rows.value = String(before);
        });
      },
    },
    PAGE_SIZES.map(size =>
      makeElement('option', {value: size, text: String(size)}),
    ),
  );
  rows.value = String(app.settings.pageSize);
  const user = getCurrentUser();
  return makeElement('div', {className: 'pfp-settings'}, [
    ...switches,
    settingRow(
      'Rows on a list page',
      'How many saved pages each page of this list shows.',
      rows,
    ),
    ...(user ? [makeSyncSection(user, {back, focus: focusSync})] : []),
    makeElement('p', {
      className: 'pfp-settings-footer',
      text: 'Changes are saved at once, in this browser.',
    }),
  ]);
}
