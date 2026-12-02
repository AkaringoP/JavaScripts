/**
 * Loads PersonalFavoritePages.user.js into jsdom for tests.
 *
 * The release file has no test hook. A copy of its source gets one line,
 * `window.pfpProbe = (expr) => eval(expr)`, just before the document-start
 * code at the end of the IIFE. A direct eval there sees the script's own
 * scope, so tests reach any function or constant by name without a list
 * that has to follow the code. The release file itself is never changed.
 */
import {readFileSync} from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';
import {IDBFactory, IDBKeyRange} from 'fake-indexeddb';

const SCRIPT = new URL('../PersonalFavoritePages.user.js', import.meta.url);

/** The comment that opens the document-start code. */
const MARKER =
    '  // The script runs at document-start so the list page can hide';

/**
 * @return {string} The script with the probe inserted.
 * @throws {Error} When the insertion point is missing or not unique, so a
 *     moved comment fails loudly instead of breaking tests for odd reasons.
 */
export function instrumentedSource() {
  const source = readFileSync(SCRIPT, 'utf8');
  const at = source.indexOf(MARKER);
  if (at < 0 || source.indexOf(MARKER, at + 1) >= 0) {
    throw new Error(
        'test/harness.mjs: the document-start comment was not found ' +
        'exactly once; update MARKER to match the script');
  }
  return source.slice(0, at) +
      '  window.pfpProbe = (expr) => eval(expr);\n\n' +
      source.slice(at);
}

const PAGE = (title, body) => `<!doctype html><html><head>
<title>${title}</title></head>${body}</html>`;

/**
 * Runs the script in a fresh window.
 * @param {{url?: string, userId?: ?number, userName?: string,
 *     title?: string, body?: string,
 *     before?: function(!Window): void}=} options
 *     `body` is the markup inside <body>; `before` runs on the window
 *     before the script, for extra stubs.
 * @return {{window: !Window, probe: function(string): *,
 *     warnings: !Array<string>}}
 */
export function loadScript(options = {}) {
  const {
    url = 'https://danbooru.donmai.us/posts',
    userId = 1,
    userName = 'tester',
    title = 'Danbooru',
    body,
    before,
  } = options;
  const userAttrs = userId === null ? 'data-current-user-id="null"' :
      `data-current-user-id="${userId}" ` +
      `data-current-user-name="${userName}"`;
  const warnings = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('warn', (...args) => warnings.push(args.join(' ')));
  virtualConsole.on('error', (...args) => warnings.push(args.join(' ')));
  virtualConsole.on('jsdomError', (err) => warnings.push(String(err)));
  const bodyHtml = body ?? '';
  const dom = new JSDOM(
      PAGE(title, `<body ${userAttrs}>${bodyHtml}</body>`), {
    url,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole,
  });
  const {window} = dom;
  window.indexedDB = new IDBFactory();
  window.IDBKeyRange = IDBKeyRange;
  window.matchMedia = () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
  window.fetch = async () => {
    throw new Error('network is disabled in tests');
  };
  if (before) before(window);
  window.eval(instrumentedSource());
  return {window, probe: window.pfpProbe, warnings};
}

/**
 * Objects made in the page's realm fail deepEqual against test literals;
 * this copies them into the test's realm.
 * @param {*} value
 * @return {*}
 */
export function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Waits until `check` returns true, for code that runs after the page's
 * DOMContentLoaded or an IndexedDB round trip.
 * @param {function(): boolean} check
 * @param {number=} timeoutMs
 * @return {!Promise<void>}
 */
export async function waitFor(check, timeoutMs = 2000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor: timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
