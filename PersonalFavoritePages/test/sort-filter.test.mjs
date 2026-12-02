import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadScript} from './harness.mjs';

const {probe} = loadScript();
const sortPages = probe('sortPages');
const filterPages = probe('filterPages');
const classify = probe('classify');
const SITE = 'https://danbooru.donmai.us';

const page = (id, path, title, extra = {}) => ({
  id: String(id), url: SITE + path, title, memo: '', sortOrder: id * 1000,
  createdAt: id, pinned: false, ...extra,
});
const PAGES = [
  page(1, '/wiki_pages/touhou', 'Touhou wiki'),
  page(2, '/posts?tags=touhou', 'b search'),
  page(3, '/pools/5', 'A pool', {memo: 'series to finish'}),
  page(4, '/posts?tags=hololive', 'a search'),
  page(5, '/forum_topics/7', 'Forum', {pinned: true}),
  page(6, '/post_versions?search%5Bupdater_name%5D=noa', 'Edits'),
  page(7, '/wiki_pages/hololive', 'Hololive wiki'),
];
const ids = (pages) => pages.map((p) => p.id).join(',');

test('type order: pinned first, then by type, then by title', () => {
  assert.equal(ids(sortPages(PAGES, 'type', 'asc')), '5,6,3,4,2,7,1');
  assert.equal(ids(sortPages(PAGES, 'type', 'desc')), '5,7,1,4,2,3,6');
});

test('the remembered type is the type classify gives', () => {
  const typeOfUrl = probe('typeOfUrl');
  for (const p of PAGES) {
    assert.equal(typeOfUrl(p.url), classify(p.url));
    assert.equal(typeOfUrl(p.url), classify(p.url), 'second call, cached');
  }
});

test('the other orders', () => {
  assert.equal(ids(sortPages(PAGES, 'title', 'asc')), '5,3,4,2,6,7,1');
  assert.equal(ids(sortPages(PAGES, 'created', 'desc')), '5,7,6,4,3,2,1');
  assert.equal(ids(sortPages(PAGES, 'custom', 'asc')), '5,1,2,3,4,6,7');
});

test('the filter looks in title, memo and the internal link', () => {
  assert.equal(ids(filterPages(PAGES, 'TOUHOU')), '1,2');
  assert.equal(ids(filterPages(PAGES, 'series')), '3');
  assert.equal(ids(filterPages(PAGES, 'updater_name')), '6');
  assert.equal(ids(filterPages(PAGES, '/pools/')), '3');
  assert.equal(filterPages(PAGES, '  '), PAGES);
  assert.equal(filterPages(PAGES, 'nothing here').length, 0);
});
