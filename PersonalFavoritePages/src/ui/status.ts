// A saved page's status chips (B.6), for the list page's rows and the
// panel's options. Their look is Danbooru's forum topic labels.
import type {PageStatus} from '../model/status';
import {makeElement} from './dom';

/**
 * @param status
 * @param onAlias Makes the ALIASED chip a button that opens the choice
 *     (given the button, to place a menu under it).
 * @return The chips, or null when there are none.
 */
export function makeStatusChips(
  status: PageStatus,
  onAlias?: (button: HTMLElement) => void,
): HTMLElement | null {
  if (!status.chips.length) return null;
  return makeElement(
    'span',
    {className: 'pfp-statuses'},
    status.chips.map(({text, tone, title}) => {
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
  );
}
