// ==UserScript==
// @name         Danbooru Mistyped Tag Fixer
// @namespace    https://github.com/AkaringoP
// @version      0.4.0
// @description  Catches a tag made by a typo right after you save, fixes it in one click, and remembers the fix so the same typo is corrected silently on later submits.
// @author       AkaringoP
// @license      MIT
// @match        *://danbooru.donmai.us/posts*
// @match        *://danbooru.donmai.us/uploads/*
// @match        *://danbooru.donmai.us/upload_media_assets/*
// @icon         https://danbooru.donmai.us/favicon.ico
// @updateURL    https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/MistypedTagFixer/MistypedTagFixer.user.js
// @downloadURL  https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/MistypedTagFixer/MistypedTagFixer.user.js
// @grant        none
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

.mtf-card button.mtf-close,
.mtf-card button.mtf-close:hover,
.mtf-card button.mtf-close:active {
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

.mtf-card button.mtf-close:hover {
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

.mtf-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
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

  /* Smaller text makes a phone's browser zoom in on a focused input. */
  .mtf-card input.mtf-input {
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

  // --- DICTIONARY ---

  /**
   * What the script remembers, one per browser.
   *   - `typos`: typo → correct tag. Replaced silently on submit.
   *   - `watches`: tag → the tag that may have been meant. Only asked
   *     about, never replaced.
   *   - `ignored`: tags not to ask about again → when that was said.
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
   * the typo is no longer ignored.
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
   * @return {string} '' when added, else `invalid`, `same` or `full`.
   */
  function addWatch(dict, tag, to, now) {
    if (!isTagName(tag) || !isTagName(to)) {
      return 'invalid';
    }
    if (tag === to) {
      return 'same';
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

  // --- SUBMIT ---

  /**
   * What a submit leaves for the page that opens after it, so that page
   * can tell which tags the edit added.
   *   - `kind`: `edit` (a post's edit form) or `upload`.
   *   - `postId`, `oldTags`: an edit's post and its tags before the edit.
   *   - `explicit`: the tags written with a category prefix (not asked
   *     about).
   *   - `at`: when the form was submitted.
   *
   * @typedef {{
   *   kind: string,
   *   postId: (number|undefined),
   *   oldTags: (!Array<string>|undefined),
   *   explicit: !Array<string>,
   *   at: number,
   * }}
   */
  let Pending;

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
   * }} submit A submitted form: whether it is the upload form, the post
   *     its action names, its old tag string (null when it has none) and
   *     its tag box's text.
   * @param {number} now
   * @return {?Pending} Null for a form that is neither an upload nor a
   *     post's edit form.
   */
  function makePending(submit, now) {
    const explicit = explicitNames(submit.text);
    if (submit.isUpload) {
      return {kind: 'upload', explicit, at: now};
    }
    if (submit.postId === null || submit.oldTagString === null) {
      return null;
    }
    return {
      kind: 'edit',
      postId: submit.postId,
      oldTags: splitTags(submit.oldTagString),
      explicit,
      at: now,
    };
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
    }, Date.now());
    const storage = storageOf('sessionStorage');
    if (pending && storage) {
      storage.setItem(PENDING_KEY, JSON.stringify(pending));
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
    if (raw.kind === 'upload') {
      return {kind: 'upload', explicit, at: raw.at};
    }
    if (raw.kind === 'edit' &&
        Number.isSafeInteger(raw.postId) && raw.postId > 0) {
      return {
        kind: 'edit',
        postId: raw.postId,
        oldTags: strings(raw.oldTags),
        explicit,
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
   * @param {*} rows The answer to suggestionsPath's request.
   * @param {string} tag
   * @return {!Array<string>} The first MAX_SUGGESTIONS tags that could
   *     have been meant: not the tag itself, not deprecated, and on
   *     more than LOW_COUNT_MAX posts (another typo is no suggestion).
   */
  function pickSuggestions(rows, tag) {
    const names = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      if (isRecord(row) && isTagName(row.name) && row.name !== tag &&
          row.post_count > LOW_COUNT_MAX && row.is_deprecated !== true &&
          !names.includes(row.name)) {
        names.push(row.name);
      }
    }
    return names.slice(0, MAX_SUGGESTIONS);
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
    askAbout(page.postId, added, tag => tags.get(tag) ?? null);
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
   * @const {!Array<{suspect: !Suspect, postId: number}>} The suspects
   * whose cards are not shown yet.
   */
  const waiting = [];

  /**
   * Asks about the tags a submit added: a card for each that may be a
   * typo. The one way in for detection, wherever the tags come from.
   *
   * @param {number} postId The post the tags were added to.
   * @param {!Array<string>} added
   * @param {function(string): ?{category: number, postCount: number}}
   *     infoOf
   */
  function askAbout(postId, added, infoOf) {
    const dict = loadDict(storageOf('localStorage'));
    for (const suspect of findSuspects(added, infoOf, dict)) {
      waiting.push({suspect, postId});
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
      const {suspect, postId} = waiting.shift();
      toasts.append(makeTypoCard(suspect, postId));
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
   * it; the input works without. The menu opens upwards, as the cards
   * sit at the bottom of the window.
   *
   * @param {!HTMLInputElement} input
   */
  function attachAutocomplete(input) {
    try {
      const Autocomplete = window.Danbooru && window.Danbooru.Autocomplete;
      const jQuery = window.jQuery;
      if (!Autocomplete || !jQuery || !jQuery.fn.autocomplete) {
        return;
      }
      new Autocomplete(input, 'tag');
      jQuery(input).autocomplete('option', {
        appendTo: menuLayer,
        position: {my: 'left bottom', at: 'left top', collision: 'flipfit'},
      });
    } catch (error) {
      console.warn('[MTF] no autocomplete for the input:', error);
    }
  }

  /**
   * Takes the autocomplete off the inputs in a part of a card that is
   * going away, and with it the menu it keeps in the menu layer.
   *
   * @param {!HTMLElement} part
   */
  function detachAutocomplete(part) {
    const jQuery = window.jQuery;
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
   * @param {string} url
   * @param {!Object=} options fetch's.
   * @return {!Promise<{status: number, data: *}>} The answer's status
   *     (0 when there was none) and its JSON (null when it is none).
   */
  async function requestJson(url, options = {}) {
    try {
      const response = await fetch(url, {
        ...options,
        headers: {'Accept': 'application/json', ...options.headers},
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const data = await response.json().catch(() => null);
      return {status: response.status, data};
    } catch (error) {
      return {status: 0, data: null};
    }
  }

  /**
   * @param {string} tag
   * @return {!Promise<!Array<string>>} Tags that could have been meant;
   *     none when the request fails or the name is too short for a
   *     trigram search.
   */
  async function fetchSuggestions(tag) {
    if (tag.length < 3) {
      return [];
    }
    const {status, data} = await requestJson(suggestionsPath(tag));
    return status === 200 ? pickSuggestions(data, tag) : [];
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
      body: new URLSearchParams({
        'post[old_tag_string]': '',
        'post[tag_string]': edit,
      }),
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
   * @param {!Suspect} suspect
   * @param {number} postId The post the tag was added to.
   * @return {!HTMLElement} The card that asks whether the tag is a typo,
   *     takes the correct tag, remembers the pair and offers to fix the
   *     post. It stays until it is answered or closed.
   */
  function makeTypoCard(suspect, postId) {
    const {tag, postCount} = suspect;
    const body = makeElement('div', {'class': 'mtf-card-body'});
    const note = makeElement('div', {'class': 'mtf-note', 'role': 'status'});
    const actions = makeElement('div', {'class': 'mtf-card-actions'});
    const close = makeElement(
        'button',
        {'type': 'button', 'class': 'mtf-close', 'aria-label': 'Close'},
        ['×']);
    const card = makeElement(
        'div',
        {'class': 'mtf-card', 'role': 'group', 'aria-label': `Typo? ${tag}`},
        [
          makeElement('div', {'class': 'mtf-card-head'}, [
            makeElement('span', {'class': 'mtf-card-title'}, [
              makeElement('a', {
                'class': 'mtf-tag',
                'href': `/posts?tags=${encodeURIComponent(tag)}`,
                'text': tag,
              }),
              makeElement('span', {
                'class': 'mtf-muted',
                'text': ` · ${countText(postCount)}`,
              }),
            ]),
            close,
          ]),
          body,
          note,
          actions,
        ]);
    close.addEventListener('click', () => closeCard(card));

    /** @type {!Array<string>} The similar tags, once Danbooru answered. */
    let similar = [];
    /** @type {string} The step the card shows. */
    let step = '';

    /**
     * @param {string} text
     * @param {boolean=} isError
     */
    const say = (text, isError = true) => {
      note.textContent = text;
      note.classList.toggle('mtf-note-plain', !isError);
    };

    /**
     * Shows a step. The focus follows when it was in the card, so a
     * card that only appears takes it from nowhere.
     *
     * @param {string} name
     * @param {!Array<!Node|string>} content
     * @param {!Array<!HTMLElement>} buttons
     * @param {?HTMLElement=} focus What to focus; the first button
     *     otherwise.
     */
    const show = (name, content, buttons, focus = null) => {
      const hadFocus = card.contains(document.activeElement);
      step = name;
      say('');
      detachAutocomplete(body);
      body.replaceChildren(...content);
      actions.replaceChildren(...buttons);
      if (hadFocus) {
        (focus ?? buttons[0] ?? close).focus();
      }
    };

    /** @type {boolean} Whether the card waits for Danbooru. */
    let busy = false;

    /**
     * While the card waits, its controls do nothing. They are not
     * disabled: that would drop the focus.
     *
     * @param {boolean} value
     */
    const setBusy = value => {
      busy = value;
      card.classList.toggle('mtf-busy', value);
      card.setAttribute('aria-busy', String(value));
    };

    /**
     * @param {string} text
     * @param {function()} onClick
     * @param {boolean=} primary
     * @return {!HTMLButtonElement} A button of this card.
     */
    const button = (text, onClick, primary = false) =>
      makeButton(text, () => {
        if (!busy) {
          onClick();
        }
      }, primary);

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
        } else if (anyway) {
          savePair(name);
        } else {
          setBusy(true);
          say('Checking…', false);
          const {status, data} = await requestJson(tagCheckPath(name));
          setBusy(false);
          if (step !== 'input' || !card.isConnected) {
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
      attachAutocomplete(input);
      // After the autocomplete's own listener: Enter on a menu item
      // picks the item there, and is cancelled by the time it gets here.
      input.addEventListener('keydown', event => {
        if (busy || event.defaultPrevented || event.isComposing) {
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
        if (!busy && actions.firstChild !== normal[0]) {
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
        say({
          'same': 'That is the same tag.',
          'cycle': `${correct} is itself saved as a typo of ${tag}.`,
          'full': 'The typo list is full.',
        }[result] ?? 'Could not save this.');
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
      const fix = async () => {
        setBusy(true);
        say('Fixing…', false);
        const {problem, tagString} = await fixPost(postId, tag, correct);
        if (problem !== '') {
          setBusy(false);
          say(problem);
          const retry = button('Retry', fix, true);
          actions.replaceChildren(
              retry, button('Not now', () => closeCard(card)));
          if (card.contains(document.activeElement)) {
            retry.focus();
          }
        } else if (showFixed(postId, tag, correct, tagString)) {
          setBusy(false);
          show('fixed', ['Fixed. Reload to refresh the tag list.'], [
            button('Reload', () => location.reload(), true),
            button('Close', () => closeCard(card)),
          ]);
        } else {
          say('Fixed. Reloading…', false);
        }
      };
      show('confirm', content, [
        button('Fix now', fix, true),
        button('Not now', () => closeCard(card)),
      ]);
    };

    showAsk();
    fetchSuggestions(tag).then(names => {
      similar = names;
      if (step === 'ask' && names.length > 0) {
        showAsk();
      }
    });
    return card;
  }

  // --- INIT ---

  /** Starts the script on a Danbooru page. */
  function init() {
    injectStyles();
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('click', onClick, true);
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
      LOW_COUNT_MAX,
      MAX_ENTRIES,
      PENDING_KEY,
      STORAGE_KEY,
      UPLOAD_WINDOW_MS,
      addTypo,
      addedTags,
      checkedTag,
      addWatch,
      emptyDict,
      explicitNames,
      findSuspects,
      fixProblem,
      fixTagString,
      ignoreTag,
      isTagName,
      loadDict,
      makePending,
      normalizeTagName,
      noteUses,
      pickSuggestions,
      postIdOfPath,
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
      typoPairProblem,
      unignoreTag,
      updateDict,
    };
    return;
  }

  init();
})();
