// ==UserScript==
// @name         Danbooru Mistyped Tag Fixer
// @namespace    https://github.com/AkaringoP
// @version      0.2.0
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

  /** @const {string} All CSS of the script. The cards come in Phase 3. */
  const GLOBAL_CSS = `
.mtf-toasts {
  --mtf-gap: 0.5rem;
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
   * @return {!Array<!Term>}
   */
  function scanTerms(input) {
    const text = String(input ?? '');
    const mask = groupSyntaxMask(text);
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
      const word = text.slice(start, i).replace(/\\([[\]])/g, '$1');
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

  // --- INIT ---

  /** Starts the script on a Danbooru page. */
  function init() {
    injectStyles();
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('click', onClick, true);
  }

  // --- ENTRY POINTS ---

  // Under Node (test/pure.test.mjs) there is no page: hand out the pure
  // functions and stop.
  if (typeof document === 'undefined') {
    module.exports = {
      LOW_COUNT_MAX,
      MAX_ENTRIES,
      PENDING_KEY,
      STORAGE_KEY,
      addTypo,
      addWatch,
      emptyDict,
      explicitNames,
      ignoreTag,
      isTagName,
      loadDict,
      makePending,
      normalizeTagName,
      noteUses,
      postIdOfPath,
      removeTypo,
      removeWatch,
      replaceTypos,
      resolveTypo,
      sanitizeDict,
      saveDict,
      scanTerms,
      splitTags,
      typoPairProblem,
      unignoreTag,
      updateDict,
    };
    return;
  }

  init();
})();
