// The alias band (B.5a, B.6): on a saved old wiki page whose tag was
// aliased to a tag that is not an artist's, a band at the top of #page
// asks what to do with the saved entry, as the list page's ALIASED chip
// does (features/alias-choice.ts). It sits above the memo band, and the
// memo band's setting leaves it alone: it asks for a decision. Once one
// is made it says what happened in one line, or goes.
import {ALIAS_BAND_ID, LOG_PREFIX} from '../config';
import {
  keepAliased,
  removeAliased,
  replaceAliased,
  type AliasedPage,
} from '../features/alias-choice';
import {wikiPageUrl} from '../features/wiki-alias';
import type {User} from '../model/user';
import {makeElement} from '../ui/dom';
import {makeIcon} from '../ui/icons';

/**
 * @param user
 * @param aliased The saved entry and the new tag.
 * @param taken Whether the new tag's wiki is saved already: then Replace
 *     is not offered, and the band says why.
 */
export function showAliasBand(
  user: User,
  aliased: AliasedPage,
  taken: boolean,
): void {
  const page = document.getElementById('page');
  if (!page) {
    console.warn(LOG_PREFIX, '#page not found; the alias is not shown');
    return;
  }
  document.getElementById(ALIAS_BAND_ID)?.remove();
  const {to} = aliased;
  const note = makeElement('span', {className: 'pfp-alias-band-text'});
  const action = (label: string, name: string, onclick: () => unknown) =>
    makeElement('button', {
      type: 'button',
      className: 'pfp-memo-band-action',
      title: name,
      'aria-label': name,
      text: label,
      onclick,
    });
  const actions = makeElement('span', {className: 'pfp-alias-band-actions'});
  const band = makeElement(
    'div',
    {
      id: ALIAS_BAND_ID,
      className: 'pfp-memo-band pfp-alias-band',
      role: 'group',
      'aria-label': 'Favorite Pages alias',
    },
    [
      makeElement('span', {className: 'pfp-alias-band-note'}, [
        makeIcon('bookmark'),
        note,
      ]),
      actions,
    ],
  );

  /** While an answer is being saved, no second one. */
  const busy = (on: boolean) => {
    for (const button of actions.querySelectorAll('button')) {
      button.disabled = on;
    }
  };

  /** The question, with Replace while the new tag's wiki is not saved. */
  const ask = (replaceable: boolean) => {
    note.textContent = replaceable
      ? `Favorite Pages: this tag was aliased to ${to}.`
      : `Favorite Pages: this tag was aliased to ${to}, ` +
        'which is saved already.';
    const replace = action('Replace', `Replace with ${to}`, async () => {
      busy(true);
      const done = await replaceAliased(user.id, aliased);
      if (done === 'moved') moved();
      else ask(done !== 'taken');
    });
    const keep = action('Keep', 'Keep this page as it is', async () => {
      busy(true);
      // A failed save leaves the question up (final review R22).
      if ((await keepAliased(user.id, aliased)) === 'failed') busy(false);
      else band.remove();
    });
    const remove = action('Remove', 'Remove from Favorite Pages', async () => {
      busy(true);
      if (await removeAliased(user.id, aliased)) band.remove();
      else busy(false);
    });
    actions.replaceChildren(...(replaceable ? [replace] : []), keep, remove);
  };

  /** Replaced: this page stays open; a link leads to the new one. */
  const moved = () => {
    const target = wikiPageUrl(to);
    note.replaceChildren(
      'Favorite Pages: moved to ',
      target ? makeElement('a', {href: target, text: to}) : to,
      '.',
    );
    actions.replaceChildren(action('Hide', 'Hide', () => band.remove()));
  };

  ask(!taken);
  page.prepend(band);
}
