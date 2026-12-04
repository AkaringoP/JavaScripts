// The list page's Export (phase 2, T2.4 #8; PLAN D10).
import {EXPORT_FILE_PREFIX, EXPORT_SCHEMA_VERSION, LOG_PREFIX} from '../config';
import {localDate} from '../model/latest';
import {sortPages} from '../model/order';
import {isActive, isPinned, isTagMemoOn, isWatched} from '../model/record';
import type {PageRecord} from '../model/record';
import {classify} from '../model/url';
import type {User} from '../model/user';
import {listAllRecords} from '../storage/pages';
import {describeError, isOverlayOpen, makeElement} from '../ui/dom';
import {openModal} from '../ui/modal';
import {countOf} from '../ui/text';
import {showToast} from '../ui/toast';

/**
 * The export file (D10). Backup takes every record, removals
 * (tombstones) included, so another device can follow edits, moves and
 * removals. Pins travel too (Resolved 52). `type` is informative: an
 * import works it out again from the URL.
 * Share takes the saved pages alone, in the list's order, each an
 * address and a title, memos only on request: no ids, places, pins,
 * times or account id (final review R12), which another user's Add has
 * no use for and which would help anyone write a file that changes this
 * account's list.
 * @param user
 * @param records Every record of the account.
 * @param options `kind` is 'sync' or 'share'; `includeMemos` matters for
 *     Share only.
 */
export function exportData(
  user: User,
  records: PageRecord[],
  {kind, includeMemos}: {kind: string; includeMemos: boolean},
) {
  const saved = sortPages(records.filter(isActive), 'custom', 'asc');
  if (kind !== 'sync') {
    return {
      schema_version: EXPORT_SCHEMA_VERSION,
      exported_at: new Date().toISOString(),
      user_name: user.name,
      kind,
      pages: saved.map(record => ({
        url: record.url,
        title: record.title,
        ...(includeMemos ? {memo: record.memo} : {}),
      })),
    };
  }
  // Saved pages in the list's order, then the removals.
  const taken = [...saved, ...records.filter(record => !isActive(record))];
  return {
    schema_version: EXPORT_SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    user_id: user.id,
    user_name: user.name,
    kind,
    pages: taken.map(record => ({
      id: record.id,
      url: record.url,
      title: record.title,
      memo: record.memo,
      type: classify(record.url),
      sortOrder: record.sortOrder,
      pinned: isPinned(record),
      // Always written, so a file from after A2 says on as well as off.
      tagMemo: isTagMemoOn(record),
      // Always written too; Add ignores it, Sync takes the newer side.
      watch: isWatched(record),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      deletedAt: record.deletedAt,
    })),
  };
}

/**
 * Letters and digits of any script stay in the name, so a Korean or
 * Japanese account name is not lost to underscores. Everything else
 * (spaces, dots, characters Windows refuses in file names) becomes `_`.
 * @param user
 * @param kind 'sync' or 'share'.
 * @return e.g. danbooru-favorite-pages-AkaringoP-20261101.json
 */
export function exportFileName(user: {name: string}, kind: string): string {
  const name = user.name.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_') || 'user';
  const date = localDate(0).replace(/-/g, '');
  const share = kind === 'share' ? '-share' : '';
  return `${EXPORT_FILE_PREFIX}-${name}-${date}${share}.json`;
}

/**
 * The list page's Export (D10): what to take, then how to hand it over —
 * a file download, or the clipboard for pasting into Import on another
 * device. The file is built inside the button press, which the clipboard
 * needs to be allowed. (No system share sheet: user decision, 2026-11-01.)
 * @param user
 */
export async function openExportDialog(user: User): Promise<void> {
  if (isOverlayOpen()) return;
  let records: PageRecord[];
  try {
    records = await listAllRecords(user.id);
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeError(err), {error: true});
    return;
  }
  const active = records.filter(isActive);
  const removed = records.length - active.length;
  const option = (value: string, label: string, hint: string) =>
    makeElement(
      'label',
      {
        className: 'pfp-check pfp-choice',
      },
      [
        makeElement('input', {
          type: 'radio',
          name: 'kind',
          value,
          checked: value === 'sync',
          onchange: update,
        }),
        makeElement('span', {}, [
          makeElement('strong', {text: label}),
          makeElement('span', {className: 'pfp-choice-hint', text: hint}),
        ]),
      ],
    );
  const syncOption = option(
    'sync',
    'Backup',
    'Everything, with memos and removals: to keep a copy, or to carry ' +
      'the list to another device by hand.',
  );
  const shareOption = option(
    'share',
    'Share',
    'Addresses and titles of your saved pages: for another user.',
  );
  const memoBox = makeElement('input', {
    type: 'checkbox',
    name: 'memos',
    onchange: update,
  });
  const memoField = makeElement(
    'label',
    {
      className: 'pfp-check pfp-choice-sub',
    },
    [memoBox, 'Include memos'],
  );
  const summary = makeElement('p', {className: 'pfp-export-summary'});
  const kind = () =>
    shareOption.querySelector('input')!.checked ? 'share' : 'sync';

  /** @return Built now, for this press. */
  function build(): {name: string; json: string} {
    const data = exportData(user, records, {
      kind: kind(),
      includeMemos: memoBox.checked,
    });
    return {
      name: exportFileName(user, kind()),
      json: JSON.stringify(data, null, 1),
    };
  }

  function download() {
    const {name, json} = build();
    const href = URL.createObjectURL(
      new Blob([json], {type: 'application/json'}),
    );
    const link = makeElement('a', {href, download: name, hidden: true});
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Some browsers start the download only after the click returns.
    setTimeout(() => URL.revokeObjectURL(href), 10000);
    done('Downloaded.');
  }

  async function copy() {
    const {json} = build();
    try {
      await navigator.clipboard.writeText(json);
      done('Copied. Paste it into Import on the other device.');
    } catch (err) {
      console.error(LOG_PREFIX, err);
      showToast(`Could not copy: ${(err as Error).message || err}`, {
        error: true,
      });
    }
  }

  function done(message: string) {
    // Only reachable from buttons of the modal, which exists by then.
    close!();
    showToast(message, {long: true});
  }

  // Browser storage protection (D10, in place of a Settings window: user
  // decision, 2026-11-01). Low on disk space, Chromium and Firefox may
  // clear a site's data, this list with it; persisted storage is spared.
  // Asked for only on a press: Firefox shows a permission prompt, and
  // Chromium decides by how much the site is used.
  // Older browsers and the tests lack persisted(); the DOM typings
  // declare it always present, hence the cast.
  const storage =
    navigator.storage &&
    (navigator.storage.persisted as StorageManager['persisted'] | undefined)
      ? navigator.storage
      : null;
  const storageText = makeElement('span');
  const protectButton = makeElement('button', {
    type: 'button',
    className: 'pfp-link-button',
    text: 'Protect',
    hidden: true,
    onclick: protect,
  });
  const storageLine = makeElement(
    'p',
    {
      className: 'pfp-storage-line',
      hidden: true,
    },
    [storageText, ' ', protectButton],
  );

  /**
   * @param persisted
   * @param refused Whether a request was just turned down.
   */
  function showStorage(persisted: boolean, refused = false) {
    storageLine.hidden = false;
    protectButton.hidden = persisted;
    storageText.textContent = persisted
      ? 'Browser storage: protected. The browser will not clear this ' +
        'list to free up space.'
      : refused
        ? 'Browser storage: not protected. The browser said no for now ' +
          '(it may agree once the site is used more); an export keeps ' +
          'a copy either way.'
        : 'Browser storage: not protected. Low on disk space, the browser ' +
          'may clear this list.';
  }

  async function protect() {
    protectButton.disabled = true;
    try {
      const granted = await storage!.persist();
      showStorage(granted, !granted);
    } catch (err) {
      console.warn(LOG_PREFIX, 'storage protection failed', err);
      showStorage(false, true);
    } finally {
      protectButton.disabled = false;
    }
  }

  const actions = [
    makeElement('button', {
      type: 'button',
      className: 'button-primary',
      text: 'Download',
      onclick: download,
    }),
    makeElement('button', {type: 'button', text: 'Copy', onclick: copy}),
  ];

  function update() {
    const sharing = kind() === 'share';
    memoField.hidden = !sharing;
    summary.textContent = sharing
      ? `${countOf(active.length, 'saved page')}, ` +
        (memoBox.checked ? 'with memos.' : 'without memos.')
      : `${countOf(active.length, 'saved page')}` +
        (removed ? ` and ${countOf(removed, 'removal')}.` : '.');
    const empty = sharing ? !active.length : !records.length;
    for (const button of actions) button.disabled = empty;
  }

  const close = openModal({
    heading: 'Export Favorite Pages',
    body: [
      makeElement(
        'div',
        {
          className: 'pfp-field',
          role: 'radiogroup',
          'aria-label': 'What to export',
        },
        [syncOption, shareOption, memoField],
      ),
      summary,
      storageLine,
    ],
    buttons: actions,
  });
  if (!close) return;
  update();
  if (storage) {
    storage.persisted().then(
      persisted => showStorage(persisted),
      err => console.warn(LOG_PREFIX, 'storage state unknown', err),
    );
  }
}
