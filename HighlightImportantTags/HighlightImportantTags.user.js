// ==UserScript==
// @name         Danbooru Highlight Important Tags
// @namespace    https://github.com/AkaringoP
// @version      1.1.0
// @description  Highlights the tags marked as important on a Danbooru post: up to three chosen by the uploader and seven by other users, shared by everyone who runs the script.
// @author       AkaringoP
// @license      MIT
// @match        https://danbooru.donmai.us/posts/*
// @match        https://safebooru.donmai.us/posts/*
// @match        https://danbooru.donmai.us/important_tags
// @match        https://safebooru.donmai.us/important_tags
// @icon         https://danbooru.donmai.us/favicon.ico
// @updateURL    https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/HighlightImportantTags/HighlightImportantTags.user.js
// @downloadURL  https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/HighlightImportantTags/HighlightImportantTags.user.js
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @connect      hit-api.akaringop.workers.dev
// @run-at       document-end
// ==/UserScript==

/**
 * @fileoverview Draws a post's important tags in the sidebar and lets
 * logged-in users mark and unmark them. Adds the post's history of marks,
 * the admins' controls, and an admin page at /important_tags.
 *
 * The backend holds the marks and enforces every rule; this script only
 * draws what the backend answers. Writing needs a token, which the backend
 * gives out after the user sends a DMail with a one-time code to themself.
 */

(() => {
  'use strict';

  const API_ORIGIN = 'https://hit-api.akaringop.workers.dev';
  const READ_TIMEOUT_MS = 8000;
  /** A write may wait 8 s for Danbooru on the server, a verification twice. */
  const WRITE_TIMEOUT_MS = 20000;
  /** What a one-time code from the server looks like. */
  const CODE_PATTERN = /^[\w.-]{1,200}$/;
  /** After a failed read, wait this long before asking again. */
  const BACKOFF_MS = 10 * 60 * 1000;
  const KEY_BACKOFF = 'hit.backoffUntil';
  const KEY_ATTEMPTS = 'hit.verifyAttempts';
  const tokenKey = userId => `hit.token.${userId}`;
  /** Verifications a browser may start: [count, window in ms]. */
  const ATTEMPT_BUDGET = [
    [3, 60 * 60 * 1000],
    [6, 24 * 60 * 60 * 1000],
  ];
  /** Waits before asking the backend again with the same DMail. */
  const VERIFY_RETRY_MS = [2000, 5000, 15000];
  const TOAST_MS = 5000;
  /** Space on each side of the dashed line between a tag and its icon. */
  const LEAD_GAP_PX = 4;
  /**
   * Its dashes, as a mask over the line's colour: 6px long with round ends,
   * 10px apart, so the line guides the eye without ruling the list.
   * `space` draws only whole dashes.
   */
  const LEAD_DASHES =
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='2'%3E" +
    "%3Crect x='5' width='6' height='2' rx='1'/%3E%3C/svg%3E\") 0 0 / 16px 2px space";
  /** A line with no room for one dash is not drawn. */
  const LEAD_MIN_PX = 16;

  /**
   * Danbooru's palette variables do not change with the theme, so each
   * theme picks its own. Danbooru resolves "auto" to a concrete theme on
   * <body> before scripts run. Danbooru styles every <button>, so the
   * icon buttons reset that.
   *
   * Community marks are highlighter yellow and uploader marks purple. Green
   * is left alone: the "highlight recently added tags" script and Danbooru's
   * own diffs use it for added tags, and red for removed ones.
   */
  const GLOBAL_CSS = `
    body {
      --hit-star-bg: #fff0a0;
      --hit-star-ink: #7a6400;
      --hit-lock-bg: var(--purple-1, #ece5f8);
      --hit-lock-ink: var(--purple-6, #9000df);
      --hit-press: rgb(0 0 0 / 10%);
    }
    body[data-current-user-theme="dark"],
    body[data-current-user-theme="halloween_night"],
    body[data-current-user-theme="christmas_night"] {
      --hit-star-bg: #3d3400;
      --hit-star-ink: var(--yellow-2, #ead084);
      --hit-lock-bg: var(--purple-8, #421765);
      --hit-lock-ink: var(--purple-3, #c797ff);
      --hit-press: rgb(255 255 255 / 11%);
    }
    #tag-list li.hit-community,
    #tag-list li.hit-uploader { border-radius: 3px; }
    #tag-list li.hit-community { background: var(--hit-star-bg); }
    #tag-list li.hit-uploader { background: var(--hit-lock-bg); }
    #tag-list li.hit-open { flex-wrap: wrap; }
    /*
     * The row itself answers a tap: shaded while its icon is pressed, so a
     * wrong row shows before the finger lifts (sliding off cancels), and
     * while its change is on the way to the server. An inset shadow lies
     * over any row colour and takes no room; grey, so a yellow row does not
     * turn green. The icon gets it too, or its own background shows as a box.
     */
    #tag-list li:has(> button.hit-icon:active),
    #tag-list li:has(> button.hit-icon:active) > .hit-icon,
    #tag-list li.hit-busy,
    #tag-list li.hit-busy > .hit-icon { box-shadow: inset 0 0 0 100vmax var(--hit-press); }
    /*
     * The icon sits over the right end of the row's first line, as tall as
     * that line, and takes no room, so no tag wraps and no row grows. Where
     * a tag's first line reaches that far (.hit-tight), the icon shows only
     * on hover. Rows touch and the next row's icon is drawn over this one,
     * so the touch area grows only sideways: grown up or down, it would
     * take taps meant for the row above or below.
     */
    #tag-list li[data-tag-name] { position: relative; }
    #tag-list .hit-icon {
      position: absolute;
      top: 0;
      right: 0;
      height: 1.25em;
      height: 1lh;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin: 0;
      padding: 0 3px;
      min-width: 0;
      border: 0;
      border-radius: 3px;
      background: var(--body-background-color, #fff);
      box-shadow: none;
      color: var(--muted-text-color, #777892);
      font: inherit;
      line-height: inherit;
    }
    #tag-list li.hit-community .hit-icon { background: var(--hit-star-bg); }
    #tag-list li.hit-uploader .hit-icon { background: var(--hit-lock-bg); }
    #tag-list.hit-editing button.hit-icon { cursor: pointer; }
    #tag-list button.hit-icon::before {
      content: "";
      position: absolute;
      inset: 0 -2px;
    }
    #tag-list.hit-editing button.hit-icon:hover svg { transform: scale(1.2); }
    #tag-list button.hit-icon:focus-visible {
      outline: 2px solid var(--link-color, #0075f8);
      outline-offset: 1px;
    }
    #tag-list .hit-icon svg { width: 13px; height: 13px; }
    #tag-list li.hit-community .hit-icon { color: var(--hit-star-ink); }
    #tag-list li.hit-uploader .hit-icon { color: var(--hit-lock-ink); }
    #tag-list li.hit-tight .hit-icon { opacity: 0; }
    /*
     * Empty outlines show only after "Mark tags" in the first heading is
     * pressed: on every row they read as "all marked", and shown on hover
     * they get marks from stray clicks. Hidden, not only clear, so the
     * keyboard does not reach them either. A tapped row stays :hover on a
     * phone, so nothing there depends on hover.
     */
    #tag-list .hit-add { opacity: 0; visibility: hidden; pointer-events: none; }
    #tag-list.hit-editing li .hit-add { opacity: 0.6; visibility: visible; pointer-events: auto; }
    @media (hover: hover) {
      #tag-list li:hover .hit-add,
      #tag-list li.hit-tight:hover .hit-icon { opacity: 1; }
      #tag-list li.hit-tight:not(:hover, .hit-open) .hit-add:not(:focus-visible) { opacity: 0; }
    }
    #tag-list li .hit-icon:focus-visible,
    #tag-list li.hit-open .hit-icon { opacity: 1; }
    #tag-list h3.hit-mode-host { position: relative; }
    #tag-list .hit-mode {
      position: absolute;
      right: 0;
      top: 50%;
      transform: translateY(-50%);
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 1px 7px;
      border: 1px solid var(--default-border-color, #ccc);
      border-radius: 999px;
      background: var(--body-background-color, #fff);
      color: var(--muted-text-color, #777892);
      box-shadow: none;
      cursor: pointer;
      font-size: var(--text-xs, 11px);
      font-weight: normal;
      line-height: 1.6;
    }
    #tag-list .hit-mode svg { width: 11px; height: 11px; }
    #tag-list .hit-mode:hover,
    #tag-list.hit-editing .hit-mode {
      border-color: var(--link-color, #0075f8);
      color: var(--link-color, #0075f8);
    }
    @media (hover: none) {
      #tag-list li.hit-tight .hit-icon:not(.hit-add) { opacity: 1; }
      #tag-list button.hit-icon::before { inset: 0 -6px; }
      /*
       * In Mark tags, a sparse dashed line from each tag to its outline,
       * which can be far away on a wide phone row. Marked rows have their
       * colour instead. Part of the outline, so it shows and fades with it;
       * fitIcons() sets its length.
       */
      #tag-list .hit-add::after {
        content: "";
        position: absolute;
        top: 50%;
        right: calc(100% + ${LEAD_GAP_PX}px);
        width: var(--hit-lead, 0px);
        height: 2px;
        transform: translateY(-50%);
        background: var(--muted-text-color, #777892);
        -webkit-mask: ${LEAD_DASHES};
        mask: ${LEAD_DASHES};
        opacity: 0.7;
        pointer-events: none;
      }
      #tag-list li.hit-tight .hit-add::after { content: none; }
    }
    #tag-list li.hit-busy .hit-icon { opacity: 0.4; cursor: wait; }
    @media (prefers-reduced-motion: no-preference) {
      #tag-list .hit-icon { transition: opacity 0.15s ease; }
    }
    .hit-menu {
      flex-basis: 100%;
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      padding: 4px 0 6px 16px;
    }
    .hit-menu button { white-space: normal; text-align: left; }
    .hit-note {
      flex-basis: 100%;
      color: var(--muted-text-color, #777892);
      font-size: var(--text-xs, 11px);
    }
    .hit-asleep {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 6px;
      margin: 0 0 8px;
      padding: 6px 8px;
      border: 1px solid var(--default-border-color, #e8e8ec);
      border-radius: 4px;
      font-size: var(--text-xs, 11px);
      line-height: 1.5;
    }
    .hit-toast {
      position: fixed;
      left: max(12px, env(safe-area-inset-left, 0px));
      bottom: max(12px, env(safe-area-inset-bottom, 0px));
      max-width: min(26rem, calc(100vw - 24px));
      z-index: 10000;
      padding: 8px 12px;
      border: 1px solid var(--default-border-color, #ccc);
      border-radius: 6px;
      background: var(--body-background-color, #fff);
      color: var(--text-color, #000);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
      font-size: var(--text-sm, 12px);
      line-height: 1.5;
    }
    dialog.hit-dialog {
      max-width: min(28rem, calc(100vw - 32px));
      padding: 16px 18px;
      border: 1px solid var(--default-border-color, #ccc);
      border-radius: 8px;
      background: var(--body-background-color, #fff);
      color: var(--text-color, #000);
      line-height: 1.5;
    }
    dialog.hit-dialog::backdrop { background: rgba(0, 0, 0, 0.5); }
    dialog.hit-history { width: min(34rem, calc(100vw - 32px)); max-width: none; }
    .hit-history-list { margin: 0 0 8px; padding: 0; list-style: none; max-height: 60vh; overflow-y: auto; }
    .hit-history-list > li { padding: 6px 0; border-bottom: 1px solid var(--default-border-color, #e8e8ec); }
    .hit-history-list .hit-when { color: var(--muted-text-color, #777892); font-size: var(--text-xs, 11px); }
    .hit-change { display: inline-flex; align-items: center; gap: 2px; margin-right: 8px; }
    .hit-change svg { width: 11px; height: 11px; }
    .hit-kind-community svg { color: var(--hit-star-ink); }
    .hit-kind-uploader svg { color: var(--hit-lock-ink); }
    .hit-change.hit-gone, .hit-change.hit-gone a { text-decoration: line-through; }
    .hit-admin-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
    .hit-form { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 6px 0; }
    .hit-form input[type="text"] { flex: 1 1 12rem; min-width: 0; }
    #hit-admin { max-width: 60rem; }
    #hit-admin h1 { font-size: var(--text-xl, 21px); margin: 0 0 12px; }
    #hit-admin h2 { font-size: var(--text-lg, 16px); margin: 20px 0 8px; }
    #hit-admin table { border-collapse: collapse; font-size: var(--text-sm, 12px); }
    #hit-admin th, #hit-admin td {
      padding: 3px 10px 3px 0;
      text-align: left;
      border-bottom: 1px solid var(--default-border-color, #e8e8ec);
      font-variant-numeric: tabular-nums;
    }
    #hit-admin .hit-scroll { overflow-x: auto; }
    #hit-admin .hit-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    #hit-admin .hit-frozen { color: var(--error-color, #c00004); font-weight: bold; }
    .hit-dialog h2 { margin: 0 0 8px; font-size: var(--text-lg, 16px); }
    .hit-dialog p { margin: 0 0 8px; }
    .hit-dialog .hit-status { min-height: 1.5em; color: var(--muted-text-color, #777892); }
    .hit-dialog .hit-status.hit-error { color: var(--error-color, #c00004); }
    .hit-dialog .hit-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
  `;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    star:
      'M8 1.3l2.06 4.18 4.61.67-3.34 3.25.79 4.6L8 11.83 3.88 14l.79-4.6' +
      'L1.33 6.15l4.61-.67z',
    starOutline:
      'M8 1.3l2.06 4.18 4.61.67-3.34 3.25.79 4.6L8 11.83 3.88 14l.79-4.6' +
      'L1.33 6.15l4.61-.67zm0 2.7L6.79 6.45l-2.7.39 1.96 1.91-.47 2.69' +
      'L8 10.17l2.42 1.27-.47-2.69 1.96-1.91-2.7-.39z',
    lock:
      'M4.5 7V5a3.5 3.5 0 017 0v2h.5a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 ' +
      '01-1-1V8a1 1 0 011-1h.5zM6 7h4V5a2 2 0 00-4 0v2z',
    lockOutline:
      'M4.5 7V5a3.5 3.5 0 017 0v2h.5a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 ' +
      '01-1-1V8a1 1 0 011-1h.5zM6 7h4V5a2 2 0 00-4 0v2zM4.4 8.4v4.2h7.2' +
      'V8.4z',
  };

  /**
   * @typedef {{
   *   tag: string,
   *   slot: string,
   *   user_id: number,
   *   created_at: number,
   * }}
   */
  let Mark;

  /**
   * @typedef {{
   *   post_id: number,
   *   tags: !Array<!Mark>,
   *   limits: {uploader: number, community: number},
   * }}
   */
  let PostState;

  /**
   * @typedef {{status: number, body: ?Object}} status 0 means no answer.
   */
  let ApiResult;

  /** Everything the page knows; set once in main(). */
  const page = {
    postId: 0,
    uploaderId: 0,
    /** @type {?number} */
    viewerId: null,
    /** @type {?PostState} */
    state: null,
    /** @type {?string} The tag whose menu is open. */
    menu: null,
    /** @type {!Set<string>} Tags with a request in flight. */
    busy: new Set(),
    /** @type {?{reason: string, expires_at: ?number}} */
    blocked: null,
    /** On phones: whether the empty outlines are shown. */
    editing: false,
  };

  // ---------------------------------------------------------------------
  // Storage

  /** @return {boolean} */
  function isBackingOff() {
    return Number(GM_getValue(KEY_BACKOFF, 0)) > Date.now();
  }

  function backOff() {
    GM_setValue(KEY_BACKOFF, Date.now() + BACKOFF_MS);
  }

  /**
   * @param {number} userId
   * @return {?string} A token that has not expired.
   */
  function storedToken(userId) {
    const saved = GM_getValue(tokenKey(userId), null);
    const valid =
      saved !== null &&
      typeof saved.token === 'string' &&
      saved.expires_at * 1000 > Date.now();
    return valid ? saved.token : null;
  }

  /** @param {number} userId */
  function dropToken(userId) {
    GM_deleteValue(tokenKey(userId));
  }

  /**
   * Whether the stored token says admin. Only shows or hides controls: the
   * server decides on every request.
   * @param {?number} userId
   * @return {boolean}
   */
  function isAdmin(userId) {
    return userId !== null && storedToken(userId) !== null &&
      GM_getValue(tokenKey(userId), null)?.role === 'admin';
  }

  /** Admin powers need a token from the last day; leave a margin. */
  const ADMIN_TOKEN_MS = 23.5 * 60 * 60 * 1000;

  /**
   * @param {number} userId
   * @return {boolean}
   */
  function hasFreshAdminToken(userId) {
    const saved = GM_getValue(tokenKey(userId), null);
    return isAdmin(userId) && Date.now() - (saved.verified_at ?? 0) < ADMIN_TOKEN_MS;
  }

  /**
   * How long until another verification may start, or 0.
   * @return {number} Milliseconds.
   */
  function attemptWait() {
    const now = Date.now();
    const times = GM_getValue(KEY_ATTEMPTS, []).filter(
      t => now - t < ATTEMPT_BUDGET[ATTEMPT_BUDGET.length - 1][1],
    );
    const waits = ATTEMPT_BUDGET.map(([max, span]) => {
      const inWindow = times.filter(t => now - t < span).sort((a, b) => a - b);
      return inWindow.length < max ? 0 : inWindow[inWindow.length - max] + span - now;
    });
    return Math.max(0, ...waits);
  }

  function recordAttempt() {
    const day = ATTEMPT_BUDGET[ATTEMPT_BUDGET.length - 1][1];
    const now = Date.now();
    const times = GM_getValue(KEY_ATTEMPTS, []).filter(t => now - t < day);
    GM_setValue(KEY_ATTEMPTS, [...times, now]);
  }

  // ---------------------------------------------------------------------
  // Requests

  /**
   * Calls the backend.
   * @param {string} method
   * @param {string} path
   * @param {?Object=} body
   * @param {?string=} token
   * @return {!Promise<!ApiResult>}
   */
  function api(method, path, body = null, token = null) {
    const headers = {};
    if (body !== null) headers['Content-Type'] = 'application/json';
    if (token !== null) headers.Authorization = `Bearer ${token}`;
    return new Promise(resolve => {
      GM_xmlhttpRequest({
        method,
        url: `${API_ORIGIN}${path}`,
        headers,
        data: body === null ? undefined : JSON.stringify(body),
        timeout: method === 'GET' ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS,
        // The backend uses no cookies; never send any.
        anonymous: true,
        onload: res => {
          let parsed = null;
          try {
            parsed = JSON.parse(res.responseText);
          } catch {
            parsed = null;
          }
          resolve({status: res.status, body: parsed});
        },
        onerror: () => resolve({status: 0, body: null}),
        ontimeout: () => resolve({status: 0, body: null}),
      });
    });
  }

  /**
   * A same-origin request to Danbooru that carries the user's session. In
   * Firefox a content script's own fetch() goes out as the extension, which
   * Danbooru's CSRF check refuses; `content.fetch` goes out as the page.
   * @param {string} path
   * @param {!Object} init
   * @return {!Promise<!Response>}
   */
  function danbooruFetch(path, init) {
    /* global content */
    const pageFetch =
      typeof content !== 'undefined' && content && typeof content.fetch === 'function'
        ? content.fetch.bind(content)
        : fetch;
    const csrf = document.querySelector('meta[name="csrf-token"]')?.content ?? '';
    return pageFetch(`${location.origin}${path}`, {
      credentials: 'same-origin',
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-Token': csrf,
      },
    });
  }

  /**
   * @param {*} value
   * @return {boolean}
   */
  function isPostState(value) {
    return (
      value !== null &&
      typeof value === 'object' &&
      Array.isArray(value.tags) &&
      value.tags.every(
        m =>
          typeof m.tag === 'string' &&
          (m.slot === 'uploader' || m.slot === 'community') &&
          Number.isInteger(m.user_id) &&
          Number.isInteger(m.created_at),
      )
    );
  }

  /**
   * @param {*} value
   * @return {boolean}
   */
  function isId(value) {
    return Number.isInteger(value) && value > 0;
  }

  /**
   * @param {*} value
   * @return {boolean}
   */
  function isSlot(value) {
    return value === 'uploader' || value === 'community';
  }

  /**
   * @param {*} value
   * @param {function(*): boolean} check
   * @return {boolean}
   */
  function isListOf(value, check) {
    return Array.isArray(value) && value.every(v => v !== null && typeof v === 'object' && check(v));
  }

  /**
   * @param {*} value
   * @return {boolean}
   */
  function isHistory(value) {
    const change = c => typeof c.tag === 'string' && isSlot(c.slot);
    return isListOf(
      value,
      e =>
        Number.isInteger(e.user_id) &&
        e.user_id >= 0 &&
        Number.isInteger(e.from) &&
        Number.isInteger(e.to) &&
        isListOf(e.added, change) &&
        isListOf(e.removed, change) &&
        isListOf(e.converted, c => typeof c.tag === 'string' && isSlot(c.from) && isSlot(c.to)),
    );
  }

  /**
   * @param {*} value
   * @return {boolean}
   */
  function isBlock(value) {
    return (
      value !== null &&
      typeof value === 'object' &&
      typeof value.reason === 'string' &&
      (value.expires_at === null || Number.isInteger(value.expires_at))
    );
  }

  /**
   * @param {*} o
   * @return {boolean}
   */
  function isOverview(o) {
    const byUser = r => isId(r.user_id);
    return (
      o !== null &&
      typeof o === 'object' &&
      typeof o.frozen === 'boolean' &&
      isListOf(o.daily, () => true) &&
      isListOf(o.auth, () => true) &&
      isListOf(o.top_writers, byUser) &&
      isListOf(o.top_removers, byUser) &&
      isListOf(o.busiest_posts, r => isId(r.post_id)) &&
      isListOf(o.blocks, b => isId(b.user_id) && isId(b.created_by) && isBlock(b))
    );
  }

  /**
   * @param {*} u
   * @return {boolean}
   */
  function isUserDetail(u) {
    return (
      u !== null &&
      typeof u === 'object' &&
      u.counts !== null &&
      typeof u.counts === 'object' &&
      (u.block === null || isBlock(u.block)) &&
      isListOf(
        u.recent,
        e => isId(e.post_id) && Number.isInteger(e.created_at) && typeof e.tag === 'string' && isSlot(e.slot),
      )
    );
  }

  const UNREADABLE = 'The answer could not be read.';

  // ---------------------------------------------------------------------
  // Small pieces of UI

  /**
   * @param {number} seconds
   * @return {string} YYYY-MM-DD in UTC.
   */
  function formatDate(seconds) {
    const date = new Date(seconds * 1000);
    return Number.isInteger(seconds) && !isNaN(date) ? date.toISOString().slice(0, 10) : 'an unknown date';
  }

  /**
   * @param {number} ms
   * @return {string}
   */
  function formatWait(ms) {
    const minutes = Math.ceil(ms / 60000);
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
    const hours = Math.ceil(minutes / 60);
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }

  /**
   * @param {string} name A key of ICONS.
   * @return {!Element}
   */
  function svgIcon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  /**
   * A button that answers the user's clicks only, not clicks made by
   * another script in the page.
   * @param {string} label
   * @param {function()} onClick
   * @param {{disabled: (boolean|undefined), danger: (boolean|undefined)}=} opts
   * @return {!Element}
   */
  function textButton(label, onClick, opts = {}) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = opts.danger
      ? 'button-outline-danger button-xs'
      : 'button-outline-primary button-xs';
    button.textContent = label;
    button.disabled = Boolean(opts.disabled);
    button.addEventListener('click', event => {
      if (event.isTrusted) onClick();
    });
    return button;
  }

  let toastTimer = 0;

  /** @param {string} text */
  function toast(text) {
    document.querySelector('.hit-toast')?.remove();
    const box = document.createElement('div');
    box.className = 'hit-toast';
    box.setAttribute('role', 'status');
    box.textContent = text;
    document.body.append(box);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.remove(), TOAST_MS);
  }

  // ---------------------------------------------------------------------
  // Verification

  const VERIFY_MESSAGES = {
    not_logged_in: 'Danbooru refused to send the DMail. Check that you are logged in and that your account can send DMails.',
    dmail_limit: 'Danbooru\'s DMail limit was reached. Try again in a few minutes.',
    dmail_failed: 'The DMail could not be sent. Try again later.',
    danbooru_unavailable: 'The server could not reach Danbooru. Try again later.',
    no_answer: 'The server did not answer. Try again later.',
    challenge_expired: 'The code expired before it was checked. Start again.',
    invalid_challenge: 'The code was not valid. Start again.',
    dmail_rejected: 'The DMail did not match (dmail_rejected). Please report this in the forum thread.',
    too_many_attempts: 'Too many attempts. Try again later.',
    not_configured: 'The server is not set up yet. Try again later.',
  };

  /**
   * @param {!Object} body An error answer from /v1/auth/verify.
   * @return {string}
   */
  function verifyMessage(body) {
    if (body.error === 'account_too_new') {
      const rule = 'Accounts can mark tags seven days after sign-up.';
      return Number.isInteger(body.eligible_at) ? `${rule} Yours can from ${formatDate(body.eligible_at)}.` : rule;
    }
    if (body.error === 'blocked') {
      if (!isBlock(body)) return 'Your account is blocked from marking tags.';
      const until = Number.isInteger(body.expires_at) ? `until ${formatDate(body.expires_at)}` : 'until lifted';
      return `Your account is blocked from marking tags (${body.reason}), ${until}.`;
    }
    return VERIFY_MESSAGES[body.error] ?? `Verification failed (${body.error}).`;
  }

  /**
   * Sends the DMail, has the backend check it, then deletes it.
   * @param {number} userId
   * @param {function(string)} progress
   * @return {!Promise<{token: ?string, error: ?string}>}
   */
  async function runVerification(userId, progress) {
    progress('Getting a one-time code…');
    const challenge = await api('POST', '/v1/auth/challenge', {user_id: userId});
    if (challenge.status !== 200) {
      return {token: null, error: verifyMessage(challenge.body ?? {error: 'no_answer'})};
    }
    const code = challenge.body?.challenge;
    if (typeof code !== 'string' || !CODE_PATTERN.test(code)) {
      return {token: null, error: VERIFY_MESSAGES.invalid_challenge};
    }

    progress('Sending the DMail to yourself…');
    recordAttempt();
    let dmail;
    try {
      const res = await danbooruFetch('/dmails.json', {
        method: 'POST',
        body: JSON.stringify({
          dmail: {
            to_id: userId,
            title: 'Highlight Important Tags verification',
            body:
              'This DMail verifies your account for the Highlight Important Tags ' +
              'userscript. It is moved to your deleted DMails right after the check.\n\n' +
              `hit-verify:${code}`,
          },
        }),
      });
      if (res.status === 429) return {token: null, error: VERIFY_MESSAGES.dmail_limit};
      if (res.status === 401 || res.status === 403 || res.redirected) {
        return {token: null, error: VERIFY_MESSAGES.not_logged_in};
      }
      dmail = res.ok ? await res.json() : null;
    } catch {
      dmail = null;
    }
    if (!dmail || !Number.isInteger(dmail.id) || typeof dmail.key !== 'string') {
      return {token: null, error: VERIFY_MESSAGES.dmail_failed};
    }

    try {
      progress('Checking the DMail…');
      const request = {challenge: code, dmail_id: dmail.id, dmail_key: dmail.key};
      let answer = await api('POST', '/v1/auth/verify', request);
      for (const wait of VERIFY_RETRY_MS) {
        if (answer.status !== 0 && answer.status !== 502) break;
        progress('Danbooru is slow to answer, trying again…');
        await new Promise(r => setTimeout(r, wait));
        answer = await api('POST', '/v1/auth/verify', request);
      }
      if (answer.status === 200) {
        const {token, role, expires_at: expiresAt} = answer.body ?? {};
        if (typeof token !== 'string' || !Number.isInteger(expiresAt) || (role !== 'admin' && role !== 'user')) {
          return {token: null, error: UNREADABLE};
        }
        GM_setValue(tokenKey(userId), {token, role, expires_at: expiresAt, verified_at: Date.now()});
        return {token, error: null};
      }
      return {token: null, error: verifyMessage(answer.body ?? {error: 'no_answer'})};
    } finally {
      // The DMail goes whether or not the check passed, even if the tab
      // closes now.
      danbooruFetch(`/dmails/${dmail.id}.json`, {
        method: 'PUT',
        body: JSON.stringify({dmail: {is_deleted: true}}),
        keepalive: true,
      }).catch(() => {});
    }
  }

  /**
   * Asks the user to verify, then runs it. Resolves the token, or null if
   * the user closed the dialog or it failed.
   * @param {number} userId
   * @return {!Promise<?string>}
   */
  function verifyDialog(userId) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'hit-dialog';
      dialog.setAttribute('aria-labelledby', 'hit-dialog-title');

      const title = document.createElement('h2');
      title.id = 'hit-dialog-title';
      title.textContent = 'Verify your Danbooru account';
      const what = document.createElement('p');
      what.textContent =
        'To mark tags, Highlight Important Tags needs to know which account ' +
        'you are. It sends a DMail from your account to yourself with a ' +
        'one-time code, has its server check it, and right away moves it to ' +
        'your deleted DMails. If you get emails for new DMails, Danbooru also ' +
        'emails you a copy.';
      const not = document.createElement('p');
      not.textContent =
        'The server gets the code and nothing else: no password, no API key, ' +
        'no cookie. You stay verified in this browser for 90 days.';
      const status = document.createElement('p');
      status.className = 'hit-status';
      status.setAttribute('role', 'status');
      const actions = document.createElement('div');
      actions.className = 'hit-actions';

      let token = null;
      const close = textButton('Cancel', () => dialog.close());
      const start = document.createElement('button');
      start.type = 'button';
      start.className = 'button-primary button-sm';
      start.textContent = 'Send the DMail and verify';
      actions.append(close, start);
      dialog.append(title, what, not, status, actions);

      const wait = attemptWait();
      if (wait > 0) {
        status.textContent = `You have tried several times already. Try again in ${formatWait(wait)}.`;
        status.classList.add('hit-error');
        start.remove();
      }

      /** @type {?Promise<{token: ?string, error: ?string}>} */
      let running = null;
      start.addEventListener('click', async event => {
        // Only the user's own click, not one made by another script.
        if (!event.isTrusted) return;
        start.disabled = true;
        close.disabled = true;
        status.classList.remove('hit-error');
        running = runVerification(userId, text => {
          status.textContent = text;
        });
        const result = await running;
        running = null;
        // Closed by the browser while running: the close handler has it.
        if (!dialog.open) return;
        close.disabled = false;
        if (result.token) {
          token = result.token;
          dialog.close();
          return;
        }
        status.textContent = result.error;
        status.classList.add('hit-error');
        const left = attemptWait();
        if (left > 0) start.remove();
        else start.disabled = false;
        start.textContent = 'Try again';
      });

      // Esc or a back gesture would drop the change while the DMail is out.
      dialog.addEventListener('cancel', event => {
        if (running !== null) event.preventDefault();
      });
      dialog.addEventListener('close', () => {
        dialog.remove();
        if (running === null) {
          resolve(token);
          return;
        }
        // A second Esc cannot be stopped: the run still decides, and its
        // error has no dialog left to show it.
        running.then(result => {
          if (result.error) toast(result.error);
          resolve(result.token);
        });
      });
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  /** @type {?Promise<?string>} The verification every caller waits on. */
  let verifying = null;

  /**
   * One verification at a time: requests refused together share it.
   * @param {number} userId
   * @return {!Promise<?string>}
   */
  function verify(userId) {
    verifying ??= verifyDialog(userId).finally(() => {
      verifying = null;
    });
    return verifying;
  }

  /**
   * @param {number} userId
   * @return {!Promise<?string>}
   */
  async function getToken(userId) {
    return storedToken(userId) ?? verify(userId);
  }

  // ---------------------------------------------------------------------
  // Writing

  /**
   * Shows what a refused write means.
   * @param {!ApiResult} res
   */
  function explain(res) {
    const body = res.body ?? {};
    if (res.status === 0) {
      toast('The server did not answer. Try again.');
    } else if (body.error === 'rate_limited' && Number.isInteger(body.retry_after)) {
      toast(`${body.message} (${formatWait(body.retry_after * 1000)})`);
    } else if (body.error === 'blocked' && isBlock(body)) {
      page.blocked = {reason: body.reason, expires_at: body.expires_at};
      toast(verifyMessage(body));
    } else {
      toast(body.message ?? `The change failed (${res.status}).`);
    }
  }

  /**
   * A request with the user's token. On 401 the user verifies again, once.
   * Admin requests verify first when the token is too old. A token that is
   * still good for marking is kept until a new one replaces it; a refused
   * one is dropped only if it is still the stored one, not a newer one.
   * @param {number} userId
   * @param {string} method
   * @param {string} path
   * @param {?Object=} body
   * @param {boolean=} admin
   * @return {!Promise<?ApiResult>} null if the user did not verify.
   */
  async function authed(userId, method, path, body = null, admin = false) {
    let token = await (admin && !hasFreshAdminToken(userId) ? verify(userId) : getToken(userId));
    if (token === null) return null;
    let res = await api(method, path, body, token);
    if (res.status === 401) {
      if (res.body?.error === 'fresh_token_required') {
        token = await verify(userId);
      } else {
        if (GM_getValue(tokenKey(userId), null)?.token === token) dropToken(userId);
        token = await getToken(userId);
      }
      if (token === null) return null;
      res = await api(method, path, body, token);
    }
    return res;
  }

  /**
   * Sends one write and redraws from the answer.
   * @param {string} tag The row to show as busy.
   * @param {!Object} body
   * @param {boolean=} admin An admin power is needed (another user's
   *     uploader mark).
   */
  async function write(tag, body, admin = false) {
    const userId = page.viewerId;
    if (userId === null || page.busy.has(tag)) return;
    page.menu = null;
    page.busy.add(tag);
    render();
    try {
      const res = await authed(userId, 'POST', `/v1/posts/${page.postId}/tags`, body, admin);
      if (res === null) return;
      if (res.status === 200 && isPostState(res.body)) {
        page.state = res.body;
      } else if (res.status === 0) {
        // The change may have happened all the same; show what the server has.
        const fresh = await api('GET', `/v1/posts/${page.postId}`);
        if (fresh.status === 200 && isPostState(fresh.body)) {
          page.state = fresh.body;
          toast('The server did not answer in time. The marks shown are as it has them now.');
        } else {
          explain(res);
        }
      } else {
        if (isPostState(res.body?.state)) page.state = res.body.state;
        explain(res);
      }
    } finally {
      page.busy.delete(tag);
      render();
    }
  }

  // ---------------------------------------------------------------------
  // Drawing

  /**
   * @param {!Mark} mark
   * @return {string}
   */
  function describe(mark) {
    return mark.slot === 'uploader'
      ? 'Important tag · chosen by the uploader · only the uploader can change it'
      : `Important tag · added by user #${mark.user_id} on ${formatDate(mark.created_at)}`;
  }

  /** @return {boolean} */
  function viewerIsUploader() {
    return page.viewerId !== null && page.viewerId === page.uploaderId;
  }

  /** @return {boolean} */
  function canWrite() {
    return page.viewerId !== null && page.blocked === null;
  }

  /**
   * Counts and asleep marks, from the state and the tags on the page.
   * @param {!Set<string>} onPage
   */
  function summary(onPage) {
    const tags = page.state.tags;
    const uploader = tags.filter(m => m.slot === 'uploader');
    return {
      uploaderHeld: uploader.length,
      // The server prunes community marks whose tag left the post before it counts.
      communityHeld: tags.filter(m => m.slot === 'community' && onPage.has(m.tag)).length,
      asleep: uploader.filter(m => !onPage.has(m.tag)),
      limits: page.state.limits ?? {uploader: 3, community: 7},
    };
  }

  /**
   * What clicking an unmarked or marked tag does.
   * @param {string} tag
   * @param {?Mark} mark
   * @param {!Object} counts From summary().
   */
  function onIconClick(tag, mark, counts) {
    // A stray click or tap would remove someone's mark at once.
    if (!page.editing) {
      toast('To change marks, turn on "Mark tags" at the top of the tag list.');
      return undefined;
    }
    if (!mark) {
      if (!viewerIsUploader()) return write(tag, {op: 'add', tag, slot: 'community'});
      if (counts.uploaderHeld < counts.limits.uploader) {
        return write(tag, {op: 'add', tag, slot: 'uploader'});
      }
      if (counts.asleep.length > 0) {
        page.menu = page.menu === tag ? null : tag;
        return render();
      }
      return write(tag, {op: 'add', tag, slot: 'community'});
    }
    if (viewerIsUploader() || (mark.slot === 'uploader' && isAdmin(page.viewerId))) {
      page.menu = page.menu === tag ? null : tag;
      return render();
    }
    if (mark.slot === 'community') return write(tag, {op: 'remove', tag});
    return undefined;
  }

  /**
   * The uploader's choices for one row.
   * @param {string} tag
   * @param {?Mark} mark
   * @param {!Object} counts
   * @return {!Element}
   */
  function menuFor(tag, mark, counts) {
    const box = document.createElement('div');
    box.className = 'hit-menu';
    if (!mark) {
      for (const sleeping of counts.asleep) {
        box.append(
          textButton(`Replace ${sleeping.tag} (asleep) with this`, () =>
            write(tag, {op: 'add', tag, slot: 'uploader', replace: sleeping.tag}),
          ),
        );
      }
      box.append(textButton('Mark as a community tag', () => write(tag, {op: 'add', tag, slot: 'community'})));
      return box;
    }
    if (!viewerIsUploader()) {
      // An admin on another user's uploader mark.
      box.append(
        textButton('Remove (admin)', () => write(tag, {op: 'remove', tag}, true), {danger: true}),
      );
      return box;
    }
    let why = null;
    if (mark.slot === 'community') {
      const full = counts.uploaderHeld >= counts.limits.uploader;
      if (full) {
        why =
          counts.asleep.length > 0
            ? 'Release an asleep uploader mark first.'
            : `Uploader slots are full (${counts.uploaderHeld} of ${counts.limits.uploader}).`;
      }
      box.append(
        textButton('Make it an uploader mark', () => write(tag, {op: 'move', tag, slot: 'uploader'}), {
          disabled: full,
        }),
      );
    } else {
      const full = counts.communityHeld >= counts.limits.community;
      if (full) {
        why = `Community slots are full (${counts.communityHeld} of ${counts.limits.community}).`;
      }
      box.append(
        textButton('Make it a community mark', () => write(tag, {op: 'move', tag, slot: 'community'}), {
          disabled: full,
        }),
      );
    }
    box.append(textButton('Remove', () => write(tag, {op: 'remove', tag}), {danger: true}));
    if (why) {
      const note = document.createElement('span');
      note.className = 'hit-note';
      note.textContent = why;
      box.append(note);
    }
    return box;
  }

  /**
   * The icon or button at the end of one row.
   * @param {string} tag
   * @param {?Mark} mark
   * @param {!Object} counts
   * @return {?Element}
   */
  function control(tag, mark, counts) {
    const uploader = viewerIsUploader();
    const actionable =
      canWrite() &&
      (!mark || mark.slot === 'community' || uploader || isAdmin(page.viewerId));
    if (!mark && !actionable) return null;

    let iconName;
    let label;
    if (mark) {
      iconName = mark.slot === 'uploader' ? 'lock' : 'star';
      label = describe(mark);
      if (actionable && page.editing) {
        label +=
          uploader || mark.slot === 'uploader' ? ' · click for options' : ' · click to remove';
      }
    } else if (uploader && counts.uploaderHeld < counts.limits.uploader) {
      iconName = 'lockOutline';
      label = 'Mark as important (uploader)';
    } else {
      iconName = 'starOutline';
      label = 'Mark as important';
    }

    const el = document.createElement(actionable ? 'button' : 'span');
    el.className = mark ? 'hit-icon' : 'hit-icon hit-add';
    el.title = label;
    el.setAttribute('aria-label', `${tag}: ${label}`);
    el.append(svgIcon(iconName));
    if (actionable) {
      el.type = 'button';
      el.setAttribute('aria-expanded', String(page.menu === tag));
      el.addEventListener('click', () => onIconClick(tag, mark, counts));
    } else {
      el.setAttribute('role', 'img');
    }
    return el;
  }

  /**
   * Fits each icon to its row's first line: rows whose text runs into the
   * icon get .hit-tight, so the icon there shows only on hover instead of
   * covering the end of the tag; the others get the length of the dashed
   * line between the tag and the icon (drawn on phones).
   */
  function fitIcons() {
    for (const li of document.querySelectorAll('#tag-list li[data-tag-name]')) {
      const icon = li.querySelector(':scope > .hit-icon');
      const text = li.querySelector('a.search-tag')?.parentElement;
      if (!icon || !text) {
        li.classList.remove('hit-tight');
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(text);
      const rects = [...range.getClientRects()].filter(r => r.width > 0);
      if (rects.length === 0) continue;
      const firstTop = Math.min(...rects.map(r => r.top));
      const firstLineEnd = Math.max(
        ...rects.filter(r => r.top < firstTop + 4).map(r => r.right),
      );
      const iconStart = icon.getBoundingClientRect().left;
      li.classList.toggle('hit-tight', firstLineEnd > iconStart - 2);
      const lead = iconStart - firstLineEnd - 2 * LEAD_GAP_PX;
      icon.style.setProperty('--hit-lead', `${lead >= LEAD_MIN_PX ? lead : 0}px`);
    }
  }

  /**
   * The "Mark tags" / "Done" switch, at the right end of the first heading
   * shown in the tag list.
   * @param {!Element} tagList
   */
  function modeSwitch(tagList) {
    const headings = [...tagList.querySelectorAll('h3')];
    const heading = headings.find(h => h.offsetParent !== null) ?? headings[0];
    if (heading === undefined) return;
    tagList.querySelector('.hit-mode')?.remove();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'hit-mode';
    button.setAttribute('aria-pressed', String(page.editing));
    if (!page.editing) button.append(svgIcon('starOutline'));
    button.append(page.editing ? 'Done' : 'Mark tags');
    button.addEventListener('click', () => {
      page.editing = !page.editing;
      if (!page.editing) page.menu = null;
      render();
    });
    heading.classList.add('hit-mode-host');
    heading.append(button);
  }

  /**
   * Puts the switch into another heading when its own is hidden or removed:
   * GroupingTags does both when it lists the tags by group. Without the
   * switch no tag could be marked.
   * @param {!Element} tagList
   */
  function keepModeSwitch(tagList) {
    new MutationObserver(() => {
      if (page.state === null || !canWrite()) return;
      const isShown = e => e !== null && e.offsetParent !== null;
      if (isShown(tagList.querySelector('.hit-mode'))) return;
      if ([...tagList.querySelectorAll('h3')].some(isShown)) modeSwitch(tagList);
    }).observe(tagList, {childList: true, subtree: true, attributeFilter: ['class']});
  }

  /** Removes everything a previous render added. */
  function clear() {
    document
      .querySelectorAll('.hit-icon, .hit-menu, .hit-asleep, .hit-mode')
      .forEach(e => e.remove());
    document
      .querySelectorAll('li.hit-uploader, li.hit-community, li.hit-open, li.hit-busy, li.hit-tight')
      .forEach(li =>
        li.classList.remove('hit-uploader', 'hit-community', 'hit-open', 'hit-busy', 'hit-tight'),
      );
  }

  /**
   * The uploader's own marks whose tag is not on the post, shown to the
   * uploader only, each with a button to release it.
   * @param {!Array<!Mark>} asleep
   * @return {!Element}
   */
  function asleepNotice(asleep) {
    const box = document.createElement('div');
    box.className = 'hit-asleep';
    box.append('Your important tags that are not on this post now:');
    for (const mark of asleep) {
      const code = document.createElement('code');
      code.textContent = mark.tag;
      box.append(code);
      if (canWrite()) {
        box.append(
          textButton('Release', () => write(mark.tag, {op: 'remove', tag: mark.tag}), {
            disabled: page.busy.has(mark.tag),
          }),
        );
      }
    }
    return box;
  }

  /** Draws page.state. Safe to call any number of times. */
  function render() {
    const tagList = document.getElementById('tag-list');
    if (tagList === null || page.state === null) return;
    clear();

    const rows = [...tagList.querySelectorAll('li[data-tag-name]')];
    const onPage = new Set(rows.map(li => li.dataset.tagName));
    const marks = new Map(page.state.tags.map(m => [m.tag, m]));
    const counts = summary(onPage);

    for (const li of rows) {
      const tag = li.dataset.tagName;
      const mark = marks.get(tag) ?? null;
      if (mark) li.classList.add(mark.slot === 'uploader' ? 'hit-uploader' : 'hit-community');
      if (page.busy.has(tag)) li.classList.add('hit-busy');
      const el = control(tag, mark, counts);
      if (el) li.append(el);
      if (page.menu === tag) {
        li.classList.add('hit-open');
        li.append(menuFor(tag, mark, counts));
      }
    }

    if (viewerIsUploader() && counts.asleep.length > 0) {
      tagList.prepend(asleepNotice(counts.asleep));
    }
    tagList.classList.toggle('hit-editing', page.editing);
    if (canWrite()) modeSwitch(tagList);
    fitIcons();
  }

  // ---------------------------------------------------------------------
  // History and admin tools

  /**
   * @param {number} seconds
   * @return {string} Local date and time, in English like the rest.
   */
  function formatTime(seconds) {
    const date = new Date(seconds * 1000);
    return Number.isInteger(seconds) && !isNaN(date)
      ? date.toLocaleString('en-US', {dateStyle: 'medium', timeStyle: 'short'})
      : 'an unknown time';
  }

  /**
   * @param {string} tag
   * @param {string} slot
   * @param {boolean=} gone
   * @return {!Element}
   */
  function change(tag, slot, gone = false) {
    const span = document.createElement('span');
    span.className = `hit-change hit-kind-${slot}${gone ? ' hit-gone' : ''}`;
    span.title = slot === 'uploader' ? 'uploader mark' : 'community mark';
    const wiki = document.createElement('a');
    // Danbooru reads a title of digits as a wiki page's id unless it has a ~.
    wiki.href = `/wiki_pages/${/^\d+$/.test(tag) ? '~' : ''}${encodeURIComponent(tag)}`;
    wiki.textContent = tag.replace(/_/g, ' ');
    span.append(svgIcon(slot === 'uploader' ? 'lock' : 'star'), wiki);
    return span;
  }

  /** Ids in one request to Danbooru's user search. */
  const NAME_BATCH = 100;
  /** Users Danbooru has answered for on this page, by id. @type {!Map<number, !Object>} */
  const knownUsers = new Map();
  /** Links that still show an id, by user id. @type {!Map<number, !Array<!Element>>} */
  let unnamed = new Map();

  /**
   * Shows a user as Danbooru does: the name with spaces, in the level's colour.
   * @param {!Element} a
   * @param {!Object} user
   */
  function showName(a, user) {
    a.textContent = user.name.replace(/([^_])_+(?=[^_])/g, '$1 ');
    const level = user.level_string.toLowerCase();
    if (/^[a-z]+$/.test(level)) a.classList.add(`user-${level}`);
  }

  /**
   * Asks Danbooru for the users behind the links made since the last call.
   * A link whose user it does not answer for keeps its id.
   */
  async function nameLinks() {
    const asked = unnamed;
    unnamed = new Map();
    const ids = [...asked.keys()];
    for (let i = 0; i < ids.length; i += NAME_BATCH) {
      const batch = ids.slice(i, i + NAME_BATCH);
      const query = new URLSearchParams({
        'search[id]': batch.join(','),
        only: 'id,name,level_string',
        limit: String(batch.length),
      });
      try {
        const res = await danbooruFetch(`/users.json?${query}`, {});
        const users = res.ok ? await res.json() : null;
        if (!Array.isArray(users)) continue;
        for (const user of users) {
          const wanted =
            Number.isInteger(user?.id) && typeof user.name === 'string' && user.name !== '' &&
            typeof user.level_string === 'string' && asked.has(user.id);
          if (!wanted) continue;
          knownUsers.set(user.id, user);
          for (const a of asked.get(user.id)) showName(a, user);
        }
      } catch {
        // The ids stay.
      }
    }
  }

  /**
   * A link to a user. It shows the id until Danbooru gives the name; links
   * made in the same turn are asked for together.
   * @param {number} userId
   * @return {!Element}
   */
  function userLink(userId) {
    if (userId === 0) {
      const span = document.createElement('span');
      span.textContent = 'cleanup';
      return span;
    }
    const a = document.createElement('a');
    a.href = `/users/${userId}`;
    a.textContent = `user #${userId}`;
    const user = knownUsers.get(userId);
    if (user) {
      showName(a, user);
    } else {
      if (unnamed.size === 0) setTimeout(nameLinks, 0);
      unnamed.set(userId, [...(unnamed.get(userId) ?? []), a]);
    }
    return a;
  }

  /**
   * An empty dialog with a title and a Close button.
   * @param {string} titleText
   * @param {string=} extraClass
   * @return {{dialog: !Element, body: !Element}}
   */
  function openDialog(titleText, extraClass = '') {
    const dialog = document.createElement('dialog');
    dialog.className = `hit-dialog ${extraClass}`.trim();
    const title = document.createElement('h2');
    title.textContent = titleText;
    const body = document.createElement('div');
    const actions = document.createElement('div');
    actions.className = 'hit-actions';
    actions.append(textButton('Close', () => dialog.close()));
    dialog.append(title, body, actions);
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    return {dialog, body};
  }

  /**
   * @param {!ApiResult} res
   * @return {string}
   */
  function adminError(res) {
    if (res.status === 0) return 'The server did not answer. Try again.';
    if (res.status === 404) return 'The server does not have this yet. Deploy the latest backend.';
    if (res.body?.error === 'not_admin') return 'Your account is not an admin.';
    if (res.body?.error === 'cannot_block_admin') return 'Admins cannot be blocked.';
    return res.body?.message ?? `The request failed (${res.body?.error ?? res.status}).`;
  }

  /**
   * A small form to block a user, shown inside `container`.
   * @param {number} adminId
   * @param {number} userId
   * @param {!Element} container
   */
  function blockForm(adminId, userId, container) {
    container.querySelector('.hit-form')?.remove();
    const form = document.createElement('form');
    form.className = 'hit-form';
    const reason = document.createElement('input');
    reason.type = 'text';
    reason.id = `hit-block-reason-${userId}`;
    reason.placeholder = 'Reason, shown to the user';
    reason.maxLength = 200;
    reason.required = true;
    reason.setAttribute('aria-label', 'Reason');
    const days = document.createElement('select');
    days.id = `hit-block-days-${userId}`;
    days.setAttribute('aria-label', 'Duration');
    for (const [value, label] of [['1', '1 day'], ['7', '7 days'], ['30', '30 days'], ['', 'Until lifted']]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      days.append(option);
    }
    days.value = '7';
    const status = document.createElement('span');
    status.className = 'hit-note';
    const onBlock = async () => {
      if (submit.disabled || !form.reportValidity()) return;
      submit.disabled = true;
      const body = {user_id: userId, reason: reason.value.trim()};
      if (days.value) body.days = Number(days.value);
      const res = await authed(adminId, 'POST', '/v1/admin/blocks', body, true);
      submit.disabled = false;
      if (res === null) return;
      status.textContent =
        res.status === 200
          ? `Blocked ${Number.isInteger(res.body?.expires_at) ? `until ${formatDate(res.body.expires_at)}` : 'until lifted'}.`
          : adminError(res);
      if (res.status === 200) submit.disabled = true;
    };
    // A plain button and the Enter key, not a submit: another script's
    // requestSubmit() makes a submit event that counts as trusted.
    const submit = textButton(`Block user #${userId}`, onBlock);
    submit.className = 'button-danger button-xs';
    reason.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || !event.isTrusted) return;
      event.preventDefault();
      onBlock();
    });
    form.addEventListener('submit', event => event.preventDefault());
    form.append(reason, days, submit, status);
    container.append(form);
    reason.focus();
  }

  /**
   * Previews, then applies, a revert of a user's changes since a time.
   * @param {number} adminId
   * @param {number} userId
   * @param {number} since Unix seconds.
   * @param {!Element} container
   */
  async function revertFlow(adminId, userId, since, container) {
    container.querySelector('.hit-form')?.remove();
    const box = document.createElement('div');
    box.className = 'hit-form';
    const status = document.createElement('span');
    status.className = 'hit-note';
    status.textContent = 'Working out what would change…';
    box.append(status);
    container.append(box);

    const preview = await authed(
      adminId, 'POST', '/v1/admin/reverts', {user_id: userId, since, dry_run: true}, true,
    );
    if (preview === null) return box.remove();
    if (preview.status !== 200) {
      status.textContent = adminError(preview);
      return undefined;
    }
    const items = preview.body?.items;
    const skipped = preview.body?.skipped;
    if (!isListOf(items, i => isId(i.post_id)) || !Number.isInteger(skipped)) {
      status.textContent = UNREADABLE;
      return undefined;
    }
    if (items.length === 0) {
      status.textContent = `Nothing to revert since ${formatTime(since)}${skipped ? ` (${skipped} changed by others since)` : ''}.`;
      return undefined;
    }
    status.textContent =
      `${items.length} tag${items.length === 1 ? '' : 's'} on ` +
      `${new Set(items.map(i => i.post_id)).size} post(s) would go back to how they were before ` +
      `${formatTime(since)}${skipped ? `; ${skipped} changed by others since are left alone` : ''}.`;
    const go = textButton(`Revert user #${userId}`, async () => {
      go.disabled = true;
      const counts = {reverted: 0, slots_full: 0, changed_since: 0};
      /**
       * Applies the plan piece by piece.
       * @return {!Promise<boolean>} Whether it got to the end.
       */
      const run = async () => {
        let cursor = 0;
        do {
          const res = await authed(
            adminId, 'POST', '/v1/admin/reverts', {user_id: userId, since, cursor}, true,
          );
          if (res === null || res.status !== 200) {
            status.textContent = res === null ? 'Stopped.' : adminError(res);
            return false;
          }
          if (isListOf(res.body?.items, i => i.outcome in counts)) {
            res.body.items.forEach(i => counts[i.outcome]++);
          }
          cursor = res.body?.cursor;
          // Anything but a number or null would never end the loop.
          if (cursor !== null && !Number.isInteger(cursor)) {
            status.textContent = `${UNREADABLE} Stopped after ${counts.reverted}.`;
            return false;
          }
          status.textContent = `Reverted ${counts.reverted} so far…`;
        } while (cursor !== null);
        return true;
      };
      if (!(await run())) return;
      // A later piece may have freed the slots an earlier one needed.
      if (counts.slots_full > 0) {
        counts.slots_full = 0;
        if (!(await run())) return;
      }
      status.textContent =
        `Reverted ${counts.reverted}.` +
        (counts.slots_full ? ` ${counts.slots_full} did not fit their slots any more.` : '') +
        (counts.changed_since ? ` ${counts.changed_since} had changed meanwhile.` : '');
    }, {danger: true});
    box.append(go);
    return undefined;
  }

  /**
   * Block and revert buttons for one user, for admins.
   * @param {number} adminId
   * @param {number} userId
   * @param {number} since Default start of a revert.
   * @return {!Element}
   */
  function adminRow(adminId, userId, since) {
    const row = document.createElement('div');
    row.className = 'hit-admin-row';
    row.append(
      textButton('Block…', () => blockForm(adminId, userId, row), {danger: true}),
      textButton(`Revert since ${formatTime(since)}…`, () => revertFlow(adminId, userId, since, row)),
    );
    return row;
  }

  /** Opens the post's history of marks. */
  async function historyDialog() {
    const {body} = openDialog('Important tags history', 'hit-history');
    const status = document.createElement('p');
    status.className = 'hit-status';
    status.textContent = 'Loading…';
    body.append(status);

    const res = await api('GET', `/v1/posts/${page.postId}/history`);
    if (res.status !== 200 || !isHistory(res.body)) {
      status.textContent = 'The history could not be loaded. Try again later.';
      return;
    }
    if (res.body.length === 0) {
      status.textContent = 'No tags on this post have been marked yet.';
      return;
    }
    status.textContent =
      'Changes by one user within an hour are shown together, as their net result.';
    const admin = isAdmin(page.viewerId) ? page.viewerId : null;
    const list = document.createElement('ul');
    list.className = 'hit-history-list';
    for (const entry of res.body) {
      const li = document.createElement('li');
      const when = document.createElement('div');
      when.className = 'hit-when';
      when.append(userLink(entry.user_id), ` · ${formatTime(entry.from)}`);
      if (entry.to !== entry.from) when.append(` – ${formatTime(entry.to)}`);
      const what = document.createElement('div');
      for (const a of entry.added) what.append(change(a.tag, a.slot));
      for (const r of entry.removed) what.append(change(r.tag, r.slot, true));
      for (const c of entry.converted) {
        what.append(change(c.tag, c.to), `(was ${c.from === 'uploader' ? 'uploader' : 'community'}) `);
      }
      li.append(when, what);
      if (admin !== null && entry.user_id !== 0 && entry.user_id !== admin) {
        li.append(adminRow(admin, entry.user_id, entry.from));
      }
      list.append(li);
    }
    body.append(list);
  }

  /** Adds "Important tags" to the sidebar's History links. */
  function historyLink() {
    const list = document.querySelector('#post-history ul');
    if (list === null || document.getElementById('post-history-important-tags')) return;
    const li = document.createElement('li');
    li.id = 'post-history-important-tags';
    const a = document.createElement('a');
    a.href = '#';
    a.textContent = 'Important tags';
    a.addEventListener('click', event => {
      event.preventDefault();
      historyDialog();
    });
    li.append(a);
    list.append(li);
  }

  // ---------------------------------------------------------------------
  // Admin page at /important_tags, drawn over Danbooru's 404 page

  /**
   * @param {!Array<string>} headings
   * @param {!Array<!Array<(string|number|!Node)>>} rows
   * @return {!Element}
   */
  function table(headings, rows) {
    const wrap = document.createElement('div');
    wrap.className = 'hit-scroll';
    const t = document.createElement('table');
    const head = t.createTHead().insertRow();
    for (const h of headings) {
      const th = document.createElement('th');
      th.textContent = h;
      head.append(th);
    }
    const tbody = t.createTBody();
    for (const row of rows) {
      const tr = tbody.insertRow();
      for (const cell of row) tr.insertCell().append(cell);
    }
    wrap.append(t);
    return wrap;
  }

  /**
   * @param {string} text
   * @return {!Element}
   */
  function heading(text) {
    const h = document.createElement('h2');
    h.textContent = text;
    return h;
  }

  /**
   * One user's counts, recent changes and the admin actions.
   * @param {number} adminId
   * @param {number} userId
   * @param {!Element} target
   */
  async function showUser(adminId, userId, target) {
    target.textContent = 'Loading…';
    const res = await authed(adminId, 'GET', `/v1/admin/users/${userId}`, null, true);
    target.textContent = '';
    if (res === null) return;
    if (res.status !== 200) {
      target.textContent = adminError(res);
      return;
    }
    if (!isUserDetail(res.body)) {
      target.textContent = UNREADABLE;
      return;
    }
    const u = res.body;
    const title = document.createElement('h2');
    title.append('User ', userLink(userId));
    const counts = document.createElement('p');
    counts.textContent =
      `${u.counts.events ?? 0} changes (${u.counts.events_7d ?? 0} in 7 days): ` +
      `${u.counts.adds ?? 0} adds, ${u.counts.removes ?? 0} removals, ` +
      `${u.counts.others_removed ?? 0} of other users' marks removed.`;
    target.append(title, counts);
    if (u.block) {
      const blocked = document.createElement('p');
      blocked.className = 'hit-frozen';
      blocked.textContent = `Blocked: ${u.block.reason}, ${u.block.expires_at !== null ? `until ${formatDate(u.block.expires_at)}` : 'until lifted'}.`;
      target.append(blocked);
    }
    const day = Math.floor(Date.now() / 1000) - 86400;
    target.append(
      adminRow(adminId, userId, day),
      table(
        ['When', 'Post', 'Tag', 'What'],
        u.recent.map(e => {
          const post = document.createElement('a');
          post.href = `/posts/${e.post_id}`;
          post.textContent = `#${e.post_id}`;
          return [formatTime(e.created_at), post, change(e.tag, e.slot), `${e.action} (${e.cause})`];
        }),
      ),
    );
  }

  /**
   * @param {number} adminId
   * @param {!Element} root
   * @param {number} days
   */
  async function drawAdmin(adminId, root, days) {
    root.textContent = '';
    const title = document.createElement('h1');
    title.textContent = 'Important tags: admin';
    root.append(title);
    const res = await authed(adminId, 'GET', `/v1/admin/overview?days=${days}`, null, true);
    if (res === null) {
      root.append('Verify to see this page.');
      return;
    }
    if (res.status !== 200) {
      root.append(adminError(res));
      return;
    }
    if (!isOverview(res.body)) {
      root.append(UNREADABLE);
      return;
    }
    const o = res.body;

    const bar = document.createElement('div');
    bar.className = 'hit-bar';
    const state = document.createElement('span');
    if (o.frozen) {
      state.className = 'hit-frozen';
      state.textContent = 'Changes are frozen for everyone.';
    } else {
      state.textContent = 'Changes are open.';
    }
    const freeze = textButton(o.frozen ? 'Unfreeze' : 'Freeze all changes', async () => {
      freeze.disabled = true;
      const r = await authed(adminId, 'POST', '/v1/admin/freeze', {on: !o.frozen}, true);
      if (r !== null && r.status !== 200) toast(adminError(r));
      drawAdmin(adminId, root, days);
    }, {danger: !o.frozen});
    const range = document.createElement('select');
    range.id = 'hit-admin-days';
    range.setAttribute('aria-label', 'Period');
    for (const d of [7, 30, 90]) {
      const option = document.createElement('option');
      option.value = String(d);
      option.textContent = `Last ${d} days`;
      range.append(option);
    }
    range.value = String(days);
    range.addEventListener('change', () => drawAdmin(adminId, root, Number(range.value)));
    bar.append(state, freeze, range);
    root.append(bar);

    const userBox = document.createElement('div');
    const lookup = document.createElement('form');
    lookup.className = 'hit-form';
    const idInput = document.createElement('input');
    idInput.type = 'text';
    idInput.id = 'hit-admin-user';
    idInput.inputMode = 'numeric';
    idInput.placeholder = 'Danbooru user id';
    idInput.setAttribute('aria-label', 'Danbooru user id');
    const onShow = () => {
      const id = Number(idInput.value.trim().replace(/^#/, ''));
      if (Number.isInteger(id) && id > 0) showUser(adminId, id, userBox);
    };
    // No submit button, as in blockForm: requestSubmit() counts as trusted.
    idInput.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || !event.isTrusted) return;
      event.preventDefault();
      onShow();
    });
    lookup.addEventListener('submit', event => event.preventDefault());
    lookup.append(idInput, textButton('Show user', onShow));
    const userButton = userId => textButton(`#${userId}`, () => showUser(adminId, userId, userBox));

    root.append(
      heading('Blocked users'),
      o.blocks.length === 0
        ? document.createTextNode('Nobody is blocked.')
        : table(
          ['User', 'Reason', 'Until', 'By', ''],
          o.blocks.map(b => [
            userLink(b.user_id),
            b.reason,
            b.expires_at !== null ? formatDate(b.expires_at) : 'lifted by hand',
            `#${b.created_by}`,
            textButton('Unblock', async () => {
              const r = await authed(adminId, 'DELETE', `/v1/admin/blocks/${b.user_id}`, null, true);
              if (r !== null && r.status !== 200) toast(adminError(r));
              drawAdmin(adminId, root, days);
            }),
          ]),
        ),
      heading('Look up a user'),
      lookup,
      userBox,
      heading('Changes by day'),
      table(
        ['Day (UTC)', 'Added', 'Removed', "Others' removed", 'Converted'],
        o.daily.map(d => [d.day, d.adds, d.removes, d.others_removed, d.moves]),
      ),
      heading('Most changes'),
      table(['User', 'Changes'], o.top_writers.map(w => [userButton(w.user_id), w.n])),
      heading("Most removals of other users' marks"),
      table(['User', 'Removals'], o.top_removers.map(w => [userButton(w.user_id), w.n])),
      heading('Busiest posts'),
      table(
        ['Post', 'Changes'],
        o.busiest_posts.map(p => {
          const a = document.createElement('a');
          a.href = `/posts/${p.post_id}`;
          a.textContent = `#${p.post_id}`;
          return [a, p.n];
        }),
      ),
      heading('Verifications by day'),
      table(['Day (UTC)', 'Outcome', 'Count'], o.auth.map(a => [a.day, a.outcome, a.n])),
    );
  }

  /** Replaces Danbooru's 404 page at /important_tags with the admin page. */
  function adminPage() {
    const notFound = document.getElementById('a-not-found');
    if (notFound === null) return;
    const viewerId = Number(document.body.dataset.currentUserId);
    const style = document.createElement('style');
    style.textContent = GLOBAL_CSS;
    document.head.append(style);
    document.title = 'Important tags admin | Danbooru';
    const root = document.createElement('div');
    root.id = 'hit-admin';
    notFound.replaceChildren(root);

    if (!Number.isInteger(viewerId) || viewerId <= 0) {
      root.textContent = 'Log in to see this page.';
      return;
    }
    if (storedToken(viewerId) !== null && !isAdmin(viewerId)) {
      root.textContent = 'This page is for Highlight Important Tags admins.';
      return;
    }
    drawAdmin(viewerId, root, 7);
  }

  // ---------------------------------------------------------------------

  async function main() {
    if (typeof GM_xmlhttpRequest !== 'function') return;
    if (location.pathname === '/important_tags') {
      adminPage();
      return;
    }
    const data = document.body.dataset;
    const postId = Number(data.postId);
    if (!Number.isInteger(postId) || postId <= 0) return;
    if (document.getElementById('tag-list') === null || isBackingOff()) return;

    const viewerId = Number(data.currentUserId);
    page.postId = postId;
    page.uploaderId = Number(data.postUploaderId);
    page.viewerId = Number.isInteger(viewerId) && viewerId > 0 ? viewerId : null;

    const res = await api('GET', `/v1/posts/${postId}`);
    if (res.status !== 200 || !isPostState(res.body)) {
      backOff();
      return;
    }
    page.state = res.body;

    const style = document.createElement('style');
    style.textContent = GLOBAL_CSS;
    document.head.append(style);
    render();
    keepModeSwitch(document.getElementById('tag-list'));
    historyLink();

    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(fitIcons, 150);
    });
  }

  main();
})();
