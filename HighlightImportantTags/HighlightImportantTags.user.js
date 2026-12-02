// ==UserScript==
// @name         Danbooru Highlight Important Tags
// @namespace    https://github.com/AkaringoP
// @version      0.1.0
// @description  Highlights the tags marked as important on a Danbooru post: up to three chosen by the uploader and seven by other users, shared by everyone who runs the script.
// @author       AkaringoP
// @license      MIT
// @match        *://danbooru.donmai.us/posts/*
// @match        *://safebooru.donmai.us/posts/*
// @icon         https://danbooru.donmai.us/favicon.ico
// @updateURL    https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/HighlightImportantTags/HighlightImportantTags.user.js
// @downloadURL  https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/HighlightImportantTags/HighlightImportantTags.user.js
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      hit-api.akaringop.workers.dev
// @run-at       document-end
// ==/UserScript==

/**
 * @fileoverview Read side (TASK.md, Phase 2): fetches a post's marks from the
 * backend and draws them in the sidebar tag list. Marking and unmarking come
 * in Phase 3.
 */

(() => {
  'use strict';

  const API_ORIGIN = 'https://hit-api.akaringop.workers.dev';
  const TIMEOUT_MS = 8000;
  /** After a failed request, wait this long before asking again. */
  const BACKOFF_MS = 10 * 60 * 1000;
  const BACKOFF_KEY = 'hit.backoffUntil';

  /**
   * Danbooru's palette variables do not change with the theme, so each
   * theme picks its own. Danbooru resolves "auto" to a concrete theme on
   * <body> before scripts run.
   */
  const GLOBAL_CSS = `
    body {
      --hit-star-bg: var(--green-0, #e8fce9);
      --hit-star-ink: var(--green-5, #008e23);
      --hit-lock-bg: var(--yellow-1, #f7e7c3);
      --hit-lock-ink: var(--yellow-6, #705d00);
    }
    body[data-current-user-theme="dark"],
    body[data-current-user-theme="halloween_night"] {
      --hit-star-bg: var(--green-8, #003708);
      --hit-star-ink: var(--green-3, #35c64a);
      --hit-lock-bg: var(--yellow-8, #382d00);
      --hit-lock-ink: var(--yellow-2, #ead084);
    }
    #tag-list li.hit-community,
    #tag-list li.hit-uploader {
      border-radius: 3px;
    }
    #tag-list li.hit-community { background: var(--hit-star-bg); }
    #tag-list li.hit-uploader { background: var(--hit-lock-bg); }
    .hit-icon {
      display: inline-flex;
      align-items: center;
      flex: none;
      margin-left: auto;
      padding: 0 4px;
    }
    .hit-icon svg { width: 13px; height: 13px; }
    li.hit-community .hit-icon { color: var(--hit-star-ink); }
    li.hit-uploader .hit-icon { color: var(--hit-lock-ink); }
    .hit-asleep {
      margin: 0 0 8px;
      padding: 6px 8px;
      border: 1px solid var(--default-border-color, #e8e8ec);
      border-radius: 4px;
      font-size: var(--text-xs, 11px);
      line-height: 1.5;
    }
    .hit-asleep code { margin-right: 4px; }
  `;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICON_PATHS = {
    community:
      'M8 1.3l2.06 4.18 4.61.67-3.34 3.25.79 4.6L8 11.83 3.88 14l.79-4.6' +
      'L1.33 6.15l4.61-.67z',
    uploader:
      'M4.5 7V5a3.5 3.5 0 017 0v2h.5a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 ' +
      '01-1-1V8a1 1 0 011-1h.5zM6 7h4V5a2 2 0 00-4 0v2z',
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

  /** @typedef {{post_id: number, tags: !Array<!Mark>}} */
  let PostState;

  /**
   * Reads the post and the viewer from Danbooru's <body> data attributes.
   * @return {?{postId: number, uploaderId: number, viewerId: ?number}}
   */
  function readPage() {
    const data = document.body.dataset;
    const postId = Number(data.postId);
    if (!Number.isInteger(postId) || postId <= 0) return null;
    const viewerId = Number(data.currentUserId);
    return {
      postId,
      uploaderId: Number(data.postUploaderId),
      viewerId: Number.isInteger(viewerId) && viewerId > 0 ? viewerId : null,
    };
  }

  /** @return {boolean} */
  function isBackingOff() {
    return Number(GM_getValue(BACKOFF_KEY, 0)) > Date.now();
  }

  function backOff() {
    GM_setValue(BACKOFF_KEY, Date.now() + BACKOFF_MS);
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
   * Fetches the post's marks. Resolves null on any failure.
   * @param {number} postId
   * @return {!Promise<?PostState>}
   */
  function fetchState(postId) {
    return new Promise(resolve => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: `${API_ORIGIN}/v1/posts/${postId}`,
        timeout: TIMEOUT_MS,
        onload: res => {
          if (res.status !== 200) return resolve(null);
          try {
            const state = JSON.parse(res.responseText);
            resolve(isPostState(state) ? state : null);
          } catch {
            resolve(null);
          }
        },
        onerror: () => resolve(null),
        ontimeout: () => resolve(null),
      });
    });
  }

  /**
   * @param {number} seconds
   * @return {string} YYYY-MM-DD in UTC.
   */
  function formatDate(seconds) {
    return new Date(seconds * 1000).toISOString().slice(0, 10);
  }

  /**
   * @param {!Mark} mark
   * @return {string}
   */
  function describe(mark) {
    return mark.slot === 'uploader'
      ? 'Important tag · chosen by the uploader · only the uploader can change it'
      : `Important tag · added by user #${mark.user_id} on ${formatDate(mark.created_at)}`;
  }

  /**
   * @param {!Mark} mark
   * @return {!Element}
   */
  function icon(mark) {
    const span = document.createElement('span');
    span.className = 'hit-icon';
    span.title = describe(mark);
    span.setAttribute('role', 'img');
    span.setAttribute('aria-label', describe(mark));
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('d', ICON_PATHS[mark.slot]);
    svg.append(path);
    span.append(svg);
    return span;
  }

  /** Removes everything a previous render added. */
  function clear() {
    document.querySelectorAll('.hit-icon, .hit-asleep').forEach(e => e.remove());
    document
      .querySelectorAll('li.hit-uploader, li.hit-community')
      .forEach(li => li.classList.remove('hit-uploader', 'hit-community'));
  }

  /**
   * The uploader's own marks whose tag is not on the post: shown to the
   * uploader only, above the tag list.
   * @param {!Array<!Mark>} asleep
   * @return {!Element}
   */
  function asleepNotice(asleep) {
    const box = document.createElement('div');
    box.className = 'hit-asleep';
    box.append('Your important tags that are not on this post now: ');
    for (const mark of asleep) {
      const code = document.createElement('code');
      code.textContent = mark.tag;
      box.append(code);
    }
    return box;
  }

  /**
   * Draws the marks. Safe to call again with a newer state.
   * @param {!PostState} state
   * @param {{uploaderId: number, viewerId: ?number}} page
   */
  function render(state, page) {
    const tagList = document.getElementById('tag-list');
    if (tagList === null) return;
    clear();

    const marks = new Map(state.tags.map(m => [m.tag, m]));
    const shown = new Set();
    for (const li of tagList.querySelectorAll('li[data-tag-name]')) {
      const mark = marks.get(li.dataset.tagName);
      if (mark === undefined) continue;
      li.classList.add(mark.slot === 'uploader' ? 'hit-uploader' : 'hit-community');
      li.append(icon(mark));
      shown.add(mark.tag);
    }

    const asleep = state.tags.filter(
      m => m.slot === 'uploader' && !shown.has(m.tag),
    );
    if (page.viewerId !== null && page.viewerId === page.uploaderId && asleep.length > 0) {
      tagList.prepend(asleepNotice(asleep));
    }
  }

  async function main() {
    if (typeof GM_xmlhttpRequest !== 'function') return;
    const page = readPage();
    if (page === null || document.getElementById('tag-list') === null) return;
    if (isBackingOff()) return;

    const state = await fetchState(page.postId);
    if (state === null) {
      backOff();
      return;
    }

    const style = document.createElement('style');
    style.textContent = GLOBAL_CSS;
    document.head.append(style);
    render(state, page);
  }

  main();
})();
