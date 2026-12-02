import {test} from 'node:test';
import assert from 'node:assert/strict';
import {danbooruBody, instrumentedSource, loadScript, seededDatabase,
  storedRecords} from './harness.mjs';

test('the probe goes in exactly once, before the document-start code', () => {
  // A Windows checkout (core.autocrlf) has CRLF line ends.
  const source = instrumentedSource().replace(/\r\n/g, '\n');
  const probe = source.indexOf('window.pfpProbe');
  assert.ok(probe > 0);
  assert.equal(source.indexOf('window.pfpProbe', probe + 1), -1);
  assert.ok(probe < source.indexOf('retitleListPage();\n  }\n  openLatest'));
});

test('the script loads and the probe reaches its scope', () => {
  const {probe} = loadScript();
  assert.equal(typeof probe('makeElement'), 'function');
  assert.equal(probe('LIST_PATH'), '/favorite_pages');
});

test('the logged-in account comes from the body attributes', () => {
  assert.deepEqual({...loadScript({userId: 42, userName: 'noa'})
      .probe('getCurrentUser()')}, {id: 42, name: 'noa'});
  assert.equal(loadScript({userId: null}).probe('getCurrentUser()'), null);
});

test('a seeded database is there when the page loads', async () => {
  const indexedDB = await seededDatabase([
    {url: '/posts?tags=touhou', title: 'Touhou'},
    {url: 'https://danbooru.donmai.us/wiki_pages/hololive?z=1',
      title: 'Hololive', userId: 2},
  ]);
  const pfp = loadScript({indexedDB});
  const records = await storedRecords(pfp);
  assert.deepEqual(records.map((r) => [r.id, r.url, r.type]), [
    ['seed-0000', 'https://danbooru.donmai.us/posts?tags=touhou',
      'post-search'],
  ]);
  const other = await storedRecords(pfp, 2);
  assert.equal(other[0].url, 'https://danbooru.donmai.us/wiki_pages/hololive',
      'seeded URLs go through sanitizeUrl');
});

test('navigation is recorded instead of leaving the page', () => {
  const pfp = loadScript({
    url: 'https://danbooru.donmai.us/reports/posts?search%5Bto%5D=latest',
  });
  assert.equal(pfp.navigations.length, 1);
  assert.equal(pfp.navigations[0].method, 'replace');
  const {pathname, search} = new URL(pfp.navigations[0].url);
  assert.equal(pathname, '/reports/posts');
  assert.match(search, /^\?search%5Bto%5D=\d{4}-\d\d-\d\d$/);
  assert.equal(pfp.probe('location.pathname'), '/reports/posts',
      'everything else reads through to the real location');
  assert.deepEqual(pfp.warnings, []);
});

test('the Danbooru layout carries the navbar the script builds on', () => {
  const pfp = loadScript({body: danbooruBody('<p>hi</p>')});
  assert.ok(pfp.$('#nav #main-menu #nav-more'));
  assert.equal(pfp.$('#page > p').textContent, 'hi');
});
