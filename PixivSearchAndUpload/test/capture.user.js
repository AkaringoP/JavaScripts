// ==UserScript==
// @name         PixivSearchAndUpload DOM capture
// @namespace    https://github.com/AkaringoP
// @description  Development aid for PixivSearchAndUpload. Saves an anonymized outline of the pixiv page you are on (elements, attributes and layout; no text, IDs replaced) and records how the page changes.
// @author       AkaringoP
// @license      MIT
// @match        *://www.pixiv.net/*
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_download
// @noframes
// @version      0.1.0
// ==/UserScript==

/*
 * Usage, from the userscript manager's menu on www.pixiv.net:
 *
 *   "Snapshot this page"    stores an outline of the page as it is now.
 *   "Record changes"        starts a recording: scroll or navigate, then tap
 *                           Stop at the top (it stops by itself after 90 s).
 *                           A full page load in between is followed.
 *   "Saved captures"        lists what is stored and saves it as one file.
 *
 * Kept: element names and attributes, computed display, position and
 * overflow, box positions and sizes, the viewport, the user agent and media
 * features, and pixiv's own interface words and badges (a fixed list, and
 * texts made of digits only).
 *
 * Replaced by stand-ins (the same value gets the same stand-in within one
 * capture): artwork and user IDs and every other number of four or more
 * digits, the dates and hashes in image URLs, tag and search words, and the
 * host and path names of other sites.
 *
 * Left out: all other text (only its length, its script and a hash salted
 * per capture are kept, so equal texts can be told apart from different
 * ones), input values, script contents, cookies and storage.
 */

(function() {
  'use strict';

  const VERSION = '0.1.0';
  const FORMAT = 'pdsu-capture/1';

  // Elements written per snapshot, and in all the "add" events of one
  // recording together. What is past them is left out and marked.
  const MAX_SNAPSHOT_ELEMENTS = 40000;
  const MAX_EVENT_ELEMENTS = 20000;
  const MAX_EVENTS = 20000;
  // A recording stops by itself after this long.
  const REC_MAX_MS = 90 * 1000;
  // How often a recording reads the URL and the scroll position, and how
  // often it stores what it has so far, so that a page load does not lose it.
  const REC_SAMPLE_MS = 250;
  const REC_SAVE_MS = 3000;
  // After a full page load, a recording of the same tab carries on if it was
  // stored at most this long ago.
  const REC_RESUME_MS = 30 * 1000;
  const TOAST_MS = 4000;
  // Marks the tool's own elements, which are never captured.
  const OWN = 'data-pdsu-capture';
  // sessionStorage key: the recording that belongs to this tab.
  const TAB_KEY = 'pdsu-capture-recording';

  // Texts kept as they are: pixiv's interface words in Japanese, English,
  // Korean and Chinese, and badges. Compared after normalize().
  const UI_WORDS = [
    'いいね！', 'いいね', 'ブックマーク', 'ブックマーク解除', 'フォロー',
    'フォローする', 'フォロー中', 'すべて見る', 'すべて表示', '続きを見る',
    '続きを読む', 'もっと見る', '閉じる', '共有', 'シェア', 'コメント',
    'うごイラ', 'マンガ', '漫画', 'イラスト', '小説', 'ランキング', 'ホーム',
    '新着', '人気', 'おすすめ', '作品', '投稿', '検索', '通知', 'メニュー',
    'ログイン', 'AI生成', '前へ', '次へ', '全年齢', '広告', 'プレミアム',
    'Like!', 'Like', 'Liked', 'Bookmark', 'Bookmarked', 'Follow',
    'Following', 'See all', 'Show all', 'Read more', 'Show more', 'More',
    'Close', 'Share', 'Comment', 'Comments', 'Ugoira', 'Manga',
    'Illustration', 'Illustrations', 'Novel', 'Novels', 'Ranking',
    'Rankings', 'Home', 'Latest', 'Popular', 'Recommended', 'Works',
    'Search', 'Notifications', 'Menu', 'Log in', 'Sign up', 'AI-generated',
    'Previous', 'Next', 'All ages', 'Original', 'Premium', 'Ad', 'PR', 'NEW',
    'GIF', 'AI', 'R-18', 'R-18G',
    '좋아요!', '좋아요', '북마크', '북마크 해제', '팔로우', '팔로우 중',
    '팔로잉', '모두 보기', '전체 보기', '더 보기', '계속 읽기', '닫기', '공유',
    '댓글', '우고이라', '만화', '일러스트', '소설', '랭킹', '홈', '최신',
    '인기', '추천', '작품', '검색', '알림', '메뉴', '로그인', 'AI 생성', '이전',
    '다음', '전체 연령', '광고', '프리미엄',
    '赞!', '赞', '收藏', '关注', '已关注', '查看全部', '显示全部', '阅读更多',
    '更多', '关闭', '分享', '评论', '动图', '插画', '排行榜', '首页', '最新',
    '热门', '推荐', '搜索', '菜单', '登录', '上一个', '下一个',
  ];
  const UI_TEXT = new Set(UI_WORDS.map(normalize));

  const URL_ATTRS = new Set([
    'href', 'src', 'poster', 'action', 'formaction', 'xlink:href', 'cite',
    'background', 'manifest', 'data-src', 'data-original', 'data-href',
  ]);
  const SRCSET_ATTRS = new Set(['srcset', 'data-srcset', 'imagesrcset']);
  const TEXT_ATTRS = new Set([
    'alt', 'title', 'aria-label', 'aria-description', 'aria-roledescription',
    'aria-valuetext', 'aria-placeholder', 'placeholder', 'label', 'summary',
    'download', 'datetime',
  ]);
  const DROP_ATTRS = new Set(['nonce', 'integrity']);
  const GEOMETRY_ATTRS = new Set(['d', 'points', 'path', 'transform']);
  const NUMBER_ATTRS = new Set([
    'width', 'height', 'tabindex', 'colspan', 'rowspan', 'rows', 'cols',
    'size', 'maxlength', 'minlength', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry',
    'x1', 'x2', 'y1', 'y2', 'stroke-width', 'opacity', 'aria-level',
    'aria-posinset', 'aria-setsize', 'aria-valuenow', 'aria-valuemin',
    'aria-valuemax', 'start', 'step', 'min', 'max',
  ]);
  // <meta> names and properties whose content is kept as it is.
  const META_KEEP = new Set([
    'viewport', 'theme-color', 'color-scheme', 'format-detection', 'robots',
    'referrer', 'twitter:card', 'og:type', 'og:site_name',
    'apple-mobile-web-app-capable', 'mobile-web-app-capable',
    'apple-mobile-web-app-status-bar-style', 'application-name',
    'content-type', 'x-ua-compatible',
  ]);
  // Query keys whose values are free text (search words, names, URLs).
  const FREE_TEXT_KEYS = new Set([
    'word', 'q', 'query', 'tag', 'tags', 'keyword', 'keywords', 'search',
    'name', 'nick', 'title', 'text', 'comment', 'return_to', 'url', 'ref',
    'redirect', 'next', 'email', 'user', 'account',
  ]);
  // data-* attributes whose short token values are kept even when the value
  // is rare in the page. Other rare tokens could be names and are hashed.
  const DATA_NAME_KEEP = new RegExp(
      '^data-(?:ga4-label|testid|test-id|state|type|theme|mode|variant|' +
      'size|status|side|align|orientation|placement|active|selected|open|' +
      'disabled|index)$|-(?:label|type|kind|category|action)$');
  // A data-* token value used at least this often in the page is a label of
  // the page's structure, not something about a person.
  const DATA_TOKEN_MIN_USES = 3;
  const SKIP_CONTENT = new Set(['script', 'style', 'noscript', 'template']);
  const HEX32 = /[0-9a-f]{32}/gi;
  const PIXIV_HOST = /(?:^|\.)pixiv\.net$/;
  const PXIMG_HOST = /(?:^|\.)pximg\.net$/;
  const DATE_SEG_LENGTHS = [4, 2, 2, 2, 2, 2];

  // -------------- helpers --------------

  /**
   * Lower case, full-width "！" as "!", runs of white space as one space.
   * @param {string} s
   * @return {string}
   */
  function normalize(s) {
    return s.toLowerCase().replace(/！/g, '!').replace(/\s+/g, ' ').trim();
  }

  /**
   * Shortens a long string and notes its full length.
   * @param {string} s
   * @param {number} max
   * @return {string}
   */
  function clip(s, max) {
    return s.length > max ? s.slice(0, max) + '…(' + s.length + ')' : s;
  }

  /**
   * Names the scripts a text is written in, e.g. "han+kana" or "lat".
   * @param {string} s
   * @return {string}
   */
  function scriptOf(s) {
    const kinds = new Set();
    for (const ch of s) {
      if (/[a-z]/i.test(ch)) {
        kinds.add('lat');
      } else if (/[぀-ヿㇰ-ㇿｦ-ﾟ]/.test(ch)) {
        kinds.add('kana');
      } else if (/[㐀-鿿豈-﫿]/.test(ch)) {
        kinds.add('han');
      } else if (/[가-힯ᄀ-ᇿ㄰-㆏]/.test(ch)) {
        kinds.add('hang');
      } else if (/\d/.test(ch)) {
        kinds.add('num');
      } else if (/\p{L}/u.test(ch)) {
        kinds.add('other');
      }
    }
    return [...kinds].sort().join('+') || 'sym';
  }

  /**
   * @param {number} chars
   * @return {string} Kilobytes, rounded.
   */
  function kb(chars) {
    return (chars / 1024).toFixed(chars < 10240 ? 1 : 0);
  }

  /**
   * @param {!Node} node
   * @return {boolean} Whether the node is, or is inside, the tool's own UI.
   */
  function isOwn(node) {
    const el = node.nodeType === 1 ? node : node.parentElement;
    return !!(el && el.closest('[' + OWN + ']'));
  }

  /**
   * Counts the values of data-* attributes in the page.
   * @return {!Map<string, number>}
   */
  function dataFreq() {
    const freq = new Map();
    for (const el of document.querySelectorAll('*')) {
      for (const a of el.attributes) {
        if (a.name.startsWith('data-')) {
          freq.set(a.value, (freq.get(a.value) || 0) + 1);
        }
      }
    }
    return freq;
  }

  // -------------- anonymizer --------------

  /**
   * Replaces identifying values with stand-ins. The same value always gets
   * the same stand-in, so links and images of one artwork still match.
   */
  class Anonymizer {
    /**
     * @param {?Object} saved The value of toJSON() of an earlier instance,
     *     to carry on its stand-ins, or null.
     */
    constructor(saved) {
      /** @private @const {string} Never written to a capture. */
      this.salt_ = saved ? saved.salt : Anonymizer.newSalt_();
      /** @private @const {!Object<string, !Map<string, string>>} */
      this.maps_ = {};
      for (const kind of ['id', 'date', 'hex', 'seg', 'host']) {
        this.maps_[kind] = new Map(saved ? saved[kind] : []);
      }
    }

    /**
     * @return {string} 16 random base-36 characters.
     * @private
     */
    static newSalt_() {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      return Array.from(bytes, (b) => (b % 36).toString(36)).join('');
    }

    /** @return {!Object} The state, to be passed to the constructor. */
    toJSON() {
      const out = {salt: this.salt_};
      for (const [kind, map] of Object.entries(this.maps_)) {
        out[kind] = [...map];
      }
      return out;
    }

    /**
     * @param {string} kind
     * @param {string} real
     * @param {function(number): string} make Builds the n-th stand-in.
     * @return {string}
     * @private
     */
    standIn_(kind, real, make) {
      const map = this.maps_[kind];
      if (!map.has(real)) {
        map.set(real, make(map.size + 1));
      }
      return map.get(real);
    }

    /**
     * @param {string} real A number of any length.
     * @return {string} A nine-digit stand-in.
     */
    id(real) {
      return this.standIn_('id', real, (n) => String(100000000 + n));
    }

    /**
     * @param {string} real "YYYY/MM/DD/hh/mm/ss" from an image URL.
     * @return {string} A stand-in of the same form on 2000-01-01.
     */
    date(real) {
      return this.standIn_('date', real, (n) => {
        const pad = (v) => String(v).padStart(2, '0');
        const hh = pad(Math.floor(n / 3600) % 24);
        const mm = pad(Math.floor(n / 60) % 60);
        return `2000/01/01/${hh}/${mm}/${pad(n % 60)}`;
      });
    }

    /**
     * @param {string} real 32 hex digits.
     * @return {string} A stand-in of 32 hex digits.
     */
    hex(real) {
      return this.standIn_(
          'hex', real.toLowerCase(), (n) => n.toString(16).padStart(32, '0'));
    }

    /**
     * @param {string} real A word, tag, name or path.
     * @return {string} "s" and a number.
     */
    seg(real) {
      return this.standIn_('seg', real, (n) => 's' + n);
    }

    /**
     * @param {string} real Host labels in front of a site's own domain.
     * @return {string} "h" and a number.
     */
    host(real) {
      return this.standIn_('host', real, (n) => 'h' + n);
    }

    /**
     * @param {string} s
     * @return {string} A hash of s, salted per capture.
     * @private
     */
    hash_(s) {
      const str = this.salt_ + s;
      let h = 0x811c9dc5;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return h.toString(36);
    }

    /**
     * Text: kept when it is an interface word, a badge, or digits only
     * (counts, "1/3") but not a date; otherwise described by length, script
     * and hash.
     * @param {string} raw
     * @return {string|!Object}
     */
    text(raw) {
      const s = String(raw).replace(/\s+/g, ' ').trim();
      if (!s) {
        return '';
      }
      const count = /^(?=.*\d)[\d\s.,:/+%#×-]{1,12}$/.test(s) &&
          !/\d{4}\s*[/.-]\s*\d{1,2}|\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{2,4}/
              .test(s);
      if (UI_TEXT.has(normalize(s)) || count ||
          /^[\p{P}\p{S}\s]{1,6}$/u.test(s)) {
        return s;
      }
      return {n: s.length, k: scriptOf(s), h: this.hash_(s)};
    }

    /**
     * Rewrites a URL, keeping its shape: scheme and host of pixiv's own
     * sites, route words, image file name patterns and short query tokens.
     * @param {string} raw
     * @return {string|!Object}
     */
    url(raw) {
      const s = String(raw).trim();
      if (!s) {
        return s;
      }
      if (s[0] === '#') {
        return clip(s, 80);
      }
      const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s);
      if (scheme && !/^https?$/i.test(scheme[1])) {
        if (/^data$/i.test(scheme[1])) {
          return clip(s.slice(0, s.indexOf(',') + 1) || s, 40) +
              '…(' + s.length + ')';
        }
        return scheme[1].toLowerCase() + ':…';
      }
      let u;
      try {
        u = new URL(s, location.href);
      } catch {
        return this.text(s);
      }
      const name = u.hostname;
      const ownSite = PIXIV_HOST.test(name) || PXIMG_HOST.test(name);
      let path;
      if (PXIMG_HOST.test(name)) {
        path = /^s\./.test(name) ? u.pathname : this.pximgPath_(u.pathname);
      } else if (PIXIV_HOST.test(name)) {
        path = this.pixivPath_(u.pathname);
      } else {
        path = u.pathname === '/' ? '/' : '/' + this.seg(u.pathname);
      }
      const query = this.query_(u, s, ownSite);
      if (s[0] === '/' && s[1] !== '/') {
        return path + query;
      }
      const port = u.port ? ':' + u.port : '';
      return u.protocol + '//' + this.hostName_(name) + port + path + query;
    }

    /**
     * @param {string} name A host name.
     * @return {string} The name with its labels in front of the site's own
     *     domain replaced, except on pixiv's sites.
     * @private
     */
    hostName_(name) {
      if (PIXIV_HOST.test(name) || PXIMG_HOST.test(name)) {
        return name;
      }
      const labels = name.split('.');
      if (/^\d+(?:\.\d+){3}$/.test(name)) {
        return this.host(name);
      }
      const n = labels.length;
      const keep =
          n >= 3 && labels[n - 2].length <= 3 && labels[n - 1].length === 2 ?
          3 : 2;
      if (n <= keep || (n === keep + 1 && labels[0] === 'www')) {
        return name;
      }
      return this.host(labels.slice(0, n - keep).join('.')) + '.' +
          labels.slice(n - keep).join('.');
    }

    /**
     * @param {string} path Path of an i.pximg.net URL.
     * @return {string}
     * @private
     */
    pximgPath_(path) {
      const segs = path.split('/');
      for (let i = 1; i + 6 < segs.length; i++) {
        const date = segs.slice(i + 1, i + 7);
        if (segs[i] === 'img' && date.every(
            (d, j) => d.length === DATE_SEG_LENGTHS[j] && /^\d+$/.test(d))) {
          segs.splice(i + 1, 6, ...this.date(date.join('/')).split('/'));
          break;
        }
      }
      const last = segs.length - 1;
      for (let i = 1; i < last; i++) {
        if (/^\d{5,}$/.test(segs[i])) {
          segs[i] = this.id(segs[i]);
        }
      }
      segs[last] = this.fileName_(segs[last]);
      return segs.join('/');
    }

    /**
     * Image file names: the leading number (artwork, user or novel ID, after
     * an optional "ci", "sci" or "tei"), and 32-digit hashes.
     * @param {string} f
     * @return {string}
     * @private
     */
    fileName_(f) {
      const hex = (s) => s.replace(HEX32, (h) => this.hex(h));
      const m = /^([a-z]*)(\d{3,})(-[0-9a-f]{32})?(.*)$/i.exec(f);
      if (!m) {
        return hex(f);
      }
      const hash = m[3] ? '-' + this.hex(m[3].slice(1)) : '';
      return m[1] + this.id(m[2]) + hash + hex(m[4]);
    }

    /**
     * @param {string} path Path of a pixiv.net URL.
     * @return {string}
     * @private
     */
    pixivPath_(path) {
      const segs = path.split('/');
      return segs.map((seg, i) => {
        if (!seg) {
          return seg;
        }
        let dec = seg;
        try {
          dec = decodeURIComponent(seg);
        } catch {
          // Keep it encoded.
        }
        const prev = segs[i - 1];
        if (prev === 'tags' || prev === 'stacc' || prev === 'member') {
          return this.seg(dec);
        }
        if (/^\d{3,}$/.test(seg)) {
          return this.id(seg);
        }
        if (/[^\x21-\x7e]/.test(dec) || /[%@]/.test(seg)) {
          return this.seg(dec);
        }
        return seg.replace(/\d{5,}/g, (d) => this.id(d));
      }).join('/');
    }

    /**
     * @param {!URL} u
     * @param {string} raw The URL as written.
     * @param {boolean} ownSite Whether the URL is on one of pixiv's sites.
     * @return {string} "", "?…" for another site, or the rewritten query.
     * @private
     */
    query_(u, raw, ownSite) {
      if (!u.search) {
        return '';
      }
      if (!ownSite) {
        return '?…';
      }
      const parts = [];
      for (const [k, v] of u.searchParams) {
        const key = /^[\w.[\]-]{1,32}$/.test(k) ? k : this.seg(k);
        let val;
        if (!v) {
          val = '';
        } else if (FREE_TEXT_KEYS.has(k.toLowerCase())) {
          val = this.seg(v);
        } else if (/^\d+$/.test(v)) {
          val = v.length >= 3 ? this.id(v) : v;
        } else if (/^[\w.-]{1,24}$/.test(v)) {
          val = v.replace(/\d{5,}/g, (d) => this.id(d));
        } else {
          val = this.seg(v);
        }
        const bare = !v && !raw.includes(k + '=');
        parts.push(encodeURIComponent(key) +
            (bare ? '' : '=' + encodeURIComponent(val)));
      }
      return '?' + parts.join('&');
    }

    /**
     * @param {string} value A srcset list.
     * @return {string}
     */
    srcset(value) {
      return value.split(/,\s+/).map((part) => {
        const [u, ...descriptor] = part.trim().split(/\s+/);
        return [this.url(u), ...descriptor].join(' ');
      }).join(', ');
    }

    /**
     * @param {string} css A style attribute or computed value.
     * @return {string} The same with every url(...) rewritten.
     */
    cssUrls(css) {
      return css.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g,
          (m, q, u) => 'url(' + q + this.url(u) + q + ')');
    }

    /**
     * JSON in an attribute: structure and keys kept, numbers of four or more
     * digits replaced, strings treated as URLs or text.
     * @param {string} raw
     * @return {string|!Object}
     * @private
     */
    json_(raw) {
      if (raw.length > 50000) {
        return {n: raw.length, k: 'json'};
      }
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        return this.text(raw);
      }
      return JSON.stringify(this.jsonValue_(data, 0));
    }

    /**
     * @param {*} x
     * @param {number} depth
     * @return {*}
     * @private
     */
    jsonValue_(x, depth) {
      if (depth > 8) {
        return '…';
      }
      if (Array.isArray(x)) {
        const out = x.slice(0, 50).map((v) => this.jsonValue_(v, depth + 1));
        if (x.length > 50) {
          out.push('…(' + x.length + ')');
        }
        return out;
      }
      if (x && typeof x === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(x).slice(0, 100)) {
          let key = k;
          if (/^\d+$/.test(k)) {
            key = k.length >= 4 ? this.id(k) : k;
          } else if (!/^[\w$.-]{1,40}$/.test(k) || /\d{4,}/.test(k)) {
            key = this.seg(k);
          }
          out[key] = this.jsonValue_(v, depth + 1);
        }
        return out;
      }
      if (typeof x === 'number') {
        return Number.isInteger(x) && Math.abs(x) >= 1000 ?
            Number(this.id(String(x))) : x;
      }
      if (typeof x === 'string') {
        return this.value_(x, false);
      }
      return x;
    }

    /**
     * An attribute value of no known kind.
     * @param {string} v
     * @param {boolean} keepTokens Whether a short token (a word with "_",
     *     "-", ".", ":" or "/") is kept rather than hashed.
     * @return {string|!Object}
     * @private
     */
    value_(v, keepTokens) {
      if (v === '') {
        return '';
      }
      if (/^\d+$/.test(v)) {
        return v.length >= 4 ? this.id(v) : v;
      }
      if (/^-?\d*\.?\d+(?:e-?\d+)?$/.test(v)) {
        return v;
      }
      if (/^(?:https?:)?\/\//i.test(v) || /^\/\S*$/.test(v)) {
        return this.url(v);
      }
      if (/^[[{]/.test(v)) {
        return this.json_(v);
      }
      if (keepTokens && /^[\w.:/#-]{1,48}$/.test(v)) {
        return v.replace(/\d{5,}/g, (d) => this.id(d));
      }
      return this.text(v);
    }

    /**
     * @param {!Element} el
     * @param {string} name
     * @param {string} value
     * @param {?Map<string, number>} freq Uses of each data-* value in the
     *     page.
     * @return {*} The value to write, or undefined to leave it out.
     */
    attr(el, name, value, freq) {
      if (name === OWN || DROP_ATTRS.has(name)) {
        return undefined;
      }
      if (name === 'value') {
        return {n: value.length};
      }
      if (URL_ATTRS.has(name)) {
        return this.url(value);
      }
      if (SRCSET_ATTRS.has(name)) {
        return this.srcset(value);
      }
      if (name === 'style') {
        return clip(this.cssUrls(value), 400);
      }
      if (name === 'class') {
        return clip(value, 400);
      }
      if (TEXT_ATTRS.has(name)) {
        return this.text(value);
      }
      if (GEOMETRY_ATTRS.has(name)) {
        return clip(value, 40);
      }
      if (NUMBER_ATTRS.has(name)) {
        return clip(value, 40);
      }
      if (name === 'content' && el.localName === 'meta') {
        const key = (el.getAttribute('name') || el.getAttribute('property') ||
            el.getAttribute('http-equiv') || '').toLowerCase();
        return META_KEEP.has(key) ? value : this.value_(value, false);
      }
      if (name.startsWith('data-')) {
        const common = !!freq && (freq.get(value) || 0) >= DATA_TOKEN_MIN_USES;
        return this.value_(value, common || DATA_NAME_KEEP.test(name));
      }
      return this.value_(value, true);
    }

    /**
     * @param {!Element} el
     * @param {?Map<string, number>} freq
     * @return {?Object} The element's attributes as written, or null.
     */
    attrs(el, freq) {
      let out = null;
      for (const {name, value} of el.attributes) {
        const v = this.attr(el, name, value, freq);
        if (v !== undefined) {
          out = out || {};
          out[name] = v;
        }
      }
      return out;
    }
  }

  // -------------- outline --------------

  /**
   * @typedef {{
   *   anon: !Anonymizer,
   *   freq: ?Map<string, number>,
   *   layout: boolean,
   *   count: number,
   *   max: number,
   *   truncated: boolean,
   *   refFor: function(!Element): (number|string),
   * }} Walk
   * The settings and counters of one walk over the DOM. refFor names the
   * element just counted.
   */

  /**
   * Computed styles that matter for placing things, where not the default.
   * @param {!Element} el
   * @param {number} depth Depth below <html>.
   * @param {!Anonymizer} anon
   * @return {!Object}
   */
  function styleOf(el, depth, anon) {
    const cs = getComputedStyle(el);
    const s = {d: cs.display};
    if (cs.position !== 'static') {
      s.p = cs.position;
      if (cs.zIndex !== 'auto') {
        s.z = cs.zIndex;
      }
    }
    const ov = cs.overflowX === cs.overflowY ? cs.overflowX :
        cs.overflowX + ' ' + cs.overflowY;
    if (ov !== 'visible') {
      s.o = ov;
    }
    if (cs.visibility !== 'visible') {
      s.v = cs.visibility;
    }
    if (cs.opacity !== '1') {
      s.op = cs.opacity;
    }
    if (cs.pointerEvents === 'none') {
      s.pe = 'none';
    }
    if (cs.backgroundImage && cs.backgroundImage !== 'none') {
      s.bi = clip(anon.cssUrls(cs.backgroundImage), 200);
    }
    if (depth <= 4 || s.p === 'fixed' || s.p === 'sticky') {
      const bg = cs.backgroundColor;
      if (bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
        s.bg = bg;
      }
      if (depth <= 2) {
        s.fg = cs.color;
      }
    }
    if (el.localName === 'img' && cs.objectFit !== 'fill') {
      s.of = cs.objectFit;
    }
    return s;
  }

  /**
   * @param {!Element} el
   * @return {?Array<number>} [x, y, width, height] in page coordinates,
   *     or null for an element without a box.
   */
  function rectOf(el) {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) {
      return null;
    }
    return [
      Math.round(r.left + scrollX), Math.round(r.top + scrollY),
      Math.round(r.width), Math.round(r.height),
    ];
  }

  /**
   * Writes an element and what is under it.
   * @param {!Element} el
   * @param {!Walk} w
   * @param {number} depth Depth below <html>.
   * @return {?Object} null for the tool's own elements and past the limit.
   */
  function serialize(el, w, depth) {
    if (el.hasAttribute(OWN)) {
      return null;
    }
    if (w.count >= w.max) {
      w.truncated = true;
      return null;
    }
    w.count++;
    const tag = el.localName;
    const node = {t: tag, i: w.refFor(el)};
    const attrs = w.anon.attrs(el, w.freq);
    if (attrs) {
      node.a = attrs;
    }
    if (w.layout) {
      node.s = styleOf(el, depth, w.anon);
      const r = rectOf(el);
      if (r) {
        node.r = r;
      }
      if (/auto|scroll/.test(node.s.o || '') &&
          el.scrollHeight > el.clientHeight + 4) {
        node.sc = [Math.round(el.scrollTop), el.scrollHeight, el.clientHeight];
      }
    }
    if (tag === 'img') {
      node.im = {w: el.naturalWidth, h: el.naturalHeight, ok: el.complete};
      if (el.currentSrc && el.currentSrc !== el.src) {
        node.im.cs = w.anon.url(el.currentSrc);
      }
    }
    if (SKIP_CONTENT.has(tag)) {
      node.len = (tag === 'template' ? el.innerHTML : el.textContent).length;
      return node;
    }
    if (tag === 'iframe') {
      return node;
    }
    const kids = [];
    const roots = el.shadowRoot ? [el.shadowRoot, el] : [el];
    for (const root of roots) {
      for (let ch = root.firstChild; ch; ch = ch.nextSibling) {
        if (ch.nodeType === Node.ELEMENT_NODE) {
          const n = serialize(ch, w, depth + 1);
          if (n) {
            kids.push(n);
          }
        } else if (ch.nodeType === Node.TEXT_NODE) {
          const v = w.anon.text(ch.data);
          if (v !== '') {
            kids.push({'#': v});
          }
        }
      }
      if (root !== el) {
        kids.push({'#shadow-end': true});
      }
    }
    if (kids.length) {
      node.c = kids;
    }
    return node;
  }

  /**
   * @return {!Object} The safe-area insets, as computed CSS lengths.
   */
  function safeArea() {
    const probe = document.createElement('div');
    probe.setAttribute(OWN, '');
    probe.style.cssText = 'position:fixed;visibility:hidden;padding:' +
        'env(safe-area-inset-top) env(safe-area-inset-right) ' +
        'env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.documentElement.appendChild(probe);
    const cs = getComputedStyle(probe);
    const out = {
      top: cs.paddingTop, right: cs.paddingRight,
      bottom: cs.paddingBottom, left: cs.paddingLeft,
    };
    probe.remove();
    return out;
  }

  /**
   * @param {!Anonymizer} anon
   * @return {!Object} What the browser reports about itself and the page.
   */
  function environment(anon) {
    const mq = (q) => matchMedia(q).matches;
    const vv = window.visualViewport;
    const de = document.documentElement;
    return {
      ua: navigator.userAgent,
      uaMobile: navigator.userAgentData ? navigator.userAgentData.mobile : null,
      touchPoints: navigator.maxTouchPoints,
      dpr: devicePixelRatio,
      screen: [screen.width, screen.height],
      inner: [innerWidth, innerHeight],
      client: [de.clientWidth, de.clientHeight],
      visual: vv ?
          [Math.round(vv.width), Math.round(vv.height), vv.scale,
            Math.round(vv.offsetTop)] : null,
      orientation: screen.orientation ? screen.orientation.type : null,
      media: {
        pointerCoarse: mq('(pointer: coarse)'),
        pointerFine: mq('(pointer: fine)'),
        anyPointerFine: mq('(any-pointer: fine)'),
        hover: mq('(hover: hover)'),
        anyHover: mq('(any-hover: hover)'),
        dark: mq('(prefers-color-scheme: dark)'),
        reducedMotion: mq('(prefers-reduced-motion: reduce)'),
      },
      safeArea: safeArea(),
      lang: navigator.language,
      scroll: [Math.round(scrollX), Math.round(scrollY)],
      docSize: [de.scrollWidth, de.scrollHeight],
      title: anon.text(document.title),
      visibility: document.visibilityState,
      manager: typeof GM_info === 'undefined' ? null :
          {name: GM_info.scriptHandler, version: GM_info.version},
    };
  }

  /**
   * An outline of the whole page.
   * @param {!Anonymizer} anon
   * @param {!Map<string, number>} freq From dataFreq().
   * @param {?WeakMap<!Element, string>} refs When given, each element is
   *     recorded in it as prefix + its index.
   * @param {string} prefix
   * @return {!Object}
   */
  function snapshotDocument(anon, freq, refs, prefix) {
    const t0 = performance.now();
    const w = {
      anon, freq, layout: true, count: 0, max: MAX_SNAPSHOT_ELEMENTS,
      truncated: false, refFor: null,
    };
    w.refFor = (el) => {
      if (refs) {
        refs.set(el, prefix + w.count);
      }
      return w.count;
    };
    const tree = serialize(document.documentElement, w, 0);
    return {
      kind: 'snapshot',
      v: VERSION,
      at: new Date().toISOString(),
      page: anon.url(location.href),
      env: environment(anon),
      stats: {
        elements: w.count,
        ms: Math.round(performance.now() - t0),
        truncated: w.truncated,
      },
      tree,
    };
  }

  // -------------- storage --------------

  /** @return {number} The next capture number. */
  function nextId() {
    const n = GM_getValue('seq', 0) + 1;
    GM_setValue('seq', n);
    return n;
  }

  /**
   * @param {number} id
   * @param {string} json The capture.
   * @param {!Object} info What the list shows about it.
   */
  function saveCapture(id, json, info) {
    GM_setValue('cap:' + id, json);
    GM_setValue('capi:' + id, Object.assign({id, size: json.length}, info));
  }

  /** @return {!Array<!Object>} The stored captures' info, oldest first. */
  function listCaptures() {
    return GM_listValues()
        .filter((k) => k.startsWith('capi:'))
        .map((k) => GM_getValue(k, null))
        .filter(Boolean)
        .sort((a, b) => a.id - b.id);
  }

  /** @param {number} id */
  function deleteCapture(id) {
    for (const prefix of ['cap:', 'capi:', 'note:']) {
      GM_deleteValue(prefix + id);
    }
  }

  /**
   * @param {!Array<number>} ids
   * @return {string} One JSON document holding the given captures.
   */
  function buildExport(ids) {
    const head = {
      format: FORMAT,
      tool: VERSION,
      exportedAt: new Date().toISOString(),
      anonymized: true,
      count: ids.length,
    };
    const items = ids.map((id) => '{"id":' + id +
        ',"note":' + JSON.stringify(GM_getValue('note:' + id, '')) +
        ',"data":' + GM_getValue('cap:' + id, 'null') + '}');
    return JSON.stringify(head).slice(0, -1) +
        ',"captures":[' + items.join(',') + ']}';
  }

  // -------------- snapshot --------------

  /** Menu command: stores an outline of the page. */
  function takeSnapshot() {
    const anon = new Anonymizer(null);
    const snap = snapshotDocument(anon, dataFreq(), null, '');
    const json = JSON.stringify(snap);
    const id = nextId();
    saveCapture(id, json, {
      kind: 'snapshot', page: snap.page, at: snap.at,
      elements: snap.stats.elements,
    });
    toast(`Snapshot #${id}: ${snap.stats.elements} elements, ` +
        `${kb(json.length)} KB` + (snap.stats.truncated ? ' (cut short)' : ''));
  }

  // -------------- recording --------------

  /**
   * The recording in progress in this page, or null.
   * meta is what is stored between page loads; events are those not stored
   * yet; refs names every element seen ("<page>:<index>" from a snapshot,
   * "n<number>" otherwise).
   * @type {?{
   *   meta: !Object,
   *   anon: !Anonymizer,
   *   freq: !Map<string, number>,
   *   events: !Array<!Object>,
   *   refs: !WeakMap<!Element, string>,
   *   scrolled: !Map<!Element, number>,
   *   href: string,
   *   y: number,
   *   observer: ?MutationObserver,
   *   timers: !Array<number>,
   *   listeners: !Array<!Array>,
   *   ui: ?{chip: !Element, time: !Element},
   * }}
   */
  let rec = null;

  /**
   * Adds an event to the recording.
   * @param {!Object} ev
   */
  function push(ev) {
    const m = rec.meta;
    if (m.events + rec.events.length >= MAX_EVENTS) {
      m.dropped++;
      return;
    }
    rec.events.push(Object.assign({t: Date.now() - m.startedAt}, ev));
  }

  /**
   * Names an element. One seen for the first time is described in a "def"
   * event, after its parent.
   * @param {!Element} el
   * @param {?Element=} parent Used when the element is no longer attached.
   * @return {string}
   */
  function ref(el, parent) {
    const known = rec.refs.get(el);
    if (known) {
      return known;
    }
    const r = 'n' + rec.meta.nextNew++;
    rec.refs.set(el, r);
    const p = parent || el.parentElement;
    push({
      k: 'def', n: r, tag: el.localName, a: rec.anon.attrs(el, rec.freq),
      p: p ? ref(p) : null,
    });
    return r;
  }

  /**
   * @param {!Element} el
   * @return {!Object} Elements, artwork links and images under el.
   */
  function summarize(el) {
    return {
      el: el.getElementsByTagName('*').length + 1,
      art: el.querySelectorAll('a[href*="/artworks/"]').length +
          (el.matches('a[href*="/artworks/"]') ? 1 : 0),
      img: el.getElementsByTagName('img').length +
          (el.localName === 'img' ? 1 : 0),
    };
  }

  /**
   * Records an element added to the page, with what is under it.
   * @param {!Element} target
   * @param {!Element} el
   */
  function recordAdd(target, el) {
    const known = rec.refs.get(el);
    if (known) {
      push({k: 'move', n: known, p: ref(target)});
      return;
    }
    const p = ref(target);
    const room = MAX_EVENT_ELEMENTS - rec.meta.evEls;
    if (room <= 0) {
      push({k: 'add', p, n: ref(el, target), sum: summarize(el)});
      return;
    }
    const w = {
      anon: rec.anon, freq: rec.freq, layout: false, count: 0, max: room,
      truncated: false,
      refFor: (e) => {
        const has = rec.refs.get(e);
        if (has) {
          return has;
        }
        const r = 'n' + rec.meta.nextNew++;
        rec.refs.set(e, r);
        return r;
      },
    };
    const tree = serialize(el, w, 0);
    rec.meta.evEls += w.count;
    push(w.truncated ? {k: 'add', p, tree, cut: true} : {k: 'add', p, tree});
  }

  /** @param {!Array<!MutationRecord>} muts */
  function onMutations(muts) {
    if (!rec) {
      return;
    }
    for (const m of muts) {
      if (isOwn(m.target)) {
        continue;
      }
      if (m.type === 'attributes') {
        const el = m.target;
        const name = m.attributeName;
        const now = el.getAttribute(name);
        const v = now === null ? null : rec.anon.attr(el, name, now, rec.freq);
        const o = m.oldValue === null ? null :
            rec.anon.attr(el, name, m.oldValue, rec.freq);
        if (JSON.stringify(v) !== JSON.stringify(o)) {
          push({k: 'attr', n: ref(el), a: name, o, v});
        }
        continue;
      }
      for (const n of m.removedNodes) {
        if (n.nodeType === Node.ELEMENT_NODE && !n.hasAttribute(OWN)) {
          push({k: 'rm', p: ref(m.target), n: ref(n, m.target),
            sum: summarize(n)});
        }
      }
      for (const n of m.addedNodes) {
        if (n.nodeType === Node.ELEMENT_NODE && !n.hasAttribute(OWN)) {
          recordAdd(m.target, n);
        }
      }
    }
  }

  /** @param {!Event} e */
  function onScroll(e) {
    const el = e.target;
    if (el && el.nodeType === Node.ELEMENT_NODE && !isOwn(el)) {
      rec.scrolled.set(el, Math.round(el.scrollTop));
    }
  }

  /** @param {!PointerEvent} e */
  function onTap(e) {
    const el = e.target;
    if (el && el.nodeType === Node.ELEMENT_NODE && !isOwn(el)) {
      push({
        k: 'tap', n: ref(el), x: Math.round(e.clientX),
        y: Math.round(e.clientY), pt: e.pointerType,
      });
    }
  }

  /**
   * A page restored from the back-forward cache keeps the recording state it
   * had when it was left, while another page may have carried the recording
   * on since. Takes the stored state over, or ends here if the recording
   * ended elsewhere.
   * @param {!PageTransitionEvent} e
   */
  function onPageShow(e) {
    if (!e.persisted || !rec) {
      return;
    }
    const stored = GM_getValue('rec:meta', null);
    if (!stored || stored.id !== rec.meta.id) {
      teardown();
      rec = null;
      return;
    }
    if (stored.savedAt > rec.meta.savedAt) {
      rec.meta = stored;
      rec.anon = new Anonymizer(stored.anon);
      rec.events = [];
    }
    push({k: 'load', u: rec.anon.url(location.href), restored: true});
  }

  /** Records a change of the tab's visibility. */
  function onVisibility() {
    push({k: 'vis', v: document.visibilityState});
    if (document.visibilityState === 'hidden') {
      persist();
    }
  }

  /** Reads the URL and the scroll positions, and ends a long recording. */
  function sample() {
    if (!rec) {
      return;
    }
    if (location.href !== rec.href) {
      rec.href = location.href;
      push({k: 'nav', u: rec.anon.url(location.href)});
    }
    const y = Math.round(scrollY);
    if (y !== rec.y) {
      rec.y = y;
      push({k: 'scroll', y});
    }
    for (const [el, top] of rec.scrolled) {
      push({k: 'scroll', n: ref(el), y: top});
    }
    rec.scrolled.clear();
    const t = Date.now() - rec.meta.startedAt;
    const sec = Math.floor(t / 1000);
    rec.ui.time.textContent =
        `● REC ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    if (t >= REC_MAX_MS) {
      stopRecording('timeout');
    } else if (rec.meta.dropped) {
      stopRecording('limit');
    }
  }

  /** Stores the events so far and the state needed to carry on. */
  function persist() {
    if (!rec) {
      return;
    }
    const m = rec.meta;
    if (rec.events.length) {
      GM_setValue('rec:ev:' + m.chunks, JSON.stringify(rec.events));
      m.chunks++;
      m.events += rec.events.length;
      rec.events = [];
    }
    m.savedAt = Date.now();
    m.anon = rec.anon.toJSON();
    GM_setValue('rec:meta', m);
  }

  /**
   * @param {!EventTarget} target
   * @param {string} type
   * @param {function(!Event)} fn
   * @param {(boolean|!Object)=} opts
   */
  function listen(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    rec.listeners.push([target, type, fn, opts]);
  }

  /**
   * Starts or carries on a recording in this page.
   * @param {!Object} meta
   * @param {!Anonymizer} anon
   * @param {boolean} resumed Whether this page was loaded during it.
   */
  function beginRecording(meta, anon, resumed) {
    const freq = dataFreq();
    rec = {
      meta, anon, freq, events: [], refs: new WeakMap(), scrolled: new Map(),
      href: location.href, y: Math.round(scrollY), observer: null,
      timers: [], listeners: [], ui: null,
    };
    const k = meta.snaps;
    const snap = snapshotDocument(anon, freq, rec.refs, k + ':');
    GM_setValue('rec:snap:' + k, JSON.stringify(snap));
    meta.snaps = k + 1;
    if (!resumed) {
      meta.page = snap.page;
    }
    push({k: resumed ? 'load' : 'start', u: snap.page, snap: k});
    rec.observer = new MutationObserver(onMutations);
    rec.observer.observe(document.documentElement, {
      childList: true, subtree: true, attributes: true,
      attributeOldValue: true,
    });
    listen(document, 'scroll', onScroll, {capture: true, passive: true});
    listen(document, 'pointerdown', onTap, {capture: true, passive: true});
    listen(document, 'visibilitychange', onVisibility);
    listen(window, 'pagehide', persist);
    listen(window, 'pageshow', onPageShow);
    rec.timers.push(
        setInterval(sample, REC_SAMPLE_MS), setInterval(persist, REC_SAVE_MS));
    rec.ui = showChip();
    persist();
  }

  /** Disconnects the recording from the page: observer, timers, UI. */
  function teardown() {
    rec.observer.disconnect();
    rec.timers.forEach(clearInterval);
    for (const [target, type, fn, opts] of rec.listeners) {
      target.removeEventListener(type, fn, opts);
    }
    rec.ui.chip.remove();
  }

  /** Starts a recording. */
  function startRecording() {
    const meta = {
      id: nextId(), startedAt: Date.now(), savedAt: 0, page: '', snaps: 0,
      chunks: 0, events: 0, evEls: 0, dropped: 0, nextNew: 1, anon: null,
    };
    try {
      sessionStorage.setItem(TAB_KEY, String(meta.id));
    } catch {
      // Without it a page load ends the recording.
    }
    beginRecording(meta, new Anonymizer(null), false);
    toast('Recording. Scroll or navigate, then tap Stop.');
  }

  /**
   * Ends the recording and stores it as a capture.
   * @param {string} why
   */
  function stopRecording(why) {
    if (!rec) {
      return;
    }
    onMutations(rec.observer.takeRecords());
    push({k: 'stop', why});
    teardown();
    persist();
    const meta = rec.meta;
    rec = null;
    try {
      sessionStorage.removeItem(TAB_KEY);
    } catch {
      // Nothing to clear.
    }
    finishRecording(meta, why);
  }

  /**
   * Joins the stored parts of a recording into one capture.
   * @param {!Object} meta
   * @param {string} why How it ended.
   */
  function finishRecording(meta, why) {
    const snaps = [];
    for (let k = 0; k < meta.snaps; k++) {
      snaps.push(GM_getValue('rec:snap:' + k, 'null'));
    }
    const parts = [];
    for (let c = 0; c < meta.chunks; c++) {
      const s = GM_getValue('rec:ev:' + c, '[]');
      if (s.length > 2) {
        parts.push(s.slice(1, -1));
      }
    }
    const head = {
      kind: 'recording', v: VERSION, at: new Date(meta.startedAt).toISOString(),
      ms: (meta.savedAt || Date.now()) - meta.startedAt, stopped: why,
      events: meta.events, dropped: meta.dropped, eventElements: meta.evEls,
      pages: meta.snaps,
    };
    const json = JSON.stringify(head).slice(0, -1) +
        ',"snapshots":[' + snaps.join(',') + '],"log":[' + parts.join(',') +
        ']}';
    saveCapture(meta.id, json, {
      kind: 'recording', page: meta.page, at: head.at, events: meta.events,
      snapshots: meta.snaps,
    });
    for (const key of GM_listValues()) {
      if (key.startsWith('rec:')) {
        GM_deleteValue(key);
      }
    }
    toast(`Recording #${meta.id}: ${meta.events} events, ${meta.snaps} ` +
        `page(s), ${kb(json.length)} KB` +
        (why === 'interrupted' ? ' (interrupted)' : ''));
  }

  /**
   * At start-up: carries on this tab's recording after a page load, or
   * stores one that was left behind.
   */
  function resumeRecording() {
    const meta = GM_getValue('rec:meta', null);
    if (!meta) {
      return;
    }
    let mine = false;
    try {
      mine = sessionStorage.getItem(TAB_KEY) === String(meta.id);
    } catch {
      // Treated as another tab's.
    }
    const now = Date.now();
    const fresh = now - meta.savedAt <= REC_RESUME_MS;
    if (mine && fresh && now - meta.startedAt < REC_MAX_MS) {
      beginRecording(meta, new Anonymizer(meta.anon), true);
    } else if (!mine && fresh) {
      // Another tab is recording.
    } else {
      finishRecording(meta, mine && fresh ? 'timeout' : 'interrupted');
    }
  }

  /** Menu command: starts a recording, or stops the one running. */
  function toggleRecording() {
    if (rec) {
      stopRecording('menu');
    } else {
      startRecording();
    }
  }

  // -------------- UI --------------

  const GLOBAL_CSS = `
    .pdsu-cap-toast {
      position: fixed; left: 50%; transform: translateX(-50%);
      bottom: calc(80px + env(safe-area-inset-bottom));
      z-index: 2147483647; box-sizing: border-box;
      max-width: calc(100vw - 32px); padding: 10px 14px; border-radius: 8px;
      background: rgba(20, 20, 20, 0.92); color: #fff;
      font: 14px/1.4 system-ui, sans-serif; pointer-events: none;
    }
    .pdsu-cap-chip {
      position: fixed; left: 50%; transform: translateX(-50%);
      top: calc(8px + env(safe-area-inset-top)); z-index: 2147483647;
      display: flex; align-items: center; gap: 10px;
      padding: 4px 4px 4px 14px; border-radius: 24px;
      background: rgba(20, 20, 20, 0.92); color: #fff;
      font: 600 14px/1 system-ui, sans-serif;
    }
    .pdsu-cap-chip button {
      min-width: 72px; min-height: 40px; border: 0; border-radius: 20px;
      background: #d32f2f; color: #fff; font: inherit;
    }
    .pdsu-cap-panel {
      position: fixed; inset: 0; z-index: 2147483647; overflow: auto;
      box-sizing: border-box; background: #fff; color: #111;
      padding: calc(12px + env(safe-area-inset-top)) 16px
        calc(16px + env(safe-area-inset-bottom));
      font: 14px/1.45 system-ui, sans-serif; text-align: left;
    }
    .pdsu-cap-panel h2 { margin: 0 0 6px; font-size: 17px; }
    .pdsu-cap-panel button {
      min-height: 40px; margin: 4px 6px 4px 0; padding: 0 12px;
      border: 1px solid #888; border-radius: 6px; background: #f2f2f2;
      color: #111; font: inherit;
    }
    .pdsu-cap-panel textarea {
      display: block; width: 100%; height: 40vh; box-sizing: border-box;
      font: 12px monospace;
    }
    .pdsu-cap-panel input {
      display: block; width: 100%; box-sizing: border-box; margin: 6px 0;
      padding: 6px; border: 1px solid #aaa; border-radius: 4px; font: inherit;
    }
    .pdsu-cap-row { padding: 8px 0; border-top: 1px solid #ddd; }
    .pdsu-cap-meta { color: #555; font-size: 12px; word-break: break-all; }
  `;

  /** Adds the tool's style sheet once. */
  function injectCss() {
    if (document.getElementById('pdsu-capture-css')) {
      return;
    }
    const style = document.createElement('style');
    style.id = 'pdsu-capture-css';
    style.setAttribute(OWN, '');
    style.textContent = GLOBAL_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  /**
   * Creates one of the tool's own elements.
   * @param {string} tag
   * @param {!Object} props Properties; on* keys become click and input
   *     listeners.
   * @param {...(!Node|string)} kids
   * @return {!Element}
   */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    el.setAttribute(OWN, '');
    for (const [k, v] of Object.entries(props)) {
      if (k.startsWith('on')) {
        el.addEventListener(k.slice(2), v);
      } else {
        el[k] = v;
      }
    }
    el.append(...kids);
    return el;
  }

  /** @param {string} text */
  function toast(text) {
    injectCss();
    document.querySelectorAll('.pdsu-cap-toast').forEach((t) => t.remove());
    const el = h('div', {className: 'pdsu-cap-toast', textContent: text});
    document.documentElement.appendChild(el);
    setTimeout(() => el.remove(), TOAST_MS);
  }

  /** @return {{chip: !Element, time: !Element}} The recording indicator. */
  function showChip() {
    injectCss();
    const time = h('span', {textContent: '● REC 0:00'});
    const stop = h('button', {
      type: 'button', textContent: 'Stop',
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        stopRecording('user');
      },
    });
    const chip = h('div', {className: 'pdsu-cap-chip'}, time, stop);
    document.documentElement.appendChild(chip);
    return {chip, time};
  }

  /**
   * @param {string} what
   * @return {string} A file name with the local date and time.
   */
  function fileName(what) {
    const d = new Date();
    const p = (v) => String(v).padStart(2, '0');
    return `pdsu-capture-${what}-${d.getFullYear()}${p(d.getMonth() + 1)}` +
        `${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}` +
        `${p(d.getSeconds())}.json`;
  }

  /**
   * @param {string} text
   * @return {string} text as UTF-8, base64-encoded.
   */
  function base64Utf8(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  /**
   * Saves text as a file through a download link.
   * @param {string} name
   * @param {string} href
   */
  function clickDownload(name, href) {
    const a = h('a', {href, download: name});
    a.style.display = 'none';
    document.documentElement.appendChild(a);
    a.click();
    a.remove();
  }

  /**
   * @param {string} name
   * @param {string} text
   * @param {boolean} other Use the userscript manager's download, or a
   *     data: link, instead of a blob: link.
   */
  function save(name, text, other) {
    try {
      if (!other) {
        const url = URL.createObjectURL(
            new Blob([text], {type: 'application/json'}));
        clickDownload(name, url);
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        const url = 'data:application/json;base64,' + base64Utf8(text);
        if (typeof GM_download === 'function') {
          GM_download({
            url, name,
            onerror: (e) => toast('Download failed: ' +
                ((e && (e.error || e.details)) || 'unknown') +
                '. Try "Show as text".'),
          });
        } else {
          clickDownload(name, url);
        }
      }
      toast(`Saving ${name} (${kb(text.length)} KB). Nothing in Downloads? ` +
          'Try the other button.');
    } catch (e) {
      toast('Saving failed: ' + e.message);
    }
  }

  /** @return {boolean} Whether the browser can share a file. */
  function canShareFiles() {
    try {
      return !!(navigator.canShare && navigator.canShare(
          {files: [new File(['{}'], 'x.json', {type: 'application/json'})]}));
    } catch {
      return false;
    }
  }

  /**
   * @param {string} name
   * @param {string} text
   */
  async function share(name, text) {
    try {
      await navigator.share({
        files: [new File([text], name, {type: 'application/json'})],
        title: name,
      });
    } catch (e) {
      if (e.name !== 'AbortError') {
        toast('Sharing failed: ' + e.message);
      }
    }
  }

  /** @param {!HTMLTextAreaElement} area */
  async function copyText(area) {
    try {
      await navigator.clipboard.writeText(area.value);
      toast('Copied');
    } catch {
      area.focus();
      area.select();
      toast(document.execCommand('copy') ? 'Copied' :
          'Select the text and copy it by hand');
    }
  }

  /** Removes the list of captures. */
  function closePanel() {
    document.querySelectorAll('.pdsu-cap-panel').forEach((p) => p.remove());
  }

  /**
   * @param {!Object} it A capture's info.
   * @return {!Element} Its row in the list.
   */
  function captureRow(it) {
    const note = h('input', {
      type: 'text', value: GM_getValue('note:' + it.id, ''),
      placeholder: 'Note (optional): what this page shows',
      oninput: () => GM_setValue('note:' + it.id, note.value),
    });
    const page = String(it.page).replace(/^https?:\/\/[^/]+/, '');
    const what = it.kind === 'snapshot' ? `${it.elements} elements` :
        `${it.events} events, ${it.snapshots} page(s)`;
    return h('div', {className: 'pdsu-cap-row'},
        h('div', {
          textContent: `#${it.id} ${it.kind} · ${kb(it.size)} KB · ` +
              new Date(it.at).toLocaleString(),
        }),
        h('div', {
          className: 'pdsu-cap-meta', textContent: `${page} · ${what}`,
        }),
        note,
        h('button', {
          type: 'button', textContent: 'Save',
          onclick: () => save(fileName(String(it.id)), buildExport([it.id]),
              false),
        }),
        h('button', {
          type: 'button', textContent: 'Delete',
          onclick: () => {
            deleteCapture(it.id);
            openPanel();
          },
        }));
  }

  /** Menu command: lists the stored captures, with ways to save them. */
  function openPanel() {
    closePanel();
    injectCss();
    const items = listCaptures();
    const ids = items.map((it) => it.id);
    const total = items.reduce((sum, it) => sum + it.size, 0);
    const panel = h('div', {className: 'pdsu-cap-panel'},
        h('h2', {textContent: `PDSU captures (tool ${VERSION})`}),
        h('div', {
          className: 'pdsu-cap-meta',
          textContent: items.length ?
              `${items.length} stored, ${kb(total)} KB. IDs, words and ` +
              'text are already replaced.' :
              'Nothing stored yet. Use "Snapshot this page" or "Record ' +
              'changes" from the userscript menu.',
        }));
    const area = h('textarea', {readOnly: true, hidden: true});
    const copy = h('button', {
      type: 'button', textContent: 'Copy text', hidden: true,
      onclick: () => copyText(area),
    });
    const button = (label, fn) =>
      h('button', {type: 'button', textContent: label, onclick: fn});
    const actions = h('div', {});
    if (items.length) {
      actions.append(
          button('Save all', () => save(fileName('all'), buildExport(ids),
              false)),
          button('Save all (other way)',
              () => save(fileName('all'), buildExport(ids), true)));
      if (canShareFiles()) {
        actions.append(button('Share',
            () => share(fileName('all'), buildExport(ids))));
      }
      actions.append(
          button('Show as text', () => {
            area.value = buildExport(ids);
            area.hidden = false;
            copy.hidden = false;
          }),
          copy,
          button('Delete all', () => {
            if (confirm(`Delete all ${items.length} captures?`)) {
              ids.forEach(deleteCapture);
              openPanel();
            }
          }));
    }
    actions.append(button('Close', closePanel));
    panel.append(actions, area, ...items.map(captureRow));
    document.documentElement.appendChild(panel);
  }

  // -------------- start --------------

  console.log(`[PDSU capture] v${VERSION} loaded`);
  GM_registerMenuCommand('Snapshot this page', takeSnapshot);
  GM_registerMenuCommand('Record changes (start / stop)', toggleRecording);
  GM_registerMenuCommand('Saved captures', openPanel);
  resumeRecording();
})();
