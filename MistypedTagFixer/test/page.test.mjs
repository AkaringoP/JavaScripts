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

import {FakeGitHub, OWNER, OWNER_ID, TOKEN, USER_CODE} from
  './fake-github.mjs';

const require = createRequire(import.meta.url);
const SCRIPT_PATH =
    fileURLToPath(new URL('../MistypedTagFixer.user.js', import.meta.url));
const ORIGIN = 'https://danbooru.donmai.us';
const STORAGE_KEY = 'mtf:v1';
/** A stored dictionary's record of removals, with none in it. */
const NO_REMOVALS = {typos: {}, watches: {}, ignored: {}, picks: {}};
const PENDING_KEY = 'mtf:pending';
const SETTINGS_KEY = 'mtf:settings';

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
  <div class="tag-editor">
  <div class="flex justify-between">
    <span class="inline-flex gap-1 items-center"><label
        for="post_tag_string">Tags</label></span>
    <span class="tag-count text-muted text-sm"></span>
  </div>
  <textarea name="post[tag_string]" id="post_tag_string"></textarea>
  </div>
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
  <div class="tag-editor">
  <div class="flex justify-between">
    <span class="inline-flex gap-1 items-center"><label
        for="post_tag_string">Tags</label></span>
    <span class="tag-count text-muted text-sm"></span>
  </div>
  <textarea name="post[tag_string]" id="post_tag_string"></textarea>
  </div>
  <input type="submit" name="commit" value="Update">
  <button name="cancel" type="button">Cancel</button>
</form>
</div>
</body>`;

/**
 * static/not_found.html.erb in the default layout: what Danbooru answers
 * for a path it has no route for (routes.rb's `*other`), /typo_list too.
 */
const NOT_FOUND_PAGE = `<!doctype html><title>Page not found | Danbooru</title>
<body data-current-user-id="1">
<div id="page"><div id="c-static"><div id="a-not-found">
  <div class="flex flex-col gap-4 items-center">
    <h1>Page not found</h1>
    <p>Nobody here but us chickens!</p>
    <a href="javascript:history.back()">Return to previous page</a>
  </div>
</div></div></div>
</body>`;

/** static/site_map.html.erb, logged in, cut short. */
const SITE_MAP_PAGE = `<!doctype html><title>Site Map | Danbooru</title>
<body data-current-user-id="1">
<div id="c-static"><div id="a-site-map">
  <section><ul>
    <li><h2>Posts</h2></li>
    <li><a href="/posts">Posts</a></li>
  </ul></section>
  <section><ul>
    <li><h2>Profile</h2></li>
    <li><a href="/profile">Profile</a></li>
    <li><a href="/favorite_groups">Favorite groups</a></li>
    <li><a href="/saved_searches">Saved searches</a></li>
    <li><a href="/user_upgrades/new">Upgrade account</a></li>
  </ul></section>
</div></div>
</body>`;

/**
 * posts/index.html.erb with the mode menu, four previews
 * (post_preview_component) and the quick edit form, cut short.
 */
const LIST_PAGE = `<!doctype html><title>posts</title>
<body data-current-user-id="1" data-mode-menu="view">
<section id="mode-box">
  <h2>Mode</h2>
  <form action="/"><select name="mode">
    <option value="view">View</option>
    <option value="edit">Edit</option>
    <option value="tag-script">Tag script</option>
  </select></form>
  <input id="tag-script-field" data-autocomplete="tag-edit"
      placeholder="Enter tag script">
</section>
<div id="posts">
  <article id="post_1" class="post-preview" data-id="1"
      data-tags="1girl solo"><a href="/posts/1">1</a></article>
  <article id="post_2" class="post-preview" data-id="2"
      data-tags="1girl solo"><a href="/posts/2">2</a></article>
  <article id="post_3" class="post-preview" data-id="3"
      data-tags="1girl solo"><a href="/posts/3">3</a></article>
  <article id="post_4" class="post-preview" data-id="4"
      data-tags="1girl solo"><a href="/posts/4">4</a></article>
</div>
<div id="quick-edit-div">
<form id="quick-edit-form" class="simple_form edit_post" action="/posts"
    accept-charset="UTF-8" method="post">
  <input type="hidden" name="post[old_tag_string]" id="post_old_tag_string"
      value="">
  <textarea name="post[tag_string]" id="post_tag_string"></textarea>
  <input type="submit" name="commit" value="Update">
  <button name="cancel" type="button">Cancel</button>
</form>
</div>
</body>`;

/**
 * Danbooru for a post list: the tags' counts and categories, and the
 * posts' edits and reads, the edits applied to the posts it keeps.
 *
 * @param {{
 *   tags: (!Object<string, number>|undefined),
 *   fails: (!Object<number, !Array<number>>|undefined),
 * }=} options `tags`: the general tags Danbooru knows, with their
 *     counts; `fails`: for a post, the statuses its next edits answer.
 * @return {{api: function(string, !URL, !URLSearchParams): *,
 *     posts: !Object<number, string>}}
 */
function listServer({tags = {}, fails = {}} = {}) {
  const posts = {1: '1girl solo', 2: '1girl solo', 3: '1girl solo',
    4: '1girl solo'};
  const api = (method, url, fields) => {
    const match = /^\/posts\/(\d+)\.json$/.exec(url.pathname);
    if (match && method === 'PUT') {
      const id = Number(match[1]);
      if (fails[id]?.length) {
        return fails[id].shift();
      }
      const words = new Set(posts[id].split(' '));
      for (const term of fields.get('post[tag_string]').split(' ')) {
        if (term.startsWith('-')) {
          words.delete(term.slice(1));
        } else {
          words.add(term);
        }
      }
      posts[id] = [...words].sort().join(' ');
      return {};
    }
    if (match) {
      const id = Number(match[1]);
      return {id, tag_string: posts[id]};
    }
    if (url.searchParams.get('only') === 'name,post_count,category') {
      const names = url.searchParams.get('search[name_space]').split(' ');
      return names.filter(name => name in tags)
          .map(name => ({name, post_count: tags[name], category: 0}));
    }
    return undefined;
  };
  return {api, posts};
}

/**
 * Gives a post list's page Danbooru's side of the mode menu: the mode,
 * the tag script field kept as it loses the focus, a click in tag script
 * mode (`useScript(id)`, as Post.tag) and quick edit's Update, each
 * giving the preview the post's new tags as posts/update.js.erb does.
 * The tag script in use is `tag-script-1`.
 *
 * @param {!Object} page
 * @param {string} mode `edit` or `tag-script`.
 */
async function useListMode(page, mode) {
  await page.evaluate(mode => {
    document.body.dataset.modeMenu = mode;
    localStorage.setItem('current_tag_script_id', '1');
    const field = document.querySelector('#tag-script-field');
    field.addEventListener('blur', () =>
      localStorage.setItem('tag-script-1', field.value));
    const apply = (id, text) => {
      const preview = document.querySelector(`#post_${id}`);
      const words = new Set(preview.dataset.tags.split(' '));
      for (const term of text.split(/\s+/).filter(Boolean)) {
        if (term.startsWith('-')) {
          words.delete(term.slice(1));
        } else {
          words.add(term);
        }
      }
      preview.setAttribute('data-tags', [...words].sort().join(' '));
    };
    window.useScript = id =>
      apply(id, localStorage.getItem('tag-script-1') ?? '');
    window.openEdit = id => {
      const form = document.querySelector('#quick-edit-form');
      form.dataset.postId = String(id);
      const tags = document.querySelector(`#post_${id}`).dataset.tags;
      document.querySelector('#post_old_tag_string').value = tags;
      document.querySelector('#post_tag_string').value = `${tags} `;
    };
    document.addEventListener('click', event => {
      if (event.target.matches('#quick-edit-form input[type=submit]')) {
        event.preventDefault();
        const form = event.target.form;
        apply(form.dataset.postId,
            document.querySelector('#post_tag_string').value);
      }
    });
  }, mode);
}

const PAGES = {
  '/posts/123': EDIT_PAGE,
  '/uploads/5': UPLOAD_PAGE,
  '/posts': INDEX_PAGE,
  '/typo_list': NOT_FOUND_PAGE,
  '/static/site_map': SITE_MAP_PAGE,
};

/**
 * A post's page as posts/show.html.erb draws it: the notice, the tag
 * list, the post and its edit form.
 *
 * @param {{
 *   tags: !Array<!Array<string|number>>,
 *   uploaderId: (number|undefined),
 *   notice: (string|undefined),
 *   createdAt: (?number|undefined),
 * }} post `tags` lists each tag as [name, category, post count].
 *     `createdAt` adds the post's date as the page shows it, to the
 *     minute with an offset (time_tag; 3315bd4).
 * @return {string}
 */
function postPage({tags, uploaderId = 7, notice = '', createdAt = null}) {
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
${createdAt === null ? '' : `<ul><li id="post-info-date">Date: <time
    datetime="${new Date(createdAt).toISOString().slice(0, 16)}+00:00"
    >a minute ago</time></li></ul>`}
<section id="tag-list"><div class="tag-list categorized-tag-list">
  <ul class="general-tag-list">${entries}</ul>
</div></section>
<section class="image-container note-container" data-id="123"
    data-tags="${names}" data-uploader-id="${uploaderId}"></section>
<form id="form" class="simple_form edit_post" action="/posts/123"
    accept-charset="UTF-8" method="post">
  <input type="hidden" name="post[old_tag_string]" id="post_old_tag_string"
      value="${names}">
  <input type="radio" name="post[rating]" value="g" checked>
  <input type="radio" name="post[rating]" value="s">
  <input type="text" name="post[source]" id="post_source" value="">
  <div class="tag-editor">
  <div class="flex justify-between">
    <span class="inline-flex gap-1 items-center"><label
        for="post_tag_string">Tags</label></span>
    <span class="tag-count text-muted text-sm"></span>
  </div>
  <textarea name="post[tag_string]" id="post_tag_string">${names} </textarea>
  </div>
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

/** Where the stand-in for the manager's storage keeps its values. */
const GM_KEY = '__mtf_test_gm';

/**
 * Gives the page what a userscript manager gives the script: GM_getValue,
 * GM_setValue and GM_deleteValue over the tab's sessionStorage (so they
 * last across reloads, in this test only), and GM_xmlhttpRequest answered
 * by a fake GitHub in Node, `delayMs` late when the fake has one.
 * `window.open` is recorded in `__opened`.
 *
 * @param {!Object} page
 * @param {!FakeGitHub} github
 * @param {!Object<string, *>} gm The manager's storage at first.
 */
async function useFakeGitHub(page, github, gm) {
  await page.exposeFunction('__mtfGitHub', async (details) => {
    if (github.delayMs) {
      await new Promise(resolve => setTimeout(resolve, github.delayMs));
    }
    const answer = github.handle(details);
    if (!answer) {
      return null;
    }
    return {
      status: answer.status,
      responseText: answer.body === undefined ? '' :
        typeof answer.body === 'string' ? answer.body :
        JSON.stringify(answer.body),
      responseHeaders: Object.entries(answer.headers ?? {})
          .map(([name, value]) => `${name}: ${value}`).join('\r\n'),
      finalUrl: details.url,
    };
  });
  await page.addInitScript(([key, first]) => {
    if (location.origin !== 'https://danbooru.donmai.us') {
      return;
    }
    if (sessionStorage.getItem(key) === null) {
      sessionStorage.setItem(key, JSON.stringify(first));
    }
    const read = () => JSON.parse(sessionStorage.getItem(key));
    const write = values => sessionStorage.setItem(key, JSON.stringify(values));
    window.GM_getValue = (name, fallback) =>
      Object.hasOwn(read(), name) ? read()[name] : fallback;
    window.GM_setValue = (name, value) => write({...read(), [name]: value});
    window.GM_deleteValue = name => {
      const values = read();
      delete values[name];
      write(values);
    };
    window.GM_xmlhttpRequest = details => {
      const {method, url, headers, data, anonymous, nocache, redirect,
        timeout} = details;
      window.__mtfGitHub({method, url, headers, data, anonymous, nocache,
        redirect, timeout}).then(answer => answer ?
          details.onload(answer) : details.onerror({}));
    };
    window.__opened = [];
    window.open = url => {
      window.__opened.push(url);
      return null;
    };
  }, [GM_KEY, gm]);
}

/**
 * Opens every folded section of the typo list's page.
 *
 * @param {!Object} page
 */
async function unfoldAll(page) {
  await page.waitForSelector('.mtf-page');
  await page.evaluate(() => {
    for (const fold of document.querySelectorAll(
        '.mtf-fold-section[aria-expanded="false"]')) {
      fold.click();
    }
  });
}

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
 *   categories: (!Object<string, number>|undefined),
 *   api: (function(string, !URL, !URLSearchParams): *|undefined),
 *   context: (!Object|undefined),
 * }=} options `dict` is what localStorage holds (a string is stored as
 *     it is), `pending` the note sessionStorage holds, `html` the page
 *     in place of the one PAGES has for the path, and `similar` the
 *     answer to a tag search (a number is an error status). `nearby`
 *     answers the search by first letters (`name_regex`), none by
 *     default, after `nearbyDelay` ms when given. `categories` gives
 *     the categories a lookup of them answers with, none by default. `api`
 *     answers a JSON request (its method, address and form fields) in
 *     place of `similar` when it returns anything: the JSON, a status
 *     number, or 'abort' for no answer. `context` is the browser
 *     context's options (a phone's).
 * @return {!Promise<{
 *   page: !Object,
 *   posted: !Array<string>,
 *   asked: !Array<string>,
 *   nearby: !Array<string>,
 *   categories: !Array<!Array<string>>,
 *   problems: !Array<string>,
 *   reload: function(*=): !Promise,
 *   visit: function(string): !Promise,
 *   close: function(): !Promise,
 * }>} `posted` collects the tag strings of the forms the page sends,
 *     `asked` the JSON requests it makes but the searches by first
 *     letters, which go in `nearby`, and the lookups of categories,
 *     whose names go in `categories`, and `problems` its errors and
 *     console warnings. `reload` loads the page and the script again,
 *     with a new note when one is given; `visit` goes to another
 *     path and runs the script there.
 */
async function open(path, options = {}) {
  const {dict = DICT, pending = null, html = null, similar = []} = options;
  const api = options.api ?? (() => undefined);
  const context = await browser.newContext(options.context ?? {});
  const posted = [];
  const asked = [];
  const nearby = [];
  const categories = [];
  const problems = [];
  await context.route(`${ORIGIN}/**`, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const fields = new URLSearchParams(request.postData() ?? '');
    if (url.searchParams.has('search[name_regex]')) {
      nearby.push(decodeURIComponent(url.search));
      if (options.nearbyDelay) {
        await new Promise(resolve => setTimeout(resolve, options.nearbyDelay));
      }
      const answer = options.nearby ?? [];
      return typeof answer === 'number' ?
        route.fulfill({status: answer, body: 'error'}) :
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify(answer),
        });
    }
    if (url.searchParams.get('only') === 'name,category') {
      const names = url.searchParams.get('search[name_space]').split(' ');
      categories.push(names);
      const known = options.categories ?? {};
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(names.filter(name => name in known)
            .map(name => ({name, category: known[name]}))),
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
  if (options.github) {
    await useFakeGitHub(page, options.github, options.gm ?? {});
  }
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
    visit: async next => {
      await page.goto(ORIGIN + next);
      await page.addScriptTag({path: SCRIPT_PATH});
    },
    posted,
    asked,
    nearby,
    categories,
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
      'logn_hair · new tag, 1 post×Typo?Fix…Don\'t ask again';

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
      'logn_hair · new tag, 1 post×→long_hairleg_hair' +
          'Fix to another tag…Don\'t ask again',
    ]);
    assert.equal(
        await page.getAttribute('.mtf-tag', 'href'),
        '/posts?tags=logn_hair');
    assert.deepEqual(asked, [
      '/tags.json?search[fuzzy_name_matches]=logn_hair' +
          '&search[order]=similarity&search[hide_empty]=true' +
          '&only=name,post_count,is_deprecated,category&limit=10',
    ]);
    assert.equal(
        await page.evaluate(key => sessionStorage.getItem(key), PENDING_KEY),
        null);
    assert.deepEqual(problems, []);
    await close();
  });

  test('similar tags come with their categories', async () => {
    const {page, categories, close} = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      pending: editNote(),
      similar: SIMILAR.map(row => ({
        ...row,
        category: {long_hair: 4, leg_hair: 1}[row.name] ?? 0,
      })),
    });
    await page.waitForSelector('.mtf-chip[data-category="4"]');
    assert.deepEqual(
        await page.locator('.mtf-card [data-mtf-tag]').evaluateAll(
            elements => elements.map(element => element.dataset.category)),
        ['0', '4', '1']);
    assert.deepEqual(categories, []);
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
              '&only=name,post_count,category&limit=1000',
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

  test('a reload asks again what was not answered, and only that',
      async () => {
        const {page, asked, reload, close} = await open('/posts/123', {
          html: postPage({tags: TAGS}),
          pending: editNote(),
          dict: {...DICT, typos: {}},
        });
        await page.waitForSelector('.mtf-card');
        await reload();
        assert.deepEqual(await cardTexts(page), [PLAIN_CARD]);
        // The submit's note is read once: the card is the one held.
        assert.equal(asked.length, 2);
        await page.click('.mtf-close');
        await reload();
        assert.deepEqual(await cardTexts(page), []);
        assert.equal(asked.length, 2);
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
            ['few_posts · 3 posts×Typo?Fix…Don\'t ask again']);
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

  test('the box sits at the top right and names how many wait', async () => {
    const names = ['aaa_1', 'bbb_2', 'ccc_3', 'ddd_4', 'eee_5'];
    const {page, close} = await open('/posts/123', {
      html: postPage({tags: names.map(name => [name, 0, 1])}),
      pending: editNote([]),
    });
    await page.setViewportSize({width: 1280, height: 800});
    const box = await page.locator('.mtf-toasts').boundingBox();
    assert.ok(box.y < 20 && 1280 - box.x - box.width < 30, JSON.stringify(box));
    assert.equal(
        await page.textContent('.mtf-toasts-title'), '5 tags to check');
    await page.click('.mtf-card .mtf-close');
    assert.equal(
        await page.textContent('.mtf-toasts-title'), '4 tags to check');
    // Close all takes those waiting too.
    await page.click('.mtf-close-all');
    assert.equal(await page.locator('.mtf-toasts').count(), 0);
    assert.equal(await page.locator('.mtf-menu-layer').count(), 0);
    await close();
  });

  test('one question has no Close all', async () => {
    const {page, close} = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      pending: editNote(),
    });
    assert.equal(
        await page.textContent('.mtf-toasts-title'), '1 tag to check');
    assert.equal(await page.isVisible('.mtf-close-all'), false);
    await close();
  });

  test('the box folds into a pill, and opens folded in the tab', async () => {
    const names = ['aaa_1', 'bbb_2'];
    const html = postPage({tags: names.map(name => [name, 0, 1])});
    const {page, reload, close} = await open('/posts/123', {
      html,
      pending: editNote([]),
    });
    await page.click('.mtf-fold');
    assert.equal(await page.isVisible('.mtf-card'), false);
    assert.equal(await page.textContent('.mtf-pill'), '2 tags to check');
    assert.equal(
        await page.evaluate(() => document.activeElement.className),
        'mtf-pill');
    await reload(editNote([]));
    await page.waitForSelector('.mtf-pill');
    assert.equal(await page.isVisible('.mtf-card'), false);
    await page.focus('.mtf-pill');
    await page.keyboard.press('Enter');
    assert.equal(await page.isVisible('.mtf-card'), true);
    assert.equal(await page.isVisible('.mtf-pill'), false);
    // The focus goes into the first question, as after a card closes.
    assert.equal(
        await page.evaluate(() => document.activeElement.className),
        'mtf-close');
    await reload(editNote([]));
    await page.waitForSelector('.mtf-card');
    assert.equal(await page.isVisible('.mtf-pill'), false);
    await close();
  });

  test('the setting says how many questions show at once', async () => {
    const names = ['aaa_1', 'bbb_2', 'ccc_3', 'ddd_4', 'eee_5'];
    const {page, reload, close} = await open('/posts/123', {
      html: postPage({tags: names.map(name => [name, 0, 1])}),
      pending: editNote([]),
    });
    const shown = () => page.locator('.mtf-card').count();
    assert.equal(await shown(), 3);
    for (const [value, expected] of [[1, 1], [0, 5], [5, 5], [7, 3]]) {
      await page.evaluate(([key, value]) => {
        localStorage.setItem(key, JSON.stringify({questionsShown: value}));
      }, [SETTINGS_KEY, value]);
      await reload(editNote([]));
      await page.waitForSelector('.mtf-card');
      assert.equal(await shown(), expected, String(value));
      assert.equal(
          await page.textContent('.mtf-toasts-title'), '5 tags to check');
    }
    await close();
  });

  test('the box steps below Danbooru\'s notice while it shows', async () => {
    const {page, close} = await open('/posts/123', {
      html: postPage({tags: TAGS}).replace(
          '<div id="notice" class="notice">',
          '<div id="notice" class="notice" ' +
              'style="position: fixed; top: 8px; left: 8px; right: 8px; ' +
              'height: 40px">'),
      pending: editNote(),
    });
    await page.waitForSelector('.mtf-card');
    const top = async () =>
      (await page.locator('.mtf-toasts').boundingBox()).y;
    assert.ok(Math.abs(await top() - 56) < 2, String(await top()));
    await page.evaluate(() => {
      document.getElementById('notice').style.display = 'none';
    });
    await page.waitForFunction(() => document.querySelector('.mtf-toasts')
        .getBoundingClientRect().top < 10);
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

    // Made a minute ago (the page shows the minute): still the upload.
    const fresh = await open('/posts/123', {
      html: postPage({tags: TAGS, createdAt: Date.now() - 60 * 1000}),
      pending: note,
    });
    assert.deepEqual(await cardTexts(fresh.page), [PLAIN_CARD]);
    await fresh.close();

    for (const post of [
      {tags: TAGS, uploaderId: 8},
      {tags: TAGS, notice: 'Duplicate of post #123; merging tags'},
      // An old post of the user's own: the upload merged into it.
      {tags: TAGS, createdAt: Date.now() - 60 * 60 * 1000},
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
      // `check` holds the tag of the name asked for, and after it the
      // tag an alias leads to from that name.
      const name = url.searchParams.get('search[name]');
      if (name !== null) {
        return Array.isArray(check) ?
          check.filter(row => row.name === name) : check;
      }
      const alias = url.searchParams.get('search[antecedent_name]');
      if (alias !== null &&
          url.searchParams.get('only') !== 'consequent_name') {
        return Array.isArray(check) ?
          check.filter(row => row.name !== alias)
              .map(row => ({consequent_tag: row})) : check;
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
            'logn_hair · new tag, 1 post×Saved: logn_hair → long_hair' +
                'Fix this post now?Fix nowNot now');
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
        'logn_hair · new tag, 1 post×Fixed. Reload to refresh the tag ' +
            'list.ReloadClose');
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

  test('a fix waits to reload while another question is open',
      async () => {
        const tags = [
          ['1girl', 0, 7000000],
          ['logn_hair', 0, 1],
          ['smlie', 0, 1],
          ['solo', 0, 5000000],
        ];
        // The second edit also brings an implied tag.
        const server = danbooru({reads: [
          {id: 123, tag_string: '1girl long_hair smlie solo'},
          {id: 123, tag_string: '1girl leg_hair long_hair solo hair'},
        ]});
        const {page, close} = await openPost(server, tags);
        await stay(page);
        await page.waitForFunction(
            () => document.querySelectorAll('.mtf-card').length === 2);
        const first = page.locator('.mtf-card').nth(0);
        const second = page.locator('.mtf-card', {hasText: 'smlie'});
        await first.locator('.mtf-chip:text-is("long_hair")').click();
        await first.locator('button:text-is("Fix now")').click();
        await page.waitForSelector('.mtf-card[data-step="fixed"]');
        assert.equal(
            await cardText(page), 'logn_hair · new tag, 1 post×Fixed.');
        assert.equal(
            await page.textContent('.mtf-toasts-title'), '1 tag to check');
        assert.match(
            await second.textContent(), /^smlie · new tag, 1 post/);
        assert.deepEqual(await page.evaluate(() => ({
          box: document.querySelector('#post_tag_string').value,
          old: document.querySelector('#post_old_tag_string').value,
          stayed: window.notReloaded,
        })), {
          box: '1girl long_hair smlie solo ',
          old: '1girl long_hair smlie solo',
          stayed: true,
        });
        // The fixed card leaves by itself.
        await page.waitForSelector('.mtf-card.mtf-leaving');
        await page.waitForFunction(
            () => document.querySelectorAll('.mtf-card').length === 1);
        assert.equal(await page.evaluate(() => window.notReloaded), true);

        // The last question answered: the page reloads.
        await second.locator('.mtf-chip:text-is("leg_hair")').click();
        await second.locator('button:text-is("Fix now")').click();
        await reloaded(page);
        await close();
      });

  test('a fix that waits gives an untouched form the new tags',
      async () => {
        const tags = [
          ['1girl', 0, 7000000],
          ['logn_hair', 0, 1],
          ['smlie', 0, 1],
          ['solo', 0, 5000000],
        ];
        const server = danbooru({reads: [
          {id: 123, tag_string: '1girl long_hair smlie solo hair'},
        ]});
        const {page, close} = await openPost(server, tags);
        await stay(page);
        await page.waitForFunction(
            () => document.querySelectorAll('.mtf-card').length === 2);
        const first = page.locator('.mtf-card').nth(0);
        await first.locator('.mtf-chip:text-is("long_hair")').click();
        await first.locator('button:text-is("Fix now")').click();
        await page.waitForSelector('.mtf-card[data-step="fixed"]');
        // The implied tag goes at the end, so the form still has no
        // changes of the user's.
        assert.equal(
            await page.inputValue('#post_tag_string'),
            '1girl long_hair smlie solo hair ');
        await close();
      });

  /** Two new tags that may be typos, and the post once one is fixed. */
  const TWO_TYPOS = [
    ['1girl', 0, 7000000],
    ['logn_hair', 0, 1],
    ['smlie', 0, 1],
    ['solo', 0, 5000000],
  ];
  const ONE_FIXED = [{id: 123, tag_string: '1girl long_hair smlie solo'}];

  test('a fixed card gives its place to the next question at once',
      async () => {
        const {page, reload, close} =
            await openPost(danbooru({reads: ONE_FIXED}), TWO_TYPOS);
        await page.evaluate(([key]) => {
          localStorage.setItem(key, JSON.stringify({questionsShown: 1}));
        }, [SETTINGS_KEY]);
        await reload({kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
          explicit: [], at: Date.now()});
        await page.waitForSelector('.mtf-card');
        await stay(page);
        const count = () => page.locator('.mtf-card').count();
        assert.equal(await count(), 1);
        assert.equal(
            await page.textContent('.mtf-toasts-title'), '2 tags to check');
        await page.click('.mtf-chip:text-is("long_hair")');
        await press(page, 'Fix now');
        await page.waitForSelector('.mtf-card[data-step="fixed"]');
        assert.equal(await count(), 2);
        assert.equal(
            await page.textContent('.mtf-toasts-title'), '1 tag to check');
        await page.waitForFunction(
            () => document.querySelectorAll('.mtf-card').length === 1);
        assert.match(await cardText(page), /^smlie · new tag, 1 post/);
        await close();
      });

  test('the last question closed after a fix reloads the page',
      async () => {
        const {page, close} =
            await openPost(danbooru({reads: ONE_FIXED}), TWO_TYPOS);
        await stay(page);
        await page.waitForFunction(
            () => document.querySelectorAll('.mtf-card').length === 2);
        await page.click('.mtf-chip:text-is("long_hair")');
        await press(page, 'Fix now');
        await page.waitForSelector('.mtf-card[data-step="fixed"]');
        await page.locator('.mtf-card', {hasText: 'smlie'})
            .locator('button:text-is("Don\'t ask again")').click();
        await reloaded(page);
        assert.ok(
            Object.hasOwn((await storedDict(page)).ignored, 'smlie'));
        await close();
      });

  test('with unsaved changes Reload is offered once no question is left',
      async () => {
        const {page, close} =
            await openPost(danbooru({reads: ONE_FIXED}), TWO_TYPOS);
        await stay(page);
        await page.waitForFunction(
            () => document.querySelectorAll('.mtf-card').length === 2);
        await page.fill('#post_tag_string', '1girl logn_hair smlie solo cat');
        await page.click('.mtf-chip:text-is("long_hair")');
        await press(page, 'Fix now');
        await page.waitForSelector('.mtf-card[data-step="fixed"]');
        assert.equal(
            await cardText(page), 'logn_hair · new tag, 1 post×Fixed.Close');
        assert.equal(
            await page.textContent('.mtf-toasts-title'), '1 tag to check');
        await page.locator('.mtf-card', {hasText: 'smlie'})
            .locator('button:text-is("Don\'t ask again")').click();
        await page.waitForSelector('.mtf-card button:text-is("Reload")');
        assert.equal(
            await cardText(page),
            'logn_hair · new tag, 1 post×Fixed. Reload to refresh the tag ' +
                'list.ReloadClose');
        assert.equal(
            await page.textContent('.mtf-toasts-title'),
            'No tags left to check');
        // Close slides it away, and the page stays with the changes.
        await press(page, 'Close');
        await page.waitForSelector('.mtf-card.mtf-leaving');
        await page.waitForSelector('.mtf-toasts', {state: 'detached'});
        assert.deepEqual(await page.evaluate(() => ({
          box: document.querySelector('#post_tag_string').value,
          stayed: window.notReloaded,
        })), {box: '1girl long_hair smlie solo cat', stayed: true});
        await close();
      });

  test('a correct tag that became an alias counts as its tag', async () => {
    const reads = [{id: 123, tag_string: '1girl very_long_hair solo'}];
    const base = danbooru({reads});
    const api = (method, url, fields, request) =>
      url.pathname === '/tag_aliases.json' ?
        [{consequent_name: 'very_long_hair'}] :
        base.api(method, url, fields, request);
    const {page, asked, close} = await openPost({api});
    await stay(page);
    await page.click('.mtf-chip:text-is("long_hair")');
    await press(page, 'Fix now');
    await reloaded(page);
    assert.equal(
        asked.at(-1),
        '/tag_aliases.json?search[antecedent_name]=long_hair' +
            '&search[status]=active&only=consequent_name&limit=1');
    await close();
  });

  test('an edit with no answer that is on the post is a fix', async () => {
    const {page, close} = await openPost(danbooru({puts: ['abort']}));
    await stay(page);
    await page.click('.mtf-chip:text-is("long_hair")');
    await press(page, 'Fix now');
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
      [{puts: ['abort'], reads: [{id: 123, tag_string: '1girl solo'}]},
        'Could not reach Danbooru.'],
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

  test('a refused fix gives Danbooru\'s reason', async () => {
    const {page, close} = await openPost(danbooru());
    await page.route(`${ORIGIN}/posts/123.json`, route =>
      route.request().method() === 'PUT' ?
        route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: 'ActionController::InvalidAuthenticityToken',
            message: 'Can\'t verify  CSRF\ntoken authenticity.',
          }),
        }) :
        route.fallback());
    await page.click('.mtf-chip:text-is("long_hair")');
    await press(page, 'Fix now');
    await page.waitForSelector('.mtf-card button:text-is("Retry")');
    assert.equal(
        await page.textContent('.mtf-note'),
        'Danbooru refused the edit (403): Can\'t verify CSRF token ' +
            'authenticity.');
    await close();
  });

  test('Fix to another tag checks the typed tag with Danbooru', async () => {
    const check = [{name: 'very_long_hair', post_count: 900000}];
    const {page, asked, close} = await openPost(danbooru({check}));
    // Not one of the chips: the input starts empty.
    await press(page, 'Fix to another tag…');
    assert.deepEqual(await page.evaluate(() => {
      const input = document.activeElement;
      return [input.className, input.value];
    }), ['mtf-input', '']);
    await page.keyboard.type('Very Long_Hair ');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.mtf-card button:text-is("Fix now")');
    assert.equal(
        (await storedDict(page)).typos.logn_hair.to, 'very_long_hair');
    assert.equal(
        asked[1],
        '/tags.json?search[name]=very_long_hair' +
            '&only=name,post_count,is_deprecated&limit=1');
    assert.equal(
        await page.evaluate(() => document.activeElement.textContent),
        'Fix now');
    await close();
  });

  test('an alias is saved as the tag it leads to', async () => {
    // The aliased name's own tag, then the tag the alias leads to.
    const check = [
      {name: 'longhair', post_count: 0, is_deprecated: false},
      {name: 'long_hair', post_count: 6481879, is_deprecated: false},
    ];
    const {page, close} = await openPost(danbooru({check}));
    await press(page, 'Fix to another tag…');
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
      await press(page, 'Fix to another tag…');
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
    await press(page, 'Fix to another tag…');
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
    await press(page, 'Fix to another tag…');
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
    assert.deepEqual(
        await buttons(), ['Fix to another tag…', 'Don\'t ask again']);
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
    await press(page, 'Fix to another tag…');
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
    await press(page, 'Fix to another tag…');
    await page.keyboard.type('ea');
    await page.keyboard.press('Escape');
    assert.equal(
        await page.evaluate(() => document.activeElement.textContent),
        'Fix to another tag…');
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
      tatara_kogasa: {to: 'kogal', addedAt: 1, at: 1},
      kogla: {to: 'kogal', addedAt: 2, at: 2},
    },
    ignored: {},
    picks: {},
    removed: NO_REMOVALS,
  };
  const WATCH_CARD = 'tatara_kogasa · watch pair×→kogalKeepStop watching';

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
      'kogla · watch pair×→kogalKeepStop watching',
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

  test('Stop watching removes the pair', async () => {
    const {page, close} = await openPost();
    await press(page, 'Stop watching');
    assert.equal(await page.locator('.mtf-toasts').count(), 0);
    assert.deepEqual(
        Object.keys((await storedDict(page)).watches), ['kogla']);
    await close();
  });

  test('Stop watching leaves a pair that was changed meanwhile',
      async () => {
        const {page, close} = await openPost();
        const changed = {...WATCHING, watches: {
          tatara_kogasa: {to: 'karakasa', addedAt: 9, at: 9},
        }};
        await page.evaluate(([key, value]) => {
          localStorage.setItem(key, JSON.stringify(value));
        }, [STORAGE_KEY, changed]);
        await press(page, 'Stop watching');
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
        await press(page, 'kogal');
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
    await press(page, 'kogal');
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
      logn_hair:
          {to: 'long_hair', addedAt: 10, uses: 3, lastUsedAt: 20, at: 10},
      bleu_eyes:
          {to: 'blue_eyes', addedAt: 11, uses: 0, lastUsedAt: 0, at: 11},
      smlie: {to: 'smile', addedAt: 12, uses: 1, lastUsedAt: 30, at: 12},
    },
    watches: {tatara_kogasa: {to: 'kogal', addedAt: 13, at: 13}},
    ignored: {rare_tag: 14, another_rare_tag: 15},
    picks: {'kog tatara_kogasa': 16},
    removed: NO_REMOVALS,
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
    const one = url.searchParams.get('search[name]');
    if (one !== null) {
      if (one.startsWith('down_')) {
        return 500;
      }
      return one in ALIASES ? [{name: one, post_count: 0}] :
        one in SITE ? [row(one)] : [];
    }
    const alias = url.searchParams.get('search[antecedent_name]');
    if (alias !== null) {
      return alias in ALIASES ?
        [{consequent_tag: row(ALIASES[alias])}] : [];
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
   * @param {!Object=} options open's.
   * @return {!Promise<!Object>} What open gives, on the typo list's
   *     page.
   */
  async function openList(options = {}) {
    const opened = await open('/typo_list', {
      dict: LISTS,
      api: tagApi,
      ...options,
    });
    await unfoldAll(opened.page);
    return opened;
  }

  const storedDict = page => page.evaluate(
      key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
  /**
   * @param {!Object} page
   * @return {!Promise<!Array<!Array<string>>>} Each section's heading
   *     and its fold bar, then the rows it shows.
   */
  const sections = page => page.locator('.mtf-section').evaluateAll(
      list => list.map(section => [
        [section.querySelector('h2'),
          section.querySelector('.mtf-fold-section')]
            .filter(Boolean).map(part => part.textContent).join(' · '),
        ...[...section.querySelectorAll('.mtf-list li')]
            .filter(row => row.checkVisibility())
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
        () => !document.querySelector('.mtf-page.mtf-busy'));
  }

  test('the typo list is a page over Danbooru\'s 404', async () => {
    const {page, asked, problems, close} = await openList();
    assert.equal(await page.title(), 'Typo list | Danbooru');
    assert.equal(await page.textContent('#a-not-found h1'), 'Typo list');
    assert.ok(await page.evaluate(() =>
      document.querySelector('#a-not-found').classList.contains('mtf-ready')));
    assert.deepEqual(await sections(page), [
      ['Typo pairs · Hide 3 pairs',
        'bleu_eyes → blue_eyes · not used yet',
        'logn_hair → long_hair · used 3 times',
        'smlie → smile · used once'],
      ['Watch pairs · Hide 1 pair', 'tatara_kogasa → kogal'],
      ['Ignored tags · Hide 2 tags', 'another_rare_tag', 'rare_tag'],
      ['Kept picks · Hide 1 pick', 'kog → tatara_kogasa'],
      ['Settings'],
      ['Sync'],
    ]);
    // The script's name and version, at the foot of the page.
    assert.equal(await page.locator('.mtf-page-foot').textContent(),
        'Danbooru Mistyped Tag Fixer v1.1.1');
    assert.equal(await page.locator('.mtf-page > :last-child')
        .getAttribute('class'), 'mtf-page-foot mtf-muted');
    // Remove is Danbooru's trash can, a round icon with no border,
    // named for its row (its colours take Danbooru's stylesheet, which
    // this page lacks); a long list scrolls in its section.
    assert.deepEqual(
        await page.locator('button[aria-label="Remove smlie"]').evaluate(
            button => {
              const style = getComputedStyle(button);
              return [button.className, button.title, button.textContent,
                button.querySelectorAll('svg.mtf-icon-trash').length,
                style.borderRadius, style.borderStyle,
                button.getBoundingClientRect().width];
            }),
        ['mtf-remove', 'Remove', '', 1, '50%', 'none', 28]);
    assert.equal(
        await page.locator('#mtf-typos').evaluate(
            list => getComputedStyle(list).overflowY),
        'auto');
    assert.deepEqual(asked, []);
    assert.deepEqual(problems, []);
    await close();
  });

  test('at document-start the 404 never shows', async () => {
    const context = await browser.newContext();
    await context.route(`${ORIGIN}/**`, route => route.fulfill({
      contentType: 'text/html',
      body: PAGES[new URL(route.request().url()).pathname],
    }));
    // As a manager runs it with @run-at document-start: before the page
    // is parsed.
    await context.addInitScript({path: SCRIPT_PATH});
    const page = await context.newPage();
    const seen = [];
    page.on('console', message => seen.push(message.text()));
    await page.addInitScript(() => {
      // What the parser has made by the time <title> is in.
      new MutationObserver((records, observer) => {
        const notFound = document.querySelector('#a-not-found h1');
        if (notFound) {
          console.log(`404 heading shown: ${notFound.checkVisibility()}`);
          console.log(`title: ${document.title}`);
          observer.disconnect();
        }
      }).observe(document, {childList: true, subtree: true});
    });
    await page.goto(`${ORIGIN}/typo_list`);
    await page.waitForSelector('.mtf-page');
    assert.deepEqual(seen, [
      '404 heading shown: false',
      'title: Typo list | Danbooru',
    ]);
    assert.equal(await page.title(), 'Typo list | Danbooru');
    // Elsewhere the script waits for the page as before.
    await page.goto(`${ORIGIN}/uploads/5`);
    await page.waitForSelector('.tag-editor .mtf-open');
    assert.equal(await page.title(), 'upload');
    await context.close();
  });

  test('a page that is no longer a 404 is left alone', async () => {
    const {page, problems, close} = await open('/typo_list', {
      html: '<!doctype html><title>Typo List | Danbooru</title>' +
          '<body data-current-user-id="1"><h1>Danbooru\'s own</h1></body>',
    });
    assert.equal(await page.locator('.mtf-page').count(), 0);
    assert.equal(await page.title(), 'Typo List | Danbooru');
    assert.equal(await page.locator('#mtf-list-cloak').count(), 0);
    assert.deepEqual(problems, [
      '[MTF] /typo_list is not a 404 page any more; the typo list is ' +
          'not drawn',
    ]);
    await close();
  });

  test('the forms link to the page in a new tab', async () => {
    const {page, close} = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      dict: LISTS,
    });
    // By the counter, after the label: label, link, counter.
    const row = page.locator('.tag-editor > .flex');
    assert.deepEqual(
        await row.evaluate(element => [...element.children].map(
            child => child.textContent.replace(/\s+/g, ' ').trim())),
        ['Tags', 'Typo list ·', '']);
    assert.deepEqual(
        await row.locator('.mtf-open').evaluate(
            link => [link.getAttribute('href'), link.target, link.rel]),
        ['/typo_list', '_blank', 'noopener']);
    await page.evaluate(() => {
      // Alpine's x-text on the counter (tag_editor.js, tagCountText).
      document.querySelector('.tag-editor .tag-count').textContent =
          '2 / 20 tags';
    });
    assert.equal(
        (await row.textContent()).replace(/\s+/g, ' ').trim(),
        'Tags Typo list · 2 / 20 tags');
    // The link and the counter stay together at the row's right end.
    await page.addStyleTag({content: '.flex {display: flex;} ' +
        '.justify-between {justify-content: space-between;}'});
    const [link, count, rowBox] = await Promise.all([
      row.locator('.mtf-list-link').boundingBox(),
      row.locator('.tag-count').boundingBox(),
      row.boundingBox()]);
    assert.ok(Math.abs(link.x + link.width - count.x) < 1,
        JSON.stringify([link, count]));
    assert.ok(Math.abs(count.x + count.width - rowBox.x - rowBox.width) < 1,
        JSON.stringify([count, rowBox]));
    await close();
  });

  test('the quick edit form gets no link', async () => {
    const {page, close} = await open('/posts', {dict: LISTS});
    await page.waitForSelector('#quick-edit-form .tag-count',
        {state: 'attached'});
    assert.equal(await page.locator('.mtf-open').count(), 0);
    await close();
  });

  test('the upload form has the link too', async () => {
    const {page, close} = await open('/uploads/5', {dict: LISTS});
    assert.equal(
        await page.getAttribute('.tag-editor .mtf-open', 'href'),
        '/typo_list');
    await close();
  });

  test('the box of questions links to the page', async () => {
    const {page, close} = await open('/posts/123', {
      html: postPage({tags: [['logn_hair', 0, 1], ...TAGS]}),
      pending: {kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
        explicit: [], at: Date.now()},
      dict: {...LISTS, typos: {}},
    });
    await page.waitForSelector('.mtf-toasts .mtf-open');
    assert.deepEqual(
        await page.locator('.mtf-toasts .mtf-open').evaluate(
            link => [link.getAttribute('href'), link.target]),
        ['/typo_list', '_blank']);
    await close();
  });

  test('the site map lists the page under Profile', async () => {
    const {page, problems, close} = await open('/static/site_map');
    assert.deepEqual(
        await page.locator('ul:has(h2:text-is("Profile")) a')
            .allTextContents(),
        ['Profile', 'Favorite groups', 'Saved searches', 'Typo list',
          'Upgrade account']);
    assert.equal(
        await page.getAttribute('.mtf-site-map-link a', 'href'),
        '/typo_list');
    assert.deepEqual(problems, []);
    await close();
  });

  test('a filter shows the matches of every list', async () => {
    const {page, close} = await openList();
    await page.locator('.mtf-fold-section').nth(2).click();
    await page.fill('.mtf-filter', 'Kog');
    assert.deepEqual(await sections(page), [
      ['Typo pairs · 0 of 3 pairs match'],
      ['Watch pairs · 1 of 1 pair match', 'tatara_kogasa → kogal'],
      ['Ignored tags · 0 of 2 tags match'],
      ['Kept picks · 1 of 1 pick match', 'kog → tatara_kogasa'],
      ['Settings'],
      ['Sync'],
    ]);
    // What matched is marked in each tag's name.
    assert.deepEqual(
        await page.locator('.mtf-list mark.mtf-match').evaluateAll(marks =>
          marks.map(mark => mark.parentElement.innerHTML)),
        ['tatara_<mark class="mtf-match">kog</mark>asa',
          '<mark class="mtf-match">kog</mark>al',
          '<mark class="mtf-match">kog</mark>',
          'tatara_<mark class="mtf-match">kog</mark>asa']);
    // Both tags of a pair are looked in, spaces read as underscores.
    await page.fill('.mtf-filter', 'long hair');
    assert.deepEqual((await sections(page))[0], [
      'Typo pairs · 1 of 3 pairs match',
      'logn_hair → long_hair · used 3 times',
    ]);
    assert.deepEqual(
        await page.locator('.mtf-list mark').allTextContents(), ['long_hair']);
    // Folding waits while a filter is typed.
    assert.ok(await page.locator('.mtf-fold-section').nth(2).isDisabled());
    await page.fill('.mtf-filter', '');
    assert.deepEqual(
        (await sections(page))[2], ['Ignored tags · Show 2 tags']);
    assert.equal(
        await page.locator('.mtf-fold-section').nth(2)
            .getAttribute('aria-expanded'),
        'false');
    await close();
  });

  test('the lists start folded, and an opened one stays open',
      async () => {
        const {page, visit, close} = await open('/typo_list', {dict: LISTS});
        await page.waitForSelector('.mtf-page');
        const expanded = () => page.locator('.mtf-fold-section').evaluateAll(
            buttons => buttons.map(button =>
              button.getAttribute('aria-expanded')));
        assert.deepEqual(
            await expanded(), ['false', 'false', 'false', 'false']);
        // What a list does and its add row show all the same.
        assert.deepEqual(await sections(page), [
          ['Typo pairs · Show 3 pairs'], ['Watch pairs · Show 1 pair'],
          ['Ignored tags · Show 2 tags'], ['Kept picks · Show 1 pick'],
          ['Settings'], ['Sync'],
        ]);
        assert.ok(await section(page, 0).locator('.mtf-add input').first()
            .isVisible());
        // A placeholder fits a phone's input; a screen reader hears more.
        assert.deepEqual(
            await page.locator('.mtf-add input').evaluateAll(inputs =>
              inputs.map(input => [input.placeholder, input.ariaLabel])),
            [['Typo', 'Typo'], ['Correct tag', 'Correct tag'],
              ['Tag', 'Tag'], ['Meant tag', 'Tag you may have meant']]);
        assert.equal(
            await section(page, 0).locator('h2 + .mtf-muted')
                .textContent(),
            'Replaced without asking when you submit.');
        assert.equal(
            await page.getAttribute('.mtf-fold-section', 'aria-controls'),
            'mtf-typos');
        await page.click('.mtf-fold-section');
        assert.ok(await page.locator('#mtf-typos').isVisible());
        await visit('/typo_list');
        assert.deepEqual(
            await expanded(), ['true', 'false', 'false', 'false']);
        // The bar comes after the add row, where the list starts.
        assert.deepEqual(
            await section(page, 0).locator(
                ':scope > :is(h2, .mtf-muted, .mtf-add, .mtf-fold-section, ' +
                'ul)').evaluateAll(parts => parts.map(part => part.tagName)),
            ['H2', 'DIV', 'DIV', 'BUTTON', 'UL']);
        await page.focus('.mtf-fold-section');
        await page.keyboard.press('Enter');
        assert.deepEqual(
            await expanded(), ['false', 'false', 'false', 'false']);
        await close();
      });

  test('the filter is cleared by its button or Esc', async () => {
    const {page, close} = await open('/typo_list', {dict: LISTS});
    await page.waitForSelector('.mtf-page');
    const clear = page.locator('.mtf-clear-filter');
    assert.ok(!await clear.isVisible());
    await page.fill('.mtf-filter', 'smile');
    assert.ok(await clear.isVisible());
    assert.equal(await clear.getAttribute('aria-label'), 'Clear the filter');
    assert.deepEqual((await sections(page))[0], [
      'Typo pairs · 1 of 3 pairs match',
      'smlie → smile · used once',
    ]);
    await clear.click();
    assert.equal(await page.inputValue('.mtf-filter'), '');
    assert.equal(
        await page.evaluate(() => document.activeElement.className),
        'mtf-filter');
    assert.ok(!await clear.isVisible());
    // The lists fold again as they were.
    assert.deepEqual(
        (await sections(page))[0], ['Typo pairs · Show 3 pairs']);
    await page.keyboard.type('kog');
    assert.equal(
        (await sections(page))[1][0], 'Watch pairs · 1 of 1 pair match');
    await page.keyboard.press('Escape');
    assert.equal(await page.inputValue('.mtf-filter'), '');
    assert.equal((await sections(page))[1][0], 'Watch pairs · Show 1 pair');
    await close();
  });

  test('the settings are saved as they change', async () => {
    const {page, visit, close} = await openList();
    const select = page.locator('#mtf-questions-shown');
    assert.equal(await select.inputValue(), '3');
    assert.deepEqual(
        await select.locator('option').allTextContents(),
        ['1', '2', '3', '5', 'All']);
    assert.equal(
        await page.textContent('label[for="mtf-questions-shown"]'),
        'Questions shown at once');
    await select.selectOption({label: 'All'});
    const saved = () => page.evaluate(
        key => JSON.parse(localStorage.getItem(key)), SETTINGS_KEY);
    assert.deepEqual(await saved(), {questionsShown: 0, pickPositions: 3});
    const positions = page.locator('#mtf-pick-positions');
    assert.equal(await positions.inputValue(), '3');
    assert.deepEqual(
        await positions.locator('option').allTextContents(),
        ['The first', 'The first 2', 'The first 3', 'The first 5']);
    assert.equal(
        await page.textContent('label[for="mtf-pick-positions"]'),
        'Menu items picked by place');
    await positions.selectOption({label: 'The first'});
    assert.deepEqual(await saved(), {questionsShown: 0, pickPositions: 1});
    await visit('/typo_list');
    assert.equal(await select.inputValue(), '0');
    assert.equal(await positions.inputValue(), '1');
    await close();
  });

  test('a setting\'s note is in the tip of its (i)', async () => {
    const {page, close} = await openList();
    const helps = page.locator('.mtf-help');
    assert.deepEqual(
        await helps.evaluateAll(list => list.map(help => [
          help.getAttribute('aria-label'),
          help.getAttribute('aria-expanded'),
          document.getElementById(help.getAttribute('aria-describedby'))
              .textContent,
        ])),
        [
          ['About questions shown at once', 'false',
            'After a save, the rest wait until one is answered.'],
          ['About menu items picked by place', 'false',
            'A tap on one of the autocomplete menu\'s first items is ' +
            'noted. Further down, a tag was read before the tap.'],
          ['About typing habits', 'false',
            'What you typed and the tag Tab or a tap put in, with how ' +
            'often: kept in this browser\'s userscript manager to check ' +
            'later picks. Never synced or sent anywhere.'],
        ]);
    const shown = () => page.locator('.mtf-help-tip').evaluateAll(
        list => list.map(tip => tip.checkVisibility()));
    assert.deepEqual(await shown(), [false, false, false]);
    // A click or a tap opens it, a second one closes it.
    await helps.nth(0).click();
    assert.equal(await helps.nth(0).getAttribute('aria-expanded'), 'true');
    await page.mouse.move(0, 0);
    assert.deepEqual(await shown(), [true, false, false]);
    await helps.nth(0).click();
    await page.mouse.move(0, 0);
    assert.deepEqual(await shown(), [false, false, false]);
    // Another (i) or a tap elsewhere closes it.
    await helps.nth(0).click();
    await helps.nth(2).click();
    await page.mouse.move(0, 0);
    assert.deepEqual(await shown(), [false, false, true]);
    await page.mouse.click(1, 1);
    assert.deepEqual(await shown(), [false, false, false]);
    // Under the pointer; Escape hides it while the pointer stays.
    await helps.nth(1).hover();
    assert.deepEqual(await shown(), [false, true, false]);
    await page.keyboard.press('Escape');
    assert.deepEqual(await shown(), [false, false, false]);
    await page.mouse.move(0, 0);
    await helps.nth(1).hover();
    assert.deepEqual(await shown(), [false, true, false]);
    await helps.nth(1).click();
    await page.keyboard.press('Escape');
    assert.equal(await helps.nth(1).getAttribute('aria-expanded'), 'false');
    assert.deepEqual(await shown(), [false, false, false]);
    // Another Escape (the filter's) leaves the tips alone.
    await page.mouse.move(0, 0);
    await page.fill('input.mtf-filter', 'x');
    await page.press('input.mtf-filter', 'Escape');
    assert.equal(await page.inputValue('input.mtf-filter'), '');
    await helps.nth(1).hover();
    assert.deepEqual(await shown(), [false, true, false]);
    await page.mouse.move(0, 0);
    // Pushed far to the right, the (i) still has its tip under it.
    await page.evaluate(() => {
      document.getElementById('mtf-habit-count').style.paddingLeft = '200px';
    });
    await helps.nth(2).hover();
    assert.deepEqual(await shown(), [false, false, true]);
    const [helpBox, tipBox] = await Promise.all([
      helps.nth(2).boundingBox(),
      page.locator('#mtf-help-habits').boundingBox()]);
    // Past the 28rem a tip has at most, on the row's one line.
    assert.ok(helpBox.x > tipBox.x + 28 * 16 &&
        helpBox.y + helpBox.height <= tipBox.y,
        JSON.stringify([helpBox, tipBox]));
    assert.ok(tipBox.x + tipBox.width >= helpBox.x + helpBox.width,
        JSON.stringify([helpBox, tipBox]));
    await page.mouse.move(helpBox.x + helpBox.width / 2,
        tipBox.y + tipBox.height / 2, {steps: 5});
    assert.deepEqual(await shown(), [false, false, true]);
    await page.mouse.move(0, 0);
    await page.evaluate(() => {
      document.getElementById('mtf-habit-count').style.paddingLeft = '';
    });
    // From the keyboard: shown on focus, hidden by Escape until the
    // focus comes back; one opened by Enter closes when Tab goes on.
    await page.focus('#mtf-questions-shown');
    await page.keyboard.press('Tab');
    assert.deepEqual(await shown(), [true, false, false]);
    await page.keyboard.press('Escape');
    assert.deepEqual(await shown(), [false, false, false]);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    assert.deepEqual(await shown(), [true, false, false]);
    await page.keyboard.press('Enter');
    assert.equal(await helps.nth(0).getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Tab');
    assert.equal(await helps.nth(0).getAttribute('aria-expanded'), 'false');
    assert.deepEqual(await shown(), [false, false, false]);
    // The tip lies over what follows, inside the page, in the card's
    // colour (the stand-in has none of Danbooru's).
    await page.addStyleTag(
        {content: ':root {--card-background-color: rgb(1, 2, 3);}'});
    await page.setViewportSize({width: 360, height: 800});
    await helps.nth(2).click();
    await page.mouse.move(0, 0);
    const box = await page.locator('#mtf-help-habits').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 360, JSON.stringify(box));
    assert.deepEqual(await page.evaluate(() => {
      const tip = document.getElementById('mtf-help-habits');
      const {x, y} = tip.getBoundingClientRect();
      return [document.elementFromPoint(x + 10, y + 10).id,
        getComputedStyle(tip).backgroundColor];
    }), ['mtf-help-habits', 'rgb(1, 2, 3)']);
    // A finger gets 44px: 10px round the icon, 8px on the left, where
    // the row's gap is, so the select keeps its whole width.
    assert.deepEqual(await helps.nth(0).evaluate(help => {
      const {x, y, width, height} = help.getBoundingClientRect();
      const select = document.getElementById('mtf-questions-shown')
          .getBoundingClientRect();
      return [width, height, ...[[-7, -9], [width + 9, height + 9]].map(
          ([dx, dy]) => document.elementFromPoint(x + dx, y + dy) === help),
      document.elementFromPoint(select.right - 1, select.y + 5).id];
    }), [24, 24, true, true, 'mtf-questions-shown']);
    await close();
  });

  test('on a phone a tap opens and closes a tip', async () => {
    const {page, close} = await openList({context: {
      viewport: {width: 360, height: 800}, hasTouch: true, isMobile: true,
    }});
    assert.equal(
        await page.evaluate(() => matchMedia('(hover: hover)').matches),
        false);
    const help = page.locator('.mtf-help').first();
    const tip = page.locator('#mtf-help-questions');
    await help.tap();
    assert.equal(await tip.isVisible(), true);
    await help.tap();
    assert.equal(await tip.isVisible(), false);
    await help.tap();
    await page.locator('[data-section=settings] h2').tap();
    assert.equal(await tip.isVisible(), false);
    await close();
  });

  test('a change made in another tab shows', async () => {
    const {page, close} = await openList();
    const other = await page.context().newPage();
    await other.goto(`${ORIGIN}/posts`);
    await other.evaluate(([key, settingsKey]) => {
      const dict = JSON.parse(localStorage.getItem(key));
      dict.ignored.new_tag = 20;
      localStorage.setItem(key, JSON.stringify(dict));
      localStorage.setItem(settingsKey, JSON.stringify({questionsShown: 1}));
    }, [STORAGE_KEY, SETTINGS_KEY]);
    await page.waitForFunction(() =>
      document.querySelectorAll('.mtf-section')[2].textContent
          .includes('new_tag'));
    assert.equal((await sections(page))[2][0], 'Ignored tags · Hide 3 tags');
    assert.equal(
        await page.locator('#mtf-questions-shown').inputValue(), '1');
    await close();
  });

  test('Remove takes an entry out of its list', async () => {
    const {page, close} = await openList();
    const started = Date.now();
    await page.click('button[aria-label="Remove logn_hair"]');
    assert.deepEqual((await sections(page))[0], [
      'Typo pairs · Hide 2 pairs',
      'bleu_eyes → blue_eyes · not used yet',
      'smlie → smile · used once',
    ]);
    // The focus is on the row that took its place.
    assert.equal(
        await page.evaluate(
            () => document.activeElement.getAttribute('aria-label')),
        'Remove smlie');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    assert.deepEqual(
        (await sections(page))[0], ['Typo pairs · No pairs yet']);
    await page.click('button[aria-label="Remove tatara_kogasa"]');
    await page.click('button[aria-label="Remove rare_tag"]');
    const {removed, ...rest} = await storedDict(page);
    assert.deepEqual(rest, {
      version: 1,
      typos: {},
      watches: {},
      ignored: {another_rare_tag: 15},
      picks: {'kog tatara_kogasa': 16},
    });
    // Each removal is remembered with its time, for a sync to pass on.
    const ended = Date.now();
    assert.deepEqual(
        Object.fromEntries(Object.entries(removed).map(
            ([part, keys]) => [part, Object.keys(keys).sort()])),
        {typos: ['bleu_eyes', 'logn_hair', 'smlie'],
          watches: ['tatara_kogasa'], ignored: ['rare_tag'], picks: []});
    for (const keys of Object.values(removed)) {
      for (const at of Object.values(keys)) {
        assert.ok(at >= started && at <= ended, String(at));
      }
    }
    await close();
  });

  test('a typo pair is added after a look at Danbooru', async () => {
    const {page, asked, close} = await openList();
    const started = Date.now();
    await addPair(page, 0, ' Few Posts ', 'LongHair');
    assert.equal(await noteOf(page, 0), 'Added: few_posts → long_hair');
    // The typo's post count, and the correct tag: by its name first,
    // then, as that has no posts, by the alias from it.
    assert.deepEqual(asked.sort(), [
      '/tag_aliases.json?search[antecedent_name]=longhair' +
          '&search[status]=active' +
          '&only=consequent_tag[name,post_count,is_deprecated]&limit=1',
      '/tags.json?search[name]=few_posts' +
          '&only=name,post_count,is_deprecated&limit=1',
      '/tags.json?search[name]=longhair' +
          '&only=name,post_count,is_deprecated&limit=1',
    ]);
    const dict = await storedDict(page);
    assert.equal(dict.typos.few_posts.to, 'long_hair');
    assert.ok(dict.typos.few_posts.addedAt >= started);
    assert.equal((await sections(page))[0][0], 'Typo pairs · Hide 4 pairs');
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
      'Watch pairs · Hide 2 pairs',
      'long_hair → blue_eyes',
      'tatara_kogasa → kogal',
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

  test('names are shown as text, and keys stay on the page',
      async () => {
        const dict = {...LISTS, typos: {
          '<b>x</b>': {to: '<i>y</i>', addedAt: 1, uses: 0, lastUsedAt: 0},
        }, ignored: {'<img/src=x>': 1}};
        const {page, posted, close} = await openList({dict});
        assert.deepEqual((await sections(page))[0], [
          'Typo pairs · Hide 1 pair', '<b>x</b> → <i>y</i> · not used yet',
        ]);
        assert.equal(
            await page.locator('.mtf-page :is(b, i, img)').count(), 0);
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

  test('a pair added on the page is used on the next submit',
      async () => {
        const {page, posted, visit, close} = await openList({dict: {
          version: 1, typos: {}, watches: {}, ignored: {}, picks: {},
        }});
        await addPair(page, 0, 'few_posts', 'smile');
        await visit('/posts/123');
        await page.fill('#post_tag_string', '1girl few_posts solo');
        await page.click('#form input[type="submit"]');
        await page.waitForURL(url => true, {waitUntil: 'load'});
        assert.deepEqual(posted, ['1girl smile solo']);
        await close();
      });
});

describe('sync', {skip: SKIP}, () => {
  const CONNECTED = {'mtf:sync': {token: TOKEN, login: OWNER,
    gitHubId: OWNER_ID, gistId: '', etag: ''}};
  const ONE_TYPO = {
    version: 1,
    typos: {
      logn_hair:
          {to: 'long_hair', addedAt: 10, uses: 3, lastUsedAt: 20, at: 10},
    },
    watches: {},
    ignored: {},
    picks: {},
    removed: NO_REMOVALS,
  };

  /**
   * @param {!FakeGitHub} github
   * @param {!Object=} options open's.
   * @return {!Promise<!Object>} What open gives, on the typo list's
   *     page.
   */
  async function openList(github, options = {}) {
    const opened = await open('/typo_list', {
      dict: ONE_TYPO,
      github,
      ...options,
    });
    await unfoldAll(opened.page);
    return opened;
  }

  const syncSection = page => page.locator('.mtf-section').last();
  const syncText = page => syncSection(page).textContent();
  const gmValues = page => page.evaluate(
      key => JSON.parse(sessionStorage.getItem(key)), GM_KEY);
  /** @return {!Object} The list in the only synced Gist's file. */
  const syncedList = github => {
    assert.equal(github.gists.size, 1);
    const [gist] = github.gists.values();
    return JSON.parse(gist.files.get('mtf-sync.json')).dict;
  };
  /** Waits for the sync of this tab to end, and its row to be drawn. */
  const settled = page => page.waitForFunction(() =>
    !document.querySelector('.mtf-page .mtf-section:last-of-type')
        ?.textContent.includes('Syncing…') &&
    localStorage.getItem('mtf:sync-lease') === null);

  test('off, the lists are kept here and nothing asks GitHub',
      async () => {
        const github = new FakeGitHub();
        const {page, problems, visit, close} = await openList(github);
        assert.equal(await syncText(page),
            'SyncYour lists are kept in this browser only. Connect a ' +
            'GitHub account to keep them the same in every browser you ' +
            'use: once connected, they sync by themselves.Turn on sync…');
        await page.locator('.mtf-section').first()
            .locator('button.mtf-remove').click();
        await visit('/posts/123');
        await page.fill('#post_tag_string', 'logn_hair kog');
        await page.click('#form input[type=submit]');
        await page.waitForFunction(() => document.title === 'saved');
        await page.waitForTimeout(6000);
        assert.deepEqual(github.seen, []);
        assert.deepEqual(problems, []);
        await close();
      });

  test('turns on with GitHub\'s code and syncs at once', async () => {
    const github = new FakeGitHub();
    github.polls = [];
    const {page, problems, close} = await openList(github);
    await page.evaluate(() => {
      window.__copied = [];
      navigator.clipboard.writeText = async text => {
        window.__copied.push(text);
      };
    });
    await syncSection(page).locator('button',
        {hasText: 'Turn on sync…'}).click();
    // What sync does comes first; nothing is asked of GitHub yet.
    assert.equal(await page.evaluate(() => document.activeElement.textContent),
        'Connect with GitHub');
    assert.equal(await page.locator('.mtf-code').count(), 0);
    assert.deepEqual(github.seen, []);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.mtf-code:not(:empty)');
    assert.equal(await page.textContent('.mtf-code'), USER_CODE);
    // The code is copied as it shows, and a message says so.
    await page.waitForSelector('.mtf-page .mtf-page-toast');
    assert.deepEqual(await page.evaluate(() => window.__copied), [USER_CODE]);
    assert.equal(await page.textContent('.mtf-page-toast'),
        'Copied the code. Paste it on GitHub.');
    assert.equal(await page.getAttribute('.mtf-page-toast', 'role'),
        'status');
    assert.equal(await page.evaluate(() => document.activeElement.textContent),
        'Open GitHub');
    await page.keyboard.press('Enter');
    assert.deepEqual(await page.evaluate(() => window.__opened),
        ['https://github.com/login/device']);
    await syncSection(page).locator('button', {hasText: 'Copy code'})
        .click();
    assert.deepEqual(await page.evaluate(() => window.__copied),
        [USER_CODE, USER_CODE]);
    assert.equal(await page.locator('.mtf-page-toast').count(), 1);
    await page.waitForSelector('.mtf-page-toast', {state: 'detached',
      timeout: 5000});
    // GitHub is asked again after 5 s; the token comes then.
    await page.waitForFunction(() => document.querySelector(
        '.mtf-page .mtf-section:last-of-type').textContent
        .includes('Sync is on.'), null, {timeout: 15000});
    await settled(page);
    const text = await syncText(page);
    assert.match(text, new RegExp('^SyncSync is on\\.Synced through ' +
        'GitHub as tester\\. Last synced .+\\.Sync nowTurn off…$'));
    assert.deepEqual(syncedList(github).typos.logn_hair.to, 'long_hair');
    const gm = await gmValues(page);
    assert.equal(gm['mtf:sync'].token, TOKEN);
    assert.equal(gm['mtf:sync'].gistId, [...github.gists.keys()][0]);
    const site = await page.evaluate(() => JSON.stringify({...localStorage}));
    assert.ok(!site.includes(TOKEN));
    assert.ok(!site.includes(gm['mtf:sync'].gistId));
    assert.deepEqual(problems, []);
    await close();
  });

  test('turning on says first what sync does, and can go back',
      async () => {
        const github = new FakeGitHub();
        const {page, problems, close} = await openList(github);
        await syncSection(page).locator('button',
            {hasText: 'Turn on sync…'}).click();
        assert.equal(await syncText(page),
            'SyncKeeps your lists the same in every browser you use, ' +
            'through a secret Gist in your own GitHub account. ' +
            'How sync works' +
            'Connect with GitHubUse a token insteadCancel');
        assert.deepEqual(await syncSection(page).locator('a').evaluate(
            link => [link.href, link.target, link.rel]),
        ['https://github.com/AkaringoP/JavaScripts/blob/main/' +
            'MistypedTagFixer/README.md#sync-through-github', '_blank',
        'noopener noreferrer']);
        await syncSection(page).locator('button', {hasText: 'Cancel'})
            .click();
        assert.ok(await syncSection(page).locator('button',
            {hasText: 'Turn on sync…'}).isVisible());
        assert.deepEqual(github.seen, []);
        // From the code to a token: GitHub is no longer asked.
        await syncSection(page).locator('button',
            {hasText: 'Turn on sync…'}).click();
        await syncSection(page).locator('button',
            {hasText: 'Connect with GitHub'}).click();
        await page.waitForSelector('.mtf-code:not(:empty)');
        await syncSection(page).locator('button',
            {hasText: 'Use a token instead'}).click();
        await page.waitForTimeout(6000);
        assert.deepEqual(github.forms.map(form => form.path),
            ['/login/device/code']);
        assert.equal(await syncSection(page).locator('.mtf-note')
            .textContent(), '');
        await syncSection(page).locator('button',
            {hasText: 'Connect with GitHub instead'}).click();
        await page.waitForFunction(() =>
          document.querySelector('.mtf-code')?.textContent);
        assert.equal(github.forms.length, 2);
        assert.deepEqual(problems, []);
        await close();
      });

  test('a refused token is connected again from the same steps',
      async () => {
        const github = new FakeGitHub();
        github.failNext(401);
        const {page, close} = await openList(github, {gm: CONNECTED});
        await settled(page);
        await page.waitForFunction(() => document.querySelector(
            '.mtf-page .mtf-section:last-of-type .mtf-error'));
        await syncSection(page).locator('button',
            {hasText: 'Connect again…'}).click();
        assert.equal(await syncText(page),
            'SyncThe token sync uses was revoked or cannot use your ' +
            'Gists: connect GitHub again. Your Gist and your lists stay ' +
            'as they are. How sync works' +
            'Connect with GitHubUse a token insteadCancel');
        await close();
      });

  test('a code that could not be copied is to be typed in', async () => {
    const github = new FakeGitHub();
    const {page, close} = await openList(github);
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => {
        throw new Error('NotAllowedError');
      };
    });
    await syncSection(page).locator('button',
        {hasText: 'Turn on sync…'}).click();
    await syncSection(page).locator('button',
        {hasText: 'Connect with GitHub'}).click();
    await page.waitForSelector('.mtf-page .mtf-page-toast');
    assert.equal(await page.textContent('.mtf-page-toast'),
        'Could not copy the code: type it in on GitHub.');
    assert.equal(await page.textContent('.mtf-code'), USER_CODE);
    await close();
  });

  test('a pasted token is taken only when it is one', async () => {
    const github = new FakeGitHub();
    const {page, close} = await openList(github);
    await syncSection(page).locator('button',
        {hasText: 'Turn on sync…'}).click();
    await syncSection(page).locator('button',
        {hasText: 'Use a token instead'}).click();
    const field = syncSection(page).locator('input[type=password]');
    assert.equal(await page.evaluate(() => document.activeElement.type),
        'password');
    assert.equal(await field.getAttribute('autocomplete'), 'new-password');
    const links = await syncSection(page).locator('a').evaluateAll(
        list => list.map(link => [link.href, link.target, link.rel]));
    assert.equal(links.length, 2);
    for (const [href, target, rel] of links) {
      assert.match(href, /^https:\/\/github\.com\/settings\//);
      assert.equal(target, '_blank');
      assert.equal(rel, 'noopener noreferrer');
    }
    const before = github.seen.length;
    await field.fill('my danbooru password');
    await field.press('Enter');
    assert.equal(await syncSection(page).locator('.mtf-note').textContent(),
        'That is not a GitHub token. It starts with github_pat_ or ghp_.');
    assert.equal(github.seen.length, before);
    assert.deepEqual(github.seen, []);
    await field.fill(TOKEN);
    await syncSection(page).locator('button', {hasText: /^Connect$/})
        .click();
    await page.waitForFunction(() => document.querySelector(
        '.mtf-page .mtf-section:last-of-type').textContent
        .includes('Sync is on.'));
    assert.equal(github.gists.size, 1);
    await close();
  });

  test('a refused token leaves sync off and says why', async () => {
    const github = new FakeGitHub();
    const {page, close} = await openList(github);
    await syncSection(page).locator('button',
        {hasText: 'Turn on sync…'}).click();
    await syncSection(page).locator('button',
        {hasText: 'Use a token instead'}).click();
    await syncSection(page).locator('input[type=password]')
        .fill('gho_somebodyelse');
    await syncSection(page).locator('button', {hasText: /^Connect$/})
        .click();
    await page.waitForFunction(() => document.querySelector(
        '.mtf-page .mtf-section:last-of-type .mtf-note').textContent
        .startsWith('Sync could not start.'));
    assert.equal(await syncSection(page).locator('.mtf-note').textContent(),
        'Sync could not start. GitHub did not accept the token: it was ' +
        'revoked or has expired. Connect again.');
    assert.ok(await syncSection(page).locator('button',
        {hasText: 'Turn on sync…'}).isVisible());
    assert.deepEqual(await gmValues(page), {});
    await close();
  });

  test('connected, a page syncs by itself as it opens', async () => {
    const github = new FakeGitHub();
    const {page, close} = await open('/posts/123', {
      html: postPage({tags: [['1girl', 0, 7000000]]}),
      dict: ONE_TYPO, github, gm: CONNECTED,
    });
    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem('mtf:sync-state') ?? '{}').syncedAt);
    assert.equal(syncedList(github).typos.logn_hair.to, 'long_hair');
    await close();
  });

  test('a page left while it syncs lets the next one sync', async () => {
    const github = new FakeGitHub();
    github.delayMs = 2000;
    const {page, reload, close} = await open('/posts/123', {
      html: postPage({tags: [['1girl', 0, 7000000]]}),
      dict: ONE_TYPO, github, gm: CONNECTED,
    });
    await page.waitForFunction(() =>
      localStorage.getItem('mtf:sync-lease') !== null);
    github.delayMs = 0;
    await reload();
    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem('mtf:sync-state') ?? '{}').syncedAt,
    null, {timeout: 10000});
    await close();
  });

  test('Sync now brings in another browser\'s change', async () => {
    const github = new FakeGitHub();
    const {page, close} = await openList(github, {gm: CONNECTED});
    await settled(page);
    const [gist] = github.gists.values();
    const there = JSON.parse(gist.files.get('mtf-sync.json'));
    there.dict.ignored.rare_tag = Date.now();
    gist.files.set('mtf-sync.json', JSON.stringify(there));
    gist.revision++;
    await syncSection(page).locator('button', {hasText: 'Sync now'}).click();
    await page.waitForFunction(() => document.querySelector(
        '.mtf-page .mtf-section:last-of-type .mtf-note').textContent
        .startsWith('Synced'));
    assert.equal(await syncSection(page).locator('.mtf-note').textContent(),
        'Synced: the lists here changed.');
    assert.deepEqual(await page.locator('.mtf-section').nth(2)
        .locator('.mtf-list li').allTextContents(), ['rare_tag']);
    await syncSection(page).locator('button', {hasText: 'Sync now'}).click();
    await page.waitForFunction(() => document.querySelector(
        '.mtf-page .mtf-section:last-of-type .mtf-note').textContent ===
        'Synced: nothing new.');
    await close();
  });

  test('a change in the window is synced a moment later', async () => {
    const github = new FakeGitHub();
    const {page, close} = await openList(github, {gm: CONNECTED});
    await settled(page);
    const writes = () =>
      github.seen.filter(seen => seen.method === 'PATCH').length;
    assert.equal(writes(), 0);
    await page.locator('.mtf-section').first()
        .locator('button.mtf-remove').click();
    for (let waited = 0; writes() === 0 && waited < 15000; waited += 100) {
      await page.waitForTimeout(100);
    }
    await settled(page);
    const list = syncedList(github);
    assert.deepEqual(list.typos, {});
    assert.ok(list.removed.typos.logn_hair);
    await close();
  });

  test('a refused token asks to connect again', async () => {
    const github = new FakeGitHub();
    github.failNext(401);
    const {page, close} = await openList(github, {gm: CONNECTED});
    await settled(page);
    await page.waitForFunction(() => document.querySelector(
        '.mtf-page .mtf-section:last-of-type .mtf-error'));
    assert.equal(await syncSection(page).locator('.mtf-error').textContent(),
        'GitHub did not accept the token: it was revoked or has expired. ' +
        'Connect again.');
    assert.deepEqual(await syncSection(page).locator('button')
        .allTextContents(), ['Sync now', 'Connect again…', 'Turn off…']);
    await close();
  });

  test('turns off, and can delete the synced Gist', async () => {
    const github = new FakeGitHub();
    const {page, close} = await openList(github, {gm: CONNECTED});
    await settled(page);
    assert.equal(github.gists.size, 1);
    await syncSection(page).locator('button', {hasText: 'Turn off…'})
        .click();
    assert.equal(await page.evaluate(() => document.activeElement.textContent),
        'Cancel');
    await page.keyboard.press('Enter');
    assert.ok(await syncSection(page).locator('button',
        {hasText: 'Sync now'}).isVisible());
    await syncSection(page).locator('button', {hasText: 'Turn off…'})
        .click();
    // A click made up by a page's script does nothing.
    await page.evaluate(() => [...document.querySelectorAll(
        '.mtf-page button')].find(button =>
      button.textContent === 'Turn off').click());
    assert.equal((await gmValues(page))['mtf:sync'].token, TOKEN);
    await syncSection(page).locator('input[type=checkbox]').check();
    await syncSection(page).locator('button', {hasText: /^Turn off$/})
        .click();
    await page.waitForFunction(() => document.querySelector(
        '.mtf-page .mtf-section:last-of-type .mtf-note').textContent ===
        'Sync is off, and the synced Gist is deleted.');
    assert.equal(github.gists.size, 0);
    assert.deepEqual(await gmValues(page), {});
    assert.ok(await syncSection(page).locator('button',
        {hasText: 'Turn on sync…'}).isVisible());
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
    position: 1,
    blind: true,
    meant: '',
    others: [
      'kogal', 'koga_mitsuki', 'kogitsunemaru', 'koganei_niko',
      'kogure_ruka', 'koga_koharu', 'kogami_akira', 'kogatarou',
    ],
  };
  /**
   * @param {string} typed
   * @param {string} chosen
   * @param {number=} position
   * @return {!Object} A pick by place that is not asked about.
   */
  const placed = (typed, chosen, position = 1) =>
    ({typed, chosen, position, blind: false, meant: '', others: []});
  const NO_LISTS = {version: 1, typos: {}, watches: {}, ignored: {},
    picks: {}, removed: NO_REMOVALS};

  /**
   * Gives the page's tag box a stand-in for Danbooru's autocomplete:
   * the menu as autocomplete_component.html.erb draws it, hidden until
   * `showMenu()`, and Tab as Autocomplete.onTab and insertCompletion
   * handle it, and a click on an item as jQuery UI's menu does: its
   * mousedown kept from taking the focus, and the click handled on the
   * menu (autocomplete.js at 3315bd4).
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
      const complete = completion => {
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
      };
      box.addEventListener('keydown', event => {
        if (event.key !== 'Tab' || event.shiftKey ||
            menu.style.display === 'none') {
          return;
        }
        const active = menu.querySelector('.ui-state-active');
        complete((active ? active.closest('li') : menu.children[0])
            .dataset.autocompleteValue);
        event.preventDefault();
      });
      menu.addEventListener('mousedown', event => event.preventDefault());
      menu.addEventListener('click', event => {
        const li = event.target.closest('li');
        li.firstChild.classList.add('ui-state-active');
        complete(li.dataset.autocompleteValue);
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

  test('a tap on the first item is noted as Tab is', async () => {
    const {page, problems, close} = await open('/posts/123');
    await addMenu(page, KOG_MENU);
    await page.focus('#post_tag_string');
    await page.keyboard.type('1girl kog');
    await page.evaluate(() => window.showMenu());
    await page.click('li.ui-menu-item >> nth=0');
    await page.evaluate(() => new Promise(done => setTimeout(done, 20)));
    assert.equal(
        await page.inputValue('#post_tag_string'), '1girl tatara_kogasa ');
    assert.deepEqual(await notedPicks(page), [KOG_PICK]);
    assert.deepEqual(problems, []);
    await close();
  });

  /**
   * Opens a post, with a setting of how many first items count, and
   * taps an item of the menu for `kog`.
   *
   * @param {number} position The item's place, from 1.
   * @param {number=} setting pickPositions, none saved when undefined.
   * @return {!Promise<!Array>} The picks noted, and the tag box's text.
   */
  async function tapAt(position, setting) {
    const {page, problems, close} = await open('/posts/123');
    if (setting !== undefined) {
      await page.evaluate(([key, value]) => {
        localStorage.setItem(key, JSON.stringify({pickPositions: value}));
      }, [SETTINGS_KEY, setting]);
    }
    await addMenu(page, KOG_MENU);
    await page.focus('#post_tag_string');
    await page.keyboard.type('1girl kog');
    await page.evaluate(() => window.showMenu());
    await page.click(`li.ui-menu-item >> nth=${position - 1}`);
    await page.evaluate(() => new Promise(done => setTimeout(done, 20)));
    const text = await page.inputValue('#post_tag_string');
    const picks = await notedPicks(page);
    assert.deepEqual(problems, []);
    await close();
    return [picks, text];
  }

  test('a tap on one of the first 3 items is noted', async () => {
    assert.deepEqual(
        await tapAt(2), [[placed('kog', 'kogal', 2)], '1girl kogal ']);
    assert.deepEqual(
        await tapAt(3),
        [[placed('kog', 'tsukioka_kogane', 3)], '1girl tsukioka_kogane ']);
    assert.deepEqual(await tapAt(4), [[], '1girl koga_mitsuki ']);
  });

  test('the setting says how many first items a tap is noted for',
      async () => {
        assert.deepEqual((await tapAt(1, 1))[0], [KOG_PICK]);
        assert.deepEqual((await tapAt(2, 1))[0], []);
        assert.deepEqual(
            (await tapAt(2, 2))[0], [placed('kog', 'kogal', 2)]);
        assert.deepEqual((await tapAt(3, 2))[0], []);
        assert.deepEqual(
            (await tapAt(5, 5))[0], [placed('kog', 'kogitsunemaru', 5)]);
        assert.deepEqual((await tapAt(6, 5))[0], []);
        // A value saved that cannot be is the default.
        assert.deepEqual(
            (await tapAt(3, 4))[0], [placed('kog', 'tsukioka_kogane', 3)]);
        assert.deepEqual((await tapAt(4, 4))[0], []);
      });

  test('a tag completed and then picked blind is noted blind', async () => {
    const {page, close} = await open('/posts/123');
    await addMenu(page, KOG_MENU);
    assert.equal(await typeAndTab(page, 'tatara_k'), 'tatara_kogasa ');
    await page.fill('#post_tag_string', '');
    assert.equal(await typeAndTab(page, 'kog'), 'tatara_kogasa ');
    assert.deepEqual(await notedPicks(page), [KOG_PICK]);
    await close();
  });

  test('a tag picked blind and completed again stays blind', async () => {
    const {page, close} = await open('/posts/123');
    await addMenu(page, KOG_MENU);
    await typeAndTab(page, 'kog');
    await page.fill('#post_tag_string', '');
    assert.equal(await typeAndTab(page, 'tatara_k'), 'tatara_kogasa ');
    assert.deepEqual(await notedPicks(page), [KOG_PICK]);
    await close();
  });

  test('a whole tag that an older menu replaced is noted', async () => {
    const {page, close} = await open('/uploads/5');
    await addMenu(page, KOG_MENU);
    assert.equal(await typeAndTab(page, 'Kogal'), 'tatara_kogasa ');
    assert.deepEqual(
        await notedPicks(page),
        [{
          typed: 'kogal', chosen: 'tatara_kogasa', position: 1, blind: true,
          meant: '', others: ['kogal'],
        }]);
    await close();
  });

  test('a tag found by the start of an alias is noted', async () => {
    const {page, close} = await open('/posts/123');
    await addMenu(page, [
      ['asuna_(blue_archive)', 'tag-word', 'ichinose_asuna'],
      'ichinose_shiki', 'ichinose_uruha',
    ]);
    assert.equal(await typeAndTab(page, 'ichin'), 'asuna_(blue_archive) ');
    assert.deepEqual(await notedPicks(page), [{
      typed: 'ichin',
      chosen: 'asuna_(blue_archive)',
      position: 1,
      blind: true,
      meant: '',
      others: ['ichinose_shiki', 'ichinose_uruha'],
    }]);
    await close();
  });

  test('a kept pick for the text has another tag noted', async () => {
    const {page, close} = await open('/posts/123', {
      dict: {...NO_LISTS, picks: {'kotone shiomi_kotone': 1}},
    });
    await addMenu(page, ['fujita_kotone', 'shiomi_kotone', 'kotone_a']);
    assert.equal(await typeAndTab(page, 'kotone'), 'fujita_kotone ');
    assert.deepEqual(await notedPicks(page), [{
      typed: 'kotone',
      chosen: 'fujita_kotone',
      position: 1,
      blind: true,
      meant: 'shiomi_kotone',
      others: ['shiomi_kotone', 'kotone_a'],
    }]);
    await close();
  });

  test('the kept tag, by a longer text, is noted as not blind',
      async () => {
        const {page, close} = await open('/posts/123', {
          dict: {...NO_LISTS, picks: {'kog tatara_kogasa': 1}},
        });
        await addMenu(page, KOG_MENU);
        assert.equal(await typeAndTab(page, 'kogas'), 'tatara_kogasa ');
        assert.deepEqual(
            await notedPicks(page), [placed('kogas', 'tatara_kogasa')]);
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

  test('what was completed by Tab is noted as not blind', async () => {
    for (const [text, menu, expected] of [
      // The start of a tag.
      ['long_h', ['long_hair', 'long_hair_between_eyes'], 'long_hair'],
      // An alias typed in full.
      ['sakura', [['cherry_blossoms', 'tag-word', 'sakura'], 'sakura_miko'],
        'cherry_blossoms'],
    ]) {
      const {page, problems, close} = await open('/posts/123');
      await addMenu(page, menu);
      assert.equal(await typeAndTab(page, text), `${expected} `, text);
      assert.deepEqual(
          await notedPicks(page), [placed(text, expected)], text);
      assert.deepEqual(problems, [], text);
      await close();
    }
  });

  test('what was pointed at or put in whole is not noted', async () => {
    for (const [text, how, menu, expected] of [
      // The second item, by the arrow keys or the mouse.
      ['kog', {active: 1}, KOG_MENU, 'kogal '],
      // The first item, pointed at.
      ['kog', {active: 0}, KOG_MENU, 'tatara_kogasa '],
      // The tag typed in full.
      ['long_hair', {}, ['long_hair', 'long_hair_between_eyes'],
        'long_hair '],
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
  const PICK_CARD = 'tatara_kogasa · typed kog×' +
      '→kogalkoga_mitsukikogitsunemaruDismissDon\'t ask again';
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

  test('a pick that is not blind asks nothing and looks nothing up',
      async () => {
        const {page, asked, problems, close} = await openPost(
            {similar: [{name: 'kog', post_count: 5000}]},
            [placed('kog', 'tatara_kogasa', 2),
              placed('kogas', 'tatara_kogasa')]);
        await page.waitForTimeout(300);
        assert.equal(await page.locator('.mtf-card').count(), 0);
        assert.deepEqual(asked, []);
        assert.deepEqual(problems, []);
        await close();
      });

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
    // The button that stops the questions is outlined in Danbooru's red.
    assert.equal(
        await page.getAttribute(
            '.mtf-card button:text-is("Don\'t ask again")', 'class'),
        'button-outline-danger button-sm');
    // Whether the text itself is a large tag is asked once.
    assert.deepEqual(asked, [LOOKUP]);
    assert.deepEqual(problems, []);
    await close();
  });

  test('tag names take their category\'s colour', async () => {
    const {page, categories, close} = await openPost(
        {categories: {kogal: 0, koga_mitsuki: 4, kogitsunemaru: 1}});
    await page.waitForSelector('.mtf-chip[data-category="1"]');
    await page.addStyleTag({content: ':root {' +
        '--character-tag-color: rgb(1, 2, 3);' +
        '--artist-tag-color: rgb(4, 5, 6);}'});
    // The card's own tag is in the post's tag list; only the others
    // are looked up, once.
    assert.deepEqual(categories, [['kogal', 'koga_mitsuki', 'kogitsunemaru']]);
    const colours = await page.locator('.mtf-card [data-mtf-tag]')
        .evaluateAll(elements => elements.map(element => [
          element.textContent,
          element.dataset.category,
          getComputedStyle(element).color,
        ]));
    assert.deepEqual(colours.slice(0, 1), [
      ['tatara_kogasa', '4', 'rgb(1, 2, 3)'],
    ]);
    assert.deepEqual(colours.slice(1).map(([name, category]) =>
      [name, category]), [
      ['kogal', '0'],
      ['koga_mitsuki', '4'],
      ['kogitsunemaru', '1'],
    ]);
    assert.equal(colours[2][2], 'rgb(1, 2, 3)');
    assert.equal(colours[3][2], 'rgb(4, 5, 6)');
    assert.equal(
        await page.locator('.mtf-chip').nth(2).evaluate(
            chip => getComputedStyle(chip).borderTopColor),
        'rgb(4, 5, 6)');
    await close();
  });

  test('a failed lookup of categories leaves the general colour',
      async () => {
        const {page, categories, close} = await openPost({
          api: (method, url) =>
            url.searchParams.get('only') === 'name,category' ? 500 :
              undefined,
        });
        await page.waitForSelector('.mtf-chip');
        await page.waitForTimeout(300);
        assert.equal(categories.length, 1);
        assert.equal(
            await page.locator('.mtf-chip[data-category]').count(), 0);
        await close();
      });

  test('a typed large tag is offered first, with Swap when alone',
      async () => {
        const large = [{name: 'shirt', post_count: 3102324}];
        const pick = {typed: 'shirt', chosen: 'tatara_kogasa', others: []};
        const {page, asked, close} = await openPost({similar: large}, [pick]);
        await page.waitForSelector('.mtf-card');
        assert.deepEqual(await cardTexts(page), [
          'tatara_kogasa · typed shirt×→shirtDismissDon\'t ask again',
        ]);
        assert.deepEqual(asked, [LOOKUP.replace('=kog&', '=shirt&')]);
        await close();
        const both = await openPost(
            {similar: [{name: 'kog', post_count: 101}]});
        await both.page.waitForSelector('.mtf-card');
        assert.match(
            (await cardTexts(both.page))[0],
            /→kogkogalkoga_mitsukiDismiss/);
        await both.close();
      });

  test('a typed tag that is in the menu is not looked up', async () => {
    const pick = {typed: 'kogal', chosen: 'tatara_kogasa', others: ['kogal']};
    const {page, asked, problems, close} = await openPost({}, [pick]);
    assert.deepEqual(await cardTexts(page), [
      'tatara_kogasa · typed kogal×→kogalDismissDon\'t ask again',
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
            ['tatara_kogasa · typed kog',
              'logn_hair · new tag, 1 post']);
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
            ['hat · watch pair', 'tatara_kogasa · typed kog',
              'kogla · typed ko']);
        // The fourth card waits its turn: the typo's.
        await page.click('.mtf-card .mtf-close');
        assert.deepEqual(
            (await cardTexts(page)).map(text => text.split('×')[0]),
            ['tatara_kogasa · typed kog', 'kogla · typed ko',
              'logn_hair · new tag, 1 post']);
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

  test('the one tag meant is swapped in', async () => {
    const pick = {typed: 'kogal', chosen: 'tatara_kogasa', others: ['kogal']};
    const {page, asked, close} = await openPost({
      api: (method, url) => method === 'PUT' ? {} :
        url.pathname === '/posts/123.json' ?
          {id: 123, tag_string: '1girl kogal solo'} : undefined,
    }, [pick]);
    await press(page, 'kogal');
    await page.waitForFunction(() => document.title === 'post' &&
        !document.querySelector('.mtf-card'));
    assert.match(asked[0], /tag_string%5D=-tatara_kogasa\+kogal$/);
    await close();
  });

  test('Don\'t ask again remembers the pick, which is not asked about ' +
      'again', async () => {
        const started = Date.now();
        const {page, asked, reload, close} = await openPost();
        await page.waitForSelector('.mtf-card');
        assert.equal(
            await page.getAttribute(
                '.mtf-card button:text-is("Don\'t ask again")', 'title'),
            'Don\'t ask again when kog puts in tatara_kogasa');
        await press(page, 'Don\'t ask again');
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
        // A longer text is not asked about either; a shorter one is.
        await reload({
          kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
          explicit: [], picks: [{...KOG_PICK, typed: 'koga'}],
          at: Date.now(),
        });
        await page.waitForTimeout(100);
        assert.deepEqual(await cardTexts(page), []);
        await reload({
          kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
          explicit: [], picks: [{...KOG_PICK, typed: 'ko'}],
          at: Date.now(),
        });
        await page.waitForSelector('.mtf-card');
        assert.match((await cardTexts(page))[0], /typed ko×/);
        await close();
      });

  test('Dismiss remembers nothing: the same pick is asked again',
      async () => {
        const {page, reload, close} = await openPost();
        await page.waitForSelector('.mtf-card');
        await press(page, 'Dismiss');
        assert.equal(await page.locator('.mtf-toasts').count(), 0);
        const dict = await storedDict(page);
        assert.deepEqual(dict.picks, {});
        assert.deepEqual(dict.ignored, {});
        await reload({
          kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
          explicit: [], picks: [KOG_PICK], at: Date.now(),
        });
        await page.waitForSelector('.mtf-card');
        assert.deepEqual(await cardTexts(page), [PICK_CARD]);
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
    await press(page, 'Don\'t ask again');
    assert.equal(
        await page.textContent('.mtf-card .mtf-note'), 'Could not save this.');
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
    assert.match((await cardTexts(page))[0], /typed <b>x<\/b>×/);
    assert.deepEqual(problems, []);
    await close();
  });

  test('a kept pick is removed in the typo list', async () => {
    const dict = {...NO_LISTS, picks: {'kog tatara_kogasa': 5}};
    const {page, close} = await open('/typo_list', {dict});
    await unfoldAll(page);
    await page.click('button[aria-label="Remove kog tatara_kogasa"]');
    const {removed, ...rest} = await storedDict(page);
    const {removed: none, ...empty} = NO_LISTS;
    assert.deepEqual(rest, empty);
    assert.deepEqual(Object.keys(removed.picks), ['kog tatara_kogasa']);
    assert.deepEqual({...removed, picks: {}}, none);
    // The list is gone; the bar says so and the focus is on the heading.
    assert.deepEqual(
        await page.locator('.mtf-section').nth(3).evaluate(section => [
          section.querySelector('.mtf-fold-section').textContent,
          section.querySelector('.mtf-fold-section').disabled,
          section.querySelector('ul').hidden,
          document.activeElement === section.querySelector('h2'),
        ]),
        ['No picks yet', true, true, true]);
    await close();
  });
  test('a pick in the tag script field is asked about on the posts',
      async () => {
        const server = listServer({tags: {tatara_kogasa: 30000}});
        const {page, close} = await open('/posts', {
          html: LIST_PAGE,
          dict: NO_LISTS,
          api: server.api,
        });
        await useListMode(page, 'tag-script');
        await addMenu(page, KOG_MENU, '#tag-script-field');
        await page.focus('#tag-script-field');
        await page.keyboard.type('kog');
        await page.evaluate(() => window.showMenu());
        await page.keyboard.press('Tab');
        // The pick is noted once the menu has put the tag in.
        await page.evaluate(() => new Promise(done => setTimeout(done, 20)));
        assert.equal(
            await page.inputValue('#tag-script-field'), 'tatara_kogasa ');
        await page.focus('#post_tag_string');
        await page.evaluate(() => [1, 2].forEach(id => window.useScript(id)));
        await page.waitForSelector('.mtf-chip');
        assert.match(
            await page.locator('.mtf-card').first().textContent(),
            /^tatara_kogasa · typed kog · on 2 posts×→kogal/);
        await close();
      });

  test('a pick in the tag script field that is not blind asks nothing',
      async () => {
        const server = listServer({tags: {kogal: 5000}});
        const {page, asked, problems, close} = await open('/posts', {
          html: LIST_PAGE,
          dict: NO_LISTS,
          api: server.api,
        });
        await useListMode(page, 'tag-script');
        await addMenu(page, KOG_MENU, '#tag-script-field');
        await page.focus('#tag-script-field');
        await page.keyboard.type('kog');
        await page.evaluate(() => window.showMenu());
        await page.click('li.ui-menu-item >> nth=1');
        // The pick is noted once the menu has put the tag in.
        await page.evaluate(() => new Promise(done => setTimeout(done, 20)));
        assert.equal(await page.inputValue('#tag-script-field'), 'kogal ');
        await page.focus('#post_tag_string');
        await page.evaluate(() => [1, 2].forEach(id => window.useScript(id)));
        // The edits were read: the tags' counts were asked for.
        await page.waitForFunction(() => document.querySelector(
            'article.post-preview[data-id="2"]').dataset.tags
            .includes('kogal'));
        const started = Date.now();
        while (!asked.some(request => request.includes('name,post_count,')) &&
            Date.now() - started < 5000) {
          await page.waitForTimeout(50);
        }
        await page.waitForTimeout(500);
        assert.ok(asked.some(request => request.includes('name,post_count,')));
        assert.equal(await page.locator('.mtf-card').count(), 0);
        assert.deepEqual(
            asked.filter(request => request.includes('post_count]=>100')),
            []);
        assert.deepEqual(problems, []);
        await close();
      });

  // --- Typing habits ---

  const HABITS_KEY = 'mtf:habits';
  // Read where the page counts: the tests run across midnight too.
  let today = () => Math.floor(Date.now() / (24 * 60 * 60 * 1000));
  /**
   * @param {!Object=} gm The manager's storage at first.
   * @return {!Object} open's options for a page with a manager.
   */
  const withManager = (gm = {}) => ({github: new FakeGitHub(), gm});
  /**
   * @param {!Object} page
   * @return {!Promise<?Object>} The habits' entries in the manager's
   *     storage; null when there is no record.
   */
  const storedHabits = async page => {
    const [entries, day] = await page.evaluate(([key, name]) => [
      JSON.parse(sessionStorage.getItem(key))[name]?.entries ?? null,
      Math.floor(Date.now() / (24 * 60 * 60 * 1000)),
    ], [GM_KEY, HABITS_KEY]);
    today = () => day;
    return entries;
  };
  /**
   * @param {!Object} page
   * @return {!Promise} Once the habits were written.
   */
  const habitsWritten = page => page.waitForFunction(([key, name]) =>
    JSON.parse(sessionStorage.getItem(key))[name], [GM_KEY, HABITS_KEY]);
  const FIXED_API = (method, url) => method === 'PUT' ? {} :
    url.pathname === '/posts/123.json' ?
      {id: 123, tag_string: '1girl koga_mitsuki solo'} : undefined;

  test('the picks of tags no card asks about count as habits', async () => {
    const {page, problems, close} = await openPost(withManager(), [
      placed('kogas', 'tatara_kogasa'),
      // Not added by the save.
      placed('sol', 'solo', 2),
      // Too short, and a pattern.
      placed('ta', 'tatara_kogasa'),
      placed('tat*', 'tatara_kogasa'),
    ]);
    await habitsWritten(page);
    assert.deepEqual(await storedHabits(page),
        {'kogas tatara_kogasa': [1, today(), 1]});
    assert.equal(await page.locator('.mtf-card').count(), 0);
    assert.deepEqual(problems, []);
    await close();
  });

  test('a habit counts on, with its last place', async () => {
    const {page, close} = await openPost(withManager({[HABITS_KEY]: {
      v: 1, prunedDay: today(),
      entries: {'kogas tatara_kogasa': [4, today() - 3, 1]},
    }}), [placed('kogas', 'tatara_kogasa', 3)]);
    await page.waitForFunction(([key, name]) =>
      JSON.parse(sessionStorage.getItem(key))[name].entries[
          'kogas tatara_kogasa'][0] === 5, [GM_KEY, HABITS_KEY]);
    assert.deepEqual(await storedHabits(page),
        {'kogas tatara_kogasa': [5, today(), 3]});
    await close();
  });

  test('an asked tag\'s pick counts once the card is dismissed', async () => {
    const {page, close} = await openPost(withManager());
    await page.waitForSelector('.mtf-card');
    await page.waitForTimeout(100);
    assert.equal(await storedHabits(page), null);
    await press(page, 'Dismiss');
    assert.deepEqual(await storedHabits(page),
        {'kog tatara_kogasa': [1, today(), 1]});
    await close();
  });

  test('Don\'t ask again and the close button count it too', async () => {
    for (const close of ['Don\'t ask again', '×']) {
      const opened = await openPost(withManager());
      await opened.page.waitForSelector('.mtf-card');
      await opened.page.click(close === '×' ? '.mtf-close' :
        `.mtf-card button:text-is("${close}")`);
      assert.deepEqual(await storedHabits(opened.page),
          {'kog tatara_kogasa': [1, today(), 1]}, close);
      await opened.close();
    }
  });

  test('a pick fixed from its card is no habit', async () => {
    const {page, close} = await openPost(
        {...withManager(), api: FIXED_API},
        [KOG_PICK, placed('sol', 'solo')], TAGS, ['tatara_kogasa', 'solo']);
    await page.waitForSelector('.mtf-card');
    await page.click('.mtf-chip:text-is("koga_mitsuki")');
    await page.waitForFunction(() => document.title === 'post' &&
        !document.querySelector('.mtf-card'));
    // The other tag's pick counted when the save was read.
    await habitsWritten(page);
    assert.deepEqual(await storedHabits(page),
        {'sol solo': [1, today(), 1]});
    await close();
  });

  test('a failed fix closed with Not now is no habit', async () => {
    const {page, close} = await openPost({...withManager(), api: method =>
      method === 'PUT' ? 500 : undefined});
    await page.waitForSelector('.mtf-card');
    await page.click('.mtf-chip:text-is("koga_mitsuki")');
    await press(page, 'Not now');
    assert.equal(await storedHabits(page), null);
    await close();
  });

  test('a failed lookup counts no habit of the save', async () => {
    const {page, asked, close} = await openPost(
        {...withManager(), api: () => 500},
        [KOG_PICK, placed('sol', 'solo')], TAGS, ['tatara_kogasa', 'solo']);
    await page.waitForSelector('.mtf-card');
    assert.deepEqual(asked, [LOOKUP]);
    await press(page, 'Dismiss');
    assert.equal(await storedHabits(page), null);
    await close();
  });

  test('a page with nothing to count does not read the habits', async () => {
    const {page, reload, close} = await openPost(withManager(), []);
    await page.addInitScript(() => {
      const read = window.GM_getValue;
      window.__habitReads = 0;
      window.GM_getValue = (name, fallback) => {
        if (name === 'mtf:habits') {
          window.__habitReads++;
        }
        return read(name, fallback);
      };
    });
    for (const picks of [[], [placed('sol', 'solo')]]) {
      await reload({
        kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
        explicit: [], picks, at: Date.now(),
      });
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => window.__habitReads), 0);
    }
    await close();
  });

  test('without the manager\'s storage nothing breaks', async () => {
    const {page, problems, close} = await openPost(
        {}, [placed('kogas', 'tatara_kogasa')]);
    await page.waitForTimeout(300);
    assert.deepEqual(problems, []);
    await close();
  });

  test('a tag script\'s pick counts once on the page', async () => {
    const server = listServer({tags: {kogal: 5000}});
    const {page, close} = await open('/posts', {
      html: LIST_PAGE,
      dict: NO_LISTS,
      api: server.api,
      ...withManager(),
    });
    await useListMode(page, 'tag-script');
    await addMenu(page, KOG_MENU, '#tag-script-field');
    await page.focus('#tag-script-field');
    await page.keyboard.type('kog');
    await page.evaluate(() => window.showMenu());
    await page.click('li.ui-menu-item >> nth=1');
    // The pick is noted once the menu has put the tag in.
    await page.evaluate(() => new Promise(done => setTimeout(done, 20)));
    await page.focus('#post_tag_string');
    for (const id of [1, 2]) {
      await page.evaluate(id => window.useScript(id), id);
      await page.waitForFunction(([key, name]) =>
        JSON.parse(sessionStorage.getItem(key))[name], [GM_KEY, HABITS_KEY]);
      // Past the batch the second post would join.
      await page.waitForTimeout(2000);
    }
    assert.deepEqual(await storedHabits(page),
        {'kog kogal': [1, today(), 2]});
    await close();
  });

  test('the typo list shows the habits and forgets them on a real click',
      async () => {
        const entries = {
          'kog kogal': [3, today(), 2],
          'hatsub hatsuboshi_gakuen_school_uniform': [12, today(), 1],
        };
        const {page, problems, close} = await open('/typo_list', {
          dict: NO_LISTS,
          ...withManager({[HABITS_KEY]: {v: 1, prunedDay: today(), entries}}),
        });
        const count = page.locator('#mtf-habit-count');
        assert.equal(await count.textContent(), '2 kept');
        await page.click('button:text-is("Forget typing habits")');
        assert.match(
            await page.textContent('[data-section="settings"]'),
            /Forget all typing habits\? This cannot be undone\./);
        // Cancel keeps them.
        await page.click('button:text-is("Cancel")');
        assert.deepEqual(await storedHabits(page), entries);
        await page.click('button:text-is("Forget typing habits")');
        // A script's click does nothing.
        await page.evaluate(() => [...document.querySelectorAll('button')]
            .find(button => button.textContent === 'Forget').click());
        assert.deepEqual(await storedHabits(page), entries);
        await page.click('button:text-is("Forget")');
        assert.equal(await storedHabits(page), null);
        assert.equal(await count.textContent(), 'none yet');
        assert.equal(
            await page.isDisabled('button:text-is("Forget typing habits")'),
            true);
        assert.match(
            await page.textContent('[data-section="settings"]'),
            /Typing habits forgotten\./);
        assert.deepEqual(problems, []);
        await close();
      });

  test('Close all counts nothing', async () => {
    // Two questions: one has no Close all.
    const tags = [...TAGS, ['logn_hair', 0, 1]];
    const {page, close} = await openPost(withManager(),
        [KOG_PICK, placed('logn', 'logn_hair')], tags,
        ['tatara_kogasa', 'logn_hair']);
    await page.waitForSelector('.mtf-card >> nth=1');
    await page.click('.mtf-close-all');
    await page.waitForTimeout(300);
    assert.equal(await storedHabits(page), null);
    await close();
  });

  test('a typo card closed while a fix is typed counts nothing', async () => {
    const tags = [['1girl', 0, 7000000], ['logn_hair', 0, 1],
      ['solo', 0, 5000000]];
    const {page, close} = await openPost(withManager(),
        [placed('logn', 'logn_hair')], tags, ['logn_hair']);
    await page.waitForSelector('.mtf-card[data-step="ask"]');
    await press(page, 'Fix…');
    await page.waitForSelector('.mtf-card[data-step="input"]');
    await page.click('.mtf-close');
    await page.waitForTimeout(300);
    assert.equal(await storedHabits(page), null);
    await close();
  });

  /**
   * Sends a quick edit of a post that puts in `tatara_kogasa` by Tab
   * on `kog`.
   *
   * @param {!Object} page
   * @param {number} id
   */
  async function quickPick(page, id) {
    await page.evaluate(id => window.openEdit(id), id);
    await typeAndTab(page, 'kog');
    await page.click('#quick-edit-form input[type=submit]');
  }

  /**
   * @return {!Promise<!Object>} A post list in quick edit mode, with the
   *     manager, and the menu for `kog`.
   */
  async function openQuickEdit() {
    const server = listServer({tags: {tatara_kogasa: 30000}});
    const opened = await open('/posts', {
      html: LIST_PAGE,
      dict: NO_LISTS,
      api: server.api,
      ...withManager(),
    });
    await useListMode(opened.page, 'edit');
    await addMenu(opened.page, KOG_MENU);
    return opened;
  }

  test('a quick edit\'s pick that joins an open card counts with it',
      async () => {
        const {page, problems, close} = await openQuickEdit();
        await quickPick(page, 1);
        await page.waitForSelector('.mtf-card');
        await quickPick(page, 2);
        await page.waitForFunction(() => document.querySelector('.mtf-card')
            .textContent.includes('on 2 posts'));
        await press(page, 'Dismiss');
        assert.deepEqual(await storedHabits(page),
            {'kog tatara_kogasa': [2, today(), 1]});
        assert.deepEqual(problems, []);
        await close();
      });

  test('a quick edit\'s pick of a tag answered on the page counts at once',
      async () => {
        const {page, close} = await openQuickEdit();
        await quickPick(page, 1);
        await page.waitForSelector('.mtf-card');
        await press(page, 'Dismiss');
        assert.deepEqual(await storedHabits(page),
            {'kog tatara_kogasa': [1, today(), 1]});
        await quickPick(page, 2);
        await page.waitForFunction(([key, name]) =>
          JSON.parse(sessionStorage.getItem(key))[name].entries[
              'kog tatara_kogasa'][0] === 2, [GM_KEY, HABITS_KEY]);
        assert.equal(await page.locator('.mtf-card').count(), 0);
        await close();
      });

  test('the forget question stays when the settings change elsewhere',
      async () => {
        const {page, close} = await open('/typo_list', {
          dict: NO_LISTS,
          ...withManager({[HABITS_KEY]: {v: 1, prunedDay: 0, entries: {
            'kog kogal': [3, today(), 2],
            // Forgotten at the next save.
            'old tag_a': [9, today() - 90, 1],
          }}}),
        });
        assert.equal(await page.textContent('#mtf-habit-count'), '1 kept');
        await page.click('button:text-is("Forget typing habits")');
        await page.evaluate(key => window.dispatchEvent(
            new StorageEvent('storage', {key})), SETTINGS_KEY);
        assert.equal(
            await page.locator('button:text-is("Forget")').count(), 1);
        await close();
      });

  // --- Slips caught by habit ---

  const UNIFORM = 'hatsuboshi_gakuen_school_uniform';
  const SLIP_TAGS = [
    ['1girl', 0, 7000000], ['batsubyou', 4, 432], ['solo', 0, 5000000],
  ];
  /**
   * @param {!Object<string, !Array<number>>} entries
   * @return {!Object} The manager's storage with these habits.
   */
  const habitsOf = entries => ({[HABITS_KEY]: {
    v: 1, prunedDay: today(), entries,
  }});
  const HATSUB = {[`hatsub ${UNIFORM}`]: [12, today(), 1]};

  test('a slip of a habit asks with the habit\'s tag, asking Danbooru ' +
      'nothing', async () => {
    const {page, asked, problems, close} = await openPost(
        withManager(habitsOf(HATSUB)), [placed('batsub', 'batsubyou')],
        SLIP_TAGS, ['batsubyou']);
    await page.waitForSelector('.mtf-card');
    assert.deepEqual(await cardTexts(page), [
      `batsubyou · typed batsub×→${UNIFORM}DismissDon't ask again`,
    ]);
    assert.deepEqual(asked, []);
    await press(page, 'Dismiss');
    assert.deepEqual(await storedHabits(page), {
      ...HATSUB, 'batsub batsubyou': [1, today(), 1],
    });
    assert.deepEqual(problems, []);
    await close();
  });

  test('a slip card swaps in the habit\'s tag', async () => {
    const {page, asked, close} = await openPost({
      ...withManager(habitsOf(HATSUB)),
      api: (method, url) => method === 'PUT' ? {} :
        url.pathname === '/posts/123.json' ?
          {id: 123, tag_string: `1girl ${UNIFORM} solo`} : undefined,
    }, [placed('batsub', 'batsubyou')], SLIP_TAGS, ['batsubyou']);
    await page.waitForSelector('.mtf-card');
    await page.click(`.mtf-chip:text-is("${UNIFORM}")`);
    await page.waitForFunction(() => document.title === 'post' &&
        !document.querySelector('.mtf-card'));
    assert.deepEqual(asked, [
      'PUT /posts/123.json post%5Bold_tag_string%5D=' +
          `&post%5Btag_string%5D=-batsubyou+${UNIFORM}`,
      '/posts/123.json?only=id,tag_string',
    ]);
    // A fix counts nothing.
    assert.deepEqual(await storedHabits(page), HATSUB);
    await close();
  });

  test('without the habit nothing is asked', async () => {
    const {page, asked, close} = await openPost(withManager(),
        [placed('batsub', 'batsubyou')], SLIP_TAGS, ['batsubyou']);
    await habitsWritten(page);
    assert.equal(await page.locator('.mtf-card').count(), 0);
    assert.deepEqual(asked, []);
    await close();
  });

  test('a trusted pick asks nothing and looks nothing up', async () => {
    const {page, asked, close} = await openPost(withManager(habitsOf({
      'kog tatara_kogasa': [3, today(), 1],
    })));
    await page.waitForFunction(([key, name]) =>
      JSON.parse(sessionStorage.getItem(key))[name].entries[
          'kog tatara_kogasa'][0] === 4, [GM_KEY, HABITS_KEY]);
    assert.equal(await page.locator('.mtf-card').count(), 0);
    assert.deepEqual(asked, []);
    await close();
  });

  test('a quick edit\'s slip is asked about on the post list', async () => {
    const server = listServer({tags: {gatsubi: 2}});
    const {page, problems, close} = await open('/posts', {
      html: LIST_PAGE,
      dict: NO_LISTS,
      api: server.api,
      ...withManager(habitsOf(HATSUB)),
    });
    await useListMode(page, 'edit');
    await addMenu(page, ['gatsubi', 'gatsuby']);
    await page.evaluate(() => window.openEdit(1));
    assert.equal(await typeAndTab(page, 'gatsub'), '1girl solo gatsubi ');
    await page.click('#quick-edit-form input[type=submit]');
    await page.waitForSelector('.mtf-card');
    // The slip's question, not the typo's.
    assert.match(await page.locator('.mtf-card').textContent(),
        new RegExp(`^gatsubi · typed gatsub×→${UNIFORM}Dismiss`));
    assert.equal(await page.locator('.mtf-card').count(), 1);
    assert.deepEqual(problems, []);
    await close();
  });

  test('a slip to a tag of many posts, or of a stale habit, asks nothing',
      async () => {
        const many = SLIP_TAGS.map(([name, category, count]) =>
          [name, category, name === 'batsubyou' ? 1001 : count]);
        const stale = {[`hatsub ${UNIFORM}`]: [12, today() - 90, 1]};
        for (const [habits, tags] of [[HATSUB, many], [stale, SLIP_TAGS]]) {
          const {page, asked, close} = await openPost(
              withManager(habitsOf(habits)),
              [placed('batsub', 'batsubyou')], tags, ['batsubyou']);
          await habitsWritten(page);
          assert.equal(await page.locator('.mtf-card').count(), 0);
          assert.deepEqual(asked, []);
          await close();
        }
      });

  test('a post list reads the habits only for a pick of an added tag',
      async () => {
        const server = listServer({tags: {gatsubi: 2, abcd_tag: 2}});
        const {page, asked, close} = await open('/posts', {
          html: LIST_PAGE,
          dict: NO_LISTS,
          api: server.api,
          ...withManager(habitsOf(HATSUB)),
        });
        await page.evaluate(() => {
          const read = window.GM_getValue;
          window.__habitReads = 0;
          window.GM_getValue = (name, fallback) => {
            if (name === 'mtf:habits') {
              window.__habitReads++;
            }
            return read(name, fallback);
          };
        });
        await useListMode(page, 'edit');
        await addMenu(page, ['solo']);
        await page.evaluate(() => window.openEdit(1));
        // solo is on the post already: its pick adds nothing.
        await typeAndTab(page, 'sol');
        await page.keyboard.type('abcd_tag');
        await page.click('#quick-edit-form input[type=submit]');
        // The batch is asked about once its tags are looked up.
        await page.waitForFunction(() => document.querySelector(
            'article[data-id="1"]').dataset.tags.includes('abcd_tag'));
        while (!asked.some(request => request.startsWith('/tags.json'))) {
          await page.waitForTimeout(50);
        }
        assert.equal(await page.evaluate(() => window.__habitReads), 0);
        await addMenu(page, ['gatsubi', 'gatsuby']);
        await page.evaluate(() => window.openEdit(2));
        await typeAndTab(page, 'gatsub');
        await page.click('#quick-edit-form input[type=submit]');
        await page.waitForFunction(() => window.__habitReads > 0);
        await close();
      });

  // --- The slip lookup ---

  const TRIAL_TAGS = [
    ['1girl', 0, 7000000], ['gakuen_idolmaster', 3, 9000],
    ['hanami_saki', 4, 3000], ['batsubyou', 4, 432], ['solo', 0, 5000000],
  ];
  const TRIAL_ROWS = [
    {name: UNIFORM, post_count: 5350, category: 0},
    {name: 'batsubyou', post_count: 432, category: 4},
    {name: 'natsuba002', post_count: 172, category: 1},
  ];
  const COUNTS_KEY = 'mtf:slip-counts';
  /**
   * @param {!Object<string, number>} counts A count for each pair of
   *     tags asked about (`context tag`); 0 for others.
   * @param {*=} search The search's answer (open's `nearby`, which
   *     answers every `name_regex` search).
   * @return {!Object} open's options: the counts and the search.
   */
  const trialApi = (counts, search = TRIAL_ROWS) => ({
    nearby: search,
    api: (method, url) => url.pathname === '/counts/posts.json' ?
      {counts: {posts: counts[url.searchParams.get('tags')] ?? 0}} :
      undefined,
  });
  const countsAsked = asked =>
    asked.filter(path => path.startsWith('/counts/')).sort();
  /**
   * A pick no card asks about, counted once the save's answers are in:
   * the sign that its lookups were done with.
   */
  const SOLO = placed('solo', 'solo');
  const gmValue = (page, name) => page.evaluate(([key, name]) =>
    JSON.parse(sessionStorage.getItem(key))[name] ?? null, [GM_KEY, name]);

  const SLIP_CARD = `batsubyou · typed batsub×→${UNIFORM}` +
      'DismissDon\'t ask again';

  test('the lookup asks with a pick card', async () => {
    const {page, asked, nearby, problems, close} = await openPost({
      // The test builds' log is deleted.
      ...withManager({'mtf:slip-log': {v: 1, entries: []}}),
      // The picked tag's count has this post in it.
      ...trialApi({[`gakuen_idolmaster ${UNIFORM}`]: 5348,
        'gakuen_idolmaster batsubyou': 1}),
    }, [placed('batsub', 'batsubyou')], TRIAL_TAGS, ['batsubyou']);
    await page.waitForSelector('.mtf-card');
    assert.deepEqual(await cardTexts(page), [SLIP_CARD]);
    assert.equal(nearby.length, 1);
    assert.match(nearby[0], /^\?search\[name_regex\]=\^\(\[ghjnv\]atsub\|/);
    // The picked tag and the 2 others not on the post, with the post's
    // largest copyright; 5,348 is 10 times (0 + 1).
    assert.deepEqual(countsAsked(asked), [
      '/counts/posts.json?tags=gakuen_idolmaster+batsubyou',
      `/counts/posts.json?tags=gakuen_idolmaster+${UNIFORM}`,
      '/counts/posts.json?tags=gakuen_idolmaster+natsuba002',
    ]);
    assert.deepEqual(Object.keys(await gmValue(page, COUNTS_KEY)),
        ['gakuen_idolmaster batsubyou']);
    assert.equal(await gmValue(page, 'mtf:slip-log'), null);
    // No habit yet: the card is open.
    assert.equal(await storedHabits(page), null);
    await page.click('.mtf-card button:text-is("Dismiss")');
    await habitsWritten(page);
    assert.deepEqual(await storedHabits(page),
        {'batsub batsubyou': [1, today(), 1]});
    assert.deepEqual(problems, []);
    await close();
  });

  test('a pair counted in the last 5 minutes is not taken one lower',
      async () => {
        // 9 against 1: the picked tag's 1 is this post, unless Danbooru
        // answered from before it.
        const counts = trialApi({[`gakuen_idolmaster ${UNIFORM}`]: 9,
          'gakuen_idolmaster batsubyou': 1});
        const first = await openPost({...withManager(), ...counts},
            [placed('batsub', 'batsubyou')], TRIAL_TAGS, ['batsubyou']);
        await first.page.waitForSelector('.mtf-card');
        await first.close();
        const before = Date.now() - 60 * 1000;
        const again = await openPost({
          ...withManager({[COUNTS_KEY]: {
            'gakuen_idolmaster batsubyou': before,
            'gakuen_idolmaster old': Date.now() - 6 * 60 * 1000,
          }}),
          ...counts,
        }, [placed('batsub', 'batsubyou'), SOLO], TRIAL_TAGS,
        ['batsubyou', 'solo']);
        await habitsWritten(again.page);
        assert.equal(await again.page.locator('.mtf-card').count(), 0);
        assert.equal(countsAsked(again.asked).length, 3);
        // The pair keeps its first time (Danbooru's cache answered, and
        // lasts no longer for it); the old pair is gone.
        assert.deepEqual(await gmValue(again.page, COUNTS_KEY),
            {'gakuen_idolmaster batsubyou': before});
        await again.close();
      });

  test('a lookup card\'s tag is swapped in, or its pick kept', async () => {
    const options = {
      ...withManager(),
      ...trialApi({[`gakuen_idolmaster ${UNIFORM}`]: 5348}),
    };
    const sent = [];
    const fixed = await openPost({
      ...options,
      api: (method, url, fields) => {
        if (method === 'PUT') {
          sent.push(fields.get('post[tag_string]'));
          return {};
        }
        return url.pathname === '/posts/123.json' ?
          {id: 123, tag_string: `1girl solo ${UNIFORM}`} :
          options.api(method, url);
      },
    }, [placed('batsub', 'batsubyou'), SOLO], TRIAL_TAGS,
    ['batsubyou', 'solo']);
    await fixed.page.waitForSelector('.mtf-card');
    await fixed.page.click(`.mtf-chip:text-is("${UNIFORM}")`);
    await fixed.page.waitForFunction(() => document.title === 'post' &&
        !document.querySelector('.mtf-card'));
    assert.deepEqual(sent, [`-batsubyou ${UNIFORM}`]);
    // The fixed pick is no habit; the other tag's pick is.
    await habitsWritten(fixed.page);
    assert.deepEqual(await storedHabits(fixed.page),
        {'solo solo': [1, today(), 1]});
    await fixed.close();
    // Don't ask again: the pick is kept, and not looked up again.
    const kept = await openPost(options,
        [placed('batsub', 'batsubyou')], TRIAL_TAGS, ['batsubyou']);
    await kept.page.waitForSelector('.mtf-card');
    await kept.page.click('.mtf-card button:text-is("Don\'t ask again")');
    const picks = await kept.page.evaluate(
        key => JSON.parse(localStorage.getItem(key)).picks, STORAGE_KEY);
    assert.deepEqual(Object.keys(picks), ['batsub batsubyou']);
    await habitsWritten(kept.page);
    const searches = kept.nearby.length;
    await kept.reload({kind: 'edit', postId: 123,
      oldTags: TRIAL_TAGS.map(tag => tag[0]).filter(
          tag => tag !== 'batsubyou'),
      explicit: [], picks: [placed('batsub', 'batsubyou')],
      at: Date.now()});
    await kept.page.waitForFunction(([key, name]) => JSON.parse(
        sessionStorage.getItem(key))[name].entries['batsub batsubyou'][0] ===
        2, [GM_KEY, 'mtf:habits']);
    assert.equal(kept.nearby.length, searches);
    assert.equal(await kept.page.locator('.mtf-card').count(), 0);
    await kept.close();
  });

  test('a pick the lookup has no question for counts as a habit; one ' +
      'with no answer does not', async () => {
    // No tag one key off: looked up, fine.
    const none = await openPost({...withManager(), ...trialApi({}, [])},
        [placed('batsub', 'batsubyou')], TRIAL_TAGS, ['batsubyou']);
    await habitsWritten(none.page);
    assert.deepEqual(await storedHabits(none.page),
        {'batsub batsubyou': [1, today(), 1]});
    assert.equal(await none.page.locator('.mtf-card').count(), 0);
    await none.close();
    // The search failed: looked up again the next time. Another pick of
    // the save counts.
    const failed = await openPost({...withManager(), ...trialApi({}, 500)},
        [placed('batsub', 'batsubyou'), SOLO], TRIAL_TAGS,
        ['batsubyou', 'solo']);
    await habitsWritten(failed.page);
    assert.deepEqual(await storedHabits(failed.page),
        {'solo solo': [1, today(), 1]});
    assert.equal(failed.nearby.length, 1);
    await failed.close();
  });

  test('the cards wait 4 seconds for a slow lookup, no longer, and it ' +
      'stops there', async () => {
    const blind = {...placed('natsub', 'natsuberry'), blind: true,
      others: ['natsubi_aya']};
    const started = Date.now();
    const {page, asked, close} = await openPost({
      ...withManager(),
      ...trialApi({}),
      nearbyDelay: 5000,
    }, [blind, SOLO],
    [...TRIAL_TAGS, ['natsuberry', 1, 8]], ['natsuberry', 'solo']);
    // Nothing is counted either while the answer is awaited.
    await page.waitForTimeout(1000);
    assert.equal(await storedHabits(page), null);
    await page.waitForSelector('.mtf-card', {timeout: 6000});
    const waited = Date.now() - started;
    assert.ok(waited > 3900, String(waited));
    // The menu's own tag only: the lookup's answer was not waited for.
    assert.deepEqual(await cardTexts(page), [
      'natsuberry · typed natsub×→natsubi_ayaDismissDon\'t ask again',
    ]);
    // A pick with no answer in time is no habit, its card dismissed or
    // not: it is looked up again.
    await page.click('.mtf-card button:text-is("Dismiss")');
    await habitsWritten(page);
    assert.deepEqual(await storedHabits(page),
        {'solo solo': [1, today(), 1]});
    // The search's late answer sends no count.
    await page.waitForTimeout(Math.max(0, started + 6500 - Date.now()));
    assert.deepEqual(countsAsked(asked), []);
    await close();
  });

  test('left while a lookup is awaited, the picks that wait for none ' +
      'count, once', async () => {
    const {page, problems, close} = await openPost({
      ...withManager(),
      ...trialApi({[`gakuen_idolmaster ${UNIFORM}`]: 5348}),
      nearbyDelay: 1500,
    }, [placed('batsub', 'batsubyou'), SOLO], TRIAL_TAGS,
    ['batsubyou', 'solo']);
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const counted = {'solo solo': [1, today(), 1]};
    assert.deepEqual(await storedHabits(page), counted);
    // The page was not left after all (or came back): the lookup's card
    // comes, and the pick counted is not counted again.
    await page.waitForSelector('.mtf-card');
    assert.deepEqual(await cardTexts(page), [SLIP_CARD]);
    await page.click('.mtf-card button:text-is("Dismiss")');
    await page.waitForFunction(([key, name]) => Object.keys(JSON.parse(
        sessionStorage.getItem(key))[name].entries).length === 2,
    [GM_KEY, HABITS_KEY]);
    assert.deepEqual(await storedHabits(page),
        {...counted, 'batsub batsubyou': [1, today(), 1]});
    assert.deepEqual(problems, []);
    await close();
  });

  test('a failed lookup holds back no other card', async () => {
    const dict = {...NO_LISTS,
      watches: {solo: {to: 'duo', addedAt: 1, at: 1}}};
    const {page, close} = await openPost({
      ...withManager(),
      ...trialApi({}, 500),
      dict,
    }, [placed('batsub', 'batsubyou')],
    [...TRIAL_TAGS, ['sollo', 0, 1]], ['batsubyou', 'solo', 'sollo']);
    await page.waitForFunction(
        () => document.querySelectorAll('.mtf-card').length === 2);
    const texts = await cardTexts(page);
    assert.match(texts[0], /^solo/);
    assert.match(texts[1], /^sollo/);
    await close();
  });

  test('a thin context goes to the next, then to the posts', async () => {
    const {page, asked, close} = await openPost({
      ...withManager(),
      ...trialApi({}),
    }, [placed('batsub', 'batsubyou'), SOLO], TRIAL_TAGS,
    ['batsubyou', 'solo']);
    await habitsWritten(page);
    // Every count under 5: the copyright, then the character; then
    // 5,350 is not 100 times 431. No card, and a habit.
    const counts = countsAsked(asked);
    assert.equal(counts.length, 6);
    assert.deepEqual(
        [...new Set(counts.map(path => path.split(/[=+]/)[1]))],
        ['gakuen_idolmaster', 'hanami_saki']);
    assert.equal(await page.locator('.mtf-card').count(), 0);
    assert.deepEqual(Object.keys(await storedHabits(page)).sort(),
        ['batsub batsubyou', 'solo solo']);
    await close();
  });

  test('a failed search asks nothing more', async () => {
    const {page, asked, nearby, close} = await openPost({
      ...withManager(),
      ...trialApi({}, 500),
    }, [placed('batsub', 'batsubyou'), placed('natsub', 'natsuberry'), SOLO],
    [...TRIAL_TAGS, ['natsuberry', 1, 8]],
    ['batsubyou', 'natsuberry', 'solo']);
    await habitsWritten(page);
    assert.equal(nearby.length, 1);
    assert.deepEqual(countsAsked(asked), []);
    // Neither was answered.
    assert.deepEqual(await storedHabits(page),
        {'solo solo': [1, today(), 1]});
    await close();
  });

  test('the counts stay within the budget, and a later context falls to ' +
      'the posts', async () => {
    const tags = [...TRIAL_TAGS, ['batsubyox', 4, 2], ['batsubyoz', 4, 3],
      ['batsubyoa', 4, 1]];
    const {page, asked, nearby, close} = await openPost({
      ...withManager(),
      ...trialApi({}),
    }, ['batsubyou', 'batsubyox', 'batsubyoz', 'batsubyoa'].map(
        chosen => placed('batsub', chosen)),
    tags, ['batsubyou', 'batsubyox', 'batsubyoz', 'batsubyoa']);
    await page.waitForFunction(
        () => document.querySelectorAll('.mtf-card').length === 2);
    // Smallest first, 3 counts a context: the first pick its copyright
    // and character (6 of 10), the next its copyright only (9), both
    // then by the post counts alone; the rest cannot afford two counts,
    // and are not searched for.
    assert.equal(nearby.length, 2);
    assert.equal(countsAsked(asked).length, 9);
    assert.deepEqual(await cardTexts(page), [
      `batsubyox · typed batsub×→${UNIFORM}natsuba002` +
          'DismissDon\'t ask again',
      `batsubyoa · typed batsub×→${UNIFORM}natsuba002` +
          'DismissDon\'t ask again',
    ]);
    await close();
  });

  test('a pick that cannot afford its first context is not looked up',
      async () => {
        const tags = [...TRIAL_TAGS, ['batsubyoa', 4, 1],
          ['batsubyob', 4, 2]];
        const {page, asked, close} = await openPost({
          ...withManager(),
          ...trialApi({}, [...TRIAL_ROWS,
            {name: 'vatsubx', post_count: 300, category: 0}]),
        }, [placed('batsub', 'batsubyoa'), placed('batsub', 'batsubyob'),
          SOLO], tags, ['batsubyoa', 'batsubyob', 'solo']);
        // The first pick: 4 counts with the copyright, 4 with the
        // character, then the post counts alone. The second has 2 counts
        // left of 4: no card, and no habit yet.
        await page.waitForSelector('.mtf-card');
        await habitsWritten(page);
        assert.equal(countsAsked(asked).length, 8);
        assert.deepEqual((await cardTexts(page)).map(
            text => text.split(' · ')[0]), ['batsubyoa']);
        await page.click('.mtf-card button:text-is("Dismiss")');
        await page.waitForFunction(([key, name]) => Object.keys(JSON.parse(
            sessionStorage.getItem(key))[name].entries).length === 2,
        [GM_KEY, HABITS_KEY]);
        assert.deepEqual(Object.keys(await storedHabits(page)).sort(),
            ['batsub batsubyoa', 'solo solo']);
        await close();
      });

  test('at most 5 searches a save', async () => {
    const chosen = ['batsuba', 'batsubb', 'batsubc', 'batsubd', 'batsube',
      'batsubf'];
    const {page, nearby, close} = await openPost({
      ...withManager(),
      ...trialApi({}, []),
    }, chosen.map(tag => placed('batsub', tag)),
    [...TRIAL_TAGS, ...chosen.map((tag, at) => [tag, 4, at + 1])], chosen);
    await habitsWritten(page);
    assert.equal(nearby.length, 5);
    // The sixth, not looked up, is no habit yet.
    assert.deepEqual(Object.keys(await storedHabits(page)).sort(),
        chosen.slice(0, 5).map(tag => `batsub ${tag}`));
    await close();
  });

  test('a count Danbooru does not give, or refuses, asks nothing and ' +
      'counts no habit', async () => {
    for (const answer of [null, 429]) {
      const {page, close} = await openPost({
        ...withManager(),
        nearby: TRIAL_ROWS,
        api: (method, url) => url.pathname !== '/counts/posts.json' ?
          undefined : answer === null ? {counts: {posts: null}} : answer,
      }, [placed('batsub', 'batsubyou'), SOLO], TRIAL_TAGS,
      ['batsubyou', 'solo']);
      await habitsWritten(page);
      assert.deepEqual(await storedHabits(page),
          {'solo solo': [1, today(), 1]});
      assert.equal(await page.locator('.mtf-card').count(), 0);
      await close();
    }
  });

  test('a blind pick\'s card has the lookup\'s tags first', async () => {
    const blind = {...placed('natsub', 'natsuberry'), blind: true,
      others: ['natsubi_aya']};
    const {page, close} = await openPost({
      ...withManager(),
      ...trialApi({}),
    }, [blind], [...TRIAL_TAGS, ['natsuberry', 1, 8]], ['natsuberry']);
    await page.waitForSelector('.mtf-card');
    // 8 posts, this one among them: 5,350 is 100 times 7.
    assert.deepEqual(await cardTexts(page), [
      `natsuberry · typed natsub×→${UNIFORM}natsubi_aya` +
          'DismissDon\'t ask again',
    ]);
    await close();
  });

  test('a habit slip is not looked up', async () => {
    const {page, asked, nearby, close} = await openPost(
        withManager(habitsOf(HATSUB)),
        [placed('batsub', 'batsubyou')], TRIAL_TAGS, ['batsubyou']);
    await page.waitForSelector('.mtf-card');
    await page.waitForTimeout(300);
    assert.deepEqual([...asked, ...nearby], []);
    await close();
  });

  test('a short text or a trusted pick is not looked up', async () => {
    const {page, asked, nearby, close} = await openPost(withManager(habitsOf({
      'batsub batsubyou': [3, today(), 1],
    })), [placed('bat', 'batsubyou'), placed('batsub', 'batsubyou')],
    TRIAL_TAGS, ['batsubyou']);
    await page.waitForFunction(([key, name]) => JSON.parse(
        sessionStorage.getItem(key))[name].entries['bat batsubyou'],
    [GM_KEY, HABITS_KEY]);
    assert.deepEqual([...asked, ...nearby], []);
    await close();
  });

  test('without the manager\'s storage the lookup asks all the same',
      async () => {
        const {page, nearby, problems, close} = await openPost(
            trialApi({[`gakuen_idolmaster ${UNIFORM}`]: 5348}),
            [placed('batsub', 'batsubyou')], TRIAL_TAGS, ['batsubyou']);
        await page.waitForSelector('.mtf-card');
        assert.deepEqual(await cardTexts(page), [SLIP_CARD]);
        assert.equal(nearby.length, 1);
        assert.deepEqual(problems, []);
        await close();
      });

  // --- Questions held for the post's page opened again ---

  const AWAY = '/posts?page=2';

  test('a pick\'s card asked again counts its pick when dismissed, once',
      async () => {
        const {page, visit, asked, problems, close} =
            await openPost(withManager());
        await page.waitForSelector('.mtf-card');
        const texts = await cardTexts(page);
        assert.match(texts[0], /^tatara_kogasa · typed kog×→kogal/);
        const requests = asked.length;
        await visit(AWAY);
        await visit('/posts/123');
        assert.deepEqual(await cardTexts(page), texts);
        // Nothing is looked up for it again, and no habit counted yet.
        assert.equal(asked.length, requests);
        assert.equal(await storedHabits(page), null);
        await press(page, 'Dismiss');
        await habitsWritten(page);
        assert.deepEqual(await storedHabits(page),
            {'kog tatara_kogasa': [1, today(), 1]});
        await visit(AWAY);
        await visit('/posts/123');
        assert.deepEqual(await cardTexts(page), []);
        assert.deepEqual(await storedHabits(page),
            {'kog tatara_kogasa': [1, today(), 1]});
        assert.deepEqual(problems, []);
        await close();
      });

  test('left before the lookup\'s answer, the questions that wait for ' +
      'none are held', async () => {
    const {page, visit, nearby, problems, close} = await openPost({
      ...withManager(),
      ...trialApi({[`gakuen_idolmaster ${UNIFORM}`]: 5348}),
      nearbyDelay: 1500,
    }, [placed('batsub', 'batsubyou'), SOLO],
    [...TRIAL_TAGS, ['sollo', 0, 1]], ['batsubyou', 'solo', 'sollo']);
    assert.deepEqual(await cardTexts(page), []);
    // Held as the page is left, whether or not the browser lets the
    // page hear that its requests were cut off.
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    assert.deepEqual(
        await page.evaluate(() => Object.values(JSON.parse(
            sessionStorage.getItem('mtf:held')))[0].questions),
        [{kind: 'typo', tag: 'sollo', postCount: 1, picks: []}]);
    await visit(AWAY);
    await visit('/posts/123');
    // The typo waits for no answer. The pick's lookup is not run again:
    // its pick is no habit, so the next save looks it up.
    assert.deepEqual(await cardTexts(page),
        ['sollo · new tag, 1 post×Typo?Fix…Don\'t ask again']);
    assert.equal(
        nearby.filter(path => path.includes('atsub')).length, 1);
    assert.deepEqual(await storedHabits(page),
        {'solo solo': [1, today(), 1]});
    assert.deepEqual(problems, []);
    await close();
  });

  test('answers that come after the page was left ask nothing another ' +
      'copy of the page answered meanwhile', async () => {
    const {page, problems, close} = await openPost({
      ...withManager(),
      ...trialApi({[`gakuen_idolmaster ${UNIFORM}`]: 5348}),
      nearbyDelay: 1500,
    // A text too short to look up: its question waits for no answer.
    }, [placed('batsub', 'batsubyou'), placed('sol', 'sollo')],
    [...TRIAL_TAGS, ['sollo', 0, 1], ['smlie', 0, 1]],
    ['batsubyou', 'sollo', 'smlie']);
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const heldNow = () => page.evaluate(() => JSON.parse(
        sessionStorage.getItem('mtf:held'))['123'].questions
        .map(question => question.tag));
    assert.deepEqual(await heldNow(), ['sollo', 'smlie']);
    // The page went to the back/forward cache; the post's page opened
    // anew asked the two again, and sollo's card was closed there.
    await page.evaluate(() => {
      const held = JSON.parse(sessionStorage.getItem('mtf:held'));
      held['123'].questions = held['123'].questions.filter(
          question => question.tag !== 'sollo');
      sessionStorage.setItem('mtf:held', JSON.stringify(held));
    });
    // Shown again and left again before the answers: not put back.
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    assert.deepEqual(await heldNow(), ['smlie']);
    await page.waitForSelector('.mtf-card');
    assert.deepEqual(
        (await cardTexts(page)).map(text => text.split(' ')[0]),
        ['batsubyou', 'smlie']);
    assert.deepEqual(await heldNow(), ['batsubyou', 'smlie']);
    // Its pick was counted where the card was closed, not here.
    await page.waitForTimeout(1500);
    assert.equal(await storedHabits(page), null);
    assert.deepEqual(problems, []);
    await close();
  });

  test('the typo list says when habits cannot be kept', async () => {
    const {page, close} = await open('/typo_list', {dict: NO_LISTS});
    assert.match(await page.textContent('#mtf-habit-count'),
        /^not kept: the userscript manager's storage cannot be reached$/);
    assert.equal(
        await page.locator('button:text-is("Forget typing habits")').count(),
        0);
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
   * page, which it reaches as `unsafeWindow` (unless `withPage` is
   * false), and with Firefox's `content` whose fetch goes out as the
   * page. The stand-ins count what goes through them; a request the
   * page's fetch is given an object for that the page's JSON did not
   * make is marked.
   *
   * @param {!Object} page
   * @param {{withPage: (boolean|undefined)}=} options
   */
  async function runSandboxed(page, {withPage = true} = {}) {
    const source = fs.readFileSync(SCRIPT_PATH, 'utf8');
    await page.evaluate(([source, withPage]) => {
      window.viaContent = [];
      window.viaPage = [];
      window.viaUnsafe = [];
      const made = new WeakSet();
      const pageJson = {
        parse: text => {
          const value = JSON.parse(text);
          made.add(value);
          return value;
        },
        stringify: JSON.stringify,
      };
      const pageFetch = (url, init) => {
        window.viaPage.push(`${init.method ?? 'GET'} ${url}` +
            (made.has(init) ? '' : ' (not the page\'s object)'));
        return window.fetch(url, init);
      };
      const unsafeWindow = withPage ? new Proxy(window, {
        get(target, name) {
          if (name === 'Danbooru' || name === 'jQuery' || name === 'JSON') {
            window.viaUnsafe.push(String(name));
          }
          if (name === 'JSON') {
            return pageJson;
          }
          if (name === 'fetch') {
            return pageFetch;
          }
          const value = Reflect.get(target, name);
          return typeof value === 'function' && name !== 'Danbooru' &&
              name !== 'jQuery' ? value.bind(target) : value;
        },
      }) : undefined;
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
    }, [source, withPage]);
  }

  for (const [way, withPage] of [
    ['the page\'s window', true],
    ['content', false],
  ]) {
    test(`Danbooru is asked as the page through ${way}`, async () => {
      const fixed = '1girl kogal solo';
      const {page, asked, problems, close} = await open('/posts/123', {
        html: postPage({tags: TAGS}),
        dict: {
          ...DICT,
          watches: {tatara_kogasa: {to: 'kogal', addedAt: 1}},
        },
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
      await runSandboxed(page, {withPage});
      // A change not saved yet keeps the page from reloading.
      await page.fill(
          '#post_tag_string', '1girl solo tatara_kogasa new_one');
      await page.click('.mtf-card button:text-is("kogal")');
      await page.waitForSelector('.mtf-card button:text-is("Reload")');
      const {viaPage, viaContent} = await page.evaluate(
          () => ({viaPage: window.viaPage, viaContent: window.viaContent}));
      assert.deepEqual(withPage ? viaPage : viaContent, [
        'GET https://danbooru.donmai.us/tags.json' +
            '?search%5Bname_space%5D=kogal&only=name%2Ccategory&limit=1000',
        'PUT https://danbooru.donmai.us/posts/123.json',
        'GET https://danbooru.donmai.us/posts/123.json?only=id,tag_string',
      ]);
      assert.deepEqual(withPage ? viaContent : viaPage, []);
      assert.deepEqual(asked.slice(-2), [
        'PUT /posts/123.json post%5Bold_tag_string%5D=' +
            '&post%5Btag_string%5D=-tatara_kogasa+kogal',
        '/posts/123.json?only=id,tag_string',
      ]);
      assert.deepEqual(problems, []);
      await close();
    });
  }

  test('the autocomplete is the page\'s', async () => {
    const {page, problems, close} = await open('/typo_list', {
      dict: {...DICT, typos: {}},
    });
    await page.evaluate(() => {
      // The page as Danbooru sends it, for the script run apart.
      const root = document.querySelector('#a-not-found');
      root.classList.remove('mtf-ready');
      root.replaceChildren();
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
          return args[0] === 'instance' ? null :
            args[0] === 'widget' ? [window.menu] : undefined;
        },
      });
      window.menu = document.createElement('ul');
      jQuery.fn = {autocomplete: true};
      window.jQuery = jQuery;
    });
    await runSandboxed(page);
    await page.waitForSelector('.mtf-page');
    // Not before the input is focused: Danbooru may not have made the
    // autocomplete its own yet.
    assert.deepEqual(await page.evaluate(() => window.attached), []);
    await page.focus('.mtf-add-pair input');
    const attached = await page.evaluate(() => window.attached);
    assert.deepEqual(attached.slice(0, 3), [
      'Typo tag',
      'appendTo mtf-page',
      'position left top|true',
    ]);
    assert.ok((await page.evaluate(() => window.viaUnsafe))
        .includes('JSON'));

    // The menu is no taller than the room under the input, so that it
    // never lies over the input; with little room there it opens above.
    const roomUnder = () => page.evaluate(() => {
      const input = document.querySelector('.mtf-add-pair input');
      const room = Math.floor(
          window.innerHeight - input.getBoundingClientRect().bottom - 8);
      return [window.menu.style.maxHeight, `${room}px`];
    });
    const [max, room] = await roomUnder();
    assert.equal(max, room);
    await page.evaluate(() => {
      const input = document.querySelector('.mtf-add-pair input');
      document.body.style.paddingTop = `${window.innerHeight -
          input.getBoundingClientRect().bottom - 60}px`;
      window.attached.length = 0;
    });
    await page.keyboard.type('k');
    const [maxAbove, roomBelow] = await roomUnder();
    assert.equal(roomBelow, '52px');
    assert.ok(parseInt(maxAbove, 10) > 160, maxAbove);
    assert.deepEqual(await page.evaluate(() => window.attached.slice(-1)),
        ['position left bottom|true']);
    assert.deepEqual(problems, []);
    await close();
  });

  test('a save\'s picks count as habits in the manager\'s storage',
      async () => {
        const {page, problems, close} = await open('/posts/123', {
          html: postPage({tags: TAGS}),
          dict: DICT,
          github: new FakeGitHub(),
          gm: {},
        });
        await page.evaluate(([key, value]) => {
          sessionStorage.setItem(key, JSON.stringify(value));
          document.querySelectorAll('.mtf-toasts, .mtf-menu-layer')
              .forEach(node => node.remove());
        }, [PENDING_KEY, {
          kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
          explicit: [], at: Date.now(), picks: [{
            typed: 'tatara', chosen: 'tatara_kogasa', position: 2,
            blind: false, meant: '', others: [],
          }],
        }]);
        await runSandboxed(page);
        await page.waitForFunction(key =>
          JSON.parse(sessionStorage.getItem(key))['mtf:habits'], GM_KEY);
        const day = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
        assert.deepEqual(
            await page.evaluate(key =>
              JSON.parse(sessionStorage.getItem(key))['mtf:habits'], GM_KEY),
            {v: 1, prunedDay: day,
              entries: {'tatara tatara_kogasa': [1, day, 2]}});
        assert.deepEqual(problems, []);
        await close();
      });
});

describe('post lists', {skip: SKIP}, () => {
  const NO_LISTS = {version: 1, typos: {}, watches: {}, ignored: {},
    picks: {}, removed: NO_REMOVALS};
  const SIMILAR = [
    {name: 'long_hair', post_count: 6481879, is_deprecated: false},
    {name: 'smile', post_count: 3000000, is_deprecated: false},
  ];
  const stored = (page, key) =>
    page.evaluate(key => localStorage.getItem(key), key);
  const cardText = page => page.locator('.mtf-card').first()
      .evaluate(card => card.textContent.replace(/\s+/g, ' '));
  const previewTags = page => page.evaluate(() =>
    [...document.querySelectorAll('.post-preview')]
        .map(preview => preview.dataset.tags));
  // Longer than the wait that groups edits.
  const settle = page => page.waitForTimeout(1900);

  test('the tag scripts are corrected', async () => {
    const {page, reload, close} = await open('/posts', {html: LIST_PAGE});
    await page.evaluate(() => {
      localStorage.setItem('tag-script-1', 'logn_hair smile');
      localStorage.setItem('tag-script-2', '-logn_hair char:logn_hair');
    });
    await reload();
    assert.equal(await stored(page, 'tag-script-1'), 'long_hair smile');
    // A removal and a tag with a category are left as written.
    assert.equal(
        await stored(page, 'tag-script-2'), '-logn_hair char:logn_hair');
    const dict = JSON.parse(await stored(page, STORAGE_KEY));
    assert.equal(dict.typos.logn_hair.uses, 1);

    // What is typed is corrected before Danbooru keeps it.
    await useListMode(page, 'tag-script');
    await page.fill('#tag-script-field', 'cat logn_hair');
    await page.focus('#post_tag_string');
    assert.equal(await stored(page, 'tag-script-1'), 'cat long_hair');
    assert.equal(
        await page.inputValue('#tag-script-field'), 'cat long_hair');

    // A pair added in another tab corrects them too.
    const other = await page.context().newPage();
    await other.goto(`${ORIGIN}/posts/123`);
    await other.evaluate(key => {
      const dict = JSON.parse(localStorage.getItem(key));
      dict.typos.smlie = {to: 'smile', addedAt: 2, uses: 0, lastUsedAt: 0};
      localStorage.setItem('tag-script-3', 'smlie');
      localStorage.setItem(key, JSON.stringify(dict));
    }, STORAGE_KEY);
    await page.waitForFunction(
        () => localStorage.getItem('tag-script-3') === 'smile');
    await close();
  });

  test('a typo the tag script put on many posts is asked about once',
      async () => {
        const server = listServer({tags: {logn_hair: 3}});
        const {page, asked, problems, close} = await open('/posts', {
          html: LIST_PAGE,
          dict: NO_LISTS,
          api: server.api,
          similar: SIMILAR,
        });
        await useListMode(page, 'tag-script');
        await page.evaluate(() => {
          window.notReloaded = true;
          localStorage.setItem('tag-script-1', 'logn_hair');
          [1, 2, 3].forEach(id => window.useScript(id));
        });
        await page.waitForSelector('.mtf-chip');
        assert.equal(await page.locator('.mtf-card').count(), 1);
        assert.match(await cardText(page), /^logn_hair · on 3 posts×/);
        // One lookup for the posts' new tags.
        assert.equal(asked.filter(
            text => text.includes('only=name,post_count,category')).length,
        1);

        // Another post joins the open card.
        await page.evaluate(() => window.useScript(4));
        await page.waitForFunction(() => document.querySelector('.mtf-card')
            .textContent.includes('on 4 posts'));

        // Saving the pair corrects the script.
        await page.click('.mtf-chip:text-is("long_hair")');
        assert.match(await cardText(page), /Fix these 4 posts now\?/);
        await page.waitForFunction(
            () => localStorage.getItem('tag-script-1') === 'long_hair');
        await page.click('.mtf-card button:text-is("Fix now")');
        await page.waitForSelector('.mtf-toasts', {state: 'detached'});
        assert.deepEqual(
            asked.filter(text => text.startsWith('PUT')),
            [1, 2, 3, 4].map(id => `PUT /posts/${id}.json ` +
                'post%5Bold_tag_string%5D=' +
                '&post%5Btag_string%5D=-logn_hair+long_hair'));
        assert.deepEqual(
            await previewTags(page), Array(4).fill('1girl long_hair solo'));
        // The previews' new tags ask nothing, and the page stays.
        await settle(page);
        assert.equal(await page.locator('.mtf-card').count(), 0);
        assert.equal(await page.evaluate(() => window.notReloaded), true);
        assert.deepEqual(problems, []);
        await close();
      });

  test('a watch pair\'s fix changes the tag script first', async () => {
    const server = listServer({fails: {2: [403]}});
    const {page, asked, close} = await open('/posts', {
      html: LIST_PAGE,
      dict: {...NO_LISTS,
        watches: {tatara_kogasa: {to: 'kogal', addedAt: 1, at: 1}}},
      api: server.api,
    });
    await useListMode(page, 'tag-script');
    await page.evaluate(() => {
      localStorage.setItem('tag-script-1', 'tatara_kogasa');
      localStorage.setItem('tag-script-2', 'tatara_kogasa umbrella');
      [1, 2].forEach(id => window.useScript(id));
    });
    await page.waitForSelector('.mtf-chip');
    assert.equal(
        await cardText(page),
        'tatara_kogasa · watch pair · on 2 posts×→kogal' +
            'KeepStop watching');
    await page.click('.mtf-chip:text-is("kogal")');
    await page.waitForSelector('.mtf-card button:text-is("Retry")');
    assert.equal(
        await page.textContent('.mtf-note'),
        'Not fixed on 1 of 2 posts. Danbooru refused the edit (403).');
    assert.equal(await stored(page, 'tag-script-1'), 'kogal');
    // A script kept for later may hold the tag on purpose.
    assert.equal(
        await stored(page, 'tag-script-2'), 'tatara_kogasa umbrella');
    // Retry sends the edit that failed only.
    await page.click('.mtf-card button:text-is("Retry")');
    await page.waitForSelector('.mtf-toasts', {state: 'detached'});
    assert.deepEqual(
        asked.filter(text => text.startsWith('PUT'))
            .map(text => text.split(' ')[1]),
        ['/posts/1.json', '/posts/2.json', '/posts/2.json']);
    assert.deepEqual(server.posts[2], '1girl kogal solo');
    await close();
  });

  test('a post tagged just before the fix is fixed with the others',
      async () => {
        const server = listServer();
        const {page, asked, close} = await open('/posts', {
          html: LIST_PAGE,
          dict: {...NO_LISTS,
            watches: {tatara_kogasa: {to: 'kogal', addedAt: 1, at: 1}}},
          api: server.api,
        });
        await useListMode(page, 'tag-script');
        await page.evaluate(() => {
          localStorage.setItem('tag-script-1', 'tatara_kogasa');
          window.useScript(1);
        });
        await page.waitForSelector('.mtf-chip');
        // Post 2 is not on the card yet when the fix is asked for.
        await page.evaluate(() => window.useScript(2));
        await page.click('.mtf-chip:text-is("kogal")');
        await page.waitForSelector('.mtf-toasts', {state: 'detached'});
        assert.deepEqual(
            asked.filter(text => text.startsWith('PUT'))
                .map(text => text.split(' ')[1]),
            ['/posts/1.json', '/posts/2.json']);
        assert.deepEqual(
            (await previewTags(page)).slice(0, 2),
            Array(2).fill('1girl kogal solo'));
        // Nothing is asked about post 2 afterwards.
        await settle(page);
        assert.equal(await page.locator('.mtf-card').count(), 0);
        await close();
      });

  test('the card comes while the posts are still being tagged',
      async () => {
        const server = listServer({tags: {logn_hair: 4}});
        const {page, close} = await open('/posts', {
          html: LIST_PAGE,
          dict: NO_LISTS,
          api: server.api,
          similar: SIMILAR,
        });
        await useListMode(page, 'tag-script');
        await page.evaluate(() => {
          localStorage.setItem('tag-script-1', 'logn_hair');
          // A post a second: never a pause as long as the wait.
          [1, 2, 3, 4].forEach((id, index) =>
            setTimeout(() => window.useScript(id), index * 1000));
        });
        await page.waitForSelector('.mtf-card');
        assert.doesNotMatch(await cardText(page), /on 4 posts/);
        await page.waitForFunction(() => document.querySelector('.mtf-card')
            .textContent.includes('on 4 posts'));
        assert.equal(await page.locator('.mtf-card').count(), 1);
        await close();
      });

  test('a tag that is no typo is looked up once', async () => {
    const server = listServer({tags: {long_hair: 5000}});
    const {page, asked, close} = await open('/posts', {
      html: LIST_PAGE,
      dict: NO_LISTS,
      api: server.api,
    });
    await useListMode(page, 'tag-script');
    await page.evaluate(() => {
      localStorage.setItem('tag-script-1', 'long_hair');
      window.useScript(1);
    });
    await settle(page);
    await page.evaluate(() => window.useScript(2));
    await settle(page);
    assert.equal(asked.filter(
        text => text.includes('only=name,post_count,category')).length, 1);
    assert.equal(await page.locator('.mtf-card').count(), 0);
    await close();
  });

  test('quick edit asks about what it added; other changes ask nothing',
      async () => {
        const server = listServer({tags: {smlie: 1}});
        const {page, asked, close} = await open('/posts', {
          html: LIST_PAGE,
          dict: NO_LISTS,
          api: server.api,
          similar: SIMILAR,
        });
        await useListMode(page, 'edit');
        // A preview that changes with no quick edit sent: post 2 is not
        // asked about with post 1.
        await page.evaluate(() => document.querySelector('#post_2')
            .setAttribute('data-tags', '1girl smlie solo'));
        await page.evaluate(() => window.openEdit(1));
        await page.fill('#post_tag_string', '1girl solo smlie');
        await page.click('#quick-edit-form input[type=submit]');
        await page.waitForSelector('.mtf-chip');
        assert.equal(await page.locator('.mtf-card').count(), 1);
        assert.match(await cardText(page), /^smlie · new tag, 1 post×/);
        // A post list's questions are not held.
        assert.equal(
            await page.evaluate(() => sessionStorage.getItem('mtf:held')),
            null);
        await page.click('.mtf-chip:text-is("smile")');
        await page.click('.mtf-card button:text-is("Fix now")');
        await page.waitForSelector('.mtf-toasts', {state: 'detached'});
        assert.deepEqual(asked.filter(text => text.startsWith('PUT')), [
          'PUT /posts/1.json post%5Bold_tag_string%5D=' +
              '&post%5Btag_string%5D=-smlie+smile',
        ]);
        assert.equal((await previewTags(page))[0], '1girl smile solo');
        await close();
      });
});

describe('held questions', {skip: SKIP}, () => {
  const HELD_KEY = 'mtf:held';
  const HOLD_MS = 5 * 60 * 1000;
  const AWAY = '/posts?page=2';
  const TAGS = [
    ['1girl', 0, 7000000],
    ['logn_hair', 0, 1],
    ['solo', 0, 5000000],
  ];
  const TYPO_CARD = 'logn_hair · new tag, 1 post×Typo?Fix…Don\'t ask again';
  const NO_LISTS = {version: 1, typos: {}, watches: {}, ignored: {},
    picks: {}, removed: NO_REMOVALS};
  const TYPO = {kind: 'typo', tag: 'logn_hair', postCount: 1, picks: []};

  /**
   * @param {!Object=} options open's, over a post an edit just added
   *     tags to.
   * @param {!Array=} tags
   * @param {!Array<string>=} oldTags The post's tags before the edit.
   * @return {!Promise<!Object>} What open gives.
   */
  const openPost = (options = {}, tags = TAGS, oldTags = ['1girl', 'solo']) =>
    open('/posts/123', {
      html: postPage({tags}),
      pending: {kind: 'edit', postId: 123, oldTags, explicit: [],
        at: Date.now()},
      dict: NO_LISTS,
      ...options,
    });
  const cardTexts = page => page.locator('.mtf-card').evaluateAll(
      cards => cards.map(card => card.textContent.replace(/\s+/g, ' ')));
  /**
   * @param {!Object} page
   * @return {!Promise<?Object>} What the tab holds, as it is stored.
   */
  const held = page => page.evaluate(
      key => JSON.parse(sessionStorage.getItem(key)), HELD_KEY);
  /**
   * @param {!Object} page
   * @param {?Object} value What the tab holds from now on.
   */
  const hold = (page, value) => page.evaluate(([key, value]) => {
    sessionStorage.setItem(key, JSON.stringify(value));
  }, [HELD_KEY, value]);
  /** @param {!Object} opened Leaves the post's page and opens it again. */
  const comeBack = async ({visit}) => {
    await visit(AWAY);
    await visit('/posts/123');
  };

  test('a question not answered is asked again when the post\'s page ' +
      'opens again', async () => {
    const opened = await openPost();
    const {page, visit, asked, problems, close} = opened;
    await page.waitForSelector('.mtf-card');
    assert.deepEqual(await cardTexts(page), [TYPO_CARD]);
    const started = Date.now();
    assert.deepEqual((await held(page))['123'].questions, [TYPO]);
    await visit(AWAY);
    assert.deepEqual(await cardTexts(page), []);
    // The time runs from when the page was left.
    assert.ok((await held(page))['123'].at >= started);
    await visit('/posts/123');
    assert.deepEqual(await cardTexts(page), [TYPO_CARD]);
    // The card looks its similar tags up, as the first did.
    assert.equal(asked.length, 2);
    // And again, each time within the 5 minutes.
    await comeBack(opened);
    assert.deepEqual(await cardTexts(page), [TYPO_CARD]);
    assert.deepEqual(problems, []);
    await close();
  });

  test('an answered question is held no longer, and Close all holds none',
      async () => {
        const tags = [...TAGS, ['sollo', 0, 1], ['smlie', 0, 1]];
        const opened = await openPost({}, tags);
        const {page, close} = opened;
        await page.waitForFunction(
            () => document.querySelectorAll('.mtf-card').length === 3);
        await page.click('.mtf-card[aria-label="Typo? sollo"] .mtf-close');
        assert.deepEqual(
            (await held(page))['123'].questions.map(({tag}) => tag),
            ['logn_hair', 'smlie']);
        await comeBack(opened);
        assert.deepEqual(
            (await cardTexts(page)).map(text => text.split(' ')[0]),
            ['logn_hair', 'smlie']);
        await page.click('.mtf-close-all');
        assert.equal(await held(page), null);
        await comeBack(opened);
        assert.deepEqual(await cardTexts(page), []);
        await close();
      });

  test('the questions of a page open for long are held from when it is ' +
      'left, 5 minutes', async () => {
    const opened = await openPost();
    const {page, visit, close} = opened;
    await page.waitForSelector('.mtf-card');
    const age = async ms => {
      const value = await held(page);
      value['123'].at = Date.now() - ms;
      await hold(page, value);
    };
    // Shown for 10 minutes, then left.
    await age(2 * HOLD_MS);
    await comeBack(opened);
    assert.deepEqual(await cardTexts(page), [TYPO_CARD]);
    await visit(AWAY);
    await age(HOLD_MS - 30 * 1000);
    await visit('/posts/123');
    assert.deepEqual(await cardTexts(page), [TYPO_CARD]);
    // Away for more than 5 minutes: let go for good.
    await visit(AWAY);
    await age(HOLD_MS + 1000);
    await visit('/posts/123');
    assert.deepEqual(await cardTexts(page), []);
    assert.equal(await held(page), null);
    await close();
  });

  test('each kind of card is asked again; what the post or the lists ' +
      'answered meanwhile is not', async () => {
    const uniform = 'hatsuboshi_gakuen_school_uniform';
    const pick = {typed: 'batsub', chosen: 'batsubyou', position: 1,
      blind: false, meant: '', others: []};
    const questions = [
      {kind: 'watch', tag: 'tatara_kogasa', to: 'kogal', picks: []},
      // The pair is watched no longer.
      {kind: 'watch', tag: 'solo', to: 'duo', picks: []},
      // One of its tags is on the post by now.
      {kind: 'pick', tag: 'batsubyou', typed: 'batsub',
        candidates: [uniform, '1girl'], picks: [pick]},
      TYPO,
      // Taken off the post.
      {kind: 'typo', tag: 'sollo', postCount: 1, picks: []},
      // Ignored on the Typo list page.
      {kind: 'typo', tag: 'smlie', postCount: 1, picks: []},
      // No question.
      {kind: 'other', tag: '1girl', picks: []},
    ];
    const {page, reload, asked, problems, close} = await open('/posts/123', {
      html: postPage({tags: [
        ...TAGS, ['tatara_kogasa', 4, 30000], ['batsubyou', 4, 432],
        ['smlie', 0, 1],
      ]}),
      dict: {
        ...NO_LISTS,
        watches: {tatara_kogasa: {to: 'kogal', addedAt: 1, at: 1}},
        ignored: {smlie: {addedAt: 1}},
      },
    });
    assert.deepEqual(await cardTexts(page), []);
    await hold(page, {
      '123': {at: Date.now(), questions},
      // Another post's: kept as they are.
      '124': {at: Date.now(), questions: [TYPO]},
      // Too old.
      '125': {at: Date.now() - HOLD_MS - 1000, questions: [TYPO]},
    });
    await reload();
    await page.waitForSelector('.mtf-card');
    assert.deepEqual(await cardTexts(page), [
      'tatara_kogasa · watch pair×→kogalKeepStop watching',
      `batsubyou · typed batsub×→${uniform}DismissDon't ask again`,
      TYPO_CARD,
    ]);
    const stored = await held(page);
    assert.deepEqual(Object.keys(stored), ['123', '124']);
    assert.deepEqual(stored['123'].questions, [
      questions[0],
      {...questions[2], candidates: [uniform]},
      TYPO,
    ]);
    assert.deepEqual(stored['124'].questions, [TYPO]);
    // Only the typo's similar tags are asked for.
    assert.equal(asked.length, 1);
    assert.deepEqual(problems, []);
    await close();
  });

  test('a typo whose pair was saved is asked again at its last step',
      async () => {
        const saved = 'logn_hair · new tag, 1 post×Saved: logn_hair → ' +
            'long_hairFix this post now?Fix nowNot now';
        const opened = await openPost({similar: [
          {name: 'long_hair', post_count: 6481879, is_deprecated: false},
        ]});
        const {page, asked, close} = opened;
        await page.click('.mtf-chip:text-is("long_hair")');
        assert.deepEqual(await cardTexts(page), [saved]);
        await comeBack(opened);
        assert.deepEqual(await cardTexts(page), [saved]);
        // Nothing to look up at that step.
        assert.equal(asked.length, 1);
        await page.click('.mtf-card button:text-is("Not now")');
        assert.equal(await held(page), null);
        await comeBack(opened);
        assert.deepEqual(await cardTexts(page), []);
        await close();
      });

  test('a fixed post holds its question no longer', async () => {
    const {page, close} = await openPost({
      similar: [
        {name: 'long_hair', post_count: 6481879, is_deprecated: false},
      ],
      api: (method, url) => method === 'PUT' ? {} :
        url.pathname === '/posts/123.json' ?
          {id: 123, tag_string: '1girl long_hair solo'} : undefined,
    });
    await page.click('.mtf-chip:text-is("long_hair")');
    await page.evaluate(() => {
      window.notReloaded = true;
    });
    await page.click('.mtf-card button:text-is("Fix now")');
    await page.waitForFunction(() => !window.notReloaded);
    assert.equal(await held(page), null);
    await close();
  });

  test('a new save\'s cards come after those asked again, one a tag',
      async () => {
        const tags = [...TAGS, ['sollo', 0, 1]];
        const {page, reload, close} = await open('/posts/123', {
          html: postPage({tags}),
          dict: NO_LISTS,
        });
        await hold(page, {'123': {at: Date.now(), questions: [
          {kind: 'typo', tag: 'sollo', postCount: 1, picks: []},
        ]}});
        // A note that takes every tag for added, as an upload's does.
        await reload({kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
          explicit: [], at: Date.now()});
        await page.waitForFunction(
            () => document.querySelectorAll('.mtf-card').length === 2);
        assert.deepEqual(
            (await cardTexts(page)).map(text => text.split(' ')[0]),
            ['sollo', 'logn_hair']);
        assert.deepEqual(
            (await held(page))['123'].questions.map(({tag}) => tag),
            ['sollo', 'logn_hair']);
        await close();
      });

  test('held questions that cannot be read stop nothing', async () => {
    // A page that holds nothing writes nothing when it is left: the
    // next one reads this.
    const {page, reload, problems, close} = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      dict: NO_LISTS,
    });
    await page.evaluate(key => {
      sessionStorage.setItem(key, '{"123": {"at": "now"');
    }, HELD_KEY);
    await reload({kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
      explicit: [], at: Date.now()});
    await page.waitForSelector('.mtf-card');
    assert.deepEqual(await cardTexts(page), [TYPO_CARD]);
    assert.deepEqual((await held(page))['123'].questions, [TYPO]);
    assert.deepEqual(problems, []);
    await close();
  });
  test('cards that wait their turn are held too', async () => {
    const tags = [...TAGS, ['sollo', 0, 1], ['smlie', 0, 1]];
    const opened = await openPost({}, tags);
    const {page, reload, close} = opened;
    await page.evaluate(key => {
      localStorage.setItem(key, JSON.stringify({questionsShown: 1}));
    }, SETTINGS_KEY);
    await reload({kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
      explicit: [], at: Date.now()});
    await page.waitForSelector('.mtf-card');
    const title = () => page.textContent('.mtf-toasts-title');
    assert.equal(await page.locator('.mtf-card').count(), 1);
    assert.equal(await title(), '3 tags to check');
    await comeBack(opened);
    assert.equal(await page.locator('.mtf-card').count(), 1);
    assert.equal(await title(), '3 tags to check');
    await page.click('.mtf-card .mtf-close');
    await comeBack(opened);
    assert.equal(await title(), '2 tags to check');
    assert.deepEqual(await cardTexts(page),
        ['sollo · new tag, 1 post×Typo?Fix…Don\'t ask again']);
    await close();
  });

  test('a fix that failed keeps its question', async () => {
    const opened = await openPost({
      similar: [
        {name: 'long_hair', post_count: 6481879, is_deprecated: false},
      ],
      api: method => method === 'PUT' ? 500 : undefined,
    });
    const {page, close} = opened;
    await page.click('.mtf-chip:text-is("long_hair")');
    await page.click('.mtf-card button:text-is("Fix now")');
    await page.waitForSelector('.mtf-card button:text-is("Retry")');
    assert.deepEqual((await held(page))['123'].questions, [TYPO]);
    await comeBack(opened);
    assert.deepEqual(await cardTexts(page), [
      'logn_hair · new tag, 1 post×Saved: logn_hair → long_hair' +
          'Fix this post now?Fix nowNot now',
    ]);
    await close();
  });

  test('another post\'s page asks none of them', async () => {
    const {page, reload, close} = await open('/posts/123', {
      html: postPage({tags: TAGS}),
      dict: NO_LISTS,
    });
    await hold(page, {'124': {at: Date.now(), questions: [TYPO]}});
    await reload();
    await page.waitForTimeout(100);
    assert.deepEqual(await cardTexts(page), []);
    assert.deepEqual((await held(page))['124'].questions, [TYPO]);
    await close();
  });

  // The back/forward cache shows a page as it was left: its cards are
  // still drawn, and its script is told with `pageshow`.
  const shownAgain = (page, persisted = true) => page.evaluate(persisted => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted}));
  }, persisted);

  test('a page shown again as it was left drops the cards answered on ' +
      'another copy of it', async () => {
    const tags = [...TAGS, ['sollo', 0, 1], ['smlie', 0, 1]];
    const {page, reload, problems, close} = await openPost({}, tags);
    await page.evaluate(key => {
      localStorage.setItem(key, JSON.stringify({questionsShown: 2}));
    }, SETTINGS_KEY);
    await reload({kind: 'edit', postId: 123, oldTags: ['1girl', 'solo'],
      explicit: [], at: Date.now()});
    await page.waitForFunction(
        () => document.querySelectorAll('.mtf-card').length === 2);
    const names = async () =>
      (await cardTexts(page)).map(text => text.split(' ')[0]);
    assert.deepEqual(await names(), ['logn_hair', 'sollo']);
    await shownAgain(page);
    assert.deepEqual(await names(), ['logn_hair', 'sollo']);
    // Another copy answered the first, and the one that waits here.
    const value = await held(page);
    value['123'].questions = value['123'].questions.filter(
        ({tag}) => tag === 'sollo');
    await hold(page, value);
    // A page shown for the first time is not one shown again.
    await shownAgain(page, false);
    assert.deepEqual(await names(), ['logn_hair', 'sollo']);
    await shownAgain(page);
    assert.deepEqual(await names(), ['sollo']);
    assert.equal(
        await page.textContent('.mtf-toasts-title'), '1 tag to check');
    assert.deepEqual(
        (await held(page))['123'].questions.map(({tag}) => tag), ['sollo']);
    // And the last: the box goes.
    await hold(page, {});
    await shownAgain(page);
    assert.equal(await page.locator('.mtf-toasts').count(), 0);
    assert.equal(await held(page), null);
    assert.deepEqual(problems, []);
    await close();
  });

  test('a page shown again more than 5 minutes after it was left has ' +
      'no cards', async () => {
    const {page, visit, close} = await openPost();
    await page.waitForSelector('.mtf-card');
    const age = async ms => {
      const value = await held(page);
      value['123'].at = Date.now() - ms;
      await hold(page, value);
    };
    await age(HOLD_MS - 30 * 1000);
    await shownAgain(page);
    assert.deepEqual(await cardTexts(page), [TYPO_CARD]);
    await age(HOLD_MS + 1000);
    await shownAgain(page);
    assert.deepEqual(await cardTexts(page), []);
    assert.equal(await held(page), null);
    // And none when the page opens anew.
    await visit(AWAY);
    await visit('/posts/123');
    assert.deepEqual(await cardTexts(page), []);
    await close();
  });

  test('the time also runs from when the tab is hidden', async () => {
    const {page, close} = await openPost();
    await page.waitForSelector('.mtf-card');
    const value = await held(page);
    value['123'].at = Date.now() - 2 * HOLD_MS;
    await hold(page, value);
    const started = Date.now();
    const turn = state => page.evaluate(state => {
      Object.defineProperty(document, 'visibilityState',
          {value: state, configurable: true});
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
    await turn('visible');
    assert.ok((await held(page))['123'].at < started);
    await turn('hidden');
    assert.ok((await held(page))['123'].at >= started);
    await close();
  });
  test('cards whose questions storage did not take stay on a page shown ' +
      'again', async () => {
    const names = ['typo_a', 'typo_b', 'typo_c', 'typo_d', 'typo_e'];
    const {page, reload, close} = await open('/posts/123', {
      html: postPage({tags: ['sollo', ...names].map(name => [name, 0, 1])}),
      dict: NO_LISTS,
    });
    await page.evaluate(key => {
      localStorage.setItem(key, JSON.stringify({questionsShown: 0}));
    }, SETTINGS_KEY);
    // One question is held already: the page follows what is held.
    const before = {kind: 'typo', tag: 'sollo', postCount: 1, picks: []};
    await hold(page, {'123': {at: Date.now(), questions: [before]}});
    // Room for the submit's note, not for five questions more.
    await page.evaluate(() => {
      let size = 16 * 1024 * 1024;
      let fits = 0;
      const set = length => {
        try {
          sessionStorage.setItem('filler', 'x'.repeat(length));
          return true;
        } catch (error) {
          return false;
        }
      };
      while (size - fits > 1) {
        const middle = Math.floor((fits + size) / 2);
        if (set(middle)) {
          fits = middle;
        } else {
          size = middle;
        }
      }
      set(fits - 120);
    });
    await reload({kind: 'edit', postId: 123, oldTags: [], explicit: [],
      at: Date.now()});
    await page.waitForFunction(
        () => document.querySelectorAll('.mtf-card').length === 6);
    assert.deepEqual((await held(page))['123'].questions, [before]);
    // Not found in storage, yet not answered: they stay.
    await shownAgain(page);
    assert.equal(await page.locator('.mtf-card').count(), 6);
    await close();
  });

  test('held questions that cannot be read take no card away',
      async () => {
        const {page, problems, close} = await openPost();
        await page.waitForSelector('.mtf-card');
        await page.evaluate(key => {
          sessionStorage.setItem(key, '{"123": {"at": "now"');
        }, HELD_KEY);
        await shownAgain(page);
        assert.deepEqual(await cardTexts(page), [TYPO_CARD]);
        assert.equal(problems.length, 1);
        assert.match(problems[0], /held questions not checked/);
        await close();
      });

  test('the page reloads when the last question goes that way after a ' +
      'fix', async () => {
    const {page, close} = await openPost({
      similar: [
        {name: 'long_hair', post_count: 6481879, is_deprecated: false},
      ],
      api: (method, url) => method === 'PUT' ? {} :
        url.pathname === '/posts/123.json' ?
          {id: 123, tag_string: '1girl long_hair solo sollo'} : undefined,
    }, [...TAGS, ['sollo', 0, 1]]);
    await page.evaluate(() => {
      window.notReloaded = true;
    });
    const first = '.mtf-card[aria-label="Typo? logn_hair"]';
    await page.click(`${first} .mtf-chip:text-is("long_hair")`);
    await page.click(`${first} button:text-is("Fix now")`);
    // The page stays for the other question.
    await page.waitForSelector(first, {state: 'detached'});
    assert.equal(await page.evaluate(() => window.notReloaded), true);
    assert.deepEqual(
        (await held(page))['123'].questions.map(({tag}) => tag), ['sollo']);
    await hold(page, {});
    await shownAgain(page);
    await page.waitForFunction(() => !window.notReloaded);
    await close();
  });
});

