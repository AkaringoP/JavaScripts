import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundleSource, danbooruBody, loadScript, seededDatabase,
  storedRecords} from './harness.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

/**
 * @param {string} source A userscript.
 * @return {!Object<string, !Array<string>>} Its header, key to values.
 */
function header(source) {
  const block = source.slice(source.indexOf('// ==UserScript=='),
      source.indexOf('// ==/UserScript=='));
  const fields = {};
  for (const [, key, value] of block.matchAll(/^\/\/ @(\S+)\s+(.*)$/gm)) {
    (fields[key] ??= []).push(value.trim());
  }
  return fields;
}

test('only the test bundle carries the probe', () => {
  assert.match(bundleSource(), /window\.pfpProbe|\.pfpProbe =/);
  const published = read('../dist/PersonalFavoritePages.user.js');
  assert.doesNotMatch(published, /pfpProbe|exposeForTests|new Function/);
});

test('the published header keeps what tells installs apart', () => {
  const v1 = header(read('../PersonalFavoritePages.user.js'));
  const published = header(read('../dist/PersonalFavoritePages.user.js'));
  for (const key of ['name', 'namespace', 'match', 'run-at', 'grant',
    'author', 'license', 'icon', 'description']) {
    assert.deepEqual(published[key], v1[key], key);
  }
  const buildUrl = 'https://github.com/AkaringoP/JavaScripts/raw/refs/' +
      'heads/build/PersonalFavoritePages.user.js';
  assert.deepEqual(published.updateURL, [buildUrl]);
  assert.deepEqual(published.downloadURL, [buildUrl]);
  assert.match(read('../src/version.ts'),
      new RegExp(`APP_VERSION = '${published.version[0]}'`));
});

test('the old install path hands installs over to the build branch', () => {
  // The transition release (T2T): an install from the old path takes it as
  // an update, then updates from the build branch to the release there.
  const v1 = header(read('../PersonalFavoritePages.user.js'));
  const published = header(read('../dist/PersonalFavoritePages.user.js'));
  assert.deepEqual(v1.updateURL, published.updateURL);
  assert.deepEqual(v1.downloadURL, published.downloadURL);
  const parts = (version) => version.split('.').map(Number);
  const [old, release] = [parts(v1.version[0]), parts(published.version[0])];
  const diff = release.map((n, i) => n - (old[i] ?? 0)).find((d) => d !== 0);
  assert.ok(diff > 0, `${v1.version[0]} < ${published.version[0]}`);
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
