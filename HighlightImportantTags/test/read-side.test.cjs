/**
 * @fileoverview Phase 2 checks: what the userscript draws, for each viewer.
 *
 * Run from the repository root:
 *   node --test HighlightImportantTags/test/*.test.cjs
 * Needs Playwright with Chromium (preinstalled in the cloud sessions).
 */

const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {FIXTURE, SCRIPT, openPost, marked, shot} = require('./harness.cjs');

const T = 1_800_000_000;
const STATE = {
  post_id: 1,
  tags: [
    {tag: 'kousaka_tamaki', slot: 'uploader', user_id: 1, created_at: T},
    {tag: 'cat_ears', slot: 'uploader', user_id: 1, created_at: T},
    {tag: 'gone_from_post', slot: 'uploader', user_id: 1, created_at: T},
    {tag: '1girl', slot: 'community', user_id: 482113, created_at: T},
    {tag: 'school_uniform', slot: 'community', user_id: 730921, created_at: T},
  ],
  limits: {uploader: 3, community: 7},
};
const LOCKED = 'Important tag · chosen by the uploader · only the uploader can change it';

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

test('asks the backend once, by absolute URL, with a timeout', async () => {
  const {page, context, errors} = await openPost(browser, {state: STATE});
  const calls = await page.evaluate(() => window.__backend.calls);
  assert.deepEqual(calls.map(c => [c.method, c.path, c.timeout]), [['GET', '/v1/posts/1', 8000]]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('shows marked tags on the post, with their kind and tooltip, read-only when logged out', async () => {
  const {page, context} = await openPost(browser, {state: STATE});
  assert.deepEqual(await marked(page), [
    ['kousaka_tamaki', 'uploader', LOCKED],
    ['1girl', 'community', 'Important tag · added by user #482113 on 2027-01-15'],
    ['cat_ears', 'uploader', LOCKED],
    ['school_uniform', 'community', 'Important tag · added by user #730921 on 2027-01-15'],
  ]);
  assert.equal(await page.$('#tag-list button'), null, 'no buttons for anonymous viewers');
  assert.equal(await page.$('.hit-asleep'), null);
  await shot(page, 'light');
  await context.close();
});

test('tells the uploader, and only the uploader, about asleep uploader marks', async () => {
  const uploader = await openPost(browser, {state: STATE, viewer: '1'});
  assert.match(
    await uploader.page.textContent('.hit-asleep'),
    /^Your important tags that are not on this post now:gone_from_postRelease$/,
  );
  await uploader.context.close();

  const other = await openPost(browser, {state: STATE, viewer: '482113'});
  assert.equal(await other.page.$('.hit-asleep'), null);
  await other.context.close();
});

test('draws nothing and backs off for ten minutes when the backend fails', async () => {
  for (const answer of ['timeout', 'error', {status: 502, body: {error: 'x'}}, {status: 200, body: {nope: 1}}]) {
    const {page, context, errors} = await openPost(browser, {state: STATE, answer, viewer: '20'});
    assert.deepEqual(await marked(page), [], JSON.stringify(answer));
    assert.equal(await page.$('#tag-list button'), null);
    const until = await page.evaluate(() => window.__gm.store['hit.backoffUntil']);
    const wait = until - (await page.evaluate(() => Date.now()));
    assert.ok(wait > 9.9 * 60e3 && wait <= 10 * 60e3, `${JSON.stringify(answer)}: ${wait}`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('does not ask while backing off', async () => {
  const {page, context} = await openPost(browser, {
    state: STATE,
    store: {'hit.backoffUntil': Date.now() + 60e3},
  });
  assert.deepEqual(await page.evaluate(() => window.__backend.calls), []);
  assert.deepEqual(await marked(page), []);
  await context.close();
});

test('uses darker colours in the dark theme', async () => {
  const bg = async theme => {
    const {page, context} = await openPost(browser, {state: STATE, theme});
    const color = await page.$eval('li.hit-community', li => getComputedStyle(li).backgroundColor);
    await shot(page, theme);
    await context.close();
    return color;
  };
  assert.notEqual(await bg('light'), await bg('dark'));
});

test('keeps clear of GroupingTags circles, on a phone too', async () => {
  const {page, context} = await openPost(browser, {
    state: STATE,
    viewer: '20',
    groupingTags: true,
    viewport: {width: 390, height: 844},
  });
  const overlap = await page.$$eval('#tag-list li[data-tag-name]', lis =>
    lis.some(li => {
      const dot = li.querySelector('.grouping-tags-indicator')?.getBoundingClientRect();
      const icon = li.querySelector('.hit-icon')?.getBoundingClientRect();
      return dot && icon && dot.right > icon.left && icon.right > dot.left;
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
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route('https://danbooru.donmai.us/posts/1', route =>
    route.fulfill({contentType: 'text/html', body: FIXTURE.replace('data-post-id="1"', '')}),
  );
  await page.addInitScript(() => {
    window.__calls = 0;
    window.GM_getValue = (k, d) => d;
    window.GM_setValue = () => {};
    window.GM_xmlhttpRequest = () => window.__calls++;
  });
  await page.goto('https://danbooru.donmai.us/posts/1', {waitUntil: 'domcontentloaded'});
  await page.addScriptTag({content: SCRIPT});
  assert.equal(await page.evaluate(() => window.__calls), 0);
  await context.close();
});
