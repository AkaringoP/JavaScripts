// ==UserScript==
// @name         Danbooru Mistyped Tag Fixer
// @namespace    https://github.com/AkaringoP
// @version      1.1.1
// @description  Catches a tag made by a typo right after you save, fixes it in one click, and remembers the fix so the same typo is corrected silently on later submits.
// @author       AkaringoP
// @license      MIT
// @match        *://danbooru.donmai.us/posts*
// @match        *://danbooru.donmai.us/uploads/*
// @match        *://danbooru.donmai.us/upload_media_assets/*
// @match        *://danbooru.donmai.us/typo_list*
// @match        *://danbooru.donmai.us/static/site_map*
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
// @run-at       document-start
// @sandbox      JavaScript
// ==/UserScript==

(() => {
  'use strict';

  // --- CONSTANTS ---

  /**
   * @const {string} The header's `@name` and `@version`, for the foot of
   * the Typo list page. Changed with the header (a test compares them).
   */
  const SCRIPT_NAME = 'Danbooru Mistyped Tag Fixer';

  /** @const {string} */
  const SCRIPT_VERSION = '1.1.1';

  /**
   * @const {number} A general tag added in this edit is asked about when
   * its post count after the save is at most this (a new tag has 1).
   */
  const LOW_COUNT_MAX = 3;

  /** @const {number} Most entries kept in each part of the dictionary. */
  const MAX_ENTRIES = 2000;

  /**
   * @const {number} Most removals remembered in each part of the
   * dictionary; the oldest go first.
   */
  const MAX_REMOVED = 5000;

  /**
   * @const {number} How long a removal is remembered: long enough for
   * every browser that syncs to hear of it, so that none brings the
   * entry back.
   */
  const REMOVED_KEEP_MS = 365 * 24 * 60 * 60 * 1000;

  /**
   * @const {number} How far ahead of this browser's clock a time from
   * another browser may be before it is taken as wrong.
   */
  const CLOCK_SLACK_MS = 24 * 60 * 60 * 1000;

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
  /**
   * @const {number} How old, by Danbooru's clock, a post an upload's note
   * is read on may be: an upload made it just now. Wider than the note's
   * window, as the browser's clock and Danbooru's may differ, and the
   * page gives the time to the minute.
   */
  const UPLOAD_POST_AGE_MS = 10 * 60 * 1000;

  /**
   * @const {string} sessionStorage key of the questions that were not
   * answered yet, by their posts: a post's page opened again in this
   * tab asks them again.
   */
  const HELD_KEY = 'mtf:held';

  /**
   * @const {number} How long after its page was left a question that
   * was not answered is asked again when the post's page opens.
   */
  const HOLD_MS = 5 * 60 * 1000;

  /** @const {number} How many posts have questions held, at most. */
  const MAX_HELD_POSTS = 20;

  /** @const {number} How many questions are held about a post. */
  const MAX_HELD_QUESTIONS = 50;

  /** @const {string} localStorage key of this browser's settings. */
  const SETTINGS_KEY = 'mtf:settings';

  /**
   * @const {!Array<number>} How many questions the box may show at once
   * (0: all of them); the rest wait their turn.
   */
  const QUESTION_LIMITS = [1, 2, 3, 5, 0];

  /**
   * @const {!Array<number>} How many of the autocomplete menu's first
   * items may count as picked by their place: a tap of one of them is
   * noted, an item further down was read before it was tapped.
   */
  const PICK_POSITIONS = [1, 2, 3, 5];

  /** @const {!Settings} The settings of a browser that changed none. */
  const DEFAULT_SETTINGS =
      Object.freeze({questionsShown: 3, pickPositions: 3});

  /**
   * @const {string} sessionStorage key: the box of questions was folded
   * in this tab, so it opens folded.
   */
  const FOLDED_KEY = 'mtf:folded';

  /**
   * @const {string} localStorage key: the typo list's sections opened in
   * this browser (they start folded).
   */
  const OPEN_SECTIONS_KEY = 'mtf:open-sections';

  /**
   * @const {string} The typo list's page. Danbooru has no such route, so
   * it answers with its 404 page, which the script draws over.
   */
  const LIST_PATH = '/typo_list';

  /** @const {string} The typo list's tab title. */
  const LIST_TITLE = 'Typo list | Danbooru';

  /** @const {string} The id of the style that hides the 404 at first. */
  const LIST_CLOAK_ID = 'mtf-list-cloak';

  /** @const {string} Hides the 404 page's content until the list shows. */
  const LIST_CLOAK_CSS =
      '#a-not-found:not(.mtf-ready) > * { display: none !important; }';

  /** @const {string} */
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /** @const {string} Danbooru's notice at the top of the page. */
  const NOTICE_BOX_SELECTOR = '#notice';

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

  /**
   * @const {number} Most autocomplete picks a submit's note carries:
   * every tag that Tab or a tap of one of the menu's first items
   * completed is one.
   */
  const MAX_PICKS = 100;

  /**
   * @const {number} Most blind picks among them (Pick): those that may
   * be asked about, as many as 1.0.0 kept. A pick that is not blind
   * never pushes one out.
   */
  const MAX_BLIND_PICKS = 20;

  /** @const {string} The typing habits (the manager's storage). */
  const HABITS_KEY = 'mtf:habits';

  /** @const {number} A day, the unit of a habit's last use. */
  const DAY_MS = 24 * 60 * 60 * 1000;

  /**
   * @const {number} Most typing habits kept. When there are more, the
   * entries used fewer than HABIT_EVICT_MIN times go first.
   */
  const MAX_HABITS = 10000;

  /**
   * @const {number} Uses from which a habit is kept ahead of the others
   * when the record is full.
   */
  const HABIT_EVICT_MIN = 10;

  /** @const {number} A habit unused this long is forgotten. */
  const HABIT_KEEP_MS = 90 * DAY_MS;

  /** @const {number} Shortest typed text a habit is kept for. */
  const HABIT_TYPED_MIN = 3;

  /**
   * @const {number} Uses from which a habit is trusted (its pick asks
   * nothing) and offered as the tag a slip was meant for.
   */
  const HABIT_MIN = 3;

  /**
   * @const {number} A habit is offered for a slip when it has this many
   * times the uses of the pick's own habit, plus one.
   */
  const HABIT_RATIO = 3;

  /**
   * @const {number} Shortest typed text a slip is looked for in: four
   * letters one key off still reach the start of too many habits (a
   * small tag picked on purpose was asked about 3 to 6 times in 10 with
   * 300 to 1,000 habits; five letters, 4 to 11 in 100).
   */
  const SLIP_TYPED_MIN = 5;

  /**
   * @const {number} A slip is looked for only when the picked tag has
   * at most this many posts: a slip of the finger puts in a tag the
   * user had no use for, mostly a small one.
   */
  const SLIP_SMALL_MAX = 1000;

  // The slip lookup on a post's page (TASK.md 5.4).

  /**
   * @const {number} Shortest typed text the lookup searches for: three
   * letters one key off reach only large tags (`bat`: hat, bare_shoulders
   * first; on the site 2026-12-10). Four, not five: in the test builds'
   * trial, 140 of the first 186 picks were typed shorter than five
   * letters; and in a simulation on the site (30 posts, 2026-12-15) a
   * card came for 48 of 60 slips at four letters, 41 at five, against
   * 4 and 2 questions about 45 tags picked on purpose.
   */
  const LOOKUP_TYPED_MIN = 4;

  /** @const {number} The first letters of the text the search varies. */
  const LOOKUP_REGEX_CHARS = 12;

  /**
   * @const {number} The candidates, most posts first, counted with the
   * post's context.
   */
  const SLIP_VERIFY = 3;

  /**
   * @const {number} A candidate is asked about when, with the context,
   * (its posts + 1) / (the picked tag's + 1) is this or more.
   */
  const SLIP_CONTEXT_RATIO = 10;

  /**
   * @const {number} With every count under this, a context says nothing
   * and the next is tried.
   */
  const SLIP_CONTEXT_MIN = 5;

  /**
   * @const {number} With no context to tell: a candidate on this many
   * times the picked tag's posts is asked about.
   */
  const SLIP_WIDE_RATIO = 100;

  /**
   * @const {number} The most /counts/posts.json requests a save sends
   * (the endpoint allows 60 a minute, 15 at once:
   * app/policies/post_query_policy.rb).
   */
  const SLIP_COUNT_BUDGET = 10;

  /** @const {number} The most name_regex searches a save sends. */
  const SLIP_SEARCH_MAX = 5;

  /**
   * @const {number} How long the cards of a save wait for its lookups.
   * What is not looked up by then asks nothing.
   */
  const SLIP_WAIT_MS = 4000;

  /**
   * @const {string} The pairs of context and picked tag the lookup
   * counted in the last 5 minutes, in the manager's storage.
   */
  const SLIP_COUNTS_KEY = 'mtf:slip-counts';

  /**
   * @const {string} The log of the 1.1.0 test builds, deleted from the
   * manager's storage after a save with a pick (dropTrialLog).
   */
  const TRIAL_LOG_KEY = 'mtf:slip-log';

  /**
   * @const {!Array<!Array<number|string>>} A computer's keyboard: each
   * row's first key's place (key widths from its left edge), its keys,
   * and the same keys with Shift.
   */
  const KEY_ROWS = [
    [0, '`1234567890-=', '~!@#$%^&*()_+'],
    [1.5, 'qwertyuiop[]\\', 'QWERTYUIOP{}|'],
    [1.75, 'asdfghjkl;\'', 'ASDFGHJKL:"'],
    [2.25, 'zxcvbnm,./', 'ZXCVBNM<>?'],
  ];

  /**
   * @const {!Array<!Array<number|string>>} A phone's letters: the second
   * row half a key in, the third one and a half (Shift on its left).
   */
  const PHONE_KEY_ROWS = [
    [0, 'qwertyuiop'],
    [0.5, 'asdfghjkl'],
    [1.5, 'zxcvbnm'],
  ];

  /**
   * @const {number} The habits of a save are written this long after
   * its cards are drawn.
   */
  const HABIT_WRITE_DELAY_MS = 100;

  /** @const {number} A habit's count stops here. */
  const HABIT_COUNT_MAX = 1000000;

  /** @const {number} Most other tags of the menu a pick keeps. */
  const MAX_PICK_OTHERS = 10;

  /** @const {number} The most tags one lookup of categories asks for. */
  const MAX_CATEGORY_NAMES = 100;

  /** @const {number} */
  const REQUEST_TIMEOUT_MS = 8000;

  /** @const {number} The most of Danbooru's reason a refused fix shows. */
  const REASON_MAX = 160;

  /**
   * @const {string} The OAuth app "Mistyped Tag Fixer Sync": its public
   *     client id, for GitHub's device flow. There is no client secret.
   */
  const GITHUB_CLIENT_ID = 'Ov23libXEmxRQb2KWlj5';

  /** @const {string} GitHub's REST API. */
  const GITHUB_API = 'https://api.github.com';

  /** @const {string} The REST API version asked for. */
  const GITHUB_API_VERSION = '2022-11-28';

  /** @const {string} Where the device flow asks for a code. */
  const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code';

  /** @const {string} Where the device flow asks for the token. */
  const GITHUB_ACCESS_TOKEN_URL =
      'https://github.com/login/oauth/access_token';

  /** @const {string} Where the person enters the code. */
  const GITHUB_DEVICE_PAGE = 'https://github.com/login/device';

  /** @const {number} Requests to GitHub give up after this long. */
  const GITHUB_TIMEOUT_MS = 30 * 1000;

  /** @const {number} The device flow is waited on this long at most. */
  const DEVICE_FLOW_MAX_MS = 15 * 60 * 1000;

  /**
   * @const {!RegExp} GitHub's token formats (ghp_, gho_, ghu_, ghs_, ghr_,
   *     github_pat_), masked wherever GitHub's own words are shown.
   */
  const TOKEN_PATTERN = /\b(?:gh[oprsu]_|github_pat_)\w+/g;

  /**
   * @const {!RegExp} A pasted token: the prefix, then letters, digits and
   *     underscores. Anything else is never sent to GitHub: a password
   *     manager may fill the token field with the Danbooru password.
   */
  const TOKEN_SHAPE = /^(?:gh[oprsu]_|github_pat_)\w{4,244}$/;

  /**
   * @const {string} GitHub's page for a new fine-grained token, with the
   *     Gists permission filled in.
   */
  const GITHUB_TOKEN_PAGE =
      'https://github.com/settings/personal-access-tokens/new' +
      '?name=Mistyped+Tag+Fixer+sync' +
      '&description=Sync+for+the+Mistyped+Tag+Fixer+userscript&gists=write';

  /** @const {string} GitHub's page for a new classic token with `gist`. */
  const GITHUB_CLASSIC_TOKEN_PAGE =
      'https://github.com/settings/tokens/new?scopes=gist' +
      '&description=Mistyped+Tag+Fixer+sync';

  /** @const {string} GitHub's host for a Gist's files as they are. */
  const GIST_RAW_ORIGIN = 'https://gist.githubusercontent.com';

  /** @const {number} Pages of 100 Gists read to find the synced one. */
  const GIST_LIST_PAGES = 10;

  /** @const {string} The synced list's file, in its Gist. */
  const SYNC_FILE_NAME = 'mtf-sync.json';

  /** @const {string} The synced list's Gist, in the user's Gist list. */
  const SYNC_GIST_DESCRIPTION =
      'Danbooru Mistyped Tag Fixer: synced typo list (keep private)';

  /** @const {string} What the synced file says it is. */
  const SYNC_FORMAT = 'mtf-sync';

  /**
   * @const {number} The synced file's format version. A browser that
   *     finds a newer one stops and asks for an update.
   */
  const SYNC_VERSION = 1;

  /**
   * @const {number} A synced file longer than this (in characters) is not
   *     one: the fullest list is well under it.
   */
  const MAX_SYNC_CHARS = 16 * 1024 * 1024;

  /**
   * @const {string} The connection to GitHub (token, account, the Gist's
   *     id), in the manager's storage only.
   */
  const SYNC_CONNECTION_KEY = 'mtf:sync';

  /** @const {string} This browser's sync times and errors (localStorage). */
  const SYNC_STATE_KEY = 'mtf:sync-state';

  /** @const {string} Which tab is syncing (localStorage). */
  const SYNC_LEASE_KEY = 'mtf:sync-lease';

  /** @const {number} A tab's hold on sync ends after this at most. */
  const SYNC_LEASE_MS = 5 * 60 * 1000;

  /** @const {number} Sync runs by itself this often. */
  const SYNC_INTERVAL_MS = 5 * 60 * 1000;

  /** @const {number} Sync follows a change here after this pause. */
  const SYNC_DEBOUNCE_MS = 5 * 1000;

  /**
   * @const {number} The first wait after a failed sync, twice as long
   *     after each further failure in a row, SYNC_RETRY_MAX_MS at most.
   */
  const SYNC_RETRY_MS = 60 * 1000;

  /** @const {number} */
  const SYNC_RETRY_MAX_MS = 60 * 60 * 1000;

  /**
   * @const {!Array<string>} Errors only the user can set right: sync waits
   *     for Sync now or connecting again.
   */
  const SYNC_USER_ERRORS = ['auth', 'permission', 'version', 'format'];

  /** @const {string} The README's part on sync: how it works, in full. */
  const SYNC_HELP = 'https://github.com/AkaringoP/JavaScripts/blob/main/' +
      'MistypedTagFixer/README.md#sync-through-github';

  /** @const {number} A message on the typo list's page lasts this long. */
  const PAGE_TOAST_MS = 3000;

  /**
   * @const {number} How long a card that fixed a post says so before it
   * leaves by itself.
   */
  const FIXED_HOLD_MS = 1000;

  /** @const {number} How long a fixed card takes to slide away. */
  const SLIDE_AWAY_MS = 220;

  /** @const {number} Then how long the space it leaves takes to close. */
  const SPACE_CLOSE_MS = 160;

  /**
   * @const {number} On a post list, the edits that come within this
   * long of the first are asked about together, so that a tag put on
   * many posts makes one card. Those that come later join it.
   */
  const LIST_BATCH_MS = 1500;

  /**
   * @const {number} The least room, in pixels, an autocomplete menu
   * opens into on its own side of the input; with less, it opens on the
   * side with more.
   */
  const MENU_MIN_PX = 160;

  /** @const {number} The room left between a menu and the window's edge. */
  const MENU_GAP_PX = 8;

  /** @const {number} Danbooru's category number of general tags. */
  const GENERAL_CATEGORY = 0;

  /** @const {number} Danbooru's category number of copyright tags. */
  const COPYRIGHT_CATEGORY = 3;

  /** @const {number} Danbooru's category number of character tags. */
  const CHARACTER_CATEGORY = 4;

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

  /** @const {string} A post list's mode menu, with the tag script field. */
  const MODE_BOX_SELECTOR = '#mode-box';

  /**
   * @const {string} The tag script field. Danbooru keeps what it holds in
   * localStorage when it loses the focus, and sends the stored script
   * when a preview is clicked in tag script mode (post_mode_menu.js).
   */
  const TAG_SCRIPT_SELECTOR = 'input#tag-script-field';

  /** @const {!RegExp} The localStorage keys of the tag scripts. */
  const TAG_SCRIPT_KEY = /^tag-script-\d+$/;

  /** @const {string} The localStorage key of the tag script in use. */
  const TAG_SCRIPT_ID_KEY = 'current_tag_script_id';

  /**
   * @const {string} A post's preview on a list (post_preview_component):
   * quick edit and the tag script give it the post's new tags in place
   * (posts/update.js.erb).
   */
  const PREVIEW_SELECTOR = 'article.post-preview[data-id]';

  // posts/show.html.erb, posts_helper.rb (image_container_data_attributes),
  // categorized_tag_list_entry_component.html.erb and
  // notice_component.html.erb.

  /** @const {string} The post on a post's page: its id, tags, uploader. */
  const POST_SELECTOR = '.image-container[data-id]';

  /** @const {string} A tag in the post's tag list: its name and category. */
  const TAG_ENTRY_SELECTOR = '#tag-list li[data-tag-name]';

  /** @const {string} A tag list entry's post count; the number is its title. */
  const POST_COUNT_SELECTOR = '.post-count';

  /**
   * @const {string} When the post was made, to the minute
   * (posts/show.html.erb, time_tag in application_helper.rb; 3315bd4).
   */
  const CREATED_SELECTOR = '#post-info-date time[datetime]';

  /** @const {string} The words of Danbooru's notice at the top of the page. */
  const NOTICE_SELECTOR = '#notice .prose';

  /**
   * @const {string} The tag counter over the tag box of the edit and
   *     upload forms (tag_editor_component.html.erb at danbooru
   *     70794d9; `[data-tag-counter]` until 5ae5759, 2026-12-11). Alpine
   *     rewrites its text (`x-text`), so a link goes beside it, not in
   *     it. The quick edit form of a post list has a counter too, and
   *     gets no link, as before.
   */
  const TAG_COUNTER_SELECTOR =
      'form:not(#quick-edit-form) .tag-editor .tag-count';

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
  /* Below Danbooru's notice while it shows (followTop). */
  top: calc(0.5rem + var(--mtf-top, 0px));
  right: 1rem;
  /* Under Danbooru's dialogs (999) and its notice (9999). */
  z-index: 900;
  box-sizing: border-box;
  width: 22rem;
  max-width: calc(100vw - 2rem);
  border: 1px solid var(--default-border-color);
  border-radius: 0.5rem;
  background: var(--card-background-color);
  color: var(--text-color);
  box-shadow: var(--shadow-lg);
}

.mtf-toasts.mtf-folded {
  width: auto;
}

.mtf-toasts [hidden] {
  display: none !important;
}

.mtf-toasts-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.75rem;
  border-bottom: 1px solid var(--default-border-color);
}

.mtf-toasts.mtf-folded .mtf-toasts-head {
  border-bottom: 0;
  padding: 0;
}

.mtf-toasts-title {
  flex: 1;
  min-width: 0;
  font-weight: bold;
}

/* The link by the tag counter: both at the right end of their row
   (Danbooru's justify-between), the space after the dot kept. */
.mtf-list-link {
  margin-left: auto;
  white-space: pre;
}

.mtf-toasts-head .mtf-open {
  flex: none;
  font-size: 0.85em;
}

.mtf-toasts button.mtf-pill,
.mtf-toasts button.mtf-pill:hover,
.mtf-toasts button.mtf-pill:active {
  border: 0;
  border-radius: 0.5rem;
  padding: 0.375rem 0.75rem;
  background: none;
  box-shadow: none;
  color: var(--text-color);
  font-size: inherit;
  font-weight: bold;
}

.mtf-toasts button.mtf-pill:hover {
  color: var(--link-color);
}

.mtf-toasts-list {
  /* Leaves most of the page in sight; the rest scrolls. */
  max-height: 40vh;
  overflow-y: auto;
  /* A card sliding away shows no scroll bar across. */
  overflow-x: hidden;
  overscroll-behavior: contain;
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

/* A menu taller than the room by its input scrolls (fitMenu). */
.mtf-menu-layer > ul.ui-autocomplete,
.mtf-page ul.ui-autocomplete {
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.mtf-card {
  padding: 0.5rem 0.75rem;
}

.mtf-card + .mtf-card {
  border-top: 1px solid var(--default-border-color);
}

.mtf-card.mtf-leaving {
  overflow: hidden;
  pointer-events: none;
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

/*
 * A tag's name in the box takes its category's colour, as Danbooru's tag
 * lists do (040_colors.scss and tags.scss at 3315bd4); general until the
 * category is known.
 */
.mtf-toasts [data-mtf-tag] {
  --mtf-tag-color: var(--general-tag-color, var(--link-color));
  --mtf-tag-hover-color: var(--general-tag-hover-color, var(--link-color));
}

.mtf-toasts [data-mtf-tag][data-category="1"] {
  --mtf-tag-color: var(--artist-tag-color);
  --mtf-tag-hover-color: var(--artist-tag-hover-color);
}

.mtf-toasts [data-mtf-tag][data-category="3"] {
  --mtf-tag-color: var(--copyright-tag-color);
  --mtf-tag-hover-color: var(--copyright-tag-hover-color);
}

.mtf-toasts [data-mtf-tag][data-category="4"] {
  --mtf-tag-color: var(--character-tag-color);
  --mtf-tag-hover-color: var(--character-tag-hover-color);
}

.mtf-toasts [data-mtf-tag][data-category="5"] {
  --mtf-tag-color: var(--meta-tag-color);
  --mtf-tag-hover-color: var(--meta-tag-hover-color);
}

.mtf-toasts :is(a.mtf-tag, a.mtf-tag:link, a.mtf-tag:visited, .mtf-name) {
  color: var(--mtf-tag-color);
}

.mtf-toasts a.mtf-tag:hover {
  color: var(--mtf-tag-hover-color);
}

.mtf-muted {
  /* Danbooru's muted grey alone reads 3:1 on the light theme's white. */
  color: color-mix(in srgb, var(--muted-text-color) 70%, var(--text-color));
}

.mtf-card button.mtf-close,
.mtf-card button.mtf-close:hover,
.mtf-card button.mtf-close:active,
.mtf-toasts-head button.mtf-head-button,
.mtf-toasts-head button.mtf-head-button:hover,
.mtf-toasts-head button.mtf-head-button:active {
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

.mtf-card button.mtf-close:hover,
.mtf-toasts-head button.mtf-head-button:hover {
  color: var(--text-color);
}

.mtf-toasts-head button.mtf-head-button {
  margin: 0;
}

.mtf-card-body {
  margin: 0.25rem 0 0.5rem;
}

.mtf-card button.mtf-chip,
.mtf-card button.mtf-chip:hover,
.mtf-card button.mtf-chip:active {
  margin: 0.125rem 0.25rem 0.125rem 0;
  border: 1px solid var(--mtf-tag-color);
  border-radius: 0.25rem;
  padding: 0.125rem 0.375rem;
  background: none;
  box-shadow: none;
  color: var(--mtf-tag-color);
  font-size: inherit;
  text-align: left;
  overflow-wrap: anywhere;
}

.mtf-card button.mtf-chip:hover {
  background: color-mix(in srgb, var(--mtf-tag-color) 12%, transparent);
}

.mtf-arrow {
  margin-right: 0.375rem;
  color: color-mix(in srgb, var(--muted-text-color) 70%, var(--text-color));
}

.mtf-card input.mtf-input {
  box-sizing: border-box;
  width: 100%;
}

/* Safari on iOS zooms in on a focused input whose text is under 16px:
   ours are never smaller, wherever they are. */
.mtf-card input.mtf-input,
.mtf-page .mtf-add input,
.mtf-page input.mtf-filter {
  font-size: max(16px, 1em);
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

.mtf-page {
  max-width: 48rem;
}

.mtf-page .mtf-page-title {
  margin: 0 0 0.75rem;
}

.mtf-page .mtf-page-foot {
  margin-top: 1.5rem;
  font-size: var(--text-sm);
}

/* A filter in Danbooru's square box, with a magnifier in it. */
.mtf-search {
  position: relative;
  max-width: 24rem;
  margin-bottom: 1rem;
}

.mtf-icon {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.mtf-icon-filled {
  fill: currentColor;
  stroke: none;
}

.mtf-search .mtf-icon-search {
  position: absolute;
  top: 50%;
  left: 8px;
  width: 16px;
  height: 16px;
  translate: 0 -50%;
  color: color-mix(in srgb, var(--muted-text-color) 70%, var(--text-color));
  pointer-events: none;
}

.mtf-page input.mtf-filter {
  box-sizing: border-box;
  width: 100%;
  min-height: 32px;
  margin: 0;
  padding-right: 32px;
  padding-left: 30px;
}

/* Ours clears the filter in every browser: not two of them. */
.mtf-page input.mtf-filter::-webkit-search-cancel-button {
  appearance: none;
}

.mtf-page button.mtf-clear-filter,
.mtf-page button.mtf-clear-filter:hover,
.mtf-page button.mtf-clear-filter:active {
  position: absolute;
  top: 50%;
  right: 2px;
  min-width: 28px;
  min-height: 28px;
  margin: 0;
  border: 0;
  padding: 0;
  translate: 0 -50%;
  background: none;
  box-shadow: none;
  color: color-mix(in srgb, var(--muted-text-color) 70%, var(--text-color));
  font-size: 1.25rem;
  line-height: 1;
}

.mtf-page button.mtf-clear-filter:hover {
  color: var(--text-color);
}

/* A step under Danbooru's 14px; what a list does in its fine print. */
.mtf-page .mtf-section {
  font-size: 0.8125rem;
}

.mtf-page .mtf-section-title {
  margin: 0 0 0.25rem;
  font-size: var(--text-lg);
}

/* Remove: Danbooru's trash can in grey, red under the pointer. */
.mtf-page button.mtf-remove,
.mtf-page button.mtf-remove:hover,
.mtf-page button.mtf-remove:active {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  min-width: 0;
  min-height: 0;
  border: none;
  border-radius: 50%;
  padding: 0;
  background: transparent;
  box-shadow: none;
  color: color-mix(in srgb, var(--muted-text-color) 70%, var(--text-color));
}

.mtf-page button.mtf-remove:hover,
.mtf-page button.mtf-remove:focus-visible {
  background: color-mix(in srgb, var(--error-color) 12%, transparent);
  color: var(--error-color);
}

.mtf-page button.mtf-remove:active {
  background: color-mix(in srgb, var(--error-color) 22%, transparent);
  color: var(--error-color);
}

.mtf-page button.mtf-remove .mtf-icon {
  width: 0.875rem;
  height: 0.875rem;
}

/* The bar the list folds under, where the list starts: a chevron and
   the count, the whole width. */
.mtf-page button.mtf-fold-section,
.mtf-page button.mtf-fold-section:hover,
.mtf-page button.mtf-fold-section:active {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  box-sizing: border-box;
  width: 100%;
  margin: 0;
  border: 0;
  border-block: 1px solid var(--default-border-color);
  border-radius: 0;
  padding: 0.375rem 0.25rem;
  background: none;
  box-shadow: none;
  color: color-mix(in srgb, var(--muted-text-color) 70%, var(--text-color));
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.mtf-page button.mtf-fold-section:not(:disabled):hover {
  background: var(--table-row-hover-background);
  color: var(--text-color);
}

/* Open, the bar's line is the first row's. */
.mtf-page .mtf-list li:first-child {
  border-top: 0;
}

.mtf-page button.mtf-fold-section::before {
  content: '';
  flex: none;
  width: 0.4em;
  height: 0.4em;
  margin: 0 0.4em 0 0.1em;
  border-right: 2px solid currentColor;
  border-bottom: 2px solid currentColor;
  rotate: -45deg;
  transition: rotate 140ms, translate 140ms;
}

.mtf-page button.mtf-fold-section[aria-expanded="true"]::before {
  rotate: 45deg;
  translate: 0 -0.15em;
}

.mtf-page button.mtf-fold-section:disabled {
  cursor: default;
}

.mtf-page button.mtf-fold-section:disabled::before {
  visibility: hidden;
}

.mtf-page button.mtf-fold-section[aria-expanded="true"]:disabled::before {
  visibility: visible;
}

.mtf-page .mtf-section-title + .mtf-muted {
  margin-bottom: 0.375rem;
  font-size: var(--text-sm);
}

/* As tall as the text round it. */
.mtf-page select.mtf-select {
  height: auto;
  font: inherit;
}

.mtf-setting {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin: 0.5rem 0 0.25rem;
}

/* (i): the setting's note, in a tip under its row. */
.mtf-setting.mtf-helped {
  position: relative;
}

/* As tall as the row, so the pointer reaches the tip under it. */
.mtf-help-wrap {
  display: inline-flex;
  align-self: stretch;
  align-items: center;
}

.mtf-page button.mtf-help,
.mtf-page button.mtf-help:hover,
.mtf-page button.mtf-help:active {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  min-width: 0;
  min-height: 0;
  border: none;
  border-radius: 50%;
  padding: 0;
  background: transparent;
  box-shadow: none;
  color: color-mix(in srgb, var(--muted-text-color) 70%, var(--text-color));
}

.mtf-page button.mtf-help:hover,
.mtf-page button.mtf-help:focus-visible,
.mtf-page button.mtf-help[aria-expanded="true"] {
  color: var(--link-color);
}

.mtf-page button.mtf-help .mtf-icon {
  width: 1.125rem;
  height: 1.125rem;
}

.mtf-help-tip {
  display: none;
  position: absolute;
  top: 100%;
  left: 0;
  z-index: 10;
  box-sizing: border-box;
  width: max-content;
  max-width: min(28rem, 100%);
  border: 1px solid var(--default-border-color);
  border-radius: 0.375rem;
  padding: 0.5rem 0.75rem;
  background: var(--card-background-color);
  color: var(--text-color);
  box-shadow: var(--shadow-lg);
  font-size: var(--text-sm);
  font-weight: normal;
}

.mtf-help-wrap > .mtf-help[aria-expanded="true"] + .mtf-help-tip,
.mtf-help-wrap:not(.mtf-help-hidden)
    > .mtf-help:focus-visible + .mtf-help-tip {
  display: block;
}

/* Under a mouse only: a finger's tap would leave it shown. */
@media (hover: hover) {
  .mtf-help-wrap:not(.mtf-help-hidden):hover > .mtf-help-tip {
    display: block;
  }
}

.mtf-section + .mtf-section {
  margin-top: 1.25rem;
}

.mtf-add {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin: 0.5rem 0;
}

.mtf-page .mtf-add input {
  box-sizing: border-box;
  flex: 1 1 8rem;
  width: auto;
  min-width: 0;
}

/* A list's add row: two tags as wide as a tag needs, then Add, on one
   line even on a phone. */
.mtf-page .mtf-add-pair {
  flex-wrap: nowrap;
}

.mtf-page .mtf-add-pair input {
  flex: 0 1 12rem;
}

.mtf-page.mtf-busy .mtf-add,
.mtf-page.mtf-busy .mtf-actions {
  opacity: 0.6;
}

/* What the filter found in a tag's name. */
.mtf-page mark.mtf-match {
  border-radius: 2px;
  background: color-mix(in srgb, var(--link-color) 25%, transparent);
  color: inherit;
}

/* A long list scrolls inside its section, which its line closes. */
.mtf-page .mtf-list {
  max-height: min(20rem, 60vh);
  overflow-y: auto;
  overscroll-behavior: contain;
  margin: 0;
  border-bottom: 1px solid var(--default-border-color);
  padding: 0;
  list-style: none;
}

.mtf-page .mtf-list li {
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

.mtf-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin: 0.5rem 0;
}

.mtf-page .mtf-section p {
  margin: 0.25rem 0;
}

.mtf-error {
  color: var(--error-color);
}

.mtf-code {
  margin: 0.5rem 0;
  font-family: monospace;
  font-size: 1.75rem;
  line-height: 1.2;
  font-weight: bold;
  letter-spacing: 0.1em;
  user-select: all;
}

.mtf-code:empty {
  display: none;
}

.mtf-check {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  margin: 0.5rem 0;
}

.mtf-page-toast {
  position: fixed;
  right: 0;
  bottom: 1.5rem;
  left: 0;
  box-sizing: border-box;
  width: fit-content;
  max-width: calc(100vw - 2rem);
  margin: 0 auto;
  border-radius: 0.25rem;
  padding: 0.5rem 0.75rem;
  background: var(--text-color);
  color: var(--body-background-color);
  box-shadow: var(--shadow-lg);
  pointer-events: none;
}

/* The rules above give these boxes a display of their own. */
.mtf-page [hidden] {
  display: none !important;
}

@media (max-width: 660px) {
  .mtf-toasts {
    right: 0.5rem;
    left: 0.5rem;
    width: auto;
    max-width: none;
  }

  .mtf-toasts.mtf-folded {
    left: auto;
  }

  /*
   * The controls look as they do on a computer, and still give a finger
   * 44px: each reaches past its edges by a ::before, as far as it is
   * short of that.
   */
  .mtf-toasts :is(button, .mtf-open) {
    position: relative;
  }

  .mtf-toasts :is(button, .mtf-open)::before {
    content: '';
    position: absolute;
    inset: -6px 0;
  }

  /* Flat buttons keep the cards short; each reaches 9px up and down. */
  .mtf-card button:not(.mtf-close) {
    min-height: 1.625rem;
    padding-top: 0;
    padding-bottom: 0;
  }

  .mtf-card button:not(.mtf-close)::before {
    inset: -9px 0;
  }

  .mtf-toasts-head .mtf-open::before {
    inset: -12px -4px;
  }

  .mtf-toasts-head {
    padding: 0.125rem 0.25rem 0.125rem 0.75rem;
  }

  .mtf-toasts-head button.mtf-head-button,
  .mtf-card button.mtf-close {
    min-width: 2.25rem;
    min-height: 2.25rem;
  }

  .mtf-toasts-head button.mtf-head-button::before,
  .mtf-card button.mtf-close::before {
    inset: -4px;
  }

  .mtf-toasts-head .mtf-open {
    padding: 0 0.25rem;
  }

  /* The close button does not push the card's body down. */
  .mtf-card button.mtf-close {
    margin: -0.5rem -0.5rem -0.5rem 0;
  }

  .mtf-card button.mtf-chip {
    min-width: 44px;
  }

  .mtf-card input.mtf-input {
    min-height: 2.5rem;
  }

  .mtf-page button.mtf-fold-section,
  .mtf-page .mtf-add input,
  .mtf-page input.mtf-filter {
    min-width: 44px;
    min-height: 44px;
  }

  /* A list's add row stays near the text round it. */
  .mtf-page .mtf-add-pair input {
    min-height: 2.25rem;
    padding-block: 0;
  }

  /* Flat buttons, as on the cards; each reaches 6px up and down. */
  .mtf-page button:not(.mtf-fold-section, .mtf-clear-filter, .mtf-remove,
      .mtf-help) {
    position: relative;
    min-width: 44px;
    min-height: 2rem;
  }

  /* The icon stays small; a finger gets 44px round it. */
  .mtf-page button.mtf-remove {
    position: relative;
  }

  .mtf-page button.mtf-remove::before {
    content: '';
    position: absolute;
    inset: -8px;
  }

  /* 24px and 10px round it, over the next row's edge; 8px on the
     left, the row's gap, so it lies over nothing before it. */
  .mtf-page button.mtf-help {
    position: relative;
    z-index: 1;
  }

  .mtf-page button.mtf-help::before {
    content: '';
    position: absolute;
    inset: -10px -10px -10px -8px;
  }

  .mtf-page button.mtf-clear-filter {
    min-width: 44px;
    min-height: 44px;
  }

  .mtf-page button:not(.mtf-fold-section, .mtf-clear-filter,
      .mtf-remove, .mtf-help)::before {
    content: '';
    position: absolute;
    inset: -6px 0;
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

  /** A character between two words of a tag (Tag::WORD_DELIMITERS). */
  const WORD_DELIMITER = /[ _+:;!./()-]/;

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
   *   - `removed`: for each of those parts, the entries removed → when.
   *     A sync passes the removal on, so that no other browser brings the
   *     entry back; forgotten after REMOVED_KEEP_MS.
   *
   * Every entry says when it last changed: `at` for a pair, the value
   * itself for an ignored tag or a pick. Of two browsers' versions of an
   * entry, a sync keeps the one that changed last. `addedAt` is when a
   * pair was first added, and `uses` and `lastUsedAt` are counts, not
   * changes.
   *
   * @typedef {{
   *   version: number,
   *   typos: !Object<string, {
   *     to: string,
   *     addedAt: number,
   *     uses: number,
   *     lastUsedAt: number,
   *     at: number,
   *   }>,
   *   watches: !Object<string, {to: string, addedAt: number, at: number}>,
   *   ignored: !Object<string, number>,
   *   picks: !Object<string, number>,
   *   removed: {
   *     typos: !Object<string, number>,
   *     watches: !Object<string, number>,
   *     ignored: !Object<string, number>,
   *     picks: !Object<string, number>,
   *   },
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
      removed: {
        typos: Object.create(null),
        watches: Object.create(null),
        ignored: Object.create(null),
        picks: Object.create(null),
      },
    };
  }

  /** @const {!Array<string>} The dictionary's lists, in their order. */
  const PARTS = ['typos', 'watches', 'ignored', 'picks'];

  /**
   * @param {string} part One of PARTS.
   * @param {*} key
   * @return {boolean} Whether it can be a key of that part.
   */
  function isKeyOf(part, key) {
    return part === 'picks' ?
      typeof key === 'string' && readPickKey(key) !== null :
      isTagName(key);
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
        const addedAt = wholeNumber(entry.addedAt);
        dict.typos[name] = {
          to: entry.to,
          addedAt,
          uses: wholeNumber(entry.uses),
          lastUsedAt: wholeNumber(entry.lastUsedAt),
          // Stored before v0.9.0: changed when it was added.
          at: wholeNumber(entry.at) || addedAt,
        };
      }
    }
    for (const [name, entry] of entriesOf(raw.watches)) {
      if (isRecord(entry) && isPair(name, entry.to)) {
        const addedAt = wholeNumber(entry.addedAt);
        dict.watches[name] = {
          to: entry.to,
          addedAt,
          at: wholeNumber(entry.at) || addedAt,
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
    const removed = isRecord(raw.removed) ? raw.removed : {};
    for (const part of PARTS) {
      const kept = (isRecord(removed[part]) ? Object.entries(removed[part]) :
        [])
          .filter(([key, at]) => isKeyOf(part, key) &&
              !Object.hasOwn(dict[part], key) && wholeNumber(at) > 0)
          .sort(([, a], [, b]) => b - a)
          .slice(0, MAX_REMOVED);
      for (const [key, at] of kept) {
        dict.removed[part][key] = at;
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
    forgetOldRemovals(dict, Date.now());
    const saved = saveDict(storage, dict);
    if (saved) {
      for (const listener of dictSaveListeners) {
        listener();
      }
    }
    return {dict, result, saved};
  }

  /**
   * @type {!Set<function()>} Told after updateDict stored a change (sync,
   *     to follow it).
   */
  const dictSaveListeners = new Set();

  /**
   * Forgets the removals older than REMOVED_KEEP_MS.
   *
   * @param {!Dict} dict Changed in place.
   * @param {number} now
   */
  function forgetOldRemovals(dict, now) {
    for (const part of PARTS) {
      for (const [key, at] of Object.entries(dict.removed[part])) {
        if (at < now - REMOVED_KEEP_MS) {
          delete dict.removed[part][key];
        }
      }
    }
  }

  /**
   * Takes an entry out of a part, and remembers when.
   *
   * @param {!Dict} dict Changed in place.
   * @param {string} part One of PARTS.
   * @param {string} key
   * @param {number} now
   */
  function removeEntry(dict, part, key, now) {
    if (Object.hasOwn(dict[part], key)) {
      delete dict[part][key];
      dict.removed[part][key] = now;
    }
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
   * @param {number=} addedAt When the pair was first added: now, unless
   *     it was added before somewhere else.
   * @return {string} '' when added, else typoPairProblem's reason.
   */
  function addTypo(dict, typo, to, now, postCount, addedAt = now) {
    const problem = typoPairProblem(dict, typo, to, postCount);
    if (problem) {
      return problem;
    }
    const correct = correctTagFor(dict, to);
    for (const entry of Object.values(dict.typos)) {
      if (entry.to === typo) {
        entry.to = correct;
        entry.at = now;
      }
    }
    dict.typos[typo] =
        {to: correct, addedAt, uses: 0, lastUsedAt: 0, at: now};
    delete dict.removed.typos[typo];
    removeEntry(dict, 'ignored', typo, now);
    removeEntry(dict, 'watches', typo, now);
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
   * @param {number=} addedAt As for addTypo.
   * @return {string} '' when added, else `invalid`, `same`, `typo` (the
   *     tag is a saved typo: it never gets onto a post) or `full`.
   */
  function addWatch(dict, tag, to, now, addedAt = now) {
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
    dict.watches[tag] = {to, addedAt, at: now};
    delete dict.removed.watches[tag];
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
    delete dict.removed.ignored[tag];
    return '';
  }

  /**
   * @param {!Dict} dict
   * @param {string} typo
   * @param {number} now
   */
  function removeTypo(dict, typo, now) {
    removeEntry(dict, 'typos', typo, now);
  }

  /**
   * @param {!Dict} dict
   * @param {string} tag
   * @param {number} now
   */
  function removeWatch(dict, tag, now) {
    removeEntry(dict, 'watches', tag, now);
  }

  /**
   * @param {!Dict} dict
   * @param {string} tag
   * @param {number} now
   */
  function unignoreTag(dict, tag, now) {
    removeEntry(dict, 'ignored', tag, now);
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
   * Remembers that an autocomplete pick was meant: the text puts in
   * that tag, and in place of any other kept for the same text.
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
    // One tag a text puts in: a pick kept for another before (the
    // menu's order changed) goes.
    for (const other of Object.keys(dict.picks)) {
      if (other !== key && readPickKey(other)?.typed === typed) {
        removePick(dict, other, now);
      }
    }
    dict.picks[key] = now;
    delete dict.removed.picks[key];
    return '';
  }

  /**
   * @param {!Dict} dict
   * @param {string} key A pickKey.
   * @param {number} now
   */
  function removePick(dict, key, now) {
    removeEntry(dict, 'picks', key, now);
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

  /**
   * Sets back the times that lie well ahead of the clock (more than
   * CLOCK_SLACK_MS). Of two versions of an entry a sync keeps the newer,
   * so a time far ahead would win for good; a browser whose clock is a
   * little ahead is left alone, or two browsers would set each other's
   * times back and write in turn.
   *
   * @param {!Dict} dict Changed in place.
   * @param {number} now
   */
  function clampTimes(dict, now) {
    const latest = now + CLOCK_SLACK_MS;
    const clamp = time => time > latest ? now : time;
    for (const entry of Object.values(dict.typos)) {
      entry.addedAt = clamp(entry.addedAt);
      entry.lastUsedAt = clamp(entry.lastUsedAt);
      entry.at = clamp(entry.at);
    }
    for (const entry of Object.values(dict.watches)) {
      entry.addedAt = clamp(entry.addedAt);
      entry.at = clamp(entry.at);
    }
    const timesOnly =
        [dict.ignored, dict.picks, ...Object.values(dict.removed)];
    for (const part of timesOnly) {
      for (const [key, time] of Object.entries(part)) {
        part[key] = clamp(time);
      }
    }
  }

  /**
   * @param {!Dict} dict
   * @param {string} part One of PARTS.
   * @param {string} key
   * @return {?{at: number, removed: boolean, content: string}} The
   *     entry's version in the dictionary: when it last changed, whether
   *     that was a removal, and what it holds, as text to compare; null
   *     when the dictionary knows nothing of it.
   */
  function versionOf(dict, part, key) {
    if (Object.hasOwn(dict[part], key)) {
      const value = dict[part][key];
      return typeof value === 'number' ?
        {at: value, removed: false, content: ''} :
        {at: value.at, removed: false,
          content: JSON.stringify([value.to, value.addedAt])};
    }
    if (Object.hasOwn(dict.removed[part], key)) {
      return {at: dict.removed[part][key], removed: true, content: ''};
    }
    return null;
  }

  /**
   * @param {{at: number, removed: boolean, content: string}} a
   * @param {{at: number, removed: boolean, content: string}} b
   * @return {boolean} Whether `a` wins over `b`: it changed later; at the
   *     same moment a removal wins, then the larger content. The same
   *     answer on every browser, whichever is `a`.
   */
  function isNewer(a, b) {
    if (a.at !== b.at) {
      return a.at > b.at;
    }
    if (a.removed !== b.removed) {
      return a.removed;
    }
    return a.content > b.content;
  }

  /**
   * Puts two browsers' lists together, as a sync does. Each entry is
   * taken whole from the side where it changed last, a removal
   * included; a typo pair's uses are the larger count where both sides
   * hold the same pair. Then what cannot stand together is set right
   * (tidyMerged). The result is the same whichever side is `here`.
   *
   * @param {!Dict} here
   * @param {!Dict} there
   * @return {!Dict} The lists put together; `here` and `there` are left
   *     as they are.
   */
  function mergeSync(here, there) {
    const merged = emptyDict();
    for (const part of PARTS) {
      const keys = new Set();
      for (const side of [here, there]) {
        for (const key of Object.keys(side[part])) {
          keys.add(key);
        }
        for (const key of Object.keys(side.removed[part])) {
          keys.add(key);
        }
      }
      for (const key of keys) {
        const mine = versionOf(here, part, key);
        const theirs = versionOf(there, part, key);
        const fromThere = !mine || (theirs && isNewer(theirs, mine));
        const side = fromThere ? there : here;
        const won = fromThere ? theirs : mine;
        if (won.removed) {
          merged.removed[part][key] = won.at;
          continue;
        }
        const value = side[part][key];
        if (typeof value === 'number') {
          merged[part][key] = value;
          continue;
        }
        const copy = {...value};
        const other = fromThere ? here : there;
        const same = Object.hasOwn(other[part], key) &&
            (fromThere ? mine : theirs).content === won.content;
        if (part === 'typos' && same) {
          copy.uses = Math.max(copy.uses, other.typos[key].uses);
          copy.lastUsedAt =
              Math.max(copy.lastUsedAt, other.typos[key].lastUsedAt);
        }
        merged[part][key] = copy;
      }
    }
    tidyMerged(merged);
    return merged;
  }

  /**
   * Sets right what two browsers' lists can hold together but one alone
   * never does. Each fix is a removal at the time of the change that
   * wins, so that every browser makes the same fix and passes it on.
   *   - A typo is replaced before it reaches a post, so it is neither
   *     watched nor ignored (addTypo): of the typo pair and the tag's
   *     other entries, the one changed last stays.
   *   - Typo pairs that go round, or chains longer than MAX_CHAIN, are
   *     cut at their oldest pair.
   *   - Each list keeps its newest MAX_ENTRIES entries and MAX_REMOVED
   *     removals.
   *
   * @param {!Dict} dict Changed in place.
   */
  function tidyMerged(dict) {
    const atOf = (part, key) =>
      part === 'typos' || part === 'watches' ?
        dict[part][key].at : dict[part][key];
    for (const typo of Object.keys(dict.typos)) {
      const others = ['watches', 'ignored']
          .filter(part => Object.hasOwn(dict[part], typo));
      if (others.length === 0) {
        continue;
      }
      const typoAt = dict.typos[typo].at;
      const latest = Math.max(...others.map(part => atOf(part, typo)));
      if (typoAt >= latest) {
        for (const part of others) {
          removeEntry(dict, part, typo, typoAt);
        }
      } else {
        removeEntry(dict, 'typos', typo, latest);
      }
    }
    for (;;) {
      const broken = Object.keys(dict.typos).sort()
          .find(typo => resolveTypo(typo, dict.typos) === null);
      if (broken === undefined) {
        break;
      }
      const chain = [];
      for (let typo = broken;
        Object.hasOwn(dict.typos, typo) && !chain.includes(typo) &&
            chain.length <= MAX_CHAIN;
        typo = dict.typos[typo].to) {
        chain.push(typo);
      }
      const latest = Math.max(...chain.map(typo => dict.typos[typo].at));
      const oldest = chain.reduce((a, b) =>
        dict.typos[b].at < dict.typos[a].at ||
            (dict.typos[b].at === dict.typos[a].at && b < a) ? b : a);
      removeEntry(dict, 'typos', oldest, latest);
    }
    for (const part of PARTS) {
      keepNewest(dict[part], key => atOf(part, key), MAX_ENTRIES);
      keepNewest(
          dict.removed[part], key => dict.removed[part][key], MAX_REMOVED);
    }
  }

  /**
   * @param {!Object} map Changed in place.
   * @param {function(string): number} atOf When an entry last changed.
   * @param {number} limit How many to keep: the newest, then by key.
   */
  function keepNewest(map, atOf, limit) {
    const keys = Object.keys(map);
    if (keys.length <= limit) {
      return;
    }
    keys.sort((a, b) => atOf(b) - atOf(a) || (a < b ? -1 : 1));
    for (const key of keys.slice(limit)) {
      delete map[key];
    }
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

  // --- HABITS ---

  // The typing habits: how often a typed text put in a tag by Tab or a
  // tap of one of the menu's first items, and when last. Kept in the
  // manager's storage, apart from the lists: other scripts on the page
  // cannot read it, it is not synced, and it is never sent anywhere.

  /**
   * One habit: `[count, lastDay, position]`, by pickKey(typed, chosen).
   * `lastDay` counts days from 1970 (DAY_MS); `position` is the place
   * in the menu the tag was last taken from.
   *
   * @typedef {{
   *   prunedDay: number,
   *   entries: !Object<string, !Array<number>>,
   * }}
   */
  let Habits;

  /**
   * @param {number} now
   * @return {number} The day of a time, as a habit counts days.
   */
  function dayOf(now) {
    return Math.floor(now / DAY_MS);
  }

  /** @return {!Habits} A record with nothing in it. */
  function emptyHabits() {
    return {prunedDay: 0, entries: {}};
  }

  /**
   * @param {string} typed
   * @return {boolean} Whether a habit is kept for the text: one typed
   *     for a tag, at least HABIT_TYPED_MIN long, no pattern (`*`) and
   *     no abbreviation (`/`).
   */
  function isHabitText(typed) {
    return isTypedText(typed) && typed.length >= HABIT_TYPED_MIN &&
        !typed.includes('*') && !typed.startsWith('/');
  }

  /**
   * Rebuilds the record from untrusted data. A day after `today` is
   * pulled back to it; a habit unused HABIT_KEEP_MS is left out, so
   * that one not pruned yet is neither trusted nor offered.
   *
   * @param {*} raw
   * @param {number} today
   * @return {!Habits}
   */
  function sanitizeHabits(raw, today) {
    const habits = emptyHabits();
    if (!isRecord(raw) || raw.v !== 1) {
      return habits;
    }
    const day = value => Math.min(value, today);
    if (Number.isSafeInteger(raw.prunedDay) && raw.prunedDay >= 0) {
      habits.prunedDay = day(raw.prunedDay);
    }
    const last = PICK_POSITIONS[PICK_POSITIONS.length - 1];
    // Of what cannot have been written (every write prunes), the
    // entries counted last.
    const stored = isRecord(raw.entries) ?
      Object.entries(raw.entries).slice(-4 * MAX_HABITS) : [];
    for (const [key, entry] of stored) {
      const pair = readPickKey(key);
      if (!pair || !isHabitText(pair.typed) || !Array.isArray(entry)) {
        continue;
      }
      const [count, lastDay, position] = entry;
      if (Number.isInteger(count) && count >= 1 &&
          Number.isSafeInteger(lastDay) && lastDay >= 0 &&
          today - lastDay < HABIT_KEEP_MS / DAY_MS &&
          Number.isInteger(position) && position >= 1 && position <= last) {
        habits.entries[key] =
            [Math.min(count, HABIT_COUNT_MAX), day(lastDay), position];
      }
    }
    return habits;
  }

  /**
   * Counts picks as used once more today.
   *
   * @param {!Habits} habits Changed in place.
   * @param {!Array<!Pick>} picks
   * @param {number} today
   * @return {!Habits}
   */
  function countHabits(habits, picks, today) {
    for (const {typed, chosen, position} of picks) {
      if (!isHabitText(typed) || !isTagName(chosen)) {
        continue;
      }
      const key = pickKey(typed, chosen);
      const count = Object.hasOwn(habits.entries, key) ?
        habits.entries[key][0] : 0;
      // Last used counts last: the entry moves to the end.
      delete habits.entries[key];
      habits.entries[key] =
          [Math.min(count + 1, HABIT_COUNT_MAX), today, position];
    }
    return habits;
  }

  /**
   * Forgets habits: once a day those unused for HABIT_KEEP_MS; then,
   * over `max`, those used fewer than HABIT_EVICT_MIN times, unused
   * longest first, and only when none of those is left the others,
   * unused longest first.
   *
   * @param {!Habits} habits Changed in place.
   * @param {number} today
   * @param {number=} max
   * @return {!Habits}
   */
  function pruneHabits(habits, today, max = MAX_HABITS) {
    const {entries} = habits;
    // sanitizeHabits leaves out what this forgets: kept should a record
    // ever come another way.
    if (habits.prunedDay < today) {
      const keepDays = HABIT_KEEP_MS / DAY_MS;
      for (const [key, [, lastDay]] of Object.entries(entries)) {
        if (today - lastDay >= keepDays) {
          delete entries[key];
        }
      }
      habits.prunedDay = today;
    }
    const keys = Object.keys(entries);
    if (keys.length > max) {
      // Few uses before many, then the oldest last use; the order of
      // the entries (the latest counted last) breaks a tie.
      const rank = key => entries[key][0] < HABIT_EVICT_MIN ? 0 : 1;
      const order = keys.map((key, index) => [key, index]).sort(
          ([a, i], [b, j]) => rank(a) - rank(b) ||
              entries[a][1] - entries[b][1] || i - j);
      for (const [key] of order.slice(0, keys.length - max)) {
        delete entries[key];
      }
    }
    return habits;
  }

  /**
   * @param {!Habits} habits
   * @return {!Object} What is stored.
   */
  function storedHabits(habits) {
    return {v: 1, prunedDay: habits.prunedDay, entries: habits.entries};
  }

  /**
   * @param {number=} now
   * @return {?Habits} The record, or null where the manager's storage
   *     cannot be reached.
   */
  function readHabits(now = Date.now()) {
    try {
      return sanitizeHabits(GM_getValue(HABITS_KEY, null), dayOf(now));
    } catch (error) {
      return null;
    }
  }

  /**
   * Counts picks in the record, read again just before: one write.
   *
   * @param {!Array<!Pick>} picks
   * @param {number=} now
   */
  function recordHabits(picks, now = Date.now()) {
    const counted = picks.filter(pick => isHabitText(pick.typed));
    if (counted.length === 0) {
      return;
    }
    const habits = readHabits(now);
    if (!habits) {
      return;
    }
    const today = dayOf(now);
    pruneHabits(countHabits(habits, counted, today), today);
    try {
      GM_setValue(HABITS_KEY, storedHabits(habits));
    } catch (error) {
      console.warn('[MTF] typing habits not saved:', error);
    }
  }

  /** @const {!Array<!Pick>} The picks recordHabitsSoon will count. */
  const habitsToWrite = [];

  /** @type {number} The timer of flushHabits. */
  let habitTimer = 0;

  /**
   * recordHabits once the page has drawn what it shows now, and at the
   * latest when it is left or reloaded (flushHabits).
   *
   * @param {!Array<!Pick>} picks
   */
  function recordHabitsSoon(picks) {
    const counted = picks.filter(pick => isHabitText(pick.typed));
    if (counted.length === 0) {
      return;
    }
    habitsToWrite.push(...counted);
    if (habitTimer === 0) {
      habitTimer = setTimeout(flushHabits, HABIT_WRITE_DELAY_MS);
      window.addEventListener('pagehide', flushHabits, {once: true});
    }
  }

  /** Writes the habits recordHabitsSoon holds, now. */
  function flushHabits() {
    clearTimeout(habitTimer);
    habitTimer = 0;
    window.removeEventListener('pagehide', flushHabits);
    if (habitsToWrite.length > 0) {
      recordHabits(habitsToWrite.splice(0));
    }
  }

  /**
   * @param {!Habits} habits
   * @param {number} today
   * @return {number} How many habits are not old enough to forget (all
   *     of a record sanitizeHabits read; kept as pruneHabits' pass is).
   */
  function liveHabits(habits, today) {
    const keepDays = HABIT_KEEP_MS / DAY_MS;
    return Object.values(habits.entries)
        .filter(([, lastDay]) => today - lastDay < keepDays).length;
  }

  /** @type {?Map<string, !Set<string>>} keyNeighbours's table. */
  let neighbourTable = null;

  /**
   * The keys a finger may hit in place of a key: those next to it in its
   * row and those that overlap it in the rows above and below (on a
   * phone, also those that touch it), with Shift or without as the key
   * was typed (a letter in lower case either way); and, for a key that
   * is no letter, the same key with Shift or without (`-` and `_`).
   *
   * @return {!Map<string, !Set<string>>} Each character's neighbours.
   */
  function keyNeighbours() {
    if (neighbourTable) {
      return neighbourTable;
    }
    const table = new Map();
    const add = (a, b) => {
      const one = a.toLowerCase();
      const other = b.toLowerCase();
      if (one !== other) {
        for (const [from, to] of [[one, other], [other, one]]) {
          if (!table.has(from)) {
            table.set(from, new Set());
          }
          table.get(from).add(to);
        }
      }
    };
    const near = (rows, touch) => {
      const keys = rows.flatMap(([start, plain, shifted = ''], row) =>
        [...plain].map((key, index) =>
          ({row, at: start + index, plain: key, shifted: shifted[index]})));
      for (const key of keys) {
        if (key.shifted && !/[a-z]/.test(key.plain)) {
          add(key.plain, key.shifted);
        }
        for (const other of keys) {
          const across = Math.abs(key.at - other.at);
          const down = Math.abs(key.row - other.row);
          if (down === 0 && across === 1 ||
              down === 1 && (touch ? across <= 1 : across < 1)) {
            add(key.plain, other.plain);
            if (key.shifted && other.shifted) {
              add(key.shifted, other.shifted);
            }
          }
        }
      }
    };
    near(KEY_ROWS, false);
    near(PHONE_KEY_ROWS, true);
    neighbourTable = table;
    return table;
  }

  /**
   * @param {string} typed
   * @param {string} text As long as `typed`.
   * @return {boolean} Whether `typed` is `text` with one key slipped to
   *     a neighbouring one.
   */
  function isSlip(typed, text) {
    if (typed.length !== text.length) {
      return false;
    }
    let slipped = -1;
    for (let index = 0; index < typed.length; index++) {
      if (typed[index] !== text[index]) {
        if (slipped >= 0) {
          return false;
        }
        slipped = index;
      }
    }
    return slipped >= 0 &&
        keyNeighbours().get(typed[slipped])?.has(text[slipped]) === true;
  }

  /**
   * @param {string} tag
   * @return {!Array<number>} Where its words start: at 0, and after
   *     each word delimiter.
   */
  function wordStarts(tag) {
    const starts = [0];
    for (let at = 1; at < tag.length; at++) {
      if (WORD_DELIMITER.test(tag[at - 1])) {
        starts.push(at);
      }
    }
    return starts;
  }

  /**
   * @param {string} typed
   * @param {string} habitTyped What a habit's text was.
   * @param {string} tag The habit's tag.
   * @param {!Array<number>=} starts wordStarts(tag), when known.
   * @return {boolean} Whether `typed` is a slip of what the user types
   *     for the tag, one key off: of the start of the habit's text; or,
   *     typed longer, of the habit's text and what follows it in the
   *     tag, where the text starts one of the tag's words.
   */
  function isSlipOf(typed, habitTyped, tag, starts = wordStarts(tag)) {
    const size = typed.length;
    if (size <= habitTyped.length) {
      return isSlip(typed, habitTyped.slice(0, size));
    }
    const at = starts.find(start => tag.startsWith(habitTyped, start));
    return at !== undefined && at + size <= tag.length &&
        isSlip(typed, tag.slice(at, at + size));
  }

  /**
   * @typedef {{typed: string, chosen: string, count: number,
   *     place: number, starts: !Array<number>}}
   */
  let LiveHabit;

  /**
   * What slipCandidates reads of a record, once: `offered`, the habits
   * of HABIT_MIN uses or more; `usual`, their tags; `found`, the
   * candidates found for a pick (by its key and place), before the tags
   * on a post are left out.
   *
   * @typedef {{offered: !Array<!LiveHabit>, usual: !Set<string>,
   *     found: !Map<string, !Array<string>>}}
   */
  let HabitsRead;

  /**
   * @const {!WeakMap<!Habits, !HabitsRead>} habitsToOffer's. A record
   * is read anew for each check and must not be changed after it is
   * read here (recordHabits reads its own): nothing here goes stale.
   */
  const offerCache = new WeakMap();

  /**
   * @param {!Habits} habits
   * @return {!HabitsRead}
   */
  function habitsToOffer(habits) {
    let read = offerCache.get(habits);
    if (!read) {
      read = {offered: [], usual: new Set(), found: new Map()};
      for (const [key, [count, , place]] of Object.entries(habits.entries)) {
        const pair = count >= HABIT_MIN ? readPickKey(key) : null;
        if (pair) {
          read.offered.push(
              {...pair, count, place, starts: wordStarts(pair.chosen)});
          read.usual.add(pair.chosen);
        }
      }
      offerCache.set(habits, read);
    }
    return read;
  }

  /**
   * @param {string} tag
   * @param {string} typed
   * @param {!Array<number>=} starts wordStarts(tag), when known.
   * @return {boolean} Whether the autocomplete may have listed the tag
   *     for the text: one of its words starts with it.
   */
  function menuMayList(tag, typed, starts = wordStarts(tag)) {
    return starts.some(at => tag.startsWith(typed, at));
  }

  /**
   * @param {!Pick} pick
   * @param {?Habits} habits
   * @return {boolean} Whether the pick is a habit of HABIT_MIN uses or
   *     more: it asks nothing.
   */
  function isTrusted(pick, habits) {
    const entry = habits?.entries[pickKey(pick.typed, pick.chosen)];
    return entry !== undefined && entry[0] >= HABIT_MIN;
  }

  /**
   * The tags habits say a pick's text was meant for, when it is one key
   * off. Only for a text of SLIP_TYPED_MIN or more that put in a tag of
   * SLIP_SMALL_MAX posts or fewer, not one the user takes by habit.
   * Offered: the habits with HABIT_MIN uses or more, and HABIT_RATIO
   * times the pick's own (plus one), whose text the typed text is a slip
   * of (isSlipOf), but not those the menu may have listed for the text
   * itself, nor the picked tag, nor tags on the post. Those last taken
   * from the same place in the menu first, then by uses.
   *
   * @param {!Pick} pick
   * @param {!Habits} habits
   * @param {!Set<string>} onPost
   * @param {?number} postCount The picked tag's posts; null when not
   *     known.
   * @return {!Array<string>} At most MAX_SUGGESTIONS.
   */
  function slipCandidates(pick, habits, onPost, postCount) {
    const {typed, chosen, position} = pick;
    const read = habitsToOffer(habits);
    if (!isHabitText(typed) || typed.length < SLIP_TYPED_MIN ||
        postCount === null || postCount > SLIP_SMALL_MAX ||
        read.usual.has(chosen)) {
      return [];
    }
    const key = `${pickKey(typed, chosen)} ${position}`;
    if (!read.found.has(key)) {
      const ownEntry = habits.entries[pickKey(typed, chosen)];
      const least = Math.max(
          HABIT_MIN, HABIT_RATIO * ((ownEntry ? ownEntry[0] : 0) + 1));
      const found = new Map();
      for (const habit of read.offered) {
        const {count, place} = habit;
        if (count < least || habit.chosen === chosen ||
            !isSlipOf(typed, habit.typed, habit.chosen, habit.starts) ||
            menuMayList(habit.chosen, typed, habit.starts)) {
          continue;
        }
        const rank = [place === position ? 1 : 0, count];
        const known = found.get(habit.chosen);
        if (!known || rank[0] > known[0] ||
            rank[0] === known[0] && rank[1] > known[1]) {
          found.set(habit.chosen, rank);
        }
      }
      read.found.set(key,
          [...found].sort(([, a], [, b]) => b[0] - a[0] || b[1] - a[1])
              .map(([tag]) => tag));
    }
    return read.found.get(key).filter(tag => !onPost.has(tag))
        .slice(0, MAX_SUGGESTIONS);
  }

  /**
   * Forgets every habit.
   * @return {boolean} Whether the record is gone.
   */
  function forgetHabits() {
    try {
      GM_deleteValue(HABITS_KEY);
      return true;
    } catch (error) {
      return false;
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
   * with no item of its menu pointed at, or one of its first items was
   * tapped (noteTap): a tag picked by its place in the menu, without
   * the menu being read.
   *   - `typed`: the text it replaced.
   *   - `chosen`: the tag.
   *   - `position`: the tag's place in the menu, from 1.
   *   - `blind`: whether the pick is one to ask about by itself
   *     (blindPick): the menu's first item, in place of text the tag
   *     does not start with, or in place of the tag a kept pick says
   *     the text puts in.
   *   - `meant`: of a blind pick, the tag a kept pick says the text
   *     puts in ('' when none does).
   *   - `others`: of a blind pick, the menu's other tags that start
   *     with that text or have it as a word (menuMatches).
   *
   * @typedef {{
   *   typed: string,
   *   chosen: string,
   *   position: number,
   *   blind: boolean,
   *   meant: string,
   *   others: !Array<string>,
   * }}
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
   * @param {string} name A tag.
   * @param {string} text Typed text.
   * @return {boolean} Whether the tag is one the text may have been
   *     meant for: it starts with the text, or has the text as a word
   *     of its own (`shiomi_kotone` for `kotone`), split as
   *     Tag.split_words splits a tag (tag.rb at 3315bd4).
   */
  function menuMatches(name, text) {
    if (name.startsWith(text)) {
      return true;
    }
    for (let at = name.indexOf(text, 1); at > 0;
      at = name.indexOf(text, at + 1)) {
      const end = at + text.length;
      if (WORD_DELIMITER.test(name[at - 1]) &&
          (end === name.length || WORD_DELIMITER.test(name[end]))) {
        return true;
      }
    }
    return false;
  }

  /**
   * @param {!Object<string, number>} picks The kept picks (Dict.picks).
   * @param {string} typed
   * @return {?{typed: string, chosen: string}} The kept pick whose text
   *     the typed text starts with: the longest such text, of two the
   *     one kept last. A pick kept for `kog` speaks for `kogas` too, as
   *     a longer text only narrows the menu.
   */
  function keptPickFor(picks, typed) {
    let best = null;
    let bestAt = 0;
    for (const [key, at] of Object.entries(picks)) {
      const pick = readPickKey(key);
      if (pick && typed.startsWith(pick.typed) &&
          (!best || pick.typed.length > best.typed.length ||
              pick.typed.length === best.typed.length && at > bestAt)) {
        best = pick;
        bestAt = at;
      }
    }
    return best;
  }

  /**
   * What taking the first item of the menu for a typed text is worth
   * noting as. Completing the start of a tag is what the menu is for;
   * a tag that does not start with the text (it matched another of its
   * words or of an alias's, or the menu was still an older text's) may
   * not be the one meant. An alias counts only when typed in full:
   * `ichin` lists `ichinose_asuna → asuna_(blue_archive)` first, by its
   * posts, above `ichinose_shiki` (AutocompleteService#tag_word_matches
   * at 3315bd4), and the tag put in shows nothing of what was typed.
   * A kept pick for the text says what it puts in: that tag is not
   * asked about, and any other is, as the menu's order changes with
   * the tags' posts (`kotone` put in shiomi_kotone until fujita_kotone
   * had more); typed longer than the kept text, a tag the text starts
   * is the one meant (`kogal` after `kog` was kept). The first item's
   * own tag with a qualifier (`tatara_kogasa_(umbrella)` for
   * tatara_kogasa) is no other tag that may have been meant: it is the
   * same name, narrowed.
   *
   * @param {string} typed The text at the caret, in lower case.
   * @param {!Array<!MenuItem>} items The menu's items, in its order.
   * @param {!Object<string, number>=} picks The kept picks.
   * @return {?{typed: string, chosen: string, meant: string,
   *     others: !Array<string>}} What a blind pick holds besides its
   *     place. Null when the first item is no tag, is the tag a
   *     kept pick says the text puts in, or, unless a kept pick is for
   *     exactly this text, starts with the text or was found by exactly
   *     that text (an alias or a misspelling); or with no kept pick when
   *     nothing else could have been meant: no other item matches the
   *     text, which is no tag's name itself.
   */
  function blindPick(typed, items, picks = {}) {
    const isTag = item => item.type.startsWith('tag') && isTagName(item.value);
    const first = items[0];
    if (!first || !isTypedText(typed) || !isTag(first)) {
      return null;
    }
    const kept = keptPickFor(picks, typed);
    const meant = kept ? kept.chosen : '';
    // Typed as the kept pick was, the text puts in the kept tag: any
    // other tag is asked about. Typed longer, it narrows the menu on
    // purpose, and a tag it starts (or the alias typed in full) is the
    // one meant.
    const completes =
        first.value.startsWith(typed) || first.antecedent === typed;
    if (meant === first.value ||
        completes && (!kept || kept.typed !== typed)) {
      return null;
    }
    const others = items.filter(
        item => isTag(item) && !item.deprecated &&
            item.value !== first.value &&
            !item.value.startsWith(`${first.value}_(`) &&
            menuMatches(item.value, typed));
    return !meant && others.length === 0 && !isTagName(typed) ? null : {
      typed,
      chosen: first.value,
      meant,
      others: [...new Set(others.map(item => item.value))]
          .slice(0, MAX_PICK_OTHERS),
    };
  }

  /**
   * What taking an item of the menu by its place is noted as: every
   * such pick, whether or not it is one to ask about by itself. The
   * first item's is blind when blindPick says so; an item further down
   * never is, as blindPick reads the menu from its first item only.
   *
   * @param {string} typed The text at the caret, in lower case.
   * @param {!Array<!MenuItem>} items The menu's items, in its order.
   * @param {number} position The place of the item taken, from 1.
   * @param {!Object<string, number>=} picks The kept picks.
   * @return {?Pick} Null when there is no such item, it is no tag or
   *     the text cannot be typed text; and, for a pick that is not
   *     blind, when the text is the tag itself (nothing was
   *     completed).
   */
  function notedPick(typed, items, position, picks = {}) {
    const item = Number.isInteger(position) ? items[position - 1] : null;
    if (!item || !isTypedText(typed) || !item.type.startsWith('tag') ||
        !isTagName(item.value)) {
      return null;
    }
    const blind = position === 1 ? blindPick(typed, items, picks) : null;
    if (blind) {
      return {...blind, position, blind: true};
    }
    return item.value === typed ? null : {
      typed,
      chosen: item.value,
      position,
      blind: false,
      meant: '',
      others: [],
    };
  }

  /**
   * Rebuilds a list of picks from untrusted data. A pick with no place
   * was noted before picks had one (1.0.0): the first item's, and a
   * blind one. A place that cannot be leaves the pick out.
   *
   * @param {*} raw
   * @return {!Array<!Pick>}
   */
  function sanitizePicks(raw) {
    const last = PICK_POSITIONS[PICK_POSITIONS.length - 1];
    const picks = [];
    let blindPicks = 0;
    for (const pick of Array.isArray(raw) ? raw : []) {
      if (picks.length >= MAX_PICKS || !isRecord(pick) ||
          !isTypedText(pick.typed) || !isTagName(pick.chosen) ||
          !Array.isArray(pick.others)) {
        continue;
      }
      const position = pick.position === undefined ? 1 : pick.position;
      if (!Number.isInteger(position) || position < 1 || position > last) {
        continue;
      }
      const blind = position === 1 && pick.blind !== false;
      if (blind && blindPicks++ >= MAX_BLIND_PICKS) {
        continue;
      }
      picks.push({
        typed: pick.typed,
        chosen: pick.chosen,
        position,
        blind,
        meant: blind && isTagName(pick.meant) ? pick.meant : '',
        others: blind ?
          pick.others.filter(isTagName).slice(0, MAX_PICK_OTHERS) : [],
      });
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
   *     own fetch goes out as the extension: Danbooru's session cookie
   *     (SameSite=Lax; config/initializers/session_store.rb, 3315bd4)
   *     does not go with its edits, so the CSRF check refuses them (403).
   *     The page's own fetch, where the manager hands the page's window
   *     over (Tampermonkey on Firefox for Android has no `content`, seen
   *     2026-12-07), then `content.fetch` (as HighlightImportantTags
   *     found), then the script's own.
   */
  function pageFetch() {
    /* global content */
    const page = pageWindow();
    if (page !== window && typeof page.fetch === 'function') {
      // Made by the page's own JSON: Firefox lets a page read no object
      // of a userscript's.
      return (url, init) =>
        page.fetch(url, page.JSON.parse(JSON.stringify(init)));
    }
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
   * @const {!Map<string, !Pick>} The picks noted on this page in a tag
   * box, by their tags, the oldest first.
   */
  const picked = new Map();

  /**
   * @const {!Map<string, !Pick>} The picks noted on this page in the tag
   * script field, as `picked`. They count while the script holds their
   * tag.
   */
  const scriptPicked = new Map();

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
   * A key went down. Notes the pick when it is Tab in a tag box (or the
   * tag script field) while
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
          !isPickField(box)) {
        return;
      }
      const menu = [...document.querySelectorAll(MENU_SELECTOR)]
          .find(menu => menu.getClientRects().length > 0);
      if (!menu || menu.querySelector(MENU_ACTIVE_SELECTOR)) {
        return;
      }
      notePick(box, menu, 1);
    } catch (error) {
      console.warn('[MTF] autocomplete pick not noted:', error);
    }
  }

  /**
   * An item of an autocomplete menu was clicked or tapped. On a phone
   * there is no Tab, and a tap on the menu's first item is what Tab is
   * on a computer: it is noted as Tab's pick is. So is a tap on one of
   * the next few, which are tapped by their remembered place just the
   * same (Settings.pickPositions says how many). An item further down
   * was picked by looking. Runs in the capture phase on `document`,
   * before the menu's own handler puts the tag in (jQuery UI's menu,
   * Autocomplete's `select`).
   *
   * @param {!Element} item
   */
  function noteTap(item) {
    const menu = item.closest(MENU_SELECTOR);
    const position = menu ?
      [...menu.querySelectorAll(MENU_ITEM_SELECTOR)].indexOf(item) + 1 : 0;
    if (position < 1 || position >
        readSettings(storageOf('localStorage')).pickPositions) {
      return;
    }
    // The menu keeps the focus in its field (jQuery UI's menu cancels
    // its mousedown). With the focus in no field, the page's one tag
    // box; a menu of another field (a card's) is not the tag box's.
    const active = document.activeElement;
    const boxes = document.querySelectorAll(TAG_BOX_SELECTOR);
    const box = isPickField(active) ? active :
      !active?.matches('input, textarea') && boxes.length === 1 ?
        boxes[0] : null;
    if (box) {
      notePick(box, menu, position);
    }
  }

  /**
   * @param {*} field
   * @return {boolean} Whether picks are noted in it: a tag box, or the
   *     tag script field.
   */
  function isPickField(field) {
    return field instanceof HTMLTextAreaElement &&
        field.matches(TAG_BOX_SELECTOR) ||
      field instanceof HTMLInputElement && field.matches(TAG_SCRIPT_SELECTOR);
  }

  /**
   * Notes the autocomplete's pick of an item by its place (notedPick):
   * a tag box's in `picked`, the tag script's in `scriptPicked`.
   *
   * @param {!HTMLTextAreaElement|!HTMLInputElement} box
   * @param {!Element} menu
   * @param {number} position The item's place in the menu, from 1.
   */
  function notePick(box, menu, position) {
    const notes =
        box.matches(TAG_SCRIPT_SELECTOR) ? scriptPicked : picked;
    const pick = notedPick(wordAtCaret(box), readMenu(menu), position,
        loadDict(storageOf('localStorage')).picks);
    if (!pick) {
      return;
    }
    // Once Danbooru has put the tag in: the pick counts when its tag is
    // now the word before the caret. A word with an operator or a
    // category prefix keeps that in front of the tag (`-tag`,
    // `char:tag`) and is not noted.
    setTimeout(() => {
      const before = box.value.slice(0, box.selectionStart);
      const start = before.length - pick.chosen.length - 1;
      if (before.endsWith(`${pick.chosen} `) &&
          (start === 0 || WHITESPACE.test(before[start - 1]))) {
        // A blind pick of the tag stays the one to ask about, however
        // the tag was put in again afterwards.
        if (!pick.blind && notes.get(pick.chosen)?.blind) {
          return;
        }
        notes.delete(pick.chosen);
        notes.set(pick.chosen, pick);
        trimPicks(notes);
      }
    }, 0);
  }

  /**
   * Keeps a list of picks within MAX_BLIND_PICKS blind ones and
   * MAX_PICKS in all, taking out the oldest first. A pick that is not
   * blind goes before any blind one.
   *
   * @param {!Map<string, !Pick>} notes The picks by tag, oldest first.
   */
  function trimPicks(notes) {
    const dropOldest = blind => {
      for (const [tag, pick] of notes) {
        if (pick.blind === blind) {
          notes.delete(tag);
          return true;
        }
      }
      return false;
    };
    const blindCount = () => [...notes.values()].filter(
        pick => pick.blind).length;
    while (blindCount() > MAX_BLIND_PICKS) {
      dropOldest(true);
    }
    while (notes.size > MAX_PICKS && (dropOldest(false) || dropOldest(true))) {
      // Taken out in the condition.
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
      const item = event.target instanceof Element ?
        event.target.closest(MENU_ITEM_SELECTOR) : null;
      if (item) {
        noteTap(item);
        return;
      }
      const button = event.target instanceof Element ?
        event.target.closest(QUICK_EDIT_SUBMIT_SELECTOR) : null;
      const box = button && button.form ?
        button.form.querySelector(TAG_BOX_SELECTOR) : null;
      if (box) {
        correctTagBox(box);
        noteQuickEdit(button.form, box);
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
   * who uploaded it, who is logged in (null when no one), the words of
   * Danbooru's notice and when the post was made (null when the page
   * does not say).
   *
   * @typedef {{
   *   postId: number,
   *   tags: !Array<string>,
   *   uploaderId: ?number,
   *   userId: ?number,
   *   notice: string,
   *   createdAt: ?number,
   * }}
   */
  let PostPage;

  /**
   * The tags the last submit added to the post this page shows.
   *   - An edit: the post's tags that were not there before, when the
   *     note is this post's and at most EDIT_WINDOW_MS old.
   *   - An upload: all its tags, when the note is at most
   *     UPLOAD_WINDOW_MS old and the post is the user's own upload, made
   *     at most UPLOAD_POST_AGE_MS ago (an upload left before Danbooru
   *     answered leaves a note that another of the user's posts must not
   *     take). An upload of a file that is already posted lands on that
   *     post with "Duplicate of post #…" (PostsController#create); its
   *     tags are not this upload's.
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
        page.notice.startsWith('Duplicate of post #') ||
        (page.createdAt !== null &&
            now - page.createdAt > UPLOAD_POST_AGE_MS)) {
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
   *     of an ignored tag nor the tag a kept pick says their text puts
   *     in (keptPickFor).
   */
  function openPicks(picks, dict) {
    return picks.filter(
        pick => !Object.hasOwn(dict.ignored, pick.chosen) &&
            keptPickFor(dict.picks, pick.typed)?.chosen !== pick.chosen);
  }

  /**
   * @param {!Array<!Pick>} picks
   * @return {!Array<string>} The typed texts to look up: those of the
   *     blind picks that can be a tag's name and were not in the menu.
   *     One that is a tag in wide use should have been the menu's
   *     first item.
   */
  function typedToCheck(picks) {
    return [...new Set(picks
        .filter(pick => pick.blind !== false && isTagName(pick.typed) &&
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
   * put them in. The tags that may have been meant: of a blind pick,
   * the tag a kept pick says the text puts in; then those the habits
   * say the text was a slip for (slipCandidates), of any pick; then
   * those the lookup found (lookedUp); then, of a blind pick, the typed
   * text itself when it is a large tag, then the menu's other tags that
   * match it. Those on the post already are
   * left out (both were meant), and with none left there is nothing to
   * ask. A pick the habits trust (isTrusted) asks nothing.
   *
   * @param {!Array<string>} added
   * @param {!Array<string>} postTags All the post's tags.
   * @param {!Array<!Pick>} picks The submit's picks.
   * @param {!Dict} dict
   * @param {!Set<string>} largeTags The typed texts that are large
   *     tags (largeTagsIn).
   * @param {?Habits=} habits The typing habits; none when null.
   * @param {function(string): ?{postCount: number}=} infoOf What is
   *     known of an added tag; a slip is looked for only when its posts
   *     are.
   * @param {!Map<string, !Array<string>>=} lookedUp The tags the
   *     lookup asks about (startSlipLookups), by pickKey.
   * @return {!Array<!PickQuestion>}
   */
  function findPicked(added, postTags, picks, dict, largeTags,
      habits = null, infoOf = () => null, lookedUp = new Map()) {
    const isAdded = new Set(added);
    const onPost = new Set(postTags);
    const questions = new Map();
    for (const pick of openPicks(picks, dict)) {
      const {typed, chosen} = pick;
      if (!isAdded.has(chosen) || isTrusted(pick, habits)) {
        continue;
      }
      const blind = pick.blind !== false;
      const slips = habits ? slipCandidates(
          pick, habits, onPost, infoOf(chosen)?.postCount ?? null) : [];
      const candidates = [
        ...(blind && pick.meant ? [pick.meant] : []),
        ...slips,
        ...(lookedUp.get(pickKey(typed, chosen)) ?? []),
        ...(blind && largeTags.has(typed) ? [typed] : []),
        ...(blind ? pick.others : []),
      ].filter(
          (name, index, all) => name !== chosen && !onPost.has(name) &&
              all.indexOf(name) === index);
      if (candidates.length > 0) {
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
      'only': 'name,post_count,is_deprecated,category',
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
      'only': 'name,post_count,category',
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
   *     use: the tag of exactly that name (searchable.rb at 3315bd4).
   *     Tag.search's name_or_alias_matches gives the tag and the tag an
   *     alias leads to in one answer, but took 1.5 to 2 seconds on the
   *     site where this and aliasCheckPath took 0.2 each (2026-12-07).
   */
  function tagCheckPath(name) {
    const params = new URLSearchParams({
      'search[name]': name,
      'only': 'name,post_count,is_deprecated',
      'limit': '1',
    });
    return `/tags.json?${params}`;
  }

  /**
   * @param {string} name
   * @return {string} The request that gives the tag `name` is an alias
   *     of, when Danbooru has such an alias in force, as tagCheckPath
   *     gives a tag (checked on the site 2026-12-07).
   */
  function aliasCheckPath(name) {
    const params = new URLSearchParams({
      'search[antecedent_name]': name,
      'search[status]': 'active',
      'only': 'consequent_tag[name,post_count,is_deprecated]',
      'limit': '1',
    });
    return `/tag_aliases.json?${params}`;
  }

  /**
   * Reads tagCheckPath's answer, or the tags of aliasCheckPath's.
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
    return postCount === 1 ? 'new tag, 1 post' : `${postCount} posts`;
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
    const created = Date.parse(
        document.querySelector(CREATED_SELECTOR)?.getAttribute('datetime') ??
        '');
    return {
      postId,
      tags: splitTags(post.dataset.tags),
      uploaderId: idOf(post.dataset.uploaderId),
      userId: idOf(document.body.dataset.currentUserId),
      notice: notice ? notice.textContent.trim() : '',
      createdAt: Number.isFinite(created) ? created : null,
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
   * On a post's page: asks again what was not answered when the page
   * was left (askAgain), then asks about the tags the last submit
   * added. The note is taken on every page, so one that is not used
   * here is gone.
   * When the typed text of an autocomplete pick may be a tag itself,
   * or a pick may be a slip the habits do not know (startSlipLookups),
   * Danbooru is asked first, and the cards come after its answers.
   */
  function detectOnLoad() {
    const pending = takePending(storageOf('sessionStorage'));
    const page = readPostPage();
    if (!page) {
      return;
    }
    let again = new Set();
    // Held questions that cannot be read stop no card.
    try {
      again = askAgain(page);
    } catch (error) {
      console.warn('[MTF] held questions not asked:', error);
    }
    const added = addedTags(pending, page, Date.now())
        .filter(tag => !again.has(tag));
    if (added.length === 0) {
      return;
    }
    const tags = readTagList();
    if (tags.size === 0) {
      console.warn('[MTF] the post\'s tag list was not found');
      return;
    }
    for (const [name, {category}] of tags) {
      tagCategories.set(name, category);
    }
    const infoOf = tag => tags.get(tag) ?? null;
    const habits = pending.picks.filter(pick => added.includes(pick.chosen));
    // Read only for a save with picks to check or count.
    const record = habits.length > 0 ? readHabits() : null;
    const dict = loadDict(storageOf('localStorage'));
    const picks = openPicks(habits, dict);
    let lookups = null;
    if (habits.length > 0) {
      // A lookup that cannot start stops no card.
      try {
        lookups = startSlipLookups({
          tags, picks, record,
          watched: new Set(findWatched(added, page.tags, dict)
              .map(watch => watch.tag)),
        });
      } catch (error) {
        console.warn('[MTF] slip lookup failed:', error);
      }
    }
    const names =
        typedToCheck(picks.filter(pick => !isTrusted(pick, record)));
    // The picks counted already, the page left before the answers.
    const early = new Set();
    // The tags whose questions were held when the page was left before
    // the answers.
    const heldOnLeave = new Set();
    // A pick whose lookup gave no answer is no habit yet: it is looked
    // up again the next time. A question held on leaving that is held
    // no longer was answered on another copy of the page, while this
    // one waited in the back/forward cache: it is not asked here.
    const ask = (largeTags, counted, slips = NO_SLIPS) => {
      const still = heldOnLeave.size > 0 ? heldTagsOf(page.postId) : null;
      const gone = new Set(
          [...heldOnLeave].filter(tag => !still.has(tag)));
      askAbout(
          page.postId, added.filter(tag => !gone.has(tag)), page.tags,
          infoOf, {
            picks, largeTags, record, slips: slips.asks,
            habits: counted.filter(pick => !early.has(pick) &&
                !gone.has(pick.chosen) &&
                !slips.unanswered.has(pickKey(pick.typed, pick.chosen))),
          });
    };
    if (names.length === 0 && !lookups) {
      ask(new Set(), habits);
      return;
    }
    // Left while the answers are awaited: the picks of the tags that
    // wait for none, and that no card would ask about, count now, and
    // the questions that wait for none are held.
    const awaited = new Set([
      ...(lookups?.tags ?? []),
      ...picks.filter(pick => names.includes(pick.typed))
          .map(pick => pick.chosen),
    ]);
    const leave = () => {
      const questions =
          questionsAbout(added, page.tags, infoOf, {picks, record});
      const asked = new Set(questions.map(question => question.tag));
      const counted = habits.filter(pick => !early.has(pick) &&
          !awaited.has(pick.chosen) && !asked.has(pick.chosen));
      for (const pick of counted) {
        early.add(pick);
      }
      recordHabitsSoon(counted);
      flushHabits();
      // Once: a page left again must not put back what another copy
      // of it answered meanwhile.
      const held = questions
          .filter(question => !awaited.has(question.tag) &&
              !heldOnLeave.has(question.tag))
          .map(question => ({
            ...question,
            picks: habits.filter(pick => pick.chosen === question.tag),
          }));
      if (holdQuestions(page.postId, held)) {
        for (const {tag} of held) {
          heldOnLeave.add(tag);
        }
      }
    };
    window.addEventListener('pagehide', leave);
    // A failed lookup of the typed texts leaves the menu's own tags to
    // ask about, and counts no habit (but those of a page left before).
    const large = names.length === 0 ? {status: 200, data: []} :
      requestJson(largeTagsPath(names));
    Promise.all([large, lookups?.answers ?? NO_SLIPS]).then(
        ([{status, data}, slips]) => {
          window.removeEventListener('pagehide', leave);
          ask(largeTagsIn(status === 200 ? data : [], names),
              status === 200 ? habits : [], slips);
        }).catch(error => console.warn('[MTF] detection failed:', error));
  }

  // --- SLIP LOOKUP ---

  /**
   * @const {{asks: !Map<string, !Array<string>>,
   *     unanswered: !Set<string>}} A save with nothing looked up.
   */
  const NO_SLIPS = {asks: new Map(), unanswered: new Set()};

  /**
   * @const {!Set<string>} The verdicts that are an answer: the pick was
   * looked up, and asks or does not.
   */
  const SLIP_ANSWERS = new Set(['ask', 'none', 'ratio']);

  /**
   * What the lookup found of a pick (TASK.md 5.4): `verdict` is `ask`, or
   * why not: `none` (no candidate), `ratio` (none common enough),
   * `unknown` (the picked tag's count not known), `budget` (no requests
   * left), `failed` (a request failed), `left` (not looked up, or not
   * yet); `asks` the tags its card asks about.
   *
   * @typedef {{verdict: string, asks: !Array<string>}}
   */
  let SlipAnswer;

  /** @const {number} How long Danbooru keeps a count (PostQuery). */
  const COUNT_CACHE_MS = 5 * 60 * 1000;

  /**
   * @param {*} raw The pairs counted, as stored: `context tag` → when.
   * @param {number} now
   * @return {!Object<string, number>} Those counted in the last
   *     COUNT_CACHE_MS: Danbooru may answer them from its cache, from
   *     before this post had the tag.
   */
  function recentCounts(raw, now) {
    return Object.fromEntries(Object.entries(isRecord(raw) ? raw : {})
        .filter(([, at]) => Number.isFinite(at) && at <= now &&
            now - at < COUNT_CACHE_MS));
  }

  /**
   * @return {!Object<string, number>} recentCounts of the manager's
   *     storage; none without it.
   */
  function readRecentCounts() {
    try {
      return recentCounts(GM_getValue(SLIP_COUNTS_KEY, null), Date.now());
    } catch (error) {
      return {};
    }
  }

  /**
   * @param {string} pair A context and a picked tag, counted now. A pair
   *     counted already keeps its time: a count Danbooru answered from
   *     its cache does not keep the cache longer.
   */
  function noteCount(pair) {
    try {
      GM_setValue(SLIP_COUNTS_KEY,
          {[pair]: Date.now(), ...readRecentCounts()});
    } catch (error) {
      // Not kept: a count of the pair in the next 5 minutes is taken
      // one lower, as if Danbooru had counted again.
    }
  }

  /** Deletes the log of the 1.1.0 test builds, if it is there. */
  function dropTrialLog() {
    try {
      if (GM_getValue(TRIAL_LOG_KEY, null) !== null) {
        GM_deleteValue(TRIAL_LOG_KEY);
      }
    } catch (error) {
      // No manager's storage, nor a log in it.
    }
  }

  /**
   * @param {string} char
   * @return {string} The character as itself in a POSIX ERE (Danbooru
   *     reads `name_regex` as one: Searchable's where_regex, flag `e`;
   *     5f682e5): a letter, digit or `_` as it is, any other after `\`.
   */
  function regexLiteral(char) {
    return /^[a-z0-9_]$/.test(char) ? char : `\\${char}`;
  }

  /**
   * @param {!Array<string>} chars Characters for one place.
   * @return {string} An ERE matching any one of them: the letters,
   *     digits and `_` in brackets, any other as an escaped alternative
   *     (so no `[.`, `[:` or `[=` can start a bracket's special form).
   */
  function placeOf(chars) {
    const plain = chars.filter(char => /^[a-z0-9_]$/.test(char)).sort();
    const others = chars.filter(char => !/^[a-z0-9_]$/.test(char)).sort()
        .map(regexLiteral);
    const bracket = plain.length === 0 ? [] :
      plain.length === 1 ? plain : [`[${plain.join('')}]`];
    const parts = [...bracket, ...others];
    return parts.length === 1 ? parts[0] : `(${parts.join('|')})`;
  }

  /**
   * @param {string} typed
   * @return {?string} The regex for the tags whose names start with the
   *     text one key off (`batsub`: `^([bghjnv]atsub|b[qswz]tsub|…)`),
   *     over its first LOOKUP_REGEX_CHARS characters; null when no
   *     character has a neighbour. Characters a tag cannot have (`*`,
   *     `,`) are left out.
   */
  function slipRegex(typed) {
    const chars = [...typed.slice(0, LOOKUP_REGEX_CHARS)];
    const literal = regexLiteral;
    const branches = [];
    chars.forEach((char, at) => {
      const near = [...keyNeighbours().get(char) ?? []]
          .filter(other => other !== '*' && other !== ',');
      if (near.length === 0) {
        return;
      }
      const place = placeOf(near);
      branches.push(chars.slice(0, at).map(literal).join('') + place +
          chars.slice(at + 1).map(literal).join(''));
    });
    return branches.length === 0 ? null : `^(${branches.join('|')})`;
  }

  /**
   * @param {string} regex slipRegex's.
   * @return {string} The request for the tags it matches, most posts
   *     first (Searchable's `name_regex`; checked on the site
   *     2026-12-10: 0.23–0.25 s).
   */
  function slipSearchPath(regex) {
    const params = new URLSearchParams({
      'search[name_regex]': regex,
      'search[hide_empty]': 'true',
      'search[is_deprecated]': 'false',
      'search[order]': 'count',
      'only': 'name,post_count,category',
      'limit': '20',
    });
    return `/tags.json?${params}`;
  }

  /**
   * @param {string} context
   * @param {string} tag
   * @return {string} The request for the posts with both tags: an exact
   *     count, cached 5 minutes by Danbooru, null when it timed out
   *     (counts_controller.rb, PostQuery#fast_count; 5f682e5).
   */
  function countPath(context, tag) {
    return `/counts/posts.json?${new URLSearchParams(
        {'tags': `${context} ${tag}`})}`;
  }

  /**
   * @param {*} data /counts/posts.json's answer.
   * @return {?number} The count; null when Danbooru gave none.
   */
  function countIn(data) {
    const count = isRecord(data) && isRecord(data.counts) ?
      data.counts.posts : null;
    return Number.isSafeInteger(count) && count >= 0 ? count : null;
  }

  /**
   * @param {*} rows The search's answer.
   * @param {!Pick} pick
   * @param {!Set<string>} onPost
   * @return {!Array<{name: string, postCount: number, category: number}>}
   *     The SLIP_VERIFY tags with the most posts that may have been
   *     meant: not the picked one, not on the post, on more than
   *     LOW_COUNT_MAX posts, and not one the menu may have listed for
   *     the text.
   */
  function lookupCandidates(rows, pick, onPost) {
    return (Array.isArray(rows) ? rows : [])
        .filter(row => isRecord(row) && isTagName(row.name) &&
            Number.isSafeInteger(row.post_count) &&
            row.post_count > LOW_COUNT_MAX && row.name !== pick.chosen &&
            !onPost.has(row.name) && !menuMayList(row.name, pick.typed))
        .map(row => ({name: row.name, postCount: row.post_count,
          category: Number.isInteger(row.category) ? row.category : -1}))
        .sort((a, b) => b.postCount - a.postCount)
        .slice(0, SLIP_VERIFY);
  }

  /**
   * @param {!Map<string, {category: number, postCount: number}>} tags
   *     The post's tag list.
   * @param {string} chosen The picked tag, never its own context.
   * @return {!Array<string>} The contexts to count with, in turn: the
   *     copyright tag with the most posts (not `original`), then the
   *     character tag with the most posts.
   */
  function contextTags(tags, chosen) {
    const top = category => {
      let best = null;
      for (const [name, info] of tags) {
        if (info.category === category && name !== chosen &&
            name !== 'original' &&
            (!best || info.postCount > best.postCount)) {
          best = {name, postCount: info.postCount};
        }
      }
      return best ? [best.name] : [];
    };
    return [...top(COPYRIGHT_CATEGORY), ...top(CHARACTER_CATEGORY)];
  }

  /**
   * One context's answer: the candidates whose (count + 1) is
   * SLIP_CONTEXT_RATIO times the picked tag's (count + 1). The context
   * decides when any count known is SLIP_CONTEXT_MIN or more, or when
   * the picked tag's count is not known (then nothing is asked).
   *
   * @param {?number} chosen The picked tag's count.
   * @param {!Object<string, ?number>} counts The candidates'.
   * @return {{decided: boolean, asks: !Array<string>}}
   */
  function judgeContext(chosen, counts) {
    if (chosen === null) {
      return {decided: true, asks: []};
    }
    const known = Object.entries(counts).filter(([, count]) => count !== null);
    const asks = known
        .filter(([, count]) => (count + 1) / (chosen + 1) >= SLIP_CONTEXT_RATIO)
        .map(([name]) => name);
    const decided = chosen >= SLIP_CONTEXT_MIN ||
        known.some(([, count]) => count >= SLIP_CONTEXT_MIN);
    return {decided, asks};
  }

  /**
   * @param {number} postCount The picked tag's posts, this post left out.
   * @param {!Array<{name: string, postCount: number}>} candidates
   * @return {!Array<string>} Those with no context to tell: on
   *     SLIP_WIDE_RATIO times the picked tag's posts or more.
   */
  function wideAsks(postCount, candidates) {
    return candidates
        .filter(({postCount: posts}) =>
          posts / Math.max(1, postCount) >= SLIP_WIDE_RATIO)
        .map(({name}) => name);
  }

  /**
   * The picks of a save the lookup checks, the smallest tag first: a
   * text of LOOKUP_TYPED_MIN letters or more that is no pattern (`*`),
   * abbreviation (`/`) or text no tag's name starts with (`-`, `~`, a
   * category's `artist:`), that put in a tag on SLIP_SMALL_MAX posts or
   * fewer, not a trusted pick (isTrusted), nor one of a habit's tag or a
   * slip the habits found, nor of a tag a watch pair asks about. A kept
   * pick's or an ignored tag's are not here (openPicks).
   *
   * @param {!Array<!Pick>} picks Those of added tags, still open.
   * @param {function(string): ?{category: number, postCount: number}}
   *     infoOf
   * @param {?Habits} record
   * @param {!Set<string>} onPost
   * @param {!Set<string>} watched
   * @return {!Array<!Pick>}
   */
  function lookupPicks(picks, infoOf, record, onPost, watched) {
    const usual = record ? habitsToOffer(record).usual : new Set();
    const looked = new Map();
    for (const pick of picks) {
      const {typed, chosen} = pick;
      const postCount = infoOf(chosen)?.postCount ?? null;
      const prefix = /^([a-z]+):/.exec(typed);
      const typedOk = isTypedText(typed) && !typed.includes('*') &&
          !typed.startsWith('/') && typed.length >= LOOKUP_TYPED_MIN &&
          !/^[-~_`%(){}[\]]/.test(typed) &&
          !(prefix && CATEGORY_PREFIXES.has(prefix[1]));
      if (typedOk && postCount !== null && postCount <= SLIP_SMALL_MAX &&
          !isTrusted(pick, record) && !usual.has(chosen) &&
          !(record && slipCandidates(pick, record, onPost, postCount)
              .length > 0) &&
          !watched.has(chosen)) {
        looked.set(pickKey(typed, chosen), pick);
      }
    }
    const postsOf = pick => infoOf(pick.chosen).postCount;
    return [...looked.values()].sort((a, b) => postsOf(a) - postsOf(b));
  }

  /**
   * Looks up the picks of a save, one after another, and fills in their
   * answers. The counts are of posts with this post among them, so the
   * picked tag's is taken one lower, unless the pair was counted in the
   * last 5 minutes (Danbooru's cache may answer from before). A failed
   * request ends the save's lookups, and so does `stopped`: no request
   * is sent once the cards no longer wait.
   *
   * @param {!Map<string, {category: number, postCount: number}>} tags
   * @param {!Array<!Pick>} picks
   * @param {!Array<!SlipAnswer>} answers Theirs, in the same order, all
   *     `left`.
   * @param {{recent: !Set<string>, counted: function(string),
   *     stopped: function(): boolean}} how `recent`: the pairs of
   *     context and picked tag counted in the last 5 minutes; `counted`
   *     is told each pair counted now.
   * @return {!Promise}
   */
  async function lookUpSlips(tags, picks, answers, how) {
    const {recent, counted, stopped} = how;
    const onPost = new Set(tags.keys());
    const fail = from => {
      for (const answer of answers.slice(from)) {
        answer.verdict = 'failed';
      }
    };
    let budget = SLIP_COUNT_BUDGET;
    let searches = 0;
    for (const [index, pick] of picks.entries()) {
      const answer = answers[index];
      if (stopped()) {
        return;
      }
      // A pick with a candidate costs two counts at the least.
      if (searches >= SLIP_SEARCH_MAX || budget < 2) {
        answer.verdict = 'budget';
        continue;
      }
      const regex = slipRegex(pick.typed);
      let rows = [];
      if (regex !== null) {
        searches++;
        const search = await requestJson(slipSearchPath(regex));
        if (search.status !== 200) {
          fail(index);
          return;
        }
        rows = search.data;
      }
      const candidates = lookupCandidates(rows, pick, onPost);
      if (candidates.length === 0) {
        answer.verdict = 'none';
        continue;
      }
      let cut = false;
      let contexts = 0;
      for (const context of contextTags(tags, pick.chosen)) {
        const names = [pick.chosen, ...candidates.map(({name}) => name)];
        if (budget < names.length) {
          cut = true;
          break;
        }
        if (stopped()) {
          return;
        }
        budget -= names.length;
        const replies = await Promise.all(
            names.map(name => requestJson(countPath(context, name))));
        if (replies.some(({status}) => status !== 200)) {
          fail(index);
          return;
        }
        contexts++;
        const pair = `${context} ${pick.chosen}`;
        const own = recent.has(pair) ? 0 : 1;
        counted(pair);
        const [chosen, ...others] = replies.map(({data}) => countIn(data));
        const {decided, asks} = judgeContext(
            chosen === null ? null : Math.max(0, chosen - own),
            Object.fromEntries(
                others.map((count, at) => [names[at + 1], count])));
        if (decided) {
          answer.asks = asks;
          answer.verdict = asks.length > 0 ? 'ask' :
            chosen === null ? 'unknown' : 'ratio';
          break;
        }
      }
      if (answer.verdict !== 'left') {
        continue;
      }
      if (cut && contexts === 0) {
        answer.verdict = 'budget';
      } else {
        // No context to tell: the post counts alone.
        answer.asks =
            wideAsks(tags.get(pick.chosen).postCount - 1, candidates);
        answer.verdict = answer.asks.length > 0 ? 'ask' : 'ratio';
      }
    }
  }

  /**
   * On a post's page after a save with picks of added tags: looks up
   * those the habits say nothing about (lookupPicks, lookUpSlips), for
   * the cards, for SLIP_WAIT_MS at the longest.
   *
   * @param {{tags: !Map<string, {category: number, postCount: number}>,
   *     picks: !Array<!Pick>, record: ?Habits,
   *     watched: !Set<string>}} save The picks of added tags still open.
   * @return {?{tags: !Set<string>,
   *     answers: !Promise<{asks: !Map<string, !Array<string>>,
   *         unanswered: !Set<string>}>}} Null with nothing to look up.
   *     Else `tags`, the picked tags looked up, and `answers`: when the
   *     lookups end or after SLIP_WAIT_MS, by pickKey, the tags to ask
   *     about, and the picks with no answer (a request failed or was
   *     not sent, a count not known, not looked up in time). Never
   *     rejected.
   */
  function startSlipLookups(save) {
    const {tags, record, watched} = save;
    dropTrialLog();
    const picks = lookupPicks(save.picks, tag => tags.get(tag) ?? null,
        record, new Set(tags.keys()), watched);
    if (picks.length === 0) {
      return null;
    }
    const answers = picks.map(() => ({verdict: 'left', asks: []}));
    let stopped = false;
    let timer = 0;
    const done = lookUpSlips(tags, picks, answers, {
      recent: new Set(Object.keys(readRecentCounts())),
      counted: noteCount,
      stopped: () => stopped,
    }).catch(error => console.warn('[MTF] slip lookup failed:', error));
    const late = new Promise(resolve => {
      timer = setTimeout(resolve, SLIP_WAIT_MS);
    });
    const ready = Promise.race([done, late]).then(() => {
      stopped = true;
      clearTimeout(timer);
      const asks = new Map();
      const unanswered = new Set();
      for (const [index, answer] of answers.entries()) {
        const key = pickKey(picks[index].typed, picks[index].chosen);
        if (answer.verdict === 'ask') {
          asks.set(key, answer.asks);
        } else if (!SLIP_ANSWERS.has(answer.verdict)) {
          unanswered.add(key);
        }
      }
      return {asks, unanswered};
    });
    return {tags: new Set(picks.map(pick => pick.chosen)), answers: ready};
  }

  // --- POST LISTS ---

  /**
   * @const {!Map<number, !Pending>} The quick edits sent from this page,
   * by their posts, until the post's preview shows the new tags.
   */
  const quickEdits = new Map();

  /**
   * Quick edit's Update was clicked: notes what was sent, for the
   * preview that changes next, as a submit's note is for the page that
   * opens next. The picks of the box go with it.
   *
   * @param {!HTMLFormElement} form
   * @param {!HTMLTextAreaElement} box
   */
  function noteQuickEdit(form, box) {
    const postId = idOf(form.dataset.postId);
    const old = form.querySelector(OLD_TAGS_SELECTOR);
    const note = postId === null ? null : makePending({
      isUpload: false,
      postId,
      oldTagString: old ? old.value : null,
      text: box.value,
      picks: [...picked.values()],
    }, Date.now());
    picked.clear();
    if (note) {
      quickEdits.set(postId, note);
    }
  }

  /**
   * @param {!Storage} storage
   * @return {!Array<string>} The keys of the tag scripts Danbooru keeps.
   */
  function tagScriptKeys(storage) {
    const keys = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key && TAG_SCRIPT_KEY.test(key)) {
        keys.push(key);
      }
    }
    return keys;
  }

  /**
   * @param {?Storage} storage
   * @return {string} The key of the tag script in use.
   */
  function tagScriptKey(storage) {
    try {
      return `tag-script-${storage?.getItem(TAG_SCRIPT_ID_KEY) ?? '1'}`;
    } catch (error) {
      return 'tag-script-1';
    }
  }

  /**
   * @param {?Storage} storage
   * @return {string} The tag script in use: what a click in tag script
   *     mode sends.
   */
  function readTagScript(storage) {
    try {
      return storage?.getItem(tagScriptKey(storage)) ?? '';
    } catch (error) {
      return '';
    }
  }

  /**
   * Rewrites the stored tag scripts, and the field, which shows the one
   * in use.
   *
   * @param {function(string): {text: string, used: !Array<string>}}
   *     rewrite replaceTypos with the pairs to apply.
   * @param {boolean} inUseOnly Whether only the tag script in use
   *     changes, not those kept for later; the field then changes while
   *     it has the focus too (its own blur corrects it otherwise).
   * @return {!Array<string>} The pairs' first tags that were found.
   */
  function rewriteTagScripts(rewrite, inUseOnly) {
    const storage = storageOf('localStorage');
    const used = new Set();
    try {
      const keys = !storage ? [] :
        inUseOnly ? [tagScriptKey(storage)] : tagScriptKeys(storage);
      for (const key of keys) {
        if (storage.getItem(key) === null) {
          continue;
        }
        const old = storage.getItem(key) ?? '';
        const {text, used: found} = rewrite(old);
        if (text !== old) {
          storage.setItem(key, text);
          found.forEach(tag => used.add(tag));
        }
      }
      const field = document.querySelector(TAG_SCRIPT_SELECTOR);
      if (field && (inUseOnly || field !== document.activeElement)) {
        const {text, used: found} = rewrite(field.value);
        if (text !== field.value) {
          field.value = text;
          found.forEach(tag => used.add(tag));
        }
      }
    } catch (error) {
      console.warn('[MTF] tag scripts not corrected:', error);
    }
    return [...used];
  }

  /**
   * Replaces the remembered typos in the tag scripts, as correctTagBox
   * does in a tag box: the script then sends the correct tags, however
   * many posts it is used on.
   */
  function correctTagScripts() {
    const storage = storageOf('localStorage');
    const typos = loadDict(storage).typos;
    if (!storage || Object.keys(typos).length === 0) {
      return;
    }
    const used =
        rewriteTagScripts(text => replaceTypos(text, typos), false);
    if (used.length > 0) {
      updateDict(storage, dict => noteUses(dict, used, Date.now()));
      console.debug('[MTF] corrected the tag script:', used.join(', '));
    }
  }

  /** @type {number} The timer of correctTagScripts after a change. */
  let scriptTimer = 0;

  /** Corrects the tag scripts soon: the typo pairs changed. */
  function scheduleScriptCorrection() {
    if (scriptTimer === 0) {
      scriptTimer = setTimeout(() => {
        scriptTimer = 0;
        correctTagScripts();
      }, 0);
    }
  }

  /**
   * The tag script field is losing the focus. Runs in the capture phase
   * on `document`, so before Danbooru's handler on the field stores it.
   *
   * @param {!Event} event
   */
  function onScriptBlur(event) {
    try {
      const field = event.target;
      if (!(field instanceof HTMLInputElement) ||
          !field.matches(TAG_SCRIPT_SELECTOR)) {
        return;
      }
      const storage = storageOf('localStorage');
      const {text, used} =
          replaceTypos(field.value, loadDict(storage).typos);
      if (used.length > 0) {
        field.value = text;
        updateDict(storage, dict => noteUses(dict, used, Date.now()));
      }
    } catch (error) {
      console.warn('[MTF] tag script not corrected:', error);
    }
  }

  /**
   * From a card: puts one tag in place of another in the tag script in
   * use. The scripts kept for later stay: a watched or picked tag is a
   * real tag, which another script may hold on purpose (a typo pair
   * corrects them all, correctTagScripts).
   *
   * @param {string} wrong
   * @param {string} right
   */
  function swapInTagScripts(wrong, right) {
    const pair = Object.create(null);
    pair[wrong] = {to: right};
    rewriteTagScripts(text => replaceTypos(text, pair), true);
  }

  /**
   * @const {!WeakMap<!Element, string>} The tags this script gave a
   * preview, which are no edit to ask about.
   */
  const ownTagWrites = new WeakMap();

  /**
   * Gives a post's preview the post's tags after a fix, as Danbooru does
   * after an edit, so that quick edit starts from them.
   *
   * @param {number} postId
   * @param {string} tagString
   */
  function showPreviewTags(postId, tagString) {
    if (typeof tagString !== 'string') {
      return;
    }
    for (const preview of document.querySelectorAll(PREVIEW_SELECTOR)) {
      if (idOf(preview.dataset.id) === postId) {
        ownTagWrites.set(preview, tagString);
        preview.setAttribute('data-tags', tagString);
        try {
          // jQuery keeps what it read of data-tags (open_edit).
          pageWindow().jQuery?.(preview).removeData('tags');
        } catch (error) {
          // No jQuery: nothing kept.
        }
      }
    }
  }

  /**
   * An edit seen on a post list, until it is asked about.
   *
   * @typedef {{
   *   old: !Set<string>,
   *   tags: !Array<string>,
   *   explicit: !Set<string>,
   *   picks: !Array<!Pick>,
   *   script: boolean,
   * }}
   */
  let ListChange;

  /** @const {!Map<number, !ListChange>} The edits not asked about yet. */
  const listChanges = new Map();

  /** @type {number} The timer of askAboutList. */
  let listTimer = 0;

  /**
   * A question on a post list: one for each tag, whatever number of
   * posts it went on. `make` is its card's maker while it waits.
   *
   * `habits` are the picks of its tag that its card counts when it is
   * answered without a fix: more join with the posts.
   *
   * @typedef {{
   *   target: !CardTarget,
   *   make: function(): !HTMLElement,
   *   card: ?HTMLElement,
   *   habits: !Array<!Pick>,
   * }}
   */
  let ListQuestion;

  /** @const {!Map<string, !ListQuestion>} The questions of this page. */
  const listQuestions = new Map();

  /**
   * @const {!Map<string, {category: number, postCount: number}>} The
   * tags Danbooru answered for on this page that cannot be typos: not
   * general, or on more posts than a typo has. They are not looked up
   * again, however many posts the tag script puts them on.
   */
  const settledTags = new Map();

  /**
   * @param {!ListQuestion} question
   * @return {boolean} Whether it was answered or closed: its tag is not
   *     asked about again on this page.
   */
  function isAnswered(question) {
    return question.target.done || (question.card ?
      !question.card.isConnected : !waiting.includes(question.make));
  }

  /**
   * @param {!ListQuestion} question
   * @param {number} postId A post the tag went on too.
   * @param {boolean} script Whether the tag script put it there.
   */
  function joinQuestion(question, postId, script) {
    const {target} = question;
    if (!target.posts.includes(postId)) {
      target.posts.push(postId);
    }
    target.script ||= script;
    target.joined();
    toasts?.render();
  }

  /**
   * @param {number} postId
   * @return {?{explicit: !Array<string>, picks: !Array<!Pick>,
   *     script: boolean}} What made the post's preview change: the tag
   *     script, in tag script mode, or a quick edit sent from this
   *     page; null for anything else.
   */
  function sourceOfChange(postId) {
    const quick = quickEdits.get(postId);
    quickEdits.delete(postId);
    if (document.body.dataset.modeMenu === 'tag-script') {
      const script = readTagScript(storageOf('localStorage'));
      const words = new Set(splitTags(script));
      return {
        explicit: explicitNames(script),
        picks: [...scriptPicked.values()]
            .filter(pick => words.has(pick.chosen)),
        script: true,
      };
    }
    if (quick && quick.kind === 'edit' &&
        Date.now() - quick.at <= EDIT_WINDOW_MS) {
      return {explicit: quick.explicit, picks: quick.picks, script: false};
    }
    return null;
  }

  /**
   * A preview took new tags: notes the edit, to ask about with those
   * that come close after it.
   *
   * @param {number} postId
   * @param {string} oldTagString
   * @param {string} tagString
   */
  function notePreviewChange(postId, oldTagString, tagString) {
    const known = listChanges.get(postId);
    if (known) {
      known.tags = splitTags(tagString);
    } else {
      const source = sourceOfChange(postId);
      if (!source) {
        return;
      }
      listChanges.set(postId, {
        old: new Set(splitTags(oldTagString)),
        tags: splitTags(tagString),
        explicit: new Set(source.explicit),
        picks: source.picks,
        script: source.script,
      });
    }
    // From the first edit, not the last: clicks that keep coming do
    // not hold the question back.
    if (listTimer === 0) {
      listTimer = setTimeout(askAboutListNow, LIST_BATCH_MS);
    }
  }

  /**
   * Asks about the edits seen so far, without waiting for more. The
   * posts of a tag with an open question have joined it when this
   * returns.
   */
  function askAboutListNow() {
    clearTimeout(listTimer);
    listTimer = 0;
    if (listChanges.size > 0) {
      askAboutList().catch(
          error => console.warn('[MTF] detection failed:', error));
    }
  }

  /**
   * @const {!Set<string>} The tag script's picks (pickKey) counted as
   * habits on this page, or given to a card to count: once, however
   * many posts the script goes on.
   */
  const scriptHabits = new Set();

  /**
   * @param {!Array<string>} names
   * @param {function()=} onFail Called when Danbooru gave no answer.
   * @return {!Promise<!Map<string, {category: number, postCount: number}>>}
   *     The category and post count of those of the tags Danbooru
   *     answered for, MAX_CATEGORY_NAMES at a time.
   */
  async function lookUpTags(names, onFail = () => {}) {
    const info = new Map();
    for (let at = 0; at < names.length; at += MAX_CATEGORY_NAMES) {
      const params = new URLSearchParams({
        'search[name_space]': names.slice(at, at + MAX_CATEGORY_NAMES)
            .join(' '),
        'only': 'name,post_count,category',
        'limit': '1000',
      });
      const {status, data} = await requestJson(`/tags.json?${params}`);
      if (status !== 200 || !Array.isArray(data)) {
        onFail();
        continue;
      }
      noteCategories(data);
      for (const row of data) {
        if (isRecord(row) && isTagName(row.name) &&
            Number.isInteger(row.category) &&
            Number.isSafeInteger(row.post_count)) {
          info.set(row.name,
              {category: row.category, postCount: row.post_count});
        }
      }
    }
    return info;
  }

  /**
   * Asks about the edits seen on a post list, as askAbout does on a
   * post's page, with one card for each tag: a tag that went on more
   * posts makes one card for them all, and a tag already asked about on
   * this page adds its posts to that card while it is open, and asks
   * nothing once it was answered. A tag counts its posts as if it went
   * on one post only, so that a typo the tag script put on many posts
   * is still a tag with few.
   */
  async function askAboutList() {
    const edits = [];
    for (const [postId, change] of listChanges) {
      const added = change.tags.filter(
          tag => !change.old.has(tag) && !change.explicit.has(tag));
      if (added.length > 0) {
        edits.push({postId, ...change, added});
      }
    }
    listChanges.clear();
    const fresh = edits.map(edit => ({...edit, added: edit.added.filter(
        tag => !addToQuestion(tag, edit.postId, edit.script))}))
        .filter(edit => edit.added.length > 0);
    if (fresh.length === 0) {
      placeHabits(batchHabits(edits), new Map());
      return;
    }
    const dict = loadDict(storageOf('localStorage'));
    const record = fresh.some(edit => edit.picks.some(
        pick => edit.added.includes(pick.chosen))) ? readHabits() : null;
    const typed = typedToCheck(openPicks(fresh.flatMap(edit => edit.picks
        .filter(pick => edit.added.includes(pick.chosen))), dict)
        .filter(pick => !isTrusted(pick, record)));
    // A failed lookup counts no habit of the batch.
    let failed = false;
    const [info, largeTags] = await Promise.all([
      lookUpTags([...new Set(fresh.flatMap(edit => edit.added))]
          .filter(tag => !settledTags.has(tag)), () => {
        failed = true;
      }),
      typed.length === 0 ? new Set() :
        requestJson(largeTagsPath(typed)).then(({status, data}) => {
          failed ||= status !== 200;
          return largeTagsIn(status === 200 ? data : [], typed);
        }),
    ]);
    const spread = new Map();
    for (const tag of fresh.flatMap(edit => edit.added)) {
      spread.set(tag, (spread.get(tag) ?? 0) + 1);
    }
    for (const [tag, {category, postCount}] of info) {
      const seen = {
        category,
        postCount: Math.max(1, postCount - (spread.get(tag) ?? 0) + 1),
      };
      info.set(tag, seen);
      if (category !== GENERAL_CATEGORY || seen.postCount > LOW_COUNT_MAX) {
        settledTags.set(tag, seen);
      }
    }
    const infoOf = tag => settledTags.get(tag) ?? info.get(tag) ?? null;
    /** @type {!Map<string, {kind: number, make: function(!CardTarget):
     *     !HTMLElement, posts: !Array<number>, script: boolean}>} */
    const groups = new Map();
    for (const edit of fresh) {
      const add = (tag, kind, make) => {
        if (!groups.has(tag)) {
          groups.set(tag, {kind, make, posts: [], script: false});
        }
        const group = groups.get(tag);
        group.posts.push(edit.postId);
        group.script ||= edit.script;
      };
      const watched = findWatched(edit.added, edit.tags, dict);
      for (const watch of watched) {
        add(watch.tag, 0, target => makeWatchCard(watch, target));
      }
      const asked = new Set(watched.map(watch => watch.tag));
      for (const question of findPicked(edit.added, edit.tags,
          edit.picks, dict, largeTags, record, infoOf)) {
        if (!asked.has(question.tag)) {
          add(question.tag, 1, target => makePickCard(question, target));
          asked.add(question.tag);
        }
      }
      const rest = edit.added.filter(tag => !asked.has(tag));
      for (const suspect of findSuspects(rest, infoOf, dict)) {
        add(suspect.tag, 2, target => makeTypoCard(suspect, target));
      }
    }
    const ordered = [...groups].sort((a, b) => a[1].kind - b[1].kind);
    /** @type {!Map<string, !ListQuestion>} */
    const made = new Map();
    for (const [tag, group] of ordered) {
      // Another batch may have asked about it while Danbooru answered.
      const asked = group.posts.filter(
          postId => addToQuestion(tag, postId, group.script));
      if (asked.length > 0) {
        continue;
      }
      const question = {
        target: makeTarget(group.posts, true, group.script),
        make: () => null,
        card: null,
        habits: [],
      };
      const make = withHabits(
          () => group.make(question.target), question.habits);
      question.make = () => {
        question.card = make();
        return question.card;
      };
      listQuestions.set(tag, question);
      made.set(tag, question);
      waiting.push(question.make);
    }
    showWaiting();
    if (!failed) {
      placeHabits(batchHabits(edits), made);
    }
  }

  /**
   * Gives a batch's picks to the questions of their tags on this page,
   * those made by the batch or before it while they are open; the rest
   * are counted soon, as no card asks about them.
   *
   * @param {!Array<!Pick>} picks
   * @param {!Map<string, !ListQuestion>} made The batch's questions.
   */
  function placeHabits(picks, made) {
    const unasked = [];
    for (const pick of picks) {
      const question = made.get(pick.chosen) ??
          listQuestions.get(pick.chosen);
      if (question && (made.has(pick.chosen) || !isAnswered(question))) {
        question.habits.push(pick);
      } else {
        unasked.push(pick);
      }
    }
    recordHabitsSoon(unasked);
  }

  /**
   * @param {!Array<{added: !Array<string>, picks: !Array<!Pick>,
   *     script: boolean}>} edits A batch of a post list's edits.
   * @return {!Array<!Pick>} The picks to count as habits: those whose
   *     tags the edits added, a tag script's once on the page, a quick
   *     edit's with its edit.
   */
  function batchHabits(edits) {
    const habits = [];
    for (const {added, picks, script} of edits) {
      for (const pick of picks) {
        const key = pickKey(pick.typed, pick.chosen);
        if (!added.includes(pick.chosen) || script && scriptHabits.has(key)) {
          continue;
        }
        if (script) {
          scriptHabits.add(key);
        }
        habits.push(pick);
      }
    }
    return habits;
  }

  /**
   * @param {string} tag
   * @param {number} postId
   * @param {boolean} script
   * @return {boolean} Whether the page asked about the tag already: the
   *     post joins the question while it is open.
   */
  function addToQuestion(tag, postId, script) {
    const question = listQuestions.get(tag);
    if (!question) {
      return false;
    }
    if (!isAnswered(question)) {
      joinQuestion(question, postId, script);
    }
    return true;
  }

  /** Follows the previews of a post list: their tags after an edit. */
  function watchPreviews() {
    const observer = new MutationObserver(records => {
      for (const record of records) {
        const preview = record.target;
        if (!(preview instanceof Element) ||
            !preview.matches(PREVIEW_SELECTOR)) {
          continue;
        }
        const tags = preview.getAttribute('data-tags') ?? '';
        if (ownTagWrites.get(preview) === tags) {
          ownTagWrites.delete(preview);
          continue;
        }
        const postId = idOf(preview.dataset.id);
        if (postId !== null && record.oldValue !== tags) {
          notePreviewChange(postId, record.oldValue ?? '', tags);
        }
      }
    });
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-tags'],
      attributeOldValue: true,
    });
  }

  /**
   * On a post list with Danbooru's mode menu: corrects the tag scripts,
   * now and whenever the typo pairs change, and asks about what quick
   * edit and the tag script put on the posts.
   */
  function initPostList() {
    if (!document.querySelector(MODE_BOX_SELECTOR)) {
      return;
    }
    correctTagScripts();
    document.addEventListener('blur', onScriptBlur, true);
    window.addEventListener('storage', event => {
      if (event.key === STORAGE_KEY) {
        scheduleScriptCorrection();
      }
    });
    dictSaveListeners.add(scheduleScriptCorrection);
    watchPreviews();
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
   * @param {!HTMLButtonElement} button
   * @return {!HTMLButtonElement} The button outlined in Danbooru's red
   *     (button-outline-danger): a card's button that stops its
   *     questions.
   */
  function asStop(button) {
    button.className = 'button-outline-danger button-sm';
    return button;
  }

  /**
   * @param {string} tag
   * @return {!HTMLElement} A tag's name, set off from the words round it.
   */
  function makeTagName(tag) {
    return makeElement(
        'strong', {'class': 'mtf-name', [TAG_ATTRIBUTE]: tag, 'text': tag});
  }

  /**
   * Marks where a tag's name holds the filter's text: each place in a
   * `mark`, the text round it as it was.
   *
   * @param {!Element} element A tag's name (makeTagName).
   * @param {string} query The filter's text, as tag names are written.
   */
  function markMatches(element, query) {
    const text = element.textContent;
    const parts = [];
    let from = 0;
    for (let at = text.indexOf(query); query !== '' && at !== -1;
      at = text.indexOf(query, from)) {
      parts.push(text.slice(from, at), makeElement('mark', {
        'class': 'mtf-match',
        'text': text.slice(at, at + query.length),
      }));
      from = at + query.length;
    }
    if (parts.length > 0) {
      parts.push(text.slice(from));
      element.replaceChildren(...parts.filter(part => part !== ''));
    }
  }

  /**
   * @const {string} The attribute of an element in the box that shows a
   * tag's name: the name, so the element takes its category's colour.
   */
  const TAG_ATTRIBUTE = 'data-mtf-tag';

  /**
   * @const {!Map<string, number>} The category of each tag whose category
   * is known on this page: from the post's tag list and Danbooru's
   * answers.
   */
  const tagCategories = new Map();

  /** @const {!Set<string>} The names whose category was asked for. */
  const categoriesAsked = new Set();

  /** @type {number} The timer of the box's next colouring; 0 if none. */
  let paintTimer = 0;

  /**
   * @param {*} rows An answer of /tags.json with `name` and `category`.
   */
  function noteCategories(rows) {
    for (const row of Array.isArray(rows) ? rows : []) {
      if (isRecord(row) && isTagName(row.name) &&
          Number.isInteger(row.category)) {
        tagCategories.set(row.name, row.category);
      }
    }
  }

  /**
   * @param {!Array<string>} names
   * @return {string} The request for the categories of the tags of
   *     those names (Searchable's `name_space`).
   */
  function categoriesPath(names) {
    const params = new URLSearchParams({
      'search[name_space]': names.join(' '),
      'only': 'name,category',
      'limit': '1000',
    });
    return `/tags.json?${params}`;
  }

  /** Colours the box's tag names soon, once what changed it is in. */
  function schedulePaint() {
    if (paintTimer === 0) {
      paintTimer = setTimeout(paintTags, 0);
    }
  }

  /**
   * Gives each tag name in the box its category (`data-category`), as
   * Danbooru colours tags. Danbooru is asked once for those not known,
   * MAX_CATEGORY_NAMES at a time; a name it does not answer for keeps
   * the general colour.
   */
  function paintTags() {
    paintTimer = 0;
    if (!toasts) {
      return;
    }
    const unknown = new Set();
    for (const element of
      toasts.box.querySelectorAll(`[${TAG_ATTRIBUTE}]`)) {
      const name = element.getAttribute(TAG_ATTRIBUTE);
      if (tagCategories.has(name)) {
        element.dataset.category = String(tagCategories.get(name));
      } else if (!categoriesAsked.has(name) && isTagName(name)) {
        unknown.add(name);
      }
    }
    const names = [...unknown].slice(0, MAX_CATEGORY_NAMES);
    if (names.length === 0) {
      return;
    }
    names.forEach(name => categoriesAsked.add(name));
    requestJson(categoriesPath(names)).then(({status, data}) => {
      if (status === 200) {
        noteCategories(data);
      }
      schedulePaint();
    });
  }

  /**
   * The box the questions stack in, while there is one, and its parts.
   *   - `box`: the box.
   *   - `list`: the questions shown.
   *   - `render`: brings the head up to date (count, folded or not).
   *   - `stop`: stops following the page, as the box goes.
   *
   * @type {?{
   *   box: !HTMLElement,
   *   list: !HTMLElement,
   *   render: function(),
   *   stop: function(),
   * }}
   */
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
   * @const {!Map<!HTMLElement, !Array<!Pick>>} The picks a card counts
   * as habits when it is closed at its first step (closeCard).
   */
  const cardHabits = new Map();

  /** @const {!WeakSet<!HTMLElement>} The cards a fix was started on. */
  const correctedCards = new WeakSet();

  /**
   * @param {function(): !HTMLElement} make A card's maker.
   * @param {!Array<!Pick>} picks The picks of the card's tag. More may
   *     join the same array while the card is open (a post list's).
   * @return {function(): !HTMLElement} The maker, with the card counting
   *     the picks once it is answered without a fix.
   */
  function withHabits(make, picks) {
    return () => {
      const card = make();
      cardHabits.set(card, picks);
      return card;
    };
  }

  /**
   * Counts as habits, soon, the picks of the tags no card asks about,
   * and gives each card its tag's picks.
   *
   * @param {!Array<!Pick>} picks Those whose tags the edit added.
   * @param {!Set<string>} asked The tags a card asks about.
   * @return {function(string): !Array<!Pick>} A tag's picks, for its
   *     card.
   */
  function countUnasked(picks, asked) {
    recordHabitsSoon(picks.filter(pick => !asked.has(pick.chosen)));
    return tag => picks.filter(pick => pick.chosen === tag);
  }

  /**
   * A question about a tag a submit added to a post, as its card asks
   * it and as it is held:
   *   - `watch`: with `to`, the pair's other tag;
   *   - `pick`: with `typed` and `candidates`, as a PickQuestion;
   *   - `typo`: with `postCount`, as a Suspect.
   * `picks` are the picks of the tag, which the card counts as habits
   * when it is answered without a fix.
   *
   * @typedef {{
   *   kind: string,
   *   tag: string,
   *   picks: !Array<!Pick>,
   *   to: (string|undefined),
   *   typed: (string|undefined),
   *   candidates: (!Array<string>|undefined),
   *   postCount: (number|undefined),
   * }}
   */
  let Question;

  /**
   * @param {*} raw
   * @return {?Question} The question rebuilt from untrusted data; null
   *     for anything that is none.
   */
  function sanitizeQuestion(raw) {
    if (!isRecord(raw) || !isTagName(raw.tag)) {
      return null;
    }
    const {kind, tag} = raw;
    const picks =
        sanitizePicks(raw.picks).filter(pick => pick.chosen === tag);
    if (kind === 'watch') {
      return isTagName(raw.to) && raw.to !== tag ?
        {kind, tag, to: raw.to, picks} : null;
    }
    if (kind === 'pick') {
      const candidates = (Array.isArray(raw.candidates) ?
        raw.candidates : []).filter(
          (name, index, all) => isTagName(name) && name !== tag &&
              all.indexOf(name) === index).slice(0, MAX_SUGGESTIONS);
      return isTypedText(raw.typed) && candidates.length > 0 ?
        {kind, tag, typed: raw.typed, candidates, picks} : null;
    }
    if (kind === 'typo') {
      return Number.isSafeInteger(raw.postCount) && raw.postCount >= 0 ?
        {kind, tag, postCount: raw.postCount, picks} : null;
    }
    return null;
  }

  /**
   * Rebuilds the held questions from what sessionStorage holds: by
   * post, when its page was last left (or the questions last changed)
   * and its questions that are not answered yet, one a tag.
   *
   * @param {*} raw
   * @param {number} now
   * @param {?number=} own The post this page shows and holds questions
   *     about: those stay however old, as the time runs from when the
   *     page is left.
   * @return {!Map<number, {at: number, questions: !Array<!Question>}>}
   *     The posts whose time is at most HOLD_MS from now, the newest
   *     MAX_HELD_POSTS of them.
   */
  function sanitizeHeld(raw, now, own = null) {
    const posts = [];
    for (const [key, entry] of Object.entries(isRecord(raw) ? raw : {})) {
      const postId = idOf(key);
      if (postId === null || !isRecord(entry) ||
          !Number.isSafeInteger(entry.at) ||
          !Array.isArray(entry.questions) ||
          (postId !== own && Math.abs(now - entry.at) > HOLD_MS)) {
        continue;
      }
      const questions = new Map();
      for (const item of entry.questions) {
        const question = sanitizeQuestion(item);
        if (question && !questions.has(question.tag) &&
            questions.size < MAX_HELD_QUESTIONS) {
          questions.set(question.tag, question);
        }
      }
      if (questions.size > 0) {
        posts.push(
            [postId, {at: entry.at, questions: [...questions.values()]}]);
      }
    }
    // This page's post first: it is not the one to leave out.
    posts.sort((a, b) => Number(b[0] === own) - Number(a[0] === own) ||
        b[1].at - a[1].at);
    return new Map(posts.slice(0, MAX_HELD_POSTS));
  }

  /**
   * @param {?number=} own As sanitizeHeld's.
   * @param {boolean=} strict Whether to throw when they cannot be read
   *     (no storage, or what it holds is no JSON), for the caller that
   *     must tell that from none held.
   * @return {!Map<number, {at: number, questions: !Array<!Question>}>}
   *     The questions held in this tab; none when they cannot be read.
   */
  function readHeld(own = null, strict = false) {
    try {
      const storage = storageOf('sessionStorage');
      if (!storage) {
        throw new Error('no sessionStorage');
      }
      const text = storage.getItem(HELD_KEY);
      return sanitizeHeld(text ? JSON.parse(text) : null, Date.now(), own);
    } catch (error) {
      if (strict) {
        throw error;
      }
      return new Map();
    }
  }

  /**
   * @param {!Map<number, {at: number, questions: !Array<!Question>}>}
   *     held What this tab holds from now on. Storage that is full or
   *     closed holds nothing: the questions are asked once, as before.
   * @return {boolean} Whether it was written.
   */
  function writeHeld(held) {
    try {
      const storage = storageOf('sessionStorage');
      if (!storage) {
        return false;
      }
      if (held.size === 0) {
        storage.removeItem(HELD_KEY);
      } else {
        storage.setItem(
            HELD_KEY, JSON.stringify(Object.fromEntries(held)));
      }
      return true;
    } catch (error) {
      console.debug('[MTF] questions not held:', error);
      return false;
    }
  }

  /**
   * @type {?number} The post this page shows, once it holds questions
   * about it: its time is set anew when the page is left (touchHeld).
   */
  let heldPost = null;

  /**
   * @const {!WeakMap<!HTMLElement, string>} The tags of the cards whose
   * questions are held, until they are answered (answerHeld).
   */
  const heldTags = new WeakMap();

  /**
   * @const {!WeakMap<function(): !HTMLElement, string>} The same for
   * the cards that are not shown yet, by their makers.
   */
  const heldMakers = new WeakMap();

  /**
   * Changes the questions held about the post this page shows, and
   * sets their time to now. What storage holds are the questions not
   * answered: a page shown again as it was left (the back/forward
   * cache) can take from them, never put back what another page
   * answered.
   *
   * @param {number} postId
   * @param {function(!Array<!Question>): !Array<!Question>} change
   * @return {boolean} Whether the change was written.
   */
  function changeHeld(postId, change) {
    const held = readHeld(postId);
    const questions = change(held.get(postId)?.questions ?? []);
    held.delete(postId);
    if (questions.length > 0) {
      held.set(postId, {at: Date.now(), questions});
    }
    return writeHeld(held);
  }

  /**
   * The page is left, or its tab hidden (a phone may close a hidden
   * tab without a word): the time of its questions runs from now.
   */
  function touchHeld() {
    changeHeld(heldPost, questions => questions);
  }

  /**
   * @param {number} postId
   * @param {boolean=} strict Whether only those whose time is not up,
   *     throwing when storage cannot be read (readHeld).
   * @return {!Set<string>} The tags of the questions held about the
   *     post.
   */
  function heldTagsOf(postId, strict = false) {
    const held = readHeld(strict ? null : postId, strict).get(postId);
    return new Set((held?.questions ?? []).map(question => question.tag));
  }

  /**
   * The page is shown again as it was left (the back/forward cache),
   * its cards still drawn: those whose questions are held no longer,
   * answered on another copy of the page or their time up, are taken
   * away as the page opened anew would not draw them. Their picks are
   * not counted. A card in the middle of a fix stays, and so do all
   * when storage cannot be read (heldTagsOf throws): none is known to
   * be answered. The page reloads as after a card closed (reloadIfDone).
   */
  function dropUnheldCards() {
    const held = heldTagsOf(heldPost, true);
    // The time of what is left runs anew; the rest is let go for good.
    changeHeld(heldPost,
        questions => questions.filter(question => held.has(question.tag)));
    for (let index = waiting.length - 1; index >= 0; index--) {
      const tag = heldMakers.get(waiting[index]);
      if (tag !== undefined && !held.has(tag)) {
        waiting.splice(index, 1);
      }
    }
    for (const card of toasts ? [...toasts.list.children] : []) {
      const tag = heldTags.get(card);
      if (tag === undefined || held.has(tag) ||
          card.classList.contains('mtf-busy')) {
        continue;
      }
      heldTags.delete(card);
      cardHabits.delete(card);
      fixedViews.delete(card);
      detachAutocomplete(card);
      card.remove();
    }
    showWaiting();
    if (toasts && toasts.list.childElementCount === 0) {
      removeToasts();
    }
    if (reloadIfDone()) {
      return;
    }
    if (openQuestions(null) === 0) {
      for (const view of fixedViews.values()) {
        view();
      }
    }
  }

  /**
   * @param {number} postId The post this page shows; its questions'
   *     time follows the page from now on.
   */
  function followHeld(postId) {
    if (heldPost !== null) {
      return;
    }
    heldPost = postId;
    window.addEventListener('pagehide', touchHeld);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        touchHeld();
      }
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted) {
        try {
          dropUnheldCards();
        } catch (error) {
          console.warn('[MTF] held questions not checked:', error);
        }
      }
    });
  }

  /**
   * Holds questions about the post this page shows, until they are
   * answered: in place of those held about the same tags.
   *
   * @param {number} postId
   * @param {!Array<!Question>} questions
   * @return {boolean} Whether they are held: not when there are none,
   *     or storage did not take them.
   */
  function holdQuestions(postId, questions) {
    if (questions.length === 0) {
      return false;
    }
    const tags = new Set(questions.map(question => question.tag));
    const held = changeHeld(postId, before => [
      ...before.filter(question => !tags.has(question.tag)),
      ...questions,
    ]);
    if (held) {
      followHeld(postId);
    }
    return held;
  }

  /**
   * A card's question was answered (the card closed, or its post
   * fixed): it is held no longer.
   *
   * @param {!HTMLElement} card
   */
  function answerHeld(card) {
    const tag = heldTags.get(card);
    if (tag === undefined || heldPost === null) {
      return;
    }
    heldTags.delete(card);
    changeHeld(heldPost,
        held => held.filter(question => question.tag !== tag));
  }

  /**
   * @param {!Array<!Question>} questions Those held about a post.
   * @param {!Array<string>} postTags All the post's tags now.
   * @param {!Dict} dict
   * @return {!Array<!Question>} Those still to ask: the tag is on the
   *     post, and the lists did not answer it meanwhile (a watch pair
   *     removed or changed, or its other tag on the post too; a pick
   *     kept; a tag ignored). A pick's candidates that are on the post
   *     by now are left out. A typo whose pair was saved is still
   *     asked: its post is not fixed.
   */
  function heldToAsk(questions, postTags, dict) {
    const onPost = new Set(postTags);
    const asks = [];
    for (const question of questions) {
      const {kind, tag} = question;
      if (!onPost.has(tag)) {
        continue;
      }
      if (kind === 'watch') {
        if (Object.hasOwn(dict.watches, tag) &&
            dict.watches[tag].to === question.to &&
            !onPost.has(question.to)) {
          asks.push(question);
        }
      } else if (Object.hasOwn(dict.ignored, tag)) {
        continue;
      } else if (kind === 'pick') {
        const candidates =
            question.candidates.filter(name => !onPost.has(name));
        if (candidates.length > 0 &&
            keptPickFor(dict.picks, question.typed)?.chosen !== tag) {
          asks.push({...question, candidates});
        }
      } else {
        asks.push(question);
      }
    }
    return asks;
  }

  /**
   * On a post's page: asks again the questions about the post that
   * were not answered when its page was left, at most HOLD_MS ago, in
   * this tab. Nothing is sent or counted for it: the cards are those
   * drawn before (a typo's card looks its similar tags up again).
   *
   * @param {!PostPage} page
   * @return {!Set<string>} The tags asked about again.
   */
  function askAgain(page) {
    const held = readHeld();
    const before = held.get(page.postId);
    if (held.size === 0) {
      // Nothing in time: what storage has left is too old.
      writeHeld(held);
      return new Set();
    }
    const questions = before ? heldToAsk(before.questions, page.tags,
        loadDict(storageOf('localStorage'))) : [];
    held.delete(page.postId);
    if (questions.length > 0) {
      held.set(page.postId, {at: Date.now(), questions});
    }
    // Also lets go of the posts whose time is up, this one's too: a
    // question held later must not bring them back.
    const written = writeHeld(held);
    if (written && questions.length > 0) {
      followHeld(page.postId);
    }
    putQuestions(page.postId, questions, written, true);
    return new Set(questions.map(question => question.tag));
  }

  /**
   * @param {!Question} question
   * @param {!CardTarget} target
   * @param {boolean=} again Whether the question is asked again.
   * @return {!HTMLElement} The question's card.
   */
  function makeQuestionCard(question, target, again = false) {
    switch (question.kind) {
      case 'watch':
        return makeWatchCard(question, target);
      case 'pick':
        return makePickCard(question, target);
      default:
        return makeTypoCard(question, target, again);
    }
  }

  /**
   * Puts questions about the post this page shows in the box, each
   * card counting its picks once it is answered without a fix.
   *
   * @param {number} postId
   * @param {!Array<!Question>} questions
   * @param {boolean} held Whether the questions are held. A card whose
   *     question storage did not take is no held one: it is not taken
   *     away for not being found there (dropUnheldCards).
   * @param {boolean=} again Whether they are asked again.
   */
  function putQuestions(postId, questions, held, again = false) {
    for (const question of questions) {
      const make = withHabits(() => {
        const card =
            makeQuestionCard(question, makeTarget([postId]), again);
        if (held) {
          heldTags.set(card, question.tag);
        }
        return card;
      }, question.picks);
      if (held) {
        heldMakers.set(make, question.tag);
      }
      waiting.push(make);
    }
    showWaiting();
  }

  /**
   * Asks about the tags a submit added: a card for each watched tag,
   * then one for each tag the autocomplete may have put in by mistake,
   * then one for each tag that may be a typo. The one way in for
   * detection, wherever the tags come from. The questions are held
   * until they are answered (holdQuestions).
   *
   * @param {number} postId The post the tags were added to.
   * @param {!Array<string>} added
   * @param {!Array<string>} postTags All the post's tags.
   * @param {function(string): ?{category: number, postCount: number}}
   *     infoOf
   * @param {{picks: (!Array<!Pick>|undefined),
   *     largeTags: (!Set<string>|undefined),
   *     habits: (!Array<!Pick>|undefined),
   *     record: (?Habits|undefined),
   *     slips: (!Map<string, !Array<string>>|undefined)}=} how
   *     - `picks`: the submit's autocomplete picks to ask about;
   *     - `largeTags`: their typed texts that are large tags;
   *     - `slips`: the tags the lookup asks about, by pickKey;
   *     - `habits`: the picks to count as habits, those whose tags were
   *       added; those of a tag a card asks about count when the card
   *       is answered without a fix;
   *     - `record`: the typing habits, for the slips and the picks they
   *       trust.
   */
  function askAbout(postId, added, postTags, infoOf, how = {}) {
    const asked = questionsAbout(added, postTags, infoOf, how);
    const picksOf = countUnasked(how.habits ?? [],
        new Set(asked.map(question => question.tag)));
    const questions = asked.map(
        question => ({...question, picks: picksOf(question.tag)}));
    putQuestions(postId, questions, holdQuestions(postId, questions));
  }

  /**
   * @param {!Array<string>} added
   * @param {!Array<string>} postTags All the post's tags.
   * @param {function(string): ?{category: number, postCount: number}}
   *     infoOf
   * @param {{picks: (!Array<!Pick>|undefined),
   *     largeTags: (!Set<string>|undefined),
   *     record: (?Habits|undefined),
   *     slips: (!Map<string, !Array<string>>|undefined)}=} how As
   *     askAbout's.
   * @return {!Array<!Question>} The questions about the added tags, in
   *     the order of their cards, with no picks yet. Nothing is drawn
   *     or sent.
   */
  function questionsAbout(added, postTags, infoOf, how = {}) {
    const {picks = [], largeTags = new Set(), record = null,
      slips = new Map()} = how;
    const dict = loadDict(storageOf('localStorage'));
    const questions = [];
    // A tag has one question: a watched tag its pair's, a picked tag
    // its pick's.
    const asked = new Set();
    const add = (kind, about) => {
      questions.push({kind, ...about, picks: []});
      asked.add(about.tag);
    };
    for (const watch of findWatched(added, postTags, dict)) {
      add('watch', watch);
    }
    const picked = findPicked(
        added, postTags, picks, dict, largeTags, record, infoOf, slips);
    for (const question of picked.filter(({tag}) => !asked.has(tag))) {
      add('pick', question);
    }
    const rest = added.filter(tag => !asked.has(tag));
    for (const suspect of findSuspects(rest, infoOf, dict)) {
      add('typo', suspect);
    }
    return questions;
  }

  /**
   * This browser's settings, apart from the lists: they are not synced,
   * as a phone may want fewer questions on the screen than a computer.
   *   - `questionsShown`: how many questions the box shows at once, one
   *     of QUESTION_LIMITS (0: all).
   *   - `pickPositions`: how many of the autocomplete menu's first
   *     items a tap is noted for, one of PICK_POSITIONS.
   *
   * @typedef {{questionsShown: number, pickPositions: number}}
   */
  let Settings;

  /**
   * @param {?Storage} storage
   * @return {!Settings} The settings saved there; the default for any
   *     that is missing or not one of its values.
   */
  function readSettings(storage) {
    let raw = null;
    try {
      raw = JSON.parse(storage?.getItem(SETTINGS_KEY) ?? 'null');
    } catch (error) {
      // Not JSON: the defaults.
    }
    const shown = isRecord(raw) ? raw.questionsShown : undefined;
    const positions = isRecord(raw) ? raw.pickPositions : undefined;
    return {
      questionsShown: QUESTION_LIMITS.includes(shown) ?
        shown : DEFAULT_SETTINGS.questionsShown,
      pickPositions: PICK_POSITIONS.includes(positions) ?
        positions : DEFAULT_SETTINGS.pickPositions,
    };
  }

  /**
   * @param {?Storage} storage
   * @return {boolean} Whether the box was folded in this tab.
   */
  function isFolded(storage) {
    try {
      return storage?.getItem(FOLDED_KEY) === '1';
    } catch (error) {
      return false;
    }
  }

  /**
   * @param {?Storage} storage
   * @param {boolean} folded
   */
  function rememberFolded(storage, folded) {
    try {
      if (folded) {
        storage?.setItem(FOLDED_KEY, '1');
      } else {
        storage?.removeItem(FOLDED_KEY);
      }
    } catch (error) {
      // Not remembered: the next box opens unfolded.
    }
  }

  /**
   * @param {?Storage} storage
   * @param {!Settings} settings
   * @return {boolean} Whether they were saved.
   */
  function saveSettings(storage, settings) {
    try {
      storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * @param {?Storage} storage
   * @return {!Set<string>} The keys of the typo list's sections opened
   *     in this browser.
   */
  function readOpenSections(storage) {
    try {
      const keys = JSON.parse(storage?.getItem(OPEN_SECTIONS_KEY) ?? '[]');
      return new Set(Array.isArray(keys) ?
        keys.filter(key => typeof key === 'string') : []);
    } catch (error) {
      return new Set();
    }
  }

  /**
   * @param {?Storage} storage
   * @param {!Set<string>} keys
   */
  function rememberOpenSections(storage, keys) {
    try {
      storage?.setItem(OPEN_SECTIONS_KEY, JSON.stringify([...keys]));
    } catch (error) {
      // Not remembered: the next visit shows them folded.
    }
  }

  /**
   * Keeps the box below Danbooru's notice while it shows (it is fixed to
   * the top of the window too, and above the box), and in the visible
   * part of a zoomed window.
   *
   * @param {!HTMLElement} box
   */
  function followTop(box) {
    const notice = document.querySelector(NOTICE_BOX_SELECTOR);
    const shown = notice && notice.getClientRects().length > 0 ?
      notice.getBoundingClientRect() : null;
    const top = Math.max(
        shown && shown.height > 0 ? shown.bottom : 0,
        window.visualViewport ? window.visualViewport.offsetTop : 0);
    box.style.setProperty('--mtf-top', `${Math.round(top)}px`);
  }

  /**
   * @return {{
   *   box: !HTMLElement,
   *   list: !HTMLElement,
   *   render: function(),
   *   stop: function(),
   * }} The box of questions, made and put on the page.
   */
  function makeToasts() {
    const title = makeElement('span', {'class': 'mtf-toasts-title'});
    const link = makeListLink();
    const fold = makeElement('button', {
      'type': 'button',
      'class': 'mtf-head-button mtf-fold',
      'aria-label': 'Fold',
      'title': 'Fold',
    }, ['–']);
    const closeAll = makeElement('button', {
      'type': 'button',
      'class': 'mtf-head-button mtf-close-all',
      'aria-label': 'Close all',
      'title': 'Close all',
    }, ['×']);
    const pill = makeElement(
        'button', {'type': 'button', 'class': 'mtf-pill'});
    const list = makeElement('div', {'class': 'mtf-toasts-list'});
    const box = makeElement('div', {
      'class': 'mtf-toasts',
      'role': 'region',
      'aria-label': 'Mistyped Tag Fixer',
    }, [
      makeElement(
          'div', {'class': 'mtf-toasts-head'},
          [title, link, fold, closeAll, pill]),
      list,
    ]);
    const tabStorage = storageOf('sessionStorage');
    let folded = isFolded(tabStorage);
    const render = () => {
      const total = openQuestions(null);
      const text = total === 0 ? 'No tags left to check' :
        total === 1 ? '1 tag to check' : `${total} tags to check`;
      title.textContent = text;
      box.classList.toggle('mtf-folded', folded);
      for (const part of [title, link, fold, list]) {
        part.hidden = folded;
      }
      closeAll.hidden =
          folded || list.childElementCount + waiting.length < 2;
      pill.hidden = !folded;
      pill.textContent = text;
      pill.setAttribute('aria-label', `${text}: show`);
    };
    const setFolded = value => {
      folded = value;
      rememberFolded(tabStorage, value);
      render();
      (value ? pill : list.querySelector('button') ?? fold).focus();
    };
    fold.addEventListener('click', () => setFolded(true));
    pill.addEventListener('click', () => setFolded(false));
    closeAll.addEventListener('click', closeAllCards);
    // Keys typed in a card are the card's: Danbooru's shortcuts listen
    // on document.
    for (const type of ['keydown', 'keypress', 'keyup']) {
      box.addEventListener(type, event => event.stopPropagation());
    }
    menuLayer = makeElement('div', {'class': 'mtf-menu-layer'});
    document.body.append(box, menuLayer);
    const follow = () => followTop(box);
    const observer = new MutationObserver(follow);
    const notice = document.querySelector(NOTICE_BOX_SELECTOR);
    if (notice) {
      observer.observe(notice, {
        attributes: true,
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    window.addEventListener('resize', follow);
    window.visualViewport?.addEventListener('resize', follow);
    window.visualViewport?.addEventListener('scroll', follow);
    follow();
    const stop = () => {
      observer.disconnect();
      window.removeEventListener('resize', follow);
      window.visualViewport?.removeEventListener('resize', follow);
      window.visualViewport?.removeEventListener('scroll', follow);
    };
    return {box, list, render, stop};
  }

  /**
   * Shows the waiting questions, as many as the settings let. A card
   * that says a post was fixed takes no place.
   */
  function showWaiting() {
    const limit = readSettings(storageOf('localStorage')).questionsShown ||
        Infinity;
    while (waiting.length > 0 &&
        openQuestions(null) - waiting.length < limit) {
      if (!toasts) {
        toasts = makeToasts();
      }
      toasts.list.append(waiting.shift()());
    }
    toasts?.render();
  }

  /** Takes the box off the page, with its autocomplete menus. */
  function removeToasts() {
    detachAutocomplete(toasts.box);
    toasts.stop();
    toasts.box.remove();
    menuLayer.remove();
    toasts = null;
    menuLayer = null;
  }

  /**
   * Closes every question, shown or waiting: nothing is remembered,
   * and none is held.
   */
  function closeAllCards() {
    // Unread: their picks are not counted.
    cardHabits.clear();
    waiting.length = 0;
    if (heldPost !== null) {
      changeHeld(heldPost, () => []);
    }
    if (toasts) {
      removeToasts();
    }
    fixedViews.clear();
    reloadIfDone();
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
    answerHeld(card);
    // Now, not later: the page may reload below.
    const habits = cardHabits.get(card);
    cardHabits.delete(card);
    if (habits && card.dataset.step === 'ask' && !correctedCards.has(card)) {
      recordHabitsSoon(habits);
      flushHabits();
    }
    fixedViews.delete(card);
    showWaiting();
    if (toasts && toasts.list.childElementCount === 0) {
      removeToasts();
    }
    if (reloadIfDone()) {
      return;
    }
    if (openQuestions(null) === 0) {
      for (const view of fixedViews.values()) {
        view();
      }
    }
    const next =
        hadFocus && toasts ? toasts.list.querySelector('button') : null;
    if (next) {
      next.focus();
    }
  }

  /**
   * Closes a card that says a post was fixed: it slides out sideways,
   * then the space it leaves closes. Only a fade with reduced motion.
   *
   * @param {!HTMLElement} card
   */
  function slideAway(card) {
    if (!card.isConnected || card.classList.contains('mtf-leaving')) {
      return;
    }
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        if (card.isConnected) {
          closeCard(card);
        }
      }
    };
    if (typeof card.animate !== 'function') {
      finish();
      return;
    }
    card.classList.add('mtf-leaving');
    const still =
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const slide = card.animate(still ?
      [{opacity: 1}, {opacity: 0}] :
      [
        {transform: 'none', opacity: 1},
        {transform: 'translateX(100%)', opacity: 0},
      ], {duration: SLIDE_AWAY_MS, easing: 'ease-in', fill: 'forwards'});
    slide.finished.then(() => {
      if (still || !card.isConnected) {
        finish();
        return;
      }
      const {height, paddingTop, paddingBottom, borderTopWidth} =
          getComputedStyle(card);
      card.animate([
        {height, paddingTop, paddingBottom, borderTopWidth},
        {
          height: '0px',
          paddingTop: '0px',
          paddingBottom: '0px',
          borderTopWidth: '0px',
        },
      ], {duration: SPACE_CLOSE_MS, easing: 'ease-out', fill: 'forwards'})
          .finished.then(finish, finish);
    }, finish);
    // An animation in a tab out of sight may wait.
    setTimeout(finish, SLIDE_AWAY_MS + SPACE_CLOSE_MS + 500);
  }

  /**
   * @const {!Map<!Element, function()>} The cards that fixed a post and
   * stay, as the edit form holds changes not saved yet, and how each
   * shows itself again when no question is left.
   */
  const fixedViews = new Map();

  /**
   * @type {boolean} Whether a post was fixed on this page and the page
   * stayed for the other questions.
   */
  let fixedHere = false;

  /**
   * Reloads the page, for its new tag list, once the last question after
   * a fix is gone, unless the edit form holds changes not saved yet.
   *
   * @return {boolean} Whether it reloads.
   */
  function reloadIfDone() {
    if (!fixedHere || openQuestions(null) > 0) {
      return false;
    }
    const box = document.querySelector(TAG_BOX_SELECTOR);
    const form = box ? box.form : null;
    if (form && isFormDirty(form)) {
      return false;
    }
    fixedHere = false;
    flushHabits();
    location.reload();
    return true;
  }

  /**
   * Gives an input Danbooru's own tag autocomplete, when the page has
   * it; the input works without. Not before the input is first
   * focused: Danbooru makes jQuery UI's autocomplete its own (its menu's
   * look and items, Autocomplete.initializeAll) once jQuery has the page
   * ready, which can come after this script starts (document-start), and
   * an autocomplete made before is jQuery UI's plain one (autocomplete.js
   * at 3315bd4; unchanged at 61ca1b8).
   *
   * @param {!HTMLInputElement} input
   * @param {?HTMLElement} layer Where the menu goes.
   * @param {boolean} upwards Whether the menu opens above the input, as
   *     for the cards at the bottom of the window.
   */
  function attachAutocomplete(input, layer, upwards) {
    if (document.activeElement === input) {
      attachAutocompleteNow(input, layer, upwards);
    } else {
      input.addEventListener(
          'focus', () => attachAutocompleteNow(input, layer, upwards),
          {once: true});
    }
  }

  /**
   * @param {!HTMLInputElement} input
   * @param {?HTMLElement} layer
   * @param {boolean} upwards
   */
  function attachAutocompleteNow(input, layer, upwards) {
    try {
      const page = pageWindow();
      const Autocomplete = page.Danbooru && page.Danbooru.Autocomplete;
      const jQuery = page.jQuery;
      if (!Autocomplete || !jQuery || !jQuery.fn.autocomplete) {
        return;
      }
      new Autocomplete(input, 'tag');
      jQuery(input).autocomplete('option', 'appendTo', layer);
      fitMenu(input, upwards);
      // Before each search: the menu is placed when its items come.
      const fit = () => {
        try {
          fitMenu(input, upwards);
        } catch (error) {
          // The autocomplete was taken off (detachAutocomplete).
        }
      };
      input.addEventListener('input', fit);
      input.addEventListener('keydown', fit);
    } catch (error) {
      console.warn('[MTF] no autocomplete for the input:', error);
    }
  }

  /**
   * Keeps an input's autocomplete menu beside the input: the menu is as
   * tall as the room the window has on its side at most, and scrolls
   * past that. jQuery UI would otherwise move a menu that does not fit
   * over the input (collision `fit`). With little room on its own side
   * the menu opens on the other when that has more.
   *
   * @param {!HTMLInputElement} input One with an autocomplete.
   * @param {boolean} upwards Whether the menu opens above by choice.
   */
  function fitMenu(input, upwards) {
    const page = pageWindow();
    const rect = input.getBoundingClientRect();
    // What is in sight: less than the window with a phone's keyboard up.
    const view = window.visualViewport;
    const top = view ? view.offsetTop : 0;
    const height = view ? view.height : window.innerHeight;
    const above = rect.top - top;
    const below = top + height - rect.bottom;
    const [own, other] = upwards ? [above, below] : [below, above];
    const up = own >= MENU_MIN_PX || own >= other ? upwards : !upwards;
    const room = Math.max((up ? above : below) - MENU_GAP_PX, 0);
    const widget = page.jQuery(input).autocomplete('widget');
    const menu = widget ? widget[0] : null;
    if (menu) {
      menu.style.maxHeight = `${Math.floor(room)}px`;
    }
    // Made by the page's own JSON, so the page can read it where the
    // script runs apart from it (Firefox lets a page read no object
    // of a userscript's).
    const position = page.JSON.parse(JSON.stringify(up ?
      {my: 'left bottom', at: 'left top', collision: 'fit none'} :
      {my: 'left top', at: 'left bottom', collision: 'fit none'}));
    page.jQuery(input).autocomplete('option', 'position', position);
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
   * @param {?Element} card A card that is done with: left out.
   * @return {number} The questions still to answer: the cards shown,
   *     but those that say a post was fixed, and those that wait.
   */
  function openQuestions(card) {
    const shown = toasts ? [...toasts.list.children].filter(
        other => other !== card && other.dataset.step !== 'fixed') : [];
    return shown.length + waiting.length;
  }

  /**
   * After a post was fixed: reloads its page, which shows the new tag
   * list. The page stays while other questions are open, as a reload
   * would draw their cards anew (askAgain) and lose what was typed in
   * them, and with unsaved changes in the edit form; the form is given
   * the fix instead. A form
   * that had no changes is given the post's new tags too, so that it
   * still has none, and the page reloads when the last question is gone
   * (reloadIfDone).
   *
   * @param {number} postId
   * @param {string} typo
   * @param {string} put The tag that took the typo's place.
   * @param {string} tagString The post's tags after the fix.
   * @param {?Element=} card The card that fixed it.
   * @return {string} `reload` when the page reloads, `stay` when it
   *     stays with a form that has no changes (or none of this post),
   *     `unsaved` when it stays for changes in the form.
   */
  function showFixed(postId, typo, put, tagString, card = null) {
    const post = document.querySelector(POST_SELECTOR);
    if (!post || idOf(post.dataset.id) !== postId) {
      return 'stay';
    }
    const box = document.querySelector(TAG_BOX_SELECTOR);
    const form = box ? box.form : null;
    const clean = !form || !isFormDirty(form);
    if (clean && openQuestions(card) === 0) {
      location.reload();
      return 'reload';
    }
    fixedHere = true;
    if (box) {
      const pair = Object.create(null);
      pair[typo] = {to: put};
      const text = replaceTypos(box.value, pair).text;
      // What the edit added besides (implied tags) goes at the end.
      const have = new Set(splitTags(text));
      const more = splitTags(tagString).filter(tag => !have.has(tag));
      box.value = clean && more.length > 0 ?
        `${text.trimEnd()} ${more.join(' ')} ` : text;
    }
    const old = form ? form.querySelector(OLD_TAGS_SELECTOR) : null;
    if (old) {
      old.value = tagString;
    }
    post.dataset.tags = tagString;
    return clean ? 'stay' : 'unsaved';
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
    const rows = [
      similar.status === 200 ? similar.data : [],
      near.status === 200 ? near.data : [],
    ];
    rows.forEach(noteCategories);
    return pickSuggestions(rows[0], rows[1], tag);
  }

  /**
   * What Danbooru said of a tag's name: whether it answered, the post
   * count of the tag of that name, and the tag to use (checkedTag).
   *
   * @typedef {{
   *   ok: boolean,
   *   postCount: number,
   *   checked: {name: string, known: boolean},
   * }}
   */
  let TagCheck;

  /**
   * Looks a tag up on Danbooru: the tag of that name, and only when
   * that is not in use, the tag the name is an alias of.
   *
   * @param {string} name
   * @param {boolean=} followAlias Whether an alias is looked for; not
   *     when only the post count is wanted.
   * @return {!Promise<!TagCheck>}
   */
  async function checkTag(name, followAlias = true) {
    const unknown = {name, known: false};
    const tag = await requestJson(tagCheckPath(name));
    if (tag.status !== 200) {
      return {ok: false, postCount: 0, checked: unknown};
    }
    const postCount = postCountIn(tag.data, name);
    const checked = checkedTag(tag.data, name);
    if (checked.known || !followAlias) {
      return {ok: true, postCount, checked};
    }
    const alias = await requestJson(aliasCheckPath(name));
    if (alias.status !== 200) {
      return {ok: false, postCount, checked: unknown};
    }
    const tags = (Array.isArray(alias.data) ? alias.data : [])
        .map(row => isRecord(row) ? row.consequent_tag : null);
    return {ok: true, postCount, checked: checkedTag(tags, name)};
  }

  /**
   * @param {string} name
   * @return {!Promise<?string>} The tag `name` is an alias of, when
   *     Danbooru has such an alias in force; null otherwise or when it
   *     could not be asked.
   */
  async function aliasOf(name) {
    const params = new URLSearchParams({
      'search[antecedent_name]': name,
      'search[status]': 'active',
      'only': 'consequent_name',
      'limit': '1',
    });
    const {status, data} = await requestJson(`/tag_aliases.json?${params}`);
    const row = status === 200 && Array.isArray(data) ? data[0] : null;
    return isRecord(row) && isTagName(row.consequent_name) ?
      row.consequent_name : null;
  }

  /**
   * @param {{status: number, data: *}} answer Danbooru's answer to an
   *     edit it refused.
   * @return {string} That in words, with Danbooru's own reason when its
   *     error page gave one (`message`; ApplicationController
   *     #render_error_page, 3315bd4), cut to REASON_MAX characters.
   */
  function refusalText({status, data}) {
    const reason = isRecord(data) && typeof data.message === 'string' ?
      data.message.replace(/\s+/g, ' ').trim() : '';
    if (reason === '') {
      return `Danbooru refused the edit (${status}).`;
    }
    const cut = reason.length > REASON_MAX ?
      `${reason.slice(0, REASON_MAX - 1)}…` : reason;
    return `Danbooru refused the edit (${status}): ${cut}`;
  }

  /**
   * Takes a typo off a post and puts the correct tag on. Danbooru
   * answers an edit in JSON with 200 even when it saved nothing, so the
   * post is read again to see what it holds: also after an edit that
   * gave no answer in time, as it may have been saved all the same. A
   * correct tag that is now an alias goes on as the tag it stands for
   * (PostEdit#tag_names, TagAlias.to_aliased; 3315bd4).
   *
   * @param {number} postId
   * @param {string} typo
   * @param {string} correct
   * @return {!Promise<{problem: string, tagString: string, put: string,
   *     later: boolean}>} `problem` is '' when the post is fixed, else
   *     why it is not, in words for the user. `put`: the tag the post now
   *     has in the typo's place (the correct tag, or the tag it is an
   *     alias of). `later`: Danbooru asked for a pause (429).
   */
  async function fixPost(postId, typo, correct) {
    const failed = (problem, later = false) =>
      ({problem, tagString: '', put: '', later});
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
    if (put.status === 429) {
      return failed('Too many edits. Try again in a while.', true);
    }
    if (put.status !== 0 && (put.status < 200 || put.status > 299)) {
      return failed(refusalText(put));
    }
    const read = await requestJson(
        `/posts/${postId}.json?only=id,tag_string`, {cache: 'no-store'});
    const tagString = isRecord(read.data) ? read.data.tag_string : null;
    let added = correct;
    let problem = fixProblem(tagString, typo, correct);
    if (problem === 'correct-missing') {
      const alias = await aliasOf(correct);
      if (alias !== null && fixProblem(tagString, typo, alias) === '') {
        added = alias;
        problem = '';
      }
    }
    if (problem === '') {
      return {problem: '', tagString, put: added, later: false};
    }
    // An edit that gave no answer and is not on the post: it may still
    // come, and sending it again changes nothing more.
    if (put.status === 0) {
      return failed('Could not reach Danbooru.');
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
    // A new tab: the form's tags stay as they are.
    return makeElement('a', {
      'class': 'mtf-open',
      'href': LIST_PATH,
      'target': '_blank',
      'rel': 'noopener',
      'text': 'Typo list',
    });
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
   *   setAbout: function(string),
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
    const aboutLine =
        makeElement('span', {'class': 'mtf-muted', 'text': ` · ${about}`});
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
                [TAG_ATTRIBUTE]: tag,
                'text': tag,
              }),
              aboutLine,
            ]),
            closeButton,
          ]),
          body,
          note,
          actions,
        ]);
    let step = '';
    let busy = false;
    // A card that fixed its post slides away.
    const close = () => step === 'fixed' ? slideAway(card) : closeCard(card);
    const say = (text, isError = true) => {
      note.textContent = text;
      note.classList.toggle('mtf-note-plain', !isError);
    };
    const show = (name, content, buttons, focus = null) => {
      const hadFocus = card.contains(document.activeElement);
      step = name;
      card.dataset.step = name;
      say('');
      detachAutocomplete(body);
      body.replaceChildren(...content);
      actions.replaceChildren(...buttons);
      schedulePaint();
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
      setAbout: text => {
        aboutLine.textContent = ` · ${text}`;
      },
    };
  }

  /**
   * The posts a card asks about, and where they are shown.
   *   - `posts`: their ids, the first first. On a post list more join
   *     while the card is open (the same tag put on more posts).
   *   - `fixed`: those a fix reached.
   *   - `onList`: whether they are on a post list (quick edit, tag
   *     script), not on their own page.
   *   - `script`: whether the tag script put the tag in, so a fix
   *     changes the script too.
   *   - `done`: no more posts join (the card was answered).
   *   - `joined`: tells the card that posts joined.
   *
   * @typedef {{
   *   posts: !Array<number>,
   *   fixed: !Set<number>,
   *   onList: boolean,
   *   script: boolean,
   *   done: boolean,
   *   joined: function(),
   * }}
   */
  let CardTarget;

  /**
   * @param {!Array<number>} posts
   * @param {boolean=} onList
   * @param {boolean=} script
   * @return {!CardTarget}
   */
  function makeTarget(posts, onList = false, script = false) {
    return {
      posts: [...posts],
      fixed: new Set(),
      onList,
      script,
      done: false,
      joined: () => {},
    };
  }

  /**
   * @param {string} base What a card says after its tag for one post.
   * @param {!CardTarget} target
   * @return {string} That, and on how many posts when more than one.
   */
  function aboutText(base, target) {
    const count = target.posts.length;
    if (count < 2) {
      return base;
    }
    return base ? `${base} · on ${count} posts` : `on ${count} posts`;
  }

  /**
   * From a card: takes one tag off its posts, puts another on, and shows
   * how it went. On a post's page, the page follows (showFixed). On a
   * post list, the tag script is changed first when it put the tag in,
   * so that the posts it is used on meanwhile get the right tag; then
   * the posts are fixed one after another, those that join on the way
   * too, and each preview takes its new tags.
   *
   * @param {!CardFrame} frame
   * @param {!CardTarget} target
   * @param {string} wrong The tag to take off.
   * @param {string} right The tag to put on.
   */
  async function runFix(frame, target, wrong, right) {
    correctedCards.add(frame.card);
    frame.setBusy(true);
    if (!target.onList) {
      const postId = target.posts[0];
      frame.say('Fixing…', false);
      const {problem, tagString, put} = await fixPost(postId, wrong, right);
      if (problem !== '') {
        showFixFailed(frame, target, wrong, right, problem);
      } else {
        target.fixed.add(postId);
        target.done = true;
        // Before the page reloads.
        answerHeld(frame.card);
        showFixedCard(
            frame, showFixed(postId, wrong, put, tagString, frame.card));
      }
      return;
    }
    if (target.script) {
      swapInTagScripts(wrong, right);
    }
    let failed = 0;
    let problem = '';
    for (let index = 0; ; index++) {
      if (index >= target.posts.length) {
        // The edits seen meanwhile and not asked about yet: their posts
        // join now, or the card would be answered without them.
        askAboutListNow();
        if (index >= target.posts.length) {
          break;
        }
      }
      const postId = target.posts[index];
      if (target.fixed.has(postId)) {
        continue;
      }
      const count = target.posts.length;
      frame.say(count < 2 ? 'Fixing…' :
        `Fixing ${target.fixed.size + failed + 1} / ${count}…`, false);
      const result = await fixPost(postId, wrong, right);
      if (result.problem !== '') {
        failed++;
        problem ||= result.problem;
        if (result.later) {
          // Danbooru wants a pause: the others would fail the same way.
          failed = count - target.fixed.size;
          break;
        }
        continue;
      }
      target.fixed.add(postId);
      showPreviewTags(postId, result.tagString);
    }
    if (failed > 0) {
      const count = target.posts.length;
      showFixFailed(frame, target, wrong, right, count < 2 ? problem :
        `Not fixed on ${failed} of ${count} posts. ${problem}`);
      return;
    }
    target.done = true;
    showFixedCard(frame, 'stay');
  }

  /**
   * @param {!CardFrame} frame
   * @param {!CardTarget} target
   * @param {string} wrong
   * @param {string} right
   * @param {string} problem What went wrong, in words.
   */
  function showFixFailed(frame, target, wrong, right, problem) {
    frame.setBusy(false);
    frame.say(problem);
    const retry = frame.button(
        'Retry', () => runFix(frame, target, wrong, right), true);
    frame.actions.replaceChildren(
        retry, frame.button('Not now', frame.close));
    if (frame.card.contains(document.activeElement)) {
      retry.focus();
    }
  }

  /**
   * Shows on a card that its post was fixed. Its place goes to the next
   * question at once. With the page staying for a form that has no
   * changes, the card leaves by itself; with changes in the form, it
   * stays, and offers to reload once no question is left.
   *
   * @param {!CardFrame} frame
   * @param {string} outcome What showFixed did.
   */
  function showFixedCard(frame, outcome) {
    if (outcome === 'reload') {
      frame.say('Fixed. Reloading…', false);
      return;
    }
    frame.setBusy(false);
    if (outcome === 'stay') {
      frame.show('fixed', ['Fixed.'], []);
      showWaiting();
      setTimeout(() => slideAway(frame.card), FIXED_HOLD_MS);
      return;
    }
    const view = () => {
      const alone = openQuestions(frame.card) === 0;
      frame.show(
          'fixed',
          [alone ? 'Fixed. Reload to refresh the tag list.' : 'Fixed.'],
          alone ? [
            frame.button('Reload', () => location.reload(), true),
            frame.button('Close', frame.close),
          ] : [frame.button('Close', frame.close)]);
    };
    fixedViews.set(frame.card, view);
    view();
    showWaiting();
  }

  /**
   * @param {!Array<!HTMLElement>} chips
   * @return {!Array<!Node>} A card's line of the tags that may have been
   *     meant: an arrow from the card's tag, then the chips. The box says
   *     what is asked; each card names its tags only.
   */
  function candidateLine(chips) {
    return [
      makeElement(
          'span', {'class': 'mtf-arrow', 'aria-hidden': 'true', 'text': '→'}),
      ...chips,
    ];
  }

  /**
   * @param {!CardFrame} frame
   * @param {!CardTarget} target
   * @param {string} tag The tag on the posts.
   * @param {string} name A tag that may have been meant.
   * @return {!HTMLButtonElement} A chip that swaps the two on the posts.
   */
  function makeSwapChip(frame, target, tag, name) {
    const chip = frame.button(name, () => runFix(frame, target, tag, name));
    chip.className = 'mtf-chip';
    chip.setAttribute(TAG_ATTRIBUTE, name);
    chip.setAttribute('aria-label', `Swap for ${name}`);
    chip.title = `Swap for ${name}`;
    return chip;
  }

  /**
   * @param {{tag: string, to: string}} watch A watch pair whose first
   *     tag was added.
   * @param {!CardTarget} target The posts it was added to.
   * @return {!HTMLElement} The card that asks whether the other tag was
   *     meant, and swaps the two on the posts when it was. Nothing is
   *     remembered: the next time is asked about again.
   */
  function makeWatchCard(watch, target) {
    const {tag, to} = watch;
    const frame = makeCardFrame(
        `Did you mean ${to}? ${tag}`, tag, aboutText('watch pair', target));
    target.joined = () => frame.setAbout(aboutText('watch pair', target));
    const stop = () => {
      const {saved} = updateDict(storageOf('localStorage'), dict => {
        // Only the pair the card asked about: it may be another by now.
        if (Object.hasOwn(dict.watches, tag) && dict.watches[tag].to === to) {
          removeWatch(dict, tag, Date.now());
        }
      });
      if (saved) {
        frame.close();
      } else {
        frame.say('Could not save this.');
      }
    };
    frame.show('ask', candidateLine([makeSwapChip(frame, target, tag, to)]), [
      frame.button('Keep', frame.close),
      asStop(frame.button('Stop watching', stop)),
    ]);
    return frame.card;
  }

  /**
   * @param {!PickQuestion} question
   * @param {!CardTarget} target The posts the tag was added to.
   * @return {!HTMLElement} The card that asks whether another tag was
   *     meant than the one the autocomplete put in, and swaps the two
   *     on the post when one was. The same text putting in the same
   *     tag may be meant one time and a slip the next: Dismiss asks
   *     again the next time, Don't ask again remembers that this text
   *     puts in this tag (keepPick, the Picks list).
   */
  function makePickCard(question, target) {
    const {tag, typed, candidates} = question;
    const frame = makeCardFrame(`Did you mean another tag? ${tag}`, tag,
        aboutText(`typed ${typed}`, target));
    target.joined =
        () => frame.setAbout(aboutText(`typed ${typed}`, target));
    const stop = asStop(frame.button('Don\'t ask again', () => {
      const {result, saved} = updateDict(
          storageOf('localStorage'),
          dict => keepPick(dict, typed, tag, Date.now()));
      if (result === '' && saved) {
        frame.close();
      } else {
        frame.say(result === 'full' ?
          'That list is full.' : 'Could not save this.');
      }
    }));
    stop.title = `Don't ask again when ${typed} puts in ${tag}`;
    const chips =
        candidates.map(name => makeSwapChip(frame, target, tag, name));
    frame.show('ask', candidateLine(chips), [
      frame.button('Dismiss', frame.close),
      stop,
    ]);
    return frame.card;
  }

  /**
   * @param {!Suspect} suspect
   * @param {!CardTarget} target The posts the tag was added to.
   * @param {boolean=} again Whether the question is asked again
   *     (askAgain): when the pair was saved before the page was left,
   *     the card starts at its last step.
   * @return {!HTMLElement} The card that asks whether the tag is a typo,
   *     takes the correct tag, remembers the pair and offers to fix the
   *     posts.
   */
  function makeTypoCard(suspect, target, again = false) {
    const {tag, postCount} = suspect;
    // With more posts than one, their count says enough.
    const about = () =>
      aboutText(target.posts.length < 2 ? countText(postCount) : '', target);
    const frame = makeCardFrame(`Typo? ${tag}`, tag, about());
    const {card, actions, say, show, setBusy, button} = frame;
    /** @type {function()} Brings the last step's words up to date. */
    let refresh = () => {};
    target.joined = () => {
      frame.setAbout(about());
      refresh();
    };

    /** @type {!Array<string>} The similar tags, once Danbooru answered. */
    let similar = [];

    /** The first step: is it a typo? */
    const showAsk = () => {
      const chips = similar.map(name => {
        const chip = button(name, () => savePair(name));
        chip.className = 'mtf-chip';
        chip.setAttribute(TAG_ATTRIBUTE, name);
        chip.setAttribute('aria-label', `Save ${name} as the correct tag`);
        chip.title = `Save ${name} as the correct tag`;
        return chip;
      });
      // Before Danbooru answers, or with nothing close: the line names
      // what the card is about.
      show('ask', chips.length > 0 ? candidateLine(chips) : ['Typo?'], [
        button(chips.length > 0 ? 'Fix to another tag…' : 'Fix…',
            () => showInput(''), true),
        asStop(button('Don\'t ask again', ignore)),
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
          const {ok, checked} = await checkTag(name);
          setBusy(false);
          if (frame.step() !== 'input' || !card.isConnected) {
            return;
          }
          if (checked.known) {
            savePair(checked.name);
            return;
          }
          say(ok ?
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
      attachAutocomplete(input, menuLayer, false);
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
      const ask = makeElement('div');
      refresh = () => {
        const count = target.posts.length;
        ask.textContent = count < 2 ?
          'Fix this post now?' : `Fix these ${count} posts now?`;
      };
      refresh();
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
      content.push(ask);
      const fix = () => runFix(frame, target, tag, correct);
      show('confirm', content, [
        button('Fix now', fix, true),
        button('Not now', frame.close),
      ]);
    };

    const saved = again ?
      loadDict(storageOf('localStorage')).typos : Object.create(null);
    if (Object.hasOwn(saved, tag)) {
      showConfirm(saved[tag].to);
      return card;
    }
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

  /**
   * Looks tags up on Danbooru, all at once.
   *
   * @param {!Array<string>} names
   * @return {!Promise<!Array<!TagCheck>>} checkTag's answer for each.
   */
  function checkTags(names) {
    return Promise.all(names.map(name => checkTag(name)));
  }

  /**
   * @param {string} error A sync's error, as its state names it.
   * @param {{permission: (string|undefined),
   *     retryAt: (number|undefined)}=} extra
   * @return {string} What happened and what to do, in a sentence or two.
   */
  function syncErrorText(error, extra = {}) {
    switch (error) {
      case 'network':
        return 'GitHub could not be reached. Sync tries again by itself.';
      case 'server':
        return 'GitHub had trouble answering. Sync tries again by itself.';
      case 'auth':
        return 'GitHub did not accept the token: it was revoked or has ' +
            'expired. Connect again.';
      case 'permission':
        return extra.permission === 'gist' ?
          'The token lacks the "gist" scope. Connect again with GitHub, ' +
              'or make a token with it ticked.' :
          'The token cannot use your Gists. Connect again with GitHub, or ' +
              'give the token the Gists permission (Read and write).';
      case 'rate': {
        const when = extra.retryAt ? ` until ${new Date(extra.retryAt)
            .toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}` :
            ' a while';
        return `GitHub asks to wait${when} before more requests.`;
      }
      case 'version':
        return 'Your synced lists were written by a newer version of ' +
            'Mistyped Tag Fixer. Update the script.';
      case 'format':
        return 'The file in your synced Gist is not a list this script can ' +
            'read, so it is left alone. Turn sync off with "Also delete ' +
            'the synced Gist", then turn it on again.';
      case 'storage':
        return 'This browser refused to store the synced lists. Free some ' +
            'space for danbooru.donmai.us.';
      case 'busy':
        return 'Another tab is syncing. Try again in a moment.';
      case 'missing':
      case 'invalid':
        return 'GitHub refused a request. Sync tries again by itself; if ' +
            'it keeps failing, report it at ' +
            'github.com/AkaringoP/JavaScripts/issues.';
      default:
        return 'Sync failed. It tries again by itself.';
    }
  }

  /**
   * The typo list's Sync section: off, it says the lists are kept in
   * this browser only and offers to connect GitHub; on, it shows the
   * account and the last sync, with Sync now and Turn off.
   *
   * @param {function()} onListChanged A sync changed the lists here.
   * @param {function(string)} toast Shows a short message on the page.
   * @return {!HTMLElement}
   */
  function makeSyncSection(onListChanged, toast) {
    const storage = () => storageOf('localStorage');
    const content = makeElement('div');
    const note = makeElement('div', {'class': 'mtf-note', 'role': 'status'});
    const section = makeElement('section', {'class': 'mtf-section'}, [
      makeElement('h2', {'class': 'mtf-section-title', 'text': 'Sync'}),
      note,
      content,
    ]);
    const say = (text, isError = true) => {
      note.textContent = text;
      note.classList.toggle('mtf-note-plain', !isError);
    };
    /** @type {string} What the section shows: 'view', 'connect', 'off'. */
    let step = 'view';
    /** @type {number} Counts connect attempts; an old one stops. */
    let attempt = 0;
    /** @type {boolean} A request of this section runs. */
    let working = false;

    const link = (text, href) => makeElement('a', {
      'href': href, 'target': '_blank', 'rel': 'noopener noreferrer',
      'text': text,
    });

    const drawView = () => {
      const connection = readConnection();
      if (!connection) {
        content.replaceChildren(
            makeElement('p', {'class': 'mtf-muted', 'text':
              'Your lists are kept in this browser only. Connect a GitHub ' +
              'account to keep them the same in every browser you use: ' +
              'once connected, they sync by themselves.'}),
            makeElement('div', {'class': 'mtf-actions'}, [
              makeButton('Turn on sync…', () => startConnect(), true),
            ]));
        return;
      }
      const state = readSyncState(storage());
      const status = syncing ? 'Syncing…' : state.syncedAt ?
        `Last synced ${new Date(state.syncedAt).toLocaleString()}.` :
        'Not synced yet.';
      const account = connection.login ?
        `Synced through GitHub as ${connection.login}. ` :
        'Synced through GitHub. ';
      const actions = [makeButton('Sync now', () => syncNow(), true)];
      if (state.error === 'auth' || state.error === 'permission') {
        actions.push(makeButton('Connect again…', () => startConnect(true)));
      }
      actions.push(makeButton('Turn off…', () => {
        step = 'off';
        say('');
        draw();
      }));
      for (const action of actions) {
        action.disabled = syncing || working;
      }
      const error = state.error ? makeElement('p', {'class': 'mtf-error',
        'text': syncErrorText(state.error,
            {permission: state.permission, retryAt: state.retryAt})}) : '';
      content.replaceChildren(
          makeElement('p', {'class': 'mtf-muted', 'text':
            account + status}),
          error,
          makeElement('div', {'class': 'mtf-actions'}, actions));
    };

    const syncNow = async () => {
      say('');
      const outcome = await runSync('now');
      if (outcome.status === 'done') {
        say(outcome.changed ? 'Synced: the lists here changed.' :
          'Synced: nothing new.', false);
      } else if (outcome.status === 'busy' || outcome.status === 'waiting') {
        say(syncErrorText(outcome.status === 'busy' ? 'busy' : 'rate',
            {retryAt: readSyncState(storage()).retryAt}));
      }
      draw();
    };

    /** The confirmation of turning sync off. */
    const drawOff = () => {
      const alsoDelete = makeElement('input', {'type': 'checkbox'});
      const cancelOff = makeButton('Cancel', () => {
        step = 'view';
        say('');
        draw();
      });
      const turnOff = makeElement('button', {'type': 'button',
        'class': 'button-danger button-sm', 'text': 'Turn off'});
      turnOff.addEventListener('click', async (event) => {
        // Only a real press: nothing a page script clicks.
        if (!event.isTrusted || working) return;
        working = true;
        turnOff.disabled = true;
        say('Turning off…', false);
        try {
          await turnOffSync(alsoDelete.checked);
          step = 'view';
          say(alsoDelete.checked ? 'Sync is off, and the synced Gist is ' +
              'deleted.' : 'Sync is off.', false);
        } catch (error) {
          say(`Sync is still on. ${error instanceof GitHubError ?
            syncErrorText(error.failure, error.extra) : 'Try again.'}`);
        }
        working = false;
        draw();
      });
      content.replaceChildren(
          makeElement('p', {'text': 'Turn sync off in this browser? Your ' +
            'lists stay here, and the synced Gist stays on GitHub.'}),
          makeElement('label', {'class': 'mtf-check'}, [alsoDelete,
            ' Also delete the synced Gist. Other browsers that still sync ' +
            'make it again: turn sync off there too.']),
          makeElement('div', {'class': 'mtf-actions'}, [
            turnOff,
            cancelOff,
          ]));
      cancelOff.focus();
    };

    /**
     * Connects with a token, from GitHub or pasted.
     * @param {string} token
     * @param {number} mine The attempt it belongs to.
     */
    const connectWith = async (token, mine) => {
      say('Connecting…', false);
      working = true;
      try {
        const outcome = await connectSync(token);
        if (mine !== attempt) return;
        if (outcome.status === 'done') {
          step = 'view';
          say(outcome.changed ? 'Sync is on: the lists here now hold ' +
              'what was synced before.' : 'Sync is on.', false);
        } else {
          step = 'view';
          say(`Sync could not start. ${syncErrorText(outcome.error)}`);
        }
      } catch (error) {
        if (mine === attempt) {
          step = 'view';
          say(`Sync could not start. ${error instanceof GitHubError ?
            syncErrorText(error.failure, error.extra) : 'Try again.'}`);
        }
      } finally {
        working = false;
        if (mine === attempt) draw();
      }
    };

    /** Cancels connecting: back to the view, nothing kept. */
    const cancelConnect = () => {
      attempt++;
      step = 'view';
      say('');
      draw();
    };

    /**
     * The first step of turning sync on: what it does, before anything is
     * asked of GitHub.
     * @param {boolean=} again Connecting again (the token was refused):
     *     says so in place of what sync does.
     */
    const startConnect = (again = false) => {
      attempt++;
      step = 'connect';
      say('');
      const intro = again ?
        'The token sync uses was revoked or cannot use your Gists: ' +
            'connect GitHub again. Your Gist and your lists stay as they ' +
            'are. ' :
        'Keeps your lists the same in every browser you use, through a ' +
            'secret Gist in your own GitHub account. ';
      const withGitHub =
          makeButton('Connect with GitHub', () => showCode(), true);
      content.replaceChildren(
          makeElement('p', {}, [intro, link('How sync works', SYNC_HELP)]),
          makeElement('div', {'class': 'mtf-actions'}, [
            withGitHub,
            makeButton('Use a token instead', () => pasteToken()),
            makeButton('Cancel', cancelConnect),
          ]));
      withGitHub.focus();
    };

    /** Turning sync on with a token pasted from GitHub's pages. */
    const pasteToken = () => {
      attempt++;
      say('');
      const tokenField = makeElement('input', {
        'type': 'password', 'autocomplete': 'new-password',
        'aria-label': 'GitHub token', 'placeholder': 'GitHub token',
        'spellcheck': 'false',
      });
      const useToken = makeButton('Connect', () => {
        const token = tokenField.value.trim();
        if (!isTokenShaped(token)) {
          say('That is not a GitHub token. It starts with github_pat_ or ' +
              'ghp_.');
          return;
        }
        attempt++;
        connectWith(token, attempt);
      }, true);
      content.replaceChildren(
          makeElement('p', {}, [
            'Make a token on GitHub with the Gists permission (',
            link('fine-grained', GITHUB_TOKEN_PAGE), ' or ',
            link('classic', GITHUB_CLASSIC_TOKEN_PAGE),
            '), then paste it here.',
          ]),
          makeElement('div', {'class': 'mtf-add'}, [tokenField, useToken]),
          makeElement('div', {'class': 'mtf-actions'}, [
            makeButton('Connect with GitHub instead', () => showCode()),
            makeButton('Cancel', cancelConnect),
          ]));
      tokenField.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          useToken.click();
        }
      });
      tokenField.focus();
    };

    /** GitHub's device code, and waiting for the person to enter it. */
    const showCode = async () => {
      const mine = ++attempt;
      say('Asking GitHub for a code…', false);
      const code = makeElement('div', {'class': 'mtf-code'});
      const openGitHub = makeButton('Open GitHub', () => {}, true);
      const copyCode = makeButton('Copy code', () => {});
      openGitHub.disabled = true;
      copyCode.disabled = true;
      content.replaceChildren(
          makeElement('p', {'text': 'Sign in to GitHub and enter this ' +
            'code.'}),
          code,
          makeElement('div', {'class': 'mtf-actions'}, [
            openGitHub, copyCode,
            makeButton('Use a token instead', () => pasteToken()),
            makeButton('Cancel', cancelConnect),
          ]));
      let grant;
      try {
        grant = await requestDeviceCode();
      } catch (error) {
        if (mine === attempt) {
          say(`GitHub gave no code. ${error instanceof GitHubError ?
            syncErrorText(error.failure, error.extra) : 'Try again.'}`);
        }
        return;
      }
      if (mine !== attempt) return;
      code.textContent = grant.userCode;
      const copy = async () => {
        try {
          await navigator.clipboard.writeText(grant.userCode);
          toast('Copied the code. Paste it on GitHub.');
        } catch (error) {
          toast('Could not copy the code: type it in on GitHub.');
        }
      };
      openGitHub.disabled = false;
      copyCode.disabled = false;
      openGitHub.addEventListener('click', () => {
        window.open(grant.page, '_blank', 'noopener,noreferrer');
      });
      copyCode.addEventListener('click', copy);
      openGitHub.focus();
      // The code goes on the clipboard at once; it stays shown here too.
      copy();
      say('Waiting for GitHub…', false);
      let token;
      try {
        token = await waitForToken(grant,
            () => mine !== attempt);
      } catch (error) {
        if (mine !== attempt) return;
        if (error instanceof DeviceFlowError) {
          say(error.end === 'denied' ? 'GitHub was not allowed to connect.' :
            'The code ran out. Try again.');
        } else {
          say(`Sync could not start. ${error instanceof GitHubError ?
            syncErrorText(error.failure, error.extra) : 'Try again.'}`);
        }
        step = 'view';
        draw();
        return;
      }
      connectWith(token, mine);
    };

    const draw = () => {
      if (step === 'off') {
        drawOff();
      } else if (step === 'view') {
        drawView();
      }
    };

    const listener = (changed) => {
      if (changed) onListChanged();
      if (step === 'view') drawView();
    };
    syncListeners.add(listener);
    const onStorage = (event) => {
      if (event.key === SYNC_STATE_KEY) listener();
    };
    window.addEventListener('storage', onStorage);
    draw();
    return section;
  }

  /**
   * @return {!HTMLElement} The typo list's page: a filter, then the typo
   *     pairs, the watch pairs, the ignored tags and the kept
   *     autocomplete picks, each in a section that folds, with a way to
   *     remove an entry and, for the pairs, to add one; then this
   *     browser's settings and sync.
   */
  function makeListPage() {
    const storage = () => storageOf('localStorage');
    const filter = makeElement('input', {
      'type': 'search',
      'class': 'mtf-filter',
      'aria-label': 'Filter',
      'placeholder': 'Filter by tag',
      'autocomplete': 'off',
      'autocapitalize': 'off',
      'spellcheck': 'false',
    });
    const clear = makeElement('button', {
      'type': 'button',
      'class': 'mtf-clear-filter',
      'aria-label': 'Clear the filter',
      'title': 'Clear the filter',
    }, ['×']);
    const page = makeElement('div', {'class': 'mtf-page'}, [
      makeElement('h1', {'class': 'mtf-page-title', 'text': 'Typo list'}),
      makeElement(
          'div', {'class': 'mtf-search'}, [makeIcon('search'), filter, clear]),
    ]);

    /** @type {boolean} Whether the page waits for Danbooru. */
    let busy = false;
    const setBusy = value => {
      busy = value;
      page.classList.toggle('mtf-busy', value);
      page.setAttribute('aria-busy', String(value));
    };
    const button = (text, onClick, primary = false) =>
      makeButton(text, () => {
        if (!busy) {
          onClick();
        }
      }, primary);

    /** @const {!Array<function(!Dict, string)>} Draws each list again. */
    const drawers = [];
    /** @const {!Set<string>} The keys of the sections opened. */
    const opened = readOpenSections(storage());
    const render = () => {
      const dict = loadDict(storage());
      const query = normalizeTagName(filter.value);
      clear.hidden = filter.value === '';
      for (const draw of drawers) {
        draw(dict, query);
      }
    };

    /**
     * A section: its heading, what the list does and a line for what
     * went wrong, then the list, under a bar that folds it and counts
     * its entries. The list starts folded; while a filter is typed every
     * list shows what matches it.
     *
     * @param {string} key The section's name in the opened ones kept.
     * @param {string} title
     * @param {!Array<string>} nouns What an entry is called, one and
     *     more: the bar counts them.
     * @param {string} about What the list does, in a sentence.
     * @param {function(!Dict): !Array<{
     *   name: string,
     *   tags: !Array<string>,
     *   content: !Array<!Node|string>,
     * }>} entriesOf The list's entries: the tag each goes by, the tags
     *     the filter looks in and what its row shows.
     * @param {function(!Dict, string, number)} remove Takes an entry
     *     out.
     * @return {{
     *   section: !HTMLElement,
     *   fold: !HTMLElement,
     *   say: function(string, boolean=),
     * }} `fold` is the bar the list folds under: what goes before it is
     *     shown either way.
     */
    const makeSection = (key, title, nouns, about, entriesOf, remove) => {
      const note = makeElement('div', {'class': 'mtf-note', 'role': 'status'});
      const list = makeElement('ul', {'class': 'mtf-list', 'id': `mtf-${key}`});
      const fold = makeElement('button', {
        'type': 'button',
        'class': 'mtf-fold-section',
        'aria-controls': list.id,
      });
      // Where the focus goes when the list's last row goes.
      const heading = makeElement('h2', {
        'class': 'mtf-section-title',
        'text': title,
        'tabindex': '-1',
      });
      const section = makeElement(
          'section', {'class': 'mtf-section', 'data-section': key}, [
            heading,
            makeElement('div', {'class': 'mtf-muted', 'text': about}),
            note,
            fold,
            list,
          ]);
      const counted = count => `${count} ${nouns[count === 1 ? 0 : 1]}`;
      const say = (text, isError = true) => {
        note.textContent = text;
        note.classList.toggle('mtf-note-plain', !isError);
      };
      fold.addEventListener('click', () => {
        if (opened.has(key)) {
          opened.delete(key);
        } else {
          opened.add(key);
        }
        rememberOpenSections(storage(), opened);
        render();
      });
      drawers.push((dict, query) => {
        const all = entriesOf(dict)
            .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
        const entries = query === '' ? all :
          all.filter(entry => entry.tags.some(tag => tag.includes(query)));
        // A filter shows its matches in every list: folding waits. An
        // empty list has nothing to show; the bar says so.
        const open = entries.length > 0 && (query !== '' || opened.has(key));
        fold.textContent = all.length === 0 ? `No ${nouns[1]} yet` :
          query !== '' ? `${entries.length} of ${counted(all.length)} match` :
          `${open ? 'Hide' : 'Show'} ${counted(all.length)}`;
        list.hidden = !open;
        fold.setAttribute('aria-expanded', String(open));
        fold.disabled = query !== '' || all.length === 0;
        list.replaceChildren(...entries.map(({name, content}, index) => {
          const removeButton = button('Remove', () => {
            const {saved} = updateDict(
                storage(), dict => remove(dict, name, Date.now()));
            say(saved ? '' : 'Could not save this.');
            render();
            // The focus stays in the list: on the row that took the
            // removed one's place.
            const buttons = list.querySelectorAll('button');
            const next = buttons[Math.min(index, buttons.length - 1)] ??
                (fold.disabled ? heading : fold);
            next.focus();
          });
          removeButton.className = 'mtf-remove';
          removeButton.replaceChildren(makeIcon('trash'));
          removeButton.setAttribute('aria-label', `Remove ${name}`);
          removeButton.title = 'Remove';
          return makeElement('li', {}, [
            makeElement('span', {'class': 'mtf-pair'}, content),
            removeButton,
          ]);
        }));
        for (const tag of list.querySelectorAll(`[${TAG_ATTRIBUTE}]`)) {
          markMatches(tag, query);
        }
      });
      return {section, fold, say};
    };

    /**
     * The row that adds a pair to a list: two tags and Add. The tags
     * are looked up on Danbooru first; one that has no posts is asked
     * about once (the button turns into "Add anyway").
     *
     * @param {{say: function(string, boolean=), fold: !HTMLElement}}
     *     section
     * @param {string|!Array<string>} first What the first input is for:
     *     one name, or the placeholder and the longer name a screen
     *     reader says (a placeholder must fit a phone's narrow input).
     * @param {string|!Array<string>} second The same, for the second.
     * @param {function(string, string, boolean): !Promise<{
     *   error: (string|undefined),
     *   ask: (string|undefined),
     *   done: (string|undefined),
     * }>} add Adds the pair of the two names; its third argument says
     *     the user asked for it anyway. `error`: why not. `ask`: what to
     *     ask before adding it anyway. `done`: what was added.
     */
    const addPairRow = (section, first, second, add) => {
      const input = names => {
        const [placeholder, label = placeholder] = [names].flat();
        return makeElement('input', {
          'type': 'text',
          'aria-label': label,
          'placeholder': placeholder,
          'autocomplete': 'off',
          'autocapitalize': 'off',
          'spellcheck': 'false',
        });
      };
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
        attachAutocomplete(field, page, false);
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
      section.fold.before(makeElement(
          'div', {'class': 'mtf-add mtf-add-pair'},
          [inputs[0], '→', inputs[1], addButton]));
    };

    const pairContent = (from, to) =>
      [makeTagName(from), ' → ', makeTagName(to)];

    const typoSection = makeSection(
        'typos', 'Typo pairs', ['pair', 'pairs'],
        'Replaced without asking when you submit.',
        dict => Object.entries(dict.typos).map(([name, entry]) => ({
          name,
          tags: [name, entry.to],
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
      const [typed, meant] = await Promise.all(
          [checkTag(typo, false), isSaved ? null : checkTag(to)]);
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
        'watches', 'Watch pairs', ['pair', 'pairs'],
        'When you add the first tag, a card asks whether you meant the ' +
            'second. Nothing is replaced.',
        dict => Object.entries(dict.watches).map(([name, entry]) => ({
          name,
          tags: [name, entry.to],
          content: pairContent(name, entry.to),
        })),
        removeWatch);
    addPairRow(
        watchSection, 'Tag', ['Meant tag', 'Tag you may have meant'],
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
        'ignored', 'Ignored tags', ['tag', 'tags'],
        'Never asked about. Remove one to be asked again.',
        dict => Object.keys(dict.ignored).map(
            name => ({name, tags: [name], content: [makeTagName(name)]})),
        unignoreTag);

    const pickSection = makeSection(
        'picks', 'Kept picks', ['pick', 'picks'],
        'Text that starts with the first is meant to take the second ' +
            'from the autocomplete. Another tag it takes is asked about.',
        dict => Object.keys(dict.picks).map(key => {
          const {typed, chosen} = readPickKey(key);
          return {
            name: key,
            tags: [typed, chosen],
            content: pairContent(typed, chosen),
          };
        }),
        removePick);

    /** @type {number} The timer that takes the page's toast away. */
    let toastTimer = 0;
    const toast = text => {
      page.querySelector('.mtf-page-toast')?.remove();
      clearTimeout(toastTimer);
      const shown = makeElement(
          'div', {'class': 'mtf-page-toast', 'role': 'status', text});
      page.append(shown);
      toastTimer = setTimeout(() => shown.remove(), PAGE_TOAST_MS);
    };
    const settings = makeSettingsSection();
    const syncSection = makeSyncSection(render, toast);
    page.append(
        typoSection.section, watchSection.section, ignoredSection.section,
        pickSection.section, settings.section, syncSection,
        makeElement('div', {
          'class': 'mtf-page-foot mtf-muted',
          'text': `${SCRIPT_NAME} v${SCRIPT_VERSION}`,
        }));
    render();

    filter.addEventListener('input', render);
    const clearFilter = () => {
      filter.value = '';
      render();
      filter.focus();
    };
    clear.addEventListener('click', clearFilter);
    // Esc empties the filter, as the browser's own search box does.
    filter.addEventListener('keydown', event => {
      if (event.key === 'Escape' && filter.value !== '' &&
          !event.isComposing) {
        event.preventDefault();
        clearFilter();
      }
    });
    // Keys typed on the page are the page's: Danbooru's shortcuts listen
    // on document.
    for (const type of ['keydown', 'keypress', 'keyup']) {
      page.addEventListener(type, event => event.stopPropagation());
    }
    // What another tab saves: a card's answer, a sync.
    window.addEventListener('storage', event => {
      if (event.key === STORAGE_KEY || event.key === null) {
        render();
      }
      if (event.key === SETTINGS_KEY || event.key === null) {
        settings.draw();
      }
    });
    return page;
  }

  /**
   * @return {{section: !HTMLElement, draw: function()}} The typo list's
   *     Settings section: this browser's settings, saved as they change.
   *     `draw` shows them as saved.
   */
  function makeSettingsSection() {
    const storage = () => storageOf('localStorage');
    const note = makeElement('div', {'class': 'mtf-note', 'role': 'status'});
    const shown = makeElement(
        'select', {'id': 'mtf-questions-shown', 'class': 'mtf-select'},
        QUESTION_LIMITS.map(limit => makeElement('option', {
          'value': String(limit),
          'text': limit === 0 ? 'All' : String(limit),
        })));
    const positions = makeElement(
        'select', {'id': 'mtf-pick-positions', 'class': 'mtf-select'},
        PICK_POSITIONS.map(count => makeElement('option', {
          'value': String(count),
          'text': count === 1 ? 'The first' : `The first ${count}`,
        })));
    const section = makeElement(
        'section', {'class': 'mtf-section', 'data-section': 'settings'}, [
          makeElement('h2', {'class': 'mtf-section-title', 'text': 'Settings'}),
          makeElement('div', {
            'class': 'mtf-muted',
            'text': 'Kept in this browser only: they are not synced.',
          }),
          note,
          makeElement('div', {'class': 'mtf-setting mtf-helped'}, [
            makeElement('label', {
              'for': shown.id,
              'text': 'Questions shown at once',
            }),
            shown,
            makeHelp('mtf-help-questions', 'About questions shown at once',
                'After a save, the rest wait until one is answered.'),
          ]),
          makeElement('div', {'class': 'mtf-setting mtf-helped'}, [
            makeElement('label', {
              'for': positions.id,
              'text': 'Menu items picked by place',
            }),
            positions,
            makeHelp('mtf-help-positions', 'About menu items picked by place',
                'A tap on one of the autocomplete menu\'s first items ' +
                'is noted. Further down, a tag was read before the tap.'),
          ]),
        ]);
    const habits = makeHabitsSetting();
    section.append(...habits.parts);
    const draw = () => {
      const settings = readSettings(storage());
      shown.value = String(settings.questionsShown);
      positions.value = String(settings.pickPositions);
      habits.draw();
    };
    const saveOnChange = (select, name) => {
      select.addEventListener('change', () => {
        const saved = saveSettings(storage(), {
          ...readSettings(storage()),
          [name]: Number(select.value),
        });
        note.textContent = saved ? '' : 'Could not save this.';
        if (!saved) {
          draw();
        }
      });
    };
    saveOnChange(shown, 'questionsShown');
    saveOnChange(positions, 'pickPositions');
    draw();
    return {section, draw};
  }

  /**
   * @param {string} id The tip's id.
   * @param {string} label The button's name for a screen reader.
   * @param {string} text What the tip says.
   * @return {!HTMLElement} An (i) button and its tip, under the row it
   *     ends. The tip shows under the pointer, on focus from the keyboard
   *     and after a tap or a click; a second tap, a tap elsewhere or
   *     Escape hides it.
   */
  function makeHelp(id, label, text) {
    const tip = makeElement('span', {
      'id': id,
      'class': 'mtf-help-tip',
      'role': 'tooltip',
      'text': text,
    });
    const button = makeElement('button', {
      'type': 'button',
      'class': 'mtf-help',
      'aria-label': label,
      'aria-describedby': id,
      'aria-controls': id,
      'aria-expanded': 'false',
    }, [makeIcon('info')]);
    const wrap = makeElement('span', {'class': 'mtf-help-wrap'}, [
      button, tip]);
    const open = value => {
      button.setAttribute('aria-expanded', String(value));
    };
    // The tip starts at the row's left: it reaches under the (i) too,
    // wherever the row's text has pushed it, so the pointer gets to it.
    const reach = () => {
      const row = wrap.closest('.mtf-helped');
      if (!row) return;
      const rowBox = row.getBoundingClientRect();
      const right = button.getBoundingClientRect().right - rowBox.left;
      tip.style.minWidth = `${Math.min(right, rowBox.width)}px`;
    };
    for (const type of ['pointerenter', 'focusin', 'click']) {
      wrap.addEventListener(type, reach);
    }
    button.addEventListener('click', () => {
      wrap.classList.remove('mtf-help-hidden');
      open(button.getAttribute('aria-expanded') !== 'true');
    });
    document.addEventListener('pointerdown', event => {
      if (!wrap.contains(/** @type {?Node} */ (event.target))) {
        open(false);
      }
    });
    // In the capture phase: the Typo list page keeps its keys from
    // document.
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      open(false);
      // Hidden even while the pointer or the focus stays on it; another
      // Escape (the filter's, a menu's) leaves it alone.
      if (wrap.matches(':hover') ||
          wrap.contains(document.activeElement)) {
        wrap.classList.add('mtf-help-hidden');
      }
    }, true);
    wrap.addEventListener('pointerleave', () => {
      wrap.classList.remove('mtf-help-hidden');
    });
    wrap.addEventListener('focusout', event => {
      wrap.classList.remove('mtf-help-hidden');
      // Tab goes on: the tip would lie over the next control. A tap
      // elsewhere, with no element to take the focus, is pointerdown's.
      const next = /** @type {?Node} */ (event.relatedTarget);
      if (next && !wrap.contains(next)) {
        open(false);
      }
    });
    return wrap;
  }

  /**
   * @param {number} count
   * @return {string} How many typing habits there are, in words.
   */
  function habitsText(count) {
    return count === 0 ? 'none yet' :
      count === 1 ? '1 kept' : `${count.toLocaleString('en-US')} kept`;
  }

  /**
   * @return {{parts: !Array<!HTMLElement>, draw: function()}} The
   *     typing habits in the Settings section: how many there are, and
   *     Forget, asked again before anything is forgotten. `draw` shows
   *     the record as stored, and leaves an open question alone; so
   *     does the tab coming back into view.
   */
  function makeHabitsSetting() {
    const count = makeElement('span', {'id': 'mtf-habit-count'});
    const actions = makeElement('span', {'class': 'mtf-setting'});
    const note = makeElement('div', {'class': 'mtf-note', 'role': 'status'});
    const row = makeElement('div', {'class': 'mtf-setting mtf-helped'}, [
      makeElement('span', {'text': 'Typing habits:'}),
      count,
      actions,
      makeHelp('mtf-help-habits', 'About typing habits',
          'What you typed and the tag Tab or a tap put in, with how ' +
          'often: kept in this browser\'s userscript manager to check ' +
          'later picks. Never synced or sent anywhere.'),
    ]);
    let asking = false;
    const show = () => {
      asking = false;
      const now = Date.now();
      const habits = readHabits(now);
      const total = habits ? liveHabits(habits, dayOf(now)) : 0;
      count.textContent = habits ? habitsText(total) :
        'not kept: the userscript manager\'s storage cannot be reached';
      const forget = makeButton('Forget typing habits', () => {
        note.textContent = '';
        confirm();
      });
      forget.disabled = total === 0;
      actions.replaceChildren(...habits ? [forget] : []);
    };
    const draw = () => {
      if (!asking) {
        show();
      }
    };
    // Another tab's saves change the record without a storage event.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        draw();
      }
    });
    const confirm = () => {
      asking = true;
      const yes = makeElement('button', {'type': 'button',
        'class': 'button-danger button-sm', 'text': 'Forget'});
      yes.addEventListener('click', event => {
        // Only a real press: nothing a page script clicks.
        if (!event.isTrusted) return;
        note.textContent = forgetHabits() ?
          'Typing habits forgotten.' : 'Could not forget them.';
        show();
      });
      const no = makeButton('Cancel', show);
      actions.replaceChildren(
          makeElement('span', {
            'text': 'Forget all typing habits? This cannot be undone.',
          }),
          yes, no);
      no.focus();
    };
    show();
    return {parts: [row, note], draw};
  }

  /**
   * @const {!Object<string, {viewBox: string, filled: boolean,
   *     shapes: !Array<!Array<string|!Object<string, string>>>}>}
   * The icons: the filter's magnifier, drawn in lines, and Remove's
   * trash can, Danbooru's own (delete_icon in icon_helper.rb, the
   * symbol "delete" in public/images/icons.svg; danbooru/danbooru
   * 3315bd4).
   */
  const ICONS = {
    info: {
      viewBox: '0 0 24 24',
      filled: false,
      shapes: [
        ['circle', {cx: '12', cy: '12', r: '9'}],
        ['path', {d: 'M12 11v5.5M12 7.5v.01'}],
      ],
    },
    search: {
      viewBox: '0 0 24 24',
      filled: false,
      shapes: [
        ['circle', {cx: '10.5', cy: '10.5', r: '6.5'}],
        ['path', {d: 'M15.5 15.5L20 20'}],
      ],
    },
    trash: {
      viewBox: '0 0 448 512',
      filled: true,
      shapes: [['path', {d: 'M135.2 17.7L128 32H32C14.3 32 0 46.3 0 64' +
          'S14.3 96 32 96H416c17.7 0 32-14.3 32-32s-14.3-32-32-32H320' +
          'l-7.2-14.3C307.4 6.8 296.3 0 284.2 0H163.8c-12.1 0-23.2 ' +
          '6.8-28.6 17.7zM416 128H32L53.2 467c1.6 25.3 22.6 45 47.9 45' +
          'H346.9c25.3 0 46.3-19.7 47.9-45L416 128z'}]],
    },
  };

  /**
   * @param {string} name One of ICONS.
   * @return {!SVGElement} The icon, in the colour of the text round it.
   */
  function makeIcon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    const {viewBox, filled, shapes} = ICONS[name];
    svg.setAttribute('class', `mtf-icon mtf-icon-${name}` +
        (filled ? ' mtf-icon-filled' : ''));
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('aria-hidden', 'true');
    for (const [shapeName, attributes] of shapes) {
      const shape = document.createElementNS(SVG_NS, shapeName);
      for (const [key, value] of Object.entries(attributes)) {
        shape.setAttribute(key, value);
      }
      svg.append(shape);
    }
    return svg;
  }

  /**
   * The typo list's tab title before the page took it, so it can be
   * given back when the page stands down.
   *
   * @type {?string}
   */
  let titleBeforeList = null;

  /**
   * At document-start on the typo list's page: hides Danbooru's 404
   * until the list takes its place, and names the tab the moment the
   * parser makes its <title>, so "Page not found" never shows.
   */
  function cloakListPage() {
    const apply = () => {
      const parent = document.head ?? document.documentElement;
      if (parent && !document.getElementById(LIST_CLOAK_ID)) {
        const style = document.createElement('style');
        style.id = LIST_CLOAK_ID;
        style.textContent = LIST_CLOAK_CSS;
        parent.append(style);
      }
      if (document.querySelector('title') && document.title !== LIST_TITLE) {
        titleBeforeList ??= document.title;
        document.title = LIST_TITLE;
      }
      return Boolean(parent) && document.title === LIST_TITLE;
    };
    if (apply()) {
      return;
    }
    const observer = new MutationObserver(() => {
      if (apply()) {
        observer.disconnect();
      }
    });
    observer.observe(document, {childList: true, subtree: true});
    document.addEventListener('DOMContentLoaded', () => {
      apply();
      observer.disconnect();
    }, {once: true});
  }

  /**
   * Draws the typo list over Danbooru's 404 page at LIST_PATH (Danbooru
   * has no such route: routes.rb's `*other` at 3315bd4). Stands down
   * when the page is no longer a 404.
   */
  function initListPage() {
    const root = document.getElementById('a-not-found');
    if (!root) {
      console.warn(`[MTF] ${LIST_PATH} is not a 404 page any more; ` +
          'the typo list is not drawn');
      document.getElementById(LIST_CLOAK_ID)?.remove();
      if (titleBeforeList !== null) {
        document.title = titleBeforeList;
      }
      return;
    }
    document.title = LIST_TITLE;
    try {
      root.replaceChildren(makeListPage());
    } catch (error) {
      console.error('[MTF] the typo list could not be drawn:', error);
      root.replaceChildren(makeElement('p', {
        'text': 'The typo list could not be shown. The browser console ' +
            'has the details.',
      }));
    } finally {
      // Lifts LIST_CLOAK_CSS.
      root.classList.add('mtf-ready');
    }
  }

  /**
   * Lists the typo list in the site map's Profile section, under "Saved
   * searches" (static/site_map.html.erb at 3315bd4).
   */
  function addSiteMapLink() {
    if (document.querySelector('.mtf-site-map-link')) {
      return;
    }
    const heading = [...document.querySelectorAll('ul > li > h2')]
        .find(h2 => h2.textContent.trim() === 'Profile');
    const list = heading?.closest('ul');
    if (!list) {
      console.warn('[MTF] the site map\'s Profile section was not found');
      return;
    }
    const item = makeElement('li', {'class': 'mtf-site-map-link'}, [
      makeElement('a', {'href': LIST_PATH, 'text': 'Typo list'}),
    ]);
    const searches = list.querySelector('a[href="/saved_searches"]');
    if (searches) {
      searches.closest('li').after(item);
    } else {
      list.append(item);
    }
  }

  /**
   * Puts a link to the typo list by the tag counter of the edit and
   * upload forms.
   */
  function addListLinks() {
    for (const counter of document.querySelectorAll(TAG_COUNTER_SELECTOR)) {
      if (!counter.parentElement.querySelector('.mtf-open')) {
        // In the counter's own classes: its size and its grey.
        counter.before(makeElement('span', {
          'class': 'mtf-list-link text-muted text-sm',
        }, [makeListLink(), ' · ']));
      }
    }
  }

  // --- GITHUB ---

  // Sync's requests to GitHub. Danbooru's CSP allows only same-origin
  // requests, so they go through the manager's GM_xmlhttpRequest
  // (@connect in the header). The token goes in the Authorization header
  // to api.github.com only, and never into an error, a log or a message.

  /**
   * A failed request to GitHub. Its message holds nothing secret.
   * `failure` says what to do about it:
   * - 'network': no answer (offline, timed out, blocked); try again later.
   * - 'auth': the token is wrong or was revoked (401); connect again.
   * - 'permission': the token lacks a permission (403).
   * - 'rate': too many requests; `extra.retryAt` says when to try again.
   * - 'missing': not there (404): deleted, or not this token's.
   * - 'invalid': GitHub refused what was sent, or answered nonsense.
   * - 'server': GitHub's own trouble (5xx); try again later.
   */
  class GitHubError extends Error {
    /**
     * @param {string} failure
     * @param {number} status The HTTP status; 0 for no answer.
     * @param {string=} detail GitHub's own message, when it gave one.
     * @param {{retryAt: (number|undefined),
     *     permission: (string|undefined)}=} extra
     */
    constructor(failure, status, detail = '', extra = {}) {
      super(`GitHub ${failure}${status ? ` (${status})` : ''}` +
          `${detail ? `: ${detail}` : ''}`);
      this.name = 'GitHubError';
      this.failure = failure;
      this.status = status;
      this.extra = extra;
    }
  }

  /**
   * Why waiting for the device flow ended without a token: 'denied' on
   * GitHub, 'expired' (the code ran out) or 'cancelled' (the Sync
   * section went another way).
   */
  class DeviceFlowError extends Error {
    /** @param {string} end */
    constructor(end) {
      super(`Device flow: ${end}`);
      this.name = 'DeviceFlowError';
      this.end = end;
    }
  }

  /**
   * @param {string} block The raw header block.
   * @return {!Map<string, string>} Its headers, names in lower case.
   */
  function parseHeaders(block) {
    const headers = new Map();
    for (const line of block.split(/\r?\n/)) {
      const at = line.indexOf(':');
      if (at > 0) {
        headers.set(line.slice(0, at).trim().toLowerCase(),
            line.slice(at + 1).trim());
      }
    }
    return headers;
  }

  /**
   * @param {string} a
   * @param {string} b
   * @return {boolean} Whether the two addresses are on one origin.
   */
  function sameOrigin(a, b) {
    try {
      return new URL(a).origin === new URL(b).origin;
    } catch (error) {
      return false;
    }
  }

  /**
   * One request through the manager. Never with the browser's cookies for
   * GitHub (`anonymous`), and never from the browser's cache: GitHub lets
   * an answer be kept 60 s, and Firefox for Android gave a read right
   * after a write from before it. Never along a redirect: none of these
   * addresses redirects, and one that did would take the token with it.
   * A manager that follows one anyway names the address it ended at, and
   * an answer from another host counts as none.
   * @param {string} method
   * @param {string} url
   * @param {!Object<string, string>=} headers
   * @param {string=} body
   * @return {!Promise<{status: number, text: string,
   *     headers: !Map<string, string>}>} The answer, whatever its status;
   *     GitHubError 'network' when there is none.
   */
  function gitHubRequest(method, url, headers = {}, body = undefined) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method,
        url,
        headers: {'Cache-Control': 'no-cache', ...headers},
        data: body,
        anonymous: true,
        nocache: true,
        redirect: 'error',
        timeout: GITHUB_TIMEOUT_MS,
        onload: (response) => {
          if (response.finalUrl && !sameOrigin(response.finalUrl, url)) {
            reject(new GitHubError('network', 0, 'redirected'));
            return;
          }
          resolve({
            status: response.status,
            text: response.responseText ?? '',
            headers: parseHeaders(response.responseHeaders ?? ''),
          });
        },
        onerror: () => reject(new GitHubError('network', 0)),
        ontimeout: () => reject(new GitHubError('network', 0, 'timed out')),
        onabort: () => reject(new GitHubError('network', 0, 'aborted')),
      });
    });
  }

  /**
   * @param {string} text
   * @return {string} The text with anything shaped like a token masked.
   */
  function maskTokens(text) {
    return text.replace(TOKEN_PATTERN, '[token]');
  }

  /**
   * @param {{text: string}} answer
   * @return {string} GitHub's message in an error answer, if any, cut short
   *     and with anything shaped like a token masked.
   */
  function messageOf(answer) {
    try {
      const body = JSON.parse(answer.text);
      return body && typeof body.message === 'string' ?
          maskTokens(body.message.slice(0, 200)) : '';
    } catch (error) {
      return '';
    }
  }

  /**
   * What an answer of 300 or more means (GitHub's REST documentation,
   * "Rate limits" and "Troubleshooting"): a 403 or 429 with no requests
   * left or a Retry-After is a rate limit, and so is one whose message
   * names a rate limit (a secondary one, which asks for a minute's wait);
   * any other 403 is a missing permission, which a fine-grained token's
   * answer names in X-Accepted-GitHub-Permissions.
   * @param {{status: number, text: string,
   *     headers: !Map<string, string>}} answer
   * @param {number=} now
   * @return {!GitHubError}
   */
  function failureOf(answer, now = Date.now()) {
    const {status, headers} = answer;
    const detail = messageOf(answer);
    if (status === 403 || status === 429) {
      const retryAfter = Number(headers.get('retry-after'));
      if (retryAfter > 0) {
        return new GitHubError('rate', status, detail,
            {retryAt: now + retryAfter * 1000});
      }
      if (headers.get('x-ratelimit-remaining') === '0') {
        const reset = Number(headers.get('x-ratelimit-reset'));
        return new GitHubError('rate', status, detail,
            {retryAt: reset > 0 ? reset * 1000 : now + 60 * 1000});
      }
      if (status === 429 || /rate limit/i.test(detail)) {
        return new GitHubError('rate', status, detail,
            {retryAt: now + 60 * 1000});
      }
      const permission = headers.get('x-accepted-github-permissions');
      return new GitHubError('permission', status, detail,
          permission ? {permission} : {});
    }
    if (status === 401) return new GitHubError('auth', status, detail);
    if (status === 404) return new GitHubError('missing', status, detail);
    if (status >= 500) return new GitHubError('server', status, detail);
    return new GitHubError('invalid', status, detail);
  }

  /**
   * A request to GitHub's REST API with the token.
   * @param {string} token
   * @param {string} method
   * @param {string} path From the API's root (`/gists/…`).
   * @param {*=} body Sent as JSON.
   * @param {!Object<string, string>=} headers More headers
   *     (If-None-Match).
   * @return {!Promise<{status: number, text: string,
   *     headers: !Map<string, string>}>} The answer when its status is
   *     below 300, or 304; GitHubError otherwise.
   */
  async function callApi(token, method, path, body = undefined,
      headers = {}) {
    const answer = await gitHubRequest(method, `${GITHUB_API}${path}`, {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${token}`,
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
      ...headers,
    }, body === undefined ? undefined : JSON.stringify(body));
    if (answer.status < 300 || answer.status === 304) return answer;
    throw failureOf(answer);
  }

  /**
   * @param {{status: number, text: string}} answer
   * @return {*} Its body as JSON; GitHubError 'invalid' when it is not.
   */
  function jsonOf(answer) {
    try {
      return JSON.parse(answer.text);
    } catch (error) {
      throw new GitHubError('invalid', answer.status, 'not JSON');
    }
  }

  /**
   * @param {string} text
   * @return {boolean} Whether the text can be a GitHub token, and so be
   *     sent in a header.
   */
  function isTokenShaped(text) {
    return TOKEN_SHAPE.test(text);
  }

  /**
   * Checks a token on GitHub (GET /user): it works, and a classic one has
   * the `gist` scope (a fine-grained one shows its Gists permission only
   * when it is used).
   * @param {string} token
   * @return {!Promise<{login: string, id: number}>} Whose it is; its
   *     Gists are told by the id, which a renamed login keeps.
   */
  async function readGitHubUser(token) {
    const answer = await callApi(token, 'GET', '/user');
    const scopes = answer.headers.get('x-oauth-scopes');
    if (scopes !== undefined &&
        !scopes.split(',').some((scope) => scope.trim() === 'gist')) {
      throw new GitHubError('permission', answer.status, 'no gist scope',
          {permission: 'gist'});
    }
    const body = jsonOf(answer);
    const id = body?.id;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
      throw new GitHubError('invalid', answer.status, 'no account id');
    }
    return {
      login: typeof body.login === 'string' ? body.login.slice(0, 100) : '',
      id,
    };
  }

  // GitHub's device flow: the OAuth app's client id alone (no secret),
  // scope `gist`, a token that does not expire and no refresh token. The
  // person enters the code on github.com/login/device; the Sync section
  // asks every `interval` seconds meanwhile, while it shows the code.

  /**
   * A form POST to github.com, answered as JSON.
   * @param {string} url
   * @param {!Object<string, string>} form
   * @return {!Promise<!Object>}
   */
  async function postForm(url, form) {
    const answer = await gitHubRequest('POST', url, {
      'Accept': 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    }, new URLSearchParams(form).toString());
    if (answer.status >= 300) throw failureOf(answer);
    const body = jsonOf(answer);
    return isRecord(body) ? body : {};
  }

  /**
   * @param {number=} now
   * @return {!Promise<{userCode: string, page: string, deviceCode: string,
   *     interval: number, expiresAt: number}>} A new code for the person
   *     to enter on GitHub's page (that page, whatever the answer says),
   *     what to ask with, seconds between asks, and when it runs out.
   */
  async function requestDeviceCode(now = Date.now()) {
    const body = await postForm(GITHUB_DEVICE_CODE_URL,
        {client_id: GITHUB_CLIENT_ID, scope: 'gist'});
    if (typeof body.device_code !== 'string' || !body.device_code ||
        typeof body.user_code !== 'string' ||
        !/^[A-Z0-9-]{4,20}$/.test(body.user_code)) {
      throw new GitHubError('invalid', 200, 'no device code');
    }
    const seconds = Number(body.expires_in);
    const life = seconds > 0 ?
        Math.min(seconds * 1000, DEVICE_FLOW_MAX_MS) : DEVICE_FLOW_MAX_MS;
    return {
      userCode: body.user_code,
      page: GITHUB_DEVICE_PAGE,
      deviceCode: body.device_code,
      interval: Math.max(Number(body.interval) || 5, 5),
      expiresAt: now + life,
    };
  }

  /**
   * Asks GitHub every `interval` seconds until the person approves the
   * code, then gives the token. Slower when GitHub says `slow_down`.
   * @param {{deviceCode: string, interval: number, expiresAt: number}}
   *     grant
   * @param {function(): boolean} isCancelled Asked around each request.
   * @param {function(number): !Promise=} sleep Waits that many ms.
   * @return {!Promise<string>} The token; DeviceFlowError 'denied',
   *     'expired' or 'cancelled'; GitHubError for a failed request.
   */
  async function waitForToken(grant, isCancelled,
      sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
    let interval = grant.interval;
    for (;;) {
      await sleep(interval * 1000);
      if (isCancelled()) throw new DeviceFlowError('cancelled');
      if (Date.now() >= grant.expiresAt) {
        throw new DeviceFlowError('expired');
      }
      const body = await postForm(GITHUB_ACCESS_TOKEN_URL, {
        client_id: GITHUB_CLIENT_ID,
        device_code: grant.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      });
      if (isCancelled()) throw new DeviceFlowError('cancelled');
      if (typeof body.access_token === 'string' && body.access_token) {
        return body.access_token;
      }
      switch (body.error) {
        case 'authorization_pending':
          break;
        case 'slow_down':
          interval = Math.max(Number(body.interval) || 0, interval + 5);
          break;
        case 'access_denied':
          throw new DeviceFlowError('denied');
        case 'expired_token':
          throw new DeviceFlowError('expired');
        default:
          throw new GitHubError('invalid', 200,
              typeof body.error === 'string' ? body.error.slice(0, 50) : '');
      }
    }
  }

  // --- GIST ---

  // The synced list is one file in one secret Gist of the user's own.
  // GitHub's Gist API, as Personal Favorite Pages found it on the site:
  // - Writes cannot be conditional (PATCH answers If-Match with 400), so
  //   a sync reads just before it writes, and merges.
  // - A file's content in an answer stops at 900 KiB (`truncated`); the
  //   whole file is read from its raw_url, which needs no token.
  // - A read with If-None-Match answers 304 when nothing changed.
  // - A Gist says whose it is, whether it is secret and whether it is a
  //   fork: only the user's own secret Gists that are no fork are read,
  //   written or deleted, so nothing someone else wrote is ever taken in.

  /**
   * @param {*} user A GitHub account as GitHub describes one.
   * @return {number} Its id; 0 for none.
   */
  function accountId(user) {
    const id = isRecord(user) ? user.id : undefined;
    return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ?
        id : 0;
  }

  /**
   * @param {*} value
   * @return {number} An ISO time in ms since the epoch; 0 for none.
   */
  function gitHubTime(value) {
    return typeof value === 'string' ? Date.parse(value) || 0 : 0;
  }

  /**
   * @param {*} body A Gist as GitHub answers one, alone or in the list.
   * @return {{id: string, createdAt: number, files: !Object<string, *>,
   *     ownerId: number, secret: boolean, fork: boolean}} What sync reads
   *     of it; GitHubError 'invalid' when it has no id. Only `public:
   *     false` is secret (a field left out proves nothing), and a Gist is
   *     a fork when `fork_of` says so or its history names another
   *     account (a fork whose original was deleted). The list does not
   *     say whether a Gist is a fork; a read of the Gist does.
   */
  function gistFields(body) {
    const raw = isRecord(body) ? body : {};
    if (typeof raw.id !== 'string' || !raw.id) {
      throw new GitHubError('invalid', 200, 'no Gist id');
    }
    const ownerId = accountId(raw.owner);
    const history = Array.isArray(raw.history) ? raw.history : [];
    return {
      id: raw.id,
      createdAt: gitHubTime(raw.created_at),
      files: isRecord(raw.files) ? raw.files : {},
      ownerId,
      secret: raw.public === false,
      fork: Boolean(raw.fork_of) || history.some((version) => {
        const author = accountId(isRecord(version) ? version.user : null);
        return author !== 0 && author !== ownerId;
      }),
    };
  }

  /**
   * @param {{ownerId: number, secret: boolean, fork: boolean}} gist
   * @param {number} ownerId The GitHub account of the token.
   * @return {boolean} Whether it is that account's own secret Gist and no
   *     fork. Anything else may hold what someone else wrote.
   */
  function isOwnSecret(gist, ownerId) {
    return ownerId > 0 && gist.ownerId === ownerId && gist.secret &&
        !gist.fork;
  }

  /**
   * A truncated file's whole text, from its raw_url: only an https address
   * on GitHub's raw host, and without the token. The Gist's own answer has
   * just said the file is there, so no answer here is that host's
   * trouble, to try again later, never "the Gist is gone".
   * @param {*} rawUrl
   * @return {!Promise<string>}
   */
  async function readRaw(rawUrl) {
    const url = typeof rawUrl === 'string' ? rawUrl : '';
    if (!url.startsWith(`${GIST_RAW_ORIGIN}/`)) {
      throw new GitHubError('invalid', 200, 'unexpected raw_url');
    }
    const answer = await gitHubRequest('GET', url);
    if (answer.status === 200) return answer.text;
    if (answer.status === 429) {
      const wait = Number(answer.headers.get('retry-after'));
      throw new GitHubError('rate', 429, 'raw file',
          {retryAt: Date.now() + (wait > 0 ? wait : 60) * 1000});
    }
    throw new GitHubError('server', answer.status, 'raw file');
  }

  /**
   * Makes a secret Gist with the synced list.
   * @param {string} token
   * @param {string} text The file's text.
   * @return {!Promise<{id: string, createdAt: number}>}
   */
  async function createSyncGist(token, text) {
    const answer = await callApi(token, 'POST', '/gists', {
      description: SYNC_GIST_DESCRIPTION,
      public: false,
      files: {[SYNC_FILE_NAME]: {content: text}},
    });
    const {id, createdAt} = gistFields(jsonOf(answer));
    return {id, createdAt};
  }

  /**
   * Reads a Gist with the synced list's file whole (no other file).
   * @param {string} token
   * @param {string} id
   * @param {number} ownerId The token's GitHub account: the file is read
   *     only from its own secret Gist that is no fork.
   * @param {string=} etag Of the copy in hand: an unchanged Gist answers
   *     null without its files.
   * @return {!Promise<?{id: string, createdAt: number, text: ?string,
   *     etag: string, ownerId: number, secret: boolean, fork: boolean}>}
   *     The Gist (`text` null when it has no such file or is not the
   *     user's own secret one), or null when it has not changed since
   *     `etag`; GitHubError 'missing' when it is not there.
   */
  async function readSyncGist(token, id, ownerId, etag = '') {
    const answer = await callApi(token, 'GET',
        `/gists/${encodeURIComponent(id)}`, undefined,
        etag ? {'If-None-Match': etag} : {});
    if (answer.status === 304) return null;
    const fields = gistFields(jsonOf(answer));
    const file = Object.hasOwn(fields.files, SYNC_FILE_NAME) &&
        isRecord(fields.files[SYNC_FILE_NAME]) ?
        fields.files[SYNC_FILE_NAME] : null;
    let text = null;
    if (file && isOwnSecret(fields, ownerId)) {
      text = file.truncated === true ? await readRaw(file.raw_url) :
          typeof file.content === 'string' ? file.content : '';
    }
    return {
      id: fields.id,
      createdAt: fields.createdAt,
      text,
      etag: answer.headers.get('etag') ?? '',
      ownerId: fields.ownerId,
      secret: fields.secret,
      fork: fields.fork,
    };
  }

  /**
   * Writes the synced list's file. Not conditional: read just before,
   * and merge.
   * @param {string} token
   * @param {string} id
   * @param {string} text
   * @return {!Promise<void>}
   */
  async function writeSyncGist(token, id, text) {
    await callApi(token, 'PATCH', `/gists/${encodeURIComponent(id)}`,
        {files: {[SYNC_FILE_NAME]: {content: text}}});
  }

  /**
   * @param {string} token
   * @param {string} id
   * @return {!Promise<void>} A Gist already gone counts as deleted.
   */
  async function deleteGist(token, id) {
    try {
      await callApi(token, 'DELETE', `/gists/${encodeURIComponent(id)}`);
    } catch (error) {
      if (!(error instanceof GitHubError && error.failure === 'missing')) {
        throw error;
      }
    }
  }

  /**
   * The user's own secret Gists that hold the synced list's file, oldest
   * first, as the list names them (100 a page, GIST_LIST_PAGES pages at
   * most). Whether each is a fork is known only once it is read.
   * @param {string} token
   * @param {number} ownerId
   * @return {!Promise<!Array<{id: string, createdAt: number}>>}
   */
  async function listSyncGists(token, ownerId) {
    const found = [];
    for (let page = 1; page <= GIST_LIST_PAGES; page++) {
      const answer =
          await callApi(token, 'GET', `/gists?per_page=100&page=${page}`);
      const list = jsonOf(answer);
      if (!Array.isArray(list)) {
        throw new GitHubError('invalid', answer.status, 'not a list');
      }
      for (const item of list) {
        const fields = gistFields(item);
        if (Object.hasOwn(fields.files, SYNC_FILE_NAME) &&
            fields.ownerId === ownerId && fields.secret) {
          found.push({id: fields.id, createdAt: fields.createdAt});
        }
      }
      const more = /<[^>]*>;\s*rel="next"/.test(
          answer.headers.get('link') ?? '');
      if (!more || list.length < 100) break;
    }
    // Two made in the same second: every browser picks the same one.
    return found.sort((a, b) =>
      a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /**
   * The Gist the synced list lives in: the oldest of the user's own secret
   * Gists that are no fork and hold its file. Two browsers that each made
   * one at once both end up with the older.
   * @param {string} token
   * @param {number} ownerId
   * @return {!Promise<?Object>} That Gist as readSyncGist reads it, or
   *     null when there is none.
   */
  async function findSyncGist(token, ownerId) {
    for (const {id} of await listSyncGists(token, ownerId)) {
      let gist;
      try {
        gist = await readSyncGist(token, id, ownerId);
      } catch (error) {
        // Deleted since the list was read.
        if (error instanceof GitHubError && error.failure === 'missing') {
          continue;
        }
        throw error;
      }
      // readSyncGist gives no text from a fork.
      if (gist.text !== null) return gist;
    }
    return null;
  }

  /**
   * Why a synced file could not be taken: 'format' (not a synced list),
   * 'version' (written by a newer version: update the script) or 'size'
   * (too large to be one).
   */
  class SyncFileError extends Error {
    /** @param {string} reason */
    constructor(reason) {
      super(`Synced file: ${reason}`);
      this.name = 'SyncFileError';
      this.reason = reason;
    }
  }

  /**
   * @param {!Dict} dict
   * @return {string} The synced file's text for this list.
   */
  function syncFileText(dict) {
    return JSON.stringify(
        {format: SYNC_FORMAT, version: SYNC_VERSION, dict});
  }

  /**
   * Reads a synced file as the list it holds: rebuilt entry by entry as
   * the stored list is (sanitizeDict), and no time more than a day ahead
   * (clampTimes).
   * @param {string} text
   * @param {number} now
   * @return {!Dict} SyncFileError when it is not a synced list this
   *     version can read.
   */
  function readSyncFile(text, now) {
    if (text.length > MAX_SYNC_CHARS) throw new SyncFileError('size');
    let body;
    try {
      body = JSON.parse(text);
    } catch (error) {
      throw new SyncFileError('format');
    }
    if (!isRecord(body) || body.format !== SYNC_FORMAT ||
        !Number.isSafeInteger(body.version) || body.version < 1 ||
        !isRecord(body.dict)) {
      throw new SyncFileError('format');
    }
    if (body.version > SYNC_VERSION) throw new SyncFileError('version');
    const dict = sanitizeDict(body.dict);
    clampTimes(dict, now);
    return dict;
  }

  /**
   * The list as two browsers compare it before a write: its parts with
   * their keys in order, and without the removals so near the end of
   * REMOVED_KEEP_MS (CLOCK_SLACK_MS) that browsers whose clocks differ
   * forget them at different moments. Otherwise each would write the file
   * back in turn.
   * @param {!Dict} dict
   * @param {number} now
   * @return {string}
   */
  function syncForm(dict, now) {
    const sorted = (map, keep = () => true) => Object.fromEntries(
        Object.keys(map).filter((key) => keep(map[key])).sort()
            .map((key) => [key, map[key]]));
    const cutoff = now - REMOVED_KEEP_MS + CLOCK_SLACK_MS;
    const form = {};
    for (const part of PARTS) {
      form[part] = sorted(dict[part]);
      form[`removed.${part}`] =
          sorted(dict.removed[part], (at) => at >= cutoff);
    }
    return JSON.stringify(form);
  }

  // --- SYNC ---

  // Sync keeps the list the same in every browser connected to one GitHub
  // account. Off until turned on; then it runs by itself: when a page
  // opens, when the tab comes back into view, every SYNC_INTERVAL_MS while
  // it is in view, and SYNC_DEBOUNCE_MS after this tab changes the list.
  // The token and the Gist's id live only in the manager's storage, which
  // Danbooru's own pages cannot read; this browser's sync times and errors
  // live in the site's storage beside the list.

  /**
   * @return {?{token: string, login: string, gitHubId: number,
   *     gistId: string, etag: string}} The connection to GitHub, or null
   *     when sync is off (or what is stored is not one).
   */
  function readConnection() {
    let raw;
    try {
      raw = GM_getValue(SYNC_CONNECTION_KEY, null);
    } catch (error) {
      return null;
    }
    if (!isRecord(raw) || typeof raw.token !== 'string' ||
        !isTokenShaped(raw.token) || accountId({id: raw.gitHubId}) === 0) {
      return null;
    }
    const text = (value, max) =>
      typeof value === 'string' ? value.slice(0, max) : '';
    return {
      token: raw.token,
      login: text(raw.login, 100),
      gitHubId: raw.gitHubId,
      gistId: /^[\w-]{1,100}$/.test(raw.gistId) ? raw.gistId : '',
      etag: text(raw.etag, 200),
    };
  }

  /**
   * Stores the connection whole.
   * @param {{token: string, login: string, gitHubId: number,
   *     gistId: string, etag: string}} connection
   */
  function saveConnection(connection) {
    GM_setValue(SYNC_CONNECTION_KEY, {...connection});
  }

  /**
   * Changes the connection, if it is still the one with this token: sync
   * turned off (or connected anew) meanwhile is left as it is.
   * @param {string} token
   * @param {!Object} change Fields to set.
   * @return {boolean} Whether it was changed.
   */
  function updateConnection(token, change) {
    const connection = readConnection();
    if (!connection || connection.token !== token) return false;
    saveConnection({...connection, ...change});
    return true;
  }

  /**
   * @param {?Storage} storage
   * @return {{syncedAt: number, triedAt: number, hash: string,
   *     error: string, permission: string, retryAt: number,
   *     fails: number}} This browser's sync as it last went: when it last
   *     worked and was tried, the list as it left it (a hash of its
   *     syncForm), the last error and its wait.
   */
  function readSyncState(storage) {
    let raw = null;
    try {
      raw = JSON.parse(storage?.getItem(SYNC_STATE_KEY) ?? 'null');
    } catch (error) {
      // Read as none.
    }
    const state = isRecord(raw) ? raw : {};
    const text = (value) =>
      typeof value === 'string' ? value.slice(0, 100) : '';
    return {
      syncedAt: wholeNumber(state.syncedAt),
      triedAt: wholeNumber(state.triedAt),
      hash: text(state.hash),
      error: text(state.error),
      permission: text(state.permission),
      retryAt: wholeNumber(state.retryAt),
      fails: Math.min(wholeNumber(state.fails), 100),
    };
  }

  /**
   * @param {?Storage} storage
   * @param {!Object} change Fields to set.
   */
  function writeSyncState(storage, change) {
    try {
      storage?.setItem(SYNC_STATE_KEY,
          JSON.stringify({...readSyncState(storage), ...change}));
    } catch (error) {
      // The next sync tries again.
    }
  }

  /**
   * Takes this browser's sync for one tab, so that two tabs never sync at
   * once. The lease ends when the sync does, or after SYNC_LEASE_MS when
   * the tab was closed on the way.
   * @param {?Storage} storage
   * @param {string} id This tab's.
   * @param {number} now
   * @return {boolean} Whether this tab has it.
   */
  function claimSync(storage, id, now) {
    try {
      const held = JSON.parse(storage.getItem(SYNC_LEASE_KEY) ?? 'null');
      if (isRecord(held) && held.id !== id &&
          wholeNumber(held.until) > now &&
          wholeNumber(held.until) <= now + SYNC_LEASE_MS) {
        return false;
      }
      storage.setItem(SYNC_LEASE_KEY,
          JSON.stringify({id, until: now + SYNC_LEASE_MS}));
      return JSON.parse(storage.getItem(SYNC_LEASE_KEY)).id === id;
    } catch (error) {
      return false;
    }
  }

  /**
   * @param {?Storage} storage
   * @param {string} id
   */
  function releaseSync(storage, id) {
    try {
      const held = JSON.parse(storage.getItem(SYNC_LEASE_KEY) ?? 'null');
      if (isRecord(held) && held.id === id) {
        storage.removeItem(SYNC_LEASE_KEY);
      }
    } catch (error) {
      // It ends by itself.
    }
  }

  /**
   * @param {number} fails Failures in a row, this one included.
   * @return {number} How long to wait before trying again by itself.
   */
  function retryDelay(fails) {
    return Math.min(SYNC_RETRY_MS * 2 ** Math.max(fails - 1, 0),
        SYNC_RETRY_MAX_MS);
  }

  /**
   * @param {*} error What a sync threw.
   * @return {{error: string, permission: string, retryAt: number}} Its
   *     name for the sync's state, and GitHub's own wait, if any.
   */
  function syncFailureOf(error) {
    if (error instanceof GitHubError) {
      return {error: error.failure,
        permission: error.extra.permission ?? '',
        retryAt: error.extra.retryAt ?? 0};
    }
    if (error instanceof SyncFileError) {
      return {error: error.reason === 'version' ? 'version' : 'format',
        permission: '', retryAt: 0};
    }
    if (error instanceof SyncStorageError) {
      return {error: 'storage', permission: '', retryAt: 0};
    }
    return {error: 'failed', permission: '', retryAt: 0};
  }

  /** The browser refused to store the merged list. */
  class SyncStorageError extends Error {
    constructor() {
      super('The list could not be stored');
      this.name = 'SyncStorageError';
    }
  }

  /** Sync was turned off while it ran: nothing more is done or kept. */
  class SyncOffError extends Error {
    constructor() {
      super('Sync was turned off');
      this.name = 'SyncOffError';
    }
  }

  /**
   * @param {string} text
   * @return {!Promise<string>} Its SHA-256, in hex.
   */
  async function hashText(text) {
    const digest = await crypto.subtle.digest('SHA-256',
        new TextEncoder().encode(text));
    return [...new Uint8Array(digest)]
        .map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  /**
   * @param {!Dict} dict
   * @param {number} now
   * @return {!Promise<string>} The hash a sync keeps of the list.
   */
  function listHash(dict, now) {
    return hashText(syncForm(dict, now));
  }

  /**
   * Whether sync should run by itself now.
   * @param {!Object} state As readSyncState gives it.
   * @param {boolean} changed The list changed since the last sync.
   * @param {number} now
   * @return {boolean} Not while a wait runs, nor after an error only the
   *     user can set right; then when the list changed, or the last try
   *     is SYNC_INTERVAL_MS old.
   */
  function isSyncDue(state, changed, now) {
    if (SYNC_USER_ERRORS.includes(state.error)) return false;
    if (state.error && now < state.retryAt) return false;
    return changed || now - state.triedAt >= SYNC_INTERVAL_MS;
  }

  /**
   * Puts the file's list together with the one stored here (mergeSync),
   * and stores the result, reading the stored list just before.
   * @param {?Storage} storage
   * @param {!Dict} there The file's list.
   * @param {number} now
   * @return {{before: !Dict, merged: !Dict}} The list here before, and
   *     as it now is; SyncStorageError when it could not be stored.
   */
  function mergeIntoStorage(storage, there, now) {
    const before = loadDict(storage);
    const merged = mergeSync(before, there);
    forgetOldRemovals(merged, now);
    if (!saveDict(storage, merged)) throw new SyncStorageError();
    return {before, merged};
  }

  /**
   * One sync, the connection in hand: finds the Gist (or makes one),
   * merges its list into the one here, and writes the file back when it
   * lacks anything. A file that is not a synced list is never written
   * over.
   * @param {!Object} connection As readConnection gives it.
   * @param {?Storage} storage
   * @param {string} lastHash The list's hash as the last sync left it.
   * @param {number} now
   * @return {!Promise<{changed: boolean, wrote: boolean, made: boolean,
   *     hash: string}>} Whether the list here changed, whether the file
   *     was written or the Gist made, and the list's hash now.
   */
  async function syncWith(connection, storage, lastHash, now) {
    const {token, gitHubId: ownerId} = connection;
    const mustBeOn = () => {
      if (readConnection()?.token !== token) throw new SyncOffError();
    };
    let gistId = connection.gistId;
    let gist = null;
    if (gistId) {
      try {
        gist = await readSyncGist(token, gistId, ownerId, connection.etag);
        if (gist === null) {
          // The file is as the last sync left it.
          const hash = await listHash(loadDict(storage), now);
          if (hash === lastHash) {
            return {changed: false, wrote: false, made: false, hash};
          }
          gist = await readSyncGist(token, gistId, ownerId);
        }
      } catch (error) {
        if (!(error instanceof GitHubError && error.failure === 'missing')) {
          throw error;
        }
        gist = null;
      }
      // No text: no file, or no longer the user's own secret Gist.
      if (!gist || gist.text === null) {
        gist = null;
        gistId = '';
      }
    }
    if (!gist) {
      mustBeOn();
      gist = await findSyncGist(token, ownerId);
    }
    if (!gist) {
      const local = loadDict(storage);
      mustBeOn();
      const made = await createSyncGist(token, syncFileText(local));
      // Another browser may have made one at the same moment: the oldest
      // is kept, and the list here goes into it.
      const oldest = await findSyncGist(token, ownerId);
      if (oldest && oldest.id !== made.id) {
        await deleteGist(token, made.id);
        gist = oldest;
      } else {
        mustBeOn();
        updateConnection(token, {gistId: made.id, etag: ''});
        return {changed: false, wrote: true, made: true,
          hash: await listHash(local, now)};
      }
    }
    const there = readSyncFile(gist.text, now);
    mustBeOn();
    const {before, merged} = mergeIntoStorage(storage, there, now);
    const form = syncForm(merged, now);
    let wrote = false;
    if (form !== syncForm(there, now)) {
      await writeSyncGist(token, gist.id, syncFileText(merged));
      wrote = true;
    }
    updateConnection(token, {gistId: gist.id, etag: wrote ? '' : gist.etag});
    return {
      changed: syncForm(before, now) !== form,
      wrote,
      made: false,
      hash: await hashText(form),
    };
  }

  /**
   * Syncs this browser's list, if sync is on and this is the time.
   * @param {string} reason 'now' (the user asked: goes through any wait
   *     but GitHub's own rate limit), 'connect' (the first sync), or
   *     anything else (by itself).
   * @param {{storage: (?Storage|undefined), id: (string|undefined),
   *     now: (function(): number|undefined)}=} options The site's storage
   *     and this tab's id (for tests).
   * @return {!Promise<{status: string, changed: boolean, wrote: boolean,
   *     error: string}>} `status`: 'off', 'waiting' (not the time),
   *     'busy' (another tab is syncing), 'done' or 'failed'.
   */
  async function runSync(reason, options = {}) {
    const storage = options.storage ?? storageOf('localStorage');
    const now = options.now ?? Date.now;
    const id = options.id ?? syncTabId;
    const result = (status, extra = {}) =>
      ({status, changed: false, wrote: false, error: '', ...extra});
    const connection = readConnection();
    if (!connection) return result('off');
    const state = readSyncState(storage);
    const byUser = reason === 'now' || reason === 'connect';
    if (byUser) {
      if (state.error === 'rate' && now() < state.retryAt) {
        return result('waiting', {error: 'rate'});
      }
    } else {
      const changed = await listHash(loadDict(storage), now()) !== state.hash;
      if (!isSyncDue(state, changed, now())) return result('waiting');
    }
    if (!claimSync(storage, id, now())) return result('busy');
    syncing = true;
    notifySync();
    let changed = false;
    try {
      const done = await syncWith(connection, storage, state.hash, now());
      changed = done.changed;
      if (readConnection()?.token !== connection.token) {
        return result('off');
      }
      writeSyncState(storage, {syncedAt: now(), triedAt: now(),
        hash: done.hash, error: '', permission: '', retryAt: 0, fails: 0});
      return result('done', {changed: done.changed, wrote: done.wrote});
    } catch (error) {
      if (error instanceof SyncOffError ||
          readConnection()?.token !== connection.token) {
        return result('off');
      }
      const failure = syncFailureOf(error);
      const fails = state.fails + 1;
      writeSyncState(storage, {triedAt: now(), error: failure.error,
        permission: failure.permission, fails,
        retryAt: Math.max(failure.retryAt, now() + retryDelay(fails))});
      if (failure.error === 'failed') {
        console.warn('[MTF] sync failed:', error);
      }
      return result('failed', {error: failure.error});
    } finally {
      releaseSync(storage, id);
      syncing = false;
      notifySync(changed);
    }
  }

  /** @type {string} This tab's id for the sync lease. */
  const syncTabId = Math.random().toString(36).slice(2) +
      Date.now().toString(36);

  /** @type {boolean} A sync of this tab is running. */
  let syncing = false;

  /**
   * @type {!Set<function(boolean)>} Told when a sync of this tab starts or
   *     ends, and whether it changed the lists here (the typo list's
   *     Sync section).
   */
  const syncListeners = new Set();

  /**
   * Tells the listeners.
   * @param {boolean=} changed The sync that ended changed the lists here.
   */
  function notifySync(changed = false) {
    for (const listener of syncListeners) {
      try {
        listener(changed);
      } catch (error) {
        console.warn('[MTF] sync listener:', error);
      }
    }
  }

  /** @type {number} The timer of a sync after a change here. */
  let syncDebounce = 0;

  /**
   * A change to the list here: a sync follows SYNC_DEBOUNCE_MS later (a
   * sync's own merge is not one).
   */
  function noteListChange() {
    if (!readConnection()) return;
    clearTimeout(syncDebounce);
    syncDebounce = setTimeout(() => runSync('change'), SYNC_DEBOUNCE_MS);
  }

  /** Runs sync by itself while sync is on: see this section's top. */
  function startSync() {
    if (location.protocol !== 'https:') return;
    const tryNow = () => {
      if (document.visibilityState === 'visible') runSync('auto');
    };
    tryNow();
    document.addEventListener('visibilitychange', tryNow);
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) tryNow();
    });
    setInterval(tryNow, SYNC_INTERVAL_MS);
    dictSaveListeners.add(noteListChange);
    // A page left while it syncs (a form sent) lets the next page sync.
    window.addEventListener('pagehide', () =>
      releaseSync(storageOf('localStorage'), syncTabId));
  }

  /**
   * Turns sync on with a token: checks it on GitHub, stores the
   * connection, then syncs. When the first sync fails, the connection is
   * forgotten again (the one before, if any, put back), so sync is either
   * on and working or off.
   * @param {string} token
   * @param {!Object=} options As runSync takes them.
   * @return {!Promise<{status: string, changed: boolean, wrote: boolean,
   *     error: string}>} The first sync's outcome; GitHubError when the
   *     token does not work.
   */
  async function connectSync(token, options = {}) {
    const storage = options.storage ?? storageOf('localStorage');
    const user = await readGitHubUser(token);
    const previous = readConnection();
    const previousState = storage?.getItem(SYNC_STATE_KEY) ?? null;
    saveConnection({token, login: user.login, gitHubId: user.id,
      gistId: previous?.gitHubId === user.id ? previous.gistId : '',
      etag: ''});
    storage?.removeItem(SYNC_STATE_KEY);
    const outcome = await runSync('connect', options);
    if (outcome.status !== 'done' && readConnection()?.token === token) {
      if (previous) {
        saveConnection(previous);
      } else {
        GM_deleteValue(SYNC_CONNECTION_KEY);
      }
      if (previousState === null) {
        storage?.removeItem(SYNC_STATE_KEY);
      } else {
        storage?.setItem(SYNC_STATE_KEY, previousState);
      }
    }
    return outcome;
  }

  /**
   * Turns sync off in this browser: the token and the Gist's id are
   * forgotten; the list here stays.
   * @param {boolean} alsoDelete Also delete the synced Gists on GitHub
   *     (the user's own secret ones that are no fork). When GitHub
   *     refuses, sync stays on and the GitHubError is thrown.
   * @param {?Storage=} storage
   * @return {!Promise<void>}
   */
  async function turnOffSync(alsoDelete,
      storage = storageOf('localStorage')) {
    const connection = readConnection();
    if (connection && alsoDelete) {
      const {token, gitHubId: ownerId} = connection;
      for (const {id} of await listSyncGists(token, ownerId)) {
        let gist;
        try {
          gist = await readSyncGist(token, id, ownerId);
        } catch (error) {
          if (error instanceof GitHubError && error.failure === 'missing') {
            continue;
          }
          throw error;
        }
        if (isOwnSecret(gist, ownerId)) await deleteGist(token, id);
      }
    }
    GM_deleteValue(SYNC_CONNECTION_KEY);
    try {
      storage?.removeItem(SYNC_STATE_KEY);
    } catch (error) {
      // Read as no state when sync is turned on again.
    }
    notifySync();
  }

  // --- INIT ---

  /** Starts the script on a Danbooru page, once it is parsed. */
  function init() {
    injectStyles();
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeydown, true);
    if (location.pathname === LIST_PATH) {
      initListPage();
    } else if (location.pathname === '/static/site_map') {
      try {
        addSiteMapLink();
      } catch (error) {
        console.warn('[MTF] no link in the site map:', error);
      }
    }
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
    try {
      initPostList();
    } catch (error) {
      console.warn('[MTF] the post list is not followed:', error);
    }
    try {
      startSync();
    } catch (error) {
      console.warn('[MTF] sync failed to start:', error);
    }
  }

  // --- ENTRY POINTS ---

  // Under Node (test/pure.test.mjs) there is no page: hand out the pure
  // functions and stop.
  if (typeof document === 'undefined') {
    module.exports = {
      CLOCK_SLACK_MS,
      DeviceFlowError,
      GITHUB_CLIENT_ID,
      GitHubError,
      EDIT_WINDOW_MS,
      HELD_KEY,
      HOLD_MS,
      MAX_HELD_POSTS,
      MAX_HELD_QUESTIONS,
      LOW_COUNT_MAX,
      SCRIPT_NAME,
      SCRIPT_VERSION,
      HABITS_KEY,
      HABIT_EVICT_MIN,
      HABIT_KEEP_MS,
      HABIT_MIN,
      HABIT_RATIO,
      LOOKUP_TYPED_MIN,
      SLIP_CONTEXT_MIN,
      SLIP_CONTEXT_RATIO,
      SLIP_COUNT_BUDGET,
      SLIP_COUNTS_KEY,
      TRIAL_LOG_KEY,
      SLIP_SEARCH_MAX,
      SLIP_SMALL_MAX,
      SLIP_WAIT_MS,
      SLIP_TYPED_MIN,
      SLIP_VERIFY,
      SLIP_WIDE_RATIO,
      MAX_BLIND_PICKS,
      MAX_ENTRIES,
      MAX_HABITS,
      MAX_PICKS,
      MAX_REMOVED,
      MAX_SYNC_CHARS,
      REMOVED_KEEP_MS,
      MAX_TAG_LENGTH,
      PENDING_KEY,
      PICK_POSITIONS,
      QUESTION_LIMITS,
      SETTINGS_KEY,
      STORAGE_KEY,
      SYNC_CONNECTION_KEY,
      SYNC_DEBOUNCE_MS,
      SYNC_FILE_NAME,
      SYNC_GIST_DESCRIPTION,
      SYNC_INTERVAL_MS,
      SYNC_LEASE_KEY,
      SYNC_LEASE_MS,
      SYNC_RETRY_MAX_MS,
      SYNC_RETRY_MS,
      SYNC_STATE_KEY,
      SYNC_VERSION,
      SyncFileError,
      UPLOAD_WINDOW_MS,
      addTypo,
      addedTags,
      addWatch,
      blindPick,
      keptPickFor,
      menuMatches,
      callApi,
      checkedTag,
      createSyncGist,
      claimSync,
      clampTimes,
      countHabits,
      dayOf,
      emptyHabits,
      isHabitText,
      isSlip,
      isSlipOf,
      placeOf,
      contextTags,
      countIn,
      countPath,
      judgeContext,
      lookupCandidates,
      lookupPicks,
      recentCounts,
      slipRegex,
      slipSearchPath,
      wideAsks,
      isTrusted,
      keyNeighbours,
      liveHabits,
      menuMayList,
      slipCandidates,
      wordStarts,
      pruneHabits,
      sanitizeHabits,
      storedHabits,
      connectSync,
      deleteGist,
      editDistance,
      emptyDict,
      explicitNames,
      failureOf,
      findPicked,
      findSyncGist,
      findSuspects,
      findWatched,
      fixProblem,
      fixTagString,
      forgetOldRemovals,
      ignoreTag,
      isOwnSecret,
      isSyncDue,
      isTagName,
      isTokenShaped,
      jsonOf,
      keepPick,
      largeTagsIn,
      largeTagsPath,
      listHash,
      listSyncGists,
      loadDict,
      makePending,
      maskTokens,
      mergeSync,
      nearbyPath,
      normalizeTagName,
      noteUses,
      notedPick,
      trimPicks,
      openPicks,
      pickKey,
      pickSuggestions,
      postCountIn,
      postIdOfPath,
      readConnection,
      readGitHubUser,
      readSyncFile,
      readSyncGist,
      readSyncState,
      releaseSync,
      readSettings,
      removePick,
      requestDeviceCode,
      removeTypo,
      removeWatch,
      replaceTypos,
      resolveTypo,
      retryDelay,
      runSync,
      sameTags,
      sanitizeDict,
      sanitizePending,
      sanitizeHeld,
      heldToAsk,
      syncErrorText,
      saveDict,
      scanTerms,
      splitTags,
      suggestionsPath,
      syncFileText,
      syncForm,
      tagCheckPath,
      aliasCheckPath,
      typedToCheck,
      tidyMerged,
      turnOffSync,
      typoPairProblem,
      unignoreTag,
      updateDict,
      usesText,
      waitForToken,
      writeSyncGist,
    };
    return;
  }

  // At document-start (@run-at): only the typo list's cloak and title
  // now; the rest once the page is parsed.
  if (location.pathname === LIST_PATH) {
    cloakListPage();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, {once: true});
  } else {
    init();
  }
})();
