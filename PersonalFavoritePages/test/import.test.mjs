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

test('Add: the two kept forms arrive without their query', () => {
  // The upload page submits its ?url= as it opens, and the composer is
  // filled in from its query (Danbooru 03c4210, final review R14).
  const {fn} = script();
  const pages = (head) => plain(fn('parseImport')(exportText([
    entry(1, {url: at('/uploads/new?url=https%3A%2F%2Fexample.com%2Fa.png')}),
    entry(2, {url: at('/dmails/new?dmail%5Bto_name%5D=x&dmail%5Bbody%5D=y')}),
    entry(3, {url: at('/uploads/new.html?url=x'), title: undefined}),
    entry(4, {url: at('/uploads?search%5Bstatus%5D=pending')}),
    // Danbooru sends this on to /uploads/new with its query (routes.rb
    // at 03c4210; pre-release check P2).
    entry(5, {url: at('/uploads/batch?url=https%3A%2F%2Fexample.com%2Fb')}),
  ], head), ME).pages.map((page) => [page.url, page.title]));
  assert.deepEqual(pages({kind: 'share'}), [
    [at('/uploads/new'), 'Pool 1'],
    [at('/dmails/new'), 'Pool 2'],
    [at('/uploads/new.html'), '/uploads/new.html'],
    [at('/uploads?search%5Bstatus%5D=pending'), 'Pool 4'],
    [at('/uploads/batch'), 'Pool 5'],
  ]);
  // This account's own Backup keeps them as they were saved.
  assert.deepEqual(pages({}).map(([url]) => url), [
    at('/uploads/new?url=https%3A%2F%2Fexample.com%2Fa.png'),
    at('/dmails/new?dmail%5Bto_name%5D=x&dmail%5Bbody%5D=y'),
    at('/uploads/new.html?url=x'),
    at('/uploads?search%5Bstatus%5D=pending'),
    at('/uploads/batch?url=https%3A%2F%2Fexample.com%2Fb'),
  ]);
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
      {added: 1, updated: 2, removed: 0, unchanged: 1});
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
      {added: 0, updated: 0, removed: 1, unchanged: 2});
  assert.deepEqual(plan.removed, [{title: 'Gone', url: at('/pools/1')}]);
  assert.deepEqual([plan.added, plan.changed], [[], []]);
  // The removal of a page never saved here is kept too: this device may
  // be the one that passes it on to a device that still has the page.
  assert.deepEqual(plan.puts.map((r) => [r.id, r.deletedAt]),
      [['id-removed-there', 20], ['id-never-here', 30]]);
});

test('Sync: one page saved on two devices becomes one record', () => {
  const {fn} = script();
  // Edited later on the other device: that record stays, whole.
  const theirs = plain(fn('planSync')(1, [
    local(1, {id: 'id-here', title: 'Here', createdAt: 5, updatedAt: 5}),
  ], [
    entry(1, {id: 'id-there', title: 'There', createdAt: 7, updatedAt: 9}),
  ]));
  assert.deepEqual(theirs.puts.map((r) => [r.id, r.title, r.createdAt,
    r.updatedAt]), [['id-there', 'There', 7, 9]]);
  assert.deepEqual(theirs.deletes, ['id-here']);
  assert.deepEqual(theirs.counts,
      {added: 0, updated: 1, removed: 0, unchanged: 0},
      'to the user the page changed: nothing came or went');
  // Changed here later: this device's record stays, the file's is left.
  const mine = plain(fn('planSync')(1, [
    local(1, {id: 'id-here', title: 'Here', createdAt: 7, updatedAt: 9}),
  ], [
    entry(1, {id: 'id-there', title: 'There', createdAt: 5, updatedAt: 6}),
  ]));
  assert.deepEqual([mine.puts, mine.deletes], [[], []]);
  assert.equal(mine.counts.unchanged, 1);
  // Removed there after it was saved here: the removal stays.
  const gone = plain(fn('planSync')(1, [
    local(1, {id: 'id-here', title: 'Here', updatedAt: 7}),
  ], [entry(1, {id: 'id-there', updatedAt: 9, deletedAt: 9})]));
  assert.deepEqual(gone.puts.map((r) => [r.id, r.deletedAt]),
      [['id-there', 9]]);
  assert.deepEqual([gone.deletes, gone.removed, gone.counts.removed],
      [['id-here'], [{title: 'Here', url: at('/pools/1')}], 1]);
});

test('Sync: an address goes to the record that changed last', () => {
  const {fn} = script();
  const holder = local(2, {id: 'id-holder', title: 'Holder', updatedAt: 3});
  const mover = local(1, {id: 'id-mover', updatedAt: 1});
  // A page moved there onto the address of a page saved here.
  const taken = plain(fn('planSync')(1, [mover, holder],
      [entry(2, {id: 'id-mover', title: 'Moved', updatedAt: 5})]));
  assert.deepEqual(taken.puts.map((r) => [r.id, r.url, r.title]),
      [['id-mover', at('/pools/2'), 'Moved']]);
  assert.deepEqual(taken.deletes, ['id-holder']);
  assert.deepEqual(taken.counts,
      {added: 0, updated: 1, removed: 1, unchanged: 0});
  assert.deepEqual(taken.removed, [{title: 'Holder', url: at('/pools/2')}]);
  // The preview names the move: where it was, where it goes.
  assert.deepEqual(taken.changed, [{
    before: {title: 'Pool 1', url: at('/pools/1')},
    after: {title: 'Moved', url: at('/pools/2')},
    fields: ['order'],
  }]);
  // The page here changed later than the move: it keeps its address, and
  // the moved page stays where this device has it.
  const held = plain(fn('planSync')(1, [mover, {...holder, updatedAt: 9}],
      [entry(2, {id: 'id-mover', updatedAt: 5})]));
  assert.deepEqual([held.puts, held.deletes], [[], []]);
  // Had this device moved it and the file kept the old address, it goes
  // back there: either device ends with the same two pages.
  const back = plain(fn('planSync')(1,
      [{...mover, url: at('/pools/2'), updatedAt: 5}],
      [entry(1, {id: 'id-mover', updatedAt: 1}),
        entry(2, {id: 'id-holder', updatedAt: 9})]));
  assert.deepEqual(back.puts.map((r) => [r.id, r.url, r.updatedAt]).sort(),
      [['id-holder', at('/pools/2'), 9], ['id-mover', at('/pools/1'), 1]]);
  assert.deepEqual(back.deletes, []);
  // With no other address on either side, it gives way.
  const nowhere = plain(fn('planSync')(1, [{...holder, updatedAt: 9}],
      [entry(2, {id: 'id-mover', updatedAt: 5})]));
  assert.deepEqual([nowhere.puts, nowhere.deletes], [[], []]);
  // An old removal holds the address: it gives way.
  const freed = plain(fn('planSync')(1, [mover, {...holder, deletedAt: 3}],
      [entry(2, {id: 'id-mover', updatedAt: 5})]));
  assert.deepEqual(freed.puts.map((r) => [r.id, r.url]),
      [['id-mover', at('/pools/2')]]);
  assert.deepEqual(freed.deletes, ['id-holder']);
  assert.deepEqual(freed.counts,
      {added: 0, updated: 1, removed: 0, unchanged: 0});
});

test('Sync: a time newer than the one here is stored, content or not', () => {
  const {fn} = script();
  // Another device stamped the record without changing it (a rule that
  // has since gone, or a clock): this device takes the time, or the two
  // would each write their own to the file for ever.
  const plan = plain(fn('planSync')(1,
      [local(1, {id: 'id-same', updatedAt: 10})],
      [entry(1, {id: 'id-same', updatedAt: 20})]));
  assert.deepEqual(plan.puts.map((r) => [r.id, r.updatedAt]),
      [['id-same', 20]]);
  assert.deepEqual(plan.counts,
      {added: 0, updated: 0, removed: 0, unchanged: 1});
});

test('Sync: two changes in the same millisecond fall the same way on both ' +
    'devices', () => {
  const {fn} = script();
  const a = local(1, {id: 'id-tie', title: 'Alpha', updatedAt: 10});
  const b = local(1, {id: 'id-tie', title: 'Beta', updatedAt: 10});
  const {userId: _a, ...entryA} = a;
  const {userId: _b, ...entryB} = b;
  const onA = plain(fn('planSync')(1, [a], [entryB]));
  const onB = plain(fn('planSync')(1, [b], [entryA]));
  const titleOn = (plan, own) => (plan.puts[0] ?? own).title;
  assert.equal(titleOn(onA, a), titleOn(onB, b));
  assert.equal(onA.puts.length + onB.puts.length, 1, 'one of them gives way');
});

/**
 * A device as planSync sees it: its records, a merge with a file, and
 * the file it would write.
 */
function deviceOf(fn, records) {
  let list = records.map((record) => ({...record}));
  return {
    get records() {
      return list;
    },
    /** As an export lists them: the same fields in the same order. */
    file() {
      return list.map((r) => ({id: r.id, url: r.url, title: r.title,
        memo: r.memo, sortOrder: r.sortOrder, pinned: r.pinned,
        tagMemo: r.tagMemo !== false, watch: r.watch === true,
        createdAt: r.createdAt, updatedAt: r.updatedAt,
        deletedAt: r.deletedAt}));
    },
    merge(file) {
      const before = list.filter((r) => r.deletedAt === null).length;
      const plan = plain(fn('planSync')(1, list, file));
      const gone = new Set(plan.deletes);
      const put = new Map(plan.puts.map((r) => [r.id, r]));
      list = [...list.filter((r) => !gone.has(r.id) && !put.has(r.id)),
        ...plan.puts];
      const urls = list.map((r) => r.url);
      assert.equal(new Set(urls).size, urls.length, 'one record per address');
      assert.equal(list.filter((r) => r.deletedAt === null).length,
          before + plan.counts.added - plan.counts.removed,
          'the counts add up to the list (savedAfter)');
      return plan;
    },
    /** Its records, in a form two devices can be compared by. */
    state() {
      return list.map(({type: _type, ...rest}) => rest)
          .sort((x, y) => x.id.localeCompare(y.id));
    },
  };
}

test('Sync: the file\'s order does not change the result', () => {
  const {fn} = script();
  const records = [
    local(1, {id: 'id-one', updatedAt: 1}),
    local(2, {id: 'id-two', updatedAt: 1}),
    local(3, {id: 'id-three', updatedAt: 1}),
    local(4, {id: 'id-gone', updatedAt: 1, deletedAt: 1}),
  ];
  // On the other device: one and two swapped addresses, three moved onto
  // the old removal's address, and a new page took three's old address.
  const file = [
    entry(2, {id: 'id-one', updatedAt: 5}),
    entry(1, {id: 'id-two', updatedAt: 6}),
    entry(4, {id: 'id-three', updatedAt: 7}),
    entry(3, {id: 'id-new', updatedAt: 8}),
  ];
  const orders = [file, [...file].reverse(),
    [file[2], file[0], file[3], file[1]]];
  const results = orders.map((order) => {
    const device = deviceOf(fn, records);
    device.merge(order);
    return device.state();
  });
  assert.deepEqual(results[1], results[0]);
  assert.deepEqual(results[2], results[0]);
  assert.deepEqual(results[0].map((r) => [r.id, r.url.slice(SITE.length)]), [
    ['id-new', '/pools/3'], ['id-one', '/pools/2'],
    ['id-three', '/pools/4'], ['id-two', '/pools/1']]);
});

test('Sync: devices that merge each other\'s lists end with the same list',
    () => {
      const {fn} = script();
      // A small pool of addresses, so pages meet: saved twice, moved onto
      // each other, removed and saved again, in any order of syncs.
      let seed = 20261204;
      const random = (n) => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return Math.floor(seed / 65536) % n;
      };
      const sameList = (a, b) => {
        const text = (file) => JSON.stringify(
            [...file].sort((x, y) => x.id.localeCompare(y.id)));
        return text(a) === text(b);
      };
      for (let round = 0; round < 300; round++) {
        let clock = 100;
        let nextId = 0;
        const devices = [deviceOf(fn, []), deviceOf(fn, []), deviceOf(fn, [])];
        let file = [];
        /** @return {boolean} Whether the device wrote the file. */
        const sync = (device) => {
          device.merge(file);
          const mine = device.file();
          if (sameList(mine, file)) return false;
          file = mine;
          return true;
        };
        const act = (device) => {
          const list = device.records;
          const live = list.filter((r) => r.deletedAt === null);
          const url = at(`/pools/${random(4) + 1}`);
          const holder = list.find((r) => r.url === url);
          const now = clock += random(3);
          const kind = random(4);
          if (kind === 0 && !(holder && holder.deletedAt === null)) {
            // Save: a new record, or the removal there back under its id.
            const record = local(1, {id: holder?.id ?? `id-${nextId++}`,
              url, title: `t${now}`, createdAt: now, updatedAt: now});
            if (holder) list.splice(list.indexOf(holder), 1);
            list.push(record);
          } else if (kind === 1 && live.length) {
            const page = live[random(live.length)];
            Object.assign(page, {deletedAt: now, updatedAt: now});
          } else if (kind === 2 && live.length) {
            const page = live[random(live.length)];
            Object.assign(page, {title: `t${now}`, updatedAt: now});
          } else if (kind === 3 && live.length &&
              !(holder && holder.deletedAt === null)) {
            // Edit the address: an old removal there is dropped.
            const page = live[random(live.length)];
            if (holder) list.splice(list.indexOf(holder), 1);
            Object.assign(page, {url, updatedAt: now});
          }
        };
        for (let step = 0; step < 12; step++) {
          const device = devices[random(devices.length)];
          if (random(3) === 0) sync(device); else act(device);
        }
        // No more changes: a few rounds of syncs must settle.
        let quiet = 0;
        for (let turn = 0; turn < 30 && quiet < devices.length; turn++) {
          quiet = sync(devices[turn % devices.length]) ? 0 : quiet + 1;
        }
        assert.equal(quiet, devices.length, `round ${round}: no device ` +
            'writes any more');
        assert.deepEqual(devices[1].state(), devices[0].state(),
            `round ${round}`);
        assert.deepEqual(devices[2].state(), devices[0].state(),
            `round ${round}`);
      }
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

test('Apply drops the state of a page it moves; one replaced at its ' +
    'address hands its state on', async () => {
  const {pfp, fn} = script();
  await seed(pfp, [
    {id: 'id-here', url: '/pools/1', createdAt: 7, updatedAt: 9},
    {id: 'id-mover', url: '/pools/2', updatedAt: 1},
    {id: 'id-edited', url: '/pools/3', updatedAt: 1},
    {id: 'id-untouched', url: '/pools/4', updatedAt: 1},
  ]);
  await putPageState(pfp,
      ['id-here', 'id-mover', 'id-edited', 'id-untouched']);
  const parsed = fn('parseImport')(exportText([
    // Saved there too and changed later: the record here gives way.
    entry(1, {id: 'id-there', createdAt: 5, updatedAt: 12}),
    entry(5, {id: 'id-mover', updatedAt: 5}),
    entry(3, {id: 'id-edited', title: 'New title', updatedAt: 5}),
  ]), ME);
  await fn('applyImport')(ME, parsed, {});
  const stored = await storedRecords(pfp);
  assert.deepEqual(stored.map((r) => [r.id, r.url.slice(SITE.length)]).sort(),
      [['id-edited', '/pools/3'], ['id-mover', '/pools/5'],
        ['id-there', '/pools/1'], ['id-untouched', '/pools/4']]);
  // The same page under the file's id keeps what this device knew of it.
  assert.deepEqual(await pageStateIds(pfp),
      ['id-edited', 'id-there', 'id-untouched']);
});

test('Apply lets pages swap addresses and take one just left', async () => {
  const {pfp, fn} = script();
  await seed(pfp, [
    {id: 'id-page-one', url: '/pools/1', updatedAt: 1},
    {id: 'id-page-two', url: '/pools/2', updatedAt: 1},
    {id: 'id-page-three', url: '/pools/3', updatedAt: 1},
    {id: 'id-page-four', url: '/pools/4', updatedAt: 1},
  ]);
  // One address per record at every step (the unique index): each of
  // these writes would fail if the address were still taken.
  const parsed = fn('parseImport')(exportText([
    entry(2, {id: 'id-page-one', updatedAt: 5}),
    entry(1, {id: 'id-page-two', updatedAt: 5}),
    entry(4, {id: 'id-page-three', updatedAt: 5}),
    entry(5, {id: 'id-page-four', updatedAt: 5}),
    entry(3, {id: 'id-page-new', updatedAt: 5}),
  ]), ME);
  assert.deepEqual(plain(await fn('applyImport')(ME, parsed, {})),
      {added: 1, updated: 4, removed: 0, unchanged: 0});
  assert.deepEqual((await storedRecords(pfp))
      .map((r) => [r.id, r.url.slice(SITE.length)]).sort(),
  [['id-page-four', '/pools/5'], ['id-page-new', '/pools/3'], ['id-page-one', '/pools/2'],
    ['id-page-three', '/pools/4'], ['id-page-two', '/pools/1']]);
});

test('Apply that changes nothing writes nothing', async () => {
  const {pfp, fn} = script();
  await seed(pfp, [{id: 'id-page-one', url: '/pools/1', updatedAt: 9}]);
  let writes = 0;
  const counting = () => writes++;
  fn('pageWriteListeners').add(counting);
  const parsed = fn('parseImport')(exportText([
    entry(1, {id: 'id-page-one', updatedAt: 5}),
  ]), ME);
  assert.deepEqual(plain(await fn('applyImport')(ME, parsed, {})),
      {added: 0, updated: 0, removed: 0, unchanged: 1});
  assert.equal(writes, 0, 'nobody is told the list changed');
  fn('pageWriteListeners').delete(counting);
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
      // Share: addresses and titles in the list's order, memos on
      // request, and nothing that names a record or the account (final
      // review R12).
      const share = plain(fn('exportData')(ME, records,
          {kind: 'share', includeMemos: false}));
      assert.deepEqual(Object.keys(share), ['schema_version', 'exported_at',
        'user_name', 'kind', 'pages']);
      assert.deepEqual(share.pages, [
        {url: at('/pools/3'), title: 'Pool 3'},
        {url: at('/pools/1'), title: 'Pool 1'},
      ]);
      const withMemos = plain(fn('exportData')(ME, records,
          {kind: 'share', includeMemos: true}));
      assert.deepEqual(withMemos.pages.map((p) => Object.keys(p)),
          [['url', 'title', 'memo'], ['url', 'title', 'memo']]);
      assert.equal(withMemos.pages[1].memo, 'b memo');
      // Another user's Add reads it whole.
      const other = script();
      assert.deepEqual(plain(other.fn('parseImport')(JSON.stringify(withMemos),
          {id: 2, name: 'other'})).pages, [
        {url: at('/pools/3'), title: 'Pool 3', memo: ''},
        {url: at('/pools/1'), title: 'Pool 1', memo: 'b memo'},
      ]);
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
          {added: 2, updated: 0, removed: 0, unchanged: 1});
      // The removal travels too, for the devices this one syncs with.
      const byId = (records) =>
        [...records].sort((x, y) => x.id.localeCompare(y.id));
      assert.equal(before.filter((r) => r.deletedAt !== null).length, 1);
      assert.deepEqual(byId(await storedRecords(to.pfp)), byId(before));
      assert.deepEqual(plain(await to.fn('applyImport')(ME, parsed, {})),
          {added: 0, updated: 0, removed: 0, unchanged: 3},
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
          {added: 0, updated: 0, removed: 0, unchanged: 1},
          'the same memo, so nothing to update');
      const imported = from.fn('parseImport')(JSON.stringify({
        schema_version: 1, exported_at: '2026-11-01T00:00:00.000Z',
        user_id: 2, user_name: 'other', kind: 'share', pages: [
          {url: at('/wiki_pages/x'), title: 'X', memo: '  tags   '}],
      }), ME);
      assert.equal(imported.pages[0].memo, 'tags ',
          'another file is tidied the same way');
    });
