import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadScript, waitFor} from './harness.mjs';

const LIST_URL = 'https://danbooru.donmai.us/favorite_pages';
const LIST_TITLE = 'Favorite Pages | Danbooru';

test('on the 404 page the tab reads Favorite Pages', async () => {
  const {window} = loadScript({
    url: LIST_URL,
    title: 'Page Not Found | Danbooru',
    body: '<div id="page"><div id="a-not-found"><p>Not found</p></div></div>',
  });
  assert.equal(window.document.title, LIST_TITLE);
  await waitFor(() => window.document.querySelector('.pfp-list') !== null ||
      window.document.querySelector('#a-not-found.pfp-ready') !== null);
  assert.equal(window.document.title, LIST_TITLE);
});

test('a real Danbooru page at that address gets its own title back',
    async () => {
      const {window, warnings} = loadScript({
        url: LIST_URL,
        title: 'Favorite Pages Help | Danbooru',
        body: '<div id="page"><p>A page Danbooru made one day</p></div>',
      });
      await waitFor(() => warnings.some((text) =>
        text.includes('is not a 404 page any more')));
      assert.equal(window.document.title, 'Favorite Pages Help | Danbooru');
    });

test('other pages keep their title untouched', () => {
  const {window, probe} = loadScript({title: 'touhou | Danbooru'});
  assert.equal(window.document.title, 'touhou | Danbooru');
  assert.equal(probe('titleBeforeList'), null);
});
