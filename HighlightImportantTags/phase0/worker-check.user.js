// ==UserScript==
// @name         Highlight Important Tags: Phase 0 Worker check
// @namespace    https://github.com/AkaringoP
// @version      0.0.1
// @description  Temporary feasibility check. Shows whether a userscript on a Danbooru post page can reach the test Cloudflare Worker.
// @author       AkaringoP
// @license      MIT
// @match        *://danbooru.donmai.us/posts/*
// @grant        GM_xmlhttpRequest
// @connect      dawn-cake-6c28.akaringop.workers.dev
// @run-at       document-end
// ==/UserScript==

/**
 * @fileoverview Phase 0, check D of HighlightImportantTags/TASK.md.
 *
 * Calls the test Worker twice from a post page and shows both outcomes in a
 * small box: once with GM_xmlhttpRequest (the way the real script will call
 * its backend) and once with the page's own fetch(), which Danbooru's
 * Content-Security-Policy is expected to block. Delete this script once the
 * check is recorded.
 */

(() => {
  'use strict';

  const WORKER_URL = 'https://dawn-cake-6c28.akaringop.workers.dev/';
  const TIMEOUT_MS = 10000;

  const GLOBAL_CSS = `
    #hit-phase0 {
      position: fixed;
      right: max(12px, env(safe-area-inset-right, 0px));
      bottom: max(12px, env(safe-area-inset-bottom, 0px));
      left: max(12px, env(safe-area-inset-left, 0px));
      max-width: 28rem;
      margin-left: auto;
      z-index: 10000;
      padding: 10px 12px;
      border: 1px solid var(--default-border-color, #ccc);
      border-radius: 6px;
      background: var(--body-background-color, #fff);
      color: var(--text-color, #000);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
      font-size: 12px;
      line-height: 1.5;
    }
    #hit-phase0 h2 { font-size: 13px; margin: 0 0 6px; }
    #hit-phase0 pre {
      margin: 0 0 6px;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      font-size: 11px;
    }
    #hit-phase0 button { font-size: 12px; }
  `;

  /**
   * Calls the Worker with GM_xmlhttpRequest.
   * @return {!Promise<string>} One line describing the outcome.
   */
  function callWithGm() {
    const started = performance.now();
    return new Promise(resolve => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: WORKER_URL,
        timeout: TIMEOUT_MS,
        onload: res => {
          const ms = Math.round(performance.now() - started);
          const firstLine = String(res.responseText).split('\n')[0];
          resolve(`HTTP ${res.status} in ${ms} ms; Worker says "${firstLine}"`);
        },
        onerror: () => resolve('network error'),
        ontimeout: () => resolve(`no answer within ${TIMEOUT_MS} ms`),
      });
    });
  }

  /**
   * Calls the Worker with the page's fetch(), which CSP should refuse.
   * @return {!Promise<string>} One line describing the outcome.
   */
  async function callWithPageFetch() {
    try {
      const res = await fetch(WORKER_URL);
      return `HTTP ${res.status} (not blocked)`;
    } catch (error) {
      return `blocked (${error.name})`;
    }
  }

  /**
   * Shows the results in a dismissible box.
   * @param {!Array<string>} lines
   */
  function show(lines) {
    const style = document.createElement('style');
    style.textContent = GLOBAL_CSS;
    document.head.append(style);

    const box = document.createElement('div');
    box.id = 'hit-phase0';
    const title = document.createElement('h2');
    title.textContent = 'HIT Phase 0: Worker check';
    const pre = document.createElement('pre');
    pre.textContent = lines.join('\n');
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Close';
    close.addEventListener('click', () => box.remove());
    box.append(title, pre, close);
    document.body.append(box);
  }

  (async () => {
    const [gm, page] = await Promise.all([callWithGm(), callWithPageFetch()]);
    show([
      `GM_xmlhttpRequest: ${gm}`,
      `page fetch(): ${page}`,
      `user agent: ${navigator.userAgent}`,
    ]);
  })();
})();
