/**
 * The memo band (A1): a saved page's memo at the top of Danbooru's #page
 * (app/views/layouts/default.html.erb, danbooru/danbooru bbd9f40).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, seededDatabase, storedRecords, waitFor} from './harness.mjs';

const PAGE_URL = `${SITE}/posts?tags=touhou`;
const MEMO = 'Check the new uploads\nthen tag the artists';

/**
 * A Danbooru page with `fields` saved before it loads.
 * @param {!Array<!Object>} fields
 * @param {!Object=} options loadScript options.
 */
async function openPage(fields, options = {}) {
  const pfp = loadScript({
    url: PAGE_URL,
    title: 'touhou | Danbooru',
    body: danbooruBody('<div id="c-posts"><p>posts</p></div>'),
    indexedDB: options.indexedDB ?? await seededDatabase(fields),
    ...options,
  });
  await pageReady(pfp);
  return pfp;
}

const band = (pfp) => pfp.$('#pfp-memo-band');
const bandText = (pfp) => band(pfp).querySelector('.pfp-memo-band-text')
    .textContent;
const toggle = (pfp) => band(pfp).querySelector('.pfp-memo-band-toggle');
const action = (pfp, name) =>
  band(pfp).querySelector(`button[aria-label="${name}"]`);

/** Sets a field's value the way typing does. */
function type(pfp, field, value) {
  field.value = value;
  field.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
}

const dialogButton = (pfp, text) => pfp.$$('#pfp-dialog button')
    .find((button) => button.textContent === text);

test('a saved page with a memo shows it first thing in #page', async () => {
  const pfp = await openPage([{url: '/posts?tags=touhou', memo: MEMO}]);
  await waitFor(() => band(pfp));
  assert.equal(pfp.$('#page').firstElementChild, band(pfp));
  assert.equal(band(pfp).getAttribute('role'), 'note');
  assert.ok(band(pfp).querySelector('.pfp-icon-bookmark'));
  assert.equal(bandText(pfp), 'Check the new uploads …',
      'shut, it shows the first line and that more follows');
  assert.equal(toggle(pfp).getAttribute('aria-expanded'), 'false');
  assert.equal(action(pfp, 'Edit memo').textContent, 'Edit');
  assert.equal(action(pfp, 'Hide memo').textContent, 'Hide');
  assert.equal(action(pfp, 'Edit memo').type, 'button');
});

test('no band without a memo, or on a page that is not saved', async () => {
  const empty = await openPage([{url: '/posts?tags=touhou', memo: ''}]);
  const elsewhere = await openPage([{url: '/pools/1', memo: MEMO}]);
  await waitFor(() => empty.$('#nav-favorite-pages-save.pfp-saved'));
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(band(empty), null);
  assert.equal(band(elsewhere), null);
});

test('a one-line memo shows as it is', async () => {
  const pfp = await openPage([{url: '/posts?tags=touhou', memo: 'One line'}]);
  await waitFor(() => band(pfp));
  assert.equal(bandText(pfp), 'One line');
});

test('clicking the band opens the whole memo; again shuts it', async () => {
  const pfp = await openPage([{url: '/posts?tags=touhou', memo: MEMO}]);
  await waitFor(() => band(pfp));
  toggle(pfp).click();
  assert.equal(bandText(pfp), MEMO, 'line breaks kept');
  assert.equal(toggle(pfp).getAttribute('aria-expanded'), 'true');
  assert.ok(band(pfp).classList.contains('pfp-memo-band-open'));
  toggle(pfp).click();
  assert.equal(bandText(pfp), 'Check the new uploads …');
  assert.equal(toggle(pfp).getAttribute('aria-expanded'), 'false');
});

test('Edit opens the page in the save dialog; an update redraws the band',
    async () => {
      const pfp = await openPage([{url: '/posts?tags=touhou', memo: MEMO}]);
      await waitFor(() => band(pfp));
      action(pfp, 'Edit memo').click();
      await waitFor(() => pfp.$('#pfp-dialog'));
      assert.equal(pfp.$('#pfp-dialog-heading').textContent,
          'Edit favorite page');
      assert.equal(pfp.$('textarea[name=memo]').value, MEMO);
      type(pfp, pfp.$('textarea[name=memo]'), 'Only this now');
      dialogButton(pfp, 'Update').click();
      await waitFor(() => !pfp.$('#pfp-dialog') &&
          bandText(pfp) === 'Only this now');

      action(pfp, 'Edit memo').click();
      await waitFor(() => pfp.$('#pfp-dialog'));
      type(pfp, pfp.$('textarea[name=memo]'), '');
      dialogButton(pfp, 'Update').click();
      await waitFor(() => !pfp.$('#pfp-dialog') && band(pfp) === null);
      assert.equal((await storedRecords(pfp))[0].memo, '');
    });

test('removing the page takes the band away', async () => {
  const pfp = await openPage([{url: '/posts?tags=touhou', memo: MEMO}],
      {confirm: true});
  await waitFor(() => band(pfp));
  action(pfp, 'Edit memo').click();
  await waitFor(() => pfp.$('#pfp-dialog'));
  dialogButton(pfp, 'Remove').click();
  await waitFor(() => band(pfp) === null);
  assert.equal(pfp.dialogs.length, 1, 'asked first');
  assert.notEqual((await storedRecords(pfp))[0].deletedAt, null);
});

test('Hide puts the band away until the next page load', async () => {
  const pfp = await openPage([{url: '/posts?tags=touhou', memo: MEMO}]);
  await waitFor(() => band(pfp));
  action(pfp, 'Hide memo').click();
  assert.equal(band(pfp), null);
  pfp.probe('notifyPagesChanged')();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(band(pfp), null, 'a redraw does not bring it back');
  assert.equal((await storedRecords(pfp))[0].memo, MEMO, 'nothing stored');

  const again = await openPage([], {indexedDB: pfp.window.indexedDB});
  await waitFor(() => band(again));
});

test('Settings turns the band off and on', async () => {
  const indexedDB = await seededDatabase(
      [{url: '/posts?tags=touhou', memo: MEMO}]);
  const list = loadScript({
    url: LIST_URL, title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND), indexedDB,
    fetch: async () => jsonResponse([]),
  });
  await pageReady(list);
  await waitFor(() => list.$('.pfp-list'));
  list.$$('.pfp-subnav-action')
      .find((b) => b.textContent === 'Help & Settings').click();
  await waitFor(() => list.$('.pfp-help'));
  list.$('#pfp-tab-settings').click();
  const box = list.$('.pfp-settings input[name=showMemoBand]');
  assert.equal(box.closest('label').querySelector('.pfp-setting-name')
      .textContent, 'Memo at the top of saved pages');
  assert.equal(box.checked, true);
  box.click();
  const stored = async () =>
    (await list.probe('getSettings')()).showMemoBand;
  await waitFor(async () => await stored() === false);

  const off = await openPage([], {indexedDB});
  await waitFor(() => off.$('#nav-favorite-pages-save.pfp-saved'));
  assert.equal(band(off), null);

  box.click();
  await waitFor(async () => await stored() === true);
  const on = await openPage([], {indexedDB});
  await waitFor(() => band(on));
});

test('a memo with HTML in it shows as text', async () => {
  const memo = '<img src=x onerror="window.pwned = 1"><b>bold</b> ' +
      'https://example.com/';
  const pfp = await openPage([{url: '/posts?tags=touhou', memo}]);
  await waitFor(() => band(pfp));
  assert.equal(bandText(pfp), memo);
  assert.equal(band(pfp).querySelector('img, b, a'), null,
      'no markup, and the address is not made a link');
  assert.equal(pfp.window.pwned, undefined);
});

test('another account\'s memo is not shown', async () => {
  const indexedDB = await seededDatabase([
    {url: '/posts?tags=touhou', memo: 'Their memo', userId: 2},
  ]);
  const mine = await openPage([], {indexedDB});
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(band(mine), null);
  const theirs = await openPage([], {indexedDB, userId: 2,
    userName: 'other'});
  await waitFor(() => band(theirs));
  assert.equal(bandText(theirs), 'Their memo');
});

test('a topic saved at its latest page shows the band on every page',
    async () => {
      const pfp = await openPage(
          [{url: '/forum_topics/7?page=last', memo: 'Keep up with this'}],
          {url: `${SITE}/forum_topics/7?page=3`, title: 'Topic | Danbooru'});
      await waitFor(() => band(pfp));
      assert.equal(bandText(pfp), 'Keep up with this');
      action(pfp, 'Edit memo').click();
      await waitFor(() => pfp.$('#pfp-dialog'));
      assert.equal(pfp.$('#pfp-dialog-heading').textContent,
          'Edit favorite page');
    });

test('a bfcache restore picks up a memo changed in another tab',
    async () => {
      const indexedDB = await seededDatabase(
          [{url: '/posts?tags=touhou', memo: MEMO}]);
      const first = await openPage([], {indexedDB});
      await waitFor(() => band(first));
      const second = await openPage([], {indexedDB});
      await second.probe('updatePage')(1, 'seed-0000', {memo: 'Changed'});
      first.window.dispatchEvent(new first.window.PageTransitionEvent(
          'pageshow', {persisted: true}));
      await waitFor(() => bandText(first) === 'Changed');
    });

test('without #page the band is left out, with one warning', async () => {
  const pfp = await openPage([{url: '/posts?tags=touhou', memo: MEMO}], {
    body: danbooruBody('').replace(/<div id="page"[^>]*>/, '<div>'),
  });
  await waitFor(() => pfp.warnings.some((text) =>
    text.includes('#page not found')));
  pfp.probe('notifyPagesChanged')();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(band(pfp), null);
  assert.equal(pfp.warnings.filter((text) =>
    text.includes('#page not found')).length, 1);
});
