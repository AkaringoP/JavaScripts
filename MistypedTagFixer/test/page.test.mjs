/**
 * @fileoverview Tests of the script on a page: forms that follow
 * Danbooru's markup (danbooru/danbooru at 3315bd4), served for
 * danbooru.donmai.us inside headless Chromium, with no request leaving
 * the machine. Needs Playwright with Chromium; skipped without it. Run
 * with `node --test "MistypedTagFixer/test/*.test.mjs"` from the
 * repository root.
 */

import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {after, before, describe, test} from 'node:test';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const SCRIPT_PATH =
    fileURLToPath(new URL('../MistypedTagFixer.user.js', import.meta.url));
const ORIGIN = 'https://danbooru.donmai.us';
const STORAGE_KEY = 'mtf:v1';
const PENDING_KEY = 'mtf:pending';

let chromium = null;
try {
  ({chromium} = require('playwright'));
} catch (error) {
  // Skipped below.
}

/** posts/partials/show/_edit.html.erb, with the navbar's search form. */
const EDIT_PAGE = `<!doctype html><title>post</title>
<body data-current-user-id="1">
<form id="search-box-form" action="/posts" method="get">
  <input type="text" name="tags" id="tags">
  <input type="submit" id="search-go" value="Go">
</form>
<form id="form" class="simple_form edit_post" action="/posts/123"
    accept-charset="UTF-8" method="post">
  <input type="hidden" name="_method" value="patch">
  <input type="hidden" name="post[old_tag_string]" id="post_old_tag_string"
      value="1girl solo logn_hair">
  <textarea name="post[tag_string]" id="post_tag_string"></textarea>
  <input type="submit" name="commit" value="Submit">
</form>
</body>`;

/** upload_post_component.html.erb. */
const UPLOAD_PAGE = `<!doctype html><title>upload</title>
<body data-current-user-id="1">
<form id="form" class="simple_form new_post upload-form" action="/posts"
    accept-charset="UTF-8" method="post">
  <input type="hidden" name="media_asset_id" value="7">
  <input type="hidden" name="upload_media_asset_id" value="9">
  <textarea name="post[tag_string]" id="post_tag_string"></textarea>
  <input type="submit" name="commit" value="Post">
</form>
</body>`;

/** posts/index.html.erb's quick edit form. */
const INDEX_PAGE = `<!doctype html><title>posts</title>
<body data-current-user-id="1">
<div id="quick-edit-div">
<form id="quick-edit-form" class="simple_form edit_post" action="/posts"
    accept-charset="UTF-8" method="post" data-post-id="123">
  <input type="hidden" name="post[old_tag_string]" id="post_old_tag_string"
      value="1girl solo">
  <textarea name="post[tag_string]" id="post_tag_string"></textarea>
  <input type="submit" name="commit" value="Update">
  <button name="cancel" type="button">Cancel</button>
</form>
</div>
</body>`;

const PAGES = {
  '/posts/123': EDIT_PAGE,
  '/uploads/5': UPLOAD_PAGE,
  '/posts': INDEX_PAGE,
};

const DICT = {
  version: 1,
  typos: {
    logn_hair: {to: 'long_hair', addedAt: 1, uses: 0, lastUsedAt: 0},
  },
  watches: {},
  ignored: {},
};

describe('submit', {skip: !chromium && 'Playwright is not installed'}, () => {
  let browser;

  before(async () => {
    browser = await chromium.launch();
  });

  after(async () => {
    await browser.close();
  });

  /**
   * Opens one of the pages with the script running and a dictionary
   * stored.
   *
   * @param {string} path
   * @param {*} dict What localStorage holds; a string is stored as it is.
   * @return {!Promise<{page: !Object, posted: !Array<string>,
   *     close: function(): !Promise}>} `posted` collects the tag strings
   *     of the forms the page sends.
   */
  async function open(path, dict = DICT) {
    const context = await browser.newContext();
    const posted = [];
    await context.route(`${ORIGIN}/**`, route => {
      const request = route.request();
      if (request.method() !== 'GET') {
        const body = new URLSearchParams(request.postData() ?? '');
        posted.push(body.get('post[tag_string]'));
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><title>saved</title>',
        });
      }
      const url = new URL(request.url());
      const body = url.search ?
        '<!doctype html><title>searched</title>' : PAGES[url.pathname];
      return route.fulfill({contentType: 'text/html', body});
    });
    const page = await context.newPage();
    await page.goto(ORIGIN + path);
    await page.evaluate(([key, value]) => {
      localStorage.setItem(key, value);
    }, [STORAGE_KEY, typeof dict === 'string' ? dict : JSON.stringify(dict)]);
    await page.addScriptTag({path: SCRIPT_PATH});
    return {page, posted, close: () => context.close()};
  }

  /**
   * @param {!Object} page
   * @param {string} title The title of the page to wait for.
   * @return {!Promise<{pending: *, dict: *}>} What the tab's storage
   *     holds once that page is open.
   */
  async function storageAfter(page, title) {
    await page.waitForFunction(wanted => document.title === wanted, title);
    return page.evaluate(([pendingKey, dictKey]) => ({
      pending: JSON.parse(sessionStorage.getItem(pendingKey)),
      dict: JSON.parse(localStorage.getItem(dictKey)),
    }), [PENDING_KEY, STORAGE_KEY]);
  }

  test('an edit is sent corrected, counted and noted', async () => {
    const {page, posted, close} = await open('/posts/123');
    const started = Date.now();
    await page.fill('#post_tag_string',
        '1girl  logn_hair\nblue_eyes char:Chen -solo ');
    await page.click('#form input[type=submit]');
    const {pending, dict} = await storageAfter(page, 'saved');
    assert.deepEqual(posted,
        ['1girl  long_hair\r\nblue_eyes char:Chen -solo ']);
    assert.equal(dict.typos.logn_hair.uses, 1);
    assert.ok(dict.typos.logn_hair.lastUsedAt >= started);
    assert.ok(pending.at >= started && pending.at <= Date.now());
    delete pending.at;
    assert.deepEqual(pending, {
      kind: 'edit',
      postId: 123,
      oldTags: ['1girl', 'solo', 'logn_hair'],
      explicit: ['chen'],
    });
    await close();
  });

  test('an edit with no typo is sent as typed and still noted',
      async () => {
        const {page, posted, close} = await open('/posts/123');
        await page.fill('#post_tag_string', '1girl gen:logn_hair ');
        await page.click('#form input[type=submit]');
        const {pending, dict} = await storageAfter(page, 'saved');
        assert.deepEqual(posted, ['1girl gen:logn_hair ']);
        assert.equal(dict.typos.logn_hair.uses, 0);
        assert.deepEqual(pending.explicit, ['logn_hair']);
        await close();
      });

  test('Ctrl+Enter, as Danbooru sends it, is corrected too', async () => {
    const {page, posted, close} = await open('/posts/123');
    await page.fill('#post_tag_string', 'logn_hair');
    // Shortcuts.submit_form clicks the form's submit button.
    await page.evaluate(() => {
      document.querySelector('#form [type="submit"]').click();
    });
    await storageAfter(page, 'saved');
    assert.deepEqual(posted, ['long_hair']);
    await close();
  });

  test('a submit cancelled and sent again is counted once', async () => {
    const {page, posted, close} = await open('/posts/123');
    // As BottomUpTagRemoval: a capture listener on the form cancels the
    // submit and sends it again later with requestSubmit().
    await page.evaluate(() => {
      const form = document.querySelector('#form');
      let bypass = false;
      form.addEventListener('submit', event => {
        if (bypass) {
          bypass = false;
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        setTimeout(() => {
          bypass = true;
          form.requestSubmit();
        }, 50);
      }, true);
    });
    await page.fill('#post_tag_string', '1girl logn_hair');
    await page.click('#form input[type=submit]');
    const {pending, dict} = await storageAfter(page, 'saved');
    assert.deepEqual(posted, ['1girl long_hair']);
    assert.equal(dict.typos.logn_hair.uses, 1);
    assert.equal(pending.postId, 123);
    await close();
  });

  test('a group is corrected before another script flattens it',
      async () => {
        const {page, posted, close} = await open('/posts/123');
        // As GroupingTags: a capture listener on the form takes the group
        // syntax out and sends the form with form.submit().
        await page.evaluate(() => {
          const form = document.querySelector('#form');
          form.addEventListener('submit', event => {
            event.preventDefault();
            event.stopImmediatePropagation();
            const box = form.querySelector('textarea');
            box.value = box.value
                .replace(/[a-zA-Z0-9_-]+\s*\[|\]/g, ' ')
                .trim().split(/\s+/).join(' ');
            form.submit();
          }, true);
        });
        await page.fill('#post_tag_string',
            'hair[ logn_hair blue_hair ] solo');
        await page.click('#form input[type=submit]');
        await storageAfter(page, 'saved');
        assert.deepEqual(posted, ['long_hair blue_hair solo']);
        await close();
      });

  test('an upload is sent corrected and noted as an upload', async () => {
    const {page, posted, close} = await open('/uploads/5');
    await page.fill('#post_tag_string', 'logn_hair art:someone');
    await page.click('#form input[type=submit]');
    const {pending, dict} = await storageAfter(page, 'saved');
    assert.deepEqual(posted, ['long_hair art:someone']);
    assert.equal(dict.typos.logn_hair.uses, 1);
    delete pending.at;
    assert.deepEqual(pending, {kind: 'upload', explicit: ['someone']});
    await close();
  });

  test('quick edit is corrected before Danbooru reads the box',
      async () => {
        const {page, posted, close} = await open('/posts');
        // As post_mode_menu.js: a click handler delegated on document
        // cancels the click and sends the box's text itself.
        await page.evaluate(() => {
          window.sent = [];
          document.addEventListener('click', event => {
            if (event.target.matches(
                '#quick-edit-form input[type=submit]')) {
              event.preventDefault();
              window.sent.push(
                  document.querySelector('#post_tag_string').value);
            }
          });
        });
        await page.fill('#post_tag_string', '1girl solo logn_hair');
        await page.click('#quick-edit-form input[type=submit]');
        await page.click('#quick-edit-form button[name=cancel]');
        const {pending, dict} = await storageAfter(page, 'posts');
        assert.deepEqual(
            await page.evaluate(() => window.sent),
            ['1girl solo long_hair']);
        assert.deepEqual(posted, []);
        assert.equal(dict.typos.logn_hair.uses, 1);
        assert.equal(pending, null);
        await close();
      });

  test('a form with no tag box is left alone', async () => {
    const {page, posted, close} = await open('/posts/123');
    await page.fill('#tags', 'logn_hair');
    await page.click('#search-go');
    const {pending, dict} = await storageAfter(page, 'searched');
    assert.match(page.url(), /\/posts\?tags=logn_hair$/);
    assert.deepEqual(posted, []);
    assert.equal(pending, null);
    assert.equal(dict.typos.logn_hair.uses, 0);
    await close();
  });

  test('a dictionary that cannot be read changes nothing', async () => {
    const {page, posted, close} = await open('/posts/123', '{not json');
    await page.fill('#post_tag_string', '1girl logn_hair');
    await page.click('#form input[type=submit]');
    await page.waitForFunction(() => document.title === 'saved');
    assert.deepEqual(posted, ['1girl logn_hair']);
    assert.equal(
        await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY),
        '{not json');
    await close();
  });

  test('the page throws no error', async () => {
    const {page, close} = await open('/posts/123');
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('console', message => {
      if (message.type() === 'warning' || message.type() === 'error') {
        errors.push(message.text());
      }
    });
    await page.fill('#post_tag_string', 'logn_hair');
    await page.click('#form input[type=submit]');
    await page.waitForFunction(() => document.title === 'saved');
    assert.deepEqual(errors, []);
    await close();
  });
});
