import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {SITE, loadScript, pageStateIds, plain, putPageState, seed, settle,
  storedRecords} from './harness.mjs';

const DB_NAME = 'PersonalFavoritePagesDB';

const DAY = 24 * 60 * 60 * 1000;

/**
 * A script on a blank page with its storage functions, run as the logged-in
 * account (id 1) unless a test passes another.
 * @param {!Object=} options loadScript options.
 */
function storage(options = {}) {
  const pfp = loadScript({url: `${SITE}/static/blank`, ...options});
  const fn = (name) => pfp.probe(name);
  return {
    pfp,
    save: (fields, userId = 1) => fn('savePage')(userId, fields),
    update: (id, changes, userId = 1) => fn('updatePage')(userId, id, changes),
    remove: (ids, userId = 1) => fn('deletePages')(userId, ids),
    pin: (id, pinned, userId = 1) => fn('setPagePinned')(userId, id, pinned),
    records: (userId = 1) => storedRecords(pfp, userId),
  };
}

const at = (path) => SITE + path;
const urls = (records) => records.map((record) =>
  record.url.slice(SITE.length));

test('saving stores a sanitized record at the top of the list', async () => {
  const {save, records} = storage();
  const first = plain(await save({url: at('/posts?tags=a&z=1'), title: 'A'}));
  const second = plain(await save({
    url: at('/wiki_pages/b'), title: '  B  ', memo: ' note\nline ',
  }));
  assert.equal(first.url, at('/posts?tags=a'));
  assert.equal(first.type, 'post-search');
  assert.equal(first.userId, 1);
  assert.equal(first.pinned, false);
  assert.equal(first.deletedAt, null);
  assert.equal(first.createdAt, first.updatedAt);
  assert.deepEqual([second.title, second.memo, second.type],
      ['B', 'note\nline ', 'wiki']);
  assert.equal(second.sortOrder, first.sortOrder - 1000, 'new goes on top');
  assert.deepEqual(urls(await records()), ['/wiki_pages/b', '/posts?tags=a']);
});

test('a refused address is never stored', async () => {
  const {save, records} = storage();
  await assert.rejects(save({url: at('/login'), title: 'Login'}),
      /^Error: url rejected: /);
  await assert.rejects(
      save({url: 'https://example.com/posts', title: 'Elsewhere'}),
      /url rejected/);
  assert.deepEqual(await records(), []);
});

test('an empty title falls back to the address; long text is cut',
    async () => {
      const {save} = storage();
      const untitled = await save({url: at('/posts?tags=blue+sky'),
        title: ' '});
      assert.equal(untitled.title, '/posts?tags=blue sky');
      const long = await save({
        url: at('/pools/1'),
        title: '가'.repeat(301),
        memo: '😀'.repeat(1001),
      });
      assert.equal(Array.from(long.title).length, 300);
      assert.equal(Array.from(long.memo).length, 1000,
          'counted in characters, so no emoji is cut in half');
    });

test('saving a saved address edits it in place', async () => {
  const {pfp, save, records} = storage();
  const first = await save({url: at('/pools/1'), title: 'Old', memo: 'm'});
  pfp.window.Date.now = () => first.updatedAt + 5000;
  const again = await save({url: at('/pools/1'), title: 'New'});
  assert.equal(again.id, first.id);
  assert.equal(again.sortOrder, first.sortOrder);
  assert.equal(again.createdAt, first.createdAt);
  assert.equal(again.updatedAt, first.updatedAt + 5000);
  assert.deepEqual([again.title, again.memo], ['New', '']);
  assert.equal((await records()).length, 1);
});

test('saving a removed address brings its record back on top', async () => {
  const {pfp, save, remove, records} = storage();
  const pool = await save({url: at('/pools/1'), title: 'Pool'});
  await save({url: at('/pools/2'), title: 'Other'});
  await pfp.probe('setPagePinned')(1, pool.id, true);
  await remove([pool.id]);
  const back = await save({url: at('/pools/1'), title: 'Pool again'});
  assert.equal(back.id, pool.id, 'same id, so other devices merge it');
  assert.equal(back.deletedAt, null);
  assert.equal(back.pinned, false);
  const stored = await records();
  assert.equal(stored[0].id, pool.id);
  assert.equal(stored.length, 2);
});

test('two tabs saving one address make one record', async () => {
  const indexedDB = new IDBFactory();
  const one = storage({indexedDB});
  const two = storage({indexedDB});
  await Promise.all([
    one.save({url: at('/pools/1'), title: 'From one'}),
    two.save({url: at('/pools/1'), title: 'From two'}),
  ]);
  const stored = await one.records();
  assert.equal(stored.length, 1);
});

test('the 10,000th page fits, the next does not; edits still work',
    async () => {
      const {pfp, save, remove, records} = storage();
      const fields = Array.from({length: 10000}, (_, i) =>
        ({url: `/posts/${i + 1}`, title: `Post ${i + 1}`}));
      const seeded = await seed(pfp, fields);
      await assert.rejects(save({url: at('/pools/1'), title: 'One more'}),
          /^Error: list full$/);
      const edited = await save({url: at('/posts/5'), title: 'Edited'});
      assert.equal(edited.id, seeded[4].id);
      await remove([seeded[0].id]);
      await save({url: at('/pools/1'), title: 'Fits now'});
      await assert.rejects(save({url: at('/posts/1'), title: 'Revived'}),
          /list full/, 'bringing back a removal needs room too');
      assert.equal((await records()).length, 10001);
      // Undo needs room as well.
      const removal = await pfp.probe('removePages')(1, [seeded[1].id]);
      await save({url: at('/pools/2'), title: 'Took its place'});
      await assert.rejects(pfp.probe('restorePages')(1, removal),
          /list full/);
    });

test('Undo puts removed pages back as they were, newer, so a sync takes ' +
    'them back too', async () => {
  const {pfp, records} = storage();
  const seeded = await seed(pfp, [
    {url: '/pools/1', title: 'Pinned', memo: 'note ', pinned: true},
    {url: '/posts?tags=cat', title: 'Cats', watch: true},
    {url: '/pools/3', title: 'Stays'},
  ]);
  await putPageState(pfp, [seeded[1].id], {watch: {seenId: 5, topId: 9}});
  const removal = await pfp.probe('removePages')(1,
      [seeded[0].id, seeded[1].id, seeded[1].id, 'no-such-id']);
  assert.equal(removal.pages.length, 2);
  const gone = await records();
  assert.equal(gone[0].title, '/pools/1', 'the tombstone lost its title');
  assert.equal(gone[0].deletedAt, removal.at);

  assert.equal(await pfp.probe('restorePages')(1, removal), 2);
  const back = await records();
  for (const [i, record] of back.slice(0, 2).entries()) {
    const {updatedAt, ...rest} = record;
    const {updatedAt: before, ...was} = seeded[i];
    assert.deepEqual(rest, was);
    assert.ok(updatedAt > removal.at, 'newer than the removal');
  }
  // The watch is back, its starting point to be taken again.
  assert.equal(back[1].watch, true);
  const states = await pfp.probe('listPageStates')(1);
  assert.equal(states.get(seeded[1].id)?.watch ?? null, null);
  // A second Undo finds nothing to put back.
  assert.equal(await pfp.probe('restorePages')(1, removal), 0);
});

test('Undo leaves alone a page saved again, synced over, purged or of ' +
    'another account', async () => {
  const {pfp, save, update, records} = storage();
  const seeded = await seed(pfp, [
    {url: '/pools/1', title: 'Saved again'},
    {url: '/pools/2', title: 'Synced over'},
    {url: '/pools/3', title: 'Purged'},
    {url: '/pools/4', title: 'Untouched'},
  ]);
  const removal = await pfp.probe('removePages')(1,
      seeded.map((record) => record.id));
  await save({url: at('/pools/1'), title: 'Anew'});
  // As a sync's merge writes a newer tombstone from another device.
  const tombstone = (await records())[1];
  await pfp.probe('withStore')('pages', 'readwrite', (store) =>
    pfp.probe('requestToPromise')(store.put(
        {...tombstone, updatedAt: removal.at + 5, deletedAt: removal.at + 5})));
  await pfp.probe('withStore')('pages', 'readwrite', (store) =>
    pfp.probe('requestToPromise')(store.delete(seeded[2].id)));

  assert.equal(await pfp.probe('restorePages')(2, removal), 0,
      'another account puts back nothing');
  assert.equal(await pfp.probe('restorePages')(1, removal), 1);
  const after = await records();
  assert.deepEqual(after.map((r) => [r.title, r.deletedAt === null]), [
    ['Anew', true],
    ['/pools/2', false],
    ['Untouched', true],
  ]);
});

test('editing changes the title, memo and address through the gate',
    async () => {
      const {update, save, records} = storage();
      const page = await save({url: at('/pools/1'), title: 'Pool'});
      const next = await update(page.id,
          {url: at('/wiki_pages/a?api_key=x'), title: '', memo: ' m '});
      assert.equal(next.url, at('/wiki_pages/a'));
      assert.equal(next.type, 'wiki');
      assert.equal(next.title, '/wiki_pages/a');
      assert.equal(next.memo, 'm ');
      await assert.rejects(update(page.id, {url: at('/session/new')}),
          /url rejected/);
      assert.equal((await records())[0].url, at('/wiki_pages/a'));
    });

test('an edit cannot take an address another page holds', async () => {
  const {update, save, remove, records} = storage();
  const a = await save({url: at('/pools/1'), title: 'A'});
  const b = await save({url: at('/pools/2'), title: 'B'});
  await assert.rejects(update(a.id, {url: at('/pools/2')}),
      /url already saved/);
  await remove([b.id]);
  await update(a.id, {url: at('/pools/2')});
  const stored = await records();
  assert.deepEqual(stored.map((r) => [r.id, r.url]), [[a.id, at('/pools/2')]],
      'the removal that held the address gives way');
});

test('removals become tombstones; other accounts are out of reach',
    async () => {
      const {pfp, save, remove, records} = storage();
      const a = await save({url: at('/pools/1'), title: 'A'});
      const b = await save({url: at('/pools/2'), title: 'B'});
      const theirs = await save({url: at('/pools/1'), title: 'Theirs'}, 2);
      pfp.window.Date.now = () => b.updatedAt + 1000;
      assert.equal(await remove([a.id, a.id, theirs.id, 'missing']), 1);
      assert.equal(await remove([a.id]), 0, 'already removed');
      const stored = await records();
      const removed = stored.find((r) => r.id === a.id);
      assert.equal(removed.deletedAt, b.updatedAt + 1000);
      assert.equal(removed.updatedAt, b.updatedAt + 1000);
      assert.equal(stored.find((r) => r.id === b.id).deletedAt, null);
      assert.equal((await records(2))[0].deletedAt, null);
      assert.deepEqual(
          plain(await pfp.probe('listPages')(1)).map((r) => r.id), [b.id]);
      await assert.rejects(pfp.probe('updatePage')(1, a.id, {title: 'x'}),
          /page not found/);
      await assert.rejects(pfp.probe('updatePage')(1, theirs.id, {title: 'x'}),
          /page not found/);
    });

test('tombstones go after 30 days, and only those', async () => {
  const {pfp, records} = storage();
  const now = Date.now();
  await seed(pfp, [
    {url: '/pools/1', deletedAt: now - 31 * DAY},
    {url: '/pools/2', deletedAt: now - 29 * DAY},
    {url: '/pools/3'},
    {url: '/pools/4', deletedAt: now - 40 * DAY, userId: 2},
  ]);
  assert.equal(await pfp.probe('purgeTombstones')(1), 1);
  assert.deepEqual(urls(await records()), ['/pools/2', '/pools/3']);
  assert.equal((await records(2)).length, 1);
});

test('a tombstone purged for good takes its page state along', async () => {
  const {pfp} = storage();
  const now = Date.now();
  const [gone, young, active, theirs] = await seed(pfp, [
    {url: '/pools/1', deletedAt: now - 31 * DAY},
    {url: '/pools/2', deletedAt: now - 29 * DAY},
    {url: '/pools/3'},
    {url: '/pools/4', deletedAt: now - 40 * DAY, userId: 2},
  ]);
  await putPageState(pfp, [gone.id, young.id, active.id, theirs.id]);
  assert.equal(await pfp.probe('purgeTombstones')(1), 1);
  assert.deepEqual(await pageStateIds(pfp),
      [young.id, active.id, theirs.id].sort());
});

test('a new address clears the page state; other edits keep it',
    async () => {
      const {pfp, update} = storage();
      const [page, holder, other] = await seed(pfp, [
        {url: '/pools/1'},
        {url: '/pools/2', deletedAt: Date.now()},
        {url: '/pools/3'},
      ]);
      await putPageState(pfp, [page.id, holder.id, other.id]);
      await update(page.id, {title: 'Renamed', memo: 'm'});
      assert.equal((await pageStateIds(pfp)).length, 3,
          'title and memo keep it');
      await update(page.id, {url: at('/pools/2')});
      assert.deepEqual(await pageStateIds(pfp), [other.id],
          'the moved page and the tombstone it replaced lose theirs');
      await assert.rejects(update(other.id, {url: at('/pools/2')}),
          /url already saved/);
      assert.deepEqual(await pageStateIds(pfp), [other.id],
          'a refused edit changes nothing');
    });

test('a pin goes to the end of the pinned pages, an unpin to the top of ' +
    'the rest', async () => {
  const {pfp, pin, records} = storage();
  await seed(pfp, [
    {url: '/pools/1', pinned: true},
    {url: '/pools/2', pinned: true},
    {url: '/pools/3'},
    {url: '/pools/4'},
  ]);
  const shown = async () => urls(
      plain(pfp.probe('sortPages')(await records(), 'custom', 'asc')));
  await pin('seed-0003', true);
  assert.deepEqual(await shown(),
      ['/pools/1', '/pools/2', '/pools/4', '/pools/3']);
  await pin('seed-0000', false);
  assert.deepEqual(await shown(),
      ['/pools/2', '/pools/4', '/pools/1', '/pools/3']);
  const before = await records();
  await pin('seed-0003', true);
  assert.deepEqual(await records(), before, 'pinning a pinned page: no-op');
});

test('new places are stored together, and only for pages that move',
    async () => {
      const {pfp, records} = storage();
      await seed(pfp, [{url: '/pools/1'}, {url: '/pools/2'},
        {url: '/pools/3', updatedAt: 1}]);
      pfp.window.Date.now = () => 1234;
      const [, , third] = await records();
      await pfp.probe('reorderPages')(1,
          [['seed-0000', 1500], ['seed-0002', third.sortOrder]]);
      const stored = await records();
      assert.deepEqual(urls(stored), ['/pools/2', '/pools/1', '/pools/3']);
      assert.deepEqual(stored.map((r) => r.updatedAt === 1234),
          [false, true, false], 'a page left in its place is not stamped');
      // All or none: one page that is not the account's stops the rest.
      await assert.rejects(pfp.probe('reorderPages')(1,
          [['seed-0001', 9000], ['no-such-page', 0]]), /page not found/);
      await assert.rejects(pfp.probe('reorderPages')(2, [['seed-0000', 0]]),
          /page not found/);
      assert.deepEqual(urls(await records()),
          ['/pools/2', '/pools/1', '/pools/3']);
    });

test('a failing transaction leaves nothing behind', async () => {
  const {pfp, records} = storage();
  const withStore = pfp.probe('withStore');
  const requestToPromise = pfp.probe('requestToPromise');
  const record = (await seed(pfp, [{url: '/pools/1'}]))[0];
  await assert.rejects(withStore('pages', 'readwrite', async (store) => {
    await requestToPromise(store.put({...record, id: 'other-id-1',
      url: at('/pools/2')}));
    await requestToPromise(store.delete(record.id));
    throw new Error('stop here');
  }), /stop here/);
  assert.deepEqual(urls(await records()), ['/pools/1']);
});

test('one address per account, not per browser', async () => {
  const {pfp, save} = storage();
  await save({url: at('/pools/1'), title: 'Mine'});
  await save({url: at('/pools/1'), title: 'Theirs'}, 2);
  const mine = await pfp.probe('getPageByUrl')(1, at('/pools/1'));
  const theirs = await pfp.probe('getPageByUrl')(2, at('/pools/1'));
  assert.equal(mine.title, 'Mine');
  assert.equal(theirs.title, 'Theirs');
  assert.notEqual(mine.id, theirs.id);
  assert.equal(await pfp.probe('countPages')(3), 0);
});

test('a topic or report counts as saved whatever page or date it shows',
    async () => {
      const {pfp, save} = storage();
      const find = (path) => pfp.probe('findSavedPage')(1, at(path));
      const topic = await save({url: at('/forum_topics/7?page=last'),
        title: 'Topic'});
      const report = await save({
        url: at('/reports/posts?search%5Bto%5D=latest'), title: 'Report',
      });
      assert.equal((await find('/forum_topics/7?page=3')).id, topic.id);
      assert.equal((await find('/forum_topics/7')).id, topic.id);
      assert.equal(await find('/forum_topics/8?page=3'), null);
      assert.equal(
          (await find('/reports/posts?search%5Bto%5D=2026-01-01')).id,
          report.id);
      const exact = await save({url: at('/forum_topics/7?page=3'),
        title: 'Page 3'});
      assert.equal((await find('/forum_topics/7?page=3')).id, exact.id,
          'an exact match comes first');
    });

test('settings: only known fields are kept, damage falls back',
    async () => {
  const indexedDB = new IDBFactory();
  const {pfp} = storage({indexedDB});
  const read = (row) => plain(pfp.probe('readSettings')(row));
  const defaults = plain(pfp.probe('DEFAULT_SETTINGS'));
  assert.deepEqual(defaults, {defaultSort: 'custom',
    defaultSortDir: 'desc', showMemoBand: true, showTagFlags: true,
    quickSave: true, openLatest: true, newFirst: true, confirmRemove: true,
    pageSize: 20},
  'every switch on, 20 rows');
  for (const damaged of [null, [], 'x', {defaultSort: 'nope',
    defaultSortDir: 'up', showMemoBand: 'no', showTagFlags: 1,
    quickSave: null, openLatest: 'yes', newFirst: 0, confirmRemove: 'no',
    pageSize: 30, hotkeySave: {code: 'KeyX', shiftKey: false}}]) {
    assert.deepEqual(read(damaged), defaults);
  }
  assert.deepEqual(read({defaultSort: 'title', defaultSortDir: 'desc',
    showMemoBand: false, showTagFlags: false, quickSave: false,
    openLatest: false, newFirst: false, confirmRemove: false,
    pageSize: 100}), {defaultSort: 'title',
    defaultSortDir: 'desc', showMemoBand: false, showTagFlags: false,
    quickSave: false, openLatest: false, newFirst: false,
    confirmRemove: false, pageSize: 100});
  await pfp.probe('saveSettings')({defaultSort: 'type'});
  await pfp.probe('saveSettings')({showMemoBand: false});
  await pfp.probe('saveSettings')({defaultSortDir: 'desc', extra: 1});
  await pfp.probe('saveSettings')({pageSize: 50, quickSave: false});
  await pfp.probe('saveSettings')({confirmRemove: false});
  const other = storage({indexedDB}).pfp;
  const expected = {...defaults, defaultSort: 'type', defaultSortDir: 'desc',
    showMemoBand: false, pageSize: 50, quickSave: false,
    confirmRemove: false};
  assert.deepEqual(plain(await other.probe('getSettings')()), expected);
  const row = await pfp.probe('withStore')('settings', 'readonly',
      (store) => pfp.probe('requestToPromise')(store.get('global')));
  assert.deepEqual(plain(row.value), expected, 'nothing else stored');
});

test('a daily check is claimed once a day per account and kind',
    async () => {
  const indexedDB = new IDBFactory();
  const {pfp} = storage({indexedDB});
  const claim = (now, userId = 1, kind = 'alias') =>
    pfp.probe('claimDailyCheck')(userId, kind, now);
  const t = 1_800_000_000_000;
  assert.equal(await claim(t), 0, 'never checked');
  assert.equal(await claim(t + DAY - 1), null, 'not due yet');
  assert.equal(await claim(t + 1, 2), 0, 'each account has its own');
  assert.equal(await claim(t + 1, 1, 'pool'), 0, 'each kind has its own');
  assert.equal(await claim(t + DAY), t);
  assert.equal(await claim(t - DAY), t + DAY,
      'a clock set back holds nothing up');
  await pfp.probe('restoreDailyCheckTime')(1, 'alias', 5);
  assert.equal(await claim(t + 2, 1, 'pool'), null,
      'putting one time back leaves the other kinds');
  assert.equal(await claim(t), 5, 'a failed check puts the time back');

  const tabs = [storage({indexedDB}).pfp, storage({indexedDB}).pfp];
  const later = t + 10 * DAY;
  const claims = await Promise.all(tabs.map((tab) =>
    tab.probe('claimDailyCheck')(1, 'alias', later)));
  assert.equal(claims.filter((value) => value !== null).length, 1,
      'two tabs at once: one checks');
});

test('a newer version in another tab is not blocked by this one',
    async () => {
      const indexedDB = new IDBFactory();
      const {pfp} = storage({indexedDB});
      await pfp.probe('listPages')(1);
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 3);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('blocked'));
      });
      assert.equal(db.version, 3);
      db.close();
      assert.ok(!pfp.warnings.some((text) => text.includes('blocked')));
    });

/**
 * Writes the database v2.1.x and older leave behind (version 1: `pages`
 * and `settings`, with their indexes as they were).
 * @param {!IDBFactory} indexedDB
 * @param {!Array<!Object>} records `pages` records, stored as they are.
 * @param {!Array<!Object>} rows `settings` rows.
 */
async function versionOneDatabase(indexedDB, records, rows) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const pages = request.result.createObjectStore('pages', {keyPath: 'id'});
      pages.createIndex('by_user', 'userId');
      pages.createIndex('by_user_url', ['userId', 'url'], {unique: true});
      pages.createIndex('by_user_created', ['userId', 'createdAt']);
      pages.createIndex('by_user_order', ['userId', 'sortOrder']);
      request.result.createObjectStore('settings', {keyPath: 'key'});
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['pages', 'settings'], 'readwrite');
    records.forEach((record) => tx.objectStore('pages').put(record));
    rows.forEach((row) => tx.objectStore('settings').put(row));
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

/**
 * The database's shape as stored: version, and for each store its key
 * path and indexes (name → key path).
 * @param {!IDBFactory} indexedDB
 */
async function schemaOf(indexedDB) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const tx = db.transaction([...db.objectStoreNames], 'readonly');
  const stores = Object.fromEntries([...db.objectStoreNames].map((name) => {
    const store = tx.objectStore(name);
    const indexes = Object.fromEntries([...store.indexNames].map((index) =>
      [index, store.index(index).keyPath]));
    return [name, {keyPath: store.keyPath, indexes}];
  }));
  const version = db.version;
  db.close();
  return plain({version, stores});
}

const SCHEMA_2 = {
  version: 2,
  stores: {
    page_state: {keyPath: 'id', indexes: {by_user: 'userId'}},
    pages: {
      keyPath: 'id',
      indexes: {
        by_user: 'userId',
        by_user_created: ['userId', 'createdAt'],
        by_user_order: ['userId', 'sortOrder'],
        by_user_url: ['userId', 'url'],
      },
    },
    settings: {keyPath: 'key', indexes: {}},
  },
};

test('a new database starts at version 2 with page_state', async () => {
  const indexedDB = new IDBFactory();
  const {save} = storage({indexedDB});
  await save({url: at('/pools/1')});
  assert.deepEqual(await schemaOf(indexedDB), SCHEMA_2);
});

test('an older version open in another tab lets the upgrade through',
    async () => {
      const indexedDB = new IDBFactory();
      await versionOneDatabase(indexedDB, [], []);
      const older = await new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      // What v1.0.2 up to v2.1.x do when a newer version opens the database.
      let released = false;
      older.onversionchange = () => {
        older.close();
        released = true;
      };
      const {pfp, save} = storage({indexedDB});
      await save({url: at('/pools/1')});
      assert.ok(released, 'the older tab was asked to let go');
      assert.ok(!pfp.warnings.some((text) => text.includes('blocked')));
      assert.equal((await schemaOf(indexedDB)).version, 2);
    });

test('a version 1 database keeps every record and gains page_state',
    async () => {
      const indexedDB = new IDBFactory();
      const old = {
        id: 'old-1', userId: 1, url: at('/pools/1'), title: 'Old pool',
        memo: 'kept as it was', type: 'pool', sortOrder: 1000,
        pinned: true, createdAt: 1, updatedAt: 2, deletedAt: null,
        tagMemo: false,
      };
      const tombstone = {
        ...old, id: 'old-2', url: at('/pools/2'), pinned: false,
        sortOrder: 2000, deletedAt: Date.now() - DAY,
      };
      const other = {...old, id: 'old-3', userId: 2};
      const checkedAt = Date.now() - 60_000;
      await versionOneDatabase(indexedDB, [old, tombstone, other], [
        {key: 'global', value: {pageSize: 100}},
        {key: 'aliasCheckedAt:1', value: checkedAt},
      ]);

      const {pfp, records} = storage({indexedDB});
      assert.deepEqual(await records(), [old, tombstone]);
      assert.deepEqual(await records(2), [other]);
      assert.equal((await pfp.probe('getSettings')()).pageSize, 100);
      assert.equal(
          await pfp.probe('claimDailyCheck')(1, 'alias', Date.now()), null,
          'the last alias check is still there, under the same key');
      assert.deepEqual(await schemaOf(indexedDB), SCHEMA_2);
    });

test('a memo loses its leading whitespace and keeps one space at its end',
    async () => {
      // So tags copied from it into Danbooru's tag box end on a space and
      // its autocomplete stays shut (user request, 2026-12-02).
      const {pfp} = storage();
      const memo = pfp.probe('clampMemo');
      const cases = [
        ['brown_hair blunt_bangs ', 'brown_hair blunt_bangs '],
        ['brown_hair blunt_bangs      ', 'brown_hair blunt_bangs '],
        ['     brown_hair blunt_bangs ', 'brown_hair blunt_bangs '],
        ['  \t brown_hair blunt_bangs', 'brown_hair blunt_bangs'],
        ['tags\n\n', 'tags '],
        ['a  b\n\nc', 'a  b\n\nc'],
        ['   ', ''],
        ['', ''],
      ];
      for (const [input, kept] of cases) {
        assert.equal(memo(input, 1000), kept, JSON.stringify(input));
      }
      assert.equal(memo('abc   ', 4), 'abc ', 'cut first, then tidied');

      const save = pfp.probe('savePage');
      const record = await save(1, {url: at('/wiki_pages/kamiya_nao'),
        title: 'Nao', memo: '   brown_hair blunt_bangs      '});
      assert.equal(record.memo, 'brown_hair blunt_bangs ');
      const edited = await pfp.probe('updatePage')(1, record.id,
          {memo: 'brown_hair \n'});
      assert.equal(edited.memo, 'brown_hair ');
    });

test('a check is stored only for the account\'s page at the address ' +
    'that was checked', async () => {
  const {pfp, update, remove} = storage();
  const [kept, edited, removed, theirs, changed] = await seed(pfp, [
    {url: '/pools/1'}, {url: '/pools/2'}, {url: '/pools/3'},
    {url: '/pools/4', userId: 2}, {url: '/pools/5'},
  ]);
  await pfp.probe('recordChecks')(1, [
    {id: changed.id, url: changed.url, check: {checkedAt: 1}},
  ]);
  // Edited and removed while Danbooru was being asked.
  await update(edited.id, {url: at('/pools/22')});
  await remove([removed.id]);
  const changedIds = await pfp.probe('recordChecks')(1, [
    {id: kept.id, url: kept.url, check: {checkedAt: 2, deleted: true}},
    {id: edited.id, url: edited.url, check: {checkedAt: 2, deleted: true}},
    {id: removed.id, url: removed.url, check: {checkedAt: 2}},
    {id: theirs.id, url: theirs.url, check: {checkedAt: 2}},
    {id: changed.id, url: changed.url, check: {checkedAt: 2}},
    {id: 'no-such-id', url: at('/pools/9'), check: {checkedAt: 2}},
  ]);
  assert.deepEqual(plain(changedIds), [kept.id],
      'a check finding what the last one found is no change');
  assert.deepEqual(await pageStateIds(pfp), [kept.id, changed.id].sort());
  const states = await pfp.probe('listPageStates')(1);
  assert.deepEqual(plain(states.get(kept.id)),
      {id: kept.id, userId: 1, check: {checkedAt: 2, deleted: true}});
  assert.deepEqual(plain(states.get(changed.id).check), {checkedAt: 2});
  assert.equal((await pfp.probe('listPageStates')(2)).size, 0);
});

test('an alias is noted beside the check, and Keep holds for its tag',
    async () => {
      const {pfp, update} = storage();
      const [wiki, edited, theirs] = await seed(pfp, [
        {url: '/wiki_pages/eye_contact'}, {url: '/wiki_pages/blue_sky'},
        {url: '/wiki_pages/touhou', userId: 2},
      ]);
      const record = pfp.probe('recordAliases');
      const keep = pfp.probe('keepAlias');
      const alias = async () =>
        plain((await pfp.probe('listPageStates')(1)).get(wiki.id) || null);
      await pfp.probe('recordChecks')(1,
          [{id: wiki.id, url: wiki.url, check: {checkedAt: 1, empty: true}}]);
      assert.deepEqual(plain(await record(1, [
        {id: wiki.id, url: wiki.url, to: 'gaze'},
        {id: theirs.id, url: theirs.url, to: 'x'},
      ])), [wiki.id], 'another account\'s page is left alone');
      assert.deepEqual(await alias(), {id: wiki.id, userId: 1,
        check: {checkedAt: 1, empty: true}, alias: {to: 'gaze'}});
      await pfp.probe('recordChecks')(1,
          [{id: wiki.id, url: wiki.url, check: {checkedAt: 2, empty: true}}]);
      assert.deepEqual((await alias()).alias, {to: 'gaze'},
          'a check keeps the alias');

      assert.equal(await keep(1, wiki, 'other'), false, 'not the tag shown');
      assert.equal(await keep(1, wiki, 'gaze'), true);
      assert.equal(await keep(1, wiki, 'gaze'), false, 'kept already');
      assert.deepEqual((await alias()).alias, {to: 'gaze', kept: true});
      assert.deepEqual(plain(await record(1,
          [{id: wiki.id, url: wiki.url, to: 'gaze'}])), [],
      'the same alias again: no change, still kept');
      assert.deepEqual((await alias()).alias, {to: 'gaze', kept: true});
      assert.deepEqual(plain(await record(1,
          [{id: wiki.id, url: wiki.url, to: 'eye_gaze'}])), [wiki.id]);
      assert.deepEqual((await alias()).alias, {to: 'eye_gaze'},
          'another new tag asks again');
      await record(1, [{id: wiki.id, url: wiki.url, to: null}]);
      assert.deepEqual(await alias(), {id: wiki.id, userId: 1,
        check: {checkedAt: 2, empty: true}}, 'an alias that is gone goes');

      await update(edited.id, {url: at('/wiki_pages/sky')});
      assert.deepEqual(plain(await record(1,
          [{id: edited.id, url: edited.url, to: 'sky'}])), [],
      'not at the address that was looked at');
      assert.equal(await keep(1, edited, 'sky'), false);
      assert.deepEqual(await pageStateIds(pfp), [wiki.id]);
      await putPageState(pfp, ['bad'], {alias: {to: '', kept: true}});
      assert.equal(plain((await pfp.probe('listPageStates')(1)).get('bad'))
          .alias, undefined, 'damage left out');
    });

test('page states are read per account, damage left out', async () => {
  const {pfp} = storage();
  await putPageState(pfp, ['a'], {check: {checkedAt: 1, banned: true}});
  await putPageState(pfp, ['b'], {userId: 2, check: {checkedAt: 1}});
  await putPageState(pfp, ['c'], {check: {deleted: true}});
  await putPageState(pfp, ['d'], {check: {checkedAt: 3, bur: 'odd',
    locked: 1}});
  const states = new Map(plain([...await pfp.probe('listPageStates')(1)]));
  assert.deepEqual([...states.keys()].sort(), ['a', 'c', 'd']);
  assert.deepEqual(states.get('a').check, {checkedAt: 1, banned: true});
  assert.equal(states.get('c').check, undefined, 'a check with no time');
  assert.deepEqual(states.get('d').check, {checkedAt: 3});
});

test('only a write to the pages store says the list changed', async () => {
  // Final review R40: a state recorded in a transaction that only reads
  // the pages, or a save that changes nothing, cost a sync's look at the
  // whole list.
  const {pfp, save, update, remove} = storage();
  const [page] = await seed(pfp, [{url: '/posts?tags=a', watch: true}]);
  let told = 0;
  const listener = () => told++;
  pfp.probe('pageWriteListeners').add(listener);
  const now = Date.now();
  await pfp.probe('recordChecks')(1,
      [{id: page.id, url: page.url, check: {checkedAt: now}}]);
  await pfp.probe('claimWatchCheck')(1, [page], now, 0);
  await pfp.probe('recordWatchCheck')(1, page, 5);
  await update(page.id, {title: page.title});
  await save({url: page.url, title: page.title});
  assert.equal(told, 0, 'nothing in the list changed');
  await update(page.id, {title: 'Changed'});
  assert.equal(told, 1);
  await save({url: at('/pools/1'), title: 'Pool'});
  assert.equal(told, 2);
  await remove([page.id]);
  assert.equal(told, 3);
  await remove([page.id]);
  assert.equal(told, 3, 'removed already');
  pfp.probe('pageWriteListeners').delete(listener);
});

test('a store object that drops what is defined on it counts every ' +
    'transaction on the pages as a write (P14)', async () => {
  const {pfp, save} = storage({before: (window) => {
    const define = window.Object.defineProperty;
    // As a sandbox might: no error, nothing kept.
    window.Object.defineProperty = (target, name, descriptor) =>
      typeof target.openCursor === 'function' && name === 'put' ?
        target : define(target, name, descriptor);
  }});
  let told = 0;
  pfp.probe('pageWriteListeners').add(() => told++);
  await save({url: at('/pools/1'), title: 'Pool'});
  assert.equal(told, 1);
});

test('a removal of many pages takes each, once', async () => {
  const {pfp, remove, records} = storage();
  const seeded = await seed(pfp, [
    ...Array.from({length: 300}, (_, i) =>
      ({url: `/posts/${i + 1}`, watch: i < 3})),
    {url: '/pools/1', userId: 2},
  ]);
  await pfp.probe('watchPage')(1, seeded[3], 7);
  const ids = seeded.map((page) => page.id);
  assert.equal(await remove([...ids, ...ids, 'no-such-id']), 300);
  const stored = await records();
  assert.equal(stored.filter((record) => record.deletedAt).length, 300);
  assert.ok(stored.every((record) => record.memo === '' && !record.watch));
  assert.deepEqual(await pageStateIds(pfp), []);
  assert.equal((await storedRecords(pfp, 2))[0].deletedAt, null);
});

test('the NEW dot reads only the pages that may show NEW', async () => {
  // Final review R34: the dot read every page's state on every page.
  const {pfp, remove} = storage();
  const [search, topic, plainPage, other] = await seed(pfp, [
    {url: '/posts?tags=a', watch: true},
    {url: '/forum_topics/7'},
    {url: '/pools/1'},
    {url: '/posts?tags=b', watch: true},
  ]);
  // States from before the list existed: the first read makes it.
  await putPageState(pfp, [search.id], {watch: {seenId: 5, topId: 9}});
  await putPageState(pfp, [plainPage.id], {check: {checkedAt: 1}});
  const news = async () => plain(await pfp.probe('listNewItemPages')(1));
  const list = async () => plain((await pfp.probe('withStore')('settings',
      'readonly', (store) => pfp.probe('requestToPromise')(
          store.get('newItemIds:1'))))?.value);
  assert.deepEqual(await news(), [search.id]);
  assert.deepEqual(await list(), [search.id]);

  // A check, an unread topic: noted as they are written.
  await pfp.probe('recordWatchCheck')(1, other, 3);
  await pfp.probe('recordWatchCheck')(1, other, 4);
  await pfp.probe('recordUnreadTopics')(1, [{...topic, topic: 7}],
      new Set([7]));
  assert.deepEqual((await news()).sort(), [search.id, other.id, topic.id]
      .sort());
  // Seen: no longer listed.
  await pfp.probe('markWatchSeen')(1, search);
  assert.deepEqual((await news()).sort(), [other.id, topic.id].sort());
  assert.deepEqual((await list()).sort(), [other.id, topic.id].sort());
  // A page removed with its state: passed over, then dropped.
  await remove([other.id]);
  assert.deepEqual(await news(), [topic.id]);
  await settle(20);
  assert.deepEqual(await list(), [topic.id]);
  // The same page saved under another id by a Sync takes its state on.
  const file = JSON.stringify({schema_version: 1, exported_at: 1,
    user_id: 1, user_name: 'tester', kind: 'sync', pages: [{
      id: 'from-another-device', url: topic.url, title: 'Topic', memo: '',
      sortOrder: 0, pinned: false, createdAt: 1, updatedAt: Date.now() + 1000,
      deletedAt: null, watch: false, tagMemo: true,
    }]});
  const parsed = pfp.probe('parseImport')(file, {id: 1, name: 'tester'},
      Date.now());
  await pfp.probe('applyImport')({id: 1, name: 'tester'}, parsed,
      {includeMemos: true, skip: new Set()});
  assert.deepEqual(await news(), ['from-another-device']);
});
