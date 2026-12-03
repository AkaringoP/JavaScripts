// A saved page's status chips (B.6), for the list page's rows and the
// panel's options. Their look is Danbooru's forum topic labels.
import type {PageStatus} from '../model/status';
import {makeElement} from './dom';

/**
 * @param status
 * @param onAlias Makes the ALIASED chip a button that opens the choice
 *     (given the button, to place a menu under it).
 * @param lead Chips that go first: a watched page's (feature C).
 * @return The chips, or null when there are none.
 */
export function makeStatusChips(
  status: PageStatus,
  onAlias?: (button: HTMLElement) => void,
  lead: readonly HTMLElement[] = [],
): HTMLElement | null {
  if (!status.chips.length && !lead.length) return null;
  return makeElement('span', {className: 'pfp-statuses'}, [
    ...lead,
    ...status.chips.map(({text, tone, title}) => {
      const className = `pfp-status pfp-status-${tone}`;
      return tone === 'alias' && onAlias
        ? makeElement('button', {
            type: 'button',
            className,
            title,
            text,
            'aria-haspopup': 'menu',
            'aria-expanded': 'false',
            onclick: (event: Event) =>
              onAlias(event.currentTarget as HTMLElement),
          })
        : makeElement('span', {className, title, text});
    }),
  ]);
}

/**
 * The NEW label of a watched page whose last check found new items
 * (feature C), in the look of the "New" label on Danbooru's forum
 * (`topic-status label new`): a link to only those items, where there is
 * an address for them and the label is not inside a link already.
 * @param noun What the items are ('posts' or 'items').
 * @param href The address of only the new items.
 * @param onFollow Called on a click or a middle click of the link.
 */
export function makeNewChip(
  noun: string,
  href: string | null = null,
  onFollow?: (event: MouseEvent) => void,
): HTMLElement {
  const className = 'pfp-status pfp-status-new';
  if (!href) {
    return makeElement('span', {
      className,
      title: `New ${noun} since you last looked`,
      text: 'NEW',
    });
  }
  return makeElement('a', {
    className,
    href,
    title: `Open only the new ${noun}`,
    text: 'NEW',
    onclick: onFollow,
    onauxclick: onFollow,
  });
}

/**
 * The label of a watched page past the first WATCH_LIMIT in the custom
 * order, which is not checked (feature C).
 * @param limit WATCH_LIMIT.
 */
export function makeUncheckedChip(limit: number): HTMLElement {
  return makeElement('span', {
    className: 'pfp-status pfp-status-unchecked',
    title:
      `Not checked for new items: more than ${limit} pages are watched, ` +
      `and only the first ${limit} in your order are checked`,
    text: 'Not checked',
  });
}
