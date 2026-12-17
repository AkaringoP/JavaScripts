// ==UserScript==
// @name         XDSU DOM probe
// @namespace    https://github.com/AkaringoP
// @version      1.0.0
// @description  Records how x.com builds tweets, so X (Twitter) Danbooru Search and Upload can follow markup changes. Adds a small "probe" button; nothing is sent anywhere.
// @author       AkaringoP
// @license      MIT
// @match        *://x.com/*
// @match        *://twitter.com/*
// @grant        GM_setClipboard
// @noframes
// ==/UserScript==

/*
 * How to use: open a page, scroll so that a tweet with an image is on screen,
 * tap "probe". Do this on every page that matters (home timeline, a tweet's
 * own page, the photo viewer, a profile's Media tab); each tap adds a section.
 * Then tap "Copy" or "Save" and send the text.
 *
 * The report holds element names, data-testid, role, aria-label, link paths,
 * image paths and sizes, and at most 15 characters of any text.
 */

(function() {
  'use strict';

  const VERSION = '1.0.0';
  const STORE_KEY = 'xdsu-probe-report';
  const MAX_NODES = 450;
  const MAX_DEPTH = 45;
  const SKELETONS = 2;

  /** @const {!Array<string>} Selectors whose counts are reported. */
  const SELECTORS = [
    'article',
    'article[data-testid="tweet"]',
    'article[tabindex="-1"]',
    '[role="article"]',
    '[data-testid="tweet"]',
    '[data-testid="cellInnerDiv"]',
    '[data-testid="tweetPhoto"]',
    '[data-testid="tweetText"]',
    '[data-testid="User-Name"]',
    '[data-testid="like"]',
    '[data-testid="unlike"]',
    '[data-testid="reply"]',
    '[data-testid="retweet"]',
    '[data-testid="bookmark"]',
    '[data-testid="videoPlayer"]',
    '[data-testid="videoComponent"]',
    '[data-testid="previewInterstitial"]',
    '[role="group"]',
    '[role="link"]',
    '[role="dialog"]',
    '[aria-modal="true"]',
    'time',
    'a[href*="/status/"]',
    'a[href*="/photo/"]',
    'a[href*="/status/"][href*="/photo/"]',
    'a[href*="/video/"]',
    'img[src*="pbs.twimg.com/media/"]',
    'img[src*="_video_thumb/"]',
    'video',
    '.xdsu-bar',
    '.xdsu-bar-seg',
    '.xdsu-grid-bar',
    '.xdsu-upload-btn',
    '.xdsu-pill',
  ];

  /**
   * @param {?string} text
   * @param {number} n
   * @return {string} text cut to n characters, on one line.
   */
  function cut(text, n) {
    const t = (text || '').replace(/\s+/g, ' ').trim();
    return t.length > n ? t.slice(0, n) + '…' : t;
  }

  /**
   * @param {string} url
   * @return {string} The path of a URL (host kept for other sites).
   */
  function shortUrl(url) {
    try {
      const u = new URL(url, location.href);
      const host = u.host === location.host ? '' : u.host;
      return cut(host + u.pathname + (u.search ? '?' + u.search.slice(1) : ''),
          80);
    } catch (e) {
      return cut(url, 80);
    }
  }

  /**
   * @param {!Element} el
   * @return {string} The parts of an element that identify it.
   */
  function label(el) {
    let s = el.tagName.toLowerCase();
    const testid = el.getAttribute('data-testid');
    if (testid) {
      s += `[testid=${testid}]`;
    }
    for (const name of ['role', 'tabindex', 'aria-modal', 'aria-hidden']) {
      if (el.hasAttribute(name)) {
        s += `[${name}=${el.getAttribute(name)}]`;
      }
    }
    if (el.hasAttribute('aria-label')) {
      s += `[aria-label="${cut(el.getAttribute('aria-label'), 30)}"]`;
    }
    if (el.hasAttribute('href')) {
      s += `[href=${shortUrl(el.getAttribute('href'))}]`;
    }
    if (el.tagName === 'IMG' || el.tagName === 'VIDEO') {
      const src = el.getAttribute('src') || el.getAttribute('poster') || '';
      s += `[src=${shortUrl(src)}]`;
    }
    if (el.tagName === 'TIME') {
      s += `[datetime=${el.getAttribute('datetime')}]`;
    }
    const own = [...el.classList].filter((c) => c.startsWith('xdsu-'));
    if (own.length) {
      s += '.' + own.join('.');
    }
    if (el.dataset && el.dataset.state) {
      s += `[state=${el.dataset.state}]`;
    }
    return s;
  }

  /**
   * @param {!Element} el
   * @return {boolean} Whether the element is worth a line of its own.
   */
  function notable(el) {
    if (el.tagName !== 'DIV' && el.tagName !== 'SPAN') {
      return true;
    }
    return ['data-testid', 'role', 'aria-label', 'tabindex'].some(
        (a) => el.hasAttribute(a)) ||
        [...el.classList].some((c) => c.startsWith('xdsu-'));
  }

  /**
   * @param {!Element} el
   * @return {string} Size and positioning of a notable element.
   */
  function box(el) {
    const r = el.getBoundingClientRect();
    const pos = getComputedStyle(el).position;
    const p = pos === 'static' ? '' : ' ' + pos;
    return ` {${Math.round(r.width)}x${Math.round(r.height)}` +
        ` @${Math.round(r.left)},${Math.round(r.top)}${p}}`;
  }

  /**
   * @param {!Element} el
   * @return {string} The element's own text, cut short.
   */
  function ownText(el) {
    const t = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent).join(' ');
    const c = cut(t, 15);
    return c ? ` "${c}"` : '';
  }

  /**
   * Writes an indented outline of a subtree. Chains of plain wrapper divs are
   * folded into one line ("div×4 >").
   * @param {!Element} root
   * @return {!Array<string>}
   */
  function skeleton(root) {
    const out = [];
    let count = 0;
    const walk = (el, depth) => {
      if (count >= MAX_NODES) {
        return;
      }
      let chain = 0;
      let node = el;
      while (!notable(node) && node.children.length === 1 &&
          !ownText(node)) {
        chain++;
        node = node.children[0];
      }
      count++;
      const pre = chain ? `${node === el ? '' : 'div×' + chain + ' > '}` : '';
      const show = notable(node) || node.tagName === 'IMG';
      out.push('  '.repeat(depth) + pre + label(node) +
          (show ? box(node) : '') + ownText(node));
      if (depth >= MAX_DEPTH || ['svg', 'SVG', 'IMG', 'VIDEO']
          .includes(node.tagName)) {
        return;
      }
      for (const child of node.children) {
        if (child.tagName === 'STYLE' || child.tagName === 'SCRIPT') {
          continue;
        }
        if (child.tagName.toLowerCase() === 'svg') {
          count++;
          out.push('  '.repeat(depth + 1) + label(child));
          continue;
        }
        walk(child, depth + 1);
      }
    };
    walk(root, 0);
    if (count >= MAX_NODES) {
      out.push(`… cut at ${MAX_NODES} nodes`);
    }
    return out;
  }

  /**
   * @param {!Element} el
   * @return {string} One line from the element up to body.
   */
  function ancestry(el) {
    const parts = [];
    let plain = 0;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n !== el && !notable(n)) {
        plain++;
        continue;
      }
      if (plain) {
        parts.push(`div×${plain}`);
        plain = 0;
      }
      parts.push(label(n));
    }
    if (plain) {
      parts.push(`div×${plain}`);
    }
    return parts.join(' < ');
  }

  /**
   * The element that holds one tweet around an image: an article, else a
   * timeline cell, else the first ancestor that also holds a time element and
   * at least three buttons.
   * @param {!Element} img
   * @return {!Element}
   */
  function containerOf(img) {
    const article = img.closest('article, [role="article"], ' +
        '[data-testid="tweet"], [data-testid="cellInnerDiv"]');
    if (article) {
      return article;
    }
    let n = img;
    for (let i = 0; i < 30 && n.parentElement && n !== document.body; i++) {
      n = n.parentElement;
      if (n.querySelector('time') &&
          n.querySelectorAll('button, [role="button"]').length >= 3) {
        return n;
      }
    }
    return n;
  }

  /** @return {string} One report section for the current page. */
  function section() {
    const lines = [];
    lines.push(`=== ${location.pathname} (${new Date().toISOString()})`);
    lines.push(`probe ${VERSION} | viewport ${innerWidth}x${innerHeight}` +
        ` dpr ${devicePixelRatio} | ${navigator.userAgent}`);
    lines.push('', '-- selector counts');
    for (const sel of SELECTORS) {
      lines.push(`${document.querySelectorAll(sel).length}\t${sel}`);
    }

    lines.push('', '-- data-testid values');
    const ids = new Map();
    document.querySelectorAll('[data-testid]').forEach((el) => {
      const id = el.getAttribute('data-testid');
      ids.set(id, (ids.get(id) || 0) + 1);
    });
    lines.push([...ids].sort((a, b) => b[1] - a[1])
        .map(([id, n]) => `${id}:${n}`).join('  '));

    const imgs = [...document.querySelectorAll(
        'img[src*="pbs.twimg.com/media/"], img[src*="_video_thumb/"]')];
    const onScreen = imgs.filter((img) => {
      const r = img.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight && r.width > 40;
    });
    const picked = (onScreen.length ? onScreen : imgs).slice(0, 6);
    lines.push('', `-- media images (${imgs.length} in page, ` +
        `${onScreen.length} on screen); ancestors up to body`);
    picked.forEach((img, i) => lines.push(`[${i + 1}] ${ancestry(img)}`));

    lines.push('', '-- script elements');
    document.querySelectorAll('.xdsu-bar, .xdsu-grid-bar, .xdsu-pill')
        .forEach((el, i) => {
      if (i < 4) {
        const states = [...el.querySelectorAll('[data-state]')]
            .map((seg) => seg.dataset.state).join(',');
        lines.push(`${label(el)}${box(el)} [${states}] :: ` +
            ancestry(el.parentElement));
      }
    });

    const containers = [];
    for (const img of picked) {
      const c = containerOf(img);
      if (!containers.includes(c)) {
        containers.push(c);
      }
      if (containers.length >= SKELETONS) {
        break;
      }
    }
    containers.forEach((c, i) => {
      lines.push('', `-- tweet ${i + 1} outline`);
      lines.push(...skeleton(c));
    });
    return lines.join('\n');
  }

  /** @return {string} */
  function stored() {
    try {
      return sessionStorage.getItem(STORE_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  /** @param {string} text */
  function store(text) {
    try {
      sessionStorage.setItem(STORE_KEY, text);
    } catch (e) {
      // The panel still shows the text.
    }
  }

  let report = stored();
  let panel = null;

  /** Shows the collected report with Copy, Save, Clear and Close. */
  function showPanel() {
    if (panel) {
      panel.remove();
    }
    panel = document.createElement('div');
    panel.style.cssText = 'position:fixed;inset:8px;z-index:2147483647;' +
        'display:flex;flex-direction:column;gap:8px;padding:10px;' +
        'background:#16181c;color:#e7e9ea;border:1px solid #536471;' +
        'border-radius:10px;font:13px system-ui,sans-serif;';
    const sections = (report.match(/^=== /gm) || []).length;
    const head = document.createElement('div');
    head.textContent = `${sections} page(s), ${report.length} characters. ` +
        'Probe more pages, or copy / save and send this.';
    const area = document.createElement('textarea');
    area.readOnly = true;
    area.value = report;
    area.style.cssText = 'flex:1;width:100%;box-sizing:border-box;' +
        'font:11px monospace;background:#000;color:#e7e9ea;white-space:pre;';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
    const button = (text, onClick) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.style.cssText = 'min-height:40px;padding:0 14px;border-radius:20px;' +
          'border:0;background:#1d9bf0;color:white;font-weight:bold;';
      b.addEventListener('click', onClick);
      row.appendChild(b);
      return b;
    };
    const copy = button('Copy', async () => {
      try {
        await navigator.clipboard.writeText(report);
      } catch (e) {
        if (typeof GM_setClipboard === 'function') {
          GM_setClipboard(report, 'text');
        } else {
          area.select();
          document.execCommand('copy');
        }
      }
      copy.textContent = 'Copied';
    });
    button('Save', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(
          new Blob([report], {type: 'text/plain'}));
      a.download = `xdsu-probe-${Date.now()}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    });
    button('Clear', () => {
      report = '';
      store(report);
      panel.remove();
      panel = null;
    });
    button('Close', () => {
      panel.remove();
      panel = null;
    });
    panel.append(head, row, area);
    document.body.appendChild(panel);
  }

  const trigger = document.createElement('button');
  trigger.textContent = 'probe';
  trigger.style.cssText = 'position:fixed;left:4px;top:45%;' +
      'z-index:2147483646;padding:8px 10px;border-radius:16px;border:0;' +
      'background:rgba(29,155,240,0.85);color:white;font:bold 12px ' +
      'system-ui,sans-serif;';
  trigger.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    try {
      report += (report ? '\n\n' : '') + section();
    } catch (e) {
      report += `\n\n=== ${location.pathname}\nprobe failed: ${e}`;
    }
    store(report);
    showPanel();
  });
  document.body.appendChild(trigger);
})();
