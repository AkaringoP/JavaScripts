// The list page's Help & Settings (phase 2, T2.4 #8; Resolved 58; tabs
// and Settings, user request 2026-12-03).
import {
  ENTRY_LIMIT,
  EXPORT_HOTKEY,
  FILTER_HOTKEY,
  IMPORT_HOTKEY,
  LIST_HOTKEY,
  README_URL,
  SAVE_HOTKEY,
} from '../config';
import {app} from '../registry';
import {isOverlayOpen, makeElement, prefersReducedMotion} from '../ui/dom';
import {hotkeyKeys} from '../ui/keys';
import {openModal} from '../ui/modal';
import {makeSettingsPanel} from './settings-panel';

/** The two tabs of Help & Settings. */
export type HelpTab = 'help' | 'settings';

/** A Help topic's body folded away: what `foldSmoothly` grows it from. */
const FOLDED: Keyframe = {height: '0px', marginBottom: '0px', opacity: 0};

/**
 * @param body
 * @return What a topic's body shows now, mid-fold too.
 */
function foldState(body: HTMLElement): Keyframe {
  const style = getComputedStyle(body);
  return {
    height: `${body.getBoundingClientRect().height}px`,
    marginBottom: style.marginBottom,
    opacity: style.opacity,
  };
}

/**
 * A Help topic unfolds and folds smoothly (user request, 2026-12-04), as
 * our windows come and go: its body grows and fades in over 200ms,
 * slowing to a stop, and shrinks and fades out over 140ms, speeding up;
 * a click on the way turns it back from where it is. The `<details>`
 * stays open until the body has shrunk away. Under reduced motion, or
 * without animations (jsdom), it folds at once, as the browser does.
 * @param details
 * @param summary
 * @param body
 */
function foldSmoothly(
  details: HTMLDetailsElement,
  summary: HTMLElement,
  body: HTMLElement,
): void {
  let fold: Animation | null = null;
  let closing = false;
  summary.addEventListener('click', event => {
    if (prefersReducedMotion() || typeof body.animate !== 'function') return;
    event.preventDefault();
    const from = details.open ? foldState(body) : FOLDED;
    fold?.cancel();
    closing = details.open && !closing;
    details.open = true;
    const to = closing ? FOLDED : foldState(body);
    body.style.overflow = 'hidden';
    const running = body.animate([from, to], {
      duration: closing ? 140 : 200,
      easing: closing ? 'ease-in' : 'ease-out',
      fill: 'forwards',
    });
    fold = running;
    running.onfinish = () => {
      if (closing) details.open = false;
      closing = false;
      fold = null;
      running.cancel();
      body.style.removeProperty('overflow');
    };
  });
}

/**
 * @param node
 * @return The box that scrolls `node`, if any.
 */
function scrollerOf(node: HTMLElement): HTMLElement | null {
  for (let at = node.parentElement; at; at = at.parentElement) {
    const {overflowY} = getComputedStyle(at);
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      at.scrollHeight > at.clientHeight
    ) {
      return at;
    }
  }
  return null;
}

/**
 * The browser's find in page (Ctrl+F) unfolds a folded topic that holds
 * the match; it never folds one again. So a topic it unfolds folds the
 * one it unfolded before, and only the match's topic stays open (user
 * request, 2026-12-04). A topic the user opened, by a click or a key on
 * its summary, is left alone. The list is held still where the new topic
 * is, so the match does not slide away as a topic above it folds.
 * @param topics
 */
function followFind(topics: HTMLDetailsElement[]): void {
  // A summary pressed: its next toggle is the user's (the event comes
  // after the change, as a task).
  const pressed = new Set<HTMLDetailsElement>();
  const found = new Set<HTMLDetailsElement>();
  for (const details of topics) {
    details
      .querySelector('summary')
      ?.addEventListener('click', () => pressed.add(details));
    details.addEventListener('toggle', () => {
      const byUser = pressed.delete(details);
      if (!details.open) {
        found.delete(details);
        return;
      }
      if (byUser) return;
      const others = [...found].filter(other => other !== details);
      found.add(details);
      if (!others.length) return;
      const before = details.getBoundingClientRect().top;
      for (const other of others) other.open = false;
      const scroller = scrollerOf(details);
      if (scroller) {
        scroller.scrollTop += details.getBoundingClientRect().top - before;
      }
    });
  }
}

/**
 * The list page's Help & Settings (user request, 2026-12-03), two tabs:
 * - Help, a mini wiki: one topic per fold, all folded at first, with only
 *   what is needed to use the script; the keys are drawn as Danbooru draws
 *   them, and the README has the rest.
 * - Settings: every switch, in one place, never folded away.
 * Built from text nodes like everything else (no HTML strings).
 * @param options `tab` is the one shown first; `toSync` puts the focus on
 *     the sync row, for a sync window's Cancel coming back here.
 */
export async function openHelpDialog({
  tab = 'help',
  toSync = false,
}: {tab?: HelpTab; toSync?: boolean} = {}): Promise<void> {
  if (isOverlayOpen()) return;
  await app.settingsReady;
  const item = (...parts: (Node | string)[]) => makeElement('li', {}, parts);
  const section = (title: string, items: HTMLElement[]) => {
    const summary = makeElement('summary', {text: title});
    const body = makeElement('ul', {}, items);
    const details = makeElement('details', {className: 'pfp-help-section'}, [
      summary,
      body,
    ]);
    foldSmoothly(details, summary, body);
    return details;
  };
  const limit = ENTRY_LIMIT.toLocaleString('en');
  const helpPanel = makeElement('div', {className: 'pfp-help'}, [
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
            'without the dialog (Settings can turn this off).',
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
        item('On a saved page, the panel starts at that page.'),
        item(
          'Where Danbooru has a key of its own (the upload page docks ' +
            'its window with ',
          ...hotkeyKeys(SAVE_HOTKEY),
          ' and ',
          ...hotkeyKeys(LIST_HOTKEY),
          "), the key is Danbooru's: use the navbar buttons there.",
        ),
      ]),
      section('Arranging the list', [
        item(
          'The pin keeps a page at the top; new pages go right under ' +
            'the pinned ones.',
        ),
        item(
          'In Custom order, drag ≡ to move a page (with a finger, rest ' +
            'it on ≡ until the page pops out with a ring round it); ⋯ ' +
            'moves it one place up or down, to another list page, or to ' +
            'either end.',
        ),
        item(
          'Tick pages to remove several at once. After ticking a ' +
            'whole page, "Select all" takes every match, on every page.',
        ),
        item(
          'Removing a page asks first; "Don\'t ask again" stops that ' +
            'for single pages, and Settings turns it back on. Undo on ' +
            'the message that follows puts back what was removed.',
        ),
      ]),
      section('Memos', [
        item(
          'A saved page shows its memo at the top: click it for the ' +
            'whole memo. Settings can turn it off.',
        ),
        item(
          'When you upload or edit tags, a tag whose saved wiki or ' +
            'artist page has a memo gets a flag above the related tags: ' +
            'click or tap it to read the memo.',
        ),
        item(
          'Untick "Show this memo while tagging" in a page\'s save ' +
            'dialog to keep its flag away; Settings turns all flags off.',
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
      section('Pages that changed on Danbooru', [
        item(
          'Once a day, this page asks Danbooru about the posts, pools, ' +
            'forum topics and posts, comments, artists, BURs and wiki ' +
            'tags you saved. A page you have just saved, or one a sync ' +
            'brings in, is asked about the next time you open this list ' +
            'or the panel.',
        ),
        item(
          'A label says what changed. Deleted, Banned, Locked and ' +
            'Unavailable (gone, or hidden from your account) fade the ' +
            'page, as do an APPROVED or REJECTED BUR; PENDING and FAILED ' +
            'do not. "2 PENDING" on a topic counts its pending BURs.',
        ),
        item(
          'DEPRECATED and EMPTY (on no posts) strike a wiki page ' +
            'through: it is still worth reading.',
        ),
        item(
          "An artist's pages follow an alias or a merge on their own. " +
            'Any other aliased wiki page shows ALIASED → the new tag: ' +
            "click it (⋯ on a phone) to Replace it with the new tag's " +
            'wiki, Keep it as it is, or Remove it. The old wiki page ' +
            'asks the same.',
        ),
        item(
          'The Stale filter lists just the pages that need a look. ' +
            'After a check, a line above the list names those that ' +
            'newly do.',
        ),
      ]),
      section('New items and unread topics', [
        item(
          'The bell watches a post search, a list Danbooru shows newest ' +
            "first (notes, comments, forum posts, aliases…), or a tag's " +
            'wiki or artist page, which watches the posts with its tag. ' +
            'A faint bell says what to change to watch a page; a page ' +
            'that can never be watched has no bell.',
        ),
        item(
          'When this list or the panel opens, Danbooru is asked about ' +
            'each watched page at most every 10 minutes. NEW marks items ' +
            'made after the newest you saw on this device: click it to ' +
            'open only those. Opening the page itself reads it too.',
        ),
        item(
          'An old post that gains the tag is not new. To see those, ' +
            'watch /post_versions?search[added_tags_include_any]=tag.',
        ),
        item(
          'Saved forum topics need no bell: NEW shows while Danbooru has ' +
            'them as unread for you, and goes when you open the topic.',
        ),
        item(
          'The New items filter lists the pages marked NEW; the panel ' +
            'shows them first (Settings can leave them in place), and a ' +
            'dot on its button says there are some.',
        ),
      ]),
      section('Other devices and backups', [
        item(
          'Sync through GitHub (Settings tab) keeps the list the same on ' +
            'your devices, through two secret Gists in your own GitHub ' +
            'account. Each device connects once; Settings shows the last ' +
            'sync and can sync now or turn it off.',
        ),
        item(
          'Even with sync on, take a Backup now and then: it is your own ' +
            'copy, whatever happens to the Gists.',
        ),
        item(
          'Export (',
          ...hotkeyKeys(EXPORT_HOTKEY),
          '): Backup ' +
            'takes everything, to keep a copy or carry the list by hand; ' +
            "Share takes the saved pages' addresses and titles, for " +
            'another user.',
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
        item("On a phone, New, Export and Import are in Danbooru's menu (☰)."),
        item(
          'Your own Backup merges (the newer change wins), watches ' +
            'included; any other file only adds pages.',
        ),
      ]),
      section('Where your list is kept', [
        item(
          'In this browser, for each Danbooru account. Other browsers ' +
            'and devices have lists of their own: sync through GitHub, ' +
            'or use Export and Import to carry it over.',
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
  ]);
  followFind([...helpPanel.querySelectorAll<HTMLDetailsElement>('details')]);
  const panels: Record<HelpTab, HTMLElement> = {
    help: helpPanel,
    settings: makeSettingsPanel({
      // A sync window opened from here goes back here on Cancel.
      back: () => void openHelpDialog({tab: 'settings', toSync: true}),
      focusSync: toSync,
    }),
  };
  const names: Record<HelpTab, string> = {help: 'Help', settings: 'Settings'};
  const order: HelpTab[] = ['help', 'settings'];
  const tabs = order.map(name =>
    makeElement('button', {
      type: 'button',
      role: 'tab',
      id: `pfp-tab-${name}`,
      className: 'pfp-tab',
      'aria-controls': `pfp-tabpanel-${name}`,
      text: names[name],
      onclick: () => select(name),
      onkeydown: (event: KeyboardEvent) => {
        const step = {ArrowRight: 1, ArrowLeft: -1}[event.key];
        if (!step) return;
        event.preventDefault();
        const next =
          order[(order.indexOf(name) + step + order.length) % order.length];
        select(next);
        tabs[order.indexOf(next)].focus();
      },
    }),
  );
  for (const name of order) {
    panels[name].id = `pfp-tabpanel-${name}`;
    panels[name].setAttribute('role', 'tabpanel');
    panels[name].setAttribute('aria-labelledby', `pfp-tab-${name}`);
  }
  /** Shows one tab's panel; the other tab leaves the Tab order. */
  function select(shown: HelpTab) {
    order.forEach((name, i) => {
      const on = name === shown;
      tabs[i].setAttribute('aria-selected', String(on));
      tabs[i].tabIndex = on ? 0 : -1;
      panels[name].hidden = !on;
    });
  }
  select(tab);
  openModal({
    heading: 'Help & Settings',
    body: [
      makeElement(
        'div',
        {
          className: 'pfp-tabs',
          role: 'tablist',
          'aria-label': 'Help & Settings',
        },
        tabs,
      ),
      panels.help,
      panels.settings,
    ],
    buttons: [],
    closeText: 'Close',
  });
}
