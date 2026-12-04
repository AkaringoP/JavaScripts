/**
 * The tag memo cache (A2.3): artist names and tag categories Danbooru
 * gave, in a per-account row of the settings store, fresh for a week,
 * capped, never mixed with the settings.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {BASE_TIME, SITE, loadScript} from './harness.mjs';

const DAY = 24 * 60 * 60 * 1000;

function script(indexedDB = new IDBFactory()) {
  const pfp = loadScript({url: `${SITE}/static/blank`, indexedDB});
  return {
    pfp,
    indexedDB,
    read: async (userId, now) => {
      const cache = await pfp.probe('readTagCache')(userId, now);
      return {
        artists: Object.fromEntries([...cache.artists]),
        categories: Object.fromEntries([...cache.categories]),
        ...(cache.unnamedArtists.size ?
          {unnamed: [...cache.unnamedArtists]} : {}),
      };
    },
    write: (userId, update, now) =>
      pfp.probe('writeTagCache')(userId, update, now),
    rawRow: (key) => pfp.probe('withStore')('settings', 'readonly',
        (store) => pfp.probe('requestToPromise')(store.get(key))),
    putRow: (key, value) => pfp.probe('withStore')('settings', 'readwrite',
        (store) => pfp.probe('requestToPromise')(store.put({key, value}))),
  };
}

test('answers are kept per account and read back', async () => {
  const s = script();
  const C = s.pfp.probe('TAG_CATEGORY');
  assert.deepEqual(await s.read(1, BASE_TIME),
      {artists: {}, categories: {}}, 'nothing yet');
  await s.write(1, {
    artists: new Map([[10, 'bkub']]),
    categories: new Map([['bkub', C.artist], ['touhou', C.copyright]]),
  }, BASE_TIME);
  await s.write(1, {categories: new Map([['smile', C.general]])},
      BASE_TIME + 1);
  assert.deepEqual(await s.read(1, BASE_TIME + 2), {
    artists: {10: 'bkub'},
    categories: {bkub: 1, touhou: 3, smile: 0},
  });
  assert.deepEqual(await s.read(2, BASE_TIME + 2),
      {artists: {}, categories: {}}, 'another account sees none of it');
  // Its own row: the settings stay as they were.
  assert.equal(await s.rawRow('global'), undefined);
  assert.ok(await s.rawRow('tagCache:1'));
  s.pfp.close();
});

test('an answer is fresh for a week; a newer one replaces it', async () => {
  const s = script();
  await s.write(1, {artists: new Map([[10, 'old_name']])}, BASE_TIME);
  assert.deepEqual((await s.read(1, BASE_TIME + 7 * DAY - 1)).artists,
      {10: 'old_name'});
  assert.deepEqual((await s.read(1, BASE_TIME + 7 * DAY)).artists, {},
      'a week old: asked again');
  assert.deepEqual((await s.read(1, BASE_TIME - 1)).artists, {},
      'stored ahead of now (clock set back): not fresh');
  await s.write(1, {artists: new Map([[10, 'new_name']])},
      BASE_TIME + 8 * DAY);
  assert.deepEqual((await s.read(1, BASE_TIME + 8 * DAY)).artists,
      {10: 'new_name'});
  const row = await s.rawRow('tagCache:1');
  assert.equal(row.value.artists.length, 1, 'one entry per artist');
  s.pfp.close();
});

test('artists: as many as a list has artist pages; tags: 2000', async () => {
  // Final review R38: past 2000 artists with memos, every page with a tag
  // box asked for names again.
  const s = script();
  const artists = (from, count) => new Map(Array.from({length: count},
      (_, i) => [from + i, `artist_${from + i}`]));
  await s.write(1, {artists: artists(1, 6000)}, BASE_TIME);
  await s.write(1, {artists: artists(6001, 4001)}, BASE_TIME + 1);
  const read = (await s.read(1, BASE_TIME + 2)).artists;
  assert.equal(Object.keys(read).length, 10000);
  assert.ok(!(1 in read) && 2 in read && 10001 in read, 'the oldest went');
  s.pfp.close();
});

test('an artist Danbooru gave no name for waits a day', async () => {
  const s = script();
  await s.write(1, {artists: new Map([[10, 'bkub']]), unnamedArtists: [12]},
      BASE_TIME);
  assert.deepEqual(await s.read(1, BASE_TIME + DAY - 1),
      {artists: {10: 'bkub'}, categories: {}, unnamed: [12]});
  assert.deepEqual(await s.read(1, BASE_TIME + DAY),
      {artists: {10: 'bkub'}, categories: {}}, 'a day on: asked again');
  await s.write(1, {artists: new Map([[12, 'zun']])}, BASE_TIME + 2);
  assert.deepEqual(await s.read(1, BASE_TIME + 3),
      {artists: {10: 'bkub', 12: 'zun'}, categories: {}}, 'named since');
  s.pfp.close();
});

test('each list keeps its 2000 most recent answers', async () => {
  const s = script();
  const many = (from, count) => new Map(Array.from({length: count},
      (_, i) => [`tag_${from + i}`, 0]));
  await s.write(1, {categories: many(0, 1500)}, BASE_TIME);
  await s.write(1, {categories: many(1500, 1000)}, BASE_TIME + 1);
  const {categories} = await s.read(1, BASE_TIME + 2);
  const names = Object.keys(categories);
  assert.equal(names.length, 2000);
  assert.ok(!('tag_0' in categories), 'the oldest went first');
  assert.ok('tag_500' in categories && 'tag_2499' in categories);
  s.pfp.close();
});

test('a damaged row reads as what is still well formed', async () => {
  const s = script();
  await s.putRow('tagCache:1', 'not an object');
  assert.deepEqual(await s.read(1, BASE_TIME),
      {artists: {}, categories: {}});
  await s.putRow('tagCache:1', {
    artists: [[10, 'bkub', BASE_TIME], [0, 'zero', BASE_TIME],
      ['11', 'string id', BASE_TIME], [12, 5, BASE_TIME], [13, 'x'],
      [14, 'no time', 'soon'], 'junk'],
    categories: [['touhou', 3, BASE_TIME], ['bad', 2, BASE_TIME],
      ['', 0, BASE_TIME], [5, 0, BASE_TIME]],
  });
  assert.deepEqual(await s.read(1, BASE_TIME + 1),
      {artists: {10: 'bkub'}, categories: {touhou: 3}});
  await s.write(1, {artists: new Map([[20, 'zun']])}, BASE_TIME + 2);
  const row = await s.rawRow('tagCache:1');
  assert.deepEqual(row.value.artists.map(([id]) => id), [10, 20],
      'writing drops the damage');
  s.pfp.close();
});

test('two tabs writing at once both keep their answers', async () => {
  const indexedDB = new IDBFactory();
  const a = script(indexedDB);
  const b = script(indexedDB);
  await Promise.all([
    a.write(1, {artists: new Map([[1, 'one']])}, BASE_TIME),
    b.write(1, {artists: new Map([[2, 'two']])}, BASE_TIME),
  ]);
  assert.deepEqual((await a.read(1, BASE_TIME)).artists,
      {1: 'one', 2: 'two'});
  a.pfp.close();
  b.pfp.close();
});
