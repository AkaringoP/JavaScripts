// Constants of the whole script: limits, save-scope rules, page types,
// latest-state patterns, import limits, element ids and timings
// (phase 2, T2.4 #1: the v1.x Constants section, moved as it was).

export const LOG_PREFIX = '[PFP]';
export const SITE_HOST = 'danbooru.donmai.us';
export const SITE_ORIGIN = `https://${SITE_HOST}`;
/** Virtual list page, rendered over Danbooru's 404 page (PLAN D5). */
export const LIST_PATH = '/favorite_pages';

export const DB_NAME = 'PersonalFavoritePagesDB';
// The IndexedDB version doubles as the record schema version (PLAN D1-5).
// 2 (v2.2.0, feature B) adds STORE_PAGE_STATE; the page records are as in 1.
export const DB_VERSION = 2;
export const STORE_PAGES = 'pages';
export const STORE_SETTINGS = 'settings';
/**
 * What the daily checks learned about each saved page (feature B), keyed by
 * the page's id. This device's own: never exported.
 */
export const STORE_PAGE_STATE = 'page_state';
export const SETTINGS_KEY = 'global';

// Character limits, shown as counters in the save dialog (Resolved 29,
// 36). Forum topic titles run up to 200 (forum_topic.rb), which leaves
// room for a message's author after them.
export const TITLE_MAX = 300;
export const MEMO_MAX = 1000;
/**
 * Saved pages per account, imported ones included and removals not
 * counted (Resolved 53): 500 list pages at most, and every export of a
 * list this size imports again.
 */
export const ENTRY_LIMIT = 10000;
/** The error savePage and applyImport throw at ENTRY_LIMIT. */
export const FULL_ERROR = 'list full';
/**
 * Pages one account can watch for new items (feature C): each costs a
 * request at most every ten minutes, when the list or the panel opens.
 * Forum topics are not counted.
 */
export const WATCH_LIMIT = 30;
/** How often each watched page is asked about, per browser. */
export const WATCH_CHECK_INTERVAL_MS = 10 * 60 * 1000;
/** The least time between two watch checks, across a browser's tabs. */
export const WATCH_REQUEST_GAP_MS = 1000;
/**
 * Items asked for when a watch is turned on, to see they come newest
 * first (decision 2's second safeguard).
 */
export const WATCH_START_SAMPLE = 20;
/** Gap between neighbouring sortOrder values (PLAN D8). */
export const SORT_STEP = 1000;
/** Tombstones older than this are purged (PLAN D1-6). */
export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * An account synced through GitHub keeps them a year (feature E, E.5),
 * so a removal reaches a device that was away for months. Every synced
 * device purges at this same age, or one would write back what another
 * purged, sync after sync. A device whose last sync is older asks before
 * merging (`stale`).
 */
export const SYNC_TOMBSTONE_TTL_MS = 365 * 24 * 60 * 60 * 1000;
/**
 * Removals this close to SYNC_TOMBSTONE_TTL_MS are left out when a sync
 * compares the list with the file: devices whose clocks differ purge them
 * at different moments, and each would write its own list in turn until
 * both had (pre-release check P15).
 */
export const SYNC_PURGE_MARGIN_MS = 24 * 60 * 60 * 1000;

/** A fixed hotkey: the physical key and whether Shift is held. */
export interface Hotkey {
  code: string;
  shiftKey: boolean;
}

/** The sort modes of the list. */
export type SortMode = 'custom' | 'created' | 'title' | 'type';
/** A sort direction. */
export type SortDir = 'asc' | 'desc';

/** Rows on a list page, as Settings offers them. */
export const PAGE_SIZES = Object.freeze([20, 50, 100] as const);
/**
 * The list page's filter follows each key at once up to this many saved
 * pages; past it, once typing has paused FILTER_DELAY_MS (final review
 * R36: 10,000 pages took up to 100 ms a key, 510 ms on a slow phone).
 */
export const FILTER_DELAY_FROM = 1000;
export const FILTER_DELAY_MS = 100;
export type PageSize = (typeof PAGE_SIZES)[number];

/** The settings in effect (the order last picked, and Settings' tab). */
export interface Settings {
  defaultSort: SortMode;
  defaultSortDir: SortDir;
  /** The memo band over a saved page (A1). */
  showMemoBand: boolean;
  /** The tag memo flags on the upload page and tag edit (A2). */
  showTagFlags: boolean;
  /** Double-click (or hold) the navbar save button to save at once. */
  quickSave: boolean;
  /** Forum topics and reports save at their latest page and date. */
  openLatest: boolean;
  /**
   * The panel lists the pages that show NEW again at the top, under New;
   * off, they keep their place with the label only (user request,
   * 2026-12-04).
   */
  newFirst: boolean;
  /**
   * Removing one page asks first ("Don't ask again" turns it off; final
   * review R41). Removing several always asks.
   */
  confirmRemove: boolean;
  /** Rows on a list page. */
  pageSize: PageSize;
}

// The hotkeys are fixed (Resolved 57): Settings has no key to change
// them.
/** Saves the page being viewed, or edits it if it is saved (PLAN D7). */
export const SAVE_HOTKEY: Readonly<Hotkey> = Object.freeze({
  code: 'KeyB',
  shiftKey: true,
});
/** Opens the panel (PLAN D7). */
export const LIST_HOTKEY: Readonly<Hotkey> = Object.freeze({
  code: 'KeyL',
  shiftKey: true,
});
/** Focuses the list filter, like Danbooru's own search box key. */
export const FILTER_HOTKEY: Readonly<Hotkey> = Object.freeze({
  code: 'KeyQ',
  shiftKey: false,
});
// Export and Import's keys, after their first letters (Resolved 56). New
// has none: n is Danbooru's "g then n" (Notes, shortcuts.js).
export const EXPORT_HOTKEY: Readonly<Hotkey> = Object.freeze({
  code: 'KeyE',
  shiftKey: false,
});
export const IMPORT_HOTKEY: Readonly<Hotkey> = Object.freeze({
  code: 'KeyI',
  shiftKey: false,
});

// All of them are stored (readSettings).
export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  defaultSort: 'custom',
  // Ignored by the custom order, which has a single direction (PLAN D8).
  defaultSortDir: 'desc',
  // Help & Settings' Settings tab turns these off (or the rows up).
  showMemoBand: true,
  showTagFlags: true,
  quickSave: true,
  openLatest: true,
  newFirst: true,
  confirmRemove: true,
  pageSize: 20,
});

/** Sort modes; `dir` is the natural direction a mode starts in. */
export const SORT_MODES: readonly {
  value: SortMode;
  label: string;
  dir: SortDir;
}[] = Object.freeze([
  {value: 'custom', label: 'Custom order', dir: 'asc'},
  {value: 'created', label: 'Date added', dir: 'desc'},
  {value: 'title', label: 'Title', dir: 'asc'},
  {value: 'type', label: 'Type', dir: 'asc'},
]);

// --- Save-scope rules (PLAN D13, Resolved 11) -----------------------------
// Removed from every saved URL. api_key / login authenticate a request on
// their own (session_loader.rb), so keeping them would leak the key through
// Share exports. commit=Search is noise added by every search form's
// submit button, and z=1/2/5 only records where a search was started from
// (tag list links, search box); the server ignores it (Resolved 26).
// key, code and sig are secrets in a link (Danbooru 03c4210, final review
// R13): /dmails/:id?key= reads that message without logging in for good,
// /redeem?code= fills in an upgrade code, and the e-mail unsubscribe
// link's sig authorizes the unsubscribe.
export const STRIPPED_PARAMS = new Set([
  'api_key',
  'login',
  'commit',
  'z',
  'key',
  'code',
  'sig',
]);
// URLs carrying these are one-time links and are refused outright.
export const TOKEN_PARAMS = Object.freeze(['email_verification_key']);
// Post links opened from a search keep the search as ?q=...; dropping it
// gives one canonical URL per post (Resolved 15).
export const POST_DETAIL_PATTERN = /^\/posts\/\d+$/;
export const DATA_EXTENSION_PATTERN = /\.(?:json|xml|atom)$/;
export const ACCOUNT_SUBPAGES =
  'email|password|totp|backup_codes|api_keys|change_name';
// Form pages that stay savable: the upload page and the message composer,
// often kept with a prefilled query such as ?url= or ?dmail[to_name]=
// (Resolved 19).
export const SAVABLE_FORM_PATTERN = /^\/(?:uploads|dmails)\/new$/;
// The pages whose query an Add import drops (final review R14): the two
// forms, and /uploads/batch, which Danbooru sends on to /uploads/new with
// its query (routes.rb at 03c4210; pre-release check P2).
export const PREFILLED_FORM_PATTERN =
  /^\/(?:uploads\/(?:new|batch)|dmails\/new)$/;
/** A save-scope rule: paths it matches (but `except`) are refused. */
export interface DenyRule {
  reason: RejectReason;
  pattern: RegExp;
  except?: RegExp;
}
// Matched against the path as Rails routes it (routedPath: no doubled or
// trailing slash, no format extension), so /login.html, /settings/ and the
// .json form of a denied page are denied too. A user is any segment, not
// digits only: Rails' find reads `/users/1abc` as user 1 (pre-release
// check P11), and the pages that redirect to a denied one are denied
// with it (routes.rb at 03c4210).
export const DENY_RULES: readonly DenyRule[] = Object.freeze([
  {reason: 'token', pattern: /^\/password_reset(?:\/|$)/},
  {reason: 'auth', pattern: /^\/(?:login|logout|session)(?:\/|$)/},
  {
    reason: 'account',
    pattern: new RegExp(`^/users/[^/]+/(?:${ACCOUNT_SUBPAGES})(?:/|$)`),
  },
  {reason: 'account', pattern: /^\/(?:api_keys|password)(?:\/|$)/},
  {reason: 'account', pattern: /^\/users\/(?:[^/]+\/)?deactivate$/},
  // Redirects to /password/edit and /users/deactivate.
  {reason: 'account', pattern: /^\/\.well-known\/change-password$/},
  {reason: 'account', pattern: /^\/maintenance\/user\/deletion$/},
  // Writing and editing forms: Rails' new / edit routes plus the personal
  // settings page (Resolved 17), except the two that work as tools.
  {reason: 'form', pattern: /\/(?:new|edit)$/, except: SAVABLE_FORM_PATTERN},
  {reason: 'form', pattern: /^\/settings$/},
  {reason: 'self', pattern: new RegExp(`^${LIST_PATH}/?$`)},
]);
// body[data-action] values of Danbooru's static error pages (Resolved 15).
export const ERROR_ACTIONS = new Set(['not-found', 'error']);
// body[data-action] values of a form page. create / update show up when a
// failed submit re-renders the form at the collection URL (Resolved 17).
export const FORM_ACTIONS = new Set(['new', 'edit', 'create', 'update']);

/** Why a URL or page cannot be saved: a REJECT_MESSAGES key. */
export type RejectReason = keyof typeof REJECT_MESSAGES;
/** User-facing text for every rejection reason. */
export const REJECT_MESSAGES = Object.freeze({
  invalid: 'Not a valid URL.',
  external: 'Only danbooru.donmai.us pages can be saved.',
  token: 'This page carries a one-time token.',
  auth: 'Login and logout pages are not saved.',
  account: 'Account security pages are not saved.',
  form: 'Writing and editing forms are not saved.',
  self: 'This is the Favorite Pages list itself.',
  errorPage: 'This is an error page.',
  notHtml: 'Open Favorite Pages and use New to save API addresses.',
  loggedOut: 'Log in to use Favorite Pages.',
});

// Page types (PLAN D3, Resolved 24). Danbooru's API help: an index (list)
// is a plural collection path without an id, a show (single record) adds
// the id, and searches go in search[...] parameters.
/** Single records, as [type, path pattern]; first match wins. */
export const ITEM_TYPES: ReadonlyArray<readonly [string, RegExp]> =
  Object.freeze([
    ['post', /^\/posts\/\d+$/],
    ['pool', /^\/pools\/\d+$/],
    ['wiki', /^\/wiki_pages\/[^/]+$/],
    ['artist', /^\/artists\/\d+$/],
    ['forum', /^\/forum_(?:topics|posts)\/\d+$/],
    ['user', /^\/(?:users\/\d+|profile)$/],
    ['comment', /^\/comments\/\d+$/],
  ]);
/** The post search, kept apart from other lists as the most saved one. */
export const POST_SEARCH_PATTERN = /^\/(?:posts)?$/;
/** Index routes end in a plural collection name. */
export const PLURAL_PATH_PATTERN = /\/[a-z_]+s$/;
/** Lists whose collection name is not plural. */
export const SINGULAR_LIST_PATHS = new Set(['/pools/gallery', '/modqueue']);
/** Plural-looking paths that are not lists. */
export const NOT_LIST_PATTERN = /^\/(?:static\/|statistics$)/;

/**
 * Lists that can be watched for new items (feature C, C.0): Danbooru
 * lists them newest first by id, in HTML as in JSON, so "new" means an id
 * above the last one seen. Each holds the `search[order]` values that keep
 * that order, as Danbooru's own search forms send them; any other value
 * is refused (danbooru/danbooru `03c4210`). Left out: lists ordered by
 * update or event time (forum topics, pools, wiki pages, user feedback,
 * post events, AI tags), lists whose HTML adds its own conditions
 * (`/tags`, `/uploads`, `/tag_versions`), and lists not asked for yet
 * (`/artist_commentaries`, `/media_assets`, votes; user decision
 * 2026-12-03).
 */
export const WATCHABLE_LISTS: ReadonlyMap<string, readonly string[]> = new Map([
  ['/post_versions', []],
  ['/bulk_update_requests', ['id_desc', 'status_desc']],
  ['/tag_aliases', []],
  ['/tag_implications', []],
  ['/wiki_page_versions', []],
  ['/artist_versions', ['id', 'id_desc']],
  ['/artist_commentary_versions', []],
  ['/notes', []],
  ['/note_versions', []],
  ['/forum_posts', []],
  ['/comments', ['id_desc']],
  ['/dmails', []],
  ['/post_flags', []],
  ['/post_appeals', []],
  ['/post_approvals', []],
  ['/post_disapprovals', ['id_desc']],
  ['/post_replacements', []],
  ['/favorites', []],
  ['/post_votes', []],
  ['/mod_actions', ['created_at']],
  ['/artists', ['created_at']],
  ['/users', ['date']],
  ['/bans', ['id_desc']],
]);
/**
 * Post search metatags that change the order (`PostQuery::ORDER_METATAGS`,
 * danbooru/danbooru 03c4210); only `order:id_desc` keeps it. `random:`
 * changes it too.
 */
export const POST_ORDER_METATAGS: readonly string[] = Object.freeze([
  'order',
  'ordfav',
  'ordvote',
  'ordfavgroup',
  'ordpool',
]);
/** What Danbooru reads as true in a parameter (`String#truthy?`). */
export const TRUTHY_PATTERN = /^(?:true|t|yes|y|on|1)$/i;
/**
 * Wiki pages that are not about a tag (`WikiPage::META_WIKIS`,
 * danbooru/danbooru `03c4210`): they cannot be watched for new posts.
 */
export const META_WIKI_PREFIXES: readonly string[] = [
  'list_of_',
  'tag_group:',
  'pool_group:',
  'howto:',
  'about:',
  'help:',
  'template:',
  'api:',
];

export const TITLE_SUFFIX_PATTERN = /\s*\|\s*Danbooru\s*$/;

// A forum topic saved as ?page=last opens at its newest page (Resolved
// 34). Danbooru itself has no such address: it shows page 1 for it, and
// the script moves on to the last page.
export const FORUM_TOPIC_PATTERN = /^\/forum_topics\/(\d+)$/;
export const LATEST_PAGE = 'last';
// Danbooru.config.posts_per_page, which both the topic page and its
// "page N" link in the forum list (ForumTopic#last_page) go by.
export const FORUM_POSTS_PER_PAGE = 20;
// A topic page's ?limit= is clamped to this (forum_topics_controller.rb's
// max_limit since danbooru/danbooru 24ea092, 2026-11-23; 1000 before, the
// paginate() default; final review R25).
export const FORUM_LIMIT_MAX = 200;
// A report saved with search[to]=latest ends on tomorrow whenever it opens
// (Resolved 48). Danbooru reads the date in its own time zone (US
// Eastern, config.time_zone) and, since danbooru/danbooru cb1bf4c
// (2026-11-22), counts the whole end date (Aggregatable#date_range; it
// stopped at its start before): tomorrow still takes in all of today
// wherever the browser is, at the cost of an empty column for tomorrow
// (final review R30). Without search[to] Danbooru would end now, but the
// address would no longer match the saved one. Danbooru cannot read the
// word itself; links and arrivals swap in the date.
export const REPORT_PATTERN = /^\/reports\/[a-z_]+$/;
export const REPORT_END_PARAM = 'search[to]';
export const LATEST_DATE = 'latest';

// An aliased tag's wiki (Resolved 49): the old address and the notice
// that names the new tag (TagRelationshipsComponent; its link carries the
// new tag's tag-type-N, danbooru/danbooru 317f586). An artist merged into
// another moves to that one's page (B.5a).
export const WIKI_PAGE_PATH = '/wiki_pages/';
export const ARTIST_PATH = '/artists/';
export const WIKI_PAGE_PATTERN = /^\/wiki_pages\/([^/]+)$/;
export const ALIAS_NOTICE = 'This tag has been aliased to';
// The list page's daily checks of the saved pages (Resolved 51, feature
// B): each kind at most once a day per browser and account; a page never
// checked (saved, edited or moved since) the next time the list opens. A
// kind's last time is a settings row of its own, `<kind>CheckedAt:<userId>`,
// so it never mixes with the settings or travels in an export ('alias'
// keeps the row v2.1 and older wrote).
export type DailyCheckKind = 'alias' | 'purge' | TargetKind;

// Feature B: what a saved single-record page points at (model/target.ts),
// checked once a day per kind. A wiki page is checked by its tag.
export type TargetKind =
  | 'post'
  | 'pool'
  | 'forumTopic'
  | 'forumPost'
  | 'comment'
  | 'artist'
  | 'bur'
  | 'tag';
/** The numbered targets' paths (the query does not matter). */
export const TARGET_PATTERNS: ReadonlyArray<
  readonly [Exclude<TargetKind, 'tag'>, RegExp]
> = Object.freeze([
  ['post', /^\/posts\/(\d+)$/],
  ['pool', /^\/pools\/(\d+)$/],
  ['forumTopic', /^\/forum_topics\/(\d+)$/],
  ['forumPost', /^\/forum_posts\/(\d+)$/],
  ['comment', /^\/comments\/(\d+)$/],
  ['artist', /^\/artists\/(\d+)$/],
  ['bur', /^\/bulk_update_requests\/(\d+)$/],
]);
/** The largest id Danbooru's integer columns hold. */
export const MAX_RECORD_ID = 2_147_483_647;
/** BulkUpdateRequest::STATUSES (danbooru/danbooru 317f586). */
export const BUR_STATUSES = Object.freeze([
  'pending',
  'approved',
  'rejected',
  'processing',
  'failed',
] as const);
export type BurStatus = (typeof BUR_STATUSES)[number];
export const DAILY_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
// Danbooru requests (features/danbooru-api.ts) go in batches whose list
// stays under QUERY_MAX_CHARS of the address, well under the usual 8KB
// request-line limits, and holds no more than a list search takes
// (SEARCH_LIST_MAX names, QUERY_LIMIT ids) or one response page can hold.
export const QUERY_MAX_CHARS = 4000;
/**
 * Danbooru's largest `limit`, and the most ids RangeParser takes in
 * `search[id]=1,2` or `id:1,2` (more gives an empty list, not an error).
 */
export const QUERY_LIMIT = 1000;
/** The most posts one /posts.json page holds (PostSets::Post). */
export const POST_QUERY_LIMIT = 200;
// The most items Danbooru takes in one list search, like
// search[name_space]=a b c; more is a 422 error
// (Searchable::MAX_SEARCH_LIST_ITEMS, danbooru/danbooru 8f97937, on the
// site since 2026-11). An id list like search[id]=1,2 is RangeParser's
// and takes 1000.
export const SEARCH_LIST_MAX = 500;

/** Danbooru's tag categories (TagCategory.mapping; tag-type-N classes). */
export const TAG_CATEGORY = Object.freeze({
  general: 0,
  artist: 1,
  copyright: 3,
  character: 4,
  meta: 5,
});
// Tag memo flags (A2.3): artist names and tag categories Danbooru gave,
// kept per account in a row of the settings store. An entry older than a
// week is asked for again (an artist renamed, a tag recategorised); each
// list keeps its most recent entries only: as many artists as a list can
// have saved artist pages, and TAG_CACHE_MAX tags. An artist Danbooru
// gave no name for is asked about again a day later, not on every page
// (final review R38: past 2,000 artists, or with one Danbooru does not
// answer, every page with a tag box asked again).
export const TAG_CACHE_KEY = 'tagCache';
export const TAG_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const TAG_CACHE_MISS_TTL_MS = 24 * 60 * 60 * 1000;
export const TAG_CACHE_MAX = 2000;

/** The README, the Help window's "More" (Resolved 58). */
export const README_URL =
  'https://github.com/AkaringoP/JavaScripts/blob/main/' +
  'PersonalFavoritePages/README.md';

// Export files (PLAN D10).
export const EXPORT_SCHEMA_VERSION = 1;
export const EXPORT_FILE_PREFIX = 'danbooru-favorite-pages';

// Import (PLAN D10, Resolved 36, 53, 60). Files and pasted text are
// untrusted: nothing over these limits is read, and no field is taken as
// it is. A file may hold ENTRY_LIMIT saved pages; removals do not count
// towards that, so the entries overall get a ceiling of their own, and
// a count of the values in the text turns away a flood of tiny ones
// before parsing would build them.
export const IMPORT_MAX_CHARS = 20 * 1024 * 1024;
export const IMPORT_MAX_ENTRIES = 50000;
/** An entry holds about a dozen values; this leaves room for more. */
export const IMPORT_MAX_VALUES = 20 * IMPORT_MAX_ENTRIES;
export const IMPORT_MAX_URL = 8192;
/**
 * How much of a text field is read before cleaning, as a multiple of its
 * limit in characters: room for characters two code units long and for
 * what cleaning drops, while a field millions of characters long (from a
 * file) is never split into characters whole (Resolved 60).
 */
export const TEXT_READ_FACTOR = 4;
/** The owner's name a file gives, as shown in the preview. */
export const IMPORT_NAME_MAX = 64;
/** Record ids as newId() makes them (UUIDs, or the fallback form). */
export const IMPORT_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;
// Characters a file could use to hide or disguise text: control
// characters (tab and newlines aside) and the bidirectional overrides
// and isolates that make text read differently from how it is stored.
export const UNSAFE_TEXT = new RegExp(
  '[\\u0000-\\u0008\\u000B\\u000C' +
    '\\u000E-\\u001F\\u007F-\\u009F\\u202A-\\u202E\\u2066-\\u2069]',
  'g',
);
/** Pages listed under each heading of a Sync preview before "Show N more". */
export const IMPORT_LIST_MAX = 20;
/**
 * An Add preview's ticks drawn at first, and on each "Show more": 10,000
 * at once made 60,000 nodes and took 0.8 s, 4 s on a slow phone (final
 * review R40).
 */
export const IMPORT_ADD_CHUNK = 200;
/** Pause after typing or pasting before the text is read. */
export const IMPORT_PASTE_DELAY_MS = 250;
/** Why an imported entry was left out, as the preview says it. */
export const IMPORT_REASONS = Object.freeze({
  invalid: 'invalid URLs',
  external: 'other sites',
  token: 'one-time tokens',
  auth: 'login pages',
  account: 'account security pages',
  form: 'forms',
  self: 'the list page itself',
  malformed: 'malformed',
  duplicate: 'duplicates',
});

// Characters that must stay percent-encoded when a URL part is shown
// decoded, because they would change how the text parses back.
export const PATH_KEEP_ENCODED = /[/?#%\s]/g;
export const QUERY_KEEP_ENCODED = /[&=#+%\s]/g;

export const STYLE_ID = 'pfp-style';
export const LIST_CLOAK_ID = 'pfp-list-cloak';
// Injected at document-start on LIST_PATH only: hides the 404 page's own
// content (heading, random post image) until the list replaces it, so it
// never flashes. Keyed to Danbooru's 404 container, so it hides nothing if
// the route ever becomes a real Danbooru page (Resolved 25).
export const LIST_CLOAK_CSS =
  '#a-not-found:not(.pfp-ready) > * { display: none !important; }';
export const LATEST_CLOAK_ID = 'pfp-latest-cloak';
// Hides page 1 of a topic opened as ?page=last while the script looks up
// its last page, so it does not flash before the move.
export const LATEST_CLOAK_CSS = '#c-forum-topics { visibility: hidden; }';
// Danbooru names its main menu links nav-<text> (nav_link_to).
export const NAV_LINK_ID = 'nav-favorite-pages';
export const NAV_SAVE_ID = 'nav-favorite-pages-save';
export const NAV_PANEL_ID = 'nav-favorite-pages-panel';
export const MEMO_BAND_ID = 'pfp-memo-band';
/** The alias band on a saved old wiki page (B.6), above the memo band. */
export const ALIAS_BAND_ID = 'pfp-alias-band';
/** Danbooru's phone breakpoint (020_base.scss: width <= 660px). */
export const MOBILE_QUERY = '(max-width: 660px)';
// Danbooru names subnav links subnav-<text> (subnav_link_to).
export const SUBNAV_NEW_ID = 'subnav-new';
export const DIALOG_ID = 'pfp-dialog';
export const POPOVER_ID = 'pfp-popover';
export const POPOVER_LIST_ID = 'pfp-popover-list';
/** Most pages the popover lists at once; the filter narrows the rest. */
export const POPOVER_LIMIT = 50;
// Swiping the phone drawer closed (Resolved 46): how far a finger moves
// before it counts as a swipe, the share of the drawer's width that
// closes it on release, and the speed (px/ms) of a flick that does too.
export const SWIPE_START_PX = 10;
export const SWIPE_CLOSE_SHARE = 0.3;
export const SWIPE_FLICK_SPEED = 0.5;
/** The drawer's slide, in and out; matches pfp-drawer-in in GLOBAL_CSS. */
export const DRAWER_SLIDE_MS = 200;
/**
 * A closing window of ours is removed when its fade ends (`hideOverlay`),
 * or after this long at most: a hidden tab may hold the fade back.
 */
export const OVERLAY_CLOSE_LIMIT_MS = 1000;
// Saving without the dialog (Resolved 47): a second mouse click within
// this time, or a touch held this long on the navbar save button. The
// hold time also drives the progress fill (--pfp-hold-ms); the flash
// after a quick save matches pfp-quick-saved in GLOBAL_CSS.
export const DOUBLE_CLICK_MS = 250;
export const LONG_PRESS_MS = 1200;
// A click on the save dialog's backdrop this soon after it opened does not
// close it: it is the second half of a double click slower than
// DOUBLE_CLICK_MS but within the system's (500 ms by default on Windows),
// which landed on the dialog the first click opened (final review R21).
export const BACKDROP_GRACE_MS = 500;
export const QUICK_SAVED_MS = 600;
export const TOAST_ID = 'pfp-toast';
// The least a toast stays: a notice, an error or a long notice. A longer
// one stays as long as it takes to read, up to TOAST_MAX_MS (final
// review R42).
export const TOAST_MS = 1500;
export const TOAST_ERROR_MS = 3000;
export const TOAST_MAX_MS = 10000;
/** The least a toast with a button stays (Material's snackbar: 4 to 10 s). */
export const TOAST_ACTION_MS = 6000;
/** Reading time per character, after a second to notice the toast. */
export const TOAST_CHAR_MS = 65;
/** Pause after typing before an edited URL is checked against the list. */
export const URL_CHECK_DELAY_MS = 150;

// Sync through the user's own Gists (feature E). Checked on the site with
// the E.0 spike (TASK.md), PC Chrome and Firefox for Android.
/** GitHub's REST API, and the version of it the requests are written for. */
export const GITHUB_API = 'https://api.github.com';
export const GITHUB_API_VERSION = '2022-11-28';
/**
 * Where a Gist file's raw_url points. The API gives at most 900 KiB of a
 * file's content (`truncated` above that); the rest is read from there.
 */
export const GIST_RAW_ORIGIN = 'https://gist.githubusercontent.com';
/** Gist list pages read when looking for the key Gist (100 Gists each). */
export const GIST_LIST_PAGES = 30;
/** One request to GitHub, at most. */
export const GITHUB_TIMEOUT_MS = 30_000;
/**
 * The key Gist's file (feature E, E.3): how a device finds the key Gist
 * another made. Found by this name, as the user can edit a description.
 */
export const SYNC_KEY_FILE = 'pfp-sync-key.json';
/** The two secret Gists' descriptions, as the user's Gist list shows them. */
export const SYNC_KEY_GIST_DESCRIPTION =
  'Danbooru Personal Favorite Pages: sync key (keep private)';
export const SYNC_DATA_GIST_DESCRIPTION =
  'Danbooru Personal Favorite Pages: synced list (encrypted)';
/**
 * The data Gist's readme is named by the tag the key file holds,
 * `pfp-sync-<tag>.md`: how a device finds the data Gist among the user's
 * own (the key file does not say where it is, so the key Gist's link
 * alone opens nothing; final review R11).
 */
export const SYNC_DATA_TAG_PREFIX = 'pfp-sync-';
export const SYNC_DATA_TAG_SUFFIX = '.md';
/**
 * The sealed file at most, in characters. GitHub gives a file whole (its
 * raw_url) up to 10 MB; a larger one could be read by no device.
 */
export const SYNC_FILE_MAX_CHARS = 9 * 1024 * 1024;
/** The manager's storage key of this device's copy of the sync key. */
export const SYNC_KEY_VALUE = 'syncKey';
/** The manager's storage key of the GitHub connection (token, accounts). */
export const SYNC_CONNECTION_VALUE = 'syncConnection';
/**
 * Sync's schedule (feature E, E.4): when a page opens, at most this often
 * (sooner when the list changed since the last sync, but not more often
 * than SYNC_RETRY_MS); after the list changes, once it has been quiet
 * this long.
 */
export const SYNC_INTERVAL_MS = 5 * 60 * 1000;
export const SYNC_RETRY_MS = 60 * 1000;
/**
 * After a sync that failed, the next waits SYNC_RETRY_MS, then twice as
 * long after each further failure, up to this.
 */
export const SYNC_BACKOFF_MAX_MS = 60 * 60 * 1000;
export const SYNC_DEBOUNCE_MS = 5 * 1000;
/** A tab's claim on an account's sync; longer than a sync takes. */
export const SYNC_LEASE_MS = 2 * 60 * 1000;
/** Another tab is syncing: try again after this, this many times. */
export const SYNC_BUSY_RETRY_MS = 15 * 1000;
export const SYNC_BUSY_RETRIES = 8;
/**
 * Connecting (feature E, E.6): GitHub's device flow for the OAuth app
 * "PFP Sync" (E.0a; the client id is public, there is no secret), the
 * pages a person opens, and the token pages filled in for the fallback.
 * E.0 found both token pages fill in the Gists permission; neither fills
 * in an expiry (30 days by default).
 */
export const GITHUB_CLIENT_ID = 'Ov23li2cAXb9MJ4xGiwu';
export const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code';
export const GITHUB_ACCESS_TOKEN_URL =
  'https://github.com/login/oauth/access_token';
export const GITHUB_DEVICE_PAGE = 'https://github.com/login/device';
/** Where an OAuth app's access is revoked (E.7). */
export const GITHUB_APPS_PAGE = 'https://github.com/settings/applications';
export const GITHUB_TOKEN_PAGE =
  'https://github.com/settings/personal-access-tokens/new' +
  '?name=Danbooru+Favorite+Pages+sync' +
  '&description=Sync+for+the+Personal+Favorite+Pages+userscript&gists=write';
export const GITHUB_CLASSIC_TOKEN_PAGE =
  'https://github.com/settings/tokens/new?scopes=gist' +
  '&description=Danbooru+Favorite+Pages+sync';
/** The longest a device code is waited for (GitHub's own is 15 min). */
export const DEVICE_FLOW_MAX_MS = 15 * 60 * 1000;
/** A token that expires within this is pointed out. */
export const SYNC_EXPIRY_NOTICE_MS = 7 * 24 * 60 * 60 * 1000;
/** The settings row key that a sync hint was dismissed for an account. */
export const SYNC_HINT_KEY = 'syncHintDismissed';
