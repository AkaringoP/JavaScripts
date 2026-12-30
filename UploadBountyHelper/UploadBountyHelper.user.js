// ==UserScript==
// @name         Danbooru Upload Bounty Helper
// @namespace    AkaringoP/JavaScripts
// @version      1.2.0
// @description  Marks the artists of Danbooru's Upload Bounty Thread on its upload pages, lists them on the thread, and adds a bounty card to their artist pages
// @author       AkaringoP
// @match        https://danbooru.donmai.us/uploads/*
// @match        https://danbooru.donmai.us/forum_topics/24186*
// @match        https://danbooru.donmai.us/artists/*
// @icon         https://danbooru.donmai.us/favicon.ico
// @grant        GM_xmlhttpRequest
// @connect      raw.githubusercontent.com
// @run-at       document-end
// @updateURL    https://raw.githubusercontent.com/AkaringoP/JavaScripts/main/UploadBountyHelper/UploadBountyHelper.user.js
// @downloadURL  https://raw.githubusercontent.com/AkaringoP/JavaScripts/main/UploadBountyHelper/UploadBountyHelper.user.js
// ==/UserScript==

(function() {
  'use strict';

  // ==========================================================================
  // === Shared layer =========================================================
  // ==========================================================================
  // What every page uses: the data, its cache, the icons and links.

  // Built from the thread by .github/workflows/update-bounty.yml.
  const BOUNTY_DATA_URL = 'https://raw.githubusercontent.com/AkaringoP/JavaScripts/main/UploadBountyHelper/data/bounty.json';
  const FORUM_POST_BASE = 'https://danbooru.donmai.us/forum_posts';
  const SCHEMA_VERSION = 1;
  // The number goes up with the fields the panels need: a cache without them
  // would show unknowns until it is two hours old.
  const CACHE_KEY = 'ubm_bounty_artists_v3';
  const CACHE_TTL_MS = 2 * 60 * 60 * 1000;
  // Without a timeout of its own a stalled request never ends, and without a
  // pause after a failure an outage is asked again by every caller.
  const FETCH_TIMEOUT_MS = 30 * 1000;
  const FETCH_FAILURE_BACKOFF_MS = 5 * 60 * 1000;
  const LOG_PREFIX = '[UBM]';

  // --- Cache ----------------------------------------------------------------
  function loadCache() {
    let raw;
    try {
      raw = localStorage.getItem(CACHE_KEY);
    } catch (err) {
      console.warn(LOG_PREFIX, 'localStorage read failed', err);
      return null;
    }
    if (!raw) return null;
    try {
      const obj = JSON.parse(raw);
      if (!obj || typeof obj.ts !== 'number' ||
          !obj.data || typeof obj.data !== 'object') {
        throw new Error('shape mismatch');
      }
      return obj;
    } catch (err) {
      // The next save overwrites it.
      console.warn(LOG_PREFIX, 'cache corrupt, ignored', err);
      return null;
    }
  }

  function saveCache(data) {
    try {
      localStorage.setItem(
          CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
    } catch (err) {
      console.warn(LOG_PREFIX, 'cache write failed', err);
    }
  }

  /**
   * Fetches bounty.json. GM_xmlhttpRequest and not `fetch`: Danbooru's content
   * security policy does not let its pages reach raw.githubusercontent.com.
   * @return {!Promise<!Object>}
   */
  function fetchRemote() {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: BOUNTY_DATA_URL,
        responseType: 'json',
        headers: { 'Accept': 'application/json' },
        timeout: FETCH_TIMEOUT_MS,
        onload: (response) => {
          if (response.status < 200 || response.status >= 300) {
            reject(new Error(`HTTP ${response.status}`));
            return;
          }
          // Some versions of Tampermonkey give a string for 'json' as well.
          let json = response.response;
          if (typeof json === 'string') {
            try { json = JSON.parse(json); }
            catch (e) { reject(new Error('JSON parse failed')); return; }
          }
          if (!json || json.schema_version !== SCHEMA_VERSION) {
            reject(new Error(`unsupported schema_version: ${json && json.schema_version}`));
            return;
          }
          resolve(json);
        },
        onerror: (response) => {
          reject(new Error(`network error: ${response.statusText || 'unknown'}`));
        },
        ontimeout: () => reject(new Error('timeout')),
      });
    });
  }

  let inFlight = null;
  let lastFailureTs = 0;

  /**
   * Fetches and caches the data, once at a time and not again right after a
   * failure. Null when it did not come.
   * @return {!Promise<?Object>}
   */
  function refreshBountyData() {
    if (inFlight) return inFlight;
    if (Date.now() - lastFailureTs < FETCH_FAILURE_BACKOFF_MS) {
      return Promise.resolve(null);
    }
    inFlight = (async () => {
      try {
        const data = await fetchRemote();
        saveCache(data);
        lastFailureTs = 0;
        return data;
      } catch (err) {
        lastFailureTs = Date.now();
        console.warn(LOG_PREFIX, 'fetch failed', err);
        return null;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  /**
   * The bounty data. An old cache is served at once and renewed behind it,
   * which is right for a mark; `fresh` waits for the new data instead, for the
   * pages that show numbers, and falls back to the old cache when none comes.
   * @param {{fresh: (boolean|undefined)}=} options
   * @return {!Promise<?Object>}
   */
  async function getBountyData({ fresh = false } = {}) {
    const cached = loadCache();
    // One without the works was fetched before the file had them and the
    // Approvers' words: young as it is, both would be missing.
    const isYoung = cached?.data.works && Date.now() - cached.ts <= CACHE_TTL_MS;
    if (isYoung) return cached.data;
    const renewed = refreshBountyData();
    if (cached && !fresh) return cached.data;
    return await renewed ?? cached?.data ?? null;
  }

  // --- Style injection ------------------------------------------------------
  /**
   * Adds a style sheet, once per id.
   * @param {string} id
   * @param {string} css
   */
  function injectStyles(id, css) {
    if (document.getElementById(id)) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent = css;
    document.head.appendChild(style);
  }

  // --- Icons and forum links ------------------------------------------------
  // The same drawing as assets/bounty-mark.svg: change both together.
  const BOUNTY_MARK_SVG =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" role="img" aria-label="Danbooru upload bounty">' +
      '<title>Danbooru Upload Bounty</title>' +
      '<path fill="#4ade80" stroke="#15803d" stroke-width="0.7" stroke-linejoin="round" d="M12 2 L21 7 L12 12 L3 7 Z"/>' +
      '<path fill="#22c55e" stroke="#15803d" stroke-width="0.7" stroke-linejoin="round" d="M3 7 L3 17 L12 22 L12 12 Z"/>' +
      '<path fill="#16a34a" stroke="#15803d" stroke-width="0.7" stroke-linejoin="round" d="M21 7 L21 17 L12 22 L12 12 Z"/>' +
      '<path fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M7 12.7 L10.5 16.2 L17 9.2"/>' +
      '</svg>';

  // The same drawing as assets/scroll-icon.svg: change both together.
  const SCROLL_ICON_SVG =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" role="img" aria-label="Show bounty artist list">' +
      '<title>Bounty Artist List</title>' +
      '<path fill="#4ade80" stroke="#15803d" stroke-width="0.7" stroke-linejoin="round" d="M12 2 L21 7 L12 12 L3 7 Z"/>' +
      '<path fill="#22c55e" stroke="#15803d" stroke-width="0.7" stroke-linejoin="round" d="M3 7 L3 17 L12 22 L12 12 Z"/>' +
      '<path fill="#16a34a" stroke="#15803d" stroke-width="0.7" stroke-linejoin="round" d="M21 7 L21 17 L12 22 L12 12 Z"/>' +
      '<circle cx="10.5" cy="12" r="3" fill="none" stroke="#ffffff" stroke-width="2.2"/>' +
      '<line x1="12.6" y1="14.1" x2="17" y2="18.5" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round"/>' +
      '</svg>';

  const POSTS_ICON_SVG =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">' +
      '<rect x="1" y="1" width="6" height="6" rx="0.5"/>' +
      '<rect x="9" y="1" width="6" height="6" rx="0.5"/>' +
      '<rect x="1" y="9" width="6" height="6" rx="0.5"/>' +
      '<rect x="9" y="9" width="6" height="6" rx="0.5"/>' +
      '</svg>';

  /**
   * The latest forum post that recommends the artist, null without one.
   * @param {Array<number>} postIds
   * @return {?string}
   */
  function forumPermalink(postIds) {
    if (!postIds || !postIds.length) return null;
    return `${FORUM_POST_BASE}/${Math.max(...postIds)}`;
  }

  /**
   * What a screen reader says of the label: who recommended the artist.
   * @param {Array<string>} approvers
   * @return {string}
   */
  function buildAriaLabel(approvers) {
    const first = approvers[0] || 'an Approver';
    if (approvers.length <= 1) {
      return `Bounty recommended by ${first}, open forum comment`;
    }
    const others = approvers.length - 1;
    const plural = others > 1 ? 's' : '';
    return `Bounty recommended by ${first} and ${others} other${plural}, open forum comment`;
  }

  // ==========================================================================
  // === Danbooru upload page (/uploads/*) ====================================
  // ==========================================================================
  const ANCHOR_SELECTOR = 'div.upload-warning-badges';
  const ARTIST_TAG_SELECTOR =
      'ul.tag-list li.selected a.tag-type-1[data-tag-name]';
  const SOURCE_INPUT_SELECTOR = 'input#post_source';

  // PPD: Danbooru's pixel-perfect duplicate.
  const DUP_BADGE_SELECTOR =
      'div.upload-warning-badges a.upload-duplicate-warning';
  const PPD_BADGE_SELECTOR =
      'div.upload-warning-badges a.upload-pixel-perfect-duplicate-warning';
  const POST_BUTTON_PRIMARY_SELECTOR =
      'form[action^="/uploads"] button[type="submit"]';
  const POST_BUTTON_TEXT = 'Post';

  // The same as in scripts/build-bounty.mjs, which makes the reverse index.
  const PIXIV_USER_RE = /pixiv\.net\/(?:en\/)?users\/(\d+)/i;
  const X_HANDLE_RE =
      /(?:^|[^.\w])(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})(?:[/?#]|$)/i;
  const X_INTERNAL_HANDLE = 'i';

  const LABEL_TEXT = 'BOUNTY';
  // Not which of the two: the script cannot tell, and the post says it.
  const LABEL_NAMED_TEXT = 'BOUNTY: read the post';
  const LABEL_NAMED_TITLE =
      'The Approver names this very work in the thread, to approve it or to leave it out.';
  const ASSET_SELECTOR = '#related-tags-container[data-media-asset-id]';
  /** The id of a work in the source of an upload: its page or its file. */
  const PIXIV_WORK_RE = /(?:pixiv\.net\/(?:en\/)?artworks\/|illust_id=|(?:pximg|pixiv)\.net\/\S*\/)(\d+)(?=_|[/?#&]|$)/i;
  const X_WORK_RE = /(?:^|[^.\w])(?:x|twitter)\.com\/\S*?status\/(\d+)/i;
  const LABEL_BASE_CLASS = 'ubm-label';
  const LABEL_BOUNTY_CLASS = 'ubm-label-bounty';
  const LABEL_DISABLED_CLASS = 'ubm-disabled';
  const LABEL_STATE_DUP_CLASS = 'ubm-state-dup';
  const LABEL_PENDING_CLASS = 'ubm-pending';
  // The label stays hidden until the page says it is a duplicate, or this long:
  // Danbooru looks for similar images after the page is there, and a label that
  // came in green and turned amber would flicker.
  const LABEL_COMMIT_DELAY_MS = 1500;
  const BUBBLE_BASE_CLASS = 'ubm-bubble';
  const TOAST_DUP_CLASS = 'ubm-bubble-dup';
  const CALLOUT_PPD_CLASS = 'ubm-bubble-ppd';
  const PPD_BUTTON_MARK_ATTR = 'data-ubm-ppd-disabled';
  const TOAST_DUP_MS = 5000;
  const TOAST_DUP_MESSAGE =
      "A post with this image already exists.\n" +
      "Check the 'Similar' tab before uploading.";
  const CALLOUT_PPD_MESSAGE =
      'An identical post already exists.\n' +
      'Upload is blocked.';
  const BADGE_WRAP_CLASS = 'ubm-badge-wrap';
  const DANBOORU_STYLE_TAG_ID = 'ubm-styles';

  const DANBOORU_CSS = `
    .ubm-label {
      --ubm-bounty-bg: #22c55e;
      --ubm-bounty-bg-hover: #16a34a;
      --ubm-bounty-fg: #ffffff;
      --ubm-focus-outline: #22c55e;
      display: inline-block;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.4;
      vertical-align: middle;
    }
    body:is([data-current-user-theme="dark"], [data-current-user-theme="halloween_night"], [data-current-user-theme="christmas_night"]) .ubm-label {
      --ubm-bounty-bg: #16a34a;
      --ubm-bounty-bg-hover: #15803d;
      --ubm-focus-outline: #4ade80;
    }
    a.ubm-label-bounty,
    a.ubm-label-bounty:visited {
      background: var(--ubm-bounty-bg);
      color: var(--ubm-bounty-fg);
      text-decoration: none;
      cursor: pointer;
    }
    a.ubm-label-bounty:hover {
      background: var(--ubm-bounty-bg-hover);
      color: var(--ubm-bounty-fg);
      text-decoration: none;
    }
    a.ubm-label-bounty:focus-visible {
      outline: 2px solid var(--ubm-focus-outline);
      outline-offset: 2px;
    }
    .ubm-label-bounty.ubm-disabled {
      background: var(--ubm-bounty-bg);
      color: var(--ubm-bounty-fg);
      cursor: default;
      opacity: 0.7;
    }
    /* Not shown until its colour is settled. */
    .ubm-label.ubm-pending {
      opacity: 0;
      pointer-events: none;
    }
    .ubm-label-bounty {
      /* Not the background: amber must not fade in from green. */
      transition: opacity 0.15s ease-out;
    }
    /* A bounty, but the page warns of a duplicate: not a clean go. */
    .ubm-label-bounty.ubm-state-dup {
      --ubm-bounty-bg: #f59e0b;
      --ubm-bounty-bg-hover: #d97706;
      --ubm-focus-outline: #f59e0b;
    }
    body:is([data-current-user-theme="dark"], [data-current-user-theme="halloween_night"], [data-current-user-theme="christmas_night"]) .ubm-label-bounty.ubm-state-dup {
      --ubm-bounty-bg: #d97706;
      --ubm-bounty-bg-hover: #b45309;
      --ubm-focus-outline: #fbbf24;
    }

    /* Holds a bubble above a badge without moving the badge. */
    .ubm-badge-wrap {
      position: relative;
      display: inline-block;
    }
    .ubm-badge-wrap .ubm-bubble {
      position: absolute;
      bottom: calc(100% + 8px);
      left: 0;
      width: max-content;
      max-width: 280px;
      margin: 0;
      z-index: 10;
    }

    .ubm-bubble {
      --ubm-bubble-bg: #f59e0b;
      --ubm-bubble-fg: #ffffff;
      position: relative;
      display: block;
      padding: 6px 22px 6px 10px;
      background: var(--ubm-bubble-bg);
      color: var(--ubm-bubble-fg);
      border-radius: 5px;
      font-size: 11.5px;
      font-weight: 500;
      line-height: 1.4;
      white-space: pre-line;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
    }
    .ubm-bubble::after {
      content: '';
      position: absolute;
      bottom: -6px;
      left: 14px;
      border: 6px solid transparent;
      border-top-color: var(--ubm-bubble-bg);
    }
    .ubm-bubble-close {
      position: absolute;
      top: 2px;
      right: 6px;
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
      opacity: 0.85;
    }
    .ubm-bubble-close:hover { opacity: 1; }

    /* Goes away by itself. */
    .ubm-bubble-dup {
      --ubm-bubble-bg: #f59e0b;
      animation: ubm-bubble-in 0.25s ease-out;
    }
    body:is([data-current-user-theme="dark"], [data-current-user-theme="halloween_night"], [data-current-user-theme="christmas_night"]) .ubm-bubble-dup {
      --ubm-bubble-bg: #d97706;
    }
    .ubm-bubble-dup.ubm-bubble-out {
      animation: ubm-bubble-out 0.25s ease-in forwards;
    }
    @keyframes ubm-bubble-in {
      from { opacity: 0; transform: translateY(-6px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    @keyframes ubm-bubble-out {
      from { opacity: 1; transform: translateY(0); }
      to   { opacity: 0; transform: translateY(-6px); }
    }

    /* Stays. */
    .ubm-bubble-ppd {
      --ubm-bubble-bg: #dc2626;
    }
    body:is([data-current-user-theme="dark"], [data-current-user-theme="halloween_night"], [data-current-user-theme="christmas_night"]) .ubm-bubble-ppd {
      --ubm-bubble-bg: #b91c1c;
    }

    [${PPD_BUTTON_MARK_ATTR}] {
      opacity: 0.5;
      cursor: not-allowed !important;
      pointer-events: none;
    }
  `;

  // --- The artist of the upload ---------------------------------------------
  /** By the artist tag, else by the Pixiv or X address in the source. */
  function lookupArtist(data) {
    if (!data || !data.artists) return null;

    const tagEl = document.querySelector(ARTIST_TAG_SELECTOR);
    const tag = tagEl?.dataset?.tagName;
    if (tag && Object.prototype.hasOwnProperty.call(data.artists, tag)) {
      return { tag, entry: data.artists[tag] };
    }

    const sourceEl = document.querySelector(SOURCE_INPUT_SELECTOR);
    const sourceUrl = sourceEl?.value;
    if (!sourceUrl) return null;

    const pm = sourceUrl.match(PIXIV_USER_RE);
    if (pm && data.by_pixiv) {
      const pTag = data.by_pixiv[pm[1]];
      if (pTag && data.artists[pTag]) return { tag: pTag, entry: data.artists[pTag] };
    }

    const xm = sourceUrl.match(X_HANDLE_RE);
    if (xm && data.by_x) {
      const handle = xm[1].toLowerCase();
      if (handle !== X_INTERNAL_HANDLE) {
        const xTag = data.by_x[handle];
        if (xTag && data.artists[xTag]) return { tag: xTag, entry: data.artists[xTag] };
      }
    }
    return null;
  }

  /** For a work that is named, before the upload has its artist tag. */
  function lookupByPost(data, postId) {
    if (!postId) return null;
    const found = Object.entries(data.artists).find(([, { post_ids: ids }]) => ids?.includes(postId));
    return found ? { tag: found[0], entry: found[1] } : null;
  }

  /**
   * The forum post that names the work being uploaded, null for none.
   * @return {?number}
   */
  function findPostNaming(data) {
    const source = document.querySelector(SOURCE_INPUT_SELECTOR)?.value ?? '';
    const ids = {
      pixiv: source.match(PIXIV_WORK_RE)?.[1],
      x: source.match(X_WORK_RE)?.[1],
      asset: document.querySelector(ASSET_SELECTOR)?.dataset.mediaAssetId,
    };
    const post = Object.entries(data?.works ?? {}).find(([, works]) =>
      Object.entries(ids).some(([site, id]) => id && works[site]?.includes(id)));
    return post ? Number(post[0]) : null;
  }

  // --- Label ----------------------------------------------------------------
  function buildLabel(tag, entry, namedIn) {
    const postIds = entry.post_ids || [];
    const approvers = entry.approvers || [];
    // Only the first label waits: one that comes back later has its colour.
    const pendingClass = labelsCommitted ? '' : LABEL_PENDING_CLASS;
    const dupClass = detectDuplicate() ? LABEL_STATE_DUP_CLASS : '';
    if (postIds.length === 0) {
      console.warn(LOG_PREFIX, 'entry has empty post_ids, link disabled', { tag });
      const span = document.createElement('span');
      span.className = [
        LABEL_BASE_CLASS, LABEL_BOUNTY_CLASS, LABEL_DISABLED_CLASS,
        pendingClass, dupClass, 'button-xs',
      ].filter(Boolean).join(' ');
      span.textContent = LABEL_TEXT;
      span.title = 'Bounty (no forum link available)';
      return span;
    }
    const anchor = document.createElement('a');
    anchor.className = [
      LABEL_BASE_CLASS, LABEL_BOUNTY_CLASS, pendingClass, dupClass, 'button-xs',
    ].filter(Boolean).join(' ');
    anchor.href = forumPermalink(namedIn ? [namedIn] : postIds);
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    if (namedIn) {
      anchor.textContent = LABEL_NAMED_TEXT;
      anchor.title = LABEL_NAMED_TITLE;
    } else {
      anchor.textContent = LABEL_TEXT;
      anchor.setAttribute('aria-label', buildAriaLabel(approvers));
    }
    return anchor;
  }

  function insertLabel(labelEl) {
    const anchor = document.querySelector(ANCHOR_SELECTOR);
    if (!anchor) {
      console.warn(LOG_PREFIX, 'anchor container not found', ANCHOR_SELECTOR);
      return false;
    }
    if (anchor.querySelector(`.${LABEL_BOUNTY_CLASS}`)) return false;
    anchor.appendChild(labelEl);
    return true;
  }

  function removeLabel() {
    document
        .querySelectorAll(`.${LABEL_BOUNTY_CLASS}`)
        .forEach(el => el.remove());
  }

  // --- Duplicates -----------------------------------------------------------

  /**
   * Danbooru keeps badges in the page that it does not show, for example under
   * one of a higher priority.
   * @param {?Element} el
   * @return {boolean}
   */
  function isVisible(el) {
    if (!el) return false;
    if (typeof el.checkVisibility === 'function') return el.checkVisibility();
    return el.offsetParent !== null;
  }

  /**
   * The Duplicate badge, if it shows.
   * @return {?HTMLAnchorElement}
   */
  function detectDuplicate() {
    const el = document.querySelector(DUP_BADGE_SELECTOR);
    return isVisible(el) ? el : null;
  }

  /**
   * The Pixel-Perfect Duplicate badge, if it shows.
   * @return {?HTMLAnchorElement}
   */
  function detectPpd() {
    const el = document.querySelector(PPD_BADGE_SELECTOR);
    return isVisible(el) ? el : null;
  }

  /**
   * The Post button, by its place in the form and then by its text, so that a
   * renamed class does not let a duplicate through.
   * @return {?HTMLButtonElement}
   */
  function findPostButton() {
    const candidates = [
      POST_BUTTON_PRIMARY_SELECTOR,
      'form button[type="submit"]',
      'button[type="submit"]',
      'input[type="submit"]',
    ];
    for (const sel of candidates) {
      for (const btn of document.querySelectorAll(sel)) {
        const label = (btn.textContent || btn.value || '').trim();
        if (label === POST_BUTTON_TEXT) return btn;
      }
    }
    const submits = document.querySelectorAll(
        'form button[type="submit"], form input[type="submit"]');
    return submits.length === 1 ? submits[0] : null;
  }

  /**
   * Wraps a badge, once, so that a bubble can be placed above it.
   * @param {!Element} badge
   * @return {!HTMLElement}
   */
  function wrapBadgeForBubble(badge) {
    const existing = badge.parentElement;
    if (existing && existing.classList.contains(BADGE_WRAP_CLASS)) {
      return existing;
    }
    const wrap = document.createElement('span');
    wrap.className = BADGE_WRAP_CLASS;
    existing.insertBefore(wrap, badge);
    wrap.appendChild(badge);
    return wrap;
  }

  function showDuplicateBubble() {
    if (document.querySelector(`.${TOAST_DUP_CLASS}`)) return;
    const badge = detectDuplicate();
    if (!badge) return;
    const wrap = wrapBadgeForBubble(badge);

    const bubble = document.createElement('div');
    bubble.className = `${BUBBLE_BASE_CLASS} ${TOAST_DUP_CLASS}`;
    bubble.setAttribute('role', 'status');
    bubble.setAttribute('aria-live', 'polite');
    bubble.textContent = TOAST_DUP_MESSAGE;
    const close = document.createElement('span');
    close.className = 'ubm-bubble-close';
    close.textContent = '×';
    close.setAttribute('aria-hidden', 'true');
    bubble.appendChild(close);

    function dismiss() {
      if (!bubble.isConnected) return;
      bubble.classList.add('ubm-bubble-out');
      setTimeout(() => bubble.remove(), 300);
    }
    bubble.addEventListener('click', dismiss);
    setTimeout(dismiss, TOAST_DUP_MS);
    wrap.appendChild(bubble);
    console.info(LOG_PREFIX, 'duplicate bubble shown');
  }

  function removeDuplicateToast() {
    document
        .querySelectorAll(`.${TOAST_DUP_CLASS}`)
        .forEach(el => el.remove());
  }

  /**
   * Blocks the upload of a pixel-perfect duplicate: the Post button is off and a
   * callout above the badge says why (the badge links to the existing post).
   * @param {!HTMLAnchorElement} ppdBadge
   */
  function blockPpdUpload(ppdBadge) {
    const button = findPostButton();
    if (button && !button.hasAttribute(PPD_BUTTON_MARK_ATTR)) {
      button.setAttribute(PPD_BUTTON_MARK_ATTR, '');
      button.disabled = true;
    } else if (!button) {
      console.warn(LOG_PREFIX, 'PPD: post button not found, callout only');
    }

    if (document.querySelector(`.${CALLOUT_PPD_CLASS}`)) return;

    const wrap = wrapBadgeForBubble(ppdBadge);
    const callout = document.createElement('div');
    callout.className = `${BUBBLE_BASE_CLASS} ${CALLOUT_PPD_CLASS}`;
    callout.setAttribute('role', 'alert');
    callout.textContent = CALLOUT_PPD_MESSAGE;
    wrap.appendChild(callout);
    console.info(LOG_PREFIX, 'PPD block applied');
  }

  // --- Start ----------------------------------------------------------------
  // Alpine.js puts the tag list and the badges in after the page has loaded, in
  // no fixed order: every change is looked at until this long after the start.
  const OBSERVER_TIMEOUT_MS = 5000;
  let activeObserver = null;
  let observerTimeoutId = null;
  let commitTimeoutId = null;
  let labelsCommitted = false;

  function tryInsertLabel(data) {
    const namedIn = findPostNaming(data);
    const match = lookupArtist(data) ?? lookupByPost(data, namedIn);
    if (!match) return false;
    const label = buildLabel(match.tag, match.entry, namedIn);
    if (insertLabel(label)) {
      console.info(LOG_PREFIX, 'label inserted', { tag: match.tag });
      // Counted from the label and not from the page, which may be long before.
      if (!labelsCommitted) scheduleCommit();
      return true;
    }
    return false;
  }

  function stopObserver() {
    if (activeObserver) {
      activeObserver.disconnect();
      activeObserver = null;
    }
    if (observerTimeoutId !== null) {
      clearTimeout(observerTimeoutId);
      observerTimeoutId = null;
    }
  }

  /**
   * Shows the label, whose colour is settled now.
   */
  function commitLabel() {
    labelsCommitted = true;
    document
        .querySelectorAll(`.${LABEL_PENDING_CLASS}`)
        .forEach(el => el.classList.remove(LABEL_PENDING_CLASS));
  }

  function scheduleCommit() {
    if (commitTimeoutId !== null) return;
    commitTimeoutId = setTimeout(() => {
      commitTimeoutId = null;
      commitLabel();
    }, LABEL_COMMIT_DELAY_MS);
  }

  function cancelScheduledCommit() {
    if (commitTimeoutId !== null) {
      clearTimeout(commitTimeoutId);
      commitTimeoutId = null;
    }
  }

  /**
   * Amber while the page shows a Duplicate badge, green otherwise.
   */
  function syncBountyDupState() {
    const label = document.querySelector(`.${LABEL_BOUNTY_CLASS}`);
    if (!label) return;
    label.classList.toggle(LABEL_STATE_DUP_CLASS, !!detectDuplicate());
  }

  /**
   * Looks at the page once. True when there is nothing more to look for, which
   * only a pixel-perfect duplicate settles: a Duplicate badge may still come
   * after the label.
   * @param {?Object} data
   * @return {boolean}
   */
  function runOnce(data) {
    const ppd = detectPpd();
    if (ppd) {
      removeLabel();
      removeDuplicateToast();
      blockPpdUpload(ppd);
      return true;
    }

    if (data) tryInsertLabel(data);
    // Elsewhere Danbooru's own badge is enough.
    const hasBountyLabel = !!document.querySelector(`.${LABEL_BOUNTY_CLASS}`);
    const dupActive = detectDuplicate();
    if (hasBountyLabel && dupActive) {
      showDuplicateBubble();
    } else {
      removeDuplicateToast();
    }
    syncBountyDupState();
    // A duplicate settles the colour. That there is none only the time can say.
    if (dupActive && !labelsCommitted) {
      cancelScheduledCommit();
      commitLabel();
    }
    return false;
  }

  async function initDanbooru() {
    injectStyles(DANBOORU_STYLE_TAG_ID, DANBOORU_CSS);

    // Before the data, which may be slow or fail to come.
    const earlyPpd = detectPpd();
    if (earlyPpd) {
      removeLabel();
      blockPpdUpload(earlyPpd);
    }

    const data = await getBountyData();
    if (data && (!data.artists || Object.keys(data.artists).length === 0)) {
      console.info(LOG_PREFIX, 'bounty data has no artists yet');
    }

    if (runOnce(data)) {
      return;
    }

    stopObserver();
    activeObserver = new MutationObserver(() => {
      if (runOnce(data)) stopObserver();
    });
    activeObserver.observe(document.body, { childList: true, subtree: true });
    observerTimeoutId = setTimeout(stopObserver, OBSERVER_TIMEOUT_MS);
  }

  // ==========================================================================
  // === Danbooru panels: what the thread and the artist page share ===========
  // ==========================================================================

  // Danbooru lays its pages out for a phone below this width, so the panels
  // change at the same one.
  const PHONE_QUERY = '(max-width: 660px)';
  const PANEL_STYLE_TAG_ID = 'ubm-panel-styles';
  const UNKNOWN = '—';

  // Danbooru styles `button` and `a` by itself, some of it at (0,2,1): the
  // rules below begin with .ubm-panel and name the element to stay above it.
  const PANEL_CSS = `
    .ubm-panel {
      --ubm-bt-bg: var(--card-background-color, #ffffff);
      --ubm-bt-text: var(--text-color, #1f2937);
      --ubm-bt-text-muted: var(--muted-text-color, #6b7280);
      --ubm-bt-border: var(--divider-border-color, #d1d5db);
      --ubm-bt-row-hover: var(--table-row-hover-background, #f3f4f6);
      --ubm-bt-btn-bg: var(--subnav-menu-background-color, #f3f4f6);
      --ubm-bt-accent: #16a34a;
      position: absolute;
      top: var(--ubm-top);
      left: var(--ubm-left);
      z-index: 9998;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      background: var(--ubm-bt-bg);
      color: var(--ubm-bt-text);
      border: 1px solid var(--ubm-bt-border);
      border-radius: 6px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
      font-size: 13px;
      line-height: 1.4;
    }
    .ubm-panel:focus { outline: none; }
    .ubm-login { flex-direction: row; align-items: flex-start; gap: 8px; width: min(320px, calc(100vw - 32px)); padding: 12px; }
    .ubm-panel * { box-sizing: border-box; }
    .ubm-panel a { text-decoration: none; }
    .ubm-panel a:hover { text-decoration: underline; }
    /* Links take the colour of a tag's category from Danbooru's own classes. */
    .ubm-copyright { color: var(--copyright-tag-color, #a800aa); }
    .ubm-panel :is(a, button, input):focus-visible {
      outline: 2px solid var(--ubm-bt-accent);
      outline-offset: 1px;
    }
    .ubm-panel button {
      appearance: none;
      -webkit-appearance: none;
      cursor: pointer;
    }
    .ubm-panel button.ubm-close {
      flex: none;
      width: 28px;
      height: 28px;
      padding: 0;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 4px;
      box-shadow: none;
      font-size: 18px;
      line-height: 1;
      color: var(--ubm-bt-text-muted);
    }
    .ubm-panel button.ubm-close:hover {
      color: var(--ubm-bt-text);
      border-color: var(--ubm-bt-border);
    }
    .ubm-segments {
      display: inline-flex;
      border: 1px solid var(--ubm-bt-border);
      border-radius: 4px;
      overflow: hidden;
      background: var(--ubm-bt-btn-bg);
    }
    /* The green of the chosen button lies under the text of all of them, so that
       it can slide from one to the next (slideMark). */
    .ubm-segments, .ubm-bt-pagination { isolation: isolate; }
    .ubm-panel :is(.ubm-segments, .ubm-bt-pagination) button { position: relative; background: none; }
    .ubm-segments [aria-pressed="true"]::before, .ubm-bt-pagination [aria-current]::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: -1;
      background: var(--ubm-bt-accent);
    }
    @media (prefers-reduced-motion: no-preference) {
      .ubm-panel .ubm-segments button { transition: color 0.25s; }
    }
    .ubm-panel .ubm-segments button {
      flex: 1 1 auto;
      padding: 4px 10px;
      border: none;
      border-radius: 0;
      box-shadow: none;
      color: var(--ubm-bt-text);
      font-size: 12px;
      white-space: nowrap;
    }
    .ubm-panel .ubm-segments button + button { border-left: 1px solid var(--ubm-bt-border); }
    .ubm-panel .ubm-segments button:not([aria-pressed="true"]):hover { background: var(--ubm-bt-row-hover); }
    .ubm-panel .ubm-segments button[aria-pressed="true"] { background: none; color: #ffffff; }
    .ubm-panel .ubm-segments button:focus-visible { outline-offset: -2px; }
    .ubm-muted { color: var(--ubm-bt-text-muted); }

    .ubm-bt-badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 3px;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
      background: var(--ubm-bt-accent);
      color: #ffffff;
    }
    .ubm-bt-badge--completed {
      background: var(--ubm-bt-btn-bg);
      color: var(--ubm-bt-text-muted);
    }

    .ubm-backdrop { display: none; }

    /* One grid for the whole list, so that the bars begin at one line. */
    .ubm-rank {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) 72px auto auto;
      gap: 2px 6px;
      align-items: center;
      margin: 0;
      padding: 0;
      list-style: none;
      font-variant-numeric: tabular-nums;
    }
    .ubm-artist-card .ubm-rank { grid-template-columns: auto minmax(0, 1fr) 35% auto auto; }
    .ubm-rank li { display: contents; }
    /* Only for a wait that is long enough to notice. */
    .ubm-ranking[aria-busy] { opacity: 0.5; transition: opacity 200ms 150ms; }
    .ubm-rank li > :not(.ubm-rank-name, .ubm-rank-bar) { text-align: right; }
    .ubm-rank-name { display: flex; min-width: 0; }
    .ubm-rank-name > .user { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* Wider and higher than it looks: a finger has to hit it. */
    .ubm-rank-name > .ubm-rank-posts { flex: none; margin: -3px 0; padding: 3px 8px; }
    .ubm-rank-bar {
      height: 8px;
      border-radius: 2px;
      background: var(--ubm-bt-border);
      overflow: hidden;
    }
    .ubm-rank-fill { display: flex; height: 100%; min-width: 2px; }
    .ubm-rank-fill > * { min-width: 2px; }
    /* No colour of a status: a report does not tell them. */
    .ubm-rank-plain { flex: 1; background: var(--link-color, #0075f8); forced-color-adjust: none; }
    .ubm-rank-me > * { font-weight: 600; }
    .ubm-rank-me > .ubm-muted { color: var(--ubm-bt-text); }

    .ubm-panel .ubm-rank-tabs { display: flex; margin-bottom: 6px; }

    /* The colours of Danbooru-Insights' Status charts. */
    .ubm-status-active { background: #2da44e; }
    .ubm-status-deleted { background: #6e7781; }
    .ubm-status-flagged { background: #cf222e; }
    .ubm-status-pending { background: #0969da; }
    .ubm-status-banned { background: #d4a72c; }
    [class*="ubm-status-"] { forced-color-adjust: none; }

    @media ${PHONE_QUERY} {
      .ubm-panel {
        position: fixed;
        inset: auto 8px;
        top: max(8px, 7.5dvh);
        width: auto !important;
        max-height: 85dvh !important;
      }
      .ubm-backdrop {
        display: block;
        position: fixed;
        inset: 0;
        z-index: 9997;
        background: rgba(0, 0, 0, 0.55);
        touch-action: none;
      }
      .ubm-panel button.ubm-close { width: 36px; height: 36px; }
      .ubm-panel .ubm-segments button { min-height: 36px; }
    }
  `;

  /**
   * A DOM element. In `props`, `text` is its text, `svg` one of the icons
   * above, a function under `on<event>` a listener, and the rest attributes
   * (one that is null or false is left out).
   */
  function el(name, props = {}, ...children) {
    const node = document.createElement(name);
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'text') node.textContent = value;
      else if (key === 'svg') node.innerHTML = value;
      else if (typeof value === 'function') node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    node.append(...children.filter(child => child !== null && child !== undefined));
    return node;
  }

  /** A link that opens in a new tab, so that the panel stays as it is. */
  const newTabLink = (href, props = {}, ...children) =>
    el('a', { href, target: '_blank', rel: 'noopener noreferrer', ...props }, ...children);

  const tagLabel = tag => tag.replace(/_/g, ' ');
  const postsUrl = tags => `/posts?tags=${encodeURIComponent(tags)}`;
  const counted = (n, noun) => `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}`;
  const percent = (n, total) => {
    const share = 100 * n / total;
    return share > 0 && share < 1 ? '<1%' : `${Math.round(share)}%`;
  };

  /**
   * A link to a user as Danbooru writes its own: the class gives the colour of
   * the level, the id the tooltip on hover.
   */
  function userLink(name, { id, level } = {}) {
    return newTabLink(id ? `/users/${id}` : `/users?name=${encodeURIComponent(name)}`, {
      class: level ? `user user-${level}` : 'user',
      'data-user-id': id,
      'data-user-name': name,
      text: name.replace(/_/g, ' '),
    });
  }

  /**
   * An artist of bounty.json as the panels read it. What the file does not say
   * is null, and shown as unknown.
   */
  function artistFrom(data, tag) {
    const e = data.artists[tag];
    const stats = e.stats ?? null;
    return {
      tag,
      label: tagLabel(tag),
      postIds: e.post_ids ?? [],
      approvers: (e.approvers ?? []).map(name => ({
        name,
        user: data.approver_users?.[name],
        activity: stats?.approver_activity?.[name] ?? null,
      })),
      otherNames: e.other_names ?? [],
      aliases: e.aliased_from ?? [],
      completed: e.completed === true,
      registeredAt: e.registered_at_utc ?? null,
      registeredOn: e.registered_at_utc?.slice(0, 10) ?? UNKNOWN,
      posts: e.post_count_at_build ?? null,
      growth: e.post_count_30d_delta ?? null,
      since: stats?.since ?? null,
      statsPosts: stats?.posts ?? null,
      series: stats?.series ?? [],
      seriesCount: stats?.series_count ?? 0,
      works: stats?.works ?? [],
      notes: (e.notes ?? []).map(({ post_id: postId, approver, text, cut }) =>
        ({ postId, approver, text, isCut: cut === true })),
    };
  }

  /** What an Approver did for the artist, in words. */
  function activityText({ activity }) {
    if (!activity) return UNKNOWN;
    const n = value => (value ?? UNKNOWN).toLocaleString('en-US');
    return `approved ${n(activity.approved)} · uploaded ${n(activity.uploaded)}`;
  }

  // --- An artist's posts, asked for when a card is opened -------------------
  const POSTS_PAGE_LIMIT = 200;
  const LIVE_MAX_POSTS = 1000;
  const POST_FIELDS = 'id,created_at,uploader[id,name,level_string],' +
      'is_deleted,is_flagged,is_pending,is_banned,rating,score,media_asset[variants]';
  const livePosts = new Map();
  const artistPath = tag => `/artists/show_or_new?name=${encodeURIComponent(tag)}`;

  /**
   * The fetch that asks as the page does. In Firefox a userscript's own fetch
   * goes out as the extension: without the session cookie, and Danbooru would
   * answer as to a visitor. The page's fetch where the manager hands over the
   * page's window, then `content.fetch`, then the script's own.
   */
  function pageFetch() {
    /* global unsafeWindow, content */
    if (typeof unsafeWindow === 'object' && unsafeWindow &&
        unsafeWindow !== window && typeof unsafeWindow.fetch === 'function') {
      return url => unsafeWindow.fetch(url);
    }
    return typeof content === 'object' && content && typeof content.fetch === 'function' ?
      content.fetch.bind(content) : fetch;
  }

  /** A list from Danbooru's API. */
  async function fetchList(path, params) {
    // An absolute address: the extension's fetch has no page to resolve a path
    // against. Parsed here from the text: an object of the page's is not always
    // readable from a userscript.
    const response =
        await pageFetch()(`${location.origin}${path}?${new URLSearchParams(params)}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const list = JSON.parse(await response.text());
    if (!Array.isArray(list)) throw new Error(`${path} returned non-array`);
    return list;
  }

  async function loadPosts(search) {
    const posts = [];
    let cursor = {};
    for (;;) {
      const page = await fetchList('/posts.json', {
        tags: `${search} status:any`, limit: POSTS_PAGE_LIMIT, only: POST_FIELDS, ...cursor,
      });
      posts.push(...page);
      if (page.length < POSTS_PAGE_LIMIT) return posts;
      cursor = { page: `b${Math.min(...page.map(p => p.id))}` };
    }
  }

  /**
   * The posts of a search, asked for once a page. A failure is not kept: the
   * next opening asks again.
   */
  function fetchPosts(search) {
    if (!livePosts.has(search)) {
      const request = loadPosts(search);
      livePosts.set(search, request);
      request.catch(err => {
        console.warn(LOG_PREFIX, 'posts not loaded', { search, error: err.message });
        livePosts.delete(search);
      });
    }
    return livePosts.get(search);
  }

  /** Whether the artist's posts are few enough to be read for a ranking. */
  const canRank = artist => (artist.statsPosts ?? artist.posts ?? 0) <= LIVE_MAX_POSTS;

  // --- Status of the posts --------------------------------------------------
  // In the order of the bars. `active` is what none of the others is.
  const STATUSES = ['active', 'deleted', 'flagged', 'pending', 'banned'];

  /** One status a post, though a deleted one may be flagged or banned too. */
  const statusOf = post =>
    STATUSES.slice(1).find(status => post[`is_${status}`]) ?? 'active';

  /** How many of the posts have each status, without those that none has. */
  function countStatuses(posts) {
    const counts = new Map(STATUSES.map(status => [status, 0]));
    for (const post of posts) {
      const status = statusOf(post);
      counts.set(status, counts.get(status) + 1);
    }
    return [...counts].filter(([, n]) => n > 0);
  }

  const statusText = counts =>
    counts.map(([status, n]) => `${n.toLocaleString('en-US')} ${status}`).join(', ');

  const statusParts = counts => counts.map(([status, n]) =>
    el('span', { class: `ubm-status-${status}`, style: `flex: ${n} 1 0` }));

  // --- Uploader ranking -----------------------------------------------------
  const RANK_SHOWN = 10;
  const RANK_RECENT_MS = 30 * 24 * 60 * 60 * 1000;

  /**
   * The most active uploaders of the posts, most posts first.
   * @return {!Array<!Object>} Each as Danbooru gives a user, with `count` and,
   *     for the posts by status, `statuses`.
   */
  function rankUploaders(posts) {
    const byId = new Map();
    for (const post of posts) {
      const { uploader } = post;
      if (!uploader) continue;
      if (!byId.has(uploader.id)) byId.set(uploader.id, { ...uploader, posts: [] });
      byId.get(uploader.id).posts.push(post);
    }
    return [...byId.values()]
        .sort((a, b) => b.posts.length - a.posts.length || a.name.localeCompare(b.name))
        .slice(0, RANK_SHOWN)
        .map(({ posts: own, ...user }) =>
          ({ ...user, count: own.length, statuses: countStatuses(own) }));
  }

  /**
   * The ranking as rows with a bar each, measured against the first as in
   * Danbooru-Insights and divided by the status of the posts where that is
   * known. The viewer's own row stands out.
   * @param {!Array<!Object>} rows As {@link rankUploaders} gives them.
   * @param {number} total The posts of all uploaders.
   * @param {string} search What finds these posts, for the links to each
   *     uploader's own.
   */
  function buildRanking(rows, total, search) {
    const most = rows[0]?.count;
    const viewer = document.body.dataset.currentUserId;
    return el('ol', { class: 'ubm-rank' }, ...rows.map((row, i) => {
      const { count, statuses } = row;
      const what = statuses ? statusText(statuses) : counted(count, 'post');
      const theirs = `Posts by ${row.name.replace(/_/g, ' ')}`;
      return el('li', { class: `${row.id}` === viewer ? 'ubm-rank-me' : null },
          el('span', { class: 'ubm-muted', text: `${i + 1}` }),
          el('span', { class: 'ubm-rank-name' },
              userLink(row.name, { id: row.id, level: row.level_string?.toLowerCase() }),
              newTabLink(postsUrl(`${search} user:${row.name} status:any`), {
                class: 'ubm-rank-posts', title: theirs, 'aria-label': theirs, text: '»',
              })),
          el('span', {
            class: 'ubm-rank-bar', role: 'img',
            title: what, 'aria-label': what,
          }, el('span', { class: 'ubm-rank-fill', style: `width: ${100 * count / most}%` },
              ...statuses ? statusParts(statuses) : [el('span', { class: 'ubm-rank-plain' })])),
          el('span', { text: count.toLocaleString('en-US') }),
          el('span', { class: 'ubm-muted', text: percent(count, total) }));
    }));
  }

  /**
   * The posts from a time on, and what finds them. Ids rise with time, and
   * unlike a date the first one cuts at the very moment.
   */
  function postsSince(posts, tag, time) {
    const list = posts.filter(p => new Date(p.created_at).getTime() >= time);
    return rankingOf(list, `${tag} id:>=${Math.min(...list.map(p => p.id))}`);
  }

  /** The tab of posts that are there. */
  function rankingOf(posts, search) {
    return { count: posts.length, draw: () => buildRanking(rankUploaders(posts), posts.length, search) };
  }

  const noPosts = () => el('div', { class: 'ubm-muted', text: 'No posts in this time.' });

  /**
   * Rankings behind tabs. The one before stays until the next is there, and the
   * room for the longest is kept: with less of it the card would scroll back,
   * and the tabs would move away under the finger.
   * @param {!Object<string, {count: ?number,
   *     draw: function(): (!HTMLElement|!Promise<!HTMLElement>)}>} lists By the
   *     name of their tab. `count` is the number of posts, null when unknown.
   * @param {string} selected
   * @param {function(string)=} onSelect Called for a tab the viewer picks.
   * @return {!Array<!HTMLElement>}
   */
  function buildRankingTabs(lists, selected, onSelect = () => {}) {
    const ranking = el('div', { class: 'ubm-ranking', text: 'Loading…' });
    let shown;
    const tabs = el('div', { class: 'ubm-segments ubm-rank-tabs', role: 'group', 'aria-label': 'Uploads to rank' });
    const show = async (name, step = 0) => {
      shown = name;
      for (const tab of tabs.children) {
        tab.setAttribute('aria-pressed', `${tab.dataset.list === name}`);
      }
      const { count, draw } = lists[name];
      ranking.setAttribute('aria-busy', 'true');
      const next = count === 0 ? noPosts() : await draw();
      // Another tab was picked meanwhile.
      if (shown !== name) return;
      ranking.removeAttribute('aria-busy');
      const height = ranking.offsetHeight;
      ranking.style.minHeight = `${height}px`;
      ranking.replaceChildren(next);
      enter(next, sideways(step));
      easeHeight(ranking, height);
    };
    tabs.append(...Object.entries(lists).map(([name, { count }]) => el('button', {
      type: 'button', 'data-list': name,
      text: count === null ? name : `${name} (${count.toLocaleString('en-US')})`,
      onclick: () => pick(name),
    })));
    show(selected);
    return [tabs, ranking];

    function pick(name) {
      const names = Object.keys(lists);
      const chosen = () => tabs.querySelector('[aria-pressed="true"]');
      const step = names.indexOf(name) - names.indexOf(chosen().dataset.list);
      if (step === 0) return;
      const mark = measureMark(chosen());
      show(name, step);
      slideMark(mark, chosen());
      onSelect(name);
    }
  }

  // --- Danbooru's own report ------------------------------------------------
  const reports = new Map();

  /**
   * The ranking since a day, for an artist with too many posts to read. The
   * report has the uploaders' names only, with spaces for the underscores, so
   * the colours of their levels are asked for by name.
   */
  async function loadReport(tag, from) {
    const rows = await fetchList('/reports/posts.json', {
      'search[tags]': `${tag} status:any`, 'search[group]': 'uploader',
      'search[group_limit]': RANK_SHOWN, 'search[from]': from,
    });
    const ranked = rows.map(({ uploader, posts }) => ({ name: uploader.replace(/ /g, '_'), count: posts }));
    if (ranked.length === 0) return ranked;
    let users = [];
    try {
      users = await fetchList('/users.json', {
        'search[name_comma]': ranked.map(({ name }) => name).join(','),
        limit: RANK_SHOWN, only: 'id,name,level_string',
      });
    } catch (err) {
      console.warn(LOG_PREFIX, 'users not loaded, the ranking goes without their colours', err);
    }
    return ranked.map(row => ({ ...users.find(user => user.name === row.name), ...row }));
  }

  /** A report asked for once a page. A failure is not kept. */
  function fetchReport(tag, from) {
    const key = `${tag} ${from}`;
    if (!reports.has(key)) {
      const request = loadReport(tag, from);
      reports.set(key, request);
      request.catch(err => {
        console.warn(LOG_PREFIX, 'report not loaded', { tag, from, error: err.message });
        reports.delete(key);
      });
    }
    return reports.get(key);
  }

  /**
   * The tab of the time since then, for an artist with too many posts to read
   * them all. Those of the time are read when they are few enough, for a report
   * does not tell their status. Either is asked for when the tab is first
   * looked at.
   * @param {string} tag
   * @param {?number} count
   * @param {number} time
   */
  function periodOf(tag, count, time) {
    const dayOf = ms => new Date(ms).toISOString().slice(0, 10);
    const drawPosts = async () => {
      // A day more: the site's day may begin later than the one here.
      const posts = await fetchPosts(`${tag} date:>=${dayOf(time - 24 * 60 * 60 * 1000)}`);
      const { count: found, draw } = postsSince(posts, tag, time);
      return found > 0 ? draw() : noPosts();
    };
    const drawReport = async () => {
      const from = dayOf(time);
      const rows = await fetchReport(tag, from);
      // The count is some hours old, and the report is not.
      const total = Math.max(count ?? 0, rows.reduce((sum, row) => sum + row.count, 0));
      return rows.length > 0 ? buildRanking(rows, total, `${tag} date:>=${from}`) : noPosts();
    };
    const draw = count !== null && count <= LIVE_MAX_POSTS ? drawPosts : drawReport;
    return {
      count,
      // What failed has been logged where it was asked for.
      draw: () => draw().catch(() => el('div', { text: 'Could not load the ranking.' })),
    };
  }

  function fullRankingLink(tag) {
    const params = new URLSearchParams({
      'search[tags]': `${tag} status:any`, 'search[group]': 'uploader',
      'search[from]': '2005-01-01',
    });
    return newTabLink(`/reports/posts?${params}`, { text: 'Full ranking' });
  }

  // --- Touch ----------------------------------------------------------------
  /**
   * Whether a click came from a finger. Older Safari does not say; there the
   * answer is whether the main pointer can hover, and not whether the screen
   * takes touches, which is true of a PC with a pen tablet.
   */
  const isFinger = e =>
    e.pointerType ? e.pointerType === 'touch' : matchMedia('(hover: none)').matches;

  // --- The back button of a phone -------------------------------------------
  const BACK_MARK = 'ubmPanelOpen';

  /**
   * Entries of the browser's history for an open panel and the card in it, so
   * that going back closes those one by one and not the page. An entry holds its
   * depth: 1 for the panel, 2 for the card. Danbooru-Insights does the same with
   * marks of its own: an entry of its window may lie on top of ours, and is
   * never gone back over from here.
   * @param {function()} onBack
   */
  function createBackEntry(onBack) {
    let wanted = 0;
    let leaving = false;
    const depth = () => Number(history.state?.[BACK_MARK] ?? 0);

    function settle() {
      if (leaving) return;
      while (depth() < wanted) {
        history.pushState({ ...history.state, [BACK_MARK]: depth() + 1 }, '');
      }
      if (depth() > wanted) {
        leaving = true;
        history.go(wanted - depth());
      }
    }

    window.addEventListener('popstate', () => {
      if (leaving) {
        leaving = false;
        // Opened again before the browser had gone back.
        settle();
      } else if (depth() > wanted) {
        // An entry left under another script's window, with no panel to close.
        settle();
      } else if (depth() < wanted && !history.state?.diModalOpen) {
        wanted = depth();
        onBack();
      }
    });

    function want(next) {
      wanted = next;
      settle();
    }
    return {
      take: () => want(1),
      // The entry stays when the card closes by itself: a list scrolled under
      // the finger is no time to go back. The panel then closes with it.
      deepen: () => { if (wanted === 1) want(2); },
      drop: () => want(0),
    };
  }

  // --- Opening and closing in motion ----------------------------------------
  const stillMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const LEAVING = 'ubm-leaving';
  const MOVE = 'ubm-move';
  const FADE = null;
  const GROW = 'translateY(14px) scale(0.96)';
  const DROP = 'translateY(-14px)';
  const panelMotion = () => (matchMedia(PHONE_QUERY).matches ? GROW : DROP);

  /**
   * The node is in full sight before it stands still: a move as short as the
   * fade would be over while there is little of it to see.
   * @param {!HTMLElement} node
   * @param {?string} from Where it comes from, as a `transform`.
   */
  function enter(node, from) {
    if (stillMotion.matches) return;
    node.animate([{ opacity: 0 }, {}], { duration: 260, easing: 'ease-out' });
    if (from) {
      node.animate([{ transform: from }, {}], { id: MOVE, duration: 400, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' });
    }
  }

  /**
   * Takes the node out of the page once it has faded. It is closed for everyone
   * from the start: inert, it takes no tap and no focus, so nothing has to wait
   * for the end.
   */
  function leave(node, to) {
    // A fixed box goes by a moving parent and not by the window: a card still
    // fading in a panel would jump.
    for (const inner of node.querySelectorAll(`.${LEAVING}`)) inner.remove();
    if (stillMotion.matches) {
      node.remove();
      return;
    }
    node.classList.add(LEAVING);
    node.inert = true;
    const remove = () => node.remove();
    node.animate([{}, { opacity: 0, ...to && { transform: to } }],
        { duration: 240, easing: 'ease-in-out', fill: 'forwards' })
        .finished.then(remove, remove);
  }

  // --- From one tab to the next ---------------------------------------------
  const SLIDE = { duration: 320, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' };
  const SIDES = ['top', 'right', 'bottom', 'left'];
  /** Where new content comes from: the side its tab lies on, 0 for no side. */
  const sideways = step => (step === 0 ? FADE : `translateX(${20 * Math.sign(step)}px)`);

  /** Where the green of a chosen button is now, which may still be sliding. */
  function measureMark(button) {
    const box = button.getBoundingClientRect();
    const style = getComputedStyle(button, '::before');
    return Object.fromEntries(SIDES.map(side => [side, {
      inset: parseFloat(style[side]),
      at: box[side] + parseFloat(style[side]) * (side === 'top' || side === 'left' ? 1 : -1),
    }]));
  }

  /**
   * @param {?Object} from What {@link measureMark} gave before the change.
   * @param {?HTMLElement} button The button chosen now.
   */
  function slideMark(from, button) {
    if (stillMotion.matches || !from || !button) return;
    const to = measureMark(button);
    if (SIDES.every(side => Math.abs(from[side].at - to[side].at) < 0.5)) return;
    button.animate([Object.fromEntries(SIDES.map(side => {
      const way = from[side].at - to[side].at;
      return [side, `${to[side].inset + (side === 'top' || side === 'left' ? way : -way)}px`];
    })), {}], { ...SLIDE, pseudoElement: '::before' });
  }

  /** Lets what lies under the node move to its new place instead of jumping. */
  function easeHeight(node, before) {
    const after = node.offsetHeight;
    if (stillMotion.matches || before === after) return;
    node.animate([before, after].map(height => ({ height: `${height}px`, overflow: 'hidden' })), SLIDE);
  }

  // --- For visitors ---------------------------------------------------------
  function isLoggedIn() {
    const { currentUserId } = document.body.dataset;
    return Boolean(currentUserId) && currentUserId !== 'null';
  }

  /**
   * What a visitor gets for any panel: only members can upload, and some of the
   * numbers are for members only. Danbooru's own menu has the login link.
   */
  const LOGIN_PANEL = {
    cls: 'ubm-login',
    label: 'Log in to use Upload Bounty',
    build(panel, close) {
      panel.append(
          el('div', { text: 'Only members can upload, so log in to use the bounty list and the artists\' cards.' }),
          el('button', { type: 'button', class: 'ubm-close', 'aria-label': 'Close', text: '×', onclick: () => close() }));
      return { closeInner: () => false };
    },
  };

  // --- The panel itself -----------------------------------------------------
  const FOCUSABLE_SELECTOR = 'button:not(:disabled), input:not(:disabled), a[href]';

  /**
   * A dialog under a button: a popover, or on a phone a fixed panel over the
   * dimmed page, which going back closes too. For a visitor it is
   * {@link LOGIN_PANEL} instead.
   * @param {!HTMLElement} trigger
   * @param {{cls: string, label: string,
   *     build: function(!HTMLElement, function(), function()):
   *         {closeInner: function(): boolean}}} options
   *     `build` fills the panel, given its element, what closes it, and what to
   *     call when a tap opens something inside. `closeInner` closes that and says
   *     whether anything was open: Escape and going back take it first.
   */
  function attachPanel(trigger, options) {
    const { cls, label, build } = isLoggedIn() ? options : LOGIN_PANEL;
    let panel = null;
    let backdrop = null;
    let content = null;
    const back = createBackEntry(() => {
      if (!content.closeInner()) close();
    });

    function close({ focus = true } = {}) {
      if (!panel) return;
      content.closeInner();
      leave(panel, panelMotion());
      leave(backdrop, FADE);
      panel = null;
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick, true);
      trigger.setAttribute('aria-expanded', 'false');
      if (focus) trigger.focus({ preventScroll: true });
      back.drop();
    }

    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!content.closeInner()) close();
        return;
      }
      if (e.key !== 'Tab') return;
      const stops = [...panel.querySelectorAll(FOCUSABLE_SELECTOR)]
          .filter(node => !node.closest('[inert]') && (node.checkVisibility?.() ?? true));
      const first = stops[0];
      const last = stops[stops.length - 1];
      const active = document.activeElement;
      const outside = !panel.contains(active);
      if (e.shiftKey ? active === first || !stops.includes(active) : active === last || outside) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }

    function onClick(e) {
      if (panel.contains(e.target) || trigger.contains(e.target)) return;
      // Danbooru puts the tooltips of our user links outside the panel.
      if (e.target.closest('[data-tippy-root]')) return;
      close({ focus: false });
    }

    function open() {
      panel = el('div', { class: `ubm-panel ${cls}`, role: 'dialog', 'aria-label': label, tabindex: '-1' });
      backdrop = el('div', { class: 'ubm-backdrop' });
      // The forum turns its pages on a swipe anywhere in the body.
      for (const node of [panel, backdrop]) {
        for (const type of ['touchstart', 'touchend']) {
          node.addEventListener(type, e => e.stopPropagation(), { passive: true });
        }
      }
      content = build(panel, close, back.deepen);
      document.body.append(backdrop, panel);
      const at = trigger.getBoundingClientRect();
      const left = Math.max(16, Math.min(at.left, document.documentElement.clientWidth - panel.offsetWidth - 16));
      panel.style.setProperty('--ubm-top', `${at.bottom + scrollY + 6}px`);
      panel.style.setProperty('--ubm-left', `${left + scrollX}px`);
      trigger.setAttribute('aria-expanded', 'true');
      document.addEventListener('keydown', onKey);
      // Capturing: a click may redraw the list, and its target would then be
      // outside of the panel by the time it bubbled up here.
      document.addEventListener('click', onClick, true);
      if (matchMedia(PHONE_QUERY).matches) back.take();
      // Not the search box: a phone would open its keyboard over the list.
      panel.focus({ preventScroll: true });
      enter(panel, panelMotion());
      enter(backdrop, FADE);
    }

    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.addEventListener('click', () => (panel ? close() : open()));
  }

  // ==========================================================================
  // === Bounty thread: the artist list (/forum_topics/24186) =================
  // ==========================================================================

  const THREAD_PATH_RE = /^\/forum_topics\/24186(?!\d)/;
  const THREAD_HEADING_SELECTOR = 'div#c-forum-topics div#a-show > h1';
  const THREAD_PAGE_SIZE = 20;
  const THREAD_STYLE_TAG_ID = 'ubm-bt-styles';
  const THREAD_PREFS_KEY = 'ubm_bt_prefs_v1';
  const THREAD_SEEN_KEY = 'ubm_bt_seen_v1';
  /** The sort modes in the order of the columns, each with its first direction. */
  const THREAD_SORTS = {
    name: { label: 'Name', dir: 'asc' },
    posts: { label: 'Count', dir: 'desc' },
    approver: { label: 'Approver', dir: 'asc' },
    date: { label: 'Date', dir: 'desc' },
  };

  const THREAD_CSS = `
    /* With the element's name: Danbooru's own rules for a button are (0,2,1). */
    button.ubm-bt-trigger {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      margin-left: 10px;
      padding: 0;
      vertical-align: middle;
      /* "middle" is the middle of the small letters, which lies under that of
         the bold heading. */
      transform: translateY(-2px);
      background: transparent;
      border: 1px solid transparent;
      border-radius: 5px;
      cursor: pointer;
      line-height: 0;
    }
    button.ubm-bt-trigger:not(:disabled):is(:hover, :active) {
      box-shadow: none;
      background: rgba(34, 197, 94, 0.1);
      border-color: rgba(34, 197, 94, 0.3);
    }
    .ubm-bt-trigger:focus-visible {
      outline: 2px solid #22c55e;
      outline-offset: 2px;
    }
    button.ubm-bt-trigger[aria-expanded="true"]:not(:disabled) {
      background: rgba(34, 197, 94, 0.15);
      border-color: #22c55e;
    }
    .ubm-bt-trigger svg { width: 32px; height: 32px; }

    .ubm-bt-popover {
      width: min(780px, calc(100vw - 32px));
      max-height: min(70vh, 600px);
    }
    .ubm-bt-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      border-bottom: 1px solid var(--ubm-bt-border);
    }
    .ubm-bt-title { font-weight: 600; margin-right: auto; }
    .ubm-bt-check {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 12px;
      font-weight: normal;
      cursor: pointer;
      user-select: none;
    }
    .ubm-bt-search { position: relative; flex: 1 0 100%; }
    .ubm-panel .ubm-bt-search input {
      width: 100%;
      height: 32px;
      padding: 4px 36px 4px 10px;
      background: var(--form-input-background, #ffffff);
      color: var(--ubm-bt-text);
      border: 1px solid var(--form-input-border-color, #d1d5db);
      border-radius: 4px;
      font-size: 13px;
    }
    .ubm-panel .ubm-bt-search .ubm-close { position: absolute; top: 2px; right: 2px; }
    .ubm-panel .ubm-bt-search input:placeholder-shown + .ubm-close { display: none; }

    .ubm-bt-body {
      flex: 1;
      /* Rows that come in from the side are no reason to scroll there. */
      overflow: hidden auto;
      overscroll-behavior: contain;
      /* Keeps the rows in place when a filter makes the scrollbar go. */
      scrollbar-gutter: stable;
    }
    /* Fixed columns: their widths must not follow the names of each page. */
    .ubm-bt-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .ubm-bt-table th {
      position: sticky;
      top: 0;
      z-index: 1;
      padding: 8px 12px;
      background: var(--ubm-bt-bg);
      border-bottom: 1px solid var(--ubm-bt-border);
      text-align: left;
      font-weight: 600;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--ubm-bt-text-muted);
    }
    .ubm-bt-table td {
      padding: 7px 12px;
      border-bottom: 1px solid var(--ubm-bt-border);
      vertical-align: top;
    }
    .ubm-bt-table tr:last-child td { border-bottom: none; }
    .ubm-bt-table tbody tr:hover { background: var(--ubm-bt-row-hover); }
    .ubm-bt-table tbody tr.ubm-bt-group { background: var(--ubm-bt-btn-bg); }
    .ubm-bt-table .ubm-bt-group td {
      padding-top: 4px;
      padding-bottom: 4px;
      font-size: 11px;
      font-weight: 600;
      color: var(--ubm-bt-text-muted);
    }
    .ubm-bt-table .ubm-bt-col-posts {
      width: 110px;
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .ubm-bt-table .ubm-bt-col-approver { width: 185px; }
    .ubm-bt-table .ubm-bt-col-date { width: 105px; }
    .ubm-bt-table .ubm-bt-col-state { width: 110px; }
    .ubm-bt-sub {
      color: var(--ubm-bt-text-muted);
      font-size: 11px;
      overflow-wrap: anywhere;
    }
    .ubm-bt-name { display: flex; align-items: flex-start; gap: 6px; }
    .ubm-panel a.ubm-bt-tag-link {
      min-width: 0;
      overflow-wrap: anywhere;
      font-weight: 500;
    }
    .ubm-panel a.ubm-bt-posts-btn {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      margin: -2px 0;
      color: var(--ubm-bt-text-muted);
      border: 1px solid transparent;
      border-radius: 3px;
      line-height: 0;
    }
    .ubm-panel a.ubm-bt-posts-btn:hover {
      color: var(--ubm-bt-text);
      border-color: var(--ubm-bt-border);
    }
    .ubm-panel a.ubm-bt-new, .ubm-panel a.ubm-bt-new:hover {
      flex: none;
      padding: 1px 6px;
      background: #0969da;
      color: #ffffff;
      border-radius: 9px;
      font-size: 11px;
      font-weight: 600;
      line-height: 16px;
    }
    .ubm-panel .ubm-bt-col-date a { color: var(--ubm-bt-text-muted); }
    .ubm-bt-phone-only { display: none; }

    /* Only the name: who recommended a finished artist, and when, still counts. */
    .ubm-panel .ubm-bt-row-completed a.ubm-bt-tag-link {
      text-decoration: line-through;
      color: var(--ubm-bt-text-muted);
    }

    .ubm-bt-pagination {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      align-items: center;
      gap: 4px;
      padding: 8px 12px;
      border-top: 1px solid var(--ubm-bt-border);
    }
    .ubm-panel .ubm-bt-pagination button {
      min-width: 28px;
      height: 28px;
      padding: 0 6px;
      color: var(--ubm-bt-text);
      border: 1px solid var(--ubm-bt-border);
      border-radius: 4px;
      box-shadow: none;
      font-size: 12px;
    }
    .ubm-bt-pagination button::after {
      content: "";
      position: absolute;
      inset: 0;
      z-index: -2;
      border-radius: 3px;
      background: var(--ubm-bt-btn-bg);
    }
    .ubm-panel .ubm-bt-pagination button:not(:disabled):hover { background: none; }
    .ubm-bt-pagination button:not(:disabled):hover::after { background: var(--ubm-bt-row-hover); }
    .ubm-panel .ubm-bt-pagination button[aria-current] { border-color: transparent; color: #ffffff; }
    .ubm-bt-pagination [aria-current]::before { inset: -1px; border-radius: 4px; }
    .ubm-panel .ubm-bt-pagination button:disabled { opacity: 0.5; cursor: not-allowed; }
    .ubm-bt-empty { padding: 24px; text-align: center; color: var(--ubm-bt-text-muted); }

    @media (max-width: 800px) {
      .ubm-bt-table th, .ubm-bt-table td { padding-left: 8px; padding-right: 8px; }
      .ubm-bt-table .ubm-bt-col-posts { width: 95px; }
      .ubm-bt-table .ubm-bt-col-approver { width: 150px; }
      .ubm-bt-table .ubm-bt-col-date { width: 88px; }
      .ubm-bt-table .ubm-bt-col-state { width: 100px; }
    }
    /* A phone: each row of the table is an entry of a list. */
    @media ${PHONE_QUERY} {
      .ubm-bt-header > .ubm-close { order: 1; }
      .ubm-bt-search { order: 2; }
      .ubm-bt-header > .ubm-segments { order: 3; flex: 1 0 100%; }
      .ubm-bt-check { order: 4; min-height: 28px; margin-right: 8px; }
      /* A smaller text makes iOS zoom the page in when the box is tapped. */
      .ubm-panel .ubm-bt-search input { height: 40px; font-size: 16px; }
      .ubm-bt-body { scrollbar-gutter: auto; }
      .ubm-bt-table, .ubm-bt-table tbody { display: block; }
      .ubm-bt-table thead { display: none; }
      .ubm-bt-table tr {
        display: grid;
        grid-template-columns: auto auto 1fr;
        gap: 3px 4px;
        padding: 10px 12px;
        border-bottom: 1px solid var(--ubm-bt-border);
      }
      .ubm-bt-table tr:last-child { border-bottom: none; }
      .ubm-bt-table tbody tr:not(.ubm-bt-group):hover { background: none; }
      .ubm-bt-table tr.ubm-bt-group { display: block; padding: 5px 12px; }
      .ubm-bt-table td { display: block; padding: 0; border: none; width: auto !important; }
      .ubm-bt-table td.ubm-bt-col-name { grid-area: 1 / 1 / auto / span 3; padding-right: 84px; }
      .ubm-bt-table td.ubm-bt-col-state { grid-area: 1 / 3; justify-self: end; }
      .ubm-bt-table td.ubm-bt-col-posts { grid-area: 2 / 1; text-align: left; font-size: 12px; }
      .ubm-bt-table td.ubm-bt-col-posts > * { display: inline; font-size: 12px; }
      .ubm-bt-table td.ubm-bt-col-date { grid-area: 2 / 2; font-size: 12px; }
      .ubm-bt-table td.ubm-bt-col-approver { grid-area: 3 / 1 / auto / span 3; }
      .ubm-bt-approver > * { display: inline; }
      .ubm-bt-table .ubm-bt-phone-only { display: inline; }
      .ubm-panel a.ubm-bt-tag-link { font-size: 15px; }
      .ubm-panel a.ubm-bt-posts-btn { width: 36px; height: 36px; margin: -8px 0; }
      .ubm-bt-sub { font-size: 12px; }
      .ubm-panel .ubm-bt-pagination button { min-width: 34px; height: 36px; }
      .ubm-bt-pagination { gap: 3px; padding: 8px 4px; }
    }
  `;

  // --- Preferences ----------------------------------------------------------
  function loadThreadPrefs() {
    const prefs = { sort: 'date', dir: 'desc', hideCompleted: false, mineFirst: true };
    try {
      const saved = JSON.parse(localStorage.getItem(THREAD_PREFS_KEY)) ?? {};
      if (Object.hasOwn(THREAD_SORTS, saved.sortMode)) prefs.sort = saved.sortMode;
      if (['asc', 'desc'].includes(saved.sortDir)) prefs.dir = saved.sortDir;
      prefs.hideCompleted = saved.hideCompleted === true;
      prefs.mineFirst = saved.mineFirst !== false;
    } catch (err) {
      console.warn(LOG_PREFIX, 'preferences not read, defaults used', err);
    }
    return prefs;
  }

  function saveThreadPrefs({ sort, dir, hideCompleted, mineFirst }) {
    try {
      localStorage.setItem(THREAD_PREFS_KEY,
          JSON.stringify({ sortMode: sort, sortDir: dir, hideCompleted, mineFirst }));
    } catch (err) {
      console.warn(LOG_PREFIX, 'preferences not saved', err);
    }
  }

  // --- What came in since the last visit ------------------------------------
  const VISIT_MS = 12 * 60 * 60 * 1000;

  /**
   * Takes the thread as read up to its newest post in the data, and returns the
   * post that the visit before had come to: every later one is new. Opening the
   * list again within hours is still the same visit, or the marks would be gone
   * after one look. On the first visit nothing is new.
   */
  function readThread(newestId) {
    const now = Date.now();
    try {
      const saved = JSON.parse(localStorage.getItem(THREAD_SEEN_KEY));
      const isKnown = [saved?.before, saved?.seen, saved?.at].every(Number.isFinite);
      const { before, seen, at } = isKnown ? saved : { before: newestId, seen: newestId, at: now };
      const visit = Math.abs(now - at) < VISIT_MS ? { before, at } : { before: seen, at: now };
      localStorage.setItem(THREAD_SEEN_KEY,
          JSON.stringify({ ...visit, seen: Math.max(seen, newestId) }));
      return visit.before;
    } catch (err) {
      console.warn(LOG_PREFIX, 'last visit not known, nothing marked as new', err);
      return newestId;
    }
  }

  // --- Sort and search ------------------------------------------------------
  /** Unknown counts and dates come below every known one. */
  const THREAD_SORT_KEYS = {
    name: a => a.tag,
    posts: a => a.posts ?? -1,
    approver: a => (a.approvers[0]?.name ?? '').toLowerCase(),
    date: a => a.registeredAt ?? '',
  };

  function sortArtists(artists, sort, dir) {
    const key = THREAD_SORT_KEYS[sort];
    const compare = (x, y) => (typeof x === 'number' ? x - y : x.localeCompare(y));
    const sign = dir === 'asc' ? 1 : -1;
    return [...artists].sort((a, b) =>
      sign * compare(key(a), key(b)) || a.tag.localeCompare(b.tag));
  }

  /**
   * Text as the search compares it: in one letter form (artists write their
   * names in mathematical letters), without case, underscores and spaces.
   */
  const searchable = text => text.normalize('NFKC').toLowerCase().replace(/[_\s]+/g, '');

  // What a search word was found in, the best first.
  const IN_NAME = 0;
  const IN_MAIN_SERIES = 1;
  const IN_APPROVER = 2;
  const IN_OTHER_WORK = 3;

  /** What an artist can be found by, `seen` for what the row shows anyway. */
  function searchTerms(artist) {
    const term = (name, rank, seen = false) =>
      ({ label: tagLabel(name), text: searchable(name), rank, seen });
    return [
      term(artist.tag, IN_NAME, true),
      ...artist.otherNames.map(name => term(name, IN_NAME)),
      ...artist.series.map(([name], i) =>
        term(name, i === 0 ? IN_MAIN_SERIES : IN_OTHER_WORK, i === 0)),
      ...artist.approvers.map(({ name }) => term(name, IN_APPROVER, true)),
      ...artist.works.map(name => term(name, IN_OTHER_WORK)),
    ];
  }

  /**
   * Whether every word is in something the artist can be found by.
   * @return {?{rank: number, unseen: !Array<string>}} null when not. `rank` is
   *     that of the word with the worst one, `unseen` the matches the row would
   *     not show otherwise, the closest first.
   */
  function matchArtist(terms, words) {
    const unseen = new Set();
    let rank = IN_NAME;
    for (const word of words) {
      const hits = terms.filter(term => term.text.includes(word));
      if (hits.length === 0) return null;
      rank = Math.max(rank, Math.min(...hits.map(term => term.rank)));
      if (hits.some(term => term.seen)) continue;
      const wordsIn = term => words.filter(w => term.text.includes(w)).length;
      hits.sort((a, b) => wordsIn(b) - wordsIn(a) || a.text.length - b.text.length);
      unseen.add(hits[0].label);
    }
    return { rank, unseen: [...unseen] };
  }

  // --- Rows -----------------------------------------------------------------
  function stateBadge(completed) {
    return el('span', {
      class: `ubm-bt-badge${completed ? ' ubm-bt-badge--completed' : ''}`,
      text: completed ? '✓ Completed' : '● Active',
    });
  }

  function seriesLine({ series, seriesCount, statsPosts }) {
    if (series.length === 0) return null;
    const [name, posts] = series[0];
    const more = seriesCount > 1 ? ` and\u00a0${seriesCount - 1}\u00a0more` : '';
    return el('div', {
      class: 'ubm-bt-sub',
      title: series.map(([other, n]) => `${tagLabel(other)}: ${counted(n, 'post')}`).join('\n'),
    }, el('span', { class: 'ubm-copyright', text: tagLabel(name) }),
    ` ${percent(posts, statsPosts)}${more}`);
  }

  function buildRow(artist, matches, listCard, isNew) {
    const link = newTabLink(
        artistPath(artist.tag),
        { class: 'ubm-bt-tag-link tag-type-1', text: artist.label });
    const postsTitle = `View ${artist.label} posts`;
    const name = el('td', { class: 'ubm-bt-col-name' },
        el('div', { class: 'ubm-bt-name' }, link, newTabLink(postsUrl(artist.tag), {
          class: 'ubm-bt-posts-btn', title: postsTitle, 'aria-label': postsTitle, svg: POSTS_ICON_SVG,
        }), isNew ? newTabLink(forumPermalink(artist.postIds), {
          class: 'ubm-bt-new', title: 'Open the new forum post', text: 'New',
        }) : null),
        seriesLine(artist),
        matches.length > 0 ?
          el('div', { class: 'ubm-bt-sub', text: `Matches: ${matches.join(', ')}` }) : null);
    listCard.attach(name, link, artist);

    const posts = el('td', { class: 'ubm-bt-col-posts' },
        el('div', {},
            artist.posts?.toLocaleString('en-US') ?? UNKNOWN,
            el('span', { class: 'ubm-bt-phone-only', text: artist.posts === 1 ? ' post' : ' posts' }),
            artist.growth > 0 ? el('span', {
              class: 'ubm-bt-sub',
              title: `${counted(artist.growth, 'post')} in the last 30 days`,
              text: ` (+${artist.growth})`,
            }) : null),
        artist.since === null ? null : el('div', {
          class: 'ubm-bt-sub',
          title: `${counted(artist.since, 'post')} since ${artist.registeredOn}`,
        }, el('span', { class: 'ubm-bt-phone-only', text: ' · ' }),
        `${artist.since.toLocaleString('en-US')} since`));

    const approvers = artist.approvers.map(approver => el('div', { class: 'ubm-bt-approver' },
        el('div', {}, userLink(approver.name, approver.user)),
        el('span', { class: 'ubm-bt-phone-only ubm-muted', text: ' · ' }),
        el('div', { class: 'ubm-bt-sub', text: activityText(approver) })));

    const permalink = forumPermalink(artist.postIds);
    return el('tr', { class: artist.completed ? 'ubm-bt-row-completed' : null },
        name,
        posts,
        el('td', { class: 'ubm-bt-col-approver' }, ...approvers.length > 0 ? approvers : [UNKNOWN]),
        el('td', { class: 'ubm-bt-col-date' }, permalink ? newTabLink(permalink, {
          title: 'Open the forum post', text: artist.registeredOn,
        }) : artist.registeredOn),
        el('td', { class: 'ubm-bt-col-state' }, stateBadge(artist.completed)));
  }

  // --- An artist's card over the list ---------------------------------------
  const CARD_OPEN_DELAY_MS = 300;
  const CARD_CLOSE_DELAY_MS = 150;
  const CARD_GAP = 8;

  /**
   * The card of the artist page in a small window, for every name of the list.
   * A tap on a name opens it over the dimmed list. For a resting mouse or the
   * keyboard's focus it opens beside the name, and a click follows the link as
   * ever.
   * @param {!HTMLElement} panel
   * @param {function()} onTapOpen
   */
  function createListCard(panel, onTapOpen) {
    // The open card: {card, shade, name, by}. No shade beside a name.
    let shown = null;
    let timer = null;
    // While a closed card gives the focus back to the name, which is not to
    // open it again.
    let isGivingBack = false;
    // Kept from one artist to the next, to compare them by the same period.
    let period = '30 days';

    function setInert(inert) {
      for (const node of panel.querySelectorAll(`:scope > :not(.${LEAVING})`)) node.inert = inert;
    }

    function close() {
      clearTimeout(timer);
      if (!shown) return;
      const { card, shade, name } = shown;
      const hadFocus = card.contains(document.activeElement);
      shown = null;
      leave(card, shade ? GROW : FADE);
      if (shade) {
        leave(shade, FADE);
        setInert(false);
        isGivingBack = true;
        name.focus({ preventScroll: true });
        isGivingBack = false;
      } else if (hadFocus) {
        // Not the name: the focus would open the card again.
        panel.focus({ preventScroll: true });
      }
    }

    function build(name, artist, cls, role) {
      const card = el('div', {
        class: `ubm-artist-card ubm-card-over ${cls}`, role, tabindex: '-1',
        'aria-label': `Upload Bounty of ${artist.label}`,
      });
      buildArtistCard(card, close, artist, {
        page: name.href, period, onPeriod: picked => { period = picked; },
      });
      return card;
    }

    function openOver(name, artist) {
      close();
      const card = build(name, artist, '', 'dialog');
      const shade = el('div', { class: 'ubm-card-shade', onclick: close });
      setInert(true);
      // The card is fixed: it goes by the window only once the panel stands still.
      panel.getAnimations().find(({ id }) => id === MOVE)?.finish();
      shown = { card, shade, name, by: 'tap' };
      panel.append(shade, card);
      card.focus({ preventScroll: true });
      enter(shade, FADE);
      enter(card, GROW);
      onTapOpen();
    }

    /**
     * Beside the name's column, so that the other names stay in reach. In a
     * window too narrow for that, under or over the name, as high as fits.
     */
    function place({ card, name }) {
      const box = panel.getBoundingClientRect();
      const at = name.getBoundingClientRect();
      const column = name.closest('td').getBoundingClientRect().right;
      const width = document.documentElement.clientWidth;
      let left = column;
      let top = Math.max(CARD_GAP, Math.min(at.top - 80, innerHeight - card.offsetHeight - CARD_GAP));
      if (column + card.offsetWidth + CARD_GAP > width) {
        const below = innerHeight - at.bottom;
        const height = Math.min(card.offsetHeight, Math.max(below, at.top) - 2 * CARD_GAP);
        card.style.height = `${height}px`;
        left = Math.min(at.left, width - card.offsetWidth - CARD_GAP);
        top = below >= at.top ? at.bottom + CARD_GAP / 2 : at.top - CARD_GAP / 2 - height;
      }
      card.style.left = `${left - box.left - panel.clientLeft}px`;
      card.style.top = `${top - box.top - panel.clientTop}px`;
    }

    function openBeside(name, artist, by) {
      if (shown?.name === name) return;
      close();
      const card = build(name, artist, 'ubm-card-beside', 'group');
      card.addEventListener('pointerenter', () => clearTimeout(timer));
      card.addEventListener('pointerleave', closeSoon);
      shown = { card, shade: null, name, by };
      panel.append(card);
      place(shown);
      enter(card, FADE);
    }

    function closeSoon(e) {
      if (e.pointerType === 'touch' || shown?.shade) return;
      clearTimeout(timer);
      timer = setTimeout(close, CARD_CLOSE_DELAY_MS);
    }

    /** Gives an artist's name the card. The mouse may go to it through the cell. */
    function attach(cell, name, artist) {
      name.addEventListener('pointerenter', e => {
        if (e.pointerType === 'touch') return;
        clearTimeout(timer);
        timer = setTimeout(() => openBeside(name, artist, 'mouse'), CARD_OPEN_DELAY_MS);
      });
      name.addEventListener('pointerleave', e => {
        if (shown?.name === name) return;
        clearTimeout(timer);
        if (shown) closeSoon(e);
      });
      cell.addEventListener('pointerenter', () => {
        if (shown?.name === name) clearTimeout(timer);
      });
      cell.addEventListener('pointerleave', closeSoon);
      name.addEventListener('focus', () => {
        if (!isGivingBack && name.matches(':focus-visible')) openBeside(name, artist, 'focus');
      });
      // Only what the focus opened: a click in the card takes the focus from the
      // name too.
      name.addEventListener('blur', e => {
        if (shown?.by === 'focus' && !shown.card.matches(':hover')) closeSoon(e);
      });
      name.addEventListener('click', e => {
        if (!isFinger(e)) return;
        e.preventDefault();
        openOver(name, artist);
      });
    }

    panel.addEventListener('click', e => {
      if (shown && !shown.shade && !shown.card.contains(e.target) && !shown.name.contains(e.target)) close();
    });
    // The list scrolls inside the panel, and scroll events do not bubble. The
    // card scrolls as well.
    panel.addEventListener('scroll', e => {
      if (shown && !shown.shade && !shown.card.contains(e.target)) close();
    }, { capture: true, passive: true });

    return { attach, close, isOpen: () => shown !== null };
  }

  // --- The list -------------------------------------------------------------
  const NEW_GROUP = 'New since your last visit';
  const OWN_GROUP = 'Registered by you';
  const OTHER_GROUP = 'Others';
  const THREAD_GROUPS = [NEW_GROUP, OWN_GROUP, OTHER_GROUP];

  /**
   * The first and the last page and those beside the current one, null for a
   * gap: all of them would take several rows on a phone.
   */
  function pageNumbers(current, last) {
    const numbers = [];
    for (let page = 0; page <= last; page += 1) {
      if (page === 0 || page === last || Math.abs(page - current) <= 1) numbers.push(page);
      else if (numbers[numbers.length - 1] !== null) numbers.push(null);
    }
    return numbers;
  }

  /**
   * Fills the panel with the list. The header is built once and only the rows
   * and the page numbers are drawn again: replacing the search box while it is
   * typed in would break the input of Korean, Japanese and Chinese.
   */
  function buildThreadList(panel, close, onTapOpen, artists, prefs) {
    const listCard = createListCard(panel, onTapOpen);
    const terms = new Map(artists.map(a => [a, searchTerms(a)]));
    let words = [];
    let page = 0;
    // The artist that Hide completed keeps in view. It outlives the toggle:
    // taking the first row anew each time would move the list a page every
    // time the box is switched on and off.
    let anchor = null;
    let shown = [];

    const title = el('div', { class: 'ubm-bt-title' });
    const body = el('div', { class: 'ubm-bt-body' });
    const nav = el('nav', { class: 'ubm-bt-pagination', 'aria-label': 'Pagination' });

    const isViewer = ({ user }) => user && `${user.id}` === document.body.dataset.currentUserId;
    const isOwn = artist => artist.approvers.some(isViewer);

    const lastPost = artist => Math.max(0, ...artist.postIds);
    const readUpTo = readThread(Math.max(0, ...artists.map(lastPost)));
    /** Not for a post that the viewer wrote. */
    const isNew = artist => lastPost(artist) > readUpTo &&
        !(isOwn(artist) && artist.approvers.every(isViewer));

    /** A search has its own order, in which new posts do not lead. */
    const groupOf = artist => (words.length === 0 && isNew(artist) ? NEW_GROUP :
      prefs.mineFirst && isOwn(artist) ? OWN_GROUP : OTHER_GROUP);

    /**
     * The rows to list, as [artist, matches the row must name]. The groups
     * follow each other, each in the order of the sort.
     * A search puts the artists found by name first, then those found by their
     * largest series, then by their Approver, and the sort holds within each.
     */
    function select() {
      const found = artists
          .filter(a => !(prefs.hideCompleted && a.completed))
          .map(a => [a, matchArtist(terms.get(a), words)])
          .filter(([, match]) => match !== null);
      const matches = new Map(found);
      return sortArtists([...matches.keys()], prefs.sort, prefs.dir)
          .sort((a, b) => THREAD_GROUPS.indexOf(groupOf(a)) - THREAD_GROUPS.indexOf(groupOf(b)) ||
            matches.get(a).rank - matches.get(b).rank)
          .map(a => [a, matches.get(a).unseen]);
    }

    function goTo(nextPage) {
      const step = nextPage - page;
      page = nextPage;
      anchor = null;
      redraw(step);
      nav.querySelector('[aria-current]')?.focus({ preventScroll: true });
    }

    function drawPages() {
      const last = Math.ceil(shown.length / THREAD_PAGE_SIZE) - 1;
      const step = (label, text, target) => el('button', {
        type: 'button', 'aria-label': label, text,
        disabled: target < 0 || target > last ? '' : null, onclick: () => goTo(target),
      });
      nav.hidden = last < 1;
      nav.style.display = nav.hidden ? 'none' : '';
      nav.replaceChildren(
          step('Previous page', '‹', page - 1),
          ...pageNumbers(page, last).map(n => (n === null ? el('span', { text: '…' }) :
            el('button', {
              type: 'button', text: `${n + 1}`, 'aria-label': `Page ${n + 1}`,
              'aria-current': n === page ? 'page' : null, onclick: () => goTo(n),
            }))),
          step('Next page', '›', page + 1));
    }

    function draw() {
      listCard.close();
      shown = select();
      title.textContent = words.length > 0 ?
        `Bounty Artist List (${shown.length} / ${artists.length})` :
        `Bounty Artist List (${shown.length})`;
      const groups = shown.map(([artist]) => groupOf(artist));
      const isGrouped = groups.some(group => group !== OTHER_GROUP);
      const start = page * THREAD_PAGE_SIZE;
      const rows = shown.slice(start, start + THREAD_PAGE_SIZE).flatMap(([artist, matches], i) => {
        const row = buildRow(artist, matches, listCard, isNew(artist));
        const group = groups[start + i];
        if (!isGrouped || (i > 0 && groups[start + i - 1] === group)) return [row];
        const heading = `${group} (${groups.filter(other => other === group).length})`;
        return [el('tr', { class: 'ubm-bt-group' }, el('td', { colspan: '5', text: heading })), row];
      });
      const empty = words.length > 0 ? 'No artist, series or Approver matches.' :
        prefs.hideCompleted ? 'No active bounty artists.' : 'No bounty artists.';
      body.replaceChildren(rows.length === 0 ? el('div', { class: 'ubm-bt-empty', text: empty }) :
        el('table', { class: 'ubm-bt-table' },
            el('thead', {}, el('tr', {},
                el('th', { class: 'ubm-bt-col-name', text: 'Name' }),
                el('th', { class: 'ubm-bt-col-posts', text: 'Posts' }),
                el('th', { class: 'ubm-bt-col-approver', text: 'Approver' }),
                el('th', { class: 'ubm-bt-col-date', text: 'Registered' }),
                el('th', { class: 'ubm-bt-col-state', text: 'State' }))),
            el('tbody', {}, ...rows)));
      body.scrollTop = 0;
      drawPages();
      for (const button of sorts.children) {
        const { sort } = button.dataset;
        const active = sort === prefs.sort;
        const arrow = prefs.dir === 'asc' ? '▲' : '▼';
        button.textContent = THREAD_SORTS[sort].label + (active ? ` ${arrow}` : '');
        button.setAttribute('aria-pressed', `${active}`);
      }
    }

    /**
     * Draws after a choice, in motion. Not for the search: the list would blink
     * with each letter.
     * @param {number} step Towards which side the choice lies.
     */
    function redraw(step = 0) {
      const chosen = [() => sorts.querySelector('[aria-pressed="true"]'), () => nav.querySelector('[aria-current]')];
      const marks = chosen.map(find => find() && measureMark(find()));
      draw();
      chosen.forEach((find, i) => slideMark(marks[i], find()));
      enter(body.querySelector('tbody') ?? body.firstElementChild, sideways(step));
    }

    function sortBy(sort) {
      const names = Object.keys(THREAD_SORTS);
      const step = names.indexOf(sort) - names.indexOf(prefs.sort);
      prefs.dir = prefs.sort !== sort ? THREAD_SORTS[sort].dir :
        prefs.dir === 'asc' ? 'desc' : 'asc';
      prefs.sort = sort;
      saveThreadPrefs(prefs);
      page = 0;
      anchor = null;
      redraw(step);
    }

    function toggleCompleted(e) {
      const onPage = shown.slice(page * THREAD_PAGE_SIZE, (page + 1) * THREAD_PAGE_SIZE)
          .map(([artist]) => artist);
      prefs.hideCompleted = e.target.checked;
      saveThreadPrefs(prefs);
      const left = select().map(([artist]) => artist);
      anchor = [anchor, ...onPage].find(a => left.includes(a)) ?? null;
      page = anchor ? Math.floor(left.indexOf(anchor) / THREAD_PAGE_SIZE) : 0;
      redraw();
    }

    function toggleMine(e) {
      prefs.mineFirst = e.target.checked;
      saveThreadPrefs(prefs);
      page = 0;
      anchor = null;
      redraw();
    }

    function search() {
      words = input.value.split(/\s+/).map(searchable).filter(Boolean);
      page = 0;
      anchor = null;
      draw();
    }

    const input = el('input', {
      type: 'text', placeholder: 'Search artist, series or Approver',
      'aria-label': 'Search artist, series or Approver',
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search',
      oninput: search,
    });
    const clear = el('button', {
      type: 'button', class: 'ubm-close', 'aria-label': 'Clear the search', text: '×',
      onclick: () => {
        input.value = '';
        input.focus();
        search();
      },
    });
    const hide = el('input', { type: 'checkbox', onchange: toggleCompleted });
    hide.checked = prefs.hideCompleted;
    const mine = el('input', { type: 'checkbox', onchange: toggleMine });
    mine.checked = prefs.mineFirst;
    const sorts = el('div', { class: 'ubm-segments', role: 'group', 'aria-label': 'Sort by' },
        ...Object.keys(THREAD_SORTS).map(sort =>
          el('button', { type: 'button', 'data-sort': sort, onclick: () => sortBy(sort) })));

    panel.append(
        el('div', { class: 'ubm-bt-header' },
            title,
            artists.some(isOwn) ? el('label', {
              class: 'ubm-bt-check', title: 'The artists you registered come first',
            }, mine, 'Mine first') : null,
            el('label', { class: 'ubm-bt-check' }, hide, 'Hide completed'),
            sorts,
            el('button', { type: 'button', class: 'ubm-close', 'aria-label': 'Close', text: '×', onclick: () => close() }),
            el('div', { class: 'ubm-bt-search' }, input, clear)),
        body,
        nav);
    draw();

    return {
      closeInner() {
        const wasOpen = listCard.isOpen();
        listCard.close();
        return wasOpen;
      },
    };
  }

  async function initThread() {
    const heading = document.querySelector(THREAD_HEADING_SELECTOR);
    if (!heading) return;
    const data = await getBountyData({ fresh: true });
    if (!data) return;
    injectStyles(PANEL_STYLE_TAG_ID, PANEL_CSS);
    injectStyles(ARTIST_STYLE_TAG_ID, ARTIST_CSS);
    injectStyles(THREAD_STYLE_TAG_ID, THREAD_CSS);
    const artists = Object.keys(data.artists).map(tag => artistFrom(data, tag));
    const prefs = loadThreadPrefs();
    const trigger = el('button', {
      type: 'button', class: 'ubm-bt-trigger', 'aria-label': 'Show bounty artist list', svg: SCROLL_ICON_SVG,
    });
    attachPanel(trigger, {
      cls: 'ubm-bt-popover',
      label: 'Bounty artist list',
      build: (panel, close, onTapOpen) =>
        buildThreadList(panel, close, onTapOpen, artists, prefs),
    });
    heading.append(trigger);
  }

  // ==========================================================================
  // === The Upload Bounty card (/artists/<id>, and over the list) ============
  // ==========================================================================

  const ARTIST_PATH_RE = /^\/artists\/\d+(?:[/?]|$)/;
  const ARTIST_NAME_SELECTOR = '#c-artists #a-show a.heading';
  const ARTIST_STYLE_TAG_ID = 'ubm-artist-styles';

  const ARTIST_CSS = `
    /* The size, corners and colours of the button that Danbooru-Insights puts
       beside it. */
    button.ubm-artist-btn, button.ubm-artist-btn:not(:disabled):is(:hover, :active) {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      padding: 0;
      background: #f9f9f9;
      border: 1px solid #e1e4e8;
      border-radius: 6px;
      line-height: 0;
    }
    body:is([data-current-user-theme="dark"], [data-current-user-theme="halloween_night"], [data-current-user-theme="christmas_night"]) button.ubm-artist-btn:not(:disabled) {
      background: #2a2a44;
      border-color: #3a3a55;
    }
    button.ubm-artist-btn:focus-visible {
      outline: 2px solid #22c55e;
      outline-offset: 2px;
    }
    /* Its icon has a wide empty border, which beside ours looks like a gap. */
    .ubm-artist-btn + #tag-analytics-btn {
      margin-left: 0 !important;
      padding-left: 0 !important;
      padding-right: 0 !important;
    }
    .ubm-artist-btn--completed svg { filter: grayscale(1); opacity: 0.65; }
    /* Danbooru keeps the row on one line. With our button and the status text
       of Danbooru-Insights that would squeeze a short name into two. */
    @media ${PHONE_QUERY} {
      .ubm-artist-row { flex-wrap: wrap; row-gap: 0; padding-bottom: 6px; }
      .ubm-artist-row #tag-analytics-status { margin-left: 0 !important; }
    }

    .ubm-artist-card {
      width: min(440px, calc(100vw - 32px));
      max-height: min(80vh, 640px);
      overflow: hidden;
    }
    /* White text over a dark veil on the artist's own picture, so it does not
       follow the theme. */
    .ubm-banner {
      position: relative;
      isolation: isolate;
      flex: none;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 8px;
      min-height: 150px;
      padding: 12px 14px 8px;
      background: #2c2d3f;
      color: #ffffff;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.6);
      font-size: 12px;
      line-height: 1.45;
    }
    .ubm-banner-art, .ubm-banner-veil { position: absolute; inset: 0; z-index: -1; }
    .ubm-banner-art {
      background: url("/images/danbooru-logo-500x500.png") right 16px center / 120px 120px no-repeat;
    }
    .ubm-banner-veil {
      background: linear-gradient(90deg, rgba(12, 14, 28, 0.86), rgba(12, 14, 28, 0.66));
    }
    .ubm-panel .ubm-banner a { color: #ffffff; font-weight: 700; }
    .ubm-banner-top {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0 12px;
      align-items: start;
    }
    .ubm-banner-name {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 2px 8px;
      min-height: 28px;
      font-size: 16px;
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    /* The artist colour of Danbooru's dark themes, for the veil is always dark. */
    .ubm-banner-artist { color: var(--red-3, #ff8a8b); }
    /* Next to the name, or on a line of its own when fewer than three icons fit there. */
    .ubm-links {
      --ubm-before: 0px;
      --ubm-after: 0px;
      display: flex;
      flex: 1 1 60px;
      min-width: 60px;
      min-height: 28px;
      margin-left: -3px;
      overflow: auto hidden;
      overscroll-behavior-x: contain;
      scrollbar-width: none;
      mask-image: linear-gradient(90deg, transparent, #000 var(--ubm-before), #000 calc(100% - var(--ubm-after)), transparent);
    }
    .ubm-links::-webkit-scrollbar { display: none; }
    .ubm-links-before { --ubm-before: 16px; }
    .ubm-links-after { --ubm-after: 16px; }
    .ubm-links a { flex: none; padding: 7px 3px; }
    /* The width is set, for the line is measured before the pictures are there. */
    .ubm-links .icon { display: block; width: 14px; height: 14px; object-fit: contain; }
    .ubm-panel .ubm-banner button.ubm-close { margin: -4px -6px 0 0; justify-self: end; color: #ffffff; }
    .ubm-banner .ubm-bt-badge--completed { background: rgba(255, 255, 255, 0.25); color: #ffffff; }
    .ubm-share { display: flex; gap: 2px; height: 6px; }
    .ubm-share > * { min-width: 2px; border-radius: 2px; forced-color-adjust: none; }
    /* As wide before the posts are there as after, so that no line moves. */
    .ubm-status { width: 120px; margin-top: 6px; }
    .ubm-status-key {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 0 8px;
      margin-top: 4px;
      font-size: 10px;
      white-space: nowrap;
    }
    .ubm-status-key .ubm-dot { display: inline-block; width: 6px; height: 6px; margin-right: 3px; }
    .ubm-series-1 { background: #22a55b; }
    .ubm-series-2 { background: #3b82f6; }
    .ubm-series-3 { background: #d97706; }
    .ubm-series-rest { background: var(--ubm-bt-border); }

    .ubm-trend { min-height: 50px; }
    .ubm-trend-label { display: flex; justify-content: space-between; font-size: 10px; opacity: 0.9; }
    .ubm-trend svg { display: block; width: 100%; height: 34px; overflow: visible; }

    .ubm-card-body {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 12px 14px;
      overflow: hidden auto;
      overscroll-behavior: contain;
    }
    .ubm-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 4px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--ubm-bt-text-muted);
    }
    .ubm-card-head .ubm-share { flex: 0 1 50%; }
    .ubm-panel blockquote.ubm-note {
      margin: 6px 0 0;
      padding: 0 0 0 10px;
      background: none;
      border: none;
      border-left: 3px solid var(--ubm-bt-border);
    }
    .ubm-artist-name { color: var(--artist-tag-color, #c00004); }
    .ubm-note-text { white-space: pre-line; overflow-wrap: anywhere; }
    .ubm-note-text:not(.ubm-note-open) {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 5;
      overflow: hidden;
    }
    .ubm-note-foot { display: flex; gap: 14px; margin-top: 2px; font-size: 12px; }
    .ubm-panel button.ubm-note-more {
      padding: 0;
      background: none;
      border: none;
      box-shadow: none;
      color: var(--link-color, #0075f8);
      font-size: 12px;
    }
    .ubm-panel button.ubm-note-more[hidden] { display: none; }
    .ubm-card-line { display: flex; align-items: baseline; gap: 6px; padding: 1px 0; }
    .ubm-card-line > a { overflow-wrap: anywhere; }
    .ubm-card-line > :last-child { flex: none; margin-left: auto; font-variant-numeric: tabular-nums; }
    .ubm-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; }
    .ubm-card-foot {
      position: relative;
      flex: none;
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 14px 10px;
      border-top: 1px solid var(--ubm-bt-border);
    }
    /* Over the end of what scrolls, while there is more of it (markMore). */
    .ubm-card-foot::before {
      content: "";
      position: absolute;
      inset: auto 0 calc(100% + 1px);
      height: 36px;
      background: linear-gradient(transparent, var(--ubm-bt-bg));
      opacity: 0;
      pointer-events: none;
    }
    .ubm-card-more .ubm-card-foot::before { opacity: 1; }
    .ubm-card-end { height: 1px; }
    @media (prefers-reduced-motion: no-preference) {
      .ubm-card-foot::before { transition: opacity 0.2s; }
    }
    .ubm-artist-card .ubm-rank-tabs button { padding: 4px 3px; white-space: normal; }

    /* Over the list. Of one height whatever is in it: centred, it would jump
       when the ranking comes. */
    .ubm-card-shade {
      position: fixed;
      inset: 0;
      z-index: 3;
      background: rgba(0, 0, 0, 0.5);
      touch-action: none;
    }
    .ubm-card-over {
      position: fixed;
      inset: 0;
      z-index: 4;
      margin: auto;
      display: flex;
      flex-direction: column;
      width: min(360px, calc(100vw - 48px));
      height: min(480px, 90dvh, max(60dvh, 340px));
      background: var(--ubm-bt-bg);
      border: 1px solid var(--ubm-bt-border);
      border-radius: 6px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
    }
    .ubm-card-over:focus { outline: none; }
    .ubm-card-beside { position: absolute; inset: auto; margin: 0; height: min(480px, calc(100vh - 16px)); }
    /* Too narrow for the status beside the text: the bar goes under it, on one
       line with its key. */
    .ubm-card-over .ubm-banner { min-height: 0; gap: 6px; padding-top: 10px; }
    .ubm-card-over .ubm-banner-top > :nth-child(n+3) { grid-column: 1 / -1; }
    .ubm-card-over .ubm-status { display: flex; align-items: center; gap: 10px; width: auto; min-height: 14px; margin-top: 4px; }
    .ubm-card-over .ubm-status .ubm-share { flex: 1; }
    .ubm-card-over .ubm-status-key { margin-top: 0; }
    .ubm-card-over .ubm-trend { min-height: 42px; }
    .ubm-card-over .ubm-trend svg { height: 26px; }
    .ubm-card-over .ubm-card-body { flex: 1; }
    /* On a low screen the banner would leave the rest no room, so it scrolls
       along. */
    @media (max-height: 650px) {
      .ubm-card-over { overflow: hidden auto; overscroll-behavior: contain; }
      .ubm-card-over .ubm-card-body { flex: none; overflow: visible; }
      .ubm-card-over .ubm-card-foot { position: sticky; bottom: 0; margin-top: auto; background: var(--ubm-bt-bg); }
    }
  `;

  // --- Banner ---------------------------------------------------------------
  /** The picture of the best rating:g post that anybody may see. */
  function bestPicture(posts) {
    const [best] = posts
        .filter(p => p.rating === 'g' && !p.is_deleted && !p.is_pending && !p.is_flagged && !p.is_banned)
        .filter(p => p.media_asset?.variants?.some(v => v.type === '720x720'))
        .sort((a, b) => b.score - a.score);
    return best?.media_asset.variants.find(v => v.type === '720x720').url ?? null;
  }

  /** Uploads of each month from the first to the last that is over. */
  function monthlyUploads(posts) {
    const monthOf = time => {
      const date = new Date(time);
      return date.getUTCFullYear() * 12 + date.getUTCMonth();
    };
    const months = posts.map(p => monthOf(p.created_at));
    const first = months.reduce((a, b) => Math.min(a, b), Infinity);
    const counts = Array.from(
        { length: Math.max(0, monthOf(Date.now()) - first) },
        (_, i) => months.filter(m => m === first + i).length);
    return {
      counts,
      /** Where a time lies among the points: its month, or the end for now. */
      indexOf: time => Math.min(monthOf(time) - first, counts.length - 1),
      label: i => `${Math.floor((first + i) / 12)}-${String((first + i) % 12 + 1).padStart(2, '0')}`,
    };
  }

  /** The line of uploads a month, with a mark at the month of registration. */
  function buildTrend(posts, artist) {
    const { counts, indexOf, label } = monthlyUploads(posts);
    // Two points make a line, and a single post none.
    if (counts.length < 2) return null;
    const width = 400;
    const height = 34;
    const x = i => (i * width / (counts.length - 1)).toFixed(1);
    const top = Math.max(...counts);
    const line = counts.map((n, i) => `${x(i)},${(height - n * (height - 2) / top).toFixed(1)}`).join(' ');
    const mark = artist.registeredAt ? indexOf(artist.registeredAt) : -1;
    const last = label(counts.length - 1);
    return el('div', {
      class: 'ubm-trend',
      title: `Most in a month: ${top}`,
      svg: `<div class="ubm-trend-label"><span>Uploads a month · ${label(0)} to ${last}</span>` +
        `${mark < 0 ? '' : '<span><span style="color:#4ade80">┆</span> registered</span>'}</div>` +
        `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">` +
        `<polygon points="0,${height} ${line} ${width},${height}" fill="#ffffff" fill-opacity="0.18"/>` +
        `<polyline points="${line}" fill="none" stroke="#ffffff" stroke-width="1.5" vector-effect="non-scaling-stroke"/>` +
        (mark < 0 ? '' : `<line x1="${x(mark)}" x2="${x(mark)}" y1="0" y2="${height}" stroke="#4ade80" ` +
          'stroke-width="1.5" stroke-dasharray="3 2" vector-effect="non-scaling-stroke"/>') +
        '</svg>',
    });
  }

  /** The shares of the shown series, and of the others as one. */
  function buildSeriesBar({ series, statsPosts }) {
    if (series.length === 0) return null;
    // A post of two series counts for both, so the shares may pass the whole.
    const rest = Math.max(0, statsPosts - series.reduce((sum, [, n]) => sum + n, 0));
    const part = (cls, posts) => el('span', { class: cls, style: `flex: ${posts} 1 0` });
    return el('div', { class: 'ubm-share', 'aria-hidden': 'true' },
        ...series.map(([, posts], i) => part(`ubm-series-${i + 1}`, posts)),
        rest > 0 ? part('ubm-series-rest', rest) : null);
  }

  /** The posts by status: a bar, and a key that says its colours in words. */
  function fillStatus(box, posts) {
    const counts = countStatuses(posts);
    box.replaceChildren(
        el('div', { class: 'ubm-share', 'aria-hidden': 'true' }, ...statusParts(counts)),
        el('div', { class: 'ubm-status-key' }, ...counts.map(([status, n]) => el('span', {},
            el('span', { class: `ubm-dot ubm-status-${status}` }),
            `${n.toLocaleString('en-US')} ${status}`))));
  }

  function buildBanner(artist, close) {
    const permalink = forumPermalink(artist.postIds);
    const by = artist.approvers.flatMap(({ name, user }, i) => [i > 0 ? ', ' : ' by ', userLink(name, user)]);
    const since = artist.since === null ? `${UNKNOWN} posts since then` :
      `${counted(artist.since, 'post')} since then`;
    const total = artist.statsPosts ?? artist.posts;
    const art = el('div', { class: 'ubm-banner-art' });
    const trend = el('div', { class: 'ubm-trend' });
    const status = canRank(artist) ? el('div', { class: 'ubm-status' }) : null;
    const banner = el('div', { class: 'ubm-banner' },
        art,
        el('div', { class: 'ubm-banner-veil' }),
        el('div', { class: 'ubm-banner-top' },
            el('div', { class: 'ubm-banner-name' },
                el('span', { class: 'ubm-banner-artist', text: artist.label }), stateBadge(artist.completed),
                buildLinks(artist)),
            el('button', { type: 'button', class: 'ubm-close', 'aria-label': 'Close', text: '×', onclick: () => close() }),
            el('div', {},
                el('div', {}, 'Registered ',
                    permalink ? newTabLink(permalink, { title: 'Open the forum post', text: artist.registeredOn }) :
                      artist.registeredOn,
                    ...by),
                el('div', { text: total === null ? since : `${since} (${total.toLocaleString('en-US')} in all)` })),
            status),
        trend);

    async function showPicture(url) {
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
      } catch {
        // Not to be had: Danbooru's logo stays.
        return;
      }
      const picture = el('div', { class: 'ubm-banner-art' });
      picture.style.background = `url(${JSON.stringify(url)}) center 25% / cover`;
      art.after(picture);
      enter(picture, FADE);
      leave(art, FADE);
    }

    return {
      banner,
      show(posts) {
        const url = bestPicture(posts);
        if (url) showPicture(url);
        const line = buildTrend(posts, artist);
        if (line) {
          trend.replaceWith(line);
          enter(line, FADE);
        }
        if (posts.length > 0) {
          fillStatus(status, posts);
          enter(status, FADE);
        }
      },
    };
  }

  // --- Card -----------------------------------------------------------------
  /**
   * @param {?Array<!Object>} posts null for more than can be read. All of them
   *     have no tab then: the link to the full ranking shows the same.
   */
  function buildUploaders(posts, artist, period, onPeriod) {
    const { tag, registeredAt } = artist;
    const recent = Date.now() - RANK_RECENT_MS;
    const registered = new Date(registeredAt).getTime();
    const lists = posts ? {
      '30 days': postsSince(posts, tag, recent),
      'Since registered': postsSince(posts, tag, registered),
      'All': rankingOf(posts, tag),
    } : {
      '30 days': periodOf(tag, artist.growth, recent),
      'Since registered': periodOf(tag, artist.since, registered),
    };
    const first = [period, 'All', 'Since registered', '30 days']
        .find(name => lists[name] && lists[name].count !== 0);
    return buildRankingTabs(lists, first ?? 'Since registered', onPeriod);
  }

  // --- What the Approvers wrote ---------------------------------------------
  const NOTE_TOKEN_RE = /"([^"\n]+)":\[(https?:[^\]\s]+)\]|\b(pixiv|twitter|asset|post|artist|pool|forum|topic|favgroup) #(\d+)|(https?:\/\/[^\s)[\]]*[^\s)[\].,;:])|(\[\/?s\])/g;
  const NOTE_ADDRESSES = {
    pixiv: 'https://www.pixiv.net/artworks/',
    twitter: 'https://x.com/i/web/status/',
    asset: '/media_assets/',
    post: '/posts/',
    artist: '/artists/',
    pool: '/pools/',
    forum: '/forum_posts/',
    topic: '/forum_topics/',
    favgroup: '/favorite_groups/',
  };

  /**
   * What finds the artist's names in a text, as whole words: the tag, earlier
   * tags and the other names, the longest first, for one may be part of
   * another. Two letters are too few to be sure of a name.
   */
  function artistNameRe({ tag, aliases, otherNames }) {
    const names = [tag, ...aliases, ...otherNames]
        .filter(name => name === tag || name.length > 2)
        .sort((a, b) => b.length - a.length)
        .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[_ ]/g, '[_ ]'));
    return new RegExp(`(^|[^\\p{L}\\p{N}_])(${names.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  }

  /**
   * The text of a note, as scripts/notes.mjs leaves it, with its links and the
   * artist's name in the colour of an artist tag.
   */
  function noteContent(text, artist) {
    const nameRe = artistNameRe(artist);
    const out = [];
    let struck = null;
    let end = 0;
    const add = node => (struck ? struck.append(node) : out.push(node));
    const addWords = words => {
      let from = 0;
      for (const { index, 1: before, 2: name } of words.matchAll(nameRe)) {
        const at = index + before.length;
        add(words.slice(from, at));
        add(el('span', { class: 'ubm-artist-name', text: name }));
        from = at + name.length;
      }
      add(words.slice(from));
    };
    for (const m of text.matchAll(NOTE_TOKEN_RE)) {
      const [all, label, address, site, id, bare, strike] = m;
      addWords(text.slice(end, m.index));
      end = m.index + all.length;
      if (label) {
        add(newTabLink(address, { text: label }));
      } else if (site) {
        add(newTabLink(NOTE_ADDRESSES[site] + id, { text: all }));
      } else if (bare) {
        add(newTabLink(bare, { text: bare.replace(/^https?:\/\/(?:www\.)?/, '') }));
      } else if (strike === '[s]') {
        struck = el('s');
        out.push(struck);
      } else {
        struck = null;
      }
    }
    addWords(text.slice(end));
    return out;
  }

  /** One note, folded to a few lines while it has more. */
  function buildNote({ postId, approver, text, isCut }, artist) {
    const { notes } = artist;
    const isOneOfSeveral = notes.length > 1;
    const needsName = notes.some(note => note.approver !== approver);
    const words = el('div', { class: 'ubm-note-text' }, ...noteContent(text, artist));
    const more = el('button', {
      type: 'button', class: 'ubm-note-more', 'aria-expanded': 'false', text: 'Show all',
      onclick: () => {
        const before = words.offsetHeight;
        const isOpen = words.classList.toggle('ubm-note-open');
        more.setAttribute('aria-expanded', `${isOpen}`);
        more.textContent = isOpen ? 'Show less' : 'Show all';
        easeHeight(words, before);
      },
    });
    more.hidden = true;
    // How many lines it takes is known only once it is on the page.
    new ResizeObserver(() => {
      if (!words.classList.contains('ubm-note-open')) more.hidden = words.scrollHeight <= words.clientHeight + 1;
    }).observe(words);
    return el('blockquote', { class: 'ubm-note' },
        needsName ? el('div', { class: 'ubm-muted', text: `${approver.replace(/_/g, ' ')}:` }) : null,
        words,
        el('div', { class: 'ubm-note-foot' }, more,
            isCut || isOneOfSeveral ?
              newTabLink(`${FORUM_POST_BASE}/${postId}`, { text: isCut ? 'From a longer post' : 'Forum post' }) : null));
  }

  /** {@link activityText} with each count a link to its posts. */
  function buildActivity({ name, activity }, tag) {
    if (!activity) return el('span', { text: UNKNOWN });
    const part = (label, count, metatag) => count > 0 ?
      newTabLink(postsUrl(`${tag} ${metatag}:${name} status:any`),
          { text: `${label} ${count.toLocaleString('en-US')}` }) :
      `${label} ${count ?? UNKNOWN}`;
    return el('span', {}, part('approved', activity.approved, 'approver'), ' · ',
        part('uploaded', activity.uploaded, 'user'));
  }

  // --- Links ----------------------------------------------------------------
  // The second addresses of a profile, by number for the most part. Danbooru
  // leaves them out of its icon rows (`secondary_url?` in its source), but its
  // artist page lists them among the others.
  const SECONDARY_URL_RE = new RegExp('^https?://(?:' + [
    String.raw`(?:www\.)?(?:x|twitter)\.com/(?:i|intent)/user`,
    String.raw`(?:www\.)?pixiv\.net/(?:stacc|fanbox)/`,
    String.raw`bsky\.app/profile/did:`,
    String.raw`(?:www\.)?weibo\.com/[up]/`,
    String.raw`(?:www\.)?mihuashi\.com/profiles/`,
    String.raw`(?:www\.)?facebook\.com/profile`,
    String.raw`(?:www\.)?lofter\.com/mentionredirect`,
    String.raw`(?:www\.)?fantia\.jp/(?!fanclubs/)`,
    String.raw`(?:www\.|com\.|dic\.)?nicovideo\.jp/(?:user|u)/`,
    String.raw`misskey\.[a-z]+/users/`,
    String.raw`(?:pawoo|baraag)\.net/(?:web/accounts|ap/users)/`,
  ].join('|') + ')', 'i');
  const artistLinks = new Map();

  /** The links of an artist page: Danbooru's order and Danbooru's icons. */
  function readLinks(page) {
    const artist = page.querySelector('#c-artists #a-show');
    if (!artist) throw new Error('not an artist page');
    return [...artist.querySelectorAll('li > a[rel~="external"] > .icon')]
        .filter(icon => !icon.closest('li').querySelector('.inactive-artist-url'))
        .map(icon => ({ url: icon.parentElement.href, icon }))
        .filter(({ url }) => !SECONDARY_URL_RE.test(url));
  }

  async function loadLinks(tag) {
    if (ARTIST_PATH_RE.test(location.pathname)) return readLinks(document);
    const response = await pageFetch()(location.origin + artistPath(tag));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return readLinks(new DOMParser().parseFromString(await response.text(), 'text/html'));
  }

  /** An artist's links, asked for once a page. A failure is not kept. */
  function fetchLinks(tag) {
    if (!artistLinks.has(tag)) {
      const request = loadLinks(tag);
      artistLinks.set(tag, request);
      request.catch(err => {
        console.warn(LOG_PREFIX, 'links not loaded', { tag, error: err.message });
        artistLinks.delete(tag);
      });
    }
    return artistLinks.get(tag);
  }

  const WHEEL_PAUSE_MS = 250;

  /** Shows that there is no more: a short way on, and back. */
  function nudge(nodes, side) {
    if (stillMotion.matches) return;
    for (const node of nodes) {
      node.animate([{}, { transform: `translateX(${8 * side}px)`, offset: 0.3 }, {}],
          { duration: 260, easing: 'ease-out' });
    }
  }

  /** The icons beside the name: one line, which scrolls sideways when full. */
  function buildLinks(artist) {
    const row = el('div', { class: 'ubm-links' });
    const markEdges = () => {
      const left = Math.abs(row.scrollLeft);
      row.classList.toggle('ubm-links-before', left > 1);
      row.classList.toggle('ubm-links-after', row.scrollWidth - row.clientWidth - left > 1);
    };
    row.addEventListener('scroll', markEdges, { passive: true });
    new ResizeObserver(markEdges).observe(row);
    // A mouse has only the wheel for a line without a scroll bar. At an end the
    // wheel stops there with a nudge: the page would run away under the mouse.
    let lastWheel = -Infinity;
    let isNudged = false;
    row.addEventListener('wheel', event => {
      const { deltaX, deltaY, ctrlKey } = event;
      if (ctrlKey || Math.abs(deltaX) > Math.abs(deltaY) || row.scrollWidth <= row.clientWidth) return;
      event.preventDefault();
      // One turn of the wheel is many events, and is nudged once.
      if (event.timeStamp - lastWheel > WHEEL_PAUSE_MS) isNudged = false;
      lastWheel = event.timeStamp;
      const from = row.scrollLeft;
      row.scrollLeft += deltaY;
      if (row.scrollLeft !== from) {
        isNudged = false;
      } else if (!isNudged) {
        isNudged = true;
        nudge(row.children, -Math.sign(deltaY));
      }
    }, { passive: false });
    fetchLinks(artist.tag).then(links => {
      row.append(...links.map(({ url, icon }) => {
        const link = newTabLink(url, { title: url, 'aria-label': url });
        link.append(document.importNode(icon, true));
        return link;
      }));
      markEdges();
      enter(row, FADE);
    }, () => {
      // fetchLinks has logged it. The card is of use without them.
    });
    return row;
  }

  /** Marks the card while its end is out of sight, whichever part of it scrolls. */
  function markMore(card, end) {
    new IntersectionObserver(entries => {
      card.classList.toggle('ubm-card-more', !entries[entries.length - 1].isIntersecting);
    }).observe(end);
  }

  /**
   * Fills the panel with the card.
   * @param {!HTMLElement} panel
   * @param {function()} close
   * @param {!Object} artist
   * @param {{page: (string|undefined), period: (string|undefined),
   *     onPeriod: (function(string)|undefined)}=} options `page` is the address
   *     of the artist page, for a card that is not on it; `period` the tab of
   *     the uploaders to begin with
   */
  function buildArtistCard(panel, close, artist, { page, period = 'Since registered', onPeriod } = {}) {
    const { banner, show } = buildBanner(artist, close);
    const section = (title, ...children) =>
      el('div', {}, el('div', { class: 'ubm-card-head' }, ...[title].flat()), ...children);
    const line = (...children) => el('div', { class: 'ubm-card-line' }, ...children);
    const permalink = forumPermalink(artist.postIds);

    const series = artist.series.map(([name, posts], i) => line(
        el('span', { class: `ubm-dot ubm-series-${i + 1}` }),
        newTabLink(postsUrl(`${artist.tag} ${name}`), { text: tagLabel(name) }),
        el('span', { text: `${posts.toLocaleString('en-US')} · ${percent(posts, artist.statsPosts)}` })));
    if (artist.seriesCount > series.length) {
      series.push(el('div', { class: 'ubm-muted', text: `and ${artist.seriesCount - series.length} more` }));
    }
    const uploaders = el('div', { text: 'Loading…' });
    const end = el('div', { class: 'ubm-card-end' });
    markMore(panel, end);

    panel.append(banner, el('div', { class: 'ubm-card-body' },
        section(['Series', buildSeriesBar(artist)], ...series.length > 0 ? series : [UNKNOWN]),
        section('Approver', ...artist.approvers.map(approver => line(
            userLink(approver.name, approver.user), buildActivity(approver, artist.tag))),
        ...artist.notes.map(note => buildNote(note, artist))),
        section('Top uploaders', uploaders, end)),
    el('div', { class: 'ubm-card-foot' },
        page ? newTabLink(page, { text: 'Artist page' }) : null,
        permalink ? newTabLink(permalink, { text: page ? 'Forum post' : 'Bounty Thread' }) : null,
        fullRankingLink(artist.tag)));

    if (canRank(artist)) {
      fetchPosts(artist.tag).then(posts => {
        show(posts);
        uploaders.replaceChildren(...buildUploaders(posts, artist, period, onPeriod));
        enter(uploaders, FADE);
      }, () => {
        // fetchPosts has logged it.
        uploaders.textContent = 'Could not load the ranking.';
      });
    } else {
      uploaders.replaceChildren(...buildUploaders(null, artist, period, onPeriod));
    }
    return { closeInner: () => false };
  }

  async function initArtist() {
    const heading = document.querySelector(ARTIST_NAME_SELECTOR);
    const tag = heading && new URL(heading.href).searchParams.get('tags');
    if (!tag) return;
    const data = await getBountyData({ fresh: true });
    if (!data || !Object.hasOwn(data.artists, tag)) return;
    injectStyles(PANEL_STYLE_TAG_ID, PANEL_CSS);
    injectStyles(ARTIST_STYLE_TAG_ID, ARTIST_CSS);
    const artist = artistFrom(data, tag);
    const label = `Upload Bounty: ${artist.completed ? 'completed, ' : ''}registered ${artist.registeredOn}`;
    const trigger = el('button', {
      type: 'button',
      class: `ubm-artist-btn${artist.completed ? ' ubm-artist-btn--completed' : ''}`,
      title: label,
      'aria-label': label,
      svg: BOUNTY_MARK_SVG,
    });
    attachPanel(trigger, {
      cls: 'ubm-artist-card',
      label: `Upload Bounty of ${artist.label}`,
      build: (panel, close) => buildArtistCard(panel, close, artist),
    });
    // Right after the count and not at the end of the row: Danbooru-Insights
    // appends its button and a status text of changing length there.
    const row = heading.parentElement;
    row.classList.add('ubm-artist-row');
    (row.querySelector('.post-count') ?? heading).after(trigger);
  }

  // ==========================================================================
  // === Dispatch by page =====================================================
  // ==========================================================================
  // Danbooru loads every page in full, so one start is enough.

  function pageModule() {
    const { pathname } = location;
    if (pathname.startsWith('/uploads/')) return initDanbooru;
    if (THREAD_PATH_RE.test(pathname)) return initThread;
    if (ARTIST_PATH_RE.test(pathname)) return initArtist;
    return null;
  }

  pageModule()?.();
})();
