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
  for (const key of ['name', 'namespace', 'match', 'run-at', 'author',
    'license', 'icon', 'description']) {
    assert.deepEqual(published[key], v1[key], key);
  }
  // v1.x and v2.0–2.3 had `@grant none`; feature E (v2.4) asks for these
  // and nothing more.
  assert.deepEqual(v1.grant, ['none']);
  assert.deepEqual(published.grant, ['GM_deleteValue', 'GM_getValue',
    'GM_setValue', 'GM_xmlhttpRequest']);
  assert.deepEqual(published.connect, ['github.com', 'api.github.com',
    'gist.githubusercontent.com']);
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
      .probe('getCurrentUser()')}, {id: 42, name: 'noa',
    showDeletedPosts: false, isApprover: false});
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

test('the manager\'s storage is shared by loads given the same values',
    () => {
      const gmValues = new Map();
      const first = loadScript({gmValues});
      first.window.GM_setValue('key', {a: 1});
      const second = loadScript({gmValues});
      assert.deepEqual({...second.window.GM_getValue('key', null)}, {a: 1});
      second.window.GM_deleteValue('key');
      assert.equal(first.window.GM_getValue('key', 'gone'), 'gone');
      assert.equal(loadScript().window.GM_getValue('key', 'none'), 'none',
          'a load of its own has storage of its own');
    });

test('GM_xmlhttpRequest is recorded and answered by `github`', async () => {
  const loaded = loadScript({
    github: (request) => request.url.endsWith('/fail') ?
      Promise.reject(new Error('offline')) :
      {status: 201, body: {id: 'g1'}, headers: {ETag: '"e1"'}},
  });
  const send = (url) => new Promise((resolve) => {
    loaded.window.GM_xmlhttpRequest({
      method: 'POST', url, headers: {'Accept': 'application/json'},
      data: '{}', nocache: true,
      onload: (response) => resolve(response),
      onerror: () => resolve('error'),
    });
  });
  const answer = await send('https://api.github.com/gists');
  assert.equal(answer.status, 201);
  assert.deepEqual(JSON.parse(answer.responseText), {id: 'g1'});
  assert.equal(answer.responseHeaders, 'ETag: "e1"\r\n');
  assert.equal(await send('https://api.github.com/fail'), 'error');
  assert.deepEqual(loaded.gmRequests.map((r) => [r.method, r.url, r.nocache,
    r.data, r.headers.Accept]), [
    ['POST', 'https://api.github.com/gists', true, '{}', 'application/json'],
    ['POST', 'https://api.github.com/fail', true, '{}', 'application/json'],
  ]);
  const offline = loadScript();
  const failed = await new Promise((resolve) => {
    offline.window.GM_xmlhttpRequest({
      url: 'https://api.github.com/user',
      onload: () => resolve('loaded'), onerror: () => resolve('error'),
    });
  });
  assert.equal(failed, 'error', 'no `github`, no network');
});
