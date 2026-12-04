/**
 * Settings (user request, 2026-12-03): Help & Settings' Settings tab and
 * what each switch does — the memo band (memo-band.test.mjs), tag memo
 * flags, quick save, the latest page and date by default, and the rows on
 * a list page.
 */
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {
  NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript, pageReady,
  pointer, seed, settle, storedRecords, waitFor,
} from './harness.mjs';

const opened = [];
after(async () => {
  await settle(20);
  for (const pfp of opened) pfp.close();
});

/** A browser whose stored settings are `settings`, and saved `pages`. */
async function browser(settings, pages = []) {
  const indexedDB = new IDBFactory();
  const setup = loadScript({url: `${SITE}/static/blank`, indexedDB});
  if (pages.length) await seed(setup, pages);
  await setup.probe('saveSettings')(settings);
  setup.close();
  return indexedDB;
}

async function page(url, indexedDB, body = '<p>x</p>', options = {}) {
  const pfp = loadScript({url: `${SITE}${url}`, title: 'Page | Danbooru',
    indexedDB, body: danbooruBody(body), ...options});
  opened.push(pfp);
  await pageReady(pfp);
  return pfp;
}

async function openSettings(pfp) {
  pfp.$$('.pfp-subnav-action')
      .find((b) => b.textContent === 'Help & Settings').click();
  await waitFor(() => pfp.$('.pfp-settings'));
  pfp.$('#pfp-tab-settings').click();
  return pfp.$('.pfp-settings');
}

test('the Settings tab lists every setting, as stored', async () => {
  const indexedDB = await browser({quickSave: false, pageSize: 50});
  const pfp = await page('/favorite_pages', indexedDB, NOT_FOUND);
  const panel = await openSettings(pfp);
  const names = [...panel.querySelectorAll('.pfp-setting-name')]
      .map((n) => n.textContent);
  assert.deepEqual(names, ['Memo at the top of saved pages',
    'Memo flags while tagging', 'Quick save', 'Latest page and date',
    'NEW pages first in the panel', 'Ask before removing a page',
    'Rows on a list page', 'Sync through GitHub']);
  const box = (name) => panel.querySelector(`input[name=${name}]`);
  assert.equal(box('showMemoBand').checked, true);
  assert.equal(box('quickSave').checked, false);
  assert.equal(panel.querySelector('select[name=pageSize]').value, '50');
  assert.ok([...panel.querySelectorAll('.pfp-setting-note')]
      .every((n) => n.textContent.length > 10), 'each says what it does');
});

test('a change is saved at once', async () => {
  const indexedDB = await browser({});
  const pfp = await page('/favorite_pages', indexedDB, NOT_FOUND);
  const panel = await openSettings(pfp);
  panel.querySelector('input[name=showTagFlags]').click();
  const select = panel.querySelector('select[name=pageSize]');
  select.value = '100';
  select.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
  await waitFor(async () => {
    const stored = await pfp.probe('getSettings')();
    return stored.showTagFlags === false && stored.pageSize === 100;
  });
});

test('rows on a list page: the list redraws with the new number',
    async () => {
      const pages = Array.from({length: 60}, (_, i) =>
        ({url: `/pools/${i + 1}`, title: `Pool ${i + 1}`}));
      const indexedDB = await browser({}, pages);
      const pfp = await page('/favorite_pages', indexedDB, NOT_FOUND);
      await waitFor(() => pfp.$$('.pfp-row').length === 20);
      const panel = await openSettings(pfp);
      const select = panel.querySelector('select[name=pageSize]');
      select.value = '50';
      select.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
      await waitFor(() => pfp.$$('.pfp-row').length === 50);
    });

test('quick save off: a click opens the dialog at once, never saves',
    async () => {
      const indexedDB = await browser({quickSave: false});
      const pfp = await page('/posts?tags=touhou', indexedDB);
      const button = pfp.$('#nav-favorite-pages-save');
      pointer(pfp, 'pointerdown', button, {pointerType: 'mouse'});
      button.dispatchEvent(new pfp.window.MouseEvent('click',
          {bubbles: true, cancelable: true, detail: 1}));
      // Sooner than the 250ms a second click would be waited for.
      await waitFor(() => pfp.$('#pfp-dialog'), 200);
      button.dispatchEvent(new pfp.window.MouseEvent('click',
          {bubbles: true, cancelable: true, detail: 2}));
      await settle(50);
      assert.equal((await storedRecords(pfp)).length, 0);

      // A finger held on it is just a press.
      const touch = await page('/posts?tags=touhou', indexedDB);
      const held = touch.$('#nav-favorite-pages-save');
      pointer(touch, 'pointerdown', held, {pointerType: 'touch'});
      await settle(800);
      assert.equal((await storedRecords(touch)).length, 0);
      assert.ok(!held.classList.contains('pfp-pressing'));
    });

test('latest page and date off: a topic is saved at the page viewed',
    async () => {
      const indexedDB = await browser({openLatest: false});
      const pfp = await page('/forum_topics/7?page=3', indexedDB);
      pfp.$('#nav-favorite-pages-save').click();
      await waitFor(() => pfp.$('#pfp-dialog'));
      assert.equal(pfp.$('.pfp-url-text').textContent,
          '/forum_topics/7?page=3');
      assert.equal(pfp.$('input[name=latest]').checked, false);
      assert.equal(pfp.$('input[name=latest]').closest('label').hidden, false,
          'the box is still there to tick');
    });

test('memo flags off: no row on the tag edit form', async () => {
  const indexedDB = await browser({showTagFlags: false},
      [{url: '/wiki_pages/touhou', memo: 'series'}]);
  const form = '<form id="form"><textarea id="post_tag_string">touhou' +
    '</textarea><div id="related-tags-container"></div></form>';
  const pfp = await page('/posts/1', indexedDB, form,
      {fetch: async () => jsonResponse([])});
  await settle(100);
  assert.equal(pfp.$('#pfp-tag-flags'), null);
  assert.equal(pfp.requests.length, 0, 'nothing asked either');
});
