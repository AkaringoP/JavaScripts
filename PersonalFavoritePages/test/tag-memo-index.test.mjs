/**
 * Tag memo flags (A2.4, A2.5): the memo index built from saved wiki and
 * artist pages, the two Danbooru lookups (danbooru/danbooru 8980b0a:
 * /artists.json search[id], a RangeParser list of up to 1000 ids;
 * /tags.json search[name_space], a list of up to 500 names since
 * 8f97937) and where a flag's category comes from.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_TIME, SITE, jsonResponse, loadScript, plain, seededDatabase,
} from './harness.mjs';

const query = (url) => Object.fromEntries(new URL(url, SITE).searchParams);

test('artist names: one request per batch, lower case, junk dropped',
    async () => {
      const pfp = loadScript({
        url: `${SITE}/static/blank`,
        fetch: async () => jsonResponse([
          {id: 10, name: 'BKUB'}, {id: 11, name: 'zun'},
          {id: 'x', name: 'bad'}, {id: 12}, null,
        ]),
      });
      const names = await pfp.probe('fetchArtistNames')([10, 11, 10]);
      assert.deepEqual(plain([...names]), [[10, 'bkub'], [11, 'zun']]);
      assert.equal(pfp.requests.length, 1);
      const {pathname} = new URL(pfp.requests[0], SITE);
      assert.equal(pathname, '/artists.json');
      assert.deepEqual(query(pfp.requests[0]), {
        'search[id]': '10,11', only: 'id,name', limit: '1000',
      });
      pfp.close();
    });

test('artist names: more than 1000 ids go in more than one request',
    async () => {
      const pfp = loadScript({
        url: `${SITE}/static/blank`,
        fetch: async () => jsonResponse([]),
      });
      const ids = Array.from({length: 1500}, (_, i) => i + 1);
      await pfp.probe('fetchArtistNames')(ids);
      const sent = pfp.requests.map((r) =>
        query(r)['search[id]'].split(',').length);
      assert.ok(sent.length >= 2);
      assert.ok(sent.every((n) => n <= 1000));
      assert.equal(sent.reduce((a, b) => a + b), 1500);
      assert.ok(pfp.requests.every((r) => r.length < 4200));
      pfp.close();
    });

test('tag categories: name_space search, known categories only',
    async () => {
      const pfp = loadScript({
        url: `${SITE}/static/blank`,
        fetch: async () => jsonResponse([
          {name: 'touhou', category: 3}, {name: 'smile', category: 0},
          {name: 'odd', category: 2}, {name: 7, category: 0},
        ]),
      });
      const found = await pfp.probe('fetchTagCategories')(
          ['touhou', 'smile', 'odd', 're:zero']);
      assert.deepEqual(plain([...found]), [['touhou', 3], ['smile', 0]]);
      const sent = query(pfp.requests[0]);
      assert.equal(new URL(pfp.requests[0], SITE).pathname, '/tags.json');
      assert.equal(sent['search[name_space]'], 'touhou smile odd re:zero');
      assert.equal(sent.only, 'name,category');
      pfp.close();
    });

test('tag categories: batches count the address as it is encoded',
    async () => {
      const pfp = loadScript({
        url: `${SITE}/static/blank`,
        fetch: async () => jsonResponse([]),
      });
      // Parentheses take three characters each once encoded.
      const tags = Array.from({length: 400},
          (_, i) => `character_${i}_(some_long_series_name)`);
      await pfp.probe('fetchTagCategories')(tags);
      assert.ok(pfp.requests.length >= 2);
      assert.ok(pfp.requests.every((r) => r.length < 4200),
          pfp.requests.map((r) => r.length).join(' '));
      const sent = pfp.requests.flatMap((r) =>
        query(r)['search[name_space]'].split(' '));
      assert.deepEqual(sent, tags);
      pfp.close();
    });

test('tag categories: at most 500 names a request (8f97937)',
    async () => {
      const pfp = loadScript({
        url: `${SITE}/static/blank`,
        fetch: async () => jsonResponse([]),
      });
      // Short names: 1,200 of them would fit in the characters alone.
      const tags = Array.from({length: 1200}, (_, i) => `t${i}`);
      await pfp.probe('fetchTagCategories')(tags);
      const sent = pfp.requests.map((r) =>
        query(r)['search[name_space]'].split(' '));
      assert.deepEqual(sent.map((names) => names.length), [500, 500, 200]);
      assert.deepEqual(sent.flat(), tags);
      pfp.close();
    });

test('a failed lookup throws, for its caller to degrade', async () => {
  const pfp = loadScript({
    url: `${SITE}/static/blank`,
    fetch: async () => jsonResponse({}, 500),
  });
  await assert.rejects(pfp.probe('fetchTagCategories')(['a']), /HTTP 500/);
  pfp.close();
});

/** Saved pages for the index tests, account 1 unless said. */
const SAVED = [
  {url: '/wiki_pages/touhou', memo: 'series', sortOrder: 3000},
  {url: '/wiki_pages/smile', memo: '   ', sortOrder: 1000},
  {url: '/wiki_pages/blush', memo: 'switched off', tagMemo: false},
  {url: '/artists/10', memo: 'artist page memo', sortOrder: 1000},
  {url: '/wiki_pages/bkub', memo: 'wiki page memo', sortOrder: 2000},
  {url: '/posts?tags=touhou', memo: 'a search'},
  {url: '/wiki_pages/123', memo: 'by number'},
  {url: '/wiki_pages/reimu', memo: 'removed', deletedAt: BASE_TIME},
  {url: '/wiki_pages/marisa', memo: 'another account', userId: 2},
];

test('the index: wiki and artist pages with a memo and the switch on',
    async () => {
      const indexedDB = await seededDatabase(SAVED);
      const pfp = loadScript({
        url: `${SITE}/static/blank`, indexedDB,
        fetch: async () => jsonResponse([{id: 10, name: 'bkub'}]),
      });
      const index = await pfp.probe('buildMemoIndex')(1, BASE_TIME);
      const shape = Object.fromEntries([...index].map(([tag, memos]) =>
        [tag, memos.map((m) => `${m.source}:${m.page.memo}`)]));
      assert.deepEqual(plain(shape), {
        bkub: ['artist:artist page memo', 'wiki:wiki page memo'],
        touhou: ['wiki:series'],
      });
      assert.equal(pfp.requests.length, 1, 'one lookup for the artist');

      // Named once: the next build asks nothing.
      await pfp.probe('buildMemoIndex')(1, BASE_TIME + 1);
      assert.equal(pfp.requests.length, 1);
      pfp.close();
    });

test('an artist Danbooru cannot name is left out, with a warning',
    async () => {
      const indexedDB = await seededDatabase([
        {url: '/artists/10', memo: 'artist page memo'},
        {url: '/wiki_pages/touhou', memo: 'series'},
      ]);
      const pfp = loadScript({
        url: `${SITE}/static/blank`, indexedDB,
        fetch: async () => jsonResponse({}, 503),
      });
      const index = await pfp.probe('buildMemoIndex')(1, BASE_TIME);
      assert.deepEqual(plain([...index.keys()]), ['touhou']);
      assert.ok(pfp.warnings.some((w) => /artist names unavailable/.test(w)));
      pfp.close();
    });

test('an artist Danbooru does not name is asked about once a day',
    async () => {
      // Final review R38: a deleted or hidden artist was asked about on
      // every page with a tag box.
      const indexedDB = await seededDatabase([
        {url: '/artists/10', memo: 'artist page memo'},
        {url: '/artists/11', memo: 'gone artist memo'},
      ]);
      const pfp = loadScript({
        url: `${SITE}/static/blank`, indexedDB,
        fetch: async () => jsonResponse([{id: 10, name: 'bkub'}]),
      });
      const build = async (now) => plain([...(await pfp.probe(
          'buildMemoIndex')(1, now)).keys()]);
      assert.deepEqual(await build(BASE_TIME), ['bkub']);
      assert.deepEqual(pfp.requests.map((r) =>
        new URL(r, SITE).searchParams.get('search[id]')), ['10,11']);
      assert.deepEqual(await build(BASE_TIME + 1000), ['bkub']);
      assert.equal(pfp.requests.length, 1, 'not asked again the same day');
      assert.deepEqual(await build(BASE_TIME + 24 * 60 * 60 * 1000),
          ['bkub']);
      assert.deepEqual(pfp.requests.slice(1).map((r) =>
        new URL(r, SITE).searchParams.get('search[id]')), ['11'],
      'a day on, only the unnamed one');
      pfp.close();
    });

test('categories: the page first, then artist pages, then the cache',
    () => {
      const pfp = loadScript({url: `${SITE}/static/blank`});
      const page = {url: `${SITE}/x`, memo: 'm'};
      const index = new Map([
        ['bkub', [{page, source: 'artist'}]],
        ['zun', [{page, source: 'wiki'}]],
        ['touhou', [{page, source: 'wiki'}]],
        ['smile', [{page, source: 'wiki'}]],
        ['new_tag', [{page, source: 'wiki'}]],
      ]);
      const onPage = new Map([['touhou', 3], ['bkub', 4]]);
      const cached = new Map([['smile', 0], ['touhou', 0], ['zun', 1]]);
      const {known, missing} = pfp.probe('knownCategories')(
          ['bkub', 'zun', 'touhou', 'smile', 'new_tag'], index, onPage,
          cached);
      assert.deepEqual(plain(Object.fromEntries(known)),
          {bkub: 4, zun: 1, touhou: 3, smile: 0},
          'the page beats the artist page and the cache');
      assert.deepEqual(plain(missing), ['new_tag']);
      pfp.close();
    });

test('categories nothing else gave are asked once and cached', async () => {
  const pfp = loadScript({
    url: `${SITE}/static/blank`,
    fetch: async () => jsonResponse([{name: 'new_tag', category: 4}]),
  });
  const found = await pfp.probe('lookUpCategories')(1, ['new_tag'],
      BASE_TIME);
  assert.deepEqual(plain(Object.fromEntries(found)), {new_tag: 4});
  const cache = await pfp.probe('readTagCache')(1, BASE_TIME);
  assert.equal(cache.categories.get('new_tag'), 4);
  assert.equal((await pfp.probe('lookUpCategories')(1, [], BASE_TIME)).size,
      0, 'nothing missing: no request');
  assert.equal(pfp.requests.length, 1);
  pfp.close();
});

test('a failed category lookup leaves the flags neutral', async () => {
  const pfp = loadScript({
    url: `${SITE}/static/blank`,
    fetch: async () => jsonResponse({}, 500),
  });
  const found = await pfp.probe('lookUpCategories')(1, ['a'], BASE_TIME);
  assert.equal(found.size, 0);
  assert.ok(pfp.warnings.some((w) => /tag categories unavailable/.test(w)));
  pfp.close();
});
