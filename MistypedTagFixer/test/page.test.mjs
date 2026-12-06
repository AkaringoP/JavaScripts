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
  <span data-tag-counter data-for="#post_tag_string"
      class="text-muted text-sm"><span class="tag-count"></span></span>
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

/**
 * A post's page as posts/show.html.erb draws it: the notice, the tag
 * list, the post and its edit form.
 *
 * @param {{
 *   tags: !Array<!Array<string|number>>,
 *   uploaderId: (number|undefined),
 *   notice: (string|undefined),
 * }} post `tags` lists each tag as [name, category, post count].
 * @return {string}
 */
function postPage({tags, uploaderId = 7, notice = ''}) {
  const escape = text => String(text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const names = escape(tags.map(tag => tag[0]).join(' '));
  const entries = tags.map(([name, category, count]) => `
    <li class="flex tag-type-${category}" data-tag-name="${escape(name)}"
        data-is-deprecated="false">
      <span class="mr-2"><a class="wiki-link" href="#">?</a></span>
      <span><a class="search-tag" href="#">${escape(name)}</a>&nbsp;<span
          class="post-count" title="${count}">${count}</span></span>
    </li>`).join('');
  return `<!doctype html><title>post</title>
<meta name="csrf-token" content="token-1">
<body data-current-user-id="7">
<div id="notice" class="notice"><span class="prose">${notice}</span></div>
<section id="tag-list"><div class="tag-list categorized-tag-list">
  <ul class="general-tag-list">${entries}</ul>
</div></section>
<section class="image-container note-container" data-id="123"
    data-tags="${names}" data-uploader-id="${uploaderId}"></section>
<form id="form" class="simple_form edit_post" action="/posts/123"
    accept-charset="UTF-8" method="post">
  <input type="hidden" name="post[old_tag_string]" id="post_old_tag_string"
      value="${names}">
  <span data-tag-counter data-for="#post_tag_string"
      class="text-muted text-sm"><span class="tag-count"></span></span>
  <input type="radio" name="post[rating]" value="g" checked>
  <input type="radio" name="post[rating]" value="s">
  <input type="text" name="post[source]" id="post_source" value="">
  <textarea name="post[tag_string]" id="post_tag_string">${names} </textarea>
  <input type="submit" name="commit" value="Submit">
</form>
</body>`;
}

const DICT = {
  version: 1,
  typos: {
    logn_hair: {to: 'long_hair', addedAt: 1, uses: 0, lastUsedAt: 0},
  },
  watches: {},
  ignored: {},
  picks: {},
};

const SKIP = !chromium && 'Playwright is not installed';

let browser;

before(async () => {
  if (chromium) {
    browser = await chromium.launch();
  }
});

after(async () => {
  if (browser) {
    await browser.close();
  }
});

/**
 * Opens a page with the script running.
 *
 * @param {string} path
 * @param {{
 *   dict: (*|undefined),
 *   pending: (*|undefined),
 *   html: (string|undefined),
 *   similar: (*|undefined),
 *   nearby: (*|undefined),
 *   api: (function(string, !URL, !URLSearchParams): *|undefined),
 * }=} options `dict` is what localStorage holds (a string is stored as
 *     it is), `pending` the note sessionStorage holds, `html` the page
 *     in place of the one PAGES has for the path, and `similar` the
 *     answer to a tag search (a number is an error status). `nearby`
 *     answers the search by first letters (`name_regex`), none by
 *     default. `api`
 *     answers a JSON request (its method, address and form fields) in
 *     place of `similar` when it returns anything: the JSON, a status
 *     number, or 'abort' for no answer.
 * @return {!Promise<{
 *   page: !Object,
 *   posted: !Array<string>,
 *   asked: !Array<string>,
 *   nearby: !Array<string>,
 *   problems: !Array<string>,
 *   reload: function(*=): !Promise,
 *   close: function(): !Promise,
 * }>} `posted` collects the tag strings of the forms the page sends,
 *     `asked` the JSON requests it makes but the searches by first
 *     letters, which go in `nearby`, and `problems` its errors and
 *     console warnings. `reload` loads the page and the script again,
 *     with a new note when one is given.
 */
async function open(path, options = {}) {
  const {dict = DICT, pending = null, html = null, similar = []} = options;
  const api = options.api ?? (() => undefined);
  const context = await browser.newContext();
  const posted = [];
  const asked = [];
  const nearby = [];
  const problems = [];
  await context.route(`${ORIGIN}/**`, route => {
    const request = route.request();
    const url = new URL(request.url());
    const fields = new URLSearchParams(request.postData() ?? '');
    if (url.searchParams.has('search[name_regex]')) {
      nearby.push(decodeURIComponent(url.search));
      const answer = options.nearby ?? [];
      return typeof answer === 'number' ?
        route.fulfill({status: answer, body: 'error'}) :
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify(answer),
        });
    }
    if (url.pathname.endsWith('.json')) {
      const method = request.method();
      asked.push((method === 'GET' ? '' : `${method} `) +
          url.pathname + decodeURIComponent(url.search) +
          (method === 'GET' ? '' : ` ${fields}`));
      const answer = api(method, url, fields, request) ?? similar;
      if (answer === 'abort') {
        return route.abort();
      }
      return typeof answer === 'number' ?
        route.fulfill({status: answer, body: 'error'}) :
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify(answer),
        });
    }
    if (request.method() !== 'GET') {
      const body = fields;
      posted.push(body.get('post[tag_string]'));
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>saved</title>',
      });
    }
    const body = url.search ?
      '<!doctype html><title>searched</title>' :
      html ?? PAGES[url.pathname];
    return route.fulfill({contentType: 'text/html', body});
  });
  const page = await context.newPage();
  page.on('pageerror', error => problems.push(String(error)));
  page.on('console', message => {
    if (message.type() === 'warning' || message.type() === 'error') {
      problems.push(message.text());
    }
  });
  const load = async note => {
    await page.goto(ORIGIN + path);
    await page.evaluate(([key, value]) => {
      if (value !== null) {
        sessionStorage.setItem(key, JSON.stringify(value));
      }
    }, [PENDING_KEY, note]);
    await page.addScriptTag({path: SCRIPT_PATH});
  };
  await page.goto(ORIGIN + path);
  await page.evaluate(([key, value]) => {
    localStorage.setItem(key, value);
  }, [STORAGE_KEY, typeof dict === 'string' ? dict : JSON.stringify(dict)]);
  await load(pending);
  return {
    page,
    posted,
    asked,
    nearby,
    problems,
    reload: (note = null) => load(note),
    close: () => context.close(),
  };
}

describe('submit', {skip: SKIP}, () => {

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
      picks: [],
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
    assert.deepEqual(
        pending, {kind: 'upload', explicit: ['someone'], picks: []});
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
    const {page, posted, close} = await open('/posts/123', {dict: '{not json'});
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
    const {page, problems, close} = await open('/posts/123');
    await page.fill('#post_tag_string', 'logn_hair');
    await page.click('#form input[type=submit]');
    await page.waitForFunction(() => document.title === 'saved');
    assert.deepEqual(problems, []);
    await close();
  });
});

describe('detection', {skip: SKIP}, () => {
  const PLAIN_CARD =
      'logn_hair · new tag (1 post)×Typo? Fix…Don\'t ask againTypo list';

  const TAGS = [
    ['1girl', 0, 7000000],
    ['logn_hair', 0, 1],
    ['solo', 0, 5000000],
  ];
  const SIMILAR = [
    {name: 'logn_hair', post_count: 1, is_deprecated: false},
    {name: 'long_hair', post_count: 6481879, is_deprecated: false},
    {name: 'leg_hair', post_count: 7723, is_deprecated: false},
    {name: 'dog_hair', post_count: 2, is_deprecated: false},
  ];

  /** @return {!Object} The note of an edit of post 123, made just now. */
  const editNote = (oldTags = ['1girl', 'solo'], explicit = []) =>
    ({kind: 'edit', postId: 123, oldTags, explicit, at: Date.now()});

  /**
   * @param {!Object} page
   * @return {!Promise<!Array<string>>} The text of each card shown.
   */
  const cardTexts = page => page.locator('.mtf-card').evaluateAll(
      cards => cards.map(card => card.textContent.replace(/\s+/g, ' ')));

  test('a new general tag is asked about, with similar tags', async () => {
    const {page, asked, problems, close} = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      pending: editNote(),
      similar: SIMILAR,
    });
    await page.waitForSelector('.mtf-chip');
    assert.deepEqual(await cardTexts(page), [
      'logn_hair · new tag (1 post)×Typo? Did you mean long_hairleg_hair' +
          'Fix…Don\'t ask againTypo list',
    ]);
    assert.equal(
        await page.getAttribute('.mtf-tag', 'href'),
        '/posts?tags=logn_hair');
    assert.deepEqual(asked, [
      '/tags.json?search[fuzzy_name_matches]=logn_hair' +
          '&search[order]=similarity&search[hide_empty]=true' +
          '&only=name,post_count,is_deprecated&limit=10',
    ]);
    assert.equal(
        await page.evaluate(key => sessionStorage.getItem(key), PENDING_KEY),
        null);
    assert.deepEqual(problems, []);
    await close();
  });

  test('short typos also get the tags of their first letters',
      async () => {
        // What danbooru.donmai.us answered for slol on 2026-12-06, cut
        // short.
        const {page, asked, nearby, close} = await open('/posts/123', {
          html: postPage({tags: [['1girl', 0, 7000000], ['slol', 0, 1]]}),
          pending: editNote(['1girl']),
          similar: [
            {name: 'slox', post_count: 11, is_deprecated: false},
            {name: 'slon', post_count: 3, is_deprecated: false},
            {name: 'slope', post_count: 12, is_deprecated: false},
          ],
          nearby: [
            {name: 'solo', post_count: 7344527},
            {name: 'smile', post_count: 5000000},
            {name: 'loli', post_count: 218232},
            {name: 'snow', post_count: 58424},
          ],
        });
        await page.waitForSelector('.mtf-chip');
        assert.deepEqual(
            await page.locator('.mtf-chip').evaluateAll(
                chips => chips.map(chip => chip.textContent)),
            ['solo', 'loli', 'snow']);
        assert.equal(asked.length, 1);
        assert.deepEqual(nearby, [
          '?search[name_regex]=^[sl].{1,5}$&search[post_count]=>100' +
              '&search[is_deprecated]=false&search[order]=count' +
              '&only=name,post_count&limit=1000',
        ]);
        await close();
      });

  test('a failed search by first letters leaves the other\'s tags',
      async () => {
        const {page, close} = await open('/posts/123', {
          html: postPage({tags: [['1girl', 0, 7000000], ['slol', 0, 1]]}),
          pending: editNote(['1girl']),
          similar: [{name: 'slox', post_count: 11, is_deprecated: false}],
          nearby: 500,
        });
        await page.waitForSelector('.mtf-chip');
        assert.equal(await page.textContent('.mtf-chip'), 'slox');
        await close();
      });

  test('a reload does not ask again', async () => {
    const {page, asked, reload, close} = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      pending: editNote(),
    });
    await page.waitForSelector('.mtf-card');
    await reload();
    assert.deepEqual(await cardTexts(page), []);
    assert.equal(asked.length, 1);
    await close();
  });

  test('only added general tags on few posts are asked about',
      async () => {
        const {page, asked, close} = await open('/posts/123', {
          html: postPage({tags: [
            ['1girl', 0, 7000000],
            ['few_posts', 0, 3],
            ['four_posts', 0, 4],
            ['ignored_tag', 0, 1],
            ['new_artist', 1, 1],
            ['new_character', 4, 1],
            ['old_rare_tag', 0, 1],
            ['prefixed_tag', 0, 1],
          ]}),
          pending: editNote(['1girl', 'old_rare_tag'], ['prefixed_tag']),
          dict: {...DICT, ignored: {ignored_tag: 5}},
        });
        await page.waitForSelector('.mtf-card');
        assert.deepEqual(
            await cardTexts(page),
            ['few_posts · 3 posts×Typo? Fix…Don\'t ask againTypo list']);
        assert.equal(asked.length, 1);
        await close();
      });

  test('a note of another post or an old one asks nothing', async () => {
    for (const pending of [
      {...editNote(), postId: 124},
      {...editNote(), at: Date.now() - 11 * 60 * 1000},
      {kind: 'upload', explicit: [], at: Date.now() - 3 * 60 * 1000},
      'not a note',
    ]) {
      const {page, asked, problems, close} = await open('/posts/123', {
        html: postPage({tags: TAGS}),
        pending,
      });
      assert.deepEqual(await cardTexts(page), []);
      assert.deepEqual(asked, []);
      assert.deepEqual(problems, []);
      assert.equal(
          await page.evaluate(
              key => sessionStorage.getItem(key), PENDING_KEY),
          null);
      await close();
    }
  });

  test('the note is taken on a page that is no post, too', async () => {
    const {page, close} = await open('/uploads/5', {pending: editNote()});
    assert.equal(
        await page.evaluate(key => sessionStorage.getItem(key), PENDING_KEY),
        null);
    assert.deepEqual(await cardTexts(page), []);
    await close();
  });

  test('the close button closes the card for now', async () => {
    const {page, reload, close} = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      pending: editNote(),
    });
    await page.click('.mtf-close');
    assert.equal(await page.locator('.mtf-toasts').count(), 0);
    await reload(editNote());
    assert.equal(await page.locator('.mtf-card').count(), 1);
    await close();
  });

  test('Don\'t ask again is remembered', async () => {
    const {page, reload, close} = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      pending: editNote(),
    });
    const started = Date.now();
    await page.click('.mtf-card button:has-text("Don\'t ask again")');
    assert.equal(await page.locator('.mtf-toasts').count(), 0);
    const dict = await page.evaluate(
        key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
    assert.ok(dict.ignored.logn_hair >= started);
    assert.deepEqual(Object.keys(dict.typos), ['logn_hair']);
    await reload(editNote());
    assert.equal(await page.locator('.mtf-card').count(), 0);
    await close();
  });

  test('three cards show at a time and the rest follow', async () => {
    const names = ['aaa_1', 'bbb_2', 'ccc_3', 'ddd_4', 'eee_5'];
    const {page, asked, close} = await open('/posts/123', {
      html: postPage({tags: names.map(name => [name, 0, 1])}),
      pending: editNote([]),
    });
    const shown = () =>
      page.locator('.mtf-tag').evaluateAll(
          links => links.map(link => link.textContent));
    assert.deepEqual(await shown(), ['aaa_1', 'bbb_2', 'ccc_3']);
    assert.equal(asked.length, 3);
    await page.focus('.mtf-close');
    await page.keyboard.press('Enter');
    assert.deepEqual(await shown(), ['bbb_2', 'ccc_3', 'ddd_4']);
    assert.equal(
        await page.evaluate(() => document.activeElement.className),
        'mtf-close');
    for (let n = 0; n < 4; n++) {
      await page.click('.mtf-close');
    }
    assert.equal(await page.locator('.mtf-toasts').count(), 0);
    assert.equal(asked.length, 5);
    await close();
  });

  test('an upload of the user\'s own is asked about', async () => {
    const note = {kind: 'upload', explicit: [], at: Date.now()};
    const own = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      pending: note,
    });
    assert.deepEqual(
        await cardTexts(own.page),
        [PLAIN_CARD]);
    await own.close();

    for (const post of [
      {tags: TAGS, uploaderId: 8},
      {tags: TAGS, notice: 'Duplicate of post #123; merging tags'},
    ]) {
      const other = await open('/posts/123', {
        html: postPage(post),
        pending: note,
      });
      assert.deepEqual(await cardTexts(other.page), []);
      await other.close();
    }
  });

  test('a failed tag search leaves the card without similar tags',
      async () => {
        const {page, asked, problems, close} = await open('/posts/123', {
          html: postPage({tags: TAGS}),
          pending: editNote(),
          similar: 500,
        });
        await page.waitForSelector('.mtf-card');
        await page.waitForTimeout(200);
        assert.equal(asked.length, 1);
        assert.deepEqual(
            await cardTexts(page),
            [PLAIN_CARD]);
        // The browser itself logs the failed request.
        assert.deepEqual(
            problems.filter(text => !text.includes('500')), []);
        await close();
      });

  test('names are shown as text, never as markup', async () => {
    const tag = 'a<img/src=x>';
    const {page, close} = await open('/posts/123', {
      html: postPage({tags: [[tag, 0, 1]]}),
      pending: editNote([]),
      similar: [{name: 'b<i>c</i>', post_count: 50}],
    });
    await page.waitForSelector('.mtf-chip');
    assert.equal(await page.textContent('.mtf-tag'), tag);
    assert.equal(await page.textContent('.mtf-chip'), 'b<i>c</i>');
    assert.equal(await page.locator('.mtf-card img, .mtf-card i').count(), 0);
    assert.equal(
        await page.getAttribute('.mtf-tag', 'href'),
        '/posts?tags=a%3Cimg%2Fsrc%3Dx%3E');
    await close();
  });

  test('a post page with no tag list warns and asks nothing', async () => {
    const html = postPage({tags: TAGS}).replace('id="tag-list"', '');
    const {page, problems, close} = await open('/posts/123', {
      html,
      pending: editNote(),
    });
    assert.deepEqual(await cardTexts(page), []);
    assert.deepEqual(
        problems, ['[MTF] the post\'s tag list was not found']);
    await close();
  });
});

describe('fixing', {skip: SKIP}, () => {
  const TAGS = [
    ['1girl', 0, 7000000],
    ['logn_hair', 0, 1],
    ['solo', 0, 5000000],
  ];
  const SIMILAR = [
    {name: 'long_hair', post_count: 6481879, is_deprecated: false},
    {name: 'leg_hair', post_count: 7723, is_deprecated: false},
  ];
  const FIXED = '1girl long_hair solo';
  const NO_TYPOS =
      {version: 1, typos: {}, watches: {}, ignored: {}, picks: {}};

  /**
   * Danbooru for one post: tag searches, the edit and the read after
   * it. `puts` and `reads` answer the edits and the reads in turn (the
   * last one again once they run out).
   *
   * @param {{
   *   check: (*|undefined),
   *   puts: (!Array|undefined),
   *   reads: (!Array|undefined),
   * }=} answers
   * @return {{api: function(string, !URL, !URLSearchParams, !Object): *,
   *     tokens: !Array<string>}} `tokens` collects the edits' CSRF
   *     tokens.
   */
  function danbooru({check = [], puts = [{}], reads} = {}) {
    const tokens = [];
    const readAnswers = reads ?? [{id: 123, tag_string: FIXED}];
    const next = list => list.length > 1 ? list.shift() : list[0];
    const api = (method, url, fields, request) => {
      if (method === 'PUT') {
        tokens.push(request.headers()['x-csrf-token']);
        return next(puts);
      }
      if (url.pathname === '/posts/123.json') {
        return next(readAnswers);
      }
      if (url.searchParams.has('search[name_or_alias_matches]')) {
        return check;
      }
      return undefined;
    };
    return {api, tokens};
  }

  /**
   * @param {!Object=} options open's, over a post with the typo just
   *     added.
   * @param {!Array=} tags
   * @return {!Promise<!Object>} What open gives.
   */
  const openPost = (options = {}, tags = TAGS) => open('/posts/123', {
    html: postPage({tags}),
    pending: {kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
      explicit: [], at: Date.now()},
    similar: SIMILAR,
    dict: NO_TYPOS,
    ...options,
  });

  const cardText = page => page.locator('.mtf-card').first()
      .evaluate(card => card.textContent.replace(/\s+/g, ' '));
  const storedDict = page => page.evaluate(
      key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
  const press = (page, text) =>
    page.click(`.mtf-card button:text-is("${text}")`);
  const stay = page => page.evaluate(() => {
    window.notReloaded = true;
  });
  const reloaded = page => page.waitForFunction(() => !window.notReloaded);

  test('a similar tag saves the pair and asks to fix the post',
      async () => {
        const {page, asked, close} = await openPost(danbooru());
        const started = Date.now();
        await page.click('.mtf-chip:text-is("long_hair")');
        assert.equal(
            await cardText(page),
            'logn_hair · new tag (1 post)×Saved: logn_hair → long_hair' +
                'Fix this post now?Fix nowNot nowTypo list');
        const dict = await storedDict(page);
        assert.equal(dict.typos.logn_hair.to, 'long_hair');
        assert.ok(dict.typos.logn_hair.addedAt >= started);
        // The tag came from Danbooru: it is not looked up again.
        assert.equal(asked.length, 1);
        await close();
      });

  test('Not now closes the card and keeps the pair', async () => {
    const {page, asked, close} = await openPost(danbooru());
    await page.click('.mtf-chip:text-is("long_hair")');
    await press(page, 'Not now');
    assert.equal(await page.locator('.mtf-toasts').count(), 0);
    assert.equal((await storedDict(page)).typos.logn_hair.to, 'long_hair');
    assert.equal(asked.length, 1);
    await close();
  });

  test('Fix now edits the post, checks it and reloads', async () => {
    const server = danbooru();
    const {page, asked, problems, close} = await openPost(server);
    await stay(page);
    await page.click('.mtf-chip:text-is("long_hair")');
    await press(page, 'Fix now');
    await reloaded(page);
    assert.deepEqual(asked.slice(1), [
      'PUT /posts/123.json post%5Bold_tag_string%5D=' +
          '&post%5Btag_string%5D=-logn_hair+long_hair',
      '/posts/123.json?only=id,tag_string',
    ]);
    assert.deepEqual(server.tokens, ['token-1']);
    assert.deepEqual(problems, []);
    await close();
  });

  test('with unsaved changes the form is fixed in place', async () => {
    const {page, close} = await openPost(danbooru());
    await stay(page);
    await page.fill('#post_tag_string', '1girl logn_hair solo smile ');
    await page.click('.mtf-chip:text-is("long_hair")');
    await press(page, 'Fix now');
    await page.waitForSelector('.mtf-card button:text-is("Reload")');
    assert.equal(
        await cardText(page),
        'logn_hair · new tag (1 post)×Fixed. Reload to refresh the tag ' +
            'list.ReloadCloseTypo list');
    assert.deepEqual(await page.evaluate(() => ({
      box: document.querySelector('#post_tag_string').value,
      old: document.querySelector('#post_old_tag_string').value,
      data: document.querySelector('.image-container').dataset.tags,
      stayed: window.notReloaded,
    })), {
      box: '1girl long_hair solo smile ',
      old: FIXED,
      data: FIXED,
      stayed: true,
    });
    await press(page, 'Reload');
    await reloaded(page);
    await close();
  });

  test('another field changed keeps the page too', async () => {
    for (const change of [
      page => page.fill('#post_source', 'https://example.com/'),
      page => page.check('input[name="post[rating]"][value="s"]'),
    ]) {
      const {page, close} = await openPost(danbooru());
      await change(page);
      await page.click('.mtf-chip:text-is("long_hair")');
      await press(page, 'Fix now');
      await page.waitForSelector('.mtf-card button:text-is("Reload")');
      await close();
    }
  });

  test('tags only laid out in groups are no change', async () => {
    const {page, close} = await openPost(danbooru());
    await stay(page);
    await page.fill('#post_tag_string', 'g[ solo logn_hair ]\n1girl');
    await page.click('.mtf-chip:text-is("long_hair")');
    await press(page, 'Fix now');
    await reloaded(page);
    await close();
  });

  test('a fix Danbooru did not save says so and can be retried',
      async () => {
        const server = danbooru({reads: [
          {id: 123, tag_string: '1girl logn_hair solo'},
          {id: 123, tag_string: FIXED},
        ]});
        const {page, asked, close} = await openPost(server);
        await stay(page);
        await page.click('.mtf-chip:text-is("long_hair")');
        await press(page, 'Fix now');
        await page.waitForSelector('.mtf-card button:text-is("Retry")');
        assert.equal(
            await page.textContent('.mtf-note'),
            'logn_hair is still on the post. Its tags may be locked, or ' +
                'you may have reached an edit limit.');
        assert.equal(
            (await storedDict(page)).typos.logn_hair.to, 'long_hair');
        await press(page, 'Retry');
        await reloaded(page);
        assert.equal(asked.filter(text => text.startsWith('PUT')).length, 2);
        await close();
      });

  test('each way a fix fails has its words', async () => {
    for (const [answers, words] of [
      [{puts: [403]}, 'Danbooru refused the edit (403).'],
      [{puts: [429]}, 'Too many edits. Try again in a while.'],
      [{puts: ['abort']}, 'Could not reach Danbooru.'],
      [{reads: [500]}, 'Could not read the post to check the fix.'],
      [{reads: [{id: 123, tag_string: '1girl solo'}]},
        'logn_hair was removed, but long_hair was not added.'],
    ]) {
      const {page, close} = await openPost(danbooru(answers));
      await page.click('.mtf-chip:text-is("long_hair")');
      await press(page, 'Fix now');
      await page.waitForSelector('.mtf-card button:text-is("Retry")');
      assert.equal(await page.textContent('.mtf-note'), words);
      await press(page, 'Not now');
      assert.equal(await page.locator('.mtf-toasts').count(), 0);
      await close();
    }
  });

  test('Fix… takes a typed tag, checked with Danbooru', async () => {
    const check = [{name: 'very_long_hair', post_count: 900000}];
    const {page, asked, close} = await openPost(danbooru({check}));
    await press(page, 'Fix…');
    assert.deepEqual(await page.evaluate(() => {
      const input = document.activeElement;
      return [input.className, input.value,
        input.selectionStart, input.selectionEnd];
    }), ['mtf-input', 'long_hair', 0, 9]);
    await page.keyboard.type('Very Long_Hair ');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.mtf-card button:text-is("Fix now")');
    assert.equal(
        (await storedDict(page)).typos.logn_hair.to, 'very_long_hair');
    assert.equal(
        asked[1],
        '/tags.json?search[name_or_alias_matches]=very_long_hair' +
            '&only=name,post_count,is_deprecated&limit=10');
    assert.equal(
        await page.evaluate(() => document.activeElement.textContent),
        'Fix now');
    await close();
  });

  test('an alias is saved as the tag it leads to', async () => {
    // danbooru.donmai.us answers an aliased name with both tags.
    const check = [
      {name: 'longhair', post_count: 0, is_deprecated: false},
      {name: 'long_hair', post_count: 6481879, is_deprecated: false},
    ];
    const {page, close} = await openPost(danbooru({check}));
    await press(page, 'Fix…');
    await page.fill('.mtf-input', 'longhair');
    await press(page, 'OK');
    await page.waitForSelector('.mtf-card button:text-is("Fix now")');
    assert.equal((await storedDict(page)).typos.logn_hair.to, 'long_hair');
    await close();
  });

  test('a tag with no posts is asked about once more', async () => {
    for (const [check, words] of [
      [[], 'lnog_hair has no posts. Use it anyway?'],
      [[{name: 'lnog_hair', post_count: 0}],
        'lnog_hair has no posts. Use it anyway?'],
      [[{name: 'lnog_hair', post_count: 9, is_deprecated: true}],
        'lnog_hair has no posts. Use it anyway?'],
      [500, 'Could not check lnog_hair. Use it anyway?'],
    ]) {
      const {page, close} = await openPost(danbooru({check}));
      await press(page, 'Fix…');
      await page.fill('.mtf-input', 'lnog_hair');
      await page.keyboard.press('Enter');
      await page.waitForSelector(
          '.mtf-card button:text-is("Use it anyway")');
      assert.equal(await page.textContent('.mtf-note'), words);
      assert.deepEqual(Object.keys((await storedDict(page)).typos), []);
      await press(page, 'Use it anyway');
      await page.waitForSelector('.mtf-card button:text-is("Fix now")');
      assert.equal(
          (await storedDict(page)).typos.logn_hair.to, 'lnog_hair');
      await close();
    }
  });

  test('a saved typo typed as the correct tag is followed', async () => {
    const dict = {...NO_TYPOS, typos: {
      lnog_hair: {to: 'long_hair', addedAt: 1, uses: 0, lastUsedAt: 0},
    }};
    const {page, asked, close} = await openPost({...danbooru(), dict});
    await press(page, 'Fix…');
    await page.fill('.mtf-input', 'lnog_hair');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.mtf-card button:text-is("Fix now")');
    assert.equal((await storedDict(page)).typos.logn_hair.to, 'long_hair');
    // It is not looked up: only the similar tags were asked for.
    assert.equal(asked.length, 1);
    await close();
  });

  test('Change and typing go back to the input', async () => {
    const {page, close} = await openPost(danbooru());
    const buttons = () => page.locator('.mtf-card-actions button')
        .evaluateAll(list => list.map(button => button.textContent));
    await press(page, 'Fix…');
    await page.fill('.mtf-input', 'lnog_hair');
    await press(page, 'OK');
    await page.waitForSelector('.mtf-card button:text-is("Use it anyway")');
    await press(page, 'Change');
    assert.deepEqual(await buttons(), ['OK', 'Back']);
    assert.equal(await page.textContent('.mtf-note'), '');
    assert.equal(
        await page.evaluate(() => document.activeElement.className),
        'mtf-input');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.mtf-card button:text-is("Use it anyway")');
    await page.focus('.mtf-input');
    await page.keyboard.type('x');
    assert.deepEqual(await buttons(), ['OK', 'Back']);
    await press(page, 'Back');
    assert.deepEqual(await buttons(), ['Fix…', 'Don\'t ask again']);
    await close();
  });

  test('what cannot be the correct tag is refused', async () => {
    const dict = {...NO_TYPOS, typos: {
      other_typo: {to: 'logn_hair', addedAt: 1, uses: 0, lastUsedAt: 0},
    }};
    const check = [{name: 'other_typo', post_count: 50}];
    const {page, asked, close} = await openPost({
      ...danbooru({check}),
      dict,
    });
    await press(page, 'Fix…');
    for (const [typed, words] of [
      ['  ', 'Enter the correct tag.'],
      ['Logn Hair', 'That is the same tag.'],
      ['a,b', 'That cannot be a tag\'s name.'],
      ['-nope', 'That cannot be a tag\'s name.'],
    ]) {
      await page.fill('.mtf-input', typed);
      await page.keyboard.press('Enter');
      assert.equal(await page.textContent('.mtf-note'), words, typed);
    }
    assert.equal(asked.length, 1);
    await page.fill('.mtf-input', 'other_typo');
    await page.keyboard.press('Enter');
    await page.waitForFunction(
        () => document.querySelector('.mtf-note').textContent
            .includes('itself'));
    assert.equal(
        await page.textContent('.mtf-note'),
        'other_typo is itself saved as a typo of logn_hair.');
    assert.deepEqual(
        Object.keys((await storedDict(page)).typos), ['other_typo']);
    await close();
  });

  test('a tag on other posts links to them', async () => {
    for (const [count, words] of [
      [2, 'It is on 1 other post.'],
      [3, 'It is on 2 other posts.'],
    ]) {
      const {page, close} = await openPost(
          danbooru(), [['1girl', 0, 9], ['logn_hair', 0, count]]);
      await page.click('.mtf-chip:text-is("long_hair")');
      const link = page.locator('.mtf-card-body a');
      assert.equal(await link.textContent(), words);
      assert.equal(
          await link.getAttribute('href'), '/posts?tags=logn_hair');
      await close();
    }
  });

  test('keys typed in a card stay in the card', async () => {
    const {page, posted, close} = await openPost(danbooru());
    await page.evaluate(() => {
      window.heard = [];
      for (const type of ['keydown', 'keypress', 'keyup']) {
        document.addEventListener(type, () => window.heard.push(type));
      }
    });
    await press(page, 'Fix…');
    await page.keyboard.type('ea');
    await page.keyboard.press('Escape');
    assert.equal(
        await page.evaluate(() => document.activeElement.textContent),
        'Fix…');
    await page.keyboard.press('Tab');
    await page.keyboard.type('f');
    assert.deepEqual(await page.evaluate(() => window.heard), []);
    assert.deepEqual(posted, []);
    await close();
  });

  test('a card that waits for Danbooru takes no second press',
      async () => {
        let release;
        const held = new Promise(resolve => {
          release = resolve;
        });
        const {page, asked, close} = await openPost(danbooru());
        await page.route(`${ORIGIN}/posts/123.json`, async route => {
          if (route.request().method() === 'PUT') {
            await held;
          }
          return route.fallback();
        });
        await stay(page);
        await page.click('.mtf-chip:text-is("long_hair")');
        await press(page, 'Fix now');
        await page.waitForSelector('.mtf-card.mtf-busy');
        await page.locator('.mtf-card-actions button').first()
            .dispatchEvent('click');
        await page.keyboard.press('Enter');
        release();
        await reloaded(page);
        assert.equal(asked.filter(text => text.startsWith('PUT')).length, 1);
        await close();
      });
});

describe('watch pairs', {skip: SKIP}, () => {
  const TAGS = [
    ['1girl', 0, 7000000],
    ['tatara_kogasa', 4, 30000],
    ['kogla', 0, 1],
    ['solo', 0, 5000000],
  ];
  const WATCHING = {
    version: 1,
    typos: {},
    watches: {
      tatara_kogasa: {to: 'kogal', addedAt: 1},
      kogla: {to: 'kogal', addedAt: 2},
    },
    ignored: {},
    picks: {},
  };
  const WATCH_CARD = 'tatara_kogasa · added×Did you mean kogal?' +
      'SwapKeepStop askingTypo list';

  /**
   * @param {!Object=} options open's, over a post that just got a
   *     watched tag.
   * @param {!Array=} tags
   * @param {!Array<string>=} added
   * @return {!Promise<!Object>} What open gives.
   */
  const openPost = (options = {}, tags = TAGS, added = ['tatara_kogasa']) =>
    open('/posts/123', {
      html: postPage({tags}),
      pending: {
        kind: 'edit',
        postId: 123,
        oldTags: tags.map(tag => tag[0]).filter(tag => !added.includes(tag)),
        explicit: [],
        at: Date.now(),
      },
      dict: WATCHING,
      ...options,
    });
  const cardTexts = page => page.locator('.mtf-card').evaluateAll(
      cards => cards.map(card => card.textContent.replace(/\s+/g, ' ')));
  const storedDict = page => page.evaluate(
      key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
  const press = (page, text) =>
    page.click(`.mtf-card button:text-is("${text}")`);

  test('a watched tag that was added is asked about', async () => {
    const {page, asked, problems, close} = await openPost();
    assert.deepEqual(await cardTexts(page), [WATCH_CARD]);
    assert.equal(
        await page.getAttribute('.mtf-card', 'aria-label'),
        'Did you mean kogal? tatara_kogasa');
    // No similar tags are looked up for it.
    assert.deepEqual(asked, []);
    assert.deepEqual(problems, []);
    await close();
  });

  test('a watched tag is not also asked about as a typo', async () => {
    const {page, close} = await openPost(
        {}, TAGS, ['tatara_kogasa', 'kogla']);
    assert.deepEqual(await cardTexts(page), [
      WATCH_CARD,
      'kogla · added×Did you mean kogal?SwapKeepStop askingTypo list',
    ]);
    await close();
  });

  test('watch cards come before typo cards', async () => {
    const tags = [['logn_hair', 0, 1], ...TAGS];
    const {page, close} = await openPost(
        {}, tags, ['logn_hair', 'tatara_kogasa']);
    assert.deepEqual(
        (await cardTexts(page)).map(text => text.split(' · ')[0]),
        ['tatara_kogasa', 'logn_hair']);
    await close();
  });

  test('nothing is asked when the other tag is on the post too',
      async () => {
        const {page, close} = await openPost(
            {}, [...TAGS, ['kogal', 0, 90000]]);
        assert.deepEqual(await cardTexts(page), []);
        await close();
      });

  test('a watched tag the post had before is not asked about',
      async () => {
        const {page, close} = await openPost({}, TAGS, ['solo']);
        assert.deepEqual(await cardTexts(page), []);
        await close();
      });

  test('Keep closes the card and keeps the pair', async () => {
    const {page, asked, close} = await openPost();
    await press(page, 'Keep');
    assert.equal(await page.locator('.mtf-toasts').count(), 0);
    assert.deepEqual(await storedDict(page), WATCHING);
    assert.deepEqual(asked, []);
    await close();
  });

  test('Stop asking removes the pair', async () => {
    const {page, close} = await openPost();
    await press(page, 'Stop asking');
    assert.equal(await page.locator('.mtf-toasts').count(), 0);
    assert.deepEqual(
        Object.keys((await storedDict(page)).watches), ['kogla']);
    await close();
  });

  test('Stop asking leaves a pair that was changed meanwhile',
      async () => {
        const {page, close} = await openPost();
        const changed = {...WATCHING, watches: {
          tatara_kogasa: {to: 'karakasa', addedAt: 9},
        }};
        await page.evaluate(([key, value]) => {
          localStorage.setItem(key, JSON.stringify(value));
        }, [STORAGE_KEY, changed]);
        await press(page, 'Stop asking');
        assert.deepEqual(await storedDict(page), changed);
        await close();
      });

  test('Swap puts the other tag on the post and remembers nothing',
      async () => {
        const fixed = '1girl kogal kogla solo';
        const {page, asked, close} = await openPost({
          api: (method, url) => method === 'PUT' ? {} :
            url.pathname === '/posts/123.json' ?
              {id: 123, tag_string: fixed} : undefined,
        });
        await page.evaluate(() => {
          window.notReloaded = true;
        });
        await press(page, 'Swap');
        await page.waitForFunction(() => !window.notReloaded);
        assert.deepEqual(asked, [
          'PUT /posts/123.json post%5Bold_tag_string%5D=' +
              '&post%5Btag_string%5D=-tatara_kogasa+kogal',
          '/posts/123.json?only=id,tag_string',
        ]);
        assert.deepEqual(await storedDict(page), WATCHING);
        await close();
      });

  test('a swap that fails can be tried again', async () => {
    const reads = [
      {id: 123, tag_string: '1girl kogla solo tatara_kogasa'},
      {id: 123, tag_string: '1girl kogal kogla solo'},
    ];
    const {page, close} = await openPost({
      api: (method, url) => method === 'PUT' ? {} :
        url.pathname === '/posts/123.json' ? reads.shift() : undefined,
    });
    await page.evaluate(() => {
      window.notReloaded = true;
    });
    await press(page, 'Swap');
    await page.waitForSelector('.mtf-card button:text-is("Retry")');
    assert.equal(
        await page.textContent('.mtf-note'),
        'tatara_kogasa is still on the post. Its tags may be locked, or ' +
            'you may have reached an edit limit.');
    await press(page, 'Retry');
    await page.waitForFunction(() => !window.notReloaded);
    await close();
  });
});

describe('typo list', {skip: SKIP}, () => {
  const LISTS = {
    version: 1,
    typos: {
      logn_hair: {to: 'long_hair', addedAt: 10, uses: 3, lastUsedAt: 20},
      bleu_eyes: {to: 'blue_eyes', addedAt: 11, uses: 0, lastUsedAt: 0},
      smlie: {to: 'smile', addedAt: 12, uses: 1, lastUsedAt: 30},
    },
    watches: {tatara_kogasa: {to: 'kogal', addedAt: 13}},
    ignored: {rare_tag: 14, another_rare_tag: 15},
    picks: {'kog tatara_kogasa': 16},
  };
  const TAGS = [['1girl', 0, 7000000], ['solo', 0, 5000000]];
  /** Danbooru's tags: name → post count; `alias` → the tag it is one of. */
  const SITE = {
    'long_hair': 6481879,
    'blue_eyes': 2000000,
    'smile': 3000000,
    'kogal': 5000,
    'tatara_kogasa': 30000,
    'few_posts': 3,
    'four_posts': 4,
    'old_tag': -9,
  };
  const ALIASES = {longhair: 'long_hair'};

  /**
   * Danbooru's tag searches over SITE and ALIASES. A name that starts
   * with `down_` gets an error.
   *
   * @param {string} method
   * @param {!URL} url
   * @return {*}
   */
  function tagApi(method, url) {
    const row = name => ({
      name,
      post_count: Math.max(0, SITE[name] ?? 0),
      is_deprecated: (SITE[name] ?? 0) < 0,
    });
    const one = url.searchParams.get('search[name_or_alias_matches]');
    if (one !== null) {
      if (one.startsWith('down_')) {
        return 500;
      }
      const rows = one in SITE ? [row(one)] : [];
      return one in ALIASES ?
        [{name: one, post_count: 0}, row(ALIASES[one])] : rows;
    }
    const many = url.searchParams.get('search[name_space]');
    if (many !== null) {
      const names = many.split(' ');
      return names.some(name => name.startsWith('down_')) ?
        500 : names.filter(name => name in SITE).map(row);
    }
    return undefined;
  }

  /**
   * @param {!Object=} options open's, over a post's page with nothing
   *     to ask about.
   * @return {!Promise<!Object>} What open gives, with the window open.
   */
  async function openList(options = {}) {
    const opened = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      dict: LISTS,
      api: tagApi,
      ...options,
    });
    await opened.page.click('[data-tag-counter] .mtf-open');
    await opened.page.waitForSelector('dialog.mtf-dialog[open]');
    return opened;
  }

  const storedDict = page => page.evaluate(
      key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
  /** The window is taken off the page a moment after it closes. */
  const closed = page =>
    page.waitForSelector('dialog.mtf-dialog', {state: 'detached'});
  /**
   * @param {!Object} page
   * @return {!Promise<!Array<!Array<string>>>} Each section's heading
   *     and rows.
   */
  const sections = page => page.locator('.mtf-section').evaluateAll(
      list => list.map(section => [
        section.querySelector('h3').textContent,
        ...[...section.querySelectorAll('.mtf-list li')]
            .map(row => row.textContent),
      ]));
  const section = (page, index) => page.locator('.mtf-section').nth(index);
  const noteOf = (page, index) =>
    section(page, index).locator('.mtf-note').textContent();
  /**
   * Types a pair into a section's two inputs and presses Add.
   *
   * @param {!Object} page
   * @param {number} index The section's.
   * @param {string} first
   * @param {string} second
   */
  async function addPair(page, index, first, second) {
    const inputs = section(page, index).locator('.mtf-add input');
    await inputs.nth(0).fill(first);
    await inputs.nth(1).fill(second);
    await section(page, index).locator('.mtf-add button').click();
    await page.waitForFunction(
        () => !document.querySelector('.mtf-dialog.mtf-busy'));
  }

  test('the link by the tag counter opens the lists', async () => {
    const {page, asked, problems, close} = await openList();
    assert.equal(
        await page.textContent('[data-tag-counter]'), 'Typo list · ');
    assert.deepEqual(await sections(page), [
      ['Typo pairs (3)',
        'bleu_eyes → blue_eyes · not used yetRemove',
        'logn_hair → long_hair · used 3 timesRemove',
        'smlie → smile · used onceRemove'],
      ['Watch pairs (1)', 'tatara_kogasa → kogalRemove'],
      ['Ignored tags (2)', 'another_rare_tagRemove', 'rare_tagRemove'],
      ['Kept picks (1)', 'kog → tatara_kogasaRemove'],
      ['Export / Import'],
    ]);
    assert.equal(
        await page.evaluate(() => document.querySelector('.mtf-dialog')
            .matches(':modal')),
        true);
    assert.deepEqual(asked, []);
    assert.deepEqual(problems, []);
    await close();
  });

  test('Danbooru\'s counter keeps the link', async () => {
    const {page, close} = await openList();
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      // TagCounter#update.
      document.querySelector('[data-tag-counter] .tag-count').textContent =
          '2 / 20 tags';
    });
    assert.equal(
        await page.textContent('[data-tag-counter]'),
        'Typo list · 2 / 20 tags');
    await page.click('[data-tag-counter] .mtf-open');
    assert.equal(await page.locator('dialog.mtf-dialog[open]').count(), 1);
    assert.equal(page.url(), `${ORIGIN}/posts/123`);
    await close();
  });

  test('the upload form has the link too', async () => {
    const {page, close} = await open('/uploads/5', {dict: LISTS});
    await page.click('[data-tag-counter] .mtf-open');
    assert.equal(await page.locator('dialog.mtf-dialog[open]').count(), 1);
    await close();
  });

  test('a card\'s link opens the lists, and they close again', async () => {
    const {page, close} = await open('/posts/123', {
      html: postPage({tags: [['logn_hair', 0, 1], ...TAGS]}),
      pending: {kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
        explicit: [], at: Date.now()},
      dict: {...LISTS, typos: {}},
    });
    await page.click('.mtf-card .mtf-open');
    await page.waitForSelector('dialog.mtf-dialog[open]');
    // A second press opens no second window.
    await page.evaluate(
        () => document.querySelector('.mtf-card .mtf-open').click());
    assert.equal(await page.locator('dialog.mtf-dialog').count(), 1);
    await page.keyboard.press('Escape');
    await closed(page);
    assert.equal(
        await page.evaluate(() => document.activeElement.className),
        'mtf-open');
    // The × and a press beside the window close it too.
    await page.click('.mtf-card .mtf-open');
    await page.click('.mtf-dialog .mtf-close');
    await closed(page);
    await page.click('.mtf-card .mtf-open');
    await page.click('.mtf-dialog-title');
    assert.equal(await page.locator('dialog.mtf-dialog').count(), 1);
    // A press that starts in the window and ends beside it is none.
    await page.mouse.move(500, 300);
    await page.mouse.down();
    await page.mouse.move(5, 5);
    await page.mouse.up();
    // The window leaves the page a moment after it closes: ask it.
    assert.equal(
        await page.evaluate(
            () => document.querySelector('dialog.mtf-dialog').open),
        true);
    await page.mouse.click(5, 5);
    await closed(page);
    await close();
  });

  test('Remove takes an entry out of its list', async () => {
    const {page, close} = await openList();
    await page.click('button[aria-label="Remove logn_hair"]');
    assert.deepEqual((await sections(page))[0], [
      'Typo pairs (2)',
      'bleu_eyes → blue_eyes · not used yetRemove',
      'smlie → smile · used onceRemove',
    ]);
    // The focus is on the row that took its place.
    assert.equal(
        await page.evaluate(
            () => document.activeElement.getAttribute('aria-label')),
        'Remove smlie');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    assert.deepEqual(
        (await sections(page))[0], ['Typo pairs (0)', 'None yet.']);
    await page.click('button[aria-label="Remove tatara_kogasa"]');
    await page.click('button[aria-label="Remove rare_tag"]');
    assert.deepEqual(await storedDict(page), {
      version: 1,
      typos: {},
      watches: {},
      ignored: {another_rare_tag: 15},
      picks: {'kog tatara_kogasa': 16},
    });
    await close();
  });

  test('a typo pair is added after a look at Danbooru', async () => {
    const {page, asked, close} = await openList();
    const started = Date.now();
    await addPair(page, 0, ' Few Posts ', 'LongHair');
    assert.equal(await noteOf(page, 0), 'Added: few_posts → long_hair');
    assert.deepEqual(asked.sort(), [
      '/tags.json?search[name_or_alias_matches]=few_posts' +
          '&only=name,post_count,is_deprecated&limit=10',
      '/tags.json?search[name_or_alias_matches]=longhair' +
          '&only=name,post_count,is_deprecated&limit=10',
    ]);
    const dict = await storedDict(page);
    assert.equal(dict.typos.few_posts.to, 'long_hair');
    assert.ok(dict.typos.few_posts.addedAt >= started);
    assert.equal((await sections(page))[0][0], 'Typo pairs (4)');
    assert.deepEqual(await page.evaluate(() => {
      const inputs = [...document.querySelectorAll('.mtf-add input')];
      return [inputs[0].value, inputs[1].value,
        document.activeElement === inputs[0]];
    }), ['', '', true]);
    // Enter in an input adds too.
    await page.keyboard.type('nwe_typo');
    await page.keyboard.press('Tab');
    await page.keyboard.type('smile');
    await page.keyboard.press('Enter');
    await page.waitForFunction(
        key => 'nwe_typo' in JSON.parse(localStorage.getItem(key)).typos,
        STORAGE_KEY);
    await close();
  });

  test('a typo pair that would do harm is refused', async () => {
    const {page, asked, close} = await openList();
    for (const [typo, to, words] of [
      ['', 'smile', 'Enter both tags.'],
      ['smlie', '', 'Enter both tags.'],
      ['a,b', 'smile', 'a,b cannot be a tag\'s name.'],
      ['smlie', '-smile', '-smile cannot be a tag\'s name.'],
      ['Smile', 'smile', 'Those are the same tag.'],
    ]) {
      await addPair(page, 0, typo, to);
      assert.equal(await noteOf(page, 0), words);
    }
    assert.deepEqual(asked, []);
    for (const [typo, to, words] of [
      ['four_posts', 'smile', 'four_posts is a real tag with 4 posts. ' +
          'Add it as a watch pair instead.'],
      ['down_tag', 'smile',
        'Could not check down_tag with Danbooru. Try again.'],
      ['long_hair', 'logn_hair', 'long_hair is a real tag with 6481879 ' +
          'posts. Add it as a watch pair instead.'],
    ]) {
      await addPair(page, 0, typo, to);
      assert.equal(await noteOf(page, 0), words);
    }
    assert.deepEqual(await storedDict(page), LISTS);
    await close();
  });

  test('a saved typo given as the correct tag is followed', async () => {
    const dict = {...LISTS, typos: {
      ...LISTS.typos,
      nwe_typo: {to: 'few_posts', addedAt: 1, uses: 0, lastUsedAt: 0},
    }};
    const {page, asked, close} = await openList({dict});
    await addPair(page, 0, 'smile_x', 'smlie');
    assert.equal(await noteOf(page, 0), 'Added: smile_x → smile');
    // Only the typo is looked up.
    assert.equal(asked.length, 1);
    // A pair that would lead back to its own typo is refused.
    await addPair(page, 0, 'few_posts', 'nwe_typo');
    assert.equal(
        await noteOf(page, 0),
        'nwe_typo is itself saved as a typo of few_posts.');
    assert.equal((await storedDict(page)).typos.few_posts, undefined);
    await close();
  });

  test('a correct tag with no posts is asked about once', async () => {
    for (const [to, words] of [
      ['no_such_tag', 'no_such_tag has no posts.'],
      ['old_tag', 'old_tag has no posts.'],
      ['down_there', 'Could not check down_there.'],
    ]) {
      const {page, close} = await openList();
      const add = section(page, 0).locator('.mtf-add button');
      await addPair(page, 0, 'nwe_typo', to);
      assert.equal(await noteOf(page, 0), words);
      assert.equal(await add.textContent(), 'Add anyway');
      assert.deepEqual(await storedDict(page), LISTS);
      // Another tag is another question.
      await section(page, 0).locator('.mtf-add input').nth(1).type('x');
      assert.equal(await add.textContent(), 'Add');
      assert.equal(await noteOf(page, 0), '');
      await addPair(page, 0, 'nwe_typo', to);
      assert.equal(await add.textContent(), 'Add anyway');
      await add.click();
      await page.waitForFunction(
          () => document.querySelector('.mtf-note').textContent
              .startsWith('Added'));
      assert.equal(await noteOf(page, 0), `Added: nwe_typo → ${to}`);
      assert.equal(await add.textContent(), 'Add');
      assert.equal((await storedDict(page)).typos.nwe_typo.to, to);
      await close();
    }
  });

  test('a watch pair is added by the tags Danbooru has', async () => {
    const {page, close} = await openList();
    await addPair(page, 1, 'LongHair', 'Blue Eyes');
    assert.equal(await noteOf(page, 1), 'Added: long_hair → blue_eyes');
    assert.deepEqual((await sections(page))[1], [
      'Watch pairs (2)',
      'long_hair → blue_eyesRemove',
      'tatara_kogasa → kogalRemove',
    ]);
    assert.deepEqual(
        (await storedDict(page)).watches.long_hair.to, 'blue_eyes');
    await close();
  });

  test('a watch pair that cannot work is refused or asked about',
      async () => {
        const {page, close} = await openList();
        const add = section(page, 1).locator('.mtf-add button');
        for (const [tag, to, words, label] of [
          ['longhair', 'long_hair', 'Those are the same tag.', 'Add'],
          ['logn_hair', 'kogal', 'logn_hair has no posts.', 'Add anyway'],
          ['no_tag', 'none_too', 'no_tag and none_too have no posts.',
            'Add anyway'],
          ['down_tag', 'kogal', 'Could not check the tags with Danbooru.',
            'Add anyway'],
        ]) {
          await addPair(page, 1, tag, to);
          assert.equal(await noteOf(page, 1), words);
          assert.equal(await add.textContent(), label);
        }
        // A saved typo never gets onto a post.
        await addPair(page, 1, 'logn_hair', 'kogal');
        await add.click();
        await page.waitForFunction(
            () => document.querySelectorAll('.mtf-note')[1].textContent
                .includes('Remove that pair'));
        assert.equal(
            await noteOf(page, 1),
            'logn_hair is saved as a typo of long_hair. Remove that pair ' +
                'first.');
        assert.deepEqual(await storedDict(page), LISTS);
        // A tag nobody uses can be watched all the same.
        await addPair(page, 1, 'no_tag', 'kogal');
        await add.click();
        await page.waitForFunction(
            () => document.querySelectorAll('.mtf-note')[1].textContent
                .startsWith('Added'));
        assert.equal((await storedDict(page)).watches.no_tag.to, 'kogal');
        await close();
      });

  /** LISTS as an export holds them. */
  const {version: listsVersion, ...LIST_PARTS} = LISTS;
  /**
   * @param {!Object} lists
   * @return {string} An export of those lists.
   */
  const exportOf = lists => JSON.stringify({
    format: 'mtf-export',
    version: listsVersion,
    exportedAt: '2026-12-06T00:00:00.000Z',
    ...lists,
  });
  /** An export with something for each list, and something of each kind. */
  const INCOMING = {
    typos: {
      logn_hair: {to: 'long_hair', addedAt: 1, uses: 9, lastUsedAt: 9},
      smlie: {to: 'smirk', addedAt: 1, uses: 0, lastUsedAt: 0},
      few_posts: {to: 'smile', addedAt: 40, uses: 2, lastUsedAt: 50},
      four_posts: {to: 'smile', addedAt: 41, uses: 0, lastUsedAt: 0},
      brand_new: {to: 'kogal', addedAt: 42, uses: 0, lastUsedAt: 0},
      no_target: {to: 'no_such_tag', addedAt: 47, uses: 0, lastUsedAt: 0},
    },
    watches: {smile: {to: 'smirk', addedAt: 43}},
    ignored: {rare_tag: 1, third_rare_tag: 44},
    picks: {'kog tatara_kogasa': 1, 'hair long_hair': 45, 'bad': 46},
  };
  const INCOMING_LOOKUP = '/tags.json?search[name_space]=few_posts+smile+' +
      'four_posts+brand_new+kogal+no_target+no_such_tag' +
      '&only=name,post_count&limit=1000';
  const INCOMING_PREVIEW = [
    ['Typo pairs (3)',
      '[x] few_posts → smile',
      '[x] brand_new → kogal',
      '[ ] no_target → no_such_tag · no_such_tag has no posts'],
    ['Watch pairs (1)', '[x] smile → smirk'],
    ['Ignored tags (1)', '[x] third_rare_tag'],
    ['Kept picks (1)', '[x] hair → long_hair'],
    ['Left out (2)',
      'smlie → smirk · on your lists already, with another meaning',
      'four_posts → smile · a tag in real use, not a typo'],
  ];
  const FILE_INPUT = '.mtf-dialog input[type=file]';

  /**
   * Waits for the Export / Import section's line to start with some
   * words.
   *
   * @param {!Object} page
   * @param {string} words
   * @return {!Promise<string>} The whole line.
   */
  async function said(page, words) {
    await page.waitForFunction(
        start => document.querySelectorAll('.mtf-note')[4].textContent
            .startsWith(start),
        words);
    return noteOf(page, 4);
  }

  /**
   * @param {!Object} page
   * @param {string} text The file's content.
   * @param {string=} name
   */
  const chooseFile = (page, text, name = 'lists.json') =>
    page.setInputFiles(FILE_INPUT, {
      name,
      mimeType: 'application/json',
      buffer: Buffer.from(text),
    });

  /**
   * @param {!Object} page
   * @return {!Promise<!Array<!Array<string>>>} The preview's groups:
   *     each one's heading and rows, a tick shown as [x] or [ ].
   */
  async function previewOf(page) {
    await page.waitForSelector('.mtf-preview:not([hidden])');
    return page.locator('.mtf-preview-group').evaluateAll(
        groups => groups.map(group => [
          group.querySelector('.mtf-check-all').textContent,
          ...[...group.querySelectorAll('li')].map(row => {
            const box = row.querySelector('input');
            return (box ? (box.checked ? '[x] ' : '[ ] ') : '') +
                row.textContent;
          }),
        ]));
  }

  const previewShown = page =>
    page.locator('.mtf-preview').isVisible();
  const focused = page => page.evaluate(
      () => document.activeElement.textContent ||
          document.activeElement.getAttribute('aria-label'));

  test('Export saves the lists as a file', async () => {
    const {page, asked, problems, close} = await openList();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('.mtf-dialog button:text-is("Download file")'),
    ]);
    const name = download.suggestedFilename();
    assert.match(name, /^mistyped-tag-fixer-\d{4}-\d\d-\d\d\.json$/);
    assert.equal(await noteOf(page, 4), `Saved as ${name}.`);
    const fs = require('node:fs');
    const text = fs.readFileSync(await download.path(), 'utf8');
    const {exportedAt, ...rest} = JSON.parse(text);
    assert.deepEqual(
        rest, {format: 'mtf-export', version: 1, ...LIST_PARTS});
    assert.ok(Math.abs(Date.parse(exportedAt) - Date.now()) < 60000);
    // One value a line: a file a person can read.
    assert.match(text, /\n {2}"typos": \{\n {4}"logn_hair": \{\n/);
    // The file is what Import reads: here already, every entry of it.
    await chooseFile(page, text, name);
    assert.equal(
        await said(page, '0 entries'),
        '0 entries to add, 7 here already. Nothing to import.');
    assert.equal(await previewShown(page), false);
    assert.deepEqual(asked, []);
    assert.deepEqual(problems, []);
    await close();
  });

  test('Export copies the lists to the clipboard', async () => {
    const {page, close} = await openList();
    await page.context().grantPermissions(
        ['clipboard-read', 'clipboard-write']);
    const box = page.locator('textarea[aria-label="Exported lists"]');
    assert.equal(await box.isVisible(), false);
    await page.click('.mtf-dialog button:text-is("Copy to clipboard")');
    assert.equal(await said(page, 'Cop'), 'Copied to the clipboard.');
    const text = await page.evaluate(() => navigator.clipboard.readText());
    const {exportedAt, ...rest} = JSON.parse(text);
    assert.deepEqual(
        rest, {format: 'mtf-export', version: 1, ...LIST_PARTS});
    assert.equal(typeof exportedAt, 'string');
    assert.equal(await box.isVisible(), false);
    // No clipboard: the text is shown, selected for a copy by hand.
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('no'));
    });
    await page.click('.mtf-dialog button:text-is("Copy to clipboard")');
    assert.equal(await said(page, 'Copy the'), 'Copy the selected text.');
    assert.equal(await box.isVisible(), true);
    assert.deepEqual(await box.evaluate(box => [
      document.activeElement === box, box.readOnly,
      box.selectionStart, box.selectionEnd === box.value.length,
      Object.keys(JSON.parse(box.value)).join(' '),
    ]), [true, true, 0, true,
      'format version exportedAt typos watches ignored picks']);
    // It goes away again when it is not needed.
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.resolve();
    });
    await page.click('.mtf-dialog button:text-is("Copy to clipboard")');
    await page.waitForFunction(() => document.querySelector(
        'textarea[aria-label="Exported lists"]').hidden);
    assert.equal(await box.inputValue(), '');
    await close();
  });

  test('Import shows what a file would add, and adds what is ticked',
      async () => {
        const {page, asked, problems, close} = await openList();
        // The button opens the browser's file window.
        const [chooser] = await Promise.all([
          page.waitForEvent('filechooser'),
          page.click('.mtf-dialog button:text-is("Choose file…")'),
        ]);
        assert.equal(chooser.isMultiple(), false);
        await chooser.setFiles({
          name: 'lists.json',
          mimeType: 'application/json',
          buffer: Buffer.from(exportOf(INCOMING)),
        });
        assert.deepEqual(await previewOf(page), INCOMING_PREVIEW);
        assert.equal(
            await page.textContent('.mtf-preview > .mtf-muted'),
            '6 entries to add, 3 here already, 2 left out, 1 not usable. ' +
                'Nothing is changed until you press Import.');
        // Danbooru is asked once: about the typos that are on no list
        // here, and the tags they are typos of.
        assert.deepEqual(asked, [INCOMING_LOOKUP]);
        assert.equal(await focused(page), 'Import preview');
        assert.equal(await noteOf(page, 4), '');
        // The way in is put away while the preview is up.
        assert.equal(
            await page.locator('.mtf-dialog button:text-is("Choose file…")')
                .isVisible(),
            false);
        assert.equal(
            await page.textContent('.mtf-preview button.button-primary'),
            'Import 5 entries');
        // Nothing is stored yet.
        assert.deepEqual(await storedDict(page), LISTS);
        // Unticking one and ticking the doubtful one.
        await page.uncheck('.mtf-preview label:has-text("brand_new") input');
        await page.check('.mtf-preview label:has-text("no_target") input');
        await page.uncheck(
            '.mtf-preview label:has-text("third_rare_tag") input');
        assert.equal(
            await page.textContent('.mtf-preview button.button-primary'),
            'Import 4 entries');
        assert.deepEqual(await storedDict(page), LISTS);
        await page.click('.mtf-preview button.button-primary');
        assert.equal(
            await said(page, 'Imported'),
            'Imported 2 typo pairs, 1 watch pair, 0 ignored tags and ' +
                '1 kept pick.');
        assert.deepEqual(await storedDict(page), {
          version: 1,
          typos: {
            ...LISTS.typos,
            // Uses are this browser's: an imported pair starts at none.
            few_posts: {to: 'smile', addedAt: 40, uses: 0, lastUsedAt: 0},
            no_target:
                {to: 'no_such_tag', addedAt: 47, uses: 0, lastUsedAt: 0},
          },
          watches: {...LISTS.watches, smile: {to: 'smirk', addedAt: 43}},
          ignored: LISTS.ignored,
          // A pick kept here keeps its time.
          picks: {...LISTS.picks, 'hair long_hair': 45},
        });
        assert.deepEqual(
            (await sections(page)).map(rows => rows[0]),
            ['Typo pairs (5)', 'Watch pairs (2)', 'Ignored tags (2)',
              'Kept picks (2)', 'Export / Import']);
        assert.equal(await previewShown(page), false);
        assert.equal(await page.locator('.mtf-preview *').count(), 0);
        assert.equal(await focused(page), 'Choose file…');
        // Not asked again for the import itself.
        assert.deepEqual(asked, [INCOMING_LOOKUP]);
        // The same file can be chosen again: what was left is offered.
        await chooseFile(page, exportOf(INCOMING));
        assert.deepEqual((await previewOf(page)).slice(0, 2), [
          ['Typo pairs (1)', '[x] brand_new → kogal'],
          ['Ignored tags (1)', '[x] third_rare_tag'],
        ]);
        assert.deepEqual(problems, []);
        await close();
      });

  test('Import takes a pasted export, and Cancel changes nothing',
      async () => {
        const {page, asked, close} = await openList();
        const box = page.locator('textarea[aria-label="Export to import"]');
        const paste = page.locator(
            '.mtf-dialog button:text-is("Paste text…")');
        assert.equal(await box.isVisible(), false);
        assert.equal(await paste.getAttribute('aria-expanded'), 'false');
        await paste.click();
        assert.equal(await paste.getAttribute('aria-expanded'), 'true');
        assert.equal(
            await box.evaluate(box => document.activeElement === box), true);
        await page.click('.mtf-dialog button:text-is("Preview")');
        assert.equal(await said(page, 'Paste'),
            'Paste an export into the box first.');
        await box.fill(exportOf(INCOMING));
        await page.click('.mtf-dialog button:text-is("Preview")');
        assert.deepEqual(await previewOf(page), INCOMING_PREVIEW);
        assert.equal(await box.isVisible(), false);
        assert.equal(await paste.isVisible(), false);
        await page.click('.mtf-preview button:text-is("Cancel")');
        assert.equal(await previewShown(page), false);
        assert.equal(await focused(page), 'Choose file…');
        assert.equal(await paste.getAttribute('aria-expanded'), 'false');
        assert.deepEqual(await storedDict(page), LISTS);
        assert.deepEqual(asked, [INCOMING_LOOKUP]);
        // The second press puts the box away again.
        await paste.click();
        await paste.click();
        assert.equal(await box.isVisible(), false);
        await close();
      });

  test('a list\'s box ticks all of it, and a long list comes in parts',
      async () => {
        const ignored = {};
        for (let i = 0; i < 250; i++) {
          ignored[`new_tag_${String(i).padStart(3, '0')}`] = 5;
        }
        const {page, close} = await openList();
        await chooseFile(page, exportOf({
          ignored,
          watches: {cat: {to: 'dog', addedAt: 1}},
          typos: {smlie: {to: 'smirk', addedAt: 1}},
        }));
        const preview = await previewOf(page);
        assert.deepEqual(preview.map(group => [group[0], group.length - 1]), [
          ['Watch pairs (1)', 1], ['Ignored tags (250)', 20],
          ['Left out (1)', 1],
        ]);
        const group = page.locator('.mtf-preview-group').nth(1);
        const all = group.locator('label.mtf-check-all input');
        const state = () => all.evaluate(
            box => [box.checked, box.indeterminate]);
        const importText = () =>
          page.textContent('.mtf-preview button.button-primary');
        assert.deepEqual(await state(), [true, false]);
        assert.equal(await importText(), 'Import 251 entries');
        await group.locator('li input').nth(3).uncheck();
        assert.deepEqual(await state(), [false, true]);
        assert.equal(await importText(), 'Import 250 entries');
        // More of the list: the focus goes to the first new row, and
        // the rows not shown yet were ticked all along.
        await group.locator('button:text-is("Show 100 more")').click();
        assert.equal(await group.locator('li').count(), 120);
        assert.equal(
            await page.evaluate(() => document.activeElement.closest('li')
                .textContent),
            'new_tag_020');
        await group.locator('button:text-is("Show 100 more")').click();
        assert.equal(await group.locator('li').count(), 220);
        await group.locator('button:text-is("Show 30 more")').click();
        assert.equal(await group.locator('li').count(), 250);
        assert.equal(await group.locator('button').count(), 1);
        assert.equal(await group.locator('button').isVisible(), false);
        assert.equal(await group.locator('li input:checked').count(), 249);
        // The list's own box: none, then all.
        await all.click();
        assert.deepEqual(await state(), [true, false]);
        assert.equal(await group.locator('li input:checked').count(), 250);
        await all.click();
        assert.deepEqual(await state(), [false, false]);
        assert.equal(await group.locator('li input:checked').count(), 0);
        assert.equal(await importText(), 'Import 1 entry');
        await page.uncheck('.mtf-preview label:has-text("cat") input');
        assert.equal(await importText(), 'Import 0 entries');
        assert.equal(
            await page.isDisabled('.mtf-preview button.button-primary'),
            true);
        await all.click();
        await group.locator('li input').nth(0).uncheck();
        await page.click('.mtf-preview button.button-primary');
        assert.equal(
            await said(page, 'Imported'),
            'Imported 0 typo pairs, 0 watch pairs, 249 ignored tags and ' +
                '0 kept picks.');
        const stored = await storedDict(page);
        assert.equal(Object.keys(stored.ignored).length, 251);
        assert.equal('new_tag_000' in stored.ignored, false);
        assert.deepEqual(stored.watches, LISTS.watches);
        await close();
      });

  test('Import refuses what it cannot take', async () => {
    const {page, asked, close} = await openList();
    const refused = async (text, words) => {
      await page.evaluate(() => {
        document.querySelectorAll('.mtf-note')[4].textContent = '';
      });
      await chooseFile(page, text);
      assert.equal(await said(page, words.slice(0, 12)), words);
      assert.equal(await previewShown(page), false);
    };
    await refused('', 'That file is empty.');
    await refused(' \n', 'That file is empty.');
    await refused('logn_hair long_hair',
        'That is not an export of this script: it is not JSON.');
    await refused(exportOf(INCOMING).slice(0, -1),
        'That is not an export of this script: it is not JSON.');
    // The lists as the browser stores them say nothing of what they are.
    await refused(JSON.stringify(LISTS),
        'That is not an export of this script.');
    await refused(JSON.stringify({format: 'mtf-export', typos: {}}),
        'That is not an export of this script.');
    await refused(exportOf({typos: []}),
        'That is not an export of this script.');
    await refused(
        JSON.stringify({format: 'mtf-export', version: 2, typos: {}}),
        'That export is from a newer version of this script. Update ' +
            'the script first.');
    // Too large to be one: not read at all.
    await page.evaluate(() => {
      window.fileReads = 0;
      const text = File.prototype.text;
      File.prototype.text = function() {
        window.fileReads++;
        return text.call(this);
      };
    });
    await refused(' '.repeat(4000001),
        'That is too large to be an export of this script.');
    assert.equal(await page.evaluate(() => window.fileReads), 0);
    await refused(' '.repeat(4000000), 'That file is empty.');
    assert.equal(await page.evaluate(() => window.fileReads), 1);
    assert.deepEqual(asked, []);
    // Danbooru cannot say whether the typos are real tags: nothing.
    await refused(
        exportOf({typos: {
          down_tag: {to: 'smile'}, brand_new: {to: 'kogal'},
        }, watches: {cat: {to: 'dog'}}}),
        'Could not check the typo pairs with Danbooru. Nothing was ' +
            'imported.');
    assert.deepEqual(await storedDict(page), LISTS);
    assert.equal(
        await page.locator('.mtf-dialog.mtf-busy').count(), 0);
    // Nothing usable in it.
    asked.length = 0;
    await refused(
        exportOf({typos: {'Bad Name': {to: 'x'}}, ignored: {'a,b': 1}}),
        '0 entries to add, 2 not usable. Nothing to import.');
    assert.deepEqual(asked, []);
    // An import with no new typo asks Danbooru nothing.
    await chooseFile(page, exportOf({watches: {cat: {to: 'dog'}}}));
    assert.deepEqual(
        await previewOf(page), [['Watch pairs (1)', '[x] cat → dog']]);
    assert.deepEqual(asked, []);
    await close();
  });

  test('an import is planned again on what is stored when it is pressed',
      async () => {
        const {page, close} = await openList();
        await chooseFile(page, exportOf({
          typos: {brand_new: {to: 'kogal', addedAt: 42}},
          watches: {cat: {to: 'dog', addedAt: 43}},
          ignored: {third_rare_tag: 44},
        }));
        assert.equal((await previewOf(page)).length, 3);
        // Another tab changes the lists meanwhile.
        await page.evaluate(key => {
          const dict = JSON.parse(localStorage.getItem(key));
          dict.watches.brand_new = {to: 'smile', addedAt: 50};
          dict.watches.cat = {to: 'cat_ears', addedAt: 51};
          dict.ignored.fourth_rare_tag = 52;
          localStorage.setItem(key, JSON.stringify(dict));
        }, STORAGE_KEY);
        await page.click('.mtf-preview button.button-primary');
        assert.equal(
            await said(page, 'Imported'),
            'Imported 0 typo pairs, 0 watch pairs, 1 ignored tag and ' +
                '0 kept picks. 2 entries left out: here already with ' +
                'another meaning, or not usable.');
        assert.deepEqual(await storedDict(page), {
          ...LISTS,
          watches: {
            ...LISTS.watches,
            brand_new: {to: 'smile', addedAt: 50},
            cat: {to: 'cat_ears', addedAt: 51},
          },
          ignored: {
            ...LISTS.ignored, fourth_rare_tag: 52, third_rare_tag: 44,
          },
        });
        await close();
      });

  test('a file\'s names are shown as text, and its times set back',
      async () => {
        const {page, problems, close} = await openList({dict: {version: 1}});
        const later = Date.now() + 365 * 24 * 60 * 60 * 1000;
        await page.evaluate(() => {
          window.xss = 0;
        });
        await chooseFile(page, exportOf({
          typos: {
            '<img/src=x/onerror=xss++>':
                {to: '<b>bold</b>', addedAt: later, uses: 5,
                  lastUsedAt: later},
            'constructor': {to: 'tostring', addedAt: 1},
          },
          watches: {'"><script>xss++</script>': {to: 'smile', addedAt: 1}},
          ignored: {'javascript:xss++': later},
          picks: {'<i> <u>': 1},
        }), '<img src=x onerror=xss++>.json');
        assert.deepEqual(await previewOf(page), [
          ['Typo pairs (2)',
            '[ ] <img/src=x/onerror=xss++> → <b>bold</b>' +
                ' · <b>bold</b> has no posts',
            '[ ] constructor → tostring · tostring has no posts'],
          ['Watch pairs (1)', '[x] "><script>xss++</script> → smile'],
          ['Ignored tags (1)', '[x] javascript:xss++'],
          ['Kept picks (1)', '[x] <i> → <u>'],
        ]);
        assert.equal(
            await page.locator('.mtf-dialog :is(b, i, u, img, script)')
                .count(),
            0);
        await page.check('.mtf-preview label:has-text("<img") input');
        const before = Date.now();
        await page.click('.mtf-preview button.button-primary');
        await said(page, 'Imported 1 typo pair, 1 watch pair');
        const stored = await storedDict(page);
        const typo = stored.typos['<img/src=x/onerror=xss++>'];
        assert.equal(typo.to, '<b>bold</b>');
        assert.equal(typo.uses, 0);
        assert.ok(typo.addedAt <= Date.now() && typo.addedAt >= before - 60000);
        assert.ok(stored.ignored['javascript:xss++'] <= Date.now());
        assert.equal(
            await page.locator('.mtf-dialog :is(b, i, u, img, script)')
                .count(),
            0);
        assert.equal(await page.evaluate(() => window.xss), 0);
        assert.deepEqual(problems, []);
        await close();
      });

  test('names are shown as text, and keys stay in the window',
      async () => {
        const dict = {...LISTS, typos: {
          '<b>x</b>': {to: '<i>y</i>', addedAt: 1, uses: 0, lastUsedAt: 0},
        }, ignored: {'<img/src=x>': 1}};
        const {page, posted, close} = await openList({dict});
        assert.deepEqual((await sections(page))[0], [
          'Typo pairs (1)', '<b>x</b> → <i>y</i> · not used yetRemove',
        ]);
        assert.equal(
            await page.locator('.mtf-dialog :is(b, i, img)').count(), 0);
        await page.evaluate(() => {
          window.heard = [];
          for (const type of ['keydown', 'keypress', 'keyup']) {
            document.addEventListener(type, () => window.heard.push(type));
          }
        });
        await page.focus('.mtf-add input');
        await page.keyboard.type('ea');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await page.keyboard.type('f');
        assert.deepEqual(await page.evaluate(() => window.heard), []);
        assert.deepEqual(posted, []);
        await close();
      });

  test('a pair added in the window is used on the next submit',
      async () => {
        const {page, posted, close} = await openList({dict: {
          version: 1, typos: {}, watches: {}, ignored: {}, picks: {},
        }});
        await addPair(page, 0, 'few_posts', 'smile');
        await page.keyboard.press('Escape');
        await page.fill('#post_tag_string', '1girl few_posts solo');
        await page.click('#form input[type="submit"]');
        await page.waitForURL(url => true, {waitUntil: 'load'});
        assert.deepEqual(posted, ['1girl smile solo']);
        await close();
      });
});

describe('autocomplete picks', {skip: SKIP}, () => {
  // What the site listed for `kog` on 2026-12-06.
  const KOG_MENU = [
    'tatara_kogasa', 'kogal', 'tsukioka_kogane', 'koga_mitsuki',
    'kogitsunemaru', 'koganei_niko', 'kogure_ruka', 'koga_koharu',
    'kogami_akira', 'kogatarou',
  ];
  const KOG_PICK = {
    typed: 'kog',
    chosen: 'tatara_kogasa',
    others: [
      'kogal', 'koga_mitsuki', 'kogitsunemaru', 'koganei_niko',
      'kogure_ruka', 'koga_koharu', 'kogami_akira', 'kogatarou',
    ],
  };
  const NO_LISTS =
      {version: 1, typos: {}, watches: {}, ignored: {}, picks: {}};

  /**
   * Gives the page's tag box a stand-in for Danbooru's autocomplete:
   * the menu as autocomplete_component.html.erb draws it, hidden until
   * `showMenu()`, and Tab as Autocomplete.onTab and insertCompletion
   * handle it (autocomplete.js at 3315bd4).
   *
   * @param {!Object} page
   * @param {!Array<string|!Array<string>>} items Each a tag, or
   *     [tag, type, the alias it was found by].
   * @param {string=} field The field the menu is of, in place of the
   *     tag box.
   */
  async function addMenu(page, items, field = '#post_tag_string') {
    await page.evaluate(([items, field]) => {
      const menu = document.createElement('ul');
      menu.className = 'ui-autocomplete ui-front ui-menu ui-widget';
      menu.style.display = 'none';
      for (const item of items) {
        const [value, type = 'tag-word', alias = ''] = [].concat(item);
        const li = document.createElement('li');
        li.className = 'ui-menu-item';
        li.dataset.autocompleteType = type;
        li.dataset.autocompleteValue = value;
        li.dataset.autocompleteIsDeprecated = 'false';
        const wrapper = document.createElement('div');
        wrapper.className = 'ui-menu-item-wrapper';
        if (alias) {
          const span = document.createElement('span');
          span.className = 'autocomplete-antecedent';
          span.textContent = alias.replace(/_/g, ' ');
          wrapper.append(span, ' → ');
        }
        wrapper.append(value.replace(/_/g, ' '));
        li.append(wrapper);
        menu.append(li);
      }
      document.body.append(menu);
      window.showMenu = (active = -1) => {
        menu.style.display = 'block';
        if (active >= 0) {
          menu.children[active].firstChild.classList.add('ui-state-active');
        }
      };
      const box = document.querySelector(field);
      box.addEventListener('keydown', event => {
        if (event.key !== 'Tab' || event.shiftKey ||
            menu.style.display === 'none') {
          return;
        }
        const active = menu.querySelector('.ui-state-active');
        const completion = (active ? active.closest('li') : menu.children[0])
            .dataset.autocompleteValue;
        const trim = text => text.replace(/^[ \t]+|[ \t]+$/gm, '');
        let caret = box.selectionStart;
        caret += box.value.substring(caret).match(/\S*/)[0].length;
        let before = trim(box.value.substring(0, caret));
        const after = trim(box.value.substring(caret));
        const word = before.match(/\S*$/)[0];
        const prefix =
            word.match(/^[-~(]*(?:char:|art:|copy:|gen:|meta:)?/)[0];
        before = before.slice(0, before.length - word.length) + prefix +
            completion + ' ';
        box.value = before + (after ? ' ' + after : '');
        box.selectionStart = box.selectionEnd = before.length;
        menu.style.display = 'none';
        event.preventDefault();
      });
    }, [items, field]);
  }

  /**
   * Types into the tag box, opens the menu and presses a key.
   *
   * @param {!Object} page
   * @param {string} text
   * @param {{active: (number|undefined), key: (string|undefined),
   *     menu: (boolean|undefined), left: (number|undefined)}=} how
   *     `active`: the item the menu points at; `key`: the key in
   *     place of Tab; `menu` false: the menu stays shut; `left`: how
   *     far the caret goes back first.
   * @return {!Promise<string>} The tag box's text afterwards.
   */
  async function typeAndTab(page, text, how = {}) {
    await page.focus('#post_tag_string');
    await page.keyboard.type(text);
    for (let index = 0; index < (how.left ?? 0); index++) {
      await page.keyboard.press('ArrowLeft');
    }
    if (how.menu !== false) {
      await page.evaluate(active => window.showMenu(active), how.active ?? -1);
    }
    await page.keyboard.press(how.key ?? 'Tab');
    // The pick is noted once the key is handled.
    await page.evaluate(() => new Promise(done => setTimeout(done, 20)));
    return page.inputValue('#post_tag_string');
  }

  /**
   * @param {!Object} page
   * @return {!Promise<!Array>} The picks in the note the page's form
   *     leaves when it is sent.
   */
  async function notedPicks(page) {
    await page.click('#form input[type=submit]');
    await page.waitForFunction(() => document.title === 'saved');
    return page.evaluate(
        key => JSON.parse(sessionStorage.getItem(key)).picks, PENDING_KEY);
  }

  test('Tab on a first item the text does not start is noted',
      async () => {
        const {page, problems, close} = await open('/posts/123');
        await addMenu(page, KOG_MENU);
        assert.equal(
            await typeAndTab(page, '1girl kog'), '1girl tatara_kogasa ');
        assert.deepEqual(await notedPicks(page), [KOG_PICK]);
        assert.deepEqual(problems, []);
        await close();
      });

  test('a whole tag that an older menu replaced is noted', async () => {
    const {page, close} = await open('/uploads/5');
    await addMenu(page, KOG_MENU);
    assert.equal(await typeAndTab(page, 'Kogal'), 'tatara_kogasa ');
    assert.deepEqual(
        await notedPicks(page),
        [{typed: 'kogal', chosen: 'tatara_kogasa', others: ['kogal']}]);
    await close();
  });

  test('the word the caret is in is the text', async () => {
    const {page, close} = await open('/posts/123');
    await addMenu(page, KOG_MENU);
    // Danbooru puts its own space after the tag.
    assert.equal(
        await typeAndTab(page, '1girl kog solo', {left: 6}),
        '1girl tatara_kogasa  solo');
    assert.deepEqual(await notedPicks(page), [KOG_PICK]);
    await close();
  });

  test('what was pointed at or completed is not noted', async () => {
    for (const [text, how, menu, expected] of [
      // The second item, by the arrow keys or the mouse.
      ['kog', {active: 1}, KOG_MENU, 'kogal '],
      // The first item, pointed at.
      ['kog', {active: 0}, KOG_MENU, 'tatara_kogasa '],
      // The start of a tag.
      ['long_h', {}, ['long_hair', 'long_hair_between_eyes'], 'long_hair '],
      // The start of an alias.
      ['sakura', {}, [['cherry_blossoms', 'tag-word', 'sakura'],
        'sakura_miko'], 'cherry_blossoms '],
      // A tag to take off, and one with a category.
      ['-kog', {}, KOG_MENU, '-tatara_kogasa '],
      ['char:kog', {}, KOG_MENU, 'char:tatara_kogasa '],
      // The same, with the tag itself elsewhere in the box.
      ['tatara_kogasa char:kog', {}, KOG_MENU,
        'tatara_kogasa char:tatara_kogasa '],
      // What is no tag.
      ['kog', {}, [['tatara_kogasa', 'user'], 'kogal'], 'tatara_kogasa '],
      // No menu, and keys that take nothing.
      ['kog', {menu: false}, KOG_MENU, 'kog'],
      ['kog', {key: 'Shift+Tab'}, KOG_MENU, 'kog'],
      ['kog', {key: 'Enter'}, KOG_MENU, 'kog\n'],
    ]) {
      const {page, problems, close} = await open('/posts/123');
      await addMenu(page, menu);
      assert.equal(await typeAndTab(page, text, how), expected, text);
      assert.deepEqual(await notedPicks(page), [], text);
      assert.deepEqual(problems, [], text);
      await close();
    }
  });

  test('a pick whose tag was taken out again is not noted', async () => {
    const {page, close} = await open('/posts/123');
    await addMenu(page, KOG_MENU);
    await typeAndTab(page, 'kog');
    await page.fill('#post_tag_string', '1girl kogal ');
    assert.deepEqual(await notedPicks(page), []);
    await close();
  });

  test('a key in another field is left alone', async () => {
    const {page, problems, close} = await open('/posts/123');
    await addMenu(page, KOG_MENU);
    await page.fill('#tags', 'kog');
    await page.evaluate(() => window.showMenu());
    await page.keyboard.press('Tab');
    await page.fill('#post_tag_string', 'tatara_kogasa ');
    assert.deepEqual(await notedPicks(page), []);
    assert.deepEqual(problems, []);
    await close();
  });

  test('a pick in another text box is not the tag box\'s', async () => {
    const {page, close} = await open('/posts/123');
    await page.evaluate(() => {
      const other = document.createElement('textarea');
      other.id = 'other';
      document.body.append(other);
    });
    await addMenu(page, KOG_MENU, '#other');
    await page.focus('#other');
    await page.keyboard.type('kog');
    await page.evaluate(() => window.showMenu());
    await page.keyboard.press('Tab');
    assert.equal(await page.inputValue('#other'), 'tatara_kogasa ');
    await page.fill('#post_tag_string', 'tatara_kogasa ');
    assert.deepEqual(await notedPicks(page), []);
    await close();
  });

  const TAGS = [
    ['1girl', 0, 7000000],
    ['tatara_kogasa', 4, 18956],
    ['solo', 0, 5000000],
  ];
  const PICK_CARD = 'tatara_kogasa · you typed kog×Did you mean one of ' +
      'these? kogalkoga_mitsukikogitsunemaruKeepStop askingTypo list';
  const LOOKUP = '/tags.json?search[name_space]=kog&search[post_count]=>100' +
      '&search[is_deprecated]=false&only=name,post_count&limit=1000';

  /**
   * @param {!Object=} options open's, over a post that just got a tag
   *     the autocomplete put in.
   * @param {!Array<!Object>=} picks
   * @param {!Array=} tags
   * @param {!Array<string>=} added
   * @return {!Promise<!Object>} What open gives.
   */
  const openPost = (options = {}, picks = [KOG_PICK], tags = TAGS,
      added = ['tatara_kogasa']) =>
    open('/posts/123', {
      html: postPage({tags}),
      pending: {
        kind: 'edit',
        postId: 123,
        oldTags: tags.map(tag => tag[0]).filter(tag => !added.includes(tag)),
        explicit: [],
        picks,
        at: Date.now(),
      },
      dict: NO_LISTS,
      ...options,
    });
  const cardTexts = page => page.locator('.mtf-card').evaluateAll(
      cards => cards.map(card => card.textContent.replace(/\s+/g, ' ')));
  const storedDict = page => page.evaluate(
      key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
  const press = (page, text) =>
    page.click(`.mtf-card button:text-is("${text}")`);

  /**
   * Waits until the page has had Danbooru's answer for a while.
   *
   * @param {!Object} page
   * @param {!Array<string>} asked
   */
  async function answered(page, asked) {
    const started = Date.now();
    while (asked.length === 0 && Date.now() - started < 5000) {
      await page.waitForTimeout(20);
    }
    await page.waitForTimeout(100);
  }

  test('a picked tag that was added is asked about', async () => {
    const {page, asked, problems, close} = await openPost();
    await page.waitForSelector('.mtf-card');
    assert.deepEqual(await cardTexts(page), [PICK_CARD]);
    assert.equal(
        await page.getAttribute('.mtf-card', 'aria-label'),
        'Did you mean another tag? tatara_kogasa');
    assert.deepEqual(
        await page.locator('.mtf-chip').evaluateAll(
            chips => chips.map(chip => chip.getAttribute('aria-label'))),
        ['Swap for kogal', 'Swap for koga_mitsuki',
          'Swap for kogitsunemaru']);
    assert.equal(
        await page.getAttribute('.mtf-chip', 'title'), 'Swap for kogal');
    // Whether the text itself is a large tag is asked once.
    assert.deepEqual(asked, [LOOKUP]);
    assert.deepEqual(problems, []);
    await close();
  });

  test('a typed large tag is offered first, with Swap when alone',
      async () => {
        const large = [{name: 'shirt', post_count: 3102324}];
        const pick = {typed: 'shirt', chosen: 'tatara_kogasa', others: []};
        const {page, asked, close} = await openPost({similar: large}, [pick]);
        await page.waitForSelector('.mtf-card');
        assert.deepEqual(await cardTexts(page), [
          'tatara_kogasa · you typed shirt×Did you mean shirt?' +
              'SwapKeepStop askingTypo list',
        ]);
        assert.deepEqual(asked, [LOOKUP.replace('=kog&', '=shirt&')]);
        await close();
        const both = await openPost(
            {similar: [{name: 'kog', post_count: 101}]});
        await both.page.waitForSelector('.mtf-card');
        assert.match(
            (await cardTexts(both.page))[0],
            /Did you mean one of these\? kogkogalkoga_mitsukiKeep/);
        await both.close();
      });

  test('a typed tag that is in the menu is not looked up', async () => {
    const pick = {typed: 'kogal', chosen: 'tatara_kogasa', others: ['kogal']};
    const {page, asked, problems, close} = await openPost({}, [pick]);
    assert.deepEqual(await cardTexts(page), [
      'tatara_kogasa · you typed kogal×Did you mean kogal?' +
          'SwapKeepStop askingTypo list',
    ]);
    assert.deepEqual(asked, []);
    assert.deepEqual(problems, []);
    await close();
  });

  test('nothing is asked when no other tag could be meant', async () => {
    // The text is no large tag, and nothing else started with it.
    for (const similar of [[], [{name: 'shirt', post_count: 100}], 500]) {
      const pick = {typed: 'shirt', chosen: 'tatara_kogasa', others: []};
      const {page, asked, close} = await openPost({similar}, [pick]);
      await answered(page, asked);
      assert.deepEqual(await cardTexts(page), []);
      await close();
    }
    // The other tags are on the post too, or the tag was there before.
    const both = await openPost(
        {}, [{typed: 'kogal', chosen: 'tatara_kogasa', others: ['kogal']}],
        [...TAGS, ['kogal', 0, 12021]]);
    assert.deepEqual(await cardTexts(both.page), []);
    await both.close();
    const before = await openPost({}, [KOG_PICK], TAGS, ['solo']);
    await before.page.waitForTimeout(100);
    assert.deepEqual(await cardTexts(before.page), []);
    assert.deepEqual(before.asked, []);
    await before.close();
  });

  test('a failed lookup still asks about the menu\'s tags and typos',
      async () => {
        const tags = [...TAGS, ['logn_hair', 0, 1]];
        const {page, close} = await openPost(
            {similar: 500}, [KOG_PICK], tags, ['tatara_kogasa', 'logn_hair']);
        await page.waitForSelector('.mtf-card');
        assert.deepEqual(
            (await cardTexts(page)).map(text => text.split('×')[0]),
            ['tatara_kogasa · you typed kog',
              'logn_hair · new tag (1 post)']);
        await close();
      });

  test('a tag has one question: its watch pair\'s, else its pick\'s',
      async () => {
        const tags = [
          ...TAGS, ['kogla', 0, 1], ['logn_hair', 0, 1], ['hat', 0, 900000],
        ];
        const picks = [
          KOG_PICK,
          {typed: 'ko', chosen: 'kogla', others: ['kogal']},
          {typed: 'ha', chosen: 'hat', others: ['hair_bow']},
        ];
        const dict = {...NO_LISTS, watches: {hat: {to: 'cap', addedAt: 1}}};
        const {page, close} = await openPost(
            {dict}, picks, tags,
            ['tatara_kogasa', 'kogla', 'logn_hair', 'hat']);
        await page.waitForSelector('.mtf-card');
        assert.deepEqual(
            (await cardTexts(page)).map(text => text.split('×')[0]),
            ['hat · added', 'tatara_kogasa · you typed kog',
              'kogla · you typed ko']);
        // The fourth card waits its turn: the typo's.
        await page.click('.mtf-card .mtf-close');
        assert.deepEqual(
            (await cardTexts(page)).map(text => text.split('×')[0]),
            ['tatara_kogasa · you typed kog', 'kogla · you typed ko',
              'logn_hair · new tag (1 post)']);
        await close();
      });

  test('a chip swaps the tag for the one meant', async () => {
    const fixed = '1girl koga_mitsuki solo';
    const {page, asked, close} = await openPost({
      api: (method, url) => method === 'PUT' ? {} :
        url.pathname === '/posts/123.json' ?
          {id: 123, tag_string: fixed} : undefined,
    });
    await page.waitForSelector('.mtf-card');
    await page.click('.mtf-chip:text-is("koga_mitsuki")');
    await page.waitForFunction(() => document.title === 'post' &&
        !document.querySelector('.mtf-card'));
    assert.deepEqual(asked.slice(1), [
      'PUT /posts/123.json post%5Bold_tag_string%5D=' +
          '&post%5Btag_string%5D=-tatara_kogasa+koga_mitsuki',
      '/posts/123.json?only=id,tag_string',
    ]);
    // Nothing is remembered.
    assert.deepEqual(await storedDict(page), NO_LISTS);
    await close();
  });

  test('Swap swaps the one tag meant', async () => {
    const pick = {typed: 'kogal', chosen: 'tatara_kogasa', others: ['kogal']};
    const {page, asked, close} = await openPost({
      api: (method, url) => method === 'PUT' ? {} :
        url.pathname === '/posts/123.json' ?
          {id: 123, tag_string: '1girl kogal solo'} : undefined,
    }, [pick]);
    await press(page, 'Swap');
    await page.waitForFunction(() => document.title === 'post' &&
        !document.querySelector('.mtf-card'));
    assert.match(asked[0], /tag_string%5D=-tatara_kogasa\+kogal$/);
    await close();
  });

  test('Keep remembers the pick, which is not asked about again',
      async () => {
        const started = Date.now();
        const {page, asked, reload, close} = await openPost();
        await page.waitForSelector('.mtf-card');
        await press(page, 'Keep');
        assert.equal(await page.locator('.mtf-toasts').count(), 0);
        const dict = await storedDict(page);
        assert.deepEqual(Object.keys(dict.picks), ['kog tatara_kogasa']);
        assert.ok(dict.picks['kog tatara_kogasa'] >= started);
        assert.deepEqual(dict.ignored, {});
        asked.length = 0;
        await reload({
          kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
          explicit: [], picks: [KOG_PICK], at: Date.now(),
        });
        await page.waitForTimeout(100);
        assert.deepEqual(await cardTexts(page), []);
        assert.deepEqual(asked, []);
        // Other text for the same tag is another pick.
        await reload({
          kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
          explicit: [], picks: [{...KOG_PICK, typed: 'koga'}],
          at: Date.now(),
        });
        await page.waitForSelector('.mtf-card');
        assert.match((await cardTexts(page))[0], /you typed koga×/);
        await close();
      });

  test('Stop asking ignores the tag', async () => {
    const {page, asked, reload, close} = await openPost();
    await page.waitForSelector('.mtf-card');
    await press(page, 'Stop asking');
    assert.equal(await page.locator('.mtf-toasts').count(), 0);
    const dict = await storedDict(page);
    assert.deepEqual(Object.keys(dict.ignored), ['tatara_kogasa']);
    assert.deepEqual(dict.picks, {});
    asked.length = 0;
    await reload({
      kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
      explicit: [], picks: [{...KOG_PICK, typed: 'koga'}], at: Date.now(),
    });
    await page.waitForTimeout(100);
    assert.deepEqual(await cardTexts(page), []);
    assert.deepEqual(asked, []);
    await close();
  });

  test('a pick that cannot be remembered says so', async () => {
    const {page, close} = await openPost();
    await page.waitForSelector('.mtf-card');
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new Error('full');
      };
    });
    await press(page, 'Keep');
    assert.equal(
        await page.textContent('.mtf-card .mtf-note'), 'Could not save this.');
    await press(page, 'Stop asking');
    assert.equal(await page.locator('.mtf-card').count(), 1);
    await close();
  });

  test('a note with picks of no shape asks nothing and breaks nothing',
      async () => {
        const {page, problems, close} = await openPost(
            {}, [null, 'kog', {typed: 'kog'}, {chosen: 'tatara_kogasa'},
              {typed: 'K G', chosen: 'tatara_kogasa', others: ['kogal']},
              {typed: 'kog', chosen: 'Tatara Kogasa', others: ['kogal']},
              {typed: 'kog', chosen: 'tatara_kogasa', others: ['A B', 5]}]);
        await page.waitForTimeout(100);
        assert.deepEqual(await cardTexts(page), []);
        assert.deepEqual(problems, []);
        await close();
      });

  test('names in a pick card are text', async () => {
    const pick = {
      typed: '<b>x</b>',
      chosen: 'tatara_kogasa',
      others: ['<b>x</b>y', '<img/src=x>'],
    };
    const {page, problems, close} = await openPost({}, [pick]);
    await page.waitForSelector('.mtf-card');
    assert.equal(await page.locator('.mtf-card b, .mtf-card img').count(), 0);
    assert.match((await cardTexts(page))[0], /you typed <b>x<\/b>×/);
    assert.deepEqual(problems, []);
    await close();
  });

  test('a kept pick is removed in the typo list', async () => {
    const dict = {...NO_LISTS, picks: {'kog tatara_kogasa': 5}};
    const {page, close} = await open('/uploads/5', {dict});
    await page.click('.mtf-open');
    await page.click('button[aria-label="Remove kog tatara_kogasa"]');
    assert.deepEqual(await storedDict(page), NO_LISTS);
    assert.deepEqual(
        await page.locator('.mtf-section').nth(3).locator('li')
            .allTextContents(),
        ['None yet.']);
    await close();
  });
});

describe('in the manager\'s sandbox', {skip: SKIP}, () => {
  const fs = require('node:fs');
  const TAGS = [
    ['1girl', 0, 7000000],
    ['tatara_kogasa', 4, 30000],
    ['solo', 0, 5000000],
  ];

  /**
   * Runs the script as a manager with grants runs it: apart from the
   * page, which it reaches as `unsafeWindow`, and with Firefox's
   * `content` whose fetch goes out as the page. The stand-ins count
   * what goes through them.
   *
   * @param {!Object} page
   */
  async function runSandboxed(page) {
    const source = fs.readFileSync(SCRIPT_PATH, 'utf8');
    await page.evaluate(source => {
      window.viaContent = [];
      window.viaUnsafe = [];
      const unsafeWindow = new Proxy(window, {
        get(target, name) {
          if (name === 'Danbooru' || name === 'jQuery' || name === 'JSON') {
            window.viaUnsafe.push(String(name));
          }
          const value = Reflect.get(target, name);
          return typeof value === 'function' && name !== 'Danbooru' &&
              name !== 'jQuery' ? value.bind(target) : value;
        },
      });
      const content = {
        fetch: (url, init) => {
          window.viaContent.push(`${init.method ?? 'GET'} ${url}`);
          return window.fetch(url, init);
        },
      };
      // A page's own fetch must not be used.
      const fetch = () => Promise.reject(new Error('not the page\'s fetch'));
      new Function('unsafeWindow', 'content', 'fetch', source)(
          unsafeWindow, content, fetch);
    }, source);
  }

  test('Danbooru is asked as the page, with plain values', async () => {
    const fixed = '1girl kogal solo';
    const {page, asked, problems, close} = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      dict: {...DICT, watches: {tatara_kogasa: {to: 'kogal', addedAt: 1}}},
      api: (method, url) => method === 'PUT' ? {} :
        url.pathname === '/posts/123.json' ?
          {id: 123, tag_string: fixed} : undefined,
    });
    // The page as it is right after a save, and the script run apart.
    await page.evaluate(([key, value]) => {
      sessionStorage.setItem(key, JSON.stringify(value));
      document.querySelectorAll('.mtf-toasts, .mtf-menu-layer')
          .forEach(node => node.remove());
    }, [PENDING_KEY, {
      kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'], explicit: [],
      picks: [], at: Date.now(),
    }]);
    await runSandboxed(page);
    // A change not saved yet keeps the page from reloading.
    await page.fill('#post_tag_string', '1girl solo tatara_kogasa new_one');
    await page.click('.mtf-card button:text-is("Swap")');
    await page.waitForSelector('.mtf-card button:text-is("Reload")');
    assert.deepEqual(await page.evaluate(() => window.viaContent), [
      'PUT https://danbooru.donmai.us/posts/123.json',
      'GET https://danbooru.donmai.us/posts/123.json?only=id,tag_string',
    ]);
    assert.deepEqual(asked.slice(-2), [
      'PUT /posts/123.json post%5Bold_tag_string%5D=' +
          '&post%5Btag_string%5D=-tatara_kogasa+kogal',
      '/posts/123.json?only=id,tag_string',
    ]);
    assert.deepEqual(problems, []);
    await close();
  });

  test('the autocomplete is the page\'s', async () => {
    const {page, problems, close} = await open('/uploads/5', {
      dict: {...DICT, typos: {}},
    });
    await page.evaluate(() => {
      document.querySelector('.mtf-open')?.remove();
      document.querySelector('[data-tag-counter]').textContent = '';
      // Danbooru's Autocomplete and jQuery UI, as far as the script
      // uses them.
      window.attached = [];
      window.Danbooru = {
        Autocomplete: class {
          constructor(input, type) {
            window.attached.push(`${input.getAttribute('aria-label')} ${type}`);
          }
        },
      };
      const jQuery = input => ({
        autocomplete: (...args) => {
          if (args[0] === 'option') {
            window.attached.push(
                `${args[1]} ${args[1] === 'position' ?
                  `${args[2].my}|${Object.getPrototypeOf(args[2]) ===
                      Object.prototype}` :
                  args[2].className}`);
          }
          return args[0] === 'instance' ? null : undefined;
        },
      });
      jQuery.fn = {autocomplete: true};
      window.jQuery = jQuery;
    });
    await runSandboxed(page);
    await page.click('.mtf-open');
    const attached = await page.evaluate(() => window.attached);
    assert.deepEqual(attached.slice(0, 3), [
      'Typo tag',
      'appendTo mtf-dialog',
      'position left top|true',
    ]);
    assert.ok((await page.evaluate(() => window.viaUnsafe))
        .includes('JSON'));
    assert.deepEqual(problems, []);
    await close();
  });
});
