/**
 * @fileoverview Phase 2 checks: the userscript against a saved Danbooru post
 * page, with the GM_* functions and the backend replaced by stand-ins.
 *
 * Run from the repository root:
 *   node --test HighlightImportantTags/test/*.test.cjs
 * Needs Playwright with Chromium (preinstalled in the cloud sessions).
 */

const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const ROOT = path.join(__dirname, '..');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'HighlightImportantTags.user.js'), 'utf8');
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures', 'post-1.html'), 'utf8');
const SHOTS = process.env.HIT_SCREENSHOTS;
/**
 * Danbooru's stylesheet, saved locally. Headless Chromium often gets
 * Cloudflare's challenge instead of the file, so pass a copy to see the
 * real layout in screenshots. The checks pass without it.
 */
const CSS = process.env.HIT_DANBOORU_CSS && fs.readFileSync(process.env.HIT_DANBOORU_CSS, 'utf8');

const NOW = 1_800_000_000;
const STATE = {
  post_id: 1,
  tags: [
    {tag: 'kousaka_tamaki', slot: 'uploader', user_id: 1, created_at: NOW},
    {tag: 'cat_ears', slot: 'uploader', user_id: 1, created_at: NOW},
    {tag: 'gone_from_post', slot: 'uploader', user_id: 1, created_at: NOW},
    {tag: '1girl', slot: 'community', user_id: 482113, created_at: NOW},
    {tag: 'school_uniform', slot: 'community', user_id: 730921, created_at: NOW},
  ],
  limits: {uploader: 3, community: 7},
};

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

/**
 * Opens the fixture as danbooru.donmai.us/posts/1 and runs the script.
 * @param {object} opts
 * @param {object|null} opts.answer What the backend says: {status, body},
 *     'timeout' or 'error'.
 * @param {string} [opts.viewer] data-current-user-id.
 * @param {string} [opts.theme] data-current-user-theme.
 * @param {object} [opts.store] Initial GM_getValue store.
 * @param {boolean} [opts.groupingTags] Add GroupingTags-style circles first.
 * @param {object} [opts.viewport]
 */
async function open(opts) {
  const context = await browser.newContext({viewport: opts.viewport ?? {width: 1280, height: 900}});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('https://danbooru.donmai.us/posts/1', route =>
    route.fulfill({contentType: 'text/html', body: FIXTURE}),
  );
  if (CSS) {
    await page.route('https://danbooru.donmai.us/packs/css/**', route =>
      route.fulfill({contentType: 'text/css', body: CSS}),
    );
  }
  await page.addInitScript(
    ({answer, store}) => {
      window.__gm = {calls: [], store: {...store}};
      window.GM_getValue = (k, d) => (k in window.__gm.store ? window.__gm.store[k] : d);
      window.GM_setValue = (k, v) => {
        window.__gm.store[k] = v;
      };
      window.GM_xmlhttpRequest = req => {
        window.__gm.calls.push({method: req.method, url: req.url, timeout: req.timeout});
        setTimeout(() => {
          if (answer === 'timeout') return req.ontimeout?.();
          if (answer === 'error') return req.onerror?.();
          req.onload({status: answer.status, responseText: JSON.stringify(answer.body)});
        }, 10);
      };
    },
    {answer: opts.answer, store: opts.store ?? {}},
  );
  await page.goto('https://danbooru.donmai.us/posts/1', {waitUntil: 'domcontentloaded'});
  await page.evaluate(
    ({viewer, theme}) => {
      if (viewer) document.body.dataset.currentUserId = viewer;
      if (theme) document.body.dataset.currentUserTheme = theme;
    },
    {viewer: opts.viewer, theme: opts.theme},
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
  await page.addScriptTag({content: SCRIPT});
  await page.waitForTimeout(150);
  return {page, context, errors};
}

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

async function shot(page, name) {
  if (!SHOTS) return;
  await page.locator('#tag-list').screenshot({path: path.join(SHOTS, `${name}.png`)});
}

test('asks the backend once, by absolute URL, with a timeout', async () => {
  const {page, context, errors} = await open({answer: {status: 200, body: STATE}});
  const calls = await page.evaluate(() => window.__gm.calls);
  assert.deepEqual(calls, [
    {method: 'GET', url: 'https://hit-api.akaringop.workers.dev/v1/posts/1', timeout: 8000},
  ]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('highlights marked tags that are on the post, with their kind and tooltip', async () => {
  const {page, context} = await open({answer: {status: 200, body: STATE}});
  assert.deepEqual(await marked(page), [
    ['kousaka_tamaki', 'uploader', 'Important tag · chosen by the uploader · only the uploader can change it'],
    ['1girl', 'community', 'Important tag · added by user #482113 on 2027-01-15'],
    ['cat_ears', 'uploader', 'Important tag · chosen by the uploader · only the uploader can change it'],
    ['school_uniform', 'community', 'Important tag · added by user #730921 on 2027-01-15'],
  ]);
  assert.equal(await page.$('.hit-asleep'), null, 'anonymous viewers see no asleep notice');
  await shot(page, 'light');
  await context.close();
});

test('tells the uploader, and only the uploader, about asleep uploader marks', async () => {
  const uploader = await open({answer: {status: 200, body: STATE}, viewer: '1'});
  assert.equal(
    await uploader.page.textContent('.hit-asleep'),
    'Your important tags that are not on this post now: gone_from_post',
  );
  await uploader.context.close();

  const other = await open({answer: {status: 200, body: STATE}, viewer: '482113'});
  assert.equal(await other.page.$('.hit-asleep'), null);
  await other.context.close();
});

test('draws nothing and backs off for ten minutes when the backend fails', async () => {
  for (const answer of ['timeout', 'error', {status: 502, body: {error: 'x'}}, {status: 200, body: {nope: 1}}]) {
    const {page, context, errors} = await open({answer});
    assert.deepEqual(await marked(page), [], JSON.stringify(answer));
    assert.equal(await page.$('style'), null);
    const until = await page.evaluate(() => window.__gm.store['hit.backoffUntil']);
    const wait = until - (await page.evaluate(() => Date.now()));
    assert.ok(wait > 9.9 * 60e3 && wait <= 10 * 60e3, `${JSON.stringify(answer)}: ${wait}`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('does not ask while backing off', async () => {
  const {page, context} = await open({
    answer: {status: 200, body: STATE},
    store: {'hit.backoffUntil': Date.now() + 60e3},
  });
  assert.deepEqual(await page.evaluate(() => window.__gm.calls), []);
  assert.deepEqual(await marked(page), []);
  await context.close();
});

test('uses darker colours in the dark theme', async () => {
  const bg = async theme => {
    const {page, context} = await open({answer: {status: 200, body: STATE}, theme});
    const color = await page.$eval('li.hit-community', li => getComputedStyle(li).backgroundColor);
    await shot(page, theme);
    await context.close();
    return color;
  };
  const light = await bg('light');
  const dark = await bg('dark');
  assert.notEqual(light, dark);
});

test('keeps clear of GroupingTags circles, on a phone too', async () => {
  const {page, context} = await open({
    answer: {status: 200, body: STATE},
    groupingTags: true,
    viewport: {width: 390, height: 844},
  });
  const overlap = await page.$$eval('li.hit-community, li.hit-uploader', lis =>
    lis.some(li => {
      const a = li.querySelector('.grouping-tags-indicator').getBoundingClientRect();
      const b = li.querySelector('.hit-icon').getBoundingClientRect();
      return a.right > b.left && b.right > a.left;
    }),
  );
  assert.equal(overlap, false);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  assert.equal(sideways, false);
  await shot(page, 'phone-grouping-tags');
  await context.close();
});

test('stays out of pages that are not a post', async () => {
  const {page, context} = await open({answer: {status: 200, body: STATE}, viewer: '1'});
  await context.close();
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.route('https://danbooru.donmai.us/posts/1', route =>
    route.fulfill({contentType: 'text/html', body: FIXTURE.replace('data-post-id="1"', '')}),
  );
  await p.addInitScript(() => {
    window.__calls = 0;
    window.GM_getValue = (k, d) => d;
    window.GM_setValue = () => {};
    window.GM_xmlhttpRequest = () => window.__calls++;
  });
  await p.goto('https://danbooru.donmai.us/posts/1', {waitUntil: 'domcontentloaded'});
  await p.addScriptTag({content: SCRIPT});
  assert.equal(await p.evaluate(() => window.__calls), 0);
  await ctx.close();
  void page;
});
