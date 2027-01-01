/**
 * @fileoverview Shared set-up for the userscript checks: serves the saved
 * post page as danbooru.donmai.us/posts/1, stands in for the GM_* functions
 * and for the backend, and records DMail requests to Danbooru.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'HighlightImportantTags.user.js'), 'utf8');
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures', 'post-1.html'), 'utf8');
const NOT_FOUND = fs.readFileSync(path.join(__dirname, 'fixtures', 'not-found.html'), 'utf8');
/**
 * Danbooru's stylesheet, saved locally. Headless Chromium often gets
 * Cloudflare's challenge instead of the file, so pass a copy to see the real
 * layout in screenshots. The checks pass without it.
 */
const CSS = process.env.HIT_DANBOORU_CSS && fs.readFileSync(process.env.HIT_DANBOORU_CSS, 'utf8');
const SHOTS = process.env.HIT_SCREENSHOTS;

const NOW_S = Math.floor(Date.now() / 1000);

/**
 * A backend that keeps the post's marks in the page and applies writes
 * without checking rules; tests queue `forced` answers for refusals
 * ({route, status, body}, or {route, timeout: true} for no answer) and set
 * `delayMs` for a slow server.
 * Runs in the page.
 */
function fakeBackend({state, store, answer, admin, history}) {
  const api = 'https://hit-api.akaringop.workers.dev';
  const backend = {
    state,
    calls: [],
    forced: [],
    validToken: 'tok-1',
    delayMs: 5,
    verifyAnswers: [],
    history,
    /** Answers to admin routes, by "METHOD /v1/admin/...": one, or a queue. */
    admin,
  };
  window.__backend = backend;
  window.__gm = {store: {...store}};
  window.GM_getValue = (k, d) => (k in window.__gm.store ? window.__gm.store[k] : d);
  window.GM_setValue = (k, v) => {
    window.__gm.store[k] = v;
  };
  window.GM_deleteValue = k => {
    delete window.__gm.store[k];
  };
  const reply = (status, body) => ({status, body});
  function route(method, p, body, auth) {
    const forced = backend.forced.findIndex(f => f.route === `${method} ${p}`);
    if (forced >= 0) return backend.forced.splice(forced, 1)[0];
    const viewer = Number(document.body.dataset.currentUserId);
    if (method === 'GET' && p === '/v1/posts/1') return answer ?? reply(200, backend.state);
    if (method === 'GET' && p === '/v1/posts/1/history') return reply(200, backend.history);
    if (p.startsWith('/v1/admin/')) {
      if (auth !== `Bearer ${backend.validToken}`) return reply(401, {error: 'unauthorized'});
      const answer = backend.admin[`${method} ${p}`];
      const next = Array.isArray(answer) ? answer.shift() : answer;
      return next ?? reply(404, {error: 'not_found'});
    }
    if (p === '/v1/auth/challenge') return reply(200, {challenge: 'c-123'});
    if (p === '/v1/auth/verify') {
      return (
        backend.verifyAnswers.shift() ??
        reply(200, {ok: true, token: 'tok-1', role: 'user', expires_at: Math.floor(Date.now() / 1000) + 86400})
      );
    }
    if (method === 'POST' && p === '/v1/posts/1/tags') {
      if (auth !== `Bearer ${backend.validToken}`) {
        return reply(401, {error: 'unauthorized', message: 'Verify your account first.', state: backend.state});
      }
      let tags = backend.state.tags;
      const now = Math.floor(Date.now() / 1000);
      if (body.op === 'add') {
        if (body.replace) tags = tags.filter(m => m.tag !== body.replace);
        tags = [...tags, {tag: body.tag, slot: body.slot, user_id: viewer, created_at: now}];
      } else if (body.op === 'remove') {
        tags = tags.filter(m => m.tag !== body.tag);
      } else {
        tags = tags.map(m => (m.tag === body.tag ? {...m, slot: body.slot, user_id: viewer} : m));
      }
      backend.state = {...backend.state, tags};
      return reply(200, backend.state);
    }
    return reply(404, {error: 'not_found'});
  }
  window.GM_xmlhttpRequest = req => {
    const p = req.url.replace(api, '');
    const body = req.data ? JSON.parse(req.data) : null;
    const auth = req.headers?.Authorization;
    backend.calls.push({method: req.method, path: p, body, auth, timeout: req.timeout, anonymous: req.anonymous});
    setTimeout(() => {
      const res = route(req.method, p, body, auth);
      if (res === 'timeout' || res.timeout) return req.ontimeout?.();
      if (res === 'error') return req.onerror?.();
      req.onload({status: res.status, responseText: JSON.stringify(res.body)});
    }, backend.delayMs);
  };
}

/**
 * Opens the post page and runs the script.
 * @param {import('playwright').Browser} browser
 * @param {object} opts
 * @param {object} [opts.state] The post's marks on the backend.
 * @param {*} [opts.answer] Replaces the answer to the first read:
 *     {status, body}, 'timeout' or 'error'.
 * @param {string} [opts.viewer] data-current-user-id; '1' is the uploader.
 * @param {string} [opts.theme]
 * @param {object} [opts.store] GM storage to start with.
 * @param {boolean} [opts.groupingTags] Add GroupingTags-style circles first.
 * @param {object} [opts.viewport]
 * @param {boolean} [opts.mobile] A touch phone: no hover.
 * @param {number} [opts.sidebarWidth] Fix the sidebar's width in px, as
 *     Danbooru's stylesheet does on desktops (245px from 1080px up).
 * @param {string} [opts.path] '/posts/1' (default) or '/important_tags'.
 * @param {object} [opts.admin] Answers to admin routes, see fakeBackend.
 * @param {Array} [opts.history] The post's merged history.
 * @param {function(object): object} [opts.dmailCreate] Answers the DMail
 *     POST; gets the parsed body, returns {status, body}.
 */
async function openPost(browser, opts) {
  const context = await browser.newContext({
    viewport: opts.viewport ?? {width: 1280, height: 900},
    ...(opts.mobile ? {isMobile: true, hasTouch: true} : {}),
    ...(opts.locale ? {locale: opts.locale} : {}),
  });
  const page = await context.newPage();
  const errors = [];
  const dmails = {created: [], deleted: [], csrf: []};
  const users = {asked: []};
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('https://danbooru.donmai.us/posts/1', route =>
    route.fulfill({contentType: 'text/html', body: FIXTURE}),
  );
  await page.route('https://danbooru.donmai.us/important_tags', route =>
    route.fulfill({status: 404, contentType: 'text/html', body: NOT_FOUND}),
  );
  if (CSS) {
    await page.route('https://danbooru.donmai.us/packs/css/**', route =>
      route.fulfill({contentType: 'text/css', body: CSS}),
    );
  }
  // Danbooru's user search: `opts.users` are the users it knows, or a
  // function that answers a request itself.
  await page.route('https://danbooru.donmai.us/users.json?**', route => {
    const query = Object.fromEntries(new URL(route.request().url()).searchParams);
    users.asked.push(query);
    if (typeof opts.users === 'function') return route.fulfill(opts.users(query));
    const ids = (query['search[id]'] ?? '').split(',').map(Number);
    const only = (query.only ?? '').split(',');
    const found = (opts.users ?? [])
      .filter(u => ids.includes(u.id))
      .slice(0, Number(query.limit ?? 20))
      .map(u => Object.fromEntries(Object.entries(u).filter(([k]) => only.includes(k))));
    return route.fulfill({contentType: 'application/json', body: JSON.stringify(found)});
  });
  await page.route('https://danbooru.donmai.us/dmails.json', route => {
    const body = JSON.parse(route.request().postData());
    dmails.created.push(body);
    dmails.csrf.push(route.request().headers()['x-csrf-token']);
    const res = opts.dmailCreate?.(body) ?? {
      status: 201,
      body: {id: 900, key: 'key-900', ...body.dmail, from_id: Number(opts.viewer)},
    };
    return route.fulfill({status: res.status, contentType: 'application/json', body: JSON.stringify(res.body)});
  });
  await page.route('https://danbooru.donmai.us/dmails/*.json', route => {
    dmails.deleted.push({url: route.request().url(), method: route.request().method(), body: route.request().postData()});
    return route.fulfill({status: 204, body: ''});
  });
  await page.addInitScript(fakeBackend, {
    state: opts.state ?? {post_id: 1, tags: [], limits: {uploader: 3, community: 7}},
    store: opts.store ?? {},
    answer: opts.answer ?? null,
    admin: opts.admin ?? {},
    history: opts.history ?? [],
  });
  await page.goto(`https://danbooru.donmai.us${opts.path ?? '/posts/1'}`, {waitUntil: 'domcontentloaded'});
  await page.evaluate(
    ({viewer, theme, sidebarWidth}) => {
      if (sidebarWidth) {
        const sidebar = document.getElementById('sidebar');
        sidebar.style.width = `${sidebarWidth}px`;
        sidebar.style.minWidth = `${sidebarWidth}px`;
        sidebar.style.maxWidth = `${sidebarWidth}px`;
      }
      if (viewer) document.body.dataset.currentUserId = viewer;
      if (theme) document.body.dataset.currentUserTheme = theme;
      const meta = document.createElement('meta');
      meta.name = 'csrf-token';
      meta.content = 'test-csrf';
      document.head.append(meta);
    },
    {viewer: opts.viewer, theme: opts.theme, sidebarWidth: opts.sidebarWidth},
  );
  if (opts.groupingTags) {
    await page.evaluate(() => {
      for (const li of document.querySelectorAll('#tag-list li[data-tag-name]')) {
        li.style.position = 'relative';
        li.style.paddingLeft = '20px';
        const dot = document.createElement('div');
        dot.className = 'grouping-tags-indicator';
        Object.assign(dot.style, {
          position: 'absolute', left: '0', top: '50%', transform: 'translateY(-50%)',
          width: '12px', height: '12px', borderRadius: '50%', background: 'hsl(200, 65%, 55%)',
        });
        li.prepend(dot);
      }
    });
  }
  // Row sizes before the script, to check that it moves nothing.
  await page.evaluate(() => {
    window.__rowsBefore = !document.getElementById('tag-list') ? [] : [...document.querySelectorAll('#tag-list li[data-tag-name]')].map(li => {
      const r = li.getBoundingClientRect();
      return [li.dataset.tagName, Math.round(r.width), Math.round(r.height)];
    });
  });
  await page.addScriptTag({content: SCRIPT});
  await page.waitForTimeout(100);
  return {page, context, errors, dmails, users};
}

/** [tag, kind, tooltip] for every highlighted row, in page order. */
function marked(page) {
  return page.$$eval('#tag-list li[data-tag-name]', lis =>
    lis
      .filter(li => li.classList.contains('hit-uploader') || li.classList.contains('hit-community'))
      .map(li => [
        li.dataset.tagName,
        li.classList.contains('hit-uploader') ? 'uploader' : 'community',
        li.querySelector('.hit-icon')?.title,
      ]),
  );
}

/** Rows whose size changed since before the script ran. */
function movedRows(page) {
  return page.evaluate(() => {
    const now = new Map(
      [...document.querySelectorAll('#tag-list li[data-tag-name]')].map(li => {
        const r = li.getBoundingClientRect();
        return [li.dataset.tagName, [Math.round(r.width), Math.round(r.height)]];
      }),
    );
    return window.__rowsBefore.filter(([tag, w, h]) => now.get(tag)?.[0] !== w || now.get(tag)?.[1] !== h);
  });
}

/** Presses "Mark tags" unless it is on already. */
async function markTags(page) {
  if ((await page.textContent('#tag-list .hit-mode')) === 'Done') return;
  await page.click('#tag-list .hit-mode');
  await page.waitForTimeout(200);
}

/**
 * Saves a screenshot of one element when HIT_SCREENSHOTS is set. In a phone
 * context, take it last: after any screenshot, Chromium stops matching
 * (hover: none) for the rest of the page's life.
 */
async function shot(page, name, selector = '#tag-list') {
  if (!SHOTS) return;
  const box = await page.locator(selector).boundingBox();
  // boundingBox() is relative to the viewport, a full-page clip to the document.
  const [x, y] = await page.evaluate(() => [scrollX, scrollY]);
  const clip = {...box, x: box.x + x, y: box.y + y};
  await page.screenshot({path: path.join(SHOTS, `${name}.png`), clip, fullPage: true});
}

module.exports = {SCRIPT, FIXTURE, NOW_S, openPost, marked, markTags, movedRows, shot};
