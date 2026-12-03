// The list page's Help (phase 2, T2.4 #8; Resolved 58).
import {
  ENTRY_LIMIT,
  EXPORT_HOTKEY,
  FILTER_HOTKEY,
  IMPORT_HOTKEY,
  LIST_HOTKEY,
  LOG_PREFIX,
  README_URL,
  SAVE_HOTKEY,
} from '../config';
import {app} from '../registry';
import {saveSettings} from '../storage/settings';
import {describeError, isOverlayOpen, makeElement} from '../ui/dom';
import {hotkeyKeys} from '../ui/keys';
import {openModal} from '../ui/modal';
import {showToast} from '../ui/toast';

/**
 * The list page's Help, a mini wiki: one topic per fold, all folded at
 * first, with only what is needed to use the script (user request,
 * 2026-12-03); the keys are drawn as Danbooru draws them, and the README
 * has the rest.
 * Built from text nodes like everything else (no HTML strings). Its last
 * line holds the one switch there is, for the memo band (A1): with no
 * Settings window (Resolved 57), Help is where it is looked for.
 */
export async function openHelpDialog(): Promise<void> {
  if (isOverlayOpen()) return;
  await app.settingsReady;
  const memoBandBox = makeElement('input', {
    type: 'checkbox',
    name: 'memo-band',
    checked: app.settings.showMemoBand,
    onchange: () => {
      const show = memoBandBox.checked;
      app.settings = {...app.settings, showMemoBand: show};
      saveSettings({showMemoBand: show}).catch(err => {
        console.error(LOG_PREFIX, err);
        app.settings = {...app.settings, showMemoBand: !show};
        memoBandBox.checked = !show;
        showToast(describeError(err), {error: true});
      });
    },
  });
  const item = (...parts: (Node | string)[]) => makeElement('li', {}, parts);
  const section = (title: string, items: HTMLElement[]) =>
    makeElement('details', {className: 'pfp-help-section'}, [
      makeElement('summary', {text: title}),
      makeElement('ul', {}, items),
    ]);
  const limit = ENTRY_LIMIT.toLocaleString('en');
  openModal({
    heading: 'Favorite Pages help',
    body: [
      makeElement('div', {className: 'pfp-help'}, [
        makeElement('div', {className: 'pfp-help-topics'}, [
          section('Saving a page', [
            item(
              'The bookmark in the navbar (or ',
              ...hotkeyKeys(SAVE_HOTKEY),
              ') saves the page you ' +
                'are on, with a title and a memo; on a saved page it edits it.',
            ),
            item(
              'Double-click it (or hold it on a phone) to save at once, ' +
                'without the dialog.',
            ),
            item(
              'A forum post\'s or comment\'s "…" menu has "Save to ' +
                'Favorite Pages" too.',
            ),
            item('New, above, adds any Danbooru address by hand.'),
            item(
              'A forum topic can open at its latest page, and a report ' +
                'can end on the latest date: tick the box when saving.',
            ),
          ]),
          section('Finding a page', [
            item(
              'The list button in the navbar (or ',
              ...hotkeyKeys(LIST_HOTKEY),
              ') opens the quick ' +
                'panel: type to filter, ↑ ↓ and Enter to open, Shift+Enter ' +
                'for a new tab.',
            ),
            item(
              'This page lists everything: filter it (',
              ...hotkeyKeys(FILTER_HOTKEY),
              '), sort it, and turn its pages.',
            ),
          ]),
          section('Arranging the list', [
            item(
              'The pin keeps a page at the top; new pages go right under ' +
                'the pinned ones.',
            ),
            item(
              'In Custom order, drag ≡ to move a page; ⋯ moves it to ' +
                'another list page or to either end.',
            ),
            item(
              'Tick pages to remove several at once. After ticking a ' +
                'whole page, "Select all" takes every match, on every page.',
            ),
          ]),
          section('Memos', [
            item(
              'A saved page shows its memo at the top: click it for the ' +
                'whole memo. The box at the end of this window turns it off.',
            ),
            item(
              'When you upload or edit tags, a tag whose saved wiki or ' +
                'artist page has a memo gets a flag above the related tags: ' +
                'click or tap it to read the memo.',
            ),
            item(
              'Untick "Show this memo while tagging" in a page\'s save ' +
                'dialog to keep its flag away.',
            ),
            item(
              'An artist is saved once: saving its wiki page while its ' +
                'artist page is saved (or the other way round) offers Move ' +
                'it here.',
            ),
            item(
              'End a memo of tags with a space: pasted into the tag box, ' +
                'it will not open the autocomplete.',
            ),
          ]),
          section('Other devices and backups', [
            item(
              'Export (',
              ...hotkeyKeys(EXPORT_HOTKEY),
              '): Sync / Backup ' +
                'takes everything, for your other devices or a backup; Share ' +
                'takes the saved pages only, for another user.',
            ),
            item(
              'Download the file, or Copy it and paste it into Import on ' +
                'the other device.',
            ),
            item(
              'Import (',
              ...hotkeyKeys(IMPORT_HOTKEY),
              '): choose the ' +
                'file, drop it on this page, or paste the text. A preview ' +
                'shows what would change before you Apply.',
            ),
            item(
              'Your own Sync export merges (the newer change wins); any ' +
                'other file only adds pages.',
            ),
          ]),
          section('Where your list is kept', [
            item(
              'In this browser only, for each Danbooru account. Other ' +
                'browsers and devices have lists of their own: use Export ' +
                'and Import to carry it over.',
            ),
            item(`Up to ${limit} pages.`),
            item(
              'Export → Protect asks the browser not to clear the list ' +
                'when disk space runs low. Export now and then to keep a ' +
                'copy.',
            ),
          ]),
        ]),
        makeElement('p', {className: 'pfp-help-more'}, [
          'More: ',
          makeElement('a', {
            href: README_URL,
            target: '_blank',
            rel: 'noopener noreferrer',
            text: 'Favorite Pages on GitHub',
          }),
        ]),
        makeElement('label', {className: 'pfp-check pfp-help-setting'}, [
          memoBandBox,
          'Show memos on saved pages',
        ]),
      ]),
    ],
    buttons: [],
    closeText: 'Close',
  });
}
