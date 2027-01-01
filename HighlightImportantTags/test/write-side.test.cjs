/**
 * @fileoverview Checks of marking, unmarking, the uploader's menu and
 * verification, against the fake backend in harness.cjs.
 *
 * Run from the repository root:
 *   node --test --test-concurrency=1 HighlightImportantTags/test/*.test.cjs
 */

const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {openPost, marked, markTags, movedRows, shot} = require('./harness.cjs');

const T = 1_800_000_000;
const UPLOADER = '1';
const ALICE = '20';
const TOKEN = {'hit.token.20': {token: 'tok-1', role: 'user', expires_at: 4e9}};
const UPLOADER_TOKEN = {'hit.token.1': {token: 'tok-1', role: 'user', expires_at: 4e9}};

function state(tags) {
  return {
    post_id: 1,
    limits: {uploader: 3, community: 7},
    tags: tags.map(([tag, slot, user_id]) => ({tag, slot, user_id, created_at: T})),
  };
}

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

/** Clicks the control at the end of a tag's row, in Mark tags. */
async function clickTag(page, tag) {
  await markTags(page);
  await page.hover(`li[data-tag-name="${tag}"]`);
  await page.click(`li[data-tag-name="${tag}"] button.hit-icon`);
  await page.waitForTimeout(80);
}

function writes(page) {
  return page.evaluate(() =>
    window.__backend.calls.filter(c => c.method === 'POST' && c.path === '/v1/posts/1/tags').map(c => c.body),
  );
}

test('a first click asks to verify, sends a DMail to yourself, then marks the tag', async () => {
  const {page, context, dmails, errors} = await openPost(browser, {viewer: ALICE});
  await clickTag(page, 'smile');
  const dialog = page.locator('dialog.hit-dialog');
  assert.equal(await dialog.isVisible(), true);
  await shot(page, 'verify-dialog', 'dialog.hit-dialog');
  await page.click('text=Send the DMail and verify');
  await page.waitForTimeout(300);

  assert.equal(await dialog.count(), 0, 'the dialog closes on success');
  assert.equal(dmails.created.length, 1);
  assert.equal(dmails.created[0].dmail.to_id, 20);
  assert.match(dmails.created[0].dmail.body, /hit-verify:c-123$/);
  assert.deepEqual(dmails.csrf, ['test-csrf']);
  assert.deepEqual(dmails.deleted.map(d => [d.method, d.url.split('/').pop(), d.body]), [
    ['PUT', '900.json', JSON.stringify({dmail: {is_deleted: true}})],
  ]);

  const verify = await page.evaluate(() => window.__backend.calls.find(c => c.path === '/v1/auth/verify').body);
  assert.deepEqual(verify, {challenge: 'c-123', dmail_id: 900, dmail_key: 'key-900'});
  assert.equal((await page.evaluate(() => window.__gm.store['hit.token.20'])).token, 'tok-1');
  assert.deepEqual(await writes(page), [{op: 'add', tag: 'smile', slot: 'community'}]);
  assert.deepEqual((await marked(page)).map(m => m.slice(0, 2)), [['smile', 'community']]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('with a token, a user removes a community mark but cannot touch an uploader mark', async () => {
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    store: TOKEN,
    state: state([
      ['smile', 'community', 30],
      ['cat_ears', 'uploader', 1],
    ]),
  });
  assert.equal(await page.locator('li[data-tag-name="cat_ears"] button').count(), 0);
  await clickTag(page, 'smile');
  assert.deepEqual(await writes(page), [{op: 'remove', tag: 'smile'}]);
  assert.deepEqual((await marked(page)).map(m => m[0]), ['cat_ears']);
  await context.close();
});

test('the uploader marks into an uploader slot while one is free, then for everyone', async () => {
  const {page, context} = await openPost(browser, {
    viewer: UPLOADER,
    store: UPLOADER_TOKEN,
    state: state([
      ['blush', 'uploader', 1],
      ['bow', 'uploader', 1],
    ]),
  });
  assert.equal(
    await page.getAttribute('li[data-tag-name="smile"] button.hit-icon', 'title'),
    'Mark as important (uploader)',
  );
  await clickTag(page, 'smile');
  await clickTag(page, 'solo');
  assert.deepEqual(await writes(page), [
    {op: 'add', tag: 'smile', slot: 'uploader'},
    {op: 'add', tag: 'solo', slot: 'community'},
  ]);
  await context.close();
});

test('the uploader gets a menu on marked tags, with full slots explained', async () => {
  const {page, context} = await openPost(browser, {
    viewer: UPLOADER,
    store: UPLOADER_TOKEN,
    state: state([
      ['blush', 'uploader', 1],
      ['bow', 'uploader', 1],
      ['breasts', 'uploader', 1],
      ['smile', 'community', 30],
    ]),
  });
  await clickTag(page, 'smile');
  const labels = await page.$$eval('.hit-menu button', bs => bs.map(b => [b.textContent, b.disabled]));
  assert.deepEqual(labels, [
    ['Make it an uploader mark', true],
    ['Remove', false],
  ]);
  assert.equal(await page.textContent('.hit-menu .hit-note'), 'Uploader slots are full (3 of 3).');
  const overflow = await page.$$eval('.hit-menu > *', els =>
    els.some(e => e.getBoundingClientRect().right > e.closest('li').getBoundingClientRect().right + 1),
  );
  assert.equal(overflow, false, 'the menu fits in the row');
  await shot(page, 'uploader-menu');

  await clickTag(page, 'blush');
  await page.click('text=Make it a community mark');
  await page.waitForTimeout(80);
  assert.deepEqual(await writes(page), [{op: 'move', tag: 'blush', slot: 'community'}]);
  await context.close();
});

test('community marks whose tag left the post do not fill the community slots', async () => {
  const {page, context} = await openPost(browser, {
    viewer: UPLOADER,
    store: UPLOADER_TOKEN,
    state: state([
      ['blush', 'uploader', 1],
      ...['smile', 'solo', 'bow', 'tail', 'ribbon'].map(tag => [tag, 'community', 30]),
      ['gone_one', 'community', 30],
      ['gone_two', 'community', 30],
    ]),
  });
  await clickTag(page, 'blush');
  const labels = await page.$$eval('.hit-menu button', bs => bs.map(b => [b.textContent, b.disabled]));
  assert.deepEqual(labels, [
    ['Make it a community mark', false],
    ['Remove', false],
  ]);
  assert.equal(await page.locator('.hit-menu .hit-note').count(), 0);
  await context.close();
});

test('with an asleep mark, the uploader can replace it or release it', async () => {
  const {page, context} = await openPost(browser, {
    viewer: UPLOADER,
    store: UPLOADER_TOKEN,
    state: state([
      ['blush', 'uploader', 1],
      ['bow', 'uploader', 1],
      ['gone_from_post', 'uploader', 1],
    ]),
  });
  await clickTag(page, 'smile');
  await page.click('text=Replace gone_from_post (asleep) with this');
  await page.waitForTimeout(80);
  assert.deepEqual(await writes(page), [
    {op: 'add', tag: 'smile', slot: 'uploader', replace: 'gone_from_post'},
  ]);
  assert.equal(await page.locator('.hit-asleep').count(), 0);
  await context.close();

  const again = await openPost(browser, {
    viewer: UPLOADER,
    store: UPLOADER_TOKEN,
    state: state([['gone_from_post', 'uploader', 1]]),
  });
  await again.page.click('.hit-asleep >> text=Release');
  await again.page.waitForTimeout(80);
  assert.deepEqual(await writes(again.page), [{op: 'remove', tag: 'gone_from_post'}]);
  await again.context.close();
});

test('an expired token leads to one new verification, then the write goes through', async () => {
  const {page, context, dmails} = await openPost(browser, {
    viewer: ALICE,
    store: {'hit.token.20': {token: 'old', role: 'user', expires_at: 4e9}},
  });
  await clickTag(page, 'smile');
  assert.equal(await page.locator('dialog.hit-dialog').isVisible(), true);
  assert.equal(await page.evaluate(() => window.__gm.store['hit.token.20']), undefined);
  await page.click('text=Send the DMail and verify');
  await page.waitForTimeout(300);
  assert.equal(dmails.created.length, 1);
  const auths = await page.evaluate(() =>
    window.__backend.calls.filter(c => c.path === '/v1/posts/1/tags').map(c => c.auth),
  );
  assert.deepEqual(auths, ['Bearer old', 'Bearer tok-1']);
  assert.deepEqual((await marked(page)).map(m => m[0]), ['smile']);
  await context.close();
});

test('two writes refused together share one verification', async () => {
  const {page, context, dmails} = await openPost(browser, {
    viewer: ALICE,
    store: {'hit.token.20': {token: 'old', role: 'user', expires_at: 4e9}},
  });
  await page.evaluate(() => {
    window.__backend.delayMs = 400;
  });
  await clickTag(page, 'smile');
  await clickTag(page, 'solo');
  await page.waitForTimeout(600);
  assert.equal(await page.locator('dialog.hit-dialog').count(), 1);
  await page.evaluate(() => {
    window.__backend.delayMs = 5;
  });
  await page.click('text=Send the DMail and verify');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('dialog.hit-dialog').count(), 0);
  assert.equal(dmails.created.length, 1);
  assert.deepEqual((await marked(page)).map(m => m[0]).sort(), ['smile', 'solo']);
  await context.close();
});

test('a late refusal of the old token keeps the new one', async () => {
  const {page, context, dmails} = await openPost(browser, {
    viewer: ALICE,
    store: {'hit.token.20': {token: 'old', role: 'user', expires_at: 4e9}},
  });
  // solo's refusal arrives after smile's verification has stored a new token.
  await page.evaluate(() => {
    window.__backend.delayMs = 2000;
  });
  await clickTag(page, 'solo');
  await page.evaluate(() => {
    window.__backend.delayMs = 5;
  });
  await clickTag(page, 'smile');
  await page.click('text=Send the DMail and verify');
  await page.waitForFunction(() =>
    ['smile', 'solo'].every(tag => {
      const li = document.querySelector(`li[data-tag-name="${tag}"]`);
      return li.classList.contains('hit-community') && !li.classList.contains('hit-busy');
    }),
  );
  assert.equal(await page.locator('dialog.hit-dialog').count(), 0);
  assert.equal(dmails.created.length, 1);
  assert.equal((await page.evaluate(() => window.__gm.store['hit.token.20']))?.token, 'tok-1');
  assert.deepEqual((await marked(page)).map(m => m[0]).sort(), ['smile', 'solo']);
  await context.close();
});

test('a refused write shows the server\'s message and the state it sent', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE, store: TOKEN});
  const full = state([['bow', 'community', 30]]);
  await page.evaluate(s => {
    window.__backend.forced.push({
      route: 'POST /v1/posts/1/tags',
      status: 409,
      body: {error: 'slots_full', message: 'All slots of that kind are taken.', state: s},
    });
  }, full);
  await clickTag(page, 'smile');
  assert.equal(await page.textContent('.hit-toast'), 'All slots of that kind are taken.');
  assert.deepEqual((await marked(page)).map(m => m[0]), ['bow']);
  await shot(page, 'toast', '.hit-toast');

  await page.evaluate(s => {
    window.__backend.forced.push({
      route: 'POST /v1/posts/1/tags',
      status: 429,
      body: {error: 'rate_limited', message: 'Too many changes. Try again later.', limit: 'x', retry_after: 300, state: s},
    });
  }, full);
  await clickTag(page, 'smile');
  assert.equal(await page.textContent('.hit-toast'), 'Too many changes. Try again later. (5 minutes)');
  await context.close();
});

test('a verify answer of the wrong shape stores no token', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE});
  const bad = [
    {ok: true, token: 'tok-1', role: 'user'},
    {ok: true, token: 'tok-1', role: 'user', expires_at: '2099-01-01'},
    {ok: true, token: 'tok-1', role: 'owner', expires_at: 4e9},
  ];
  await page.evaluate(answers => {
    window.__backend.verifyAnswers.push(...answers.map(body => ({status: 200, body})));
  }, bad);
  await clickTag(page, 'smile');
  for (let i = 0; i < bad.length; i++) {
    await page.click('.hit-dialog >> button.button-primary');
    await page.waitForTimeout(300);
    assert.equal(await page.textContent('.hit-dialog .hit-status'), 'The answer could not be read.');
    assert.equal(await page.evaluate(() => window.__gm.store['hit.token.20']), undefined);
  }
  assert.deepEqual(await writes(page), []);
  await context.close();
});

test('a blocked verify answer without a reason shows a plain sentence', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE});
  await page.evaluate(() => {
    window.__backend.verifyAnswers.push({status: 403, body: {error: 'blocked'}});
  });
  await clickTag(page, 'smile');
  await page.click('text=Send the DMail and verify');
  await page.waitForFunction(() => document.querySelector('.hit-dialog .hit-status.hit-error'));
  assert.equal(await page.textContent('.hit-dialog .hit-status'), 'Your account is blocked from marking tags.');
  await context.close();
});

test('a refusal of the wrong shape shows the plain message', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE, store: TOKEN});
  await page.evaluate(() => {
    window.__backend.forced.push(
      {
        route: 'POST /v1/posts/1/tags',
        status: 429,
        body: {error: 'rate_limited', message: 'Too many changes. Try again later.', retry_after: 'soon', state: window.__backend.state},
      },
      {
        route: 'POST /v1/posts/1/tags',
        status: 403,
        body: {error: 'blocked', message: 'Your account is blocked from making changes.', reason: 7, state: window.__backend.state},
      },
    );
  });
  await clickTag(page, 'smile');
  assert.equal(await page.textContent('.hit-toast'), 'Too many changes. Try again later.');
  await clickTag(page, 'smile');
  assert.equal(await page.textContent('.hit-toast'), 'Your account is blocked from making changes.');
  assert.notEqual(await page.locator('#tag-list button.hit-icon').count(), 0);
  await context.close();
});

test('a blocked user loses the buttons and is told why', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE, store: TOKEN});
  await page.evaluate(() => {
    window.__backend.forced.push({
      route: 'POST /v1/posts/1/tags',
      status: 403,
      body: {error: 'blocked', reason: 'Mass removal', expires_at: null, state: window.__backend.state},
    });
  });
  await clickTag(page, 'smile');
  assert.equal(
    await page.textContent('.hit-toast'),
    'Your account is blocked from marking tags (Mass removal), until lifted.',
  );
  assert.equal(await page.locator('#tag-list button.hit-icon').count(), 0);
  await context.close();
});

test('a quick second click on a busy row sends nothing more', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE, store: TOKEN});
  await markTags(page);
  await page.evaluate(() => {
    const b = document.querySelector('li[data-tag-name="smile"] button.hit-icon');
    b.click();
    document.querySelector('li[data-tag-name="smile"] button.hit-icon').click();
  });
  await page.waitForTimeout(100);
  assert.equal((await writes(page)).length, 1);
  await context.close();
});

test('verification retries the same DMail while Danbooru is unreachable', async () => {
  const {page, context, dmails} = await openPost(browser, {viewer: ALICE});
  await page.evaluate(() => {
    window.__backend.verifyAnswers.push({status: 502, body: {error: 'danbooru_unavailable'}});
  });
  await clickTag(page, 'smile');
  await page.click('text=Send the DMail and verify');
  await page.waitForTimeout(2600);
  const verifies = await page.evaluate(() =>
    window.__backend.calls.filter(c => c.path === '/v1/auth/verify').map(c => c.body.dmail_id),
  );
  assert.deepEqual(verifies, [900, 900]);
  assert.equal(dmails.created.length, 1);
  assert.equal(dmails.deleted.length, 1);
  assert.deepEqual(await writes(page), [{op: 'add', tag: 'smile', slot: 'community'}]);
  await context.close();
});

test('Escape during a verification keeps the dialog, and the mark is written', async () => {
  const {page, context, dmails} = await openPost(browser, {viewer: ALICE});
  await clickTag(page, 'smile');
  await page.evaluate(() => {
    window.__backend.delayMs = 500;
  });
  await page.click('text=Send the DMail and verify');
  await page.waitForFunction(() => document.querySelector('.hit-dialog .hit-status')?.textContent === 'Checking the DMail…');
  assert.equal(await page.textContent('.hit-dialog .hit-status'), 'Checking the DMail…');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(50);
  assert.equal(await page.locator('dialog.hit-dialog').count(), 1);
  await page.waitForFunction(() => window.__backend.calls.some(c => c.path === '/v1/posts/1/tags'));
  assert.equal(await page.locator('dialog.hit-dialog').count(), 0);
  assert.equal(dmails.created.length, 1);
  assert.deepEqual(await writes(page), [{op: 'add', tag: 'smile', slot: 'community'}]);
  await context.close();
});

test('a dialog closed by force during a verification still lets the write land', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE});
  await clickTag(page, 'smile');
  await page.evaluate(() => {
    window.__backend.delayMs = 500;
  });
  await page.click('text=Send the DMail and verify');
  await page.waitForFunction(() => document.querySelector('.hit-dialog .hit-status')?.textContent === 'Checking the DMail…');
  await page.evaluate(() => document.querySelector('dialog.hit-dialog').close());
  await page.waitForFunction(() => document.querySelector('li[data-tag-name="smile"]').classList.contains('hit-community'));
  assert.equal(await page.locator('dialog.hit-dialog').count(), 0);
  assert.deepEqual(await writes(page), [{op: 'add', tag: 'smile', slot: 'community'}]);
  assert.deepEqual((await marked(page)).map(m => m[0]), ['smile']);
  await context.close();
});

test('a verification that fails after its dialog was closed says why in a toast', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE});
  await clickTag(page, 'smile');
  await page.evaluate(() => {
    window.__backend.delayMs = 500;
    window.__backend.verifyAnswers.push({status: 400, body: {error: 'challenge_expired'}});
  });
  await page.click('text=Send the DMail and verify');
  await page.waitForFunction(() => document.querySelector('.hit-dialog .hit-status')?.textContent === 'Checking the DMail…');
  await page.evaluate(() => document.querySelector('dialog.hit-dialog').close());
  await page.waitForSelector('.hit-toast');
  assert.equal(await page.textContent('.hit-toast'), 'The code expired before it was checked. Start again.');
  assert.deepEqual(await writes(page), []);
  await context.close();
});

test('a rejected verification says why and still deletes the DMail', async () => {
  const {page, context, dmails} = await openPost(browser, {viewer: ALICE});
  await page.evaluate(() => {
    window.__backend.verifyAnswers.push({
      status: 403,
      body: {error: 'account_too_new', eligible_at: 1_800_604_800},
    });
  });
  await clickTag(page, 'smile');
  await page.click('text=Send the DMail and verify');
  await page.waitForTimeout(300);
  assert.equal(
    await page.textContent('.hit-dialog .hit-status'),
    'Accounts can mark tags seven days after sign-up. Yours can from 2027-01-22.',
  );
  assert.equal(dmails.deleted.length, 1);
  assert.deepEqual(await writes(page), []);
  await page.click('.hit-dialog >> text=Cancel');
  await page.waitForTimeout(80);
  assert.equal(await page.locator('dialog.hit-dialog').count(), 0);
  await context.close();
});

test('a refused DMail stops before the server is asked', async () => {
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    dmailCreate: () => ({status: 403, body: {success: false}}),
  });
  await clickTag(page, 'smile');
  await page.click('text=Send the DMail and verify');
  await page.waitForTimeout(300);
  assert.match(await page.textContent('.hit-dialog .hit-status'), /^Danbooru refused to send the DMail/);
  const verifies = await page.evaluate(() => window.__backend.calls.filter(c => c.path === '/v1/auth/verify'));
  assert.deepEqual(verifies, []);
  await context.close();
});

test('after three verifications in an hour, the dialog only says when to try again', async () => {
  const now = Date.now();
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    store: {'hit.verifyAttempts': [now - 50 * 60e3, now - 20 * 60e3, now - 60e3]},
  });
  await clickTag(page, 'smile');
  assert.equal(
    await page.textContent('.hit-dialog .hit-status'),
    'You have tried several times already. Try again in 10 minutes.',
  );
  assert.equal(await page.locator('text=Send the DMail and verify').count(), 0);
  await context.close();
});

// No screenshots here: any Playwright screenshot ends the phone's (hover: none).
test('on a phone, empty outlines appear only after Mark tags is tapped', async () => {
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    store: TOKEN,
    mobile: true,
    viewport: {width: 390, height: 844},
    state: state([['bow', 'community', 30]]),
  });
  const outline = 'li[data-tag-name="smile"] button.hit-icon';
  const style = sel => page.$eval(sel, e => [getComputedStyle(e).opacity, getComputedStyle(e).pointerEvents]);
  assert.deepEqual(await style(outline), ['0', 'none']);
  assert.equal(await page.$eval('li[data-tag-name="bow"] .hit-icon', e => getComputedStyle(e).opacity), '1');
  assert.equal(await page.textContent('#tag-list .hit-mode'), 'Mark tags');

  await page.tap('#tag-list .hit-mode');
  await page.waitForTimeout(250);
  assert.deepEqual(await style(outline), ['0.6', 'auto']);
  assert.equal(await page.textContent('#tag-list .hit-mode'), 'Done');

  await page.tap(outline);
  await page.waitForTimeout(100);
  assert.deepEqual(await writes(page), [{op: 'add', tag: 'smile', slot: 'community'}]);
  assert.equal(await page.textContent('#tag-list .hit-mode'), 'Done', 'stays on for the next tag');

  await page.tap('#tag-list .hit-mode');
  await page.waitForTimeout(250);
  assert.deepEqual(await style('li[data-tag-name="solo"] button.hit-icon'), ['0', 'none']);
  await context.close();
});

/**
 * Rows whose icon a point at its top, middle or bottom edge does not reach:
 * [tag, the rows reached instead].
 */
function strayIconHits(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('#tag-list li[data-tag-name]')]
      .filter(li => li.querySelector(':scope > button.hit-icon'))
      .map(li => {
        li.scrollIntoView({block: 'center'});
        const r = li.querySelector(':scope > button.hit-icon').getBoundingClientRect();
        const x = r.left + r.width / 2;
        const reached = [r.top + 1, r.top + r.height / 2, r.bottom - 1].map(
          y => document.elementFromPoint(x, y)?.closest('li')?.dataset.tagName ?? null,
        );
        return [li.dataset.tagName, reached.filter(tag => tag !== li.dataset.tagName)];
      })
      .filter(([, stray]) => stray.length > 0),
  );
}

test('on a phone, every part of an icon reaches its own row, not the next one', async () => {
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    store: TOKEN,
    mobile: true,
    viewport: {width: 390, height: 844},
    state: state([['bow', 'community', 30], ['smile', 'community', 30]]),
  });
  await page.tap('#tag-list .hit-mode');
  await page.waitForTimeout(250);
  assert.deepEqual(await strayIconHits(page), []);
  await context.close();
});

test('on a desktop, every part of an icon reaches its own row, not the next one', async () => {
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    store: TOKEN,
    state: state([['bow', 'community', 30], ['smile', 'community', 30]]),
  });
  assert.deepEqual(await strayIconHits(page), []);
  await context.close();
});

test('on a phone, a row left hovered by a tap shows no outline outside Mark tags', async () => {
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    store: TOKEN,
    mobile: true,
    viewport: {width: 390, height: 844},
    state: state([['smile', 'community', 30]]),
  });
  const style = () =>
    page.$eval('li[data-tag-name="smile"] button.hit-icon', e => [getComputedStyle(e).opacity, getComputedStyle(e).pointerEvents]);
  await page.tap('#tag-list .hit-mode');
  await page.waitForTimeout(250);
  await page.tap('li[data-tag-name="smile"] button.hit-icon');
  await page.waitForTimeout(150);
  assert.deepEqual(await writes(page), [{op: 'remove', tag: 'smile'}]);
  assert.deepEqual(await style(), ['0.6', 'auto']);
  await page.tap('#tag-list .hit-mode');
  await page.waitForTimeout(250);
  // A touch leaves no :hover in Playwright; on a phone the tapped row keeps it.
  await page.hover('li[data-tag-name="smile"]');
  await page.waitForTimeout(250);
  assert.equal(await page.$eval('li[data-tag-name="smile"]', li => li.matches(':hover')), true);
  assert.deepEqual(await style(), ['0', 'none']);
  await context.close();
});

const MARK_TAGS_HINT = 'To change marks, turn on "Mark tags" at the top of the tag list.';

/** Taps a row's icon on a phone. */
async function tapIcon(page, tag) {
  await page.tap(`li[data-tag-name="${tag}"] button.hit-icon`);
  await page.waitForTimeout(150);
}

test('on a phone, a marked icon acts only in Mark tags', async () => {
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    store: TOKEN,
    mobile: true,
    viewport: {width: 390, height: 844},
    state: state([['smile', 'community', 30]]),
  });
  const icon = 'li[data-tag-name="smile"] .hit-icon';
  assert.equal(await page.$eval(icon, e => getComputedStyle(e).opacity), '1', 'still shown');
  await tapIcon(page, 'smile');
  assert.deepEqual(await writes(page), []);
  assert.deepEqual((await marked(page)).map(m => m[0]), ['smile']);
  assert.equal(await page.textContent('.hit-toast'), MARK_TAGS_HINT);

  await page.evaluate(() => document.querySelector('.hit-toast').remove());
  await page.tap('#tag-list .hit-mode');
  await page.waitForTimeout(250);
  await tapIcon(page, 'smile');
  assert.deepEqual(await writes(page), [{op: 'remove', tag: 'smile'}]);
  assert.deepEqual(await marked(page), []);
  assert.equal(await page.locator('.hit-toast').count(), 0);
  await context.close();
});

test('on a phone, the uploader opens a mark menu only in Mark tags', async () => {
  const {page, context} = await openPost(browser, {
    viewer: UPLOADER,
    store: UPLOADER_TOKEN,
    mobile: true,
    viewport: {width: 390, height: 844},
    state: state([['blush', 'uploader', 1]]),
  });
  await tapIcon(page, 'blush');
  assert.equal(await page.locator('.hit-menu').count(), 0);
  assert.deepEqual(await writes(page), []);
  assert.deepEqual((await marked(page)).map(m => m[0]), ['blush']);
  assert.equal(await page.textContent('.hit-toast'), MARK_TAGS_HINT);

  await page.evaluate(() => document.querySelector('.hit-toast').remove());
  await page.tap('#tag-list .hit-mode');
  await page.waitForTimeout(250);
  await tapIcon(page, 'blush');
  assert.equal(await page.locator('.hit-menu').count(), 1);
  assert.equal(await page.locator('.hit-toast').count(), 0);
  await context.close();
});

/** Opacity and visibility of a row's icon. */
function look(page, tag) {
  return page.$eval(`li[data-tag-name="${tag}"] .hit-icon`, e => [getComputedStyle(e).opacity, getComputedStyle(e).visibility]);
}

test('on a desktop, a click marks or unmarks only in Mark tags', async () => {
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    store: TOKEN,
    state: state([['smile', 'community', 30]]),
  });
  await shot(page, 'desktop-mark-tags-off');
  // Off: hovering shows no outline, and the star only says what to do.
  await page.hover('li[data-tag-name="solo"]');
  await page.waitForTimeout(250);
  assert.equal((await look(page, 'solo'))[1], 'hidden');
  const at = await page.locator('li[data-tag-name="solo"] .hit-icon').boundingBox();
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  assert.doesNotMatch(await page.getAttribute('li[data-tag-name="smile"] .hit-icon', 'title'), /click/);
  await page.click('li[data-tag-name="smile"] button.hit-icon');
  await page.waitForTimeout(150);
  assert.deepEqual(await writes(page), []);
  assert.equal(await page.textContent('.hit-toast'), MARK_TAGS_HINT);
  await page.evaluate(() => document.querySelector('.hit-toast').remove());

  await markTags(page);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(250);
  assert.deepEqual(await look(page, 'solo'), ['0.6', 'visible']);
  assert.deepEqual(await movedRows(page), []);
  await page.hover('li[data-tag-name="solo"]');
  await page.waitForTimeout(250);
  assert.deepEqual(await look(page, 'solo'), ['1', 'visible']);
  await shot(page, 'desktop-mark-tags-on');
  await clickTag(page, 'solo');
  assert.match(await page.getAttribute('li[data-tag-name="smile"] .hit-icon', 'title'), /click to remove/);
  await clickTag(page, 'smile');
  assert.deepEqual(await writes(page), [
    {op: 'add', tag: 'solo', slot: 'community'},
    {op: 'remove', tag: 'smile'},
  ]);
  assert.equal(await page.locator('.hit-toast').count(), 0);

  await page.click('#tag-list .hit-mode');
  await page.waitForTimeout(250);
  assert.deepEqual(await look(page, 'smile'), ['0', 'hidden']);
  await context.close();
});

test('off Mark tags, the keyboard does not reach an empty outline', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE, store: TOKEN});
  const isFocused = () =>
    page.$eval('li[data-tag-name="smile"] button.hit-icon', b => {
      b.focus();
      return document.activeElement === b;
    });
  assert.equal(await isFocused(), false);
  await markTags(page);
  assert.equal(await isFocused(), true);
  await context.close();
});

test('the Mark tags switch moves when its heading is hidden or removed', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE, store: TOKEN});
  const host = () =>
    page.$eval('#tag-list .hit-mode', e => [e.offsetParent !== null, e.closest('h3').childNodes[0].textContent.trim()]);
  const first = await host();
  assert.equal(first[0], true);
  // As GroupingTags does in its view by group: its own heading, then hidden ones.
  await page.evaluate(() => {
    const own = document.createElement('h3');
    own.id = 'own';
    own.textContent = 'Ungrouped';
    document.querySelector('#tag-list h3').before(own);
    document.head.insertAdjacentHTML('beforeend', '<style>.off { display: none !important; }</style>');
    document.querySelectorAll('#tag-list h3:not(#own)').forEach(h => h.classList.add('off'));
  });
  await page.waitForTimeout(100);
  assert.deepEqual(await host(), [true, 'Ungrouped']);
  await markTags(page);
  await page.evaluate(() => {
    document.querySelectorAll('#tag-list h3.off').forEach(h => h.classList.remove('off'));
    document.getElementById('own').remove();
  });
  await page.waitForTimeout(100);
  assert.deepEqual(await host(), first);
  assert.equal(await page.locator('#tag-list .hit-mode').count(), 1);
  assert.equal(await page.textContent('#tag-list .hit-mode'), 'Done', 'still on');
  await context.close();
});

/**
 * The dashed line before a row's icon: where it starts and ends against the
 * tag's first line and the icon, and what a tap on its middle reaches.
 */
function leader(page, tag) {
  return page.$eval(`li[data-tag-name="${tag}"]`, li => {
    const icon = li.querySelector(':scope > .hit-icon');
    const after = getComputedStyle(icon, '::after');
    const width = parseFloat(after.width);
    const drawn = after.content !== 'none' && width > 0 && parseFloat(after.height) > 0 && /svg/.test(after.maskImage);
    if (!drawn) return null;
    const box = icon.getBoundingClientRect();
    const end = box.right - parseFloat(after.right);
    const start = end - width;
    const range = document.createRange();
    range.selectNodeContents(li.querySelector('a.search-tag').parentElement);
    const rects = [...range.getClientRects()].filter(r => r.width > 0);
    const top = Math.min(...rects.map(r => r.top));
    const textEnd = Math.max(...rects.filter(r => r.top < top + 4).map(r => r.right));
    const y = box.top + box.height / 2;
    return {
      afterText: Math.round(start - textEnd),
      beforeIcon: Math.round(box.left - end),
      tapReachesButton: Boolean(document.elementFromPoint((start + end) / 2, y)?.closest('button')),
      shown: getComputedStyle(icon).opacity !== '0',
    };
  });
}

test('on a phone in Mark tags, a dashed line joins each empty outline to its tag', async () => {
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    store: TOKEN,
    mobile: true,
    viewport: {width: 390, height: 844},
    state: state([['bow', 'community', 30]]),
  });
  const joined = {afterText: 4, beforeIcon: 4, tapReachesButton: false, shown: true};
  // A marked row's colour already joins it; an outline is hidden until Mark tags.
  assert.equal(await leader(page, 'bow'), null);
  assert.equal((await leader(page, 'smile'))?.shown ?? false, false);
  await page.tap('#tag-list .hit-mode');
  await page.waitForTimeout(250);
  assert.deepEqual(await leader(page, 'smile'), joined);
  assert.equal(await leader(page, 'bow'), null);

  // Narrower, until one tag just fits: the lines follow, and that row,
  // whose text now reaches its icon, has none.
  await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    const text = document.querySelector('li[data-tag-name="striped_background"] a.search-tag').parentElement;
    const range = document.createRange();
    range.selectNodeContents(text);
    const end = Math.max(...[...range.getClientRects()].map(r => r.right));
    const width = Math.ceil(end - sidebar.getBoundingClientRect().left) + 4;
    Object.assign(sidebar.style, {width: `${width}px`, minWidth: `${width}px`, maxWidth: `${width}px`});
    window.dispatchEvent(new Event('resize'));
  });
  await page.waitForTimeout(300);
  assert.deepEqual(await leader(page, 'smile'), joined);
  assert.equal(await page.$eval('li[data-tag-name="striped_background"]', li => li.classList.contains('hit-tight')), true);
  assert.equal(await leader(page, 'striped_background'), null);
  await context.close();
});

/** A row's tint: the inset shadow laid over it, or 'none'. */
function tint(page, tag) {
  return page.$eval(`li[data-tag-name="${tag}"]`, li => getComputedStyle(li).boxShadow);
}

test('a tapped row is tinted from the press until the server answers', async () => {
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    store: TOKEN,
    mobile: true,
    viewport: {width: 390, height: 844},
    state: state([['bow', 'community', 30]]),
  });
  await page.tap('#tag-list .hit-mode');
  await page.waitForTimeout(250);
  await page.evaluate(() => {
    window.__backend.delayMs = 600;
  });
  assert.equal(await tint(page, 'smile'), 'none');
  const at = await page.$eval('li[data-tag-name="smile"] button.hit-icon', b => {
    b.scrollIntoView({block: 'center'});
    const r = b.getBoundingClientRect();
    return {x: r.left + r.width / 2, y: r.top + r.height / 2};
  });
  // Pressed: the row shows before the finger lifts.
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  assert.notEqual(await tint(page, 'smile'), 'none');
  assert.equal(await tint(page, 'solo'), 'none');
  // Let go: the row stays tinted while the server is asked, and only it.
  await page.mouse.up();
  await page.waitForTimeout(150);
  assert.notEqual(await tint(page, 'smile'), 'none');
  assert.equal(await tint(page, 'solo'), 'none');
  assert.deepEqual(await writes(page), [{op: 'add', tag: 'smile', slot: 'community'}]);
  await page.waitForTimeout(700);
  assert.equal(await tint(page, 'smile'), 'none');
  assert.equal(await page.$eval('li[data-tag-name="smile"]', li => li.classList.contains('hit-community')), true);
  await context.close();
});

test('on a desktop, no dashed line is drawn', async () => {
  const {page, context} = await openPost(browser, {
    viewer: ALICE,
    store: TOKEN,
    state: state([['bow', 'community', 30]]),
  });
  await markTags(page);
  assert.equal(await leader(page, 'bow'), null);
  assert.equal(await leader(page, 'smile'), null);
  await context.close();
});

test('writes wait longer than reads, and no request carries cookies', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE, store: TOKEN});
  await clickTag(page, 'smile');
  const calls = await page.evaluate(() => window.__backend.calls.map(c => [c.method, c.timeout, c.anonymous]));
  assert.deepEqual(calls, [
    ['GET', 8000, true],
    ['POST', 20000, true],
  ]);
  await context.close();
});

test('after a write with no answer, the marks are read again', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE, store: TOKEN});
  await page.evaluate(s => {
    // The change went through; only its answer was lost.
    window.__backend.state = s;
    window.__backend.forced.push({route: 'POST /v1/posts/1/tags', timeout: true});
  }, state([['smile', 'community', 20]]));
  await clickTag(page, 'smile');
  await page.waitForTimeout(100);
  assert.deepEqual((await marked(page)).map(m => m[0]), ['smile']);
  assert.equal(
    await page.textContent('.hit-toast'),
    'The server did not answer in time. The marks shown are as it has them now.',
  );
  const reads = await page.evaluate(() => window.__backend.calls.filter(c => c.method === 'GET').length);
  assert.equal(reads, 2);
  await context.close();
});

test('the dialog says where the DMail goes, and its deletion outlives the page', async () => {
  const {page, context, dmails} = await openPost(browser, {viewer: ALICE});
  await page.evaluate(() => {
    const original = window.fetch;
    window.__fetches = [];
    window.fetch = (url, init) => {
      window.__fetches.push([String(url).split('/').pop(), init?.method, init?.keepalive === true]);
      return original(url, init);
    };
  });
  await clickTag(page, 'smile');
  const text = await page.textContent('dialog.hit-dialog');
  assert.match(text, /moves it to your deleted DMails/);
  assert.match(text, /Danbooru also emails you a copy/);
  await page.click('text=Send the DMail and verify');
  await page.waitForTimeout(300);
  assert.match(dmails.created[0].dmail.body, /moved to your deleted DMails right after the check/);
  assert.deepEqual(await page.evaluate(() => window.__fetches), [
    ['dmails.json', 'POST', false],
    ['900.json', 'PUT', true],
  ]);
  await context.close();
});

test('a code of the wrong form is never put into a DMail', async () => {
  const {page, context, dmails} = await openPost(browser, {viewer: ALICE});
  await page.evaluate(() => {
    window.__backend.forced.push({route: 'POST /v1/auth/challenge', status: 200, body: {challenge: 'c-1\n<b>x</b>'}});
  });
  await clickTag(page, 'smile');
  await page.click('text=Send the DMail and verify');
  await page.waitForTimeout(300);
  assert.equal(dmails.created.length, 0);
  assert.equal(await page.textContent('.hit-dialog .hit-status'), 'The code was not valid. Start again.');
  await context.close();
});

test('a date of the wrong form in an answer still leaves the dialog usable', async () => {
  const {page, context} = await openPost(browser, {viewer: ALICE});
  await page.evaluate(() => {
    window.__backend.verifyAnswers.push({status: 403, body: {error: 'account_too_new', eligible_at: 'soon'}});
  });
  await clickTag(page, 'smile');
  await page.click('text=Send the DMail and verify');
  await page.waitForTimeout(300);
  assert.equal(
    await page.textContent('.hit-dialog .hit-status'),
    'Accounts can mark tags seven days after sign-up.',
  );
  assert.equal(await page.locator('.hit-dialog >> text=Cancel').isDisabled(), false);
  await context.close();
});

test('a click made by another script does not start a verification', async () => {
  const {page, context, dmails} = await openPost(browser, {viewer: ALICE});
  await clickTag(page, 'smile');
  await page.evaluate(() => {
    [...document.querySelectorAll('.hit-dialog button')].find(b => b.textContent === 'Send the DMail and verify').click();
  });
  await page.waitForTimeout(300);
  assert.equal(dmails.created.length, 0);
  await context.close();
});
