/**
 * An artist saved twice (A2, user request 2026-12-02): its artist page
 * (/artists/<id>) and its wiki page (/wiki_pages/<name>), paired by name
 * as Danbooru pairs them (danbooru/danbooru bbd9f40 wiki_page.rb:
 * has_one :artist, foreign_key name, primary_key title). The save dialog
 * says so before saving; a quick save says so in its toast. Nothing is
 * refused.
 */
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {
  SITE, danbooruBody, jsonResponse, loadScript, pageReady, pointer, press,
  seededDatabase, settle, storedRecords, waitFor,
} from './harness.mjs';

const ARTIST = {url: '/artists/10', title: 'ZUN (artist)', memo: 'a'};
const WIKI = {url: '/wiki_pages/zun', title: 'ZUN (wiki)', memo: 'b'};

const opened = [];
after(async () => {
  await settle(20);
  for (const pfp of opened) pfp.close();
});

/** A page with the navbar; Danbooru says artist 10 is "zun". */
async function page(path, saved, {fetch} = {}) {
  const indexedDB = await seededDatabase(saved);
  const pfp = loadScript({
    url: `${SITE}${path}`, title: 'Page | Danbooru', indexedDB,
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

test('saving the wiki page: the dialog names its saved artist page',
    async () => {
      const pfp = await page('/wiki_pages/zun', [ARTIST]);
      await openDialog(pfp);
      await waitFor(() => !note(pfp).hidden);
      assert.equal(note(pfp).textContent,
          'This artist is also saved as its artist page: "ZUN (artist)".');
      const save = pfp.$('#pfp-dialog button[type=submit]');
      assert.equal(save.disabled, false, 'saving is not refused');
      save.click();
      await waitFor(() => pfp.$('#pfp-dialog') === null);
      assert.equal((await storedRecords(pfp)).length, 2);
    });

test('saving the artist page: the dialog names its saved wiki page',
    async () => {
      const pfp = await page('/artists/10', [WIKI]);
      await openDialog(pfp);
      await waitFor(() => !note(pfp).hidden);
      assert.equal(note(pfp).textContent,
          'This artist is also saved as its wiki page: "ZUN (wiki)".');
      const asked = pfp.requests.filter((r) => r.startsWith('/artists.json'));
      assert.equal(asked.length, 1);
      assert.equal(new URL(asked[0], SITE).searchParams.get('search[id]'),
          '10');
    });

test('a name already known is not asked again', async () => {
  const pfp = await page('/artists/10', [WIKI]);
  await pfp.probe('writeTagCache')(1, {artists: new Map([[10, 'zun']])},
      Date.now());
  await openDialog(pfp);
  await waitFor(() => !note(pfp).hidden);
  assert.equal(pfp.requests.filter((r) => r.startsWith('/artists.json'))
      .length, 0);
});

test('no twin, another artist or another kind of page: no note',
    async () => {
      for (const [path, saved] of [
        ['/wiki_pages/zun', []],
        ['/wiki_pages/kantoku', [ARTIST]],
        ['/posts?tags=zun', [ARTIST, WIKI]],
      ]) {
        const pfp = await page(path, saved);
        await openDialog(pfp);
        await settle(60);
        assert.equal(note(pfp).hidden, true, path);
      }
      const search = opened.at(-1);
      assert.equal(search.requests.length, 0,
          'a page about no artist asks nothing');
    });

test('editing a saved page says nothing', async () => {
  const pfp = await page('/wiki_pages/zun', [ARTIST, WIKI]);
  await waitFor(() => pfp.$('#nav-favorite-pages-save')
      .classList.contains('pfp-saved'));
  await openDialog(pfp);
  assert.equal(pfp.$('#pfp-dialog-heading').textContent,
      'Edit favorite page');
  await settle(60);
  assert.equal(note(pfp).hidden, true);
});

test('a failed lookup says nothing and saving goes on', async () => {
  const pfp = await page('/artists/10', [WIKI],
      {fetch: async () => jsonResponse({}, 503)});
  await openDialog(pfp);
  await settle(60);
  assert.equal(note(pfp).hidden, true);
  assert.ok(pfp.warnings.some((w) => /artist names unavailable/.test(w)));
});

test('a quick save says it in its toast', async () => {
  const pfp = await page('/wiki_pages/zun', [ARTIST]);
  const button = pfp.$('#nav-favorite-pages-save');
  pointer(pfp, 'pointerdown', button, {pointerType: 'mouse'});
  for (const detail of [1, 2]) {
    button.dispatchEvent(new pfp.window.MouseEvent('click',
        {bubbles: true, cancelable: true, detail}));
  }
  await waitFor(() => /also saved/.test(pfp.$('#pfp-toast')?.textContent));
  assert.equal(pfp.$('#pfp-toast').textContent,
      'Saved to Favorite Pages. This artist is also saved as its artist ' +
      'page: "ZUN (artist)".');
  assert.equal(pfp.$('#pfp-dialog'), null);
});
