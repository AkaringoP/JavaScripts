// Tag memo flags (A2.11): the memo panel under the row of flags, and the
// name line's words. Not a dialog: the tag box keeps its focus and caret,
// as every control here refuses focus on mousedown.
import {LOG_PREFIX} from '../../config';
import {openableUrl} from '../../model/latest';
import type {UserId} from '../../model/user';
import {makeElement} from '../../ui/dom';
import {makeIcon} from '../../ui/icons';
import {showToast} from '../../ui/toast';
import {removeSavedPage} from '../remove-page';
import {openSaveDialog} from '../save-dialog';
import type {TagMemo} from './memo-index';

/** How long Copy memo says "Copied". */
const COPIED_MS = 1500;

const CATEGORY_NAMES = new Map<number, string>([
  [0, 'General'],
  [1, 'Artist'],
  [3, 'Copyright'],
  [4, 'Character'],
  [5, 'Meta'],
]);

const SOURCE_NAMES = {wiki: 'Wiki page', artist: 'Artist page'} as const;

/** What the panel and the name line show of a flag. */
export interface PanelFlag {
  tag: string;
  category: number | null;
  memos: readonly TagMemo[];
}

/**
 * @param flag
 * @return e.g. "Wiki page · Character"; with two pages, both sources.
 */
export function flagMeta(flag: PanelFlag): string {
  const sources = [...new Set(flag.memos.map(m => SOURCE_NAMES[m.source]))];
  const category =
    flag.category === null ? undefined : CATEGORY_NAMES.get(flag.category);
  return [sources.join(', '), category].filter(Boolean).join(' · ');
}

/** Keeps the tag box's focus when a panel control is pressed. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * @param label
 * @param onclick
 * @param className
 */
function panelButton(
  label: string,
  onclick: () => unknown,
  className = 'pfp-flag-action',
): HTMLButtonElement {
  return makeElement('button', {
    type: 'button',
    className,
    text: label,
    onmousedown: keepFocus,
    onclick,
  });
}

/**
 * The panel of an opened flag: its name, where its memos come from, the
 * memos as text, and what can be done with them.
 * @param flag
 * @param options `field` is the tag box, which gets its caret back after
 *     a removal's confirm; `close` closes the panel.
 */
export function makeMemoPanel(
  flag: PanelFlag,
  {
    userId,
    field,
    close,
  }: {userId: UserId; field: HTMLTextAreaElement; close: () => void},
): HTMLElement {
  const single = flag.memos.length === 1;
  const actions = (memo: TagMemo) => [
    panelButton('Edit memo', () => openSaveDialog({url: memo.page.url})),
    makeElement('a', {
      className: 'pfp-flag-action',
      href: openableUrl(memo.page.url),
      // A new tab: leaving would lose the tags typed so far.
      target: '_blank',
      rel: 'noopener',
      text: 'Open page',
      onmousedown: keepFocus,
    }),
    panelButton(
      'Remove page',
      async () => {
        const {selectionStart, selectionEnd} = field;
        const removed = await removeSavedPage(userId, memo.page);
        if (!removed) return;
        field.focus({preventScroll: true});
        field.setSelectionRange(selectionStart, selectionEnd);
      },
      'pfp-flag-action pfp-flag-remove',
    ),
  ];
  const copy = panelButton('Copy memo', async () => {
    const text = flag.memos.map(memo => memo.page.memo).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
      setTimeout(() => (copy.textContent = 'Copy memo'), COPIED_MS);
    } catch (err) {
      console.warn(LOG_PREFIX, err);
      showToast(`Could not copy: ${(err as Error).message || err}`, {
        error: true,
      });
    }
  });
  copy.setAttribute('aria-live', 'polite');
  return makeElement(
    'div',
    {
      className: 'pfp-flag-panel',
      role: 'region',
      'aria-label': `Memo for ${flag.tag}`,
    },
    [
      makeElement('div', {className: 'pfp-flag-panel-head'}, [
        makeElement('strong', {
          className: 'pfp-flag-name',
          'data-category': flag.category ?? 'unknown',
          text: flag.tag,
        }),
        makeElement('span', {
          className: 'pfp-flag-meta',
          text: flagMeta(flag),
        }),
        makeElement(
          'button',
          {
            type: 'button',
            className: 'pfp-flag-close',
            title: 'Close',
            'aria-label': 'Close memo',
            onmousedown: keepFocus,
            onclick: close,
          },
          [makeIcon('remove')],
        ),
      ]),
      ...flag.memos.map(memo =>
        makeElement('div', {className: 'pfp-flag-memo'}, [
          makeElement('p', {
            className: 'pfp-flag-memo-text',
            text: memo.page.memo,
          }),
          single
            ? null
            : makeElement('span', {
                className: 'pfp-flag-meta',
                text: SOURCE_NAMES[memo.source],
              }),
          single
            ? null
            : makeElement(
                'div',
                {className: 'pfp-flag-actions'},
                actions(memo),
              ),
        ]),
      ),
      makeElement('div', {className: 'pfp-flag-actions'}, [
        copy,
        ...(single ? actions(flag.memos[0]) : []),
      ]),
    ],
  );
}
