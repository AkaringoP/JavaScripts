import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  loadScript, danbooruBody, NOT_FOUND, LIST_URL, seededDatabase, pageReady,
  waitFor, press, blobText, jsonResponse,
} from './harness.mjs';

const PAGES = [
  {url: '/posts?tags=cat', title: 'Cats', memo: 'fluffy', pinned: true},
  {url: '/wiki_pages/help:home', title: 'Help home', memo: 'start here'},
  {url: '/forum_topics/1', title: 'Old topic', memo: 'gone',
    deletedAt: Date.now() - 60000},
];

/**
 * Loads the list page with the pages seeded.
 * @param {!Object=} options Extra loadScript options.
 * @param {!Array<!Object>=} fields Records to seed.
 * @return {!Promise<!Object>} The loaded page, list drawn.
 */
async function openList(options = {}, fields = PAGES) {
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    indexedDB: await seededDatabase(fields),
    fetch: async () => jsonResponse([]),
    ...options,
  });
  await pageReady(pfp);
  await waitFor(() => pfp.$('.pfp-list') !== null);
  return pfp;
}

/**
 * Opens the Export dialog from the subnav button.
 * @param {!Object=} options Extra loadScript options.
 * @param {!Array<!Object>=} fields Records to seed.
 * @return {!Promise<!Object>} The loaded page.
 */
async function openExport(options = {}, fields = PAGES) {
  const pfp = await openList(options, fields);
  pfp.$$('.pfp-subnav-action')
      .find((each) => each.textContent === 'Export').click();
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
  return pfp;
}

const button = (pfp, text) => pfp.$$('#pfp-dialog button')
    .find((each) => each.textContent === text);
const summary = (pfp) => pfp.$('.pfp-export-summary').textContent;
const choose = (pfp, kind) => {
  pfp.$(`input[name="kind"][value="${kind}"]`).click();
};

/**
 * Records the file names the page gives to downloads.
 * @param {!Object} pfp
 * @return {!Array<string>} Filled as links are clicked.
 */
function watchDownloads(pfp) {
  const names = [];
  pfp.document.addEventListener('click', (event) => {
    if (event.target.download) names.push(event.target.download);
  });
  return names;
}

test('Backup is the default and the summary counts pages', async () => {
  const pfp = await openExport();
  assert.equal(pfp.$('input[value="sync"]').checked, true);
  assert.equal(pfp.$('input[value="sync"]').closest('label')
      .querySelector('strong').textContent, 'Backup');
  assert.equal(pfp.$('input[name="memos"]').closest('label').hidden, true);
  assert.equal(summary(pfp), '2 saved pages and 1 removal.');
  assert.equal(button(pfp, 'Download').disabled, false);
});

test('the hotkey e opens the same dialog', async () => {
  const pfp = await openList();
  press(pfp, 'KeyE', {target: pfp.document.body});
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
  assert.match(pfp.$('.pfp-dialog-heading').textContent, /Export/);
});

test('Share shows the memo box and a summary that follows it', async () => {
  const pfp = await openExport();
  choose(pfp, 'share');
  const box = pfp.$('input[name="memos"]');
  assert.equal(box.closest('label').hidden, false);
  assert.equal(summary(pfp), '2 saved pages, without memos.');
  box.click();
  assert.equal(summary(pfp), '2 saved pages, with memos.');
});

test('with nothing saved the buttons are disabled', async () => {
  const pfp = await openExport({}, []);
  assert.equal(summary(pfp), '0 saved pages.');
  assert.equal(button(pfp, 'Download').disabled, true);
  assert.equal(button(pfp, 'Copy').disabled, true);
});

test('only removals saved: Sync can be taken, Share cannot', async () => {
  const pfp = await openExport({}, [PAGES[2]]);
  assert.equal(button(pfp, 'Download').disabled, false);
  choose(pfp, 'share');
  assert.equal(button(pfp, 'Download').disabled, true);
  assert.equal(button(pfp, 'Copy').disabled, true);
});

test('Download gives the Sync file, closes the dialog and toasts',
    async () => {
      const pfp = await openExport();
      const names = watchDownloads(pfp);
      button(pfp, 'Download').click();
      assert.equal(pfp.blobs.length, 1);
      const data = JSON.parse(await blobText(pfp, pfp.blobs[0]));
      assert.equal(data.kind, 'sync');
      assert.equal(data.user_id, 1);
      assert.equal(data.user_name, 'tester');
      assert.deepEqual(data.pages.map((page) => page.title),
          ['Cats', 'Help home', 'Old topic']);
      assert.deepEqual(data.pages.map((page) => page.memo),
          ['fluffy', 'start here', 'gone']);
      assert.equal(data.pages[0].pinned, true);
      assert.notEqual(data.pages[2].deletedAt, null);
      assert.deepEqual(names,
          [pfp.probe('exportFileName')({name: 'tester'}, 'sync')]);
      assert.equal(pfp.$('#pfp-dialog'), null);
      assert.equal(pfp.$('#pfp-toast').textContent, 'Downloaded.');
    });

test('Download of a Share export leaves out removals and memos', async () => {
  const pfp = await openExport();
  const names = watchDownloads(pfp);
  choose(pfp, 'share');
  button(pfp, 'Download').click();
  const data = JSON.parse(await blobText(pfp, pfp.blobs[0]));
  assert.equal(data.kind, 'share');
  assert.deepEqual(data.pages.map((page) => page.title),
      ['Cats', 'Help home']);
  // An address and a title each, nothing more (final review R12).
  assert.deepEqual(data.pages.map((page) => Object.keys(page)),
      [['url', 'title'], ['url', 'title']]);
  assert.equal('user_id' in data, false);
  assert.deepEqual(names,
      [pfp.probe('exportFileName')({name: 'tester'}, 'share')]);
});

test('Share with the memo box ticked keeps the memos', async () => {
  const pfp = await openExport();
  choose(pfp, 'share');
  pfp.$('input[name="memos"]').click();
  button(pfp, 'Download').click();
  const data = JSON.parse(await blobText(pfp, pfp.blobs[0]));
  assert.deepEqual(data.pages.map((page) => page.memo),
      ['fluffy', 'start here']);
});

test('Copy puts the same JSON on the clipboard and closes', async () => {
  const pfp = await openExport();
  button(pfp, 'Copy').click();
  await waitFor(() => pfp.clipboard.text !== '');
  const data = JSON.parse(pfp.clipboard.text);
  assert.equal(data.kind, 'sync');
  assert.equal(data.pages.length, 3);
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  assert.match(pfp.$('#pfp-toast').textContent, /^Copied\./);
});

test('a failing clipboard shows an error and keeps the dialog', async () => {
  const pfp = await openExport({clipboardFails: true});
  button(pfp, 'Copy').click();
  await waitFor(() => pfp.$('#pfp-toast') !== null);
  assert.match(pfp.$('#pfp-toast').textContent, /^Could not copy: /);
  assert.equal(pfp.$('#pfp-toast').classList.contains('pfp-toast-error'),
      true);
  assert.notEqual(pfp.$('#pfp-dialog'), null);
});

test('without navigator.storage the protection line stays hidden',
    async () => {
      const pfp = await openExport();
      assert.equal(pfp.$('.pfp-storage-line').hidden, true);
    });

test('storage already persisted reads "protected" with no button',
    async () => {
      const pfp = await openExport({storage: {persisted: true}});
      await waitFor(() => !pfp.$('.pfp-storage-line').hidden);
      assert.match(pfp.$('.pfp-storage-line').textContent,
          /Browser storage: protected\./);
      assert.equal(button(pfp, 'Protect').hidden, true);
    });

test('Protect granted turns "not protected" into "protected"', async () => {
  const pfp = await openExport({storage: {persisted: false, grant: true}});
  await waitFor(() => !pfp.$('.pfp-storage-line').hidden);
  assert.match(pfp.$('.pfp-storage-line').textContent, /not protected/);
  button(pfp, 'Protect').click();
  await waitFor(() => /: protected\./.test(
      pfp.$('.pfp-storage-line').textContent));
  assert.equal(button(pfp, 'Protect').hidden, true);
});

test('Protect refused says so and keeps the button', async () => {
  const pfp = await openExport({storage: {persisted: false, grant: false}});
  await waitFor(() => !pfp.$('.pfp-storage-line').hidden);
  button(pfp, 'Protect').click();
  await waitFor(() => /said no/.test(
      pfp.$('.pfp-storage-line').textContent));
  assert.equal(button(pfp, 'Protect').hidden, false);
});

test('Protect throwing is handled like a refusal', async () => {
  const pfp = await openExport({storage: {persisted: false, grant: 'throw'}});
  await waitFor(() => !pfp.$('.pfp-storage-line').hidden);
  button(pfp, 'Protect').click();
  await waitFor(() => /said no/.test(
      pfp.$('.pfp-storage-line').textContent));
  assert.equal(button(pfp, 'Protect').hidden, false);
  assert.equal(button(pfp, 'Protect').disabled, false);
});
