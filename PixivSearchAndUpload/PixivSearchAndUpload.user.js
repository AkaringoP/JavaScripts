// ==UserScript==
// @name         Pixiv Danbooru Search and Upload
// @namespace    https://github.com/AkaringoP
// @version      2.0.7
// @author       AkaringoP
// @description  Show whether pixiv artworks are on Danbooru, on thumbnails and artwork pages, and add a one-click Danbooru upload button. For the mobile and desktop pages (Tampermonkey).
// @license      MIT
// @icon         https://danbooru.donmai.us/favicon.ico
// @downloadURL  https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/PixivSearchAndUpload/PixivSearchAndUpload.user.js
// @updateURL    https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/PixivSearchAndUpload/PixivSearchAndUpload.user.js
// @match        *://www.pixiv.net/*
// @match        *://*.donmai.us/uploads/*
// @connect      danbooru.donmai.us
// @connect      donmai.us
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_openInTab
// @grant        GM_registerMenuCommand
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @noframes
// ==/UserScript==

(function() {
	"use strict";
	var _GM_addStyle = (() => typeof GM_addStyle != "undefined" ? GM_addStyle : void 0)();
	var _GM_getValue = (() => typeof GM_getValue != "undefined" ? GM_getValue : void 0)();
	var _GM_openInTab = (() => typeof GM_openInTab != "undefined" ? GM_openInTab : void 0)();
	var _GM_registerMenuCommand = (() => typeof GM_registerMenuCommand != "undefined" ? GM_registerMenuCommand : void 0)();
	var _GM_setValue = (() => typeof GM_setValue != "undefined" ? GM_setValue : void 0)();
	var _GM_xmlhttpRequest = (() => typeof GM_xmlhttpRequest != "undefined" ? GM_xmlhttpRequest : void 0)();
	var ACCOUNT_MAX_AGE_MS = 6e5;
	var ACCOUNT_PROBLEM_AGE_MS = 3e5;
	function readProfile(result) {
		if (result.kind !== "response" || result.status !== 200) return null;
		let body;
		try {
			body = JSON.parse(result.text);
		} catch {
			return null;
		}
		if (typeof body !== "object" || body === null || !("id" in body)) return null;
		return {
			anonymous: body.id === null,
			safeMode: "enable_safe_mode" in body && body.enable_safe_mode === true
		};
	}
	function readStored(raw) {
		let check;
		try {
			check = JSON.parse(typeof raw === "string" ? raw : "null");
		} catch {
			return null;
		}
		return typeof check === "object" && check !== null && "host" in check && typeof check.host === "string" && "at" in check && typeof check.at === "number" && "anonymous" in check && typeof check.anonymous === "boolean" && "safeMode" in check && typeof check.safeMode === "boolean" ? {
			host: check.host,
			at: check.at,
			anonymous: check.anonymous,
			safeMode: check.safeMode
		} : null;
	}
	function maxAge(troubled) {
		return troubled ? ACCOUNT_PROBLEM_AGE_MS : ACCOUNT_MAX_AGE_MS;
	}
	var AccountCheck = class {
		host;
		store;
		base;
		checkedAt = 0;
		troubled = false;
		running = false;
		constructor(host, store, base) {
			this.host = host;
			this.store = store;
			this.base = base;
		}
		returned() {
			this.adopt();
			if (Date.now() - this.checkedAt > maxAge(this.troubled)) this.check();
		}
		adopt() {
			const stored = readStored(this.store.read());
			if (stored?.host !== this.base) return;
			const troubled = stored.anonymous || stored.safeMode;
			const age = Date.now() - stored.at;
			if (age >= 0 && age <= maxAge(troubled)) {
				this.checkedAt = stored.at;
				this.troubled = troubled;
			}
		}
		async check() {
			if (this.running || !this.host.isVisible() || !this.host.isOnline()) return;
			this.running = true;
			try {
				const account = readProfile(await this.host.fetch(new URL("profile.json", this.base).href));
				if (account === null) return;
				this.checkedAt = Date.now();
				this.troubled = account.anonymous || account.safeMode;
				const stored = {
					host: this.base,
					at: this.checkedAt,
					...account
				};
				this.store.write(JSON.stringify(stored));
				this.host.found(account);
			} finally {
				this.running = false;
			}
		}
	};
	function isMobileBrowser(info) {
		return info.uaDataMobile ?? info.userAgent.includes("Mobi");
	}
	function runsHere(info, desktopPages) {
		return isMobileBrowser(info) || desktopPages;
	}
	function readBrowserInfo(nav) {
		const data = Reflect.get(nav, "userAgentData");
		const mobile = typeof data === "object" && data !== null && "mobile" in data ? data.mobile : void 0;
		return {
			userAgent: nav.userAgent,
			uaDataMobile: typeof mobile === "boolean" ? mobile : void 0
		};
	}
	var CHECKING = {
		verdict: "checking",
		label: "Checking Danbooru…",
		postId: null,
		rechecking: false
	};
	var MAX_LISTED_PAGES = 10;
	var MAX_SEGMENTS = 8;
	var FAILURE_TEXT = {
		network: "Danbooru could not be reached",
		timeout: "Danbooru did not answer in time",
		server: "Danbooru had an error",
		"bad-response": "Danbooru sent an unexpected page",
		blocked: "Danbooru blocked the request; open Danbooru once",
		"rate-limited": "Danbooru asked to slow down",
		client: "Danbooru refused the request",
		"tag-limit": "Danbooru's search-term limit was reached",
		"too-many-posts": "Too many posts to read"
	};
	function dayOf(date) {
		return date.split("/").slice(0, 3).join("-");
	}
	function representative(posts) {
		return posts.find((p) => !p.deleted && !p.banned) ?? posts.find((p) => !p.banned) ?? posts[0];
	}
	function sourceNotes(posts, pageCount) {
		if (posts.length > 0 && posts.every((p) => p.page === null && p.date === null)) return ["no source names a page or version"];
		return pageCount > 1 && posts.some((p) => p.page === null) ? ["some sources name no page"] : [];
	}
	function notes(posts, complete, first = []) {
		const parts = [...first];
		if (posts.length > 0 && posts.every((p) => p.deleted || p.banned)) {
			const deleted = posts.some((p) => p.deleted);
			const banned = posts.some((p) => p.banned);
			if (deleted && banned) parts.push("deleted or banned");
			else parts.push(deleted ? "deleted" : "banned");
		}
		if (!complete) parts.push("more posts than were read");
		return parts.length === 0 ? "" : ` (${parts.join("; ")})`;
	}
	function verdictOf(verdict, label, posts) {
		return {
			verdict,
			label,
			postId: representative(posts)?.id ?? null
		};
	}
	function judgeOlder(older) {
		if (older.some((p) => p.badRevision)) return verdictOf("found", "On Danbooru (the older version, kept: the revision is marked bad)", older);
		const day = older.find((p) => p.date !== null)?.date ?? null;
		return verdictOf("revised", `On Danbooru, but an older version${day === null ? "" : ` (${dayOf(day)})`}`, older);
	}
	function judgePage(page, current, complete) {
		const human = String(page + 1);
		const ofPage = current.filter((p) => p.page === page);
		if (ofPage.length > 0) return verdictOf("found", `Page ${human} is on Danbooru${notes(ofPage, complete)}`, ofPage);
		const unnamed = current.filter((p) => p.page === null);
		if (unnamed.length > 0) return verdictOf("partial", "The work is on Danbooru; its sources name no page", unnamed);
		return {
			verdict: "missing",
			label: `Page ${human} is not on Danbooru (other pages are)`,
			postId: null
		};
	}
	function judgeWork(subject, current, complete) {
		const { pageCount } = subject;
		const note = notes(current, complete, sourceNotes(current, pageCount));
		if (pageCount <= 1) return verdictOf("found", `On Danbooru${note}`, current);
		const pages = new Set(current.flatMap((p) => p.page === null || p.page >= pageCount ? [] : [p.page]));
		const unnamed = current.filter((p) => p.page === null).length;
		if (pages.size === pageCount) return verdictOf("found", `On Danbooru: all ${String(pageCount)} pages${note}`, current);
		const covered = pages.size + unnamed;
		if (covered >= pageCount) return verdictOf("found", `On Danbooru: ${String(covered)} posts for ${String(pageCount)} pages${note}`, current);
		const listed = unnamed === 0 && pageCount <= MAX_LISTED_PAGES ? `: ${[...pages].sort((a, b) => a - b).map((p) => String(p + 1)).join(", ")}` : "";
		return {
			...verdictOf("partial", `${String(covered)} of ${String(pageCount)} pages on Danbooru${listed}${note}`, current),
			pages: {
				posted: covered,
				of: pageCount
			}
		};
	}
	function judge(entry, subject) {
		if (entry === void 0) return CHECKING;
		if (entry.state === "failed") return {
			verdict: "failed",
			label: `Lookup failed: ${FAILURE_TEXT[entry.reason ?? "network"]}`,
			postId: null,
			rechecking: false
		};
		const waiting = entry.state === "pending" || entry.state === "loading";
		const answered = entry.checkedAt > 0 && entry.reason === null;
		if (waiting && !answered) return CHECKING;
		return {
			...answerOf(entry, subject),
			rechecking: waiting
		};
	}
	function answerOf(entry, subject) {
		const { posts } = entry;
		if (posts.length === 0) return {
			verdict: "missing",
			label: "Not on Danbooru",
			postId: null
		};
		const shown = subject.date;
		const isCurrent = (p) => shown === null || p.date === null || p.date === shown;
		const current = posts.filter(isCurrent);
		const older = posts.filter((p) => !isCurrent(p));
		if (subject.page === null) return current.length === 0 ? judgeOlder(older) : judgeWork(subject, current, entry.complete);
		const { page } = subject;
		const currentHere = current.filter((p) => p.page === page || p.page === null);
		const olderHere = older.filter((p) => p.page === page);
		return currentHere.length === 0 && olderHere.length > 0 ? judgeOlder(olderHere) : judgePage(page, current, entry.complete);
	}
	function judgeSegments(entry, subject) {
		const { pageCount } = subject;
		if (pageCount <= 1 || pageCount > MAX_SEGMENTS) return [judge(entry, subject)];
		return Array.from(Array(pageCount).keys(), (page) => judge(entry, {
			...subject,
			page
		}));
	}
	var FETCH_TIMEOUT_MS = 15e3;
	var WATCHDOG_GRACE_MS = 1e3;
	async function gmFetch(xhr, url, timeoutMs = FETCH_TIMEOUT_MS) {
		return new Promise((resolve) => {
			let settled = false;
			let handle;
			const watchdog = setTimeout(() => {
				settle({ kind: "timeout" });
				handle?.abort();
			}, timeoutMs + WATCHDOG_GRACE_MS);
			function settle(result) {
				if (settled) return;
				settled = true;
				clearTimeout(watchdog);
				resolve(result);
			}
			try {
				handle = xhr({
					url,
					method: "GET",
					timeout: timeoutMs,
					onload: (response) => {
						settle({
							kind: "response",
							status: response.status,
							text: response.responseText
						});
					},
					onerror: () => {
						settle({ kind: "network" });
					},
					ontimeout: () => {
						settle({ kind: "timeout" });
					},
					onabort: () => {
						settle({ kind: "network" });
					}
				});
			} catch {
				settle({ kind: "network" });
			}
		});
	}
	var DATED_IMAGE_TYPES = new Set([
		"img-original",
		"img-master",
		"img-zip-ugoira",
		"img-inf",
		"custom-thumb"
	]);
	function isImageHost(host) {
		return host === "i.pximg.net" || host === "i-f.pximg.net" || /^(?:i|img)\d+\.pixiv\.net$/.test(host);
	}
	function isPageHost(host) {
		return /(?:^|\.)(?:pixiv|phixiv)\.net$/.test(host) && !isImageHost(host);
	}
	function parseUrl(address) {
		return URL.canParse(address) ? new URL(address) : null;
	}
	function segmentsOf(url) {
		return url.pathname.split("/").filter((segment) => segment !== "");
	}
	function parseFileName(basename) {
		const name = /^(.*)\./.exec(basename)?.[1];
		if (name === void 0) return null;
		const parts = name.split("_");
		const id = /^(\d+)(?:-[0-9a-f]{32})?$/.exec(parts[0] ?? "")?.[1];
		if (id === void 0) return null;
		const second = parts[1] ?? "";
		const pageText = (/^p(\d+)$/.exec(second) ?? (second === "big" && parts.length === 3 ? /^p(\d+)$/.exec(parts[2] ?? "") : null))?.[1];
		return {
			artworkId: id,
			page: pageText === void 0 ? null : Number(pageText),
			ugoiraName: second.startsWith("ugoira")
		};
	}
	function parsePixivImage(address) {
		const url = parseUrl(address);
		if (url === null || !isImageHost(url.hostname)) return null;
		const segments = segmentsOf(url);
		const count = segments.length;
		const basename = segments[count - 1] ?? "";
		const type = segments[count - 9] ?? "";
		const date = segments.slice(count - 7, count - 1);
		if (DATED_IMAGE_TYPES.has(type) && segments[count - 8] === "img" && date.length === 6 && date.every((part) => /^\d+$/.test(part))) {
			const file = parseFileName(basename);
			if (file === null) return null;
			const ugoira = type === "img-zip-ugoira" || file.ugoiraName || (type === "img-original" || type === "img-master") && file.page === null;
			return {
				artworkId: file.artworkId,
				page: ugoira ? null : file.page,
				date: date.join("/"),
				ugoira
			};
		}
		if (segments[count - 3] === "img") {
			const file = parseFileName(basename);
			return file === null ? null : {
				artworkId: file.artworkId,
				page: file.page,
				date: null,
				ugoira: false
			};
		}
		return null;
	}
	function parseArtworkPage(address) {
		const url = parseUrl(address);
		if (url === null || !isPageHost(url.hostname)) return null;
		const segments = segmentsOf(url);
		const count = segments.length;
		const last = segments[count - 1] ?? "";
		const before = segments[count - 2];
		if (before === "artworks" && /^\d+$/.test(last)) return last;
		if (count === 2 && before === "i" && /^\d+$/.test(last)) return last;
		const illustId = url.searchParams.get("illust_id");
		if (last === "member_illust.php" && illustId !== null && /^\d+$/.test(illustId)) return illustId;
		return null;
	}
	var TRANSIENT = new Set([
		"network",
		"timeout",
		"server",
		"bad-response"
	]);
	function isTransient(reason) {
		return TRANSIENT.has(reason);
	}
	function field(value, name) {
		return Object.prototype.hasOwnProperty.call(value, name) ? Reflect.get(value, name) : void 0;
	}
	function idOf(item) {
		if (typeof item !== "object" || item === null) return null;
		const id = field(item, "id");
		return typeof id === "number" && Number.isInteger(id) ? id : null;
	}
	function readPost(item) {
		const id = idOf(item);
		if (id === null || typeof item !== "object" || item === null) return null;
		const pixivId = field(item, "pixiv_id");
		const source = field(item, "source");
		if (typeof pixivId !== "number" || typeof source !== "string") return null;
		const meta = field(item, "tag_string_meta");
		const rating = field(item, "rating");
		const score = field(item, "score");
		const image = parsePixivImage(source);
		return {
			artworkId: String(pixivId),
			post: {
				id,
				page: image?.page ?? null,
				date: image?.date ?? null,
				ugoira: image?.ugoira ?? false,
				deleted: field(item, "is_deleted") === true,
				banned: field(item, "is_banned") === true,
				badRevision: typeof meta === "string" && meta.split(" ").includes("has_bad_revision"),
				rating: typeof rating === "string" ? rating : null,
				score: typeof score === "number" ? score : null
			}
		};
	}
	function readPage$2(items) {
		const ids = items.map(idOf).filter((id) => id !== null);
		return {
			count: items.length,
			lowestId: ids.length === 0 ? null : Math.min(...ids),
			found: items.map(readPost).filter((post) => post !== null)
		};
	}
	function parseJson(text) {
		try {
			return JSON.parse(text);
		} catch {
			return;
		}
	}
	function classifyResponse(result) {
		if (result.kind === "network" || result.kind === "timeout") return {
			kind: "failure",
			reason: result.kind,
			retryNow: true
		};
		const { status } = result;
		const body = parseJson(result.text);
		if (status === 0) return {
			kind: "failure",
			reason: "network",
			retryNow: true
		};
		if (status >= 200 && status < 300) return Array.isArray(body) ? {
			kind: "posts",
			page: readPage$2(body)
		} : {
			kind: "failure",
			reason: "bad-response",
			retryNow: false
		};
		if (status >= 500) return {
			kind: "failure",
			reason: "server",
			retryNow: true
		};
		if (status === 401 || status === 403) return {
			kind: "failure",
			reason: "blocked",
			retryNow: false
		};
		if (status === 429) return {
			kind: "failure",
			reason: "rate-limited",
			retryNow: false
		};
		if (status >= 400) return {
			kind: "failure",
			reason: (typeof body === "object" && body !== null ? field(body, "error") : void 0) === "PostQuery::TagLimitError" ? "tag-limit" : "client",
			retryNow: false
		};
		return {
			kind: "failure",
			reason: "bad-response",
			retryNow: false
		};
	}
	var LOOKUP_FIELDS = "id,pixiv_id,source,is_deleted,is_banned,tag_string_meta,rating,score";
	var RETRY_DELAY_MS = 1500;
	var PAUSE_MS = 6e4;
	var ERROR_BACKOFF_MS = [
		3e4,
		12e4,
		6e5
	];
	var RESUMABLE = new Set([
		"network",
		"timeout",
		"server",
		"bad-response",
		"blocked",
		"rate-limited"
	]);
	function newEntry() {
		return {
			state: "pending",
			posts: [],
			complete: true,
			checkedAt: 0,
			tries: 0,
			reason: null,
			small: false
		};
	}
	function backoffAfter(tries) {
		return ERROR_BACKOFF_MS[Math.min(Math.max(tries, 1), ERROR_BACKOFF_MS.length) - 1] ?? ERROR_BACKOFF_MS[0];
	}
	function lookupUrl(base, artworkIds, below) {
		const params = new URLSearchParams({
			limit: String(200),
			only: LOOKUP_FIELDS,
			tags: `status:any pixiv:${artworkIds.join(",")}`
		});
		if (below !== null) params.set("page", `b${String(below)}`);
		return `${base}posts.json?${params.toString()}`;
	}
	async function sleep(ms) {
		await new Promise((resolve) => {
			setTimeout(resolve, ms);
		});
	}
	var Lookup = class {
		host;
		base;
		cache = new Map();
		timer = null;
		timerAt = 0;
		running = false;
		pausedUntil = 0;
		failedBatches = 0;
		constructor(host, base) {
			this.host = host;
			this.base = base;
		}
		get(artworkId) {
			return this.cache.get(artworkId);
		}
		want(artworkIds) {
			for (const id of artworkIds) if (!this.cache.has(id)) this.cache.set(id, newEntry());
			this.trim();
			this.schedule();
		}
		forget(artworkId) {
			this.cache.delete(artworkId);
		}
		wake() {
			this.schedule();
		}
		refresh(artworkId) {
			const entry = this.cache.get(artworkId);
			if (entry?.state !== "done" && entry?.state !== "failed" || this.host.distance(artworkId) === null) return false;
			entry.state = "pending";
			this.host.onChange([artworkId]);
			this.schedule();
			return true;
		}
		retry(artworkId) {
			const entry = this.cache.get(artworkId);
			if (entry?.state !== "failed") return;
			this.pausedUntil = 0;
			entry.state = "pending";
			this.host.onChange([artworkId]);
			this.schedule();
		}
		resume() {
			this.pausedUntil = 0;
			this.failedBatches = 0;
			const retried = [];
			for (const [id, entry] of this.cache) if (entry.state === "failed" && entry.reason !== null && RESUMABLE.has(entry.reason)) {
				entry.state = "pending";
				retried.push(id);
			}
			if (retried.length > 0) this.host.onChange(retried);
			this.schedule();
		}
		trim() {
			for (const [id, entry] of this.cache) {
				if (this.cache.size <= 2400) return;
				if (entry.state !== "loading" && this.host.distance(id) === null) this.cache.delete(id);
			}
		}
		maySend(now) {
			return this.host.isVisible() && this.host.isOnline() && now >= this.pausedUntil;
		}
		nextWait(now) {
			if (!this.host.isVisible() || !this.host.isOnline()) return null;
			let soonest = Number.POSITIVE_INFINITY;
			for (const [id, entry] of this.cache) if (entry.state === "pending") {
				if (Number.isFinite(this.host.distance(id))) soonest = 0;
			} else if (entry.state === "failed" && entry.reason !== null && isTransient(entry.reason)) soonest = Math.min(soonest, entry.checkedAt + backoffAfter(entry.tries) - now);
			if (soonest === Number.POSITIVE_INFINITY) return null;
			return Math.max(soonest, this.pausedUntil - now, 0);
		}
		schedule() {
			if (this.running) return;
			const now = Date.now();
			const wait = this.nextWait(now);
			if (wait === null) {
				this.clearTimer();
				return;
			}
			const at = now + Math.max(wait, 250);
			if (this.timer !== null && this.timerAt <= at) return;
			this.clearTimer();
			this.timerAt = at;
			this.timer = setTimeout(() => {
				this.timer = null;
				this.flush();
			}, at - now);
		}
		clearTimer() {
			if (this.timer !== null) {
				clearTimeout(this.timer);
				this.timer = null;
			}
		}
		async flush() {
			this.running = true;
			try {
				while (this.maySend(Date.now())) {
					this.requeueDueFailures(Date.now());
					const batch = this.takeBatch();
					if (batch.length === 0) break;
					await this.runBatch(batch);
				}
			} catch (error) {
				console.error("[PDSU] lookup failed", error);
			} finally {
				this.running = false;
			}
			this.schedule();
		}
		requeueDueFailures(now) {
			for (const [id, entry] of this.cache) {
				if (entry.state !== "failed" || entry.reason === null || !isTransient(entry.reason) || now < entry.checkedAt + backoffAfter(entry.tries)) continue;
				if (this.host.distance(id) === null) this.cache.delete(id);
				else entry.state = "pending";
			}
		}
		takeBatch() {
			const candidates = [];
			let order = 0;
			for (const [id, entry] of this.cache) {
				order += 1;
				if (entry.state !== "pending") continue;
				const distance = this.host.distance(id);
				if (distance === null) this.cache.delete(id);
				else if (Number.isFinite(distance)) candidates.push({
					id,
					distance,
					small: entry.small,
					order
				});
			}
			candidates.sort((a, b) => a.distance === b.distance ? b.order - a.order : a.distance - b.distance);
			const first = candidates[0];
			if (first === void 0) return [];
			const size = first.small ? 10 : 100;
			return candidates.filter((candidate) => candidate.small === first.small).slice(0, size).map((candidate) => candidate.id);
		}
		async ask(url) {
			const first = classifyResponse(await this.host.fetch(url));
			if (first.kind === "posts" || !first.retryNow) return first;
			await sleep(RETRY_DELAY_MS);
			return classifyResponse(await this.host.fetch(url));
		}
		async runBatch(ids) {
			const entries = ids.map((id) => this.cache.get(id));
			for (const entry of entries) if (entry !== void 0) entry.state = "loading";
			this.host.onChange(ids);
			const found = new Map(ids.map((id) => [id, []]));
			let below = null;
			for (let page = 1; page <= 10; page += 1) {
				const outcome = await this.ask(lookupUrl(this.base, ids, below));
				if (outcome.kind === "failure") {
					this.fail(ids, entries, outcome.reason);
					return;
				}
				for (const { artworkId, post } of outcome.page.found) found.get(artworkId)?.push(post);
				if (outcome.page.count < 200 || outcome.page.lowestId === null) {
					this.answer(ids, entries, found, true);
					return;
				}
				below = outcome.page.lowestId;
			}
			this.answerCapped(ids, entries, found);
		}
		forEachEntry(ids, entries, fn) {
			ids.forEach((id, i) => {
				const entry = entries[i];
				if (entry !== void 0) fn(entry, id);
			});
		}
		answer(ids, entries, found, complete) {
			const now = Date.now();
			this.failedBatches = 0;
			this.forEachEntry(ids, entries, (entry, id) => {
				entry.state = "done";
				entry.posts = found.get(id) ?? [];
				entry.complete = complete;
				entry.checkedAt = now;
				entry.tries = 0;
				entry.reason = null;
			});
			this.host.onChange(ids);
		}
		answerCapped(ids, entries, found) {
			const now = Date.now();
			this.failedBatches = 0;
			this.forEachEntry(ids, entries, (entry, id) => {
				const posts = found.get(id) ?? [];
				if (posts.length > 0) Object.assign(entry, {
					state: "done",
					posts,
					complete: false,
					checkedAt: now,
					tries: 0,
					reason: null
				});
				else if (entry.small) Object.assign(entry, {
					state: "failed",
					checkedAt: now,
					tries: entry.tries + 1,
					reason: "too-many-posts"
				});
				else Object.assign(entry, {
					state: "pending",
					small: true
				});
			});
			this.host.onChange(ids);
		}
		fail(ids, entries, reason) {
			const now = Date.now();
			if (reason === "rate-limited") {
				this.forEachEntry(ids, entries, (entry) => {
					entry.state = "pending";
				});
				this.pausedUntil = now + PAUSE_MS;
				this.host.onChange(ids);
				return;
			}
			const failed = new Set(ids);
			const markFailed = (entry) => {
				Object.assign(entry, {
					state: "failed",
					checkedAt: now,
					tries: entry.tries + 1,
					reason
				});
			};
			this.forEachEntry(ids, entries, markFailed);
			if (reason === "blocked") {
				for (const [id, entry] of this.cache) if (entry.state === "pending") {
					markFailed(entry);
					failed.add(id);
				}
				this.pausedUntil = now + PAUSE_MS;
			} else if (isTransient(reason)) {
				this.failedBatches += 1;
				if (this.failedBatches >= 2) {
					this.failedBatches = 0;
					this.pausedUntil = now + PAUSE_MS;
				}
			}
			this.host.onChange([...failed]);
		}
	};
	var managerXhr = (details) => _GM_xmlhttpRequest(details);
	function artworkUrl(artworkId) {
		return `https://www.pixiv.net/artworks/${artworkId}`;
	}
	function uploadUrl(base, artworkId, picture) {
		const url = new URL("uploads/new", base);
		const named = parsePixivImage(picture ?? "");
		if (picture !== null && named?.artworkId === artworkId && named.page !== null && named.date !== null) {
			url.searchParams.set("url", picture);
			url.searchParams.set("ref", artworkUrl(artworkId));
		} else url.searchParams.set("url", artworkUrl(artworkId));
		return url.href;
	}
	function pageOriginal(shown, original) {
		const named = parsePixivImage(original ?? "");
		const own = parsePixivImage(shown);
		return original !== null && named !== null && own !== null && !named.ugoira && named.page !== null && named.artworkId === own.artworkId && named.page === own.page && named.date === own.date && new URL(original).pathname.startsWith("/img-original/") ? original : shown;
	}
	function fixedAction(base, artworkId, entry, judgement, picture, page) {
		switch (judgement.verdict) {
			case "found": {
				const only = entry?.posts.length === 1 ? entry.posts[0]?.id : void 0;
				const one = page === null ? only : judgement.postId ?? void 0;
				if (one !== void 0) return {
					kind: "open",
					url: new URL(`posts/${String(one)}`, base).href
				};
				const url = new URL("posts", base);
				url.searchParams.set("tags", `pixiv:${artworkId} status:any`);
				return {
					kind: "open",
					url: url.href
				};
			}
			case "partial":
			case "revised":
			case "missing": return {
				kind: "upload",
				url: uploadUrl(base, artworkId, picture)
			};
			case "failed": return { kind: "retry" };
			case "checking": return { kind: "wait" };
		}
	}
	function distanceToViewport(box, viewportWidth, viewportHeight) {
		if (box.width === 0 && box.height === 0) return Number.POSITIVE_INFINITY;
		const vertical = Math.max(0, -(box.top + box.height), box.top - viewportHeight);
		const horizontal = Math.max(0, -(box.left + box.width), box.left - viewportWidth);
		return Math.max(vertical, horizontal);
	}
	function sameBox(a, b) {
		return Math.abs(a.left - b.left) <= 1 && Math.abs(a.top - b.top) <= 1 && Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1;
	}
	var OWN_ATTRIBUTE = "data-pdsu-own";
	function textsIn(element) {
		const texts = [];
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
			const text = node.textContent?.trim() ?? "";
			if (text !== "") texts.push(text);
		}
		return texts;
	}
	function isBadge(text) {
		return /^\/?\s*\d+(\s*\/\s*\d+)?$/.test(text);
	}
	function readPageInfo(cell, besides = false) {
		const inside = textsIn(cell);
		const texts = inside.some(isBadge) || !besides ? inside : Array.from(cell.parentElement?.children ?? []).filter((sibling) => sibling !== cell && sibling instanceof HTMLElement && sibling.querySelector("a") === null).flatMap((sibling) => sibling instanceof HTMLElement ? textsIn(sibling) : []);
		for (const [i, text] of texts.entries()) {
			const joined = /^\d+$/.test(text) ? `${text}${texts[i + 1] ?? ""}` : text;
			const counter = /^(\d+)\s*\/\s*(\d+)$/.exec(joined);
			if (counter !== null) return {
				pageCount: Number(counter[2]),
				pageOfWork: Number(counter[1]) - 1
			};
		}
		const count = texts.find((text) => /^\d+$/.test(text));
		return {
			pageCount: count === void 0 ? 1 : Number(count),
			pageOfWork: null
		};
	}
	function tileSignature(link, currentArtworkId) {
		const href = link.getAttribute("href") ?? "";
		const pictures = Array.from(link.querySelectorAll("img, figure"), (picture) => picture.getAttribute("src") ?? "");
		return `${currentArtworkId !== null && href.includes(currentArtworkId) ? currentArtworkId : ""}|${href}|${pictures.join(" ")}`;
	}
	function isPlaceholder(img) {
		const src = img.getAttribute("src") ?? "";
		return src === "" || src.startsWith("data:") || src.startsWith("blob:");
	}
	function isPositioned(element) {
		return getComputedStyle(element).position !== "static";
	}
	function findCell(picture, link) {
		const target = picture.getBoundingClientRect();
		const stop = link.parentElement;
		let cell = null;
		let nearest = null;
		for (let element = picture.parentElement; element !== null; element = element.parentElement) {
			if (isPositioned(element)) {
				nearest ??= element;
				if (sameBox(element.getBoundingClientRect(), target)) cell = element;
			}
			if (element === stop) break;
		}
		return cell ?? nearest ?? link;
	}
	var PAGE_CELL = ".manga-page";
	var MAIN_BOX = ".work-main-image";
	var TAG_HEADER = "[data-ga4-label=\"header\"]";
	function readPage$1(link, artworkId, signature) {
		const found = Array.from(link.querySelectorAll("img")).flatMap((img) => {
			const address = img.getAttribute("src") ?? "";
			const named = parsePixivImage(address);
			return named?.artworkId === artworkId && named.page !== null ? [{
				img,
				address,
				named,
				page: named.page
			}] : [];
		})[0];
		if (found === void 0) return null;
		const { img: picture, address, named, page } = found;
		const cell = link.closest(PAGE_CELL) ?? findCell(picture, link);
		return {
			kind: "page",
			key: link,
			artworkId,
			cell,
			picture: pageOriginal(address, picture.getAttribute("data-big")),
			date: named.date,
			pageCount: cell.parentElement?.querySelectorAll(`:scope > ${PAGE_CELL}`).length ?? 1,
			pageOfWork: page,
			signature
		};
	}
	function readTile(link, currentArtworkId, signature) {
		const artworkId = parseArtworkPage(link.href);
		if (artworkId === null) return null;
		if (link.closest(".work-main-image") !== null || link.closest(TAG_HEADER) !== null) return null;
		if (link.closest(PAGE_CELL) !== null) return artworkId === currentArtworkId ? readPage$1(link, artworkId, signature) : null;
		const images = Array.from(link.querySelectorAll("img"));
		const artworkImages = images.flatMap((img) => {
			const named = parsePixivImage(img.getAttribute("src") ?? "");
			return named === null ? [] : [{
				img,
				named
			}];
		});
		const own = artworkImages.find(({ named }) => named.artworkId === artworkId);
		const picture = own?.img ?? artworkImages[0]?.img ?? images.find(isPlaceholder) ?? link.querySelector("figure");
		if (picture === null) return null;
		const cell = findCell(picture, link);
		return {
			kind: "thumbnail",
			key: link,
			artworkId,
			cell,
			picture: null,
			date: own?.named.date ?? null,
			...readPageInfo(cell, cell === link),
			signature
		};
	}
	var PALETTE = {
		found: "#3dd56d",
		partial: "#3dd56d",
		revised: "#ffb347",
		missing: "#ff0000",
		failed: "#8c9bff",
		checking: "#b3b3b3"
	};
	var BAND_OPACITY = .8;
	var LINE_BAND = "#000000";
	var BAR_CLASS = "pdsu-bar";
	var STRIP_CLASS = "pdsu-strip";
	var LINE_CLASS = "pdsu-line";
	var HOVER_CLASS = "pdsu-hover";
	var HOVER_LINE_CLASS = "pdsu-hover-line";
	var SUMMARY_CLASS = "pdsu-summary";
	var SEGMENT_CLASS = "pdsu-bar-seg";
	var UPLOAD_CLASS = "pdsu-upload";
	var FIXED_CLASS = "pdsu-fixed";
	var TOAST_CLASS = "pdsu-toast";
	var TOAST_CLOSE_CLASS = "pdsu-toast-close";
	var TIP_CLASS = "pdsu-tip";
	var LEGEND_CLASS = "pdsu-legend";
	var SAMPLE_CLASS = "pdsu-sample";
	var BAND = `rgba(0, 0, 0, ${String(BAND_OPACITY)})`;
	var EDGE = "rgba(255, 255, 255, 0.35)";
	var STYLE = `
  .${BAR_CLASS} {
    position: relative;
    display: flex;
    gap: 3px;
    box-sizing: content-box;
    height: 6px;
    margin: 0;
    padding: 3px;
    border-radius: 6px;
    background: ${BAND};
    box-shadow: 0 0 0 1px ${EDGE};
  }
  .${BAR_CLASS}.${STRIP_CLASS} {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 5;
    gap: 2px;
    height: 4px;
    padding: 1px 0;
    border-radius: 0;
    box-shadow: 0 -1px 0 ${EDGE};
    pointer-events: none;
  }
  .${STRIP_CLASS} > .${SEGMENT_CLASS} {
    border-radius: 0;
  }
  .${BAR_CLASS}.${SUMMARY_CLASS} {
    margin: 0 12px 8px;
  }
  .${LINE_CLASS} {
    position: relative;
    z-index: 5;
    display: block;
    box-sizing: border-box;
    height: 16px;
    margin: 0;
    padding: 0 2px;
    overflow: hidden;
    background: ${LINE_BAND};
    font: bold 13px/16px sans-serif;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .${LINE_CLASS}[data-acts] {
    cursor: pointer;
  }
  .${LINE_CLASS}[data-acts]:hover {
    text-decoration: underline;
  }
  @media (hover: hover) and (pointer: fine) {
    .${SUMMARY_CLASS} > .${SEGMENT_CLASS} {
      cursor: pointer;
    }
  }
  .${HOVER_CLASS} {
    position: fixed;
    z-index: 2147483000;
    display: none;
    box-sizing: border-box;
    max-width: 360px;
    padding: 6px 10px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.9);
    box-shadow: 0 0 0 1px ${EDGE};
    color: #fff;
    font: 12px/1.5 sans-serif;
    text-align: left;
  }
  .${HOVER_CLASS}[data-shown] {
    display: block;
  }
  .${HOVER_CLASS} a {
    margin-right: 12px;
    color: #8cc8ff;
    text-decoration: underline;
  }
  .${HOVER_LINE_CLASS} a {
    margin-right: 0;
  }
  .${LINE_CLASS}[data-inside] {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
  }
  .${LINE_CLASS}[data-rechecking] {
    opacity: 0.7;
  }
  .${LINE_CLASS}[data-state="found"],
  .${LINE_CLASS}[data-state="partial"] {
    color: ${PALETTE.found};
  }
  .${LINE_CLASS}[data-state="revised"] {
    color: ${PALETTE.revised};
  }
  .${LINE_CLASS}[data-state="missing"] {
    color: ${PALETTE.missing};
  }
  .${LINE_CLASS}[data-state="failed"] {
    color: ${PALETTE.failed};
  }
  .${LINE_CLASS}[data-state="checking"] {
    color: ${PALETTE.checking};
  }
  .${SUMMARY_CLASS} > .${SEGMENT_CLASS} {
    position: relative;
  }
  .${SUMMARY_CLASS} > .${SEGMENT_CLASS}::after {
    content: "";
    position: absolute;
    inset: -12px 0 -6px;
  }
  .${LINE_CLASS}.${SAMPLE_CLASS} {
    position: static;
    display: inline-block;
    width: 180px;
    margin: 0 12px 0 0;
    vertical-align: middle;
  }
  .${BAR_CLASS}.${SAMPLE_CLASS} {
    flex: none;
    width: 64px;
    margin: 0 12px 0 0;
  }
  .${SEGMENT_CLASS} {
    display: block;
    flex: 1 1 auto;
    box-sizing: border-box;
    height: 100%;
    border-radius: 3px;
  }
  .${SEGMENT_CLASS}[data-state="found"] {
    background: ${PALETTE.found};
  }
  .${SEGMENT_CLASS}[data-state="partial"] {
    background: repeating-linear-gradient(
      135deg, ${PALETTE.partial} 0 3px, transparent 3px 6px);
  }
  .${SEGMENT_CLASS}[data-state="revised"] {
    border-radius: 0;
    background: linear-gradient(${PALETTE.revised} 0 2px, transparent 2px 4px,
      ${PALETTE.revised} 4px);
  }
  .${SEGMENT_CLASS}[data-state="missing"] {
    box-shadow: inset 0 0 0 2px ${PALETTE.missing};
  }
  .${STRIP_CLASS} > .${SEGMENT_CLASS}[data-state="revised"] {
    background: linear-gradient(${PALETTE.revised} 0 1px, transparent 1px 3px,
      ${PALETTE.revised} 3px);
  }
  .${STRIP_CLASS} > .${SEGMENT_CLASS}[data-state="missing"] {
    box-shadow: inset 0 0 0 1px ${PALETTE.missing};
  }
  .${SEGMENT_CLASS}[data-state="failed"] {
    background: repeating-linear-gradient(
      90deg, ${PALETTE.failed} 0 4px, transparent 4px 10px);
  }
  .${SEGMENT_CLASS}[data-state="checking"] {
    background: linear-gradient(${PALETTE.checking}, ${PALETTE.checking})
      center / 100% 2px no-repeat;
  }
  .${SUMMARY_CLASS} > .${SEGMENT_CLASS}[data-state="checking"],
  .${BAR_CLASS}[data-rechecking] > .${SEGMENT_CLASS},
  .${FIXED_CLASS}[data-state="checking"],
  .${FIXED_CLASS}[data-rechecking] {
    animation: pdsu-pulse 0.8s ease-in-out infinite alternate;
  }
  .${UPLOAD_CLASS} {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 6;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 40px;
    height: 40px;
    margin: 0;
    padding: 0;
    -webkit-tap-highlight-color: transparent;
  }
  .${UPLOAD_CLASS} > svg {
    box-sizing: border-box;
    width: 26px;
    height: 26px;
    padding: 4px;
    border-radius: 50%;
    background: ${BAND};
    box-shadow: 0 0 0 1px ${EDGE};
    fill: #fff;
  }
  @media (pointer: fine) {
    .${UPLOAD_CLASS} {
      width: 32px;
      height: 32px;
    }
  }
  @media (hover: hover) {
    .${UPLOAD_CLASS}:hover > svg {
      background: rgba(0, 0, 0, 0.95);
    }
  }
  @media (hover: hover) and (pointer: fine) {
    .${UPLOAD_CLASS} {
      cursor: pointer;
    }
    .${UPLOAD_CLASS} > svg {
      transition: transform 0.12s ease-out;
    }
    .${UPLOAD_CLASS}:hover > svg {
      transform: scale(1.15);
    }
    .${UPLOAD_CLASS}:active > svg {
      transform: scale(0.95);
    }
  }
  .${UPLOAD_CLASS}:focus-visible {
    outline: 2px solid #8cc8ff;
    outline-offset: -2px;
  }
  .${UPLOAD_CLASS}[data-posted] > svg {
    box-shadow: 0 0 0 2px ${PALETTE.found};
  }
  .${UPLOAD_CLASS}[data-state] > svg {
    padding: 2px;
    border: 2px solid ${PALETTE.checking};
    box-shadow: 0 0 0 1px ${EDGE};
  }
  .${UPLOAD_CLASS}[data-state="found"] > svg {
    border-color: ${PALETTE.found};
  }
  .${UPLOAD_CLASS}[data-state="partial"] > svg {
    border-style: dashed;
    border-color: ${PALETTE.partial};
  }
  .${UPLOAD_CLASS}[data-state="revised"] > svg {
    padding: 0;
    border: 4px double ${PALETTE.revised};
  }
  .${UPLOAD_CLASS}[data-state="missing"] > svg {
    border-color: ${PALETTE.missing};
  }
  .${UPLOAD_CLASS}[data-state="failed"] > svg {
    border-style: dotted;
    border-color: ${PALETTE.failed};
  }
  .${UPLOAD_CLASS}[data-state="checking"] > svg {
    padding: 3px;
    border-width: 1px;
  }
  .${FIXED_CLASS} {
    position: fixed;
    left: 12px;
    bottom: calc(12px + env(safe-area-inset-bottom, 0px));
    z-index: 2147483000;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 48px;
    height: 48px;
    margin: 0;
    border: 3px solid ${PALETTE.checking};
    border-radius: 50%;
    background: ${BAND};
    box-shadow: 0 0 0 1px ${EDGE};
    -webkit-tap-highlight-color: transparent;
  }
  .${FIXED_CLASS} > svg {
    width: 22px;
    height: 22px;
    fill: #fff;
  }
  .${FIXED_CLASS}[data-state="found"] {
    border-color: ${PALETTE.found};
  }
  .${FIXED_CLASS}[data-state="partial"] {
    border-style: dashed;
    border-color: ${PALETTE.partial};
  }
  .${FIXED_CLASS}[data-state="revised"] {
    border-style: double;
    border-width: 5px;
    border-color: ${PALETTE.revised};
  }
  .${FIXED_CLASS}[data-state="missing"] {
    border-color: ${PALETTE.missing};
  }
  .${FIXED_CLASS}[data-state="failed"] {
    border-style: dotted;
    border-color: ${PALETTE.failed};
  }
  .${FIXED_CLASS}[data-state="checking"] {
    border-width: 2px;
  }
  .${TOAST_CLASS} {
    position: fixed;
    left: 50%;
    bottom: calc(72px + env(safe-area-inset-bottom, 0px));
    z-index: 2147483000;
    display: none;
    box-sizing: border-box;
    width: max-content;
    max-width: calc(100% - 32px);
    margin: 0;
    padding: 10px 14px;
    border-radius: 8px;
    background: rgba(0, 0, 0, 0.85);
    box-shadow: 0 0 0 1px ${EDGE};
    color: #fff;
    font: 14px/1.4 sans-serif;
    text-decoration: none;
    transform: translateX(-50%);
    -webkit-tap-highlight-color: transparent;
  }
  @media (hover: hover) {
    .${TOAST_CLASS}[href] {
      cursor: pointer;
    }
  }
  .${TOAST_CLASS}[data-shown] {
    display: block;
  }
  .${TOAST_CLASS}[data-sticky] {
    padding-right: 8px;
    box-shadow: 0 0 0 2px ${PALETTE.missing};
  }
  .${TOAST_CLOSE_CLASS} {
    display: inline-block;
    width: 24px;
    height: 24px;
    margin-left: 10px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.2);
    line-height: 24px;
    text-align: center;
  }
  .${TIP_CLASS} {
    position: fixed;
    z-index: 2147483000;
    display: none;
    box-sizing: border-box;
    max-width: calc(100% - 12px);
    padding: 6px 10px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.85);
    box-shadow: 0 0 0 1px ${EDGE};
    color: #fff;
    font: 13px/1.4 sans-serif;
    pointer-events: none;
  }
  .${TIP_CLASS}[data-shown] {
    display: block;
  }
  .${LEGEND_CLASS} {
    position: fixed;
    left: 50%;
    top: 50%;
    z-index: 2147483000;
    box-sizing: border-box;
    width: calc(100% - 32px);
    max-width: 420px;
    max-height: calc(100% - 32px);
    overflow-y: auto;
    padding: 14px 16px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.9);
    box-shadow: 0 0 0 1px ${EDGE};
    color: #fff;
    font: 14px/1.5 sans-serif;
    transform: translate(-50%, -50%);
  }
  .${LEGEND_CLASS} > div {
    display: flex;
    align-items: center;
    margin: 8px 0;
  }
  .${LEGEND_CLASS} > p {
    margin: 8px 0;
  }
  @keyframes pdsu-pulse {
    from { opacity: 1; }
    to { opacity: 0.35; }
  }
  @media (prefers-reduced-motion: reduce) {
    .${SUMMARY_CLASS} > .${SEGMENT_CLASS}[data-state="checking"],
    .${BAR_CLASS}[data-rechecking] > .${SEGMENT_CLASS},
    .${FIXED_CLASS}[data-state="checking"],
    .${FIXED_CLASS}[data-rechecking] {
      animation: none;
    }
    .${BAR_CLASS}[data-rechecking] > .${SEGMENT_CLASS},
    .${FIXED_CLASS}[data-rechecking] {
      opacity: 0.6;
    }
    .${UPLOAD_CLASS} > svg {
      transition: none;
    }
  }
  .ex-utb-upload-button,
  .ex-utb-posted-toast {
    display: none !important;
  }
`;
	function keyOf$1(judgement, segments) {
		return [
			judgement.verdict,
			judgement.label,
			judgement.rechecking,
			...segments.map((segment) => `${segment.verdict}:${segment.label}`)
		].join("|");
	}
	function createBar(tile) {
		const bar = document.createElement("span");
		bar.setAttribute(OWN_ATTRIBUTE, "");
		bar.className = `${BAR_CLASS} ${tile.kind === "summary" ? SUMMARY_CLASS : STRIP_CLASS}`;
		bar.setAttribute("role", "img");
		return bar;
	}
	function createSegment(judgement) {
		const segment = document.createElement("span");
		segment.className = SEGMENT_CLASS;
		segment.dataset["state"] = judgement.verdict;
		segment.dataset["label"] = judgement.label;
		return segment;
	}
	function parentOf(tile) {
		return tile.kind === "summary" ? tile.cell.parentNode : tile.cell;
	}
	var Painter = class {
		prepare;
		bars = new WeakMap();
		constructor(prepare) {
			this.prepare = prepare;
		}
		show(tile, judgement, segments = [judgement]) {
			const key = keyOf$1(judgement, segments);
			const placed = this.intact(tile) ? this.bars.get(tile.cell) : void 0;
			if (placed?.key === key) return;
			this.prepare();
			const bar = placed?.bar ?? createBar(tile);
			bar.dataset["state"] = judgement.verdict;
			bar.toggleAttribute("data-rechecking", judgement.rechecking);
			bar.setAttribute("aria-label", judgement.label);
			if (bar.children.length === segments.length) segments.forEach((segment, i) => {
				const element = bar.children[i];
				if (element instanceof HTMLElement) {
					element.dataset["state"] = segment.verdict;
					element.dataset["label"] = segment.label;
				}
			});
			else bar.replaceChildren(...segments.map(createSegment));
			if (placed === void 0) {
				this.hide(tile);
				if (tile.kind === "summary") tile.cell.before(bar);
				else tile.cell.append(bar);
			}
			this.bars.set(tile.cell, {
				bar,
				key
			});
		}
		intact(tile) {
			const placed = this.bars.get(tile.cell);
			return placed === void 0 || placed.bar.parentNode === parentOf(tile);
		}
		hide(tile) {
			this.bars.get(tile.cell)?.bar.remove();
			this.bars.delete(tile.cell);
		}
	};
	var GAP_PX$1 = 4;
	var SHOW_MS = 500;
	var LEAVE_MS = 250;
	function linkTo(text, url) {
		const link = document.createElement("a");
		link.textContent = text;
		link.href = url;
		link.target = "_blank";
		link.rel = "noopener noreferrer";
		return link;
	}
	function tipLeft(at, tipWidth, screenWidth) {
		const wanted = at.width > tipWidth ? at.left + (at.width - tipWidth) / 2 : at.left;
		return Math.max(GAP_PX$1, Math.min(wanted, screenWidth - tipWidth - GAP_PX$1));
	}
	var HoverTip = class {
		prepare;
		element = null;
		at = null;
		timer = null;
		waiting = null;
		constructor(prepare) {
			this.prepare = prepare;
		}
		show(at, content) {
			this.wait();
			if (this.at === at) {
				this.paint(at, content());
				return;
			}
			this.waiting = setTimeout(() => {
				this.waiting = null;
				if (at.isConnected) this.paint(at, content());
			}, SHOW_MS);
		}
		leave() {
			this.wait();
			this.stay();
			this.timer = setTimeout(() => {
				this.hide();
			}, LEAVE_MS);
		}
		scrolled() {
			this.wait();
			this.hide();
		}
		settle() {
			if (this.at?.isConnected === false) this.hide();
		}
		paint(at, content) {
			this.prepare();
			this.stay();
			this.at = at;
			const element = this.element ?? this.create();
			const lines = content.lines.map(({ post, text }) => {
				const line = document.createElement("div");
				line.className = HOVER_LINE_CLASS;
				if (post === null) line.textContent = text;
				else {
					line.append(linkTo(post.text, post.url));
					if (text !== "") line.append(` · ${text}`);
				}
				return line;
			});
			const links = content.links === null ? [] : [linkTo("IQDB", content.links.iqdb), linkTo("SauceNAO", content.links.saucenao)];
			const searches = document.createElement("div");
			searches.append(...links);
			element.replaceChildren(...lines, ...links.length > 0 ? [searches] : []);
			element.toggleAttribute("data-shown", true);
			const box = at.getBoundingClientRect();
			const tip = element.getBoundingClientRect();
			const below = box.bottom + GAP_PX$1;
			const fits = below + tip.height <= window.innerHeight - GAP_PX$1;
			element.style.left = `${String(tipLeft(box, tip.width, document.documentElement.clientWidth))}px`;
			element.style.top = `${String(fits ? below : Math.max(GAP_PX$1, box.top - tip.height - GAP_PX$1))}px`;
		}
		hide() {
			this.stay();
			this.at = null;
			this.element?.toggleAttribute("data-shown", false);
		}
		stay() {
			if (this.timer !== null) {
				clearTimeout(this.timer);
				this.timer = null;
			}
		}
		wait() {
			if (this.waiting !== null) {
				clearTimeout(this.waiting);
				this.waiting = null;
			}
		}
		create() {
			const element = document.createElement("div");
			element.setAttribute(OWN_ATTRIBUTE, "");
			element.className = HOVER_CLASS;
			element.setAttribute("role", "tooltip");
			element.addEventListener("pointerenter", () => {
				this.stay();
			});
			element.addEventListener("pointerleave", () => {
				this.leave();
			});
			document.body.append(element);
			this.element = element;
			return element;
		}
	};
	var PictureWatch = class {
		fit;
		pictures = new Map();
		watched = new Map();
		resized = null;
		constructor(fit) {
			this.fit = fit;
		}
		keep(tile) {
			if (tile.kind !== "main" && tile.kind !== "page") return;
			const picture = Array.from(tile.cell.querySelectorAll("img")).find((img) => parsePixivImage(img.getAttribute("src") ?? "")?.artworkId === tile.artworkId);
			if (picture === this.pictures.get(tile.cell)) return;
			this.letGo(tile.cell);
			if (picture === void 0) return;
			this.pictures.set(tile.cell, picture);
			this.watched.set(tile.cell, tile.cell);
			this.watched.set(picture, tile.cell);
			this.resized ??= new ResizeObserver((entries) => {
				for (const { target } of entries) {
					const cell = this.watched.get(target);
					const kept = cell === void 0 ? void 0 : this.pictures.get(cell);
					if (cell !== void 0 && kept !== void 0) this.fit(cell, kept);
				}
			});
			this.resized.observe(tile.cell);
			this.resized.observe(picture);
			this.fit(tile.cell, picture);
		}
		letGo(cell) {
			const picture = this.pictures.get(cell);
			if (picture !== void 0) {
				this.resized?.unobserve(cell);
				this.resized?.unobserve(picture);
				this.watched.delete(cell);
				this.watched.delete(picture);
				this.pictures.delete(cell);
			}
		}
	};
	var QUALIFIER = {
		partial: "some pages",
		revised: "older"
	};
	function lineOf(judgement, postCount) {
		switch (judgement.verdict) {
			case "checking": return "Searching...";
			case "missing": return "(no sources)";
			case "failed": return "(error)";
			case "found":
			case "partial":
			case "revised": {
				const posts = postCount === 1 && judgement.postId !== null ? `post #${String(judgement.postId)}` : `(${String(postCount)} source${postCount === 1 ? "" : "s"})`;
				const { pages } = judgement;
				const qualifier = judgement.verdict === "partial" && pages !== void 0 ? `${String(pages.posted)}/${String(pages.of)}` : QUALIFIER[judgement.verdict];
				return qualifier === void 0 ? posts : `${posts} · ${qualifier}`;
			}
		}
	}
	function postsCounted(posts, pageOfWork) {
		if (pageOfWork === null) return [...posts];
		const ofPage = posts.filter((post) => post.page === pageOfWork);
		return ofPage.length > 0 ? ofPage : posts.filter((post) => post.page === null);
	}
	function lineAction(base, artworkId, judgement, posts) {
		switch (judgement.verdict) {
			case "failed": return { kind: "retry" };
			case "missing":
			case "checking": return { kind: "none" };
			case "found":
			case "partial":
			case "revised": {
				const one = posts.length === 1 ? judgement.postId ?? posts[0]?.id : void 0;
				if (one !== void 0) return {
					kind: "open",
					url: new URL(`posts/${String(one)}`, base).href
				};
				const url = new URL("posts", base);
				url.searchParams.set("tags", `pixiv:${artworkId} status:any`);
				return {
					kind: "open",
					url: url.href
				};
			}
		}
	}
	function searchLinks(base, picture) {
		if (picture === null || parsePixivImage(picture) === null) return null;
		const searched = picture.replace(/\/c\/[^/]+\/(?:custom-thumb|img-master)\//, "/img-master/").replace(/_(?:square|custom)1200\./, "_master1200.");
		return {
			iqdb: `${new URL("iqdb_queries", base).href}?url=${encodeURIComponent(searched)}`,
			saucenao: `https://saucenao.com/search.php?db=999&url=${encodeURIComponent(searched)}`
		};
	}
	var RATINGS = {
		g: "General",
		s: "Sensitive",
		q: "Questionable",
		e: "Explicit"
	};
	var TIP_POSTS = 5;
	function tipLines(base, judgement, posts) {
		const listed = posts.slice(0, TIP_POSTS).map((post) => ({
			post: {
				text: `post #${String(post.id)}`,
				url: new URL(`posts/${String(post.id)}`, base).href
			},
			text: [
				post.page === null ? null : `page ${String(post.page + 1)}`,
				post.rating === null ? null : RATINGS[post.rating] ?? post.rating,
				post.score === null ? null : `score ${String(post.score)}`,
				post.deleted ? "deleted" : null,
				post.banned ? "banned" : null
			].filter((part) => part !== null).join(" · ")
		}));
		const more = posts.length - listed.length;
		return [
			{
				post: null,
				text: judgement.label
			},
			...listed,
			...more > 0 ? [{
				post: null,
				text: `and ${String(more)} more`
			}] : []
		];
	}
	function keyOf(judgement, text) {
		return [
			judgement.verdict,
			judgement.label,
			judgement.rechecking,
			text
		].join("|");
	}
	function clips(element) {
		const { overflowX, overflowY } = getComputedStyle(element);
		return overflowX !== "visible" || overflowY !== "visible";
	}
	function stacks(element) {
		const { display } = getComputedStyle(element);
		return display === "block" || display === "list-item" || display === "flow-root";
	}
	function hasOthers(element, child) {
		return [...element.children].some((other) => other !== child && !other.hasAttribute("data-pdsu-own"));
	}
	function hasLinkBeside(element, child) {
		return [...element.children].some((other) => other !== child && !other.hasAttribute("data-pdsu-own") && (other.matches("a") || other.querySelector("a") !== null));
	}
	function placeOf(tile, after) {
		if (after || clips(tile.cell)) return {
			kind: "after",
			anchor: tile.cell
		};
		for (let outer = tile.cell.parentElement; outer !== null && tile.key.contains(outer); outer = outer.parentElement) if (clips(outer)) return { kind: "inside" };
		let anchor = tile.cell;
		for (let parent = anchor.parentElement; parent === null || !stacks(parent); parent = anchor.parentElement) {
			if (parent === null || hasLinkBeside(parent, anchor)) return { kind: "inside" };
			anchor = parent;
		}
		const box = anchor.parentElement;
		const around = box?.parentElement ?? null;
		if (box !== null && around !== null && clips(box) && !hasOthers(box, anchor) && stacks(around)) anchor = box;
		return {
			kind: "after",
			anchor
		};
	}
	function fitLine(line, picture) {
		const at = picture.getBoundingClientRect();
		if (at.width === 0) {
			line.style.removeProperty("margin-left");
			line.style.removeProperty("width");
			return;
		}
		const left = line.getBoundingClientRect().left - parseFloat(getComputedStyle(line).marginLeft);
		line.style.marginLeft = `${String(at.left - left)}px`;
		line.style.width = `${String(at.width)}px`;
	}
	function inFront(event) {
		return event.button === 0 && !event.ctrlKey && !event.metaKey;
	}
	var Lines = class {
		host;
		tiles = new WeakMap();
		lines = new WeakMap();
		pictures = new PictureWatch((cell, picture) => {
			const placed = this.lines.get(cell);
			if (placed?.place.kind === "after") fitLine(placed.line, picture);
		});
		constructor(host) {
			this.host = host;
		}
		show(tile, judgement, postCount, after = false) {
			const text = lineOf(judgement, postCount);
			const key = keyOf(judgement, text);
			const placed = this.intact(tile) ? this.lines.get(tile.cell) : void 0;
			if (placed?.key === key) {
				this.tiles.set(placed.line, tile);
				return;
			}
			this.host.prepare();
			const place = placed?.place ?? placeOf(tile, after);
			const line = placed?.line ?? this.create();
			if (placed === void 0) {
				line.toggleAttribute("data-after", place.kind === "after");
				line.toggleAttribute("data-inside", place.kind === "inside");
			}
			this.tiles.set(line, tile);
			line.toggleAttribute("data-acts", this.host.act(tile).kind !== "none");
			line.dataset["state"] = judgement.verdict;
			line.toggleAttribute("data-rechecking", judgement.rechecking);
			line.textContent = text;
			line.setAttribute("aria-label", judgement.label);
			if (placed === void 0) {
				this.hide(tile);
				if (place.kind === "after") place.anchor.after(line);
				else tile.cell.append(line);
			}
			this.lines.set(tile.cell, {
				line,
				place,
				key
			});
			this.pictures.keep(tile);
		}
		intact(tile) {
			const placed = this.lines.get(tile.cell);
			if (placed === void 0) return true;
			return placed.place.kind === "after" ? placed.line.isConnected && placed.place.anchor.nextElementSibling === placed.line && placed.place.anchor.contains(tile.cell) : placed.line.parentNode === tile.cell;
		}
		hide(tile) {
			this.lines.get(tile.cell)?.line.remove();
			this.lines.delete(tile.cell);
			this.pictures.letGo(tile.cell);
		}
		create() {
			const line = document.createElement("span");
			line.setAttribute(OWN_ATTRIBUTE, "");
			line.className = LINE_CLASS;
			const onClick = (event) => {
				if (event.button > 1) return;
				event.preventDefault();
				event.stopPropagation();
				const tile = this.tiles.get(line);
				if (!event.isTrusted || tile === void 0) return;
				const action = this.host.act(tile);
				if (action.kind === "open") this.host.open(action.url, inFront(event));
				else if (action.kind === "retry") this.host.retry(tile);
			};
			line.addEventListener("click", onClick);
			line.addEventListener("auxclick", onClick);
			line.addEventListener("mousedown", (event) => {
				if (event.button === 1) event.preventDefault();
			});
			line.addEventListener("pointerenter", () => {
				const tile = this.tiles.get(line);
				if (tile !== void 0) this.host.hover(tile, line);
			});
			line.addEventListener("pointerleave", () => {
				this.host.leave();
			});
			return line;
		}
	};
	var SVG_NS = "http://www.w3.org/2000/svg";
	var ICONS = {
		upload: "M12 4l-6 6h4v6h4v-6h4zM5 18h14v2H5z",
		open: "M13 4h7v7h-2V7.4l-7.3 7.3-1.4-1.4L16.6 6H13zM4 6h7v2H6v10h10v-5h2v7H4z",
		retry: "M12 5V2L7 6.5 12 11V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z",
		wait: "M5 10.5h3v3H5zm5.5 0h3v3h-3zm5.5 0h3v3h-3z"
	};
	var ACTION_WORDS = {
		open: "Open on Danbooru",
		upload: "Upload to Danbooru",
		retry: "Look up again",
		wait: "Checking Danbooru"
	};
	function iconOf(path) {
		const svg = document.createElementNS(SVG_NS, "svg");
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("aria-hidden", "true");
		const shape = document.createElementNS(SVG_NS, "path");
		shape.setAttribute("d", path);
		svg.append(shape);
		return svg;
	}
	function createLink(className) {
		const link = document.createElement("a");
		link.setAttribute(OWN_ATTRIBUTE, "");
		link.className = className;
		link.target = "_blank";
		link.rel = "noopener";
		return link;
	}
	function onTap(element, act, withKeys = false) {
		let lastAt = -1e400;
		const actOnce = (inFront) => {
			const now = Date.now();
			if (now - lastAt < 1500) return;
			lastAt = now;
			act(inFront);
		};
		const onClick = (event) => {
			if (event.button > 1) return;
			event.preventDefault();
			event.stopPropagation();
			if (event.isTrusted) actOnce(event.button === 0 && !event.ctrlKey && !event.metaKey);
		};
		element.addEventListener("click", onClick);
		element.addEventListener("auxclick", onClick);
		element.addEventListener("mousedown", (event) => {
			if (event.button === 1) event.preventDefault();
		});
		if (withKeys) element.addEventListener("keydown", (event) => {
			if (event.key !== "Enter") return;
			event.preventDefault();
			event.stopPropagation();
			if (event.isTrusted && !event.repeat) actOnce(true);
		});
	}
	function fit(button, picture, cell) {
		const at = picture.getBoundingClientRect();
		const box = cell.getBoundingClientRect();
		button.style.left = `${String(at.left - box.left - cell.clientLeft)}px`;
		button.style.top = `${String(at.top - box.top - cell.clientTop)}px`;
	}
	var Buttons = class {
		prepare;
		upload;
		desktop;
		buttons = new WeakMap();
		targets = new WeakMap();
		pictures;
		constructor(prepare, upload, desktop = null) {
			this.prepare = prepare;
			this.upload = upload;
			this.desktop = desktop;
			this.pictures = desktop === null ? null : new PictureWatch((cell, picture) => {
				const placed = this.buttons.get(cell);
				if (placed !== void 0) fit(placed.button, picture, cell);
			});
		}
		show(tile, url, posted, state = null) {
			const label = state === null ? posted ? "Upload to Danbooru (it is there)" : "Upload to Danbooru" : `Upload to Danbooru: ${state.label}`;
			const key = [
				tile.artworkId,
				url,
				posted,
				state?.verdict,
				label
			].join("|");
			const placed = this.intact(tile) ? this.buttons.get(tile.cell) : void 0;
			if (placed?.key === key) return;
			this.prepare();
			const button = placed?.button ?? this.create();
			this.targets.set(button, {
				url,
				artworkId: tile.artworkId
			});
			button.dataset["artwork"] = tile.artworkId;
			if (button.hasAttribute("href")) button.href = url;
			button.toggleAttribute("data-posted", posted);
			if (state === null) delete button.dataset["state"];
			else button.dataset["state"] = state.verdict;
			button.setAttribute("aria-label", label);
			if (placed === void 0) {
				this.hide(tile);
				if (tile.kind === "viewed" && getComputedStyle(tile.cell).position === "static") tile.cell.style.position = "relative";
				tile.cell.append(button);
			}
			this.buttons.set(tile.cell, {
				button,
				key
			});
			this.pictures?.keep(tile);
		}
		intact(tile) {
			const placed = this.buttons.get(tile.cell);
			return placed === void 0 || placed.button.parentNode === tile.cell;
		}
		hide(tile) {
			this.buttons.get(tile.cell)?.button.remove();
			this.buttons.delete(tile.cell);
			this.pictures?.letGo(tile.cell);
		}
		create() {
			const button = createLink(UPLOAD_CLASS);
			button.setAttribute("role", "link");
			button.append(iconOf(ICONS.upload));
			button.addEventListener("pointerdown", () => {
				const target = this.targets.get(button);
				if (target !== void 0) button.href = target.url;
			});
			const { desktop } = this;
			onTap(button, (inFront) => {
				const target = this.targets.get(button);
				if (target !== void 0) this.upload(target.url, target.artworkId, inFront);
			}, desktop !== null);
			if (desktop !== null) {
				button.tabIndex = 0;
				button.addEventListener("contextmenu", () => {
					const target = this.targets.get(button);
					if (target !== void 0) {
						button.href = target.url;
						desktop.watch(target.artworkId);
					}
				});
			}
			return button;
		}
	};
	var FIXED_GAP_PX = 12;
	var FixedButton = class {
		prepare;
		open;
		upload;
		retry;
		button = null;
		shown = null;
		constructor(prepare, open, upload, retry) {
			this.prepare = prepare;
			this.open = open;
			this.upload = upload;
			this.retry = retry;
		}
		show(artworkId, action, judgement, controls) {
			const url = "url" in action ? action.url : null;
			const lift = controls === null ? null : Math.max(0, Math.round(window.innerHeight - controls.getBoundingClientRect().top));
			const key = [
				artworkId,
				action.kind,
				url,
				judgement.label,
				judgement.rechecking,
				lift
			].join("|");
			const current = this.button?.isConnected === true ? this.button : null;
			if (current?.dataset["key"] === key) return;
			this.prepare();
			const button = current ?? this.create();
			this.shown = {
				artworkId,
				action
			};
			button.dataset["key"] = key;
			button.dataset["artwork"] = artworkId;
			button.dataset["action"] = action.kind;
			button.dataset["state"] = judgement.verdict;
			button.toggleAttribute("data-rechecking", judgement.rechecking);
			if (url === null) button.removeAttribute("href");
			else button.href = url;
			button.setAttribute("aria-label", `${ACTION_WORDS[action.kind]}: ${judgement.label}`);
			button.replaceChildren(iconOf(ICONS[action.kind]));
			button.style.bottom = lift === null ? "" : `${String(lift + FIXED_GAP_PX)}px`;
			if (current === null) document.body.append(button);
			this.button = button;
		}
		intact() {
			return this.button === null || this.button.isConnected;
		}
		hide() {
			this.button?.remove();
			this.button = null;
			this.shown = null;
		}
		create() {
			const button = createLink(FIXED_CLASS);
			onTap(button, (inFront) => {
				if (this.shown === null) return;
				const { artworkId, action } = this.shown;
				if (action.kind === "retry") this.retry(artworkId);
				else if (action.kind === "upload") this.upload(action.url, artworkId, inFront);
				else if (action.kind === "open") this.open(action.url);
			});
			return button;
		}
	};
	var TOAST_MS = 8e3;
	var TOASTS = {
		anonymous: {
			text: "Not logged in to Danbooru: uploads need an account.",
			then: "to log in.",
			path: "login"
		},
		"safe-mode": {
			text: "Danbooru's safe mode is on: works not rated General show as missing.",
			then: "for the settings.",
			path: "settings"
		},
		blocked: {
			text: "Danbooru blocked the lookups.",
			then: "to open Danbooru once, then come back.",
			path: ""
		}
	};
	var Toaster = class {
		prepare;
		open;
		base;
		isVisible;
		told = new Set();
		queue = [];
		element = null;
		showing = false;
		timer = null;
		clicked = false;
		constructor(prepare, open, base, isVisible) {
			this.prepare = prepare;
			this.open = open;
			this.base = base;
			this.isVisible = isVisible;
		}
		forMouse() {
			this.clicked = true;
		}
		show(kind) {
			if (this.told.has(kind)) return;
			this.told.add(kind);
			const { text, then } = TOASTS[kind];
			this.queue.push({
				text: `${text} ${this.clicked ? "Click" : "Tap"} ${then}`,
				url: new URL(TOASTS[kind].path, this.base).href,
				sticky: false
			});
			this.next();
		}
		say(text) {
			this.queue.push({
				text,
				url: null,
				sticky: false
			});
			this.next();
		}
		alert(text, url) {
			this.queue.push({
				text,
				url,
				sticky: true
			});
			this.next();
		}
		returned() {
			this.next();
		}
		next() {
			const message = this.queue[0];
			if (message === void 0 || this.showing || !this.isVisible()) return;
			this.prepare();
			const element = this.element ?? this.create();
			element.textContent = message.text;
			if (message.url === null) element.removeAttribute("href");
			else element.href = message.url;
			element.toggleAttribute("data-sticky", message.sticky);
			element.toggleAttribute("data-shown", true);
			this.showing = true;
			if (message.sticky) {
				const cross = document.createElement("span");
				cross.className = TOAST_CLOSE_CLASS;
				cross.setAttribute("role", "button");
				cross.setAttribute("aria-label", "Close");
				cross.textContent = "×";
				element.append(cross);
				return;
			}
			this.timer = setTimeout(() => {
				this.done();
			}, TOAST_MS);
		}
		done() {
			if (this.timer !== null) clearTimeout(this.timer);
			this.timer = null;
			this.showing = false;
			this.element?.toggleAttribute("data-shown", false);
			this.queue.shift();
			this.next();
		}
		create() {
			const element = document.createElement("a");
			element.setAttribute(OWN_ATTRIBUTE, "");
			element.className = TOAST_CLASS;
			element.target = "_blank";
			element.rel = "noopener";
			element.setAttribute("role", "status");
			element.addEventListener("click", (event) => {
				event.preventDefault();
				event.stopPropagation();
				const message = this.showing ? this.queue[0] : void 0;
				if (!event.isTrusted || message === void 0) return;
				if (!(event.target instanceof Element && event.target.closest(`.pdsu-toast-close`) !== null) && message.url !== null) this.open(message.url);
				this.done();
			});
			document.body.append(element);
			this.element = element;
			return element;
		}
	};
	var SETTING_KEYS = {
		danbooruUrl: "danbooru",
		listButtons: "listButtons",
		likeRechecks: "likeRechecks",
		desktopPages: "desktopPages"
	};
	function normalizeDanbooruUrl(value) {
		if (typeof value !== "string") return null;
		const typed = value.trim();
		let url;
		try {
			url = new URL(/^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`);
		} catch {
			return null;
		}
		const local = url.hostname === "localhost";
		const named = local || /^[a-z\d-]+(\.[a-z\d-]+)+$/i.test(url.hostname);
		if (!(url.protocol === "https:" || local && url.protocol === "http:") || !named) return null;
		return `${url.origin}${url.pathname.replace(/\/+$/, "")}/`;
	}
	function readSettings(read) {
		const flag = (key) => read(key) !== false;
		return {
			danbooruUrl: normalizeDanbooruUrl(read(SETTING_KEYS.danbooruUrl)) ?? "https://danbooru.donmai.us/",
			listButtons: flag(SETTING_KEYS.listButtons),
			likeRechecks: flag(SETTING_KEYS.likeRechecks),
			desktopPages: flag(SETTING_KEYS.desktopPages)
		};
	}
	function desktopLabel(on) {
		return `PC pages: ${on ? "on" : "off"}`;
	}
	function registerDesktopSwitch(on, host) {
		host.register(desktopLabel(on), () => {
			host.write(SETTING_KEYS.desktopPages, !on);
			host.reload();
		}, "pdsu-desktop");
	}
	var SWITCHES = [{
		key: "listButtons",
		label: "Upload buttons on lists",
		id: "pdsu-lists"
	}, {
		key: "likeRechecks",
		label: "Like looks the work up again",
		id: "pdsu-like"
	}];
	function registerMenu(initial, host, desktop = false) {
		let settings = initial;
		host.register(`Danbooru: ${new URL(settings.danbooruUrl).host}`, () => {
			const typed = host.prompt("Danbooru address", settings.danbooruUrl);
			if (typed === null) return;
			const url = normalizeDanbooruUrl(typed);
			if (url === null) {
				host.say("Not changed: enter an address such as https://danbooru.donmai.us");
				return;
			}
			host.write(SETTING_KEYS.danbooruUrl, url);
			host.reload();
		}, "pdsu-danbooru");
		host.register("Legend", host.legend, "pdsu-legend");
		SWITCHES.filter(({ key }) => !desktop || key !== "likeRechecks").forEach(({ key, label, id }) => {
			const labelled = () => `${label}: ${settings[key] ? "on" : "off"}`;
			const flip = () => {
				settings = {
					...settings,
					[key]: !settings[key]
				};
				host.write(SETTING_KEYS[key], settings[key]);
				host.register(labelled(), flip, id);
				host.say(labelled());
				host.changed(settings);
			};
			host.register(labelled(), flip, id);
		});
	}
	var ROWS = [
		["found", "On Danbooru"],
		["partial", "Some pages on Danbooru"],
		["revised", "Only an older version on Danbooru"],
		["missing", "Not on Danbooru"],
		["failed", "The lookup failed; it is tried again by itself"],
		["checking", "Checking; an answer pulses while it is looked up again"]
	];
	function line(tag, text) {
		const element = document.createElement(tag);
		element.textContent = text;
		return element;
	}
	function row([verdict, words]) {
		const sample = document.createElement("span");
		sample.className = `${BAR_CLASS} ${SAMPLE_CLASS}`;
		sample.setAttribute("aria-hidden", "true");
		const segment = document.createElement("span");
		segment.className = SEGMENT_CLASS;
		segment.dataset["state"] = verdict;
		sample.append(segment);
		const element = line("div", "");
		element.append(sample, words);
		return element;
	}
	function lineRow([verdict, words]) {
		const judgement = {
			verdict,
			label: words,
			postId: 123,
			rechecking: false,
			...verdict === "partial" ? { pages: {
				posted: 1,
				of: 3
			} } : {}
		};
		const sample = document.createElement("span");
		sample.className = `${LINE_CLASS} ${SAMPLE_CLASS}`;
		sample.dataset["state"] = verdict;
		sample.setAttribute("aria-hidden", "true");
		sample.textContent = lineOf(judgement, 1);
		const element = line("div", "");
		element.append(sample, words);
		return element;
	}
	var DESKTOP_WORDS = ["Click a line to open its post, or a search of the work's posts when there are several; a failed lookup is tried again. A middle click, or one with Ctrl, opens it behind. Hover over a line for its posts, their rating and score, and links to IQDB and SauceNAO.", "The button in the top-left corner uploads the picture, or on a list and on a work of several pages before its pages are shown the whole work; a green ring: it is on Danbooru. In the viewer (click a picture) the ring shows the state of each page. On an artwork page, the bar between the picture and the likes shows each page; click a part of it to read it."];
	function showLegend(prepare, desktop = false) {
		if (document.querySelector(`.pdsu-legend`) !== null) return;
		prepare();
		const panel = document.createElement("div");
		panel.setAttribute(OWN_ATTRIBUTE, "");
		panel.className = LEGEND_CLASS;
		panel.setAttribute("role", "dialog");
		panel.setAttribute("aria-label", "Legend");
		if (desktop) panel.append(line("p", "The line under each picture:"), ...ROWS.map(lineRow), ...DESKTOP_WORDS.map((words) => line("p", words)), line("p", "Click to close."));
		else panel.append(line("p", "The bar on each picture:"), ...ROWS.map(row), line("p", "The button in the top-left corner uploads the picture, or on a list and on a work of several pages before \"See all\" the whole work; a green ring: it is on Danbooru. Where a picture has no bar, the ring shows its state. On an artwork page, a tap on the bar above the likes reads it out. With a picture zoomed (tap it), the round button in the corner of the screen opens its post, uploads it or tries again."), line("p", "Tap to close."));
		const listening = new AbortController();
		const close = () => {
			panel.remove();
			listening.abort();
		};
		document.addEventListener("keydown", (event) => {
			if (event.key === "Escape") close();
		}, {
			capture: true,
			signal: listening.signal
		});
		window.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopPropagation();
			close();
		}, {
			capture: true,
			signal: listening.signal
		});
		document.body.append(panel);
	}
	function showTimings(prepare, lines) {
		if (document.querySelector(`.pdsu-legend`) !== null) return;
		prepare();
		const panel = document.createElement("div");
		panel.setAttribute(OWN_ATTRIBUTE, "");
		panel.className = LEGEND_CLASS;
		panel.setAttribute("role", "dialog");
		panel.setAttribute("aria-label", "Upload timings");
		panel.style.maxHeight = "calc(100% - 32px)";
		panel.style.overflowY = "auto";
		panel.style.fontSize = "12px";
		panel.append(...[...lines, "Click to close."].map((text) => {
			const line = document.createElement("p");
			line.textContent = text;
			return line;
		}));
		const listening = new AbortController();
		const close = () => {
			panel.remove();
			listening.abort();
		};
		document.addEventListener("keydown", (event) => {
			if (event.key === "Escape") close();
		}, {
			capture: true,
			signal: listening.signal
		});
		panel.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopPropagation();
			close();
		});
		document.body.append(panel);
	}
	var TIP_MS = 2500;
	var REST_MS = 500;
	var GAP_PX = 6;
	var Tips = class {
		prepare;
		element = null;
		timer = null;
		hovered = null;
		resting = null;
		constructor(prepare) {
			this.prepare = prepare;
		}
		show(segment) {
			this.prepare();
			const element = this.element ?? this.create();
			element.textContent = segment.getAttribute("data-label");
			element.toggleAttribute("data-shown", true);
			const at = segment.getBoundingClientRect();
			const box = element.getBoundingClientRect();
			const centred = at.left + at.width / 2 - box.width / 2;
			const room = document.documentElement.clientWidth - box.width - GAP_PX;
			const above = at.top - box.height - GAP_PX;
			element.style.left = `${String(Math.max(GAP_PX, Math.min(centred, room)))}px`;
			element.style.top = `${String(above >= GAP_PX ? above : at.bottom + GAP_PX)}px`;
			if (this.timer !== null) clearTimeout(this.timer);
			this.timer = segment === this.hovered ? null : setTimeout(() => {
				this.hide();
			}, TIP_MS);
		}
		enter(segment) {
			this.leave();
			this.hovered = segment;
			this.resting = setTimeout(() => {
				this.resting = null;
				if (segment.isConnected) this.show(segment);
			}, REST_MS);
		}
		leave() {
			if (this.resting !== null) {
				clearTimeout(this.resting);
				this.resting = null;
			}
			if (this.hovered !== null) {
				this.hovered = null;
				this.hide();
			}
		}
		hide() {
			if (this.timer !== null) clearTimeout(this.timer);
			this.timer = null;
			this.element?.toggleAttribute("data-shown", false);
		}
		create() {
			const element = document.createElement("div");
			element.setAttribute(OWN_ATTRIBUTE, "");
			element.className = TIP_CLASS;
			element.setAttribute("aria-hidden", "true");
			document.body.append(element);
			this.element = element;
			return element;
		}
	};
	var RECHECK_DELAYS_MS = [
		5e3,
		15e3,
		4e4
	];
	var SAME_RETURN_MS = 500;
	function isWatched(value) {
		return typeof value === "object" && value !== null && "t0" in value && "n0" in value && Number.isFinite(value.t0) && Number.isFinite(value.n0);
	}
	function readWatched(raw, now) {
		let parsed;
		try {
			parsed = JSON.parse(typeof raw === "string" ? raw : "[]");
		} catch {
			return new Map();
		}
		return new Map((Array.isArray(parsed) ? parsed : []).flatMap((item) => {
			if (!Array.isArray(item)) return [];
			const [id, watched] = item;
			return typeof id === "string" && isWatched(watched) && now - watched.t0 <= 18e5 ? [[id, watched]] : [];
		}));
	}
	var Rechecker = class {
		host;
		store;
		checks = new Map();
		glances = new Map();
		timer = null;
		lastReturnAt = Number.NEGATIVE_INFINITY;
		lastPassAt = Number.NEGATIVE_INFINITY;
		constructor(host, store) {
			this.host = host;
			this.store = store;
		}
		watch(artworkId) {
			const now = Date.now();
			const watched = readWatched(this.store.read(), now);
			watched.set(artworkId, {
				t0: now,
				n0: this.host.postCount(artworkId)
			});
			this.store.write(JSON.stringify([...watched]));
			this.checks.set(artworkId, 0);
			this.glances.set(artworkId, 0);
		}
		returned() {
			const now = Date.now();
			if (now - this.lastReturnAt < SAME_RETURN_MS) return;
			this.lastReturnAt = now;
			if (readWatched(this.store.read(), now).size > 0) this.lastPassAt = now;
			if (this.timer !== null) clearTimeout(this.timer);
			this.step(0);
		}
		glanced() {
			const now = Date.now();
			if (!this.host.isVisible() || now - this.lastPassAt < 15e3 || readWatched(this.store.read(), now).size === 0) return;
			this.lastPassAt = now;
			this.pass(true);
		}
		step(index) {
			this.timer = null;
			if (!this.host.isVisible()) return;
			const left = this.pass();
			const delay = RECHECK_DELAYS_MS[index];
			if (left > 0 && delay !== void 0) this.timer = setTimeout(() => {
				this.step(index + 1);
			}, delay);
		}
		pass(glance = false) {
			const raw = this.store.read();
			const watched = readWatched(raw, Date.now());
			[...watched].filter(([id, { n0 }]) => {
				if (this.host.postCount(id) > n0) return true;
				const counts = glance ? this.glances : this.checks;
				const before = counts.get(id) ?? 0;
				if (glance && before >= 12 || !this.host.refresh(id)) return false;
				counts.set(id, before + 1);
				return !glance && before + 1 >= 12;
			}).forEach(([id]) => watched.delete(id));
			[this.checks, this.glances].forEach((counts) => {
				[...counts.keys()].filter((id) => !watched.has(id)).forEach((id) => counts.delete(id));
			});
			const value = JSON.stringify([...watched]);
			if (raw !== void 0 && value !== raw) this.store.write(value);
			return watched.size;
		}
	};
	function isStale(entry, judgement, now) {
		return entry?.state === "done" && now - entry.checkedAt > 6e5 && (judgement.verdict === "missing" || judgement.verdict === "partial" || judgement.verdict === "revised");
	}
	var ZOOM = ".illust-details-big";
	var ZOOMED_PICTURE = `${ZOOM} img.scaled-image`;
	var ZOOM_CONTROLS = `${ZOOM} .zoom-controls`;
	var PAGES$1 = "#manga-viewer";
	var VIEWED_PAGES = `${PAGES$1} .page-container`;
	function zoomedSignature(img, currentArtworkId, pageCount) {
		return [
			currentArtworkId,
			img.getAttribute("src") ?? "",
			pageCount ?? ""
		].join("|");
	}
	function readZoomed(img, currentArtworkId, signature, pageCount) {
		const cell = img.closest(ZOOM);
		const address = img.getAttribute("src") ?? "";
		const named = parsePixivImage(address);
		if (cell === null || named?.artworkId !== currentArtworkId) return null;
		const page = pageCount === 1 ? null : named.page;
		return {
			kind: "zoomed",
			key: img,
			artworkId: currentArtworkId,
			cell,
			picture: address,
			date: named.date,
			pageCount: pageCount ?? (page ?? 0) + 1,
			pageOfWork: page,
			signature
		};
	}
	function addressesOf(container) {
		return Array.from(container.querySelectorAll("img"), (img) => img.getAttribute("src") ?? "");
	}
	function viewedSignature(container, currentArtworkId) {
		return [currentArtworkId, ...addressesOf(container)].join("|");
	}
	function readViewed(container, currentArtworkId, signature) {
		const found = addressesOf(container).map((address) => ({
			address,
			named: parsePixivImage(address)
		})).find(({ named }) => named?.artworkId === currentArtworkId);
		const page = found?.named?.page ?? null;
		if (found === void 0 || page === null) return null;
		return {
			kind: "viewed",
			key: container,
			artworkId: currentArtworkId,
			cell: container,
			picture: found.address,
			date: found.named?.date ?? null,
			pageCount: container.closest(PAGES$1)?.querySelectorAll("#manga-viewer .page-container").length ?? 1,
			pageOfWork: page,
			signature
		};
	}
	var PC_PICTURE_LINKS = "main figure a[href*=\"/img-original/\"]:not([data-page])";
	var PC_UGOIRA = "main figure canvas";
	var PC_BOOKMARK = "main .gtm-main-bookmark";
	var PC_VIEWED = "a[data-page][href*=\"/img-original/\"]";
	function pictureOf(link, artworkId) {
		for (const img of link.querySelectorAll("img")) {
			const named = parsePixivImage(img.getAttribute("src") ?? "");
			if (named?.artworkId === artworkId && named.page !== null) return {
				img,
				named
			};
		}
		return null;
	}
	function figureOf(element) {
		return element.closest("main figure");
	}
	function pcPictureSignature(link, currentArtworkId, pictures) {
		return [
			currentArtworkId,
			pictures,
			link.getAttribute("href") ?? "",
			...Array.from(link.querySelectorAll("img"), (img) => img.getAttribute("src") ?? "")
		].join("|");
	}
	function readPcPicture(link, currentArtworkId, signature, pictures) {
		const found = pictureOf(link, currentArtworkId);
		const original = parsePixivImage(link.getAttribute("href") ?? "");
		const figure = figureOf(link);
		if (found === null || figure === null || original?.artworkId !== currentArtworkId) return null;
		const { pageCount } = readPageInfo(figure);
		const whole = pageCount > 1 && pictures <= 1;
		return {
			kind: whole || pageCount <= 1 ? "main" : "page",
			key: link,
			artworkId: currentArtworkId,
			cell: link,
			picture: whole ? null : link.href,
			date: found.named.date,
			pageCount,
			pageOfWork: whole || pageCount <= 1 ? null : found.named.page,
			signature
		};
	}
	function pcUgoiraSignature(canvas, currentArtworkId) {
		return [currentArtworkId, canvas.closest("[data-ga4-entity-id]")?.getAttribute("data-ga4-entity-id")].join("|");
	}
	function readPcUgoira(canvas, currentArtworkId, signature) {
		const root = canvas.closest("[data-ga4-entity-id]")?.getAttribute("data-ga4-entity-id");
		const cell = canvas.parentElement;
		if (cell === null || root !== void 0 && root !== null && root !== `illust/${currentArtworkId}`) return null;
		return {
			kind: "main",
			key: canvas,
			artworkId: currentArtworkId,
			cell,
			picture: null,
			date: null,
			pageCount: 1,
			pageOfWork: null,
			signature
		};
	}
	function viewOf(bookmark) {
		for (let cell = bookmark.parentElement; cell?.parentElement !== null && cell !== null; cell = cell.parentElement) {
			const figure = cell.parentElement.querySelector(":scope > figure");
			if (figure !== null) return {
				figure,
				cell
			};
		}
		return null;
	}
	function pcSummarySignature(bookmark, currentArtworkId) {
		const view = viewOf(bookmark);
		return [currentArtworkId, ...Array.from(view?.figure.querySelectorAll("img, canvas") ?? [], (picture) => picture.getAttribute("src") ?? picture.tagName)].join("|");
	}
	function readPcSummary(bookmark, currentArtworkId, signature) {
		const view = viewOf(bookmark);
		if (view === null) return null;
		const { figure, cell } = view;
		const named = Array.from(figure.querySelectorAll(PC_PICTURE_LINKS)).map((link) => pictureOf(link, currentArtworkId)).find((found) => found !== null);
		const ugoira = figure.querySelector("canvas") !== null;
		if (named === void 0 && !ugoira) return null;
		return {
			kind: "summary",
			key: bookmark,
			artworkId: currentArtworkId,
			cell,
			picture: null,
			date: named?.named.date ?? null,
			pageCount: ugoira ? 1 : readPageInfo(figure).pageCount,
			pageOfWork: null,
			signature
		};
	}
	function pcViewedSignature(link, currentArtworkId) {
		return [currentArtworkId, link.getAttribute("href") ?? ""].join("|");
	}
	function readPcViewed(link, currentArtworkId, signature, pageCount) {
		const named = parsePixivImage(link.getAttribute("href") ?? "");
		if (named?.artworkId !== currentArtworkId || named.page === null) return null;
		return {
			kind: "viewed",
			key: link,
			artworkId: currentArtworkId,
			cell: link,
			picture: link.href,
			date: named.date,
			pageCount: pageCount ?? named.page + 1,
			pageOfWork: named.page,
			signature
		};
	}
	var VIEW = ".illust-details-view";
	var SUMMARY_ROW = `${VIEW} .work-interactions`;
	var MAIN_PICTURE = "img.work-thumb";
	var MAIN_IN_VIEW = `${VIEW} ${MAIN_PICTURE}`;
	`${VIEW}`;
	var PAGES = ".manga-page";
	function summarySignature(row, currentArtworkId) {
		const main = row.closest(VIEW)?.querySelector(MAIN_PICTURE);
		return [
			currentArtworkId,
			main?.getAttribute("data-tx") ?? "",
			main?.getAttribute("src") ?? ""
		].join("|");
	}
	function readSummary(row, currentArtworkId, signature) {
		const view = row.closest(VIEW);
		const cell = Array.from(view?.children ?? []).find((child) => child instanceof HTMLElement && child.contains(row));
		if (view === null || cell === void 0) return null;
		const main = view.querySelector(MAIN_PICTURE);
		const pages = Array.from(view.querySelectorAll(PAGES)).flatMap((page) => {
			const picture = Array.from(page.querySelectorAll("img")).find((img) => parsePixivImage(img.getAttribute("src") ?? "") !== null);
			return picture === void 0 ? [] : [picture];
		});
		const shown = main === null ? pages.map((img) => parseArtworkPage(img.closest("a")?.href ?? "")) : [main.getAttribute("data-tx")];
		if (shown.length === 0 || shown.some((id) => id !== currentArtworkId)) return null;
		const named = [...main === null ? [] : [main], ...pages].map((img) => parsePixivImage(img.getAttribute("src") ?? "")).find((image) => image?.artworkId === currentArtworkId);
		const box = view.querySelector(MAIN_BOX);
		return {
			kind: "summary",
			key: row,
			artworkId: currentArtworkId,
			cell,
			picture: null,
			date: named?.date ?? null,
			pageCount: box === null ? pages.length : readPageInfo(box).pageCount,
			pageOfWork: null,
			signature
		};
	}
	function mainSignature(img, currentArtworkId) {
		return [
			currentArtworkId,
			img.getAttribute("data-tx") ?? "",
			img.getAttribute("src") ?? ""
		].join("|");
	}
	function readMain(img, currentArtworkId, signature) {
		const cell = img.closest(MAIN_BOX);
		if (img.getAttribute("data-tx") !== currentArtworkId || cell === null) return null;
		const address = img.getAttribute("src") ?? "";
		const named = parsePixivImage(address);
		const own = named?.artworkId === currentArtworkId ? named : null;
		const { pageCount } = readPageInfo(cell);
		return {
			kind: "main",
			key: img,
			artworkId: currentArtworkId,
			cell,
			picture: pageCount > 1 ? null : address,
			date: own?.date ?? null,
			pageCount,
			pageOfWork: null,
			signature
		};
	}
	var SCAN_DELAY_MS = 100;
	var POLL_MS = 2e3;
	var MOVE_DELAY_MS = 150;
	var WATCHED_ATTRIBUTES = [
		"src",
		"href",
		"data-tx",
		"data-ga4-entity-id"
	];
	var LINK = "a[href*=\"/artworks/\"]";
	var NEAR_VIEWPORTS = 1;
	var AHEAD_VIEWPORTS = 5;
	function isOwn(node) {
		const element = node instanceof Element ? node : node.parentElement;
		return element !== null && element.closest(`[data-pdsu-own]`) !== null;
	}
	function linkOf(target) {
		if (target instanceof HTMLAnchorElement) return target;
		return target instanceof Element ? target.closest(LINK) : null;
	}
	function isOfThePage(tile) {
		return tile.kind === "summary" || tile.kind === "zoomed";
	}
	function addTo(sets, key, value) {
		const set = sets.get(key);
		if (set === void 0) sets.set(key, new Set([value]));
		else set.add(value);
	}
	function takeFrom(sets, key, value) {
		const set = sets.get(key);
		set?.delete(value);
		if (set?.size === 0) sets.delete(key);
	}
	var Scanner = class {
		host;
		tiles = new Map();
		byArtwork = new Map();
		waiting = new Map();
		innerScroll = false;
		seen = new WeakSet();
		dirty = new Set();
		current = null;
		pages = null;
		viewport = {
			width: 0,
			height: 0
		};
		scanTimer = null;
		moveTimer = null;
		pollTimer = null;
		constructor(host) {
			this.host = host;
		}
		tilesOf(artworkId) {
			return [...this.byArtwork.get(artworkId) ?? []];
		}
		distance(artworkId) {
			const tiles = this.byArtwork.get(artworkId);
			if (tiles === void 0) return null;
			let nearest = Number.POSITIVE_INFINITY;
			for (const tile of tiles) {
				if (isOfThePage(tile)) return 0;
				nearest = Math.min(nearest, this.distanceOf(tile));
			}
			return nearest <= this.viewport.height * AHEAD_VIEWPORTS ? nearest : Number.POSITIVE_INFINITY;
		}
		start() {
			new MutationObserver((records) => {
				this.onMutations(records);
			}).observe(document.documentElement, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: WATCHED_ATTRIBUTES
			});
			const measure = () => {
				this.viewport = {
					width: window.innerWidth,
					height: window.innerHeight
				};
			};
			document.addEventListener("scroll", (event) => {
				this.innerScroll ||= event.target !== document;
				this.scheduleMove();
			}, {
				capture: true,
				passive: true
			});
			window.addEventListener("resize", () => {
				measure();
				this.innerScroll = true;
				this.scheduleMove();
			}, { passive: true });
			measure();
			document.addEventListener("visibilitychange", () => {
				this.onVisibility();
			});
			window.addEventListener("online", () => {
				this.host.returned();
			});
			this.onVisibility();
			this.scan();
		}
		scan() {
			const current = parseArtworkPage(location.href);
			if (current !== this.current) {
				this.current = current;
				this.seen = new WeakSet();
			}
			const look = (link) => {
				this.seen.add(link);
				const signature = tileSignature(link, current);
				this.consider(link, signature, () => readTile(link, current, signature));
			};
			for (const link of this.dirty) if (link instanceof HTMLAnchorElement && link.isConnected) look(link);
			this.dirty.clear();
			for (const link of document.querySelectorAll(LINK)) if (!this.seen.has(link)) look(link);
			const row = current === null ? null : document.querySelector(SUMMARY_ROW);
			if (row !== null && current !== null) {
				const signature = summarySignature(row, current);
				this.consider(row, signature, () => readSummary(row, current, signature));
			}
			const main = current === null ? null : document.querySelector(MAIN_IN_VIEW);
			if (main !== null && current !== null) {
				const signature = mainSignature(main, current);
				this.consider(main, signature, () => readMain(main, current, signature));
			}
			const bookmark = current === null ? null : document.querySelector(PC_BOOKMARK);
			if (bookmark !== null && current !== null) {
				const signature = pcSummarySignature(bookmark, current);
				this.consider(bookmark, signature, () => readPcSummary(bookmark, current, signature));
			}
			if (current !== null) {
				const links = Array.from(document.querySelectorAll(PC_PICTURE_LINKS));
				for (const link of links) {
					const signature = pcPictureSignature(link, current, links.length);
					this.consider(link, signature, () => readPcPicture(link, current, signature, links.length));
				}
			}
			const canvas = current === null ? null : document.querySelector(PC_UGOIRA);
			if (canvas !== null && current !== null) {
				const signature = pcUgoiraSignature(canvas, current);
				this.consider(canvas, signature, () => readPcUgoira(canvas, current, signature));
			}
			const summaryKey = row ?? bookmark;
			const summary = summaryKey === null ? void 0 : this.tiles.get(summaryKey);
			if (summary !== void 0) this.pages = {
				artworkId: summary.artworkId,
				count: summary.pageCount
			};
			const zoomed = current === null ? null : document.querySelector(ZOOMED_PICTURE);
			if (zoomed !== null && current !== null) {
				const pages = this.pages?.artworkId === current ? this.pages.count : null;
				const signature = zoomedSignature(zoomed, current, pages);
				this.consider(zoomed, signature, () => readZoomed(zoomed, current, signature, pages));
			}
			if (current !== null) for (const box of document.querySelectorAll(VIEWED_PAGES)) {
				const signature = viewedSignature(box, current);
				this.consider(box, signature, () => readViewed(box, current, signature));
			}
			if (current !== null) {
				const pages = this.pages?.artworkId === current ? this.pages.count : null;
				for (const link of document.querySelectorAll(PC_VIEWED)) {
					const signature = pcViewedSignature(link, current);
					this.consider(link, signature, () => readPcViewed(link, current, signature, pages));
				}
			}
			const single = new Set([
				row,
				main,
				zoomed,
				bookmark,
				canvas
			]);
			for (const [key, tile] of this.tiles) if ((tile.kind === "summary" || tile.kind === "main" || tile.kind === "zoomed") && !(key instanceof HTMLAnchorElement) ? !single.has(key) : !key.isConnected) this.forget(tile);
			this.handOn(false);
			this.host.scanned();
		}
		distanceOf(tile) {
			return distanceToViewport(tile.cell.getBoundingClientRect(), this.viewport.width, this.viewport.height);
		}
		place(tile, scrollX, scrollY) {
			const rect = tile.cell.getBoundingClientRect();
			const box = {
				left: rect.left + scrollX,
				top: rect.top + scrollY,
				width: rect.width,
				height: rect.height
			};
			this.waiting.set(tile, box);
			return box;
		}
		handOn(fresh) {
			if (this.waiting.size === 0) return;
			const { scrollX, scrollY } = window;
			const { width, height } = this.viewport;
			const distances = new Map();
			const measureAll = (again) => {
				for (const [tile, placed] of this.waiting) {
					const box = placed === null || again ? this.place(tile, scrollX, scrollY) : placed;
					distances.set(tile, isOfThePage(tile) ? 0 : distanceToViewport({
						...box,
						left: box.left - scrollX,
						top: box.top - scrollY
					}, width, height));
				}
			};
			measureAll(fresh);
			if (!fresh) {
				let nearest = null;
				let least = Number.POSITIVE_INFINITY;
				for (const [tile, distance] of distances) if (distance < least) {
					least = distance;
					nearest = tile;
				}
				const remembered = nearest === null ? null : this.waiting.get(nearest);
				if (nearest !== null && remembered !== null && remembered !== void 0 && !sameBox(remembered, this.place(nearest, scrollX, scrollY))) measureAll(true);
			}
			const near = height * NEAR_VIEWPORTS;
			const ahead = height * AHEAD_VIEWPORTS;
			const within = [...distances].filter(([, distance]) => distance <= ahead);
			if (within.some(([, distance]) => distance <= near)) {
				for (const [tile] of within) this.waiting.delete(tile);
				this.host.near(within.map(([tile]) => tile));
			}
		}
		consider(key, signature, read) {
			const known = this.tiles.get(key);
			if (known?.signature === signature) return;
			const tile = read();
			const inPlace = known !== void 0 && tile?.cell === known.cell && !this.waiting.has(known);
			if (known !== void 0 && !inPlace) this.forget(known);
			if (tile === null) return;
			this.tiles.set(key, tile);
			addTo(this.byArtwork, tile.artworkId, tile);
			tile.cell.dataset["pdsuArtwork"] = tile.artworkId;
			if (known !== void 0 && inPlace) {
				takeFrom(this.byArtwork, known.artworkId, known);
				this.host.replaced(known, tile);
			} else this.waiting.set(tile, null);
		}
		forget(tile) {
			this.tiles.delete(tile.key);
			takeFrom(this.byArtwork, tile.artworkId, tile);
			if (tile.cell.dataset["pdsuArtwork"] === tile.artworkId) delete tile.cell.dataset["pdsuArtwork"];
			if (!this.waiting.delete(tile)) this.host.lost(tile);
		}
		onMutations(records) {
			let scan = false;
			for (const record of records) {
				const { target } = record;
				if (isOwn(target)) continue;
				const link = linkOf(target);
				if (record.type === "attributes") {
					if (link !== null) this.dirty.add(link);
					scan = true;
					continue;
				}
				const added = Array.from(record.addedNodes).filter((node) => node instanceof Element && !isOwn(node));
				const removed = Array.from(record.removedNodes).filter((node) => node instanceof Element);
				for (const node of added) if (node instanceof Element) {
					this.seen.delete(node);
					node.querySelectorAll(LINK).forEach((inner) => this.seen.delete(inner));
				}
				if (added.length > 0 || removed.some((node) => !isOwn(node))) {
					if (link !== null) this.dirty.add(link);
					scan = true;
				} else if (removed.length > 0) scan = true;
			}
			if (scan) this.scheduleScan();
		}
		onVisibility() {
			const shown = document.visibilityState === "visible";
			if (shown && this.pollTimer === null) this.pollTimer = setInterval(() => {
				this.scan();
			}, POLL_MS);
			else if (!shown && this.pollTimer !== null) {
				clearInterval(this.pollTimer);
				this.pollTimer = null;
			}
			if (shown) {
				this.scan();
				this.host.returned();
			}
		}
		scheduleScan() {
			if (this.scanTimer !== null) return;
			this.scanTimer = setTimeout(() => {
				this.scanTimer = null;
				this.scan();
			}, SCAN_DELAY_MS);
		}
		scheduleMove() {
			if (this.moveTimer !== null) return;
			this.moveTimer = setTimeout(() => {
				this.moveTimer = null;
				this.handOn(this.innerScroll);
				this.innerScroll = false;
				this.host.moved();
			}, MOVE_DELAY_MS);
		}
	};
	var SNIPE_CHECK_MS = 2e3;
	var SNIPE_SLOW_MS = 1e4;
	var SNIPE_SLOWEST_MS = 6e4;
	function nextWait(openFor, unread) {
		let pace = SNIPE_SLOWEST_MS;
		if (openFor < 3e5) pace = SNIPE_CHECK_MS;
		else if (openFor < 18e5) pace = SNIPE_SLOW_MS;
		return Math.min(pace * 2 ** unread, SNIPE_SLOWEST_MS);
	}
	function isPixivSource(source) {
		return parsePixivImage(source) !== null || parseArtworkPage(source) !== null;
	}
	function readAssetPost(result) {
		if (result.kind !== "response" || result.status !== 200) return;
		let body;
		try {
			body = JSON.parse(result.text);
		} catch {
			return;
		}
		if (typeof body !== "object" || body === null || !("id" in body)) return;
		if (!("post" in body) || body.post === null) return null;
		const { post } = body;
		return typeof post === "object" && "id" in post && typeof post.id === "number" ? post.id : void 0;
	}
	var SnipeWatch = class {
		host;
		seenUnposted = false;
		settled = false;
		asking = false;
		timer = null;
		startedAt = 0;
		unread = 0;
		constructor(host) {
			this.host = host;
		}
		start() {
			this.startedAt = Date.now();
			this.check();
		}
		submitted() {
			this.settle();
		}
		returned() {
			if (this.timer === null) this.check();
		}
		isSettled() {
			return this.settled;
		}
		settle() {
			this.settled = true;
			if (this.timer !== null) {
				clearTimeout(this.timer);
				this.timer = null;
			}
		}
		async check() {
			this.timer = null;
			if (this.isSettled() || this.asking || !this.host.isVisible()) return;
			this.asking = true;
			const post = await this.host.postOf();
			this.asking = false;
			if (this.isSettled()) return;
			if (typeof post === "number") {
				this.settle();
				if (this.seenUnposted) this.host.sniped(post);
				return;
			}
			this.seenUnposted ||= post === null;
			this.unread = post === void 0 ? this.unread + 1 : 0;
			this.timer = setTimeout(() => {
				this.check();
			}, nextWait(Date.now() - this.startedAt, this.unread));
		}
	};
	var TIMING_WINDOW_MS = 12e4;
	var TIMINGS_SHOWN = 10;
	function isNumber(value) {
		return typeof value === "number" && Number.isFinite(value);
	}
	function isNumberOrNull(value) {
		return value === null || isNumber(value);
	}
	function readPage(value) {
		if (value === null) return null;
		return typeof value === "object" && "navAt" in value && isNumber(value.navAt) && "htmlAt" in value && isNumber(value.htmlAt) && "sentAt" in value && isNumberOrNull(value.sentAt) && "doneAt" in value && isNumberOrNull(value.doneAt) && "polls" in value && isNumber(value.polls) && "uploadId" in value && (value.uploadId === null || typeof value.uploadId === "string") ? {
			navAt: value.navAt,
			htmlAt: value.htmlAt,
			sentAt: value.sentAt,
			doneAt: value.doneAt,
			polls: value.polls,
			uploadId: value.uploadId
		} : void 0;
	}
	function readForm(value) {
		if (value === null) return null;
		return typeof value === "object" && "navAt" in value && isNumber(value.navAt) && "readyAt" in value && isNumber(value.readyAt) && "loadAt" in value && isNumberOrNull(value.loadAt) && "assets" in value && typeof value.assets === "boolean" ? {
			navAt: value.navAt,
			readyAt: value.readyAt,
			loadAt: value.loadAt,
			assets: value.assets
		} : void 0;
	}
	function readTiming(value) {
		if (typeof value !== "object" || value === null || !("source" in value) || typeof value.source !== "string" || !("tapAt" in value) || !isNumber(value.tapAt) || !("inFront" in value) || typeof value.inFront !== "boolean") return null;
		const page = "page" in value ? readPage(value.page) : void 0;
		const form = "form" in value ? readForm(value.form) : void 0;
		return page === void 0 || form === void 0 ? null : {
			source: value.source,
			tapAt: value.tapAt,
			inFront: value.inFront,
			page,
			form
		};
	}
	function readTimings(raw) {
		let parsed;
		try {
			parsed = JSON.parse(typeof raw === "string" ? raw : "[]");
		} catch {
			return [];
		}
		return Array.isArray(parsed) ? parsed.map(readTiming).filter((timing) => timing !== null) : [];
	}
	function tapped(list, source, inFront, now) {
		return [{
			source,
			tapAt: now,
			inFront,
			page: null,
			form: null
		}, ...list].slice(0, 20);
	}
	function follows(earlier, later) {
		return later - earlier >= -1e3 && later - earlier <= 12e4;
	}
	function changed(list, index, change) {
		return list.map((timing, i) => i === index ? change(timing) : timing);
	}
	function withPage(list, source, page) {
		return changed(list, list.findIndex((timing) => timing.source === source && (timing.page === null || timing.page.navAt === page.navAt) && follows(timing.tapAt, page.navAt)), (timing) => ({
			...timing,
			page
		}));
	}
	function withForm(list, uploadId, form) {
		const open = (timing, id) => timing.page !== null && timing.page.uploadId === id && (timing.form === null || timing.form.navAt === form.navAt) && follows(timing.page.navAt, form.navAt);
		const exact = list.findIndex((timing) => open(timing, uploadId));
		return changed(list, exact >= 0 ? exact : list.findIndex((t) => open(t, null)), (timing) => ({
			...timing,
			form
		}));
	}
	function pathOf(name) {
		try {
			return new URL(name).pathname;
		} catch {
			return null;
		}
	}
	var POLL = /^\/uploads\/(\d+)\.json$/;
	function pageTiming(origin, navigation, entries) {
		const sent = entries.find((entry) => pathOf(entry.name) === "/uploads.json");
		const polls = entries.flatMap((entry) => {
			const id = POLL.exec(pathOf(entry.name) ?? "")?.[1];
			return id === void 0 ? [] : [{
				entry,
				id
			}];
		});
		const last = polls.at(-1);
		return {
			navAt: origin,
			htmlAt: origin + navigation.responseEnd,
			sentAt: sent === void 0 ? null : origin + sent.startTime,
			doneAt: last === void 0 || last.entry.responseEnd <= 0 ? null : origin + last.entry.responseEnd,
			polls: polls.length,
			uploadId: last?.id ?? null
		};
	}
	function breakdown(timing) {
		const { page, form } = timing;
		if (page?.sentAt === null || page === null || form === null) return null;
		return {
			tab: page.navAt - timing.tapAt,
			untilSent: page.sentAt - page.navAt,
			danbooru: form.navAt - page.sentAt,
			form: form.readyAt - form.navAt,
			picture: form.loadAt === null ? null : form.loadAt - form.navAt,
			total: form.readyAt - timing.tapAt
		};
	}
	function seconds(ms) {
		return (ms / 1e3).toFixed(1);
	}
	function clock(at) {
		const date = new Date(at);
		return [
			date.getHours(),
			date.getMinutes(),
			date.getSeconds()
		].map((part) => String(part).padStart(2, "0")).join(":");
	}
	function describeTimings(list) {
		const shown = list.slice(0, TIMINGS_SHOWN);
		const saved = shown.map(breakdown).filter((stages) => stages !== null).map((stages) => stages.untilSent);
		const mean = saved.reduce((sum, ms) => sum + ms, 0) / saved.length;
		const uploads = `${String(saved.length)} upload${saved.length === 1 ? "" : "s"}`;
		const range = saved.length > 1 ? `, ${seconds(Math.min(...saved))} to ${seconds(Math.max(...saved))} s` : "";
		return [saved.length === 0 ? "No upload measured yet" : `Sent from pixiv: about ${seconds(mean)} s less (${uploads}${range})`, ...shown.map((timing) => {
			const kind = parseArtworkPage(timing.source) === null ? "picture" : "work";
			const head = `${clock(timing.tapAt)} ${kind}${timing.inFront ? "" : ", behind"}`;
			const stages = breakdown(timing);
			if (stages === null) return `${head}: no form page (yet)`;
			const picture = stages.picture === null ? "" : ` (picture ${seconds(stages.picture)})`;
			return `${head}: tab ${seconds(stages.tab)} · page until sent ${seconds(stages.untilSent)} · Danbooru ${seconds(stages.danbooru)} · form ${seconds(stages.form)}${picture} · total ${seconds(stages.total)} s`;
		})];
	}
	var READ_MS = 500;
	var FORM_PAGE = /^\/uploads\/(\d+)(\/assets)?$/;
	function timeOf(entry, name) {
		const value = entry === void 0 ? void 0 : Reflect.get(entry, name);
		return typeof value === "number" ? value : 0;
	}
	function navigation() {
		return performance.getEntriesByType("navigation")[0];
	}
	function watchTimings(store) {
		const { pathname } = location;
		const origin = performance.timeOrigin;
		const save = (change) => {
			const raw = store.read();
			const next = JSON.stringify(change(readTimings(raw)));
			if (next !== raw) store.write(next);
		};
		if (pathname === "/uploads/new") {
			const source = new URL(location.href).searchParams.get("url");
			if (source === null) return;
			performance.setResourceTimingBufferSize(1e3);
			const read = () => {
				const entries = performance.getEntriesByType("resource").map((entry) => ({
					name: entry.name,
					startTime: entry.startTime,
					responseEnd: timeOf(entry, "responseEnd")
				}));
				const page = pageTiming(origin, { responseEnd: timeOf(navigation(), "responseEnd") }, entries);
				save((list) => withPage(list, source, page));
			};
			read();
			const timer = setInterval(read, READ_MS);
			setTimeout(() => {
				clearInterval(timer);
			}, TIMING_WINDOW_MS);
			window.addEventListener("pagehide", read);
			return;
		}
		const match = FORM_PAGE.exec(pathname);
		const uploadId = match?.[1];
		if (uploadId === void 0) return;
		const read = () => {
			const loaded = timeOf(navigation(), "loadEventEnd");
			save((list) => withForm(list, uploadId, {
				navAt: origin,
				readyAt: origin + timeOf(navigation(), "domContentLoadedEventEnd"),
				loadAt: loaded > 0 ? origin + loaded : null,
				assets: match?.[2] !== void 0
			}));
		};
		read();
		if (document.readyState === "complete") setTimeout(read, 0);
		else window.addEventListener("load", () => {
			setTimeout(read, 0);
		}, { once: true });
	}
	var CONTAINER = ".upload-container[data-media-asset-id]";
	var SOURCE = "#post_source";
	function readUploadPage(page) {
		const container = page.querySelector(CONTAINER);
		const assetId = container?.getAttribute("data-media-asset-id") ?? "";
		if (container === null || !/^\d+$/.test(assetId)) return null;
		const source = container.querySelector(SOURCE);
		return {
			assetId,
			source: source instanceof HTMLInputElement ? source.value : ""
		};
	}
	var PIXIV_HOST = "www.pixiv.net";
	var WATCH_KEY = "watch";
	var ACCOUNT_KEY = "account";
	var TIMINGS_KEY = "timings";
	function storeOf(key) {
		return {
			read: () => _GM_getValue(key),
			write: (value) => {
				_GM_setValue(key, value);
			}
		};
	}
	function subjectOf(tile) {
		return {
			pageCount: tile.pageCount,
			page: tile.pageOfWork,
			date: tile.date
		};
	}
	function open(url, inFront = true) {
		_GM_openInTab(url, {
			active: inFront,
			setParent: true
		});
	}
	function watchDesktopReturns(host) {
		let resumedAt = Number.NEGATIVE_INFINITY;
		window.addEventListener("focus", () => {
			if (!host.isShown()) return;
			const now = Date.now();
			if (now - resumedAt >= 15e3) {
				resumedAt = now;
				host.resume();
			}
			host.glanced();
		});
		document.documentElement.addEventListener("pointerenter", (event) => {
			if (event.pointerType === "mouse") host.glanced();
		});
		window.addEventListener("pageshow", (event) => {
			if (event.persisted) host.returned();
		});
	}
	function watchUpload() {
		const page = readUploadPage(document);
		if (page === null || !isPixivSource(page.source)) return;
		_GM_addStyle(STYLE);
		const isShown = () => document.visibilityState === "visible";
		const toaster = new Toaster(() => void 0, open, `${location.origin}/`, isShown);
		const asset = new URL(`media_assets/${page.assetId}.json?only=id,post[id]`, `${location.origin}/`).href;
		const watch = new SnipeWatch({
			postOf: async () => readAssetPost(await gmFetch(managerXhr, asset)),
			isVisible: isShown,
			sniped: (postId) => {
				toaster.alert(`Sniped just now: post #${String(postId)}`, new URL(`posts/${String(postId)}`, `${location.origin}/`).href);
			}
		});
		document.addEventListener("submit", (event) => {
			if (event.target instanceof Element && event.target.matches(".upload-form")) watch.submitted();
		}, { capture: true });
		document.addEventListener("visibilitychange", () => {
			if (isShown()) {
				watch.returned();
				toaster.returned();
			}
		});
		watch.start();
	}
	function main() {
		const browser = readBrowserInfo(navigator);
		const desktop = !isMobileBrowser(browser);
		const desktopPages = readSettings((key) => _GM_getValue(key)).desktopPages;
		const menuHost = {
			register: (label, run, id) => {
				_GM_registerMenuCommand(label, run, { id });
			},
			write: (key, value) => {
				_GM_setValue(key, value);
			},
			reload: () => {
				location.reload();
			}
		};
		if (!runsHere(browser, desktopPages)) {
			console.info(`[PDSU] v2.0.7 idle: the desktop pages are switched off`);
			if (location.hostname === PIXIV_HOST) registerDesktopSwitch(false, menuHost);
			return;
		}
		document.documentElement.dataset["pdsu"] = "2.0.7";
		console.info(`[PDSU] v2.0.7 loaded`);
		if (location.hostname !== PIXIV_HOST) {
			watchTimings(storeOf(TIMINGS_KEY));
			watchUpload();
			return;
		}
		let settings = readSettings((key) => _GM_getValue(key));
		const base = settings.danbooruUrl;
		let styled = false;
		const prepare = () => {
			if (!styled) {
				_GM_addStyle(STYLE);
				styled = true;
			}
		};
		let scanner = null;
		let lookup = null;
		const painted = new Set();
		const isShown = () => document.visibilityState === "visible";
		const isOnline = () => navigator.onLine;
		const fetch = async (url) => gmFetch(managerXhr, url);
		const refresh = (id) => lookup?.refresh(id) ?? false;
		const rechecker = new Rechecker({
			postCount: (id) => lookup?.get(id)?.posts.length ?? 0,
			refresh,
			isVisible: isShown
		}, storeOf(WATCH_KEY));
		const toaster = new Toaster(prepare, open, base, isShown);
		if (desktop) toaster.forMouse();
		const account = new AccountCheck({
			fetch,
			isVisible: isShown,
			isOnline,
			found: ({ anonymous, safeMode }) => {
				if (anonymous) toaster.show("anonymous");
				if (safeMode) toaster.show("safe-mode");
			}
		}, storeOf(ACCOUNT_KEY), base);
		let accountWanted = false;
		const timings = storeOf(TIMINGS_KEY);
		const upload = (url, id, inFront) => {
			rechecker.watch(id);
			const source = new URL(url).searchParams.get("url");
			if (source !== null) timings.write(JSON.stringify(tapped(readTimings(timings.read()), source, inFront, Date.now())));
			open(url, inFront);
		};
		const painter = new Painter(prepare);
		const hoverTip = new HoverTip(prepare);
		const postsOf = (tile) => postsCounted(lookup?.get(tile.artworkId)?.posts ?? [], tile.pageOfWork);
		const pictureOf = (tile) => tile.picture ?? Array.from(tile.cell.querySelectorAll("img"), (img) => img.getAttribute("src")).find((src) => parsePixivImage(src ?? "")?.artworkId === tile.artworkId) ?? null;
		const lines = new Lines({
			prepare,
			act: (tile) => lineAction(base, tile.artworkId, judge(lookup?.get(tile.artworkId), subjectOf(tile)), postsOf(tile)),
			open,
			retry: (tile) => {
				lookup?.retry(tile.artworkId);
			},
			hover: (tile, line) => {
				hoverTip.show(line, () => ({
					lines: tipLines(base, judge(lookup?.get(tile.artworkId), subjectOf(tile)), postsOf(tile)),
					links: searchLinks(base, pictureOf(tile))
				}));
			},
			leave: () => {
				hoverTip.leave();
			}
		});
		const buttons = new Buttons(prepare, upload, desktop ? { watch: (id) => {
			rechecker.watch(id);
		} } : null);
		const fixed = new FixedButton(prepare, open, upload, (id) => {
			lookup?.retry(id);
		});
		const paint = (tile) => {
			const { artworkId } = tile;
			const entry = lookup?.get(artworkId);
			const subject = subjectOf(tile);
			const whole = judge(entry, subject);
			if (tile.kind === "summary") {
				painter.show(tile, whole, judgeSegments(entry, subject));
				return;
			}
			if (tile.kind === "zoomed") {
				fixed.show(artworkId, fixedAction(base, artworkId, entry, whole, tile.picture, tile.pageOfWork), whole, document.querySelector(ZOOM_CONTROLS));
				return;
			}
			if (desktop && tile.kind === "main" && tile.pageCount > 1) lines.hide(tile);
			else if (desktop && (tile.kind === "thumbnail" || tile.kind === "main" || tile.kind === "page")) {
				const posts = postsOf(tile);
				lines.show(tile, whole, posts.length, tile.kind !== "thumbnail");
			} else if (tile.kind === "thumbnail" || tile.kind === "page") painter.show(tile, whole);
			if (tile.kind === "thumbnail" && !settings.listButtons) buttons.hide(tile);
			else buttons.show(tile, uploadUrl(base, artworkId, tile.picture), whole.verdict === "found", tile.kind === "viewed" ? whole : null);
		};
		lookup = new Lookup({
			fetch,
			distance: (id) => scanner?.distance(id) ?? null,
			isVisible: isShown,
			isOnline,
			onChange: (ids) => {
				for (const id of ids) for (const tile of scanner?.tilesOf(id) ?? []) if (painted.has(tile)) paint(tile);
				if (ids.some((id) => lookup?.get(id)?.reason === "blocked")) toaster.show("blocked");
			}
		}, base);
		const show = (tile) => {
			painted.add(tile);
			paint(tile);
		};
		scanner = new Scanner({
			near: (tiles) => {
				lookup.want(tiles.map((tile) => tile.artworkId));
				if (!accountWanted) {
					accountWanted = true;
					account.returned();
				}
				const now = Date.now();
				tiles.filter((tile) => {
					const entry = lookup.get(tile.artworkId);
					return isStale(entry, judge(entry, subjectOf(tile)), now);
				}).forEach((tile) => lookup.refresh(tile.artworkId));
				tiles.forEach(show);
			},
			replaced: (previous, next) => {
				if (painted.delete(previous)) {
					lookup.want([next.artworkId]);
					show(next);
				}
			},
			lost: (tile) => {
				painted.delete(tile);
				painter.hide(tile);
				lines.hide(tile);
				buttons.hide(tile);
				if (tile.kind === "zoomed") fixed.hide();
			},
			scanned: () => {
				for (const tile of painted) if (!(painter.intact(tile) && lines.intact(tile) && buttons.intact(tile)) || tile.kind === "zoomed") paint(tile);
				hoverTip.settle();
			},
			moved: () => {
				lookup.wake();
			},
			returned: () => {
				lookup.resume();
				rechecker.returned();
				if (accountWanted) account.returned();
				toaster.returned();
			}
		});
		scanner.start();
		registerMenu(settings, {
			register: menuHost.register,
			prompt: (message, value) => window.prompt(message, value),
			write: menuHost.write,
			reload: menuHost.reload,
			legend: () => {
				showLegend(prepare, desktop);
			},
			say: (text) => {
				toaster.say(text);
			},
			changed: (next) => {
				settings = next;
				painted.forEach(paint);
			}
		}, desktop);
		menuHost.register("Upload timings", () => {
			showTimings(prepare, describeTimings(readTimings(timings.read())));
		}, "pdsu-timings");
		if (desktop) {
			registerDesktopSwitch(true, menuHost);
			watchDesktopReturns({
				isShown,
				resume: () => {
					lookup.resume();
				},
				returned: () => {
					lookup.resume();
					rechecker.returned();
				},
				glanced: () => {
					rechecker.glanced();
				}
			});
		}
		const tips = new Tips(prepare);
		const segmentOf = (target) => target instanceof Element ? target.closest(`.${SUMMARY_CLASS} > .${SEGMENT_CLASS}`) : null;
		document.addEventListener("click", (event) => {
			const segment = segmentOf(event.target);
			if (segment !== null) {
				tips.show(segment);
				return;
			}
			const id = parseArtworkPage(location.href);
			if (settings.likeRechecks && id !== null && event.target instanceof Element && event.target.closest(".illust-details-view .work-interactions-like") !== null) refresh(id);
		}, { capture: true });
		document.addEventListener("pointerover", (event) => {
			const segment = segmentOf(event.target);
			if (event.pointerType === "mouse" && segment !== null) tips.enter(segment);
		}, { capture: true });
		document.addEventListener("pointerout", (event) => {
			const segment = segmentOf(event.target);
			if (event.pointerType === "mouse" && segment !== null && segmentOf(event.relatedTarget) !== segment) tips.leave();
		}, { capture: true });
		window.addEventListener("scroll", () => {
			tips.hide();
			hoverTip.scrolled();
		}, {
			capture: true,
			passive: true
		});
		document.addEventListener("pointerdown", (event) => {
			if (segmentOf(event.target) === null) tips.hide();
		}, { capture: true });
	}
	main();
})();
