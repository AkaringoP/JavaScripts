/**
 * Feature C, C.4: opening a watched page reads it (readOnVisit in
 * features/watch-check.ts), and "new only" marks what the last check
 * found as seen (markWatchSeen). Danbooru's answers as in
 * watch-check.test.mjs (danbooru/danbooru `03c4210`, C.0).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {
  SITE, danbooruBody, jsonResponse, loadScript, pageReady, plain,
  putPageState, seed, settle, storedRecords, waitFor,
} from './harness.mjs';

const MINUTE = 60 * 1000;
const at = (path) => SITE + path;
const blank = (options = {}) =>
  loadScript({url: `${SITE}/static/blank`, ...options});

/**
 * A browser's database holding saved pages, their watch states and the
 * tag memo cache's artist names.
 * @param {!Array<!Object>} pages makeRecord fields.
 * @param {!Object<number, !Object>=} watches Watch states by page index.
 * @param {!Object<number, string>=} artists Cached names by artist id.
 * @return {!Promise<{indexedDB: !IDBFactory, records: !Array<!Object>}>}
 */
async function database(pages, watches = {}, artists = {}) {
  const indexedDB = new IDBFactory();
  const seeder = blank({indexedDB});
  const records = await seed(seeder, pages);
  for (const [index, watch] of Object.entries(watches)) {
    await putPageState(seeder, [records[index].id], {watch});
  }
  const names = Object.entries(artists).map(([id, name]) => [Number(id), name]);
  if (names.length) {
    await seeder.probe('writeTagCache')(1, {artists: new Map(names)},
        Date.now());
  }
  seeder.close();
  return {indexedDB, records};
}

/**
 * Danbooru answering `/x.json?…&limit=N&only=…` with the first N ids
 * listed for the path and decoded query without `limit` and `only`.
 */
function danbooru(lists) {
  return async (href) => {
    const url = new URL(href, SITE);
    const query = [...url.searchParams]
        .filter(([name]) => !['limit', 'only'].includes(name))
        .map(([name, value]) => `${name}=${value}`).join('&');
    const answer = lists[url.pathname + (query ? `?${query}` : '')];
    if (!answer) throw new Error(`unexpected request ${href}`);
    if (typeof answer === 'function') return answer();
    return jsonResponse(answer.map((id) => ({id}))
        .slice(0, Number(url.searchParams.get('limit'))));
  };
}

/** Opens a Danbooru page in a browser with that database. */
async function visit(path, indexedDB, lists = {}, options = {}) {
  const pfp = loadScript({
    url: at(path),
    body: danbooruBody('<p>content</p>'),
    indexedDB,
    fetch: danbooru(lists),
    ...options,
  });
  await pageReady(pfp);
  return pfp;
}

/** A page's watch state, or null. */
async function watchOf(pfp, id) {
  return plain((await pfp.probe('listPageStates')(1)).get(id)?.watch ?? null);
}

/** A watch state without the time of its check. */
function untimed(watch) {
  const {checkedAt, ...rest} = watch;
  assert.ok(Number.isFinite(checkedAt), 'a read is also a check');
  return rest;
}

/**
 * A visit's request: a post search's newest 20 posts with whether each is
 * deleted or banned (final review R27), a list's newest item.
 */
const checkUrl = (path) => at(path + (path.startsWith('/posts.json') ?
  '&limit=20&only=id%2Cis_deleted%2Cis_banned' : '&limit=1&only=id'));

test('which post searches are a tag\'s posts', () => {
  const pfp = blank();
  const tagOf = pfp.probe('searchedTag');
  const stored = (path) => pfp.probe('sanitizeUrl')(at(path)).url;
  for (const [path, want] of [
    ['/posts?tags=touhou', 'touhou'],
    ['/?tags=Touhou', 'touhou'],
    ['/posts?tags=touhou&page=1', 'touhou'],
    ['/posts?tags=touhou&limit=100', 'touhou'],
    ['/posts?tags=re:zero', 're:zero'],
    ['/posts?tags=+touhou+', 'touhou'],
    ['/posts?post[tags]=touhou', 'touhou'],
    ['/posts?tags=touhou&page=2', ''],
    ['/posts?tags=touhou&page=a5', ''],
    ['/posts?tags=touhou+rating:g', ''],
    ['/posts?tags=order:rank', ''],
    ['/posts?tags=touhou&random=true', ''],
    ['/posts', ''],
    ['/notes', ''],
    ['/wiki_pages/touhou', ''],
  ]) {
    assert.equal(tagOf(stored(path)), want, path);
  }
  pfp.close();
});

test('the saved pages under a path, through the address index',
    async () => {
      const pfp = blank();
      const [wiki, other] = await seed(pfp, [
        {url: '/wiki_pages/touhou'}, {url: '/wiki_pages/a'},
        {url: '/wiki_pages/b', deletedAt: 1}, {url: '/wiki_pages/c', userId: 2},
        {url: '/wiki_page_versions'}, {url: '/artists/1'}, {url: '/posts'},
      ]);
      const ids = (await pfp.probe('listPagesAt')(1, '/wiki_pages/'))
          .map((record) => record.id).sort();
      assert.deepEqual(ids, [wiki.id, other.id].sort());
      pfp.close();
    });

test('opening a watched search or list reads it', async () => {
  const old = Date.now() - 11 * MINUTE;
  const {indexedDB, records: [search, notes]} = await database([
    {url: '/posts?tags=touhou', watch: true},
    {url: '/notes', watch: true},
  ], {0: {seenId: 100, topId: 120, checkedAt: old}});

  const one = await visit('/posts?tags=touhou', indexedDB,
      {'/posts.json?tags=touhou': [130, 120]});
  await waitFor(async () => (await watchOf(one, search.id)).seenId === 130);
  const read = await watchOf(one, search.id);
  assert.deepEqual(untimed(read), {seenId: 130, topId: 130},
      'the newest item there is seen, also one posted since the check');
  assert.ok(read.checkedAt > old);
  assert.deepEqual(one.requests, [checkUrl('/posts.json?tags=touhou')]);
  const [record] = await storedRecords(one);
  assert.equal(record.updatedAt, search.updatedAt, 'nothing to sync');
  one.close();

  const two = await visit('/notes', indexedDB, {'/notes.json': [7]});
  await waitFor(async () => (await watchOf(two, notes.id)) !== null);
  assert.deepEqual(untimed(await watchOf(two, notes.id)),
      {seenId: 7, topId: 7}, 'no starting point: this is it');
  two.close();
});

test('a visit reads the newest post the search shows', async () => {
  // Final review R27: the JSON lists deleted and banned posts the gallery
  // hides (watch-check.test.mjs has the rule).
  const {indexedDB, records: [search]} = await database([
    {url: '/posts?tags=touhou', watch: true},
  ], {0: {seenId: 100, topId: 120, checkedAt: 1}});
  const one = await visit('/posts?tags=touhou', indexedDB, {
    '/posts.json?tags=touhou': () => jsonResponse([
      {id: 140, is_deleted: true, is_banned: false},
      {id: 135, is_deleted: false, is_banned: true},
      {id: 130, is_deleted: false, is_banned: false},
    ]),
  });
  await waitFor(async () => (await watchOf(one, search.id)).seenId === 130);
  assert.deepEqual(untimed(await watchOf(one, search.id)),
      {seenId: 130, topId: 130});
  one.close();
});

test('the last seen only grows', async () => {
  const {indexedDB, records: [lower, emptied]} = await database([
    {url: '/posts?tags=a', watch: true},
    {url: '/posts?tags=b', watch: true},
  ], {0: {seenId: 200, topId: 250, checkedAt: 1},
    1: {seenId: 5, checkedAt: 1}});
  const one = await visit('/posts?tags=a', indexedDB,
      {'/posts.json?tags=a': [150]});
  await waitFor(async () => (await watchOf(one, lower.id)).topId === 150);
  assert.deepEqual(untimed(await watchOf(one, lower.id)),
      {seenId: 200, topId: 150});
  one.close();
  const two = await visit('/posts?tags=b', indexedDB, {'/posts.json?tags=b': []});
  await waitFor(async () => (await watchOf(two, emptied.id)).topId === 0);
  assert.deepEqual(untimed(await watchOf(two, emptied.id)),
      {seenId: 5, topId: 0});
  two.close();
});

test('pages that opening does not read', async () => {
  const watch = {seenId: 1, topId: 2, checkedAt: 1};
  const {indexedDB, records} = await database([
    {url: '/posts?tags=touhou', watch: true},
    {url: '/posts?tags=a'},
    {url: '/wiki_pages/touhou', watch: true},
    {url: '/artists/11', watch: true},
    {url: '/wiki_pages/b'},
  ], {0: watch, 2: watch, 3: watch}, {11: 'ningen_mame'});
  for (const [path, options] of [
    ['/posts?tags=a', {}],
    ['/posts?tags=b', {}],
    ['/wiki_pages/touhou', {}],
    ['/artists/11', {}],
    ['/posts?tags=touhou&page=2', {}],
    ['/posts?tags=touhou', {userId: null}],
  ]) {
    const pfp = await visit(path, indexedDB, {}, options);
    await settle();
    assert.deepEqual(pfp.requests, [], `${path} ${JSON.stringify(options)}`);
    for (const index of [0, 2, 3]) {
      assert.deepEqual(await watchOf(pfp, records[index].id), watch);
    }
    pfp.close();
  }
});

test('a wiki or artist page is read through the posts with its tag',
    async () => {
      const watch = {seenId: 1, topId: 2, checkedAt: 1};
      const {indexedDB, records} = await database([
        {url: '/wiki_pages/Touhou', watch: true},
        {url: '/posts?tags=touhou', watch: true},
        {url: '/artists/11', watch: true},
        {url: '/artists/12', watch: true},
        {url: '/wiki_pages/touhou', watch: true, userId: 2},
        {url: '/wiki_pages/touhou'},
      ], {0: watch, 1: watch, 2: watch, 3: watch}, {11: 'ningen_mame'});
      const [wiki, search, artist, unnamed, theirs, unwatched] = records;

      const one = await visit('/posts?tags=touhou', indexedDB,
          {'/posts.json?tags=touhou': [9]});
      await waitFor(async () => (await watchOf(one, wiki.id)).seenId === 9);
      assert.deepEqual(one.requests, [checkUrl('/posts.json?tags=touhou')],
          'one request for both');
      for (const page of [wiki, search]) {
        assert.deepEqual(untimed(await watchOf(one, page.id)),
            {seenId: 9, topId: 9}, page.url);
      }
      for (const page of [artist, unnamed, theirs, unwatched]) {
        assert.deepEqual(await watchOf(one, page.id),
            page === artist || page === unnamed ? watch : null, page.url);
      }
      one.close();

      const two = await visit('/posts?tags=Ningen_Mame&page=1', indexedDB,
          {'/posts.json?tags=Ningen_Mame': [8]});
      await waitFor(async () => (await watchOf(two, artist.id)).seenId === 8);
      assert.deepEqual(two.requests,
          [checkUrl('/posts.json?tags=Ningen_Mame')]);
      two.close();

      for (const path of ['/posts?tags=wlop', '/posts?tags=touhou+rating:g']) {
        const pfp = await visit(path, indexedDB);
        await settle();
        assert.deepEqual(pfp.requests, [],
            `${path}: an artist not in the cache is not asked about`);
        assert.deepEqual(await watchOf(pfp, unnamed.id), watch);
        pfp.close();
      }
    });

test('a failed read changes nothing', async () => {
  const watch = {seenId: 1, topId: 2, checkedAt: 1};
  const {indexedDB, records: [search]} = await database(
      [{url: '/posts?tags=a', watch: true}], {0: watch});
  for (const answer of [
    () => jsonResponse({success: false}, 500),
    () => jsonResponse([{id: 'x'}]),
  ]) {
    const pfp = await visit('/posts?tags=a', indexedDB,
        {'/posts.json?tags=a': answer});
    await waitFor(() => pfp.warnings.some((w) => /watched page not read/
        .test(w)));
    assert.deepEqual(await watchOf(pfp, search.id), watch);
    pfp.close();
  }
});

test('"new only" sees what the last check found', async () => {
  const pfp = blank();
  const seen = pfp.probe('markWatchSeen');
  const [fresh, none, ahead, off, moved] = await seed(pfp, [
    {url: '/posts?tags=a', watch: true},
    {url: '/posts?tags=b', watch: true},
    {url: '/posts?tags=c', watch: true},
    {url: '/posts?tags=d'},
    {url: '/posts?tags=e', watch: true},
  ]);
  await putPageState(pfp, [fresh.id, off.id, moved.id],
      {watch: {seenId: 5, topId: 9, checkedAt: 1}});
  await putPageState(pfp, [ahead.id], {watch: {seenId: 9, topId: 7}});
  const located = ({id, url}) => ({id, url});
  assert.equal(await seen(1, located(fresh)), true);
  assert.deepEqual(await watchOf(pfp, fresh.id),
      {seenId: 9, topId: 9, checkedAt: 1}, 'no request, no new check');
  assert.equal(await seen(1, located(fresh)), false, 'nothing new now');
  assert.equal((await storedRecords(pfp))[0].updatedAt, fresh.updatedAt);
  assert.equal(await seen(1, located(none)), false, 'no state');
  assert.equal(await seen(1, located(ahead)), false);
  assert.deepEqual(await watchOf(pfp, ahead.id), {seenId: 9, topId: 7},
      'the last seen never goes down');
  assert.equal(await seen(1, located(off)), false, 'not watched');
  assert.equal(await seen(1, {id: moved.id, url: at('/posts?tags=z')}),
      false, 'another address');
  assert.equal(await seen(2, located(moved)), false, 'another account');
  pfp.close();
});
