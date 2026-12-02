// The list page's paginator, in Danbooru's own markup (task L).
import {makeElement} from '../../ui/dom';
import {makeIcon} from '../../ui/icons';
import {listPageHref} from './address';

/** Page numbers shown either side of the current one, as on Danbooru. */
const PAGER_WINDOW = 4;

/** What the paginator's links and ellipsis do. */
export interface PagerActions {
  /** A page link's plain click. */
  goTo(n: number): void;
  /** The ellipsis's answer, already clamped to 1..last. */
  jump(n: number): void;
}

/**
 * Danbooru's numbered paginator with its own classes, so it looks the
 * same in every theme: arrows, the first and last page, PAGER_WINDOW
 * pages either side of the current one and an ellipsis for each gap.
 * Phones show only the first, current and last page (desktop-only /
 * mobile-only), as on Danbooru. An ellipsis asks for a page to jump to,
 * as Danbooru's does (paginator_component.js), but turns the page in
 * place instead of loading it again.
 * @param current
 * @param last
 * @param actions
 */
export function makePager(
  current: number,
  last: number,
  actions: PagerActions,
): HTMLElement {
  const left = Math.max(2, current - PAGER_WINDOW);
  const right = Math.min(last - 1, current + PAGER_WINDOW);
  const gap = (mobileOnly: boolean) =>
    makeElement(
      'button',
      {
        type: 'button',
        className: mobileOnly
          ? 'paginator-ellipsis mobile-only'
          : 'paginator-ellipsis',
        'aria-label': 'Jump to page',
        title: 'Jump to page',
        onclick: (event: Event) => {
          // Danbooru's own handler sits on the document for the same class
          // and would load the page again: this one answers instead.
          event.preventDefault();
          event.stopPropagation();
          jumpToPage(last, actions.jump);
        },
      },
      [makeIcon('more')],
    );
  const number = (n: number) => {
    if (n === current) {
      return makeElement('span', {
        className: 'paginator-current font-bold',
        'aria-current': 'page',
        text: String(n),
      });
    }
    const edge = n === 1 || n === last;
    return makePageLink(
      n,
      edge ? 'paginator-page' : 'paginator-page desktop-only',
      String(n),
      actions.goTo,
    );
  };
  const arrow = (n: number, name: 'prev' | 'next', label: string) =>
    n >= 1 && n <= last
      ? makePageLink(
          n,
          `paginator-${name}`,
          makeIcon(name),
          actions.goTo,
          label,
        )
      : makeElement('span', {className: `paginator-${name}`}, [makeIcon(name)]);

  const items = [arrow(current - 1, 'prev', 'Previous page'), number(1)];
  if (left === 2 && current > 2) items.push(gap(true));
  if (left > 2) items.push(gap(false));
  for (let n = left; n <= right; n++) items.push(number(n));
  if (right < last - 1) items.push(gap(false));
  if (right === last - 1 && current < last - 1) items.push(gap(true));
  if (last > 1) items.push(number(last));
  items.push(arrow(current + 1, 'next', 'Next page'));
  return makeElement(
    'div',
    {
      className:
        'paginator numbered-paginator mt-8 mb-4 space-x-2 ' +
        'flex justify-center items-center pfp-paginator',
      role: 'navigation',
      'aria-label': 'Pages',
    },
    items,
  );
}

/**
 * A real link, so middle-click and Ctrl+click open that page in a new
 * tab; a plain click turns the page in place.
 * @param n
 * @param className
 * @param content
 * @param goTo
 * @param label
 */
function makePageLink(
  n: number,
  className: string,
  content: string | Node,
  goTo: (n: number) => void,
  label?: string,
): HTMLElement {
  return makeElement(
    'a',
    {
      className: className,
      href: listPageHref(n),
      'aria-label': label,
      onclick: (event: MouseEvent) => {
        if (
          event.button !== 0 ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        goTo(n);
      },
    },
    [content],
  );
}

/**
 * The paginator's ellipsis: asks for a page number, as Danbooru does,
 * and turns to it; a number past either end goes to that end, and
 * anything that is not a number does nothing.
 * @param last
 * @param jump
 */
function jumpToPage(last: number, jump: (n: number) => void) {
  const answer = window.prompt(`Jump to page (1–${last}):`);
  if (answer === null) return;
  const n = Number.parseInt(answer.trim(), 10);
  if (!Number.isFinite(n)) return;
  const target = Math.min(Math.max(n, 1), last);
  jump(target);
}
