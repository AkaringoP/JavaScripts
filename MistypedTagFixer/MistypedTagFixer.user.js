// ==UserScript==
// @name         Danbooru Mistyped Tag Fixer
// @namespace    https://github.com/AkaringoP
// @version      0.8.0
// @description  Catches a tag made by a typo right after you save, fixes it in one click, and remembers the fix so the same typo is corrected silently on later submits.
// @author       AkaringoP
// @license      MIT
// @match        *://danbooru.donmai.us/posts*
// @match        *://danbooru.donmai.us/uploads/*
// @match        *://danbooru.donmai.us/upload_media_assets/*
// @icon         https://danbooru.donmai.us/favicon.ico
// @updateURL    https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/MistypedTagFixer/MistypedTagFixer.user.js
// @downloadURL  https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/MistypedTagFixer/MistypedTagFixer.user.js
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @connect      github.com
// @connect      api.github.com
// @connect      gist.githubusercontent.com
// @sandbox      JavaScript
// ==/UserScript==

(() => {
  'use strict';

  // --- CONSTANTS ---

  /**
   * @const {number} A general tag added in this edit is asked about when
   * its post count after the save is at most this (a new tag has 1).
   */
  const LOW_COUNT_MAX = 3;

  /** @const {number} Most entries kept in each part of the dictionary. */
  const MAX_ENTRIES = 2000;

  /** @const {number} Danbooru's TagNameValidator::MAX_TAG_LENGTH. */
  const MAX_TAG_LENGTH = 170;

  /** @const {number} Longest chain of typo pairs followed (a → b → c). */
  const MAX_CHAIN = 5;

  /** @const {string} localStorage key of the dictionary. */
  const STORAGE_KEY = 'mtf:v1';

  /**
   * @const {string} sessionStorage key of the note a submit leaves for
   * the page that opens after it.
   */
  const PENDING_KEY = 'mtf:pending';

  /** @const {number} How long after its submit an edit's note counts. */
  const EDIT_WINDOW_MS = 10 * 60 * 1000;

  /** @const {number} The same for an upload's note. */
  const UPLOAD_WINDOW_MS = 2 * 60 * 1000;

  /** @const {number} Most cards on the screen; the rest wait their turn. */
  const MAX_CARDS = 3;

  /** @const {number} Most similar tags a card names. */
  const MAX_SUGGESTIONS = 3;

  /**
   * @const {number} The fewest posts a tag found by its first letters
   * has. Such a search lists every tag of a length; only those in real
   * use are worth a look.
   */
  const NEARBY_MIN_POSTS = 100;

  /**
   * @const {number} How much one edit between the typo and a tag counts
   * against the tag, in powers of ten of its post count: a tag one edit
   * further away needs a hundred times the posts to come first.
   */
  const EDIT_WEIGHT = 2;

  /**
   * @const {number} Above this many posts Danbooru's autocomplete lists
   * a tag first when its whole name is typed
   * (AutocompleteService#tag_word_matches: `large`, then `exact`). So a
   * tag this large that was typed in full and not taken was missing
   * from the menu: the menu was an older one.
   */
  const EXACT_FIRST_POSTS = 100;

  /** @const {number} Most autocomplete picks a submit's note carries. */
  const MAX_PICKS = 20;

  /** @const {number} Most other tags of the menu a pick keeps. */
  const MAX_PICK_OTHERS = 10;

  /** @const {number} How many tags one post count request names. */
  const COUNT_BATCH_NAMES = 100;

  /** @const {number} How long one such request's names are together. */
  const COUNT_BATCH_CHARS = 1500;

  /** @const {number} How many tags an import's message names. */
  const MAX_NAMED = 5;

  /** @const {string} What an export says it is. */
  const EXPORT_FORMAT = 'mtf-export';

  /**
   * @const {number} The longest text an import reads, and in bytes the
   * largest file: more than the fullest lists make (2.9 million
   * characters, every name at its longest; names are ASCII).
   */
  const MAX_IMPORT_CHARS = 4 * 1000 * 1000;

  /** @const {number} How many entries each list of a preview starts with. */
  const PREVIEW_FIRST = 20;

  /** @const {number} How many more "Show more" draws. */
  const PREVIEW_CHUNK = 100;

  /** @const {number} */
  const REQUEST_TIMEOUT_MS = 8000;

  /** @const {number} Danbooru's category number of general tags. */
  const GENERAL_CATEGORY = 0;

  /** @const {string} */
  const STYLE_ELEMENT_ID = 'mtf-style';

  // Danbooru markup the script reads (danbooru/danbooru at 3315bd4):
  // posts/partials/show/_edit.html.erb, upload_post_component.html.erb
  // and posts/index.html.erb (the quick edit form).

  /** @const {string} The tag box of the edit, upload and quick edit forms. */
  const TAG_BOX_SELECTOR = 'textarea[name="post[tag_string]"]';

  /** @const {string} The post's tags as the server gave them to the form. */
  const OLD_TAGS_SELECTOR = 'input[name="post[old_tag_string]"]';

  /** @const {string} A field only the upload form has. */
  const UPLOAD_FIELD_SELECTOR = 'input[name="upload_media_asset_id"]';

  /**
   * @const {string} Quick edit's Update button. Danbooru sends that form
   * from a click handler on it (post_mode_menu.js), with no submit event.
   */
  const QUICK_EDIT_SUBMIT_SELECTOR = '#quick-edit-form input[type="submit"]';

  // posts/show.html.erb, posts_helper.rb (image_container_data_attributes),
  // categorized_tag_list_entry_component.html.erb and
  // notice_component.html.erb.

  /** @const {string} The post on a post's page: its id, tags, uploader. */
  const POST_SELECTOR = '.image-container[data-id]';

  /** @const {string} A tag in the post's tag list: its name and category. */
  const TAG_ENTRY_SELECTOR = '#tag-list li[data-tag-name]';

  /** @const {string} A tag list entry's post count; the number is its title. */
  const POST_COUNT_SELECTOR = '.post-count';

  /** @const {string} The words of Danbooru's notice at the top of the page. */
  const NOTICE_SELECTOR = '#notice .prose';

  /**
   * @const {string} The tag counter over the tag box of the edit and
   *     upload forms (posts/partials/show/_edit.html.erb,
   *     upload_post_component.html.erb). TagCounter rewrites only its
   *     `.tag-count`, so a link put beside that stays.
   */
  const TAG_COUNTER_SELECTOR =
      '[data-tag-counter][data-for="#post_tag_string"]';

  // Danbooru's autocomplete menu (autocomplete.js, a jQuery UI
  // autocomplete; autocomplete_component.html.erb): one list for each
  // input, shown while it has results. Tab takes the first item when
  // none is active (Autocomplete.onTab).

  /** @const {string} */
  const MENU_SELECTOR = 'ul.ui-autocomplete';

  /** @const {string} An item: its tag is `data-autocomplete-value`. */
  const MENU_ITEM_SELECTOR = 'li.ui-menu-item[data-autocomplete-value]';

  /** @const {string} The item the keys or the mouse are on. */
  const MENU_ACTIVE_SELECTOR = '.ui-state-active';

  /** @const {string} The alias an item was found by, when it was. */
  const MENU_ALIAS_SELECTOR = '.autocomplete-antecedent';

  /** @const {string} The token Rails wants with every request that writes. */
  const CSRF_SELECTOR = 'meta[name="csrf-token"]';

  /**
   * @const {string} All CSS of the script. Colours are Danbooru's theme
   * variables (040_colors.scss at 3315bd4), so every theme works.
   */
  const GLOBAL_CSS = `
.mtf-toasts {
  position: fixed;
  right: 1rem;
  bottom: calc(1rem + var(--mtf-lift, 0px));
  /* Under Danbooru's dialogs (999) and its notice (9999). */
  z-index: 900;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  width: 22rem;
  max-width: calc(100vw - 2rem);
  max-height: calc(100vh - 2rem - var(--mtf-lift, 0px));
  overflow-y: auto;
  pointer-events: none;
}

.mtf-menu-layer {
  position: fixed;
  inset: 0;
  z-index: 901;
  pointer-events: none;
}

.mtf-menu-layer > * {
  pointer-events: auto;
}

.mtf-card {
  pointer-events: auto;
  border: 1px solid var(--default-border-color);
  border-radius: 0.5rem;
  padding: 0.5rem 0.75rem;
  background: var(--card-background-color);
  color: var(--text-color);
  box-shadow: var(--shadow-lg);
}

.mtf-card.mtf-busy .mtf-card-actions,
.mtf-card.mtf-busy .mtf-card-body {
  opacity: 0.6;
}

.mtf-card-head {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
}

.mtf-card-title {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.mtf-tag {
  font-weight: bold;
}

.mtf-muted {
  /* Danbooru's muted grey alone reads 3:1 on the light theme's white. */
  color: color-mix(in srgb, var(--muted-text-color) 70%, var(--text-color));
}

:is(.mtf-card, .mtf-dialog) button.mtf-close,
:is(.mtf-card, .mtf-dialog) button.mtf-close:hover,
:is(.mtf-card, .mtf-dialog) button.mtf-close:active {
  flex: none;
  margin: -0.25rem -0.5rem 0 0;
  border: 0;
  padding: 0.25rem 0.5rem;
  background: none;
  box-shadow: none;
  color: var(--muted-text-color);
  font-size: 1.25rem;
  line-height: 1;
}

:is(.mtf-card, .mtf-dialog) button.mtf-close:hover {
  color: var(--text-color);
}

.mtf-card-body {
  margin: 0.25rem 0 0.5rem;
}

.mtf-card button.mtf-chip,
.mtf-card button.mtf-chip:hover,
.mtf-card button.mtf-chip:active {
  margin: 0.125rem 0.25rem 0.125rem 0;
  border: 1px solid var(--link-color);
  border-radius: 0.25rem;
  padding: 0.125rem 0.375rem;
  background: none;
  box-shadow: none;
  color: var(--link-color);
  font-size: inherit;
  text-align: left;
  overflow-wrap: anywhere;
}

.mtf-card button.mtf-chip:hover {
  background: color-mix(in srgb, var(--link-color) 12%, transparent);
}

.mtf-card input.mtf-input {
  box-sizing: border-box;
  width: 100%;
}

.mtf-name {
  overflow-wrap: anywhere;
}

.mtf-note {
  margin-bottom: 0.5rem;
  color: var(--error-color);
}

.mtf-note.mtf-note-plain {
  color: inherit;
}

.mtf-note:empty {
  display: none;
}

.mtf-card-foot {
  display: flex;
  align-items: flex-end;
  gap: 0.5rem;
}

.mtf-card-actions {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.mtf-card .mtf-open {
  flex: none;
  font-size: 0.85em;
}

dialog.mtf-dialog {
  box-sizing: border-box;
  width: 40rem;
  max-width: calc(100vw - 2rem);
  max-height: calc(100vh - 2rem);
  /* The autocomplete menus hang out of it; its body scrolls. */
  overflow: visible;
  border: 1px solid var(--default-border-color);
  border-radius: 0.5rem;
  padding: 0;
  background: var(--card-background-color);
  color: var(--text-color);
  box-shadow: var(--shadow-lg);
}

dialog.mtf-dialog[open] {
  display: flex;
  flex-direction: column;
}

dialog.mtf-dialog::backdrop {
  background: rgb(0 0 0 / 50%);
}

.mtf-dialog-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  border-bottom: 1px solid var(--default-border-color);
  padding: 0.5rem 0.75rem;
}

.mtf-dialog .mtf-dialog-title {
  flex: 1;
  margin: 0;
  font-size: 1.1rem;
  font-weight: bold;
}

.mtf-dialog-body {
  min-height: 0;
  overflow-y: auto;
  padding: 0.75rem;
}

.mtf-section + .mtf-section {
  margin-top: 1.25rem;
}

.mtf-dialog .mtf-section-title {
  margin: 0;
  font-size: 1rem;
  font-weight: bold;
}

.mtf-add {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin: 0.5rem 0;
}

.mtf-dialog .mtf-add input {
  box-sizing: border-box;
  flex: 1 1 8rem;
  width: auto;
  min-width: 0;
}

.mtf-dialog.mtf-busy .mtf-add,
.mtf-dialog.mtf-busy .mtf-data-actions {
  opacity: 0.6;
}

.mtf-dialog .mtf-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.mtf-dialog .mtf-list li {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
  border-top: 1px solid var(--default-border-color);
  padding: 0.25rem 0;
}

.mtf-pair {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.mtf-dialog textarea.mtf-data {
  box-sizing: border-box;
  display: block;
  width: 100%;
  height: 6rem;
  margin: 0.5rem 0;
  font-family: monospace;
  font-size: 0.8rem;
}

.mtf-data-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin: 0.5rem 0;
}

.mtf-data-label {
  min-width: 3.5rem;
  font-weight: bold;
}

/* The rules above give these boxes a display of their own. */
.mtf-dialog [hidden] {
  display: none !important;
}

.mtf-preview {
  border: 1px solid var(--default-border-color);
  border-radius: 0.25rem;
  padding: 0.5rem;
}

.mtf-preview-title:focus {
  outline: none;
}

.mtf-preview-group {
  margin-top: 0.75rem;
}

.mtf-dialog label.mtf-check {
  display: flex;
  flex: 1;
  align-items: baseline;
  gap: 0.5rem;
  min-width: 0;
  margin: 0;
  font-weight: normal;
  cursor: pointer;
}

.mtf-preview-title,
.mtf-dialog .mtf-check-all,
.mtf-dialog label.mtf-check-all {
  font-weight: bold;
}

.mtf-dialog .mtf-check input {
  flex: none;
  margin: 0;
}

.mtf-warn {
  color: var(--error-color);
}

.mtf-preview .mtf-list + button {
  margin-top: 0.5rem;
}

@media (max-width: 660px) {
  .mtf-toasts {
    right: 0.5rem;
    bottom: 0.5rem;
    left: 0.5rem;
    width: auto;
    max-width: none;
  }

  .mtf-card button,
  .mtf-card button.mtf-close,
  .mtf-card button.mtf-chip,
  .mtf-card input.mtf-input {
    min-width: 44px;
    min-height: 44px;
  }

  .mtf-card .mtf-open {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }

  dialog.mtf-dialog {
    max-width: calc(100vw - 1rem);
    max-height: calc(100vh - 1rem);
  }

  .mtf-dialog button,
  .mtf-dialog button.mtf-close,
  .mtf-dialog .mtf-add input {
    min-width: 44px;
    min-height: 44px;
  }

  .mtf-dialog label.mtf-check {
    align-items: center;
    min-height: 44px;
  }

  /* Smaller text makes a phone's browser zoom in on a focused input. */
  .mtf-card input.mtf-input,
  .mtf-dialog .mtf-add input,
  .mtf-dialog textarea.mtf-data {
    font-size: 16px;
  }
}
`;

  /**
   * @const {!Set<string>} Category prefixes (danbooru TagCategory.mapping
   * at 3315bd4). `char:foo` adds foo; `-char:foo` removes it.
   */
  const CATEGORY_PREFIXES = new Set([
    'ch', 'co', 'gen', 'char', 'copy', 'art', 'meta',
    'general', 'character', 'copyright', 'artist',
  ]);

  /**
   * @const {!Set<string>} The metatags the tag box understands (danbooru
   * PostEdit::METATAGS at 3315bd4). A word that starts with one of these
   * and a colon is not a tag; any other colon belongs to the tag
   * (`re:zero`).
   */
  const EDIT_METATAGS = new Set([
    'parent', '-parent', 'rating', 'source', 'status',
    ...CATEGORY_PREFIXES,
    'newpool', 'newfavgroup', 'pool', '-pool', 'favgroup', '-favgroup',
    'fav', '-fav', 'child', '-child', 'upvote', 'downvote', '-upvote',
    '-downvote', 'disapproved', '-status',
  ]);

  /**
   * @const {!RegExp} A metatag's name and colon, ASCII only
   * (PostEdit::METATAG_NAME_REGEX). Sticky: set `lastIndex` first.
   */
  const METATAG_NAME = /-?[a-zA-Z0-9_]+:/y;

  /** @const {!RegExp} */
  const WHITESPACE = /\s/;

  // --- STYLE INJECTION ---

  /** Adds the script's stylesheet once. */
  function injectStyles() {
    if (document.getElementById(STYLE_ELEMENT_ID)) {
      return;
    }
    const style = document.createElement('style');
    style.id = STYLE_ELEMENT_ID;
    style.textContent = GLOBAL_CSS;
    document.head.appendChild(style);
  }

  // --- TAG TEXT ---
  //
  // The tag box is read the way Danbooru's PostEdit parser reads it
  // (app/logical/post_edit.rb at 3315bd4), over GroupingTags' group syntax
  // (GroupingTags/src/parser.ts). The same rules are in
  // Danbooru-Personal-Favorite-Pages' src/features/tag-memo/parse.ts and
  // BottomUpTagRemoval's token utilities; this version also keeps where
  // each term is, so that a term can be replaced in place.

  /**
   * One term of the tag box.
   *   - `tag`: a tag to add. `name` is the tag, lower case.
   *   - `removal`: `-tag` or `-char:tag`. `name` is the tag removed.
   *   - `category`: `char:tag`. `name` is the tag added, lower case, its
   *     spaces as underscores.
   *   - `metatag`: any other metatag (`rating:s`). `name` is the metatag.
   *
   * @typedef {{
   *   kind: string,
   *   name: string,
   *   start: number,
   *   end: number,
   * }}
   */
  let Term;

  /**
   * Marks the characters that are GroupingTags' syntax and no tag text: a
   * group's name, the whitespace after it and its two brackets
   * (`name[ tag tag ]`). Brackets nest, `\[` and `\]` are literal, and
   * only groups at the top level count, as in GroupingTags' parser.
   *
   * @param {string} text
   * @return {!Uint8Array} 1 for each structural character.
   */
  function groupSyntaxMask(text) {
    const mask = new Uint8Array(text.length);
    const isBracket = (index, bracket) =>
      text[index] === bracket && text[index - 1] !== '\\';
    const closes = new Map();
    const unclosed = [];
    const opens = [];
    for (let j = 0; j < text.length; j++) {
      if (isBracket(j, '[')) {
        unclosed.push(j);
        opens.push(j);
      } else if (isBracket(j, ']') && unclosed.length) {
        closes.set(unclosed.pop(), j);
      }
    }
    let next = 0;
    for (const open of opens) {
      if (open < next) {
        continue;
      }
      const start = groupNameStart(text, open);
      const close = closes.get(open);
      if (start === -1 || close === undefined) {
        continue;
      }
      mask.fill(1, start, open + 1);
      mask[close] = 1;
      next = close + 1;
    }
    return mask;
  }

  /**
   * @param {string} text
   * @param {number} open Where a `[` is.
   * @return {number} Where the group name before it starts (letters,
   *     digits, `_` and `-`, then any whitespace up to the `[`); -1 when
   *     there is no name.
   */
  function groupNameStart(text, open) {
    let j = open;
    while (j > 0 && WHITESPACE.test(text[j - 1])) {
      j--;
    }
    const end = j;
    while (j > 0 && /[a-zA-Z0-9_-]/.test(text[j - 1])) {
      j--;
    }
    return j < end ? j : -1;
  }

  /**
   * Reads a metatag at `start` as PostEdit's `metatag` and `quoted_string`
   * do. A quoted value runs to its closing quote (a backslash escapes the
   * next character) and the next term starts right after it; an unquoted
   * one runs to whitespace that no backslash escapes.
   *
   * @param {string} text
   * @param {number} start
   * @param {function(number): boolean} isGap Whether a character
   *     separates terms.
   * @return {?Term} Null when Danbooru reads the word as a tag instead: an
   *     unknown metatag name, or a quote that is never closed.
   */
  function readMetatag(text, start, isGap) {
    METATAG_NAME.lastIndex = start;
    const match = METATAG_NAME.exec(text);
    if (!match) {
      return null;
    }
    const metatag = match[0].slice(0, -1).toLowerCase();
    if (!EDIT_METATAGS.has(metatag)) {
      return null;
    }
    const from = start + match[0].length;
    const quote = text[from];
    let value;
    let end;
    if (quote === '"' || quote === '\'') {
      let i = from + 1;
      while (i < text.length && text[i] !== quote) {
        i += text[i] === '\\' ? 2 : 1;
      }
      if (i >= text.length) {
        return null;
      }
      value = text.slice(from + 1, i)
          .replace(quote === '"' ? /\\(["\\])/g : /\\(['\\])/g, '$1');
      end = i + 1;
    } else {
      let i = from;
      while (i < text.length && !isGap(i)) {
        i += text[i] === '\\' && WHITESPACE.test(text[i + 1] ?? '') ? 2 : 1;
      }
      end = Math.min(i, text.length);
      value = text.slice(from, end).replace(/\\(\s)/g, ' ');
    }
    if (!CATEGORY_PREFIXES.has(metatag)) {
      return {kind: 'metatag', name: metatag, start, end};
    }
    const name = value.toLowerCase().replace(/\s/g, '_');
    return {kind: 'category', name, start, end};
  }

  /**
   * Splits the tag box's text into its terms, in order, each with its
   * place in the text.
   *
   * @param {?string|undefined} input
   * @param {boolean=} groups Whether the text may hold GroupingTags'
   *     groups, as the tag box may. False reads it as Danbooru does.
   * @return {!Array<!Term>}
   */
  function scanTerms(input, groups = true) {
    const text = String(input ?? '');
    const mask = groups ? groupSyntaxMask(text) : [];
    const isGap = index => mask[index] === 1 || WHITESPACE.test(text[index]);
    const terms = [];
    let i = 0;
    while (i < text.length) {
      if (isGap(i)) {
        i++;
        continue;
      }
      const metatag = readMetatag(text, i, isGap);
      if (metatag) {
        terms.push(metatag);
        i = metatag.end;
        continue;
      }
      const start = i;
      while (i < text.length && !isGap(i)) {
        i++;
      }
      // GroupingTags writes a literal bracket as `\[`.
      const word = groups ?
        text.slice(start, i).replace(/\\([[\]])/g, '$1') :
        text.slice(start, i);
      if (word.startsWith('-') && word.length > 1) {
        terms.push({kind: 'removal', name: removedName(word), start, end: i});
      } else {
        terms.push({kind: 'tag', name: word.toLowerCase(), start, end: i});
      }
    }
    return terms;
  }

  /**
   * @param {string} word A word that starts with `-`.
   * @return {string} The tag it removes: `-foo` and `-char:foo` both
   *     remove foo (PostEdit's `tag`, since danbooru 6b167f9).
   */
  function removedName(word) {
    const name = word.slice(1);
    const colon = name.indexOf(':');
    const rest = name.slice(colon + 1);
    if (colon !== -1 && rest &&
        CATEGORY_PREFIXES.has(name.slice(0, colon).toLowerCase())) {
      return rest.toLowerCase();
    }
    return name.toLowerCase();
  }

  /**
   * The tags the text adds with a category prefix (`char:foo` → foo). A
   * prefix marks a tag as written on purpose: it is neither corrected nor
   * asked about.
   *
   * @param {?string|undefined} text The tag box's text.
   * @return {!Array<string>} Each name once.
   */
  function explicitNames(text) {
    const names = new Set();
    for (const term of scanTerms(text)) {
      if (term.kind === 'category' && term.name) {
        names.add(term.name);
      }
    }
    return [...names];
  }

  /**
   * Replaces every typo in the tag box's text with its correct tag. Only
   * plain tags are touched: `-typo`, `char:typo` and metatags stay as
   * written, and so does all whitespace. Applying it to its own result
   * changes nothing.
   *
   * @param {?string|undefined} input The tag box's text.
   * @param {!Object<string, {to: string}>} typos The dictionary's typo
   *     pairs.
   * @return {{text: string, used: !Array<string>}} The new text, and the
   *     typos that were found in it (each once).
   */
  function replaceTypos(input, typos) {
    const text = String(input ?? '');
    const used = new Set();
    let result = '';
    let cursor = 0;
    for (const term of scanTerms(text)) {
      if (term.kind !== 'tag') {
        continue;
      }
      const correct = resolveTypo(term.name, typos);
      if (correct === null) {
        continue;
      }
      result += text.slice(cursor, term.start) + correct;
      cursor = term.end;
      used.add(term.name);
    }
    return {text: result + text.slice(cursor), used: [...used]};
  }

  /**
   * Follows a typo to its correct tag, through other pairs when the
   * correct tag is itself a typo (a → b, b → c).
   *
   * @param {string} name
   * @param {!Object<string, {to: string}>} typos
   * @return {?string} The correct tag; null when `name` is no typo, or its
   *     chain goes round or is longer than MAX_CHAIN.
   */
  function resolveTypo(name, typos) {
    if (!Object.hasOwn(typos, name)) {
      return null;
    }
    // A chain that goes round never ends, so it runs out of hops too.
    let current = name;
    for (let hop = 0; hop < MAX_CHAIN; hop++) {
      current = typos[current].to;
      if (!Object.hasOwn(typos, current)) {
        return current;
      }
    }
    return null;
  }

  /**
   * @param {?string|undefined} tagString A tag string from Danbooru (the
   *     edit form's old tag string, a post's `data-tags`): plain tags
   *     separated by spaces.
   * @return {!Array<string>}
   */
  function splitTags(tagString) {
    return String(tagString ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  }

  /**
   * @param {?string|undefined} input What the user typed as a tag.
   * @return {string} The tag as Danbooru would name it: lower case, its
   *     spaces as underscores (Tag.normalize_name).
   */
  function normalizeTagName(input) {
    return String(input ?? '').trim().toLowerCase().replace(/\s+/g, '_');
  }

  /**
   * Whether a string can be a tag's name, by the rules of Danbooru's
   * TagNameValidator that need no lookup. Stored names are checked with
   * this, so the dictionary never holds anything but tag-shaped text.
   *
   * @param {*} name
   * @return {boolean}
   */
  function isTagName(name) {
    return typeof name === 'string' &&
        name.length > 0 && name.length <= MAX_TAG_LENGTH &&
        /^[\x21-\x7e]+$/.test(name) &&
        !/[A-Z*,]/.test(name) &&
        !/^[-~_`%(){}[\]/]/.test(name) &&
        !name.endsWith('_') && !name.includes('__');
  }

  /**
   * @param {*} text
   * @return {boolean} Whether it can be what was typed for a tag: one
   *     word in lower case, a whole tag name or not.
   */
  function isTypedText(text) {
    return typeof text === 'string' &&
        text.length > 0 && text.length <= MAX_TAG_LENGTH &&
        /^[\x21-\x7e]+$/.test(text) && !/[A-Z]/.test(text);
  }

  // --- DICTIONARY ---

  /**
   * What the script remembers, one per browser.
   *   - `typos`: typo → correct tag. Replaced silently on submit.
   *   - `watches`: tag → the tag that may have been meant. Only asked
   *     about, never replaced.
   *   - `ignored`: tags not to ask about again → when that was said.
   *   - `picks`: autocomplete picks that were meant, as "typed chosen"
   *     (pickKey) → when that was said. Not asked about again.
   *
   * @typedef {{
   *   version: number,
   *   typos: !Object<string, {
   *     to: string,
   *     addedAt: number,
   *     uses: number,
   *     lastUsedAt: number,
   *   }>,
   *   watches: !Object<string, {to: string, addedAt: number}>,
   *   ignored: !Object<string, number>,
   *   picks: !Object<string, number>,
   * }}
   */
  let Dict;

  /**
   * @return {!Dict} A dictionary with nothing in it. Its maps have no
   *     prototype, so a tag named `constructor` is just a key.
   */
  function emptyDict() {
    return {
      version: 1,
      typos: Object.create(null),
      watches: Object.create(null),
      ignored: Object.create(null),
      picks: Object.create(null),
    };
  }

  /**
   * @param {*} value
   * @return {boolean} Whether it is a plain object.
   */
  function isRecord(value) {
    return typeof value === 'object' && value !== null &&
        !Array.isArray(value);
  }

  /**
   * @param {*} value
   * @return {number} The value as a time or a count: a whole number that
   *     is not negative, else 0.
   */
  function wholeNumber(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  }

  /**
   * Rebuilds a dictionary from untrusted data (storage, an imported
   * file), keeping only entries of the right shape. Anything else is
   * dropped without an error.
   *
   * @param {*} raw
   * @return {!Dict}
   */
  function sanitizeDict(raw) {
    const dict = emptyDict();
    if (!isRecord(raw)) {
      return dict;
    }
    const entriesOf = part =>
      isRecord(part) ? Object.entries(part).slice(0, MAX_ENTRIES) : [];
    for (const [name, entry] of entriesOf(raw.typos)) {
      if (isRecord(entry) && isPair(name, entry.to)) {
        dict.typos[name] = {
          to: entry.to,
          addedAt: wholeNumber(entry.addedAt),
          uses: wholeNumber(entry.uses),
          lastUsedAt: wholeNumber(entry.lastUsedAt),
        };
      }
    }
    for (const [name, entry] of entriesOf(raw.watches)) {
      if (isRecord(entry) && isPair(name, entry.to)) {
        dict.watches[name] = {
          to: entry.to,
          addedAt: wholeNumber(entry.addedAt),
        };
      }
    }
    for (const [name, addedAt] of entriesOf(raw.ignored)) {
      if (isTagName(name)) {
        dict.ignored[name] = wholeNumber(addedAt);
      }
    }
    for (const [key, addedAt] of entriesOf(raw.picks)) {
      if (readPickKey(key)) {
        dict.picks[key] = wholeNumber(addedAt);
      }
    }
    return dict;
  }

  /**
   * @param {*} from
   * @param {*} to
   * @return {boolean} Whether the two are different tag names.
   */
  function isPair(from, to) {
    return isTagName(from) && isTagName(to) && from !== to;
  }

  /**
   * @param {!Storage} storage
   * @return {!Dict} The stored dictionary; an empty one when there is
   *     none or it cannot be read.
   */
  function loadDict(storage) {
    try {
      const text = storage.getItem(STORAGE_KEY);
      return sanitizeDict(text ? JSON.parse(text) : null);
    } catch (error) {
      return emptyDict();
    }
  }

  /**
   * @param {!Storage} storage
   * @param {!Dict} dict
   * @return {boolean} False when the browser refused to store it.
   */
  function saveDict(storage, dict) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(dict));
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Changes the stored dictionary: reads it again first, so that what
   * another tab stored since this page loaded is kept.
   *
   * @param {!Storage} storage
   * @param {function(!Dict): T} change Changes the dictionary it is
   *     given.
   * @return {{dict: !Dict, result: T, saved: boolean}} The dictionary as
   *     stored, what `change` returned, and whether storing worked.
   * @template T
   */
  function updateDict(storage, change) {
    const dict = loadDict(storage);
    const result = change(dict);
    return {dict, result, saved: saveDict(storage, dict)};
  }

  /**
   * @param {!Object} part One of the dictionary's maps.
   * @param {string} name
   * @return {boolean} Whether `name` can still be added to it.
   */
  function hasRoomFor(part, name) {
    return Object.hasOwn(part, name) ||
        Object.keys(part).length < MAX_ENTRIES;
  }

  /**
   * Why a typo pair cannot be added.
   *
   * @param {!Dict} dict
   * @param {string} typo
   * @param {string} to The correct tag.
   * @param {?number} postCount The typo's post count on Danbooru, when
   *     known.
   * @return {string} '' when it can be added, else one of: `invalid` (not
   *     tag names), `same`, `real-tag` (the typo is a tag with more than
   *     LOW_COUNT_MAX posts: replacing it silently would change proper
   *     uses of it; it belongs in the watch pairs), `cycle` (the correct
   *     tag leads back to the typo), `full`.
   */
  function typoPairProblem(dict, typo, to, postCount) {
    if (!isTagName(typo) || !isTagName(to)) {
      return 'invalid';
    }
    if (typo === to) {
      return 'same';
    }
    if (postCount !== null && postCount > LOW_COUNT_MAX) {
      return 'real-tag';
    }
    if (correctTagFor(dict, to) === typo ||
        correctTagFor(dict, to) === null) {
      return 'cycle';
    }
    return hasRoomFor(dict.typos, typo) ? '' : 'full';
  }

  /**
   * @param {!Dict} dict
   * @param {string} tag What the user gave as the correct tag.
   * @return {?string} The tag itself, or where the typo pairs lead when
   *     it is a typo too; null when they lead nowhere (a chain that goes
   *     round).
   */
  function correctTagFor(dict, tag) {
    return Object.hasOwn(dict.typos, tag) ?
      resolveTypo(tag, dict.typos) : tag;
  }

  /**
   * Adds a typo pair. A correct tag that is itself a typo is followed to
   * its end, pairs that led to this typo now lead to the same end, and
   * the typo is no longer ignored or watched (it is replaced before it
   * gets onto a post).
   *
   * @param {!Dict} dict
   * @param {string} typo
   * @param {string} to
   * @param {number} now
   * @param {?number} postCount As for typoPairProblem.
   * @return {string} '' when added, else typoPairProblem's reason.
   */
  function addTypo(dict, typo, to, now, postCount) {
    const problem = typoPairProblem(dict, typo, to, postCount);
    if (problem) {
      return problem;
    }
    const correct = correctTagFor(dict, to);
    for (const entry of Object.values(dict.typos)) {
      if (entry.to === typo) {
        entry.to = correct;
      }
    }
    dict.typos[typo] = {to: correct, addedAt: now, uses: 0, lastUsedAt: 0};
    delete dict.ignored[typo];
    delete dict.watches[typo];
    return '';
  }

  /**
   * Adds a watch pair: when `tag` is added to a post, ask whether `to`
   * was meant.
   *
   * @param {!Dict} dict
   * @param {string} tag
   * @param {string} to
   * @param {number} now
   * @return {string} '' when added, else `invalid`, `same`, `typo` (the
   *     tag is a saved typo: it never gets onto a post) or `full`.
   */
  function addWatch(dict, tag, to, now) {
    if (!isTagName(tag) || !isTagName(to)) {
      return 'invalid';
    }
    if (tag === to) {
      return 'same';
    }
    if (Object.hasOwn(dict.typos, tag)) {
      return 'typo';
    }
    if (!hasRoomFor(dict.watches, tag)) {
      return 'full';
    }
    dict.watches[tag] = {to, addedAt: now};
    return '';
  }

  /**
   * Stops asking about a tag.
   *
   * @param {!Dict} dict
   * @param {string} tag
   * @param {number} now
   * @return {string} '' when done, else `invalid` or `full`.
   */
  function ignoreTag(dict, tag, now) {
    if (!isTagName(tag)) {
      return 'invalid';
    }
    if (!hasRoomFor(dict.ignored, tag)) {
      return 'full';
    }
    dict.ignored[tag] = now;
    return '';
  }

  /**
   * @param {!Dict} dict
   * @param {string} typo
   */
  function removeTypo(dict, typo) {
    delete dict.typos[typo];
  }

  /**
   * @param {!Dict} dict
   * @param {string} tag
   */
  function removeWatch(dict, tag) {
    delete dict.watches[tag];
  }

  /**
   * @param {!Dict} dict
   * @param {string} tag
   */
  function unignoreTag(dict, tag) {
    delete dict.ignored[tag];
  }

  /**
   * @param {string} typed What was typed.
   * @param {string} chosen The tag the autocomplete put in its place.
   * @return {string} The two as one key of the dictionary's `picks`.
   */
  function pickKey(typed, chosen) {
    return `${typed} ${chosen}`;
  }

  /**
   * @param {string} key
   * @return {?{typed: string, chosen: string}} The two halves of a
   *     pickKey; null for anything else.
   */
  function readPickKey(key) {
    const [typed, chosen, ...rest] = key.split(' ');
    return rest.length === 0 && isTypedText(typed) && isTagName(chosen) ?
      {typed, chosen} : null;
  }

  /**
   * Remembers that an autocomplete pick was meant.
   *
   * @param {!Dict} dict
   * @param {string} typed
   * @param {string} chosen
   * @param {number} now
   * @return {string} '' when done, else `invalid` or `full`.
   */
  function keepPick(dict, typed, chosen, now) {
    const key = pickKey(typed, chosen);
    if (!isTypedText(typed) || !isTagName(chosen)) {
      return 'invalid';
    }
    if (!hasRoomFor(dict.picks, key)) {
      return 'full';
    }
    dict.picks[key] = now;
    return '';
  }

  /**
   * @param {!Dict} dict
   * @param {string} key A pickKey.
   */
  function removePick(dict, key) {
    delete dict.picks[key];
  }

  /**
   * Counts a submit's corrections on their pairs.
   *
   * @param {!Dict} dict
   * @param {!Array<string>} used The typos replaceTypos found.
   * @param {number} now
   */
  function noteUses(dict, used, now) {
    for (const typo of used) {
      if (Object.hasOwn(dict.typos, typo)) {
        dict.typos[typo].uses += 1;
        dict.typos[typo].lastUsedAt = now;
      }
    }
  }

  /** @const {!Array<string>} The dictionary's lists, in their order. */
  const PARTS = ['typos', 'watches', 'ignored', 'picks'];

  /**
   * @param {!Dict} dict
   * @param {number} now
   * @return {string} The lists as an export: text to carry to another
   *     browser, as a file or through the clipboard.
   */
  function exportText(dict, now) {
    return JSON.stringify({
      format: EXPORT_FORMAT,
      version: 1,
      exportedAt: new Date(now).toISOString(),
      typos: dict.typos,
      watches: dict.watches,
      ignored: dict.ignored,
      picks: dict.picks,
    }, null, 2);
  }

  /**
   * @param {number} now
   * @return {string} The name of an export's file, with the day it was
   *     made as the browser's clock has it.
   */
  function exportFileName(now) {
    const date = new Date(now);
    const two = number => String(number).padStart(2, '0');
    return `mistyped-tag-fixer-${date.getFullYear()}-` +
        `${two(date.getMonth() + 1)}-${two(date.getDate())}.json`;
  }

  /**
   * Sets back the times that lie ahead of the clock. A time is only
   * ever a moment something happened, and what is newer wins when lists
   * are merged: a time from a file must not win for good.
   *
   * @param {!Dict} dict Changed in place.
   * @param {number} now
   */
  function clampTimes(dict, now) {
    for (const entry of Object.values(dict.typos)) {
      entry.addedAt = Math.min(entry.addedAt, now);
      entry.lastUsedAt = Math.min(entry.lastUsedAt, now);
    }
    for (const entry of Object.values(dict.watches)) {
      entry.addedAt = Math.min(entry.addedAt, now);
    }
    for (const part of [dict.ignored, dict.picks]) {
      for (const [key, addedAt] of Object.entries(part)) {
        part[key] = Math.min(addedAt, now);
      }
    }
  }

  /**
   * Reads an export as untrusted input: a file or a text from anywhere.
   * Its size is checked before it is parsed, it has to say it is this
   * script's export in a version this script knows, and each entry is
   * rebuilt from the fields it may have (sanitizeDict), so nothing but
   * tag-shaped names and times no later than now comes out.
   *
   * @param {*} text
   * @param {number} now
   * @return {{dict: ?Dict, problem: string, dropped: number}} The lists
   *     it holds and how many of its entries were not usable; or why it
   *     cannot be read: `empty`, `too-big`, `not-json`, `not-export`, or
   *     `newer` (a later version of the script wrote it).
   */
  function readImport(text, now) {
    const fail = problem => ({dict: null, problem, dropped: 0});
    if (typeof text !== 'string' || text.trim() === '') {
      return fail('empty');
    }
    if (text.length > MAX_IMPORT_CHARS) {
      return fail('too-big');
    }
    let raw;
    try {
      raw = JSON.parse(text);
    } catch (error) {
      return fail('not-json');
    }
    if (!isRecord(raw) || raw.format !== EXPORT_FORMAT) {
      return fail('not-export');
    }
    if (raw.version !== 1) {
      return fail(
          Number.isSafeInteger(raw.version) && raw.version > 1 ?
            'newer' : 'not-export');
    }
    const given = PARTS.filter(part => Object.hasOwn(raw, part));
    if (given.length === 0 || !given.every(part => isRecord(raw[part]))) {
      return fail('not-export');
    }
    const dict = sanitizeDict(raw);
    clampTimes(dict, now);
    const count = from => PARTS.reduce(
        (sum, part) => sum + Object.keys(from[part] ?? {}).length, 0);
    return {dict, problem: '', dropped: count(raw) - count(dict)};
  }

  /**
   * @param {string} problem One of readImport's.
   * @return {string} It in words.
   */
  function importProblemText(problem) {
    const texts = {
      'empty': 'There is nothing to import.',
      'too-big': 'That is too large to be an export of this script.',
      'not-json':
          'That is not an export of this script: it is not JSON.',
      'newer': 'That export is from a newer version of this script. ' +
          'Update the script first.',
    };
    return Object.hasOwn(texts, problem) ?
      texts[problem] : 'That is not an export of this script.';
  }

  /**
   * One entry of an import and what became of it.
   *   - `part`: the list it is for (one of PARTS).
   *   - `name`: the tag it goes by; a pick's key.
   *   - `to`: the other tag of a pair; '' for an ignored tag or a pick.
   *   - `reason`: '' when it was added, else why not: `here` (the tag is
   *     on a list here already, with another meaning), `real-tag` (a
   *     typo that Danbooru has as a tag on more than LOW_COUNT_MAX
   *     posts), `unchecked` (a typo Danbooru was not asked about),
   *     `cycle` (the pair leads back to its typo), `full`, `invalid`.
   *   - `doubt`: a typo pair that was added though its correct tag has
   *     no posts on Danbooru.
   *
   * @typedef {{
   *   part: string,
   *   name: string,
   *   to: string,
   *   reason: string,
   *   doubt: boolean,
   * }}
   */
  let ImportEntry;

  /**
   * What an import did.
   *   - `typos`, `watches`, `ignored`, `picks`: how many of each were
   *     added.
   *   - `leftOut`: how many entries were not.
   *   - `same`: how many were here already, as they are in the import.
   *   - `realTags`: the typos among those left out that Danbooru has as
   *     tags on more than LOW_COUNT_MAX posts.
   *   - `entries`: each entry that was added or left out, in the
   *     import's order.
   *
   * @typedef {{
   *   typos: number,
   *   watches: number,
   *   ignored: number,
   *   picks: number,
   *   leftOut: number,
   *   same: number,
   *   realTags: !Array<string>,
   *   entries: !Array<!ImportEntry>,
   * }}
   */
  let ImportResult;

  /**
   * Adds an import's entries to the dictionary. Only adds: an entry
   * whose tag is here already, in any of the lists, is left as it is
   * here. Typo pairs pass the same checks as one added by hand.
   *
   * @param {!Dict} dict Changed in place.
   * @param {!Dict} incoming
   * @param {function(string): ?number} countOf A tag's post count on
   *     Danbooru; null when it was not asked about. A typo with no
   *     count is not added.
   * @return {!ImportResult}
   */
  function mergeDicts(dict, incoming, countOf) {
    const result = {
      typos: 0,
      watches: 0,
      ignored: 0,
      picks: 0,
      leftOut: 0,
      same: 0,
      realTags: [],
      entries: [],
    };
    const isHere = tag => Object.hasOwn(dict.typos, tag) ||
        Object.hasOwn(dict.watches, tag) || Object.hasOwn(dict.ignored, tag);
    const note = (part, name, to, reason, doubt = false) => {
      result.entries.push({part, name, to, reason, doubt});
      if (reason === '') {
        result[part]++;
      } else {
        result.leftOut++;
      }
    };
    for (const [typo, entry] of Object.entries(incoming.typos)) {
      if (Object.hasOwn(dict.typos, typo) &&
          dict.typos[typo].to === entry.to) {
        result.same++;
        continue;
      }
      const count = isHere(typo) ? null : countOf(typo);
      const reason = isHere(typo) ? 'here' :
        count === null ? 'unchecked' :
        addTypo(dict, typo, entry.to, entry.addedAt, count);
      if (reason === 'real-tag') {
        result.realTags.push(typo);
      }
      note('typos', typo, entry.to, reason,
          reason === '' && countOf(entry.to) === 0);
    }
    for (const [tag, entry] of Object.entries(incoming.watches)) {
      if (Object.hasOwn(dict.watches, tag) &&
          dict.watches[tag].to === entry.to) {
        result.same++;
        continue;
      }
      note('watches', tag, entry.to, isHere(tag) ?
        'here' : addWatch(dict, tag, entry.to, entry.addedAt));
    }
    for (const [tag, addedAt] of Object.entries(incoming.ignored)) {
      if (Object.hasOwn(dict.ignored, tag)) {
        result.same++;
        continue;
      }
      note('ignored', tag, '', isHere(tag) ?
        'here' : ignoreTag(dict, tag, addedAt));
    }
    for (const [key, addedAt] of Object.entries(incoming.picks)) {
      if (Object.hasOwn(dict.picks, key)) {
        result.same++;
        continue;
      }
      const {typed, chosen} = readPickKey(key);
      note('picks', key, '', keepPick(dict, typed, chosen, addedAt));
    }
    return result;
  }

  /**
   * What an import would do to the dictionary, without doing it.
   *
   * @param {!Dict} dict Left as it is.
   * @param {!Dict} incoming
   * @param {function(string): ?number} countOf As for mergeDicts.
   * @return {!ImportResult}
   */
  function planImport(dict, incoming, countOf) {
    return mergeDicts(
        sanitizeDict(JSON.parse(JSON.stringify(dict))), incoming, countOf);
  }

  /**
   * @param {!Dict} incoming
   * @param {!Iterable<!ImportEntry>} entries The entries to keep.
   * @return {!Dict} The import with only those entries.
   */
  function pickEntries(incoming, entries) {
    const dict = emptyDict();
    for (const {part, name} of entries) {
      if (PARTS.includes(part) && Object.hasOwn(incoming[part], name)) {
        dict[part][name] = incoming[part][name];
      }
    }
    return dict;
  }

  /**
   * @param {!Dict} dict The lists here.
   * @param {!Dict} incoming
   * @return {!Array<string>} The tags to ask Danbooru's post counts
   *     for before an import: the typos that are on no list here (one
   *     in real use is no typo), and the tags those are typos of (one
   *     with no posts is worth a second look).
   */
  function importNames(dict, incoming) {
    const names = new Set();
    for (const [typo, entry] of Object.entries(incoming.typos)) {
      if (!Object.hasOwn(dict.typos, typo) &&
          !Object.hasOwn(dict.watches, typo) &&
          !Object.hasOwn(dict.ignored, typo)) {
        names.add(typo).add(entry.to);
      }
    }
    return [...names];
  }

  /**
   * @param {string} reason One of an ImportEntry's.
   * @return {string} Why the entry was left out, in words.
   */
  function leftOutText(reason) {
    const texts = {
      'here': 'on your lists already, with another meaning',
      'real-tag': 'a tag in real use, not a typo',
      'unchecked': 'not checked with Danbooru',
      'cycle': 'would lead back to itself',
      'full': 'that list is full',
    };
    return Object.hasOwn(texts, reason) ? texts[reason] : 'not usable';
  }

  /**
   * @param {number} count
   * @param {string} one The word for one of them.
   * @param {string=} many The word for several.
   * @return {string} "1 typo pair", "2 typo pairs".
   */
  function countWords(count, one, many = `${one}s`) {
    return `${count} ${count === 1 ? one : many}`;
  }

  /**
   * @param {!ImportResult} plan What an import would do.
   * @param {number} dropped How many of the export's entries were not
   *     usable.
   * @return {string} That in a line: how many entries it would add, and
   *     how many it would not and why.
   */
  function previewText(plan, dropped) {
    const toAdd = plan.entries.length - plan.leftOut;
    const parts = [`${countWords(toAdd, 'entry', 'entries')} to add`];
    if (plan.same > 0) {
      parts.push(`${plan.same} here already`);
    }
    if (plan.leftOut > 0) {
      parts.push(`${plan.leftOut} left out`);
    }
    if (dropped > 0) {
      parts.push(`${dropped} not usable`);
    }
    return `${parts.join(', ')}.`;
  }

  /**
   * @param {!ImportResult} result
   * @return {string} What an import did, in words.
   */
  function importText(result) {
    const parts = [
      `Imported ${countWords(result.typos, 'typo pair')}, ` +
          `${countWords(result.watches, 'watch pair')}, ` +
          `${countWords(result.ignored, 'ignored tag')} and ` +
          `${countWords(result.picks, 'kept pick')}.`,
    ];
    if (result.leftOut > 0) {
      parts.push(
          `${countWords(result.leftOut, 'entry', 'entries')} left out: ` +
          'here already with another meaning, or not usable.');
    }
    if (result.realTags.length > 0) {
      const shown = result.realTags.slice(0, MAX_NAMED);
      parts.push('Real tags are not taken as typos: ' + shown.join(', ') +
          (result.realTags.length > shown.length ? '…' : '.'));
    }
    return parts.join(' ');
  }

  /**
   * @param {!Array<string>} names
   * @return {!Array<!Array<string>>} The names in groups small enough
   *     for one request each (a list search takes 500 items at most,
   *     Searchable::MAX_SEARCH_LIST_ITEMS, and an address has its
   *     limits).
   */
  function nameBatches(names) {
    const batches = [];
    let batch = [];
    let length = 0;
    for (const name of names) {
      if (batch.length >= COUNT_BATCH_NAMES ||
          (batch.length > 0 && length + name.length > COUNT_BATCH_CHARS)) {
        batches.push(batch);
        batch = [];
        length = 0;
      }
      batch.push(name);
      length += name.length + 1;
    }
    if (batch.length > 0) {
      batches.push(batch);
    }
    return batches;
  }

  /**
   * @param {!Array<string>} names One of nameBatches' groups.
   * @return {string} The request for those tags' post counts
   *     (Searchable's `name_space`: the tags of exactly these names;
   *     checked on the site 2026-12-06).
   */
  function countsPath(names) {
    const params = new URLSearchParams({
      'search[name_space]': names.join(' '),
      'only': 'name,post_count',
      'limit': '1000',
    });
    return `/tags.json?${params}`;
  }

  /**
   * @param {*} rows Tags as Danbooru answers a tag search.
   * @param {string} name
   * @return {number} The post count of the tag of exactly that name; 0
   *     when it is not among them (no such tag).
   */
  function postCountIn(rows, name) {
    const row = (Array.isArray(rows) ? rows : []).find(
        row => isRecord(row) && row.name === name);
    return row ? wholeNumber(row.post_count) : 0;
  }

  /**
   * @param {number} uses
   * @return {string} How often a typo pair was used, in words.
   */
  function usesText(uses) {
    return uses === 0 ? 'not used yet' :
      uses === 1 ? 'used once' : `used ${uses} times`;
  }

  // --- SUBMIT ---

  /**
   * What a submit leaves for the page that opens after it, so that page
   * can tell which tags the edit added.
   *   - `kind`: `edit` (a post's edit form) or `upload`.
   *   - `postId`, `oldTags`: an edit's post and its tags before the edit.
   *   - `explicit`: the tags written with a category prefix (not asked
   *     about).
   *   - `picks`: the tags in the tag box that the autocomplete put
   *     there without being pointed at.
   *   - `at`: when the form was submitted.
   *
   * @typedef {{
   *   kind: string,
   *   postId: (number|undefined),
   *   oldTags: (!Array<string>|undefined),
   *   explicit: !Array<string>,
   *   picks: !Array<!Pick>,
   *   at: number,
   * }}
   */
  let Pending;

  /**
   * A tag the autocomplete put into the tag box when Tab was pressed
   * with no item of its menu pointed at, in place of text the tag does
   * not start with.
   *   - `typed`: the text it replaced.
   *   - `chosen`: the tag, the menu's first item.
   *   - `others`: the menu's other tags that do start with that text.
   *
   * @typedef {{typed: string, chosen: string, others: !Array<string>}}
   */
  let Pick;

  /**
   * An item of the autocomplete menu: its tag, its kind (`tag-word`,
   * `tag-alias`, `tag-autocorrect`…; `user`, `pool`… for what is no
   * tag), the alias or the misspelling it was found by ('' when by its
   * own name) and whether the tag is deprecated.
   *
   * @typedef {{
   *   value: string,
   *   type: string,
   *   antecedent: string,
   *   deprecated: boolean,
   * }}
   */
  let MenuItem;

  /**
   * What taking the first item of the menu for a typed text is worth
   * noting as. Completing the start of a tag is what the menu is for;
   * a tag that does not start with the text (it matched another of its
   * words, or the menu was still an older text's) may not be the one
   * meant.
   *
   * @param {string} typed The text at the caret, in lower case.
   * @param {!Array<!MenuItem>} items The menu's items, in its order.
   * @return {?Pick} Null when the first item is no tag, starts with the
   *     text (or the alias it was found by does), or nothing else could
   *     have been meant: no other item starts with the text, which is
   *     no tag's name itself.
   */
  function blindPick(typed, items) {
    const isTag = item => item.type.startsWith('tag') && isTagName(item.value);
    const first = items[0];
    if (!first || !isTypedText(typed) || !isTag(first) ||
        first.value.startsWith(typed) || first.antecedent.startsWith(typed)) {
      return null;
    }
    const others = items.filter(
        item => isTag(item) && !item.deprecated &&
            item.value !== first.value && item.value.startsWith(typed));
    return others.length === 0 && !isTagName(typed) ? null : {
      typed,
      chosen: first.value,
      others: [...new Set(others.map(item => item.value))]
          .slice(0, MAX_PICK_OTHERS),
    };
  }

  /**
   * Rebuilds a list of picks from untrusted data.
   *
   * @param {*} raw
   * @return {!Array<!Pick>}
   */
  function sanitizePicks(raw) {
    const picks = [];
    for (const pick of Array.isArray(raw) ? raw : []) {
      if (picks.length < MAX_PICKS && isRecord(pick) &&
          isTypedText(pick.typed) && isTagName(pick.chosen) &&
          Array.isArray(pick.others)) {
        picks.push({
          typed: pick.typed,
          chosen: pick.chosen,
          others: pick.others.filter(isTagName).slice(0, MAX_PICK_OTHERS),
        });
      }
    }
    return picks;
  }

  /**
   * @param {string} path A form's action, as a path.
   * @return {?number} The post an edit form saves to (`/posts/123`); null
   *     for any other path.
   */
  function postIdOfPath(path) {
    const match = /^\/posts\/(\d+)$/.exec(path);
    const id = match ? Number(match[1]) : 0;
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  /**
   * @param {{
   *   isUpload: boolean,
   *   postId: ?number,
   *   oldTagString: ?string,
   *   text: string,
   *   picks: (!Array<!Pick>|undefined),
   * }} submit A submitted form: whether it is the upload form, the post
   *     its action names, its old tag string (null when it has none),
   *     its tag box's text and the autocomplete picks noted in that box
   *     (those whose tag is no longer in the text are left out).
   * @param {number} now
   * @return {?Pending} Null for a form that is neither an upload nor a
   *     post's edit form.
   */
  function makePending(submit, now) {
    const explicit = explicitNames(submit.text);
    const words = new Set(splitTags(submit.text));
    const picks = sanitizePicks(submit.picks)
        .filter(pick => words.has(pick.chosen));
    if (submit.isUpload) {
      return {kind: 'upload', explicit, picks, at: now};
    }
    if (submit.postId === null || submit.oldTagString === null) {
      return null;
    }
    return {
      kind: 'edit',
      postId: submit.postId,
      oldTags: splitTags(submit.oldTagString),
      explicit,
      picks,
      at: now,
    };
  }

  /**
   * @return {!Window} The page's own window, where Danbooru keeps its
   *     scripts (`Danbooru`, `jQuery`). The manager runs this script
   *     apart from the page and hands that window over as
   *     `unsafeWindow`.
   */
  function pageWindow() {
    /* global unsafeWindow */
    return typeof unsafeWindow === 'object' && unsafeWindow ?
      unsafeWindow : window;
  }

  /**
   * @return {function(string, !Object): !Promise<!Response>} The fetch
   *     that sends a request as the page does. In Firefox a userscript's
   *     own fetch goes out as the extension, which Danbooru's CSRF check
   *     refuses; `content.fetch` is the page's (as HighlightImportantTags
   *     found).
   */
  function pageFetch() {
    /* global content */
    return typeof content === 'object' && content &&
        typeof content.fetch === 'function' ?
      content.fetch.bind(content) : fetch;
  }

  /**
   * @param {string} name `localStorage` or `sessionStorage`.
   * @return {?Storage} Null where the browser refuses access to it.
   */
  function storageOf(name) {
    try {
      return window[name];
    } catch (error) {
      return null;
    }
  }

  /**
   * Replaces the remembered typos in a tag box and counts the uses. Shows
   * nothing. Does nothing the second time it sees the same text, so a
   * submit that another script cancels and sends again is counted once.
   *
   * @param {!HTMLTextAreaElement} box
   */
  function correctTagBox(box) {
    const storage = storageOf('localStorage');
    const {text, used} = replaceTypos(box.value, loadDict(storage).typos);
    if (used.length === 0) {
      return;
    }
    // No `input` event: it would open Danbooru's autocomplete menu.
    box.value = text;
    updateDict(storage, dict => noteUses(dict, used, Date.now()));
    console.debug('[MTF] corrected:', used.join(', '));
  }

  /**
   * Leaves the note for the page that opens after this submit.
   *
   * @param {!HTMLFormElement} form
   * @param {!HTMLTextAreaElement} box
   */
  function notePending(form, box) {
    const old = form.querySelector(OLD_TAGS_SELECTOR);
    const action = form.getAttribute('action') ?? '';
    const pending = makePending({
      isUpload: form.querySelector(UPLOAD_FIELD_SELECTOR) !== null,
      postId: postIdOfPath(new URL(action, location.href).pathname),
      oldTagString: old ? old.value : null,
      text: box.value,
      picks: [...picked.values()],
    }, Date.now());
    const storage = storageOf('sessionStorage');
    if (pending && storage) {
      storage.setItem(PENDING_KEY, JSON.stringify(pending));
    }
  }

  /**
   * @const {!Map<string, !Pick>} The picks noted on this page, by their
   * tags, the oldest first.
   */
  const picked = new Map();

  /**
   * @param {!HTMLTextAreaElement} box
   * @return {string} The word the caret is in or just after, in lower
   *     case: what the autocomplete replaces
   *     (Autocomplete#insertCompletion).
   */
  function wordAtCaret(box) {
    const caret = box.selectionStart;
    const before = /\S*$/.exec(box.value.slice(0, caret))[0];
    const after = /^\S*/.exec(box.value.slice(caret))[0];
    return (before + after).toLowerCase();
  }

  /**
   * @param {!Element} menu An autocomplete menu.
   * @return {!Array<!MenuItem>} Its items, in its order.
   */
  function readMenu(menu) {
    return [...menu.querySelectorAll(MENU_ITEM_SELECTOR)].map(item => {
      const alias = item.querySelector(MENU_ALIAS_SELECTOR);
      return {
        value: item.dataset.autocompleteValue,
        type: item.dataset.autocompleteType ?? '',
        antecedent: alias ? normalizeTagName(alias.textContent) : '',
        deprecated: item.dataset.autocompleteIsDeprecated === 'true',
      };
    });
  }

  /**
   * A key went down. Notes the pick when it is Tab in a tag box while
   * the autocomplete menu is open with none of its items pointed at:
   * Danbooru then takes the first one (Autocomplete.onTab). Runs in the
   * capture phase on `document`, so before Danbooru's handler on the
   * box, while the text and the menu are still as the user saw them.
   * Only reads, and never cancels the key.
   *
   * @param {!KeyboardEvent} event
   */
  function onKeydown(event) {
    try {
      const box = event.target;
      if (event.key !== 'Tab' || event.isComposing || event.shiftKey ||
          event.ctrlKey || event.altKey || event.metaKey ||
          !(box instanceof HTMLTextAreaElement) ||
          !box.matches(TAG_BOX_SELECTOR)) {
        return;
      }
      const menu = [...document.querySelectorAll(MENU_SELECTOR)]
          .find(menu => menu.getClientRects().length > 0);
      if (!menu || menu.querySelector(MENU_ACTIVE_SELECTOR)) {
        return;
      }
      const pick = blindPick(wordAtCaret(box), readMenu(menu));
      if (!pick) {
        return;
      }
      // Once Danbooru has handled the key: the pick counts when its tag
      // is now the word before the caret. A word with an operator or a
      // category prefix keeps that in front of the tag
      // (`-tag`, `char:tag`) and is not noted.
      setTimeout(() => {
        const before = box.value.slice(0, box.selectionStart);
        const start = before.length - pick.chosen.length - 1;
        if (before.endsWith(`${pick.chosen} `) &&
            (start === 0 || WHITESPACE.test(before[start - 1]))) {
          picked.delete(pick.chosen);
          picked.set(pick.chosen, pick);
          if (picked.size > MAX_PICKS) {
            picked.delete(picked.keys().next().value);
          }
        }
      }, 0);
    } catch (error) {
      console.warn('[MTF] autocomplete pick not noted:', error);
    }
  }

  /**
   * A form is being submitted. Runs in the capture phase on `document`,
   * so before the listeners other scripts keep on the form itself
   * (BottomUpTagRemoval, GroupingTags). Synchronous, and never cancels
   * the submit: whatever fails here, the form goes as the user wrote it.
   *
   * @param {!Event} event
   */
  function onSubmit(event) {
    try {
      const form = event.target;
      const box = form instanceof HTMLFormElement ?
        form.querySelector(TAG_BOX_SELECTOR) : null;
      if (!box) {
        return;
      }
      correctTagBox(box);
      notePending(form, box);
    } catch (error) {
      console.warn('[MTF] submit not handled:', error);
    }
  }

  /**
   * Quick edit's Update was clicked (or Ctrl+Enter clicked it). Runs
   * before Danbooru's own click handler reads the tag box.
   *
   * @param {!Event} event
   */
  function onClick(event) {
    try {
      const button = event.target instanceof Element ?
        event.target.closest(QUICK_EDIT_SUBMIT_SELECTOR) : null;
      const box = button && button.form ?
        button.form.querySelector(TAG_BOX_SELECTOR) : null;
      if (box) {
        correctTagBox(box);
      }
    } catch (error) {
      console.warn('[MTF] quick edit not handled:', error);
    }
  }

  // --- DETECTION ---

  /**
   * Rebuilds a submit's note from what sessionStorage holds.
   *
   * @param {*} raw
   * @return {?Pending} Null for anything that is no note.
   */
  function sanitizePending(raw) {
    if (!isRecord(raw) || !Number.isSafeInteger(raw.at)) {
      return null;
    }
    const strings = value => Array.isArray(value) ?
      value.filter(item => typeof item === 'string') : [];
    const explicit = strings(raw.explicit);
    const picks = sanitizePicks(raw.picks);
    if (raw.kind === 'upload') {
      return {kind: 'upload', explicit, picks, at: raw.at};
    }
    if (raw.kind === 'edit' &&
        Number.isSafeInteger(raw.postId) && raw.postId > 0) {
      return {
        kind: 'edit',
        postId: raw.postId,
        oldTags: strings(raw.oldTags),
        explicit,
        picks,
        at: raw.at,
      };
    }
    return null;
  }

  /**
   * Reads the last submit's note and removes it, so that a reload does
   * not ask again.
   *
   * @param {?Storage} storage
   * @return {?Pending}
   */
  function takePending(storage) {
    try {
      const text = storage.getItem(PENDING_KEY);
      storage.removeItem(PENDING_KEY);
      return sanitizePending(text ? JSON.parse(text) : null);
    } catch (error) {
      return null;
    }
  }

  /**
   * A post's page, as far as detection reads it: the post's id and tags,
   * who uploaded it, who is logged in (null when no one) and the words
   * of Danbooru's notice.
   *
   * @typedef {{
   *   postId: number,
   *   tags: !Array<string>,
   *   uploaderId: ?number,
   *   userId: ?number,
   *   notice: string,
   * }}
   */
  let PostPage;

  /**
   * The tags the last submit added to the post this page shows.
   *   - An edit: the post's tags that were not there before, when the
   *     note is this post's and at most EDIT_WINDOW_MS old.
   *   - An upload: all its tags, when the note is at most
   *     UPLOAD_WINDOW_MS old and the post is the user's own upload. An
   *     upload of a file that is already posted lands on that post with
   *     "Duplicate of post #…" (PostsController#create); its tags are
   *     not this upload's.
   * Tags written with a category prefix are left out either way.
   *
   * @param {?Pending} pending
   * @param {!PostPage} page
   * @param {number} now
   * @return {!Array<string>}
   */
  function addedTags(pending, page, now) {
    if (!pending) {
      return [];
    }
    const age = now - pending.at;
    const skipped = new Set(pending.explicit);
    if (pending.kind === 'edit') {
      if (pending.postId !== page.postId ||
          age < 0 || age > EDIT_WINDOW_MS) {
        return [];
      }
      for (const tag of pending.oldTags) {
        skipped.add(tag);
      }
    } else if (age < 0 || age > UPLOAD_WINDOW_MS ||
        page.userId === null || page.uploaderId !== page.userId ||
        page.notice.startsWith('Duplicate of post #')) {
      return [];
    }
    return page.tags.filter(tag => !skipped.has(tag));
  }

  /**
   * A tag that may be a typo: added in the last submit, general, and on
   * few posts.
   *
   * @typedef {{tag: string, postCount: number}}
   */
  let Suspect;

  /**
   * Picks the added tags to ask about: general tags on at most
   * LOW_COUNT_MAX posts (a tag the submit created has 1) that the user
   * has not said to stop asking about.
   *
   * @param {!Array<string>} added
   * @param {function(string): ?{category: number, postCount: number}}
   *     infoOf A tag's category and post count; null when unknown.
   * @param {!Dict} dict
   * @return {!Array<!Suspect>}
   */
  function findSuspects(added, infoOf, dict) {
    const suspects = [];
    for (const tag of new Set(added)) {
      const info = infoOf(tag);
      if (info && info.category === GENERAL_CATEGORY &&
          info.postCount <= LOW_COUNT_MAX && isTagName(tag) &&
          !Object.hasOwn(dict.ignored, tag)) {
        suspects.push({tag, postCount: info.postCount});
      }
    }
    return suspects;
  }

  /**
   * Picks the added tags the user asked to be asked about: the first
   * tags of the watch pairs. A pair whose other tag is on the post too
   * is not asked about: both were meant.
   *
   * @param {!Array<string>} added
   * @param {!Array<string>} postTags All the post's tags.
   * @param {!Dict} dict
   * @return {!Array<{tag: string, to: string}>}
   */
  function findWatched(added, postTags, dict) {
    const onPost = new Set(postTags);
    const watched = [];
    for (const tag of new Set(added)) {
      if (Object.hasOwn(dict.watches, tag) &&
          !onPost.has(dict.watches[tag].to)) {
        watched.push({tag, to: dict.watches[tag].to});
      }
    }
    return watched;
  }

  /**
   * An autocomplete pick to ask about: the tag that was added, what was
   * typed for it, and the tags that may have been meant, the likeliest
   * first.
   *
   * @typedef {{tag: string, typed: string, candidates: !Array<string>}}
   */
  let PickQuestion;

  /**
   * @param {!Array<!Pick>} picks
   * @param {!Dict} dict
   * @return {!Array<!Pick>} The picks still to be asked about: neither
   *     kept before nor of an ignored tag.
   */
  function openPicks(picks, dict) {
    return picks.filter(
        pick => !Object.hasOwn(dict.ignored, pick.chosen) &&
            !Object.hasOwn(dict.picks, pickKey(pick.typed, pick.chosen)));
  }

  /**
   * @param {!Array<!Pick>} picks
   * @return {!Array<string>} The typed texts to look up: those that can
   *     be a tag's name and were not in the menu. One that is a tag in
   *     wide use should have been the menu's first item.
   */
  function typedToCheck(picks) {
    return [...new Set(picks
        .filter(pick => isTagName(pick.typed) &&
            !pick.others.includes(pick.typed))
        .map(pick => pick.typed))];
  }

  /**
   * @param {!Array<string>} names
   * @return {string} The request for those of the names that are tags
   *     on more than EXACT_FIRST_POSTS posts and not deprecated
   *     (Searchable's `name_space`: the tags of exactly these names;
   *     checked on the site 2026-12-06).
   */
  function largeTagsPath(names) {
    const params = new URLSearchParams({
      'search[name_space]': names.join(' '),
      'search[post_count]': `>${EXACT_FIRST_POSTS}`,
      'search[is_deprecated]': 'false',
      'only': 'name,post_count',
      'limit': '1000',
    });
    return `/tags.json?${params}`;
  }

  /**
   * Reads largeTagsPath's answer.
   *
   * @param {*} rows
   * @param {!Array<string>} names The names asked about.
   * @return {!Set<string>} Those of them the answer has as large tags.
   */
  function largeTagsIn(rows, names) {
    const asked = new Set(names);
    return new Set((Array.isArray(rows) ? rows : [])
        .filter(row => isRecord(row) && asked.has(row.name) &&
            row.post_count > EXACT_FIRST_POSTS &&
            row.is_deprecated !== true)
        .map(row => row.name));
  }

  /**
   * Picks the added tags to ask about because of how the autocomplete
   * put them in. The tags that may have been meant: the typed text
   * itself when it is a large tag, then the menu's other tags that
   * start with it. Those on the post already are left out (both were
   * meant), and with none left there is nothing to ask.
   *
   * @param {!Array<string>} added
   * @param {!Array<string>} postTags All the post's tags.
   * @param {!Array<!Pick>} picks The submit's picks.
   * @param {!Dict} dict
   * @param {!Set<string>} largeTags The typed texts that are large
   *     tags (largeTagsIn).
   * @return {!Array<!PickQuestion>}
   */
  function findPicked(added, postTags, picks, dict, largeTags) {
    const isAdded = new Set(added);
    const onPost = new Set(postTags);
    const questions = new Map();
    for (const pick of openPicks(picks, dict)) {
      const {typed, chosen} = pick;
      const candidates = [
        ...(largeTags.has(typed) ? [typed] : []),
        ...pick.others,
      ].filter((name, index, all) => name !== chosen && !onPost.has(name) &&
          all.indexOf(name) === index);
      if (isAdded.has(chosen) && candidates.length > 0) {
        questions.set(chosen, {
          tag: chosen,
          typed,
          candidates: candidates.slice(0, MAX_SUGGESTIONS),
        });
      }
    }
    return [...questions.values()];
  }

  /**
   * @param {string} tag
   * @return {string} The request for the tags whose names are close to
   *     `tag`, the closest first (Tag.search's fuzzy_name_matches:
   *     trigrams and edit distance).
   */
  function suggestionsPath(tag) {
    const params = new URLSearchParams({
      'search[fuzzy_name_matches]': tag,
      'search[order]': 'similarity',
      'search[hide_empty]': 'true',
      'only': 'name,post_count,is_deprecated',
      'limit': '10',
    });
    return `/tags.json?${params}`;
  }

  /**
   * The search above misses short tags whose letters were swapped:
   * trigrams of `slol` and `solo` share next to nothing. This one lists
   * the tags in real use that start with the typo's first or second
   * letter and are up to two letters shorter or longer; pickSuggestions
   * keeps those close enough.
   *
   * @param {string} tag
   * @return {?string} The request (Searchable's `name_regex`, a POSIX
   *     regular expression; checked on the site 2026-12-06: 0.3 to 0.6
   *     s); null when the typo is too short, or neither of its first
   *     two characters is a letter or a digit.
   */
  function nearbyPath(tag) {
    const starts =
        [...new Set(tag.slice(0, 2))].filter(char => /[a-z0-9]/.test(char));
    if (tag.length < 3 || starts.length === 0) {
      return null;
    }
    // The first character, then the rest: from two shorter to two longer.
    const rest = `{${Math.max(0, tag.length - 3)},${tag.length + 1}}`;
    const params = new URLSearchParams({
      'search[name_regex]': `^[${starts.join('')}].${rest}$`,
      'search[post_count]': `>${NEARBY_MIN_POSTS}`,
      'search[is_deprecated]': 'false',
      'search[order]': 'count',
      'only': 'name,post_count',
      'limit': '1000',
    });
    return `/tags.json?${params}`;
  }

  /**
   * @param {string} a
   * @param {string} b
   * @return {number} How many edits turn one into the other: a character
   *     put in, taken out or changed, or two side by side swapped
   *     (optimal string alignment distance).
   */
  function editDistance(a, b) {
    let before = [];
    let previous = Array.from({length: b.length + 1}, (unused, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const current = [i];
      for (let j = 1; j <= b.length; j++) {
        const changed = a[i - 1] === b[j - 1] ? 0 : 1;
        current[j] = Math.min(
            previous[j] + 1, current[j - 1] + 1, previous[j - 1] + changed);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] &&
            a[i - 2] === b[j - 1]) {
          current[j] = Math.min(current[j], before[j - 2] + 1);
        }
      }
      before = previous;
      previous = current;
    }
    return previous[b.length];
  }

  /**
   * @param {string} tag
   * @return {number} The most edits a tag found by nearbyPath may be
   *     from the typo: one for a typo of three characters, else two.
   */
  function nearbyDistance(tag) {
    return tag.length <= 3 ? 1 : 2;
  }

  /**
   * @param {*} similar The answer to suggestionsPath's request.
   * @param {*} nearby The answer to nearbyPath's request.
   * @param {string} tag
   * @return {!Array<string>} The MAX_SUGGESTIONS tags most likely meant:
   *     not the tag itself, not deprecated, and on more than
   *     LOW_COUNT_MAX posts (another typo is no suggestion); those
   *     nearbyPath found only when they are at most nearbyDistance
   *     edits away. Fewer edits and more posts come first.
   */
  function pickSuggestions(similar, nearby, tag) {
    const found = new Map();
    const take = (rows, isNear) => {
      for (const row of Array.isArray(rows) ? rows : []) {
        if (!isRecord(row) || !isTagName(row.name) || row.name === tag ||
            !(row.post_count > LOW_COUNT_MAX) ||
            row.is_deprecated === true || found.has(row.name)) {
          continue;
        }
        const edits = editDistance(tag, row.name);
        if (isNear(edits)) {
          found.set(row.name, Math.log10(row.post_count) - EDIT_WEIGHT * edits);
        }
      }
    };
    // Danbooru keeps to its own distance for the first search.
    take(similar, () => true);
    take(nearby, edits => edits <= nearbyDistance(tag));
    return [...found]
        .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
        .slice(0, MAX_SUGGESTIONS)
        .map(([name]) => name);
  }

  /**
   * @param {string} name
   * @return {string} The request that tells whether `name` is a tag in
   *     use, and which tag it is an alias of (Tag.search's
   *     name_or_alias_matches: the tag of that name, and the tag an
   *     active alias leads to from it; checked on the site 2026-12-06).
   */
  function tagCheckPath(name) {
    const params = new URLSearchParams({
      'search[name_or_alias_matches]': name,
      'only': 'name,post_count,is_deprecated',
      'limit': '10',
    });
    return `/tags.json?${params}`;
  }

  /**
   * Reads tagCheckPath's answer.
   *
   * @param {*} rows
   * @param {string} name What the user gave as the correct tag.
   * @return {{name: string, known: boolean}} The tag to use: `name`
   *     itself when it has posts, else the tag it is an alias of.
   *     `known` is false when neither has posts or the tag is
   *     deprecated, which may be one more typo.
   */
  function checkedTag(rows, name) {
    const usable = (Array.isArray(rows) ? rows : []).filter(
        row => isRecord(row) && isTagName(row.name) &&
            row.post_count > 0 && row.is_deprecated !== true);
    if (usable.some(row => row.name === name)) {
      return {name, known: true};
    }
    return usable.length > 0 ?
      {name: usable[0].name, known: true} : {name, known: false};
  }

  /**
   * @param {string} typo
   * @param {string} correct
   * @return {?string} The edit that takes `typo` off a post and puts
   *     `correct` on, leaving its other tags alone; null when Danbooru
   *     would read the two names as anything else.
   */
  function fixTagString(typo, correct) {
    const text = `-${typo} ${correct}`;
    const terms = scanTerms(text, false);
    const isFix = terms.length === 2 &&
        terms[0].kind === 'removal' && terms[0].name === typo &&
        terms[1].kind === 'tag' && terms[1].name === correct;
    return isFix ? text : null;
  }

  /**
   * @param {*} tagString A post's tags as Danbooru has them after a fix.
   * @param {string} typo
   * @param {string} correct
   * @return {string} '' when the fix is there, else what is wrong:
   *     `unread` (no tag string), `typo-left` or `correct-missing`.
   */
  function fixProblem(tagString, typo, correct) {
    if (typeof tagString !== 'string') {
      return 'unread';
    }
    const tags = new Set(splitTags(tagString));
    if (tags.has(typo)) {
      return 'typo-left';
    }
    return tags.has(correct) ? '' : 'correct-missing';
  }

  /**
   * @param {string} text The edit form's tag box.
   * @param {string} oldTagString The post's tags as the form got them.
   * @return {boolean} Whether the box holds just those tags, in any
   *     order and layout (GroupingTags lays them out in groups).
   */
  function sameTags(text, oldTagString) {
    const terms = scanTerms(text);
    const typed = new Set(terms.map(term => term.name));
    const old = new Set(splitTags(oldTagString));
    return terms.every(term => term.kind === 'tag') &&
        typed.size === old.size && [...typed].every(tag => old.has(tag));
  }

  /**
   * @param {number} postCount
   * @return {string} A suspect's post count in words.
   */
  function countText(postCount) {
    return postCount === 1 ? 'new tag (1 post)' : `${postCount} posts`;
  }

  /**
   * @param {string|undefined} value
   * @return {?number} A record's id from an attribute; null when it is
   *     none.
   */
  function idOf(value) {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  /** @return {?PostPage} Null when this is no post's page. */
  function readPostPage() {
    const post = document.querySelector(POST_SELECTOR);
    const postId = post ? idOf(post.dataset.id) : null;
    if (postId === null) {
      return null;
    }
    const notice = document.querySelector(NOTICE_SELECTOR);
    return {
      postId,
      tags: splitTags(post.dataset.tags),
      uploaderId: idOf(post.dataset.uploaderId),
      userId: idOf(document.body.dataset.currentUserId),
      notice: notice ? notice.textContent.trim() : '',
    };
  }

  /**
   * @return {!Map<string, {category: number, postCount: number}>} The
   *     category and post count of each tag in the page's tag list.
   */
  function readTagList() {
    const tags = new Map();
    for (const entry of document.querySelectorAll(TAG_ENTRY_SELECTOR)) {
      const name = entry.dataset.tagName;
      const category =
          /(?:^|\s)tag-type-(\d+)(?:\s|$)/.exec(entry.className);
      const count = entry.querySelector(POST_COUNT_SELECTOR);
      const title = count ? count.getAttribute('title') ?? '' : '';
      if (name && category && /^\d+$/.test(title) && !tags.has(name)) {
        tags.set(name, {
          category: Number(category[1]),
          postCount: Number(title),
        });
      }
    }
    return tags;
  }

  /**
   * On a post's page: asks about the tags the last submit added. The
   * note is taken on every page, so one that is not used here is gone.
   * When the typed text of an autocomplete pick may be a tag itself,
   * Danbooru is asked first, and the cards come after its answer.
   */
  function detectOnLoad() {
    const pending = takePending(storageOf('sessionStorage'));
    const page = pending ? readPostPage() : null;
    if (!page) {
      return;
    }
    const added = addedTags(pending, page, Date.now());
    if (added.length === 0) {
      return;
    }
    const tags = readTagList();
    if (tags.size === 0) {
      console.warn('[MTF] the post\'s tag list was not found');
      return;
    }
    const infoOf = tag => tags.get(tag) ?? null;
    const picks = openPicks(pending.picks, loadDict(storageOf('localStorage')))
        .filter(pick => added.includes(pick.chosen));
    const names = typedToCheck(picks);
    if (names.length === 0) {
      askAbout(page.postId, added, page.tags, infoOf, picks);
      return;
    }
    // A failed lookup leaves the menu's own tags to ask about.
    requestJson(largeTagsPath(names)).then(({status, data}) => {
      askAbout(
          page.postId, added, page.tags, infoOf, picks,
          largeTagsIn(status === 200 ? data : [], names));
    }).catch(error => console.warn('[MTF] detection failed:', error));
  }

  // --- CARDS ---

  /**
   * Makes an element. Text goes in as text, never as HTML: tag names
   * come from the page and from Danbooru's answers.
   *
   * @param {string} tagName
   * @param {!Object<string, string>=} attributes `text` is the
   *     element's text; every other key is an attribute.
   * @param {!Array<!Node|string>=} children
   * @return {!HTMLElement}
   */
  function makeElement(tagName, attributes = {}, children = []) {
    const element = document.createElement(tagName);
    for (const [name, value] of Object.entries(attributes)) {
      if (name === 'text') {
        element.textContent = value;
      } else {
        element.setAttribute(name, value);
      }
    }
    element.append(...children);
    return element;
  }

  /**
   * @param {string} text
   * @param {function()} onClick
   * @param {boolean=} primary Whether it is the step's main button.
   * @return {!HTMLButtonElement} A button in Danbooru's own style.
   */
  function makeButton(text, onClick, primary = false) {
    const button = makeElement('button', {
      'type': 'button',
      'class': `${primary ? 'button-primary' : 'button-outline-primary'} ` +
          'button-sm',
      'text': text,
    });
    button.addEventListener('click', onClick);
    return button;
  }

  /**
   * @param {string} tag
   * @return {!HTMLElement} A tag's name, set off from the words round it.
   */
  function makeTagName(tag) {
    return makeElement('strong', {'class': 'mtf-name', 'text': tag});
  }

  /** @type {?HTMLElement} The box the cards stack in, while there is one. */
  let toasts = null;

  /**
   * @type {?HTMLElement} Where the autocomplete menu of a card's input
   * goes: a layer fixed to the window as the cards are, so the menu
   * stays by its input when the page scrolls.
   */
  let menuLayer = null;

  /**
   * @const {!Array<function(): !HTMLElement>} The makers of the cards
   * that are not shown yet.
   */
  const waiting = [];

  /**
   * Asks about the tags a submit added: a card for each watched tag,
   * then one for each tag the autocomplete may have put in by mistake,
   * then one for each tag that may be a typo. The one way in for
   * detection, wherever the tags come from.
   *
   * @param {number} postId The post the tags were added to.
   * @param {!Array<string>} added
   * @param {!Array<string>} postTags All the post's tags.
   * @param {function(string): ?{category: number, postCount: number}}
   *     infoOf
   * @param {!Array<!Pick>=} picks The submit's autocomplete picks.
   * @param {!Set<string>=} largeTags Their typed texts that are large
   *     tags.
   */
  function askAbout(
      postId, added, postTags, infoOf, picks = [], largeTags = new Set()) {
    const dict = loadDict(storageOf('localStorage'));
    const watched = findWatched(added, postTags, dict);
    for (const watch of watched) {
      waiting.push(() => makeWatchCard(watch, postId));
    }
    // A tag has one question: a watched tag its pair's, a picked tag
    // its pick's.
    const asked = new Set(watched.map(watch => watch.tag));
    const questions = findPicked(added, postTags, picks, dict, largeTags)
        .filter(question => !asked.has(question.tag));
    for (const question of questions) {
      waiting.push(() => makePickCard(question, postId));
      asked.add(question.tag);
    }
    const rest = added.filter(tag => !asked.has(tag));
    for (const suspect of findSuspects(rest, infoOf, dict)) {
      waiting.push(() => makeTypoCard(suspect, postId));
    }
    showWaiting();
  }

  /**
   * Keeps the cards above the on-screen keyboard where the browser
   * leaves them under it: lifts them by what the visible part of the
   * window lacks at its bottom.
   */
  function followViewport() {
    const viewport = window.visualViewport;
    if (toasts && viewport) {
      const hidden =
          window.innerHeight - viewport.offsetTop - viewport.height;
      toasts.style.setProperty('--mtf-lift', `${Math.max(0, hidden)}px`);
    }
  }

  /** Shows the waiting suspects' cards, as many as fit. */
  function showWaiting() {
    while (waiting.length > 0 &&
        (toasts ? toasts.childElementCount : 0) < MAX_CARDS) {
      if (!toasts) {
        toasts = makeElement('div', {
          'class': 'mtf-toasts',
          'role': 'region',
          'aria-label': 'Mistyped Tag Fixer',
        });
        menuLayer = makeElement('div', {'class': 'mtf-menu-layer'});
        // Keys typed in a card are the card's: Danbooru's shortcuts
        // listen on document.
        for (const type of ['keydown', 'keypress', 'keyup']) {
          toasts.addEventListener(type, event => event.stopPropagation());
        }
        document.body.append(toasts, menuLayer);
        if (window.visualViewport) {
          window.visualViewport.addEventListener('resize', followViewport);
          window.visualViewport.addEventListener('scroll', followViewport);
        }
        followViewport();
      }
      toasts.append(waiting.shift()());
    }
  }

  /**
   * Closes a card and shows the next waiting one. The focus, when it was
   * in the card, goes to the first card left.
   *
   * @param {!HTMLElement} card
   */
  function closeCard(card) {
    const hadFocus = card.contains(document.activeElement);
    detachAutocomplete(card);
    card.remove();
    showWaiting();
    if (toasts && toasts.childElementCount === 0) {
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', followViewport);
        window.visualViewport.removeEventListener('scroll', followViewport);
      }
      toasts.remove();
      menuLayer.remove();
      toasts = null;
      menuLayer = null;
    }
    const next = hadFocus && toasts ? toasts.querySelector('button') : null;
    if (next) {
      next.focus();
    }
  }

  /**
   * Gives an input Danbooru's own tag autocomplete, when the page has
   * it; the input works without.
   *
   * @param {!HTMLInputElement} input
   * @param {?HTMLElement} layer Where the menu goes.
   * @param {boolean} upwards Whether the menu opens above the input, as
   *     for the cards at the bottom of the window.
   */
  function attachAutocomplete(input, layer, upwards) {
    try {
      const page = pageWindow();
      const Autocomplete = page.Danbooru && page.Danbooru.Autocomplete;
      const jQuery = page.jQuery;
      if (!Autocomplete || !jQuery || !jQuery.fn.autocomplete) {
        return;
      }
      new Autocomplete(input, 'tag');
      // Made by the page's own JSON, so the page can read it where the
      // script runs apart from it (Firefox lets a page read no object
      // of a userscript's).
      const position = page.JSON.parse(JSON.stringify(upwards ?
        {my: 'left bottom', at: 'left top', collision: 'flipfit'} :
        {my: 'left top', at: 'left bottom', collision: 'flipfit'}));
      jQuery(input).autocomplete('option', 'appendTo', layer);
      jQuery(input).autocomplete('option', 'position', position);
    } catch (error) {
      console.warn('[MTF] no autocomplete for the input:', error);
    }
  }

  /**
   * Takes the autocomplete off the inputs in a part of a card or a
   * window that is going away, and with it the menu it keeps in its
   * layer.
   *
   * @param {!HTMLElement} part
   */
  function detachAutocomplete(part) {
    const jQuery = pageWindow().jQuery;
    for (const input of part.querySelectorAll('input')) {
      try {
        if (jQuery && jQuery(input).autocomplete('instance')) {
          jQuery(input).autocomplete('destroy');
        }
      } catch (error) {
        // No autocomplete was attached.
      }
    }
  }

  /**
   * @param {!HTMLFormElement} form A post's edit form.
   * @return {boolean} Whether it holds changes that are not saved.
   */
  function isFormDirty(form) {
    const old = form.querySelector(OLD_TAGS_SELECTOR);
    for (const field of form.elements) {
      if (field.matches(TAG_BOX_SELECTOR)) {
        if (!old || !sameTags(field.value, old.value)) {
          return true;
        }
      } else if (field.type === 'checkbox' || field.type === 'radio') {
        if (field.checked !== field.defaultChecked) {
          return true;
        }
      } else if (field.tagName === 'SELECT') {
        if ([...field.options].some(
            option => option.selected !== option.defaultSelected)) {
          return true;
        }
      } else if (field.type !== 'hidden' && 'defaultValue' in field &&
          field.value !== field.defaultValue) {
        return true;
      }
    }
    return false;
  }

  /**
   * After a post was fixed: reloads its page, which shows the new tag
   * list. With unsaved changes in the edit form the page stays, and the
   * form is given the fix instead.
   *
   * @param {number} postId
   * @param {string} typo
   * @param {string} correct
   * @param {string} tagString The post's tags after the fix.
   * @return {boolean} Whether the page stays.
   */
  function showFixed(postId, typo, correct, tagString) {
    const post = document.querySelector(POST_SELECTOR);
    if (!post || idOf(post.dataset.id) !== postId) {
      return true;
    }
    const box = document.querySelector(TAG_BOX_SELECTOR);
    const form = box ? box.form : null;
    if (!form || !isFormDirty(form)) {
      location.reload();
      return false;
    }
    const pair = Object.create(null);
    pair[typo] = {to: correct};
    box.value = replaceTypos(box.value, pair).text;
    const old = form.querySelector(OLD_TAGS_SELECTOR);
    if (old) {
      old.value = tagString;
    }
    post.dataset.tags = tagString;
    return true;
  }

  /**
   * @param {string} url A path on Danbooru.
   * @param {{
   *   method: (string|undefined),
   *   headers: (!Object<string, string>|undefined),
   *   form: (!Object<string, string>|undefined),
   *   cache: (string|undefined),
   * }=} options `form`: fields sent as a form.
   * @return {!Promise<{status: number, data: *}>} The answer's status
   *     (0 when there was none in REQUEST_TIMEOUT_MS) and its JSON (null
   *     when it is none). Sent as the page sends it (pageFetch), with
   *     plain values only, and read as text.
   */
  async function requestJson(url, options = {}) {
    const {form, ...rest} = options;
    const headers = {'Accept': 'application/json', ...rest.headers};
    const init = {...rest, headers, credentials: 'same-origin'};
    if (form) {
      headers['Content-Type'] =
          'application/x-www-form-urlencoded;charset=UTF-8';
      init.body = String(new URLSearchParams(form));
    }
    let timer = 0;
    const late = new Promise(resolve => {
      timer = setTimeout(() => resolve(null), REQUEST_TIMEOUT_MS);
    });
    try {
      const answer = (async () => {
        const response =
            await pageFetch()(new URL(url, location.origin).href, init);
        const text = await response.text();
        let data = null;
        try {
          data = JSON.parse(text);
        } catch (error) {
          // Not JSON.
        }
        return {status: response.status, data};
      })();
      return await Promise.race([answer, late]) ?? {status: 0, data: null};
    } catch (error) {
      return {status: 0, data: null};
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * @param {string} tag
   * @return {!Promise<!Array<string>>} Tags that could have been meant,
   *     from the two searches at once; what a failed search found is
   *     none, and a name too short for a trigram search has none.
   */
  async function fetchSuggestions(tag) {
    if (tag.length < 3) {
      return [];
    }
    const nearby = nearbyPath(tag);
    const [similar, near] = await Promise.all([
      requestJson(suggestionsPath(tag)),
      nearby ? requestJson(nearby) : {status: 0, data: null},
    ]);
    return pickSuggestions(
        similar.status === 200 ? similar.data : [],
        near.status === 200 ? near.data : [], tag);
  }

  /**
   * Takes a typo off a post and puts the correct tag on. Danbooru
   * answers an edit in JSON with 200 even when it saved nothing, so the
   * post is read again to see what it holds.
   *
   * @param {number} postId
   * @param {string} typo
   * @param {string} correct
   * @return {!Promise<{problem: string, tagString: string}>} `problem`
   *     is '' when the post is fixed, else why it is not, in words for
   *     the user.
   */
  async function fixPost(postId, typo, correct) {
    const failed = problem => ({problem, tagString: ''});
    const edit = fixTagString(typo, correct);
    if (edit === null) {
      return failed('These two tags cannot be swapped from here.');
    }
    const token = document.querySelector(CSRF_SELECTOR);
    // An empty old tag string makes the edit a change to the post's
    // tags as they are, not a replacement (Post#post_edit, PostEdit).
    const put = await requestJson(`/posts/${postId}.json`, {
      method: 'PUT',
      headers: {'X-CSRF-Token': token ? token.content : ''},
      form: {
        'post[old_tag_string]': '',
        'post[tag_string]': edit,
      },
    });
    if (put.status === 0) {
      return failed('Could not reach Danbooru.');
    }
    if (put.status === 429) {
      return failed('Too many edits. Try again in a while.');
    }
    if (put.status < 200 || put.status > 299) {
      return failed(`Danbooru refused the edit (${put.status}).`);
    }
    const read = await requestJson(
        `/posts/${postId}.json?only=id,tag_string`, {cache: 'no-store'});
    const tagString = isRecord(read.data) ? read.data.tag_string : null;
    const problem = fixProblem(tagString, typo, correct);
    if (problem === '') {
      return {problem: '', tagString};
    }
    return failed({
      'unread': 'Could not read the post to check the fix.',
      'typo-left': `${typo} is still on the post. Its tags may be ` +
          'locked, or you may have reached an edit limit.',
      'correct-missing': `${typo} was removed, but ${correct} was not ` +
          'added.',
    }[problem]);
  }

  /**
   * @param {string} problem Why addTypo refused a pair.
   * @param {string} typo
   * @param {string} correct
   * @return {string} The reason in words.
   */
  function pairProblemText(problem, typo, correct) {
    return {
      'same': 'That is the same tag.',
      'cycle': `${correct} is itself saved as a typo of ${typo}.`,
      'full': 'The typo list is full.',
    }[problem] ?? 'Could not save this.';
  }

  /** @return {!HTMLElement} A link that opens the typo list. */
  function makeListLink() {
    const link = makeElement(
        'a', {'class': 'mtf-open', 'href': '#', 'text': 'Typo list'});
    link.addEventListener('click', event => {
      event.preventDefault();
      openDictWindow();
    });
    return link;
  }

  /**
   * What the cards share: the frame, and the controls of its steps.
   *   - `close`: closes the card.
   *   - `say`: shows a line over the buttons; an error unless told
   *     otherwise.
   *   - `show`: shows a step: its name, the body's content, the buttons
   *     and what to focus (the first button otherwise). The focus
   *     follows only when it was in the card, so a card that just
   *     appears takes it from nowhere.
   *   - `step`: the name of the step shown.
   *   - `setBusy`, `isBusy`: while the card waits for Danbooru its
   *     controls do nothing. They are not disabled: that would drop the
   *     focus.
   *   - `button`: makes a button of this card.
   *
   * @typedef {{
   *   card: !HTMLElement,
   *   actions: !HTMLElement,
   *   close: function(),
   *   say: function(string, boolean=),
   *   show: function(string, !Array<!Node|string>, !Array<!HTMLElement>,
   *       ?HTMLElement=),
   *   step: function(): string,
   *   setBusy: function(boolean),
   *   isBusy: function(): boolean,
   *   button: function(string, function(), boolean=): !HTMLButtonElement,
   * }}
   */
  let CardFrame;

  /**
   * @param {string} label The card's name for a screen reader.
   * @param {string} tag The tag the card is about: its title.
   * @param {string} about What the title says after the tag.
   * @return {!CardFrame} A card with nothing in it yet. It stays until
   *     it is answered or closed.
   */
  function makeCardFrame(label, tag, about) {
    const body = makeElement('div', {'class': 'mtf-card-body'});
    const note = makeElement('div', {'class': 'mtf-note', 'role': 'status'});
    const actions = makeElement('div', {'class': 'mtf-card-actions'});
    const closeButton = makeElement(
        'button',
        {'type': 'button', 'class': 'mtf-close', 'aria-label': 'Close'},
        ['×']);
    const card = makeElement(
        'div', {'class': 'mtf-card', 'role': 'group', 'aria-label': label}, [
          makeElement('div', {'class': 'mtf-card-head'}, [
            makeElement('span', {'class': 'mtf-card-title'}, [
              makeElement('a', {
                'class': 'mtf-tag',
                'href': `/posts?tags=${encodeURIComponent(tag)}`,
                'text': tag,
              }),
              makeElement(
                  'span', {'class': 'mtf-muted', 'text': ` · ${about}`}),
            ]),
            closeButton,
          ]),
          body,
          note,
          makeElement(
              'div', {'class': 'mtf-card-foot'}, [actions, makeListLink()]),
        ]);
    let step = '';
    let busy = false;
    const close = () => closeCard(card);
    const say = (text, isError = true) => {
      note.textContent = text;
      note.classList.toggle('mtf-note-plain', !isError);
    };
    const show = (name, content, buttons, focus = null) => {
      const hadFocus = card.contains(document.activeElement);
      step = name;
      say('');
      detachAutocomplete(body);
      body.replaceChildren(...content);
      actions.replaceChildren(...buttons);
      if (hadFocus) {
        (focus ?? buttons[0] ?? closeButton).focus();
      }
    };
    const setBusy = value => {
      busy = value;
      card.classList.toggle('mtf-busy', value);
      card.setAttribute('aria-busy', String(value));
    };
    const button = (text, onClick, primary = false) =>
      makeButton(text, () => {
        if (!busy) {
          onClick();
        }
      }, primary);
    closeButton.addEventListener('click', close);
    return {
      card,
      actions,
      close,
      say,
      show,
      step: () => step,
      setBusy,
      isBusy: () => busy,
      button,
    };
  }

  /**
   * From a card: takes one tag off the post, puts another on, and shows
   * how it went.
   *
   * @param {!CardFrame} frame
   * @param {number} postId
   * @param {string} wrong The tag to take off.
   * @param {string} right The tag to put on.
   */
  async function runFix(frame, postId, wrong, right) {
    frame.setBusy(true);
    frame.say('Fixing…', false);
    const {problem, tagString} = await fixPost(postId, wrong, right);
    if (problem !== '') {
      frame.setBusy(false);
      frame.say(problem);
      const retry = frame.button(
          'Retry', () => runFix(frame, postId, wrong, right), true);
      frame.actions.replaceChildren(
          retry, frame.button('Not now', frame.close));
      if (frame.card.contains(document.activeElement)) {
        retry.focus();
      }
    } else if (showFixed(postId, wrong, right, tagString)) {
      frame.setBusy(false);
      frame.show('fixed', ['Fixed. Reload to refresh the tag list.'], [
        frame.button('Reload', () => location.reload(), true),
        frame.button('Close', frame.close),
      ]);
    } else {
      frame.say('Fixed. Reloading…', false);
    }
  }

  /**
   * @param {{tag: string, to: string}} watch A watch pair whose first
   *     tag was added.
   * @param {number} postId The post it was added to.
   * @return {!HTMLElement} The card that asks whether the other tag was
   *     meant, and swaps the two on the post when it was. Nothing is
   *     remembered: the next time is asked about again.
   */
  function makeWatchCard(watch, postId) {
    const {tag, to} = watch;
    const frame = makeCardFrame(`Did you mean ${to}? ${tag}`, tag, 'added');
    const stop = () => {
      const {saved} = updateDict(storageOf('localStorage'), dict => {
        // Only the pair the card asked about: it may be another by now.
        if (Object.hasOwn(dict.watches, tag) && dict.watches[tag].to === to) {
          removeWatch(dict, tag);
        }
      });
      if (saved) {
        frame.close();
      } else {
        frame.say('Could not save this.');
      }
    };
    frame.show('ask', ['Did you mean ', makeTagName(to), '?'], [
      frame.button('Swap', () => runFix(frame, postId, tag, to), true),
      frame.button('Keep', frame.close),
      frame.button('Stop asking', stop),
    ]);
    return frame.card;
  }

  /**
   * @param {!PickQuestion} question
   * @param {number} postId The post the tag was added to.
   * @return {!HTMLElement} The card that asks whether another tag was
   *     meant than the one the autocomplete put in, and swaps the two
   *     on the post when one was. Keep remembers that this text is
   *     typed for this tag; Stop asking ignores the tag.
   */
  function makePickCard(question, postId) {
    const {tag, typed, candidates} = question;
    const frame = makeCardFrame(
        `Did you mean another tag? ${tag}`, tag, `you typed ${typed}`);
    const remember = change => () => {
      const {result, saved} =
          updateDict(storageOf('localStorage'), change);
      if (result === '' && saved) {
        frame.close();
      } else {
        frame.say(result === 'full' ?
          'That list is full.' : 'Could not save this.');
      }
    };
    const keep = frame.button(
        'Keep', remember(dict => keepPick(dict, typed, tag, Date.now())));
    const stop = frame.button(
        'Stop asking', remember(dict => ignoreTag(dict, tag, Date.now())));
    const swap = name => () => runFix(frame, postId, tag, name);
    if (candidates.length === 1) {
      frame.show(
          'ask', ['Did you mean ', makeTagName(candidates[0]), '?'],
          [frame.button('Swap', swap(candidates[0]), true), keep, stop]);
      return frame.card;
    }
    const chips = candidates.map(name => {
      const chip = frame.button(name, swap(name));
      chip.className = 'mtf-chip';
      // A chip swaps at once, as Swap does.
      chip.setAttribute('aria-label', `Swap for ${name}`);
      chip.title = `Swap for ${name}`;
      return chip;
    });
    frame.show('ask', ['Did you mean one of these? ', ...chips], [keep, stop]);
    return frame.card;
  }

  /**
   * @param {!Suspect} suspect
   * @param {number} postId The post the tag was added to.
   * @return {!HTMLElement} The card that asks whether the tag is a typo,
   *     takes the correct tag, remembers the pair and offers to fix the
   *     post.
   */
  function makeTypoCard(suspect, postId) {
    const {tag, postCount} = suspect;
    const frame = makeCardFrame(`Typo? ${tag}`, tag, countText(postCount));
    const {card, actions, say, show, setBusy, button} = frame;

    /** @type {!Array<string>} The similar tags, once Danbooru answered. */
    let similar = [];

    /** The first step: is it a typo? */
    const showAsk = () => {
      const chips = similar.map(name => {
        const chip = button(name, () => savePair(name));
        chip.className = 'mtf-chip';
        return chip;
      });
      const label = chips.length > 0 ?
        [makeElement('span', {'class': 'mtf-muted', 'text': 'Did you mean '})] :
        [];
      show('ask', ['Typo? ', ...label, ...chips], [
        button('Fix…', () => showInput(similar[0] ?? ''), true),
        button('Don\'t ask again', ignore),
      ]);
    };

    /** Stops asking about the tag. */
    const ignore = () => {
      const {result, saved} = updateDict(
          storageOf('localStorage'),
          dict => ignoreTag(dict, tag, Date.now()));
      if (result === '' && saved) {
        closeCard(card);
      } else {
        say(result === 'full' ?
          'The ignore list is full.' : 'Could not save this.');
      }
    };

    /**
     * The second step: the correct tag is typed, checked and saved.
     *
     * @param {string} value What the input starts with.
     */
    const showInput = value => {
      const input = makeElement('input', {
        'type': 'text',
        'class': 'mtf-input',
        'aria-label': `Correct tag for ${tag}`,
        'placeholder': 'Correct tag',
        'autocomplete': 'off',
        'autocapitalize': 'off',
        'spellcheck': 'false',
      });
      input.value = value;

      /**
       * @param {boolean} anyway Whether the user said to use a tag that
       *     has no posts.
       */
      const take = async anyway => {
        const name = normalizeTagName(input.value);
        if (name === '') {
          say('Enter the correct tag.');
        } else if (!isTagName(name)) {
          say('That cannot be a tag\'s name.');
        } else if (name === tag) {
          say('That is the same tag.');
        } else if (anyway || Object.hasOwn(
            loadDict(storageOf('localStorage')).typos, name)) {
          // A saved typo is followed to its correct tag, not looked up.
          savePair(name);
        } else {
          setBusy(true);
          say('Checking…', false);
          const {status, data} = await requestJson(tagCheckPath(name));
          setBusy(false);
          if (frame.step() !== 'input' || !card.isConnected) {
            return;
          }
          const checked =
              status === 200 ? checkedTag(data, name) : {name, known: false};
          if (checked.known) {
            savePair(checked.name);
            return;
          }
          say(status === 200 ?
            `${name} has no posts. Use it anyway?` :
            `Could not check ${name}. Use it anyway?`);
          const useIt = button('Use it anyway', () => take(true), true);
          actions.replaceChildren(useIt, button('Change', () => {
            say('');
            actions.replaceChildren(...normal);
            input.focus();
          }));
          useIt.focus();
        }
      };

      const normal = [
        button('OK', () => take(false), true),
        button('Back', showAsk),
      ];
      attachAutocomplete(input, menuLayer, true);
      // After the autocomplete's own listener: Enter on a menu item
      // picks the item there, and is cancelled by the time it gets here.
      input.addEventListener('keydown', event => {
        if (frame.isBusy() || event.defaultPrevented || event.isComposing) {
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          take(false);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          showAsk();
        }
      });
      // What is typed after "Use it anyway?" was asked is another tag.
      input.addEventListener('input', () => {
        if (!frame.isBusy() && actions.firstChild !== normal[0]) {
          say('');
          actions.replaceChildren(...normal);
        }
      });
      show('input', [input], normal, input);
      input.select();
    };

    /**
     * Remembers the pair and goes on to the last step.
     *
     * @param {string} correct
     */
    const savePair = correct => {
      const {dict, result, saved} = updateDict(
          storageOf('localStorage'),
          dict => addTypo(dict, tag, correct, Date.now(), postCount));
      if (result !== '' || !saved) {
        say(pairProblemText(result, tag, correct));
        return;
      }
      showConfirm(dict.typos[tag].to);
    };

    /**
     * The last step: the pair is saved; fix this post too?
     *
     * @param {string} correct
     */
    const showConfirm = correct => {
      const others = postCount - 1;
      const content = [
        makeElement('div', {}, [
          'Saved: ', makeTagName(tag), ' → ', makeTagName(correct),
        ]),
      ];
      if (others > 0) {
        content.push(makeElement('div', {}, [
          makeElement('a', {
            'href': `/posts?tags=${encodeURIComponent(tag)}`,
            'text': others === 1 ?
              'It is on 1 other post.' : `It is on ${others} other posts.`,
          }),
        ]));
      }
      content.push(makeElement('div', {'text': 'Fix this post now?'}));
      const fix = () => runFix(frame, postId, tag, correct);
      show('confirm', content, [
        button('Fix now', fix, true),
        button('Not now', frame.close),
      ]);
    };

    showAsk();
    fetchSuggestions(tag).then(names => {
      similar = names;
      if (frame.step() === 'ask' && names.length > 0) {
        showAsk();
      }
    });
    return card;
  }

  // --- TYPO LIST ---

  /** @type {?HTMLDialogElement} The typo list's window, while it is open. */
  let dictWindow = null;

  /**
   * Looks tags up on Danbooru.
   *
   * @param {!Array<string>} names
   * @return {!Promise<!Array<{
   *   ok: boolean,
   *   postCount: number,
   *   checked: {name: string, known: boolean},
   * }>>} For each name: whether Danbooru answered, the post count of
   *     the tag of that name, and checkedTag's reading.
   */
  async function checkTags(names) {
    const answers = await Promise.all(
        names.map(name => requestJson(tagCheckPath(name))));
    return answers.map(({status, data}, index) => ({
      ok: status === 200,
      postCount: postCountIn(data, names[index]),
      checked: status === 200 ?
        checkedTag(data, names[index]) : {name: names[index], known: false},
    }));
  }

  /**
   * @param {!Array<string>} names
   * @return {!Promise<?Map<string, number>>} Each name's post count on
   *     Danbooru (0 for what is no tag); null when a request failed.
   */
  async function fetchCounts(names) {
    const counts = new Map(names.map(name => [name, 0]));
    for (const batch of nameBatches(names)) {
      const {status, data} = await requestJson(countsPath(batch));
      if (status !== 200 || !Array.isArray(data)) {
        return null;
      }
      for (const name of batch) {
        counts.set(name, postCountIn(data, name));
      }
    }
    return counts;
  }

  /**
   * Opens the typo list: the typo pairs, the watch pairs, the ignored
   * tags and the kept autocomplete picks, each with a way to remove an
   * entry, the pairs with a way to add one, and Export / Import.
   */
  function openDictWindow() {
    if (dictWindow) {
      return;
    }
    const storage = () => storageOf('localStorage');
    const closeButton = makeElement(
        'button',
        {'type': 'button', 'class': 'mtf-close', 'aria-label': 'Close'},
        ['×']);
    const body = makeElement('div', {'class': 'mtf-dialog-body'});
    const dialog = makeElement(
        'dialog', {'class': 'mtf-dialog', 'aria-label': 'Typo list'}, [
          makeElement('div', {'class': 'mtf-dialog-head'}, [
            makeElement(
                'h2', {'class': 'mtf-dialog-title', 'text': 'Typo list'}),
            closeButton,
          ]),
          body,
        ]);

    /** @type {boolean} Whether the window waits for Danbooru. */
    let busy = false;
    const setBusy = value => {
      busy = value;
      dialog.classList.toggle('mtf-busy', value);
      dialog.setAttribute('aria-busy', String(value));
    };
    const button = (text, onClick, primary = false) =>
      makeButton(text, () => {
        if (!busy) {
          onClick();
        }
      }, primary);

    /** @const {!Array<function(!Dict)>} Draws each list again. */
    const drawers = [];
    const render = () => {
      const dict = loadDict(storage());
      for (const draw of drawers) {
        draw(dict);
      }
    };

    /**
     * A list with its heading, and a line for what went wrong.
     *
     * @param {string} title
     * @param {string} about What the list does, in a sentence.
     * @param {function(!Dict): !Array<{
     *   name: string,
     *   content: !Array<!Node|string>,
     * }>} entriesOf The list's entries: the tag each goes by and what
     *     its row shows.
     * @param {function(!Dict, string)} remove Takes an entry out.
     * @return {{
     *   section: !HTMLElement,
     *   list: !HTMLElement,
     *   say: function(string, boolean=),
     * }}
     */
    const makeSection = (title, about, entriesOf, remove) => {
      const count = makeElement('span', {'class': 'mtf-muted'});
      const note = makeElement('div', {'class': 'mtf-note', 'role': 'status'});
      const list = makeElement('ul', {'class': 'mtf-list'});
      const section = makeElement('section', {'class': 'mtf-section'}, [
        makeElement('h3', {'class': 'mtf-section-title'}, [title, ' ', count]),
        makeElement('div', {'class': 'mtf-muted', 'text': about}),
        note,
        list,
      ]);
      const say = (text, isError = true) => {
        note.textContent = text;
        note.classList.toggle('mtf-note-plain', !isError);
      };
      drawers.push(dict => {
        const entries = entriesOf(dict)
            .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
        count.textContent = `(${entries.length})`;
        list.replaceChildren(...entries.map(({name, content}, index) => {
          const removeButton = button('Remove', () => {
            const {saved} = updateDict(storage(), dict => remove(dict, name));
            say(saved ? '' : 'Could not save this.');
            render();
            // The focus stays in the list: on the row that took the
            // removed one's place.
            const buttons = list.querySelectorAll('button');
            (buttons[Math.min(index, buttons.length - 1)] ?? closeButton)
                .focus();
          });
          removeButton.setAttribute('aria-label', `Remove ${name}`);
          return makeElement('li', {}, [
            makeElement('span', {'class': 'mtf-pair'}, content),
            removeButton,
          ]);
        }));
        if (entries.length === 0) {
          list.append(makeElement(
              'li', {'class': 'mtf-muted', 'text': 'None yet.'}));
        }
      });
      return {section, list, say};
    };

    /**
     * The row that adds a pair to a list: two tags and Add. The tags
     * are looked up on Danbooru first; one that has no posts is asked
     * about once (the button turns into "Add anyway").
     *
     * @param {{say: function(string, boolean=), list: !HTMLElement}}
     *     section
     * @param {string} first What the first input is for.
     * @param {string} second What the second input is for.
     * @param {function(string, string, boolean): !Promise<{
     *   error: (string|undefined),
     *   ask: (string|undefined),
     *   done: (string|undefined),
     * }>} add Adds the pair of the two names; its third argument says
     *     the user asked for it anyway. `error`: why not. `ask`: what to
     *     ask before adding it anyway. `done`: what was added.
     */
    const addPairRow = (section, first, second, add) => {
      const input = label => makeElement('input', {
        'type': 'text',
        'aria-label': label,
        'placeholder': label,
        'autocomplete': 'off',
        'autocapitalize': 'off',
        'spellcheck': 'false',
      });
      const inputs = [input(first), input(second)];
      /** @type {string} The pair the user was asked about, if any. */
      let asked = '';
      const submit = async () => {
        const [a, b] = inputs.map(field => normalizeTagName(field.value));
        const bad = [a, b].find(name => name !== '' && !isTagName(name));
        if (a === '' || b === '') {
          section.say('Enter both tags.');
        } else if (bad !== undefined) {
          section.say(`${bad} cannot be a tag's name.`);
        } else if (a === b) {
          section.say('Those are the same tag.');
        } else {
          setBusy(true);
          section.say('Checking…', false);
          const result = await add(a, b, asked === `${a} ${b}`);
          setBusy(false);
          if (result.ask !== undefined) {
            asked = `${a} ${b}`;
            addButton.textContent = 'Add anyway';
            section.say(result.ask);
          } else if (result.error !== undefined) {
            section.say(result.error);
          } else {
            reset();
            for (const field of inputs) {
              field.value = '';
            }
            render();
            section.say(result.done, false);
            inputs[0].focus();
          }
        }
      };
      const reset = () => {
        asked = '';
        addButton.textContent = 'Add';
      };
      const addButton = button('Add', submit, true);
      for (const field of inputs) {
        attachAutocomplete(field, dialog, false);
        // After the autocomplete's own listener, as in the cards.
        field.addEventListener('keydown', event => {
          if (event.key === 'Enter' && !busy &&
              !event.defaultPrevented && !event.isComposing) {
            event.preventDefault();
            submit();
          }
        });
        // Another tag is another question.
        field.addEventListener('input', () => {
          if (!busy && asked !== '') {
            reset();
            section.say('');
          }
        });
      }
      section.list.before(makeElement(
          'div', {'class': 'mtf-add'},
          [inputs[0], '→', inputs[1], addButton]));
    };

    const pairContent = (from, to) =>
      [makeTagName(from), ' → ', makeTagName(to)];

    const typoSection = makeSection(
        'Typo pairs', 'Replaced without asking when you submit.',
        dict => Object.entries(dict.typos).map(([name, entry]) => ({
          name,
          content: [
            ...pairContent(name, entry.to),
            makeElement(
                'span',
                {'class': 'mtf-muted', 'text': ` · ${usesText(entry.uses)}`}),
          ],
        })),
        removeTypo);
    addPairRow(typoSection, 'Typo', 'Correct tag', async (typo, to, anyway) => {
      // A saved typo given as the correct tag is followed to its own
      // correct tag (addTypo), not looked up.
      const isSaved = Object.hasOwn(loadDict(storage()).typos, to);
      const [typed, meant] = await checkTags(isSaved ? [typo] : [typo, to]);
      if (!typed.ok) {
        return {error: `Could not check ${typo} with Danbooru. Try again.`};
      }
      if (typed.postCount > LOW_COUNT_MAX) {
        return {
          error: `${typo} is a real tag with ${typed.postCount} posts. ` +
              'Add it as a watch pair instead.',
        };
      }
      if (!isSaved && !meant.checked.known && !anyway) {
        return {
          ask: meant.ok ? `${to} has no posts.` : `Could not check ${to}.`,
        };
      }
      const correct = isSaved ? to : meant.checked.name;
      const {dict, result, saved} = updateDict(
          storage(),
          dict => addTypo(dict, typo, correct, Date.now(), typed.postCount));
      if (result !== '' || !saved) {
        return {error: pairProblemText(result, typo, correct)};
      }
      return {done: `Added: ${typo} → ${dict.typos[typo].to}`};
    });

    const watchSection = makeSection(
        'Watch pairs',
        'When you add the first tag, a card asks whether you meant the ' +
            'second. Nothing is replaced.',
        dict => Object.entries(dict.watches).map(([name, entry]) => ({
          name,
          content: pairContent(name, entry.to),
        })),
        removeWatch);
    addPairRow(
        watchSection, 'Tag', 'Tag you may have meant',
        async (tag, to, anyway) => {
          const checks = await checkTags([tag, to]);
          if (!anyway) {
            if (checks.some(check => !check.ok)) {
              return {ask: 'Could not check the tags with Danbooru.'};
            }
            const unknown = [tag, to].filter(
                (name, index) => !checks[index].checked.known);
            if (unknown.length > 0) {
              return {
                ask: unknown.length === 1 ?
                  `${unknown[0]} has no posts.` :
                  `${unknown.join(' and ')} have no posts.`,
              };
            }
          }
          const [from, meant] = checks.map(check => check.checked.name);
          const {dict, result, saved} = updateDict(
              storage(), dict => addWatch(dict, from, meant, Date.now()));
          if (result !== '' || !saved) {
            return {
              error: {
                'same': 'Those are the same tag.',
                'typo': `${from} is saved as a typo of ` +
                    `${dict.typos[from]?.to}. Remove that pair first.`,
                'full': 'The watch list is full.',
              }[result] ?? 'Could not save this.',
            };
          }
          return {done: `Added: ${from} → ${meant}`};
        });

    const ignoredSection = makeSection(
        'Ignored tags', 'Never asked about. Remove one to be asked again.',
        dict => Object.keys(dict.ignored).map(
            name => ({name, content: [makeTagName(name)]})),
        unignoreTag);

    const pickSection = makeSection(
        'Kept picks',
        'Typing the first and taking the second from the autocomplete ' +
            'is not asked about.',
        dict => Object.keys(dict.picks).map(key => {
          const {typed, chosen} = readPickKey(key);
          return {name: key, content: pairContent(typed, chosen)};
        }),
        removePick);

    const dataNote =
        makeElement('div', {'class': 'mtf-note', 'role': 'status'});
    const dataSay = (text, isError = true) => {
      dataNote.textContent = text;
      dataNote.classList.toggle('mtf-note-plain', !isError);
    };
    // Shown only where the clipboard cannot be written: the export, to
    // copy by hand.
    const copyBox = makeElement('textarea', {
      'class': 'mtf-data',
      'aria-label': 'Exported lists',
      'readonly': '',
      'hidden': '',
      'spellcheck': 'false',
    });
    const downloadLists = () => {
      const now = Date.now();
      const name = exportFileName(now);
      const href = URL.createObjectURL(new Blob(
          [exportText(loadDict(storage()), now)],
          {type: 'application/json'}));
      const link =
          makeElement('a', {'href': href, 'download': name, 'hidden': ''});
      dialog.append(link);
      link.click();
      link.remove();
      // Some browsers start the download only after the click returns.
      setTimeout(() => URL.revokeObjectURL(href), 10000);
      copyBox.hidden = true;
      dataSay(`Saved as ${name}.`, false);
    };
    const copyLists = async () => {
      const text = exportText(loadDict(storage()), Date.now());
      let copied = false;
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch (error) {
        // No clipboard here: the text is shown, selected for a copy by
        // hand.
      }
      copyBox.hidden = copied;
      copyBox.value = copied ? '' : text;
      if (!copied) {
        copyBox.focus();
        copyBox.select();
      }
      dataSay(
          copied ? 'Copied to the clipboard.' : 'Copy the selected text.',
          false);
    };

    const fileInput = makeElement('input', {
      'type': 'file',
      'accept': '.json,application/json',
      'hidden': '',
      'tabindex': '-1',
    });
    const pasteBox = makeElement('textarea', {
      'class': 'mtf-data',
      'aria-label': 'Export to import',
      'placeholder': 'Paste an export here',
      'autocomplete': 'off',
      'autocapitalize': 'off',
      'spellcheck': 'false',
    });
    const pasteArea = makeElement('div', {'hidden': ''}, [
      pasteBox,
      makeElement('div', {'class': 'mtf-data-actions'}, [
        button('Preview', () => previewImport(
            pasteBox.value, 'Paste an export into the box first.')),
      ]),
    ]);
    const preview = makeElement('div', {'class': 'mtf-preview', 'hidden': ''});
    const chooseButton = button('Choose file…', () => fileInput.click());
    const pasteButton = button('Paste text…', () => {
      pasteArea.hidden = !pasteArea.hidden;
      pasteButton.setAttribute('aria-expanded', String(!pasteArea.hidden));
      if (!pasteArea.hidden) {
        pasteBox.focus();
      }
    });
    pasteButton.setAttribute('aria-expanded', 'false');
    const importActions = makeElement('div', {'class': 'mtf-data-actions'}, [
      makeElement('span', {'class': 'mtf-data-label', 'text': 'Import'}),
      chooseButton,
      pasteButton,
    ]);
    const closePreview = () => {
      preview.hidden = true;
      preview.replaceChildren();
      importActions.hidden = false;
    };

    /**
     * Shows what an import would do, each entry with a tick, and waits
     * for Import or Cancel. Nothing is stored before Import.
     *
     * @param {!Dict} incoming
     * @param {!ImportResult} plan
     * @param {number} dropped How many of the export's entries were not
     *     usable.
     * @param {function(string): ?number} countOf Danbooru's post counts,
     *     as they were asked.
     */
    const showPreview = (incoming, plan, dropped, countOf) => {
      /** @const {!Set<!ImportEntry>} The entries that are ticked. */
      const chosen = new Set(
          plan.entries.filter(entry => entry.reason === '' && !entry.doubt));
      const refreshers = [];
      const refresh = () => {
        for (const refresher of refreshers) {
          refresher();
        }
      };
      const entryContent = entry => {
        if (entry.part === 'picks') {
          const {typed, chosen} = readPickKey(entry.name);
          return pairContent(typed, chosen);
        }
        return entry.to === '' ?
          [makeTagName(entry.name)] : pairContent(entry.name, entry.to);
      };
      const tick = (onChange, content) => {
        const box = makeElement('input', {'type': 'checkbox'});
        box.addEventListener('change', () => onChange(box.checked));
        return {
          box,
          label: makeElement('label', {'class': 'mtf-check'}, [
            box,
            makeElement('span', {'class': 'mtf-pair'}, content),
          ]),
        };
      };

      /**
       * A list that starts with PREVIEW_FIRST rows and grows by
       * PREVIEW_CHUNK: the Import button stays within reach.
       *
       * @param {!Array<!ImportEntry>} entries
       * @param {function(!ImportEntry): !Node} rowOf
       * @return {!Array<!Node>} The list and its "Show more" button.
       */
      const chunked = (entries, rowOf) => {
        const list = makeElement('ul', {'class': 'mtf-list'});
        let shown = 0;
        const more = button('', () => {
          const first = list.children.length;
          draw(PREVIEW_CHUNK);
          (list.children[first]?.querySelector('input') ?? more).focus();
        });
        const draw = count => {
          const next = entries.slice(shown, shown + count);
          list.append(...next.map(
              entry => makeElement('li', {}, [rowOf(entry)])));
          shown += next.length;
          const rest = entries.length - shown;
          more.hidden = rest === 0;
          more.textContent = `Show ${Math.min(rest, PREVIEW_CHUNK)} more`;
        };
        draw(PREVIEW_FIRST);
        return [list, more];
      };

      const groups = [
        ['typos', 'Typo pairs', 'Replaced without asking when you submit.'],
        ['watches', 'Watch pairs',
          'Asked about when you add the first tag. Nothing is replaced.'],
        ['ignored', 'Ignored tags', 'Never asked about.'],
        ['picks', 'Kept picks',
          'Typing the first and taking the second is not asked about.'],
      ].map(([part, title, about]) => {
        const entries = plan.entries.filter(
            entry => entry.part === part && entry.reason === '');
        if (entries.length === 0) {
          return null;
        }
        const all = tick(checked => {
          for (const entry of entries) {
            if (checked) {
              chosen.add(entry);
            } else {
              chosen.delete(entry);
            }
          }
          refresh();
        }, [`${title} (${entries.length})`]);
        all.label.classList.add('mtf-check-all');
        refreshers.push(() => {
          const ticked = entries.filter(entry => chosen.has(entry)).length;
          all.box.checked = ticked === entries.length;
          all.box.indeterminate = ticked > 0 && ticked < entries.length;
        });
        return makeElement('div', {'class': 'mtf-preview-group'}, [
          all.label,
          makeElement('div', {'class': 'mtf-muted', 'text': about}),
          ...chunked(entries, entry => {
            const content = entryContent(entry);
            if (entry.doubt) {
              content.push(makeElement('span', {
                'class': 'mtf-warn',
                'text': ` · ${entry.to} has no posts`,
              }));
            }
            const one = tick(checked => {
              if (checked) {
                chosen.add(entry);
              } else {
                chosen.delete(entry);
              }
              refresh();
            }, content);
            one.box.checked = chosen.has(entry);
            refreshers.push(() => {
              one.box.checked = chosen.has(entry);
            });
            return one.label;
          }),
        ]);
      }).filter(Boolean);

      const leftOut = plan.entries.filter(entry => entry.reason !== '');
      const leftOutGroup = leftOut.length === 0 ? [] : [
        makeElement('div', {'class': 'mtf-preview-group'}, [
          makeElement('div', {
            'class': 'mtf-check-all',
            'text': `Left out (${leftOut.length})`,
          }),
          ...chunked(leftOut, entry => makeElement(
              'span', {'class': 'mtf-pair'}, [
                ...entryContent(entry),
                makeElement('span', {
                  'class': 'mtf-muted',
                  'text': ` · ${leftOutText(entry.reason)}`,
                }),
              ])),
        ]),
      ];

      const importButton = button('', () => {
        const picked = pickEntries(incoming, chosen);
        // Planned again on what is stored now: another tab may have
        // changed the lists since the preview was drawn.
        const {result, saved} = updateDict(
            storage(), dict => mergeDicts(dict, picked, countOf));
        closePreview();
        render();
        dataSay(saved ? importText(result) : 'Could not save this.', !saved);
        chooseButton.focus();
      }, true);
      refreshers.push(() => {
        importButton.textContent =
            `Import ${countWords(chosen.size, 'entry', 'entries')}`;
        importButton.disabled = chosen.size === 0;
      });
      const title = makeElement('div', {
        'class': 'mtf-preview-title',
        'tabindex': '-1',
        'text': 'Import preview',
      });
      preview.replaceChildren(
          title,
          makeElement('div', {
            'class': 'mtf-muted',
            'text': `${previewText(plan, dropped)} Nothing is changed ` +
                'until you press Import.',
          }),
          ...groups,
          ...leftOutGroup,
          makeElement('div', {'class': 'mtf-data-actions'}, [
            importButton,
            button('Cancel', () => {
              closePreview();
              dataSay('', false);
              chooseButton.focus();
            }),
          ]));
      refresh();
      importActions.hidden = true;
      pasteArea.hidden = true;
      pasteButton.setAttribute('aria-expanded', 'false');
      preview.hidden = false;
      title.focus();
    };

    /**
     * Checks a text as an import and shows what it would do.
     *
     * @param {string} text
     * @param {string} emptyText What to say when there is nothing in it.
     */
    const previewImport = async (text, emptyText) => {
      const {dict: incoming, problem, dropped} = readImport(text, Date.now());
      if (!incoming) {
        dataSay(problem === 'empty' ? emptyText : importProblemText(problem));
        return;
      }
      copyBox.hidden = true;
      setBusy(true);
      dataSay('Checking…', false);
      const counts =
          await fetchCounts(importNames(loadDict(storage()), incoming));
      setBusy(false);
      if (!counts) {
        dataSay('Could not check the typo pairs with Danbooru. ' +
            'Nothing was imported.');
        return;
      }
      const countOf = name => counts.get(name) ?? null;
      const plan = planImport(loadDict(storage()), incoming, countOf);
      if (plan.entries.length === 0) {
        dataSay(`${previewText(plan, dropped)} Nothing to import.`, false);
        return;
      }
      dataSay('', false);
      showPreview(incoming, plan, dropped, countOf);
    };
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files[0];
      // The same file can be chosen again.
      fileInput.value = '';
      if (!file || busy) {
        return;
      }
      if (file.size > MAX_IMPORT_CHARS) {
        dataSay(importProblemText('too-big'));
        return;
      }
      let text;
      try {
        text = await file.text();
      } catch (error) {
        dataSay('Could not read that file.');
        return;
      }
      await previewImport(text, 'That file is empty.');
    });
    const dataSection = makeElement('section', {'class': 'mtf-section'}, [
      makeElement(
          'h3', {'class': 'mtf-section-title', 'text': 'Export / Import'}),
      makeElement('div', {
        'class': 'mtf-muted',
        'text': 'Carries the lists to another browser. An import only ' +
            'adds, and shows what it would add first. Import only ' +
            'lists you trust: typo pairs replace what you type without ' +
            'asking.',
      }),
      makeElement('div', {'class': 'mtf-data-actions'}, [
        makeElement('span', {'class': 'mtf-data-label', 'text': 'Export'}),
        button('Download file', downloadLists),
        button('Copy to clipboard', copyLists),
      ]),
      copyBox,
      importActions,
      fileInput,
      pasteArea,
      dataNote,
      preview,
    ]);

    body.append(
        typoSection.section, watchSection.section, ignoredSection.section,
        pickSection.section, dataSection);
    render();

    // Keys typed in the window are the window's: Danbooru's shortcuts
    // listen on document.
    for (const type of ['keydown', 'keypress', 'keyup']) {
      dialog.addEventListener(type, event => event.stopPropagation());
    }
    closeButton.addEventListener('click', () => dialog.close());
    // A press on the backdrop lands on the dialog itself.
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', event => {
      pressedOutside = event.target === dialog;
    });
    dialog.addEventListener('click', event => {
      if (event.target === dialog && pressedOutside) {
        dialog.close();
      }
    });
    dialog.addEventListener('close', () => {
      detachAutocomplete(dialog);
      dialog.remove();
      dictWindow = null;
    });
    document.body.append(dialog);
    dictWindow = dialog;
    try {
      dialog.showModal();
    } catch (error) {
      console.warn('[MTF] the typo list did not open:', error);
      dialog.remove();
      dictWindow = null;
    }
  }

  /**
   * Puts a link to the typo list by the tag counter of the edit and
   * upload forms.
   */
  function addListLinks() {
    for (const counter of document.querySelectorAll(TAG_COUNTER_SELECTOR)) {
      if (!counter.querySelector('.mtf-open')) {
        counter.prepend(makeListLink(), ' · ');
      }
    }
  }

  // --- INIT ---

  /** Starts the script on a Danbooru page. */
  function init() {
    injectStyles();
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeydown, true);
    try {
      addListLinks();
    } catch (error) {
      console.warn('[MTF] no link to the typo list:', error);
    }
    try {
      detectOnLoad();
    } catch (error) {
      console.warn('[MTF] detection failed:', error);
    }
  }

  // --- ENTRY POINTS ---

  // Under Node (test/pure.test.mjs) there is no page: hand out the pure
  // functions and stop.
  if (typeof document === 'undefined') {
    module.exports = {
      EDIT_WINDOW_MS,
      EXPORT_FORMAT,
      LOW_COUNT_MAX,
      MAX_ENTRIES,
      MAX_IMPORT_CHARS,
      MAX_TAG_LENGTH,
      PENDING_KEY,
      STORAGE_KEY,
      UPLOAD_WINDOW_MS,
      addTypo,
      addedTags,
      addWatch,
      blindPick,
      checkedTag,
      clampTimes,
      countsPath,
      editDistance,
      emptyDict,
      explicitNames,
      exportFileName,
      exportText,
      findPicked,
      findSuspects,
      findWatched,
      fixProblem,
      fixTagString,
      ignoreTag,
      importNames,
      importProblemText,
      importText,
      isTagName,
      keepPick,
      largeTagsIn,
      largeTagsPath,
      leftOutText,
      loadDict,
      makePending,
      mergeDicts,
      nameBatches,
      nearbyPath,
      normalizeTagName,
      noteUses,
      openPicks,
      pickEntries,
      pickKey,
      pickSuggestions,
      planImport,
      postCountIn,
      postIdOfPath,
      previewText,
      readImport,
      removePick,
      removeTypo,
      removeWatch,
      replaceTypos,
      resolveTypo,
      sameTags,
      sanitizeDict,
      sanitizePending,
      saveDict,
      scanTerms,
      splitTags,
      suggestionsPath,
      tagCheckPath,
      typedToCheck,
      typoPairProblem,
      unignoreTag,
      updateDict,
      usesText,
    };
    return;
  }

  init();
})();
