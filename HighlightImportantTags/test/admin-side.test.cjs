/**
 * @fileoverview Checks of the post's history window, the admins'
 * block and revert tools, admin removal on the tag list, and the admin page
 * at /important_tags.
 *
 * Run from the repository root:
 *   node --test --test-concurrency=1 HighlightImportantTags/test/*.test.cjs
 */

const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {markTags, openPost, shot} = require('./harness.cjs');

const T = 1_800_000_000;
const ADMIN = '10';
const fresh = () => ({'hit.token.10': {token: 'tok-1', role: 'admin', expires_at: 4e9, verified_at: Date.now()}});
const HISTORY = [
  {user_id: 20, from: T + 100, to: T + 160, added: [{tag: 'smile', slot: 'community'}], removed: [{tag: 'bow', slot: 'community'}], converted: []},
  {user_id: 1, from: T, to: T, added: [], removed: [], converted: [{tag: 'blush', from: 'community', to: 'uploader'}]},
];

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

function withHistory(opts) {
  return openPost(browser, {history: HISTORY, ...opts});
}

function adminCalls(page) {
  return page.evaluate(() =>
    window.__backend.calls.filter(c => c.path.startsWith('/v1/admin/')).map(c => [c.method, c.path, c.body]),
  );
}

test('everyone gets an Important tags link under History that lists the changes', async () => {
  const {page, context, errors} = await withHistory({});
  assert.equal(await page.textContent('#post-history-important-tags'), 'Important tags');
  await page.click('#post-history-important-tags a');
  await page.waitForTimeout(150);
  const items = await page.$$eval('.hit-history-list > li', lis => lis.map(li => li.textContent.replace(/\s+/g, ' ').trim()));
  assert.equal(items.length, 2);
  assert.match(items[0], /^user #20 · .+ – .+smilebow$/);
  assert.match(items[1], /^user #1 · .+blush\(was community\)$/);
  assert.equal(await page.locator('.hit-admin-row').count(), 0, 'no admin tools for others');
  await shot(page, 'history', 'dialog.hit-dialog');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a cleanup in the history is plain text, not a link to user 0', async () => {
  const cleanup = [{user_id: 0, from: T, to: T, added: [], removed: [{tag: 'bow', slot: 'community'}], converted: []}];
  const {page, context} = await openPost(browser, {history: cleanup});
  await page.click('#post-history-important-tags a');
  await page.waitForTimeout(150);
  assert.match(await page.textContent('.hit-history-list .hit-when'), /^cleanup · /);
  assert.equal(await page.locator('.hit-history .hit-when a').count(), 0);
  await context.close();
});

const USERS = [
  {id: 20, name: 'some_user', level_string: 'Gold', is_banned: false, post_upload_count: 5},
  {id: 1, name: 'albert', level_string: 'Admin', is_banned: false, post_upload_count: 9},
];

/** The user links of the history: [text, href, class]. */
function historyUsers(page) {
  return page.$$eval('.hit-history-list .hit-when a', links =>
    links.map(a => [a.textContent, a.getAttribute('href'), a.className]),
  );
}

test('the history shows user names from Danbooru, coloured by level', async () => {
  const {page, context, errors, users} = await withHistory({users: USERS});
  await page.click('#post-history-important-tags a');
  await page.waitForFunction(() => document.querySelector('.hit-history-list .hit-when a')?.textContent === 'some user');
  assert.deepEqual(await historyUsers(page), [
    ['some user', '/users/20', 'user-gold'],
    ['albert', '/users/1', 'user-admin'],
  ]);
  assert.deepEqual(users.asked, [{'search[id]': '20,1', only: 'id,name,level_string', limit: '2'}], 'one request for both');
  await shot(page, 'history-names', 'dialog.hit-dialog');

  // The names are kept for the page: opening the history again asks nothing.
  await page.click('dialog.hit-dialog >> text=Close');
  await page.click('#post-history-important-tags a');
  await page.waitForFunction(() => document.querySelector('.hit-history-list .hit-when a')?.textContent === 'some user');
  assert.equal(users.asked.length, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a user Danbooru does not answer for keeps the id', async () => {
  const {page, context, errors, users} = await withHistory({users: [USERS[1]]});
  await page.click('#post-history-important-tags a');
  await page.waitForFunction(() => document.querySelectorAll('.hit-history-list .hit-when a')[1]?.textContent === 'albert');
  assert.deepEqual(await historyUsers(page), [
    ['user #20', '/users/20', ''],
    ['albert', '/users/1', 'user-admin'],
  ]);
  assert.equal(users.asked.length, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('user names of the wrong shape, or none, leave the ids', async () => {
  const answers = [
    () => ({status: 500, contentType: 'application/json', body: '{}'}),
    () => ({contentType: 'text/html', body: '<html>Just a moment...</html>'}),
    () => ({contentType: 'application/json', body: JSON.stringify({id: 20, name: 'x', level_string: 'Gold'})}),
    () => ({contentType: 'application/json', body: JSON.stringify([{id: 20, name: 7, level_string: 'Gold'}, {id: '1', name: 'albert', level_string: 'Admin'}])}),
    () => ({contentType: 'application/json', body: JSON.stringify([{id: 20, name: '', level_string: 'Gold'}, {id: 1, name: 'albert'}])}),
  ];
  for (const users of answers) {
    const opened = await withHistory({users});
    await opened.page.click('#post-history-important-tags a');
    await opened.page.waitForFunction(() => document.querySelectorAll('.hit-history-list > li').length === 2);
    await opened.page.waitForTimeout(150);
    assert.deepEqual((await historyUsers(opened.page)).map(u => u[0]), ['user #20', 'user #1']);
    assert.equal(opened.users.asked.length, 1);
    assert.deepEqual(opened.errors, []);
    await opened.context.close();
  }
});

test('a user name is shown as text and a strange level adds no class', async () => {
  const odd = [
    {id: 20, name: '<img src=x onerror=alert(1)>__a_b_', level_string: 'Gold" onclick="x'},
    {id: 1, name: 'albert', level_string: 'Admin'},
  ];
  const {page, context, errors} = await withHistory({users: odd});
  await page.click('#post-history-important-tags a');
  await page.waitForFunction(() => document.querySelectorAll('.hit-history-list .hit-when a')[1]?.textContent === 'albert');
  assert.deepEqual((await historyUsers(page))[0], ['<img src=x onerror=alert(1)> a b_', '/users/20', '']);
  assert.equal(await page.locator('.hit-history img').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('times in the history are in English whatever the browser language', async () => {
  const {page, context} = await withHistory({locale: 'ko-KR'});
  await page.click('#post-history-important-tags a');
  await page.waitForFunction(() => document.querySelectorAll('.hit-history-list > li').length === 2);
  const when = await page.$$eval('.hit-history-list .hit-when', rows => rows.map(r => r.textContent));
  const time = String.raw`[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}\s[AP]M`;
  assert.match(when[0], new RegExp(`^user #20 · ${time} – ${time}$`));
  assert.match(when[1], new RegExp(`^user #1 · ${time}$`));
  await context.close();
});

test('tags in the history link to their wiki pages', async () => {
  const history = [{
    user_id: 20, from: T, to: T,
    added: [{tag: 'long_hair', slot: 'community'}, {tag: '2024', slot: 'community'}],
    removed: [{tag: ':3', slot: 'community'}],
    converted: [{tag: 'fate/grand_order', from: 'community', to: 'uploader'}],
  }];
  const {page, context, errors} = await openPost(browser, {history});
  await page.click('#post-history-important-tags a');
  await page.waitForFunction(() => document.querySelectorAll('.hit-history-list .hit-change a').length === 4);
  assert.deepEqual(
    await page.$$eval('.hit-history-list .hit-change a', links => links.map(a => [a.textContent, a.getAttribute('href')])),
    [
      ['long hair', '/wiki_pages/long_hair'],
      ['2024', '/wiki_pages/~2024'],
      [':3', '/wiki_pages/%3A3'],
      ['fate/grand order', '/wiki_pages/fate%2Fgrand_order'],
    ],
  );
  assert.equal(await page.locator('.hit-history-list .hit-change.hit-gone a').count(), 1, 'a removed tag is still struck through');
  assert.deepEqual(errors, []);
  await context.close();
});

test('an empty history says so', async () => {
  const {page, context} = await openPost(browser, {});
  await page.click('#post-history-important-tags a');
  await page.waitForTimeout(150);
  assert.equal(await page.textContent('.hit-history .hit-status'), 'No tags on this post have been marked yet.');
  await context.close();
});

test('an admin blocks a user from the history', async () => {
  const {page, context} = await withHistory({viewer: ADMIN, store: fresh()});
  await page.evaluate(() => {
    window.__backend.admin['POST /v1/admin/blocks'] = {
      status: 200,
      body: {user_id: 20, reason: 'Vandalism', created_by: 10, created_at: 1, expires_at: null},
    };
  });
  await page.click('#post-history-important-tags a');
  await page.waitForTimeout(150);
  assert.equal(await page.$$eval('.hit-admin-row', rows => rows.length), 2);
  await page.click('.hit-history-list > li:first-child >> text=Block…');
  await page.fill('#hit-block-reason-20', 'Vandalism');
  await page.selectOption('#hit-block-days-20', '');
  await page.click('text=Block user #20');
  await page.waitForTimeout(150);
  assert.deepEqual(await adminCalls(page), [['POST', '/v1/admin/blocks', {user_id: 20, reason: 'Vandalism'}]]);
  assert.equal(await page.textContent('.hit-history-list .hit-form .hit-note'), 'Blocked until lifted.');
  await context.close();
});

test('an admin previews a revert, then runs it in pieces', async () => {
  const {page, context} = await withHistory({viewer: ADMIN, store: fresh()});
  const item = (tag, outcome) => ({post_id: 1, tag, from: null, to: null, first_id: 1, last_id: 1, outcome});
  await page.evaluate(([a, b, c]) => {
    window.__backend.admin['POST /v1/admin/reverts'] = [
      {status: 200, body: {dry_run: true, items: [a, b, c], skipped: 1, more: 0}},
      {status: 200, body: {items: [a, b], skipped: 1, remaining: 1, cursor: 5}},
      {status: 200, body: {items: [c], skipped: 1, remaining: 0, cursor: null}},
      {status: 200, body: {items: [c], skipped: 3, remaining: 0, cursor: null}},
    ];
  }, [item('a', 'reverted'), item('b', 'reverted'), item('c', 'slots_full')]);
  await page.click('#post-history-important-tags a');
  await page.waitForTimeout(150);
  await page.click('.hit-history-list > li:first-child >> text=/^Revert since/');
  await page.waitForTimeout(150);
  assert.match(
    await page.textContent('.hit-history-list .hit-form .hit-note'),
    /^3 tags on 1 post\(s\) would go back to how they were before .+; 1 changed by others since are left alone\.$/,
  );
  await page.click('text=Revert user #20');
  await page.waitForTimeout(250);
  assert.equal(
    await page.textContent('.hit-history-list .hit-form .hit-note'),
    'Reverted 2. 1 did not fit their slots any more.',
  );
  const bodies = (await adminCalls(page)).map(c => c[2]);
  assert.deepEqual(bodies, [
    {user_id: 20, since: T + 100, dry_run: true},
    {user_id: 20, since: T + 100, cursor: 0},
    {user_id: 20, since: T + 100, cursor: 5},
    {user_id: 20, since: T + 100, cursor: 0},
  ]);
  await context.close();
});

test('an admin removes another user\'s uploader mark, verifying first when the token is old', async () => {
  const state = {post_id: 1, limits: {uploader: 3, community: 7}, tags: [{tag: 'cat_ears', slot: 'uploader', user_id: 1, created_at: T}]};
  const old = {'hit.token.10': {token: 'tok-1', role: 'admin', expires_at: 4e9, verified_at: Date.now() - 2 * 86400e3}};
  const {page, context, dmails} = await openPost(browser, {viewer: ADMIN, store: old, state});
  await markTags(page);
  await page.hover('li[data-tag-name="cat_ears"]');
  await page.click('li[data-tag-name="cat_ears"] button.hit-icon');
  await page.click('text=Remove (admin)');
  await page.waitForTimeout(100);
  assert.equal(await page.locator('dialog.hit-dialog').isVisible(), true, 'asks to verify again');
  await page.evaluate(() => {
    window.__backend.verifyAnswers.push({
      status: 200,
      body: {ok: true, token: 'tok-1', role: 'admin', expires_at: Math.floor(Date.now() / 1000) + 86400},
    });
  });
  await page.click('text=Send the DMail and verify');
  await page.waitForTimeout(300);
  assert.equal(dmails.created.length, 1);
  const writes = await page.evaluate(() => window.__backend.calls.filter(c => c.path === '/v1/posts/1/tags').map(c => c.body));
  assert.deepEqual(writes, [{op: 'remove', tag: 'cat_ears'}]);
  assert.equal(await page.locator('li.hit-uploader').count(), 0);
  await context.close();
});

test('a cancelled admin verification keeps the old token for marking', async () => {
  const state = {post_id: 1, limits: {uploader: 3, community: 7}, tags: [{tag: 'cat_ears', slot: 'uploader', user_id: 1, created_at: T}]};
  const old = {'hit.token.10': {token: 'tok-1', role: 'admin', expires_at: 4e9, verified_at: Date.now() - 2 * 86400e3}};
  const {page, context} = await openPost(browser, {viewer: ADMIN, store: old, state});
  await markTags(page);
  await page.hover('li[data-tag-name="cat_ears"]');
  await page.click('li[data-tag-name="cat_ears"] button.hit-icon');
  await page.click('text=Remove (admin)');
  await page.waitForTimeout(100);
  await page.click('.hit-dialog >> text=Cancel');
  await page.waitForTimeout(100);
  assert.equal((await page.evaluate(() => window.__gm.store['hit.token.10']))?.token, 'tok-1');

  await page.hover('li[data-tag-name="smile"]');
  await page.click('li[data-tag-name="smile"] button.hit-icon');
  await page.waitForTimeout(100);
  assert.equal(await page.locator('dialog.hit-dialog').count(), 0);
  const writes = await page.evaluate(() => window.__backend.calls.filter(c => c.path === '/v1/posts/1/tags').map(c => c.body));
  assert.deepEqual(writes, [{op: 'add', tag: 'smile', slot: 'community'}]);
  await context.close();
});

test('fresh_token_required asks to verify again without dropping the token', async () => {
  const {page, context} = await openPost(browser, {
    path: '/important_tags',
    viewer: ADMIN,
    store: fresh(),
    admin: {'GET /v1/admin/overview?days=7': OVERVIEW(false)},
  });
  await page.evaluate(() => {
    window.__backend.forced.push({route: 'POST /v1/admin/freeze', status: 401, body: {error: 'fresh_token_required'}});
  });
  await page.click('text=Freeze all changes');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('dialog.hit-dialog').count(), 1);
  await page.click('.hit-dialog >> text=Cancel');
  await page.waitForTimeout(100);
  assert.equal((await page.evaluate(() => window.__gm.store['hit.token.10']))?.token, 'tok-1');
  await context.close();
});

const OVERVIEW = frozen => ({
  status: 200,
  body: {
    days: 7,
    frozen,
    daily: [{day: '2027-01-15', adds: 5, removes: 2, moves: 1, others_removed: 1}],
    auth: [{day: '2027-01-15', outcome: 'ok', n: 3}],
    top_writers: [{user_id: 20, n: 6}],
    top_removers: [{user_id: 21, n: 1}],
    busiest_posts: [{post_id: 1, n: 8}],
    blocks: [{user_id: 22, reason: 'Spam', created_by: 10, created_at: T, expires_at: null}],
  },
});

test('the admin page shows the overview, freezes, unblocks and looks up users', async () => {
  const {page, context, errors} = await openPost(browser, {
    path: '/important_tags',
    viewer: ADMIN,
    store: fresh(),
    users: USERS,
    admin: {
      'GET /v1/admin/overview?days=7': [OVERVIEW(false), OVERVIEW(true), OVERVIEW(true)],
      'POST /v1/admin/freeze': {status: 200, body: {frozen: true}},
      'DELETE /v1/admin/blocks/22': {status: 200, body: {user_id: 22, removed: true}},
      'GET /v1/admin/users/20': {
        status: 200,
        body: {
          user_id: 20,
          counts: {events: 6, events_7d: 6, adds: 5, removes: 1, others_removed: 0},
          recent: [{post_id: 1, tag: 'smile', slot: 'community', action: 'add', cause: 'user', created_at: T}],
          block: null,
        },
      },
    },
  });
  assert.equal(await page.title(), 'Important tags admin | Danbooru');
  // Compare text, never element handles: a failing assert on a handle makes
  // node:test inspect Playwright's object graph and run out of memory.
  assert.doesNotMatch(await page.textContent('#a-not-found'), /Page not found/);
  assert.equal(await page.textContent('#hit-admin h1'), 'Important tags: admin');
  assert.match(await page.textContent('#hit-admin'), /Changes are open\./);
  assert.match(await page.textContent('#hit-admin'), /Spam/);
  await shot(page, 'admin-page', '#hit-admin');

  await page.click('text=Freeze all changes');
  await page.waitForTimeout(150);
  assert.match(await page.textContent('#hit-admin'), /Changes are frozen for everyone\./);

  await page.click('#hit-admin >> text=Unblock');
  await page.waitForTimeout(150);

  await page.fill('#hit-admin-user', '20');
  await page.click('text=Show user');
  await page.waitForTimeout(150);
  assert.match(await page.textContent('#hit-admin'), /6 changes \(6 in 7 days\): 5 adds, 1 removals/);
  await page.waitForFunction(() => [...document.querySelectorAll('#hit-admin a')].some(a => a.textContent === 'some user'));
  assert.equal(await page.locator('#hit-admin a[href="/users/20"].user-gold').count() > 0, true);

  assert.deepEqual((await adminCalls(page)).map(c => `${c[0]} ${c[1]}`), [
    'GET /v1/admin/overview?days=7',
    'POST /v1/admin/freeze',
    'GET /v1/admin/overview?days=7',
    'DELETE /v1/admin/blocks/22',
    'GET /v1/admin/overview?days=7',
    'GET /v1/admin/users/20',
  ]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the admin page turns away other users and logged-out visitors', async () => {
  const user = await openPost(browser, {
    path: '/important_tags',
    viewer: '20',
    store: {'hit.token.20': {token: 'tok-1', role: 'user', expires_at: 4e9}},
  });
  assert.equal(await user.page.textContent('#hit-admin'), 'This page is for Highlight Important Tags admins.');
  await user.context.close();

  const anon = await openPost(browser, {path: '/important_tags'});
  assert.equal(await anon.page.textContent('#hit-admin'), 'Log in to see this page.');
  await anon.context.close();
});

test('the admin page says when the server has not been updated yet', async () => {
  const {page, context} = await openPost(browser, {path: '/important_tags', viewer: ADMIN, store: fresh()});
  assert.match(await page.textContent('#hit-admin'), /The server does not have this yet\. Deploy the latest backend\./);
  await context.close();
});

test('a history of the wrong shape is not drawn', async () => {
  const bad = [{user_id: '../admin', from: T, to: T, added: [], removed: [], converted: []}];
  const {page, context, errors} = await openPost(browser, {history: bad});
  await page.click('#post-history-important-tags a');
  await page.waitForTimeout(150);
  assert.equal(await page.textContent('.hit-history .hit-status'), 'The history could not be loaded. Try again later.');
  assert.equal(await page.locator('.hit-history a').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a revert stops when an answer has no cursor', async () => {
  const {page, context} = await withHistory({viewer: ADMIN, store: fresh()});
  const item = {post_id: 1, tag: 'a', from: null, to: null, first_id: 1, last_id: 1, outcome: 'reverted'};
  await page.evaluate(i => {
    window.__backend.admin['POST /v1/admin/reverts'] = [
      {status: 200, body: {dry_run: true, items: [i], skipped: 0, more: 0}},
      {status: 200, body: {items: [i], skipped: 0, remaining: 1}},
      {status: 200, body: {items: [i], skipped: 0, remaining: 0, cursor: null}},
    ];
  }, item);
  await page.click('#post-history-important-tags a');
  await page.waitForTimeout(150);
  await page.click('.hit-history-list > li:first-child >> text=/^Revert since/');
  await page.waitForTimeout(150);
  await page.click('text=Revert user #20');
  await page.waitForTimeout(200);
  assert.equal((await adminCalls(page)).length, 2);
  assert.equal(
    await page.textContent('.hit-history-list .hit-form .hit-note'),
    'The answer could not be read. Stopped after 1.',
  );
  await context.close();
});

test('admin answers of the wrong shape are not drawn', async () => {
  const broken = OVERVIEW(false);
  broken.body.blocks = 'none';
  const {page, context, errors} = await openPost(browser, {
    path: '/important_tags',
    viewer: ADMIN,
    store: fresh(),
    admin: {
      'GET /v1/admin/overview?days=7': broken,
    },
  });
  assert.match(await page.textContent('#hit-admin'), /The answer could not be read\./);
  assert.deepEqual(errors, []);
  await context.close();

  const second = await openPost(browser, {
    path: '/important_tags',
    viewer: ADMIN,
    store: fresh(),
    admin: {
      'GET /v1/admin/overview?days=7': OVERVIEW(false),
      'GET /v1/admin/users/20': {status: 200, body: {user_id: 20, counts: null, recent: [], block: null}},
    },
  });
  await second.page.fill('#hit-admin-user', '20');
  await second.page.click('text=Show user');
  await second.page.waitForTimeout(150);
  assert.match(await second.page.textContent('#hit-admin'), /The answer could not be read\./);
  assert.deepEqual(second.errors, []);
  await second.context.close();
});

test('admin buttons ignore clicks made by another script', async () => {
  const {page, context} = await openPost(browser, {
    path: '/important_tags',
    viewer: ADMIN,
    store: fresh(),
    admin: {
      'GET /v1/admin/overview?days=7': OVERVIEW(false),
      'DELETE /v1/admin/blocks/22': {status: 200, body: {user_id: 22, removed: true}},
    },
  });
  await page.evaluate(() => {
    [...document.querySelectorAll('#hit-admin button')].find(b => b.textContent === 'Unblock').click();
  });
  await page.waitForTimeout(150);
  assert.deepEqual((await adminCalls(page)).map(c => c[0]), ['GET']);
  await context.close();
});

test('blocking an admin is refused with a plain message', async () => {
  const {page, context} = await openPost(browser, {
    path: '/important_tags',
    viewer: ADMIN,
    store: fresh(),
    admin: {
      'GET /v1/admin/overview?days=7': OVERVIEW(false),
      'GET /v1/admin/users/11': {
        status: 200,
        body: {user_id: 11, counts: {events: 0}, recent: [], block: null},
      },
      'POST /v1/admin/blocks': {status: 400, body: {error: 'cannot_block_admin'}},
    },
  });
  await page.fill('#hit-admin-user', '11');
  await page.click('text=Show user');
  await page.waitForTimeout(150);
  await page.click('#hit-admin >> text=Block…');
  await page.fill('#hit-block-reason-11', 'Test');
  await page.click('text=Block user #11');
  await page.waitForTimeout(150);
  assert.equal(await page.textContent('#hit-admin .hit-form .hit-note'), 'Admins cannot be blocked.');
  await context.close();
});

test('the block form ignores a submit made by another script', async () => {
  const {page, context} = await withHistory({viewer: ADMIN, store: fresh()});
  await page.evaluate(() => {
    window.__backend.admin['POST /v1/admin/blocks'] = {
      status: 200,
      body: {user_id: 20, reason: 'x', created_by: 10, created_at: 1, expires_at: null},
    };
  });
  await page.click('#post-history-important-tags a');
  await page.waitForTimeout(150);
  await page.click('.hit-history-list > li:first-child >> text=Block…');
  await page.fill('#hit-block-reason-20', 'Vandalism');
  await page.evaluate(() => {
    const form = document.querySelector('.hit-history-list .hit-form');
    form.requestSubmit();
    [...form.querySelectorAll('button')].forEach(b => b.click());
  });
  await page.waitForTimeout(150);
  assert.deepEqual(await adminCalls(page), []);
  await page.press('#hit-block-reason-20', 'Enter');
  await page.waitForTimeout(150);
  assert.deepEqual((await adminCalls(page)).map(c => c[1]), ['/v1/admin/blocks']);
  await context.close();
});

test('the user lookup ignores a submit made by another script', async () => {
  const user = {status: 200, body: {user_id: 20, counts: {events: 0}, recent: [], block: null}};
  const {page, context} = await openPost(browser, {
    path: '/important_tags',
    viewer: ADMIN,
    store: fresh(),
    admin: {
      'GET /v1/admin/overview?days=7': OVERVIEW(false),
      'GET /v1/admin/users/20': [user, user],
    },
  });
  await page.fill('#hit-admin-user', '20');
  await page.evaluate(() => {
    const form = document.getElementById('hit-admin-user').form;
    form.requestSubmit();
    [...form.querySelectorAll('button')].forEach(b => b.click());
  });
  await page.waitForTimeout(150);
  const lookups = async () => (await adminCalls(page)).filter(c => c[1] === '/v1/admin/users/20').length;
  assert.equal(await lookups(), 0);
  await page.click('text=Show user');
  await page.waitForTimeout(150);
  assert.equal(await lookups(), 1);
  await page.press('#hit-admin-user', 'Enter');
  await page.waitForTimeout(150);
  assert.equal(await lookups(), 2);
  await context.close();
});

test('a revert tries once more the marks that did not fit', async () => {
  const {page, context} = await withHistory({viewer: ADMIN, store: fresh()});
  const item = outcome => ({post_id: 1, tag: 'a', from: null, to: null, first_id: 1, last_id: 1, outcome});
  await page.evaluate(([full, done]) => {
    window.__backend.admin['POST /v1/admin/reverts'] = [
      {status: 200, body: {dry_run: true, items: [full], skipped: 0, more: 0}},
      {status: 200, body: {items: [full], skipped: 0, remaining: 0, cursor: null}},
      {status: 200, body: {items: [done], skipped: 0, remaining: 0, cursor: null}},
    ];
  }, [item('slots_full'), item('reverted')]);
  await page.click('#post-history-important-tags a');
  await page.waitForTimeout(150);
  await page.click('.hit-history-list > li:first-child >> text=/^Revert since/');
  await page.waitForTimeout(150);
  await page.click('text=Revert user #20');
  await page.waitForTimeout(250);
  assert.deepEqual((await adminCalls(page)).map(c => c[2].cursor ?? 'preview'), ['preview', 0, 0]);
  assert.equal(await page.textContent('.hit-history-list .hit-form .hit-note'), 'Reverted 1.');
  await context.close();
});
