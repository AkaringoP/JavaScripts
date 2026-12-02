/**
 * An artist saved twice (A2, user request 2026-12-02): its artist page
 * (/artists/<id>) and its wiki page (/wiki_pages/<name>), paired by name
 * as Danbooru pairs them (danbooru/danbooru bbd9f40 wiki_page.rb:
 * has_one :artist, foreign_key name, primary_key title). Saving one while
 * the other is saved offers Move it here (the saved entry takes this URL,
 * keeping its memo, place and pin) or Cancel; a quick save opens the
 * dialog instead. An artist is never saved twice.
 */
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {
  SITE, danbooruBody, jsonResponse, loadScript, pageReady, pointer, press,
  seededDatabase, settle, storedRecords, waitFor,
} from './harness.mjs';

const ARTIST = {url: '/artists/10', title: 'ZUN (artist)', memo: 'artist memo',
  sortOrder: -5000, pinned: true, tagMemo: false};
const WIKI = {url: '/wiki_pages/zun', title: 'ZUN (wiki)', memo: 'wiki memo'};

const opened = [];
after(async () => {
  await settle(20);
  for (const pfp of opened) pfp.close();
});

/** A page with the navbar; Danbooru says artist 10 is "zun". */
async function page(path, saved, {fetch, title = 'Page | Danbooru'} = {}) {
  const indexedDB = await seededDatabase(saved);
  const pfp = loadScript({
    url: `${SITE}${path}`, title, indexedDB,
    body: danbooruBody('<p>x</p>'),
    fetch: fetch ?? (async () => jsonResponse([{id: 10, name: 'zun'}])),
  });
  opened.push(pfp);
  await pageReady(pfp);
  return pfp;
}

async function openDialog(pfp) {
  press(pfp, 'KeyB', {shiftKey: true});
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
}

const note = (pfp) => pfp.$('.pfp-field-note');
const primary = (pfp) => pfp.$('#pfp-dialog button[type=submit]');
const active = async (pfp) =>
  (await storedRecords(pfp)).filter((r) => r.deletedAt === null);

test('saving the wiki page offers to move the artist page here',
    async () => {
      const pfp = await page('/wiki_pages/zun', [ARTIST],
          {title: 'zun Wiki | Danbooru'});
      await openDialog(pfp);
      await waitFor(() => primary(pfp).textContent === 'Move it here' &&
        !primary(pfp).disabled);
      assert.equal(note(pfp).hidden, false);
      assert.equal(note(pfp).textContent,
          'This artist is already saved as its artist page: "ZUN (artist)". ' +
          'Moving it here keeps its memo, place and pin.');
      assert.equal(pfp.$('textarea[name=memo]').value, 'artist memo',
          'its memo fills the empty memo field');
      assert.equal(pfp.$('input[name=tagMemo]').checked, false,
          'and its switch the box');
      primary(pfp).click();
      await waitFor(() => pfp.$('#pfp-dialog') === null);
      const records = await active(pfp);
      assert.equal(records.length, 1, 'never saved twice');
      const [moved] = records;
      assert.equal(moved.id, 'seed-0000', 'the same entry');
      assert.equal(moved.url, `${SITE}/wiki_pages/zun`);
      assert.equal(moved.memo, 'artist memo');
      assert.equal(moved.sortOrder, -5000);
      assert.equal(moved.pinned, true);
      assert.equal(moved.tagMemo, false);
      assert.equal(pfp.$('#pfp-toast').textContent,
          'Moved here from its artist page.');
    });

test('saving the artist page offers to move the wiki page here',
    async () => {
      const pfp = await page('/artists/10', [WIKI]);
      await openDialog(pfp);
      await waitFor(() => primary(pfp).textContent === 'Move it here');
      assert.match(note(pfp).textContent,
          /^This artist is already saved as its wiki page: "ZUN \(wiki\)"\./);
      const asked = pfp.requests.filter((r) => r.startsWith('/artists.json'));
      assert.equal(asked.length, 1);
      assert.equal(new URL(asked[0], SITE).searchParams.get('search[id]'),
          '10');
      primary(pfp).click();
      await waitFor(() => pfp.$('#pfp-dialog') === null);
      const records = await active(pfp);
      assert.equal(records.length, 1);
      assert.equal(records[0].url, `${SITE}/artists/10`);
      assert.equal(records[0].memo, 'wiki memo');
    });

test('Cancel saves nothing', async () => {
  const pfp = await page('/wiki_pages/zun', [ARTIST]);
  await openDialog(pfp);
  await waitFor(() => primary(pfp).textContent === 'Move it here');
  [...pfp.$$('#pfp-dialog button')].find((b) => b.textContent === 'Cancel')
      .click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  const records = await active(pfp);
  assert.equal(records.length, 1);
  assert.equal(records[0].url, `${SITE}/artists/10`);
});

test('a memo typed first is the one moved', async () => {
  const pfp = await page('/wiki_pages/zun', [ARTIST], {
    fetch: async () => {
      await settle(80);
      return jsonResponse([{id: 10, name: 'zun'}]);
    },
  });
  await openDialog(pfp);
  const memo = pfp.$('textarea[name=memo]');
  memo.value = 'typed first';
  memo.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
  await waitFor(() => primary(pfp).textContent === 'Move it here');
  assert.equal(memo.value, 'typed first');
});

test('nothing can be saved until the twin check answers', async () => {
  let answer;
  const pending = new Promise((resolve) => (answer = resolve));
  const pfp = await page('/wiki_pages/zun', [ARTIST], {
    fetch: async () => {
      await pending;
      return jsonResponse([{id: 10, name: 'zun'}]);
    },
  });
  await openDialog(pfp);
  await settle(50);
  assert.equal(primary(pfp).disabled, true);
  answer();
  await waitFor(() => !primary(pfp).disabled);
  assert.equal(primary(pfp).textContent, 'Move it here');
});

test('a name already known is not asked again', async () => {
  const pfp = await page('/artists/10', [WIKI]);
  await pfp.probe('writeTagCache')(1, {artists: new Map([[10, 'zun']])},
      Date.now());
  await openDialog(pfp);
  await waitFor(() => primary(pfp).textContent === 'Move it here');
  assert.equal(pfp.requests.filter((r) => r.startsWith('/artists.json'))
      .length, 0);
});

test('no twin, another artist or another kind of page: a plain Save',
    async () => {
      for (const [path, saved] of [
        ['/wiki_pages/zun', []],
        ['/wiki_pages/kantoku', [ARTIST]],
        ['/posts?tags=zun', [ARTIST, WIKI]],
      ]) {
        const pfp = await page(path, saved);
        await openDialog(pfp);
        await waitFor(() => !primary(pfp).disabled);
        assert.equal(primary(pfp).textContent, 'Save', path);
        assert.equal(note(pfp).hidden, true, path);
      }
      assert.equal(opened.at(-1).requests.length, 0,
          'a page about no artist asks nothing');
    });

test('editing a saved page offers no move', async () => {
  const pfp = await page('/wiki_pages/zun', [ARTIST, WIKI]);
  await waitFor(() => pfp.$('#nav-favorite-pages-save')
      .classList.contains('pfp-saved'));
  await openDialog(pfp);
  await settle(60);
  assert.equal(primary(pfp).textContent, 'Update');
  assert.equal(note(pfp).hidden, true);
});

test('a failed lookup lets the page be saved as it is', async () => {
  const pfp = await page('/artists/10', [WIKI],
      {fetch: async () => jsonResponse({}, 503)});
  await openDialog(pfp);
  await waitFor(() => !primary(pfp).disabled);
  assert.equal(primary(pfp).textContent, 'Save');
  assert.ok(pfp.warnings.some((w) => /artist names unavailable/.test(w)));
});

test('a quick save with a twin opens the dialog instead', async () => {
  const pfp = await page('/wiki_pages/zun', [ARTIST]);
  const button = pfp.$('#nav-favorite-pages-save');
  pointer(pfp, 'pointerdown', button, {pointerType: 'mouse'});
  for (const detail of [1, 2]) {
    button.dispatchEvent(new pfp.window.MouseEvent('click',
        {bubbles: true, cancelable: true, detail}));
  }
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
  await waitFor(() => primary(pfp).textContent === 'Move it here');
  assert.equal((await active(pfp)).length, 1, 'nothing saved yet');
});
