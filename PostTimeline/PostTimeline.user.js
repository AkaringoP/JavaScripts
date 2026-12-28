// ==UserScript==
// @name         Danbooru Post Timeline
// @namespace    https://github.com/AkaringoP
// @version      1.4.1
// @description  Shows when an illustration was published on its source platform (Pixiv, X/Twitter, Bluesky, Fanbox, Fantia, Nico Seiga, Pawoo, ArtStation, DeviantArt, plus Tumblr, Weibo, Patreon and more via Danbooru's source data) and when it was first uploaded to Danbooru as a media asset.
// @author       AkaringoP
// @license      MIT
// @match        *://danbooru.donmai.us/posts/*
// @icon         https://danbooru.donmai.us/favicon.ico
// @updateURL    https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/PostTimeline/PostTimeline.user.js
// @downloadURL  https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/PostTimeline/PostTimeline.user.js
// @grant        GM_xmlhttpRequest
// @grant        GM_cookie.list
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_listValues
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @connect      pixiv.net
// @connect      public.api.bsky.app
// @connect      fanbox.cc
// @connect      fantia.jp
// @connect      nicovideo.jp
// @connect      pawoo.net
// @connect      www.artstation.com
// @connect      backend.deviantart.com
// @run-at       document-end
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------

  /** @const {string} CSS cursor value for a clock icon, used on all date elements. */
  const CLOCK_CURSOR = (() => {
    // r=8 (20% smaller than original r=10). Hands scaled proportionally from center (12,12).
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">` +
      `<circle cx="12" cy="12" r="8" stroke="#333" stroke-width="2" fill="white"/>` +
      `<polyline points="12 7.2 12 12 15.2 13.6" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` +
      `</svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 10 10, auto`;
  })();

  /** @const {bigint} Twitter Snowflake epoch (2010-11-04T01:42:54.657Z). */
  const TWITTER_EPOCH = 1288834974657n;

  /**
   * @const {bigint} Tweet IDs below this value are pre-snowflake sequential
   * IDs (before 2010-11-04) and cannot be decoded as timestamps. Same
   * threshold as Danbooru's Source::URL::Twitter.parse_time_from_snowflake_id.
   */
  const TWITTER_SNOWFLAKE_MIN_ID = 300_000_000_000_000n;

  /**
   * Whether GM_cookie.list is available in the current userscript manager.
   *
   * Modern browsers block third-party cookies by default (Chrome Privacy
   * Sandbox, Firefox ETP, Safari ITP). GM_xmlhttpRequest's automatic cookie
   * forwarding is affected by these restrictions when the target domain
   * (e.g. api.fanbox.cc) differs from the current page (danbooru.donmai.us).
   * GM_cookie.list bypasses this by reading cookies from the browser's
   * unpartitioned cookie store and attaching them manually as a Cookie header.
   *
   * Browser compatibility:
   *   Chrome/Edge + Tampermonkey  — GM_cookie supported → "login required" shown
   *   Firefox + Tampermonkey      — GM_cookie supported → "login required" shown
   *   Safari + Tampermonkey       — GM_cookie NOT supported, Safari ITP also
   *                                  blocks third-party cookies → logging in
   *                                  cannot fix the issue, so "unavailable" is
   *                                  shown instead to avoid misleading the user
   *   Violentmonkey / Greasemonkey — GM_cookie NOT supported → "unavailable"
   *
   * @const {boolean}
   */
  const HAS_GM_COOKIE =
    typeof GM_cookie !== 'undefined' && typeof GM_cookie.list === 'function';

  /** @const {string} CSS for custom tooltip component and delta color classes. */
  const GLOBAL_CSS = `
.pt-tooltip { position: relative; }
.pt-tip {
  display: none;
  position: absolute; bottom: calc(100% + 6px); left: 0;
  background: #333; color: #fff; padding: 4px 8px;
  border-radius: 4px; font-size: 12px;
  white-space: nowrap; z-index: 1000; pointer-events: none;
}
.pt-tooltip:hover .pt-tip,
.pt-tooltip:focus-within .pt-tip { display: block; }
.pt-tip-delta { margin-left: 0.4em; }
.pt-tip-delta--red { color: #ff6b6b; }
.pt-tip-delta--green { color: #51cf66; }

/* Threshold popover — light defaults; dark overrides scoped to
   .pt-overlay[data-pt-theme="dark"] so Danbooru's body attribute toggle
   only re-styles our own subtree. Dark palette mirrors Danbooru-Insights. */
.pt-overlay {
  position: fixed; inset: 0; background: rgba(0,0,0,0.5);
  display: flex; align-items: center; justify-content: center;
  z-index: 10000;
}
.pt-popover {
  background: #ffffff; color: #222222;
  border: 1px solid #e1e4e8;
  border-radius: 6px; padding: 16px 20px;
  min-width: 320px; max-width: 90vw;
  box-shadow: 0 4px 20px rgba(0,0,0,0.3);
  font-family: inherit; font-size: 13px;
}
.pt-popover h3 { margin: 0 0 12px; font-size: 15px; color: #444444; }
.pt-popover-row { display: flex; align-items: center; margin: 8px 0; gap: 8px; }
.pt-popover-row label { flex: 1; }
.pt-popover-row input {
  width: 80px; padding: 3px 6px; box-sizing: border-box;
  background: #ffffff; color: #222222;
  border: 1px solid #dddddd; border-radius: 3px;
}
.pt-popover-row input:focus { outline: none; border-color: #007bff; }
.pt-popover-row .pt-unit { width: 30px; color: #666666; }
.pt-popover-buttons {
  display: flex; justify-content: flex-end; gap: 8px;
  margin-top: 14px; padding-top: 10px;
  border-top: 1px solid #eeeeee;
}
.pt-popover-buttons button {
  padding: 4px 12px; cursor: pointer;
  background: #f6f8fa; color: #222222;
  border: 1px solid #dddddd; border-radius: 3px;
}
.pt-popover-buttons button:hover { background: #e9ecef; }
.pt-popover-note {
  margin: 10px 0 0; padding: 6px 8px;
  background: #f5f5f5; border-radius: 3px;
  font-size: 11px; color: #666666;
}

.pt-overlay[data-pt-theme="dark"] { background: rgba(0,0,0,0.6); }
.pt-overlay[data-pt-theme="dark"] .pt-popover {
  background: #1a1a2e; color: #e0e0e0;
  border-color: #2e2e48;
  box-shadow: 0 4px 20px rgba(0,0,0,0.5);
}
.pt-overlay[data-pt-theme="dark"] .pt-popover h3 { color: #d0d0d0; }
.pt-overlay[data-pt-theme="dark"] .pt-popover-row input {
  background: #22223a; color: #e0e0e0; border-color: #444466;
}
.pt-overlay[data-pt-theme="dark"] .pt-popover-row input:focus { border-color: #58a6ff; }
.pt-overlay[data-pt-theme="dark"] .pt-popover-row .pt-unit { color: #aaaaaa; }
.pt-overlay[data-pt-theme="dark"] .pt-popover-buttons { border-top-color: #2e2e48; }
.pt-overlay[data-pt-theme="dark"] .pt-popover-buttons button {
  background: #2a2a44; color: #cccccc; border-color: #444466;
}
.pt-overlay[data-pt-theme="dark"] .pt-popover-buttons button:hover { background: #3a3a55; }
.pt-overlay[data-pt-theme="dark"] .pt-popover-note {
  background: #22223a; color: #aaaaaa;
}
`;

  /**
   * Injects the global CSS into the document head.
   * Skips injection if already present (duplicate-guard via #pt-global-css).
   */
  function injectStyles() {
    if (document.getElementById('pt-global-css')) return;
    const style = document.createElement('style');
    style.id = 'pt-global-css';
    style.textContent = GLOBAL_CSS;
    document.head.appendChild(style);
  }

  // ---------------------------------------------------------------------------
  // Utility
  // ---------------------------------------------------------------------------

  /**
   * @const {number} Earliest plausible source date (2000-01-01 UTC, epoch ms).
   * Anything older is treated as malformed data.
   */
  const MIN_VALID_DATE_MS = Date.UTC(2000, 0, 1);

  /**
   * @const {number} Maximum tolerated clock skew into the future (24 hours, ms).
   * Anything later than now + this value is treated as malformed data.
   */
  const MAX_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

  /**
   * Validates a date value and normalizes it to an ISO 8601 string.
   * Accepts a date string or a finite number (epoch ms). Returns null for any
   * other type, unparseable values, or dates outside the plausible range
   * [MIN_VALID_DATE_MS, now + MAX_FUTURE_SKEW_MS]. Never throws.
   * @param {*} value
   * @return {string|null} ISO 8601 date string, or null if invalid.
   */
  function normalizeDate(value) {
    try {
      if (typeof value !== 'string' &&
          !(typeof value === 'number' && Number.isFinite(value))) {
        return null;
      }
      const d = new Date(value);
      const ms = d.getTime();
      if (Number.isNaN(ms)) return null;
      if (ms < MIN_VALID_DATE_MS || ms > Date.now() + MAX_FUTURE_SKEW_MS) {
        return null;
      }
      return d.toISOString();
    } catch {
      return null;
    }
  }

  /**
   * Formats a date string as a relative time string (from now).
   * @param {string} dateString - ISO 8601 date string.
   * @return {string}
   */
  function formatRelativeTime(dateString) {
    const diffMs = Date.now() - new Date(dateString).getTime();
    const diffSec = Math.max(0, Math.floor(diffMs / 1000));
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);
    const diffMonth = Math.floor(diffDay / 30);
    const diffYear = Math.floor(diffDay / 365);

    if (diffSec < 60) return `${diffSec} second${diffSec !== 1 ? 's' : ''} ago`;
    if (diffMin < 60) return `${diffMin} minute${diffMin !== 1 ? 's' : ''} ago`;
    if (diffHour < 24) return `about ${diffHour} hour${diffHour !== 1 ? 's' : ''} ago`;
    if (diffDay < 30) return `${diffDay} day${diffDay !== 1 ? 's' : ''} ago`;
    if (diffMonth < 12) return `about ${diffMonth} month${diffMonth !== 1 ? 's' : ''} ago`;
    // diffMonth는 /30, diffYear는 /365 기준이라 두 단위가 일치하지 않는 구간
    // (360–364일) 이 존재한다. 이 구간에서 "12 months" 가 표시되는 것을 막기 위해
    // diffMonth >= 12 이지만 diffYear < 1 인 경우에도 month 단위로 fallback.
    if (diffYear < 1) return `about ${diffMonth} month${diffMonth !== 1 ? 's' : ''} ago`;
    return `about ${diffYear} year${diffYear !== 1 ? 's' : ''} ago`;
  }

  /**
   * Formats the duration between two dates as an abbreviated delta string for tooltips.
   * e.g. "12y", "3mo", "5d", "2h", "30m", "10s"
   * The direction qualifier ("before"/"after") is added by the caller.
   * @param {string} fromDateString - The reference date.
   * @param {string} toDateString - The target date.
   * @return {string}
   */
  function formatDeltaAbbrev(fromDateString, toDateString) {
    const diffMs = Math.abs(
      new Date(toDateString).getTime() - new Date(fromDateString).getTime()
    );
    const absSec = Math.floor(diffMs / 1000);
    const absMin = Math.floor(absSec / 60);
    const absHour = Math.floor(absMin / 60);
    const absDay = Math.floor(absHour / 24);
    const absYear = Math.floor(absDay / 365);
    const absMonth = Math.floor(absDay / 30);

    if (absYear >= 1) return `${absYear}y`;
    if (absMonth >= 1) return `${absMonth}mo`;
    if (absDay >= 1) return `${absDay}d`;
    if (absHour >= 1) return `${absHour}h`;
    if (absMin >= 1) return `${absMin}m`;
    return `${absSec}s`;
  }

  /**
   * Default delta-color thresholds. Users can override via the Tampermonkey
   * menu ("Edit color thresholds…"), which writes to GM storage. Defaults
   * are restored when the user clicks Reset in the popover.
   * @const
   */
  const THRESHOLD_DEFAULTS = Object.freeze({
    sniperSrcToAssetSec: 60,
    sniperAssetToPostSec: 15,
    archiveSrcToAssetDays: 30,
  });

  /** @const */
  const THRESHOLD_KEYS = Object.freeze({
    sniperSrcToAssetSec: 'pt_threshold_sniper_src_to_asset_sec',
    sniperAssetToPostSec: 'pt_threshold_sniper_asset_to_post_sec',
    archiveSrcToAssetDays: 'pt_threshold_archive_src_to_asset_days',
  });

  /**
   * Reads the three delta-color thresholds from GM storage, falling back to
   * defaults for any missing or invalid (non-positive number) entries.
   * @return {{sniperSrcToAssetSec: number, sniperAssetToPostSec: number, archiveSrcToAssetDays: number}}
   */
  function readThresholds() {
    const out = {};
    for (const k of Object.keys(THRESHOLD_DEFAULTS)) {
      const raw = GM_getValue(THRESHOLD_KEYS[k], THRESHOLD_DEFAULTS[k]);
      const n = Number(raw);
      out[k] = Number.isFinite(n) && n > 0 ? n : THRESHOLD_DEFAULTS[k];
    }
    return out;
  }

  /**
   * Determines tooltip delta colors for the Source and Asset rows.
   * RED rule (combined):  Source→Asset < sniperSrc AND Asset→Post < sniperAsset → both red.
   * GREEN rule (independent): Source→Asset ≥ archiveSrc → source green only.
   * Thresholds are read from GM storage with sensible defaults (60s, 15s, 30d).
   * @param {string} sourceDate - ISO 8601 source publication date.
   * @param {string} assetDate  - ISO 8601 media asset creation date.
   * @param {string} postDate   - ISO 8601 Danbooru post creation date.
   * @return {{sourceColor: string|null, assetColor: string|null}}
   */
  function determineDeltaColors(sourceDate, assetDate, postDate) {
    const srcToAssetMs =
      new Date(assetDate).getTime() - new Date(sourceDate).getTime();
    const assetToPostMs =
      new Date(postDate).getTime() - new Date(assetDate).getTime();

    const t = readThresholds();
    const sniperSrcMs = t.sniperSrcToAssetSec * 1000;
    const sniperAssetMs = t.sniperAssetToPostSec * 1000;
    const archiveSrcMs = t.archiveSrcToAssetDays * 24 * 60 * 60 * 1000;

    // Negative delta means source > asset or asset > post — treat as bad data, skip color.
    if (srcToAssetMs < 0 || assetToPostMs < 0) {
      return {sourceColor: null, assetColor: null};
    }
    if (srcToAssetMs < sniperSrcMs && assetToPostMs < sniperAssetMs) {
      return {sourceColor: 'red', assetColor: 'red'};
    }
    if (srcToAssetMs >= archiveSrcMs) {
      return {sourceColor: 'green', assetColor: null};
    }
    return {sourceColor: null, assetColor: null};
  }

  /**
   * Formats a date string as an absolute datetime string in the local timezone.
   * Output format: "2026-03-19 18:30:17 +0900"
   * @param {string} dateString - ISO 8601 date string.
   * @return {string}
   */
  function formatAbsoluteTime(dateString) {
    const d = new Date(dateString);
    const pad = (n) => String(n).padStart(2, '0');

    const year = d.getFullYear();
    const month = pad(d.getMonth() + 1);
    const day = pad(d.getDate());
    const hh = pad(d.getHours());
    const mm = pad(d.getMinutes());
    const ss = pad(d.getSeconds());

    const tzOffsetMin = -d.getTimezoneOffset();
    const tzSign = tzOffsetMin >= 0 ? '+' : '-';
    const tzHH = pad(Math.floor(Math.abs(tzOffsetMin) / 60));
    const tzMM = pad(Math.abs(tzOffsetMin) % 60);

    return `${year}-${month}-${day} ${hh}:${mm}:${ss} ${tzSign}${tzHH}${tzMM}`;
  }

  /**
   * Parses Danbooru's <time title> format into an ISO 8601 string.
   * Input:  "2026-03-19 18:57:58 +0900"
   * Output: "2026-03-19T18:57:58+09:00"
   * @param {string|null} titleStr
   * @return {string|null}
   */
  function parseDanbooruTimeTitle(titleStr) {
    if (!titleStr) return null;
    const m = titleStr.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-])(\d{2})(\d{2})$/);
    if (!m) return null;
    return `${m[1]}T${m[2]}${m[3]}${m[4]}:${m[5]}`;
  }

  // ---------------------------------------------------------------------------
  // Source Detection
  // ---------------------------------------------------------------------------

  /**
   * Returns the source URL from the Information section.
   * @return {string|null}
   */
  function getSourceUrl() {
    const specificLink = document.querySelector('#post-info-source a');
    if (specificLink) return specificLink.href;

    for (const li of document.querySelectorAll('#post-information li')) {
      if (li.textContent.trim().startsWith('Source:')) {
        const a = li.querySelector('a');
        return a ? a.href : null;
      }
    }
    return null;
  }

  /**
   * Returns true if `hostname` is `domain` itself or one of its subdomains.
   * Plain suffix matching would let `evilx.com` pass for `x.com`.
   * @param {string} hostname - Lowercase hostname from a parsed URL.
   * @param {string} domain
   * @return {boolean}
   */
  function hostMatches(hostname, domain) {
    return hostname === domain || hostname.endsWith(`.${domain}`);
  }

  /**
   * Detects the source platform of the current post. Every descriptor carries
   * the source URL as `pageUrl` so a failed platform lookup can fall back to
   * Danbooru's source data for the same page.
   * @return {{type: string, label: string, [key: string]: string}|null}
   */
  function detectSource() {
    const sourceUrl = getSourceUrl();
    if (!sourceUrl) return null;
    const source = detectSourceFromUrl(sourceUrl) ??
      detectDanbooruFallbackSource(sourceUrl);
    return source ? {...source, pageUrl: sourceUrl} : null;
  }

  /**
   * Detects the source platform from a URL and extracts its identifiers.
   * Supported: Pixiv, X/Twitter, Bluesky, Fantia, Seiga, ArtStation,
   * DeviantArt, Pawoo, Fanbox.
   *
   * The URL is the first link in #post-info-source, which Danbooru has
   * already normalized to the work's page URL (Post#normalized_source), so the
   * patterns follow the forms Danbooru emits. Any member can edit a post's
   * source, so the hostname is checked first and only the path is matched.
   *
   * @param {string} sourceUrl
   * @return {{type: string, label: string, [key: string]: string}|null}
   */
  function detectSourceFromUrl(sourceUrl) {
    let url;
    try {
      url = new URL(sourceUrl);
    } catch {
      return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname;
    const path = url.pathname;

    // Pixiv: www.pixiv.net/artworks/{id} (optionally /{lang}/artworks/{id}).
    // Danbooru also emits legacy Fanbox posts under pixiv.net:
    // www.pixiv.net/fanbox/creator/{userId}/post/{id}.
    if (hostMatches(host, 'pixiv.net')) {
      const artwork = path.match(/^\/(?:[a-z]{2}\/)?artworks\/(\d+)(?:\/|$)/i);
      if (artwork) return {type: 'pixiv', label: 'Pixiv', id: artwork[1]};
      const fanbox = path.match(/^\/fanbox\/creator\/\d+\/post\/(\d+)(?:\/|$)/);
      if (fanbox) return {type: 'fanbox', label: 'Fanbox', id: fanbox[1]};
    }

    // Pixiv image URL: i.pximg.net/.../{id}_p{page}.{ext}. booth.pximg.net
    // belongs to Booth, not Pixiv.
    if (hostMatches(host, 'pximg.net') && host !== 'booth.pximg.net') {
      const image = path.match(/\/(\d+)_p\d+/);
      if (image) return {type: 'pixiv', label: 'Pixiv', id: image[1]};
    }

    // X/Twitter: x.com/{user}/status/{id}, or x.com/i/web/status/{id} when
    // the username is unknown. pbs.twimg.com image URLs lack tweet IDs.
    // Mirrors (fxtwitter.com etc.) arrive already normalized to x.com.
    if (hostMatches(host, 'x.com') || hostMatches(host, 'twitter.com')) {
      const tweet = path.match(/^\/(?:i\/web|\w+)\/status\/(\d+)(?:\/|$)/i);
      if (tweet) return {type: 'twitter', label: 'X', id: tweet[1]};
    }

    // Bluesky: bsky.app/profile/{handle or DID}/post/{rkey}
    if (hostMatches(host, 'bsky.app')) {
      const post =
        path.match(/^\/profile\/([^/]+)\/post\/([a-z0-9]+)(?:\/|$)/i);
      if (post) {
        return {
          type: 'bluesky', label: 'Bluesky',
          handle: post[1], rkey: post[2],
        };
      }
    }

    // Fantia: fantia.jp/posts/{id}
    if (hostMatches(host, 'fantia.jp')) {
      const post = path.match(/^\/posts\/(\d+)(?:\/|$)/);
      if (post) return {type: 'fantia', label: 'Fantia', id: post[1]};
    }

    // Nico Nico Seiga: seiga.nicovideo.jp/seiga/im{id}
    // (CDN URLs like lohas.nicoseiga.jp are not supported)
    if (host === 'seiga.nicovideo.jp') {
      const illust = path.match(/^\/seiga\/im(\d+)(?:\/|$)/i);
      if (illust) return {type: 'seiga', label: 'Seiga', id: illust[1]};
    }

    // ArtStation: www.artstation.com/artwork/{hash} or
    // {username}.artstation.com/projects/{hash}
    if (hostMatches(host, 'artstation.com')) {
      const isMainHost =
        host === 'artstation.com' || host === 'www.artstation.com';
      const work = path.match(isMainHost ?
        /^\/artwork\/([a-z0-9]+)(?:\/|$)/i :
        /^\/projects\/([a-z0-9]+)(?:\/|$)/i);
      if (work) return {type: 'artstation', label: 'ArtStation', id: work[1]};
    }

    // DeviantArt: www.deviantart.com/{user}/art/{slug}, or sta.sh/{code}.
    // The oEmbed API needs the username, so Danbooru's ID-only form
    // (www.deviantart.com/deviation/{id}, also what fav.me URLs become) is
    // not handled here.
    if ((host === 'deviantart.com' || host === 'www.deviantart.com') &&
        /^\/[^/]+\/art\/[^/]+/.test(path)) {
      return {type: 'deviantart', label: 'DeviantArt', url: sourceUrl};
    }
    if (host === 'sta.sh' && /^\/[a-z0-9]+(?:\/|$)/i.test(path)) {
      return {type: 'deviantart', label: 'DeviantArt', url: sourceUrl};
    }

    // Pawoo (Mastodon): pawoo.net/@{user}/{id}, or pawoo.net/web/statuses/{id}
    // when the username is unknown.
    if (hostMatches(host, 'pawoo.net')) {
      const status = path.match(/^\/(?:@[^/]+|web\/statuses)\/(\d+)(?:\/|$)/);
      if (status) return {type: 'pawoo', label: 'Pawoo', id: status[1]};
    }

    // Fanbox: {creator}.fanbox.cc/posts/{id},
    // www.fanbox.cc/@{creator}/posts/{id}, or
    // downloads.fanbox.cc/images/post/{id}/... (CDN)
    if (hostMatches(host, 'fanbox.cc')) {
      const post = host === 'downloads.fanbox.cc' ?
        path.match(/^\/images\/post\/(\d+)(?:\/|$)/) :
        path.match(/^\/(?:@[^/]+\/)?posts\/(\d+)(?:\/|$)/);
      if (post) return {type: 'fanbox', label: 'Fanbox', id: post[1]};
    }

    return null;
  }

  /**
   * Sites whose date comes from Danbooru's /source.json (`published_at`).
   * Only sites whose Danbooru extractor implements published_at are listed,
   * because every lookup costs a request against a shared rate limit and
   * makes Danbooru's server fetch the URL. Re-post sites (Pinterest, Duitang,
   * Minitokyo) are left out on purpose: their date is when someone re-posted
   * the work, not when the artist published it.
   *
   * - domains: hostname equals the domain or is a subdomain of it.
   * - hosts: hostname must equal one of these exactly.
   * - excludeDomains: rejected even if `domains` matches (image CDNs whose
   *   URLs have no file extension, unsupported sections).
   * - path: if set, the pathname must match it.
   * - imageUrlOk: image/video URLs are accepted too. Elsewhere such URLs are
   *   skipped, since most extractors return no date for them.
   *
   * @const {!ReadonlyArray<{label: string,
   *     domains: (Array<string>|undefined),
   *     hosts: (Array<string>|undefined),
   *     excludeDomains: (Array<string>|undefined),
   *     path: (RegExp|undefined), imageUrlOk: (boolean|undefined)}>}
   */
  const DANBOORU_FALLBACK_SITES = Object.freeze([
    {label: 'Tumblr', domains: ['tumblr.com'],
      excludeDomains: ['media.tumblr.com']},
    {label: 'Weibo', domains: ['weibo.com', 'weibo.cn']},
    {label: 'Lofter', domains: ['lofter.com']},
    {label: 'Bilibili', domains: ['bilibili.com'],
      excludeDomains: ['live.bilibili.com']},
    {label: 'Patreon', domains: ['patreon.com']},
    {label: 'Newgrounds', domains: ['newgrounds.com']},
    {label: 'Itaku', domains: ['itaku.ee']},
    {label: 'Boosty', domains: ['boosty.to'],
      excludeDomains: ['images.boosty.to']},
    {label: 'TikTok', domains: ['tiktok.com']},
    // Image URLs carry the upload hour in their path.
    {label: 'Mihuashi', domains: ['mihuashi.com'], imageUrlOk: true},
    {label: 'Huajia', hosts: ['huajia.163.com']},
    {label: 'Taittsuu', domains: ['taittsuu.com']},
    {label: 'Yachiyo Room', domains: ['yachiyo-room.com']},
    {label: 'Baraag', domains: ['baraag.net']},
    // Tweet image URLs with no known tweet. The date is the media upload
    // time, decoded from the snowflake media ID.
    {label: 'X', hosts: ['pbs.twimg.com', 'video.twimg.com'],
      imageUrlOk: true},
    // Forms of supported platforms that their own fetchers cannot handle.
    {label: 'Pixiv', hosts: ['www.pixiv.net', 'pixiv.net'],
      path: /^\/novel\/(?:show\.php$|series\/\d+(?:\/|$))/},
    {label: 'DeviantArt', hosts: ['www.deviantart.com', 'deviantart.com'],
      path: /^\/deviation\/\d+(?:\/|$)/},
  ]);

  /**
   * Path endings of image/video URLs: the ones Danbooru treats as such
   * (Source::URL#image_url?) plus Tumblr's .pnj/.gifv.
   * @const {!RegExp}
   */
  const MEDIA_PATH_RE =
    /\.(?:jpe?g|png|gif|webp|webm|avif|mp4|swf|flac|mp3|ogg|wav|pnj|gifv)$/i;

  /**
   * Returns a Danbooru-fallback descriptor if the URL belongs to a site in
   * DANBOORU_FALLBACK_SITES, else null.
   * @param {string} sourceUrl
   * @return {{type: string, label: string, url: string}|null}
   */
  function detectDanbooruFallbackSource(sourceUrl) {
    let url;
    try {
      url = new URL(sourceUrl);
    } catch {
      return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname;
    const path = url.pathname;
    const isMedia = MEDIA_PATH_RE.test(path);

    for (const site of DANBOORU_FALLBACK_SITES) {
      const hostOk =
        (site.domains ?? []).some((d) => hostMatches(host, d)) ||
        (site.hosts ?? []).includes(host);
      if (!hostOk) continue;
      if ((site.excludeDomains ?? []).some((d) => hostMatches(host, d))) {
        continue;
      }
      if (site.path && !site.path.test(path)) continue;
      if (isMedia && !site.imageUrlOk) continue;
      return {type: 'danbooru', label: site.label, url: sourceUrl};
    }
    return null;
  }

  /**
   * Extracts the media asset ID from the ">>" link in the Size row.
   * @return {string|null}
   */
  function getMediaAssetId() {
    const link =
      document.querySelector('#post-info-size a[href^="/media_assets/"]') ||
      // Stay inside the Information section: commentary and comments can
      // contain user-written /media_assets/ links too.
      document.querySelector('#post-information a[href^="/media_assets/"]');
    if (!link) return null;

    const match = link.pathname.match(/\/media_assets\/(\d+)/);
    return match ? match[1] : null;
  }

  // ---------------------------------------------------------------------------
  // API
  // ---------------------------------------------------------------------------

  /**
   * @typedef {Object} SourceDateResult
   * @property {string|null} date - ISO 8601 date string, or null on failure.
   * @property {boolean} [loginRequired] - True when the platform requires login.
   * @property {string} [loginUrl] - Login page URL shown to the user.
   */

  /**
   * @typedef {Object} GmResponse
   * @property {boolean} ok - True for 2xx status.
   * @property {number} status - HTTP status code.
   * @property {string} text - Response body.
   * @property {string} finalUrl - Final URL after any redirects.
   */

  /** @type {Array<{abort: function(): void}>} */
  let activeRequests = [];

  /**
   * True once the page is being unloaded for good (not just put into the
   * back/forward cache). No new requests are started after that.
   * @type {boolean}
   */
  let pageUnloading = false;

  /** Cancels every in-flight request started by this page. */
  function abortActiveRequests() {
    const requests = activeRequests;
    activeRequests = [];
    for (const req of requests) req.abort();
  }

  /** @const {number} Timeout for GM_xmlhttpRequest calls (ms). */
  const GM_FETCH_TIMEOUT_MS = 10_000;

  /**
   * Promise wrapper for GM_xmlhttpRequest with abort support.
   * Resolves to a GmResponse on success, or null on network error, timeout
   * or abort; it always settles. Its abort function is registered on
   * `activeRequests` so that cleanup() and pagehide can cancel it.
   *
   * The timeout is enforced with our own timer as well: Tampermonkey ignores
   * `timeout` in fetch mode on Chrome, and `anonymous` switches to fetch mode.
   *
   * @param {string} url
   * @param {{headers: (Object|undefined), label: (string|undefined),
   *     anonymous: (boolean|undefined)}=} opts - `anonymous` sends no cookies;
   *     use it for public APIs that need no login.
   * @return {!Promise<?GmResponse>}
   */
  function gmFetch(url, {headers = {}, label = '', anonymous = false} = {}) {
    let resolvePromise;
    const promise = new Promise((resolve) => {
      resolvePromise = resolve;
    });
    let settled = false;
    let handle = null;
    const finish = (value, warning = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (warning) console.warn(`[PostTimeline] ${label} ${warning}`);
      resolvePromise(value);
    };
    const timer = setTimeout(() => {
      handle?.abort?.();
      finish(null, 'request timed out.');
    }, GM_FETCH_TIMEOUT_MS);

    handle = GM_xmlhttpRequest({
      method: 'GET',
      url,
      headers,
      ...(anonymous ? {anonymous: true} : {}),
      timeout: GM_FETCH_TIMEOUT_MS,
      onload(res) {
        finish({
          ok: res.status >= 200 && res.status < 300,
          status: res.status,
          text: res.responseText,
          finalUrl: res.finalUrl ?? url,
        });
      },
      onerror() {
        finish(null, 'request failed.');
      },
      ontimeout() {
        finish(null, 'request timed out.');
      },
      onabort() {
        finish(null);
      },
    });
    activeRequests.push({
      abort: () => {
        handle?.abort?.();
        finish(null);
      },
    });
    return promise;
  }

  /**
   * Builds a SourceDateResult representing an auth-required failure.
   * Returns the user-facing `loginRequired` form when GM_cookie is available
   * (so a login link can be shown); otherwise returns a plain unavailable
   * result, matching the existing behavior of each per-platform fetcher.
   * @param {string} loginUrl
   * @return {SourceDateResult}
   */
  function makeLoginResult(loginUrl) {
    return HAS_GM_COOKIE
      ? {date: null, loginRequired: true, loginUrl}
      : {date: null};
  }

  /**
   * Fetches the media asset's created_at date from Danbooru's API.
   * `only=created_at` trims the response to the one field we read.
   * @param {string} mediaAssetId
   * @return {Promise<string|null>}
   */
  async function fetchMediaAssetDate(mediaAssetId) {
    try {
      const res =
        await fetch(`/media_assets/${mediaAssetId}.json?only=created_at`);
      if (!res.ok) return null;
      const data = await res.json();
      return data.created_at ?? null;
    } catch (e) {
      console.warn('[PostTimeline] media_asset fetch failed:', e);
      return null;
    }
  }

  /**
   * Fetches the Pixiv illustration's createDate via GM_xmlhttpRequest.
   * @param {string} artworkId
   * @return {Promise<SourceDateResult>}
   */
  async function fetchPixivDate(artworkId) {
    const res = await gmFetch(
      `https://www.pixiv.net/ajax/illust/${artworkId}`,
      {headers: {'Referer': 'https://www.pixiv.net/'}, label: 'Pixiv API'},
    );
    if (!res) return {date: null};
    try {
      const data = JSON.parse(res.text);
      return {
        date: !data.error && data.body ? (data.body.createDate ?? null) : null,
      };
    } catch {
      return {date: null};
    }
  }

  /**
   * Extracts the creation timestamp from a Twitter/X Snowflake ID.
   * No network request needed — pure bitwise calculation.
   * @param {string} tweetId
   * @return {string|null} ISO 8601 date string, or null for pre-snowflake IDs
   *     or out-of-range results.
   */
  function getTwitterTimestamp(tweetId) {
    const id = BigInt(tweetId);
    if (id < TWITTER_SNOWFLAKE_MIN_ID) return null;
    const timestampMs = Number((id >> 22n) + TWITTER_EPOCH);
    return normalizeDate(timestampMs);
  }

  /**
   * Fetches a Bluesky post's creation date via the public AppView API.
   * The AppView accepts a handle in the AT-URI and resolves it itself, so the
   * common case is one request. That is not in the AT-URI spec, so if the
   * direct request fails, fall back to resolving the handle to a DID first.
   * @param {string} handle - Bluesky handle or DID
   * @param {string} rkey - Post record key
   * @return {Promise<string|null>}
   */
  async function fetchBlueskyDate(handle, rkey) {
    const direct = await fetchBlueskyPostDate(handle, rkey);
    if (direct || handle.startsWith('did:')) return direct;

    const handleRes = await gmFetch(
      `https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`,
      {label: 'Bluesky handle resolution', anonymous: true},
    );
    if (!handleRes || !handleRes.ok) return null;
    try {
      const did = JSON.parse(handleRes.text).did;
      return did ? fetchBlueskyPostDate(did, rkey) : null;
    } catch {
      return null;
    }
  }

  /**
   * Fetches a post thread by author (handle or DID) and returns createdAt.
   * @param {string} author
   * @param {string} rkey
   * @return {Promise<string|null>}
   */
  async function fetchBlueskyPostDate(author, rkey) {
    const uri = `at://${author}/app.bsky.feed.post/${rkey}`;
    const res = await gmFetch(
      `https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(uri)}&depth=0&parentHeight=0`,
      {label: 'Bluesky post fetch', anonymous: true},
    );
    if (!res || !res.ok) return null;
    try {
      return JSON.parse(res.text)?.thread?.post?.record?.createdAt ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Reads cookies for the given URL via GM_cookie.list and returns them as a
   * Cookie header string. Bypasses third-party cookie restrictions in modern
   * browsers (Chrome Privacy Sandbox, Firefox ETP).
   * Returns empty string when GM_cookie is unavailable (e.g. Safari).
   * @param {string} url - The URL whose cookies to read.
   * @return {Promise<string>} Cookie header value, or empty string on failure.
   */
  function readCookies(url) {
    if (!HAS_GM_COOKIE) {
      return Promise.resolve('');
    }
    return new Promise((resolve) => {
      GM_cookie.list({url}, (cookies, error) => {
        if (error || !cookies?.length) {
          resolve('');
          return;
        }
        resolve(cookies.map((c) => `${c.name}=${c.value}`).join('; '));
      });
    });
  }

  /**
   * Fetches the Fanbox post's publishedDatetime via the Fanbox API.
   * Explicitly reads cookies via GM_cookie.list to bypass third-party cookie
   * restrictions in modern browsers.
   * @param {string} postId
   * @return {Promise<SourceDateResult>}
   */
  async function fetchFanboxDate(postId) {
    const cookieStr = await readCookies('https://www.fanbox.cc');
    const res = await gmFetch(
      `https://api.fanbox.cc/post.info?postId=${postId}`,
      {
        headers: {
          'Origin': 'https://www.fanbox.cc',
          'Referer': 'https://www.fanbox.cc/',
          ...(cookieStr ? {'Cookie': cookieStr} : {}),
        },
        label: 'Fanbox API',
      },
    );
    if (!res) return {date: null};
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      return makeLoginResult('https://www.fanbox.cc/login');
    }
    if (!res.ok) {
      console.warn('[PostTimeline] Fanbox API returned status:', res.status);
      return {date: null};
    }
    try {
      const data = JSON.parse(res.text);
      return {date: data.body?.publishedDatetime ?? null};
    } catch {
      return {date: null};
    }
  }

  /**
   * Parses a Nico Nico Seiga date string into an ISO 8601 string.
   * Input format: "2024年03月19日 18:30:17" (timezone fixed at +09:00)
   * @param {string} dateStr
   * @return {string|null}
   */
  function parseSeigaDate(dateStr) {
    const m = dateStr.match(
      /(\d{4})年(\d{2})月(\d{2})日\s+(\d{2}):(\d{2}):(\d{2})/
    );
    if (!m) return null;
    const [, year, month, day, hh, mm, ss] = m;
    return `${year}-${month}-${day}T${hh}:${mm}:${ss}+09:00`;
  }

  /**
   * Fetches the Nico Nico Seiga illustration's upload date by scraping the HTML page.
   * Explicitly reads cookies via GM_cookie.list to bypass third-party cookie
   * restrictions in modern browsers.
   * @param {string} illustId
   * @return {Promise<SourceDateResult>}
   */
  async function fetchSeigaDate(illustId) {
    const cookieStr = await readCookies('https://seiga.nicovideo.jp');
    const res = await gmFetch(
      `https://seiga.nicovideo.jp/seiga/im${illustId}`,
      {
        headers: cookieStr ? {'Cookie': cookieStr} : {},
        label: 'Seiga page',
      },
    );
    if (!res) return {date: null};
    const loginUrl = 'https://account.nicovideo.jp/login';
    // Redirect to login page indicates auth required.
    if (res.status === 401 || res.status === 403 ||
        res.finalUrl.includes('nicovideo.jp/login')) {
      return makeLoginResult(loginUrl);
    }
    if (!res.ok) {
      console.warn('[PostTimeline] Seiga page returned status:', res.status);
      return {date: null};
    }
    // Extract date from <span class="created">2024年03月19日 18:30:17</span>
    const createdMatch = res.text.match(
      /<span[^>]+class="created"[^>]*>([^<]+)<\/span>/
    );
    if (!createdMatch) {
      // Page loaded but no date found — likely redirected to login in body.
      if (res.text.includes('nicovideo.jp/login') ||
          res.text.includes('account.nicovideo.jp')) {
        return makeLoginResult(loginUrl);
      }
      return {date: null};
    }
    return {date: parseSeigaDate(createdMatch[1].trim())};
  }

  /**
   * Fetches an ArtStation project's creation date via the public JSON API.
   * No authentication required.
   * @param {string} hash - ArtStation project hash (alphanumeric).
   * @return {Promise<SourceDateResult>}
   */
  async function fetchArtStationDate(hash) {
    const res = await gmFetch(
      `https://www.artstation.com/projects/${hash}.json`,
      {label: 'ArtStation API'},
    );
    if (!res) return {date: null};
    if (!res.ok) {
      console.warn('[PostTimeline] ArtStation API returned status:', res.status);
      return {date: null};
    }
    try {
      const data = JSON.parse(res.text);
      return {date: data.published_at ?? null};
    } catch {
      return {date: null};
    }
  }

  /**
   * Fetches a DeviantArt deviation's publication date via the public oEmbed API.
   * No authentication required for public deviations.
   * Mature-content deviations that require login are returned as unavailable
   * (DeviantArt has no GM_cookie.list-based auth support).
   * @param {string} deviationUrl - Full URL of the DeviantArt deviation.
   * @return {Promise<SourceDateResult>}
   */
  async function fetchDeviantArtDate(deviationUrl) {
    const res = await gmFetch(
      `https://backend.deviantart.com/oembed?url=${encodeURIComponent(deviationUrl)}`,
      {label: 'DeviantArt oEmbed', anonymous: true},
    );
    if (!res) return {date: null};
    if (!res.ok) {
      console.warn('[PostTimeline] DeviantArt oEmbed returned status:', res.status);
      return {date: null};
    }
    try {
      const data = JSON.parse(res.text);
      if (!data.pubdate) return {date: null};
      // pubdate is RFC 2822 format: "Fri, 19 Mar 2024 18:30:17 GMT"
      const parsed = new Date(data.pubdate);
      return {date: isNaN(parsed.getTime()) ? null : parsed.toISOString()};
    } catch {
      return {date: null};
    }
  }

  /**
   * Fetches a Pawoo (Mastodon) status's creation date via the public API.
   * No authentication required for public posts.
   * @param {string} statusId
   * @return {Promise<SourceDateResult>}
   */
  async function fetchPawooDate(statusId) {
    const res = await gmFetch(
      `https://pawoo.net/api/v1/statuses/${statusId}`,
      {label: 'Pawoo API', anonymous: true},
    );
    if (!res) return {date: null};
    if (!res.ok) {
      console.warn('[PostTimeline] Pawoo API returned status:', res.status);
      return {date: null};
    }
    try {
      return {date: JSON.parse(res.text).created_at ?? null};
    } catch {
      return {date: null};
    }
  }

  /**
   * Fetches the Fantia post's posted_at date via the Fantia API.
   * Explicitly reads cookies via GM_cookie.list to bypass third-party cookie
   * restrictions in modern browsers.
   * @param {string} postId
   * @return {Promise<SourceDateResult>}
   */
  async function fetchFantiaDate(postId) {
    const cookieStr = await readCookies('https://fantia.jp');
    const res = await gmFetch(
      `https://fantia.jp/api/v1/posts/${postId}`,
      {
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(cookieStr ? {'Cookie': cookieStr} : {}),
        },
        label: 'Fantia API',
      },
    );
    if (!res) return {date: null};
    if (res.status === 401 || res.status === 403) {
      return makeLoginResult('https://fantia.jp/sessions/signin');
    }
    if (!res.ok) {
      console.warn('[PostTimeline] Fantia API returned status:', res.status);
      return {date: null};
    }
    try {
      const data = JSON.parse(res.text);
      const postedAt = data.post?.posted_at ?? null;
      if (!postedAt) return {date: null};
      // posted_at is RFC 2822-like ("Fri, 20 Mar 2026 18:30:17 +0900").
      // new Date() can parse this in all modern browsers.
      const parsed = new Date(postedAt);
      return {date: isNaN(parsed.getTime()) ? null : parsed.toISOString()};
    } catch {
      return {date: null};
    }
  }

  /**
   * Dispatches to the appropriate source date fetcher based on source type.
   * Every returned date passes through normalizeDate (single choke point);
   * other result fields (loginRequired, loginUrl) are preserved unchanged.
   * @param {{type: string, [key: string]: string}} source
   * @return {Promise<SourceDateResult>}
   */
  async function fetchSourceDate(source) {
    const result = await fetchSourceDateRaw(source);
    return {...result, date: normalizeDate(result.date)};
  }

  /**
   * Unvalidated dispatch to the per-platform fetchers. Use fetchSourceDate.
   * @param {{type: string, [key: string]: string}} source
   * @return {Promise<SourceDateResult>}
   */
  async function fetchSourceDateRaw(source) {
    switch (source.type) {
      case 'pixiv':
        return fetchPixivDate(source.id);
      case 'twitter':
        return {date: getTwitterTimestamp(source.id)};
      case 'bluesky':
        return {date: await fetchBlueskyDate(source.handle, source.rkey)};
      case 'fanbox':
        return fetchFanboxDate(source.id);
      case 'fantia':
        return fetchFantiaDate(source.id);
      case 'seiga':
        return fetchSeigaDate(source.id);
      case 'pawoo':
        return fetchPawooDate(source.id);
      case 'artstation':
        return fetchArtStationDate(source.id);
      case 'deviantart':
        return fetchDeviantArtDate(source.url);
      default:
        return {date: null};
    }
  }

  /** @const {string} Cache key prefix. v1 suffix allows future schema bumps. */
  const CACHE_KEY_PREFIX = 'pt_cache_v1_';

  /**
   * @const {number} Maximum number of cached source dates. Userscript
   * managers hand a script its whole storage on every page load, so the
   * cache must stay small (about 100 bytes per entry, ~200 KB at the cap).
   */
  const CACHE_MAX_ENTRIES = 2000;

  /** @const {number} Entry count a prune trims the cache down to. */
  const CACHE_PRUNE_TARGET = 1800;

  /** @const {number} Prune at most once per this many cache writes. */
  const CACHE_PRUNE_INTERVAL = 50;

  /**
   * @const {string} GM storage key counting cache writes since the last
   * prune. Deliberately outside CACHE_KEY_PREFIX so it is not an entry.
   */
  const CACHE_WRITE_COUNT_KEY = 'pt_cache_writes';

  /**
   * A cached source date, stored as an object under a CACHE_KEY_PREFIX key.
   * @typedef {Object} CacheEntry
   * @property {?string} d - ISO 8601 date, or null for a negative entry
   *     ("this source has no date"), which is only valid with an expiry.
   * @property {number} t - Write time (epoch ms). Legacy v1 values, which
   *     were plain date strings, read as 0 so pruning removes them first.
   * @property {number} [x] - Expiry (epoch ms). Absent means no expiry.
   */

  /**
   * Reads and validates a cache entry. Accepts the current object format and
   * legacy v1 plain-string values. Missing, malformed, expired, or invalid
   * entries read as a miss (null).
   * @param {string} key
   * @return {?CacheEntry}
   */
  function readCacheEntry(key) {
    const raw = GM_getValue(key, null);
    if (typeof raw === 'string') {
      const d = normalizeDate(raw);
      return d ? {d, t: 0} : null;
    }
    if (!raw || typeof raw !== 'object') return null;

    const hasExpiry = Number.isFinite(raw.x);
    if (hasExpiry && Date.now() >= raw.x) return null;
    const t = Number.isFinite(raw.t) ? raw.t : 0;
    if (raw.d === null) {
      // A negative entry without an expiry would stick forever; ignore it.
      return hasExpiry ? {d: null, t, x: raw.x} : null;
    }
    const d = typeof raw.d === 'string' ? normalizeDate(raw.d) : null;
    if (!d) return null;
    return hasExpiry ? {d, t, x: raw.x} : {d, t};
  }

  /**
   * Writes a cache entry and counts the write toward the next prune.
   * @param {string} key
   * @param {?string} date - Normalized ISO 8601 date, or null for a negative
   *     entry. Negative entries are written only when ttlMs is given.
   * @param {{ttlMs: (number|undefined)}=} opts
   */
  function writeCacheEntry(key, date, {ttlMs} = {}) {
    const hasTtl = Number.isFinite(ttlMs) && ttlMs > 0;
    if (date === null && !hasTtl) return;
    const now = Date.now();
    /** @type {CacheEntry} */
    const entry = {d: date, t: now};
    if (hasTtl) entry.x = now + ttlMs;
    GM_setValue(key, entry);
    countCacheWrite();
  }

  /**
   * Counts a cache write and, every CACHE_PRUNE_INTERVAL writes, schedules a
   * prune after the current rendering work. The counter lives in GM storage
   * and is shared by all tabs; an increment lost to a race only delays the
   * next prune. A missing counter (first run after install or after the
   * upgrade from the unbounded v1.3 cache) prunes on the first write.
   */
  function countCacheWrite() {
    const stored = GM_getValue(CACHE_WRITE_COUNT_KEY, CACHE_PRUNE_INTERVAL - 1);
    const count = (Number(stored) || 0) + 1;
    if (count < CACHE_PRUNE_INTERVAL) {
      GM_setValue(CACHE_WRITE_COUNT_KEY, count);
      return;
    }
    GM_setValue(CACHE_WRITE_COUNT_KEY, 0);
    setTimeout(pruneCache, 0);
  }

  /**
   * When the cache holds more than CACHE_MAX_ENTRIES entries, deletes the
   * oldest until CACHE_PRUNE_TARGET remain. Unreadable and expired entries
   * go first, then legacy v1 entries, then by write time. Does nothing if
   * the userscript manager lacks GM_listValues / GM_deleteValue.
   */
  function pruneCache() {
    if (typeof GM_listValues !== 'function' ||
        typeof GM_deleteValue !== 'function') {
      return;
    }
    try {
      const keys =
        GM_listValues().filter((k) => k.startsWith(CACHE_KEY_PREFIX));
      if (keys.length <= CACHE_MAX_ENTRIES) return;
      const ranked = keys.map((key) => {
        const entry = readCacheEntry(key);
        return {key, t: entry ? entry.t : -1};
      });
      ranked.sort((a, b) => a.t - b.t);
      const excess = ranked.length - CACHE_PRUNE_TARGET;
      for (const {key} of ranked.slice(0, excess)) GM_deleteValue(key);
    } catch (e) {
      console.warn('[PostTimeline] cache prune failed:', e);
    }
  }

  /**
   * Builds a stable cache key from a source descriptor.
   * @param {{type: string, [key: string]: string}} source
   * @return {string}
   */
  function buildCacheKey(source) {
    switch (source.type) {
      case 'bluesky':
        return `${CACHE_KEY_PREFIX}bluesky:${source.handle}:${source.rkey}`;
      case 'deviantart':
        return `${CACHE_KEY_PREFIX}deviantart:${source.url}`;
      default:
        return `${CACHE_KEY_PREFIX}${source.type}:${source.id}`;
    }
  }

  /**
   * Caching wrapper around fetchSourceDate. Skips the network call when a
   * prior successful result is in GM storage. Twitter is bypassed because
   * its timestamp comes from a pure bitwise calculation — caching would
   * waste storage without saving any work.
   *
   * Only successful results are cached. loginRequired/null results are NOT
   * persisted so that logging in (or transient failures recovering) shows
   * fresh data on the next visit instead of a stale unavailable state.
   *
   * No TTL on dates: per-work publication dates on these platforms are
   * immutable. Total size is bounded by CACHE_MAX_ENTRIES instead.
   *
   * @param {{type: string, [key: string]: string}} source
   * @return {Promise<SourceDateResult>}
   */
  async function fetchSourceDateCached(source) {
    if (source.type === 'twitter') return fetchSourceDate(source);

    const cacheKey = buildCacheKey(source);
    const cached = readCacheEntry(cacheKey);
    if (cached?.d) return {date: cached.d};

    const result = await fetchSourceDate(source);
    if (result.date) writeCacheEntry(cacheKey, result.date);
    return result;
  }

  // ---------------------------------------------------------------------------
  // Danbooru fallback (/source.json published_at)
  // ---------------------------------------------------------------------------

  /**
   * Platforms whose own lookup can fail (login walls, pre-snowflake tweets,
   * transient errors) and for which Danbooru also reports published_at.
   * Fanbox, Fantia, Seiga and ArtStation are absent: Danbooru has no
   * published_at for them.
   * @const {!ReadonlySet<string>}
   */
  const DANBOORU_FALLBACK_TYPES =
    new Set(['pixiv', 'twitter', 'bluesky', 'deviantart', 'pawoo']);

  /**
   * @const {number} Client-side timeout for /source.json (ms). Danbooru
   * allows 20 s per outbound request and an extractor may make several;
   * aborting early would only waste the rate-limit point already spent.
   */
  const DANBOORU_SOURCE_TIMEOUT_MS = 30_000;

  /** @const {number} How long "Danbooru has no date" is cached (7 days). */
  const DANBOORU_NO_DATE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  /**
   * @const {number} How long a Danbooru 5xx is cached (1 hour). An extractor
   * that crashes on a URL usually crashes again, and every retry costs a
   * rate-limit point.
   */
  const DANBOORU_ERROR_TTL_MS = 60 * 60 * 1000;

  /**
   * @const {number} Longer URLs are not looked up at all. They could not be
   * cached (key size), so a post whose source was set to a long allowlisted
   * URL would otherwise cost a rate-limit point on every visit. Danbooru's
   * normalized page URLs are far shorter.
   */
  const DANBOORU_MAX_URL_LENGTH = 300;

  /**
   * @const {string} GM storage key: epoch ms until which no tab sends
   * /source.json requests.
   */
  const SOURCE_BACKOFF_KEY = 'pt_source_backoff_until';

  /** @const {number} Pause after a 429 from /source.json (ms). */
  const SOURCE_RATE_LIMIT_BACKOFF_MS = 60_000;

  /**
   * @const {number} Longest pause ever applied (ms). A stored pause further
   * in the future than this (clock change, bad header) is ignored, so the
   * fallback cannot be switched off indefinitely.
   */
  const SOURCE_BACKOFF_MAX_MS = 5 * 60_000;

  /**
   * @const {string} GM storage key for the script's own request budget
   * `{p: points, at: epoch ms}`, shared by all tabs.
   */
  const SOURCE_LOCAL_BUDGET_KEY = 'pt_source_budget';

  /**
   * @const {number} Most /source.json requests the script sends in a burst.
   * It refills at Danbooru's rate, so on its own the script never takes more
   * than this from Danbooru's 50-point bucket. This holds even where the
   * X-Rate-Limit header cannot be read.
   */
  const SOURCE_LOCAL_BURST = 30;

  /**
   * @const {number} Rate-limit points left for the user's own source lookups.
   * Danbooru's /source.json budget (`sources:show`: 50 burst, 1 point per
   * 3 s) is shared with the upload page's and post editor's "Fetch source
   * data" and the commentary fetcher, so the script stops here instead of
   * draining it.
   */
  const SOURCE_BUDGET_RESERVE = 10;

  /** @const {number} Points to let the budget refill to after a pause. */
  const SOURCE_BUDGET_RESUME_AT = 20;

  /** @const {number} Danbooru refills one point every 3 s (20 per minute). */
  const SOURCE_POINT_REFILL_MS = 3_000;

  /**
   * Whether the current Danbooru user is logged in. /source.json rejects
   * anonymous users, so there is no point sending the request. Reads the
   * `data-current-user-is-anonymous` attribute Danbooru puts on <body>.
   * @return {boolean}
   */
  function isDanbooruLoggedIn() {
    return document.body?.dataset.currentUserIsAnonymous !== 'true';
  }

  /**
   * Reads the stored pause end, ignoring values beyond the maximum pause.
   * @return {number} Epoch ms, or 0 if no valid pause is stored.
   */
  function readSourceBackoff() {
    const until = Number(GM_getValue(SOURCE_BACKOFF_KEY, 0)) || 0;
    return until > Date.now() + SOURCE_BACKOFF_MAX_MS ? 0 : until;
  }

  /** @return {boolean} True while a rate-limit pause is in effect. */
  function isSourceBackoffActive() {
    return readSourceBackoff() > Date.now();
  }

  /**
   * Pauses /source.json requests in every tab for `durationMs` (capped at
   * SOURCE_BACKOFF_MAX_MS), unless a longer pause is already in effect.
   * @param {number} durationMs
   */
  function extendSourceBackoff(durationMs) {
    const until = Date.now() + Math.min(durationMs, SOURCE_BACKOFF_MAX_MS);
    if (until > readSourceBackoff()) GM_setValue(SOURCE_BACKOFF_KEY, until);
  }

  /**
   * Takes one point from the script's own request budget (SOURCE_LOCAL_BURST
   * points, refilled one per SOURCE_POINT_REFILL_MS). A lost update from a
   * cross-tab race costs at most one extra request.
   * @return {boolean} False if the budget is empty; send no request then.
   */
  function takeLocalSourcePoint() {
    const now = Date.now();
    const saved = GM_getValue(SOURCE_LOCAL_BUDGET_KEY, null);
    let points = SOURCE_LOCAL_BURST;
    if (saved && Number.isFinite(saved.p) && Number.isFinite(saved.at) &&
        saved.at <= now) {
      points = Math.min(SOURCE_LOCAL_BURST,
          saved.p + (now - saved.at) / SOURCE_POINT_REFILL_MS);
    }
    if (points < 1) return false;
    GM_setValue(SOURCE_LOCAL_BUDGET_KEY, {p: points - 1, at: now});
    return true;
  }

  /**
   * Reads the remaining rate-limit points from Danbooru's `X-Rate-Limit`
   * response header and pauses requests when they drop to the reserve. Only
   * the point values are used; the keys (which contain the user ID, IP
   * subnet and session ID) are neither stored nor logged.
   * @param {!Response} res
   */
  function applySourceBudget(res) {
    const header = res.headers.get('X-Rate-Limit');
    if (!header) return;
    let points;
    try {
      points = Object.values(JSON.parse(header)?.limits ?? {})
          .map(Number)
          .filter(Number.isFinite);
    } catch {
      return;
    }
    if (!points.length) return;
    const remaining = Math.min(...points);
    if (remaining <= SOURCE_BUDGET_RESERVE) {
      extendSourceBackoff(
          (SOURCE_BUDGET_RESUME_AT - remaining) * SOURCE_POINT_REFILL_MS);
    }
  }

  /**
   * Resolves once the tab is visible. Tabs opened in the background wait,
   * so opening dozens of posts at once does not spend the shared budget on
   * pages nobody is looking at yet.
   * @return {!Promise<void>}
   */
  function waitUntilVisible() {
    if (document.visibilityState !== 'hidden') return Promise.resolve();
    return new Promise((resolve) => {
      const onChange = () => {
        if (document.visibilityState === 'hidden') return;
        document.removeEventListener('visibilitychange', onChange);
        resolve();
      };
      document.addEventListener('visibilitychange', onChange);
    });
  }

  /**
   * One /source.json request. JSON only — never /source.js, which returns a
   * script to execute.
   * @param {string} pageUrl
   * @return {!Promise<{date: ?string, negativeTtlMs: (number|undefined)}>}
   *     `negativeTtlMs` is set when "no date" should be cached.
   */
  async function requestDanbooruSourceDate(pageUrl) {
    const controller = new AbortController();
    const timer = setTimeout(
        () => controller.abort(), DANBOORU_SOURCE_TIMEOUT_MS);
    activeRequests.push({abort: () => controller.abort()});
    try {
      const res = await fetch(
          `/source.json?${new URLSearchParams({url: pageUrl})}`,
          {signal: controller.signal, headers: {Accept: 'application/json'}});
      applySourceBudget(res);
      if (res.status === 429) {
        // Requests while limited add a penalty, so stop instead of retrying.
        extendSourceBackoff(SOURCE_RATE_LIMIT_BACKOFF_MS);
        return {date: null};
      }
      if (res.status >= 500) {
        return {date: null, negativeTtlMs: DANBOORU_ERROR_TTL_MS};
      }
      if (!res.ok) return {date: null};
      const data = await res.json();
      const date = normalizeDate(data?.published_at);
      return date ?
        {date} : {date: null, negativeTtlMs: DANBOORU_NO_DATE_TTL_MS};
    } catch (e) {
      console.warn('[PostTimeline] Danbooru source request failed:', e);
      return {date: null};
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Gets a source date from Danbooru's /source.json, with caching. Results
   * are cached under `danbooru:<url>` (dates and "no date"), except that a
   * date found for a platform with its own cache key is stored there, so the
   * next visit skips both lookups.
   * @param {string} pageUrl - The normalized source URL of the post.
   * @param {?string=} platformCacheKey - Where to store a found date instead.
   * @return {!Promise<SourceDateResult>}
   */
  async function fetchDanbooruDateCached(pageUrl, platformCacheKey = null) {
    if (pageUrl.length > DANBOORU_MAX_URL_LENGTH) return {date: null};
    const cacheKey = `${CACHE_KEY_PREFIX}danbooru:${pageUrl}`;
    const cached = readCacheEntry(cacheKey);
    if (cached) return {date: cached.d};

    if (!isDanbooruLoggedIn()) return {date: null};
    await waitUntilVisible();
    if (pageUnloading || isSourceBackoffActive() || !takeLocalSourcePoint()) {
      return {date: null};
    }

    const {date, negativeTtlMs} = await requestDanbooruSourceDate(pageUrl);
    if (date) {
      writeCacheEntry(platformCacheKey ?? cacheKey, date);
    } else if (negativeTtlMs) {
      writeCacheEntry(cacheKey, null, {ttlMs: negativeTtlMs});
    }
    return {date};
  }

  /**
   * Whether the source URL is exactly the page URL Danbooru emits for the
   * extracted ID. Only then may a date Danbooru found for that URL be stored
   * under the platform's own cache key, which every post of the same work
   * reads. Otherwise a crafted source that Danbooru reads differently from
   * the script (or a Pixiv image URL, whose date is the file's, not the
   * work's) could overwrite the work's date for good.
   * @param {{type: string, pageUrl: string, [key: string]: string}} source
   * @return {boolean}
   */
  function isCanonicalPageUrl(source) {
    switch (source.type) {
      case 'pixiv':
        return source.pageUrl === `https://www.pixiv.net/artworks/${source.id}`;
      case 'bluesky':
        return source.pageUrl ===
          `https://bsky.app/profile/${source.handle}/post/${source.rkey}`;
      case 'pawoo':
        return new RegExp(
            `^https://pawoo\\.net/(?:@[\\w.-]+|web/statuses)/${source.id}$`)
            .test(source.pageUrl);
      case 'deviantart':
        // Its cache key is the URL itself, so the two cannot disagree.
        return true;
      default:
        return false;
    }
  }

  /**
   * Resolves the source date for a detected source: the platform's own
   * lookup first, then Danbooru's source data if that found nothing and
   * Danbooru supports the platform. Login-required results are returned as
   * is so the "log in" link still shows.
   * @param {{type: string, label: string, pageUrl: string,
   *     [key: string]: string}} source
   * @param {function(): boolean=} isCurrent - False once the caller's
   *     init() was superseded; a platform lookup aborted by cleanup() then
   *     must not trigger a Danbooru request.
   * @return {!Promise<SourceDateResult>}
   */
  async function resolveSourceDate(source, isCurrent = () => true) {
    if (source.type === 'danbooru') {
      return fetchDanbooruDateCached(source.url);
    }
    const primary = await fetchSourceDateCached(source);
    if (primary.date || primary.loginRequired || !isCurrent() ||
        !DANBOORU_FALLBACK_TYPES.has(source.type)) {
      return primary;
    }
    // X has no platform cache key (its date is computed, not fetched).
    const platformKey =
      isCanonicalPageUrl(source) ? buildCacheKey(source) : null;
    return fetchDanbooruDateCached(source.pageUrl, platformKey);
  }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------

  /**
   * Opens a modal popover for editing the three delta-color thresholds.
   * Save persists to GM storage and reloads the page so the new colors
   * take effect immediately. Cancel discards changes. Reset restores the
   * built-in defaults (without saving — user must click Save to apply).
   * Only one popover can be open at a time.
   */
  function openThresholdPopover() {
    if (document.querySelector('.pt-overlay')) return;

    const current = readThresholds();

    const overlay = document.createElement('div');
    overlay.className = 'pt-overlay';
    // Mirror Danbooru's current theme so the popover blends in. Every
    // Danbooru theme sets --theme-background on <body> to light or dark; we
    // just read it once at open time. (No live-toggle support — closing and
    // reopening picks up theme changes.)
    if (getComputedStyle(document.body)
        .getPropertyValue('--theme-background').trim() === 'dark') {
      overlay.setAttribute('data-pt-theme', 'dark');
    }

    const popover = document.createElement('div');
    popover.className = 'pt-popover';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'PostTimeline color thresholds');

    const title = document.createElement('h3');
    title.textContent = 'Edit color thresholds';
    popover.appendChild(title);

    const fields = [
      {key: 'sniperSrcToAssetSec', label: 'Sniper Source → Asset',  unit: 'sec'},
      {key: 'sniperAssetToPostSec', label: 'Sniper Asset → Post',   unit: 'sec'},
      {key: 'archiveSrcToAssetDays', label: 'Archive Source → Asset', unit: 'day'},
    ];
    const inputs = {};
    for (const f of fields) {
      const row = document.createElement('div');
      row.className = 'pt-popover-row';

      const label = document.createElement('label');
      label.textContent = f.label;
      label.setAttribute('for', `pt-input-${f.key}`);

      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0';
      input.step = 'any';
      input.id = `pt-input-${f.key}`;
      input.value = String(current[f.key]);

      const unit = document.createElement('span');
      unit.className = 'pt-unit';
      unit.textContent = f.unit;

      row.append(label, input, unit);
      popover.appendChild(row);
      inputs[f.key] = input;
    }

    const note = document.createElement('p');
    note.className = 'pt-popover-note';
    note.textContent =
      'Red: both deltas below the sniper thresholds. Green: Source→Asset at or above the archive threshold. Saving reloads the page.';
    popover.appendChild(note);

    const buttons = document.createElement('div');
    buttons.className = 'pt-popover-buttons';

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.textContent = 'Reset';
    resetBtn.addEventListener('click', () => {
      for (const f of fields) {
        inputs[f.key].value = String(THRESHOLD_DEFAULTS[f.key]);
      }
    });

    // Every way of closing goes through close(), so the document-level
    // keydown listener is always removed.
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    };

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', close);

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', () => {
      for (const f of fields) {
        const n = Number(inputs[f.key].value);
        if (Number.isFinite(n) && n > 0) {
          GM_setValue(THRESHOLD_KEYS[f.key], n);
        }
      }
      close();
      location.reload();
    });

    buttons.append(resetBtn, cancelBtn, saveBtn);
    popover.appendChild(buttons);

    // Backdrop click closes; clicks inside popover do not propagate.
    overlay.addEventListener('click', close);
    popover.addEventListener('click', (e) => e.stopPropagation());

    // Escape key closes.
    document.addEventListener('keydown', onKey);

    overlay.appendChild(popover);
    document.body.appendChild(overlay);
    inputs[fields[0].key].focus();
  }

  // ---------------------------------------------------------------------------
  // DOM
  // ---------------------------------------------------------------------------

  /**
   * Creates a custom tooltip wrapper span for a timeline date entry.
   * The visible text is set as a text node on the wrapper so it can be updated
   * in place by reassigning `wrapper.firstChild.textContent`.
   * The tooltip itself is a child `.pt-tip` span containing the absolute time
   * and an optional colored delta span. The native `title` attribute is NOT used
   * so that the tooltip can display colored text.
   * @param {string} text - Visible label text (e.g. "3 years ago").
   * @param {string} absTime - Absolute datetime string for the tooltip body.
   * @param {string|null} deltaText - Abbreviated delta string (e.g. "12y before Asset"), or null.
   * @param {'red'|'green'|null} color - Color class for the delta span, or null.
   * @return {HTMLSpanElement} The `.pt-tooltip` wrapper element.
   */
  function createTooltipSpan(text, absTime, deltaText, color) {
    const wrapper = document.createElement('span');
    wrapper.className = 'pt-tooltip';
    wrapper.style.cursor = CLOCK_CURSOR;
    // Make the tooltip reachable by keyboard (Tab) and tap (mobile). The
    // `:focus-within` CSS rule shows the tooltip on focus; tabindex=0 makes
    // the span focusable. aria-label exposes the absolute time to screen
    // readers since the visible text is only the relative form.
    wrapper.setAttribute('tabindex', '0');
    wrapper.setAttribute('role', 'button');
    wrapper.setAttribute('aria-label', absTime);

    // Visible text as a raw text node so callers can update it via firstChild.
    wrapper.appendChild(document.createTextNode(text));

    const tip = document.createElement('span');
    tip.className = 'pt-tip';
    tip.textContent = absTime;
    appendTooltipDelta(tip, deltaText, color);

    wrapper.appendChild(tip);
    return wrapper;
  }

  /**
   * Appends the abbreviated delta (e.g. "(12y before Asset)") to a `.pt-tip`
   * element. Does nothing when deltaText is empty.
   * @param {!Element} tip - The `.pt-tip` span.
   * @param {string|null} deltaText
   * @param {'red'|'green'|null} color
   */
  function appendTooltipDelta(tip, deltaText, color) {
    if (!deltaText) return;
    const deltaSpan = document.createElement('span');
    deltaSpan.className = 'pt-tip-delta' +
      (color === 'red' ? ' pt-tip-delta--red' :
       color === 'green' ? ' pt-tip-delta--green' : '');
    deltaSpan.textContent = `(${deltaText})`;
    tip.appendChild(deltaSpan);
  }

  /**
   * Computes the tooltip deltas and colors for the Source and Asset rows.
   * A delta needs both of its dates; colors need all three.
   * @param {?string} sourceDate
   * @param {?string} assetDate
   * @param {?string} postDate
   * @return {{source: {deltaText: ?string, color: ?string},
   *     asset: {deltaText: ?string, color: ?string}}}
   */
  function computeTooltipDeltas(sourceDate, assetDate, postDate) {
    const source = {deltaText: null, color: null};
    const asset = {deltaText: null, color: null};

    if (sourceDate && assetDate) {
      const srcToAssetMs =
        new Date(assetDate).getTime() - new Date(sourceDate).getTime();
      const srcDir = srcToAssetMs >= 0 ? 'before' : 'after';
      source.deltaText =
        `${formatDeltaAbbrev(sourceDate, assetDate)} ${srcDir} Asset`;
    }
    if (assetDate && postDate) {
      const assetToPostMs =
        new Date(postDate).getTime() - new Date(assetDate).getTime();
      const assetDir = assetToPostMs >= 0 ? 'before' : 'after';
      asset.deltaText =
        `${formatDeltaAbbrev(assetDate, postDate)} ${assetDir} Post`;
    }
    if (sourceDate && assetDate && postDate) {
      const colors = determineDeltaColors(sourceDate, assetDate, postDate);
      source.color = colors.sourceColor;
      asset.color = colors.assetColor;
    }
    return {source, asset};
  }

  /**
   * Finds the "Date:" list item in the Information section.
   * @return {HTMLLIElement|null}
   */
  function findDateRow() {
    const el = document.querySelector('#post-info-date');
    if (el) return el;

    for (const li of document.querySelectorAll('#post-information li')) {
      if (li.textContent.trim().startsWith('Date:')) return li;
    }
    return null;
  }

  /**
   * Creates the source platform row showing absolute relative time from now.
   * A custom tooltip shows the absolute datetime and an optional colored delta.
   * When dateString is null and loginOpts.loginRequired is true, renders a
   * "login required" status text and a "(log in)" link instead.
   * @param {string} label - Platform name (Pixiv, X, Bluesky, Fanbox, etc.).
   * @param {'loading'|null|string} dateString
   * @param {{deltaText: string|null, color: 'red'|'green'|null}} [tooltipOpts]
   * @param {{loginRequired: boolean, loginUrl: string}|null} [loginOpts]
   * @return {HTMLLIElement}
   */
  function createSourceRow(
      label, dateString,
      tooltipOpts = {deltaText: null, color: null},
      loginOpts = null) {
    const li = document.createElement('li');
    li.id = 'pt-source-row';

    if (dateString === 'loading') {
      li.textContent = `${label}: loading...`;
      return li;
    }

    li.textContent = `${label}: `;

    if (dateString === null) {
      if (loginOpts?.loginRequired) {
        const statusSpan = document.createElement('span');
        statusSpan.textContent = 'login required';
        statusSpan.style.opacity = '0.5';
        li.appendChild(statusSpan);

        if (loginOpts.loginUrl) {
          li.appendChild(document.createTextNode(' '));
          const loginLink = document.createElement('a');
          loginLink.textContent = '(log in)';
          loginLink.href = loginOpts.loginUrl;
          loginLink.target = '_blank';
          loginLink.rel = 'noopener noreferrer';
          li.appendChild(loginLink);
        }
      } else {
        const span = document.createElement('span');
        span.textContent = 'unavailable';
        span.style.opacity = '0.5';
        li.appendChild(span);
      }
      return li;
    }

    const wrapper = createTooltipSpan(
      formatRelativeTime(dateString),
      formatAbsoluteTime(dateString),
      tooltipOpts.deltaText,
      tooltipOpts.color
    );
    li.appendChild(wrapper);
    return li;
  }

  /**
   * Creates the Asset row showing absolute relative time from now.
   * A custom tooltip shows the absolute datetime and an optional colored delta.
   * @param {'loading'|null|string} assetDate
   * @param {{deltaText: string|null, color: 'red'|'green'|null}} [tooltipOpts]
   * @return {HTMLLIElement}
   */
  function createAssetRow(assetDate, tooltipOpts = {deltaText: null, color: null}) {
    const li = document.createElement('li');
    li.id = 'pt-asset-row';

    if (assetDate === 'loading') {
      li.textContent = 'Asset: loading...';
      return li;
    }

    li.textContent = 'Asset: ';

    if (assetDate === null) {
      const span = document.createElement('span');
      span.textContent = 'unavailable';
      span.style.opacity = '0.5';
      li.appendChild(span);
      return li;
    }

    const wrapper = createTooltipSpan(
      formatRelativeTime(assetDate),
      formatAbsoluteTime(assetDate),
      tooltipOpts.deltaText,
      tooltipOpts.color
    );
    li.appendChild(wrapper);
    return li;
  }

  /**
   * Annotates Danbooru's existing Date row: renames the label to "Post:" and
   * replaces Danbooru's relative time with our own formatRelativeTime for
   * consistency with the Source and Asset rows.
   * @param {HTMLLIElement} dateRow
   * @param {string} postDate - ISO 8601 post creation date.
   * @return {HTMLSpanElement|null} The tooltip wrapper, or null if annotation failed.
   */
  function annotateDateRow(dateRow, postDate) {
    const postTimeEl = dateRow.querySelector('time[datetime]');
    if (!postTimeEl) return null;

    // Rename Danbooru's "Date:" label to "Post:".
    for (const node of dateRow.childNodes) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent.includes('Date:')) {
        node.textContent = node.textContent.replace('Date:', 'Post:');
        break;
      }
    }

    // Hide Danbooru's <time> to prevent inconsistent relative time display.
    postTimeEl.style.display = 'none';
    postTimeEl.removeAttribute('title');

    // Insert our own tooltip span with consistent formatRelativeTime.
    const wrapper = createTooltipSpan(
      formatRelativeTime(postDate),
      formatAbsoluteTime(postDate),
      null,  // no delta (Post is the reference point)
      null
    );
    postTimeEl.after(wrapper);

    return wrapper;
  }

  // ---------------------------------------------------------------------------
  // Main
  // ---------------------------------------------------------------------------

  /** @type {number|null} */
  let refreshIntervalId = null;

  /** @type {number} Generation counter to discard stale async results. */
  let initGeneration = 0;

  /**
   * Clears the periodic refresh interval, cancels any in-flight requests
   * started by init(), and bumps the generation so late results of the
   * previous init() are discarded. Called on Turbo navigation
   * (turbo:before-visit) and at the start of each init() to ensure no stale
   * state carries over, even when that init() then exits early.
   */
  function cleanup() {
    initGeneration++;
    if (refreshIntervalId !== null) {
      clearInterval(refreshIntervalId);
      refreshIntervalId = null;
    }
    abortActiveRequests();
  }

  /**
   * Cancels in-flight requests when the page is unloaded. GM_xmlhttpRequest
   * runs in the extension, so without this its requests outlive the page.
   * A page entering the back/forward cache (`persisted`) keeps its requests
   * and refresh timer, so the timeline is complete when the user returns.
   * @param {!PageTransitionEvent} e
   */
  function onPageHide(e) {
    if (e.persisted) return;
    pageUnloading = true;
    abortActiveRequests();
  }

  /**
   * Runs an async lookup and turns a thrown error into `fallback`, so one
   * failing row cannot take the other row down with it.
   * @template T
   * @param {function(): !Promise<T>} lookup
   * @param {T} fallback
   * @param {string} what - Name used in the warning.
   * @return {!Promise<T>}
   */
  async function settleLookup(lookup, fallback, what) {
    try {
      return await lookup();
    } catch (e) {
      console.warn(`[PostTimeline] ${what} failed:`, e);
      return fallback;
    }
  }

  /**
   * Main orchestrator. Detects the source platform, annotates the Post row,
   * fetches the Asset and Source dates in parallel and renders each row as
   * soon as its own date arrives. Once both are in, adds the deltas to the
   * tooltips and starts the 60s refresh interval.
   * Uses a generation counter to discard stale results from Turbo navigation.
   */
  async function init() {
    /** @type {?HTMLElement} */
    let sourceLoadingRow = null;
    /** @type {?HTMLElement} */
    let assetLoadingRow = null;
    /** @type {string} */
    let sourceLabel = '';
    try {
      // Guard against duplicate execution on the same page (e.g. turbo:load
      // + direct call). Checked before cleanup() so a second call does not
      // cancel the first one's lookups and leave its rows at "loading...".
      if (document.querySelector('#pt-source-row')) return;

      cleanup();
      const gen = initGeneration;

      injectStyles();

      const source = detectSource();
      if (!source) return;

      const mediaAssetId = getMediaAssetId();

      const dateRow = findDateRow();
      if (!dateRow) {
        console.warn('[PostTimeline] Date row not found in Information section.');
        return;
      }

      // Insert loading placeholders BEFORE the Date row to establish chronological order:
      // Source (oldest) -> Asset -> Date (newest, Danbooru's own row)
      sourceLabel = source.label;
      sourceLoadingRow = createSourceRow(source.label, 'loading');
      assetLoadingRow = createAssetRow('loading');
      dateRow.before(sourceLoadingRow, assetLoadingRow);

      // The post date is already on the page, so the Post row (Danbooru's
      // Date row, renamed and given our relative time) needs no waiting.
      // Read the title before annotateDateRow removes it.
      const postTimeEl = dateRow.querySelector('time[datetime]');
      const postDate =
        parseDanbooruTimeTitle(postTimeEl?.getAttribute('title') ?? null);
      const postWrapper = postDate ? annotateDateRow(dateRow, postDate) : null;

      // Fetch both dates in parallel; each row renders as soon as its own
      // date arrives, without deltas (those need both dates).
      /** @type {?HTMLElement} */
      let assetRow = null;
      /** @type {?HTMLElement} */
      let sourceRow = null;
      const isCurrent = () => gen === initGeneration;

      const assetTask = settleLookup(
          async () => mediaAssetId ? fetchMediaAssetDate(mediaAssetId) : null,
          null, 'Asset lookup',
      ).then((date) => {
        if (isCurrent() && assetLoadingRow.isConnected) {
          assetRow = createAssetRow(date);
          assetLoadingRow.replaceWith(assetRow);
        }
        return date;
      });

      const sourceTask = settleLookup(
          () => resolveSourceDate(source, isCurrent), {date: null},
          'Source lookup',
      ).then((result) => {
        if (isCurrent() && sourceLoadingRow.isConnected) {
          const loginOpts = result.loginRequired ?
            {loginRequired: true, loginUrl: result.loginUrl} : null;
          sourceRow =
            createSourceRow(source.label, result.date, undefined, loginOpts);
          sourceLoadingRow.replaceWith(sourceRow);
        }
        return result;
      });

      const [assetDate, sourceResult] =
        await Promise.all([assetTask, sourceTask]);
      const sourceDate = sourceResult.date;

      // Discard results if a newer init() has started (Turbo navigation during fetch).
      if (!isCurrent()) return;

      // Both dates are in: add deltas and colors to the existing tooltips.
      const deltas = computeTooltipDeltas(sourceDate, assetDate, postDate);
      const sourceTip = sourceRow?.querySelector('.pt-tip');
      const assetTip = assetRow?.querySelector('.pt-tip');
      if (sourceTip) {
        appendTooltipDelta(
            sourceTip, deltas.source.deltaText, deltas.source.color);
      }
      if (assetTip) {
        appendTooltipDelta(
            assetTip, deltas.asset.deltaText, deltas.asset.color);
      }

      // Keep all three rows' relative times in sync (all display "ago").
      const sourceTooltipEl = sourceRow?.querySelector('.pt-tooltip');
      const assetTooltipEl = assetRow?.querySelector('.pt-tooltip');

      if ((sourceTooltipEl && sourceDate) || (assetTooltipEl && assetDate) ||
          (postWrapper && postDate)) {
        refreshIntervalId = setInterval(() => {
          if (sourceTooltipEl && sourceDate) {
            sourceTooltipEl.firstChild.textContent = formatRelativeTime(sourceDate);
          }
          if (assetTooltipEl && assetDate) {
            assetTooltipEl.firstChild.textContent = formatRelativeTime(assetDate);
          }
          if (postWrapper && postDate) {
            postWrapper.firstChild.textContent = formatRelativeTime(postDate);
          }
        }, 60_000);
      }
    } catch (e) {
      console.warn('[PostTimeline] init failed:', e);
      if (sourceLoadingRow?.isConnected) {
        sourceLoadingRow.replaceWith(createSourceRow(sourceLabel, null));
      }
      if (assetLoadingRow?.isConnected) {
        assetLoadingRow.replaceWith(createAssetRow(null));
      }
    }
  }

  // Turbo lifecycle: clean up interval on navigation, re-init on load.
  // Danbooru does not use Turbo today (every post is a full page load), so
  // these never fire; they are kept because they are harmless.
  document.addEventListener('turbo:before-visit', cleanup);
  document.addEventListener('turbo:load', init);
  window.addEventListener('pagehide', onPageHide);

  // Register a Tampermonkey menu entry for editing color thresholds.
  // Guarded because GM_registerMenuCommand is not part of @grant none scripts
  // and may be undefined in alternative userscript managers.
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Edit color thresholds…', openThresholdPopover);
  }

  // Initial execution (direct page load without Turbo).
  init();
})();
