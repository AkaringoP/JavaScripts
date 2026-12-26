// ==UserScript==
// @name         Danbooru Personal Favorite Pages
// @namespace    https://github.com/AkaringoP
// @version      2.4.1
// @author       AkaringoP
// @description  Save frequently used Danbooru pages per account, with memos, a custom order and quick navigation.
// @license      MIT
// @icon         https://danbooru.donmai.us/favicon.ico
// @homepageURL  https://github.com/AkaringoP/Danbooru-Personal-Favorite-Pages
// @supportURL   https://github.com/AkaringoP/Danbooru-Personal-Favorite-Pages/issues
// @downloadURL  https://github.com/AkaringoP/Danbooru-Personal-Favorite-Pages/raw/refs/heads/build/PersonalFavoritePages.user.js
// @updateURL    https://github.com/AkaringoP/Danbooru-Personal-Favorite-Pages/raw/refs/heads/build/PersonalFavoritePages.user.js
// @match        *://danbooru.donmai.us/*
// @connect      github.com
// @connect      api.github.com
// @connect      gist.githubusercontent.com
// @grant        GM_deleteValue
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @run-at       document-start
// ==/UserScript==

(function() {
	"use strict";
	var LOG_PREFIX = "[PFP]";
	var SITE_ORIGIN = `https://danbooru.donmai.us`;
	var LIST_PATH = "/favorite_pages";
	var DB_NAME = "PersonalFavoritePagesDB";
	var STORE_PAGES = "pages";
	var STORE_SETTINGS = "settings";
	var STORE_PAGE_STATE = "page_state";
	var SETTINGS_KEY = "global";
	var MEMO_MAX = 1e3;
	var ENTRY_LIMIT = 1e4;
	var FULL_ERROR = "list full";
	var WATCH_REQUEST_GAP_MS = 1e3;
	var SORT_STEP = 1e3;
	var TOMBSTONE_TTL_MS = 2592e6;
	var SYNC_TOMBSTONE_TTL_MS = 31536e6;
	var SYNC_PURGE_MARGIN_MS = 864e5;
	var PAGE_SIZES = Object.freeze([
		20,
		50,
		100
	]);
	var SAVE_HOTKEY = Object.freeze({
		code: "KeyB",
		shiftKey: true
	});
	var LIST_HOTKEY = Object.freeze({
		code: "KeyL",
		shiftKey: true
	});
	var FILTER_HOTKEY = Object.freeze({
		code: "KeyQ",
		shiftKey: false
	});
	var EXPORT_HOTKEY = Object.freeze({
		code: "KeyE",
		shiftKey: false
	});
	var IMPORT_HOTKEY = Object.freeze({
		code: "KeyI",
		shiftKey: false
	});
	var DEFAULT_SETTINGS = Object.freeze({
		defaultSort: "custom",
		defaultSortDir: "desc",
		showMemoBand: true,
		showTagFlags: true,
		quickSave: true,
		openLatest: true,
		newFirst: true,
		confirmRemove: true,
		pageSize: 20
	});
	var SORT_MODES = Object.freeze([
		{
			value: "custom",
			label: "Custom order",
			dir: "asc"
		},
		{
			value: "created",
			label: "Date added",
			dir: "desc"
		},
		{
			value: "title",
			label: "Title",
			dir: "asc"
		},
		{
			value: "type",
			label: "Type",
			dir: "asc"
		}
	]);
	var STRIPPED_PARAMS = new Set([
		"api_key",
		"login",
		"commit",
		"z",
		"key",
		"code",
		"sig"
	]);
	var TOKEN_PARAMS = Object.freeze(["email_verification_key"]);
	var POST_DETAIL_PATTERN = /^\/posts\/\d+$/;
	var DATA_EXTENSION_PATTERN = /\.(?:json|xml|atom)$/;
	var ACCOUNT_SUBPAGES = "email|password|totp|backup_codes|api_keys|change_name";
	var SAVABLE_FORM_PATTERN = /^\/(?:uploads|dmails)\/new$/;
	var PREFILLED_FORM_PATTERN = /^\/(?:uploads\/(?:new|batch)|dmails\/new)$/;
	var DENY_RULES = Object.freeze([
		{
			reason: "token",
			pattern: /^\/password_reset(?:\/|$)/
		},
		{
			reason: "auth",
			pattern: /^\/(?:login|logout|session)(?:\/|$)/
		},
		{
			reason: "account",
			pattern: new RegExp(`^/users/[^/]+/(?:${ACCOUNT_SUBPAGES})(?:/|$)`)
		},
		{
			reason: "account",
			pattern: /^\/(?:api_keys|password)(?:\/|$)/
		},
		{
			reason: "account",
			pattern: /^\/users\/(?:[^/]+\/)?deactivate$/
		},
		{
			reason: "account",
			pattern: /^\/\.well-known\/change-password$/
		},
		{
			reason: "account",
			pattern: /^\/maintenance\/user\/deletion$/
		},
		{
			reason: "form",
			pattern: /\/(?:new|edit)$/,
			except: SAVABLE_FORM_PATTERN
		},
		{
			reason: "form",
			pattern: /^\/settings$/
		},
		{
			reason: "self",
			pattern: new RegExp(`^${LIST_PATH}/?$`)
		}
	]);
	var ERROR_ACTIONS = new Set(["not-found", "error"]);
	var FORM_ACTIONS = new Set([
		"new",
		"edit",
		"create",
		"update"
	]);
	var REJECT_MESSAGES = Object.freeze({
		invalid: "Not a valid URL.",
		external: "Only danbooru.donmai.us pages can be saved.",
		token: "This page carries a one-time token.",
		auth: "Login and logout pages are not saved.",
		account: "Account security pages are not saved.",
		form: "Writing and editing forms are not saved.",
		self: "This is the Favorite Pages list itself.",
		errorPage: "This is an error page.",
		notHtml: "Open Favorite Pages and use New to save API addresses.",
		loggedOut: "Log in to use Favorite Pages."
	});
	var ITEM_TYPES = Object.freeze([
		["post", /^\/posts\/\d+$/],
		["pool", /^\/pools\/\d+$/],
		["wiki", /^\/wiki_pages\/[^/]+$/],
		["artist", /^\/artists\/\d+$/],
		["forum", /^\/forum_(?:topics|posts)\/\d+$/],
		["user", /^\/(?:users\/\d+|profile)$/],
		["comment", /^\/comments\/\d+$/]
	]);
	var POST_SEARCH_PATTERN = /^\/(?:posts)?$/;
	var PLURAL_PATH_PATTERN = /\/[a-z_]+s$/;
	var SINGULAR_LIST_PATHS = new Set(["/pools/gallery", "/modqueue"]);
	var NOT_LIST_PATTERN = /^\/(?:static\/|statistics$)/;
	var WATCHABLE_LISTS = new Map([
		["/post_versions", []],
		["/bulk_update_requests", ["id_desc", "status_desc"]],
		["/tag_aliases", []],
		["/tag_implications", []],
		["/wiki_page_versions", []],
		["/artist_versions", ["id", "id_desc"]],
		["/artist_commentary_versions", []],
		["/notes", []],
		["/note_versions", []],
		["/forum_posts", []],
		["/comments", ["id_desc"]],
		["/dmails", []],
		["/post_flags", []],
		["/post_appeals", []],
		["/post_approvals", []],
		["/post_disapprovals", ["id_desc"]],
		["/post_replacements", []],
		["/favorites", []],
		["/post_votes", []],
		["/mod_actions", ["created_at"]],
		["/artists", ["created_at"]],
		["/users", ["date"]],
		["/bans", ["id_desc"]]
	]);
	var POST_ORDER_METATAGS = Object.freeze([
		"order",
		"ordfav",
		"ordvote",
		"ordfavgroup",
		"ordpool"
	]);
	var TRUTHY_PATTERN = /^(?:true|t|yes|y|on|1)$/i;
	var META_WIKI_PREFIXES = [
		"list_of_",
		"tag_group:",
		"pool_group:",
		"howto:",
		"about:",
		"help:",
		"template:",
		"api:"
	];
	var TITLE_SUFFIX_PATTERN = /\s*\|\s*Danbooru\s*$/;
	var FORUM_TOPIC_PATTERN = /^\/forum_topics\/(\d+)$/;
	var LATEST_PAGE = "last";
	var REPORT_PATTERN = /^\/reports\/[a-z_]+$/;
	var REPORT_END_PARAM = "search[to]";
	var LATEST_DATE = "latest";
	var WIKI_PAGE_PATH = "/wiki_pages/";
	var WIKI_PAGE_PATTERN = /^\/wiki_pages\/([^/]+)$/;
	var ALIAS_NOTICE = "This tag has been aliased to";
	var TARGET_PATTERNS = Object.freeze([
		["post", /^\/posts\/(\d+)$/],
		["pool", /^\/pools\/(\d+)$/],
		["forumTopic", /^\/forum_topics\/(\d+)$/],
		["forumPost", /^\/forum_posts\/(\d+)$/],
		["comment", /^\/comments\/(\d+)$/],
		["artist", /^\/artists\/(\d+)$/],
		["bur", /^\/bulk_update_requests\/(\d+)$/]
	]);
	var BUR_STATUSES = Object.freeze([
		"pending",
		"approved",
		"rejected",
		"processing",
		"failed"
	]);
	var QUERY_LIMIT = 1e3;
	var TAG_CATEGORY = Object.freeze({
		general: 0,
		artist: 1,
		copyright: 3,
		character: 4,
		meta: 5
	});
	var TAG_CACHE_KEY = "tagCache";
	var TAG_CACHE_TTL_MS = 6048e5;
	var TAG_CACHE_MISS_TTL_MS = 864e5;
	var TAG_CACHE_MAX = 2e3;
	var README_URL = "https://github.com/AkaringoP/Danbooru-Personal-Favorite-Pages/blob/main/README.md";
	var EXPORT_FILE_PREFIX = "danbooru-favorite-pages";
	var IMPORT_MAX_CHARS = 20971520;
	var IMPORT_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;
	var UNSAFE_TEXT = new RegExp("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F\\u202A-\\u202E\\u2066-\\u2069]", "g");
	var IMPORT_REASONS = Object.freeze({
		invalid: "invalid URLs",
		external: "other sites",
		token: "one-time tokens",
		auth: "login pages",
		account: "account security pages",
		form: "forms",
		self: "the list page itself",
		malformed: "malformed",
		duplicate: "duplicates"
	});
	var PATH_KEEP_ENCODED = /[/?#%\s]/g;
	var QUERY_KEEP_ENCODED = /[&=#+%\s]/g;
	var STYLE_ID = "pfp-style";
	var LIST_CLOAK_ID = "pfp-list-cloak";
	var LIST_CLOAK_CSS = "#a-not-found:not(.pfp-ready) > * { display: none !important; }";
	var LATEST_CLOAK_ID = "pfp-latest-cloak";
	var LATEST_CLOAK_CSS = "#c-forum-topics { visibility: hidden; }";
	var NAV_LINK_ID = "nav-favorite-pages";
	var NAV_SAVE_ID = "nav-favorite-pages-save";
	var NAV_PANEL_ID = "nav-favorite-pages-panel";
	var MEMO_BAND_ID = "pfp-memo-band";
	var ALIAS_BAND_ID = "pfp-alias-band";
	var SUBNAV_NEW_ID = "subnav-new";
	var DIALOG_ID = "pfp-dialog";
	var POPOVER_ID = "pfp-popover";
	var POPOVER_LIST_ID = "pfp-popover-list";
	var SWIPE_FLICK_SPEED = .5;
	var OVERLAY_CLOSE_LIMIT_MS = 1e3;
	var LONG_PRESS_MS = 1200;
	var TOAST_ID = "pfp-toast";
	var TOAST_MS = 1500;
	var TOAST_ERROR_MS = 3e3;
	var TOAST_MAX_MS = 1e4;
	var TOAST_ACTION_MS = 6e3;
	var GITHUB_API = "https://api.github.com";
	var GITHUB_API_VERSION = "2022-11-28";
	var GITHUB_TIMEOUT_MS = 3e4;
	var SYNC_KEY_FILE = "pfp-sync-key.json";
	var SYNC_KEY_GIST_DESCRIPTION = "Danbooru Personal Favorite Pages: sync key (keep private)";
	var SYNC_DATA_GIST_DESCRIPTION = "Danbooru Personal Favorite Pages: synced list (encrypted)";
	var SYNC_DATA_TAG_PREFIX = "pfp-sync-";
	var SYNC_KEY_VALUE = "syncKey";
	var SYNC_CONNECTION_VALUE = "syncConnection";
	var SYNC_RETRY_MS = 6e4;
	var SYNC_BACKOFF_MAX_MS = 36e5;
	var SYNC_DEBOUNCE_MS = 5e3;
	var SYNC_LEASE_MS = 12e4;
	var SYNC_BUSY_RETRY_MS = 15e3;
	var GITHUB_CLIENT_ID = "Ov23li2cAXb9MJ4xGiwu";
	var GITHUB_DEVICE_CODE_URL = "https://github.com/login/device/code";
	var GITHUB_ACCESS_TOKEN_URL = "https://github.com/login/oauth/access_token";
	var GITHUB_DEVICE_PAGE = "https://github.com/login/device";
	var GITHUB_APPS_PAGE = "https://github.com/settings/applications";
	var GITHUB_TOKEN_PAGE = "https://github.com/settings/personal-access-tokens/new?name=Danbooru+Favorite+Pages+sync&description=Sync+for+the+Personal+Favorite+Pages+userscript&gists=write";
	var GITHUB_CLASSIC_TOKEN_PAGE = "https://github.com/settings/tokens/new?scopes=gist&description=Danbooru+Favorite+Pages+sync";
	var DEVICE_FLOW_MAX_MS = 9e5;
	var SYNC_HINT_KEY = "syncHintDismissed";
	var app = {
		settings: DEFAULT_SETTINGS,
		settingsReady: Promise.resolve()
	};
	var overlays = {
		dialogClose: null,
		popoverClose: null
	};
	var stateRefreshers = new Set();
	var overlayClosers = new Set();
	function runAll(callbacks) {
		for (const callback of callbacks) try {
			callback();
		} catch (err) {
			console.error(LOG_PREFIX, err);
		}
	}
	var syncArrivals = new Set();
	function notifyPagesChanged() {
		runAll(stateRefreshers);
	}
	function isUserEvent(event) {
		return event.isTrusted || false;
	}
	function wikiTagOf(url) {
		const match = WIKI_PAGE_PATTERN.exec(new URL(url).pathname);
		if (!match) return "";
		let title;
		try {
			title = decodeURIComponent(match[1]);
		} catch {
			return "";
		}
		if (/^\d+$/.test(title)) return "";
		return title.toLowerCase().replace(/^~/, "").replace(/\s+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");
	}
	function wikiPathOf(tag) {
		return `${WIKI_PAGE_PATH}${/^\d+$/.test(tag) ? "~" : ""}${encodeURIComponent(tag)}`;
	}
	function targetOf(url) {
		const path = new URL(url).pathname.replace(/\/+$/, "");
		for (const [kind, pattern] of TARGET_PATTERNS) {
			const match = pattern.exec(path);
			if (!match) continue;
			const id = Number(match[1]);
			return Number.isSafeInteger(id) && id > 0 && id <= 0x7fffffff ? {
				kind,
				key: id
			} : null;
		}
		const tag = wikiTagOf(url);
		return tag ? {
			kind: "tag",
			key: tag
		} : null;
	}
	function sanitizeUrl(input) {
		const text = String(input === null || input === void 0 ? "" : input).trim();
		if (!text) return {
			ok: false,
			reason: "invalid"
		};
		let url;
		try {
			url = new URL(text, SITE_ORIGIN);
		} catch {
			return {
				ok: false,
				reason: "invalid"
			};
		}
		if (url.protocol === "http:" && url.host === "danbooru.donmai.us") url.protocol = "https:";
		if (url.protocol !== "https:" || url.origin !== "https://danbooru.donmai.us") return {
			ok: false,
			reason: "external"
		};
		if (TOKEN_PARAMS.some((name) => url.searchParams.has(name))) return {
			ok: false,
			reason: "token"
		};
		url.pathname = decodeReadable(url.pathname, PATH_KEEP_ENCODED);
		const path = routedPath(url.pathname);
		const rule = DENY_RULES.find(({ pattern, except }) => pattern.test(path) && !(except && except.test(path)));
		if (rule) return {
			ok: false,
			reason: rule.reason
		};
		const isPostDetail = POST_DETAIL_PATTERN.test(url.pathname);
		const kept = [...url.searchParams].filter(([name, value]) => !STRIPPED_PARAMS.has(name) && !(isPostDetail && name === "q") && !(name.startsWith("search[") && value.trim() === ""));
		url.search = new URLSearchParams(kept).toString();
		url.hash = "";
		url.username = "";
		url.password = "";
		return {
			ok: true,
			url: url.href
		};
	}
	function routedPath(pathname) {
		return pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "").replace(/\.[^/.]+$/, "") || "/";
	}
	function decodeReadable(text, keepEncoded) {
		return text.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
			try {
				return decodeURIComponent(run).replace(keepEncoded, (char) => encodeURIComponent(char));
			} catch {
				return run;
			}
		});
	}
	function queryLength(text) {
		return new URLSearchParams({ q: text }).toString().length - 2;
	}
	function toSitePath(url) {
		const { pathname, search } = new URL(url, SITE_ORIGIN);
		return decodeReadable(pathname, PATH_KEEP_ENCODED) + decodeReadable(search, QUERY_KEEP_ENCODED);
	}
	function classify(url) {
		const { pathname, searchParams } = new URL(url, SITE_ORIGIN);
		if (DATA_EXTENSION_PATTERN.test(pathname)) return "api";
		const path = pathname.replace(/\/+$/, "") || "/";
		const item = ITEM_TYPES.find(([, pattern]) => pattern.test(path));
		if (item) return item[0];
		if (POST_SEARCH_PATTERN.test(path)) return "post-search";
		const hasSearch = [...searchParams.keys()].some((name) => name.startsWith("search["));
		const isIndex = SINGULAR_LIST_PATHS.has(path) || PLURAL_PATH_PATTERN.test(path) && !NOT_LIST_PATTERN.test(path);
		return hasSearch || isIndex ? "list" : "other";
	}
	var WATCH_PROBLEMS = Object.freeze({
		notList: "Only post searches, lists, and the wiki or artist page of a tag can be watched.",
		notTag: "This wiki page is not about a tag.",
		notById: "This list is not in the order its items were made.",
		order: "Only the newest-first order can be watched.",
		random: "A random pick cannot be watched. To watch its new posts, save this search without random.",
		byPost: "Comments grouped by post cannot be watched. Search them, or list them by comment.",
		single: "This opens a single page, not a list.",
		selfFirst: "This list puts your account first. To watch its new items, save this list without current_user_first."
	});
	var LASTING_PROBLEMS = [
		WATCH_PROBLEMS.notList,
		WATCH_PROBLEMS.notTag,
		WATCH_PROBLEMS.notById,
		WATCH_PROBLEMS.single
	];
	function isLastingProblem(problem) {
		return LASTING_PROBLEMS.includes(problem);
	}
	function parse(url) {
		const { pathname, searchParams } = new URL(url, SITE_ORIGIN);
		return {
			path: pathname.replace(/\/+$/, "") || "/",
			params: searchParams
		};
	}
	function truthy(value) {
		return value !== null && TRUTHY_PATTERN.test(value);
	}
	function postQueryOf(params) {
		return params.get("tags") ?? params.get("post[tags]") ?? "";
	}
	function metatagsOf(query) {
		const metatags = [];
		let rest = query;
		for (;;) {
			const lead = /^[\s()~-]*/.exec(rest)[0];
			const sign = /[~-]*$/.exec(lead)[0];
			rest = rest.slice(lead.length);
			if (!rest) return metatags;
			const metatag = /^([A-Za-z0-9_]+):(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(\S*))/.exec(rest);
			if (metatag) {
				const [whole, name, double, single, bare] = metatag;
				const closing = bare === void 0 ? "" : /\)*$/.exec(bare)[0];
				metatags.push({
					name: name.toLowerCase(),
					value: double ?? single ?? bare.slice(0, bare.length - closing.length),
					text: sign + whole.slice(0, whole.length - closing.length)
				});
				rest = rest.slice(whole.length);
			} else rest = rest.replace(/^\S+/, "");
		}
	}
	var ORDER_FILTERS = Object.freeze({
		ordfav: "fav",
		ordfavgroup: "favgroup",
		ordpool: "pool",
		ordvote: "upvote"
	});
	function postOrderProblem(query) {
		const leave = new Set();
		const swaps = new Map();
		for (const { name, value, text } of metatagsOf(query)) {
			if (name === "random") return WATCH_PROBLEMS.random;
			if (name === "order") {
				if (value.toLowerCase() !== "id_desc") leave.add(text);
			} else if (POST_ORDER_METATAGS.includes(name)) swaps.set(text, text.replace(/[A-Za-z0-9_]+/, ORDER_FILTERS[name]));
		}
		const changes = [leave.size ? `without ${[...leave].join(" and ")}` : "", swaps.size ? "with " + [...swaps].map(([from, to]) => `${to} in place of ${from}`).join(" and ") : ""].filter(Boolean);
		return changes.length ? `${WATCH_PROBLEMS.order} To watch its new posts, save this search ${changes.join(", and ")}.` : null;
	}
	function watchedTagOf(url) {
		const tag = wikiTagOf(url);
		if (!tag) return "";
		return META_WIKI_PREFIXES.some((prefix) => tag.startsWith(prefix)) ? "" : tag;
	}
	function watchProblem(url) {
		const type = classify(url);
		if (type === "artist") return null;
		if (type === "wiki") return watchedTagOf(url) ? null : WATCH_PROBLEMS.notTag;
		if (type !== "post-search" && type !== "list") return WATCH_PROBLEMS.notList;
		const { path, params } = parse(url);
		if (type === "post-search") {
			if (truthy(params.get("random"))) return WATCH_PROBLEMS.random;
			if (params.get("md5")) return WATCH_PROBLEMS.single;
			return postOrderProblem(postQueryOf(params));
		}
		const orders = WATCHABLE_LISTS.get(path);
		if (!orders) return WATCH_PROBLEMS.notById;
		const order = params.get("search[order]");
		if (order && !orders.includes(order)) return `${WATCH_PROBLEMS.order} To watch its new items, save this list without its order.`;
		if (path === "/comments") {
			const groupBy = params.get("group_by");
			const searched = [...params].some(([name, value]) => name.startsWith("search[") && value !== "");
			if (groupBy === null ? !searched : groupBy !== "comment") return WATCH_PROBLEMS.byPost;
		}
		if (path === "/users") {
			if (params.get("name")) return WATCH_PROBLEMS.single;
			if (truthy(params.get("search[current_user_first]"))) return WATCH_PROBLEMS.selfFirst;
		}
		return null;
	}
	function canHoldWatch(url) {
		return watchProblem(url) === null;
	}
	function artistIdOf(url) {
		const target = targetOf(url);
		return target?.kind === "artist" ? target.key : null;
	}
	function watchedNoun(url) {
		return classify(url) === "list" ? "items" : "posts";
	}
	function postsWith(tag) {
		const address = new URL("/posts", SITE_ORIGIN);
		address.searchParams.set("tags", tag);
		const checked = sanitizeUrl(address.href);
		if (!checked.ok) throw new Error(`not savable: ${checked.reason}`);
		return checked.url;
	}
	function watchedSearchUrl(url, artistName) {
		if (!canHoldWatch(url)) return null;
		const type = classify(url);
		if (type === "wiki") return postsWith(watchedTagOf(url));
		if (type === "artist") return artistName && !/\s/.test(artistName) ? postsWith(artistName) : null;
		const checked = sanitizeUrl(url);
		return checked.ok ? checked.url : null;
	}
	function searchedTag(url) {
		const { path, params } = parse(url);
		if (!POST_SEARCH_PATTERN.test(path) || !canHoldWatch(url)) return "";
		const page = params.get("page");
		if (page !== null && page !== "1") return "";
		const words = postQueryOf(params).trim().split(/\s+/);
		return words.length === 1 ? words[0].toLowerCase() : "";
	}
	function watchCheckUrl(url, limit) {
		const posts = POST_SEARCH_PATTERN.test(parse(url).path);
		const address = new URL(url, SITE_ORIGIN);
		address.pathname = `${posts ? "/posts" : parse(url).path}.json`;
		for (const name of [
			"page",
			"limit",
			"only",
			"redirect"
		]) address.searchParams.delete(name);
		address.searchParams.set("limit", String(limit));
		address.searchParams.set("only", posts ? "id,is_deleted,is_banned" : "id");
		return address.href;
	}
	function checkSample(url) {
		return POST_SEARCH_PATTERN.test(parse(url).path) ? 20 : 1;
	}
	var STATUSES_SHOWING_DELETED = Object.freeze([
		"all",
		"any",
		"active",
		"unmoderated",
		"modqueue",
		"deleted",
		"appealed"
	]);
	function isShownPost(url, user, post) {
		const { path, params } = parse(url);
		if (!POST_SEARCH_PATTERN.test(path)) return true;
		const statusShown = () => metatagsOf(postQueryOf(params)).some(({ name, value }) => (name === "status" || name === "is") && STATUSES_SHOWING_DELETED.includes(value.toLowerCase()));
		return (!post.banned || Boolean(user.isApprover)) && (!post.deleted || Boolean(user.showDeletedPosts) || statusShown());
	}
	function unreadTopicsPath(ids) {
		return `/forum_topics.json?${new URLSearchParams({
			"search[id]": ids.join(","),
			"search[is_read]": "false",
			only: "id",
			limit: String(QUERY_LIMIT)
		})}`;
	}
	function newItemsUrl(url, seenId) {
		const { path } = parse(url);
		const address = new URL(url, SITE_ORIGIN);
		const params = address.searchParams;
		params.delete("page");
		if (POST_SEARCH_PATTERN.test(path)) {
			const tags = postQueryOf(params).trim();
			const query = /(?:^|\s)or(?:\s|$)/i.test(tags) ? `(${tags})` : tags;
			params.delete("post[tags]");
			params.set("tags", `${query} id:>${seenId}`.trim());
		} else {
			const own = Number(params.get("search[id_gt]"));
			params.set("search[id_gt]", String(Number.isSafeInteger(own) ? Math.max(own, seenId) : seenId));
		}
		const checked = sanitizeUrl(address.href);
		if (!checked.ok) throw new Error(`not savable: ${checked.reason}`);
		return checked.url;
	}
	function isForumTopicUrl(url) {
		return FORUM_TOPIC_PATTERN.test(new URL(url, SITE_ORIGIN).pathname);
	}
	function isReportUrl(url) {
		return REPORT_PATTERN.test(new URL(url, SITE_ORIGIN).pathname);
	}
	function latestKind(url) {
		if (isForumTopicUrl(url)) return "page";
		if (isReportUrl(url)) return "date";
		return null;
	}
	var LATEST_LABELS = Object.freeze({
		page: "Open the latest page",
		date: "End on the latest date"
	});
	function isLatest(url) {
		const params = new URL(url, SITE_ORIGIN).searchParams;
		return latestKind(url) === "date" ? params.get(REPORT_END_PARAM) === LATEST_DATE : params.get("page") === LATEST_PAGE;
	}
	function localDate(days) {
		const date = new Date();
		date.setDate(date.getDate() + days);
		const pad = (n) => String(n).padStart(2, "0");
		return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-` + pad(date.getDate());
	}
	function latestByDefault(url) {
		const kind = latestKind(url);
		if (kind !== "date") return kind === "page";
		const end = new URL(url).searchParams.get(REPORT_END_PARAM);
		if (!end || end === "latest") return true;
		return /^\d{4}-\d{2}-\d{2}$/.test(end) && end >= localDate(0);
	}
	function openableUrl(url) {
		if (latestKind(url) !== "date" || !isLatest(url)) return url;
		const next = new URL(url, SITE_ORIGIN);
		next.searchParams.set(REPORT_END_PARAM, localDate(1));
		return next.href;
	}
	function withLatest(url, on) {
		const kind = latestKind(url);
		if (!kind || !on && !isLatest(url)) return url;
		const next = new URL(url);
		if (kind === "date") next.searchParams.set(REPORT_END_PARAM, on ? LATEST_DATE : localDate(1));
		else if (on) next.searchParams.set("page", LATEST_PAGE);
		else next.searchParams.delete("page");
		return next.href;
	}
	var styles_default = "/* All of the script's CSS (phase 2, T2.4 #1: GLOBAL_CSS, moved as it\n   was). Imported as a string (styles.css?inline) and injected by\n   ensureStyles. Colours always come from Danbooru's semantic\n   variables (PLAN D5), so the UI follows the light / dark / auto\n   themes without detection code; only layout tokens live here. */\n\n:root {\n  --pfp-radius: 4px;\n  --pfp-gap: 8px;\n  --pfp-z-overlay: 10000;\n}\n\n/* Danbooru's muted grey is 3:1 on the light theme's white: too faint for\n   the small text it marks here (final review R48). A step towards the\n   text colour reads at 5.7:1 and still looks muted. Set on body, where\n   Danbooru sets its theme's colours, so it follows the theme. */\nbody {\n  --pfp-muted-text-color: color-mix(\n    in srgb, var(--muted-text-color) 70%, var(--text-color));\n}\n\n/* Save dialog. Only ever on a Danbooru HTML page: no fallbacks. */\n.pfp-overlay {\n  position: fixed;\n  inset: 0;\n  z-index: var(--pfp-z-overlay);\n  /* fitToVisualViewport sets its width and height: padding inside. */\n  box-sizing: border-box;\n  display: flex;\n  justify-content: center;\n  align-items: flex-start;\n  padding: 16px;\n  padding-top: min(12vh, 96px);\n  overflow-y: auto;\n  /* Washes the page out like Danbooru's own dialog overlay. */\n  background: color-mix(\n    in srgb, var(--body-background-color) 50%, transparent);\n  overscroll-behavior: contain;\n}\n\n/* While one of our windows is open, a finger dragged down must not\n   reload the page (a phone browser's pull to refresh): typed text would\n   be lost (user request, 2026-12-04). The page itself still scrolls. */\n:root:has(.pfp-overlay:not(.pfp-closing)) {\n  overscroll-behavior-y: contain;\n}\n\n.pfp-dialog {\n  --pfp-dialog-pad: 16px;\n  display: flex;\n  flex-direction: column;\n  gap: var(--pfp-gap);\n  box-sizing: border-box;\n  width: min(480px, 100%);\n  max-height: calc(100vh - min(12vh, 96px) - 16px);\n  max-height: calc(100dvh - min(12vh, 96px) - 16px);\n  margin: 0;\n  padding: var(--pfp-dialog-pad);\n  overflow-y: auto;\n  border: 1px solid var(--default-border-color);\n  border-radius: var(--pfp-radius);\n  background: var(--card-background-color);\n  color: var(--text-color);\n  box-shadow: var(--shadow-lg);\n}\n\n.pfp-dialog-heading {\n  margin: 0;\n  color: var(--header-color);\n  font-size: 1.15em;\n  font-weight: bold;\n  line-height: 1.3;\n}\n\n.pfp-field {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  margin: 0;\n}\n\n.pfp-field-label {\n  font-size: 0.85em;\n  font-weight: bold;\n}\n\n/* \"12 / 100\" under a field; digits keep their width while typing. */\n.pfp-count {\n  align-self: flex-end;\n  color: var(--pfp-muted-text-color);\n  font-size: 0.8em;\n  font-variant-numeric: tabular-nums;\n}\n\n.pfp-count.pfp-count-over {\n  color: var(--error-color);\n}\n\n.pfp-dialog input[type=\"text\"],\n.pfp-dialog textarea {\n  box-sizing: border-box;\n  width: 100%;\n  margin: 0;\n}\n\n.pfp-dialog textarea {\n  resize: vertical;\n}\n\n.pfp-dialog input[aria-invalid=\"true\"] {\n  border-color: var(--form-input-validation-error-border-color);\n}\n\n.pfp-url-row {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n}\n\n.pfp-dialog .pfp-url-row input[type=\"text\"] {\n  flex: 1 1 0%;\n  min-width: 0;\n}\n\n/* Fixed URL: wraps instead of scrolling, still selectable. */\n.pfp-url-text {\n  flex: 1 1 0%;\n  min-width: 0;\n  color: var(--pfp-muted-text-color);\n  overflow-wrap: anywhere;\n  user-select: text;\n}\n\n.pfp-chip {\n  flex: none;\n  padding: 0 0.6em;\n  border: 1px solid var(--chip-blue-border-color);\n  border-radius: 999px;\n  background: var(--chip-blue-background-color);\n  color: var(--text-color);\n  font-size: 0.8em;\n  line-height: 1.6;\n  white-space: nowrap;\n}\n\n.pfp-field-note {\n  margin: 0;\n  color: var(--pfp-muted-text-color);\n  font-size: 0.85em;\n  overflow-wrap: anywhere;\n}\n\n.pfp-field-note[hidden] {\n  display: none;\n}\n\n.pfp-field-error,\n.pfp-form-error {\n  margin: 0;\n  color: var(--error-color);\n  font-size: 0.85em;\n  overflow-wrap: anywhere;\n}\n\n/* \"Open the latest page\" under a forum topic's URL. */\n.pfp-check {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  margin: 0;\n  font-size: 0.9em;\n  cursor: pointer;\n}\n\n.pfp-check.pfp-disabled {\n  color: var(--pfp-muted-text-color);\n  cursor: default;\n}\n\n.pfp-check input {\n  margin: 0;\n}\n\n/* Export's choices (D10): a radio, a bold name, a line saying what it\n   is for; Include memos sits under Share. */\n.pfp-check.pfp-choice {\n  align-items: flex-start;\n}\n\n.pfp-check.pfp-choice input {\n  margin-top: 0.2em;\n}\n\n.pfp-choice-hint {\n  display: block;\n  color: var(--pfp-muted-text-color);\n  font-size: 0.9em;\n}\n\n.pfp-check.pfp-choice-sub {\n  margin-left: 1.6em;\n}\n\n.pfp-export-summary {\n  margin: 0;\n  color: var(--pfp-muted-text-color);\n  font-size: 0.9em;\n}\n\n/* Help: a mini wiki, one fold per topic; the keys are Danbooru's\n   kbd.key. */\n.pfp-help {\n  display: flex;\n  flex-direction: column;\n  gap: var(--pfp-gap);\n  font-size: 0.9em;\n}\n\n.pfp-help .pfp-help-section {\n  border-bottom: 1px solid var(--default-border-color);\n}\n\n.pfp-help .pfp-help-section > summary {\n  padding: 10px 0;\n  color: var(--header-color);\n  font-weight: bold;\n  cursor: pointer;\n}\n\n.pfp-help .pfp-help-section > summary:focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: 2px;\n}\n\n.pfp-help ul {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  margin: 0 0 10px;\n  padding-left: 1.2em;\n  list-style: disc;\n}\n\n.pfp-help .pfp-help-more {\n  margin: 0;\n  color: var(--pfp-muted-text-color);\n}\n\n/* Help & Settings: two tabs over the dialog's body. */\n.pfp-tabs {\n  display: flex;\n  gap: 4px;\n  border-bottom: 1px solid var(--default-border-color);\n}\n\n.pfp-dialog .pfp-tab {\n  min-height: 40px;\n  margin: 0 0 -1px;\n  padding: 8px 14px;\n  border: 1px solid transparent;\n  border-bottom: 0;\n  border-radius: var(--pfp-radius) var(--pfp-radius) 0 0;\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-color);\n  font: inherit;\n  cursor: pointer;\n}\n\n.pfp-dialog .pfp-tab:hover {\n  background: transparent;\n  color: var(--link-hover-color);\n}\n\n.pfp-dialog .pfp-tab[aria-selected=\"true\"] {\n  border-color: var(--default-border-color);\n  background: var(--card-background-color);\n  color: var(--text-color);\n  font-weight: bold;\n}\n\n.pfp-dialog .pfp-tab:focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: -2px;\n}\n\n/* The panels are flex boxes: hidden has to say display: none itself. */\n.pfp-help[hidden],\n.pfp-settings[hidden] {\n  display: none;\n}\n\n/* Settings: every switch, each with a line on what it does. */\n.pfp-settings {\n  display: flex;\n  flex-direction: column;\n  gap: 14px;\n  font-size: 0.9em;\n}\n\n.pfp-settings .pfp-setting {\n  display: flex;\n  align-items: flex-start;\n  gap: 8px;\n  font-size: 1em;\n  cursor: pointer;\n}\n\n.pfp-settings .pfp-setting input {\n  flex: none;\n  margin: 2px 0 0;\n}\n\n.pfp-settings .pfp-setting-choice {\n  align-items: center;\n  justify-content: space-between;\n}\n\n.pfp-settings .pfp-setting-choice select {\n  flex: none;\n}\n\n.pfp-setting-text {\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n}\n\n.pfp-setting-name {\n  font-weight: bold;\n}\n\n.pfp-setting-note {\n  color: var(--pfp-muted-text-color);\n  font-size: 0.9em;\n}\n\n.pfp-settings-footer {\n  margin: 0;\n  color: var(--pfp-muted-text-color);\n  font-size: 0.85em;\n}\n\n/* Sync through GitHub (feature E, E.6–E.7): its row in Settings, with\n   its buttons under the text, and the windows that turn it on and off.\n   A row with buttons is not a label, so it keeps the default cursor. */\n.pfp-settings .pfp-sync-setting {\n  flex-direction: column;\n  gap: 6px;\n  cursor: auto;\n}\n\n.pfp-sync-buttons {\n  display: flex;\n  flex-wrap: wrap;\n  gap: var(--pfp-gap);\n}\n\n.pfp-settings .pfp-sync-buttons button {\n  margin: 0;\n}\n\n/* Turn off's choice: the box at the first line, its note under it. */\n.pfp-sync .pfp-sync-choice {\n  align-items: flex-start;\n}\n\n.pfp-sync .pfp-sync-choice input {\n  flex: none;\n  margin: 2px 0 0;\n}\n\n/* Notices about sync: an expiring token, the Backup import's hint. In\n   Danbooru's notice colours, like the memo band. */\n.pfp-sync-warning,\n.pfp-popover .pfp-popover-notice,\n.pfp-import-preview .pfp-sync-hint {\n  padding: 4px 8px;\n  border: 1px solid var(--notice-info-border-color);\n  border-radius: var(--pfp-radius);\n  background: var(--notice-info-background);\n  color: var(--text-color);\n}\n\n.pfp-popover .pfp-popover-notice {\n  margin: 0;\n  font: inherit;\n  font-size: 0.85em;\n  text-align: left;\n  white-space: normal;\n  cursor: pointer;\n}\n\n.pfp-popover .pfp-popover-notice:hover {\n  border-color: var(--link-color);\n}\n\n.pfp-import-preview .pfp-sync-hint {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n\n.pfp-sync-hint-buttons {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: var(--pfp-gap);\n}\n\n.pfp-sync {\n  display: flex;\n  flex-direction: column;\n  gap: var(--pfp-gap);\n}\n\n.pfp-sync p,\n.pfp-sync ul {\n  margin: 0;\n}\n\n.pfp-sync-points {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  padding-left: 1.25em;\n  list-style: disc;\n}\n\n/* Its buttons sit in the dialog's own button row. */\n.pfp-sync-actions {\n  display: contents;\n}\n\n.pfp-sync .pfp-sync-note {\n  color: var(--pfp-muted-text-color);\n  font-size: 0.85em;\n}\n\n.pfp-sync .pfp-sync-code {\n  padding: 8px;\n  border: 1px dashed var(--default-border-color);\n  border-radius: var(--pfp-radius);\n  font-family: monospace;\n  font-size: 1.6em;\n  font-weight: bold;\n  letter-spacing: 0.1em;\n  text-align: center;\n  user-select: all;\n}\n\n/* The way not taken: a button that reads as a link. */\n.pfp-dialog .pfp-link-button,\n.pfp-dialog .pfp-link-button:not(:disabled):hover,\n.pfp-dialog .pfp-link-button:not(:disabled):active {\n  align-self: flex-start;\n  margin: 0;\n  padding: 0;\n  border: 0;\n  background: none;\n  box-shadow: none;\n  color: var(--link-color);\n  font: inherit;\n  text-decoration: underline;\n  cursor: pointer;\n}\n\n.pfp-dialog .pfp-link-button:not(:disabled):hover {\n  color: var(--link-hover-color);\n}\n\n/* A link in the dialog's button row, drawn as Danbooru's button. */\n.pfp-dialog a.pfp-button-link {\n  text-decoration: none;\n}\n\n/* Open GitHub on the sync window's code step glows until it is pressed\n   (user request, 2026-12-04): a ring of its own colour that spreads and\n   fades. None for those who ask for less motion. */\n@media (prefers-reduced-motion: no-preference) {\n  .pfp-dialog .pfp-sync-next {\n    animation: pfp-sync-glow 1.6s ease-out infinite;\n  }\n}\n\n@keyframes pfp-sync-glow {\n  0% {\n    box-shadow: 0 0 0 0 var(--button-primary-background-color);\n  }\n\n  70%,\n  100% {\n    box-shadow: 0 0 0 10px transparent;\n  }\n}\n\n/* Export's storage protection line, apart from the export itself. */\n.pfp-storage-line {\n  margin: 0;\n  padding-top: var(--pfp-gap);\n  border-top: 1px solid var(--default-border-color);\n  color: var(--pfp-muted-text-color);\n  font-size: 0.85em;\n}\n\n.pfp-dialog .pfp-link-button {\n  margin: 0;\n  padding: 0;\n  border: 0;\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-color);\n  font: inherit;\n  cursor: pointer;\n}\n\n.pfp-dialog .pfp-link-button:hover {\n  background: transparent;\n  color: var(--link-hover-color);\n}\n\n/* Import (D10): a file or pasted text, then the preview. */\n.pfp-import-source {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: var(--pfp-gap);\n}\n\n.pfp-import-source button {\n  margin: 0;\n}\n\n.pfp-import-file {\n  min-width: 0;\n  color: var(--pfp-muted-text-color);\n  font-size: 0.9em;\n  overflow-wrap: anywhere;\n}\n\n.pfp-import-preview {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  font-size: 0.9em;\n}\n\n.pfp-import-preview p {\n  margin: 0;\n  overflow-wrap: anywhere;\n}\n\n.pfp-import-preview .pfp-import-warning {\n  color: var(--error-color);\n}\n\n/* Sync mode: the pages it adds, changes and removes. */\n.pfp-import-changes {\n  margin: 0;\n  padding-left: 1.4em;\n  overflow-wrap: anywhere;\n}\n\n/* Add mode: every page with a tick, in a box that scrolls. */\n.pfp-import-list {\n  max-height: 40vh;\n  margin: 0;\n  padding: 4px 8px;\n  overflow-y: auto;\n  border: 1px solid var(--default-border-color);\n  border-radius: var(--pfp-radius);\n  list-style: none;\n}\n\n.pfp-check.pfp-import-item {\n  align-items: flex-start;\n  padding: 3px 0;\n  overflow-wrap: anywhere;\n}\n\n.pfp-check.pfp-import-item input {\n  margin-top: 0.2em;\n}\n\n.pfp-import-item-url {\n  display: block;\n  color: var(--pfp-muted-text-color);\n  font-size: 0.9em;\n}\n\n/* A file dragged over the list page. Lets the drag events through. */\n.pfp-drop-overlay {\n  position: fixed;\n  inset: 8px;\n  z-index: var(--pfp-z-overlay);\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  border: 3px dashed var(--link-color);\n  border-radius: var(--pfp-radius);\n  background: color-mix(\n    in srgb, var(--body-background-color) 80%, transparent);\n  color: var(--text-color);\n  font-size: 1.2em;\n  pointer-events: none;\n}\n\n.pfp-drop-overlay[hidden] {\n  display: none;\n}\n\n.pfp-dialog [hidden] {\n  display: none !important;\n}\n\n.pfp-dialog-buttons {\n  display: flex;\n  flex-wrap: wrap;\n  gap: var(--pfp-gap);\n  margin-top: var(--pfp-gap);\n}\n\n.pfp-dialog .pfp-dialog-buttons button {\n  margin: 0;\n}\n\n/* A long dialog keeps its buttons in sight at the bottom, Close among\n   them (Help with every topic open on a phone; final review R49). The\n   row ends every dialog and carries the dialog's bottom padding, so it\n   covers what scrolls under it. Pulled into that padding by a negative\n   margin instead, it was held a padding's height up, over the line\n   above it: browsers keep a sticky box inside the scroller's padding\n   (the question's text cut off on a phone, 2026-12-04). */\n.pfp-dialog > .pfp-dialog-buttons {\n  position: sticky;\n  bottom: 0;\n  z-index: 1;\n  margin: 0;\n  padding: var(--pfp-gap) 0 var(--pfp-dialog-pad);\n  background: var(--card-background-color);\n}\n\n.pfp-dialog:has(> .pfp-dialog-buttons:last-child) {\n  padding-bottom: 0;\n}\n\n/* The window itself takes the focus after a click on its text (final\n   review R44); that is no place to draw a ring. */\n.pfp-dialog:focus {\n  outline: none;\n}\n\n/* A question (ui/confirm.ts), over the page or another window of ours:\n   later in the document, so on top. Centred, as Danbooru's own dialogs\n   and a phone's alerts are, with its buttons at the right, as wide as\n   their words (user feedback, 2026-12-04: two half-width blocks). */\n.pfp-overlay.pfp-confirm-overlay {\n  align-items: center;\n  padding-top: 16px;\n}\n\n.pfp-dialog.pfp-confirm {\n  --pfp-dialog-pad: 20px;\n  width: min(380px, 100%);\n  gap: 12px;\n}\n\n.pfp-confirm-text {\n  margin: 0;\n  color: var(--header-color);\n  font-size: 1.1em;\n  font-weight: bold;\n  line-height: 1.4;\n  overflow-wrap: anywhere;\n}\n\n.pfp-confirm-detail {\n  margin: 0;\n  color: var(--pfp-muted-text-color);\n  line-height: 1.45;\n  overflow-wrap: anywhere;\n}\n\n.pfp-confirm .pfp-check {\n  min-height: 28px;\n}\n\n/* A finger's 44px (final review R50; pre-release check P17). */\n@media (pointer: coarse) {\n  .pfp-confirm .pfp-check {\n    min-height: 44px;\n  }\n}\n\n.pfp-confirm > .pfp-dialog-buttons {\n  justify-content: flex-end;\n  padding-top: 4px;\n}\n\n.pfp-dialog.pfp-confirm .pfp-dialog-buttons button {\n  flex: 0 0 auto;\n  min-width: 88px;\n  min-height: 36px;\n  padding: 0 16px;\n}\n\n/* Danbooru already draws a global :focus-visible ring; this scoped copy\n   keeps it from being out-cascaded by form-level button rules. */\n.pfp-dialog :focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: -2px;\n}\n\n/* Quick-jump popover (Shift+L). The backdrop reuses .pfp-overlay. Focus\n   stays in the filter, so the highlighted row is aria-selected, which\n   the script also sets on hover: no separate :hover colour. */\n.pfp-popover {\n  display: flex;\n  flex-direction: column;\n  gap: var(--pfp-gap);\n  box-sizing: border-box;\n  width: min(560px, 100%);\n  max-height: calc(100vh - min(12vh, 96px) - 16px);\n  max-height: calc(100dvh - min(12vh, 96px) - 16px);\n  margin: 0;\n  padding: var(--pfp-gap);\n  overflow: hidden;\n  border: 1px solid var(--default-border-color);\n  border-radius: var(--pfp-radius);\n  background: var(--card-background-color);\n  color: var(--text-color);\n  box-shadow: var(--shadow-lg);\n}\n\n.pfp-popover [hidden] {\n  display: none !important;\n}\n\n/* The panel itself only holds the focus when opened by a tap. */\n.pfp-popover:focus {\n  outline: none;\n}\n\n/* The same list as a drawer from the right edge, opened by the phone\n   menu's panel button (Resolved 39): full height, a strip of the page\n   left visible to tap away. */\n.pfp-overlay.pfp-drawer-overlay {\n  justify-content: flex-end;\n  align-items: stretch;\n  padding: 0;\n  overflow: hidden;\n  /* Not even a script can scroll it, so nothing moves the panel but\n     its own slide (Resolved 44). */\n  overflow: clip;\n}\n\n.pfp-popover.pfp-drawer {\n  width: min(420px, 100% - 48px);\n  max-height: none;\n  height: 100%;\n  border-width: 0 0 0 1px;\n  border-radius: 0;\n  /* Sideways swipes are the script's (closing the drawer, Resolved\n     46); up and down stay the list's scroll. */\n  touch-action: pan-y;\n}\n\n/* Filter, then the order and its direction, on one line (wrapping when\n   narrow): the list page's search box and chips (user request,\n   2026-12-04). */\n.pfp-popover-bar {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: var(--pfp-gap);\n}\n\n.pfp-popover .pfp-popover-bar .pfp-search {\n  flex: 1 1 12em;\n}\n\n.pfp-popover input.pfp-popover-filter {\n  box-sizing: border-box;\n  width: 100%;\n  min-height: 32px;\n  margin: 0;\n  padding-left: 30px;\n}\n\n/* The drawer is narrow: filter on its own line, the order under it. */\n.pfp-popover.pfp-drawer .pfp-popover-bar .pfp-search {\n  flex-basis: 100%;\n}\n\n/* Only the list scrolls; the filter and footer stay put. */\n.pfp-popover-list {\n  min-height: 0;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n}\n\n/* Not selectable: macOS browsers select a link's text on right-click,\n   and the press handling that keeps focus in the filter would leave\n   that selection stuck. The context menu still offers Copy link. */\n.pfp-popover .pfp-option {\n  display: block;\n  padding: 6px var(--pfp-gap);\n  border-radius: var(--pfp-radius);\n  color: var(--text-color);\n  text-decoration: none;\n  user-select: none;\n}\n\n.pfp-popover .pfp-option:hover,\n.pfp-popover .pfp-option:focus,\n.pfp-popover .pfp-option:active {\n  color: var(--text-color);\n  text-decoration: none;\n}\n\n/* The highlighted option, and the one being pressed. */\n.pfp-popover .pfp-option[aria-selected=\"true\"],\n.pfp-popover .pfp-option:active {\n  background: var(--table-row-hover-background);\n}\n\n/* Feature C: the watched pages with new items, first, under a small\n   heading; a line parts them from the rest. */\n.pfp-option-group {\n  margin-bottom: 4px;\n  padding-bottom: 4px;\n  border-bottom: 1px solid var(--default-border-color);\n}\n\n.pfp-option-group-label {\n  padding: 2px var(--pfp-gap);\n  color: var(--forum-topic-status-new-color);\n  font-size: var(--text-xxs);\n  font-weight: bold;\n  text-transform: uppercase;\n}\n\n/* Title and chip share a row: the title ellipsizes, the chip never\n   shrinks or wraps. */\n.pfp-option-head {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n}\n\n/* A pin after the chip of a pinned page (Resolved 52); the column is\n   there only while a page in the list is pinned. */\n.pfp-option-pin {\n  display: none;\n  flex: none;\n  width: 16px;\n  height: 16px;\n  color: var(--warning-color);\n}\n\n.pfp-has-pinned .pfp-option-pin {\n  display: block;\n}\n\n.pfp-option-pin.pfp-option-pin-off {\n  visibility: hidden;\n}\n\n.pfp-option-pin .pfp-icon {\n  display: block;\n  width: 16px;\n  height: 16px;\n  fill: currentColor;\n}\n\n.pfp-option-title {\n  flex: 1 1 0%;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.pfp-option-url,\n.pfp-option-memo {\n  display: block;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  /* nowrap also collapses newlines in the memo to single spaces. */\n  white-space: nowrap;\n}\n\n/* The address smaller and muted, the memo in the text colour and in\n   italics, so the two lines tell apart at a glance (user request,\n   2026-12-04, after mock-ups of three ways). */\n.pfp-option-url {\n  color: var(--pfp-muted-text-color);\n  font-size: 0.8em;\n}\n\n.pfp-option-memo {\n  color: inherit;\n  font-size: 0.85em;\n  font-style: italic;\n}\n\n.pfp-popover .pfp-popover-message {\n  margin: 0;\n  padding: 0 var(--pfp-gap);\n  color: var(--pfp-muted-text-color);\n  font-size: 0.85em;\n}\n\n.pfp-popover-footer {\n  display: flex;\n  flex-wrap: wrap;\n  justify-content: space-between;\n  gap: 4px var(--pfp-gap);\n  padding-top: var(--pfp-gap);\n  border-top: 1px solid var(--default-border-color);\n  color: var(--pfp-muted-text-color);\n  font-size: 0.85em;\n}\n\n.pfp-popover-keys {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 4px var(--pfp-gap);\n}\n\n/* Stays at the right end, also when the key hints are hidden. */\n.pfp-popover .pfp-popover-manage {\n  margin-left: auto;\n}\n\n/* The drawer's Close (final review R49): a tap away is not the only\n   way out. Looks like Manage beside it. */\n.pfp-popover .pfp-popover-close {\n  margin: 0;\n  padding: 0;\n  border: 0;\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-color);\n  font: inherit;\n  cursor: pointer;\n}\n\n.pfp-popover .pfp-popover-close:hover {\n  background: transparent;\n  color: var(--link-hover-color);\n}\n\n.pfp-popover-keys kbd {\n  padding: 0 0.4em;\n  border: 1px solid var(--default-border-color);\n  border-radius: 3px;\n  font-family: monospace;\n  font-size: 0.9em;\n}\n\n.pfp-popover :focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: -2px;\n}\n\n/* Toast. Also shown on JSON documents, where Danbooru's stylesheet and\n   variables are absent, so every colour has a system-colour fallback. */\n.pfp-toast {\n  position: fixed;\n  top: 16px;\n  right: 16px;\n  z-index: calc(var(--pfp-z-overlay) + 1);\n  box-sizing: border-box;\n  max-width: min(360px, calc(100vw - 32px));\n  margin: 0;\n  padding: 8px 12px;\n  border: 1px solid var(--default-border-color, GrayText);\n  border-radius: var(--pfp-radius);\n  background: var(--card-background-color, Canvas);\n  color: var(--text-color, CanvasText);\n  box-shadow: var(\n    --shadow-lg,\n    0 4px 12px color-mix(in srgb, CanvasText 25%, transparent));\n  font-family: var(--body-font, system-ui, sans-serif);\n  font-size: 14px;\n  line-height: 1.4;\n  overflow-wrap: anywhere;\n  cursor: pointer;\n}\n\n.pfp-toast-error {\n  border-color: var(--error-color, ActiveText);\n  background: var(--error-background-color, Canvas);\n  color: var(--error-color, ActiveText);\n}\n\n/* A toast with a button (Undo): the words, then the button at the right,\n   drawn as a bold link; Danbooru's own button look taken off. */\n.pfp-toast-with-action {\n  display: flex;\n  align-items: center;\n  gap: 12px;\n}\n\n.pfp-toast-with-action .pfp-toast-text {\n  flex: 1 1 auto;\n}\n\n.pfp-toast .pfp-toast-action,\n.pfp-toast .pfp-toast-action:not(:disabled):hover,\n.pfp-toast .pfp-toast-action:not(:disabled):active {\n  flex: none;\n  margin: -4px -6px -4px 0;\n  padding: 4px 6px;\n  border: 0;\n  border-radius: var(--pfp-radius);\n  background: none;\n  box-shadow: none;\n  color: var(--link-color, LinkText);\n  font: inherit;\n  font-weight: bold;\n  line-height: inherit;\n  cursor: pointer;\n}\n\n.pfp-toast .pfp-toast-action:not(:disabled):hover {\n  color: var(--link-hover-color, LinkText);\n  text-decoration: underline;\n}\n\n.pfp-toast .pfp-toast-action:focus-visible {\n  outline: 2px solid var(--focus-ring-color, Highlight);\n  outline-offset: 0;\n}\n\n@media (pointer: coarse) {\n  .pfp-toast .pfp-toast-action,\n  .pfp-toast .pfp-toast-action:not(:disabled):hover,\n  .pfp-toast .pfp-toast-action:not(:disabled):active {\n    min-height: 44px;\n    margin-block: -12px;\n    padding-inline: 12px;\n    margin-right: -12px;\n  }\n}\n\n/* Navbar items: save button, panel button (a list icon), link. The link\n   wears Danbooru's own menu classes; the buttons drop the global button\n   look to read as part of the menu. The wrapper keeps them on one line\n   when the menu wraps. The phone menu rearranges them (see 660px). */\n.pfp-nav-item {\n  display: inline-flex;\n  align-items: center;\n}\n\n.pfp-nav-item .pfp-nav-button {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  box-sizing: border-box;\n  margin: 0;\n  padding: 0.375rem 0.5rem;\n  border: 0;\n  border-radius: var(--pfp-radius);\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-color);\n  font: inherit;\n  line-height: 1;\n  cursor: pointer;\n}\n\n.pfp-nav-item .pfp-nav-button:hover,\n.pfp-nav-item .pfp-nav-button:active {\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-hover-color);\n}\n\n/* Held for a quick save: a fill that grows over the hold time. */\n.pfp-nav-item .pfp-nav-save {\n  position: relative;\n  overflow: hidden;\n  -webkit-touch-callout: none;\n  user-select: none;\n}\n\n.pfp-nav-item .pfp-nav-save.pfp-pressing::after {\n  content: '';\n  position: absolute;\n  inset: 0;\n  background: currentColor;\n  opacity: 0.25;\n  transform-origin: left;\n  animation: pfp-hold-fill var(--pfp-hold-ms) linear forwards;\n}\n\n@keyframes pfp-hold-fill {\n  from {\n    transform: scaleX(0);\n  }\n  to {\n    transform: scaleX(1);\n  }\n}\n\n/* Saved: the full fill flashes brighter and fades. */\n.pfp-nav-item .pfp-nav-save.pfp-quick-saved::after {\n  content: '';\n  position: absolute;\n  inset: 0;\n  background: currentColor;\n  animation: pfp-quick-saved 600ms ease-out forwards;\n}\n\n@keyframes pfp-quick-saved {\n  from {\n    opacity: 0.6;\n  }\n  to {\n    opacity: 0;\n  }\n}\n\n/* Feature C: a watched page has new items. A dot in the corner, in the\n   colour of the forum's \"New\" label; the button keeps its size. */\n.pfp-nav-item .pfp-nav-panel {\n  position: relative;\n}\n\n.pfp-nav-item .pfp-nav-panel.pfp-has-new::after {\n  content: '';\n  position: absolute;\n  /* On the icon's top right corner (the icon is 1.15em and centred), in\n     the desktop menu and the phone menu's bigger button alike. */\n  top: 50%;\n  left: 50%;\n  margin: calc(-0.575em - 2px) 0 0 calc(0.575em - 4px);\n  width: 7px;\n  height: 7px;\n  border-radius: 50%;\n  background: var(--forum-topic-status-new-color);\n}\n\n.pfp-nav-item .pfp-nav-save.pfp-blocked {\n  color: var(--pfp-muted-text-color);\n}\n\n.pfp-nav-item .pfp-nav-button:focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: -2px;\n}\n\n.pfp-nav-button .pfp-icon {\n  display: block;\n  width: 1.15em;\n  height: 1.15em;\n}\n\n/* Saved: a filled bookmark without the plus. */\n.pfp-saved .pfp-bookmark-body {\n  fill: currentColor;\n}\n\n.pfp-saved .pfp-bookmark-plus {\n  display: none;\n}\n\n/* Memo band (A1): a saved page's memo at the top of #page, one line\n   tall until opened. Danbooru's notice colours make it read as a note\n   in every theme; its buttons drop the global button look, as the\n   navbar's do. */\n.pfp-memo-band {\n  display: flex;\n  align-items: flex-start;\n  gap: 2px;\n  box-sizing: border-box;\n  margin: 0 0 var(--pfp-gap);\n  padding: 2px;\n  border: 1px solid var(--notice-info-border-color);\n  border-radius: var(--pfp-radius);\n  background: var(--notice-info-background);\n  color: var(--text-color);\n  font-size: 0.9em;\n  line-height: 1.5;\n}\n\n.pfp-memo-band button {\n  display: flex;\n  align-items: flex-start;\n  gap: 6px;\n  margin: 0;\n  padding: 2px 6px;\n  border: 0;\n  border-radius: var(--pfp-radius);\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-color);\n  font: inherit;\n  line-height: inherit;\n  text-align: left;\n  cursor: pointer;\n}\n\n.pfp-memo-band button:hover,\n.pfp-memo-band button:active {\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-hover-color);\n}\n\n.pfp-memo-band button:focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: -2px;\n}\n\n.pfp-memo-band .pfp-memo-band-toggle,\n.pfp-memo-band .pfp-memo-band-toggle:hover {\n  flex: 1 1 auto;\n  min-width: 0;\n  color: var(--text-color);\n}\n\n.pfp-memo-band .pfp-icon {\n  width: 1.15em;\n  height: 1.5em;\n  color: var(--link-color);\n}\n\n.pfp-memo-band-text {\n  min-width: 0;\n  overflow: hidden;\n  white-space: nowrap;\n  text-overflow: ellipsis;\n}\n\n.pfp-memo-band-open .pfp-memo-band-text {\n  white-space: pre-wrap;\n  overflow-wrap: anywhere;\n}\n\n.pfp-memo-band .pfp-memo-band-action {\n  flex: none;\n}\n\n/* The alias band (B.6): the memo band's look, a sentence and its\n   answers; on a narrow screen the answers go under the sentence. */\n.pfp-alias-band {\n  flex-wrap: wrap;\n}\n\n.pfp-alias-band-note {\n  display: flex;\n  flex: 1 1 15em;\n  align-items: flex-start;\n  gap: 6px;\n  min-width: 0;\n  padding: 2px 6px;\n  overflow-wrap: anywhere;\n}\n\n.pfp-alias-band-actions {\n  display: flex;\n  flex: none;\n  flex-wrap: wrap;\n  gap: 2px;\n  margin-left: auto;\n}\n\n/* Our windows fade in and out, their backdrop with them (user decision,\n   2026-12-04, after Material's, Bootstrap's, Primer's and shadcn's\n   dialogs): 200ms in, slowing to a stop; a shorter 140ms out, speeding\n   up. A dialog and the PC panel also drop 8px as they come and rise as\n   they go; the phone drawer slides in from the right edge and back out\n   (180ms out, as it goes further). Under reduced motion only the fade\n   is left. `hideOverlay` removes a window once its fade ends, and a\n   window that takes the place of one still fading shows at once\n   (`pfp-instant`, `showOverlay`). */\n.pfp-overlay {\n  animation: pfp-fade-in 200ms ease-out;\n}\n\n/* The page behind a modal window is inert (holdPageBehind), which\n   Danbooru dims to half (utilities.scss at bbd9f40): the backdrop\n   dims it already. */\n[inert][data-pfp-held] {\n  opacity: 1;\n}\n\n/* Danbooru dims anything `[inert]` to half (utilities.scss at bbd9f40);\n   a closing window is inert, and fades from where it was. */\n.pfp-overlay.pfp-closing {\n  animation: pfp-fade-out 140ms ease-in forwards;\n  pointer-events: none;\n  opacity: 1;\n}\n\n.pfp-overlay.pfp-drawer-overlay.pfp-closing {\n  animation-duration: 180ms;\n}\n\n.pfp-overlay.pfp-instant {\n  animation: none;\n}\n\n@keyframes pfp-fade-in {\n  from {\n    opacity: 0;\n  }\n}\n\n@keyframes pfp-fade-out {\n  to {\n    opacity: 0;\n  }\n}\n\n@media (prefers-reduced-motion: no-preference) {\n  .pfp-overlay :is(.pfp-dialog, .pfp-popover) {\n    animation: pfp-drop-in 200ms ease-out;\n  }\n\n  .pfp-overlay .pfp-popover.pfp-drawer {\n    animation: pfp-drawer-in 200ms ease-out;\n  }\n\n  .pfp-overlay.pfp-closing :is(.pfp-dialog, .pfp-popover) {\n    animation: pfp-drop-out 140ms ease-in forwards;\n  }\n\n  /* From where it is: a swipe may have taken it out already. */\n  .pfp-overlay.pfp-closing .pfp-popover.pfp-drawer {\n    animation: pfp-drawer-out 180ms ease-in forwards;\n  }\n\n  .pfp-overlay.pfp-instant :is(.pfp-dialog, .pfp-popover) {\n    animation: none;\n  }\n\n  @keyframes pfp-drop-in {\n    from {\n      transform: translateY(-8px);\n    }\n  }\n\n  @keyframes pfp-drop-out {\n    to {\n      transform: translateY(-8px);\n    }\n  }\n\n  @keyframes pfp-drawer-out {\n    to {\n      transform: translateX(100%);\n    }\n  }\n\n  .pfp-toast {\n    animation: pfp-toast-in 160ms ease-out;\n  }\n\n  /* After a swipe: sliding out, or back into place. */\n  .pfp-popover.pfp-drawer.pfp-drawer-settling {\n    transition: transform 200ms ease-out;\n  }\n\n  @keyframes pfp-drawer-in {\n    from {\n      transform: translateX(100%);\n    }\n    to {\n      transform: none;\n    }\n  }\n\n  @keyframes pfp-toast-in {\n    from {\n      opacity: 0;\n      transform: translateY(-8px);\n    }\n    to {\n      opacity: 1;\n      transform: none;\n    }\n  }\n\n  /* Phones: ticking a row fills its round mark with water: the level\n     rises while its waves travel across, the paler back wave a little\n     ahead and the other way, then the tick pops in; unticking drains it\n     (user requests, 2026-12-04). The card's tint fades with it. */\n  .pfp-page .pfp-select-mark {\n    transition: box-shadow 120ms ease;\n  }\n\n  .pfp-page .pfp-select-mark::before,\n  .pfp-page .pfp-select-mark::after {\n    transition: transform 340ms cubic-bezier(0.45, 0.05, 0.55, 0.95),\n      mask-position 340ms linear;\n  }\n\n  .pfp-page input:checked + .pfp-select-mark::after,\n  .pfp-page input:indeterminate + .pfp-select-mark::after {\n    transition: transform 760ms cubic-bezier(0.3, 0.1, 0.5, 1),\n      mask-position 760ms linear;\n  }\n\n  .pfp-page input:checked + .pfp-select-mark::before,\n  .pfp-page input:indeterminate + .pfp-select-mark::before {\n    transition: transform 660ms cubic-bezier(0.3, 0.1, 0.5, 1),\n      mask-position 760ms linear;\n  }\n\n  .pfp-page .pfp-select-mark .pfp-icon {\n    transition: opacity 80ms ease, transform 80ms ease;\n  }\n\n  .pfp-page input:checked + .pfp-select-mark .pfp-icon-check,\n  .pfp-page input:indeterminate + .pfp-select-mark .pfp-icon-dash {\n    transition: opacity 120ms ease 460ms,\n      transform 260ms cubic-bezier(0.3, 1.6, 0.5, 1) 460ms;\n  }\n\n  /* Ahead of the row-move rules below, which replace it while a row\n     moves. */\n  @media (max-width: 660px) {\n    .pfp-table .pfp-row {\n      transition: background-color 300ms ease;\n    }\n  }\n\n  /* A finger has rested on ≡ long enough and the row lifts: it pops\n     and its ring flashes, so it is plain the row now moves (user\n     request, 2026-12-04; the lift of iOS and Android's reorder lists).\n     The ring itself stays without motion too (below). */\n  .pfp-table.striped .pfp-row.pfp-row-lifted {\n    animation: pfp-row-lift 320ms ease-out;\n  }\n\n  @keyframes pfp-row-lift {\n    0% {\n      scale: 1;\n      box-shadow: inset 0 0 0 0 var(--button-primary-background-color),\n        var(--shadow-lg);\n    }\n    35% {\n      scale: 1.025;\n      box-shadow: inset 0 0 0 4px var(--button-primary-background-color),\n        var(--shadow-lg);\n    }\n    70% {\n      scale: 0.995;\n    }\n    100% {\n      scale: 1;\n      box-shadow: inset 0 0 0 2px var(--button-primary-background-color),\n        var(--shadow-lg);\n    }\n  }\n\n  /* Row moves: neighbours slide aside, the lifted row follows the\n     pointer without lag, then slides into its gap when released. */\n  .pfp-table-sorting .pfp-row {\n    transition: transform 150ms ease;\n  }\n\n  .pfp-table-sorting .pfp-row.pfp-row-dragging {\n    transition: none;\n  }\n\n  .pfp-table-sorting .pfp-row.pfp-row-settling {\n    transition: transform 150ms ease;\n  }\n}\n\n/* List page. It sits inside Danbooru's 404 page, so button, select,\n   input, a, h1 and table.striped keep Danbooru's look; these rules add\n   layout only. Rules are scoped under .pfp-page so Danbooru's form\n   rules cannot out-cascade them. */\n.pfp-page h1 {\n  margin: 0 0 4px;\n}\n\n.pfp-page .pfp-page-owner {\n  margin: 0 0 1em;\n  color: var(--pfp-muted-text-color);\n  font-size: 0.85em;\n}\n\n.pfp-page [hidden] {\n  display: none !important;\n}\n\n.pfp-page .pfp-page-message,\n.pfp-list .pfp-page-message {\n  margin: var(--pfp-gap) 0;\n  color: var(--pfp-muted-text-color);\n}\n\n/* An empty list's New and Import (final review R43). */\n.pfp-page .pfp-empty-actions {\n  display: flex;\n  flex-wrap: wrap;\n  gap: var(--pfp-gap);\n  margin: var(--pfp-gap) 0;\n}\n\n.pfp-page .pfp-empty-actions button {\n  margin: 0;\n}\n\n/* What the day's checks did, until dismissed (final review R42). */\n.pfp-page .pfp-list-notice {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: baseline;\n  gap: 4px var(--pfp-gap);\n  margin: 0 0 var(--pfp-gap);\n  padding: 4px var(--pfp-gap);\n  border-left: 3px solid var(--link-color);\n  border-radius: var(--pfp-radius);\n  background: var(--table-row-hover-background);\n}\n\n.pfp-page .pfp-list-notice-text {\n  flex: 1 1 20em;\n  overflow-wrap: anywhere;\n}\n\n/* View settings (user request, 2026-12-04): the filter in Danbooru's\n   own square box with a magnifier, then chips for the order, its\n   direction and the New items and Stale filters, all in one line where\n   the window has room. The chips are Material's filter chips: outlined,\n   tinted with a tick when on. */\n.pfp-view-controls {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: var(--pfp-gap) 16px;\n  margin: 0 0 1em;\n}\n\n:is(.pfp-page, .pfp-popover) .pfp-search {\n  position: relative;\n  display: block;\n  flex: 1 1 auto;\n  min-width: 0;\n}\n\n.pfp-page .pfp-view-controls > .pfp-search {\n  flex: 0 1 30em;\n}\n\n:is(.pfp-page, .pfp-popover) .pfp-search .pfp-icon {\n  position: absolute;\n  top: 50%;\n  left: 8px;\n  width: 16px;\n  height: 16px;\n  translate: 0 -50%;\n  color: var(--pfp-muted-text-color);\n  pointer-events: none;\n}\n\n.pfp-page .pfp-filter {\n  box-sizing: border-box;\n  width: 100%;\n  min-height: 32px;\n  margin: 0;\n  padding-left: 30px;\n}\n\n.pfp-sort-row,\n.pfp-status-filters {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: var(--pfp-gap);\n}\n\n:is(.pfp-page, .pfp-popover) .pfp-view-chip {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  box-sizing: border-box;\n  min-height: 32px;\n  padding: 0 12px;\n  border: 1px solid var(--form-input-border-color);\n  border-radius: 16px;\n  color: var(--text-color);\n  white-space: nowrap;\n}\n\n:is(.pfp-page, .pfp-popover) .pfp-view-chip .pfp-icon {\n  width: 16px;\n  height: 16px;\n}\n\n/* The control lies unseen over its chip, so a click or a tap is its own\n   and the keyboard reaches it as ever; the chip shows its state. */\n.pfp-page .pfp-chip-toggle,\n:is(.pfp-page, .pfp-popover) .pfp-sort-chip {\n  position: relative;\n  display: inline-flex;\n}\n\n.pfp-page .pfp-chip-toggle input,\n:is(.pfp-page, .pfp-popover) .pfp-sort-chip select {\n  position: absolute;\n  top: 0;\n  left: 0;\n  z-index: 1;\n  width: 100%;\n  height: 100%;\n  margin: 0;\n  opacity: 0;\n  cursor: pointer;\n  -webkit-tap-highlight-color: transparent;\n}\n\n.pfp-page .pfp-chip-toggle .pfp-icon-check {\n  display: none;\n  margin-left: -4px;\n}\n\n.pfp-page .pfp-chip-toggle input:checked + .pfp-view-chip {\n  border-color: var(--button-primary-background-color);\n  background: color-mix(\n    in srgb, var(--button-primary-background-color) 18%, transparent);\n  color: var(--link-color);\n}\n\n.pfp-page .pfp-chip-toggle input:checked + .pfp-view-chip .pfp-icon-check {\n  display: block;\n}\n\n.pfp-page .pfp-chip-toggle input:focus-visible + .pfp-view-chip,\n:is(.pfp-page, .pfp-popover)\n  .pfp-sort-chip\n  select:focus-visible\n  + .pfp-view-chip {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: -2px;\n  border-color: transparent;\n}\n\n:is(.pfp-page, .pfp-popover) .pfp-sort-chip .pfp-view-chip {\n  padding: 0 8px 0 10px;\n}\n\n/* How many pages each filter keeps, as a badge. */\n.pfp-page .pfp-view-chip :is(.pfp-stale-count, .pfp-new-count) {\n  box-sizing: border-box;\n  min-width: 18px;\n  padding: 0 6px;\n  border-radius: 9px;\n  background: var(--form-input-border-color);\n  color: var(--text-color);\n  font-size: 0.8em;\n  line-height: 18px;\n  text-align: center;\n}\n\n/* The direction, a round chip of its own; faint and off in Custom\n   order, which has none. */\n:is(.pfp-page, .pfp-popover) .pfp-sort-dir {\n  position: relative;\n  display: inline-flex;\n  flex: none;\n  align-items: center;\n  justify-content: center;\n  box-sizing: border-box;\n  width: 32px;\n  height: 32px;\n  margin: 0;\n  padding: 0;\n  border: 1px solid var(--form-input-border-color);\n  border-radius: 50%;\n  background: transparent;\n  color: var(--text-color);\n  -webkit-tap-highlight-color: transparent;\n}\n\n:is(.pfp-page, .pfp-popover) .pfp-sort-dir .pfp-icon {\n  width: 16px;\n  height: 16px;\n}\n\n:is(.pfp-page, .pfp-popover) .pfp-sort-dir.pfp-sort-desc .pfp-icon {\n  rotate: 180deg;\n}\n\n:is(.pfp-page, .pfp-popover) .pfp-sort-dir:disabled {\n  background: transparent;\n  color: var(--text-color);\n  opacity: 0.4;\n  cursor: default;\n}\n\n/* Not Danbooru's grey for a button pressed or under the pointer, which\n   a phone keeps after a tap (buttons.scss). */\n:is(.pfp-page, .pfp-popover) .pfp-sort-dir:not(:disabled):is(:hover, :active) {\n  background-color: transparent;\n  box-shadow: none;\n}\n\n@media (hover: hover) {\n  .pfp-page .pfp-chip-toggle:hover .pfp-view-chip,\n  :is(.pfp-page, .pfp-popover) .pfp-sort-chip:hover .pfp-view-chip,\n  :is(.pfp-page, .pfp-popover) .pfp-sort-dir:not(:disabled):hover {\n    border-color: var(--link-color);\n  }\n\n  .pfp-page .pfp-chip-toggle:hover input:checked + .pfp-view-chip {\n    background-color: color-mix(\n      in srgb, var(--button-primary-background-color) 18%, transparent);\n  }\n}\n\n/* The count line: select-all box and count, or the selection and its\n   actions. Its fixed height keeps the table from jumping when the\n   buttons appear. */\n.pfp-page .pfp-summary {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: var(--pfp-gap);\n  min-height: 2em;\n  margin: 0 0 var(--pfp-gap);\n  color: var(--pfp-muted-text-color);\n  font-size: 0.85em;\n}\n\n/* Indented like the row boxes below it (.pfp-col-select). Only the\n   box in it is a control. */\n.pfp-page .pfp-select-all-line {\n  display: inline-flex;\n  align-items: center;\n  gap: 0.5em;\n  padding-left: var(--pfp-gap);\n}\n\n.pfp-page .pfp-bulk-actions {\n  display: inline-flex;\n  gap: var(--pfp-gap);\n}\n\n.pfp-page .pfp-bulk-actions button {\n  margin: 0;\n  padding: 0.125em 0.75em;\n  font: inherit;\n}\n\n.pfp-page .pfp-select,\n.pfp-page .pfp-select-all {\n  margin: 0;\n  cursor: pointer;\n}\n\n/* \"All 20 on this page are selected. Select all 37 matching items\"\n   (Resolved 54), under the count line. */\n.pfp-page .pfp-select-banner {\n  margin: 0 0 var(--pfp-gap);\n  padding: 4px var(--pfp-gap);\n  border-radius: var(--pfp-radius);\n  background: var(--table-row-hover-background);\n  font-size: 0.85em;\n}\n\n.pfp-page .pfp-link-button {\n  margin: 0;\n  padding: 0;\n  border: 0;\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-color);\n  font: inherit;\n  cursor: pointer;\n}\n\n.pfp-page .pfp-link-button:hover {\n  background: transparent;\n  color: var(--link-hover-color);\n}\n\n/* The phone list's round marks, \"Select all\" and \"2 / 6\" (Resolved\n   50); desktops keep the checkboxes and \"2 items selected\". */\n.pfp-page .pfp-select-box {\n  display: inline-flex;\n  align-items: center;\n}\n\n.pfp-page .pfp-select-mark,\n.pfp-page .pfp-select-all-text,\n.pfp-page .pfp-count-narrow {\n  display: none;\n}\n\n/* The list's subnav \"New\": reads as one of Danbooru's subnav links;\n   the resets keep the global button look off it, and its py / px\n   utility classes give the padding. */\n#subnav-menu .pfp-subnav-action {\n  margin: 0;\n  border: 0;\n  border-radius: 0;\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-color);\n  font: inherit;\n  line-height: inherit;\n  cursor: pointer;\n  /* In a phone's menu these sit at the top of the page, where a tap\n     that slips downwards read as a pull to refresh (Firefox for Android)\n     and the window never opened: a touch that starts on one pans the\n     page sideways at most (user request, 2026-12-04). */\n  touch-action: pan-x pinch-zoom;\n}\n\n#subnav-menu .pfp-subnav-action:hover,\n#subnav-menu .pfp-subnav-action:active {\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-hover-color);\n}\n\n/* Danbooru's paginator classes do the rest; its arrows are 1em. */\n.pfp-page .pfp-paginator .pfp-icon {\n  width: 1em;\n  height: 1em;\n}\n\n/* The ellipsis is a button that asks for a page, muted like Danbooru's\n   (its paginator_component.scss drops the border and background). */\n.pfp-page .pfp-paginator .paginator-ellipsis {\n  padding: 0;\n  box-shadow: none;\n  color: var(--pfp-muted-text-color);\n}\n\n.pfp-page .pfp-paginator .paginator-ellipsis:hover {\n  background: none;\n  color: var(--link-hover-color);\n}\n\n.pfp-table {\n  width: 100%;\n}\n\n.pfp-table.striped th,\n.pfp-table.striped td {\n  vertical-align: middle;\n}\n\n/* Column widths do not follow the text, so a long title or memo wraps\n   instead of reshaping the table: Memo gets a fixed share, Title the\n   rest, and the small columns fit content that barely varies. Type is\n   wide enough for its longest chip, post-search. */\n.pfp-table .pfp-col-select,\n.pfp-table .pfp-col-handle,\n.pfp-table .pfp-col-added,\n.pfp-table .pfp-col-actions {\n  width: 1%;\n  white-space: nowrap;\n}\n\n/* A little room before the row boxes, and the same before the\n   select-all box in the count line above, so they line up. The phone\n   mark sits inside a 44px tap box, which is room enough. */\n.pfp-table .pfp-col-select {\n  padding-left: var(--pfp-gap);\n}\n\n/* A ticked row, marked like a hovered one. */\n.pfp-table.striped .pfp-row.pfp-row-selected {\n  background: var(--table-row-hover-background);\n}\n\n.pfp-table .pfp-col-type {\n  width: 7.5em;\n  white-space: nowrap;\n}\n\n.pfp-table .pfp-col-pin,\n.pfp-table .pfp-col-watch {\n  width: 1%;\n  padding-left: 0;\n  padding-right: 0;\n}\n\n.pfp-table .pfp-col-memo {\n  width: 30%;\n}\n\n.pfp-table .pfp-col-title,\n.pfp-table .pfp-col-memo {\n  overflow-wrap: anywhere;\n}\n\n/* However narrow the window, the title keeps a readable width; the\n   other columns give way first (see the 900px rules below). */\n.pfp-table .pfp-col-title {\n  min-width: 12em;\n}\n\n/* Memo keeps its newlines and shows at most 3 lines. The clamp is on\n   the inner span: a table cell loses its table layout under\n   -webkit-box, and line-clamp is ignored on table cells. */\n.pfp-table td.pfp-col-memo {\n  white-space: pre-wrap;\n}\n\n.pfp-table .pfp-memo-text {\n  display: -webkit-box;\n  -webkit-box-orient: vertical;\n  -webkit-line-clamp: 3;\n  overflow: hidden;\n}\n\n/* Titles take up to 300 characters (Resolved 36); a long one shows 3\n   lines and the rest in its tooltip. */\n.pfp-table .pfp-col-title > a {\n  display: -webkit-box;\n  -webkit-box-orient: vertical;\n  -webkit-line-clamp: 3;\n  overflow: hidden;\n}\n\n.pfp-table .pfp-col-added {\n  color: var(--pfp-muted-text-color);\n}\n\n/* The internal link goes on its own line under the title. */\n.pfp-table .pfp-row-url {\n  display: block;\n  color: var(--pfp-muted-text-color);\n  font-size: 0.85em;\n  overflow-wrap: anywhere;\n}\n\n/* Feature B's status chips (B.6), drawn like Danbooru's forum topic\n   labels (forum.scss, a.topic-status.label): a thin border in the\n   label's colour. What is gone is muted; BUR labels take the forum's\n   status colours; FAILED is filled, apart from REJECTED's outline. */\n.pfp-statuses {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 4px;\n  margin: 2px 0;\n}\n\n.pfp-status,\n.pfp-page button.pfp-status {\n  display: inline-block;\n  box-sizing: border-box;\n  margin: 0;\n  padding: 0.125rem 0.25rem;\n  border: 1px solid;\n  border-radius: 0.25rem;\n  background-color: var(--body-background-color);\n  box-shadow: none;\n  color: var(--pfp-muted-text-color);\n  font-family: inherit;\n  font-size: var(--text-xxs);\n  font-weight: normal;\n  line-height: 1;\n  white-space: nowrap;\n}\n\n.pfp-status-pending {\n  color: var(--forum-topic-status-pending-color);\n}\n\n.pfp-status-approved {\n  color: var(--forum-topic-status-approved-color);\n}\n\n.pfp-status-rejected {\n  color: var(--forum-topic-status-rejected-color);\n}\n\n.pfp-status-failed {\n  border-color: var(--forum-topic-status-rejected-color);\n  background-color: var(--forum-topic-status-rejected-color);\n  color: var(--inverse-text-color);\n}\n\n/* Feature C: NEW, in the forum's \"New\" label colours; on the list page a\n   link to only the new items, filled while pointed at, as the forum's\n   label is. \"Not checked\" keeps the muted look. */\n.pfp-status-new,\n.pfp-page a.pfp-status-new,\n.pfp-page a.pfp-status-new:visited {\n  border-color: var(--forum-topic-status-new-color);\n  color: var(--forum-topic-status-new-color);\n  text-decoration: none;\n}\n\n.pfp-page a.pfp-status-new:hover,\n.pfp-page a.pfp-status-new:focus-visible {\n  background-color: var(--forum-topic-status-new-color);\n  color: var(--inverse-text-color);\n  text-decoration: none;\n}\n\n.pfp-page a.pfp-status-new:focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: 1px;\n}\n\n/* ALIASED waits for an answer: a button on the list page. */\n.pfp-status-alias,\n.pfp-page button.pfp-status-alias {\n  color: var(--link-color);\n}\n\n.pfp-page button.pfp-status-alias {\n  cursor: pointer;\n}\n\n.pfp-page button.pfp-status-alias:hover,\n.pfp-page button.pfp-status-alias[aria-expanded=\"true\"] {\n  border-color: var(--link-color);\n  background-color: var(--link-color);\n  box-shadow: none;\n  color: var(--inverse-text-color);\n}\n\n.pfp-page button.pfp-status-alias:focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: 1px;\n}\n\n/* Gone, hidden or finished: muted, all but the chips that say why and\n   the controls; readable still (final review R48: faded, they read at\n   2:1). A tag no longer in use: its title struck through. */\n.pfp-table .pfp-row-dim .pfp-col-title > a,\n.pfp-table .pfp-row-dim .pfp-row-url,\n.pfp-table .pfp-row-dim .pfp-col-memo,\n.pfp-table .pfp-row-dim .pfp-col-added,\n.pfp-popover .pfp-option-dim .pfp-option-title,\n.pfp-popover .pfp-option-dim .pfp-option-memo {\n  color: var(--pfp-muted-text-color);\n}\n\n.pfp-table .pfp-row-dim .pfp-col-type .pfp-chip,\n.pfp-popover .pfp-option-dim .pfp-option-head .pfp-chip {\n  opacity: 0.7;\n}\n\n.pfp-table .pfp-row-strike .pfp-col-title > a,\n.pfp-table .pfp-row-strike .pfp-col-title > a:hover,\n.pfp-popover .pfp-option-strike .pfp-option-title {\n  text-decoration-line: line-through;\n}\n\n/* In the panel the chips lead the address line. */\n.pfp-option-url .pfp-statuses {\n  display: inline-flex;\n  flex-wrap: nowrap;\n  margin: 0 6px 0 0;\n  vertical-align: text-bottom;\n}\n\n/* Icons are drawn with currentColor, here and in the entry points on\n   Danbooru's own pages; each place sets the size. */\n.pfp-icon {\n  flex: none;\n  fill: none;\n  stroke: currentColor;\n  stroke-width: 2;\n  stroke-linecap: round;\n  stroke-linejoin: round;\n}\n\n/* Danbooru's global button style would otherwise leave these icons as\n   empty grey pills. */\n.pfp-page .pfp-icon {\n  display: block;\n  width: 18px;\n  height: 18px;\n}\n\n.pfp-page .pfp-icon-more {\n  fill: currentColor;\n  stroke: none;\n}\n\n.pfp-page .pfp-handle,\n.pfp-page .pfp-icon-button {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  box-sizing: border-box;\n  margin: 0;\n  padding: 0;\n  border: 0;\n  border-radius: var(--pfp-radius);\n  background: transparent;\n  box-shadow: none;\n  font: inherit;\n  line-height: 1;\n  vertical-align: middle;\n}\n\n.pfp-page .pfp-handle:hover,\n.pfp-page .pfp-handle:active,\n.pfp-page .pfp-icon-button:hover,\n.pfp-page .pfp-icon-button:active {\n  background: transparent;\n  box-shadow: none;\n}\n\n/* pan-y: a swipe that starts on ≡ still scrolls the page; a finger\n   resting on it lifts the row (DRAG_HOLD_MS). */\n.pfp-page .pfp-handle {\n  min-width: 44px;\n  min-height: 44px;\n  color: var(--pfp-muted-text-color);\n  cursor: grab;\n  touch-action: pan-y;\n  -webkit-touch-callout: none;\n  user-select: none;\n}\n\n.pfp-table-draggable .pfp-row-dragging .pfp-handle {\n  cursor: grabbing;\n}\n\n.pfp-page .pfp-icon-button {\n  min-width: 32px;\n  min-height: 32px;\n  color: var(--link-color);\n  cursor: pointer;\n}\n\n.pfp-page .pfp-icon-button:hover {\n  color: var(--link-hover-color);\n}\n\n.pfp-page .pfp-icon-button.pfp-remove:hover {\n  color: var(--error-color);\n}\n\n/* The pin (Resolved 52): filled when pinned, a faint outline offering\n   it otherwise, outlined in colour while pointed at. */\n.pfp-page .pfp-icon-button.pfp-pin {\n  color: var(--pfp-muted-text-color);\n  /* Faint, yet 3:1 on the light theme (final review R48). */\n  opacity: 0.75;\n}\n\n.pfp-page .pfp-icon-button.pfp-pin:hover,\n.pfp-page .pfp-icon-button.pfp-pin:focus-visible,\n.pfp-page .pfp-icon-button.pfp-pin[aria-pressed=\"true\"] {\n  color: var(--warning-color);\n  opacity: 1;\n}\n\n.pfp-page .pfp-pin[aria-pressed=\"true\"] .pfp-icon {\n  fill: currentColor;\n}\n\n/* The bell (feature C): like the pin, a faint outline offering a watch,\n   filled in the link colour while watched. One that only says why the\n   page cannot be watched stays fainter; one waiting for Danbooru, too. */\n.pfp-page .pfp-icon-button.pfp-watch {\n  color: var(--pfp-muted-text-color);\n  opacity: 0.75;\n}\n\n.pfp-page .pfp-icon-button.pfp-watch:hover,\n.pfp-page .pfp-icon-button.pfp-watch:focus-visible,\n.pfp-page .pfp-icon-button.pfp-watch[aria-pressed=\"true\"] {\n  color: var(--link-color);\n  opacity: 1;\n}\n\n.pfp-page .pfp-watch[aria-pressed=\"true\"] .pfp-bell-body {\n  fill: currentColor;\n}\n\n.pfp-page .pfp-icon-button.pfp-watch[aria-disabled=\"true\"] {\n  color: var(--pfp-muted-text-color);\n  opacity: 0.45;\n  cursor: help;\n}\n\n.pfp-page .pfp-icon-button.pfp-watch[aria-busy=\"true\"] {\n  opacity: 0.5;\n  cursor: progress;\n}\n\n/* Muted like Danbooru's own popup menu buttons; link coloured while\n   hovered or open. */\n.pfp-page .pfp-icon-button.pfp-row-menu-button {\n  color: var(--pfp-muted-text-color);\n}\n\n.pfp-page .pfp-icon-button.pfp-row-menu-button:hover,\n.pfp-page .pfp-icon-button.pfp-row-menu-button[aria-expanded=\"true\"] {\n  color: var(--link-color);\n}\n\n/* A ⋯ with no moves to offer (another order, or a filter) is only for\n   the phone layout's Edit / Remove (Resolved 43). */\n.pfp-page .pfp-icon-button.pfp-phone-only {\n  display: none;\n}\n\n/* The phone list's memo button; desktops show the memo column. */\n.pfp-page .pfp-memo-toggle {\n  display: none;\n  align-items: center;\n  gap: 4px;\n  margin: 0 0 0 6px;\n  padding: 0 0.5em;\n  border: 1px solid var(--default-border-color);\n  border-radius: 999px;\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-color);\n  font: inherit;\n  font-size: 0.8em;\n  line-height: 1.6;\n  vertical-align: middle;\n  cursor: pointer;\n}\n\n.pfp-page .pfp-memo-toggle[aria-expanded=\"true\"] {\n  background: var(--table-row-hover-background);\n}\n\n.pfp-page .pfp-memo-toggle .pfp-icon {\n  display: block;\n  width: 1.1em;\n  height: 1.1em;\n}\n\n.pfp-page .pfp-icon-button:focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: -2px;\n}\n\n.pfp-table-sorting .pfp-row {\n  will-change: transform;\n}\n\n/* The lifted row. Beats Danbooru's row stripe and hover rules by\n   specificity. */\n.pfp-table.striped .pfp-row.pfp-row-dragging {\n  position: relative;\n  z-index: 1;\n  background: var(--table-row-hover-background);\n  box-shadow: var(--shadow-lg);\n  user-select: none;\n}\n\n/* Lifted by a finger's rest on ≡ (drag.ts): ringed until it is let go.\n   A mouse lifts a row at once and needs no sign. */\n.pfp-table.striped .pfp-row.pfp-row-lifted {\n  box-shadow: inset 0 0 0 2px var(--button-primary-background-color),\n    var(--shadow-lg);\n}\n\n/* Touch screens keep :hover on the last thing tapped, so Danbooru's\n   hover tint stayed on a row just unticked, as if it were still\n   ticked. Each row keeps its stripe instead: Danbooru's hover rule\n   out-ranks its even-row one (tables.scss at bbd9f40; pre-release\n   check P7). */\n@media (hover: none) {\n  .pfp-table.striped\n    .pfp-row:nth-child(odd):not(.pfp-row-selected, .pfp-row-dragging):hover {\n    background-color: transparent;\n  }\n\n  .pfp-table.striped\n    .pfp-row:nth-child(even):not(.pfp-row-selected, .pfp-row-dragging):hover {\n    background-color: var(--table-even-row-background);\n  }\n}\n\n/* Row menu: the box of Danbooru's popup menus (their common-tooltip\n   theme). It lives on <body>, outside .pfp-page, below our overlays. */\n.pfp-menu {\n  position: absolute;\n  z-index: calc(var(--pfp-z-overlay) - 1);\n  box-sizing: border-box;\n  min-width: 12em;\n  padding: 4px 0;\n  border: 1px solid var(--post-tooltip-border-color);\n  border-radius: var(--pfp-radius);\n  background: var(--post-tooltip-background-color);\n  background-clip: padding-box;\n  color: var(--text-color);\n  box-shadow: var(--shadow-lg);\n}\n\n/* Items read as links, like Danbooru's menu entries; the resets keep\n   Danbooru's global button style off them. */\n.pfp-menu .pfp-menu-item {\n  display: block;\n  box-sizing: border-box;\n  width: 100%;\n  margin: 0;\n  padding: 4px 12px;\n  border: 0;\n  border-radius: 0;\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-color);\n  font: inherit;\n  line-height: 1.5;\n  text-align: left;\n  white-space: nowrap;\n  cursor: pointer;\n}\n\n.pfp-menu .pfp-menu-item:hover {\n  background: transparent;\n  color: var(--link-hover-color);\n}\n\n.pfp-menu .pfp-menu-item:disabled {\n  color: var(--pfp-muted-text-color);\n  cursor: default;\n}\n\n.pfp-menu .pfp-menu-item:focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: -2px;\n}\n\n.pfp-menu-separator {\n  height: 1px;\n  margin: 4px 0;\n  background: var(--default-border-color);\n}\n\n/* Narrow desktop windows and zoomed pages: drop the date and let Memo\n   size to its content, so Title is not squeezed to a few letters. */\n@media (max-width: 900px) {\n  .pfp-table .pfp-col-added {\n    display: none;\n  }\n\n  .pfp-table .pfp-col-type,\n  .pfp-table .pfp-col-memo {\n    width: auto;\n  }\n\n  .pfp-table .pfp-col-memo {\n    max-width: 14em;\n  }\n}\n\n/* Danbooru's mobile breakpoint. */\n@media (max-width: 660px) {\n  .pfp-page .pfp-empty-actions button {\n    flex: 1 1 auto;\n    min-height: 44px;\n    margin: 0;\n  }\n\n  /* The sync row's buttons, as big as the dialog's own. */\n  .pfp-settings .pfp-sync-buttons button {\n    flex: 1 1 auto;\n    min-height: 44px;\n  }\n\n  /* Dialogs use nearly the whole phone screen; the overlay follows\n     what is visible (keyboard, zoom), so 100% is what is left. */\n  .pfp-overlay {\n    padding: 8px;\n  }\n\n  .pfp-dialog {\n    --pfp-dialog-pad: 12px;\n    max-height: 100%;\n  }\n\n  .pfp-popover {\n    max-height: 100%;\n  }\n\n  .pfp-dialog .pfp-dialog-buttons button {\n    flex: 1 1 auto;\n    box-sizing: border-box;\n    min-height: 44px;\n  }\n\n  .pfp-dialog.pfp-confirm .pfp-dialog-buttons button {\n    flex: 0 0 auto;\n    min-width: 96px;\n    min-height: 44px;\n  }\n\n  .pfp-popover-keys {\n    display: none;\n  }\n\n  .pfp-popover .pfp-option {\n    box-sizing: border-box;\n    display: flex;\n    flex-direction: column;\n    justify-content: center;\n    min-height: 44px;\n  }\n\n  .pfp-popover .pfp-popover-manage,\n  .pfp-popover .pfp-popover-close {\n    display: inline-flex;\n    align-items: center;\n    min-height: 44px;\n  }\n\n  .pfp-toast {\n    left: 16px;\n    right: 16px;\n    max-width: none;\n  }\n\n  .pfp-table .pfp-col-added {\n    display: none;\n  }\n\n  /* The filter and New, then the order, then the filters: a line each\n     (user request, 2026-12-04). Chips 36px tall, each reaching 44px\n     for a finger (R50). */\n  .pfp-view-controls {\n    flex-direction: column;\n    align-items: stretch;\n    gap: 10px;\n    margin: 0 0 12px;\n  }\n\n  .pfp-page .pfp-view-controls > .pfp-search {\n    flex: none;\n  }\n\n  :is(.pfp-page, .pfp-popover) .pfp-search .pfp-icon {\n    left: 12px;\n    width: 18px;\n    height: 18px;\n  }\n\n  .pfp-page .pfp-filter,\n  .pfp-popover input.pfp-popover-filter {\n    padding-left: 38px;\n  }\n\n  .pfp-popover input.pfp-popover-filter {\n    min-height: 44px;\n  }\n\n  :is(.pfp-page, .pfp-popover) .pfp-view-chip {\n    min-height: 36px;\n    padding: 0 14px;\n    border-radius: 18px;\n  }\n\n  :is(.pfp-page, .pfp-popover) .pfp-sort-chip .pfp-view-chip {\n    padding: 0 10px 0 12px;\n  }\n\n  :is(.pfp-page, .pfp-popover) .pfp-sort-dir {\n    width: 36px;\n    height: 36px;\n  }\n\n  .pfp-page .pfp-chip-toggle input,\n  :is(.pfp-page, .pfp-popover) .pfp-sort-chip select {\n    top: -4px;\n    height: calc(100% + 8px);\n  }\n\n  :is(.pfp-page, .pfp-popover) .pfp-sort-dir::before {\n    content: '';\n    position: absolute;\n    inset: -5px;\n  }\n\n  /* Each row becomes a card (Resolved 43): the title and its link,\n     under them the type chip with a Memo button, and the memo itself\n     only once that is pressed; ⋯ (with Edit / Remove) on the right.\n     Grid on the row keeps Danbooru's row border and stripes, which sit\n     on the <tr>. */\n  .pfp-table,\n  .pfp-table tbody {\n    display: block;\n  }\n\n  .pfp-table thead {\n    display: none;\n  }\n\n  /* Laid out like a phone app's reorder list (Resolved 50): the round\n     mark on the left, ⋯ and then the drag bars on the right, beside the\n     title and its line. An unfolded memo goes under them all, as wide\n     as the card from the title's edge, and they do not move as it opens\n     (user request, 2026-12-04: it read as cut off between them). */\n  .pfp-table .pfp-row {\n    display: grid;\n    grid-template-columns: auto auto minmax(0, 1fr) auto auto auto;\n    grid-template-areas:\n      \"select title title title actions handle\"\n      \"select pin type watch actions handle\"\n      \". memo memo memo memo memo\";\n    align-items: start;\n  }\n\n  /* The pin opens the line under the title, ahead of the type chip, so\n     the pins of the pinned rows stand in a column (Resolved 52). The\n     44px tap box overhangs the line rather than making it taller, and\n     stays beside the chip when Memo goes under it. */\n  .pfp-table .pfp-col-pin {\n    grid-area: pin;\n    align-self: start;\n    justify-self: start;\n    padding-top: 0;\n    padding-bottom: 0;\n  }\n\n  /* Pulled left so the pin sits under the title's first letter. */\n  .pfp-table .pfp-col-pin .pfp-pin {\n    margin: -10px 0 -10px -7px;\n  }\n\n  /* The bell ends that line, just before ⋯, so the bells stand in a\n     column too; its tap box overhangs the line as the pin's does. */\n  .pfp-table .pfp-col-watch {\n    grid-area: watch;\n    align-self: start;\n    justify-self: start;\n    padding-top: 0;\n    padding-bottom: 0;\n  }\n\n  .pfp-table .pfp-col-watch .pfp-watch {\n    margin: -10px 0;\n  }\n\n  /* The box stays the tap target, invisible over the mark. */\n  .pfp-page .pfp-select-box {\n    position: relative;\n    justify-content: center;\n    width: 44px;\n    height: 44px;\n    flex: none;\n  }\n\n  .pfp-page .pfp-select-box > input {\n    position: absolute;\n    inset: 0;\n    width: 100%;\n    height: 100%;\n    opacity: 0;\n  }\n\n  /* As big as the ⋯ and bar icons beside it; the tick or dash inside\n     is an icon centred in it (Resolved 50), over the water below. */\n  .pfp-page .pfp-select-mark {\n    position: relative;\n    isolation: isolate;\n    display: flex;\n    align-items: center;\n    justify-content: center;\n    width: 18px;\n    height: 18px;\n    overflow: hidden;\n    border-radius: 50%;\n    box-shadow: inset 0 0 0 2px var(--muted-text-color);\n    color: var(--button-text-color);\n    pointer-events: none;\n  }\n\n  .pfp-page input:checked + .pfp-select-mark,\n  .pfp-page input:indeterminate + .pfp-select-mark {\n    box-shadow: inset 0 0 0 2px var(--button-primary-background-color);\n  }\n\n  /* The water, as liquid-fill gauges draw it: a row of waves on a\n     body, masked out of a block of the colour, that rises from under\n     the mark to above it; behind it a paler one (the motion is above,\n     under prefers-reduced-motion). The ring is a shadow, not a border,\n     so the water meets only the mark's own edge and no hairline shows\n     between them. A data: image, which Danbooru's CSP allows (its own\n     CSS has some). A browser without CSS masks gets a plain rising\n     block. */\n  .pfp-page .pfp-select-mark::before,\n  .pfp-page .pfp-select-mark::after {\n    content: '';\n    position: absolute;\n    top: 0;\n    right: 0;\n    left: 0;\n    height: 24px;\n    background: var(--button-primary-background-color);\n    mask-image: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 5' preserveAspectRatio='none'%3E%3Cpath d='M0 2.5Q3-.5 6 2.5T12 2.5V5H0z'/%3E%3C/svg%3E\"), linear-gradient(black, black);\n    mask-repeat: repeat-x, no-repeat;\n    mask-size: 12px 5px, 100% 100%;\n    mask-position: 0 0, 0 4.5px;\n    transform: translateY(17px);\n  }\n\n  .pfp-page .pfp-select-mark::before {\n    opacity: 0.45;\n    mask-position: 6px 0, 0 4.5px;\n  }\n\n  .pfp-page input:checked + .pfp-select-mark::after,\n  .pfp-page input:indeterminate + .pfp-select-mark::after {\n    mask-position: -24px 0, 0 4.5px;\n    transform: translateY(-4.5px);\n  }\n\n  .pfp-page input:checked + .pfp-select-mark::before,\n  .pfp-page input:indeterminate + .pfp-select-mark::before {\n    mask-position: 24px 0, 0 4.5px;\n    transform: translateY(-4.5px);\n  }\n\n  .pfp-page .pfp-select-mark .pfp-icon {\n    position: absolute;\n    z-index: 1;\n    width: 12px;\n    height: 12px;\n    opacity: 0;\n    stroke-width: 3.5;\n    transform: scale(0.3);\n  }\n\n  .pfp-page input:checked + .pfp-select-mark .pfp-icon-check,\n  .pfp-page input:indeterminate + .pfp-select-mark .pfp-icon-dash {\n    opacity: 1;\n    transform: none;\n  }\n\n  .pfp-page input:focus-visible + .pfp-select-mark {\n    outline: 2px solid var(--focus-ring-color);\n    outline-offset: 2px;\n  }\n\n  .pfp-page input:disabled + .pfp-select-mark {\n    opacity: 0.5;\n  }\n\n  /* \"○ Select all ............ 6 items\" across the line. Once rows are\n     ticked, \"○ 2 / 6 [Remove selected] [Clear]\" on that same line, so\n     the list under it does not shift as the first row is ticked. */\n  .pfp-page .pfp-summary {\n    flex-wrap: nowrap;\n    font-size: 1em;\n  }\n\n  .pfp-page .pfp-select-all-line {\n    flex: 1 1 auto;\n    min-width: 0;\n    gap: 0.25em;\n    padding-left: 0;\n  }\n\n  .pfp-page .pfp-has-selection .pfp-select-all-text {\n    display: none;\n  }\n\n  .pfp-page .pfp-bulk-actions {\n    flex: none;\n  }\n\n  /* Small enough to share the line at 320px. */\n  .pfp-page .pfp-bulk-actions button {\n    font-size: 0.85em;\n  }\n\n  .pfp-page .pfp-select-all-text {\n    display: inline;\n    color: var(--text-color);\n  }\n\n  .pfp-page .pfp-summary-text {\n    margin-left: auto;\n    white-space: nowrap;\n  }\n\n  .pfp-page .pfp-count-wide {\n    display: none;\n  }\n\n  .pfp-page .pfp-count-narrow {\n    display: inline;\n  }\n\n  .pfp-page .pfp-memo-toggle {\n    position: relative;\n    display: inline-flex;\n    margin: 0;\n    padding: 0.15em 0.7em;\n  }\n\n  /* A 44px tap area, overhanging the line rather than making it taller\n     (final review R50: the button was 20px). */\n  .pfp-page .pfp-memo-toggle::before {\n    content: \"\";\n    position: absolute;\n    inset: -10px -4px;\n  }\n\n  /* A long address in two lines; Edit shows it whole (final review\n     R51: four to seven lines a card). */\n  .pfp-table .pfp-row-url {\n    display: -webkit-box;\n    -webkit-box-orient: vertical;\n    -webkit-line-clamp: 2;\n    overflow: hidden;\n  }\n\n  /* R50: Remove selected and Clear, 44px tall and apart; the filter\n     44px tall too, as the panel's is. */\n  .pfp-page .pfp-bulk-actions button {\n    min-height: 44px;\n  }\n\n  .pfp-page .pfp-view-controls input.pfp-filter {\n    min-height: 44px;\n  }\n\n  .pfp-table .pfp-row:not(.pfp-memo-open) .pfp-col-memo {\n    display: none;\n  }\n\n  /* Unfolded: the whole memo, newlines kept, in a box of the memo\n     band's colours (user request, 2026-12-04). */\n  .pfp-table .pfp-memo-open .pfp-memo-text {\n    display: block;\n    -webkit-line-clamp: none;\n    overflow: visible;\n    padding: 6px 8px;\n    border: 1px solid var(--notice-info-border-color);\n    border-radius: var(--pfp-radius);\n    background: var(--notice-info-background);\n    font-size: 0.9em;\n    line-height: 1.5;\n  }\n\n  /* The desktop column sizes (1%, 30%, 12em) mean nothing in a card. */\n  .pfp-table .pfp-row > td {\n    width: auto;\n    min-width: 0;\n    max-width: none;\n  }\n\n  .pfp-table .pfp-col-select {\n    grid-area: select;\n    align-self: center;\n    padding-left: 0;\n  }\n\n  .pfp-table .pfp-col-handle {\n    grid-area: handle;\n    align-self: center;\n  }\n\n  .pfp-table .pfp-col-title {\n    grid-area: title;\n  }\n\n  /* The type chip takes what the pin and the bell leave; Memo goes under\n     it, not indented, when the line is too short (a narrow phone, a long\n     type), and the pin and the bell stay beside the chip. */\n  .pfp-table .pfp-col-type {\n    grid-area: type;\n    padding-top: 0;\n    white-space: normal;\n  }\n\n  .pfp-table .pfp-col-type .pfp-chip {\n    margin-right: 6px;\n  }\n\n  /* Clear of the Memo button's tap area above it; ends where the bars'\n     tap area does. */\n  .pfp-table .pfp-col-memo {\n    grid-area: memo;\n    padding-top: 10px;\n    padding-right: 4px;\n  }\n\n  .pfp-table .pfp-col-actions {\n    grid-area: actions;\n    align-self: center;\n  }\n\n  /* ✎ ✕ move into ⋯, which is always there. */\n  .pfp-page .pfp-icon-button.pfp-edit,\n  .pfp-page .pfp-icon-button.pfp-remove {\n    display: none;\n  }\n\n  .pfp-page .pfp-icon-button.pfp-phone-only {\n    display: inline-flex;\n  }\n\n  .pfp-page .pfp-handle {\n    min-width: 44px;\n    min-height: 44px;\n  }\n\n  .pfp-page .pfp-icon-button {\n    min-width: 44px;\n    min-height: 44px;\n  }\n\n  .pfp-menu .pfp-menu-item {\n    min-height: 44px;\n  }\n\n  .pfp-nav-item .pfp-nav-button {\n    min-width: 44px;\n    min-height: 44px;\n  }\n\n  /* Touch-sized buttons; the shut band centres its one line in\n     them, the open one keeps its lines from the top. */\n  .pfp-memo-band {\n    align-items: center;\n  }\n\n  .pfp-memo-band button {\n    align-items: center;\n    min-height: 44px;\n  }\n\n  .pfp-memo-band.pfp-memo-band-open,\n  .pfp-memo-band.pfp-memo-band-open button {\n    align-items: flex-start;\n  }\n\n  /* Phone menu: [save] Favorite Pages ... [panel]. The row takes the\n     rest of its line and the panel button, which slides the drawer in\n     from that side, goes to the right end (Resolved 39). */\n  .pfp-nav-item {\n    flex: 1 1 auto;\n  }\n\n  .pfp-nav-item .pfp-nav-panel {\n    order: 1;\n    margin-left: auto;\n  }\n}\n\n/* === Tag memo flags (A2) ===================================================\n   Index flags standing on a baseline before the related tags: a cap in the\n   tag's category colour over a film of the same colour, the tag's first\n   four characters written top to bottom. Larger for touch. */\n/* Important: closing Danbooru's edit dialog runs jQuery's show() on what\n   stands before the tag box (posts.js close_edit_dialog, 03c4210), which\n   writes display: block on a hidden row: shown empty, and without the\n   grid the height no longer opens and closes (final review R22). */\n.pfp-tag-flags {\n  display: grid !important;\n  grid-template-rows: 1fr;\n  margin: 0.5rem 0;\n  transition: grid-template-rows 200ms ease, margin 200ms ease;\n}\n\n/* No flags: the row closes (and is hidden once closed). */\n.pfp-tag-flags.pfp-empty {\n  grid-template-rows: 0fr;\n  margin: 0;\n}\n\n.pfp-tag-flags[hidden] {\n  display: none !important;\n}\n\n.pfp-tag-flags-inner {\n  min-height: 0;\n  overflow: hidden;\n}\n\n.pfp-flag-row {\n  display: flex;\n  align-items: flex-end;\n  gap: 8px;\n}\n\n.pfp-flag-row > .pfp-icon {\n  flex: none;\n  width: 16px;\n  height: 16px;\n  margin-bottom: 6px;\n  color: var(--pfp-muted-text-color);\n}\n\n.pfp-flag-strip {\n  position: relative;\n  flex: 1 1 auto;\n  min-width: 0;\n  display: flex;\n  align-items: flex-end;\n  gap: 4px;\n  padding-top: 10px;\n  border-bottom: 1px solid var(--default-border-color);\n  overflow-x: auto;\n  overflow-y: hidden;\n  /* A swipe scrolls the page; sideways only once the row overflows (a\n     resting finger scrubs it either way). */\n  touch-action: pan-y;\n}\n\n.pfp-flag-strip.pfp-overflowing {\n  touch-action: pan-x pan-y;\n}\n\n.pfp-tag-flags .pfp-flag {\n  flex: none;\n  display: flex;\n  flex-direction: column;\n  width: 22px;\n  height: 56px;\n  min-height: 0;\n  box-sizing: border-box;\n  margin: 0;\n  padding: 0;\n  border: 1px solid color-mix(in srgb, var(--pfp-flag-color) 55%, transparent);\n  border-bottom: 0;\n  border-radius: 3px 3px 0 0;\n  background: color-mix(in srgb, var(--pfp-flag-color) 16%, transparent);\n  box-shadow: none;\n  color: var(--text-color);\n  font: inherit;\n  overflow: hidden;\n  cursor: pointer;\n  transition: transform 120ms ease, width 200ms ease, margin 200ms ease,\n      opacity 200ms ease, border-width 200ms ease;\n  user-select: none;\n  -webkit-user-select: none;\n  -webkit-touch-callout: none;\n}\n\n.pfp-tag-flags .pfp-flag:hover,\n.pfp-tag-flags .pfp-flag:active {\n  background: color-mix(in srgb, var(--pfp-flag-color) 16%, transparent);\n  box-shadow: none;\n  color: var(--text-color);\n}\n\n.pfp-tag-flags .pfp-flag:focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: 1px;\n}\n\n@media (pointer: coarse) {\n  .pfp-tag-flags .pfp-flag {\n    width: 26px;\n    height: 64px;\n  }\n\n  /* The chips that do something (NEW opens the new items, ALIASED its\n     menu) get a 44px tall tap area (final review R50: 15px). Mostly\n     downwards, over the address: upwards it would take taps meant for\n     the title. */\n  .pfp-table a.pfp-status,\n  .pfp-table button.pfp-status {\n    position: relative;\n  }\n\n  .pfp-table a.pfp-status::before,\n  .pfp-table button.pfp-status::before {\n    content: \"\";\n    position: absolute;\n    inset: -4px -2px -25px;\n  }\n}\n\n\n\n\n\n\n.pfp-flag-cap {\n  flex: none;\n  height: 14px;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  background: var(--pfp-flag-color);\n  color: var(--body-background-color);\n  font-size: 9px;\n  font-weight: 700;\n  line-height: 1;\n}\n\n.pfp-flag-label {\n  flex: 1 1 auto;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  writing-mode: vertical-rl;\n  font-size: 11px;\n  line-height: 1;\n  white-space: nowrap;\n}\n\n.pfp-tag-flags [data-category] {\n  --pfp-flag-color: var(--muted-text-color);\n}\n\n.pfp-tag-flags [data-category=\"0\"] {\n  --pfp-flag-color: var(--general-tag-color);\n}\n\n.pfp-tag-flags [data-category=\"1\"] {\n  --pfp-flag-color: var(--artist-tag-color);\n}\n\n.pfp-tag-flags [data-category=\"3\"] {\n  --pfp-flag-color: var(--copyright-tag-color);\n}\n\n.pfp-tag-flags [data-category=\"4\"] {\n  --pfp-flag-color: var(--character-tag-color);\n}\n\n.pfp-tag-flags [data-category=\"5\"] {\n  --pfp-flag-color: var(--meta-tag-color);\n}\n\n/* States: named (a mouse over it, focus, a first tap, scrubbing) and open\n   (its memo below). Placed after :hover so they win. */\n.pfp-tag-flags .pfp-flag[data-state=\"named\"] {\n  transform: translateY(-4px);\n  border-color: var(--pfp-flag-color);\n  box-shadow: 0 0 0 2px color-mix(in srgb, var(--pfp-flag-color) 35%, transparent);\n}\n\n.pfp-tag-flags .pfp-flag[data-state=\"open\"] {\n  transform: translateY(-8px);\n  border-color: var(--pfp-flag-color);\n  background: color-mix(in srgb, var(--pfp-flag-color) 34%, transparent);\n}\n\n/* On the way in or out: no width, sunk below the baseline, its gap\n   taken back. Placed after the states so it wins. */\n.pfp-tag-flags .pfp-flag.pfp-flag-out {\n  width: 0;\n  margin-right: -4px;\n  border-width: 0;\n  opacity: 0;\n  transform: translateY(16px);\n  pointer-events: none;\n}\n\n@media (prefers-reduced-motion: reduce) {\n  .pfp-tag-flags,\n  .pfp-tag-flags .pfp-flag {\n    transition: none;\n  }\n}\n\n/* The row's cut-off ends fade (a mask, so it suits any background). */\n.pfp-flag-strip.pfp-fade-start {\n  mask-image: linear-gradient(to right, transparent, black 24px);\n}\n\n.pfp-flag-strip.pfp-fade-end {\n  mask-image: linear-gradient(to left, transparent, black 24px);\n}\n\n.pfp-flag-strip.pfp-fade-start.pfp-fade-end {\n  mask-image: linear-gradient(to right, transparent, black 24px,\n      black calc(100% - 24px), transparent);\n}\n\n.pfp-flag-name {\n  min-width: 0;\n  overflow-wrap: anywhere;\n  color: var(--pfp-flag-color);\n}\n\n.pfp-flag-name[data-category=\"unknown\"] {\n  color: var(--text-color);\n}\n\n.pfp-flag-meta,\n.pfp-flag-hint {\n  color: var(--pfp-muted-text-color);\n  font-size: 11px;\n}\n\n.pfp-flag-name-line {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: baseline;\n  gap: 2px 8px;\n  margin-top: 6px;\n  font-size: 12px;\n}\n\n.pfp-flag-name-line[hidden] {\n  display: none;\n}\n\n.pfp-flag-hint {\n  margin-left: auto;\n}\n\n/* The memo panel: under the row, not a dialog. */\n.pfp-flag-panel {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  margin-top: 6px;\n  padding: 6px 6px 10px 12px;\n  border: 1px solid var(--default-border-color);\n  border-radius: 6px;\n  background: var(--card-background-color);\n}\n\n.pfp-flag-panel-head {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  font-size: 13px;\n}\n\n.pfp-flag-panel-head .pfp-flag-name {\n  flex: 1 1 auto;\n}\n\n.pfp-flag-memo {\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n}\n\n.pfp-flag-memo-text {\n  margin: 0;\n  color: var(--text-color);\n  font-size: 13px;\n  line-height: 1.5;\n  white-space: pre-line;\n  overflow-wrap: anywhere;\n}\n\n.pfp-flag-actions {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 4px 16px;\n  font-size: 12px;\n}\n\n.pfp-flag-panel button.pfp-flag-action,\n.pfp-flag-panel a.pfp-flag-action,\n.pfp-flag-panel button.pfp-flag-close {\n  margin: 0;\n  padding: 6px 0;\n  border: 0;\n  border-radius: 0;\n  background: transparent;\n  box-shadow: none;\n  color: var(--link-color);\n  font: inherit;\n  text-decoration: none;\n  cursor: pointer;\n}\n\n.pfp-flag-panel button.pfp-flag-action:hover,\n.pfp-flag-panel a.pfp-flag-action:hover {\n  background: transparent;\n  color: var(--link-hover-color);\n}\n\n.pfp-flag-panel button.pfp-flag-remove {\n  margin-left: auto;\n  color: var(--error-color);\n}\n\n.pfp-flag-panel button.pfp-flag-remove:hover {\n  color: var(--error-hover-color);\n}\n\n.pfp-flag-panel button.pfp-flag-close {\n  flex: none;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 44px;\n  height: 36px;\n  padding: 0;\n  color: var(--pfp-muted-text-color);\n}\n\n.pfp-flag-panel .pfp-flag-close .pfp-icon {\n  width: 16px;\n  height: 16px;\n}\n\n.pfp-flag-panel button:focus-visible,\n.pfp-flag-panel a:focus-visible {\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: 1px;\n}\n\n/* A preview's \"Show more\", at the end of its list (final review R40). */\n.pfp-import-more {\n  padding: 4px 0;\n}\n\n.pfp-import-changes .pfp-import-more {\n  list-style: none;\n}\n";
	function isHtmlDocument() {
		return document.contentType.includes("html");
	}
	function injectStyles(id, css) {
		if (document.getElementById(id)) return;
		const parent = document.head || document.documentElement;
		if (!parent) {
			const observer = new MutationObserver(() => {
				if (!document.documentElement) return;
				observer.disconnect();
				injectStyles(id, css);
			});
			observer.observe(document, { childList: true });
			return;
		}
		const style = document.createElement("style");
		style.id = id;
		style.textContent = css;
		parent.appendChild(style);
	}
	function ensureStyles() {
		injectStyles(STYLE_ID, styles_default);
	}
	function makeElement(tag, props = {}, children = []) {
		const node = document.createElement(tag);
		for (const [key, value] of Object.entries(props)) {
			if (value === false || value === null || value === void 0) continue;
			if (key === "className") node.className = value;
			else if (key === "text") node.textContent = value;
			else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
			else node.setAttribute(key, value === true ? "" : String(value));
		}
		node.append(...children.filter((child) => child !== null && child !== void 0));
		return node;
	}
	function isMobileLayout() {
		return Boolean(window.matchMedia) && window.matchMedia("(max-width: 660px)").matches;
	}
	function fitToVisualViewport(overlay) {
		const viewport = window.visualViewport;
		if (!viewport) return () => {};
		const fit = () => {
			Object.assign(overlay.style, {
				inset: "auto",
				left: `${viewport.offsetLeft}px`,
				top: `${viewport.offsetTop}px`,
				width: `${viewport.width}px`,
				height: `${viewport.height}px`
			});
		};
		fit();
		viewport.addEventListener("resize", fit);
		viewport.addEventListener("scroll", fit);
		return () => {
			viewport.removeEventListener("resize", fit);
			viewport.removeEventListener("scroll", fit);
		};
	}
	function prefersReducedMotion() {
		return Boolean(window.matchMedia) && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	}
	function keepTouches(element) {
		for (const type of ["touchstart", "touchend"]) element.addEventListener(type, (event) => event.stopPropagation(), { passive: true });
	}
	function isOverlayOpen() {
		return document.querySelector(".pfp-overlay:not(.pfp-closing)") !== null;
	}
	function isShown$1(overlay) {
		return overlay.isConnected && !overlay.classList.contains("pfp-closing");
	}
	var HELD = "data-pfp-held";
	function holdPageBehind() {
		const modals = document.querySelectorAll(".pfp-overlay.pfp-modal:not(.pfp-closing)");
		const top = modals[modals.length - 1];
		for (const node of document.querySelectorAll(`[${HELD}]`)) {
			node.removeAttribute(HELD);
			if (!node.classList.contains("pfp-closing")) node.removeAttribute("inert");
		}
		if (!top) return;
		for (const node of document.body.children) {
			if (node === top || node.id === "pfp-toast" || node.hasAttribute("inert")) continue;
			node.setAttribute("inert", "");
			node.setAttribute(HELD, "");
		}
	}
	function showOverlay(overlay, modal = true) {
		const leaving = document.querySelectorAll(".pfp-overlay.pfp-closing");
		if (leaving.length) overlay.classList.add("pfp-instant");
		for (const old of leaving) old.remove();
		overlay.classList.toggle("pfp-modal", modal);
		document.body.appendChild(overlay);
		holdPageBehind();
	}
	function hideOverlay(overlay) {
		overlay.classList.remove("pfp-instant");
		overlay.classList.add("pfp-closing");
		const focused = document.activeElement;
		if (focused instanceof HTMLElement && overlay.contains(focused)) focused.blur();
		overlay.inert = true;
		holdPageBehind();
		const fading = typeof overlay.getAnimations === "function" ? overlay.getAnimations() : [];
		if (!fading.length) {
			overlay.remove();
			return;
		}
		const remove = () => overlay.remove();
		Promise.all(fading.map((animation) => animation.finished)).then(remove, remove);
		setTimeout(remove, OVERLAY_CLOSE_LIMIT_MS);
	}
	function tabbables(container) {
		const controls = container.querySelectorAll("input:not([type=\"hidden\"]), textarea, select, button, a[href], summary, [tabindex]");
		return [...controls].filter((node) => {
			const disabled = node.disabled === true;
			if (node.tabIndex < 0 || disabled || node.closest("[hidden]")) return false;
			if (node instanceof HTMLInputElement && node.type === "radio") {
				const group = [...controls].filter((other) => other instanceof HTMLInputElement && other.type === "radio" && other.name === node.name && other.form === node.form);
				const stop = group.find((radio) => radio.checked) ?? group[0];
				if (node.name && stop !== node) return false;
			}
			const folded = node.closest("details:not([open])");
			return !folded || node.tagName === "SUMMARY" && node.parentElement === folded;
		});
	}
	function trapFocus(event, container) {
		const focusable = tabbables(container);
		if (!focusable.length) return;
		const first = focusable[0];
		const last = focusable[focusable.length - 1];
		if (!focusable.includes(document.activeElement)) {
			event.preventDefault();
			(event.shiftKey ? last : first).focus();
			return;
		}
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}
	function holdKeys(overlay, onEscape) {
		const onKey = (event) => {
			const open = document.querySelectorAll(".pfp-overlay:not(.pfp-closing)");
			if (open[open.length - 1] !== overlay) return;
			const target = event.target;
			if (target instanceof Node && overlay.contains(target)) return;
			event.stopPropagation();
			if (event.isComposing) return;
			if (event.key === "Enter" || event.key === " ") event.preventDefault();
			if (event.key === "Escape") {
				event.preventDefault();
				onEscape();
			} else if (event.key === "Tab") {
				event.preventDefault();
				const focusable = tabbables(overlay);
				focusable[event.shiftKey ? focusable.length - 1 : 0]?.focus();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}
	function holdEarlyPresses(overlay) {
		const openedAt = Date.now();
		const tooSoon = (event) => event.detail > 0 && Date.now() - openedAt < 500;
		const onButton = (event) => event.target instanceof Element && event.target.closest("button") !== null;
		overlay.addEventListener("click", (event) => {
			if (!tooSoon(event) || !onButton(event)) return;
			event.preventDefault();
			event.stopPropagation();
		}, true);
		overlay.addEventListener("keydown", (event) => {
			if (event.key === "Enter" && event.repeat && onButton(event)) event.preventDefault();
		}, true);
		return tooSoon;
	}
	function describeError(err) {
		const thrown = err;
		const message = String(thrown && thrown.message || "");
		const rejected = /^url rejected: (\w+)$/.exec(message);
		if (rejected) return REJECT_MESSAGES[rejected[1]] || message;
		if (message === "url already saved") return "Another saved page already uses this URL.";
		if (message === "page not found") return "This page was already removed.";
		if (message === "list full") return `Favorite Pages is full (${ENTRY_LIMIT.toLocaleString("en")} pages). Remove some to save more.`;
		if (thrown && thrown.name === "QuotaExceededError") return "Browser storage is full.";
		return "Could not access browser storage.";
	}
	var toastTimer = 0;
	var restMs = TOAST_MS;
	function restartTimer() {
		clearTimeout(toastTimer);
		toastTimer = setTimeout(hideToast, restMs);
	}
	function toastDuration(message, least) {
		const reading = 1e3 + Array.from(message).length * 65;
		return Math.min(TOAST_MAX_MS, Math.max(least, reading));
	}
	function showToast(message, { error = false, long = false, action } = {}) {
		ensureStyles();
		let toast = document.getElementById(TOAST_ID);
		if (!toast) {
			toast = makeElement("div", {
				id: TOAST_ID,
				className: "pfp-toast",
				role: "status",
				"aria-live": "polite",
				onclick: hideToast,
				onpointerenter: () => clearTimeout(toastTimer),
				onpointerleave: restartTimer,
				onfocusin: () => clearTimeout(toastTimer),
				onfocusout: restartTimer
			});
			document.body.appendChild(toast);
		}
		const button = action && makeElement("button", {
			type: "button",
			className: "pfp-toast-action",
			text: action.label,
			onclick: (event) => {
				event.stopPropagation();
				hideToast();
				action.run();
			}
		});
		toast.replaceChildren(makeElement("span", {
			className: "pfp-toast-text",
			text: message
		}), ...button ? [button] : []);
		toast.classList.toggle("pfp-toast-error", error);
		toast.classList.toggle("pfp-toast-with-action", Boolean(button));
		restMs = button ? TOAST_ERROR_MS : TOAST_MS;
		clearTimeout(toastTimer);
		toastTimer = setTimeout(hideToast, toastDuration(message, button ? TOAST_ACTION_MS : error || long ? TOAST_ERROR_MS : TOAST_MS));
	}
	function hideToast() {
		clearTimeout(toastTimer);
		const toast = document.getElementById(TOAST_ID);
		if (toast) toast.remove();
	}
	var titleBeforeList = null;
	function retitleListPage() {
		const title = "Favorite Pages | Danbooru";
		const apply = () => {
			if (document.title === title) return document.readyState !== "loading";
			if (document.querySelector("title")) {
				if (titleBeforeList === null) titleBeforeList = document.title;
				document.title = title;
			}
			return false;
		};
		if (apply()) return;
		const observer = new MutationObserver(() => {
			if (apply()) observer.disconnect();
		});
		observer.observe(document, {
			childList: true,
			subtree: true
		});
		document.addEventListener("DOMContentLoaded", () => {
			apply();
			observer.disconnect();
		}, { once: true });
	}
	function runDocumentStart() {
		if (location.pathname === "/favorite_pages") {
			injectStyles(LIST_CLOAK_ID, LIST_CLOAK_CSS);
			retitleListPage();
		}
		openLatestForumPage();
		openLatestReport();
	}
	function openLatestForumPage() {
		const match = FORUM_TOPIC_PATTERN.exec(location.pathname);
		if (!match || !isLatest(location.href)) return;
		injectStyles(LATEST_CLOAK_ID, LATEST_CLOAK_CSS);
		const here = new URL(location.href);
		const limit = here.searchParams.get("limit");
		const perPage = limit ? Math.min(Math.max(parseInt(limit, 10) || 0, 1), 200) : 20;
		const uncloak = () => document.getElementById(LATEST_CLOAK_ID)?.remove();
		const stay = () => {
			here.searchParams.delete("page");
			history.replaceState(history.state, "", here.href);
			uncloak();
			document.addEventListener("DOMContentLoaded", uncloak, { once: true });
		};
		fetch(`/forum_topics/${match[1]}.json?only=response_count`, {
			credentials: "same-origin",
			headers: { Accept: "application/json" }
		}).then((response) => {
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			return response.json();
		}).then(({ response_count: count }) => {
			if (!Number.isFinite(count)) throw new Error("no response_count");
			const page = Math.max(Math.ceil(count / perPage), 1);
			if (page === 1) {
				stay();
				return;
			}
			here.searchParams.set("page", String(page));
			location.replace(here.href);
		}).catch((err) => {
			console.warn(LOG_PREFIX, "latest forum page unavailable", err);
			stay();
			const report = () => showToast("Could not find the latest page; showing page 1.", { error: true });
			if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", report, { once: true });
			else report();
		});
	}
	function openLatestReport() {
		if (!isReportUrl(location.href) || !isLatest(location.href)) return;
		location.replace(openableUrl(location.href));
	}
	function isActive(record) {
		return record.deletedAt === null;
	}
	function isTagMemoOn(page) {
		return page.tagMemo !== false;
	}
	function withTagMemo(record, on) {
		if (on === void 0) return record;
		const { tagMemo: _old, ...rest } = record;
		return on ? rest : {
			...rest,
			tagMemo: false
		};
	}
	function isWatched(page) {
		return page.watch === true;
	}
	function withWatch(record, on = isWatched(record)) {
		const { watch: _old, ...rest } = record;
		return on && isActive(record) && canHoldWatch(record.url) ? {
			...rest,
			watch: true
		} : rest;
	}
	function isPinned(page) {
		return page.pinned === true;
	}
	function sameContent(a, b) {
		return a.url === b.url && a.title === b.title && a.memo === b.memo && a.sortOrder === b.sortOrder && isPinned(a) === isPinned(b) && a.deletedAt === b.deletedAt && a.createdAt === b.createdAt && isTagMemoOn(a) === isTagMemoOn(b) && isWatched(a) === isWatched(b);
	}
	function memoByUrl(fn) {
		const cache = new Map();
		return (url) => {
			let value = cache.get(url);
			if (value === void 0) {
				value = fn(url);
				cache.set(url, value);
			}
			return value;
		};
	}
	var typeOfUrl = memoByUrl(classify);
	var collator = new Intl.Collator(void 0, {
		numeric: true,
		sensitivity: "base"
	});
	function sortPages(pages, mode, dir) {
		const sign = dir === "desc" ? -1 : 1;
		const comparators = {
			custom: (a, b) => a.sortOrder - b.sortOrder || b.createdAt - a.createdAt,
			created: (a, b) => sign * (a.createdAt - b.createdAt),
			title: (a, b) => sign * collator.compare(a.title, b.title),
			type: (a, b) => sign * collator.compare(typeOfUrl(a.url), typeOfUrl(b.url)) || collator.compare(a.title, b.title)
		};
		const compare = comparators[mode] || comparators.custom;
		return [...pages].sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)) || compare(a, b));
	}
	var sitePathOfUrl = memoByUrl(toSitePath);
	function filterPages(pages, query) {
		const needle = query.trim().toLowerCase();
		if (!needle) return pages;
		return pages.filter((page) => [
			page.title,
			page.memo,
			sitePathOfUrl(page.url)
		].some((text) => text.toLowerCase().includes(needle)));
	}
	function splitWatched(pages) {
		const watched = sortPages(pages, "custom", "asc").filter(isWatched);
		return {
			checked: watched.slice(0, 30),
			over: watched.slice(30)
		};
	}
	function isPlainObject(value) {
		return value !== null && typeof value === "object" && !Array.isArray(value);
	}
	var FLAGS = [
		"missing",
		"deleted",
		"banned",
		"locked",
		"deprecated",
		"empty"
	];
	var FINDINGS = [
		...FLAGS,
		"bur",
		"pendingBurs",
		"aliasedTo"
	];
	var STATUSES$1 = new Set(BUR_STATUSES);
	function readTargetState(raw) {
		if (!isPlainObject(raw) || !Number.isFinite(raw.checkedAt)) return;
		const state = { checkedAt: raw.checkedAt };
		for (const flag of FLAGS) if (raw[flag] === true) state[flag] = true;
		if (STATUSES$1.has(raw.bur)) state.bur = raw.bur;
		const pending = raw.pendingBurs;
		if (Number.isSafeInteger(pending) && pending > 0) state.pendingBurs = pending;
		if (typeof raw.aliasedTo === "string" && raw.aliasedTo) state.aliasedTo = raw.aliasedTo;
		return state;
	}
	function readWikiAlias(raw) {
		if (!isPlainObject(raw) || typeof raw.to !== "string" || !raw.to) return;
		return raw.kept === true ? {
			to: raw.to,
			kept: true
		} : { to: raw.to };
	}
	function readWatchState(raw) {
		if (!isPlainObject(raw)) return void 0;
		const watch = {};
		if (isSeenId(raw.seenId)) watch.seenId = raw.seenId;
		if (isSeenId(raw.topId)) watch.topId = raw.topId;
		if (Number.isFinite(raw.checkedAt)) watch.checkedAt = raw.checkedAt;
		return Object.keys(watch).length ? watch : void 0;
	}
	function hasNewItems(watch) {
		return watch?.seenId !== void 0 && watch.topId !== void 0 && watch.topId > watch.seenId;
	}
	function showsNew(page, state) {
		return isWatched(page) && hasNewItems(state?.watch) || state?.unread === true;
	}
	function isCheckDue(last, now) {
		return last === void 0 || last > now || now - last >= 6e5;
	}
	function isWatchDue(watch, now) {
		return isCheckDue(watch?.checkedAt, now);
	}
	function isSeenId(value) {
		return Number.isSafeInteger(value) && value >= 0;
	}
	function sameFindings(a, b) {
		return FINDINGS.every((key) => a?.[key] === b?.[key]);
	}
	function clampText(value, max) {
		return Array.from(String(value === null || value === void 0 ? "" : value).trim()).slice(0, max).join("").trimEnd();
	}
	function clampMemo(value, max) {
		const text = String(value === null || value === void 0 ? "" : value);
		return Array.from(text.replace(/^\s+/, "")).slice(0, max).join("").replace(/\s+$/, " ");
	}
	function cleanText(value, max, multiline) {
		const text = String(value === null || value === void 0 ? "" : value).slice(0, max * 4).replace(UNSAFE_TEXT, "");
		return multiline ? clampMemo(text.replace(/\r\n?/g, "\n"), max) : clampText(text.replace(/\s+/g, " "), max);
	}
	function cleanTitle(value) {
		return cleanText(value, 300, false);
	}
	function cleanMemo(value) {
		return cleanText(value, MEMO_MAX, true);
	}
	function fallbackTitle(url) {
		const { pathname, search } = new URL(url, SITE_ORIGIN);
		const decode = (text) => {
			try {
				return decodeURIComponent(text);
			} catch {
				return text;
			}
		};
		return cleanTitle(decode(pathname) + decode(search.replace(/\+/g, " ")));
	}
	function extractTitle(url) {
		const title = clampText(document.title.replace(TITLE_SUFFIX_PATTERN, ""), 300);
		return title && !/^https?:\/\//.test(title) ? title : fallbackTitle(url);
	}
	function findSearchForm() {
		const actionPath = (form) => {
			try {
				return new URL(form.getAttribute("action") || "", location.href).pathname;
			} catch {
				return "";
			}
		};
		return [...document.querySelectorAll("form.search-form")].find((form) => (form.getAttribute("method") || "get").toLowerCase() === "get" && form.querySelector("[type=\"submit\"]") !== null && actionPath(form) === location.pathname) || null;
	}
	function searchSummary(url) {
		const form = findSearchForm();
		if (!form) return "";
		const params = new URL(url).searchParams;
		const fields = form.querySelectorAll("input[type=\"text\"][name], input[type=\"search\"][name]");
		for (const field of fields) {
			const value = (params.get(field.name) || "").trim();
			if (value) return value;
		}
		return "";
	}
	function suggestTitle(url) {
		const base = extractTitle(url);
		const summary = searchSummary(url);
		if (!summary || base.toLowerCase().includes(summary.toLowerCase())) return base;
		return clampText(`${base} | ${summary}`, 300);
	}
	var dbPromise = null;
	var pageWriteListeners = new Set();
	function openDB() {
		if (dbPromise) return dbPromise;
		dbPromise = new Promise((resolve, reject) => {
			const request = indexedDB.open(DB_NAME, 2);
			request.onupgradeneeded = () => {
				const db = request.result;
				if (!db.objectStoreNames.contains("pages")) {
					const pages = db.createObjectStore(STORE_PAGES, { keyPath: "id" });
					pages.createIndex("by_user", "userId");
					pages.createIndex("by_user_url", ["userId", "url"], { unique: true });
					pages.createIndex("by_user_created", ["userId", "createdAt"]);
					pages.createIndex("by_user_order", ["userId", "sortOrder"]);
				}
				if (!db.objectStoreNames.contains("settings")) db.createObjectStore(STORE_SETTINGS, { keyPath: "key" });
				if (!db.objectStoreNames.contains("page_state")) db.createObjectStore(STORE_PAGE_STATE, { keyPath: "id" }).createIndex("by_user", "userId");
			};
			request.onsuccess = () => {
				const db = request.result;
				db.onversionchange = () => {
					db.close();
					dbPromise = null;
				};
				db.onclose = () => {
					dbPromise = null;
				};
				resolve(db);
			};
			request.onerror = () => {
				dbPromise = null;
				reject(request.error);
			};
			request.onblocked = () => {
				console.warn(LOG_PREFIX, "database upgrade blocked by another tab");
			};
		});
		return dbPromise;
	}
	function requestToPromise(request) {
		return new Promise((resolve, reject) => {
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
	}
	function withStore(storeName, mode, work) {
		return withStores([storeName], mode, work);
	}
	async function withStores(storeNames, mode, work) {
		const db = await openDB();
		return new Promise((resolve, reject) => {
			const tx = db.transaction([...storeNames], mode);
			const stores = storeNames.map((name) => tx.objectStore(name));
			let result;
			let failed = false;
			let pagesWritten = false;
			if (mode === "readwrite" && storeNames.includes("pages")) {
				const pages = stores[storeNames.indexOf(STORE_PAGES)];
				try {
					for (const name of [
						"put",
						"add",
						"delete",
						"clear"
					]) {
						const write = pages[name].bind(pages);
						const noted = (...args) => {
							pagesWritten = true;
							return write(...args);
						};
						Object.defineProperty(pages, name, { value: noted });
						if (pages[name] !== noted) throw new Error("write not noted");
					}
				} catch {
					pagesWritten = true;
				}
			}
			tx.oncomplete = () => {
				if (failed) return;
				resolve(result);
				if (pagesWritten) for (const listener of pageWriteListeners) try {
					listener();
				} catch (err) {
					console.error(LOG_PREFIX, err);
				}
			};
			tx.onabort = () => {
				if (!failed) reject(tx.error || new Error("transaction aborted"));
			};
			Promise.resolve().then(() => work(...stores)).then((value) => {
				result = value;
			}, (err) => {
				failed = true;
				try {
					tx.abort();
				} catch {}
				reject(err);
			});
		});
	}
	function newId() {
		if (crypto.randomUUID) return crypto.randomUUID();
		return Date.now().toString(36) + Math.random().toString(36).slice(2);
	}
	function readPageState(raw, userId) {
		if (!isPlainObject(raw) || typeof raw.id !== "string") return null;
		if (raw.userId !== userId) return null;
		const state = {
			id: raw.id,
			userId
		};
		const check = readTargetState(raw.check);
		if (check) state.check = check;
		const alias = readWikiAlias(raw.alias);
		if (alias) state.alias = alias;
		const watch = readWatchState(raw.watch);
		if (watch) state.watch = watch;
		if (raw.unread === true) state.unread = true;
		return state;
	}
	async function listPageStates(userId) {
		const states = (await withStore(STORE_PAGE_STATE, "readonly", (store) => requestToPromise(store.index("by_user").getAll(userId)))).map((row) => readPageState(row, userId)).filter((state) => state !== null);
		return new Map(states.map((state) => [state.id, state]));
	}
	function newItemsKey(userId) {
		return `newItemIds:${userId}`;
	}
	function readIds(value) {
		return Array.isArray(value) && value.every((id) => typeof id === "string") ? value : null;
	}
	function mayShowNew(state) {
		return state !== null && showsNew({ watch: true }, state);
	}
	async function noteNewItems(settings, userId, states) {
		if (!states.size) return;
		const key = newItemsKey(userId);
		const before = readIds((await requestToPromise(settings.get(key)))?.value);
		if (!before) return;
		const ids = new Set(before);
		for (const [id, state] of states) if (mayShowNew(state)) ids.add(id);
		else ids.delete(id);
		if (ids.size === before.length && before.every((id) => ids.has(id))) return;
		await requestToPromise(settings.put({
			key,
			value: [...ids]
		}));
	}
	async function listNewItemPages(userId) {
		const read = await withStores([
			STORE_PAGES,
			STORE_PAGE_STATE,
			STORE_SETTINGS
		], "readonly", async (pages, states, settings) => {
			const ids = readIds((await requestToPromise(settings.get(newItemsKey(userId))))?.value);
			return ids && await newItemsAmong(pages, states, userId, ids);
		});
		if (!read) return makeNewItemList(userId);
		if (read.dropped.length) dropNewItems(userId, read.dropped).catch((err) => console.warn(LOG_PREFIX, "new items list not tidied", err));
		return read.fresh;
	}
	async function newItemsAmong(pages, states, userId, ids) {
		const found = await Promise.all(ids.map(async (id) => {
			const state = readPageState(await requestToPromise(states.get(id)), userId);
			if (!mayShowNew(state)) return {
				id,
				fresh: false,
				dropped: true
			};
			const record = await requestToPromise(pages.get(id));
			return {
				id,
				fresh: record !== void 0 && record.userId === userId && isActive(record) && showsNew(record, state),
				dropped: false
			};
		}));
		return {
			fresh: found.filter((item) => item.fresh).map((item) => item.id),
			dropped: found.filter((item) => item.dropped).map((item) => item.id)
		};
	}
	function makeNewItemList(userId) {
		return withStores([
			STORE_PAGES,
			STORE_PAGE_STATE,
			STORE_SETTINGS
		], "readwrite", async (pages, states, settings) => {
			const key = newItemsKey(userId);
			const made = readIds((await requestToPromise(settings.get(key)))?.value);
			const rows = await requestToPromise(states.index("by_user").getAll(userId));
			const ids = made ?? rows.map((row) => readPageState(row, userId)).filter(mayShowNew).map((state) => state.id);
			if (!made) await requestToPromise(settings.put({
				key,
				value: ids
			}));
			return (await newItemsAmong(pages, states, userId, ids)).fresh;
		});
	}
	async function dropNewItems(userId, ids) {
		await withStores([STORE_PAGE_STATE, STORE_SETTINGS], "readwrite", async (states, settings) => {
			const key = newItemsKey(userId);
			const before = readIds((await requestToPromise(settings.get(key)))?.value);
			if (!before) return;
			const gone = new Set();
			await Promise.all(ids.map(async (id) => {
				if (!mayShowNew(readPageState(await requestToPromise(states.get(id)), userId))) gone.add(id);
			}));
			if (!gone.size) return;
			await requestToPromise(settings.put({
				key,
				value: before.filter((id) => !gone.has(id))
			}));
		});
	}
	async function getPageState(userId, id) {
		return readPageState(await withStore(STORE_PAGE_STATE, "readonly", (store) => requestToPromise(store.get(id))), userId);
	}
	function changeStates(userId, items, change) {
		return withStores([
			STORE_PAGES,
			STORE_PAGE_STATE,
			STORE_SETTINGS
		], "readwrite", async (pages, states, settings) => {
			const written = new Map();
			const changed = await Promise.all(items.map(async (item) => {
				const record = await requestToPromise(pages.get(item.id));
				if (!record || record.userId !== userId || !isActive(record) || record.url !== item.url) return false;
				const next = change(readPageState(await requestToPromise(states.get(item.id)), userId) || {
					id: item.id,
					userId
				}, item, record);
				if (!next) return false;
				await requestToPromise(states.put(next.after));
				written.set(item.id, next.after);
				return next.changed;
			}));
			await noteNewItems(settings, userId, written);
			return items.filter((_, i) => changed[i]).map((item) => item.id);
		});
	}
	function recordChecks(userId, results) {
		return changeStates(userId, results, (before, { check }) => ({
			after: {
				...before,
				check
			},
			changed: !sameFindings(before.check, check)
		}));
	}
	function recordAliases(userId, results) {
		return changeStates(userId, results, (before, { to }) => {
			if (to === (before.alias?.to ?? null)) return null;
			const { alias: _, ...after } = before;
			return {
				after: to === null ? after : {
					...after,
					alias: { to }
				},
				changed: true
			};
		});
	}
	async function keepAlias(userId, page, to) {
		return (await changeStates(userId, [page], (before) => before.alias?.to === to && !before.alias.kept ? {
			after: {
				...before,
				alias: {
					to,
					kept: true
				}
			},
			changed: true
		} : null)).length > 0;
	}
	async function forgetPageState(store, ids) {
		await Promise.all([...new Set(ids)].map((id) => requestToPromise(store.delete(id))));
	}
	async function handOnPageState(store, userId, from, to) {
		const state = readPageState(await requestToPromise(store.get(from)), userId);
		if (!state) return null;
		const handed = {
			...state,
			id: to
		};
		await requestToPromise(store.put(handed));
		return handed;
	}
	async function putWatchState(store, userId, id, watch) {
		const { watch: _old, ...rest } = readPageState(await requestToPromise(store.get(id)), userId) || {
			id,
			userId
		};
		const after = watch ? {
			...rest,
			watch
		} : rest;
		if (after.check || after.alias || after.watch || after.unread) await requestToPromise(store.put(after));
		else await requestToPromise(store.delete(id));
	}
	function topicCheckKey(userId) {
		return `forumReadCheckedAt:${userId}`;
	}
	async function topicCheckTime(settings, userId) {
		const row = await requestToPromise(settings.get(topicCheckKey(userId)));
		return row && Number.isFinite(row.value) ? row.value : void 0;
	}
	function lastClaim(times, now) {
		return Math.max(0, ...times.filter((time) => time !== void 0 && time <= now));
	}
	function claimTopicCheck(userId, now, gapMs) {
		return withStores([STORE_PAGE_STATE, STORE_SETTINGS], "readwrite", async (states, settings) => {
			const last = await topicCheckTime(settings, userId);
			if (!isCheckDue(last, now)) return false;
			const latest = lastClaim([last, ...(await requestToPromise(states.index("by_user").getAll(userId))).map((row) => readPageState(row, userId)?.watch?.checkedAt)], now);
			if (now - latest < gapMs) return { waitMs: gapMs - (now - latest) };
			await requestToPromise(settings.put({
				key: topicCheckKey(userId),
				value: now
			}));
			return true;
		});
	}
	function withUnread(before, unread) {
		if (unread === (before.unread === true)) return null;
		const { unread: _, ...rest } = before;
		return {
			after: unread ? {
				...rest,
				unread: true
			} : rest,
			changed: true
		};
	}
	async function recordUnreadTopics(userId, pages, unread) {
		return (await changeStates(userId, pages, (before, { topic }) => withUnread(before, unread.has(topic)))).length > 0;
	}
	async function markTopicRead(userId, pages) {
		return (await changeStates(userId, pages, (before) => withUnread(before, false))).length > 0;
	}
	function claimWatchCheck(userId, pages, now, gapMs, claimed = new Set()) {
		return withStores([
			STORE_PAGES,
			STORE_PAGE_STATE,
			STORE_SETTINGS
		], "readwrite", async (records, states, settings) => {
			const live = (await Promise.all(pages.map(async (page) => {
				const record = await requestToPromise(records.get(page.id));
				if (!record || record.userId !== userId || !isActive(record) || !isWatched(record) || record.url !== page.url) return [];
				return [{
					page,
					watch: readPageState(await requestToPromise(states.get(page.id)), userId)?.watch
				}];
			}))).flat();
			const due = live.filter(({ page, watch }) => !claimed.has(page.id) && isWatchDue(watch, now)).sort((a, b) => (a.watch?.checkedAt ?? 0) - (b.watch?.checkedAt ?? 0));
			if (!due.length) return null;
			const last = lastClaim([...live.map(({ watch }) => watch?.checkedAt), await topicCheckTime(settings, userId)], now);
			if (now - last < gapMs) return { waitMs: gapMs - (now - last) };
			const { page, watch } = due[0];
			await putWatchState(states, userId, page.id, {
				...watch,
				checkedAt: now
			});
			return { page };
		});
	}
	async function recordWatchVisit(userId, page, topId, now) {
		if (!isSeenId(topId)) throw new Error("not an item id");
		return (await changeStates(userId, [page], (before, _, record) => {
			if (!isWatched(record)) return null;
			const watch = before.watch ?? {};
			const after = {
				...watch,
				seenId: Math.max(watch.seenId ?? 0, topId),
				topId,
				checkedAt: now
			};
			return {
				after: {
					...before,
					watch: after
				},
				changed: hasNewItems(watch) !== hasNewItems(after)
			};
		})).length > 0;
	}
	async function markWatchSeen(userId, page) {
		return (await changeStates(userId, [page], (before, _, record) => {
			const watch = before.watch;
			if (!isWatched(record) || !hasNewItems(watch)) return null;
			return {
				after: {
					...before,
					watch: {
						...watch,
						seenId: watch.topId
					}
				},
				changed: true
			};
		})).length > 0;
	}
	async function recordWatchCheck(userId, page, topId) {
		if (!isSeenId(topId)) throw new Error("not an item id");
		return (await changeStates(userId, [page], (before, _, record) => {
			if (!isWatched(record)) return null;
			const watch = before.watch ?? {};
			const after = {
				...watch,
				seenId: watch.seenId ?? topId,
				topId
			};
			return {
				after: {
					...before,
					watch: after
				},
				changed: hasNewItems(watch) !== hasNewItems(after)
			};
		})).length > 0;
	}
	function getAllForUser(store, userId) {
		return requestToPromise(store.index("by_user").getAll(IDBKeyRange.only(userId)));
	}
	async function getRecordByUrl(store, userId, url) {
		return await requestToPromise(store.index("by_user_url").get([userId, url])) || null;
	}
	async function topSortOrder(store, userId) {
		const range = IDBKeyRange.bound([userId, -1e400], [userId, 1e400]);
		const cursor = await requestToPromise(store.index("by_user_order").openCursor(range));
		return cursor ? cursor.value.sortOrder - SORT_STEP : 0;
	}
	function requireSavableUrl(url) {
		const checked = sanitizeUrl(url);
		if (!checked.ok) throw new Error(`url rejected: ${checked.reason}`);
		return checked.url;
	}
	function listPages(userId) {
		return withStore(STORE_PAGES, "readonly", async (store) => (await getAllForUser(store, userId)).filter(isActive));
	}
	function listPagesAt(userId, path) {
		const prefix = SITE_ORIGIN + path;
		return withStore(STORE_PAGES, "readonly", async (store) => {
			return (await requestToPromise(store.index("by_user_url").getAll(IDBKeyRange.bound([userId, prefix], [userId, `${prefix}\uffff`])))).filter(isActive);
		});
	}
	function listAllRecords(userId) {
		return withStore(STORE_PAGES, "readonly", (store) => getAllForUser(store, userId));
	}
	function getPageByUrl(userId, url) {
		return withStore(STORE_PAGES, "readonly", async (store) => {
			const record = await getRecordByUrl(store, userId, url);
			return record && isActive(record) ? record : null;
		});
	}
	async function findSavedPage(userId, url) {
		const exact = await getPageByUrl(userId, url);
		if (exact || !latestKind(url)) return exact;
		const latest = withLatest(url, true);
		return latest === url ? null : getPageByUrl(userId, latest);
	}
	function defaultSaveUrl(url, openLatest = true) {
		return openLatest && latestByDefault(url) ? withLatest(url, true) : url;
	}
	async function countPages(userId) {
		return (await listPages(userId)).length;
	}
	async function savePage(userId, { url, title, memo = "", tagMemo }) {
		const cleanUrl = requireSavableUrl(url);
		const now = Date.now();
		const values = {
			url: cleanUrl,
			title: cleanTitle(title) || fallbackTitle(cleanUrl),
			memo: cleanMemo(memo),
			type: classify(cleanUrl)
		};
		return withStore(STORE_PAGES, "readwrite", async (store) => {
			const existing = await getRecordByUrl(store, userId, cleanUrl);
			let record;
			if (existing && isActive(existing)) {
				record = withTagMemo({
					...existing,
					...values,
					updatedAt: now
				}, tagMemo);
				if (sameContent(existing, record)) return existing;
			} else {
				if (await requestToPromise(store.index("by_user").count(IDBKeyRange.only(userId))) >= 1e4 && (await getAllForUser(store, userId)).filter(isActive).length >= 1e4) throw new Error(FULL_ERROR);
				const placement = {
					sortOrder: await topSortOrder(store, userId),
					pinned: false,
					createdAt: now,
					updatedAt: now,
					deletedAt: null
				};
				record = withWatch(existing ? {
					...existing,
					...values,
					...placement
				} : {
					id: newId(),
					userId,
					...values,
					...placement
				}, false);
			}
			record = withTagMemo(record, tagMemo);
			await requestToPromise(store.put(record));
			return record;
		});
	}
	async function updatePage(userId, id, changes) {
		const newUrl = changes.url === void 0 ? null : requireSavableUrl(changes.url);
		return withStores([STORE_PAGES, STORE_PAGE_STATE], "readwrite", async (store, state) => {
			const record = await requestToPromise(store.get(id));
			if (!record || record.userId !== userId || !isActive(record)) throw new Error("page not found");
			const next = {
				...record,
				updatedAt: Date.now()
			};
			if (newUrl !== null && newUrl !== record.url) {
				const holder = await getRecordByUrl(store, userId, newUrl);
				if (holder && isActive(holder)) throw new Error("url already saved");
				if (holder) await requestToPromise(store.delete(holder.id));
				await forgetPageState(state, holder ? [id, holder.id] : [id]);
				next.url = newUrl;
				next.type = classify(newUrl);
			}
			if (changes.title !== void 0) next.title = cleanTitle(changes.title) || fallbackTitle(next.url);
			if (changes.memo !== void 0) next.memo = cleanMemo(changes.memo);
			const stored = withWatch(withTagMemo(next, changes.tagMemo));
			if (sameContent(record, stored)) return record;
			await requestToPromise(store.put(stored));
			return stored;
		});
	}
	async function watchPage(userId, page, seenId) {
		if (!isSeenId(seenId)) throw new Error("not an item id");
		return withStores([STORE_PAGES, STORE_PAGE_STATE], "readwrite", async (store, state) => {
			const record = await requestToPromise(store.get(page.id));
			if (!record || record.userId !== userId || !isActive(record) || record.url !== page.url) return "gone";
			if (isWatched(record)) return "watching";
			if (!canHoldWatch(record.url)) return "unwatchable";
			if ((await getAllForUser(store, userId)).filter((other) => isActive(other) && isWatched(other)).length >= 30) return "full";
			await requestToPromise(store.put(withWatch({
				...record,
				updatedAt: Date.now()
			}, true)));
			await putWatchState(state, userId, record.id, {
				seenId,
				checkedAt: Date.now()
			});
			return "watching";
		});
	}
	function unwatchPage(userId, id) {
		return withStores([STORE_PAGES, STORE_PAGE_STATE], "readwrite", async (store, state) => {
			const record = await requestToPromise(store.get(id));
			if (!record || record.userId !== userId || !isActive(record) || !isWatched(record)) return false;
			await requestToPromise(store.put(withWatch({
				...record,
				updatedAt: Date.now()
			}, false)));
			await putWatchState(state, userId, id, null);
			return true;
		});
	}
	async function deletePages(userId, ids) {
		return (await removePages(userId, ids)).pages.length;
	}
	function removePages(userId, ids) {
		return withStores([STORE_PAGES, STORE_PAGE_STATE], "readwrite", async (store, state) => {
			const now = Date.now();
			const removed = (await Promise.all([...new Set(ids)].map((id) => requestToPromise(store.get(id))))).filter((record) => record !== void 0 && record.userId === userId && isActive(record));
			await Promise.all([...removed.map((record) => requestToPromise(store.put(withWatch({
				...record,
				title: fallbackTitle(record.url),
				memo: "",
				deletedAt: now,
				updatedAt: now
			})))), ...removed.filter(isWatched).map((record) => putWatchState(state, userId, record.id, null))]);
			return {
				pages: removed,
				at: now
			};
		});
	}
	function restorePages(userId, removal) {
		return withStore(STORE_PAGES, "readwrite", async (store) => {
			const now = Math.max(Date.now(), removal.at + 1);
			const records = await Promise.all(removal.pages.map((page) => requestToPromise(store.get(page.id))));
			const back = removal.pages.filter((page, i) => {
				const record = records[i];
				return page.userId === userId && record !== void 0 && record.userId === userId && record.url === page.url && record.deletedAt === removal.at && record.updatedAt === removal.at;
			});
			if (!back.length) return 0;
			if (await requestToPromise(store.index("by_user").count(IDBKeyRange.only(userId))) > 1e4 && (await getAllForUser(store, userId)).filter(isActive).length + back.length > 1e4) throw new Error(FULL_ERROR);
			await Promise.all(back.map((page) => requestToPromise(store.put(withWatch({
				...page,
				deletedAt: null,
				updatedAt: now
			})))));
			return back.length;
		});
	}
	async function purgeTombstones(userId, olderThanMs = TOMBSTONE_TTL_MS) {
		const cutoff = Date.now() - olderThanMs;
		const expiredOf = (records) => records.filter((record) => !isActive(record) && record.deletedAt <= cutoff);
		if (!expiredOf(await listAllRecords(userId)).length) return 0;
		return withStores([STORE_PAGES, STORE_PAGE_STATE], "readwrite", async (store, state) => {
			const expired = expiredOf(await getAllForUser(store, userId));
			await Promise.all(expired.map((record) => requestToPromise(store.delete(record.id))));
			await forgetPageState(state, expired.map((record) => record.id));
			return expired.length;
		});
	}
	function reorderPages(userId, places) {
		return withStore(STORE_PAGES, "readwrite", async (store) => {
			const now = Date.now();
			for (const [id, sortOrder] of places) {
				const record = await requestToPromise(store.get(id));
				if (!record || record.userId !== userId || !isActive(record)) throw new Error("page not found");
				if (record.sortOrder === sortOrder) continue;
				await requestToPromise(store.put({
					...record,
					sortOrder,
					updatedAt: now
				}));
			}
		});
	}
	function setPagePinned(userId, id, pinned) {
		return withStore(STORE_PAGES, "readwrite", async (store) => {
			const all = await getAllForUser(store, userId);
			const record = all.find((candidate) => candidate.id === id);
			if (!record || !isActive(record)) throw new Error("page not found");
			if (isPinned(record) === pinned) return record;
			const orders = all.filter((page) => isActive(page) && page.id !== id && isPinned(page) === pinned).map((page) => page.sortOrder);
			let sortOrder = record.sortOrder;
			if (orders.length) sortOrder = pinned ? Math.max(...orders) + SORT_STEP : Math.min(...orders) - SORT_STEP;
			const next = {
				...record,
				pinned,
				sortOrder,
				updatedAt: Date.now()
			};
			await requestToPromise(store.put(next));
			return next;
		});
	}
	function openModal({ heading, body, buttons, onClose, onCancel, closeText = "Cancel", focus }) {
		if (isOverlayOpen()) return null;
		ensureStyles();
		const returnFocus = document.activeElement;
		const form = makeElement("form", {
			className: "pfp-dialog",
			role: "dialog",
			"aria-modal": "true",
			"aria-labelledby": "pfp-dialog-heading",
			tabindex: -1,
			novalidate: true,
			onsubmit: (event) => event.preventDefault(),
			onkeydown: (event) => {
				event.stopPropagation();
				if (event.isComposing) return;
				if (event.key === "Escape") {
					event.preventDefault();
					close(true);
				} else if (event.key === "Tab") trapFocus(event, form);
			}
		}, [
			makeElement("h2", {
				id: "pfp-dialog-heading",
				className: "pfp-dialog-heading",
				text: heading
			}),
			...body,
			makeElement("div", { className: "pfp-dialog-buttons" }, [...buttons, makeElement("button", {
				type: "button",
				text: closeText,
				onclick: () => close(true)
			})])
		]);
		let pressedBackdrop = false;
		const overlay = makeElement("div", {
			id: DIALOG_ID,
			className: "pfp-overlay",
			onpointerdown: (event) => {
				pressedBackdrop = event.target === overlay;
			},
			onclick: (event) => {
				if (pressedBackdrop && event.target === overlay && !tooSoon(event)) close(true);
			}
		}, [form]);
		const tooSoon = holdEarlyPresses(overlay);
		let stopFitting = () => {};
		let stopKeys = () => {};
		function close(byUser = false) {
			if (!isShown$1(overlay)) return;
			stopFitting();
			stopKeys();
			hideOverlay(overlay);
			overlays.dialogClose = null;
			if (onClose) onClose();
			if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
			if (byUser && onCancel) onCancel();
		}
		overlays.dialogClose = () => close();
		keepTouches(overlay);
		showOverlay(overlay);
		stopFitting = fitToVisualViewport(overlay);
		stopKeys = holdKeys(overlay, () => close(true));
		(focus ?? tabbables(form)[0] ?? form).focus();
		return () => close();
	}
	function countOf(n, noun) {
		return `${n.toLocaleString("en")} ${n === 1 ? noun : `${noun}s`}`;
	}
	function exportData(user, records, { kind, includeMemos }) {
		const saved = sortPages(records.filter(isActive), "custom", "asc");
		if (kind !== "sync") return {
			schema_version: 1,
			exported_at: new Date().toISOString(),
			user_name: user.name,
			kind,
			pages: saved.map((record) => ({
				url: record.url,
				title: record.title,
				...includeMemos ? { memo: record.memo } : {}
			}))
		};
		const taken = [...saved, ...records.filter((record) => !isActive(record))];
		return {
			schema_version: 1,
			exported_at: new Date().toISOString(),
			user_id: user.id,
			user_name: user.name,
			kind,
			pages: taken.map((record) => ({
				id: record.id,
				url: record.url,
				title: record.title,
				memo: record.memo,
				type: classify(record.url),
				sortOrder: record.sortOrder,
				pinned: isPinned(record),
				tagMemo: isTagMemoOn(record),
				watch: isWatched(record),
				createdAt: record.createdAt,
				updatedAt: record.updatedAt,
				deletedAt: record.deletedAt
			}))
		};
	}
	function exportFileName(user, kind) {
		return `${EXPORT_FILE_PREFIX}-${user.name.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, "_") || "user"}-${localDate(0).replace(/-/g, "")}${kind === "share" ? "-share" : ""}.json`;
	}
	async function openExportDialog(user) {
		if (isOverlayOpen()) return;
		let records;
		try {
			records = await listAllRecords(user.id);
		} catch (err) {
			console.error(LOG_PREFIX, err);
			showToast(describeError(err), { error: true });
			return;
		}
		const active = records.filter(isActive);
		const removed = records.length - active.length;
		const option = (value, label, hint) => makeElement("label", { className: "pfp-check pfp-choice" }, [makeElement("input", {
			type: "radio",
			name: "kind",
			value,
			checked: value === "sync",
			onchange: update
		}), makeElement("span", {}, [makeElement("strong", { text: label }), makeElement("span", {
			className: "pfp-choice-hint",
			text: hint
		})])]);
		const syncOption = option("sync", "Backup", "Everything, with memos and removals: to keep a copy, or to carry the list to another device by hand.");
		const shareOption = option("share", "Share", "Addresses and titles of your saved pages: for another user.");
		const memoBox = makeElement("input", {
			type: "checkbox",
			name: "memos",
			onchange: update
		});
		const memoField = makeElement("label", { className: "pfp-check pfp-choice-sub" }, [memoBox, "Include memos"]);
		const summary = makeElement("p", { className: "pfp-export-summary" });
		const kind = () => shareOption.querySelector("input").checked ? "share" : "sync";
		function build() {
			const data = exportData(user, records, {
				kind: kind(),
				includeMemos: memoBox.checked
			});
			return {
				name: exportFileName(user, kind()),
				json: JSON.stringify(data, null, 1)
			};
		}
		function download() {
			const { name, json } = build();
			const href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
			const link = makeElement("a", {
				href,
				download: name,
				hidden: true
			});
			document.body.appendChild(link);
			link.click();
			link.remove();
			setTimeout(() => URL.revokeObjectURL(href), 1e4);
			done("Downloaded.");
		}
		async function copy() {
			const { json } = build();
			try {
				await navigator.clipboard.writeText(json);
				done("Copied. Paste it into Import on the other device.");
			} catch (err) {
				console.error(LOG_PREFIX, err);
				showToast(`Could not copy: ${err.message || err}`, { error: true });
			}
		}
		function done(message) {
			close();
			showToast(message, { long: true });
		}
		const storage = navigator.storage && navigator.storage.persisted ? navigator.storage : null;
		const storageText = makeElement("span");
		const protectButton = makeElement("button", {
			type: "button",
			className: "pfp-link-button",
			text: "Protect",
			hidden: true,
			onclick: protect
		});
		const storageLine = makeElement("p", {
			className: "pfp-storage-line",
			hidden: true
		}, [
			storageText,
			" ",
			protectButton
		]);
		function showStorage(persisted, refused = false) {
			storageLine.hidden = false;
			protectButton.hidden = persisted;
			storageText.textContent = persisted ? "Browser storage: protected. The browser will not clear this list to free up space." : refused ? "Browser storage: not protected. The browser said no for now (it may agree once the site is used more); an export keeps a copy either way." : "Browser storage: not protected. Low on disk space, the browser may clear this list.";
		}
		async function protect() {
			protectButton.disabled = true;
			try {
				const granted = await storage.persist();
				showStorage(granted, !granted);
			} catch (err) {
				console.warn(LOG_PREFIX, "storage protection failed", err);
				showStorage(false, true);
			} finally {
				protectButton.disabled = false;
			}
		}
		const actions = [makeElement("button", {
			type: "button",
			className: "button-primary",
			text: "Download",
			onclick: download
		}), makeElement("button", {
			type: "button",
			text: "Copy",
			onclick: copy
		})];
		function update() {
			const sharing = kind() === "share";
			memoField.hidden = !sharing;
			summary.textContent = sharing ? `${countOf(active.length, "saved page")}, ` + (memoBox.checked ? "with memos." : "without memos.") : `${countOf(active.length, "saved page")}` + (removed ? ` and ${countOf(removed, "removal")}.` : ".");
			const empty = sharing ? !active.length : !records.length;
			for (const button of actions) button.disabled = empty;
		}
		const close = openModal({
			heading: "Export Favorite Pages",
			body: [
				makeElement("div", {
					className: "pfp-field",
					role: "radiogroup",
					"aria-label": "What to export"
				}, [
					syncOption,
					shareOption,
					memoField
				]),
				summary,
				storageLine
			],
			buttons: actions
		});
		if (!close) return;
		update();
		if (storage) storage.persisted().then((persisted) => showStorage(persisted), (err) => console.warn(LOG_PREFIX, "storage state unknown", err));
	}
	function importRecord(userId, source, overrides = {}) {
		const record = {
			id: source.id,
			userId,
			url: source.url,
			title: source.title,
			memo: source.memo,
			sortOrder: source.sortOrder,
			pinned: source.pinned === true,
			createdAt: source.createdAt,
			updatedAt: source.updatedAt,
			deletedAt: source.deletedAt,
			...source.tagMemo === false ? { tagMemo: false } : {},
			...source.watch === true ? { watch: true } : {},
			...overrides
		};
		record.type = classify(record.url);
		return withWatch(record);
	}
	function keptFields(entry, local) {
		return {
			...entry.tagMemo === void 0 && local.tagMemo === false ? { tagMemo: false } : {},
			...entry.watch === void 0 && isWatched(local) ? { watch: true } : {}
		};
	}
	function tieKey(record) {
		return JSON.stringify([
			record.deletedAt,
			record.url,
			cleanTitle(record.title),
			cleanMemo(record.memo),
			record.sortOrder,
			isPinned(record),
			isTagMemoOn(record),
			isWatched(record),
			record.createdAt,
			record.id
		]);
	}
	function changedLater(a, b) {
		return a.updatedAt !== b.updatedAt ? a.updatedAt > b.updatedAt : tieKey(a) > tieKey(b);
	}
	function planSync(userId, local, incoming) {
		const own = new Map(local.map((record) => [record.id, record]));
		const entries = new Map(incoming.map((entry) => [entry.id, entry]));
		const sides = new Map(local.map((record) => [record.id, [record]]));
		for (const entry of incoming) {
			const mine = own.get(entry.id);
			const theirs = importRecord(userId, entry, mine ? keptFields(entry, mine) : {});
			sides.set(entry.id, !mine ? [theirs] : changedLater(theirs, mine) ? [theirs, mine] : [mine, theirs]);
		}
		const byUrl = new Map();
		const asking = [...sides.keys()];
		while (asking.length) {
			const id = asking.pop();
			const record = sides.get(id).shift();
			if (!record) continue;
			const holder = byUrl.get(record.url);
			if (holder && !changedLater(record, holder)) {
				asking.push(id);
				continue;
			}
			byUrl.set(record.url, record);
			if (holder) asking.push(holder.id);
		}
		const placed = new Map([...byUrl.values()].map((record) => [record.id, record]));
		const kept = new Map();
		const ownByUrl = new Map(local.map((record) => [record.url, record]));
		for (const id of sides.keys()) {
			const record = placed.get(id);
			if (!record) continue;
			const entry = entries.get(id);
			const before = ownByUrl.get(record.url);
			kept.set(id, entry && before && before.id !== id && !own.has(id) ? importRecord(userId, record, keptFields(entry, before)) : record);
		}
		const counts = {
			added: 0,
			updated: 0,
			removed: 0,
			unchanged: 0
		};
		const added = [];
		const changed = [];
		const removed = [];
		const tally = (before, after) => {
			const [was, is] = [before, after].map((record) => record !== null && isActive(record));
			if (!was && is) {
				counts.added++;
				added.push(plannedPage(after));
			} else if (was && !is) {
				counts.removed++;
				removed.push(plannedPage(before));
			} else if (was && is && !sameContent(before, after)) {
				counts.updated++;
				changed.push({
					before: plannedPage(before),
					after: plannedPage(after),
					fields: changedFields(before, after)
				});
			}
		};
		const puts = [];
		const replaced = new Set();
		for (const record of kept.values()) {
			const mine = own.get(record.id) || null;
			const stoodThere = ownByUrl.get(record.url);
			const before = mine || (stoodThere && !kept.has(stoodThere.id) ? stoodThere : null);
			if (before && !mine) replaced.add(before.id);
			tally(before, record);
			if (!mine || !sameContent(mine, record) || mine.updatedAt !== record.updatedAt) puts.push(record);
		}
		const deletes = local.filter((record) => !kept.has(record.id)).map((record) => {
			if (!replaced.has(record.id)) tally(record, null);
			return record.id;
		});
		counts.unchanged = Math.max(0, incoming.length - counts.added - counts.updated - counts.removed);
		return {
			puts,
			deletes,
			counts,
			added,
			changed,
			removed
		};
	}
	function plannedPage(record) {
		return {
			title: record.title,
			url: record.url
		};
	}
	function changedFields(before, after) {
		return [
			before.memo !== after.memo && "memo",
			isPinned(before) !== isPinned(after) && "pin",
			before.sortOrder !== after.sortOrder && "order",
			isTagMemoOn(before) !== isTagMemoOn(after) && "memo flag",
			isWatched(before) !== isWatched(after) && "watch"
		].filter((name) => typeof name === "string");
	}
	function planAdd(userId, local, incoming, { includeMemos, skip, now }) {
		const byUrl = new Map(local.map((record) => [record.url, record]));
		const saved = (entry) => {
			const holder = byUrl.get(entry.url);
			return Boolean(holder) && isActive(holder);
		};
		const chosen = incoming.filter((entry) => !saved(entry) && !skip.has(entry.url));
		const top = local.reduce((min, record) => Math.min(min, record.sortOrder), 0);
		const puts = chosen.map((entry, i) => {
			const old = byUrl.get(entry.url);
			return importRecord(userId, {
				id: old ? old.id : newId(),
				url: entry.url,
				title: entry.title,
				memo: includeMemos ? entry.memo : "",
				sortOrder: top - SORT_STEP * (chosen.length - i),
				pinned: false,
				createdAt: now,
				updatedAt: now,
				deletedAt: null
			});
		});
		return {
			puts,
			deletes: [],
			counts: {
				added: puts.length,
				already: incoming.filter(saved).length
			}
		};
	}
	function savedAfter(local, plan) {
		const { added = 0, removed = 0 } = plan.counts;
		return local.filter(isActive).length + added - removed;
	}
	async function applyImport(user, parsed, options) {
		const planFor = (local) => parsed.mode === "sync" ? planSync(user.id, local, parsed.pages) : planAdd(user.id, local, parsed.pages, {
			...options,
			now: Date.now()
		});
		const first = planFor(await listAllRecords(user.id));
		if (!first.puts.length && !first.deletes.length) return first.counts;
		return withStores([
			STORE_PAGES,
			STORE_PAGE_STATE,
			STORE_SETTINGS
		], "readwrite", async (store, state, settings) => {
			const local = await getAllForUser(store, user.id);
			const plan = planFor(local);
			if (savedAfter(local, plan) > 1e4) throw new Error(FULL_ERROR);
			const own = new Map(local.map((record) => [record.id, record]));
			const ownByUrl = new Map(local.map((record) => [record.url, record]));
			const deleted = new Set(plan.deletes.filter((id) => own.has(id)));
			const moved = plan.puts.filter((record) => {
				const before = own.get(record.id);
				return before !== void 0 && before.url !== record.url;
			}).map((record) => record.id);
			await Promise.all([...deleted, ...moved].map((id) => requestToPromise(store.delete(id))));
			const taken = await Promise.all(plan.puts.map(async (record) => !own.has(record.id) && await requestToPromise(store.get(record.id)) !== void 0));
			const written = plan.puts.map((record, i) => {
				const stood = ownByUrl.get(record.url);
				const before = own.get(record.id) || (stood && deleted.has(stood.id) ? stood : void 0);
				if (taken[i]) record.id = newId();
				return {
					record,
					before
				};
			});
			await Promise.all(written.map(({ record }) => requestToPromise(store.put(record))));
			const handed = new Map();
			await Promise.all(written.map(async ({ record, before }) => {
				if (!before) return;
				if (before.id !== record.id) {
					const moved = await handOnPageState(state, user.id, before.id, record.id);
					if (moved) handed.set(record.id, moved);
				}
				if (isWatched(before) && !isWatched(record)) await putWatchState(state, user.id, record.id, null);
			}));
			await noteNewItems(settings, user.id, handed);
			await forgetPageState(state, [...deleted, ...moved]);
			return plan.counts;
		});
	}
	function countJsonValues(text, max) {
		let count = 0;
		let inString = false;
		for (let i = 0; i < text.length; i++) {
			const code = text.charCodeAt(i);
			if (inString) {
				if (code === 92) i++;
				else if (code === 34) inString = false;
			} else if (code === 34) inString = true;
			else if (code === 44 || code === 91 || code === 123) {
				if (++count > max) return count;
			}
		}
		return count;
	}
	function importedTime(value, now) {
		return Number.isFinite(value) && value >= 0 ? Math.min(value, now) : null;
	}
	function readImportedPage(raw, mode, now) {
		if (!isPlainObject(raw) || typeof raw.url !== "string" || raw.url.length > 8192 || !["string", "undefined"].includes(typeof raw.title) || !["string", "undefined"].includes(typeof raw.memo)) return {
			ok: false,
			reason: "malformed"
		};
		const checked = readUrl(raw.url, mode);
		if (!checked.ok) return {
			ok: false,
			reason: checked.reason
		};
		const page = {
			url: checked.url,
			title: cleanTitle(raw.title) || fallbackTitle(checked.url),
			memo: cleanMemo(raw.memo)
		};
		if (mode === "add") return {
			ok: true,
			page: raw.deletedAt === void 0 || raw.deletedAt === null ? page : null
		};
		const createdAt = importedTime(raw.createdAt, now);
		const updatedAt = importedTime(raw.updatedAt, now);
		const deletedAt = raw.deletedAt === null ? null : importedTime(raw.deletedAt, now);
		if (typeof raw.id !== "string" || !IMPORT_ID_PATTERN.test(raw.id) || !Number.isFinite(raw.sortOrder) || createdAt === null || updatedAt === null || raw.deletedAt !== null && deletedAt === null || !["boolean", "undefined"].includes(typeof raw.pinned) || !["boolean", "undefined"].includes(typeof raw.tagMemo) || !["boolean", "undefined"].includes(typeof raw.watch)) return {
			ok: false,
			reason: "malformed"
		};
		return {
			ok: true,
			page: {
				...page,
				id: raw.id,
				sortOrder: raw.sortOrder,
				pinned: raw.pinned === true,
				...typeof raw.tagMemo === "boolean" ? { tagMemo: raw.tagMemo } : {},
				...typeof raw.watch === "boolean" ? { watch: raw.watch } : {},
				createdAt,
				updatedAt,
				deletedAt
			}
		};
	}
	function readUrl(input, mode) {
		const checked = sanitizeUrl(input);
		if (!checked.ok || mode !== "add") return checked;
		const url = new URL(checked.url);
		if (!url.search || !PREFILLED_FORM_PATTERN.test(routedPath(url.pathname))) return checked;
		url.search = "";
		return sanitizeUrl(url.href);
	}
	function parseImport(text, user, now = Date.now()) {
		const fail = (error) => ({
			ok: false,
			error
		});
		if (typeof text !== "string" || !text.trim()) return fail("Nothing to import.");
		if (text.length > 20971520) return fail("This is too large to import (over 20 MB).");
		if (countJsonValues(text, 1e6) > 1e6) return fail("This has too many entries.");
		let data;
		try {
			data = JSON.parse(text);
		} catch {
			return fail("This is not a Favorite Pages export.");
		}
		if (!isPlainObject(data) || data.schema_version !== 1 || !Array.isArray(data.pages)) return fail("This is not a Favorite Pages export.");
		if (data.pages.length > 5e4) return fail("This has too many entries.");
		if (data.pages.filter((raw) => isPlainObject(raw) && (raw.deletedAt === void 0 || raw.deletedAt === null)).length > 1e4) return fail(`This has more than ${ENTRY_LIMIT.toLocaleString("en")} pages, the most Favorite Pages keeps.`);
		const mode = data.kind === "sync" && data.user_id === user.id ? "sync" : "add";
		const pages = [];
		const invalid = {};
		const seen = new Set();
		for (const raw of data.pages) {
			const { ok, page, reason } = readImportedPage(raw, mode, now);
			let why = ok ? null : reason;
			if (page && (seen.has(page.url) || page.id && seen.has(page.id))) why = "duplicate";
			if (why) invalid[why] = (invalid[why] || 0) + 1;
			else if (page) {
				seen.add(page.url);
				if (page.id) seen.add(page.id);
				pages.push(page);
			}
		}
		return {
			ok: true,
			mode,
			userName: typeof data.user_name === "string" ? cleanText(data.user_name, 64, false) : "",
			pages,
			invalid
		};
	}
	function readImportFile(file) {
		if (file.size > 20971520) return Promise.reject(new Error("This file is too large (over 20 MB)."));
		if (file.text) return file.text();
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result));
			reader.onerror = () => reject(reader.error);
			reader.readAsText(file);
		});
	}
	async function getSettings() {
		const row = await withStore(STORE_SETTINGS, "readonly", (store) => requestToPromise(store.get(SETTINGS_KEY)));
		return readSettings(row ? row.value : null);
	}
	function readSettings(stored) {
		const row = isPlainObject(stored) ? stored : {};
		const knownSort = SORT_MODES.some(({ value }) => value === row.defaultSort);
		const knownDir = ["asc", "desc"].includes(row.defaultSortDir);
		return {
			defaultSort: knownSort ? row.defaultSort : DEFAULT_SETTINGS.defaultSort,
			defaultSortDir: knownDir ? row.defaultSortDir : DEFAULT_SETTINGS.defaultSortDir,
			showMemoBand: flag(row.showMemoBand, DEFAULT_SETTINGS.showMemoBand),
			showTagFlags: flag(row.showTagFlags, DEFAULT_SETTINGS.showTagFlags),
			quickSave: flag(row.quickSave, DEFAULT_SETTINGS.quickSave),
			openLatest: flag(row.openLatest, DEFAULT_SETTINGS.openLatest),
			newFirst: flag(row.newFirst, DEFAULT_SETTINGS.newFirst),
			confirmRemove: flag(row.confirmRemove, DEFAULT_SETTINGS.confirmRemove),
			pageSize: PAGE_SIZES.includes(row.pageSize) ? row.pageSize : DEFAULT_SETTINGS.pageSize
		};
	}
	function flag(value, fallback) {
		return typeof value === "boolean" ? value : fallback;
	}
	function saveSettings(partial) {
		return withStore(STORE_SETTINGS, "readwrite", async (store) => {
			const row = await requestToPromise(store.get(SETTINGS_KEY));
			const next = readSettings({
				...row && isPlainObject(row.value) ? row.value : {},
				...partial
			});
			await requestToPromise(store.put({
				key: SETTINGS_KEY,
				value: {
					defaultSort: next.defaultSort,
					defaultSortDir: next.defaultSortDir,
					showMemoBand: next.showMemoBand,
					showTagFlags: next.showTagFlags,
					quickSave: next.quickSave,
					openLatest: next.openLatest,
					newFirst: next.newFirst,
					confirmRemove: next.confirmRemove,
					pageSize: next.pageSize
				}
			}));
			return next;
		});
	}
	function dailyCheckKey(userId, kind) {
		return `${kind}CheckedAt:${userId}`;
	}
	function claimDailyCheck(userId, kind, now) {
		const key = dailyCheckKey(userId, kind);
		return withStore(STORE_SETTINGS, "readwrite", async (store) => {
			const row = await requestToPromise(store.get(key));
			const last = row && Number.isFinite(row.value) ? row.value : 0;
			if (last <= now && now - last < 864e5) return null;
			await requestToPromise(store.put({
				key,
				value: now
			}));
			return last;
		});
	}
	async function restoreDailyCheckTime(userId, kind, time) {
		await withStore(STORE_SETTINGS, "readwrite", (store) => requestToPromise(store.put({
			key: dailyCheckKey(userId, kind),
			value: time
		})));
	}
	var NO_SYNC = {
		claimedAt: 0,
		triedAt: 0,
		syncedAt: 0,
		hash: "",
		changes: 0,
		syncedChanges: 0,
		fileVersion: "",
		error: "",
		fails: 0,
		retryAt: 0
	};
	var syncKey = (userId) => `sync:${userId}`;
	function readSyncRow(value) {
		const row = isPlainObject(value) ? value : {};
		const number = (name) => Number.isFinite(row[name]) ? row[name] : 0;
		const text = (name) => typeof row[name] === "string" ? row[name] : "";
		return {
			claimedAt: number("claimedAt"),
			triedAt: number("triedAt"),
			syncedAt: number("syncedAt"),
			hash: text("hash"),
			changes: number("changes"),
			syncedChanges: number("syncedChanges"),
			fileVersion: text("fileVersion"),
			error: text("error"),
			fails: number("fails"),
			retryAt: number("retryAt")
		};
	}
	async function readSyncState(userId) {
		const row = await withStore(STORE_SETTINGS, "readonly", (store) => requestToPromise(store.get(syncKey(userId))));
		return row ? readSyncRow(row.value) : { ...NO_SYNC };
	}
	function claimSync(userId, now, due) {
		return withStore(STORE_SETTINGS, "readwrite", async (store) => {
			const row = await requestToPromise(store.get(syncKey(userId)));
			const state = row ? readSyncRow(row.value) : { ...NO_SYNC };
			if (state.claimedAt && state.claimedAt <= now && now - state.claimedAt < 12e4) return "busy";
			if (state.retryAt > now && state.retryAt - now <= 36e5 || !due(state)) return "not due";
			await requestToPromise(store.put({
				key: syncKey(userId),
				value: {
					...state,
					claimedAt: now,
					triedAt: now
				}
			}));
			return state;
		});
	}
	function renewSyncClaim(userId, claimedAt, now) {
		return withStore(STORE_SETTINGS, "readwrite", async (store) => {
			const row = await requestToPromise(store.get(syncKey(userId)));
			if (!row || readSyncRow(row.value).claimedAt !== claimedAt) return false;
			await requestToPromise(store.put({
				key: syncKey(userId),
				value: {
					...row.value,
					claimedAt: now
				}
			}));
			return true;
		});
	}
	function finishSync(userId, result) {
		return withStore(STORE_SETTINGS, "readwrite", async (store) => {
			const row = await requestToPromise(store.get(syncKey(userId)));
			const state = row ? readSyncRow(row.value) : { ...NO_SYNC };
			await requestToPromise(store.put({
				key: syncKey(userId),
				value: {
					...state,
					retryAt: 0,
					fails: result.error ? state.fails + 1 : 0,
					...result,
					claimedAt: 0
				}
			}));
		});
	}
	function noteListChange(userId) {
		return withStore(STORE_SETTINGS, "readwrite", async (store) => {
			const row = await requestToPromise(store.get(syncKey(userId)));
			const state = row ? readSyncRow(row.value) : { ...NO_SYNC };
			await requestToPromise(store.put({
				key: syncKey(userId),
				value: {
					...state,
					changes: state.changes + 1
				}
			}));
		});
	}
	function forgetSyncState(userId) {
		return withStore(STORE_SETTINGS, "readwrite", async (store) => {
			await requestToPromise(store.delete(syncKey(userId)));
		});
	}
	var hintKey = (userId) => `${SYNC_HINT_KEY}:${userId}`;
	async function isSyncHintDismissed(userId) {
		return (await withStore(STORE_SETTINGS, "readonly", (store) => requestToPromise(store.get(hintKey(userId)))))?.value === true;
	}
	function dismissSyncHint(userId) {
		return withStore(STORE_SETTINGS, "readwrite", async (store) => {
			await requestToPromise(store.put({
				key: hintKey(userId),
				value: true
			}));
		});
	}
	var _GM_deleteValue = (() => typeof GM_deleteValue != "undefined" ? GM_deleteValue : void 0)();
	var _GM_getValue = (() => typeof GM_getValue != "undefined" ? GM_getValue : void 0)();
	var _GM_setValue = (() => typeof GM_setValue != "undefined" ? GM_setValue : void 0)();
	var _GM_xmlhttpRequest = (() => typeof GM_xmlhttpRequest != "undefined" ? GM_xmlhttpRequest : void 0)();
	var TOKEN_SHAPE = /^(?:gh[oprsu]_|github_pat_)\w{4,244}$/;
	function isTokenShaped(text) {
		return TOKEN_SHAPE.test(text);
	}
	function isSyncAllowed() {
		return location.protocol === "https:";
	}
	function readConnection() {
		return isSyncAllowed() ? storedConnection() : null;
	}
	function storedConnection() {
		if (typeof _GM_getValue !== "function") return null;
		const value = _GM_getValue(SYNC_CONNECTION_VALUE, null);
		if (!value || typeof value !== "object") return null;
		const { token, accounts, login, gitHubId, expiresAt } = value;
		if (typeof token !== "string" || !isTokenShaped(token)) return null;
		if (!Number.isSafeInteger(gitHubId) || gitHubId <= 0) return null;
		return {
			token,
			gitHubId,
			accounts: Array.isArray(accounts) ? accounts.filter((id) => Number.isSafeInteger(id) && id > 0) : [],
			login: typeof login === "string" ? login.slice(0, 100) : "",
			expiresAt: typeof expiresAt === "number" && Number.isFinite(expiresAt) ? expiresAt : 0
		};
	}
	function saveConnection(connection) {
		_GM_setValue(SYNC_CONNECTION_VALUE, {
			token: connection.token,
			accounts: [...new Set(connection.accounts)],
			login: connection.login ?? "",
			gitHubId: connection.gitHubId,
			expiresAt: connection.expiresAt ?? 0
		});
	}
	function forgetConnection() {
		_GM_deleteValue(SYNC_CONNECTION_VALUE);
	}
	function tombstoneTtl(userId) {
		return storedConnection()?.accounts.includes(userId) ? SYNC_TOMBSTONE_TTL_MS : TOMBSTONE_TTL_MS;
	}
	function syncTokenFor(userId) {
		return syncAccessFor(userId)?.token ?? null;
	}
	function syncAccessFor(userId) {
		const connection = readConnection();
		return connection?.accounts.includes(userId) ? {
			token: connection.token,
			owner: connection.gitHubId
		} : null;
	}
	function hotkeyKeys(hotkey) {
		const kbd = (text) => makeElement("kbd", {
			className: "key",
			text
		});
		const key = kbd(hotkey.code.replace(/^(?:Key|Digit)/, "").toLowerCase());
		return hotkey.shiftKey ? [
			kbd("shift"),
			"+",
			key
		] : [key];
	}
	function formatHotkey(hotkey) {
		const key = hotkey.code.replace(/^(?:Key|Digit)/, "");
		return hotkey.shiftKey ? `Shift+${key}` : key;
	}
	function matchesHotkey(event, hotkey) {
		return Boolean(hotkey) && event.code === hotkey.code && event.shiftKey === hotkey.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;
	}
	function isTypingTarget(target) {
		return target instanceof Element && (target.isContentEditable || target.closest("input, textarea, select") !== null);
	}
	function isHotkeyEvent(event) {
		return !event.repeat && !event.isComposing && !event.defaultPrevented && !isTypingTarget(event.target) && !isOverlayOpen() && !document.querySelector(".ui-widget-overlay");
	}
	function getCurrentUser() {
		const data = document.body ? document.body.dataset : null;
		const id = Number(data && data.currentUserId);
		if (!Number.isSafeInteger(id) || id <= 0) return null;
		return {
			id,
			name: data.currentUserName || "",
			showDeletedPosts: data.currentUserShowDeletedPosts === "true",
			isApprover: data.currentUserIsApprover === "true"
		};
	}
	var lastId = 0;
	function askToConfirm({ text, detail, confirm, cancel = "Cancel", danger = false, askAgain = false }) {
		ensureStyles();
		const id = `pfp-confirm-${++lastId}`;
		const returnFocus = document.activeElement;
		return new Promise((resolve) => {
			const box = askAgain ? makeElement("input", {
				type: "checkbox",
				name: "dontAsk"
			}) : null;
			const yes = makeElement("button", {
				type: "submit",
				className: danger ? "button-danger" : "button-primary",
				text: confirm
			});
			const form = makeElement("form", {
				className: "pfp-dialog pfp-confirm",
				role: "alertdialog",
				"aria-modal": "true",
				"aria-labelledby": `${id}-text`,
				"aria-describedby": detail ? `${id}-detail` : null,
				tabindex: -1,
				novalidate: true,
				onsubmit: (event) => {
					event.preventDefault();
					close(true);
				},
				onkeydown: (event) => {
					event.stopPropagation();
					if (event.isComposing) return;
					if (event.key === "Escape") {
						event.preventDefault();
						close(false);
					} else if (event.key === "Tab") trapFocus(event, form);
				}
			}, [
				makeElement("p", {
					id: `${id}-text`,
					className: "pfp-confirm-text",
					text
				}),
				detail ? makeElement("p", {
					id: `${id}-detail`,
					className: "pfp-confirm-detail",
					text: detail
				}) : null,
				box ? makeElement("label", { className: "pfp-check" }, [box, makeElement("span", { text: "Don't ask again" })]) : null,
				makeElement("div", { className: "pfp-dialog-buttons" }, [yes, makeElement("button", {
					type: "button",
					text: cancel,
					onclick: () => close(false)
				})])
			]);
			let pressedBackdrop = false;
			const overlay = makeElement("div", {
				id,
				className: "pfp-overlay pfp-confirm-overlay",
				onpointerdown: (event) => {
					pressedBackdrop = event.target === overlay;
				},
				onclick: (event) => {
					if (pressedBackdrop && event.target === overlay && !tooSoon(event)) close(false);
				}
			}, [form]);
			const tooSoon = holdEarlyPresses(overlay);
			const leave = () => close(false);
			let stopFitting = () => {};
			let stopKeys = () => {};
			function close(confirmed) {
				if (!isShown$1(overlay)) return;
				stopFitting();
				stopKeys();
				overlayClosers.delete(leave);
				hideOverlay(overlay);
				if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
				resolve({
					confirmed,
					dontAsk: confirmed && Boolean(box?.checked)
				});
			}
			overlayClosers.add(leave);
			keepTouches(overlay);
			showOverlay(overlay);
			stopFitting = fitToVisualViewport(overlay);
			stopKeys = holdKeys(overlay, leave);
			yes.focus();
		});
	}
	var GitHubError = class extends Error {
		failure;
		status;
		extra;
		constructor(failure, status, detail = "", extra = {}) {
			super(`GitHub ${failure}${status ? ` (${status})` : ""}${detail ? `: ${detail}` : ""}`);
			this.failure = failure;
			this.status = status;
			this.extra = extra;
			this.name = "GitHubError";
		}
	};
	function parseHeaders(block) {
		const headers = new Map();
		for (const line of block.split(/\r?\n/)) {
			const at = line.indexOf(":");
			if (at > 0) headers.set(line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim());
		}
		return headers;
	}
	function sameOrigin(a, b) {
		try {
			return new URL(a).origin === new URL(b).origin;
		} catch {
			return false;
		}
	}
	function request(method, url, headers = {}, body) {
		return new Promise((resolve, reject) => {
			_GM_xmlhttpRequest({
				method,
				url,
				headers: {
					"Cache-Control": "no-cache",
					...headers
				},
				data: body,
				anonymous: true,
				nocache: true,
				redirect: "error",
				timeout: GITHUB_TIMEOUT_MS,
				onload: (response) => {
					if (response.finalUrl && !sameOrigin(response.finalUrl, url)) {
						reject(new GitHubError("network", 0, "redirected"));
						return;
					}
					resolve({
						status: response.status,
						text: response.responseText ?? "",
						headers: parseHeaders(response.responseHeaders ?? "")
					});
				},
				onerror: () => reject(new GitHubError("network", 0)),
				ontimeout: () => reject(new GitHubError("network", 0, "timed out")),
				onabort: () => reject(new GitHubError("network", 0, "aborted"))
			});
		});
	}
	var TOKEN_PATTERN = /\b(?:gh[oprsu]_|github_pat_)\w+/g;
	function messageOf(answer) {
		try {
			const body = JSON.parse(answer.text);
			return typeof body.message === "string" ? body.message.slice(0, 200).replace(TOKEN_PATTERN, "[token]") : "";
		} catch {
			return "";
		}
	}
	function failureOf(answer, now = Date.now()) {
		const { status, headers } = answer;
		const detail = messageOf(answer);
		if (status === 403 || status === 429) {
			const retryAfter = Number(headers.get("retry-after"));
			if (retryAfter > 0) return new GitHubError("rate", status, detail, { retryAt: now + retryAfter * 1e3 });
			if (headers.get("x-ratelimit-remaining") === "0") {
				const reset = Number(headers.get("x-ratelimit-reset"));
				return new GitHubError("rate", status, detail, { retryAt: reset > 0 ? reset * 1e3 : now + 6e4 });
			}
			if (status === 429 || /rate limit/i.test(detail)) return new GitHubError("rate", status, detail, { retryAt: now + 6e4 });
			const permission = headers.get("x-accepted-github-permissions");
			return new GitHubError("permission", status, detail, permission ? { permission } : {});
		}
		if (status === 401) return new GitHubError("auth", status, detail);
		if (status === 404) return new GitHubError("missing", status, detail);
		if (status >= 500) return new GitHubError("server", status, detail);
		return new GitHubError("invalid", status, detail);
	}
	async function callApi(token, method, path, body, headers = {}) {
		const answer = await request(method, `${GITHUB_API}${path}`, {
			Accept: "application/vnd.github+json",
			Authorization: `Bearer ${token}`,
			"X-GitHub-Api-Version": GITHUB_API_VERSION,
			...body === void 0 ? {} : { "Content-Type": "application/json" },
			...headers
		}, body === void 0 ? void 0 : JSON.stringify(body));
		if (answer.status < 300 || answer.status === 304) return answer;
		throw failureOf(answer);
	}
	function jsonOf(answer) {
		try {
			return JSON.parse(answer.text);
		} catch {
			throw new GitHubError("invalid", answer.status, "not JSON");
		}
	}
	function isOwnSecret(gist, ownerId) {
		return ownerId > 0 && gist.ownerId === ownerId && gist.secret && !gist.fork;
	}
	function accountId(user) {
		const id = user?.id;
		return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : 0;
	}
	var timeOf = (value) => typeof value === "string" ? Date.parse(value) || 0 : 0;
	function gistFields(body) {
		const raw = body ?? {};
		if (typeof raw.id !== "string" || !raw.id) throw new GitHubError("invalid", 200, "no Gist id");
		const ownerId = accountId(raw.owner);
		const history = Array.isArray(raw.history) ? raw.history : [];
		return {
			ownerId,
			secret: raw.public === false,
			fork: Boolean(raw.fork_of) || history.some((version) => {
				const author = accountId(version?.user);
				return author !== 0 && author !== ownerId;
			}),
			id: raw.id,
			description: typeof raw.description === "string" ? raw.description : "",
			createdAt: timeOf(raw.created_at),
			updatedAt: timeOf(raw.updated_at),
			files: raw.files && typeof raw.files === "object" ? raw.files : {}
		};
	}
	async function readRaw(rawUrl) {
		const url = typeof rawUrl === "string" ? rawUrl : "";
		if (!url.startsWith(`https://gist.githubusercontent.com/`)) throw new GitHubError("invalid", 200, "unexpected raw_url");
		const answer = await request("GET", url);
		if (answer.status === 200) return answer.text;
		if (answer.status === 429) {
			const wait = Number(answer.headers.get("retry-after"));
			throw new GitHubError("rate", 429, "raw file", { retryAt: Date.now() + (wait > 0 ? wait : 60) * 1e3 });
		}
		throw new GitHubError("server", answer.status, "raw file");
	}
	async function createGist(token, description, files) {
		const { id, createdAt } = gistFields(jsonOf(await callApi(token, "POST", "/gists", {
			description,
			public: false,
			files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, { content }]))
		})));
		return {
			id,
			createdAt
		};
	}
	async function readGist(token, id, etag = "", whole) {
		const answer = await callApi(token, "GET", `/gists/${encodeURIComponent(id)}`, void 0, etag ? { "If-None-Match": etag } : {});
		if (answer.status === 304) return null;
		const fields = gistFields(jsonOf(answer));
		const files = new Map();
		for (const [name, file] of Object.entries(fields.files)) if (file.truncated === true) {
			if (whole && !whole.includes(name)) continue;
			files.set(name, await readRaw(file.raw_url));
		} else files.set(name, typeof file.content === "string" ? file.content : "");
		return {
			id: fields.id,
			description: fields.description,
			createdAt: fields.createdAt,
			updatedAt: fields.updatedAt,
			files,
			etag: answer.headers.get("etag") ?? "",
			ownerId: fields.ownerId,
			secret: fields.secret,
			fork: fields.fork
		};
	}
	async function writeGistFiles(token, id, files) {
		return { updatedAt: gistFields(jsonOf(await callApi(token, "PATCH", `/gists/${encodeURIComponent(id)}`, { files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, content === null ? null : { content }])) }))).updatedAt };
	}
	async function deleteGist(token, id) {
		try {
			await callApi(token, "DELETE", `/gists/${encodeURIComponent(id)}`);
		} catch (err) {
			if (!(err instanceof GitHubError && err.failure === "missing")) throw err;
		}
	}
	async function findGistsWithFile(token, fileName) {
		const found = [];
		for (let page = 1; page <= 30; page++) {
			const answer = await callApi(token, "GET", `/gists?per_page=100&page=${page}`);
			const list = jsonOf(answer);
			if (!Array.isArray(list)) throw new GitHubError("invalid", answer.status, "not a list");
			for (const item of list) {
				const fields = gistFields(item);
				const fileNames = Object.keys(fields.files);
				if (fileNames.includes(fileName)) found.push({
					id: fields.id,
					description: fields.description,
					createdAt: fields.createdAt,
					fileNames,
					ownerId: fields.ownerId,
					secret: fields.secret
				});
			}
			if (!/<[^>]*>;\s*rel="next"/.test(answer.headers.get("link") ?? "") || list.length < 100) break;
		}
		return found.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
	}
	function gistFileStore(token, gistId, fileName) {
		const name = `${fileName} `;
		return {
			async read(since = "") {
				const gist = await readGist(token, gistId, since.startsWith(name) ? since.slice(name.length) : "", [fileName]);
				if (!gist) return "unchanged";
				return {
					text: gist.files.get(fileName) ?? null,
					version: gist.etag ? name + gist.etag : ""
				};
			},
			async write(text) {
				await writeGistFiles(token, gistId, { [fileName]: text });
			}
		};
	}
	var SYNC_FORMAT = "pfp-sync";
	var SyncFileError = class extends Error {
		problem;
		constructor(problem) {
			super(`Synced file: ${problem}`);
			this.problem = problem;
			this.name = "SyncFileError";
		}
	};
	var KEY_ID_PATTERN = /^[0-9a-f]{16}$/;
	var SECRET_BYTES = 32;
	var IV_BYTES = 12;
	var encoder = new TextEncoder();
	function toBase64(bytes) {
		let text = "";
		for (let at = 0; at < bytes.length; at += 32768) text += String.fromCharCode(...bytes.subarray(at, at + 32768));
		return btoa(text);
	}
	function fromBase64(text) {
		let binary;
		try {
			binary = atob(text);
		} catch {
			return null;
		}
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
		return bytes;
	}
	var toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
	async function digest(text) {
		return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))));
	}
	function randomHex(bytes) {
		return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
	}
	function newSecret() {
		return {
			keyId: randomHex(8),
			secret: toBase64(crypto.getRandomValues(new Uint8Array(SECRET_BYTES)))
		};
	}
	function isSecret(value) {
		return typeof value.keyId === "string" && KEY_ID_PATTERN.test(value.keyId) && typeof value.secret === "string" && fromBase64(value.secret)?.length === SECRET_BYTES;
	}
	async function derive(key, purpose, algorithm, usages) {
		const base = await crypto.subtle.importKey("raw", fromBase64(key.secret), "HKDF", false, ["deriveKey"]);
		return crypto.subtle.deriveKey({
			name: "HKDF",
			hash: "SHA-256",
			salt: new Uint8Array(0),
			info: encoder.encode(`${SYNC_FORMAT}/1 ${purpose}`)
		}, base, algorithm, false, usages);
	}
	async function dataFileName(key, userId) {
		const hmac = await derive(key, "file name", {
			name: "HMAC",
			hash: "SHA-256"
		}, ["sign"]);
		const mac = await crypto.subtle.sign("HMAC", hmac, encoder.encode(`account ${userId}`));
		return `pfp-${toHex(new Uint8Array(mac).subarray(0, 16))}.json`;
	}
	async function pipe(bytes, stream, limit) {
		const writer = stream.writable.getWriter();
		const writing = writer.write(bytes).then(() => writer.close());
		writing.catch(() => {});
		const reader = stream.readable.getReader();
		const chunks = [];
		let total = 0;
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				total += value.length;
				if (total > limit) {
					await reader.cancel();
					throw new SyncFileError("corrupt");
				}
				chunks.push(value);
			}
			await writing;
		} catch (err) {
			if (err instanceof SyncFileError) throw err;
			throw new SyncFileError("corrupt");
		}
		const out = new Uint8Array(total);
		let at = 0;
		for (const chunk of chunks) {
			out.set(chunk, at);
			at += chunk.length;
		}
		return out;
	}
	var boundTo = (keyId, userId) => encoder.encode(`${SYNC_FORMAT}/1/${keyId}/${userId}`);
	async function seal(key, userId, text) {
		const packed = await pipe(encoder.encode(text), new CompressionStream("gzip"), 1e400);
		const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
		const aes = await derive(key, "aes-gcm", {
			name: "AES-GCM",
			length: 256
		}, ["encrypt", "decrypt"]);
		const sealed = new Uint8Array(await crypto.subtle.encrypt({
			name: "AES-GCM",
			iv,
			additionalData: boundTo(key.keyId, userId)
		}, aes, packed));
		const data = new Uint8Array(IV_BYTES + sealed.length);
		data.set(iv);
		data.set(sealed, IV_BYTES);
		const file = {
			format: SYNC_FORMAT,
			version: 1,
			keyId: key.keyId,
			data: toBase64(data)
		};
		return JSON.stringify(file);
	}
	function sealedFields(text) {
		let file;
		try {
			file = JSON.parse(text) ?? {};
		} catch {
			throw new SyncFileError("format");
		}
		if (file.format !== "pfp-sync" || typeof file.version !== "number") throw new SyncFileError("format");
		if (file.version !== 1) throw new SyncFileError(file.version > 1 ? "version" : "format");
		if (typeof file.keyId !== "string" || typeof file.data !== "string") throw new SyncFileError("format");
		return file;
	}
	async function unseal(key, userId, text) {
		const file = sealedFields(text);
		if (file.keyId !== key.keyId) throw new SyncFileError("key");
		const data = fromBase64(file.data);
		if (!data || data.length <= IV_BYTES) throw new SyncFileError("corrupt");
		const aes = await derive(key, "aes-gcm", {
			name: "AES-GCM",
			length: 256
		}, ["encrypt", "decrypt"]);
		let packed;
		try {
			packed = new Uint8Array(await crypto.subtle.decrypt({
				name: "AES-GCM",
				iv: data.subarray(0, IV_BYTES),
				additionalData: boundTo(key.keyId, userId)
			}, aes, data.subarray(IV_BYTES)));
		} catch {
			throw new SyncFileError("corrupt");
		}
		const bytes = await pipe(packed, new DecompressionStream("gzip"), IMPORT_MAX_CHARS * 4);
		try {
			return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
		} catch {
			throw new SyncFileError("corrupt");
		}
	}
	var KEY_FORMAT = "pfp-sync-key";
	var KEY_VERSION = 1;
	var GIST_ID_PATTERN = /^[0-9A-Za-z]{1,64}$/;
	var TAG_PATTERN = /^[0-9a-f]{16}$/;
	var TAG_BYTES = 8;
	var tagFile = (tag) => `${SYNC_DATA_TAG_PREFIX}${tag}.md`;
	var KEY_NOTE = "Danbooru Personal Favorite Pages' sync key. With it, the synced list in your other secret Gist can be read: never share this Gist or its link.";
	var DATA_README = `# Danbooru Personal Favorite Pages: synced list

This secret Gist holds the Personal Favorite Pages userscript's synced
lists, one encrypted file for each Danbooru account. The key that opens
them is in another secret Gist of yours (${SYNC_KEY_FILE}).

The script reads and writes these files: do not edit, rename or remove
them (this one included: the script finds this Gist by its name), and do
not share this Gist or its link. Sync is turned off in the script's Help
& Settings.
`;
	function keyFileText(secret, tag) {
		return `${JSON.stringify({
			format: KEY_FORMAT,
			version: KEY_VERSION,
			keyId: secret.keyId,
			secret: secret.secret,
			tag,
			note: KEY_NOTE
		}, null, 2)}\n`;
	}
	function parseKeyFile(text) {
		let file;
		try {
			file = JSON.parse(text) ?? {};
		} catch {
			throw new SyncFileError("format");
		}
		if (file.format !== KEY_FORMAT || typeof file.version !== "number") throw new SyncFileError("format");
		if (file.version > KEY_VERSION) throw new SyncFileError("version");
		if (file.version !== KEY_VERSION || !isSecret(file) || typeof file.tag !== "string" || !TAG_PATTERN.test(file.tag)) throw new SyncFileError("format");
		return {
			keyId: file.keyId,
			secret: file.secret,
			tag: file.tag
		};
	}
	async function readKeyGist(access, keyGistId, etag = "") {
		let gist;
		try {
			gist = await readGist(access.token, keyGistId, etag, [SYNC_KEY_FILE]);
		} catch (err) {
			if (err instanceof GitHubError && err.failure === "missing") return null;
			throw err;
		}
		if (!gist) return "unchanged";
		const text = gist.files.get(SYNC_KEY_FILE);
		if (text === void 0 || !isOwnSecret(gist, access.owner)) return null;
		return {
			...parseKeyFile(text),
			keyGistId: gist.id,
			etag: gist.etag
		};
	}
	async function checkKey(access, key) {
		const now = await readKeyGist(access, key.keyGistId, key.etag);
		if (now === "unchanged") return {
			state: "same",
			key
		};
		if (!now) return { state: "gone" };
		const sameTag = now.tag === key.tag;
		return {
			state: sameTag && now.keyId === key.keyId && now.secret === key.secret ? "same" : "changed",
			key: {
				...now,
				dataGistId: sameTag ? key.dataGistId : ""
			}
		};
	}
	async function findDataGists(access, tag) {
		const found = [];
		const fileName = tagFile(tag);
		for (const summary of await findGistsWithFile(access.token, fileName)) {
			if (!isOwnSecret(summary, access.owner)) continue;
			const gist = await readGist(access.token, summary.id, "", [fileName]).catch((err) => {
				if (err instanceof GitHubError && err.failure === "missing") return null;
				throw err;
			});
			if (gist && isOwnSecret(gist, access.owner) && gist.files.has(fileName)) found.push(gist.id);
		}
		return found;
	}
	async function findKey(access) {
		let found = null;
		const summaries = await findGistsWithFile(access.token, SYNC_KEY_FILE);
		for (const summary of summaries) {
			if (!isOwnSecret(summary, access.owner)) continue;
			let key;
			try {
				key = await readKeyGist(access, summary.id);
			} catch (err) {
				if (err instanceof SyncFileError && err.problem === "format") continue;
				throw err;
			}
			if (!key || key === "unchanged") continue;
			if (!found) found = key;
			else {
				if (key.tag !== found.tag) for (const id of await findDataGists(access, key.tag)) await deleteGist(access.token, id);
				await deleteGist(access.token, key.keyGistId);
			}
		}
		return found ? {
			...found,
			dataGistId: ""
		} : null;
	}
	async function createDataGist(access, tag) {
		return (await createGist(access.token, SYNC_DATA_GIST_DESCRIPTION, { [tagFile(tag)]: DATA_README })).id;
	}
	async function createKey(access) {
		const secret = newSecret();
		const tag = randomHex(TAG_BYTES);
		const dataGistId = await createDataGist(access, tag);
		const dropOwn = async (ids) => {
			for (const id of ids) await deleteGist(access.token, id).catch(() => {});
		};
		let keyGist;
		try {
			keyGist = await createGist(access.token, SYNC_KEY_GIST_DESCRIPTION, { [SYNC_KEY_FILE]: keyFileText(secret, tag) });
		} catch (err) {
			await dropOwn([dataGistId]);
			throw err;
		}
		const found = await findKey(access);
		if (found && found.keyGistId !== keyGist.id) {
			await dropOwn([keyGist.id, dataGistId]);
			return {
				key: found,
				made: false
			};
		}
		return {
			key: {
				...secret,
				tag,
				keyGistId: keyGist.id,
				etag: "",
				...found,
				dataGistId
			},
			made: true
		};
	}
	async function setUpKey(access) {
		const found = await findKey(access);
		return found ? {
			key: found,
			made: false
		} : createKey(access);
	}
	async function startAfresh(access, old) {
		await deleteDataGists(access, old.tag).catch(() => {});
		return setUpKey(access);
	}
	async function deleteDataGists(access, tag) {
		for (const id of await findDataGists(access, tag)) await deleteGist(access.token, id);
	}
	async function locateDataGist(access, key) {
		const before = await checkKey(access, {
			...key,
			etag: ""
		});
		if (before.state === "gone") return null;
		const [found] = await findDataGists(access, before.key.tag);
		if (found) return {
			...before.key,
			dataGistId: found
		};
		const tag = randomHex(TAG_BYTES);
		const made = await createDataGist(access, tag);
		let after;
		try {
			await writeGistFiles(access.token, key.keyGistId, { [SYNC_KEY_FILE]: keyFileText(before.key, tag) });
			after = await checkKey(access, {
				...before.key,
				tag,
				etag: ""
			});
		} catch (err) {
			await deleteGist(access.token, made).catch(() => {});
			if (err instanceof GitHubError && err.failure === "missing") return null;
			throw err;
		}
		if (after.state === "same") return {
			...after.key,
			dataGistId: made
		};
		await deleteGist(access.token, made).catch(() => {});
		if (after.state === "gone") return null;
		const [theirs] = await findDataGists(access, after.key.tag);
		if (!theirs) throw new GitHubError("missing", 404, "data Gist");
		return {
			...after.key,
			dataGistId: theirs
		};
	}
	function readLocalKey() {
		const value = _GM_getValue(SYNC_KEY_VALUE, null);
		if (!value || typeof value !== "object") return null;
		const copy = value;
		const isId = (id) => typeof id === "string" && GIST_ID_PATTERN.test(id);
		if (!isSecret(copy) || typeof copy.tag !== "string" || !TAG_PATTERN.test(copy.tag) || !isId(copy.keyGistId) || !(copy.dataGistId === "" || isId(copy.dataGistId)) || typeof copy.etag !== "string") return null;
		return {
			keyId: copy.keyId,
			secret: copy.secret,
			tag: copy.tag,
			keyGistId: copy.keyGistId,
			dataGistId: copy.dataGistId,
			etag: copy.etag
		};
	}
	function saveLocalKey(key) {
		_GM_setValue(SYNC_KEY_VALUE, {
			keyId: key.keyId,
			secret: key.secret,
			tag: key.tag,
			keyGistId: key.keyGistId,
			dataGistId: key.dataGistId,
			etag: key.etag
		});
	}
	function forgetLocalKey() {
		_GM_deleteValue(SYNC_KEY_VALUE);
	}
	var WAITS_FOR_USER = new Set([
		"auth",
		"permission",
		"keyGone",
		"stale"
	]);
	var SyncStop = class extends Error {
		error;
		retryAt;
		constructor(error, retryAt = 0) {
			super(`Sync stopped: ${error}`);
			this.error = error;
			this.retryAt = retryAt;
		}
	};
	async function localList(user) {
		const data = exportData(user, await listAllRecords(user.id), {
			kind: "sync",
			includeMemos: true
		});
		return {
			text: JSON.stringify(data),
			hash: await digest(JSON.stringify(data.pages))
		};
	}
	function sameAsFile(here, file, now) {
		if (!here.ok || here.mode !== "sync") return false;
		const purgedFrom = now - SYNC_TOMBSTONE_TTL_MS + SYNC_PURGE_MARGIN_MS;
		const text = (entries) => JSON.stringify(entries.filter((entry) => entry.deletedAt === null || entry.deletedAt > purgedFrom).map((entry) => entry.watch && (entry.deletedAt !== null || !canHoldWatch(entry.url)) ? {
			...entry,
			watch: false
		} : entry).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
		return text(here.pages) === text(file);
	}
	function retryDelay(fails) {
		return Math.min(SYNC_RETRY_MS * 2 ** (fails - 1), SYNC_BACKOFF_MAX_MS);
	}
	function isSyncDue(state, reason, now) {
		if (reason === "now") return true;
		if (WAITS_FOR_USER.has(state.error)) return false;
		const changed = state.changes !== state.syncedChanges;
		const since = state.triedAt <= now ? now - state.triedAt : 1e400;
		if (state.fails > 0) return (reason === "open" || changed) && since >= retryDelay(state.fails);
		if (reason === "change") return changed;
		return since >= 3e5 || changed && since >= 6e4;
	}
	async function placeOf(access, key, user) {
		const { token } = access;
		if (syncAccessFor(user.id)?.token === token) saveLocalKey(key);
		const fileName = await dataFileName(key, user.id);
		return {
			key,
			store: gistFileStore(token, key.dataGistId, fileName)
		};
	}
	async function freshKey(access, key) {
		const check = await checkKey(access, key);
		if (check.state === "gone") throw new SyncStop("keyGone");
		return check.key;
	}
	function mustBeOn(user, access) {
		if (syncAccessFor(user.id)?.token !== access.token) throw new SyncStop("off");
	}
	async function readFile(access, key, user, since) {
		let current = key;
		for (const last of [false, true]) {
			if (current.dataGistId) {
				const place = await placeOf(access, current, user);
				try {
					return {
						place,
						file: await place.store.read(since)
					};
				} catch (err) {
					if (!(err instanceof GitHubError && err.failure === "missing") || last) throw err;
				}
			}
			mustBeOn(user, access);
			const located = await locateDataGist(access, current);
			if (!located) throw new SyncStop("keyGone");
			current = located;
		}
		throw new GitHubError("missing", 404, "data Gist");
	}
	async function syncClaimed(user, access, key, last, { stale, confirmDrop }) {
		const read = await readFile(access, await freshKey(access, key), user, last.fileVersion);
		const { place } = read;
		let counts = {};
		const now = Date.now();
		let file = null;
		const got = read.file;
		if (got !== "unchanged" && got.text !== null) {
			const parsed = parseImport(await unseal(place.key, user.id, got.text), user, now);
			if (!parsed.ok || parsed.mode !== "sync") throw new SyncStop("unreadable");
			file = parsed.pages;
			const away = last.syncedAt > 0 && Date.now() - last.syncedAt;
			if (away && away > 31536e6 && !stale) throw new SyncStop("stale");
			const inFile = new Set(parsed.pages.flatMap((page) => [page.id, page.url]));
			const lacking = async () => (await listAllRecords(user.id)).filter((record) => isActive(record) && record.updatedAt <= last.syncedAt && !inFile.has(record.id) && !inFile.has(record.url));
			let dropping = new Set();
			if (stale === "drop") {
				const gone = await lacking();
				if (gone.length && confirmDrop && !await confirmDrop(gone)) throw new SyncStop("stale");
				dropping = new Set(gone.map((record) => record.id));
			}
			counts = await applyImport(user, parsed, {
				includeMemos: true,
				skip: new Set()
			});
			if (dropping.size) {
				const gone = (await lacking()).filter((record) => dropping.has(record.id));
				counts.removed = (counts.removed ?? 0) + await deletePages(user.id, gone.map((record) => record.id));
			}
			if ((counts.added ?? 0) + (counts.updated ?? 0) + (counts.removed ?? 0)) notifyPagesChanged();
			if ((counts.added ?? 0) + (counts.updated ?? 0)) runAll(syncArrivals);
		}
		await purgeTombstones(user.id, SYNC_TOMBSTONE_TTL_MS);
		const { changes } = await readSyncState(user.id);
		const local = await localList(user);
		const left = {
			hash: local.hash,
			syncedChanges: changes
		};
		let readable = null;
		const readBack = () => readable ??= parseImport(local.text, user, now);
		if (got === "unchanged" ? local.hash === last.hash : file !== null && sameAsFile(readBack(), file, now)) {
			const fileVersion = got === "unchanged" ? last.fileVersion : got.version;
			return {
				wrote: false,
				counts,
				...left,
				fileVersion
			};
		}
		const back = readBack();
		if (!back.ok || back.mode !== "sync") throw new SyncStop("tooBig");
		const sealed = await seal(place.key, user.id, local.text);
		if (sealed.length > 9437184) throw new SyncStop("tooBig");
		mustBeOn(user, access);
		await place.store.write(sealed);
		return {
			wrote: true,
			counts,
			...left,
			fileVersion: ""
		};
	}
	function stopOf(err) {
		if (err instanceof SyncStop) return err;
		if (err instanceof GitHubError) return new SyncStop(err.failure, err.extra.retryAt ?? 0);
		if (err instanceof SyncFileError) return new SyncStop(err.problem);
		if (err instanceof Error && err.message === "list full") return new SyncStop("full");
		console.warn(LOG_PREFIX, "sync failed", err);
		return new SyncStop("error");
	}
	async function syncAccount(user, reason, options = {}) {
		const access = syncAccessFor(user.id);
		const key = readLocalKey();
		if (!access || !key) return { state: "off" };
		let claimedAt = Date.now();
		const claimed = await claimSync(user.id, claimedAt, (state) => isSyncDue(state, reason, Date.now()));
		if (claimed === "busy") return {
			state: "skipped",
			why: claimed
		};
		if (claimed === "not due") {
			const retryAt = reason === "now" ? (await readSyncState(user.id)).retryAt : 0;
			return {
				state: "skipped",
				why: claimed,
				...retryAt ? { retryAt } : {}
			};
		}
		const beat = window.setInterval(() => {
			const at = Date.now();
			renewSyncClaim(user.id, claimedAt, at).then((renewed) => {
				if (renewed) claimedAt = at;
			}, () => {});
		}, SYNC_LEASE_MS / 4);
		let outcome;
		let result;
		try {
			const { wrote, counts, ...left } = await syncClaimed(user, access, key, claimed, options);
			result = {
				...left,
				syncedAt: Date.now(),
				error: ""
			};
			outcome = {
				state: "synced",
				wrote,
				counts
			};
		} catch (err) {
			const stop = stopOf(err);
			result = {
				error: stop.error,
				retryAt: stop.retryAt
			};
			outcome = {
				state: "failed",
				error: stop.error
			};
		} finally {
			window.clearInterval(beat);
		}
		const still = syncAccessFor(user.id);
		if (still?.token !== access.token) {
			if (!still) await forgetSyncState(user.id);
			return { state: "off" };
		}
		await finishSync(user.id, result);
		return outcome;
	}
	var stopSync = () => {};
	function startSync(user) {
		stopSync();
		let timer = 0;
		let retry = 0;
		let running = Promise.resolve();
		const run = (reason, tries) => {
			running = running.then(async () => {
				const outcome = await syncAccount(user, reason).catch((err) => {
					console.warn(LOG_PREFIX, "sync failed", err);
					return null;
				});
				if (outcome?.state === "skipped" && outcome.why === "busy" && tries < 8) {
					window.clearTimeout(retry);
					retry = window.setTimeout(() => run(reason, tries + 1), SYNC_BUSY_RETRY_MS);
				}
				if (outcome?.state === "failed" && !WAITS_FOR_USER.has(outcome.error)) {
					const state = await readSyncState(user.id);
					const at = Math.max(state.retryAt, state.triedAt + retryDelay(Math.max(1, state.fails)));
					window.clearTimeout(retry);
					retry = window.setTimeout(() => run("open", 0), Math.min(Math.max(0, at - Date.now()), SYNC_BACKOFF_MAX_MS));
				}
			});
		};
		const onWrite = () => {
			if (syncAccessFor(user.id)) noteListChange(user.id).catch((err) => console.warn(LOG_PREFIX, "sync: a change was not noted", err));
			window.clearTimeout(timer);
			timer = window.setTimeout(() => run("change", 0), SYNC_DEBOUNCE_MS);
		};
		const onShow = (event) => {
			if (event.type === "pageshow" && !event.persisted) return;
			if (document.visibilityState === "visible") run("open", 0);
		};
		pageWriteListeners.add(onWrite);
		document.addEventListener("visibilitychange", onShow);
		window.addEventListener("pageshow", onShow);
		run("open", 0);
		const stop = () => {
			pageWriteListeners.delete(onWrite);
			document.removeEventListener("visibilitychange", onShow);
			window.removeEventListener("pageshow", onShow);
			window.clearTimeout(timer);
			window.clearTimeout(retry);
			if (stopSync === stop) stopSync = () => {};
		};
		stopSync = stop;
		return stop;
	}
	async function turnOffSync(user, { deleteGists = false } = {}) {
		const connection = readConnection();
		const key = readLocalKey();
		if (deleteGists && connection && key) {
			const access = {
				token: connection.token,
				owner: connection.gitHubId
			};
			const check = await checkKey(access, {
				...key,
				etag: ""
			});
			const current = check.state === "gone" ? key : check.key;
			if (check.state !== "gone") await deleteGist(access.token, current.keyGistId);
			await deleteDataGists(access, current.tag);
		}
		const others = deleteGists ? [] : (connection?.accounts ?? []).filter((id) => id !== user.id);
		if (connection && others.length) saveConnection({
			...connection,
			accounts: others
		});
		else {
			forgetConnection();
			forgetLocalKey();
		}
		await forgetSyncState(user.id);
	}
	async function startAfreshFor(user) {
		const access = syncAccessFor(user.id);
		const old = readLocalKey();
		if (!access || !old) return { state: "off" };
		if ((await checkKey(access, {
			...old,
			etag: ""
		})).state === "gone") {
			const { key } = await startAfresh(access, old);
			saveLocalKey(key);
		}
		return syncAccount(user, "now");
	}
	function syncErrorText(error, extra = {}) {
		switch (error) {
			case "network": return "GitHub could not be reached. Check the connection and try again.";
			case "server": return "GitHub had trouble answering. Try again in a while.";
			case "auth": return "GitHub did not accept the token: it was revoked or has expired. Connect again.";
			case "permission": return extra.permission === "gist" ? "The token lacks the \"gist\" scope. Make a new one with it ticked, or connect with GitHub." : "The token cannot use your Gists. Give it the Gists permission (Read and write), or connect with GitHub.";
			case "rate": return `GitHub asks to wait${extra.retryAt ? ` until ${new Date(extra.retryAt).toLocaleTimeString([], {
				hour: "2-digit",
				minute: "2-digit"
			})}` : " a while"} before more requests.`;
			case "missing":
			case "invalid": return "GitHub refused a request. Try again later; if it keeps failing, report it at github.com/AkaringoP/Danbooru-Personal-Favorite-Pages/issues.";
			case "version": return "Your synced list was written by a newer version of Favorite Pages. Update the script, then try again.";
			case "key":
			case "corrupt":
			case "format":
			case "unreadable": return "Your synced list could not be opened, so nothing was changed or overwritten. Your list here is as it was. If this keeps happening, turn sync off and on again. If that does not help, turn it off with \"Also delete the two Gists\", then on: the list here becomes the synced list.";
			case "keyGone": return "The key Gist, which holds the key your synced list is encrypted with, was deleted from your GitHub account.";
			case "stale": return "This device last synced over a year ago.";
			case "tooBig": return "Your list is too large to sync as one file. Remove some pages or shorten some memos, then sync again.";
			case "full": return `Merging would pass the ${ENTRY_LIMIT.toLocaleString("en")} pages Favorite Pages keeps. Remove some pages, then try again.`;
			case "cancelled": return "Stopped. Nothing was connected.";
			default: return "Something went wrong. Nothing was changed; try again.";
		}
	}
	function tokenExpiryText(userId, now = Date.now()) {
		const connection = syncTokenFor(userId) ? readConnection() : null;
		if (!connection?.expiresAt) return null;
		const left = connection.expiresAt - now;
		if (left > 6048e5) return null;
		if (left <= 0) return "Sync's GitHub token has expired: connect again in Help & Settings.";
		return `Sync's GitHub token expires on ${new Date(connection.expiresAt).toLocaleDateString([], {
			month: "short",
			day: "numeric"
		})}: connect again in Help & Settings before then.`;
	}
	function expiryOf(header) {
		const match = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) UTC$/.exec((header ?? "").trim());
		return match ? Date.parse(`${match[1]}T${match[2]}Z`) || 0 : 0;
	}
	async function readGitHubUser(token) {
		const answer = await callApi(token, "GET", "/user");
		const scopes = answer.headers.get("x-oauth-scopes");
		if (scopes !== void 0 && !scopes.split(",").some((scope) => scope.trim() === "gist")) throw new GitHubError("permission", answer.status, "no gist scope", { permission: "gist" });
		const body = jsonOf(answer);
		const id = body?.id;
		if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) throw new GitHubError("invalid", answer.status, "no account id");
		return {
			login: typeof body?.login === "string" ? body.login.slice(0, 100) : "",
			gitHubId: id,
			expiresAt: expiryOf(answer.headers.get("github-authentication-token-expiration"))
		};
	}
	function failed(err) {
		if (err instanceof GitHubError) return {
			ok: false,
			error: err.failure,
			retryAt: err.extra.retryAt,
			permission: err.extra.permission
		};
		if (err instanceof SyncFileError) return {
			ok: false,
			error: err.problem
		};
		console.warn(LOG_PREFIX, "connecting failed", err);
		return {
			ok: false,
			error: "error"
		};
	}
	async function connectAccount(user, token, isCancelled) {
		const before = readConnection();
		const beforeKey = readLocalKey();
		let beforeState = null;
		let made = null;
		let connection = null;
		let saved = false;
		const undo = async () => {
			if (!saved || !connection) return;
			if (before) saveConnection(before);
			else forgetConnection();
			if (beforeKey) saveLocalKey(beforeKey);
			else forgetLocalKey();
			await forgetSyncState(user.id).catch(() => {});
			if (beforeState?.syncedAt) {
				const { claimedAt, triedAt, ...kept } = beforeState;
				await finishSync(user.id, kept).catch(() => {});
			}
			if (made) {
				await deleteGist(connection.token, made.keyGistId).catch(() => {});
				await deleteGist(connection.token, made.dataGistId).catch(() => {});
			}
		};
		try {
			beforeState = await readSyncState(user.id);
			if (token === null) {
				if (!before || !beforeKey) return {
					ok: false,
					error: "auth"
				};
				connection = before;
			} else {
				const gitHubUser = await readGitHubUser(token);
				if (isCancelled()) return {
					ok: false,
					error: "cancelled"
				};
				connection = {
					token,
					accounts: before?.gitHubId === gitHubUser.gitHubId ? before.accounts.filter((id) => id !== user.id) : [],
					...gitHubUser
				};
				const setUp = await setUpKey({
					token,
					owner: gitHubUser.gitHubId
				});
				if (setUp.made) made = setUp.key;
				saved = true;
				saveLocalKey(setUp.key);
			}
			saved = true;
			if (isCancelled()) {
				await undo();
				return {
					ok: false,
					error: "cancelled"
				};
			}
			saveConnection({
				...connection,
				accounts: [...connection.accounts, user.id]
			});
			await forgetSyncState(user.id);
			const outcome = await syncAccount(user, "now");
			if (outcome.state === "synced" && !isCancelled()) {
				const records = await listAllRecords(user.id);
				return {
					ok: true,
					made: made !== null,
					counts: outcome.counts,
					saved: records.filter(isActive).length
				};
			}
			await undo();
			if (isCancelled()) return {
				ok: false,
				error: "cancelled"
			};
			return {
				ok: false,
				error: outcome.state === "failed" ? outcome.error : "error"
			};
		} catch (err) {
			await undo();
			return isCancelled() ? {
				ok: false,
				error: "cancelled"
			} : failed(err);
		}
	}
	var DeviceFlowError = class extends Error {
		end;
		constructor(end) {
			super(`Device flow: ${end}`);
			this.end = end;
			this.name = "DeviceFlowError";
		}
	};
	async function post(url, form) {
		const answer = await request("POST", url, {
			Accept: "application/json",
			"Content-Type": "application/x-www-form-urlencoded"
		}, new URLSearchParams(form).toString());
		if (answer.status >= 300) throw failureOf(answer);
		const body = jsonOf(answer);
		return body && typeof body === "object" ? body : {};
	}
	async function requestDeviceCode(now = Date.now()) {
		const body = await post(GITHUB_DEVICE_CODE_URL, {
			client_id: GITHUB_CLIENT_ID,
			scope: "gist"
		});
		if (typeof body.device_code !== "string" || typeof body.user_code !== "string" || !/^[A-Z0-9-]{4,20}$/.test(body.user_code)) throw new GitHubError("invalid", 200, "no device code");
		const seconds = Number(body.expires_in);
		const life = seconds > 0 ? Math.min(seconds * 1e3, DEVICE_FLOW_MAX_MS) : DEVICE_FLOW_MAX_MS;
		return {
			userCode: body.user_code,
			page: GITHUB_DEVICE_PAGE,
			deviceCode: body.device_code,
			interval: Math.max(Number(body.interval) || 5, 5),
			expiresAt: now + life
		};
	}
	async function waitForToken(grant, isCancelled) {
		let interval = grant.interval;
		for (;;) {
			await new Promise((resolve) => window.setTimeout(resolve, interval * 1e3));
			if (isCancelled()) throw new DeviceFlowError("cancelled");
			if (Date.now() >= grant.expiresAt) throw new DeviceFlowError("expired");
			const body = await post(GITHUB_ACCESS_TOKEN_URL, {
				client_id: GITHUB_CLIENT_ID,
				device_code: grant.deviceCode,
				grant_type: "urn:ietf:params:oauth:grant-type:device_code"
			});
			if (isCancelled()) throw new DeviceFlowError("cancelled");
			if (typeof body.access_token === "string" && body.access_token) return body.access_token;
			switch (body.error) {
				case "authorization_pending": break;
				case "slow_down":
					interval = Math.max(Number(body.interval) || 0, interval + 5);
					break;
				case "access_denied": throw new DeviceFlowError("denied");
				case "expired_token": throw new DeviceFlowError("expired");
				default: throw new GitHubError("invalid", 200, typeof body.error === "string" ? body.error.slice(0, 50) : "");
			}
		}
	}
	var HEADING = "Sync through GitHub";
	var NEXT = "pfp-sync-next";
	var gitHubLink = (href, text, className = "") => makeElement("a", {
		href,
		target: "_blank",
		rel: "noopener noreferrer",
		className,
		text
	});
	var linkButton = (text, onclick) => makeElement("button", {
		type: "button",
		className: "pfp-link-button",
		text,
		onclick
	});
	function openSyncDialog(user, { reconnect = false, back } = {}) {
		if (!isSyncAllowed()) return;
		if (Boolean(syncTokenFor(user.id)) !== reconnect) return;
		let connected = reconnect ? null : readConnection();
		let refused = "";
		const view = makeElement("div", {
			className: "pfp-sync",
			"aria-live": "polite"
		});
		const actions = makeElement("span", { className: "pfp-sync-actions" });
		let closed = false;
		let done = false;
		let step = 0;
		if (!openModal({
			heading: HEADING,
			body: [view],
			buttons: [actions],
			onClose: () => {
				closed = true;
				step++;
			},
			onCancel: () => {
				if (!done) back?.();
			}
		})) return;
		const closeButton = view.closest("form")?.querySelector(".pfp-dialog-buttons > button:last-child");
		const show = (content, buttons = []) => {
			step++;
			view.replaceChildren(...content);
			actions.replaceChildren(...buttons);
			const first = actions.querySelector("button, a");
			(view.querySelector("input") ?? first)?.focus();
			return step;
		};
		const para = (text, className = "") => makeElement("p", {
			className,
			text
		});
		function explain() {
			if (connected) {
				show([para(`This browser syncs through GitHub${connected.login ? ` (${connected.login})` : ""} for another Danbooru account. Turn it on for ${user.name || "this account"} too?`), para("This account's list gets a file of its own in the same encrypted Gist.", "pfp-sync-note")], [makeElement("button", {
					type: "button",
					className: "button-primary",
					text: "Turn on",
					onclick: () => void finish(null)
				})]);
				return;
			}
			const intro = reconnect ? [para("Connect GitHub again to keep syncing: the token sync uses has expired, is about to, or was revoked. Your Gists and your list stay as they are.")] : refused ? [para(refused), para(`That is the token this browser syncs with. Connect GitHub again to turn sync on for ${user.name || "this account"}; the same GitHub account keeps this browser's other Danbooru accounts syncing.`, "pfp-sync-note")] : [para("Keeps this list the same on your devices, through your own GitHub account (a free one will do)."), points()];
			show([...intro, linkButton("Use a token instead", () => pasteToken())], [makeElement("button", {
				type: "button",
				className: "button-primary",
				text: "Connect with GitHub",
				onclick: () => void deviceCode()
			})]);
		}
		function points() {
			return makeElement("ul", { className: "pfp-sync-points" }, [
				makeElement("li", { text: "Two secret Gists are made in your GitHub account: your list, encrypted, and the key that opens it. A Gist is a small file GitHub keeps for you." }),
				makeElement("li", { text: "Only you can change or delete them. A secret Gist opens for anyone who has its link: never share those links." }),
				makeElement("li", { text: "Your list leaves this browser only for those Gists, and only while sync is on." }),
				makeElement("li", { text: "Each device connects once, the same way; it finds the list your other devices synced." })
			]);
		}
		async function deviceCode() {
			const mine = show([para("Asking GitHub for a code…")]);
			let grant;
			try {
				grant = await requestDeviceCode();
			} catch (err) {
				if (mine === step) failure(err, deviceCode);
				return;
			}
			if (mine !== step) return;
			const code = grant.userCode;
			const copy = (copied, failed) => navigator.clipboard.writeText(code).then(copied, failed);
			const openGitHub = gitHubLink(grant.page, "Open GitHub", `button-primary pfp-button-link ${NEXT}`);
			openGitHub.addEventListener("click", () => {
				openGitHub.classList.remove(NEXT);
				copy(() => showToast("Code copied"), () => {});
			});
			const shown = show([
				para("Enter this code on GitHub, then approve \"PFP Sync\":"),
				makeElement("p", {
					className: "pfp-sync-code",
					text: code
				}),
				para("GitHub asks for access to your Gists only, and notes that PFP Sync is not its own app: it is this script. This window waits for you (the code works for 15 minutes).", "pfp-sync-note"),
				linkButton("Use a token instead", () => pasteToken())
			], [openGitHub, makeElement("button", {
				type: "button",
				text: "Copy code",
				onclick: () => void copy(() => showToast("Code copied"), () => showToast("Could not copy: type the code", { error: true }))
			})]);
			let token;
			try {
				token = await waitForToken(grant, () => closed || shown !== step);
			} catch (err) {
				if (shown !== step) return;
				if (err instanceof DeviceFlowError) show([para(err.end === "denied" ? "You declined on GitHub. Nothing was connected." : "The code expired before it was approved.")], [makeElement("button", {
					type: "button",
					className: "button-primary",
					text: err.end === "denied" ? "Try again" : "Get a new code",
					onclick: () => void deviceCode()
				})]);
				else failure(err, deviceCode);
				return;
			}
			if (shown === step) await finish(token);
		}
		function pasteToken(message = "") {
			const input = makeElement("input", {
				type: "password",
				name: "token",
				autocomplete: "new-password",
				autocapitalize: "off",
				spellcheck: "false",
				"aria-label": "Token",
				placeholder: "github_pat_… or ghp_…"
			});
			const error = makeElement("p", {
				className: "pfp-field-error",
				role: "alert",
				text: message,
				hidden: !message
			});
			const submit = () => {
				const token = input.value.trim();
				if (!isTokenShaped(token)) {
					error.textContent = "This is not a GitHub token: one starts with github_pat_ or ghp_.";
					error.hidden = false;
					input.focus();
					return;
				}
				finish(token);
			};
			input.addEventListener("keydown", (event) => {
				if (event.key === "Enter" && !event.isComposing) {
					event.preventDefault();
					submit();
				}
			});
			show([
				para("Make a token on GitHub's page (the name and the Gists permission are filled in: pick an expiry, then Generate token), copy it, and paste it here."),
				makeElement("p", { className: "pfp-sync-links" }, [
					gitHubLink(GITHUB_TOKEN_PAGE, "Open GitHub's token page"),
					" (or a ",
					gitHubLink(GITHUB_CLASSIC_TOKEN_PAGE, "classic token"),
					")"
				]),
				makeElement("label", { className: "pfp-field" }, [makeElement("span", { text: "Token" }), input]),
				error,
				para("The token stays in your userscript manager on this device.", "pfp-sync-note"),
				linkButton("Connect with GitHub instead", () => void deviceCode())
			], [makeElement("button", {
				type: "button",
				className: "button-primary",
				text: "Connect",
				onclick: submit
			})]);
		}
		async function finish(token) {
			const mine = show([para("Connecting…"), para("Finding or making your Gists, then syncing this list. This takes a few seconds.", "pfp-sync-note")]);
			const result = await connectAccount(user, token, () => closed).catch((err) => {
				console.warn(LOG_PREFIX, err);
				return {
					ok: false,
					error: "error"
				};
			});
			if (mine !== step) return;
			if (!result.ok) {
				const needsToken = result.error === "auth" || result.error === "permission";
				const said = token !== null && result.error === "auth" ? "GitHub did not accept this token. If you pasted it, check that it was copied whole and has not expired." : syncErrorText(result.error, result);
				if (token === null && needsToken) {
					connected = null;
					refused = syncErrorText(result.error, result);
					explain();
					return;
				}
				const again = () => token === null ? explain() : needsToken ? pasteToken(said) : void finish(token);
				show([para(said)], [makeElement("button", {
					type: "button",
					className: "button-primary",
					text: "Try again",
					onclick: again
				})]);
				return;
			}
			const added = result.counts.added ?? 0;
			show([reconnect ? para("Connected again: sync goes on as before.") : para(result.made || !added ? `Sync is on: ${countOf(result.saved, "saved page")} synced.` : `Sync is on: your synced list was found, and ${countOf(added, "saved page")} added here (${countOf(result.saved, "saved page")} in all).`), ...reconnect ? [] : [para("On your other devices, open Help & Settings → Settings and connect with GitHub the same way.", "pfp-sync-note")]]);
			done = true;
			if (closeButton) closeButton.textContent = "Close";
			closeButton?.focus();
		}
		function failure(err, retry) {
			if (!(err instanceof GitHubError)) console.warn(LOG_PREFIX, err);
			show([para(err instanceof GitHubError ? syncErrorText(err.failure, err.extra) : syncErrorText("error"))], [makeElement("button", {
				type: "button",
				className: "button-primary",
				text: "Try again",
				onclick: retry
			})]);
		}
		explain();
	}
	var NEEDS_TOKEN = new Set(["auth", "permission"]);
	function outcomeText(outcome) {
		switch (outcome.state) {
			case "off": return "Sync is off.";
			case "skipped": return outcome.why === "busy" ? "Another tab is syncing this list: try again in a moment." : syncErrorText("rate", { retryAt: outcome.retryAt });
			case "failed": return null;
			default: {
				const { added = 0, updated = 0, removed = 0 } = outcome.counts;
				const here = [
					added && `${added} added`,
					updated && `${updated} updated`,
					removed && `${removed} removed`
				].filter(Boolean);
				return here.length ? `Synced: ${here.join(", ")} here.` : "Synced: nothing changed here.";
			}
		}
	}
	async function confirmDrop(pages) {
		const named = pages.slice(0, 3).map((page) => `"${page.title}"`);
		const more = pages.length - named.length;
		return (await askToConfirm({
			text: `Remove ${countOf(pages.length, "saved page")} that the synced list lacks?`,
			detail: `${named.join(", ")}${more ? ` and ${more.toLocaleString("en")} more` : ""}. They haven't changed here since this device last synced. Merge all keeps them instead.`,
			confirm: "Remove them",
			danger: true
		})).confirmed;
	}
	var byUser = (handler) => (event) => {
		if (isUserEvent(event)) handler();
	};
	function makeSyncSection(user, { back, focus = false } = {}) {
		const section = makeElement("div", { className: "pfp-setting pfp-sync-setting" });
		let busy = false;
		const button = (text, onclick, className = "") => makeElement("button", {
			type: "button",
			text,
			className,
			onclick
		});
		const handOver = (open) => () => {
			overlays.dialogClose?.();
			open();
		};
		const run = (work, declined = () => false) => async () => {
			if (busy) return;
			busy = true;
			for (const each of section.querySelectorAll("button")) each.disabled = true;
			draw();
			try {
				const outcome = await work();
				if (declined()) return;
				const said = outcomeText(outcome);
				if (said) showToast(said);
				else showToast("Sync failed: see Settings.", { error: true });
			} catch (err) {
				console.warn(LOG_PREFIX, err);
				showToast(err instanceof GitHubError ? syncErrorText(err.failure, err.extra) : describeError(err), { error: true });
			} finally {
				busy = false;
				draw();
			}
		};
		const syncNow = (stale) => {
			let declined = false;
			const ask = async (pages) => {
				declined = !await confirmDrop(pages);
				return !declined;
			};
			return run(() => {
				declined = false;
				return syncAccount(user, "now", stale === "drop" ? {
					stale,
					confirmDrop: ask
				} : stale ? { stale } : {});
			}, () => declined);
		};
		async function draw() {
			const on = Boolean(syncTokenFor(user.id));
			const notes = [];
			const note = (text, className = "pfp-setting-note") => notes.push(makeElement("span", {
				className,
				text
			}));
			const warn = (text) => note(text, "pfp-setting-note pfp-sync-warning");
			const buttons = [];
			if (!isSyncAllowed()) note("Sync runs on https pages only: open this page over https.");
			else if (!on) {
				note("Keeps this list the same on your devices, through two secret Gists in your own GitHub account. While it is off, nothing leaves this browser.");
				buttons.push(button("Turn on…", handOver(() => openSyncDialog(user, { back }))));
			} else {
				const login = readConnection()?.login;
				const state = await readSyncState(user.id);
				note(`Through ${login ? `GitHub's ${login}` : "your GitHub account"}. ` + (busy ? "Syncing…" : state.syncedAt ? `Last synced ${new Date(state.syncedAt).toLocaleString()}.` : "Not synced yet."));
				const expiry = tokenExpiryText(user.id);
				if (expiry) warn(expiry);
				if (state.error && !(expiry && NEEDS_TOKEN.has(state.error))) warn(syncErrorText(state.error, { retryAt: state.retryAt }));
				if (expiry || NEEDS_TOKEN.has(state.error)) buttons.push(button("Connect again…", handOver(() => openSyncDialog(user, {
					reconnect: true,
					back
				})), "button-primary"));
				if (state.error === "keyGone") {
					note("Start afresh makes a new key and encrypted list from the list here (or joins the ones another device made); it can't open the old list, which goes. Your other devices then start afresh the same way.");
					buttons.push(button("Start afresh", byUser(run(() => startAfreshFor(user))), "button-primary"));
				} else if (state.error === "stale") {
					note("Pages removed on your other devices over a year ago may be missing from the synced list. Merge all: such pages come back, here and on your devices. Follow the synced list: pages here that it lacks, and that haven't changed here since this device last synced, are removed.");
					buttons.push(button("Merge all", syncNow("merge"), "button-primary"), button("Follow the synced list", byUser(syncNow("drop")), "button-outline-danger"));
				} else buttons.push(button("Sync now", syncNow()));
				buttons.push(button("Turn off…", handOver(() => openTurnOffDialog(user, { back }))));
			}
			for (const each of buttons) each.disabled = busy;
			section.replaceChildren(makeElement("span", { className: "pfp-setting-text" }, [makeElement("span", {
				className: "pfp-setting-name",
				text: on ? "Sync through GitHub: on" : "Sync through GitHub"
			}), ...notes]), makeElement("span", { className: "pfp-sync-buttons" }, buttons));
			if (focus) {
				focus = false;
				window.setTimeout(() => buttons[0]?.focus());
			}
		}
		draw();
		return section;
	}
	function openTurnOffDialog(user, { back } = {}) {
		const connection = readConnection();
		if (!connection || !syncTokenFor(user.id)) return;
		const others = connection.accounts.filter((id) => id !== user.id).length;
		const box = makeElement("input", {
			type: "checkbox",
			name: "deleteGists",
			onchange: () => {
				turnOff.textContent = box.checked ? "Turn off and delete" : "Turn off";
				turnOff.className = box.checked ? "button-danger" : "button-primary";
			}
		});
		const error = makeElement("p", {
			className: "pfp-field-error",
			role: "alert",
			hidden: true
		});
		const turnOff = makeElement("button", {
			type: "button",
			className: "button-primary",
			text: "Turn off",
			onclick: byUser(async () => {
				turnOff.disabled = true;
				box.disabled = true;
				error.hidden = true;
				const deleteGists = box.checked;
				try {
					await turnOffSync(user, { deleteGists });
				} catch (err) {
					console.warn(LOG_PREFIX, err);
					error.textContent = `${err instanceof GitHubError ? syncErrorText(err.failure, err.extra) : describeError(err)} Sync is still on.`;
					error.hidden = false;
					turnOff.disabled = false;
					box.disabled = false;
					return;
				}
				close?.();
				showToast(deleteGists ? "Sync is off, and the Gists were deleted." : "Sync is off.");
			})
		});
		const para = (text, className = "") => makeElement("p", {
			className,
			text
		});
		const close = openModal({
			heading: "Turn off sync",
			body: [makeElement("div", { className: "pfp-sync" }, [
				para(`Sync stops for ${user.name || "this account"} on this browser. The list here stays as it is.` + (others ? ` ${countOf(others, "other Danbooru account")} on this browser ${others === 1 ? "keeps" : "keep"} syncing.` : "")),
				makeElement("label", { className: "pfp-check pfp-sync-choice" }, [box, makeElement("span", { className: "pfp-setting-text" }, [makeElement("span", { text: "Also delete the two Gists" }), makeElement("span", {
					className: "pfp-field-note",
					text: "Every device and account stops syncing, and the synced list is gone from GitHub. The lists on your devices stay."
				})])]),
				error,
				makeElement("p", { className: "pfp-sync-note" }, [
					"PFP Sync can still reach your Gists until you revoke it in ",
					makeElement("a", {
						href: GITHUB_APPS_PAGE,
						target: "_blank",
						rel: "noopener noreferrer",
						text: "GitHub's Applications settings"
					}),
					" (or delete the token you made)."
				])
			])],
			buttons: [turnOff],
			onCancel: back,
			focus: turnOff
		});
	}
	var SWITCHES = [
		{
			key: "showMemoBand",
			name: "Memo at the top of saved pages",
			note: "A saved page with a memo shows it in a band above the page."
		},
		{
			key: "showTagFlags",
			name: "Memo flags while tagging",
			note: "On the upload page and the tag edit, tags whose wiki or artist page has a memo get a flag. A page's save dialog can still turn its own flag off."
		},
		{
			key: "quickSave",
			name: "Quick save",
			note: "Double-click the navbar's save button (hold it on a phone) to save without the dialog."
		},
		{
			key: "openLatest",
			name: "Latest page and date",
			note: "Forum topics are saved to open at their newest page, and reports at their latest date. The save dialog's box can still change it."
		},
		{
			key: "newFirst",
			name: "NEW pages first in the panel",
			note: "Pages marked NEW are listed again at the top of the quick panel, under New. Off, they stay in their place with the label."
		},
		{
			key: "confirmRemove",
			name: "Ask before removing a page",
			note: "Removing one saved page asks first. Removing several always asks."
		}
	];
	function change(partial, undo) {
		const before = app.settings;
		app.settings = {
			...app.settings,
			...partial
		};
		if (partial.pageSize !== void 0) notifyPagesChanged();
		saveSettings(partial).catch((err) => {
			console.error(LOG_PREFIX, err);
			app.settings = before;
			undo();
			if (partial.pageSize !== void 0) notifyPagesChanged();
			showToast(describeError(err), { error: true });
		});
	}
	function settingRow(name, note, control) {
		const text = makeElement("span", { className: "pfp-setting-text" }, [makeElement("span", {
			className: "pfp-setting-name",
			text: name
		}), makeElement("span", {
			className: "pfp-setting-note",
			text: note
		})]);
		const box = control instanceof HTMLInputElement;
		return makeElement("label", { className: box ? "pfp-check pfp-setting" : "pfp-setting pfp-setting-choice" }, box ? [control, text] : [text, control]);
	}
	function makeSettingsPanel({ back, focusSync = false } = {}) {
		const switches = SWITCHES.map(({ key, name, note }) => {
			const box = makeElement("input", {
				type: "checkbox",
				name: key,
				checked: app.settings[key],
				onchange: () => {
					const on = box.checked;
					change({ [key]: on }, () => box.checked = !on);
				}
			});
			return settingRow(name, note, box);
		});
		const rows = makeElement("select", {
			name: "pageSize",
			onchange: () => {
				const before = app.settings.pageSize;
				change({ pageSize: Number(rows.value) }, () => {
					rows.value = String(before);
				});
			}
		}, PAGE_SIZES.map((size) => makeElement("option", {
			value: size,
			text: String(size)
		})));
		rows.value = String(app.settings.pageSize);
		const user = getCurrentUser();
		return makeElement("div", { className: "pfp-settings" }, [
			...switches,
			settingRow("Rows on a list page", "How many saved pages each page of this list shows.", rows),
			...user ? [makeSyncSection(user, {
				back,
				focus: focusSync
			})] : [],
			makeElement("p", {
				className: "pfp-settings-footer",
				text: "Changes are saved at once, in this browser."
			})
		]);
	}
	var FOLDED = {
		height: "0px",
		marginBottom: "0px",
		opacity: 0
	};
	function foldState(body) {
		const style = getComputedStyle(body);
		return {
			height: `${body.getBoundingClientRect().height}px`,
			marginBottom: style.marginBottom,
			opacity: style.opacity
		};
	}
	function foldSmoothly(details, summary, body) {
		let fold = null;
		let closing = false;
		summary.addEventListener("click", (event) => {
			if (prefersReducedMotion() || typeof body.animate !== "function") return;
			event.preventDefault();
			const from = details.open ? foldState(body) : FOLDED;
			fold?.cancel();
			closing = details.open && !closing;
			details.open = true;
			const to = closing ? FOLDED : foldState(body);
			body.style.overflow = "hidden";
			const running = body.animate([from, to], {
				duration: closing ? 140 : 200,
				easing: closing ? "ease-in" : "ease-out",
				fill: "forwards"
			});
			fold = running;
			running.onfinish = () => {
				if (closing) details.open = false;
				closing = false;
				fold = null;
				running.cancel();
				body.style.removeProperty("overflow");
			};
		});
	}
	function scrollerOf(node) {
		for (let at = node.parentElement; at; at = at.parentElement) {
			const { overflowY } = getComputedStyle(at);
			if ((overflowY === "auto" || overflowY === "scroll") && at.scrollHeight > at.clientHeight) return at;
		}
		return null;
	}
	function followFind(topics) {
		const pressed = new Set();
		const found = new Set();
		for (const details of topics) {
			details.querySelector("summary")?.addEventListener("click", () => pressed.add(details));
			details.addEventListener("toggle", () => {
				const byUser = pressed.delete(details);
				if (!details.open) {
					found.delete(details);
					return;
				}
				if (byUser) return;
				const others = [...found].filter((other) => other !== details);
				found.add(details);
				if (!others.length) return;
				const before = details.getBoundingClientRect().top;
				for (const other of others) other.open = false;
				const scroller = scrollerOf(details);
				if (scroller) scroller.scrollTop += details.getBoundingClientRect().top - before;
			});
		}
	}
	async function openHelpDialog({ tab = "help", toSync = false } = {}) {
		if (isOverlayOpen()) return;
		await app.settingsReady;
		const item = (...parts) => makeElement("li", {}, parts);
		const section = (title, items) => {
			const summary = makeElement("summary", { text: title });
			const body = makeElement("ul", {}, items);
			const details = makeElement("details", { className: "pfp-help-section" }, [summary, body]);
			foldSmoothly(details, summary, body);
			return details;
		};
		const limit = ENTRY_LIMIT.toLocaleString("en");
		const helpPanel = makeElement("div", { className: "pfp-help" }, [makeElement("div", { className: "pfp-help-topics" }, [
			section("Saving a page", [
				item("The bookmark in the navbar (or ", ...hotkeyKeys(SAVE_HOTKEY), ") saves the page you are on, with a title and a memo; on a saved page it edits it."),
				item("Double-click it (or hold it on a phone) to save at once, without the dialog (Settings can turn this off)."),
				item("A forum post's or comment's \"…\" menu has \"Save to Favorite Pages\" too."),
				item("New, above, adds any Danbooru address by hand."),
				item("A forum topic can open at its latest page, and a report can end on the latest date: tick the box when saving.")
			]),
			section("Finding a page", [
				item("The list button in the navbar (or ", ...hotkeyKeys(LIST_HOTKEY), ") opens the quick panel: type to filter, ↑ ↓ and Enter to open, Shift+Enter for a new tab."),
				item("This page lists everything: filter it (", ...hotkeyKeys(FILTER_HOTKEY), "), sort it, and turn its pages."),
				item("On a saved page, the panel starts at that page."),
				item("Where Danbooru has a key of its own (the upload page docks its window with ", ...hotkeyKeys(SAVE_HOTKEY), " and ", ...hotkeyKeys(LIST_HOTKEY), "), the key is Danbooru's: use the navbar buttons there.")
			]),
			section("Arranging the list", [
				item("The pin keeps a page at the top; new pages go right under the pinned ones."),
				item("In Custom order, drag ≡ to move a page (with a finger, rest it on ≡ until the page pops out with a ring round it); ⋯ moves it one place up or down, to another list page, or to either end."),
				item("Tick pages to remove several at once. After ticking a whole page, \"Select all\" takes every match, on every page."),
				item("Removing a page asks first; \"Don't ask again\" stops that for single pages, and Settings turns it back on. Undo on the message that follows puts back what was removed.")
			]),
			section("Memos", [
				item("A saved page shows its memo at the top: click it for the whole memo. Settings can turn it off."),
				item("When you upload or edit tags, a tag whose saved wiki or artist page has a memo gets a flag above the related tags: click or tap it to read the memo."),
				item("Untick \"Show this memo while tagging\" in a page's save dialog to keep its flag away; Settings turns all flags off."),
				item("An artist is saved once: saving its wiki page while its artist page is saved (or the other way round) offers Move it here."),
				item("End a memo of tags with a space: pasted into the tag box, it will not open the autocomplete.")
			]),
			section("Pages that changed on Danbooru", [
				item("Once a day, this page asks Danbooru about the posts, pools, forum topics and posts, comments, artists, BURs and wiki tags you saved. A page you have just saved, or one a sync brings in, is asked about the next time you open this list or the panel."),
				item("A label says what changed. Deleted, Banned, Locked and Unavailable (gone, or hidden from your account) fade the page, as do an APPROVED or REJECTED BUR; PENDING and FAILED do not. \"2 PENDING\" on a topic counts its pending BURs."),
				item("DEPRECATED and EMPTY (on no posts) strike a wiki page through: it is still worth reading."),
				item("An artist's pages follow an alias or a merge on their own. Any other aliased wiki page shows ALIASED → the new tag: click it (⋯ on a phone) to Replace it with the new tag's wiki, Keep it as it is, or Remove it. The old wiki page asks the same."),
				item("The Stale filter lists just the pages that need a look. After a check, a line above the list names those that newly do.")
			]),
			section("New items and unread topics", [
				item("The bell watches a post search, a list Danbooru shows newest first (notes, comments, forum posts, aliases…), or a tag's wiki or artist page, which watches the posts with its tag. A faint bell says what to change to watch a page; a page that can never be watched has no bell."),
				item("When this list or the panel opens, Danbooru is asked about each watched page at most every 10 minutes. NEW marks items made after the newest you saw on this device: click it to open only those. Opening the page itself reads it too."),
				item("An old post that gains the tag is not new. To see those, watch /post_versions?search[added_tags_include_any]=tag."),
				item("Saved forum topics need no bell: NEW shows while Danbooru has them as unread for you, and goes when you open the topic."),
				item("The New items filter lists the pages marked NEW; the panel shows them first (Settings can leave them in place), and a dot on its button says there are some.")
			]),
			section("Other devices and backups", [
				item("Sync through GitHub (Settings tab) keeps the list the same on your devices, through two secret Gists in your own GitHub account. Each device connects once; Settings shows the last sync and can sync now or turn it off."),
				item("Even with sync on, take a Backup now and then: it is your own copy, whatever happens to the Gists."),
				item("Export (", ...hotkeyKeys(EXPORT_HOTKEY), "): Backup takes everything, to keep a copy or carry the list by hand; Share takes the saved pages' addresses and titles, for another user."),
				item("Download the file, or Copy it and paste it into Import on the other device."),
				item("Import (", ...hotkeyKeys(IMPORT_HOTKEY), "): choose the file, drop it on this page, or paste the text. A preview shows what would change before you Apply."),
				item("On a phone, New, Export and Import are in Danbooru's menu (☰)."),
				item("Your own Backup merges (the newer change wins), watches included; any other file only adds pages.")
			]),
			section("Where your list is kept", [
				item("In this browser, for each Danbooru account. Other browsers and devices have lists of their own: sync through GitHub, or use Export and Import to carry it over."),
				item(`Up to ${limit} pages.`),
				item("Export → Protect asks the browser not to clear the list when disk space runs low. Export now and then to keep a copy.")
			])
		]), makeElement("p", { className: "pfp-help-more" }, ["More: ", makeElement("a", {
			href: README_URL,
			target: "_blank",
			rel: "noopener noreferrer",
			text: "Favorite Pages on GitHub"
		})])]);
		followFind([...helpPanel.querySelectorAll("details")]);
		const panels = {
			help: helpPanel,
			settings: makeSettingsPanel({
				back: () => void openHelpDialog({
					tab: "settings",
					toSync: true
				}),
				focusSync: toSync
			})
		};
		const names = {
			help: "Help",
			settings: "Settings"
		};
		const order = ["help", "settings"];
		const tabs = order.map((name) => makeElement("button", {
			type: "button",
			role: "tab",
			id: `pfp-tab-${name}`,
			className: "pfp-tab",
			"aria-controls": `pfp-tabpanel-${name}`,
			text: names[name],
			onclick: () => select(name),
			onkeydown: (event) => {
				const step = {
					ArrowRight: 1,
					ArrowLeft: -1
				}[event.key];
				if (!step) return;
				event.preventDefault();
				const next = order[(order.indexOf(name) + step + order.length) % order.length];
				select(next);
				tabs[order.indexOf(next)].focus();
			}
		}));
		for (const name of order) {
			panels[name].id = `pfp-tabpanel-${name}`;
			panels[name].setAttribute("role", "tabpanel");
			panels[name].setAttribute("aria-labelledby", `pfp-tab-${name}`);
		}
		function select(shown) {
			order.forEach((name, i) => {
				const on = name === shown;
				tabs[i].setAttribute("aria-selected", String(on));
				tabs[i].tabIndex = on ? 0 : -1;
				panels[name].hidden = !on;
			});
		}
		select(tab);
		openModal({
			heading: "Help & Settings",
			body: [
				makeElement("div", {
					className: "pfp-tabs",
					role: "tablist",
					"aria-label": "Help & Settings"
				}, tabs),
				panels.help,
				panels.settings
			],
			buttons: [],
			closeText: "Close"
		});
	}
	function drawInChunks(list, items, draw, first) {
		let drawn = 0;
		const button = makeElement("button", {
			type: "button",
			className: "pfp-link-button",
			onclick: () => drawNext(200)
		});
		const more = makeElement("li", { className: "pfp-import-more" }, [button]);
		const drawNext = (count) => {
			const next = items.slice(drawn, drawn + count);
			drawn += next.length;
			const left = items.length - drawn;
			if (more.isConnected) more.before(...next.map(draw));
			else list.append(...next.map(draw));
			if (!left) {
				more.remove();
				return;
			}
			button.textContent = `Show ${Math.min(left, 200).toLocaleString("en")} more (${left.toLocaleString("en")} not shown)`;
			if (!more.isConnected) list.append(more);
		};
		drawNext(first);
	}
	var importFileHandler = null;
	function leftOutText(invalid) {
		const parts = Object.entries(invalid).map(([reason, n]) => `${IMPORT_REASONS[reason] || reason}: ${n}`);
		if (!parts.length) return "";
		return ` · ${Object.values(invalid).reduce((sum, n) => sum + n, 0)} left out (${parts.join(", ")})`;
	}
	function openImportDialog(user, file = null) {
		if (isOverlayOpen()) {
			if (file && importFileHandler) importFileHandler(file);
			else if (file) showToast("Close the open window first, then drop the file again.", { error: true });
			return;
		}
		let parsed = null;
		let local = [];
		let readSeq = 0;
		let pasteTimer = 0;
		let busy = false;
		const skip = new Set();
		const fileInput = makeElement("input", {
			type: "file",
			accept: ".json,application/json",
			hidden: true,
			onchange: () => {
				const [chosen] = fileInput.files;
				fileInput.value = "";
				if (chosen) loadFile(chosen);
			}
		});
		const fileName = makeElement("span", { className: "pfp-import-file" });
		const pasteBox = makeElement("textarea", {
			name: "paste",
			rows: 3,
			spellcheck: "false",
			autocomplete: "off",
			"aria-label": "Exported text",
			placeholder: "Or paste the text copied with Export",
			oninput: () => {
				clearTimeout(pasteTimer);
				pasteTimer = setTimeout(() => {
					fileName.textContent = "";
					read(pasteBox.value);
				}, 250);
			}
		});
		const errorLine = makeElement("p", {
			className: "pfp-form-error",
			role: "alert",
			hidden: true
		});
		const preview = makeElement("div", { className: "pfp-import-preview" });
		const countsLine = makeElement("p", { className: "pfp-import-counts" });
		const limitLine = makeElement("p", {
			className: "pfp-import-warning",
			hidden: true
		});
		const memoBox = makeElement("input", {
			type: "checkbox",
			name: "memos",
			checked: true,
			onchange: update
		});
		let hintDismissed = true;
		const syncHint = makeElement("div", {
			className: "pfp-sync-hint",
			role: "note",
			hidden: true
		}, [makeElement("p", { text: "Sync through GitHub keeps this list the same on your devices, with no exporting and importing." }), makeElement("span", { className: "pfp-sync-hint-buttons" }, [makeElement("button", {
			type: "button",
			text: "Turn on sync…",
			onclick: () => {
				overlays.dialogClose?.();
				openSyncDialog(user);
			}
		}), makeElement("button", {
			type: "button",
			className: "pfp-link-button",
			text: "Don't show again",
			onclick: () => {
				hintDismissed = true;
				syncHint.hidden = true;
				dismissSyncHint(user.id).catch((err) => console.warn(LOG_PREFIX, err));
			}
		})])]);
		const showHint = () => {
			syncHint.hidden = hintDismissed || parsed?.mode !== "sync" || !isSyncAllowed() || Boolean(syncTokenFor(user.id));
		};
		isSyncHintDismissed(user.id).then((dismissed) => {
			hintDismissed = dismissed;
			showHint();
		}, (err) => console.warn(LOG_PREFIX, err));
		const applyButton = makeElement("button", {
			type: "button",
			className: "button-primary",
			text: "Apply",
			disabled: true,
			onclick: apply
		});
		function setError(message) {
			errorLine.textContent = message;
			errorLine.hidden = !message;
		}
		async function loadFile(chosen) {
			clearTimeout(pasteTimer);
			pasteBox.value = "";
			fileName.textContent = chosen.name;
			const seq = ++readSeq;
			try {
				const text = await readImportFile(chosen);
				if (seq === readSeq) await read(text);
			} catch (err) {
				if (seq !== readSeq) return;
				parsed = null;
				setError(err.message || String(err));
				show();
			}
		}
		async function read(text) {
			const seq = ++readSeq;
			parsed = null;
			skip.clear();
			const result = text.trim() ? parseImport(text, user) : null;
			if (result && result.ok) try {
				local = await listAllRecords(user.id);
			} catch (err) {
				if (seq !== readSeq) return;
				setError(describeError(err));
				show();
				return;
			}
			if (seq !== readSeq) return;
			parsed = result && result.ok ? result : null;
			setError(result && !result.ok ? result.error : "");
			show();
		}
		function plan() {
			return parsed.mode === "sync" ? planSync(user.id, local, parsed.pages) : planAdd(user.id, local, parsed.pages, {
				includeMemos: memoBox.checked,
				skip,
				now: Date.now()
			});
		}
		function changeList(heading, items, describe, className = "") {
			if (!items.length) return [];
			const list = makeElement("ul", { className: "pfp-import-changes" });
			drawInChunks(list, items, (item) => {
				const [title, address] = describe(item);
				return makeElement("li", {}, [makeElement("span", { text: title }), makeElement("span", {
					className: "pfp-import-item-url",
					text: address
				})]);
			}, 20);
			return [makeElement("p", {
				className,
				text: `${heading} ${countOf(items.length, "saved page")}:`
			}), list];
		}
		function show() {
			if (!parsed) {
				preview.replaceChildren();
				update();
				return;
			}
			const from = parsed.userName ? `@${parsed.userName}` : "no name";
			const line = (text, className = "") => makeElement("p", {
				className,
				text
			});
			const nodes = [];
			if (parsed.mode === "sync") {
				const { added, changed, removed } = plan();
				nodes.push(line(`From ${from}: a Backup of this account. It is merged into this list; the newer change wins.`));
				if (parsed.userName && parsed.userName.toLowerCase() !== user.name.toLowerCase()) nodes.push(line(`It names the account @${parsed.userName}, not @${user.name}. Apply only if you made this export.`, "pfp-import-warning"));
				nodes.push(countsLine, limitLine, syncHint);
				nodes.push(...changeList("It adds", added, (page) => [page.title, toSitePath(page.url)]), ...changeList("It changes", changed, ({ before, after, fields }) => [before.title === after.title ? after.title : `${before.title} → ${after.title}`, (before.url === after.url ? toSitePath(after.url) : `${toSitePath(before.url)} → ${toSitePath(after.url)}`) + (fields.length ? ` · ${fields.join(", ")}` : "")]), ...changeList("It removes", removed, (page) => [page.title, toSitePath(page.url)], "pfp-import-warning"));
			} else {
				nodes.push(line(`From ${from}: pages to add to your list. Nothing saved here changes.`));
				nodes.push(countsLine, limitLine);
				const saved = new Set(local.filter(isActive).map((record) => record.url));
				if (parsed.pages.some((page) => page.memo && !saved.has(page.url))) nodes.push(makeElement("label", { className: "pfp-check" }, [memoBox, "Include memos"]));
				const pages = parsed.pages;
				const tickOf = (page) => {
					const already = saved.has(page.url);
					const tick = makeElement("input", {
						type: "checkbox",
						checked: !already && !skip.has(page.url),
						disabled: already,
						onchange: () => {
							if (tick.checked) skip.delete(page.url);
							else skip.add(page.url);
							update();
						}
					});
					return makeElement("li", {}, [makeElement("label", { className: "pfp-check pfp-import-item" }, [tick, makeElement("span", {}, [makeElement("span", { text: page.title }), makeElement("span", {
						className: "pfp-import-item-url",
						text: already ? `${toSitePath(page.url)} · saved` : toSitePath(page.url)
					})])])]);
				};
				const list = makeElement("ul", { className: "pfp-import-list" });
				drawInChunks(list, pages, tickOf, 200);
				const addable = pages.filter((page) => !saved.has(page.url));
				const tickAll = (on) => {
					for (const { url } of addable) if (on) skip.delete(url);
					else skip.add(url);
					const boxes = list.querySelectorAll("input[type=\"checkbox\"]:not(:disabled)");
					for (const box of boxes) box.checked = on;
					update();
				};
				const choice = (text, on) => makeElement("button", {
					type: "button",
					className: "pfp-link-button",
					text,
					onclick: () => tickAll(on)
				});
				if (addable.length > 1) nodes.push(makeElement("p", { className: "pfp-import-select" }, [
					choice("Select all", true),
					" · ",
					choice("Select none", false)
				]));
				nodes.push(list);
			}
			preview.replaceChildren(...nodes);
			showHint();
			update();
		}
		function update() {
			if (!parsed) {
				applyButton.disabled = true;
				return;
			}
			const planned = plan();
			const { counts } = planned;
			const parts = parsed.mode === "sync" ? [
				[counts.added, "new"],
				[counts.updated, "updated"],
				[counts.removed, "removed"],
				[counts.unchanged, "unchanged"]
			] : [[counts.added, "to add"], [counts.already, "already saved"]];
			countsLine.textContent = parts.filter(([n], i) => n || i < 2).map(([n, label]) => `${n} ${label}`).join(" · ") + leftOutText(parsed.invalid);
			const changes = parsed.mode === "sync" ? counts.added + counts.updated + counts.removed : counts.added;
			const total = savedAfter(local, planned);
			const over = total > ENTRY_LIMIT;
			const limit = ENTRY_LIMIT.toLocaleString("en");
			const room = Math.max(0, ENTRY_LIMIT - local.filter(isActive).length);
			limitLine.textContent = !over ? "" : parsed.mode === "sync" ? `This would make ${total.toLocaleString("en")} pages, over the limit of ${limit}. Remove some pages first.` : `Only ${countOf(room, "more page")} fit (the limit is ${limit}). Untick some to go on.`;
			limitLine.hidden = !over;
			applyButton.disabled = busy || changes === 0 || over;
		}
		async function apply() {
			if (!parsed || busy) return;
			busy = true;
			update();
			try {
				const counts = await applyImport(user, parsed, {
					includeMemos: memoBox.checked,
					skip
				});
				close();
				showToast(parsed.mode === "sync" ? `Imported: ${counts.added} new, ${counts.updated} updated, ${counts.removed} removed.` : `Added ${countOf(counts.added, "saved page")}.`, { long: true });
				notifyPagesChanged();
			} catch (err) {
				console.error(LOG_PREFIX, err);
				setError(describeError(err));
				busy = false;
				update();
			}
		}
		const close = openModal({
			heading: "Import Favorite Pages",
			body: [
				makeElement("div", { className: "pfp-import-source" }, [
					makeElement("button", {
						type: "button",
						text: "Choose file…",
						onclick: () => fileInput.click()
					}),
					fileName,
					fileInput
				]),
				pasteBox,
				errorLine,
				preview
			],
			buttons: [applyButton],
			onClose: () => {
				clearTimeout(pasteTimer);
				readSeq++;
				importFileHandler = null;
			}
		});
		if (!close) return;
		importFileHandler = loadFile;
		if (file) loadFile(file);
	}
	function initImportDrop(user) {
		const overlay = makeElement("div", {
			className: "pfp-drop-overlay",
			hidden: true,
			"aria-hidden": "true"
		}, [makeElement("p", { text: "Drop the exported file to import it" })]);
		document.body.appendChild(overlay);
		let depth = 0;
		const carriesFiles = (event) => Boolean(event.dataTransfer) && [...event.dataTransfer.types].includes("Files");
		window.addEventListener("dragenter", (event) => {
			if (!carriesFiles(event)) return;
			depth++;
			overlay.hidden = false;
		});
		window.addEventListener("dragleave", (event) => {
			if (!carriesFiles(event)) return;
			depth = Math.max(0, depth - 1);
			if (!depth) overlay.hidden = true;
		});
		window.addEventListener("dragover", (event) => {
			if (!carriesFiles(event)) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = "copy";
		});
		window.addEventListener("drop", (event) => {
			if (!carriesFiles(event)) return;
			event.preventDefault();
			depth = 0;
			overlay.hidden = true;
			const [file] = event.dataTransfer.files;
			if (file) openImportDialog(user, file);
		});
	}
	var REMOVED_TEXT = "Removed from Favorite Pages.";
	async function confirmRemoval(title) {
		await app.settingsReady;
		if (!app.settings.confirmRemove) return {
			remove: true,
			stoppedAsking: false
		};
		const answer = await askToConfirm({
			text: `Remove "${title}" from Favorite Pages?`,
			confirm: "Remove",
			danger: true,
			askAgain: true
		});
		if (!answer.confirmed) return {
			remove: false,
			stoppedAsking: false
		};
		if (answer.dontAsk) {
			app.settings = {
				...app.settings,
				confirmRemove: false
			};
			saveSettings({ confirmRemove: false }).catch((err) => {
				console.error(LOG_PREFIX, err);
				app.settings = {
					...app.settings,
					confirmRemove: true
				};
			});
		}
		return {
			remove: true,
			stoppedAsking: answer.dontAsk
		};
	}
	function removedText(stoppedAsking) {
		return stoppedAsking ? `${REMOVED_TEXT} Help & Settings can turn the question back on.` : REMOVED_TEXT;
	}
	async function undoRemoval(userId, removal) {
		const all = removal.pages.length;
		try {
			const back = await restorePages(userId, removal);
			if (back === all) showToast(all === 1 ? "Back in Favorite Pages." : `Put back ${countOf(all, "saved page")}.`);
			else if (back) showToast(`Put back ${back} of ${countOf(all, "saved page")}; the others changed since they were removed.`, { long: true });
			else showToast(all === 1 ? "Could not undo: the page changed since it was removed." : "Could not undo: the pages changed since they were removed.", { error: true });
			if (back) notifyPagesChanged();
		} catch (err) {
			console.error(LOG_PREFIX, err);
			showToast(describeError(err), { error: true });
		}
	}
	function showRemoved(userId, removal, message) {
		showToast(message, removal.pages.length ? { action: {
			label: "Undo",
			run: () => void undoRemoval(userId, removal)
		} } : {});
	}
	async function removeSavedPage(userId, page) {
		const { remove, stoppedAsking } = await confirmRemoval(page.title);
		if (!remove) return false;
		try {
			showRemoved(userId, await removePages(userId, [page.id]), removedText(stoppedAsking));
		} catch (err) {
			console.error(LOG_PREFIX, err);
			showToast(describeError(err), { error: true });
		}
		notifyPagesChanged();
		return true;
	}
	var CATEGORIES$3 = new Set(Object.values(TAG_CATEGORY));
	var isArtistId = (id) => Number.isSafeInteger(id) && id > 0;
	var isArtistName = (name) => typeof name === "string";
	var isTagName = (tag) => typeof tag === "string" && tag.length > 0;
	var isCategory = (category) => CATEGORIES$3.has(category);
	function readEntries(raw, validKey, validValue, max) {
		if (!Array.isArray(raw)) return [];
		return raw.filter((entry) => Array.isArray(entry) && entry.length === 3 && validKey(entry[0]) && validValue(entry[1]) && Number.isFinite(entry[2])).slice(-max);
	}
	function readStored(value) {
		const row = isPlainObject(value) ? value : {};
		return {
			artists: readEntries(row.artists, isArtistId, isArtistName, ENTRY_LIMIT),
			categories: readEntries(row.categories, isTagName, isCategory, TAG_CACHE_MAX)
		};
	}
	function fresh(entries, now, ttl = () => TAG_CACHE_TTL_MS) {
		return new Map(entries.filter(([, value, at]) => at <= now && now - at < ttl(value)).map(([key, value]) => [key, value]));
	}
	function merged(entries, update, now, max) {
		if (!update || !update.size) return entries;
		return [...entries.filter(([key]) => !update.has(key)), ...[...update].map(([key, value]) => [
			key,
			value,
			now
		])].slice(-max);
	}
	async function readTagCache(userId, now) {
		const row = await withStore(STORE_SETTINGS, "readonly", (store) => requestToPromise(store.get(`${TAG_CACHE_KEY}:${userId}`)));
		const stored = readStored(row ? row.value : null);
		const artists = fresh(stored.artists, now, (name) => name ? TAG_CACHE_TTL_MS : TAG_CACHE_MISS_TTL_MS);
		return {
			artists: new Map([...artists].filter(([, name]) => name)),
			unnamedArtists: new Set([...artists].filter(([, name]) => !name).map(([id]) => id)),
			categories: fresh(stored.categories, now)
		};
	}
	async function writeTagCache(userId, update, now) {
		const key = `${TAG_CACHE_KEY}:${userId}`;
		await withStore(STORE_SETTINGS, "readwrite", async (store) => {
			const row = await requestToPromise(store.get(key));
			const stored = readStored(row ? row.value : null);
			const artists = new Map([...(update.unnamedArtists ?? []).map((id) => [id, ""]), ...update.artists ?? []]);
			const value = {
				artists: merged(stored.artists, artists, now, ENTRY_LIMIT),
				categories: merged(stored.categories, update.categories, now, TAG_CACHE_MAX)
			};
			await requestToPromise(store.put({
				key,
				value
			}));
		});
	}
	function batches(items, cost, most) {
		const out = [];
		let size = 0;
		for (const item of items) {
			const itemCost = cost(item);
			const batch = out[out.length - 1];
			if (batch && size + itemCost <= 4e3 && batch.length < most) {
				batch.push(item);
				size += itemCost;
			} else {
				out.push([item]);
				size = itemCost;
			}
		}
		return out;
	}
	async function getRows(path) {
		const response = await fetch(path, {
			credentials: "same-origin",
			headers: { Accept: "application/json" }
		});
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const rows = await response.json();
		if (!Array.isArray(rows)) throw new Error("unexpected response");
		return rows;
	}
	var CATEGORIES$2 = new Set(Object.values(TAG_CATEGORY));
	async function fetchArtistNames(ids) {
		const names = new Map();
		const unique = [...new Set(ids)];
		for (const batch of batches(unique, (id) => String(id).length + queryLength(","), QUERY_LIMIT)) {
			const params = new URLSearchParams({
				"search[id]": batch.join(","),
				only: "id,name",
				limit: String(QUERY_LIMIT)
			});
			for (const row of await getRows(`/artists.json?${params}`)) {
				const { id, name } = row || {};
				if (Number.isSafeInteger(id) && typeof name === "string" && name) names.set(id, name.toLowerCase());
			}
		}
		return names;
	}
	async function fetchTagCategories(tags) {
		const categories = new Map();
		const unique = [...new Set(tags)];
		for (const batch of batches(unique, (tag) => queryLength(tag) + queryLength(" "), 500)) {
			const params = new URLSearchParams({
				"search[name_space]": batch.join(" "),
				only: "name,category",
				limit: String(QUERY_LIMIT)
			});
			for (const row of await getRows(`/tags.json?${params}`)) {
				const { name, category } = row || {};
				if (typeof name === "string" && CATEGORIES$2.has(category)) categories.set(name, category);
			}
		}
		return categories;
	}
	var CATEGORY_PREFIXES = new Set([
		"ch",
		"co",
		"gen",
		"char",
		"copy",
		"art",
		"meta",
		"general",
		"character",
		"copyright",
		"artist"
	]);
	var EDIT_METATAGS = new Set([
		"parent",
		"-parent",
		"rating",
		"source",
		"status",
		...CATEGORY_PREFIXES,
		"newpool",
		"newfavgroup",
		"pool",
		"-pool",
		"favgroup",
		"-favgroup",
		"fav",
		"-fav",
		"child",
		"-child",
		"upvote",
		"downvote",
		"-upvote",
		"-downvote",
		"disapproved",
		"-status"
	]);
	var METATAG_NAME = /-?[a-zA-Z0-9_]+:/y;
	var CATEGORY_RANK = new Map([
		[TAG_CATEGORY.artist, 0],
		[TAG_CATEGORY.copyright, 1],
		[TAG_CATEGORY.character, 2],
		[TAG_CATEGORY.general, 3],
		[null, 4],
		[TAG_CATEGORY.meta, 5]
	]);
	var LABEL_CHARS = 4;
	function groupedWords(text) {
		const isBracket = (j, bracket) => text[j] === bracket && text[j - 1] !== "\\";
		const closes = new Map();
		const opens = [];
		const order = [];
		for (let j = 0; j < text.length; j++) if (isBracket(j, "[")) {
			opens.push(j);
			order.push(j);
		} else if (isBracket(j, "]") && opens.length) closes.set(opens.pop(), j);
		const groups = [];
		const ranges = [];
		let i = 0;
		for (const open of order) {
			if (open < i) continue;
			const start = nameBefore(text, open);
			const close = closes.get(open);
			if (start === -1 || close === void 0) continue;
			groups.push(...splitWords(text.slice(open + 1, close)));
			ranges.push({
				start,
				end: close + 1
			});
			i = close + 1;
		}
		let loose = "";
		let cursor = 0;
		for (const range of ranges) {
			loose += `${text.slice(cursor, range.start)} `;
			cursor = range.end;
		}
		loose += text.slice(cursor);
		return [...groups, ...splitWords(loose)];
	}
	function nameBefore(text, open) {
		let j = open;
		while (j > 0 && /\s/.test(text[j - 1])) j--;
		const end = j;
		while (j > 0 && /[a-zA-Z0-9_-]/.test(text[j - 1])) j--;
		return j < end ? j : -1;
	}
	function splitWords(text) {
		return text.split(/\s+/).filter((word) => word.length > 0).map((word) => word.replace(/\\\[/g, "[").replace(/\\\]/g, "]"));
	}
	function readMetatag(input, start) {
		METATAG_NAME.lastIndex = start;
		const name = METATAG_NAME.exec(input)?.[0];
		if (!name) return null;
		const metatag = name.slice(0, -1).toLowerCase();
		if (!EDIT_METATAGS.has(metatag)) return null;
		const from = start + name.length;
		const quote = input[from];
		let value;
		let end;
		if (quote === "\"" || quote === "'") {
			let i = from + 1;
			while (i < input.length && input[i] !== quote) i += input[i] === "\\" ? 2 : 1;
			if (i >= input.length) return null;
			value = input.slice(from + 1, i).replace(quote === "\"" ? /\\(["\\])/g : /\\(['\\])/g, "$1");
			end = i + 1;
		} else {
			let i = from;
			while (i < input.length && input[i] !== " ") i += input[i] === "\\" && input[i + 1] === " " ? 2 : 1;
			value = input.slice(from, i).replace(/\\ /g, " ");
			end = i;
		}
		const tag = CATEGORY_PREFIXES.has(metatag) ? value.toLowerCase().replace(/\s/g, "_") : "";
		return {
			end,
			tag
		};
	}
	function splitTagInput(text) {
		const input = groupedWords(text).join(" ");
		const tags = new Set();
		let i = 0;
		while (i < input.length) {
			if (input[i] === " ") {
				i++;
				continue;
			}
			const metatag = readMetatag(input, i);
			if (metatag) {
				if (metatag.tag) tags.add(metatag.tag);
				i = metatag.end;
				continue;
			}
			const space = input.indexOf(" ", i);
			const end = space === -1 ? input.length : space;
			let word = input.slice(i, end);
			i = end;
			if (word === "-") continue;
			if (word.startsWith("-")) {
				word = word.slice(1);
				const colon = word.indexOf(":");
				const rest = word.slice(colon + 1);
				if (colon !== -1 && rest && CATEGORY_PREFIXES.has(word.slice(0, colon).toLowerCase())) word = rest;
			}
			tags.add(word.toLowerCase());
		}
		return [...tags];
	}
	function tagFromSavedUrl(url) {
		let path;
		try {
			path = new URL(url).pathname;
		} catch {
			return null;
		}
		if (/\.(json|xml|html)$/.test(path)) return null;
		const artist = /^\/artists\/(\d+)$/.exec(path);
		if (artist) return {
			kind: "artist",
			id: Number(artist[1])
		};
		const tag = wikiTagOf(url);
		return tag ? {
			kind: "wiki",
			tag
		} : null;
	}
	function flagLabel(tag) {
		const chars = Array.from(tag);
		return chars.length <= LABEL_CHARS ? tag : `${chars.slice(0, LABEL_CHARS).join("")}…`;
	}
	function sortFlags(flags) {
		const rank = (flag) => CATEGORY_RANK.get(flag.category) ?? CATEGORY_RANK.get(null);
		return [...flags].sort((a, b) => rank(a) - rank(b) || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
	}
	function matchMemos(tags, index) {
		return tags.flatMap((tag) => {
			const memos = index.get(tag);
			return memos && memos.length ? [{
				tag,
				memos
			}] : [];
		});
	}
	async function listTagPages(userId, kinds = ["wiki", "artist"]) {
		const paths = {
			wiki: "/wiki_pages/",
			artist: "/artists/"
		};
		return (await Promise.all(kinds.map((kind) => listPagesAt(userId, paths[kind])))).flat();
	}
	async function buildMemoIndex(userId, now) {
		const about = sortPages(await listTagPages(userId), "custom", "asc").filter((page) => page.memo.trim() !== "" && isTagMemoOn(page)).flatMap((page) => {
			const tag = tagFromSavedUrl(page.url);
			return tag ? [{
				page,
				tag
			}] : [];
		});
		const ids = about.flatMap(({ tag }) => tag.kind === "artist" ? [tag.id] : []);
		const names = ids.length ? await artistNames(userId, ids, now) : new Map();
		const index = new Map();
		for (const { page, tag } of about) {
			const name = tag.kind === "wiki" ? tag.tag : names.get(tag.id);
			if (!name) continue;
			const memos = index.get(name) ?? [];
			memos.push({
				page,
				source: tag.kind
			});
			index.set(name, memos);
		}
		return index;
	}
	async function artistNames(userId, ids, now) {
		const { artists, unnamedArtists } = await readTagCache(userId, now);
		const missing = ids.filter((id) => !artists.has(id) && !unnamedArtists.has(id));
		if (!missing.length) return artists;
		try {
			const found = await fetchArtistNames(missing);
			for (const [id, name] of found) artists.set(id, name);
			await writeTagCache(userId, {
				artists: found,
				unnamedArtists: missing.filter((id) => !found.has(id))
			}, now);
		} catch (err) {
			console.warn(LOG_PREFIX, "artist names unavailable", err);
		}
		return artists;
	}
	function knownCategories(tags, index, onPage, cached) {
		const known = new Map();
		const missing = [];
		for (const tag of tags) {
			const fromArtistPage = (index.get(tag) ?? []).some((memo) => memo.source === "artist");
			const category = onPage.get(tag) ?? (fromArtistPage ? TAG_CATEGORY.artist : void 0) ?? cached.get(tag);
			if (category === void 0) missing.push(tag);
			else known.set(tag, category);
		}
		return {
			known,
			missing
		};
	}
	async function lookUpCategories(userId, missing, now) {
		if (!missing.length) return new Map();
		try {
			const found = await fetchTagCategories(missing);
			if (found.size) await writeTagCache(userId, { categories: found }, now);
			return found;
		} catch (err) {
			console.warn(LOG_PREFIX, "tag categories unavailable", err);
			return new Map();
		}
	}
	async function findArtistTwin(userId, url, now) {
		const about = tagFromSavedUrl(url);
		if (!about) return null;
		const saved = (await listTagPages(userId, [about.kind === "artist" ? "wiki" : "artist"])).flatMap((page) => {
			const tag = tagFromSavedUrl(page.url);
			return tag && tag.kind !== about.kind ? [{
				page,
				tag
			}] : [];
		});
		if (!saved.length) return null;
		if (about.kind === "artist") {
			const name = (await artistNames(userId, [about.id], now)).get(about.id);
			const twin = saved.find(({ tag }) => tag.kind === "wiki" && name !== void 0 && tag.tag === name);
			return twin ? {
				page: twin.page,
				kind: "wiki"
			} : null;
		}
		const names = await artistNames(userId, saved.flatMap(({ tag }) => tag.kind === "artist" ? [tag.id] : []), now);
		const twin = saved.find(({ tag }) => tag.kind === "artist" && names.get(tag.id) === about.tag);
		return twin ? {
			page: twin.page,
			kind: "artist"
		} : null;
	}
	function twinMessage(twin) {
		return `This artist is already saved as its ${twin.kind} page: "${twin.page.title}".`;
	}
	var saveDialogPending = false;
	function closeSaveDialog() {
		if (overlays.dialogClose) overlays.dialogClose();
	}
	async function openSaveDialog({ url = "", title = "", memo = "", editable = false } = {}) {
		const user = getCurrentUser();
		if (!user || saveDialogPending || isOverlayOpen()) return;
		if (!url && !editable) return;
		saveDialogPending = true;
		try {
			const existing = url ? await findSavedPage(user.id, url) : null;
			if (!isOverlayOpen()) renderSaveDialog(user, {
				url,
				title,
				memo,
				existing,
				editable
			});
		} catch (err) {
			console.error(LOG_PREFIX, err);
			showToast(describeError(err), { error: true });
		} finally {
			saveDialogPending = false;
		}
	}
	function makeField(tag, label, ...controls) {
		return makeElement(tag, { className: "pfp-field" }, [makeElement("span", {
			className: "pfp-field-label",
			text: label
		}), ...controls]);
	}
	function makeCounter(field, max) {
		const counter = makeElement("span", {
			className: "pfp-count",
			"aria-hidden": "true"
		});
		const update = () => {
			counter.textContent = `${field.value.length} / ${max}`;
			counter.classList.toggle("pfp-count-over", field.value.length > max);
		};
		field.addEventListener("input", update);
		update();
		return counter;
	}
	function renderSaveDialog(user, { url, title, memo, existing, editable }) {
		ensureStyles();
		const isEdit = existing !== null;
		const returnFocus = document.activeElement;
		const titleInput = makeElement("input", {
			type: "text",
			name: "title",
			maxlength: 300,
			autocomplete: "off"
		});
		titleInput.value = isEdit ? existing.title : title;
		const memoInput = makeElement("textarea", {
			name: "memo",
			rows: 3,
			maxlength: MEMO_MAX
		});
		memoInput.value = isEdit ? existing.memo : memo;
		let fixedUrl = isEdit ? existing.url : url && !editable ? defaultSaveUrl(url, app.settings.openLatest) : url;
		const shownPath = fixedUrl ? toSitePath(fixedUrl) : "";
		const urlInput = editable ? makeElement("input", {
			type: "text",
			name: "url",
			autocomplete: "off",
			spellcheck: "false",
			inputmode: "url",
			placeholder: "/posts?tags=...",
			oninput: () => scheduleUrlCheck()
		}) : null;
		if (urlInput) urlInput.value = shownPath;
		const urlView = urlInput || makeElement("span", {
			className: "pfp-url-text",
			text: shownPath
		});
		const typeChip = makeElement("span", { className: "pfp-chip" });
		const urlError = makeElement("p", {
			className: "pfp-field-error",
			"aria-live": "polite"
		});
		const twinNote = makeElement("p", {
			className: "pfp-field-note",
			"aria-live": "polite",
			hidden: true
		});
		const watchNote = makeElement("p", {
			className: "pfp-field-note",
			"aria-live": "polite",
			hidden: true
		});
		const latestBox = makeElement("input", {
			type: "checkbox",
			name: "latest",
			onchange: onLatestToggle
		});
		const latestText = makeElement("span");
		const latestField = makeElement("label", { className: "pfp-check" }, [latestBox, latestText]);
		const tagMemoBox = makeElement("input", {
			type: "checkbox",
			name: "tagMemo",
			checked: isEdit ? isTagMemoOn(existing) : true,
			onchange: () => {
				tagMemoChoice = tagMemoBox.checked;
			}
		});
		let tagMemoChoice = tagMemoBox.checked;
		const tagMemoField = makeElement("label", { className: "pfp-check" }, [tagMemoBox, makeElement("span", { text: "Show this memo while tagging" })]);
		const syncTagMemoBox = () => {
			const empty = memoInput.value.trim() === "";
			tagMemoBox.disabled = empty;
			tagMemoBox.checked = !empty && tagMemoChoice;
			tagMemoField.classList.toggle("pfp-disabled", empty);
		};
		memoInput.addEventListener("input", syncTagMemoBox);
		syncTagMemoBox();
		const formError = makeElement("p", {
			className: "pfp-form-error",
			role: "alert"
		});
		const primary = makeElement("button", {
			type: "submit",
			className: "button-primary",
			text: isEdit ? "Update" : "Save"
		});
		const removeButton = isEdit ? makeElement("button", {
			type: "button",
			className: "button-outline-danger",
			text: "Remove",
			onclick: onRemove
		}) : null;
		const form = makeElement("form", {
			className: "pfp-dialog",
			role: "dialog",
			"aria-modal": "true",
			"aria-labelledby": "pfp-dialog-heading",
			tabindex: -1,
			novalidate: true,
			onsubmit: onSubmit,
			onkeydown: onKeydown
		}, [
			makeElement("h2", {
				id: "pfp-dialog-heading",
				className: "pfp-dialog-heading",
				text: isEdit ? "Edit favorite page" : "Save to Favorite Pages"
			}),
			makeField("label", "Title", titleInput, makeCounter(titleInput, 300)),
			makeField("label", "Memo", memoInput, makeCounter(memoInput, MEMO_MAX)),
			makeField(urlInput ? "label" : "div", "URL", makeElement("span", { className: "pfp-url-row" }, [urlView, typeChip]), urlError),
			twinNote,
			watchNote,
			latestField,
			tagMemoField,
			formError,
			makeElement("div", { className: "pfp-dialog-buttons" }, [
				primary,
				removeButton,
				makeElement("button", {
					type: "button",
					text: "Cancel",
					onclick: close
				})
			])
		]);
		let pressedBackdrop = false;
		const openedAt = Date.now();
		const overlay = makeElement("div", {
			id: DIALOG_ID,
			className: "pfp-overlay",
			onpointerdown: (event) => {
				pressedBackdrop = event.target === overlay && Date.now() - openedAt >= 500;
			},
			onclick: (event) => {
				if (pressedBackdrop && event.target === overlay) closeAsked();
			}
		}, [form]);
		let checkedUrl = null;
		let checkSeq = 0;
		let twin = null;
		let prefilledMemo = null;
		let checkTimer = 0;
		let busy = false;
		function setMessage(node, message) {
			node.textContent = message;
			node.hidden = !message;
		}
		function updateButtons() {
			primary.disabled = busy || checkedUrl === null;
			if (removeButton) removeButton.disabled = busy;
		}
		function applyGate() {
			const raw = urlInput ? urlInput.value : fixedUrl;
			const checked = sanitizeUrl(raw);
			const kind = checked.ok ? latestKind(checked.url) : null;
			latestField.hidden = !kind;
			latestText.textContent = kind ? LATEST_LABELS[kind] : "";
			latestBox.checked = checked.ok && Boolean(kind) && isLatest(checked.url);
			tagMemoField.hidden = !checked.ok || tagFromSavedUrl(checked.url) === null;
			const problem = checked.ok && isEdit && isWatched(existing) ? watchProblem(checked.url) : null;
			setMessage(watchNote, problem ? `Updating stops watching it for new ${watchedNoun(existing.url)}: ${problem}` : "");
			if (!checked.ok) {
				typeChip.textContent = "?";
				setMessage(urlError, raw.trim() ? REJECT_MESSAGES[checked.reason] : "");
				if (urlInput) urlInput.setAttribute("aria-invalid", "true");
				return null;
			}
			typeChip.textContent = classify(checked.url);
			setMessage(urlError, "");
			if (urlInput) urlInput.removeAttribute("aria-invalid");
			return checked.url;
		}
		function onLatestToggle() {
			if (urlInput) {
				const checked = sanitizeUrl(urlInput.value);
				if (!checked.ok) return;
				urlInput.value = toSitePath(withLatest(checked.url, latestBox.checked));
			} else {
				fixedUrl = withLatest(url, latestBox.checked);
				urlView.textContent = toSitePath(fixedUrl);
			}
			scheduleUrlCheck();
		}
		async function lookUpTwin(url) {
			if (isEdit || !tagFromSavedUrl(url)) return null;
			try {
				return await findArtistTwin(user.id, url, Date.now());
			} catch (err) {
				console.warn(LOG_PREFIX, "artist twin check failed", err);
				return null;
			}
		}
		function setMemo(text) {
			memoInput.value = text;
			memoInput.dispatchEvent(new Event("input", { bubbles: true }));
		}
		function setTwin(next) {
			twin = next;
			primary.textContent = twin ? "Move it here" : isEdit ? "Update" : "Save";
			twinNote.hidden = !twin;
			if (twin) {
				twinNote.textContent = `${twinMessage(twin)} Moving it here keeps its memo, place and pin.`;
				if (memoInput.value.trim() === "" && twin.page.memo) {
					setMemo(twin.page.memo);
					prefilledMemo = twin.page.memo;
				}
				tagMemoChoice = isTagMemoOn(twin.page);
				syncTagMemoBox();
			} else if (prefilledMemo !== null) {
				if (memoInput.value === prefilledMemo) setMemo("");
				prefilledMemo = null;
			}
		}
		function scheduleUrlCheck() {
			clearTimeout(checkTimer);
			const seq = ++checkSeq;
			checkedUrl = null;
			setTwin(null);
			const candidate = applyGate();
			updateButtons();
			if (candidate === null) return;
			checkTimer = setTimeout(async () => {
				let message = "";
				try {
					const holder = await getPageByUrl(user.id, candidate);
					if (holder && (!isEdit || holder.id !== existing.id)) message = `Already saved as "${holder.title}".`;
				} catch (err) {
					message = describeError(err);
				}
				const found = message ? null : await lookUpTwin(candidate);
				if (seq !== checkSeq) return;
				setMessage(urlError, message);
				setTwin(found);
				if (!message) checkedUrl = candidate;
				updateButtons();
			}, 150);
		}
		function setBusy(value) {
			busy = value;
			updateButtons();
		}
		async function onSubmit(event) {
			event.preventDefault();
			if (busy || checkedUrl === null) return;
			setBusy(true);
			const fields = {
				url: checkedUrl,
				title: titleInput.value,
				memo: memoInput.value,
				...tagMemoField.hidden || tagMemoBox.disabled ? {} : { tagMemo: tagMemoBox.checked }
			};
			try {
				const moved = twin;
				if (isEdit) await updatePage(user.id, existing.id, fields);
				else if (moved) await updatePage(user.id, moved.page.id, fields);
				else await savePage(user.id, fields);
				const unwatched = !watchNote.hidden;
				close();
				showToast(isEdit ? unwatched ? "Updated. No longer watched." : "Updated." : moved ? `Moved here from its ${moved.kind} page.` : "Saved to Favorite Pages.");
				notifyPagesChanged();
			} catch (err) {
				console.error(LOG_PREFIX, err);
				setMessage(formError, describeError(err));
				setBusy(false);
			}
		}
		async function onRemove() {
			if (busy) return;
			setBusy(true);
			const { remove, stoppedAsking } = await confirmRemoval(existing.title);
			if (!remove) {
				setBusy(false);
				removeButton?.focus();
				return;
			}
			try {
				const removal = await removePages(user.id, [existing.id]);
				close();
				showRemoved(user.id, removal, removedText(stoppedAsking));
				notifyPagesChanged();
			} catch (err) {
				console.error(LOG_PREFIX, err);
				setMessage(formError, describeError(err));
				setBusy(false);
			}
		}
		function onKeydown(event) {
			event.stopPropagation();
			if (event.isComposing) return;
			if (event.key === "Escape") {
				event.preventDefault();
				closeAsked();
			} else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
				event.preventDefault();
				form.requestSubmit();
			} else if (event.key === "Tab") trapFocus(event, form);
		}
		let stopFitting = () => {};
		let stopKeys = () => {};
		const opened = {
			title: titleInput.value,
			memo: memoInput.value,
			url: urlInput?.value ?? ""
		};
		let asking = false;
		async function closeAsked() {
			if (!(titleInput.value !== opened.title || memoInput.value !== opened.memo && memoInput.value !== prefilledMemo || urlInput !== null && urlInput.value !== opened.url)) {
				close();
				return;
			}
			if (asking) return;
			asking = true;
			const { confirmed } = await askToConfirm({
				text: isEdit ? "Discard your changes?" : "Discard this page?",
				detail: isEdit ? "What you changed here is not saved." : "It is not saved, and what you typed here is lost.",
				confirm: "Discard",
				cancel: "Keep editing",
				danger: true
			});
			asking = false;
			if (confirmed) close();
		}
		function close() {
			if (!isShown$1(overlay)) return;
			clearTimeout(checkTimer);
			checkSeq++;
			stopFitting();
			stopKeys();
			hideOverlay(overlay);
			overlays.dialogClose = null;
			if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
		}
		checkedUrl = applyGate();
		if (checkedUrl !== null && !isEdit && tagFromSavedUrl(checkedUrl)) {
			const initialUrl = checkedUrl;
			const seq = ++checkSeq;
			checkedUrl = null;
			lookUpTwin(initialUrl).then((found) => {
				if (seq !== checkSeq) return;
				setTwin(found);
				checkedUrl = initialUrl;
				updateButtons();
			});
		}
		setMessage(urlError, urlError.textContent);
		setMessage(formError, "");
		updateButtons();
		overlays.dialogClose = close;
		keepTouches(overlay);
		showOverlay(overlay);
		stopFitting = fitToVisualViewport(overlay);
		stopKeys = holdKeys(overlay, () => void closeAsked());
		titleInput.focus();
		titleInput.select();
	}
	var BUR_LABELS = {
		pending: {
			text: "PENDING",
			tone: "pending",
			title: "Its BUR is pending"
		},
		approved: {
			text: "APPROVED",
			tone: "approved",
			title: "Its BUR was approved"
		},
		processing: {
			text: "APPROVED",
			tone: "approved",
			title: "Its BUR was approved and is being applied"
		},
		rejected: {
			text: "REJECTED",
			tone: "rejected",
			title: "Its BUR was rejected or expired"
		},
		failed: {
			text: "FAILED",
			tone: "failed",
			title: "Its BUR failed to apply"
		}
	};
	function describeStatus(state) {
		const check = state?.check;
		const alias = state?.alias;
		const chips = [];
		const gone = (text, title) => chips.push({
			text,
			tone: "gone",
			title
		});
		if (check?.deleted) gone("Deleted", check.aliasedTo ? `Merged into ${check.aliasedTo} when its tag was aliased` : "Deleted on Danbooru");
		if (check?.banned) gone("Banned", "Banned on Danbooru");
		if (check?.locked) gone("Locked", "Locked: no new posts");
		if (check?.missing) gone("Unavailable", "Danbooru did not list it: gone for good, or hidden from this account");
		const bur = check?.bur ? BUR_LABELS[check.bur] : null;
		if (bur) chips.push({ ...bur });
		if (check?.pendingBurs) chips.push({
			text: `${check.pendingBurs} PENDING`,
			tone: "pending",
			title: check.pendingBurs === 1 ? "A BUR in this topic is pending" : `${check.pendingBurs} BURs in this topic are pending`
		});
		const asking = alias && !alias.kept ? alias.to : null;
		if (asking) chips.push({
			text: `ALIASED → ${asking}`,
			tone: "alias",
			title: `This tag was aliased to ${asking}: replace, keep or remove`
		});
		if (check?.deprecated) chips.push({
			text: "DEPRECATED",
			tone: "tag",
			title: "This tag is deprecated and can't be added to new posts"
		});
		const empty = check?.empty === true && !alias;
		if (empty) chips.push({
			text: "EMPTY",
			tone: "tag",
			title: "No posts have this tag"
		});
		const dim = chips.some((chip) => chip.tone === "gone") || bur?.tone === "approved" || bur?.tone === "rejected";
		const strike = check?.deprecated === true || empty;
		return {
			chips,
			dim,
			strike,
			stale: dim || strike || asking !== null,
			alias: asking
		};
	}
	var CATEGORIES$1 = new Set(Object.values(TAG_CATEGORY));
	function startCase(name) {
		return name.replace(/_/g, " ").replace(/(?<![a-z'])[a-z]+/gi, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase());
	}
	var wikiTitleFor = (tag) => `${startCase(tag)} Wiki`;
	var artistTitleFor = (name) => `${startCase(name)} | Artist Profile`;
	async function movePage$1(userId, saved, path, [oldTitle, newTitle]) {
		const target = sanitizeUrl(path);
		if (!target.ok || await getPageByUrl(userId, target.url)) return false;
		const changes = { url: target.url };
		if (saved.title.toLowerCase() === oldTitle.toLowerCase()) changes.title = clampText(newTitle, 300);
		await updatePage(userId, saved.id, changes);
		return true;
	}
	function wikiPageUrl(tag) {
		const checked = sanitizeUrl(wikiPathOf(tag));
		return checked.ok ? checked.url : null;
	}
	function moveAliasedWiki(userId, saved, oldTag, newTag) {
		return movePage$1(userId, saved, wikiPathOf(newTag), [wikiTitleFor(oldTag), wikiTitleFor(newTag)]);
	}
	async function checkWikiAliases(userId, saved, states, scope = "daily") {
		const done = {
			changed: false,
			notes: []
		};
		const wikis = saved.map((page) => ({
			page,
			tag: wikiTagOf(page.url)
		})).filter(({ tag }) => tag);
		if (!wikis.length) return done;
		let last = null;
		try {
			if (scope === "daily") last = await claimDailyCheck(userId, "alias", Date.now());
		} catch (err) {
			console.warn(LOG_PREFIX, "wiki alias check unavailable", err);
			return done;
		}
		const asked = last === null ? wikis.filter(({ page }) => !states.get(page.id)?.check) : wikis;
		if (!asked.length) return done;
		try {
			const aliases = await fetchAliases([...new Set(asked.map((w) => w.tag))]);
			const moved = [];
			const noted = [];
			for (const { page, tag } of asked) {
				const alias = aliases.get(tag);
				if (alias?.category === TAG_CATEGORY.artist && await moveAliasedWiki(userId, page, tag, alias.to)) moved.push(`${tag} → ${alias.to}`);
				else noted.push({
					id: page.id,
					url: page.url,
					to: alias ? alias.to : null
				});
			}
			const changed = await recordAliases(userId, noted);
			done.changed = moved.length > 0 || changed.length > 0;
			if (moved.length) done.notes.push(`Moved ${countOf(moved.length, "artist wiki page")} to ${moved.length === 1 ? "the tag it was" : "the tags they were"} aliased to: ${listSome(moved)}.`);
		} catch (err) {
			console.warn(LOG_PREFIX, "wiki alias check failed", err);
			if (last !== null) restoreDailyCheckTime(userId, "alias", last).catch(() => {});
		}
		return done;
	}
	async function fetchAliases(tags) {
		const aliases = new Map();
		for (const batch of batches(tags, (tag) => queryLength(tag) + queryLength(" "), 500)) {
			const params = new URLSearchParams({
				"search[antecedent_name_space]": batch.join(" "),
				"search[status]": "active",
				only: "antecedent_name,consequent_name,consequent_tag[category]",
				limit: String(QUERY_LIMIT)
			});
			for (const row of await getRows(`/tag_aliases.json?${params}`)) {
				const { antecedent_name: from, consequent_name: to, consequent_tag: tag } = row || {};
				if (typeof from === "string" && typeof to === "string" && to && from !== to) {
					const category = tag ? tag.category : void 0;
					aliases.set(from, {
						to,
						category: CATEGORIES$1.has(category) ? category : null
					});
				}
			}
		}
		return aliases;
	}
	async function moveMergedArtists(userId, merged) {
		if (!merged.length) return [];
		const ids = await fetchArtistIds([...new Set(merged.map((m) => m.to))]);
		const moved = [];
		for (const { page, from, to } of merged) {
			const id = ids.get(to);
			if (id !== void 0 && await movePage$1(userId, page, `/artists/${id}`, [artistTitleFor(from), artistTitleFor(to)])) moved.push(`${from} → ${to}`);
		}
		return moved;
	}
	async function fetchArtistIds(names) {
		const ids = new Map();
		for (const batch of batches(names, (name) => queryLength(name) + queryLength(" "), 500)) {
			const params = new URLSearchParams({
				"search[name_space]": batch.join(" "),
				"search[is_deleted]": "false",
				only: "id,name",
				limit: String(QUERY_LIMIT)
			});
			for (const row of await getRows(`/artists.json?${params}`)) {
				const { id, name } = row || {};
				if (Number.isSafeInteger(id) && id > 0) {
					if (typeof name === "string") ids.set(name, id);
				}
			}
		}
		return ids;
	}
	function listSome(items) {
		const shown = items.slice(0, 3).join(", ");
		return items.length > 3 ? `${shown} and ${items.length - 3} more` : shown;
	}
	var ORDER = [
		"post",
		"pool",
		"forumTopic",
		"forumPost",
		"comment",
		"artist",
		"bur",
		"tag"
	];
	var STATUSES = new Set(BUR_STATUSES);
	var CATEGORIES = new Set(Object.values(TAG_CATEGORY));
	var MAX_BUR_PAGES = 10;
	var asRow = (row) => row && typeof row === "object" ? row : {};
	var isId = (value) => Number.isSafeInteger(value) && value > 0;
	function flags(found) {
		return Object.fromEntries(Object.entries(found).filter(([, value]) => value !== void 0));
	}
	async function rowsFor(path, param, ids, only, { more = {}, most = QUERY_LIMIT, wrap = (list) => list } = {}) {
		const rows = [];
		for (const batch of batches(ids, (id) => String(id).length + queryLength(","), most)) {
			const params = new URLSearchParams({
				[param]: wrap(batch.join(",")),
				...more,
				only,
				limit: String(most)
			});
			rows.push(...(await getRows(`${path}?${params}`)).map(asRow));
		}
		return rows;
	}
	function byId(rows, idField, read) {
		const found = new Map();
		for (const row of rows) if (isId(row[idField])) found.set(row[idField], flags(read(row)));
		return found;
	}
	var deleted = (row) => ({ deleted: row.is_deleted === true || void 0 });
	var burStatus = (row) => STATUSES.has(row.status) ? row.status : void 0;
	async function checkPosts(ids) {
		return { findings: byId(await rowsFor("/posts.json", "tags", ids, "id,is_deleted,is_banned", {
			most: 200,
			wrap: (list) => `id:${list}`
		}), "id", (row) => ({
			...deleted(row),
			banned: row.is_banned === true || void 0
		})) };
	}
	async function checkPools(ids) {
		return { findings: byId(await rowsFor("/pools.json", "search[id]", ids, "id,is_deleted"), "id", deleted) };
	}
	async function checkComments(ids) {
		return { findings: byId(await rowsFor("/comments.json", "search[id]", ids, "id,is_deleted"), "id", deleted) };
	}
	async function checkForumTopics(ids) {
		const rows = await rowsFor("/forum_topics.json", "search[id]", ids, "id,is_deleted,is_locked");
		const pending = await pendingBurs(ids);
		return { findings: byId(rows, "id", (row) => ({
			...deleted(row),
			locked: row.is_locked === true || void 0,
			pendingBurs: pending.get(row.id)
		})) };
	}
	async function pendingBurs(topicIds) {
		const counts = new Map();
		for (const batch of batches(topicIds, (id) => String(id).length + queryLength(","), QUERY_LIMIT)) for (let page = 1; page <= MAX_BUR_PAGES; page++) {
			const rows = (await getRows(`/bulk_update_requests.json?${new URLSearchParams({
				"search[forum_topic_id]": batch.join(","),
				"search[status]": "pending",
				only: "forum_topic_id",
				limit: String(QUERY_LIMIT),
				page: String(page)
			})}`)).map(asRow);
			for (const { forum_topic_id: id } of rows) if (isId(id)) counts.set(id, (counts.get(id) || 0) + 1);
			if (rows.length < 1e3) break;
		}
		return counts;
	}
	async function checkForumPosts(ids) {
		const rows = await rowsFor("/forum_posts.json", "search[id]", ids, "id,is_deleted");
		const burs = await rowsFor("/bulk_update_requests.json", "search[forum_post_id]", ids, "forum_post_id,status");
		const made = new Map(burs.map((row) => [row.forum_post_id, burStatus(row)]));
		return { findings: byId(rows, "id", (row) => ({
			...deleted(row),
			bur: made.get(row.id)
		})) };
	}
	async function checkArtists(ids) {
		const rows = await rowsFor("/artists.json", "search[id]", ids, "id,name,is_deleted,is_banned,tag_alias[consequent_name]");
		const artists = new Map();
		for (const { id, name } of rows) if (isId(id) && typeof name === "string" && name) artists.set(id, name.toLowerCase());
		return {
			artists,
			findings: byId(rows, "id", (row) => {
				const alias = asRow(row.tag_alias).consequent_name;
				return {
					...deleted(row),
					banned: row.is_banned === true || void 0,
					aliasedTo: row.is_deleted === true && typeof alias === "string" && alias ? alias : void 0
				};
			})
		};
	}
	async function checkBurs(ids) {
		return { findings: byId(await rowsFor("/bulk_update_requests.json", "search[id]", ids, "id,status"), "id", (row) => ({ bur: burStatus(row) })) };
	}
	async function checkTags(tags) {
		const findings = new Map();
		const categories = new Map();
		for (const batch of batches(tags, (tag) => queryLength(tag) + queryLength(" "), 500)) {
			const params = new URLSearchParams({
				"search[name_space]": batch.join(" "),
				only: "name,category,is_deprecated,post_count",
				limit: String(QUERY_LIMIT)
			});
			for (const row of (await getRows(`/tags.json?${params}`)).map(asRow)) {
				const { name, category } = row;
				if (typeof name !== "string" || !name) continue;
				findings.set(name, flags({
					deprecated: row.is_deprecated === true || void 0,
					empty: row.post_count === 0 || void 0
				}));
				if (CATEGORIES.has(category)) categories.set(name, category);
			}
		}
		return {
			findings,
			categories
		};
	}
	var CHECKS = {
		post: (keys) => checkPosts(keys),
		pool: (keys) => checkPools(keys),
		forumTopic: (keys) => checkForumTopics(keys),
		forumPost: (keys) => checkForumPosts(keys),
		comment: (keys) => checkComments(keys),
		artist: (keys) => checkArtists(keys),
		bur: (keys) => checkBurs(keys),
		tag: (keys) => checkTags(keys)
	};
	async function followMergedArtists(userId, pages, answer) {
		return moveMergedArtists(userId, pages.flatMap((page) => {
			const to = answer.findings.get(page.target.key)?.aliasedTo;
			const from = answer.artists?.get(page.target.key);
			return to && from ? [{
				page,
				from,
				to
			}] : [];
		}));
	}
	function mergedNotes(moved) {
		return moved.length ? [`Moved ${countOf(moved.length, "artist page")} to ${moved.length === 1 ? "the artist it was" : "the artists they were"} merged into: ${listSome([...moved])}.`] : [];
	}
	function recordChunk(kind) {
		if (kind === "post") return 200;
		return kind === "tag" ? 500 : QUERY_LIMIT;
	}
	async function refreshTagCache(userId, answer, now) {
		if (!answer.artists?.size && !answer.categories?.size) return;
		const cache = await readTagCache(userId, now);
		const artists = new Map([...answer.artists || []].filter(([id]) => cache.artists.has(id) || cache.unnamedArtists.has(id)));
		const categories = new Map([...answer.categories || []].filter(([tag]) => cache.categories.has(tag)));
		if (artists.size || categories.size) await writeTagCache(userId, {
			artists,
			categories
		}, now);
	}
	async function checkKind(userId, kind, pages, scope) {
		const none = {
			changed: false,
			notes: []
		};
		let last = null;
		try {
			if (scope === "daily") last = await claimDailyCheck(userId, kind, Date.now());
		} catch (err) {
			console.warn(LOG_PREFIX, `${kind} check unavailable`, err);
			return none;
		}
		const asked = last === null ? pages.filter((page) => page.unchecked) : pages;
		if (!asked.length) return none;
		const keys = [...new Set(asked.map((page) => page.target.key))];
		const size = recordChunk(kind);
		const moved = [];
		let changed = false;
		for (let start = 0; start < keys.length; start += size) {
			const part = new Set(keys.slice(start, start + size));
			const partPages = asked.filter((page) => part.has(page.target.key));
			const now = Date.now();
			let answer;
			try {
				answer = await CHECKS[kind]([...part]);
				if (kind === "artist") moved.push(...await followMergedArtists(userId, partPages, answer));
				const recorded = await recordChecks(userId, partPages.map(({ id, url, target }) => ({
					id,
					url,
					check: {
						checkedAt: now,
						...answer.findings.get(target.key) || (kind === "tag" ? {} : { missing: true })
					}
				})));
				changed ||= recorded.length > 0;
			} catch (err) {
				console.warn(LOG_PREFIX, `${kind} check failed`, err);
				if (last !== null) restoreDailyCheckTime(userId, kind, last).catch(() => {});
				break;
			}
			await refreshTagCache(userId, answer, now).catch((err) => console.warn(LOG_PREFIX, "tag cache refresh failed", err));
		}
		const notes = mergedNotes(moved);
		return {
			changed: changed || notes.length > 0,
			notes
		};
	}
	var TITLE_IN_TOAST = 40;
	async function newlyStale(userId, saved, before) {
		const after = await listPageStates(userId);
		const stale = sortPages(saved, "custom", "asc").filter(({ id }) => describeStatus(after.get(id)).stale && !describeStatus(before.get(id)).stale);
		if (!stale.length) return {
			changed: false,
			notes: []
		};
		const titles = stale.map(({ title }) => {
			const chars = Array.from(title);
			return chars.length > TITLE_IN_TOAST ? `${chars.slice(0, 39).join("")}…` : title;
		});
		return {
			changed: false,
			notes: [`${countOf(stale.length, "saved page")} ${stale.length === 1 ? "needs" : "need"} a look: ${listSome(titles)}. The Stale filter lists them.`]
		};
	}
	function checkPageStates(user, read, scope = "daily") {
		const fresh = queued ? void 0 : read;
		queued++;
		const run = queue.then(() => runChecks$1(user, fresh, scope)).finally(() => {
			queued--;
		});
		queue = run.catch(() => {});
		return run;
	}
	var queue = Promise.resolve();
	var queued = 0;
	async function runChecks$1(user, read, scope) {
		const outcomes = [];
		let checked = null;
		try {
			const before = read ? read.states : await listPageStates(user.id);
			let saved = read ? read.pages : await listPages(user.id);
			const aliases = await checkWikiAliases(user.id, saved, before, scope);
			outcomes.push(aliases);
			let states = before;
			if (aliases.changed) {
				saved = await listPages(user.id);
				states = await listPageStates(user.id);
			}
			checked = {
				pages: saved,
				states
			};
			const byKind = new Map();
			for (const { id, url, title } of saved) {
				const target = targetOf(url);
				if (!target) continue;
				const pages = byKind.get(target.kind) || [];
				pages.push({
					id,
					url,
					title,
					target,
					unchecked: !states.get(id)?.check
				});
				byKind.set(target.kind, pages);
			}
			for (const kind of ORDER) {
				const pages = byKind.get(kind);
				if (pages) outcomes.push(await checkKind(user.id, kind, pages, scope));
			}
			if (outcomes.some((outcome) => outcome.changed)) outcomes.push(await newlyStale(user.id, saved, before));
		} catch (err) {
			console.warn(LOG_PREFIX, "page checks unavailable", err);
		}
		if (outcomes.some((outcome) => outcome.changed)) notifyPagesChanged();
		return {
			read: checked,
			notes: outcomes.flatMap((outcome) => outcome.notes)
		};
	}
	var running = null;
	var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	async function artistNamesOf(userId, ids, now) {
		const { artists, unnamedArtists } = await readTagCache(userId, now);
		const missing = ids.filter((id) => !artists.has(id) && !unnamedArtists.has(id));
		if (!missing.length) return {
			names: artists,
			asked: false
		};
		const found = await fetchArtistNames(missing);
		await writeTagCache(userId, {
			artists: found,
			unnamedArtists: missing.filter((id) => !found.has(id))
		}, now);
		return {
			names: new Map([...artists, ...found]),
			asked: true
		};
	}
	function itemsOf(rows) {
		return rows.map((row) => {
			const fields = row && typeof row === "object" ? row : {};
			if (!Number.isSafeInteger(fields.id) || fields.id <= 0) throw new Error("unexpected response");
			return {
				id: fields.id,
				deleted: fields.is_deleted === true,
				banned: fields.is_banned === true
			};
		});
	}
	function idsOf(rows) {
		return itemsOf(rows).map((item) => item.id);
	}
	function newestShown(rows, search, user) {
		return itemsOf(rows).find((item) => isShownPost(search, user, item))?.id ?? 0;
	}
	async function watchedPages(userId, gapMs, read) {
		const watched = splitWatched(read ? read.pages : await listPages(userId)).checked;
		let names = new Map();
		const artists = watched.filter((page) => artistIdOf(page.url) !== null);
		if (artists.length) {
			const now = Date.now();
			const states = read ? read.states : await listPageStates(userId);
			const due = artists.filter((page) => isWatchDue(states.get(page.id)?.watch, now)).map((page) => artistIdOf(page.url));
			if (due.length) try {
				const answer = await artistNamesOf(userId, due, now);
				names = answer.names;
				if (answer.asked) await sleep(gapMs);
			} catch (err) {
				console.warn(LOG_PREFIX, "artist names unavailable", err);
				await sleep(gapMs);
			}
		}
		return watched.map(({ id, url }) => {
			const artist = artistIdOf(url);
			const search = watchedSearchUrl(url, artist === null ? void 0 : names.get(artist));
			return {
				id,
				url,
				check: search ? {
					search,
					href: watchCheckUrl(search, checkSample(search))
				} : null
			};
		});
	}
	async function savedTopics(userId, topic) {
		return (await listPagesAt(userId, "/forum_topics/")).flatMap(({ id, url }) => {
			const target = targetOf(url);
			return target?.kind === "forumTopic" && (topic === void 0 || target.key === topic) ? [{
				id,
				url,
				topic: target.key
			}] : [];
		});
	}
	async function checkTopics(userId, gapMs) {
		const topics = await savedTopics(userId);
		if (!topics.length) return;
		for (;;) {
			const claim = await claimTopicCheck(userId, Date.now(), gapMs);
			if (!claim) return;
			if (claim === true) break;
			await sleep(claim.waitMs);
		}
		const ids = [...new Set(topics.map(({ topic }) => topic))];
		for (const batch of batches(ids, (id) => String(id).length + queryLength(","), QUERY_LIMIT)) try {
			const unread = new Set(idsOf(await getRows(unreadTopicsPath(batch))));
			const asked = new Set(batch);
			if (await recordUnreadTopics(userId, topics.filter(({ topic }) => asked.has(topic)), unread)) notifyPagesChanged();
		} catch (err) {
			console.warn(LOG_PREFIX, "forum topic check failed", err);
			return;
		} finally {
			await sleep(gapMs);
		}
	}
	async function runChecks(user, gapMs, read) {
		await checkTopics(user.id, gapMs);
		const pages = await watchedPages(user.id, gapMs, read);
		if (!pages.length) return;
		const claimed = new Set();
		for (;;) {
			const claim = await claimWatchCheck(user.id, pages, Date.now(), gapMs, claimed);
			if (!claim) return;
			if ("waitMs" in claim) {
				await sleep(claim.waitMs);
				continue;
			}
			const { page } = claim;
			claimed.add(page.id);
			if (!page.check) continue;
			try {
				const { search, href } = page.check;
				const top = newestShown(await getRows(href), search, user);
				if (await recordWatchCheck(user.id, page, top)) notifyPagesChanged();
			} catch (err) {
				console.warn(LOG_PREFIX, "watch check failed", err);
			}
		}
	}
	function checkWatches(user, gapMs = WATCH_REQUEST_GAP_MS, read) {
		running ??= runChecks(user, gapMs, read).catch((err) => console.warn(LOG_PREFIX, "watch checks unavailable", err)).finally(() => {
			running = null;
		});
		return running;
	}
	async function startWatching(user, page) {
		if (!canHoldWatch(page.url)) return "unwatchable";
		const artist = artistIdOf(page.url);
		const name = artist === null ? void 0 : (await artistNamesOf(user.id, [artist], Date.now())).names.get(artist);
		const search = watchedSearchUrl(page.url, name);
		if (!search) return "unnamed";
		const ids = idsOf(await getRows(watchCheckUrl(search, 20)));
		if (ids.some((id, i) => i > 0 && id >= ids[i - 1])) return "notInOrder";
		return watchPage(user.id, page, ids[0] ?? 0);
	}
	async function pagesWatchedAs(userId, tag) {
		const [wikis, artists] = await Promise.all([listPagesAt(userId, "/wiki_pages/"), listPagesAt(userId, "/artists/")]);
		const watched = [...wikis, ...artists].filter(isWatched);
		if (!watched.length) return [];
		const names = artists.some(isWatched) ? (await readTagCache(userId, Date.now())).artists : new Map();
		return watched.filter(({ url }) => {
			const artist = artistIdOf(url);
			const search = watchedSearchUrl(url, artist === null ? void 0 : names.get(artist));
			return search !== null && searchedTag(search) === tag;
		});
	}
	async function readTopic(userId, topic) {
		try {
			const pages = await savedTopics(userId, topic);
			if (pages.length && await markTopicRead(userId, pages)) notifyPagesChanged();
		} catch (err) {
			console.warn(LOG_PREFIX, "forum topic not read", err);
		}
	}
	async function readOnVisit(user, here) {
		const target = targetOf(here);
		if (target?.kind === "forumTopic") return readTopic(user.id, target.key);
		const type = classify(here);
		if (type !== "post-search" && type !== "list" || !canHoldWatch(here)) return;
		try {
			const shown = [];
			const saved = await getPageByUrl(user.id, here);
			if (saved && isWatched(saved)) shown.push(saved);
			const tag = searchedTag(here);
			if (tag) shown.push(...await pagesWatchedAs(user.id, tag));
			if (!shown.length) return;
			const top = newestShown(await getRows(watchCheckUrl(here, checkSample(here))), here, user);
			const now = Date.now();
			if ((await Promise.all(shown.map((page) => recordWatchVisit(user.id, page, top, now)))).some(Boolean)) notifyPagesChanged();
		} catch (err) {
			console.warn(LOG_PREFIX, "watched page not read", err);
		}
	}
	var SVG_NS = "http://www.w3.org/2000/svg";
	var ICON_SHAPES = Object.freeze({
		lines: [["path", { d: "M5 8h14M5 12h14M5 16h14" }]],
		check: [["path", { d: "M6 12.5l4 4 8-9" }]],
		dash: [["path", { d: "M7 12h10" }]],
		pin: [["path", { d: "M8.5 3h7l-1 2.5V10l3 3v2h-11v-2l3-3V5.5z" }], ["path", { d: "M12 15v6" }]],
		edit: [["path", { d: "M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4" }]],
		remove: [["path", { d: "M6 6l12 12M18 6L6 18" }]],
		prev: [["path", { d: "M15 5l-7 7 7 7" }]],
		memo: [["path", { d: "M5 4h14v16H5z M8.5 9h7M8.5 13h7M8.5 17h4" }]],
		list: [
			["path", { d: "M9 6h11M9 12h11M9 18h11" }],
			["circle", {
				cx: 4.5,
				cy: 6,
				r: 1.3
			}],
			["circle", {
				cx: 4.5,
				cy: 12,
				r: 1.3
			}],
			["circle", {
				cx: 4.5,
				cy: 18,
				r: 1.3
			}]
		],
		next: [["path", { d: "M9 5l7 7-7 7" }]],
		search: [["circle", {
			cx: 10.5,
			cy: 10.5,
			r: 6.5
		}], ["path", { d: "M15.5 15.5L20 20" }]],
		sort: [["path", { d: "M8 18V6M4 10l4-4 4 4M16 6v12M12 14l4 4 4-4" }]],
		chevron: [["path", { d: "M7 10l5 5 5-5" }]],
		up: [["path", { d: "M12 19V5M6 11l6-6 6 6" }]],
		more: [
			["circle", {
				cx: 5,
				cy: 12,
				r: 1.8
			}],
			["circle", {
				cx: 12,
				cy: 12,
				r: 1.8
			}],
			["circle", {
				cx: 19,
				cy: 12,
				r: 1.8
			}]
		],
		bell: [["path", {
			d: "M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z",
			class: "pfp-bell-body"
		}], ["path", { d: "M10 21a2 2 0 0 0 4 0" }]],
		bookmark: [["path", {
			d: "M6 3.5h12V21l-6-4-6 4z",
			class: "pfp-bookmark-body"
		}], ["path", {
			d: "M12 7v6M9 10h6",
			class: "pfp-bookmark-plus"
		}]]
	});
	function makeIcon(name) {
		const svg = document.createElementNS(SVG_NS, "svg");
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("class", `pfp-icon pfp-icon-${name}`);
		svg.setAttribute("aria-hidden", "true");
		for (const [tag, attrs] of ICON_SHAPES[name]) {
			const shape = document.createElementNS(SVG_NS, tag);
			for (const [key, value] of Object.entries(attrs)) shape.setAttribute(key, String(value));
			svg.appendChild(shape);
		}
		return svg;
	}
	function makeSelectBox(input) {
		return makeElement("span", { className: "pfp-select-box" }, [input, makeElement("span", {
			className: "pfp-select-mark",
			"aria-hidden": "true"
		}, [makeIcon("check"), makeIcon("dash")])]);
	}
	function makeStatusChips(status, onAlias, lead = []) {
		if (!status.chips.length && !lead.length) return null;
		return makeElement("span", { className: "pfp-statuses" }, [...lead, ...status.chips.map(({ text, tone, title }) => {
			const className = `pfp-status pfp-status-${tone}`;
			return tone === "alias" && onAlias ? makeElement("button", {
				type: "button",
				className,
				title,
				text,
				"aria-haspopup": "menu",
				"aria-expanded": "false",
				onclick: (event) => onAlias(event.currentTarget)
			}) : makeElement("span", {
				className,
				title,
				text
			});
		})]);
	}
	function makeNewChip(noun, href = null, onFollow) {
		const className = "pfp-status pfp-status-new";
		if (!href) return makeElement("span", {
			className,
			title: `New ${noun} since you last looked`,
			text: "NEW"
		});
		return makeElement("a", {
			className,
			href,
			title: `Open only the new ${noun}`,
			text: "NEW",
			onclick: onFollow,
			onauxclick: onFollow
		});
	}
	function makeUncheckedChip(limit) {
		return makeElement("span", {
			className: "pfp-status pfp-status-unchecked",
			title: `Not checked for new items: more than ${limit} pages are watched, and only the first ${limit} in your order are checked`,
			text: "Not checked"
		});
	}
	async function replaceAliased(userId, { page, to }) {
		try {
			const moved = await moveAliasedWiki(userId, page, wikiTagOf(page.url), to);
			if (moved) notifyPagesChanged();
			return moved ? "moved" : "taken";
		} catch (err) {
			console.error(LOG_PREFIX, err);
			showToast(describeError(err), { error: true });
			return "failed";
		}
	}
	async function keepAliased(userId, { page, to }) {
		try {
			const kept = await keepAlias(userId, page, to);
			notifyPagesChanged();
			return kept ? "kept" : "unchanged";
		} catch (err) {
			console.error(LOG_PREFIX, err);
			showToast(describeError(err), { error: true });
			return "failed";
		}
	}
	function removeAliased(userId, { page }) {
		return removeSavedPage(userId, page);
	}
	function defaultOrder() {
		const mode = SORT_MODES.some(({ value }) => value === app.settings.defaultSort) ? app.settings.defaultSort : SORT_MODES[0].value;
		return {
			mode,
			dir: mode === "custom" ? "asc" : app.settings.defaultSortDir
		};
	}
	function rememberOrder(mode, dir) {
		app.settings = {
			...app.settings,
			defaultSort: mode,
			defaultSortDir: dir
		};
		saveSettings({
			defaultSort: mode,
			defaultSortDir: dir
		}).catch((err) => console.warn(LOG_PREFIX, "could not save the order", err));
	}
	function emptyListMessage() {
		return isMobileLayout() ? "No favorite pages yet. On any page, open the menu and tap the bookmark beside Favorite Pages to save it." : `No favorite pages yet. Press ${formatHotkey(SAVE_HOTKEY)} on any page, or click the bookmark in the navbar, to save it.`;
	}
	var START_MESSAGES = {
		watching: (url) => `Watching for new ${watchedNoun(url)}: checked when this list or the panel opens.`,
		gone: () => "This page changed meanwhile. Try again.",
		unwatchable: (url) => watchProblem(url) || "This page cannot be watched.",
		full: () => `At most 30 pages can be watched. Stop watching one first.`,
		notInOrder: () => "Danbooru does not list this page newest first, so it cannot be watched.",
		unnamed: () => "Danbooru gave no name for this artist, so its posts cannot be watched."
	};
	function describeWatchError(err) {
		const { message = "", name = "" } = err || {};
		const text = String(message);
		if (/^HTTP [0-9]+$/.test(text)) return `Danbooru could not be asked (${text}). Try again later.`;
		if (text === "unexpected response" || name === "TypeError") return "Danbooru could not be asked. Try again later.";
		return describeError(err);
	}
	async function toggleWatch(user, page) {
		try {
			if (isWatched(page)) {
				if (await unwatchPage(user.id, page.id)) showToast("No longer watched.");
			} else {
				const outcome = await startWatching(user, page);
				showToast(START_MESSAGES[outcome](page.url), { error: outcome !== "watching" });
			}
		} catch (err) {
			console.error(LOG_PREFIX, err);
			showToast(describeWatchError(err), { error: true });
		}
		notifyPagesChanged();
	}
	async function cachedArtistNames(userId) {
		try {
			return (await readTagCache(userId, Date.now())).artists;
		} catch (err) {
			console.warn(LOG_PREFIX, "artist names unavailable", err);
			return new Map();
		}
	}
	function newItemsHref(url, watch, artists) {
		if (!hasNewItems(watch)) return null;
		const artist = artistIdOf(url);
		const search = watchedSearchUrl(url, artist === null ? void 0 : artists.get(artist));
		return search && newItemsUrl(search, watch.seenId);
	}
	async function markNewItemsSeen(user, page, { leaving = false } = {}) {
		try {
			if (await markWatchSeen(user.id, page) && !leaving) notifyPagesChanged();
		} catch (err) {
			console.warn(LOG_PREFIX, "new items not marked seen", err);
		}
	}
	function isPlainClick(event) {
		return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
	}
	function followNewItems(user, page) {
		return (event) => {
			if (event.defaultPrevented) return;
			const link = event.currentTarget;
			if (isPlainClick(event) && event.type === "click") {
				event.preventDefault();
				markNewItemsSeen(user, page, { leaving: true }).then(() => location.assign(link.href));
			} else if (event.button === 0 || event.button === 1) markNewItemsSeen(user, page);
		};
	}
	function pageNumberFromUrl() {
		const value = Number(new URL(location.href).searchParams.get("page"));
		return Number.isSafeInteger(value) && value > 0 ? value : 1;
	}
	function listPageHref(pageNumber) {
		const url = new URL(location.href);
		if (pageNumber > 1) url.searchParams.set("page", String(pageNumber));
		else url.searchParams.delete("page");
		return url.pathname + url.search;
	}
	function sortOrderBetween(before, after) {
		if (!before && !after) return 0;
		if (!before) return after.sortOrder - SORT_STEP;
		if (!after) return before.sortOrder + SORT_STEP;
		const middle = before.sortOrder + (after.sortOrder - before.sortOrder) / 2;
		return middle > before.sortOrder && middle < after.sortOrder ? middle : null;
	}
	function partBounds(ordered, index) {
		const pinnedCount = ordered.filter(isPinned).length;
		return isPinned(ordered[index]) ? {
			start: 0,
			end: pinnedCount - 1
		} : {
			start: pinnedCount,
			end: ordered.length - 1
		};
	}
	function planMove(group, from, to) {
		const moved = group[from];
		const line = group.filter((_, i) => i !== from);
		line.splice(to, 0, moved);
		const direct = sortOrderBetween(line[to - 1] || null, line[to + 1] || null);
		if (direct !== null) return [[moved.id, direct]];
		let start = to;
		let end = to;
		const low = () => start > 0 ? line[start - 1].sortOrder : null;
		const high = () => end < line.length - 1 ? line[end + 1].sortOrder : null;
		const cramped = () => {
			const [a, b] = [low(), high()];
			return a !== null && b !== null && (b - a) / (end - start + 2) < 1;
		};
		for (let i = 0; cramped(); i++) if (i % 2 === 0) start--;
		else end++;
		const [a, b] = [low(), high()];
		const count = end - start + 1;
		const place = (k) => {
			if (a !== null && b !== null) return a + (b - a) / (count + 1) * (k + 1);
			if (a !== null) return a + SORT_STEP * (k + 1);
			if (b !== null) return b - SORT_STEP * (count - k);
			return SORT_STEP * k;
		};
		return line.slice(start, end + 1).map((page, k) => [page.id, place(k)]);
	}
	function moveRequest(ids, from, to) {
		return {
			id: ids[from],
			target: ids[to],
			side: to > from ? "after" : "before"
		};
	}
	function placeMove(ordered, { id, target, side }) {
		const from = ordered.findIndex((page) => page.id === id);
		const at = ordered.findIndex((page) => page.id === target);
		if (from < 0 || at < 0 || from === at || isPinned(ordered[from]) !== isPinned(ordered[at])) return null;
		const { start, end } = partBounds(ordered, from);
		const targetAt = (at > from ? at - 1 : at) - start;
		return {
			group: ordered.slice(start, end + 1),
			from: from - start,
			to: side === "after" ? targetAt + 1 : targetAt
		};
	}
	async function movePage(userId, group, from, to) {
		if (from === to) return;
		await reorderPages(userId, planMove(group, from, to));
	}
	function pageSize() {
		return app.settings.pageSize;
	}
	function createListState(user) {
		const { mode, dir } = defaultOrder();
		return {
			user,
			content: makeElement("div", { className: "pfp-list" }),
			pages: [],
			statuses: new Map(),
			pageStates: new Map(),
			unchecked: new Set(),
			artistNames: new Map(),
			loaded: false,
			mode,
			dir,
			query: "",
			staleOnly: false,
			newOnly: false,
			pageNumber: pageNumberFromUrl(),
			committing: false
		};
	}
	var NO_STATUS = describeStatus(void 0);
	function statusOf(state, id) {
		return state.statuses.get(id) || NO_STATUS;
	}
	function hasNews(state, page) {
		return showsNew(page, state.pageStates.get(page.id));
	}
	function pageOffset(state) {
		return (state.pageNumber - 1) * pageSize();
	}
	function canMoveRows(state) {
		return state.mode === "custom" && !state.query.trim() && !state.staleOnly && !state.newOnly;
	}
	function tableRows(state) {
		return [...state.content.querySelectorAll("tbody > tr.pfp-row")];
	}
	var DRAG_EDGE_PX = 48;
	var DRAG_SCROLL_PX = 12;
	var DRAG_HOLD_MS = 250;
	var SETTLE_MS = 170;
	function createRowDrag(state, commit) {
		let move = null;
		let hold = null;
		function makeHandle(row, title) {
			const handle = makeElement("button", {
				type: "button",
				className: "pfp-handle",
				tabindex: -1,
				title: "Drag to move",
				"aria-label": `Drag to move "${title}"`,
				onpointerdown: (event) => onHandleDown(event, row),
				oncontextmenu: (event) => {
					if (hold || move) event.preventDefault();
				}
			}, [makeIcon("lines")]);
			handle.addEventListener("touchmove", (event) => {
				if (move && move.dragging) event.preventDefault();
			}, { passive: false });
			return handle;
		}
		function beginMove(row) {
			const rows = tableRows(state);
			const scrollTop = window.scrollY;
			const slots = rows.map((candidate) => {
				const rect = candidate.getBoundingClientRect();
				return {
					row: candidate,
					top: rect.top + scrollTop,
					height: rect.height
				};
			});
			const table = state.content.querySelector("table");
			if (table) table.classList.add("pfp-table-sorting");
			row.classList.add("pfp-row-dragging");
			const from = rows.indexOf(row);
			const pinned = row.classList.contains("pfp-row-pinned");
			const own = rows.map((candidate) => candidate.classList.contains("pfp-row-pinned") === pinned);
			return {
				row,
				slots,
				from,
				to: from,
				min: own.indexOf(true),
				max: own.lastIndexOf(true)
			};
		}
		function layoutMove(move) {
			const self = move.slots[move.from];
			move.slots.forEach((slot, i) => {
				let shift = 0;
				if (move.from < i && i <= move.to) shift = -self.height;
				if (move.to <= i && i < move.from) shift = self.height;
				if (i !== move.from) slot.row.style.transform = shift ? `translateY(${shift}px)` : "";
			});
			const target = move.slots[move.to];
			return (move.to > move.from ? target.top + target.height - self.height : target.top) - self.top;
		}
		function settleMove(move, onDone) {
			const offset = layoutMove(move);
			move.row.classList.add("pfp-row-settling");
			move.row.style.transform = offset ? `translateY(${offset}px)` : "";
			setTimeout(() => {
				finishMove(move);
				onDone();
			}, prefersReducedMotion() ? 0 : SETTLE_MS);
		}
		function finishMove(move) {
			const table = state.content.querySelector("table");
			if (table) table.classList.remove("pfp-table-sorting");
			for (const { row } of move.slots) row.style.transform = "";
			move.row.classList.remove("pfp-row-dragging", "pfp-row-settling", "pfp-row-lifted");
			if (move.to !== move.from && move.row.isConnected) {
				const rows = move.slots.map(({ row }) => row);
				rows.splice(move.from, 1);
				rows.splice(move.to, 0, move.row);
				move.row.parentNode.append(...rows);
			}
		}
		function onHandleDown(event, row) {
			if (move || state.committing || hold || event.button !== 0) return;
			const handle = event.currentTarget;
			if (event.pointerType === "mouse") {
				event.preventDefault();
				startDrag(row, handle, event.pointerId, event.clientY);
				return;
			}
			hold = {
				pointerId: event.pointerId,
				x: event.clientX,
				y: event.clientY,
				timer: setTimeout(() => {
					const { pointerId, y } = hold;
					endHold();
					startDrag(row, handle, pointerId, y);
					if (move && move.row === row) signalLift(row);
				}, DRAG_HOLD_MS)
			};
			document.addEventListener("pointermove", onHoldMove);
			document.addEventListener("pointerup", endHold);
			document.addEventListener("pointercancel", endHold);
		}
		function signalLift(row) {
			row.classList.add("pfp-row-lifted");
			if (navigator.vibrate) navigator.vibrate(30);
		}
		function onHoldMove(event) {
			if (!hold || event.pointerId !== hold.pointerId) return;
			if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) {
				endHold();
				return;
			}
			hold.y = event.clientY;
		}
		function endHold() {
			if (!hold) return;
			clearTimeout(hold.timer);
			hold = null;
			document.removeEventListener("pointermove", onHoldMove);
			document.removeEventListener("pointerup", endHold);
			document.removeEventListener("pointercancel", endHold);
		}
		function startDrag(row, handle, pointerId, clientY) {
			if (move || state.committing || !row.isConnected) return;
			try {
				handle.setPointerCapture(pointerId);
			} catch {}
			move = beginMove(row);
			Object.assign(move, {
				dragging: true,
				pointerId,
				startY: clientY + window.scrollY,
				y: clientY,
				frame: 0
			});
			document.addEventListener("pointermove", onDragMove);
			document.addEventListener("pointerup", onDragEnd);
			document.addEventListener("pointercancel", cancelDrag);
			document.addEventListener("keydown", onDragKeydown, true);
			move.frame = requestAnimationFrame(autoScroll);
		}
		function trackPointer() {
			const self = move.slots[move.from];
			const offset = move.y + window.scrollY - move.startY;
			const centre = self.top + self.height / 2 + offset;
			let to = move.from;
			move.slots.forEach((slot, i) => {
				const middle = slot.top + slot.height / 2;
				if (i > move.from && middle < centre) to = Math.max(to, i);
				if (i < move.from && middle > centre) to = Math.min(to, i);
			});
			move.to = Math.min(Math.max(to, move.min), move.max);
			layoutMove(move);
			move.row.style.transform = `translateY(${offset}px)`;
		}
		function isDragEvent(event) {
			return move !== null && move.dragging && event.pointerId === move.pointerId;
		}
		function onDragMove(event) {
			if (!isDragEvent(event)) return;
			move.y = event.clientY;
			trackPointer();
		}
		function autoScroll() {
			if (!move || !move.dragging) return;
			if (move.y < DRAG_EDGE_PX) {
				window.scrollBy(0, -12);
				trackPointer();
			} else if (move.y > window.innerHeight - DRAG_EDGE_PX) {
				window.scrollBy(0, DRAG_SCROLL_PX);
				trackPointer();
			}
			move.frame = requestAnimationFrame(autoScroll);
		}
		function releasePointer() {
			document.removeEventListener("pointermove", onDragMove);
			document.removeEventListener("pointerup", onDragEnd);
			document.removeEventListener("pointercancel", cancelDrag);
			document.removeEventListener("keydown", onDragKeydown, true);
			cancelAnimationFrame(move.frame);
			move.dragging = false;
		}
		function onDragEnd(event) {
			if (!isDragEvent(event)) return;
			releasePointer();
			const { from, to, slots } = move;
			const ids = slots.map((slot) => slot.row.dataset.id);
			settleMove(move, () => {
				move = null;
				if (from !== to) commit(moveRequest(ids, from, to));
			});
		}
		function cancelDrag() {
			if (!move || !move.dragging) return;
			releasePointer();
			move.to = move.from;
			settleMove(move, () => {
				move = null;
			});
		}
		function onDragKeydown(event) {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			cancelDrag();
		}
		return {
			makeHandle,
			isMoving: () => move !== null
		};
	}
	var PAGER_WINDOW = 4;
	function makePager(current, last, actions) {
		const left = Math.max(2, current - PAGER_WINDOW);
		const right = Math.min(last - 1, current + PAGER_WINDOW);
		const gap = (mobileOnly) => makeElement("button", {
			type: "button",
			className: mobileOnly ? "paginator-ellipsis mobile-only" : "paginator-ellipsis",
			"aria-label": "Jump to page",
			title: "Jump to page",
			onclick: (event) => {
				event.preventDefault();
				event.stopPropagation();
				jumpToPage(last, actions.jump);
			}
		}, [makeIcon("more")]);
		const number = (n) => {
			if (n === current) return makeElement("span", {
				className: "paginator-current font-bold",
				"aria-current": "page",
				text: String(n)
			});
			return makePageLink(n, n === 1 || n === last ? "paginator-page" : "paginator-page desktop-only", String(n), actions.goTo);
		};
		const arrow = (n, name, label) => n >= 1 && n <= last ? makePageLink(n, `paginator-${name}`, makeIcon(name), actions.goTo, label) : makeElement("span", { className: `paginator-${name}` }, [makeIcon(name)]);
		const items = [arrow(current - 1, "prev", "Previous page"), number(1)];
		if (left === 2 && current > 2) items.push(gap(true));
		if (left > 2) items.push(gap(false));
		for (let n = left; n <= right; n++) items.push(number(n));
		if (right < last - 1) items.push(gap(false));
		if (right === last - 1 && current < last - 1) items.push(gap(true));
		if (last > 1) items.push(number(last));
		items.push(arrow(current + 1, "next", "Next page"));
		return makeElement("div", {
			className: "paginator numbered-paginator mt-8 mb-4 space-x-2 flex justify-center items-center pfp-paginator",
			role: "navigation",
			"aria-label": "Pages"
		}, items);
	}
	function makePageLink(n, className, content, goTo, label) {
		return makeElement("a", {
			className,
			href: listPageHref(n),
			"aria-label": label,
			onclick: (event) => {
				if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
				event.preventDefault();
				goTo(n);
			}
		}, [content]);
	}
	function jumpToPage(last, jump) {
		const answer = window.prompt(`Jump to page (1–${last}):`);
		if (answer === null) return;
		const n = Number.parseInt(answer.trim(), 10);
		if (!Number.isFinite(n)) return;
		jump(Math.min(Math.max(n, 1), last));
	}
	var MENU_GAP_PX = 4;
	function createRowMenu() {
		let rowMenu = null;
		function closeRowMenu({ restoreFocus = false } = {}) {
			if (!rowMenu) return;
			const { button, menu } = rowMenu;
			rowMenu = null;
			menu.remove();
			button.setAttribute("aria-expanded", "false");
			document.removeEventListener("pointerdown", onOutsidePointer, true);
			window.removeEventListener("resize", onMenuResize);
			if (restoreFocus && button.isConnected) button.focus();
		}
		function toggleRowMenu(button, actions) {
			const wasOpen = rowMenu !== null && rowMenu.button === button;
			closeRowMenu();
			if (!wasOpen) openRowMenu(button, actions());
		}
		function openRowMenu(button, actions) {
			if (!actions.length) return;
			const menu = makeElement("div", {
				className: "pfp-menu",
				role: "menu",
				"aria-label": button.getAttribute("aria-label"),
				tabindex: -1,
				onkeydown: onMenuKeydown
			}, actions.map((action) => action ? makeElement("button", {
				type: "button",
				className: "pfp-menu-item",
				role: "menuitem",
				disabled: !action.enabled,
				text: action.label,
				onclick: action.run
			}) : makeElement("div", {
				className: "pfp-menu-separator",
				role: "separator"
			})));
			document.body.appendChild(menu);
			placeRowMenu(menu, button);
			rowMenu = {
				button,
				menu
			};
			button.setAttribute("aria-expanded", "true");
			document.addEventListener("pointerdown", onOutsidePointer, true);
			window.addEventListener("resize", onMenuResize);
			(menuItems(menu)[0] || menu).focus();
		}
		function placeRowMenu(menu, button) {
			const anchor = button.getBoundingClientRect();
			const size = menu.getBoundingClientRect();
			const fitsBelow = anchor.bottom + MENU_GAP_PX + size.height <= window.innerHeight;
			const fitsAbove = anchor.top - MENU_GAP_PX - size.height >= 0;
			const top = !fitsBelow && fitsAbove ? anchor.top - MENU_GAP_PX - size.height : anchor.bottom + MENU_GAP_PX;
			const rightAligned = anchor.right - size.width;
			const left = Math.max(MENU_GAP_PX, rightAligned >= MENU_GAP_PX ? rightAligned : anchor.left);
			menu.style.top = `${top + window.scrollY}px`;
			menu.style.left = `${left + window.scrollX}px`;
		}
		function menuItems(menu) {
			return [...menu.querySelectorAll(".pfp-menu-item:not(:disabled)")];
		}
		function onMenuKeydown(event) {
			event.stopPropagation();
			const items = menuItems(event.currentTarget);
			const index = items.indexOf(document.activeElement);
			const focusAt = (i) => {
				if (items.length) items[(i + items.length) % items.length].focus();
			};
			if (event.key === "Escape" || event.key === "Tab") {
				event.preventDefault();
				closeRowMenu({ restoreFocus: true });
			} else if (event.key === "ArrowDown") {
				event.preventDefault();
				focusAt(index + 1);
			} else if (event.key === "ArrowUp") {
				event.preventDefault();
				focusAt(index < 0 ? -1 : index - 1);
			} else if (event.key === "Home") {
				event.preventDefault();
				focusAt(0);
			} else if (event.key === "End") {
				event.preventDefault();
				focusAt(-1);
			}
		}
		function onOutsidePointer(event) {
			if (!rowMenu || rowMenu.menu.contains(event.target) || rowMenu.button.contains(event.target)) return;
			closeRowMenu();
		}
		function onMenuResize() {
			closeRowMenu();
		}
		return {
			toggle: toggleRowMenu,
			close: closeRowMenu
		};
	}
	function moveActions(state, id, send) {
		const ordered = sortPages(state.pages, "custom", "asc");
		const from = ordered.findIndex((page) => page.id === id);
		if (from < 0) return [];
		const { start, end } = partBounds(ordered, from);
		const offset = pageOffset(state);
		const action = (label, enabled, to, done) => ({
			label,
			enabled,
			run: () => send(moveRequest(ordered.map((page) => page.id), from, to), from, done)
		});
		const part = isPinned(ordered[from]) ? "pinned pages" : "list";
		return [
			action("Move up", from > start, from - 1, "Moved up."),
			action("Move down", from < end, from + 1, "Moved down."),
			null,
			action("Move to previous list page", offset - 1 >= start, offset - 1, `Moved to list page ${state.pageNumber - 1}.`),
			action("Move to next list page", offset + pageSize() <= end, offset + pageSize(), `Moved to list page ${state.pageNumber + 1}.`),
			null,
			action(`Move to top of ${part}`, from > start, start, `Moved to the top of the ${part}.`),
			action(`Move to bottom of ${part}`, from < end, end, `Moved to the bottom of the ${part}.`)
		];
	}
	function createSelection(state) {
		const selected = new Set();
		let countText = "";
		let allMatching = false;
		let offerAll = false;
		let matchIds = [];
		const selectAll = makeElement("input", {
			type: "checkbox",
			className: "pfp-select-all",
			"aria-label": "Select all",
			onchange: () => {
				allMatching = false;
				if (selectAll.checked) {
					for (const row of tableRows(state)) selected.add(row.dataset.id);
					offerAll = matchIds.length > tableRows(state).length;
				} else {
					selected.clear();
					offerAll = false;
				}
				updateSelection();
			}
		});
		const countWide = makeElement("span", { className: "pfp-count-wide" });
		const countNarrow = makeElement("span", { className: "pfp-count-narrow" });
		const countLabel = makeElement("span", { className: "pfp-summary-text" }, [countWide, countNarrow]);
		const bulkActions = makeElement("span", { className: "pfp-bulk-actions" }, [makeElement("button", {
			type: "button",
			className: "pfp-remove-selected button-outline-danger",
			text: "Remove selected",
			onclick: removeSelected
		}), makeElement("button", {
			type: "button",
			className: "pfp-clear-selection",
			text: "Clear",
			onclick: () => {
				selected.clear();
				allMatching = false;
				offerAll = false;
				updateSelection();
			}
		})]);
		const selectEveryMatch = makeElement("button", {
			type: "button",
			className: "pfp-link-button",
			onclick: () => {
				selected.clear();
				for (const id of matchIds) selected.add(id);
				allMatching = true;
				offerAll = false;
				updateSelection();
			}
		});
		const bannerText = makeElement("span");
		const selectBanner = makeElement("p", {
			className: "pfp-select-banner",
			hidden: true
		}, [
			bannerText,
			" ",
			selectEveryMatch
		]);
		const summary = makeElement("div", { className: "pfp-summary" }, [makeElement("span", { className: "pfp-select-all-line" }, [
			makeSelectBox(selectAll),
			makeElement("span", {
				className: "pfp-select-all-text",
				text: "Select all"
			}),
			countLabel
		]), bulkActions]);
		function setMatches(text, ids, shownIds) {
			countText = text;
			matchIds = ids;
			if (allMatching && (selected.size !== matchIds.length || !matchIds.every((id) => selected.has(id)))) allMatching = false;
			if (!allMatching) {
				offerAll = false;
				const shown = new Set(shownIds);
				for (const id of selected) if (!shown.has(id)) selected.delete(id);
			}
		}
		function makeTick(page) {
			const tick = makeElement("input", {
				type: "checkbox",
				className: "pfp-select",
				"aria-label": `Select "${page.title}"`,
				onchange: () => {
					if (allMatching) {
						allMatching = false;
						const visible = new Set(tableRows(state).map((tr) => tr.dataset.id));
						for (const id of selected) if (!visible.has(id)) selected.delete(id);
					}
					offerAll = false;
					if (tick.checked) selected.add(page.id);
					else selected.delete(page.id);
					updateSelection();
				}
			});
			return makeSelectBox(tick);
		}
		function updateSelection() {
			const rows = tableRows(state);
			let onPage = 0;
			for (const row of rows) {
				const ticked = selected.has(row.dataset.id);
				if (ticked) onPage++;
				row.classList.toggle("pfp-row-selected", ticked);
				row.querySelector(".pfp-select").checked = ticked;
			}
			const count = selected.size;
			selectAll.disabled = rows.length === 0;
			selectAll.checked = onPage > 0 && onPage === rows.length;
			selectAll.indeterminate = onPage > 0 && onPage < rows.length;
			countWide.textContent = !count ? countText : `${allMatching ? "All " : ""}${countOf(count, "saved page")} selected`;
			countNarrow.textContent = !count ? countText : `${count} / ${allMatching ? matchIds.length : rows.length}`;
			bulkActions.hidden = count === 0;
			summary.classList.toggle("pfp-has-selection", count > 0);
			const what = state.query.trim() ? "matching saved page" : "saved page";
			const offering = !allMatching && offerAll && rows.length > 0 && onPage === rows.length && matchIds.length > rows.length;
			selectBanner.hidden = !allMatching && !offering;
			selectEveryMatch.hidden = !offering;
			if (allMatching) bannerText.textContent = `All ${countOf(count, what)} are selected, on every list page.`;
			else if (offering) {
				bannerText.textContent = `All ${rows.length} on this list page are selected.`;
				selectEveryMatch.textContent = `Select all ${countOf(matchIds.length, what)}`;
			}
		}
		function clearSelection() {
			selected.clear();
			allMatching = false;
			offerAll = false;
		}
		async function removeSelected() {
			const ids = [...selected];
			if (!ids.length) return;
			const only = ids.length === 1 && state.pages.find((p) => p.id === ids[0]);
			if (only) {
				if (await removeSavedPage(state.user.id, only)) clearSelection();
				return;
			}
			const visible = new Set(tableRows(state).map((row) => row.dataset.id));
			const elsewhere = ids.filter((id) => !visible.has(id)).length;
			const more = !elsewhere ? void 0 : `${elsewhere} of them ${elsewhere === 1 ? "is" : "are"} on other list pages.`;
			const { confirmed } = await askToConfirm({
				text: `Remove ${countOf(ids.length, "saved page")} from Favorite Pages?`,
				detail: more,
				confirm: "Remove",
				danger: true
			});
			if (!confirmed) return;
			try {
				const removal = await removePages(state.user.id, ids);
				showRemoved(state.user.id, removal, `Removed ${countOf(removal.pages.length, "saved page")}.`);
			} catch (err) {
				console.error(LOG_PREFIX, err);
				showToast(describeError(err), { error: true });
			}
			clearSelection();
			notifyPagesChanged();
		}
		return {
			summary,
			banner: selectBanner,
			setMatches,
			makeTick,
			sync: updateSelection
		};
	}
	function makeDate(ms) {
		const date = new Date(ms);
		return makeElement("time", {
			datetime: date.toISOString(),
			title: date.toLocaleString(),
			text: date.toLocaleDateString()
		});
	}
	function actionButton(action, className = "") {
		return makeElement("button", {
			type: "button",
			className,
			title: action.title,
			text: action.text,
			onclick: action.run
		});
	}
	function createListView(user, actions = []) {
		const state = createListState(user);
		const selection = createSelection(state);
		const drag = createRowDrag(state, commitMove);
		const rowMenu = createRowMenu();
		const sortSelect = makeElement("select", {
			id: "pfp-sort",
			className: "pfp-sort",
			"aria-label": "Order",
			onchange: () => {
				state.mode = sortSelect.value;
				state.dir = SORT_MODES.find(({ value }) => value === state.mode).dir;
				rememberOrder(state.mode, state.dir);
				resetPage();
			}
		}, SORT_MODES.map(({ value, label }) => makeElement("option", {
			value,
			text: label
		})));
		sortSelect.value = state.mode;
		const modeLabel = () => SORT_MODES.find(({ value }) => value === state.mode).label;
		const sortLabel = makeElement("span", {
			className: "pfp-sort-label",
			text: modeLabel()
		});
		const dirButton = makeElement("button", {
			type: "button",
			className: "pfp-sort-dir",
			disabled: state.mode === "custom",
			onclick: () => {
				state.dir = state.dir === "asc" ? "desc" : "asc";
				rememberOrder(state.mode, state.dir);
				resetPage();
			}
		}, [makeIcon("up")]);
		const filterInput = makeElement("input", {
			type: "search",
			id: "pfp-filter",
			className: "pfp-filter",
			"aria-label": "Filter",
			placeholder: "Filter by title, memo or URL",
			title: "Shortcut is q",
			oninput: () => {
				clearTimeout(filterTimer);
				const apply = () => {
					state.query = filterInput.value;
					resetPage();
				};
				if (state.pages.length <= 1e3) apply();
				else filterTimer = setTimeout(apply, 100);
			}
		});
		const staleBox = makeElement("input", {
			type: "checkbox",
			id: "pfp-stale-only",
			onchange: () => {
				state.staleOnly = staleBox.checked;
				resetPage();
			}
		});
		const staleCount = makeElement("span", { className: "pfp-stale-count" });
		const newBox = makeElement("input", {
			type: "checkbox",
			id: "pfp-new-only",
			onchange: () => {
				state.newOnly = newBox.checked;
				resetPage();
			}
		});
		const newCount = makeElement("span", { className: "pfp-new-count" });
		const filterChip = (className, box, text, count, title) => makeElement("label", {
			className: `pfp-chip-toggle ${className}`,
			title
		}, [box, makeElement("span", { className: "pfp-view-chip" }, [
			makeIcon("check"),
			text,
			count
		])]);
		let filterTimer;
		let sorted = null;
		const sortedPages = () => {
			const { pages, mode, dir } = state;
			if (sorted?.pages !== pages || sorted.mode !== mode || sorted.dir !== dir) sorted = {
				pages,
				mode,
				dir,
				list: sortPages(pages, mode, dir)
			};
			return sorted.list;
		};
		const watchBusy = new Set();
		let reloading = Promise.resolve();
		const noticeText = makeElement("span", { className: "pfp-list-notice-text" });
		const notice = makeElement("div", {
			className: "pfp-list-notice",
			role: "status",
			hidden: true
		}, [noticeText, makeElement("button", {
			type: "button",
			className: "pfp-link-button",
			text: "Dismiss",
			onclick: () => {
				notice.hidden = true;
			}
		})]);
		function showNotes(notes) {
			if (!notes.length) return;
			noticeText.textContent = notes.join(" ");
			notice.hidden = false;
		}
		const element = makeElement("div", { className: "pfp-page" }, [
			makeElement("h1", { text: "Favorite Pages" }),
			makeElement("p", {
				className: "pfp-page-owner",
				text: `Saved by ${user.name}`
			}),
			makeElement("div", { className: "pfp-view-controls" }, [
				makeElement("span", { className: "pfp-search" }, [makeIcon("search"), filterInput]),
				makeElement("div", { className: "pfp-sort-row" }, [makeElement("span", { className: "pfp-sort-chip" }, [sortSelect, makeElement("span", { className: "pfp-view-chip" }, [
					makeIcon("sort"),
					sortLabel,
					makeIcon("chevron")
				])]), dirButton]),
				makeElement("div", {
					className: "pfp-status-filters",
					role: "group",
					"aria-label": "Status"
				}, [filterChip("pfp-new-only", newBox, "New items", newCount, "Only the pages marked NEW"), filterChip("pfp-stale-only", staleBox, "Stale", staleCount, "Only the pages that need a look")])
			]),
			notice,
			selection.summary,
			selection.banner,
			state.content
		]);
		function resetPage() {
			state.pageNumber = 1;
			history.replaceState(history.state, "", listPageHref(1));
			render();
		}
		function goToPage(n) {
			state.pageNumber = n;
			history.pushState(null, "", listPageHref(n));
			render();
			window.scrollTo(0, 0);
		}
		function showPageFromUrl() {
			const next = pageNumberFromUrl();
			if (next === state.pageNumber) return;
			state.pageNumber = next;
			if (!drag.isMoving()) render();
		}
		function focusFilter() {
			filterInput.focus();
			const end = filterInput.value.length;
			filterInput.setSelectionRange(end, end);
		}
		function reload() {
			reloading = load();
			return reloading;
		}
		async function load() {
			try {
				const [pages, states, artistNames] = await Promise.all([
					listPages(user.id),
					listPageStates(user.id).catch((err) => {
						console.warn(LOG_PREFIX, "page states unavailable", err);
						return new Map();
					}),
					cachedArtistNames(user.id)
				]);
				state.pages = pages;
				state.statuses = new Map([...states].map(([id, pageState]) => [id, describeStatus(pageState)]));
				state.pageStates = states;
				state.unchecked = new Set(splitWatched(pages).over.map((page) => page.id));
				state.artistNames = artistNames;
			} catch (err) {
				console.error(LOG_PREFIX, err);
				state.content.replaceChildren(makeElement("p", {
					className: "pfp-page-message",
					text: describeError(err)
				}));
				return;
			}
			state.loaded = true;
			if (!drag.isMoving()) render();
		}
		function render() {
			rowMenu.close();
			const draggable = canMoveRows(state);
			const isStale = (page) => statusOf(state, page.id).stale;
			const filtered = filterPages(sortedPages(), state.query);
			const isNew = (page) => hasNews(state, page);
			const matches = filtered.filter((page) => (!state.staleOnly || isStale(page)) && (!state.newOnly || isNew(page)));
			staleCount.textContent = state.pages.filter(isStale).length.toLocaleString("en");
			newCount.textContent = state.pages.filter(isNew).length.toLocaleString("en");
			const size = pageSize();
			const lastPage = Math.max(1, Math.ceil(matches.length / size));
			if (state.loaded && state.pageNumber > lastPage) {
				state.pageNumber = lastPage;
				history.replaceState(history.state, "", listPageHref(state.pageNumber));
			}
			const offset = (state.pageNumber - 1) * size;
			const shown = matches.slice(offset, offset + size);
			sortLabel.textContent = modeLabel();
			dirButton.disabled = state.mode === "custom";
			dirButton.classList.toggle("pfp-sort-desc", state.dir === "desc");
			dirButton.setAttribute("aria-label", state.dir === "asc" ? "Ascending order" : "Descending order");
			const total = countOf(state.pages.length, "saved page");
			selection.setMatches(matches.length === state.pages.length ? total : `${matches.length.toLocaleString("en")} of ${total}`, matches.map((page) => page.id), shown.map((page) => page.id));
			if (!shown.length) {
				const offered = state.pages.length ? [] : actions.filter((action) => action.whenEmpty);
				state.content.replaceChildren(makeElement("p", {
					className: "pfp-page-message",
					text: state.pages.length ? "No pages match the filter." : emptyListMessage()
				}), ...offered.length ? [makeElement("p", { className: "pfp-empty-actions" }, offered.map((action, i) => actionButton(action, i === 0 ? "button-primary" : "")))] : []);
				selection.sync();
				return;
			}
			const tbody = makeElement("tbody", {}, shown.map((page) => makeRow(page, draggable)));
			const tableClass = draggable ? "pfp-table pfp-table-draggable" : "pfp-table";
			state.content.replaceChildren(makeElement("table", { className: `striped ${tableClass}` }, [makeElement("thead", {}, [makeElement("tr", {}, [
				makeElement("th", {
					className: "pfp-col-select",
					"aria-label": "Select"
				}),
				makeElement("th", {
					className: "pfp-col-title",
					text: "Title"
				}),
				makeElement("th", {
					className: "pfp-col-pin",
					"aria-label": "Pinned"
				}),
				makeElement("th", {
					className: "pfp-col-watch",
					"aria-label": "Watched"
				}),
				makeElement("th", {
					className: "pfp-col-type",
					text: "Type"
				}),
				makeElement("th", {
					className: "pfp-col-memo",
					text: "Memo"
				}),
				makeElement("th", {
					className: "pfp-col-added",
					text: "Added"
				}),
				makeElement("th", {
					className: "pfp-col-actions",
					"aria-label": "Actions"
				}),
				draggable ? makeElement("th", {
					className: "pfp-col-handle",
					"aria-label": "Reorder"
				}) : null
			])]), tbody]), makePager(state.pageNumber, lastPage, {
				goTo: goToPage,
				jump: (n) => {
					if (n !== state.pageNumber) goToPage(n);
				}
			}));
			selection.sync();
		}
		function makeRow(page, draggable) {
			const status = statusOf(state, page.id);
			const row = makeElement("tr", {
				className: [
					"pfp-row",
					isPinned(page) ? "pfp-row-pinned" : "",
					status.dim ? "pfp-row-dim" : "",
					status.strike ? "pfp-row-strike" : ""
				].filter(Boolean).join(" "),
				"data-id": page.id,
				onclick: () => {}
			});
			const handle = draggable ? drag.makeHandle(row, page.title) : null;
			row.append(makeElement("td", { className: "pfp-col-select" }, [selection.makeTick(page)]), makeElement("td", { className: "pfp-col-title" }, [
				makeElement("a", {
					href: openableUrl(page.url),
					title: page.title,
					text: page.title
				}),
				makeStatusChips(status, (button) => rowMenu.toggle(button, () => aliasActions(page, true)), watchChips(page)),
				makeElement("span", {
					className: "pfp-row-url",
					text: toSitePath(page.url)
				})
			]), makeElement("td", { className: "pfp-col-pin" }, [makeElement("button", {
				type: "button",
				className: "pfp-icon-button pfp-pin",
				title: isPinned(page) ? "Unpin" : "Pin to top",
				"aria-label": isPinned(page) ? `Unpin "${page.title}"` : `Pin "${page.title}" to top`,
				"aria-pressed": String(isPinned(page)),
				onclick: () => togglePin(page)
			}, [makeIcon("pin")])]), makeElement("td", { className: "pfp-col-watch" }, [makeWatchButton(page)]), makeElement("td", { className: "pfp-col-type" }, [makeElement("span", {
				className: "pfp-chip",
				text: classify(page.url)
			}), page.memo ? makeElement("button", {
				type: "button",
				className: "pfp-memo-toggle",
				"aria-expanded": "false",
				onclick: (event) => {
					const open = row.classList.toggle("pfp-memo-open");
					event.currentTarget.setAttribute("aria-expanded", String(open));
				}
			}, [makeIcon("memo"), "Memo"]) : null]), makeElement("td", { className: "pfp-col-memo" }, [makeElement("span", {
				className: "pfp-memo-text",
				title: page.memo || null,
				text: page.memo
			})]), makeElement("td", { className: "pfp-col-added" }, [makeDate(page.createdAt)]), makeElement("td", { className: "pfp-col-actions" }, [
				makeElement("button", {
					type: "button",
					className: "pfp-icon-button pfp-edit",
					title: "Edit",
					"aria-label": `Edit "${page.title}"`,
					onclick: () => openSaveDialog({
						url: page.url,
						editable: true
					})
				}, [makeIcon("edit")]),
				makeElement("button", {
					type: "button",
					className: "pfp-icon-button pfp-remove",
					title: "Remove",
					"aria-label": `Remove "${page.title}"`,
					onclick: () => removePage(page)
				}, [makeIcon("remove")]),
				makeElement("button", {
					type: "button",
					className: draggable ? "pfp-icon-button pfp-row-menu-button" : "pfp-icon-button pfp-row-menu-button pfp-phone-only",
					title: "More actions",
					"aria-label": `More actions for "${page.title}"`,
					"aria-haspopup": "menu",
					"aria-expanded": "false",
					onclick: (event) => rowMenu.toggle(event.currentTarget, () => menuActions(page.id))
				}, [makeIcon("more")])
			]), draggable ? makeElement("td", { className: "pfp-col-handle" }, [handle]) : "");
			return row;
		}
		async function togglePin(page) {
			if (drag.isMoving() || state.committing) return;
			const pinned = !isPinned(page);
			try {
				await setPagePinned(user.id, page.id, pinned);
				showToast(pinned ? "Pinned to the top." : "Unpinned.");
			} catch (err) {
				console.error(LOG_PREFIX, err);
				showToast(describeError(err), { error: true });
			}
			await reload();
			const row = tableRows(state).find((candidate) => candidate.dataset.id === page.id);
			const pinButton = row && row.querySelector(".pfp-pin");
			if (pinButton && document.activeElement === document.body) pinButton.focus({ preventScroll: true });
		}
		function watchChips(page) {
			if (!isWatched(page)) return hasNews(state, page) ? [makeNewChip(watchedNoun(page.url))] : [];
			const chips = [];
			if (hasNews(state, page)) {
				const href = newItemsHref(page.url, state.pageStates.get(page.id)?.watch, state.artistNames);
				chips.push(makeNewChip(watchedNoun(page.url), href, href ? followNewItems(user, page) : void 0));
			}
			if (state.unchecked.has(page.id)) chips.push(makeUncheckedChip(30));
			return chips;
		}
		function makeWatchButton(page) {
			const problem = watchProblem(page.url);
			const on = isWatched(page);
			const blocked = problem !== null && !on;
			if (blocked && isLastingProblem(problem)) return null;
			const noun = watchedNoun(page.url);
			const busy = watchBusy.has(page.id);
			return makeElement("button", {
				type: "button",
				className: "pfp-icon-button pfp-watch",
				title: blocked ? `Cannot be watched: ${problem}` : problem ? `Watched, but never checked: ${problem} Click to stop watching it.` : on ? state.unchecked.has(page.id) ? `Watched for new ${noun}, but not checked: more than 30 pages are watched` : `Watching for new ${noun}` : `Watch for new ${noun}`,
				"aria-label": blocked ? `Cannot watch "${page.title}": ${problem}` : `Watch "${page.title}" for new ${noun}`,
				"aria-pressed": blocked ? null : String(on),
				"aria-disabled": blocked ? "true" : null,
				"aria-busy": busy ? "true" : null,
				onclick: () => {
					if (blocked) showToast(problem);
					else toggleRowWatch(page);
				}
			}, [makeIcon("bell")]);
		}
		async function toggleRowWatch(page) {
			if (watchBusy.has(page.id)) return;
			watchBusy.add(page.id);
			for (const row of tableRows(state)) if (row.dataset.id === page.id) row.querySelector(".pfp-watch")?.setAttribute("aria-busy", "true");
			try {
				await toggleWatch(user, page);
			} finally {
				watchBusy.delete(page.id);
			}
			await reloading;
			const row = tableRows(state).find((candidate) => candidate.dataset.id === page.id);
			const bell = row && row.querySelector(".pfp-watch");
			if (bell && document.activeElement === document.body) bell.focus({ preventScroll: true });
		}
		async function removePage(page) {
			await removeSavedPage(user.id, page);
		}
		async function commitMove(request) {
			state.committing = true;
			let saved = true;
			try {
				const place = placeMove(sortPages(state.pages, "custom", "asc"), request);
				if (place) await movePage(user.id, place.group, place.from, place.to);
				else {
					saved = false;
					showToast("The list changed meanwhile, so the page was not moved.");
				}
			} catch (err) {
				saved = false;
				console.error(LOG_PREFIX, err);
				showToast(describeError(err), { error: true });
			}
			try {
				await reload();
			} finally {
				state.committing = false;
			}
			return saved;
		}
		function menuActions(id) {
			if (drag.isMoving() || state.committing) return [];
			const page = state.pages.find((candidate) => candidate.id === id);
			if (!page) return [];
			const rowActions = isMobileLayout() ? [{
				label: "Edit",
				enabled: true,
				run: () => {
					rowMenu.close({ restoreFocus: true });
					openSaveDialog({
						url: page.url,
						editable: true
					});
				}
			}, {
				label: "Remove",
				enabled: true,
				run: () => {
					rowMenu.close({ restoreFocus: true });
					removePage(page);
				}
			}] : [];
			const moves = canMoveRows(state) ? moveActions(state, id, sendRow) : [];
			return [
				aliasActions(page, !rowActions.length),
				rowActions,
				moves
			].filter((group) => group.length).flatMap((group, i) => i ? [null, ...group] : group);
		}
		function aliasActions(page, withRemove) {
			const to = statusOf(state, page.id).alias;
			if (!to) return [];
			const aliased = {
				page,
				to
			};
			const target = wikiPageUrl(to);
			const taken = !target || state.pages.some((other) => other.url === target);
			const answer = (label, run) => ({
				label,
				enabled: true,
				run: () => {
					rowMenu.close({ restoreFocus: true });
					run();
				}
			});
			return [
				taken ? {
					label: `Replace: ${to} is saved already`,
					enabled: false,
					run() {}
				} : answer(`Replace with ${to}`, async () => {
					const done = await replaceAliased(user.id, aliased);
					if (done === "moved") showToast(`Moved to ${to}.`);
					if (done === "taken") showToast(`${to} is saved already.`);
				}),
				answer("Keep as it is", async () => {
					if (await keepAliased(user.id, aliased) === "kept") showToast("Kept. Not asked again unless the alias changes.");
				}),
				...withRemove ? [answer("Remove", () => removeAliased(user.id, aliased))] : []
			];
		}
		async function sendRow(request, from, done) {
			const place = from - pageOffset(state);
			rowMenu.close();
			if (drag.isMoving() || state.committing) return;
			if (await commitMove(request)) showToast(done);
			const rows = tableRows(state);
			const row = rows.find((each) => each.dataset.id === request.id) ?? rows[Math.min(place, rows.length - 1)];
			const next = row && row.querySelector(".pfp-row-menu-button");
			if (next) next.focus({ preventScroll: true });
		}
		render();
		return {
			element,
			reload,
			read: () => ({
				pages: state.pages,
				states: state.pageStates
			}),
			focusFilter,
			showPageFromUrl,
			closeMenu: rowMenu.close,
			showNotes
		};
	}
	async function initListPage(user) {
		const root = document.getElementById("a-not-found");
		if (!root) {
			console.warn(LOG_PREFIX, `${LIST_PATH} is not a 404 page any more;`, "the list page is disabled");
			if (titleBeforeList !== null) document.title = titleBeforeList;
			return;
		}
		document.title = "Favorite Pages | Danbooru";
		try {
			if (!user) {
				const back = new URLSearchParams({ url: LIST_PATH });
				root.replaceChildren(makeElement("p", { className: "pfp-page-message" }, [makeElement("a", {
					href: `/login?${back}`,
					text: "Log in"
				}), " to use Favorite Pages."]));
				return;
			}
			const actions = listActions(user);
			initListSubnav(actions);
			initImportDrop(user);
			await app.settingsReady;
			const view = createListView(user, actions);
			root.replaceChildren(view.element);
			stateRefreshers.add(view.reload);
			overlayClosers.add(() => view.closeMenu());
			syncArrivals.add(() => {
				checkPageStates(user, void 0, "unchecked").then(({ notes }) => view.showNotes(notes));
			});
			const listKeys = [
				[FILTER_HOTKEY, () => view.focusFilter()],
				[EXPORT_HOTKEY, () => openExportDialog(user)],
				[IMPORT_HOTKEY, () => openImportDialog(user)]
			];
			document.addEventListener("keydown", (event) => {
				if (!isHotkeyEvent(event)) return;
				const entry = listKeys.find(([hotkey]) => matchesHotkey(event, hotkey));
				if (!entry) return;
				event.preventDefault();
				entry[1]();
			});
			window.addEventListener("popstate", view.showPageFromUrl);
			await view.reload();
			afterDrawn(user, view);
		} catch (err) {
			console.error(LOG_PREFIX, err);
			root.replaceChildren(makeElement("p", {
				className: "pfp-page-message",
				text: "Favorite Pages could not be shown. The browser console has the details."
			}));
		} finally {
			root.classList.add("pfp-ready");
		}
	}
	async function afterDrawn(user, view) {
		try {
			if (await claimDailyCheck(user.id, "purge", Date.now()) !== null) await purgeTombstones(user.id, tombstoneTtl(user.id));
		} catch (err) {
			console.warn(LOG_PREFIX, "tombstone purge failed", err);
		}
		const { read, notes } = await checkPageStates(user, view.read());
		view.showNotes(notes);
		await checkWatches(user, void 0, read ?? void 0);
	}
	function listActions(user) {
		return [
			{
				text: "New",
				title: "Add a page by its URL",
				run: () => openSaveDialog({ editable: true }),
				whenEmpty: true
			},
			{
				text: "Export",
				title: "Save your list to a file or the clipboard. Shortcut is e",
				run: () => openExportDialog(user)
			},
			{
				text: "Import",
				title: "Add or merge pages from an export (file or pasted text). Shortcut is i",
				run: () => openImportDialog(user),
				whenEmpty: true
			},
			{
				text: "Help & Settings",
				title: "How Favorite Pages works",
				run: () => openHelpDialog()
			}
		];
	}
	function initListSubnav(actions) {
		if (document.getElementById("subnav-new")) return;
		const nav = document.getElementById("nav");
		if (!nav) {
			console.warn(LOG_PREFIX, "navbar #nav not found; no list page actions");
			return;
		}
		let subnav = document.getElementById("subnav-menu");
		if (!subnav) {
			subnav = makeElement("div", {
				id: "subnav-menu",
				className: "flex flex-wrap items-center px-5 sm:p-2"
			});
			nav.appendChild(subnav);
		}
		subnav.append(...actions.map((action, i) => makeElement("button", {
			type: "button",
			id: i === 0 ? SUBNAV_NEW_ID : null,
			className: "pfp-subnav-action py-1.5 px-3",
			title: action.title,
			text: action.text,
			onclick: action.run
		})));
	}
	function closePopover() {
		if (overlays.popoverClose) overlays.popoverClose({ leaveHistory: true });
	}
	function openPopover({ drawer = false, focusFilter = true } = {}) {
		const user = getCurrentUser();
		if (!user || isOverlayOpen()) return false;
		renderPopover(user, {
			drawer,
			focusFilter
		});
		return true;
	}
	function renderPopover(user, { drawer, focusFilter }) {
		ensureStyles();
		const returnFocus = document.activeElement;
		let pages = null;
		let states = new Map();
		let artistNames = new Map();
		let shown = [];
		let options = [];
		let selected = -1;
		let currentId = null;
		let lastPointer = null;
		const filterInput = makeElement("input", {
			type: "search",
			className: "pfp-popover-filter",
			placeholder: "Filter by title, memo or URL",
			autocomplete: "off",
			spellcheck: "false",
			role: "combobox",
			"aria-label": "Filter favorite pages",
			"aria-autocomplete": "list",
			"aria-expanded": "true",
			"aria-controls": POPOVER_LIST_ID,
			oninput: () => render()
		});
		let { mode, dir } = defaultOrder();
		const sortSelect = makeElement("select", {
			className: "pfp-popover-sort",
			"aria-label": "Sort by",
			onchange: () => {
				mode = sortSelect.value;
				dir = SORT_MODES.find(({ value }) => value === mode).dir;
				applyOrder();
			}
		}, SORT_MODES.map(({ value, label }) => makeElement("option", {
			value,
			text: label
		})));
		const sortLabel = makeElement("span", { className: "pfp-sort-label" });
		const dirButton = makeElement("button", {
			type: "button",
			className: "pfp-popover-dir pfp-sort-dir",
			onclick: () => {
				dir = dir === "asc" ? "desc" : "asc";
				applyOrder();
			}
		}, [makeIcon("up")]);
		const list = makeElement("div", {
			id: POPOVER_LIST_ID,
			className: "pfp-popover-list",
			role: "listbox",
			"aria-label": "Favorite pages",
			onpointermove: onPointerMove,
			onclick: onOptionClick,
			onauxclick: onOptionAuxClick,
			onfocusin: () => filterInput.focus()
		});
		const message = makeElement("p", { className: "pfp-popover-message" });
		const expiry = tokenExpiryText(user.id);
		const manage = makeElement("a", {
			className: "pfp-popover-manage",
			href: LIST_PATH,
			text: "Manage →"
		});
		const keyHint = (keys, label) => makeElement("span", {}, [...keys.map((key) => makeElement("kbd", { text: key })), ` ${label}`]);
		const panel = makeElement("div", {
			className: drawer ? "pfp-popover pfp-drawer" : "pfp-popover",
			role: "dialog",
			"aria-modal": "true",
			"aria-label": "Favorite Pages",
			tabindex: -1,
			onkeydown: onKeydown,
			onmousedown: (event) => {
				if (event.target !== filterInput && event.target !== sortSelect) event.preventDefault();
			}
		}, [
			...expiry ? [makeElement("button", {
				type: "button",
				className: "pfp-popover-notice",
				text: expiry,
				onclick: () => {
					close();
					openHelpDialog({
						tab: "settings",
						toSync: true
					});
				}
			})] : [],
			makeElement("div", { className: "pfp-popover-bar" }, [
				makeElement("span", { className: "pfp-search" }, [makeIcon("search"), filterInput]),
				makeElement("span", { className: "pfp-sort-chip" }, [sortSelect, makeElement("span", { className: "pfp-view-chip" }, [
					makeIcon("sort"),
					sortLabel,
					makeIcon("chevron")
				])]),
				dirButton
			]),
			list,
			message,
			makeElement("div", { className: "pfp-popover-footer" }, [
				makeElement("span", { className: "pfp-popover-keys" }, [
					keyHint(["↑", "↓"], "select"),
					keyHint(["Enter"], "open"),
					keyHint(["Shift", "Enter"], "new tab"),
					keyHint(["Esc"], "close")
				]),
				drawer ? makeElement("button", {
					type: "button",
					className: "pfp-popover-close",
					text: "Close",
					onclick: () => close()
				}) : null,
				manage
			])
		]);
		let pressedBackdrop = false;
		const overlay = makeElement("div", {
			id: POPOVER_ID,
			className: drawer ? "pfp-overlay pfp-popover-overlay pfp-drawer-overlay" : "pfp-overlay pfp-popover-overlay",
			onpointerdown: (event) => {
				pressedBackdrop = event.target === overlay;
			},
			onclick: (event) => {
				if (pressedBackdrop && event.target === overlay) close();
			}
		}, [panel]);
		function setMessage(text) {
			message.textContent = text;
			message.hidden = !text;
		}
		async function load(again = false) {
			try {
				if (!again) {
					await app.settingsReady;
					({mode, dir} = defaultOrder());
					showOrder();
				}
				const here = sanitizeUrl(location.href);
				const [saved, stored, names, current] = await Promise.all([
					listPages(user.id),
					listPageStates(user.id).catch((err) => {
						console.warn(LOG_PREFIX, "page states unavailable", err);
						return new Map();
					}),
					cachedArtistNames(user.id),
					here.ok ? findSavedPage(user.id, here.url).catch((err) => {
						console.warn(LOG_PREFIX, "current page lookup failed", err);
						return null;
					}) : null
				]);
				pages = sortPages(saved, mode, dir);
				currentId = current ? current.id : null;
				states = stored;
				artistNames = names;
				if (!again) {
					const read = {
						pages: saved,
						states
					};
					checkPageStates(user, read, "unchecked");
					checkWatches(user, void 0, read);
				}
			} catch (err) {
				console.error(LOG_PREFIX, err);
				setMessage(describeError(err));
				return;
			}
			render(again);
		}
		function hasNews(page) {
			return showsNew(page, states.get(page.id));
		}
		function showOrder() {
			sortSelect.value = mode;
			sortLabel.textContent = SORT_MODES.find(({ value }) => value === mode).label;
			dirButton.disabled = mode === "custom";
			dirButton.classList.toggle("pfp-sort-desc", dir === "desc");
			dirButton.setAttribute("aria-label", dir === "asc" ? "Ascending order" : "Descending order");
		}
		function applyOrder() {
			showOrder();
			rememberOrder(mode, dir);
			(focusFilter ? filterInput : panel).focus({ preventScroll: true });
			if (pages === null) return;
			pages = sortPages(pages, mode, dir);
			render();
		}
		function render(keep = false) {
			if (pages === null) return;
			const kept = keep ? shown[selected] : void 0;
			const typed = filterInput.value.trim() !== "";
			const matches = filterPages(pages, filterInput.value);
			const fresh = typed || !app.settings.newFirst ? [] : pages.filter(hasNews).map((page) => {
				const href = newItemsHref(page.url, states.get(page.id)?.watch, artistNames);
				return {
					page,
					href: href ?? openableUrl(page.url),
					fresh: true,
					marks: href !== null
				};
			});
			shown = [...fresh, ...matches.slice(0, 50).map((page) => ({
				page,
				href: openableUrl(page.url),
				fresh: false,
				marks: false
			}))];
			options = shown.map(makeOption);
			list.replaceChildren(...fresh.length ? [makeElement("div", {
				className: "pfp-option-group",
				role: "group",
				"aria-label": "New"
			}, [makeElement("div", {
				className: "pfp-option-group-label",
				"aria-hidden": "true",
				text: "New"
			}), ...options.slice(0, fresh.length)])] : [], ...options.slice(fresh.length));
			list.classList.toggle("pfp-has-pinned", shown.some((entry) => isPinned(entry.page)));
			manage.textContent = `Manage (${pages.length.toLocaleString("en")}) →`;
			const hidden = matches.length - (shown.length - fresh.length);
			if (!pages.length) setMessage(emptyListMessage());
			else if (!matches.length) setMessage("No pages match the filter.");
			else setMessage(hidden ? `…and ${hidden.toLocaleString("en")} more (refine the filter)` : "");
			const still = kept ? shown.findIndex((entry) => entry.page.id === kept.page.id && entry.fresh === kept.fresh) : -1;
			if (still >= 0) {
				select(still, false);
				return;
			}
			const here = typed ? -1 : shown.findIndex((entry) => !entry.fresh && entry.page.id === currentId);
			select(here >= 0 ? here : shown.length ? 0 : -1);
		}
		function makeOption(entry, index) {
			const { page } = entry;
			const status = describeStatus(states.get(page.id));
			return makeElement("a", {
				id: `${POPOVER_LIST_ID}-${index}`,
				className: [
					"pfp-option",
					status.dim ? "pfp-option-dim" : "",
					status.strike ? "pfp-option-strike" : ""
				].filter(Boolean).join(" "),
				role: "option",
				href: entry.href,
				tabindex: -1,
				"aria-selected": "false",
				"aria-current": !entry.fresh && page.id === currentId ? "page" : null
			}, [
				makeElement("span", { className: "pfp-option-head" }, [
					makeElement("span", {
						className: "pfp-option-title",
						text: page.title
					}),
					makeElement("span", {
						className: "pfp-chip",
						text: classify(page.url)
					}),
					isPinned(page) ? makeElement("span", {
						className: "pfp-option-pin",
						role: "img",
						"aria-label": "Pinned",
						title: "Pinned"
					}, [makeIcon("pin")]) : makeElement("span", { className: "pfp-option-pin pfp-option-pin-off" })
				]),
				makeElement("span", { className: "pfp-option-url" }, [makeStatusChips(status, void 0, hasNews(page) ? [makeNewChip(watchedNoun(page.url))] : []), toSitePath(entry.marks ? entry.href : page.url)]),
				page.memo ? makeElement("span", {
					className: "pfp-option-memo",
					title: page.memo,
					text: page.memo
				}) : null
			]);
		}
		function select(index, scroll = true) {
			if (options[selected]) options[selected].setAttribute("aria-selected", "false");
			selected = index;
			const option = options[index];
			if (!option) {
				filterInput.removeAttribute("aria-activedescendant");
				return;
			}
			option.setAttribute("aria-selected", "true");
			filterInput.setAttribute("aria-activedescendant", option.id);
			if (scroll) revealOption(option);
		}
		function revealOption(option) {
			const box = list.getBoundingClientRect();
			const rect = option.getBoundingClientRect();
			if (rect.top < box.top) list.scrollTop -= box.top - rect.top;
			else if (rect.bottom > box.bottom) list.scrollTop += rect.bottom - box.bottom;
		}
		function moveSelection(step) {
			if (!shown.length) return;
			select((selected + step + shown.length) % shown.length);
		}
		function go(index, newTab) {
			const entry = shown[index];
			if (!entry) return;
			const url = entry.href;
			if (newTab) {
				close();
				if (entry.marks) markNewItemsSeen(user, entry.page);
				setTimeout(() => window.open(url, "_blank", "noopener"));
			} else if (entry.marks) markNewItemsSeen(user, entry.page, { leaving: true }).then(() => navigate(url));
			else navigate(url);
		}
		let historyEntry = false;
		function onPopState() {
			if (!historyEntry) return;
			historyEntry = false;
			close();
		}
		function navigate(url) {
			if (historyEntry) {
				historyEntry = false;
				location.replace(url);
			} else location.assign(url);
		}
		function onDrawerLinkClick(event) {
			const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
			if (!link || !historyEntry || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
			event.preventDefault();
			navigate(link.href);
		}
		function onOptionClick(event) {
			const option = event.target instanceof Element ? event.target.closest(".pfp-option") : null;
			if (!option) return;
			const index = options.indexOf(option);
			select(index, false);
			if (!shown[index]?.marks || event.defaultPrevented) return;
			if (isPlainClick(event)) {
				event.preventDefault();
				go(index, false);
			} else if (event.button === 0) markNewItemsSeen(user, shown[index].page);
		}
		function onOptionAuxClick(event) {
			const option = event.target instanceof Element ? event.target.closest(".pfp-option") : null;
			const entry = option ? shown[options.indexOf(option)] : void 0;
			if (entry?.marks && event.button === 1) markNewItemsSeen(user, entry.page);
		}
		function onPointerMove(event) {
			const { clientX: x, clientY: y } = event;
			if (lastPointer && lastPointer.x === x && lastPointer.y === y) return;
			lastPointer = {
				x,
				y
			};
			const option = event.target instanceof Element ? event.target.closest(".pfp-option") : null;
			if (option) select(options.indexOf(option), false);
		}
		function onKeydown(event) {
			event.stopPropagation();
			if (event.isComposing) return;
			if (event.key === "Escape") {
				event.preventDefault();
				close();
			} else if (event.key === "Tab") trapFocus(event, panel);
			else if (event.target !== filterInput) return;
			else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				moveSelection(event.key === "ArrowDown" ? 1 : -1);
			} else if (event.key === "Enter") {
				event.preventDefault();
				go(selected, event.shiftKey);
			}
		}
		let stopFitting = () => {};
		let stopKeys = () => {};
		function close({ leaveHistory = false } = {}) {
			if (!isShown$1(overlay)) return;
			stopFitting();
			stopKeys();
			stateRefreshers.delete(refresh);
			syncArrivals.delete(checkArrivals);
			window.removeEventListener("popstate", onPopState);
			panel.style.removeProperty("animation");
			hideOverlay(overlay);
			overlays.popoverClose = null;
			if (historyEntry && !leaveHistory) {
				historyEntry = false;
				history.back();
			}
			if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
		}
		function refresh() {
			load(true);
		}
		function checkArrivals() {
			checkPageStates(user, void 0, "unchecked");
		}
		setMessage("");
		showOrder();
		overlays.popoverClose = close;
		stateRefreshers.add(refresh);
		syncArrivals.add(checkArrivals);
		keepTouches(overlay);
		showOverlay(overlay, false);
		stopFitting = fitToVisualViewport(overlay);
		stopKeys = holdKeys(overlay, () => close());
		if (drawer) {
			history.pushState(history.state, "");
			historyEntry = true;
			window.addEventListener("popstate", onPopState);
			panel.addEventListener("click", onDrawerLinkClick);
			addSwipeToClose(panel, () => close());
		}
		(focusFilter ? filterInput : panel).focus({ preventScroll: true });
		load();
	}
	function addSwipeToClose(panel, onClose) {
		let swipe = null;
		let leaving = false;
		let swallowClick = false;
		const settle = (transform, then) => {
			panel.classList.add("pfp-drawer-settling");
			panel.style.transform = transform;
			setTimeout(() => {
				panel.classList.remove("pfp-drawer-settling");
				if (then) then();
			}, prefersReducedMotion() ? 0 : 200);
		};
		panel.addEventListener("pointerdown", (event) => {
			swallowClick = false;
			if (leaving || event.pointerType === "mouse" || !event.isPrimary || !(event.target instanceof Element) || event.target.closest("input, select, textarea")) return;
			swipe = {
				id: event.pointerId,
				x: event.clientX,
				y: event.clientY,
				t: event.timeStamp,
				dx: 0,
				active: false
			};
		});
		panel.addEventListener("pointermove", (event) => {
			if (!swipe || event.pointerId !== swipe.id) return;
			const dx = event.clientX - swipe.x;
			const dy = event.clientY - swipe.y;
			if (!swipe.active) {
				if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
				if (dx <= 0 || Math.abs(dy) > Math.abs(dx)) {
					swipe = null;
					return;
				}
				swipe.active = true;
				try {
					panel.setPointerCapture(event.pointerId);
				} catch {}
				panel.style.animation = "none";
			}
			swipe.dx = Math.max(0, dx);
			panel.style.transform = `translateX(${swipe.dx}px)`;
		});
		const end = (event) => {
			if (!swipe || event.pointerId !== swipe.id) return;
			const { active, dx, t } = swipe;
			swipe = null;
			if (!active) return;
			swallowClick = true;
			const flick = dx / Math.max(1, event.timeStamp - t) >= SWIPE_FLICK_SPEED;
			if (event.type === "pointerup" && (dx >= panel.offsetWidth * .3 || flick)) {
				leaving = true;
				settle("translateX(100%)", onClose);
			} else settle("");
		};
		panel.addEventListener("pointerup", end);
		panel.addEventListener("pointercancel", end);
		panel.addEventListener("click", (event) => {
			if (!swallowClick) return;
			swallowClick = false;
			event.preventDefault();
			event.stopPropagation();
		}, true);
	}
	function showAliasBand(user, aliased, taken) {
		const page = document.getElementById("page");
		if (!page) {
			console.warn(LOG_PREFIX, "#page not found; the alias is not shown");
			return;
		}
		document.getElementById(ALIAS_BAND_ID)?.remove();
		const { to } = aliased;
		const note = makeElement("span", { className: "pfp-alias-band-text" });
		const action = (label, name, onclick) => makeElement("button", {
			type: "button",
			className: "pfp-memo-band-action",
			title: name,
			"aria-label": name,
			text: label,
			onclick
		});
		const actions = makeElement("span", { className: "pfp-alias-band-actions" });
		const band = makeElement("div", {
			id: ALIAS_BAND_ID,
			className: "pfp-memo-band pfp-alias-band",
			role: "group",
			"aria-label": "Favorite Pages alias"
		}, [makeElement("span", { className: "pfp-alias-band-note" }, [makeIcon("bookmark"), note]), actions]);
		const busy = (on) => {
			for (const button of actions.querySelectorAll("button")) button.disabled = on;
		};
		const ask = (replaceable) => {
			note.textContent = replaceable ? `Favorite Pages: this tag was aliased to ${to}.` : `Favorite Pages: this tag was aliased to ${to}, which is saved already.`;
			const replace = action("Replace", `Replace with ${to}`, async () => {
				busy(true);
				const done = await replaceAliased(user.id, aliased);
				if (done === "moved") moved();
				else ask(done !== "taken");
			});
			const keep = action("Keep", "Keep this page as it is", async () => {
				busy(true);
				if (await keepAliased(user.id, aliased) === "failed") busy(false);
				else band.remove();
			});
			const remove = action("Remove", "Remove from Favorite Pages", async () => {
				busy(true);
				if (await removeAliased(user.id, aliased)) band.remove();
				else busy(false);
			});
			actions.replaceChildren(...replaceable ? [replace] : [], keep, remove);
		};
		const moved = () => {
			const target = wikiPageUrl(to);
			note.replaceChildren("Favorite Pages: moved to ", target ? makeElement("a", {
				href: target,
				text: to
			}) : to, ".");
			actions.replaceChildren(action("Hide", "Hide", () => band.remove()));
		};
		ask(!taken);
		page.prepend(band);
	}
	async function updateAliasedWiki(user) {
		const { controller, action } = document.body.dataset;
		if (controller !== "wiki-pages" || action !== "show") return;
		const notice = [...document.querySelectorAll("#wiki-page-body > p.fineprint")].find((p) => p.textContent.trim().startsWith(ALIAS_NOTICE));
		const link = notice && notice.querySelector("a.wiki-link");
		const newTag = link ? link.textContent.trim() : "";
		const artist = link?.classList.contains(`tag-type-${TAG_CATEGORY.artist}`) === true;
		const here = sanitizeUrl(location.href);
		const oldTag = here.ok ? wikiTagOf(here.url) : "";
		if (!here.ok || !newTag || !oldTag || newTag === oldTag) return;
		try {
			const saved = await getPageByUrl(user.id, here.url);
			if (!saved) return;
			if (artist && await moveAliasedWiki(user.id, saved, oldTag, newTag)) {
				showToast(`Favorite Pages: moved to ${newTag}, the tag this one was aliased to.`, { long: true });
				notifyPagesChanged();
				return;
			}
			if ((await recordAliases(user.id, [{
				id: saved.id,
				url: saved.url,
				to: newTag
			}])).length) notifyPagesChanged();
			const alias = (await getPageState(user.id, saved.id))?.alias;
			if (!alias || alias.kept || alias.to !== newTag) return;
			const target = wikiPageUrl(newTag);
			const taken = !target || await getPageByUrl(user.id, target) !== null;
			showAliasBand(user, {
				page: saved,
				to: newTag
			}, taken);
		} catch (err) {
			console.error(LOG_PREFIX, err);
			showToast(describeError(err), { error: true });
		}
	}
	function checkCurrentPage() {
		if (!isHtmlDocument()) return {
			ok: false,
			reason: "notHtml"
		};
		if (!getCurrentUser()) return {
			ok: false,
			reason: "loggedOut"
		};
		const checked = sanitizeUrl(location.href);
		if (!checked.ok) return checked;
		const { controller, action } = document.body.dataset;
		if (controller === "static" && ERROR_ACTIONS.has(action)) return {
			ok: false,
			reason: "errorPage"
		};
		if (FORM_ACTIONS.has(action) && !SAVABLE_FORM_PATTERN.test(routedPath(new URL(checked.url).pathname))) return {
			ok: false,
			reason: "form"
		};
		return checked;
	}
	var HOTKEY_ACTIONS = Object.freeze([{
		hotkey: SAVE_HOTKEY,
		run: saveCurrentPage
	}, {
		hotkey: LIST_HOTKEY,
		run: openPopover
	}]);
	function onGlobalKeydown(event) {
		if (!isHotkeyEvent(event)) return;
		const action = HOTKEY_ACTIONS.find(({ hotkey }) => matchesHotkey(event, hotkey));
		if (action && !isDanbooruShortcut(action.hotkey) && action.run()) event.preventDefault();
	}
	function isDanbooruShortcut(hotkey) {
		const keys = formatHotkey(hotkey).toLowerCase();
		return [...document.querySelectorAll("[data-shortcut]")].some((element) => element.getAttribute("data-shortcut").split(/\s+/).includes(keys));
	}
	function saveCurrentPage() {
		const checked = checkCurrentPage();
		if (checked.ok) openSaveDialog({
			url: checked.url,
			title: suggestTitle(checked.url)
		});
		else if (checked.reason === "loggedOut") return false;
		else showToast(REJECT_MESSAGES[checked.reason], { error: true });
		return true;
	}
	async function quickSaveCurrentPage() {
		const checked = checkCurrentPage();
		if (!checked.ok) {
			saveCurrentPage();
			return false;
		}
		const user = getCurrentUser();
		if (!user || isOverlayOpen()) return false;
		try {
			const url = defaultSaveUrl(checked.url, app.settings.openLatest);
			if (await findSavedPage(user.id, checked.url) || await findArtistTwin(user.id, url, Date.now())) {
				saveCurrentPage();
				return false;
			}
			await savePage(user.id, {
				url,
				title: suggestTitle(checked.url)
			});
			showToast("Saved to Favorite Pages.");
			notifyPagesChanged();
			return true;
		} catch (err) {
			console.error(LOG_PREFIX, err);
			showToast(describeError(err), { error: true });
			return false;
		}
	}
	async function loadSettings() {
		try {
			app.settings = await getSettings();
		} catch (err) {
			console.warn(LOG_PREFIX, "settings unavailable, using defaults", err);
		}
	}
	var MESSAGE_MENU_BUTTON = "article.forum-post a.popup-menu-button, article.comment a.popup-menu-button";
	var MESSAGE_SAVE_LABEL = "Save to Favorite Pages";
	var MESSAGE_EDIT_LABEL = "Edit in Favorite Pages";
	var EXCERPT_BLOCKS = "p, div, li, tr, pre, h1, h2, h3, h4, h5, h6, details, summary";
	var messageMenuItems = new WeakMap();
	function describeMessage(article) {
		const pageTitle = document.title.replace(TITLE_SUFFIX_PATTERN, "").trim();
		let match = /^forum_post_(\d+)$/.exec(article.id);
		if (match && article.matches(".forum-post")) {
			const topic = FORUM_TOPIC_PATTERN.test(location.pathname) && pageTitle;
			return {
				path: `/forum_posts/${match[1]}`,
				title: messageTitle(topic || `forum #${match[1]}`, article),
				memo: messageExcerpt(article),
				copyLink: "a.forum-post-copy-link"
			};
		}
		match = /^comment_(\d+)$/.exec(article.id);
		if (match && article.matches(".comment")) {
			const postId = article.dataset.postId;
			const post = postId && (location.pathname === `/posts/${postId}` && pageTitle || `post #${postId}`);
			return {
				path: `/comments/${match[1]}`,
				title: messageTitle(post || `comment #${match[1]}`, article),
				memo: messageExcerpt(article),
				copyLink: "a.comment-copy-link"
			};
		}
		return null;
	}
	function messageTitle(context, article) {
		const author = article.querySelector(".author-name a.user");
		const name = author ? author.textContent.trim() : "";
		if (!name) return clampText(context, 300);
		const suffix = ` — ${name}'s comment`;
		return clampText(context, 300 - suffix.length) + suffix;
	}
	function messageExcerpt(article) {
		const body = article.querySelector(":scope > .content > .prose");
		if (!body) return "";
		const copy = document.implementation.createHTMLDocument("").importNode(body, true);
		for (const quote of copy.querySelectorAll("blockquote")) quote.remove();
		for (const spoiler of copy.querySelectorAll(".spoiler")) spoiler.replaceWith(" [spoiler] ");
		for (const br of copy.querySelectorAll("br")) br.replaceWith(" ");
		for (const block of copy.querySelectorAll(EXCERPT_BLOCKS)) block.append(" ");
		const text = copy.textContent.replace(/\s+/g, " ").trim();
		if (text.length <= 1e3) return text;
		let cut = "";
		for (const char of text) {
			if (cut.length + char.length > 999) break;
			cut += char;
		}
		return `${cut.trimEnd()}…`;
	}
	function addMessageMenuItem(menu, button) {
		const list = menu.querySelector("ul.popup-menu-content");
		const message = list && describeMessage(button.closest("article.forum-post, article.comment"));
		const copyItem = message && list.querySelector(message.copyLink)?.closest("li");
		const checked = copyItem && sanitizeUrl(message.path);
		if (!checked || !checked.ok) return null;
		const icon = makeIcon("bookmark");
		icon.classList.add("icon", "svg-icon");
		const link = makeElement("a", {
			href: "#",
			role: "button",
			className: "pfp-message-save",
			onclick: (event) => {
				event.preventDefault();
				button.focus({ preventScroll: true });
				openSaveDialog({
					url: checked.url,
					title: message.title,
					memo: message.memo
				});
			},
			onkeydown: (event) => {
				if (event.key !== " ") return;
				event.preventDefault();
				event.currentTarget.click();
			}
		}, [
			icon,
			" ",
			makeElement("span", { text: MESSAGE_SAVE_LABEL })
		]);
		copyItem.after(makeElement("li", { className: "pfp-message-menu-item" }, [link]));
		return {
			link,
			url: checked.url
		};
	}
	async function refreshMessageMenuItem(user, { link, url }) {
		let saved = false;
		try {
			saved = await getPageByUrl(user.id, url) !== null;
		} catch (err) {
			console.error(LOG_PREFIX, err);
		}
		link.classList.toggle("pfp-saved", saved);
		link.lastChild.textContent = saved ? MESSAGE_EDIT_LABEL : MESSAGE_SAVE_LABEL;
	}
	function onMessageMenuPress(user, event) {
		const button = event.target instanceof Element ? event.target.closest(MESSAGE_MENU_BUTTON) : null;
		const menu = button && button.closest(".popup-menu");
		if (!menu) return;
		let entry = messageMenuItems.get(menu);
		if (!entry) {
			entry = addMessageMenuItem(menu, button);
			if (!entry) return;
			messageMenuItems.set(menu, entry);
		}
		refreshMessageMenuItem(user, entry);
	}
	function initMessageMenus(user) {
		const onPress = (event) => onMessageMenuPress(user, event);
		document.addEventListener("pointerdown", onPress, true);
		document.addEventListener("click", onPress, true);
	}
	var memoBand = null;
	var memoBandHidden = false;
	var memoBandWarned = false;
	function createMemoBand() {
		let memo = "";
		let expanded = false;
		const text = makeElement("span", { className: "pfp-memo-band-text" });
		const toggle = makeElement("button", {
			type: "button",
			className: "pfp-memo-band-toggle",
			onclick: () => {
				expanded = !expanded;
				draw();
			}
		}, [makeIcon("bookmark"), text]);
		const action = (label, name, onclick) => makeElement("button", {
			type: "button",
			className: "pfp-memo-band-action",
			title: name,
			"aria-label": name,
			text: label,
			onclick
		});
		const element = makeElement("div", {
			id: MEMO_BAND_ID,
			className: "pfp-memo-band pfp-saved",
			role: "note",
			"aria-label": "Favorite Pages memo"
		}, [
			toggle,
			action("Edit", "Edit memo", () => saveCurrentPage()),
			action("Hide", "Hide memo", () => {
				memoBandHidden = true;
				element.remove();
			})
		]);
		function draw() {
			const lines = memo.split("\n");
			text.textContent = expanded ? memo : lines.length > 1 ? `${lines[0]} …` : lines[0];
			element.classList.toggle("pfp-memo-band-open", expanded);
			toggle.setAttribute("aria-expanded", String(expanded));
			toggle.title = expanded ? "Show the first line only" : "Show the whole memo";
		}
		return {
			element,
			show(next) {
				memo = next;
				draw();
			}
		};
	}
	function showMemoBand(memo) {
		if (!memo || memoBandHidden || !app.settings.showMemoBand) {
			if (memoBand) memoBand.element.remove();
			return;
		}
		const page = document.getElementById("page");
		if (!page) {
			if (!memoBandWarned) {
				console.warn(LOG_PREFIX, "#page not found; the memo is not shown");
				memoBandWarned = true;
			}
			return;
		}
		memoBand = memoBand || createMemoBand();
		memoBand.show(memo);
		const above = document.getElementById(ALIAS_BAND_ID);
		if (above && above.parentElement === page) {
			if (above.nextElementSibling !== memoBand.element) above.after(memoBand.element);
		} else if (page.firstElementChild !== memoBand.element) page.prepend(memoBand.element);
	}
	function showSavedState(button, saved, blockedReason) {
		const label = blockedReason ? REJECT_MESSAGES[blockedReason] : saved ? "Edit this page in Favorite Pages" : "Save this page to Favorite Pages";
		button.classList.toggle("pfp-saved", saved);
		button.classList.toggle("pfp-blocked", blockedReason !== null);
		button.title = label;
		button.setAttribute("aria-label", label);
	}
	function trackCurrentPage(user, button) {
		const update = async () => {
			const checked = checkCurrentPage();
			let saved = null;
			if (checked.ok) try {
				saved = await findSavedPage(user.id, checked.url);
			} catch (err) {
				console.error(LOG_PREFIX, err);
			}
			showSavedState(button, saved !== null, checked.ok ? null : checked.reason);
			await app.settingsReady;
			showMemoBand(saved ? saved.memo : "");
		};
		stateRefreshers.add(update);
		update();
	}
	function trackNewItems(user, button) {
		const update = async () => {
			let fresh = false;
			try {
				fresh = (await listNewItemPages(user.id)).length > 0;
			} catch (err) {
				console.warn(LOG_PREFIX, "new items unavailable", err);
			}
			button.classList.toggle("pfp-has-new", fresh);
			const label = "Open the Favorite Pages panel";
			const news = fresh ? ": some pages show NEW" : "";
			button.title = `${label} (${formatHotkey(LIST_HOTKEY)})${news}`;
			button.setAttribute("aria-label", label + news);
		};
		stateRefreshers.add(update);
		update();
	}
	function addQuickSave(button) {
		let clickTimer = 0;
		let holdTimer = 0;
		let pointerType = "";
		let held = false;
		let start = null;
		let flashTimer = 0;
		const stopHold = () => {
			clearTimeout(holdTimer);
			holdTimer = 0;
			button.classList.remove("pfp-pressing");
			start = null;
		};
		const quickSave = async () => {
			if (!await quickSaveCurrentPage()) return;
			clearTimeout(flashTimer);
			button.classList.add("pfp-quick-saved");
			flashTimer = setTimeout(() => button.classList.remove("pfp-quick-saved"), 600);
		};
		button.style.setProperty("--pfp-hold-ms", `${LONG_PRESS_MS}ms`);
		button.addEventListener("pointerdown", (event) => {
			pointerType = event.pointerType;
			held = false;
			if (event.pointerType !== "touch" || !app.settings.quickSave) return;
			stopHold();
			start = {
				x: event.clientX,
				y: event.clientY
			};
			button.classList.add("pfp-pressing");
			holdTimer = setTimeout(() => {
				stopHold();
				held = true;
				if (navigator.vibrate) navigator.vibrate(30);
				quickSave();
			}, LONG_PRESS_MS);
		});
		button.addEventListener("pointermove", (event) => {
			if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) stopHold();
		});
		for (const type of [
			"pointerup",
			"pointercancel",
			"pointerleave"
		]) button.addEventListener(type, stopHold);
		button.addEventListener("contextmenu", (event) => {
			if (pointerType === "touch") event.preventDefault();
		});
		button.addEventListener("click", (event) => {
			if (held) {
				held = false;
				return;
			}
			if (pointerType !== "mouse" || event.detail === 0 || !app.settings.quickSave) {
				saveCurrentPage();
				return;
			}
			if (clickTimer) {
				clearTimeout(clickTimer);
				clickTimer = 0;
				quickSave();
				return;
			}
			clickTimer = setTimeout(() => {
				clickTimer = 0;
				saveCurrentPage();
			}, 250);
		});
	}
	function initNavItem(user) {
		if (document.getElementById("nav-favorite-pages")) return;
		const menu = document.getElementById("main-menu");
		if (!menu) {
			console.warn(LOG_PREFIX, "navbar #main-menu not found");
			return;
		}
		const onList = location.pathname === LIST_PATH;
		const link = makeElement("a", {
			id: NAV_LINK_ID,
			className: onList ? "py-1.5 px-3 current font-bold" : "py-1.5 px-3",
			href: LIST_PATH,
			text: "Favorite Pages"
		});
		const button = onList ? null : makeElement("button", {
			type: "button",
			id: NAV_SAVE_ID,
			className: "pfp-nav-button pfp-nav-save"
		}, [makeIcon("bookmark")]);
		if (button) addQuickSave(button);
		let panelPointer = "";
		const panelButton = makeElement("button", {
			type: "button",
			id: NAV_PANEL_ID,
			className: "pfp-nav-button pfp-nav-panel",
			title: `Open the Favorite Pages panel (${formatHotkey(LIST_HOTKEY)})`,
			"aria-label": "Open the Favorite Pages panel",
			"aria-haspopup": "dialog",
			onpointerdown: (event) => {
				panelPointer = event.pointerType;
			},
			onclick: () => {
				openPopover({
					drawer: isMobileLayout(),
					focusFilter: panelPointer !== "touch"
				});
				panelPointer = "";
			}
		}, [makeIcon("list")]);
		const item = makeElement("span", { className: "pfp-nav-item" }, [
			button,
			panelButton,
			link
		]);
		const more = document.getElementById("nav-more");
		if (more) {
			more.after(item);
			if (onList) more.classList.remove("current", "font-bold");
		} else {
			console.warn(LOG_PREFIX, "navbar \"More »\" not found");
			menu.appendChild(item);
		}
		if (button) trackCurrentPage(user, button);
		trackNewItems(user, panelButton);
	}
	function isOwnProfile(user) {
		if (location.pathname === "/profile") return true;
		const match = /^\/users\/(\d+)$/.exec(location.pathname);
		return match !== null && Number(match[1]) === user.id;
	}
	async function initProfileRow(user) {
		if (!isOwnProfile(user)) return;
		const table = document.querySelector("table.user-statistics");
		if (!table) {
			console.warn(LOG_PREFIX, "profile statistics table not found");
			return;
		}
		let row = table.querySelector("tr.pfp-profile-row");
		if (!row) {
			const labelled = (label) => [...table.querySelectorAll("tr")].find((tr) => tr.querySelector("th")?.textContent.trim() === label);
			const anchor = labelled("Favorite Groups") || labelled("Favorites");
			row = makeElement("tr", { className: "pfp-profile-row" }, [makeElement("th", { text: "Favorite Pages" }), makeElement("td", {}, [makeElement("a", {
				href: LIST_PATH,
				text: "…"
			})])]);
			if (anchor) anchor.after(row);
			else {
				console.warn(LOG_PREFIX, "Favorite Groups row not found");
				(table.tBodies[0] || table).appendChild(row);
			}
		}
		const link = row.querySelector("a");
		const update = async () => {
			try {
				link.textContent = String(await countPages(user.id));
			} catch (err) {
				console.error(LOG_PREFIX, err);
			}
		};
		stateRefreshers.add(update);
		await update();
	}
	var SHORTCUTS_PATH = "/static/keyboard_shortcuts";
	var SHORTCUTS_SECTION_CLASS = "pfp-shortcuts";
	function initShortcutsHelp() {
		if (location.pathname === SHORTCUTS_PATH) addShortcutsBox(document);
		new MutationObserver((records) => {
			for (const { addedNodes } of records) for (const node of addedNodes) if (node instanceof Element && node.classList.contains("ui-dialog")) addShortcutsBox(node);
		}).observe(document.body, { childList: true });
	}
	function addShortcutsBox(root) {
		const heading = [...root.querySelectorAll("h2")].find((node) => node.textContent.trim() === "Favorite Groups");
		if (!heading || !heading.parentElement) return;
		if (root.querySelector(`.${SHORTCUTS_SECTION_CLASS}`)) return;
		const item = (hotkey, text) => makeElement("li", {}, [...hotkeyKeys(hotkey), ` ${text}`]);
		heading.parentElement.after(makeElement("div", { className: SHORTCUTS_SECTION_CLASS }, [makeElement("h2", { text: "Favorite Pages" }), makeElement("ul", { className: "space-y-2" }, [
			item(SAVE_HOTKEY, "Save this page (or edit it)"),
			item(LIST_HOTKEY, "Open the Favorite Pages panel"),
			item(EXPORT_HOTKEY, "Export (list page)"),
			item(IMPORT_HOTKEY, "Import (list page)")
		])]));
	}
	function initSiteMapLink() {
		if (location.pathname !== "/static/site_map") return;
		if (document.querySelector(".pfp-sitemap-link")) return;
		const heading = [...document.querySelectorAll("ul > li > h2")].find((h2) => h2.textContent.trim() === "Profile");
		const list = heading && heading.closest("ul");
		if (!list) {
			console.warn(LOG_PREFIX, "site map Profile section not found");
			return;
		}
		const item = makeElement("li", { className: "pfp-sitemap-link" }, [makeElement("a", {
			href: LIST_PATH,
			text: "Favorite pages"
		})]);
		const groups = list.querySelector("a[href=\"/favorite_groups\"]");
		if (groups) groups.closest("li").after(item);
		else {
			console.warn(LOG_PREFIX, "site map \"Favorite groups\" link not found");
			list.appendChild(item);
		}
	}
	var COPIED_MS = 1500;
	var CATEGORY_NAMES = new Map([
		[0, "General"],
		[1, "Artist"],
		[3, "Copyright"],
		[4, "Character"],
		[5, "Meta"]
	]);
	var SOURCE_NAMES = {
		wiki: "Wiki page",
		artist: "Artist page"
	};
	function flagMeta(flag) {
		const sources = [...new Set(flag.memos.map((m) => SOURCE_NAMES[m.source]))];
		const category = flag.category === null ? void 0 : CATEGORY_NAMES.get(flag.category);
		return [sources.join(", "), category].filter(Boolean).join(" · ");
	}
	var keepFocus = (event) => event.preventDefault();
	function panelButton(label, onclick, className = "pfp-flag-action") {
		return makeElement("button", {
			type: "button",
			className,
			text: label,
			onmousedown: keepFocus,
			onclick
		});
	}
	function makeMemoPanel(flag, { userId, field, close }) {
		const single = flag.memos.length === 1;
		const actions = (memo) => [
			panelButton("Edit memo", () => openSaveDialog({ url: memo.page.url })),
			makeElement("a", {
				className: "pfp-flag-action",
				href: openableUrl(memo.page.url),
				target: "_blank",
				rel: "noopener",
				text: "Open page",
				onmousedown: keepFocus
			}),
			panelButton("Remove page", async () => {
				const { selectionStart, selectionEnd } = field;
				if (!await removeSavedPage(userId, memo.page)) return;
				field.focus({ preventScroll: true });
				field.setSelectionRange(selectionStart, selectionEnd);
			}, "pfp-flag-action pfp-flag-remove")
		];
		const copy = panelButton("Copy memo", async () => {
			const text = flag.memos.map((memo) => memo.page.memo).join("\n\n");
			try {
				await navigator.clipboard.writeText(text);
				copy.textContent = "Copied";
				setTimeout(() => copy.textContent = "Copy memo", COPIED_MS);
			} catch (err) {
				console.warn(LOG_PREFIX, err);
				showToast(`Could not copy: ${err.message || err}`, { error: true });
			}
		});
		copy.setAttribute("aria-live", "polite");
		return makeElement("div", {
			className: "pfp-flag-panel",
			role: "region",
			"aria-label": `Memo for ${flag.tag}`
		}, [
			makeElement("div", { className: "pfp-flag-panel-head" }, [
				makeElement("strong", {
					className: "pfp-flag-name",
					"data-category": flag.category ?? "unknown",
					text: flag.tag
				}),
				makeElement("span", {
					className: "pfp-flag-meta",
					text: flagMeta(flag)
				}),
				makeElement("button", {
					type: "button",
					className: "pfp-flag-close",
					title: "Close",
					"aria-label": "Close memo",
					onmousedown: keepFocus,
					onclick: close
				}, [makeIcon("remove")])
			]),
			...flag.memos.map((memo) => makeElement("div", { className: "pfp-flag-memo" }, [
				makeElement("p", {
					className: "pfp-flag-memo-text",
					text: memo.page.memo
				}),
				single ? null : makeElement("span", {
					className: "pfp-flag-meta",
					text: SOURCE_NAMES[memo.source]
				}),
				single ? null : makeElement("div", { className: "pfp-flag-actions" }, actions(memo))
			])),
			makeElement("div", { className: "pfp-flag-actions" }, [copy, ...single ? actions(flag.memos[0]) : []])
		]);
	}
	var TAP_MOVE_PX = 15;
	var TAP_MS = 600;
	var SKIP_CLICK_MS = 1e3;
	var SCRUB_HOLD_MS = 300;
	var SCRUB_EDGE_PX = 28;
	var SCRUB_SCROLL_PX = 6;
	var FLAG_MOTION_MS = 200;
	var FLAG_OUT = "pfp-flag-out";
	var FLAG_LEAVING = "pfp-flag-leaving";
	function makeFlag(flag) {
		const count = flag.memos.length;
		return makeElement("button", {
			type: "button",
			className: "pfp-flag",
			"data-category": flag.category ?? "unknown",
			"data-tag": flag.tag,
			"aria-label": `Memo for ${flag.tag}`,
			"aria-expanded": "false",
			onmousedown: (event) => event.preventDefault()
		}, [makeElement("span", {
			className: "pfp-flag-cap",
			text: count > 1 ? String(count) : ""
		}), makeElement("span", {
			className: "pfp-flag-label",
			text: flagLabel(flag.tag)
		})]);
	}
	function createFlagRow(userId, field) {
		let flags = [];
		let named = null;
		let open = null;
		let lastPointer = "mouse";
		let press = null;
		let scrubbing = null;
		let skipClickUntil = 0;
		let touchEndedAt = 0;
		let drawn = "";
		const strip = makeElement("div", {
			className: "pfp-flag-strip",
			role: "group",
			"aria-label": "Favorite Pages memos for these tags"
		});
		const nameLine = makeElement("div", {
			className: "pfp-flag-name-line",
			hidden: true
		});
		const panelSlot = makeElement("div", { className: "pfp-flag-panel-slot" });
		const element = makeElement("div", {
			id: "pfp-tag-flags",
			className: "pfp-tag-flags pfp-empty",
			hidden: true
		}, [makeElement("div", { className: "pfp-tag-flags-inner" }, [
			makeElement("div", { className: "pfp-flag-row" }, [makeIcon("bookmark"), strip]),
			nameLine,
			panelSlot
		])]);
		keepTouches(element);
		let hideTimer;
		const motionMs = () => prefersReducedMotion() ? 0 : FLAG_MOTION_MS;
		const shownButtons = () => [...strip.querySelectorAll(`.pfp-flag:not(.${FLAG_LEAVING})`)];
		function setEmpty(empty) {
			clearTimeout(hideTimer);
			if (!empty) {
				if (element.hidden) {
					element.hidden = false;
					element.offsetHeight;
				}
				element.classList.remove("pfp-empty");
				return;
			}
			element.classList.add("pfp-empty");
			hideTimer = setTimeout(() => element.hidden = true, motionMs());
		}
		function leave(button) {
			if (button.classList.contains(FLAG_LEAVING)) return;
			button.classList.add(FLAG_LEAVING, FLAG_OUT);
			button.setAttribute("aria-hidden", "true");
			button.tabIndex = -1;
			setTimeout(() => button.remove(), motionMs());
		}
		function update(button, flag) {
			button.dataset.category = String(flag.category ?? "unknown");
			const count = flag.memos.length;
			button.querySelector(".pfp-flag-cap").textContent = count > 1 ? String(count) : "";
		}
		const flagOf = (tag) => tag === null ? void 0 : flags.find((flag) => flag.tag === tag);
		const buttonOf = (tag) => shownButtons().find((button) => button.dataset.tag === tag);
		const flagAt = (target) => target instanceof Element ? target.closest(".pfp-flag") : null;
		function reveal(tag) {
			const button = buttonOf(tag);
			if (!button) return;
			const left = button.offsetLeft;
			const right = left + button.offsetWidth;
			if (left < strip.scrollLeft) strip.scrollLeft = left;
			else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = right - strip.clientWidth;
			fade();
		}
		function fade() {
			const max = strip.scrollWidth - strip.clientWidth;
			strip.classList.toggle("pfp-overflowing", max > 0);
			strip.classList.toggle("pfp-fade-start", max > 0 && strip.scrollLeft > 0);
			strip.classList.toggle("pfp-fade-end", max > 0 && strip.scrollLeft < max - 1);
		}
		function show({ rebuildPanel = false } = {}) {
			for (const button of shownButtons()) {
				const tag = button.dataset.tag;
				button.dataset.state = tag === open ? "open" : tag === named ? "named" : "";
				button.setAttribute("aria-expanded", String(tag === open));
			}
			const name = flagOf(named);
			nameLine.hidden = !name || named === open;
			if (name && named !== open) nameLine.replaceChildren(makeElement("strong", {
				className: "pfp-flag-name",
				"data-category": name.category ?? "unknown",
				text: name.tag
			}), " ", makeElement("span", {
				className: "pfp-flag-meta",
				text: flagMeta(name)
			}), makeElement("span", {
				className: "pfp-flag-hint",
				text: lastPointer === "mouse" ? "Click to read the memo" : "Tap to read the memo"
			}));
			const openFlag = flagOf(open);
			if (!openFlag) panelSlot.replaceChildren();
			else if (rebuildPanel || !panelSlot.firstChild) panelSlot.replaceChildren(makeMemoPanel(openFlag, {
				userId,
				field,
				close: closePanel
			}));
		}
		function closePanel() {
			const button = buttonOf(open);
			const fromKeyboard = panelSlot.contains(document.activeElement);
			setOpen(null);
			setNamed(null);
			if (fromKeyboard && button) button.focus({ preventScroll: true });
		}
		function setNamed(tag) {
			if (tag === named) return;
			named = tag;
			show();
			reveal(tag);
		}
		function setOpen(tag) {
			open = tag;
			if (tag !== null) named = tag;
			show({ rebuildPanel: true });
			reveal(tag);
		}
		strip.addEventListener("pointerover", (event) => {
			const button = flagAt(event.target);
			if (button && event.pointerType === "mouse") setNamed(button.dataset.tag);
		});
		strip.addEventListener("pointerout", (event) => {
			const button = flagAt(event.target);
			if (button && event.pointerType === "mouse" && !button.contains(event.relatedTarget) && named === button.dataset.tag && document.activeElement !== button) setNamed(null);
		});
		strip.addEventListener("focusin", (event) => {
			const button = flagAt(event.target);
			if (button && Date.now() - touchEndedAt > TAP_MS) setNamed(button.dataset.tag);
		});
		strip.addEventListener("focusout", (event) => {
			const button = flagAt(event.target);
			if (button && named === button.dataset.tag) setNamed(null);
		});
		strip.addEventListener("pointerdown", (event) => {
			const button = flagAt(event.target);
			if (!button || event.isPrimary === false) return;
			skipClickUntil = 0;
			lastPointer = event.pointerType || "mouse";
			press = {
				pointerId: event.pointerId,
				pointerType: lastPointer,
				x: event.clientX,
				y: event.clientY,
				at: Date.now(),
				moved: false,
				timer: lastPointer === "mouse" ? void 0 : setTimeout(() => startScrub(button), SCRUB_HOLD_MS)
			};
		});
		function startScrub(button) {
			if (!press || press.moved) return;
			scrubbing = {
				pointerId: press.pointerId,
				x: press.x,
				frame: 0
			};
			setNamed(button.dataset.tag);
			scrubbing.frame = requestAnimationFrame(edgeScroll);
		}
		function scrubTo(x, y) {
			const button = flagAt(document.elementFromPoint?.(x, y) ?? null);
			if (button && strip.contains(button)) setNamed(button.dataset.tag);
		}
		function edgeScroll() {
			if (!scrubbing) return;
			const box = strip.getBoundingClientRect();
			if (scrubbing.x < box.left + SCRUB_EDGE_PX) strip.scrollLeft -= SCRUB_SCROLL_PX;
			else if (scrubbing.x > box.right - SCRUB_EDGE_PX) strip.scrollLeft += SCRUB_SCROLL_PX;
			fade();
			scrubbing.frame = requestAnimationFrame(edgeScroll);
		}
		function endPress() {
			if (press) clearTimeout(press.timer);
			if (press && press.pointerType !== "mouse") touchEndedAt = Date.now();
			press = null;
			if (scrubbing) {
				cancelAnimationFrame(scrubbing.frame);
				scrubbing = null;
				skipClickUntil = Date.now() + SKIP_CLICK_MS;
			}
		}
		document.addEventListener("pointermove", (event) => {
			if (!press || event.pointerId !== press.pointerId) return;
			if (scrubbing) {
				scrubbing.x = event.clientX;
				scrubTo(event.clientX, event.clientY);
				return;
			}
			if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_MOVE_PX) {
				press.moved = true;
				clearTimeout(press.timer);
			}
		});
		document.addEventListener("pointerup", (event) => {
			if (!press || event.pointerId !== press.pointerId) return;
			if (press.pointerType !== "mouse" && (press.moved || Date.now() - press.at > TAP_MS)) skipClickUntil = Date.now() + SKIP_CLICK_MS;
			endPress();
		});
		document.addEventListener("pointercancel", (event) => {
			if (press && event.pointerId === press.pointerId) {
				skipClickUntil = Date.now() + SKIP_CLICK_MS;
				endPress();
			}
		});
		strip.addEventListener("touchmove", (event) => {
			if (scrubbing) event.preventDefault();
		}, { passive: false });
		strip.addEventListener("contextmenu", (event) => {
			if (press && press.pointerType !== "mouse") event.preventDefault();
		});
		strip.addEventListener("click", (event) => {
			const button = flagAt(event.target);
			if (!button) return;
			const tag = button.dataset.tag;
			if (Date.now() < skipClickUntil) {
				skipClickUntil = 0;
				return;
			}
			const touch = lastPointer !== "mouse" && event.detail > 0;
			if (open !== tag) setOpen(tag);
			else {
				setOpen(null);
				if (touch) setNamed(null);
			}
		});
		document.addEventListener("pointerdown", (event) => {
			if (event.pointerType !== "mouse" && named !== null && named !== open && !element.contains(event.target)) setNamed(null);
		}, true);
		strip.addEventListener("wheel", (event) => {
			const max = strip.scrollWidth - strip.clientWidth;
			if (max <= 0 || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
			if (event.deltaY < 0 && strip.scrollLeft <= 0 || event.deltaY > 0 && strip.scrollLeft >= max - 1) return;
			event.preventDefault();
			strip.scrollLeft += event.deltaY;
			fade();
		}, { passive: false });
		strip.addEventListener("scroll", fade, { passive: true });
		if (typeof ResizeObserver === "function") new ResizeObserver(fade).observe(strip);
		else window.addEventListener("resize", fade);
		return {
			element,
			render(next) {
				const key = JSON.stringify(next.map((f) => [
					f.tag,
					f.category,
					f.memos.map((m) => [m.page.id, m.page.updatedAt])
				]));
				if (key === drawn) return;
				drawn = key;
				const before = new Set(flags.map((flag) => flag.tag));
				flags = next;
				if (!flagOf(named)) named = null;
				if (!flagOf(open)) open = null;
				const old = [...strip.children];
				const kept = new Map(old.filter((button) => !button.classList.contains(FLAG_LEAVING)).map((button) => [button.dataset.tag, button]));
				const entering = [];
				const order = flags.map((flag) => {
					const button = kept.get(flag.tag);
					if (button) {
						kept.delete(flag.tag);
						update(button, flag);
						return button;
					}
					const added = makeFlag(flag);
					added.classList.add(FLAG_OUT);
					entering.push(added);
					return added;
				});
				for (const button of kept.values()) leave(button);
				for (const button of old.filter((b) => b.classList.contains(FLAG_LEAVING))) {
					let before = button.previousElementSibling;
					while (before && !order.includes(before)) before = before.previousElementSibling;
					order.splice(before ? order.indexOf(before) + 1 : 0, 0, button);
				}
				order.forEach((button, i) => {
					if (strip.children[i] !== button) strip.insertBefore(button, strip.children[i] ?? null);
				});
				setEmpty(flags.length === 0);
				if (entering.length) {
					strip.offsetWidth;
					for (const button of entering) button.classList.remove(FLAG_OUT);
				}
				show({ rebuildPanel: true });
				const added = flags.find((flag) => !before.has(flag.tag));
				reveal(added ? added.tag : open);
				fade();
			}
		};
	}
	var TAG_FIELD = "#post_tag_string";
	var RELATED_TAGS = "#related-tags-container";
	var TAG_COUNTER = `[data-tag-counter][data-for="${TAG_FIELD}"]`;
	var EDIT_DIALOG = "#edit-dialog";
	var QUICK_EDIT_FORM = "#quick-edit-form";
	var INPUT_DELAY_MS = 150;
	var POLL_MS = 1e3;
	function categoriesOnPage(root) {
		const found = new Map();
		for (const node of root.querySelectorAll("[data-tag-name]")) {
			const holder = node.closest("[class*=\"tag-type-\"]");
			const match = holder && /\btag-type-(\d)\b/.exec(holder.className);
			const tag = node.dataset.tagName;
			if (match && tag && !found.has(tag)) found.set(tag, Number(match[1]));
		}
		return found;
	}
	function isShown(element) {
		for (let node = element; node; node = node.parentElement) {
			if (node.hidden) return false;
			if (getComputedStyle(node).display === "none") return false;
		}
		return true;
	}
	function placeRow(row, field) {
		const anchor = field.closest(EDIT_DIALOG) !== null ? field.closest("div.input") ?? field.parentElement : document.querySelector(RELATED_TAGS);
		if (anchor && row.nextElementSibling !== anchor) anchor.before(row);
	}
	async function initTagFlags(user) {
		const field = document.querySelector(TAG_FIELD);
		if (!field || field.closest(QUICK_EDIT_FORM)) return;
		await app.settingsReady;
		if (!app.settings.showTagFlags) return;
		if (!document.querySelector(RELATED_TAGS)) {
			console.warn(LOG_PREFIX, "no #related-tags-container: memo flags left out");
			return;
		}
		const row = createFlagRow(user.id, field);
		placeRow(row.element, field);
		let index = new Map();
		const categories = new Map();
		const asked = new Set();
		let lastText = null;
		const refresh = (force = false) => {
			const text = field.value;
			if (!force && text === lastText) return;
			lastText = text;
			const matched = matchMemos(splitTagInput(text), index);
			const { known, missing } = knownCategories(matched.map((flag) => flag.tag), index, categoriesOnPage(document), categories);
			row.render(sortFlags(matched.map((flag) => ({
				...flag,
				category: known.get(flag.tag) ?? null
			}))));
			const ask = missing.filter((name) => !asked.has(name));
			if (!ask.length) return;
			for (const name of ask) asked.add(name);
			lookUpCategories(user.id, ask, Date.now()).then((found) => {
				for (const [name, category] of found) categories.set(name, category);
				if (found.size) refresh(true);
			});
		};
		const reload = async () => {
			try {
				const now = Date.now();
				const [built, cache] = await Promise.all([buildMemoIndex(user.id, now), readTagCache(user.id, now)]);
				index = built;
				for (const [name, category] of cache.categories) if (!categories.has(name)) categories.set(name, category);
			} catch (err) {
				console.error(LOG_PREFIX, err);
				return;
			}
			refresh(true);
		};
		let started = false;
		const start = () => {
			if (started || !isShown(field)) return;
			started = true;
			shown.disconnect();
			stateRefreshers.add(reload);
			reload();
		};
		const shown = new MutationObserver(start);
		for (let node = field.parentElement; node; node = node.parentElement) shown.observe(node, { attributeFilter: [
			"style",
			"class",
			"hidden"
		] });
		start();
		let timer;
		const soon = () => {
			clearTimeout(timer);
			timer = setTimeout(() => refresh(), INPUT_DELAY_MS);
		};
		field.addEventListener("input", soon);
		const counter = document.querySelector(TAG_COUNTER);
		if (counter) new MutationObserver(soon).observe(counter, {
			childList: true,
			subtree: true,
			characterData: true
		});
		setInterval(() => refresh(), POLL_MS);
		const home = field.form?.parentElement;
		const onMove = () => {
			placeRow(row.element, field);
			start();
		};
		new MutationObserver(onMove).observe(document.body, { childList: true });
		if (home) new MutationObserver(onMove).observe(home, { childList: true });
	}
	runDocumentStart();
	function init() {
		overlayClosers.add(closeSaveDialog);
		overlayClosers.add(closePopover);
		overlayClosers.add(hideToast);
		document.addEventListener("keydown", onGlobalKeydown);
		app.settingsReady = loadSettings();
		if (!isHtmlDocument()) return;
		ensureStyles();
		const user = getCurrentUser();
		if (location.pathname === "/favorite_pages") initListPage(user);
		if (!user) return;
		initNavItem(user);
		initMessageMenus(user);
		initTagFlags(user);
		initProfileRow(user);
		initSiteMapLink();
		initShortcutsHelp();
		updateAliasedWiki(user);
		const here = checkCurrentPage();
		if (here.ok) readOnVisit(user, here.url);
		startSync(user);
	}
	window.addEventListener("pagehide", () => runAll(overlayClosers));
	window.addEventListener("pageshow", (event) => {
		if (!event.persisted) return;
		runAll(overlayClosers);
		runAll(stateRefreshers);
	});
	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
	else init();
})();
