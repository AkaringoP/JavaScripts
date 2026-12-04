// Import: the dialog and the drop zone (phase 2, T2.4 #7; PLAN D10).
import {
  ENTRY_LIMIT,
  IMPORT_ADD_CHUNK,
  IMPORT_LIST_MAX,
  IMPORT_PASTE_DELAY_MS,
  IMPORT_REASONS,
  LOG_PREFIX,
} from '../../config';
import {isActive, PageRecord} from '../../model/record';
import {toSitePath} from '../../model/url';
import type {User} from '../../model/user';
import {notifyPagesChanged, overlays} from '../../registry';
import {listAllRecords} from '../../storage/pages';
import {dismissSyncHint, isSyncHintDismissed} from '../../storage/settings';
import {describeError, isOverlayOpen, makeElement} from '../../ui/dom';
import {openModal} from '../../ui/modal';
import {countOf} from '../../ui/text';
import {showToast} from '../../ui/toast';
import {isSyncAllowed, syncTokenFor} from '../sync/connection';
import {openSyncDialog} from '../sync/onboarding';
import {applyImport} from './apply';
import {parseImport, readImportFile, ReadImport} from './parse';
import {ImportPlan, planAdd, planSync, savedAfter, SyncPlan} from './plan';

/**
 * Draws a preview's items a chunk at a time, `first` and then
 * IMPORT_ADD_CHUNK on each "Show N more", so every item can be seen
 * (final review R12: a Sync preview's first twenty could hide the rest)
 * and a long list is not drawn at once (R40).
 * @param list The `<ul>` to fill.
 * @param items
 * @param draw One item's `<li>`.
 * @param first How many to draw at once.
 */
function drawInChunks<T>(
  list: HTMLElement,
  items: readonly T[],
  draw: (item: T) => HTMLElement,
  first: number,
): void {
  let drawn = 0;
  const button = makeElement('button', {
    type: 'button',
    className: 'pfp-link-button',
    onclick: () => drawNext(IMPORT_ADD_CHUNK),
  });
  const more = makeElement('li', {className: 'pfp-import-more'}, [button]);
  const drawNext = (count: number) => {
    const next = items.slice(drawn, drawn + count);
    drawn += next.length;
    const left = items.length - drawn;
    // Before the button, which keeps the focus while more are left.
    if (more.isConnected) {
      more.before(...next.map(draw));
    } else {
      list.append(...next.map(draw));
    }
    if (!left) {
      more.remove();
      return;
    }
    button.textContent =
      `Show ${Math.min(left, IMPORT_ADD_CHUNK).toLocaleString('en')} ` +
      `more (${left.toLocaleString('en')} not shown)`;
    if (!more.isConnected) list.append(more);
  };
  drawNext(first);
}

/** Hands a file dropped on the page to the open Import dialog. */
let importFileHandler: ((file: File) => void) | null = null;

/**
 * @param invalid Count per reason.
 * @return e.g. " · 3 left out (other sites: 2, malformed: 1)".
 */
export function leftOutText(invalid: Record<string, number>): string {
  const parts = Object.entries(invalid).map(
    ([reason, n]) =>
      `${(IMPORT_REASONS as Record<string, string>)[reason] || reason}: ${n}`,
  );
  if (!parts.length) return '';
  const total = Object.values(invalid).reduce((sum, n) => sum + n, 0);
  return ` · ${total} left out (${parts.join(', ')})`;
}

/**
 * The list page's Import (D10): an exported file (Choose file, or one
 * dropped on the page) or the text Copy gave on another device, then a
 * preview of what it would do, and nothing written before Apply.
 * Everything the file says is shown as plain text.
 * @param {{id: number, name: string}} user
 * @param file A file dropped on the page.
 */
export function openImportDialog(user: User, file: File | null = null) {
  if (isOverlayOpen()) {
    // A file dropped over another window is not lost without a word
    // (Resolved 60).
    if (file && importFileHandler) {
      importFileHandler(file);
    } else if (file) {
      showToast('Close the open window first, then drop the file again.', {
        error: true,
      });
    }
    return;
  }
  let parsed: ReadImport | null = null;
  let local: PageRecord[] = [];
  let readSeq = 0;
  let pasteTimer: ReturnType<typeof setTimeout> | number = 0;
  let busy = false;
  /** URLs unticked in an Add preview. */
  const skip = new Set<string>();

  const fileInput = makeElement('input', {
    type: 'file',
    accept: '.json,application/json',
    hidden: true,
    onchange: () => {
      const [chosen] = fileInput.files as FileList;
      fileInput.value = '';
      if (chosen) void loadFile(chosen);
    },
  });
  const fileName = makeElement('span', {className: 'pfp-import-file'});
  const pasteBox = makeElement('textarea', {
    name: 'paste',
    rows: 3,
    spellcheck: 'false',
    autocomplete: 'off',
    'aria-label': 'Exported text',
    placeholder: 'Or paste the text copied with Export',
    oninput: () => {
      clearTimeout(pasteTimer);
      pasteTimer = setTimeout(() => {
        fileName.textContent = '';
        void read(pasteBox.value);
      }, IMPORT_PASTE_DELAY_MS);
    },
  });
  const errorLine = makeElement('p', {
    className: 'pfp-form-error',
    role: 'alert',
    hidden: true,
  });
  const preview = makeElement('div', {className: 'pfp-import-preview'});
  const countsLine = makeElement('p', {className: 'pfp-import-counts'});
  // Shown when the result would pass ENTRY_LIMIT (Resolved 53).
  const limitLine = makeElement('p', {
    className: 'pfp-import-warning',
    hidden: true,
  });
  const memoBox = makeElement('input', {
    type: 'checkbox',
    name: 'memos',
    checked: true,
    onchange: update,
  });
  // Importing this account's own Backup by hand is what sync does (feature
  // E, E.6): said with the preview until it is dismissed for the account.
  let hintDismissed = true;
  const syncHint = makeElement(
    'div',
    {className: 'pfp-sync-hint', role: 'note', hidden: true},
    [
      makeElement('p', {
        text:
          'Sync through GitHub keeps this list the same on your devices, ' +
          'with no exporting and importing.',
      }),
      makeElement('span', {className: 'pfp-sync-hint-buttons'}, [
        makeElement('button', {
          type: 'button',
          text: 'Turn on sync…',
          onclick: () => {
            overlays.dialogClose?.();
            openSyncDialog(user);
          },
        }),
        makeElement('button', {
          type: 'button',
          className: 'pfp-link-button',
          text: "Don't show again",
          onclick: () => {
            hintDismissed = true;
            syncHint.hidden = true;
            dismissSyncHint(user.id).catch(err =>
              console.warn(LOG_PREFIX, err),
            );
          },
        }),
      ]),
    ],
  );
  const showHint = () => {
    syncHint.hidden =
      hintDismissed ||
      parsed?.mode !== 'sync' ||
      !isSyncAllowed() ||
      Boolean(syncTokenFor(user.id));
  };
  isSyncHintDismissed(user.id).then(
    dismissed => {
      hintDismissed = dismissed;
      showHint();
    },
    err => console.warn(LOG_PREFIX, err),
  );
  const applyButton = makeElement('button', {
    type: 'button',
    className: 'button-primary',
    text: 'Apply',
    disabled: true,
    onclick: apply,
  });

  function setError(message: string) {
    errorLine.textContent = message;
    errorLine.hidden = !message;
  }

  /** @param chosen */
  async function loadFile(chosen: File) {
    clearTimeout(pasteTimer);
    pasteBox.value = '';
    fileName.textContent = chosen.name;
    const seq = ++readSeq;
    try {
      const text = await readImportFile(chosen);
      if (seq === readSeq) await read(text);
    } catch (err) {
      if (seq !== readSeq) return;
      parsed = null;
      setError((err as Error).message || String(err));
      show();
    }
  }

  /** @param text */
  async function read(text: string) {
    const seq = ++readSeq;
    parsed = null;
    skip.clear();
    const result = text.trim() ? parseImport(text, user) : null;
    if (result && result.ok) {
      try {
        local = await listAllRecords(user.id);
      } catch (err) {
        if (seq !== readSeq) return;
        setError(describeError(err));
        show();
        return;
      }
    }
    if (seq !== readSeq) return;
    parsed = result && result.ok ? result : null;
    setError(result && !result.ok ? result.error : '');
    show();
  }

  /** @return The plan for what is shown, on the snapshot. */
  function plan(): ImportPlan {
    return parsed!.mode === 'sync'
      ? planSync(user.id, local, parsed!.pages)
      : planAdd(user.id, local, parsed!.pages, {
          includeMemos: memoBox.checked,
          skip,
          now: Date.now(),
        });
  }

  /**
   * A Sync preview's list: a heading with the count, then every page, a
   * title over an address, IMPORT_LIST_MAX at first (`drawInChunks`).
   * @param heading e.g. 'It adds'.
   * @param items
   * @param describe The title line and the address line of one item.
   * @param className For the heading.
   * @return Nothing when there are no items.
   */
  function changeList<T>(
    heading: string,
    items: T[],
    describe: (item: T) => [string, string],
    className = '',
  ): HTMLElement[] {
    if (!items.length) return [];
    const list = makeElement('ul', {className: 'pfp-import-changes'});
    drawInChunks(
      list,
      items,
      item => {
        const [title, address] = describe(item);
        return makeElement('li', {}, [
          makeElement('span', {text: title}),
          makeElement('span', {
            className: 'pfp-import-item-url',
            text: address,
          }),
        ]);
      },
      IMPORT_LIST_MAX,
    );
    return [
      makeElement('p', {
        className,
        text: `${heading} ${countOf(items.length, 'saved page')}:`,
      }),
      list,
    ];
  }

  /** Builds the preview for a newly read export. */
  function show() {
    if (!parsed) {
      preview.replaceChildren();
      update();
      return;
    }
    const from = parsed.userName ? `@${parsed.userName}` : 'no name';
    const line = (text: string, className = '') =>
      makeElement('p', {className, text});
    const nodes = [];
    if (parsed.mode === 'sync') {
      // Sync mode here, so the plan lists the pages it touches.
      const {added, changed, removed} = plan() as SyncPlan;
      nodes.push(
        line(
          `From ${from}: a Backup of this ` +
            'account. It is merged into this list; the newer change wins.',
        ),
      );
      // The account id in a file can be typed by anyone: a different
      // name is worth a second look before anything is removed.
      if (
        parsed.userName &&
        parsed.userName.toLowerCase() !== user.name.toLowerCase()
      ) {
        nodes.push(
          line(
            `It names the account @${parsed.userName}, not ` +
              `@${user.name}. Apply only if you made this export.`,
            'pfp-import-warning',
          ),
        );
      }
      nodes.push(countsLine, limitLine, syncHint);
      // Every page it touches, by title and address (final review R12):
      // the account id in a file can be typed by anyone, so the counts
      // alone could hide a page sent somewhere else.
      nodes.push(
        ...changeList('It adds', added, page => [
          page.title,
          toSitePath(page.url),
        ]),
        ...changeList('It changes', changed, ({before, after, fields}) => [
          before.title === after.title
            ? after.title
            : `${before.title} → ${after.title}`,
          (before.url === after.url
            ? toSitePath(after.url)
            : `${toSitePath(before.url)} → ${toSitePath(after.url)}`) +
            (fields.length ? ` · ${fields.join(', ')}` : ''),
        ]),
        ...changeList(
          'It removes',
          removed,
          page => [page.title, toSitePath(page.url)],
          'pfp-import-warning',
        ),
      );
    } else {
      nodes.push(
        line(
          `From ${from}: pages to add to your list. Nothing ` +
            'saved here changes.',
        ),
      );
      nodes.push(countsLine, limitLine);
      const saved = new Set(local.filter(isActive).map(record => record.url));
      if (parsed.pages.some(page => page.memo && !saved.has(page.url))) {
        nodes.push(
          makeElement('label', {className: 'pfp-check'}, [
            memoBox,
            'Include memos',
          ]),
        );
      }
      const pages = parsed.pages;
      const tickOf = (page: (typeof pages)[number]) => {
        const already = saved.has(page.url);
        const tick = makeElement('input', {
          type: 'checkbox',
          checked: !already && !skip.has(page.url),
          disabled: already,
          onchange: () => {
            if (tick.checked) {
              skip.delete(page.url);
            } else {
              skip.add(page.url);
            }
            update();
          },
        });
        return makeElement('li', {}, [
          makeElement('label', {className: 'pfp-check pfp-import-item'}, [
            tick,
            makeElement('span', {}, [
              makeElement('span', {text: page.title}),
              makeElement('span', {
                className: 'pfp-import-item-url',
                text: already
                  ? `${toSitePath(page.url)} · saved`
                  : toSitePath(page.url),
              }),
            ]),
          ]),
        ]);
      };
      // The ticks a chunk at a time; a page not drawn yet stays ticked.
      const list = makeElement('ul', {className: 'pfp-import-list'});
      drawInChunks(list, pages, tickOf, IMPORT_ADD_CHUNK);
      // Every page at once, drawn or not (final review R52).
      const addable = pages.filter(page => !saved.has(page.url));
      const tickAll = (on: boolean) => {
        for (const {url} of addable) {
          if (on) {
            skip.delete(url);
          } else {
            skip.add(url);
          }
        }
        const boxes = list.querySelectorAll<HTMLInputElement>(
          'input[type="checkbox"]:not(:disabled)',
        );
        for (const box of boxes) box.checked = on;
        update();
      };
      const choice = (text: string, on: boolean) =>
        makeElement('button', {
          type: 'button',
          className: 'pfp-link-button',
          text,
          onclick: () => tickAll(on),
        });
      if (addable.length > 1) {
        nodes.push(
          makeElement('p', {className: 'pfp-import-select'}, [
            choice('Select all', true),
            ' · ',
            choice('Select none', false),
          ]),
        );
      }
      nodes.push(list);
    }
    preview.replaceChildren(...nodes);
    showHint();
    update();
  }

  /** Counts and Apply follow the ticks without rebuilding the list. */
  function update() {
    if (!parsed) {
      applyButton.disabled = true;
      return;
    }
    const planned = plan();
    const {counts} = planned;
    const parts =
      parsed.mode === 'sync'
        ? [
            [counts.added, 'new'],
            [counts.updated, 'updated'],
            [counts.removed, 'removed'],
            [counts.unchanged, 'unchanged'],
          ]
        : [
            [counts.added, 'to add'],
            [counts.already, 'already saved'],
          ];
    countsLine.textContent =
      parts
        .filter(([n], i) => n || i < 2)
        .map(([n, label]) => `${n} ${label}`)
        .join(' · ') + leftOutText(parsed.invalid);
    const changes =
      parsed.mode === 'sync'
        ? counts.added + counts.updated + counts.removed
        : counts.added;
    const total = savedAfter(local, planned);
    const over = total > ENTRY_LIMIT;
    const limit = ENTRY_LIMIT.toLocaleString('en');
    const room = Math.max(0, ENTRY_LIMIT - local.filter(isActive).length);
    limitLine.textContent = !over
      ? ''
      : parsed.mode === 'sync'
        ? `This would make ${total.toLocaleString('en')} pages, over the ` +
          `limit of ${limit}. Remove some pages first.`
        : `Only ${countOf(room, 'more page')} fit (the limit is ${limit}). ` +
          'Untick some to go on.';
    limitLine.hidden = !over;
    applyButton.disabled = busy || changes === 0 || over;
  }

  async function apply() {
    if (!parsed || busy) return;
    busy = true;
    update();
    try {
      const counts = await applyImport(user, parsed, {
        includeMemos: memoBox.checked,
        skip,
      });
      // Apply is a button of the open dialog.
      close!();
      showToast(
        parsed.mode === 'sync'
          ? `Imported: ${counts.added} new, ${counts.updated} updated, ` +
              `${counts.removed} removed.`
          : `Added ${countOf(counts.added, 'saved page')}.`,
        {long: true},
      );
      notifyPagesChanged();
    } catch (err) {
      console.error(LOG_PREFIX, err);
      setError(describeError(err));
      busy = false;
      update();
    }
  }

  const close = openModal({
    heading: 'Import Favorite Pages',
    body: [
      makeElement('div', {className: 'pfp-import-source'}, [
        makeElement('button', {
          type: 'button',
          text: 'Choose file…',
          onclick: () => fileInput.click(),
        }),
        fileName,
        fileInput,
      ]),
      pasteBox,
      errorLine,
      preview,
    ],
    buttons: [applyButton],
    onClose: () => {
      clearTimeout(pasteTimer);
      readSeq++;
      importFileHandler = null;
    },
  });
  if (!close) return;
  importFileHandler = loadFile;
  if (file) void loadFile(file);
}

/**
 * Dropping a file anywhere on the list page opens Import with it (D10).
 * Only drags that carry files show the drop overlay; the file goes
 * through the same checks as one chosen in the dialog.
 * @param {{id: number, name: string}} user
 */
export function initImportDrop(user: User) {
  const overlay = makeElement(
    'div',
    {
      className: 'pfp-drop-overlay',
      hidden: true,
      'aria-hidden': 'true',
    },
    [makeElement('p', {text: 'Drop the exported file to import it'})],
  );
  document.body.appendChild(overlay);
  let depth = 0;
  const carriesFiles = (event: DragEvent) =>
    Boolean(event.dataTransfer) &&
    // Boolean() has just said the transfer is there.
    [...event.dataTransfer!.types].includes('Files');
  window.addEventListener('dragenter', event => {
    if (!carriesFiles(event)) return;
    depth++;
    overlay.hidden = false;
  });
  window.addEventListener('dragleave', event => {
    if (!carriesFiles(event)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) overlay.hidden = true;
  });
  window.addEventListener('dragover', event => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    // carriesFiles has just seen the transfer.
    event.dataTransfer!.dropEffect = 'copy';
  });
  window.addEventListener('drop', event => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    depth = 0;
    overlay.hidden = true;
    const [file] = event.dataTransfer!.files;
    if (file) openImportDialog(user, file);
  });
}
