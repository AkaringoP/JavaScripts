// Tag memo flags (A2.6, A2.7): on Danbooru's upload page and post edit
// form, every tag in the tag box that has a memo (a saved wiki or artist
// page) gets an index flag in a row just before the related tags. Danbooru
// markup from danbooru/danbooru bbd9f40: the tag box `#post_tag_string`,
// `#related-tags-container` (_container.html.erb, upload_post_component),
// the tag counter `[data-tag-counter]` (tag_counter.js), and the edit
// dialog `#edit-dialog`, which takes the same `form#form` node and gives
// it back on close (posts.js open_edit_dialog / close_edit_dialog).
import {LOG_PREFIX} from '../config';
import {
  buildMemoIndex,
  knownCategories,
  lookUpCategories,
} from '../features/tag-memo/memo-index';
import type {TagMemo} from '../features/tag-memo/memo-index';
import {
  flagLabel,
  matchMemos,
  sortFlags,
  splitTagInput,
} from '../features/tag-memo/parse';
import type {User} from '../model/user';
import {stateRefreshers} from '../registry';
import {readTagCache} from '../storage/tag-cache';
import {makeElement} from '../ui/dom';
import {makeIcon} from '../ui/icons';

const TAG_FIELD = '#post_tag_string';
const RELATED_TAGS = '#related-tags-container';
const TAG_COUNTER = `[data-tag-counter][data-for="${TAG_FIELD}"]`;
const EDIT_DIALOG = '#edit-dialog';
const ROW_ID = 'pfp-tag-flags';
/** Typing settles for this long before the flags follow. */
const INPUT_DELAY_MS = 150;
/**
 * The tag box is compared with its last text this often, for changes no
 * event reports (another script setting the value, a form reset).
 */
const POLL_MS = 1000;

/** One flag: a tag in the box that has memos. */
export interface Flag {
  tag: string;
  /** TAG_CATEGORY, or null while unknown (a neutral flag). */
  category: number | null;
  memos: readonly TagMemo[];
}

/** The row and how to draw flags in it. */
interface FlagRow {
  element: HTMLElement;
  render: (flags: readonly Flag[]) => void;
}

/**
 * @param root
 * @return Category by tag from the page's own tag links: the post's tag
 *     list and the related tags carry `tag-type-N` on the element with
 *     `data-tag-name` or on its list item.
 */
function categoriesOnPage(root: ParentNode): Map<string, number> {
  const found = new Map<string, number>();
  for (const node of root.querySelectorAll<HTMLElement>('[data-tag-name]')) {
    const holder = node.closest('[class*="tag-type-"]');
    const match = holder && /\btag-type-(\d)\b/.exec(holder.className);
    const tag = node.dataset.tagName;
    if (match && tag && !found.has(tag)) found.set(tag, Number(match[1]));
  }
  return found;
}

/**
 * @param flag
 * @return Its button: the category cap (with the count when two pages
 *     hold memos for it) over the film with the tag's first characters.
 */
function makeFlag(flag: Flag): HTMLElement {
  const count = flag.memos.length;
  return makeElement(
    'button',
    {
      // Never `submit`: the flags sit inside the upload and edit forms.
      type: 'button',
      className: 'pfp-flag',
      'data-category': flag.category === null ? 'unknown' : flag.category,
      'data-tag': flag.tag,
      title: flag.tag,
      'aria-label': `Memo for ${flag.tag}`,
      'aria-expanded': 'false',
      // Pressing a flag keeps the tag box's focus and caret.
      onmousedown: (event: MouseEvent) => event.preventDefault(),
    },
    [
      makeElement('span', {
        className: 'pfp-flag-cap',
        text: count > 1 ? String(count) : '',
      }),
      makeElement('span', {
        className: 'pfp-flag-label',
        text: flagLabel(flag.tag),
      }),
    ],
  );
}

/** @return The row: a bookmark, then the flags standing on a baseline. */
function createFlagRow(): FlagRow {
  const strip = makeElement('div', {
    className: 'pfp-flag-strip',
    role: 'group',
    'aria-label': 'Favorite Pages memos for these tags',
  });
  const element = makeElement(
    'div',
    {id: ROW_ID, className: 'pfp-tag-flags', hidden: true},
    [
      makeElement('div', {className: 'pfp-flag-row'}, [
        makeIcon('bookmark'),
        strip,
      ]),
    ],
  );
  let drawn = '';
  return {
    element,
    render(flags) {
      // Redrawn only when something shown changed, so a flag being
      // pressed or hovered is not replaced under the pointer.
      const key = JSON.stringify(
        flags.map(f => [f.tag, f.category, f.memos.map(m => m.page.id)]),
      );
      if (key === drawn) return;
      drawn = key;
      element.hidden = flags.length === 0;
      strip.replaceChildren(...flags.map(makeFlag));
    },
  };
}

/**
 * Puts the row where it belongs: just before the related tags; in the
 * edit dialog, between the "Tags" line and the tag box, as the dialog's
 * top part is what stays in view.
 * @param row
 * @param field The tag box.
 */
function placeRow(row: HTMLElement, field: HTMLElement): void {
  const inDialog = field.closest(EDIT_DIALOG) !== null;
  const anchor = inDialog
    ? (field.closest('div.input') ?? field.parentElement)
    : document.querySelector(RELATED_TAGS);
  if (anchor && row.nextElementSibling !== anchor) anchor.before(row);
}

/**
 * Starts the flags on a page with a tag box. Pages without one get
 * nothing: no row, no listeners, no timer.
 * @param user
 */
export function initTagFlags(user: User): void {
  const field = document.querySelector<HTMLTextAreaElement>(TAG_FIELD);
  if (!field) return;
  if (!document.querySelector(RELATED_TAGS)) {
    console.warn(LOG_PREFIX, 'no #related-tags-container: memo flags left out');
    return;
  }
  const row = createFlagRow();
  placeRow(row.element, field);

  let index = new Map<string, TagMemo[]>();
  /** Categories from the cache and from lookups made on this page. */
  const categories = new Map<string, number>();
  /** Tags already asked about, so a tag Danbooru does not know is asked once. */
  const asked = new Set<string>();
  let lastText: string | null = null;

  const refresh = (force = false) => {
    const text = field.value;
    if (!force && text === lastText) return;
    lastText = text;
    const matched = matchMemos(splitTagInput(text), index);
    const {known, missing} = knownCategories(
      matched.map(flag => flag.tag),
      index,
      categoriesOnPage(document),
      categories,
    );
    row.render(
      sortFlags(
        matched.map(flag => ({...flag, category: known.get(flag.tag) ?? null})),
      ),
    );
    const ask = missing.filter(name => !asked.has(name));
    if (!ask.length) return;
    for (const name of ask) asked.add(name);
    void lookUpCategories(user.id, ask, Date.now()).then(found => {
      for (const [name, category] of found) categories.set(name, category);
      if (found.size) refresh(true);
    });
  };

  const reload = async () => {
    try {
      const now = Date.now();
      const [built, cache] = await Promise.all([
        buildMemoIndex(user.id, now),
        readTagCache(user.id, now),
      ]);
      index = built;
      for (const [name, category] of cache.categories) {
        if (!categories.has(name)) categories.set(name, category);
      }
    } catch (err) {
      console.error(LOG_PREFIX, err);
      return;
    }
    refresh(true);
  };
  // A memo saved, edited or removed (here or in another tab) redraws.
  stateRefreshers.add(reload);
  void reload();

  // Typing (a native input event), and everything else that changes the
  // box through Danbooru's own code: the related tags and autocomplete
  // fire jQuery-only events, but the tag counter rewrites its text each
  // time (tag_counter.js update).
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => refresh(), INPUT_DELAY_MS);
  };
  field.addEventListener('input', soon);
  const counter = document.querySelector(TAG_COUNTER);
  if (counter) {
    new MutationObserver(soon).observe(counter, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }
  setInterval(() => refresh(), POLL_MS);

  // The edit dialog: opening adds jQuery UI's wrapper to <body>; closing
  // hands the form back to its place. Either way the row moves with it.
  const home = field.form?.parentElement;
  const onMove = () => placeRow(row.element, field);
  new MutationObserver(onMove).observe(document.body, {childList: true});
  if (home) new MutationObserver(onMove).observe(home, {childList: true});
}
