/**
 * Loads the userscript bundle into jsdom for tests.
 *
 * The tests run the test build (`vite build --mode test`, which `npm test`
 * makes first): the same bundle as the published one, plus the hook from
 * src/debug.ts, `window.pfpProbe(expression)`, which evaluates an
 * expression with the script's internal names in scope (the names
 * src/main.ts hands it). So a test reaches a function or constant by name,
 * `probe('sanitizeUrl')`, while the published bundle has no such hook.
 *
 * The bundle runs inside a function that binds the name `location` to a
 * stand-in for the window's own: it reads through to the real one, but
 * `replace` and `assign` are recorded in `navigations` instead of leaving
 * the page (jsdom cannot navigate, and its Location cannot be stubbed).
 *
 * Danbooru markup in the fixtures below follows danbooru/danbooru at
 * bbd9f40: app/components/navbar_component/navbar_component.html.erb,
 * app/views/static/not_found.html.erb, app/views/layouts/default.html.erb.
 */
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {CompressionStream, DecompressionStream} from 'node:stream/web';
import {after} from 'node:test';
import {JSDOM, VirtualConsole} from 'jsdom';
import {IDBFactory, IDBKeyRange} from 'fake-indexeddb';

const BUNDLE = new URL('./.out/PersonalFavoritePages.user.js', import.meta.url);

export const SITE = 'https://danbooru.donmai.us';
export const LIST_URL = `${SITE}/favorite_pages`;
/** A fixed "now" for records the tests make: 2026-11-01T00:00:00Z. */
export const BASE_TIME = Date.UTC(2026, 10, 1);

/** The bundle's text, read once per test file. */
let bundle = null;

/**
 * @return {string} The test build of the userscript.
 * @throws {Error} When it is missing or has no probe, so a stale or
 *     production bundle fails loudly instead of breaking tests for odd
 *     reasons.
 */
export function bundleSource() {
  if (bundle === null) {
    let source;
    try {
      source = readFileSync(BUNDLE, 'utf8');
    } catch (err) {
      throw new Error('test/harness.mjs: no test bundle at test/.out; ' +
          'run npm test (or npm run build:test) first');
    }
    if (!source.includes('pfpProbe')) {
      throw new Error('test/harness.mjs: test/.out holds a bundle without ' +
          'the test hook; build it with vite build --mode test');
    }
    bundle = source;
  }
  return bundle;
}

/**
 * Windows still open; closed after the file's tests so their timers (a
 * toast's, a blob URL's) do not hold the test process open. Work still
 * in flight gets a moment to finish first: closing takes the document
 * away under it.
 */
const openWindows = new Set();
after(async () => {
  await settle(20);
  for (const window of openWindows) window.close();
  openWindows.clear();
});

/**
 * Danbooru's page around `content`: the navbar (logged in: My Account and
 * the usual links, ending in More »), then `#page`.
 * @param {string=} content Markup inside `#page`.
 * @param {{loggedIn?: boolean}=} options
 * @return {string} Markup for inside <body>.
 */
export function danbooruBody(content = '', {loggedIn = true} = {}) {
  const link = (id, href, text) =>
    `<a id="nav-${id}" class="py-1.5 px-3" href="${href}">${text}</a>`;
  const account = loggedIn ? link('my-account', '/profile', 'My Account') :
      link('login', '/login', 'Login');
  return `<header id="top"><nav id="nav" class="desktop-only mt-2">
<div id="main-menu" class="flex flex-wrap items-center px-5 sm:p-2">
${account}
${link('posts', '/posts', 'Posts')}
${link('comments', '/comments', 'Comments')}
${link('notes', '/notes', 'Notes')}
${link('artists', '/artists', 'Artists')}
${link('tags', '/tags', 'Tags')}
${link('pools', '/pools/gallery', 'Pools')}
${link('wiki', '/wiki_pages/help:home', 'Wiki')}
${link('forum', '/forum_topics', 'Forum')}
${link('more', '/static/site_map', 'More »')}
</div></nav></header>
<div id="page" class="relative flex-1 mx-8 mt-4 sm:mx-2 sm:mt-2">
${content}</div>
<footer id="page-footer"></footer>`;
}

/** Danbooru's 404 content, what `/favorite_pages` really is. */
export const NOT_FOUND = `<div id="c-static"><div id="a-not-found">
<div class="flex flex-col gap-4 items-center"><h1>Page not found</h1>
<p>Nobody here but us chickens!</p>
<a href="javascript:history.back()">Return to previous page</a></div>
</div></div>`;

const PAGE = (title, body) => `<!doctype html><html><head>
<title>${title}</title></head>${body}</html>`;

/**
 * A stand-in Response with what the script reads.
 * @param {*} data
 * @param {number=} status
 * @return {{ok: boolean, status: number, json: function(): !Promise<*>}}
 */
export function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

/**
 * Runs the script in a fresh window.
 *
 * Stubs, all recorded on the returned object: `fetch` (none by default:
 * every request fails), `confirm` and `prompt` (answers; messages go to
 * `dialogs`; `confirm` also answers the script's own question window,
 * `.pfp-confirm`, by its Remove or Cancel, unless it is 'manual'), the
 * clipboard (`clipboard.text`; `clipboardFails` rejects
 * writes), `navigator.storage` (only when `storage` is given), blob URLs
 * (`blobs`), `window.open` (`opened`) and navigation (`navigations`).
 * The userscript manager's APIs the header grants (feature E):
 * `GM_getValue` / `GM_setValue` / `GM_deleteValue` over `gmValues` (a
 * Map; pass the same one to two loads for two tabs of one browser), and
 * `GM_xmlhttpRequest`, recorded in `gmRequests` and answered by `github`
 * (none by default: every request fails with `onerror`).
 *
 * @param {{url?: string, userId?: ?number, userName?: string,
 *     userData?: !Object<string, string>,
 *     title?: string, body?: string, indexedDB?: !IDBFactory,
 *     phone?: boolean, reducedMotion?: boolean, contentType?: string,
 *     fetch?: function(string, !Object=): *,
 *     confirm?: (boolean|string|function(string): boolean),
 *     prompt?: (?string|function(string): ?string),
 *     clipboardFails?: boolean,
 *     storage?: {persisted: boolean, grant?: (boolean|string)},
 *     gmValues?: !Map<string, *>,
 *     github?: function(!GmRequest): (!GmAnswer|!Promise<!GmAnswer>),
 *     before?: function(!Window): void, source?: string}=} options
 *     `body` is the markup inside <body> (see danbooruBody). Pass the same
 *     `indexedDB` to two loads for another tab or a reload of the same
 *     browser. `phone` makes Danbooru's phone layout query match.
 *     `contentType` other than HTML stands for a JSON document. A
 *     `storage.grant` of 'throw' makes persist() fail. `before` runs on
 *     the window before the script, for extra stubs. `userData` adds the
 *     account's other body attributes (`{'is-approver': 'true'}` is
 *     `data-current-user-is-approver="true"`). `source` runs another
 *     script in place of the test bundle (an older release; no `probe`).
 *     `github` answers a GM request; a throw is a network error.
 * @return {!Loaded}
 */
export function loadScript(options = {}) {
  const {
    url = `${SITE}/posts`,
    userId = 1,
    userName = 'tester',
    userData = {},
    title = 'Danbooru',
    body,
    indexedDB = new IDBFactory(),
    phone = false,
    reducedMotion = false,
    contentType,
    fetch,
    confirm = false,
    prompt = null,
    clipboardFails = false,
    storage,
    gmValues = new Map(),
    github,
    before,
    source = bundleSource(),
  } = options;
  const userAttrs = userId === null ? 'data-current-user-id="null"' :
      `data-current-user-id="${userId}" ` +
      `data-current-user-name="${userName}"` +
      Object.entries(userData)
          .map(([name, value]) => ` data-current-user-${name}="${value}"`)
          .join('');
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
  openWindows.add(window);

  /** @type {!Loaded} */
  const loaded = {
    window,
    document: window.document,
    probe: null,
    warnings,
    requests: [],
    gmRequests: [],
    gmValues,
    dialogs: [],
    navigations: [],
    opened: [],
    blobs: [],
    clipboard: {text: ''},
    $: (selector) => window.document.querySelector(selector),
    $$: (selector) => [...window.document.querySelectorAll(selector)],
    close() {
      openWindows.delete(window);
      window.close();
    },
  };

  window.indexedDB = indexedDB;
  window.IDBKeyRange = IDBKeyRange;
  // What the browsers have and jsdom lacks: Web Crypto's subtle, the
  // (de)compression streams and the text codecs (sync, feature E).
  Object.defineProperty(window, 'crypto', {value: webcrypto,
    configurable: true});
  Object.assign(window, {CompressionStream, DecompressionStream,
    TextEncoder, TextDecoder});
  window.matchMedia = (query) => ({
    media: query,
    matches: (phone && query.includes('max-width: 660px')) ||
        (reducedMotion && query.includes('prefers-reduced-motion')),
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
  window.fetch = async (input, init) => {
    const href = String(input);
    loaded.requests.push(href);
    if (!fetch) throw new Error('network is disabled in tests');
    return fetch(href, init);
  };
  // The manager's storage: values copied in and out, as a manager keeps
  // them (JSON), and shared by the loads given the same Map.
  window.GM_getValue = (key, fallback) => gmValues.has(key) ?
    JSON.parse(gmValues.get(key)) : fallback;
  window.GM_setValue = (key, value) => {
    gmValues.set(key, JSON.stringify(value));
  };
  window.GM_deleteValue = (key) => {
    gmValues.delete(key);
  };
  window.GM_xmlhttpRequest = (details) => {
    const request = {
      method: details.method ?? 'GET',
      url: String(details.url),
      headers: {...details.headers},
      data: details.data,
      nocache: Boolean(details.nocache),
      anonymous: Boolean(details.anonymous),
      redirect: details.redirect,
    };
    loaded.gmRequests.push(request);
    let aborted = false;
    (async () => {
      if (!github) throw new Error('network is disabled in tests');
      return github(request);
    })().then((answer) => {
      if (aborted) return;
      const body = answer.body ?? '';
      details.onload?.({
        status: answer.status ?? 200,
        responseText: typeof body === 'string' ? body : JSON.stringify(body),
        responseHeaders: Object.entries(answer.headers ?? {})
            .map(([name, value]) => `${name}: ${value}\r\n`).join(''),
        // Where a manager that followed a redirect ended up.
        finalUrl: answer.finalUrl ?? request.url,
      });
    }, () => {
      if (!aborted) details.onerror?.({error: 'network'});
    });
    return {abort: () => {
      aborted = true;
    }};
  };
  window.confirm = (message) => {
    loaded.dialogs.push({type: 'confirm', message: String(message)});
    return typeof confirm === 'function' ? confirm(message) : confirm;
  };
  // The script's own question window (ui/confirm.ts) is answered the
  // same way, as it opens.
  if (confirm !== 'manual') {
    new window.MutationObserver(() => {
      for (const form of window.document.querySelectorAll(
          '.pfp-confirm:not([data-answered])')) {
        form.dataset.answered = '';
        const message = form.querySelector('.pfp-confirm-text').textContent;
        loaded.dialogs.push({type: 'confirm', message});
        const yes = typeof confirm === 'function' ?
          confirm(message) : confirm;
        const buttons = form.querySelectorAll('.pfp-dialog-buttons button');
        buttons[yes ? 0 : buttons.length - 1].click();
      }
    }).observe(window.document, {childList: true, subtree: true});
  }
  window.prompt = (message) => {
    loaded.dialogs.push({type: 'prompt', message: String(message)});
    return typeof prompt === 'function' ? prompt(message) : prompt;
  };
  window.open = (href, target, features) => {
    loaded.opened.push({url: String(href), target, features});
    return null;
  };
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: {
      async writeText(text) {
        if (clipboardFails) throw new Error('Write permission denied.');
        loaded.clipboard.text = String(text);
      },
      async readText() {
        return loaded.clipboard.text;
      },
    },
  });
  if (storage) {
    let persisted = storage.persisted;
    Object.defineProperty(window.navigator, 'storage', {
      configurable: true,
      value: {
        persisted: async () => persisted,
        async persist() {
          if (storage.grant === 'throw') throw new Error('persist failed');
          persisted = persisted || Boolean(storage.grant);
          return persisted;
        },
      },
    });
  }
  window.URL.createObjectURL = (blob) => {
    loaded.blobs.push(blob);
    return `blob:${SITE}/${loaded.blobs.length}`;
  };
  window.URL.revokeObjectURL = () => {};
  if (contentType) {
    Object.defineProperty(window.document, 'contentType', {
      configurable: true,
      get: () => contentType,
    });
  }
  // The proxy's own target is a blank object: Location's members are
  // non-configurable, and a proxy may not answer differently for those.
  const realLocation = window.location;
  window.pfpLocation = new Proxy({}, {
    get(blank, prop) {
      if (prop === 'replace' || prop === 'assign') {
        return (href) => loaded.navigations.push({
          method: prop,
          url: new URL(String(href), realLocation.href).href,
        });
      }
      const value = Reflect.get(realLocation, prop, realLocation);
      return typeof value === 'function' ? value.bind(realLocation) : value;
    },
  });
  if (before) before(window);
  window.eval('(function(location) {\n' + source +
      '\n}).call(window, window.pfpLocation);');
  loaded.probe = window.pfpProbe;
  return loaded;
}

/**
 * What loadScript returns.
 * @typedef {{
 *   window: !Window, document: !Document,
 *   probe: function(string): *,
 *   warnings: !Array<string>, requests: !Array<string>,
 *   gmRequests: !Array<!GmRequest>, gmValues: !Map<string, string>,
 *   dialogs: !Array<{type: string, message: string}>,
 *   navigations: !Array<{method: string, url: string}>,
 *   opened: !Array<{url: string, target: string, features: string}>,
 *   blobs: !Array<!Blob>, clipboard: {text: string},
 *   $: function(string): ?Element,
 *   $$: function(string): !Array<!Element>,
 *   close: function(): void,
 * }} Loaded
 */

/**
 * A GM_xmlhttpRequest as the harness records it.
 * @typedef {{method: string, url: string, headers: !Object<string, string>,
 *     data: (string|undefined), nocache: boolean, anonymous: boolean}}
 *     GmRequest
 */

/**
 * The answer a `github` function gives: `body` is text or JSON.
 * @typedef {{status?: number, body?: *, headers?: !Object<string, string>}}
 *     GmAnswer
 */

/**
 * A pages record with every field, for seeding. `url` may be a path; it
 * goes through the script's own sanitizeUrl, as everything stored does.
 * @param {function(string): *} probe
 * @param {!Object} fields Any record fields; `url` is required.
 * @param {number=} index Spaces sortOrder and the times when not given,
 *     and names the default id (`seed-0000`): a second seed() into the
 *     same database must give its records ids of their own.
 * @return {!Object}
 */
export function makeRecord(probe, fields, index = 0) {
  const checked = probe('sanitizeUrl')(new URL(fields.url, SITE).href);
  if (!checked.ok) {
    throw new Error(`makeRecord: ${fields.url} is refused (${checked.reason})`);
  }
  const time = BASE_TIME + index * 1000;
  const record = {
    id: `seed-${String(index).padStart(4, '0')}`,
    userId: 1,
    title: `Page ${index}`,
    memo: '',
    sortOrder: index * 1000,
    pinned: false,
    createdAt: time,
    updatedAt: time,
    deletedAt: null,
    ...fields,
    url: checked.url,
  };
  record.type = probe('classify')(record.url);
  return record;
}

/**
 * Writes records straight into the script's database, as they would be
 * stored, bypassing the save functions.
 * @param {!Loaded} loaded
 * @param {!Array<!Object>} fields makeRecord fields, one per record.
 * @return {!Promise<!Array<!Object>>} The records written.
 */
export async function seed(loaded, fields) {
  const {probe} = loaded;
  const records = fields.map((each, i) => makeRecord(probe, each, i));
  const requestToPromise = probe('requestToPromise');
  await probe('withStore')('pages', 'readwrite', async (store) => {
    for (const record of records) await requestToPromise(store.put(record));
  });
  return records;
}

/**
 * A database holding `fields` (see makeRecord), for a page that must find
 * them already stored when it loads. It is written by the script itself,
 * loaded once on a blank page.
 * @param {!Array<!Object>} fields
 * @return {!Promise<!IDBFactory>} Pass as loadScript's `indexedDB`.
 */
export async function seededDatabase(fields) {
  const indexedDB = new IDBFactory();
  const seeder = loadScript({url: `${SITE}/static/blank`, indexedDB});
  await seed(seeder, fields);
  seeder.close();
  return indexedDB;
}

/**
 * Every record of the account, in sortOrder, copied into the test realm.
 * @param {!Loaded} loaded
 * @param {number=} userId
 * @return {!Promise<!Array<!Object>>}
 */
export async function storedRecords(loaded, userId = 1) {
  const records = await loaded.probe('listAllRecords')(userId);
  return plain(records).sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * Writes a page_state row for each page id (feature B), as the daily
 * checks would.
 * @param {!Loaded} loaded
 * @param {!Array<string>} ids
 * @param {!Object=} fields The rest of each row.
 */
export async function putPageState(loaded, ids, fields = {}) {
  const requestToPromise = loaded.probe('requestToPromise');
  await loaded.probe('withStore')('page_state', 'readwrite', (store) =>
    Promise.all(ids.map((id) =>
      requestToPromise(store.put({userId: 1, ...fields, id})))));
}

/**
 * The page ids that have a page_state row, sorted.
 * @param {!Loaded} loaded
 * @return {!Promise<!Array<string>>}
 */
export async function pageStateIds(loaded) {
  const requestToPromise = loaded.probe('requestToPromise');
  const keys = await loaded.probe('withStore')('page_state', 'readonly',
      (store) => requestToPromise(store.getAllKeys()));
  return plain(keys).sort();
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
 * Waits until `check` returns something truthy, for code that runs after
 * the page's DOMContentLoaded or an IndexedDB round trip. The check may be
 * async, e.g. one that reads storedRecords.
 * @param {function(): (*|!Promise<*>)} check
 * @param {number=} timeoutMs
 * @return {!Promise<void>}
 */
export async function waitFor(check, timeoutMs = 2000) {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor: timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/**
 * Lets pending IndexedDB requests, promises and zero-delay timers run.
 * @param {number=} rounds
 * @return {!Promise<void>}
 */
export async function settle(rounds = 10) {
  for (let i = 0; i < rounds; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/**
 * Waits for the page's DOMContentLoaded, when init() runs.
 * @param {!Loaded} loaded
 * @return {!Promise<void>}
 */
export async function pageReady(loaded) {
  await waitFor(() => loaded.document.readyState !== 'loading');
  await settle();
}

/**
 * Dispatches a keydown (bubbling, cancelable) like a real key press.
 * @param {!Loaded} loaded
 * @param {string} code e.g. 'KeyB', 'Escape', 'ArrowDown'.
 * @param {{key?: string, shiftKey?: boolean, ctrlKey?: boolean,
 *     altKey?: boolean, metaKey?: boolean, repeat?: boolean,
 *     isComposing?: boolean, target?: !EventTarget}=} init
 * @return {!KeyboardEvent} The event, to check defaultPrevented.
 */
export function press(loaded, code, init = {}) {
  const {target = loaded.document.activeElement || loaded.document.body,
    ...rest} = init;
  const key = rest.key ?? (code.startsWith('Key') ?
      (rest.shiftKey ? code.slice(3) : code.slice(3).toLowerCase()) : code);
  const event = new loaded.window.KeyboardEvent('keydown', {
    bubbles: true, cancelable: true, code, ...rest, key,
  });
  target.dispatchEvent(event);
  return event;
}

/**
 * Dispatches a pointer event. jsdom has no PointerEvent, so this is a
 * MouseEvent carrying `pointerId` and `pointerType`.
 * @param {!Loaded} loaded
 * @param {string} type e.g. 'pointerdown'.
 * @param {!EventTarget} target
 * @param {!Object=} init MouseEvent fields plus pointerType (default
 *     'mouse') and pointerId (default 1).
 * @return {!MouseEvent}
 */
export function pointer(loaded, type, target, init = {}) {
  const {pointerType = 'mouse', pointerId = 1, ...rest} = init;
  const event = new loaded.window.MouseEvent(type, {
    bubbles: true, cancelable: true, button: 0, ...rest,
  });
  Object.defineProperty(event, 'pointerType', {value: pointerType});
  Object.defineProperty(event, 'pointerId', {value: pointerId});
  target.dispatchEvent(event);
  return event;
}

/**
 * jsdom's Blob has no text(); this reads it with the window's FileReader.
 * @param {!Loaded} loaded
 * @param {!Blob} blob
 * @return {!Promise<string>}
 */
export function blobText(loaded, blob) {
  return new Promise((resolve, reject) => {
    const reader = new loaded.window.FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}
