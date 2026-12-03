import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BASE_TIME, SITE, loadScript, pageStateIds, plain, putPageState, seed,
  storedRecords} from './harness.mjs';

const ME = {id: 1, name: 'tester'};
const at = (path) => SITE + path;

/** A script on a blank page, for the import functions. */
function script() {
  const pfp = loadScript({url: `${SITE}/static/blank`});
  return {pfp, fn: (name) => pfp.probe(name)};
}

/**
 * An export file's text.
 * @param {!Array<!Object>} pages
 * @param {!Object=} head Fields over a Sync export of account 1.
 * @return {string}
 */
function exportText(pages, head = {}) {
  return JSON.stringify({
    schema_version: 1, exported_at: '2026-11-01T00:00:00.000Z',
    user_id: 1, user_name: 'tester', kind: 'sync', pages, ...head,
  });
}

/** One Sync entry with every field. */
function entry(n, fields = {}) {
  return {
    id: `entry-${String(n).padStart(4, '0')}`, url: at(`/pools/${n}`),
    title: `Pool ${n}`, memo: '', type: 'pool', sortOrder: n * 1000,
    pinned: false, createdAt: BASE_TIME + n, updatedAt: BASE_TIME + n,
    deletedAt: null, ...fields,
  };
}

/** A local record (planSync / planAdd take records). */
function local(n, fields = {}) {
  return {...entry(n, fields), id: fields.id ?? `local-${n}-id`, userId: 1};
}

test('values are counted outside strings only', () => {
  const {fn} = script();
  const count = (text, max = 100) => fn('countJsonValues')(text, max);
  // The object, the array, 1, 2, 3 and the empty object.
  assert.equal(count('{"a":[1,2,3],"b":{}}'), 6);
  assert.equal(count('"[[wiki]], {{search}}"'), 0);
  assert.equal(count('["a\\",[", 1]'), 2, 'an escaped quote stays inside');
  assert.equal(count('[' + '0,'.repeat(50) + '0]', 10), 11,
      'counting stops past the limit');
});

test('text that is no export is turned away with a reason', () => {
  const {fn} = script();
  const error = (text) => fn('parseImport')(text, ME).error;
  assert.equal(error(''), 'Nothing to import.');
  assert.equal(error('  \n'), 'Nothing to import.');
  assert.equal(error(null), 'Nothing to import.');
  assert.equal(error('{"schema_version": 1,'),
      'This is not a Favorite Pages export.');
  assert.equal(error('[]'), 'This is not a Favorite Pages export.');
  assert.equal(error(exportText([], {schema_version: 2})),
      'This is not a Favorite Pages export.');
  assert.equal(error(exportText({})), 'This is not a Favorite Pages export.');
});

test('size and count limits are checked before parsing', () => {
  const {fn} = script();
  const error = (text) => fn('parseImport')(text, ME).error;
  assert.equal(error(' '.repeat(20 * 1024 * 1024) + '{}'),
      'This is too large to import (over 20 MB).');
  assert.equal(error('[' + '0,'.repeat(1_000_000) + '0]'),
      'This has too many entries.', 'a flood of tiny values');
  const removal = {deletedAt: 1};
  assert.equal(error(exportText(Array(50_001).fill(removal))),
      'This has too many entries.');
  assert.equal(error(exportText(Array(10_001).fill({url: '/x'}))),
      'This has more than 10,000 pages, the most Favorite Pages keeps.');
  assert.equal(fn('parseImport')(
      exportText(Array(10_000).fill({url: '/x'})), ME).ok, true,
  'removals do not count towards the 10,000');
});

test('only a Sync export of this account merges', () => {
  const {fn} = script();
  const mode = (head) => fn('parseImport')(exportText([], head), ME).mode;
  assert.equal(mode({}), 'sync');
  assert.equal(mode({user_id: 2}), 'add');
  assert.equal(mode({user_id: '1'}), 'add');
  assert.equal(mode({kind: 'share'}), 'add');
  assert.equal(mode({kind: undefined}), 'add');
});

test('an Add entry keeps its address, title and memo only', () => {
  const {fn} = script();
  const parsed = plain(fn('parseImport')(exportText([
    entry(1, {pinned: true, memo: 'note', userId: 9, extra: '<b>x</b>'}),
    entry(2, {deletedAt: BASE_TIME}),
  ], {kind: 'share'}), ME));
  assert.deepEqual(parsed.pages,
      [{url: at('/pools/1'), title: 'Pool 1', memo: 'note'}]);
  assert.deepEqual(parsed.invalid, {},
      'another account\'s removal is skipped, not counted as invalid');
});

test('imported text loses hidden and direction-changing characters',
    () => {
      const {fn} = script();
      const [page] = fn('parseImport')(exportText([entry(1, {
        title: 'a‮b\u0007c\n\td  ',
        memo: 'one\r\ntwo\rthree⁦\u0000\tend',
      })]), ME).pages;
      assert.equal(page.title, 'abc d');
      assert.equal(page.memo, 'one\ntwo\nthree\tend');
    });

test('only four times a field\'s limit is read', () => {
  const {fn} = script();
  const [page] = fn('parseImport')(exportText([entry(1, {
    title: ' '.repeat(1200) + 'hidden', memo: 'm'.repeat(5000),
  })]), ME).pages;
  assert.equal(page.title, '/pools/1', 'nothing usable in the part read');
  assert.equal(page.memo.length, 1000);
});

test('addresses go through the same gate as saving', () => {
  const {fn} = script();
  const parsed = plain(fn('parseImport')(exportText([
    entry(1, {url: 'https://danbooru.donmai.us/posts?tags=a&api_key=k'}),
    entry(2, {url: 'https://example.com/'}),
    entry(3, {url: at('/login')}),
    entry(4, {url: 'javascript:alert(1)'}),
    entry(5, {url: at('/posts?x=') + 'a'.repeat(8192)}),
    entry(6, {url: 42}),
    entry(7, {title: 7}),
  ], {kind: 'share'}), ME));
  assert.deepEqual(parsed.pages.map((page) => page.url),
      [at('/posts?tags=a')]);
  assert.equal(parsed.invalid.external, 2);
  assert.equal(parsed.invalid.malformed, 3);
  assert.equal(Object.values(parsed.invalid).reduce((a, b) => a + b), 6);
});

test('a Sync entry needs a sound id, place and times', () => {
  const {fn} = script();
  const now = Date.now();
  const parsed = plain(fn('parseImport')(exportText([
    entry(1, {id: 'short'}),
    entry(2, {id: 'has space in it'}),
    entry(3, {sortOrder: '5'}),
    entry(4, {createdAt: -1}),
    entry(5, {updatedAt: undefined}),
    entry(6, {deletedAt: 'yesterday'}),
    entry(7, {pinned: 'yes'}),
    entry(8, {updatedAt: now + 1e9, deletedAt: now + 2e9}),
    entry(9, {pinned: undefined}),
  ]), ME));
  assert.equal(parsed.invalid.malformed, 7);
  const [future, unpinned] = parsed.pages;
  assert.ok(future.updatedAt <= Date.now() && future.updatedAt >= now,
      'a time ahead of this device\'s clock is cut to now');
  assert.equal(future.deletedAt, future.updatedAt);
  assert.equal(unpinned.pinned, false);
});

test('a repeated address or id counts once', () => {
  const {fn} = script();
  const parsed = plain(fn('parseImport')(exportText([
    entry(1),
    entry(2, {url: at('/pools/1?z=9')}),
    entry(3, {id: 'entry-0001'}),
    entry(4),
  ]), ME));
  assert.deepEqual(parsed.pages.map((page) => page.id),
      ['entry-0001', 'entry-0004']);
  assert.deepEqual(parsed.invalid, {duplicate: 2});
});

test('the owner\'s name is cleaned and cut for the preview', () => {
  const {fn} = script();
  const name = (userName) =>
    fn('parseImport')(exportText([], {user_name: userName}), ME).userName;
  assert.equal(name('noa‮\n x'), 'noa x');
  assert.equal(name('n'.repeat(100)).length, 64);
  assert.equal(name(42), '');
});

test('Sync: the newer change wins, record by record', () => {
  const {fn} = script();
  const plan = plain(fn('planSync')(1, [
    local(1, {id: 'id-same', title: 'Old', updatedAt: 10}),
    local(2, {id: 'id-newer-here', title: 'Mine', updatedAt: 50}),
    local(3, {id: 'id-unpinned', updatedAt: 10}),
  ], [
    entry(1, {id: 'id-same', title: 'New', memo: 'm', sortOrder: -5,
      updatedAt: 20}),
    entry(2, {id: 'id-newer-here', title: 'Theirs', updatedAt: 40}),
    entry(3, {id: 'id-unpinned', pinned: true, updatedAt: 20}),
    entry(4, {id: 'id-new-page', updatedAt: 30}),
  ]));
  assert.deepEqual(plan.counts,
      {added: 1, updated: 2, removed: 0, unchanged: 1, conflicts: 0});
  const put = Object.fromEntries(plan.puts.map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(put).sort(),
      ['id-new-page', 'id-same', 'id-unpinned']);
  assert.deepEqual([put['id-same'].title, put['id-same'].memo,
    put['id-same'].sortOrder], ['New', 'm', -5]);
  assert.equal(put['id-unpinned'].pinned, true);
  assert.equal(put['id-new-page'].userId, 1);
  assert.equal(put['id-new-page'].type, 'pool');
  assert.deepEqual(plan.deletes, []);
});

test('Sync: removals travel, and a later removal here stays', () => {
  const {fn} = script();
  const plan = plain(fn('planSync')(1, [
    local(1, {id: 'id-removed-there', title: 'Gone', updatedAt: 10}),
    local(2, {id: 'id-removed-here', updatedAt: 60, deletedAt: 60}),
  ], [
    entry(1, {id: 'id-removed-there', updatedAt: 20, deletedAt: 20}),
    entry(2, {id: 'id-removed-here', title: 'Edited', updatedAt: 50}),
    entry(3, {id: 'id-never-here', updatedAt: 30, deletedAt: 30}),
  ]));
  assert.deepEqual(plan.counts,
      {added: 0, updated: 0, removed: 1, unchanged: 2, conflicts: 0});
  assert.deepEqual(plan.removed, ['Gone']);
  assert.deepEqual(plan.puts.map((r) => [r.id, r.deletedAt]),
      [['id-removed-there', 20]]);
});

test('Sync: one page saved on two devices becomes one record', () => {
  const {fn} = script();
  // Saved here first; edited later on the other device.
  const kept = plain(fn('planSync')(1, [
    local(1, {id: 'id-here-first', title: 'Here', createdAt: 5,
      updatedAt: 5}),
  ], [
    entry(1, {id: 'id-there-later', title: 'There', createdAt: 7,
      updatedAt: 9}),
  ]));
  assert.deepEqual(kept.puts.map((r) => [r.id, r.title, r.createdAt,
    r.updatedAt]), [['id-here-first', 'There', 5, 9]]);
  assert.deepEqual(kept.deletes, []);
  assert.equal(kept.counts.updated, 1);
  // Saved there first: this device's record gives way to that id.
  const moved = plain(fn('planSync')(1, [
    local(1, {id: 'id-here-later', title: 'Here', createdAt: 7,
      updatedAt: 9}),
  ], [
    entry(1, {id: 'id-there-first', title: 'There', createdAt: 5,
      updatedAt: 6}),
  ]));
  assert.deepEqual(moved.puts.map((r) => [r.id, r.title, r.createdAt,
    r.updatedAt]), [['id-there-first', 'Here', 5, 9]]);
  assert.deepEqual(moved.deletes, ['id-here-later']);
  // Already one record with the same content: nothing to do.
  const same = plain(fn('planSync')(1, [
    local(1, {id: 'id-here-first', createdAt: 5, updatedAt: 5}),
  ], [entry(1, {id: 'id-there-later', createdAt: 7, updatedAt: 5})]));
  assert.deepEqual([same.puts, same.counts.unchanged], [[], 1]);
});

test('Sync: an address change that would collide is left out', () => {
  const {fn} = script();
  const local2 = local(2, {id: 'id-holder', updatedAt: 1});
  const collide = plain(fn('planSync')(1, [
    local(1, {id: 'id-mover', updatedAt: 1}), local2,
  ], [entry(2, {id: 'id-mover', updatedAt: 5})]));
  assert.deepEqual([collide.puts, collide.counts.conflicts], [[], 1]);
  // Only an old removal holds the address: it gives way.
  const freed = plain(fn('planSync')(1, [
    local(1, {id: 'id-mover', updatedAt: 1}),
    {...local2, deletedAt: 1},
  ], [entry(2, {id: 'id-mover', updatedAt: 5})]));
  assert.deepEqual(freed.puts.map((r) => [r.id, r.url]),
      [['id-mover', at('/pools/2')]]);
  assert.deepEqual(freed.deletes, ['id-holder']);
});

test('Add: new pages go in a block under the pinned ones', () => {
  const {fn} = script();
  const records = [
    local(1, {id: 'id-pinned', pinned: true, sortOrder: -3000}),
    local(2, {id: 'id-saved', sortOrder: 2000}),
    local(3, {id: 'id-removed', sortOrder: 7000, deletedAt: 1}),
  ];
  const incoming = [
    {url: at('/pools/10'), title: 'Ten', memo: 'ten'},
    {url: at('/pools/2'), title: 'Already', memo: ''},
    {url: at('/pools/3'), title: 'Back', memo: 'back'},
    {url: at('/pools/11'), title: 'Unticked', memo: ''},
  ];
  const plan = plain(fn('planAdd')(1, records, incoming, {
    includeMemos: false, skip: new Set([at('/pools/11')]), now: 99,
  }));
  assert.deepEqual(plan.counts, {added: 2, already: 1});
  assert.deepEqual(plan.puts.map((r) => [r.url, r.title, r.memo,
    r.sortOrder, r.pinned, r.createdAt, r.deletedAt]), [
    [at('/pools/10'), 'Ten', '', -5000, false, 99, null],
    [at('/pools/3'), 'Back', '', -4000, false, 99, null],
  ]);
  assert.equal(plan.puts[1].id, 'id-removed',
      'a page removed here earlier comes back under its old id');
  assert.match(plan.puts[0].id, /^[0-9a-f-]{36}$/);
  const withMemos = plain(fn('planAdd')(1, [], incoming,
      {includeMemos: true, skip: new Set(), now: 1}));
  assert.deepEqual(withMemos.puts.map((r) => r.memo),
      ['ten', '', 'back', '']);
});

test('Apply writes the plan made on what is stored at that moment',
    async () => {
      const {pfp, fn} = script();
      const parsed = fn('parseImport')(exportText([
        {url: at('/pools/1'), title: 'One'},
        {url: at('/pools/2'), title: 'Two'},
      ], {kind: 'share'}), ME);
      // Another tab saves one of them between the preview and Apply.
      await fn('savePage')(1, {url: at('/pools/2'), title: 'Saved'});
      const counts = plain(await fn('applyImport')(ME, parsed,
          {includeMemos: false, skip: new Set()}));
      assert.deepEqual(counts, {added: 1, already: 1});
      const stored = await storedRecords(pfp);
      assert.deepEqual(stored.map((r) => r.title), ['One', 'Saved']);
    });

test('Apply drops the state of pages it deletes or moves', async () => {
  const {pfp, fn} = script();
  await seed(pfp, [
    {id: 'id-here-later', url: '/pools/1', createdAt: 7, updatedAt: 9},
    {id: 'id-mover', url: '/pools/2', updatedAt: 1},
    {id: 'id-edited', url: '/pools/3', updatedAt: 1},
    {id: 'id-untouched', url: '/pools/4', updatedAt: 1},
  ]);
  await putPageState(pfp,
      ['id-here-later', 'id-mover', 'id-edited', 'id-untouched']);
  const parsed = fn('parseImport')(exportText([
    // Saved there first: the record here gives way to that id.
    entry(1, {id: 'id-there-first', createdAt: 5, updatedAt: 6}),
    entry(5, {id: 'id-mover', updatedAt: 5}),
    entry(3, {id: 'id-edited', title: 'New title', updatedAt: 5}),
  ]), ME);
  await fn('applyImport')(ME, parsed, {});
  const stored = await storedRecords(pfp);
  assert.deepEqual(stored.map((r) => [r.id, r.url.slice(SITE.length)]).sort(),
      [['id-edited', '/pools/3'], ['id-mover', '/pools/5'],
        ['id-there-first', '/pools/1'], ['id-untouched', '/pools/4']]);
  assert.deepEqual(await pageStateIds(pfp), ['id-edited', 'id-untouched']);
});

test('Apply never writes over another account\'s record', async () => {
  const {pfp, fn} = script();
  const [theirs] = await seed(pfp, [
    {id: 'shared-id-0001', url: '/pools/1', title: 'Theirs', userId: 2},
  ]);
  const parsed = fn('parseImport')(exportText([
    entry(5, {id: theirs.id, title: 'Mine'}),
  ]), ME);
  assert.equal(parsed.mode, 'sync');
  await fn('applyImport')(ME, parsed, {});
  const mine = await storedRecords(pfp, 1);
  assert.equal(mine.length, 1);
  assert.notEqual(mine[0].id, theirs.id);
  assert.equal(mine[0].title, 'Mine');
  assert.deepEqual((await storedRecords(pfp, 2)).map((r) => r.title),
      ['Theirs']);
});

test('Apply over the 10,000 limit changes nothing', async () => {
  const {pfp, fn} = script();
  await seed(pfp, Array.from({length: 9999}, (_, i) =>
    ({url: `/posts/${i + 1}`})));
  const parsed = fn('parseImport')(exportText([
    {url: at('/pools/1')}, {url: at('/pools/2')},
  ], {kind: 'share'}), ME);
  await assert.rejects(fn('applyImport')(ME, parsed,
      {includeMemos: false, skip: new Set()}), /list full/);
  assert.equal((await storedRecords(pfp)).length, 9999);
  const one = fn('parseImport')(exportText([{url: at('/pools/1')}],
      {kind: 'share'}), ME);
  await fn('applyImport')(ME, one, {includeMemos: false, skip: new Set()});
  assert.equal((await storedRecords(pfp)).length, 10000);
});

test('Sync export: every record, removals last; Share: saved pages only',
    () => {
      const {fn} = script();
      const records = [
        local(1, {id: 'id-b', sortOrder: 2, memo: 'b memo'}),
        local(2, {id: 'id-gone', sortOrder: 0, deletedAt: 5}),
        local(3, {id: 'id-a', sortOrder: 1, pinned: true, type: 'stale'}),
      ];
      const sync = plain(fn('exportData')(ME, records,
          {kind: 'sync', includeMemos: false}));
      assert.deepEqual(Object.keys(sync), ['schema_version', 'exported_at',
        'user_id', 'user_name', 'kind', 'pages']);
      assert.deepEqual([sync.schema_version, sync.user_id, sync.user_name,
        sync.kind], [1, 1, 'tester', 'sync']);
      assert.deepEqual(sync.pages.map((p) => p.id),
          ['id-a', 'id-b', 'id-gone']);
      assert.equal(sync.pages[1].memo, 'b memo', 'Sync always has memos');
      assert.equal(sync.pages[0].type, 'pool', 'type worked out again');
      assert.equal('userId' in sync.pages[0], false);
      const share = plain(fn('exportData')(ME, records,
          {kind: 'share', includeMemos: false}));
      assert.deepEqual(share.pages.map((p) => [p.id, p.memo]),
          [['id-a', ''], ['id-b', '']]);
      const withMemos = plain(fn('exportData')(ME, records,
          {kind: 'share', includeMemos: true}));
      assert.equal(withMemos.pages[1].memo, 'b memo');
    });

test('a Sync export carried to another browser arrives whole, once',
    async () => {
      const from = script();
      await from.fn('savePage')(1, {url: at('/pools/1'), title: 'One',
        memo: 'memo'});
      const two = await from.fn('savePage')(1, {url: at('/pools/2'),
        title: 'Two'});
      const three = await from.fn('savePage')(1, {url: at('/pools/3'),
        title: 'Three'});
      await from.fn('setPagePinned')(1, two.id, true);
      await from.fn('deletePage')(1, three.id);
      const before = await storedRecords(from.pfp);
      const text = JSON.stringify(from.fn('exportData')(ME,
          await from.fn('listAllRecords')(1),
          {kind: 'sync', includeMemos: false}));

      const to = script();
      const parsed = to.fn('parseImport')(text, ME);
      assert.equal(parsed.mode, 'sync');
      assert.deepEqual(plain(await to.fn('applyImport')(ME, parsed, {})),
          {added: 2, updated: 0, removed: 0, unchanged: 1, conflicts: 0});
      const arrived = (await storedRecords(to.pfp))
          .filter((r) => r.deletedAt === null);
      assert.deepEqual(arrived, before.filter((r) => r.deletedAt === null));
      assert.deepEqual(plain(await to.fn('applyImport')(ME, parsed, {})),
          {added: 0, updated: 0, removed: 0, unchanged: 3, conflicts: 0},
          'a second import changes nothing');
    });

test('a memo ending on a space comes back from a Sync file unchanged',
    async () => {
      const from = script();
      await from.fn('savePage')(1, {url: at('/wiki_pages/kamiya_nao'),
        title: 'Nao', memo: 'brown_hair blunt_bangs '});
      const text = JSON.stringify(from.fn('exportData')(ME,
          await from.fn('listAllRecords')(1),
          {kind: 'sync', includeMemos: true}));
      const parsed = from.fn('parseImport')(text, ME);
      assert.equal(parsed.pages[0].memo, 'brown_hair blunt_bangs ');
      assert.deepEqual(plain(await from.fn('applyImport')(ME, parsed, {})),
          {added: 0, updated: 0, removed: 0, unchanged: 1, conflicts: 0},
          'the same memo, so nothing to update');
      const imported = from.fn('parseImport')(JSON.stringify({
        schema_version: 1, exported_at: '2026-11-01T00:00:00.000Z',
        user_id: 2, user_name: 'other', kind: 'share', pages: [
          {url: at('/wiki_pages/x'), title: 'X', memo: '  tags   '}],
      }), ME);
      assert.equal(imported.pages[0].memo, 'tags ',
          'another file is tidied the same way');
    });
