/**
 * The per-page `watch` switch (feature C, C.1): whether a saved post
 * search or list is watched for new items. Stored only when on (`true`),
 * only on a page that is not removed and whose address can be watched.
 * This device's starting point (`page_state.watch.seenId`) is set when
 * watching starts and goes when it stops, in the same transaction.
 * Exports always write the switch; Sync takes the newer side and keeps
 * this device's value when the file has none; Add ignores it.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {IDBFactory} from 'fake-indexeddb';
import {
  BASE_TIME, LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse,
  loadScript, pageReady, pageStateIds, plain, putPageState, seed,
  seededDatabase, storedRecords, waitFor,
} from './harness.mjs';

const ME = {id: 1, name: 'tester'};
const SEARCH = `${SITE}/posts?tags=touhou`;
const at = (path) => SITE + path;

function blank(options = {}) {
  return loadScript({url: `${SITE}/static/blank`, ...options});
}

/** This device's state of one page, or null. */
async function stateOf(pfp, id) {
  return plain((await pfp.probe('listPageStates')(1)).get(id) || null);
}

/**
 * A page's watch state without the time of its latest check, which
 * watching sets to the moment it started (C.3).
 */
async function watchOf(pfp, id) {
  const {checkedAt, ...rest} = (await stateOf(pfp, id)).watch;
  assert.ok(Number.isFinite(checkedAt), 'watching counts as a check');
  return rest;
}

/** One stored record, in the test's realm. */
async function recordOf(pfp, id) {
  return (await storedRecords(pfp)).find((record) => record.id === id);
}

test('watching starts with this device\'s starting point', async () => {
  const pfp = blank();
  const [search, list] = await seed(pfp, [
    {url: '/posts?tags=touhou'}, {url: '/comments?group_by=comment'},
  ]);
  const watch = pfp.probe('watchPage');
  assert.equal(await watch(1, search, 12682413), 'watching');
  const record = await recordOf(pfp, search.id);
  assert.equal(record.watch, true);
  assert.ok(record.updatedAt > search.updatedAt, 'syncs like an edit');
  const started = await stateOf(pfp, search.id);
  assert.ok(started.watch.checkedAt >= record.updatedAt - 1000);
  assert.deepEqual(started,
      {id: search.id, userId: 1,
        watch: {seenId: 12682413, checkedAt: started.watch.checkedAt}});

  assert.equal(await watch(1, list, 0), 'watching', 'an empty list: 0');
  assert.deepEqual(await watchOf(pfp, list.id), {seenId: 0});

  assert.equal(await watch(1, search, 99999999), 'watching');
  assert.deepEqual(await watchOf(pfp, search.id),
      {seenId: 12682413}, 'watched already: the starting point stays');
  for (const bad of [-1, 1.5, NaN, '5']) {
    await assert.rejects(watch(1, list, bad), /not an item id/);
  }
  pfp.close();
});

test('watching is refused for a page that changed, is not the ' +
    'account\'s, or cannot be watched', async () => {
  const pfp = blank();
  const [edited, removed, theirs, wiki, topic] = await seed(pfp, [
    {url: '/posts?tags=a'}, {url: '/posts?tags=b'},
    {url: '/posts?tags=c', userId: 2}, {url: '/wiki_pages/help:api'},
    {url: '/forum_topics/1'},
  ]);
  await pfp.probe('updatePage')(1, edited.id, {url: at('/posts?tags=aa')});
  await pfp.probe('deletePages')(1, [removed.id]);
  const watch = pfp.probe('watchPage');
  assert.equal(await watch(1, edited, 5), 'gone', 'moved since it was asked');
  assert.equal(await watch(1, removed, 5), 'gone');
  assert.equal(await watch(1, theirs, 5), 'gone');
  assert.equal(await watch(1, {id: 'no-such-id', url: SEARCH}, 5), 'gone');
  assert.equal(await watch(1, wiki, 5), 'unwatchable');
  assert.equal(await watch(1, topic, 5), 'unwatchable');
  assert.deepEqual(await pageStateIds(pfp), []);
  assert.equal((await storedRecords(pfp)).some((r) => 'watch' in r), false);
  pfp.close();
});

test('an account watches at most 30 pages; removed ones do not count',
    async () => {
      const pfp = blank();
      const pages = await seed(pfp, Array.from({length: 32},
          (_, i) => ({url: `/posts?tags=tag_${i}`})));
      const watch = pfp.probe('watchPage');
      for (const page of pages.slice(0, 30)) {
        assert.equal(await watch(1, page, 1), 'watching');
      }
      assert.equal(await watch(1, pages[30], 1), 'full');
      assert.equal(await recordOf(pfp, pages[30].id).then((r) => r.watch),
          undefined);
      await pfp.probe('deletePages')(1, [pages[0].id]);
      assert.equal(await watch(1, pages[30], 1), 'watching');
      await pfp.probe('unwatchPage')(1, pages[1].id);
      assert.equal(await watch(1, pages[31], 1), 'watching');
      pfp.close();
    });

test('stopping forgets the starting point and keeps what the checks ' +
    'found', async () => {
  const pfp = blank();
  const [checked, bare, theirs] = await seed(pfp, [
    {url: '/posts?tags=a'}, {url: '/posts?tags=b'},
    {url: '/posts?tags=c', userId: 2},
  ]);
  const watch = pfp.probe('watchPage');
  const unwatch = pfp.probe('unwatchPage');
  await watch(1, checked, 7);
  await watch(1, bare, 8);
  await watch(2, theirs, 9);
  await pfp.probe('recordChecks')(1,
      [{id: checked.id, url: checked.url, check: {checkedAt: 1}}]);
  assert.deepEqual(await watchOf(pfp, checked.id), {seenId: 7},
      'a daily check keeps the starting point');

  const before = await recordOf(pfp, checked.id);
  assert.equal(await unwatch(1, checked.id), true);
  const after = await recordOf(pfp, checked.id);
  assert.equal('watch' in after, false, 'off is the absent field');
  assert.ok(after.updatedAt >= before.updatedAt);
  assert.deepEqual(await stateOf(pfp, checked.id),
      {id: checked.id, userId: 1, check: {checkedAt: 1}});
  assert.equal(await unwatch(1, bare.id), true);
  assert.deepEqual(await pageStateIds(pfp), [checked.id, theirs.id].sort(),
      'a row left with nothing goes');

  assert.equal(await unwatch(1, bare.id), false, 'not watched');
  assert.equal(await unwatch(1, theirs.id), false, 'another account\'s');
  assert.equal(await unwatch(1, 'no-such-id'), false);
  pfp.close();
});

test('an edit keeps the watch at an address that can be watched, from a ' +
    'new starting point', async () => {
  const pfp = blank();
  const [search, other] = await seed(pfp, [
    {url: '/posts?tags=a'}, {url: '/posts?tags=b'},
  ]);
  await pfp.probe('watchPage')(1, search, 7);
  await pfp.probe('watchPage')(1, other, 8);
  const update = pfp.probe('updatePage');
  assert.equal((await update(1, search.id, {title: 'A'})).watch, true);
  assert.deepEqual(await watchOf(pfp, search.id), {seenId: 7},
      'the same address: the starting point stays');

  const moved = plain(await update(1, search.id,
      {url: at('/post_versions?search[added_tags_include_any]=a')}));
  assert.equal(moved.watch, true);
  assert.equal(await stateOf(pfp, search.id), null,
      'the next check takes a new starting point');

  const wiki = plain(await update(1, other.id, {url: at('/wiki_pages/b')}));
  assert.equal(wiki.watch, true, 'a tag\'s wiki page: its posts');
  const pool = plain(await update(1, other.id, {url: at('/pools/5')}));
  assert.equal('watch' in pool, false, 'a pool cannot be watched');
  assert.equal(await stateOf(pfp, other.id), null);
  pfp.close();
});

test('a removed page is not watched, and saved again starts unwatched',
    async () => {
      const pfp = blank();
      const [search] = await seed(pfp, [{url: '/posts?tags=a'}]);
      await pfp.probe('watchPage')(1, search, 7);
      await pfp.probe('recordChecks')(1,
          [{id: search.id, url: search.url, check: {checkedAt: 1}}]);
      await pfp.probe('deletePages')(1, [search.id]);
      const tombstone = await recordOf(pfp, search.id);
      assert.notEqual(tombstone.deletedAt, null);
      assert.equal('watch' in tombstone, false);
      assert.deepEqual(await stateOf(pfp, search.id),
          {id: search.id, userId: 1, check: {checkedAt: 1}});

      const saved = plain(await pfp.probe('savePage')(1,
          {url: search.url, title: 'A'}));
      assert.equal(saved.id, search.id, 'revived under its id');
      assert.equal('watch' in saved, false);
      pfp.close();
    });

test('page states with a damaged watch leave it out', async () => {
  const pfp = blank();
  for (const [id, watch] of [['a', {seenId: -1}], ['b', {seenId: 2.5}],
    ['c', {seenId: '3'}], ['d', {}], ['e', 5], ['f', {seenId: 0}]]) {
    await putPageState(pfp, [id], {watch});
  }
  const states = new Map(plain([...await pfp.probe('listPageStates')(1)]));
  assert.deepEqual([...states].filter(([, s]) => s.watch)
      .map(([id, s]) => [id, s.watch]), [['f', {seenId: 0}]]);
  pfp.close();
});

test('a Backup always writes the switch; a Share has none', () => {
  const pfp = blank();
  const record = (n, fields) => ({
    id: `id-${n}`, userId: 1, url: `${SITE}/posts?tags=tag_${n}`,
    title: `T${n}`, memo: '', type: 'post-search', sortOrder: n,
    pinned: false, createdAt: BASE_TIME, updatedAt: BASE_TIME,
    deletedAt: null, ...fields,
  });
  const data = (kind) => plain(pfp.probe('exportData')(ME,
      [record(1, {}), record(2, {watch: true})],
      {kind, includeMemos: true}));
  assert.deepEqual(data('sync').pages.map((page) => page.watch),
      [false, true]);
  assert.deepEqual(data('share').pages.map((page) => 'watch' in page),
      [false, false]);
  pfp.close();
});

/** One Sync entry of the pages store's shape. */
function entry(fields = {}) {
  return {
    id: 'page-0001', url: SEARCH, title: 'Touhou', memo: '',
    type: 'post-search', sortOrder: 1000, pinned: false,
    createdAt: BASE_TIME, updatedAt: BASE_TIME, deletedAt: null, ...fields,
  };
}

const file = (pages, head = {}) => JSON.stringify({
  schema_version: 1, exported_at: '2026-12-03T00:00:00.000Z', user_id: 1,
  user_name: 'tester', kind: 'sync', pages, ...head,
});

/**
 * Imports `pages` over a local copy of entry() with `localFields`, which
 * this device watches from item 7 when `localFields.watch` is on.
 * @return {!Promise<{record: !Object, state: ?Object, counts: !Object}>}
 */
async function syncOver(localFields, pages, head = {}) {
  const indexedDB = await seededDatabase([]);
  const pfp = blank({indexedDB});
  const local = {...entry(localFields), userId: 1};
  await pfp.probe('withStore')('pages', 'readwrite', (store) =>
    pfp.probe('requestToPromise')(store.put(local)));
  if (local.watch) {
    await putPageState(pfp, [local.id],
        {check: {checkedAt: 1}, watch: {seenId: 7}});
  }
  const parsed = pfp.probe('parseImport')(file(pages, head), ME);
  const counts = plain(await pfp.probe('applyImport')(ME, parsed, {
    includeMemos: true, skip: new Set(),
  }));
  const records = await storedRecords(pfp);
  const record = records.find((r) => r.url === SEARCH);
  const state = record ? await stateOf(pfp, record.id) : null;
  pfp.close();
  return {record, records, state, counts};
}

test('Sync: the newer side wins the switch, both ways', async () => {
  let {record, state, counts} = await syncOver({},
      [entry({watch: true, updatedAt: BASE_TIME + 5})]);
  assert.equal(record.watch, true);
  assert.equal(state, null, 'no starting point here yet: the first check ' +
      'takes one');
  assert.equal(counts.updated, 1, 'only the switch differs: still a change');

  ({record, state, counts} = await syncOver({watch: true},
      [entry({watch: false, updatedAt: BASE_TIME + 5})]));
  assert.equal('watch' in record, false, 'off: the field goes');
  assert.deepEqual(state, {id: 'page-0001', userId: 1,
    check: {checkedAt: 1}}, 'off elsewhere forgets this starting point');
  assert.equal(counts.updated, 1);

  ({record, state, counts} = await syncOver(
      {watch: true, updatedAt: BASE_TIME + 9},
      [entry({watch: false, updatedAt: BASE_TIME + 5})]));
  assert.equal(record.watch, true, 'the local side is newer');
  assert.deepEqual(state.watch, {seenId: 7});
  assert.equal(counts.unchanged, 1);

  ({record, state} = await syncOver({watch: true},
      [entry({watch: true, title: 'New', updatedAt: BASE_TIME + 5})]));
  assert.equal(record.title, 'New');
  assert.deepEqual(state.watch, {seenId: 7}, 'still on: the point stays');
});

test('Sync: a file without the field keeps this device\'s switch',
    async () => {
      const {record, state, counts} = await syncOver({watch: true},
          [entry({memo: 'newer memo', updatedAt: BASE_TIME + 5})]);
      assert.equal(record.memo, 'newer memo');
      assert.equal(record.watch, true);
      assert.deepEqual(state.watch, {seenId: 7});
      assert.equal(counts.updated, 1);

      const same = await syncOver({watch: true},
          [entry({updatedAt: BASE_TIME + 5})]);
      assert.equal(same.counts.unchanged, 1,
          'nothing else newer: nothing to change');
    });

test('Sync: the same page saved on two devices keeps the newer switch',
    async () => {
      // Different ids, same URL: the record changed last stays.
      const {record, records, state} = await syncOver({watch: true},
          [entry({id: 'page-0002', createdAt: BASE_TIME + 1,
            updatedAt: BASE_TIME + 5, memo: 'from the file'})]);
      assert.equal(records.length, 1);
      assert.equal(record.id, 'page-0002');
      assert.equal(record.memo, 'from the file');
      assert.equal(record.watch, true, 'the file has no field: kept');
      assert.deepEqual(state, {id: 'page-0002', userId: 1,
        check: {checkedAt: 1}, watch: {seenId: 7}},
      'this device\'s starting point goes with the page to its new id');
    });

test('Sync: a removal, or an address that cannot be watched, is never ' +
    'watched', async () => {
  let {record, state} = await syncOver({watch: true},
      [entry({watch: true, deletedAt: BASE_TIME + 5,
        updatedAt: BASE_TIME + 5})]);
  assert.notEqual(record.deletedAt, null);
  assert.equal('watch' in record, false);
  assert.equal(state.watch, undefined, 'the starting point goes with it');

  const pool = `${SITE}/pools/9`;
  const {records} = await syncOver({},
      [entry({id: 'page-0009', url: pool, type: 'pool', watch: true})]);
  const added = records.find((r) => r.url === pool);
  assert.equal('watch' in added, false);
});

test('Sync: a switch that is not true or false makes the entry invalid',
    () => {
      const pfp = blank();
      const read = pfp.probe('parseImport');
      const sync = plain(read(file([entry({watch: 'yes'})]), ME));
      assert.equal(sync.pages.length, 0);
      assert.equal(sync.invalid.malformed, 1);
      const add = plain(read(file([entry({watch: 'yes'})],
          {user_id: 2, kind: 'share'}), ME));
      assert.equal(add.pages.length, 1, 'Add mode does not read it');
      pfp.close();
    });

test('Add ignores the switch in the file', async () => {
  const indexedDB = await seededDatabase([]);
  const pfp = blank({indexedDB});
  const parsed = pfp.probe('parseImport')(
      file([entry({watch: true})], {user_id: 2, kind: 'share'}), ME);
  assert.equal(parsed.mode, 'add');
  await pfp.probe('applyImport')(ME, parsed,
      {includeMemos: true, skip: new Set()});
  const [record] = await storedRecords(pfp);
  assert.equal(record.url, SEARCH);
  assert.equal('watch' in record, false);
  pfp.close();
});

/**
 * The v1.x release (1.1.1, the v1.1.0 body), kept at the old install
 * path. A browser that never updated still runs it.
 */
const OLD_RELEASE = readFileSync(
    new URL('../PersonalFavoritePages.user.js', import.meta.url), 'utf8');

/**
 * The list page, drawn, of this bundle or of `source`.
 * @param {!IDBFactory} indexedDB
 * @param {string=} source Another script (the v1.x release).
 */
async function listPage(indexedDB, source) {
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    indexedDB,
    fetch: async () => jsonResponse([]),
    ...(source ? {source} : {}),
  });
  await pageReady(pfp);
  await waitFor(() => pfp.$('.pfp-list') !== null);
  return pfp;
}

/** Presses one of the list page's Export / Import links. */
async function openDialog(pfp, name) {
  pfp.$$('.pfp-subnav-action')
      .find((each) => each.textContent === name).click();
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
}

/**
 * Exports through the dialog's Copy, memos included.
 * @return {!Promise<string>} The text copied.
 */
async function copyExport(pfp, kind) {
  await openDialog(pfp, 'Export');
  const tick = (input) => {
    input.checked = true;
    input.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
  };
  tick(pfp.$(`#pfp-dialog input[name="kind"][value="${kind}"]`));
  const memos = pfp.$('#pfp-dialog input[name="memos"]');
  if (memos && !memos.disabled) tick(memos);
  pfp.clipboard.text = '';
  pfp.$$('#pfp-dialog button').find((b) => b.textContent === 'Copy').click();
  await waitFor(() => pfp.clipboard.text !== '');
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  return pfp.clipboard.text;
}

/**
 * Pastes `text` into Import and applies it.
 * @return {!Promise<string>} The toast that says what was imported.
 */
async function pasteImport(pfp, text) {
  await openDialog(pfp, 'Import');
  const box = pfp.$('textarea[name="paste"]');
  box.value = text;
  box.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
  await waitFor(() => pfp.$('.pfp-import-counts') !== null ||
      !pfp.$('.pfp-form-error').hidden);
  assert.equal(pfp.$('.pfp-form-error').hidden, true,
      pfp.$('.pfp-form-error').textContent);
  const apply = pfp.$$('#pfp-dialog button')
      .find((each) => each.textContent === 'Apply');
  assert.equal(apply.disabled, false, pfp.$('.pfp-import-counts').textContent);
  apply.click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  return pfp.$('#pfp-toast').textContent;
}

/** The pages the v1.x release stored, read from its database. */
function oldRecords(indexedDB) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('PersonalFavoritePagesDB');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const all = db.transaction('pages').objectStore('pages').getAll();
      all.onerror = () => reject(all.error);
      all.onsuccess = () => {
        db.close();
        resolve(plain(all.result).sort((a, b) => a.sortOrder - b.sortOrder));
      };
    };
  });
}

test('the v1.x release and this one read each other\'s files', async () => {
  // This browser: a pinned wiki page, a watched search, a pool.
  const here = await seededDatabase([
    {url: '/wiki_pages/help:home', title: 'Help', pinned: true},
    {url: '/posts?tags=touhou', title: 'Touhou', memo: 'weekly',
      watch: true},
    {url: '/pools/5', title: 'Pool'},
  ]);
  const pfp = await listPage(here);
  const [, watched] = await storedRecords(pfp);
  // The list page's own round checks the watch as it opens: let it
  // record first, or its answer lands on the state set below.
  await waitFor(async () =>
    (await stateOf(pfp, watched.id))?.watch?.topId !== undefined);
  const now = Date.now();
  await putPageState(pfp, [watched.id],
      {watch: {seenId: 7, topId: 9, checkedAt: now}});
  const sync = await copyExport(pfp, 'sync');
  const share = await copyExport(pfp, 'share');
  assert.equal(JSON.parse(sync).pages[1].watch, true, 'the file has it');

  // A browser still on v1.x takes both files.
  const kept = new IDBFactory();
  const old = await listPage(kept, OLD_RELEASE);
  assert.equal(old.probe, undefined, 'the release, not the test bundle');
  assert.match(await pasteImport(old, sync),
      /Imported: 3 new, 0 updated, 0 removed\./);
  const synced = await oldRecords(kept);
  assert.deepEqual(synced.map((r) => [r.id, r.title, r.memo, r.pinned]),
      (await storedRecords(pfp)).map((r) => [r.id, r.title, r.memo,
        r.pinned]));
  assert.ok(synced.every((record) => !('watch' in record)),
      'v1.x keeps only the fields it knows');
  old.close();

  const shared = new IDBFactory();
  const other = await listPage(shared, OLD_RELEASE);
  assert.match(await pasteImport(other, share), /Added 3 pages\./);
  assert.deepEqual((await oldRecords(shared)).map((r) => [r.title, r.memo]),
      [['Help', ''], ['Touhou', 'weekly'], ['Pool', '']]);
  // Its own Sync file, with no switch, back here: newer, so its records
  // take the place of the ones here (under their own ids), and the watch
  // and its starting point stay with the page.
  const back = await copyExport(other, 'sync');
  assert.equal('watch' in JSON.parse(back).pages[0], false);
  other.close();
  assert.match(await pasteImport(pfp, back),
      /Imported: 0 new, 3 updated, 0 removed\./);
  const after = await storedRecords(pfp);
  assert.equal(after.length, 3);
  const stillWatched = after.filter((record) => record.watch);
  assert.deepEqual(stillWatched.map((record) => record.url), [SEARCH]);
  assert.notEqual(stillWatched[0].id, watched.id);
  assert.deepEqual((await stateOf(pfp, stillWatched[0].id)).watch,
      {seenId: 7, topId: 9, checkedAt: now});
  assert.equal(await stateOf(pfp, watched.id), null);
  pfp.close();
});
