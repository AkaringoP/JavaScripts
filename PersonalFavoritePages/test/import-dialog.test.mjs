import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  loadScript, danbooruBody, NOT_FOUND, LIST_URL, seededDatabase, pageReady,
  waitFor, press, jsonResponse, storedRecords, plain, BASE_TIME,
} from './harness.mjs';

const SAVED = [
  {url: '/posts?tags=cat', title: 'Cats', updatedAt: BASE_TIME},
  {url: '/wiki_pages/help:home', title: 'Help home',
    updatedAt: BASE_TIME},
];

/**
 * An export file's text.
 * @param {!Array<!Object>} pages Entries; Add mode needs url, title, memo.
 * @param {!Object=} head Fields that replace the file's own.
 * @return {string}
 */
function exportText(pages, head = {}) {
  return JSON.stringify({
    schema_version: 1,
    exported_at: new Date(BASE_TIME).toISOString(),
    user_id: 1,
    user_name: 'tester',
    kind: 'sync',
    pages,
    ...head,
  });
}

/**
 * A Sync entry as an export holds it.
 * @param {string} id
 * @param {string} url
 * @param {!Object=} more
 * @return {!Object}
 */
const syncEntry = (id, url, more = {}) => ({
  id, url, title: `Entry ${id}`, memo: '', sortOrder: 5000, pinned: false,
  createdAt: BASE_TIME, updatedAt: BASE_TIME + 1000, deletedAt: null,
  ...more,
});

/**
 * Loads the list page with the pages seeded.
 * @param {!Array<!Object>=} fields Records to seed.
 * @return {!Promise<!Object>} The loaded page, list drawn.
 */
async function openList(fields = SAVED) {
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    indexedDB: await seededDatabase(fields),
    fetch: async () => jsonResponse([]),
  });
  await pageReady(pfp);
  await waitFor(() => pfp.$('.pfp-list') !== null);
  return pfp;
}

/**
 * Opens the Import dialog from the subnav button.
 * @param {!Array<!Object>=} fields Records to seed.
 * @return {!Promise<!Object>}
 */
async function openImport(fields = SAVED) {
  const pfp = await openList(fields);
  pfp.$$('.pfp-subnav-action')
      .find((each) => each.textContent === 'Import').click();
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
  return pfp;
}

/**
 * Types text into the paste box and waits for the preview to settle.
 * @param {!Object} pfp
 * @param {string} text
 * @param {function(): boolean} until What shows when it has been read.
 * @return {!Promise<void>}
 */
async function paste(pfp, text, until) {
  const box = pfp.$('textarea[name="paste"]');
  box.value = text;
  box.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
  await waitFor(until);
}

const apply = (pfp) => pfp.$$('#pfp-dialog button')
    .find((each) => each.textContent === 'Apply');
const preview = (pfp) => pfp.$('.pfp-import-preview').textContent;
const counts = (pfp) => pfp.$('.pfp-import-counts').textContent;
const error = (pfp) => pfp.$('.pfp-form-error');
const previewed = (pfp) => () => pfp.$('.pfp-import-counts') !== null;
const failed = (pfp) => () => !pfp.$('.pfp-form-error').hidden;

/**
 * A File of the given text.
 * @param {!Object} pfp
 * @param {string} text
 * @param {string=} name
 * @return {!File}
 */
const makeFile = (pfp, text, name = 'export.json') =>
  new pfp.window.File([text], name, {type: 'application/json'});

/**
 * A drop on the window carrying files, like a browser's.
 * @param {!Object} pfp
 * @param {!Array<!File>} files
 */
function drop(pfp, files) {
  const event = new pfp.window.Event('drop', {
    bubbles: true, cancelable: true,
  });
  Object.defineProperty(event, 'dataTransfer', {
    value: {types: ['Files'], files},
  });
  pfp.window.dispatchEvent(event);
}

test('pasted Sync text of the same account says it merges, and Apply ' +
    'stores it', async () => {
  const pfp = await openImport();
  const text = exportText([
    syncEntry('aaaaaaaa-0001', '/posts?tags=dog'),
    syncEntry('seed-0000', '/posts?tags=cat', {
      title: 'Cats, renamed', sortOrder: 0, updatedAt: BASE_TIME + 5000,
    }),
  ]);
  await paste(pfp, text, previewed(pfp));
  assert.match(preview(pfp), /a Backup of this account/);
  assert.match(preview(pfp), /merged into this list/);
  assert.match(counts(pfp), /1 new · 1 updated/);
  assert.equal(apply(pfp).disabled, false);
  // Nothing is stored before Apply.
  const before = await storedRecords(pfp);
  assert.deepEqual(before.map((record) => record.title),
      ['Cats', 'Help home']);

  apply(pfp).click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  const after = await storedRecords(pfp);
  assert.deepEqual(after.map((record) => record.title).sort(),
      ['Cats, renamed', 'Entry aaaaaaaa-0001', 'Help home']);
  assert.match(pfp.$('#pfp-toast').textContent,
      /Imported: 1 new, 1 updated, 0 removed\./);
  await waitFor(() => pfp.$$('.pfp-col-title a').length === 3);
});

test('a Sync preview lists every page it adds, changes and removes',
    async () => {
      // Anyone can write a file naming this account: what it does is
      // shown page by page (final review R12).
      const pfp = await openImport();
      const added = Array.from({length: 22}, (_, i) => syncEntry(
          `aaaaaaaa-${String(i).padStart(4, '0')}`, `/pools/${i + 1}`,
          {title: `Pool ${i + 1}`}));
      const text = exportText([
        ...added,
        // Moved, renamed, pinned and given a memo at once.
        syncEntry('seed-0000', '/posts?tags=kitten', {
          title: 'Kittens', memo: 'small', pinned: true, sortOrder: 0,
          updatedAt: BASE_TIME + 5000,
        }),
        syncEntry('seed-0001', '/wiki_pages/help:home', {
          title: 'Help home', sortOrder: 1000, deletedAt: BASE_TIME + 9000,
          updatedAt: BASE_TIME + 9000,
        }),
      ]);
      await paste(pfp, text, previewed(pfp));
      assert.match(preview(pfp),
          /It adds 22 saved pages:.*It changes 1 saved page:.*It removes 1 saved page:/s);
      const lists = pfp.$$('.pfp-import-changes').map((list) =>
        [...list.children].map((item) => [...item.children]
            .map((line) => line.textContent)));
      assert.equal(lists.length, 3);
      assert.deepEqual(lists[0].slice(0, 2),
          [['Pool 1', '/pools/1'], ['Pool 2', '/pools/2']]);
      assert.equal(lists[0].length, 21, 'twenty, then a button for the rest');
      // The rest can be seen too: a page past the twentieth could be one
      // sent somewhere else (pre-release check P1).
      const more = pfp.$('.pfp-import-changes .pfp-import-more button');
      assert.equal(more.textContent, 'Show 2 more (2 not shown)');
      more.focus();
      more.click();
      const all = [...pfp.$$('.pfp-import-changes')[0].children]
          .map((item) => item.firstChild.textContent);
      assert.equal(all.length, 22);
      assert.deepEqual(all.slice(-2), ['Pool 21', 'Pool 22']);
      assert.equal(pfp.$('.pfp-import-more'), null);
      assert.deepEqual(lists[1], [['Cats → Kittens',
        '/posts?tags=cat → /posts?tags=kitten · memo, pin']]);
      assert.deepEqual(lists[2], [['Help home', '/wiki_pages/help:home']]);
      const removing = [...pfp.$$('.pfp-import-preview p')]
          .find((line) => line.textContent === 'It removes 1 saved page:');
      assert.equal(removing.className, 'pfp-import-warning');
      assert.equal((await storedRecords(pfp)).length, 2);
    });

test('a long Sync preview shows its pages 200 at a time after the first ' +
    'twenty, the button keeping the focus (P1)', async () => {
  const pfp = await openImport();
  const added = Array.from({length: 450}, (_, i) => syncEntry(
      `aaaaaaaa-${String(i).padStart(4, '0')}`, `/pools/${i + 1}`,
      {title: `Pool ${i + 1}`}));
  await paste(pfp, exportText(added), previewed(pfp));
  const items = () => pfp.$$('.pfp-import-changes li:not(.pfp-import-more)');
  const more = () => pfp.$('.pfp-import-changes .pfp-import-more button');
  assert.equal(items().length, 20);
  assert.equal(more().textContent, 'Show 200 more (430 not shown)');
  more().focus();
  more().click();
  assert.equal(items().length, 220);
  assert.equal(pfp.document.activeElement, more(), 'still on the button');
  assert.equal(more().textContent, 'Show 200 more (230 not shown)');
  more().click();
  more().click();
  assert.equal(items().length, 450);
  assert.equal(more(), null);
  assert.equal(items()[449].textContent, 'Pool 450/pools/450');
});

test('another account\'s export is Add mode: tick boxes, saved pages ' +
    'counted, unticked pages stay out', async () => {
  const pfp = await openImport();
  const text = exportText([
    {url: '/posts?tags=cat', title: 'Cats again'},
    {url: '/posts?tags=dog', title: 'Dogs'},
    {url: '/posts?tags=fox', title: 'Foxes'},
  ], {user_id: 2, user_name: 'noa'});
  await paste(pfp, text, previewed(pfp));
  assert.match(preview(pfp), /From @noa: pages to add to your list\./);
  assert.match(counts(pfp), /2 to add · 1 already saved/);
  const ticks = pfp.$$('.pfp-import-list input[type="checkbox"]');
  assert.deepEqual(ticks.map((tick) => tick.checked), [false, true, true]);
  assert.deepEqual(ticks.map((tick) => tick.disabled), [true, false, false]);
  assert.match(pfp.$$('.pfp-import-item-url')[0].textContent, /saved$/);

  ticks[2].click();
  assert.match(counts(pfp), /1 to add · 1 already saved/);
  apply(pfp).click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  const titles = (await storedRecords(pfp)).map((record) => record.title);
  assert.equal(titles.length, 3);
  assert.ok(titles.includes('Dogs'));
  assert.ok(!titles.includes('Foxes'));
  assert.ok(!titles.includes('Cats again'));
  assert.match(pfp.$('#pfp-toast').textContent, /^Added 1 saved page\./);
});

test('a long Add preview draws its ticks 200 at a time', async () => {
  // Final review R40: 10,000 ticks at once took 0.8 s, 4 s on a phone.
  const pfp = await openImport();
  const pages = Array.from({length: 450}, (_, i) =>
    ({url: '/posts?tags=t' + i, title: 'Page ' + i}));
  await paste(pfp, exportText(pages, {user_id: 2, user_name: 'noa'}),
      previewed(pfp));
  const ticks = () => pfp.$$('.pfp-import-list input[type="checkbox"]');
  const more = () => pfp.$('.pfp-import-more button');
  assert.equal(ticks().length, 200);
  assert.equal(more().textContent, 'Show 200 more (250 not shown)');
  assert.match(counts(pfp), /450 to add/);
  more().click();
  assert.equal(ticks().length, 400);
  assert.equal(more().textContent, 'Show 50 more (50 not shown)');
  ticks()[399].click();
  more().click();
  assert.equal(ticks().length, 450);
  assert.equal(more(), null);
  assert.match(counts(pfp), /449 to add/);
  apply(pfp).click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  const titles = (await storedRecords(pfp)).map((record) => record.title);
  assert.equal(titles.length, 2 + 449);
  assert.ok(!titles.includes('Page 399') && titles.includes('Page 449'));
});

test('Select none and Select all tick every page to add, drawn or not ' +
    '(R52)', async () => {
  const pfp = await openImport();
  const pages = Array.from({length: 250}, (_, i) =>
    ({url: '/posts?tags=t' + i, title: 'Page ' + i}));
  pages.push({url: '/posts?tags=cat', title: 'Cats again'});
  await paste(pfp, exportText(pages, {user_id: 2, user_name: 'noa'}),
      previewed(pfp));
  const ticks = () => pfp.$$('.pfp-import-list input[type="checkbox"]');
  const choice = (text) => pfp.$$('.pfp-import-select button')
      .find((button) => button.textContent === text);
  assert.equal(pfp.$('.pfp-import-select').textContent,
      'Select all · Select none');
  choice('Select none').click();
  assert.match(counts(pfp), /^0 to add · 1 already saved/);
  assert.ok(ticks().every((tick) => !tick.checked));
  assert.equal(apply(pfp).disabled, true);
  // The pages drawn later come unticked too.
  pfp.$('.pfp-import-more button').click();
  assert.equal(ticks().length, 251);
  assert.ok(ticks().every((tick) => !tick.checked));
  ticks()[249].click();
  assert.match(counts(pfp), /^1 to add/);
  choice('Select all').click();
  assert.match(counts(pfp), /^250 to add · 1 already saved/);
  assert.deepEqual(ticks().filter((tick) => !tick.checked).length, 1,
      'the saved page stays as it is');
});

test('a Share export of the same account is Add mode too', async () => {
  const pfp = await openImport();
  const text = exportText([{url: '/posts?tags=dog', title: 'Dogs'}],
      {kind: 'share'});
  await paste(pfp, text, previewed(pfp));
  assert.match(preview(pfp), /pages to add to your list/);
  assert.doesNotMatch(preview(pfp), /Sync/);
});

test('the memo option offers memos and leaves them out when unticked',
    async () => {
      const pfp = await openImport();
      const text = exportText([
        {url: '/posts?tags=dog', title: 'Dogs', memo: 'good dogs'},
      ], {user_id: 2, user_name: 'noa', kind: 'share'});
      await paste(pfp, text, previewed(pfp));
      const box = pfp.$('input[name="memos"]');
      assert.equal(box.checked, true);
      box.click();
      apply(pfp).click();
      await waitFor(() => pfp.$('#pfp-dialog') === null);
      const dogs = (await storedRecords(pfp))
          .find((record) => record.title === 'Dogs');
      assert.equal(dogs.memo, '');
    });

test('memos are kept when the option stays ticked', async () => {
  const pfp = await openImport();
  const text = exportText([
    {url: '/posts?tags=dog', title: 'Dogs', memo: 'good dogs'},
  ], {user_id: 2, user_name: 'noa'});
  await paste(pfp, text, previewed(pfp));
  apply(pfp).click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  const dogs = (await storedRecords(pfp))
      .find((record) => record.title === 'Dogs');
  assert.equal(dogs.memo, 'good dogs');
});

test('text that is not JSON gives an error and no Apply', async () => {
  const pfp = await openImport();
  await paste(pfp, 'this is not json', failed(pfp));
  assert.equal(error(pfp).textContent,
      'This is not a Favorite Pages export.');
  assert.equal(apply(pfp).disabled, true);
});

test('a wrong schema version gives the same error', async () => {
  const pfp = await openImport();
  await paste(pfp, exportText([], {schema_version: 2}), failed(pfp));
  assert.equal(error(pfp).textContent,
      'This is not a Favorite Pages export.');
  assert.equal(apply(pfp).disabled, true);
});

test('an export with nothing to change leaves Apply off', async () => {
  const pfp = await openImport();
  await paste(pfp, exportText([]), previewed(pfp));
  assert.equal(apply(pfp).disabled, true);
});

test('clearing the box after an error clears the error', async () => {
  const pfp = await openImport();
  await paste(pfp, 'nope', failed(pfp));
  await paste(pfp, '', () => error(pfp).hidden);
  assert.equal(apply(pfp).disabled, true);
});

test('a file over 20 MB is refused before it is read', async () => {
  const pfp = await openImport();
  let read = false;
  const file = makeFile(pfp, '{}', 'huge.json');
  Object.defineProperty(file, 'size', {value: 20 * 1024 * 1024 + 1});
  file.text = () => {
    read = true;
    return Promise.resolve('{}');
  };
  const input = pfp.$('input[type="file"]');
  Object.defineProperty(input, 'files', {value: [file]});
  input.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
  await waitFor(failed(pfp));
  assert.equal(error(pfp).textContent,
      'This file is too large (over 20 MB).');
  assert.equal(read, false);
  assert.equal(apply(pfp).disabled, true);
});

test('entries left out are reported with their reasons', async () => {
  const pfp = await openImport();
  const text = exportText([
    {url: '/posts?tags=dog', title: 'Dogs'},
    {url: '/posts?tags=dog', title: 'Dogs twice'},
    {url: 'https://example.com/x', title: 'Elsewhere'},
    {title: 'No URL at all'},
    {url: '/login', title: 'Login'},
  ], {user_id: 2});
  await paste(pfp, text, previewed(pfp));
  const line = counts(pfp);
  assert.match(line, /^1 to add · 0 already saved · 4 left out \(/);
  assert.match(line, /duplicates: 1/);
  assert.match(line, /other sites: 1/);
  assert.match(line, /malformed: 1/);
  assert.match(line, /login pages: 1/);
});

test('choosing a file through the file input previews it', async () => {
  const pfp = await openImport();
  const text = exportText([{url: '/posts?tags=dog', title: 'Dogs'}],
      {user_id: 2, user_name: 'noa'});
  const input = pfp.$('input[type="file"]');
  Object.defineProperty(input, 'files',
      {value: [makeFile(pfp, text, 'noa.json')]});
  input.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
  await waitFor(previewed(pfp));
  assert.equal(pfp.$('.pfp-import-file').textContent, 'noa.json');
  assert.match(counts(pfp), /1 to add/);
  apply(pfp).click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  assert.equal((await storedRecords(pfp)).length, 3);
});

test('dropping a file on the list page opens Import with it', async () => {
  const pfp = await openList();
  assert.equal(pfp.$('#pfp-dialog'), null);
  const text = exportText([{url: '/posts?tags=dog', title: 'Dogs'}],
      {user_id: 2, user_name: 'noa'});
  drop(pfp, [makeFile(pfp, text, 'dropped.json')]);
  await waitFor(previewed(pfp));
  assert.match(pfp.$('.pfp-dialog-heading').textContent, /Import/);
  assert.equal(pfp.$('.pfp-import-file').textContent, 'dropped.json');
  assert.match(counts(pfp), /1 to add/);
});

test('a drop without files does nothing', async () => {
  const pfp = await openList();
  const event = new pfp.window.Event('drop', {cancelable: true});
  Object.defineProperty(event, 'dataTransfer',
      {value: {types: ['text/plain'], files: []}});
  pfp.window.dispatchEvent(event);
  assert.equal(pfp.$('#pfp-dialog'), null);
  assert.equal(event.defaultPrevented, false);
});

test('a file dropped while Import is open replaces what it shows',
    async () => {
      const pfp = await openImport();
      const text = exportText([{url: '/posts?tags=dog', title: 'Dogs'}],
          {user_id: 2});
      drop(pfp, [makeFile(pfp, text, 'second.json')]);
      await waitFor(previewed(pfp));
      assert.equal(pfp.$$('.pfp-dialog').length, 1);
      assert.equal(pfp.$('.pfp-import-file').textContent, 'second.json');
      assert.match(counts(pfp), /1 to add/);
    });

test('a file dropped over another window asks to try again', async () => {
  const pfp = await openList();
  pfp.$$('.pfp-subnav-action')
      .find((each) => each.textContent === 'Export').click();
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
  drop(pfp, [makeFile(pfp, exportText([]))]);
  assert.match(pfp.$('#pfp-toast').textContent, /Close the open window/);
  assert.match(pfp.$('.pfp-dialog-heading').textContent, /Export/);
});

test('the hotkey i opens Import', async () => {
  const pfp = await openList();
  press(pfp, 'KeyI', {target: pfp.document.body});
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
  assert.match(pfp.$('.pfp-dialog-heading').textContent, /Import/);
});

test('a file with more than 10,000 saved pages is refused', async () => {
  const pfp = await openImport();
  const pages = Array.from({length: 10001}, (_, i) =>
    ({url: `/posts?tags=tag_${i}`, title: `Tag ${i}`}));
  await paste(pfp, exportText(pages, {user_id: 2}), failed(pfp));
  assert.equal(error(pfp).textContent,
      'This has more than 10,000 pages, the most Favorite Pages keeps.');
  assert.equal(apply(pfp).disabled, true);
  assert.equal((await storedRecords(pfp)).length, 2);
});

test('an add that would pass the 10,000 limit cannot be applied',
    async () => {
      const full = Array.from({length: 10000}, (_, i) =>
        ({url: `/posts?tags=full_${i}`, title: `Full ${i}`,
          updatedAt: BASE_TIME}));
      const pfp = await openImport(full);
      const text = exportText([{url: '/posts?tags=dog', title: 'Dogs'}],
          {user_id: 2});
      await paste(pfp, text, previewed(pfp));
      const warning = pfp.$('.pfp-import-warning');
      assert.equal(warning.hidden, false);
      assert.match(warning.textContent, /Only 0 more pages fit/);
      assert.equal(apply(pfp).disabled, true);
      assert.equal((await storedRecords(pfp)).length, 10000);
    });

test('HTML-looking text in a title stays text', async () => {
  const pfp = await openImport();
  const title = '<img src=x onerror="window.pwned = 1"><b>bold</b>';
  const text = exportText([
    {url: '/posts?tags=dog', title, memo: '<script>1</script>'},
  ], {user_id: 2, user_name: '<i>noa</i>'});
  await paste(pfp, text, previewed(pfp));
  assert.equal(pfp.$('.pfp-import-preview img'), null);
  assert.equal(pfp.$('.pfp-import-preview b'), null);
  assert.equal(pfp.$('.pfp-dialog i'), null);
  assert.ok(preview(pfp).includes(title));
  assert.ok(preview(pfp).includes('@<i>noa</i>'));
  assert.equal(pfp.window.pwned, undefined);
  apply(pfp).click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  const stored = plain(await storedRecords(pfp))
      .find((record) => record.title === title);
  assert.ok(stored);
});
