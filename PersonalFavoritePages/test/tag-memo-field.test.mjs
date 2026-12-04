/**
 * The per-page `tagMemo` switch (A2.2): whether a wiki or artist page's
 * memo shows as a flag while tagging. Stored only when off (`false`);
 * the save dialog shows it for wiki and artist pages only; exports
 * always write it; Sync takes the newer side and keeps this device's
 * value when the file has none; Add ignores it.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_TIME, SITE, danbooruBody, loadScript, pageReady, plain, press,
  seededDatabase, storedRecords, waitFor,
} from './harness.mjs';

const ME = {id: 1, name: 'tester'};
const WIKI = `${SITE}/wiki_pages/hatsune_miku`;

/** A page with the navbar, ready for Shift+B. */
async function ready(url, options = {}) {
  const pfp = loadScript({
    url, title: 'Page | Danbooru', body: danbooruBody('<p>x</p>'),
    ...options,
  });
  await pageReady(pfp);
  return pfp;
}

async function openByKey(pfp) {
  press(pfp, 'KeyB', {shiftKey: true});
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
}

async function submit(pfp) {
  const primary = pfp.$('#pfp-dialog button[type=submit]');
  await waitFor(() => !primary.disabled);
  primary.click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
}

const box = (pfp) => pfp.$('input[name=tagMemo]');

function writeMemo(pfp, text) {
  const memo = pfp.$('textarea[name=memo]');
  memo.value = text;
  memo.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
}

function toggle(pfp, input, checked) {
  input.checked = checked;
  input.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
}

test('the dialog offers the switch on wiki and artist pages only',
    async () => {
      for (const [url, shown] of [
        [WIKI, true],
        [`${SITE}/artists/123`, true],
        [`${SITE}/posts?tags=touhou`, false],
        [`${SITE}/pools/5`, false],
        [`${SITE}/wiki_pages/123`, false],
      ]) {
        const pfp = await ready(url);
        await openByKey(pfp);
        const label = box(pfp).closest('label');
        assert.equal(label.hidden, !shown, url);
        assert.equal(label.textContent, 'Show this memo while tagging');
        writeMemo(pfp, 'a memo');
        assert.equal(box(pfp).checked, true, `${url}: on for a new page`);
        pfp.close();
      }
    });

test('saving with the switch on stores nothing; off stores false',
    async () => {
      let pfp = await ready(WIKI);
      await openByKey(pfp);
      await submit(pfp);
      let [record] = await storedRecords(pfp);
      assert.equal('tagMemo' in record, false, 'on is the absent field');
      pfp.close();

      pfp = await ready(WIKI);
      await openByKey(pfp);
      writeMemo(pfp, 'twin tails');
      toggle(pfp, box(pfp), false);
      await submit(pfp);
      [record] = await storedRecords(pfp);
      assert.equal(record.tagMemo, false);
      pfp.close();
    });

test('with no memo the switch is off and cannot be ticked', async () => {
  const pfp = await ready(WIKI);
  await openByKey(pfp);
  assert.equal(box(pfp).disabled, true, 'a new page starts with no memo');
  assert.equal(box(pfp).checked, false);
  assert.ok(box(pfp).closest('label').classList.contains('pfp-disabled'));
  writeMemo(pfp, '   ');
  assert.equal(box(pfp).disabled, true, 'spaces are no memo');
  writeMemo(pfp, 'twin tails');
  assert.equal(box(pfp).disabled, false);
  assert.equal(box(pfp).checked, true, 'on, as a new page is');
  toggle(pfp, box(pfp), false);
  writeMemo(pfp, '');
  assert.equal(box(pfp).disabled, true);
  writeMemo(pfp, 'again');
  assert.equal(box(pfp).checked, false, 'back as it was chosen');
  pfp.close();
});

test('clearing the memo leaves the stored switch as it was', async () => {
  const indexedDB = await seededDatabase([
    {url: WIKI, title: 'Miku', memo: 'twin tails', tagMemo: false},
  ]);
  const pfp = await ready(WIKI, {indexedDB});
  await waitFor(() =>
    pfp.$('#nav-favorite-pages-save').classList.contains('pfp-saved'));
  await openByKey(pfp);
  writeMemo(pfp, '');
  assert.equal(box(pfp).disabled, true);
  await submit(pfp);
  const [record] = await storedRecords(pfp);
  assert.equal(record.memo, '');
  assert.equal(record.tagMemo, false);
  pfp.close();
});

test('editing shows the stored switch and turning it on drops the field',
    async () => {
      const indexedDB = await seededDatabase([
        {url: WIKI, title: 'Miku', memo: 'twin tails', tagMemo: false},
      ]);
      const pfp = await ready(WIKI, {indexedDB});
      await waitFor(() =>
        pfp.$('#nav-favorite-pages-save').classList.contains('pfp-saved'));
      await openByKey(pfp);
      assert.equal(box(pfp).checked, false);
      toggle(pfp, box(pfp), true);
      await submit(pfp);
      const [record] = await storedRecords(pfp);
      assert.equal('tagMemo' in record, false);
      assert.equal(record.memo, 'twin tails');
    });

test('a page the switch does not apply to keeps what it has', async () => {
  // Saved off as a wiki page, then moved to a search in the list's edit.
  const pfp = loadScript({url: `${SITE}/static/blank`});
  const save = pfp.probe('savePage');
  const update = pfp.probe('updatePage');
  const record = await save(1, {url: WIKI, title: 'Miku', tagMemo: false});
  assert.equal(record.tagMemo, false);
  const moved = await update(1, record.id, {url: `${SITE}/posts?tags=miku`});
  assert.equal(moved.tagMemo, false, 'no switch in the change: kept');
  const quick = await save(1, {url: WIKI, title: 'Miku again'});
  assert.equal('tagMemo' in quick, false, 'a new save without the switch');
  pfp.close();
});

test('a Backup always writes the switch; a Share has none', () => {
  const pfp = loadScript({url: `${SITE}/static/blank`});
  const record = (n, fields) => ({
    id: `id-${n}`, userId: 1, url: `${SITE}/wiki_pages/tag_${n}`,
    title: `T${n}`, memo: '', type: 'wiki', sortOrder: n, pinned: false,
    createdAt: BASE_TIME, updatedAt: BASE_TIME, deletedAt: null, ...fields,
  });
  const data = (kind) => plain(pfp.probe('exportData')(ME,
      [record(1, {}), record(2, {tagMemo: false})],
      {kind, includeMemos: true}));
  assert.deepEqual(data('sync').pages.map((page) => page.tagMemo),
      [true, false]);
  assert.deepEqual(data('share').pages.map((page) => 'tagMemo' in page),
      [false, false]);
  pfp.close();
});

/** One Sync entry of the pages store's shape. */
function entry(fields = {}) {
  return {
    id: 'page-0001', url: WIKI, title: 'Miku', memo: 'twin tails',
    type: 'wiki', sortOrder: 1000, pinned: false, createdAt: BASE_TIME,
    updatedAt: BASE_TIME, deletedAt: null, ...fields,
  };
}

const file = (pages, head = {}) => JSON.stringify({
  schema_version: 1, exported_at: '2026-11-01T00:00:00.000Z', user_id: 1,
  user_name: 'tester', kind: 'sync', pages, ...head,
});

/**
 * Imports `pages` over a local copy of entry() with `localFields`.
 * @return {!Promise<{record: !Object, counts: !Object}>}
 */
async function syncOver(localFields, pages, head = {}) {
  const indexedDB = await seededDatabase([]);
  const pfp = loadScript({url: `${SITE}/static/blank`, indexedDB});
  const local = {...entry(localFields), userId: 1};
  await pfp.probe('withStore')('pages', 'readwrite', (store) =>
    pfp.probe('requestToPromise')(store.put(local)));
  const parsed = pfp.probe('parseImport')(file(pages, head), ME);
  const counts = plain(await pfp.probe('applyImport')(ME, parsed, {
    includeMemos: true,
  }));
  const records = await storedRecords(pfp);
  pfp.close();
  return {record: records.find((r) => r.url === WIKI), records, counts};
}

test('Sync: the newer side wins the switch, both ways', async () => {
  let {record, counts} = await syncOver({},
      [entry({tagMemo: false, updatedAt: BASE_TIME + 5})]);
  assert.equal(record.tagMemo, false);
  assert.equal(counts.updated, 1, 'only the switch differs: still a change');

  ({record, counts} = await syncOver({tagMemo: false},
      [entry({tagMemo: true, updatedAt: BASE_TIME + 5})]));
  assert.equal('tagMemo' in record, false, 'on again: the field goes');
  assert.equal(counts.updated, 1);

  ({record, counts} = await syncOver({tagMemo: false, updatedAt: BASE_TIME + 9},
      [entry({tagMemo: true, updatedAt: BASE_TIME + 5})]));
  assert.equal(record.tagMemo, false, 'the local side is newer');
  assert.equal(counts.unchanged, 1);
});

test('Sync: a file without the field keeps this device\'s switch',
    async () => {
      const {record, counts} = await syncOver({tagMemo: false},
          [entry({memo: 'newer memo', updatedAt: BASE_TIME + 5})]);
      assert.equal(record.memo, 'newer memo');
      assert.equal(record.tagMemo, false);
      assert.equal(counts.updated, 1);

      const same = await syncOver({tagMemo: false},
          [entry({updatedAt: BASE_TIME + 5})]);
      assert.equal(same.counts.unchanged, 1,
          'nothing else newer: nothing to change');
    });

test('Sync: the same page saved on two devices keeps the newer switch',
    async () => {
      // Different ids, same URL: the record changed last stays.
      const {record, records} = await syncOver({tagMemo: false},
          [entry({id: 'page-0002', createdAt: BASE_TIME + 1,
            updatedAt: BASE_TIME + 5, memo: 'from the file'})]);
      assert.equal(records.length, 1);
      assert.equal(record.id, 'page-0002');
      assert.equal(record.memo, 'from the file');
      assert.equal(record.tagMemo, false, 'the file has no field: kept');
    });

test('Sync: a switch that is not true or false makes the entry invalid',
    () => {
      const pfp = loadScript({url: `${SITE}/static/blank`});
      const read = pfp.probe('parseImport');
      const sync = plain(read(file([entry({tagMemo: 'no'})]), ME));
      assert.equal(sync.pages.length, 0);
      assert.equal(sync.invalid.malformed, 1);
      const add = plain(read(file([entry({tagMemo: 'no'})],
          {user_id: 2, kind: 'share'}), ME));
      assert.equal(add.pages.length, 1, 'Add mode does not read it');
      pfp.close();
    });

test('Add ignores the switch in the file', async () => {
  const indexedDB = await seededDatabase([]);
  const pfp = loadScript({url: `${SITE}/static/blank`, indexedDB});
  const parsed = pfp.probe('parseImport')(
      file([entry({tagMemo: false})], {user_id: 2, kind: 'share'}), ME);
  assert.equal(parsed.mode, 'add');
  await pfp.probe('applyImport')(ME, parsed,
      {includeMemos: true, skip: new Set()});
  const [record] = await storedRecords(pfp);
  assert.equal(record.url, WIKI);
  assert.equal('tagMemo' in record, false);
  pfp.close();
});
