import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  loadScript, danbooruBody, NOT_FOUND, LIST_URL, SITE, seededDatabase,
  seed, storedRecords, plain, waitFor, settle, pageReady, press, jsonResponse,
  pointer,
} from './harness.mjs';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Loads the list page over the 404 with `fields` already stored, and waits
 * until the list (or its message) is drawn.
 * @param {!Array<!Object>} fields
 * @param {!Object=} options Extra loadScript options.
 * @return {!Promise<!Object>}
 */
async function openList(fields, options = {}) {
  const indexedDB = options.indexedDB || await seededDatabase(fields);
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    fetch: async () => jsonResponse([]),
    ...options,
    indexedDB,
  });
  pfp.indexedDB = indexedDB;
  await pageReady(pfp);
  await waitFor(() => pfp.$('.pfp-list > *'));
  return pfp;
}

/** @return {!Array<!Object>} `n` records with distinct URLs and titles. */
function many(n, extra = () => ({})) {
  return Array.from({length: n}, (unused, i) => ({
    url: `/posts?tags=tag${i}`,
    title: `Page ${String(i).padStart(2, '0')}`,
    ...extra(i),
  }));
}

const rowsOf = (pfp) => pfp.$$('.pfp-row');
const titlesOf = (pfp) => rowsOf(pfp).map(
    (row) => row.querySelector('.pfp-col-title a').textContent);
const rowFor = (pfp, title) => rowsOf(pfp).find(
    (row) => row.querySelector('.pfp-col-title a').textContent === title);
const countLine = (pfp) => pfp.$('.pfp-count-wide').textContent;
const titleOrder = (records) => records.map((record) => record.title);

/** Sets a field's value the way typing does. */
function type(pfp, field, value) {
  field.value = value;
  field.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
}

function choose(pfp, select, value) {
  select.value = value;
  select.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
}

/** Opens a row's ⋯ menu and returns the menu's item buttons. */
function openMenu(pfp, title) {
  rowFor(pfp, title).querySelector('.pfp-row-menu-button').click();
  return pfp.$$('.pfp-menu .pfp-menu-item');
}

const menuItem = (pfp, label) => pfp.$$('.pfp-menu .pfp-menu-item')
    .find((item) => item.textContent === label);

async function storedSettings(pfp) {
  const requestToPromise = pfp.probe('requestToPromise');
  return plain(await pfp.probe('withStore')('settings', 'readonly',
      (store) => requestToPromise(store.get('global'))));
}

test('the list is drawn over the 404 and the 404 content is gone', async () => {
  const pfp = await openList(many(2));
  const root = pfp.$('#a-not-found');
  assert.ok(root.classList.contains('pfp-ready'));
  assert.equal(pfp.$('#a-not-found h1').textContent, 'Favorite Pages');
  assert.equal(pfp.$('#a-not-found .pfp-page-owner').textContent,
      'Saved by tester');
  assert.ok(!root.textContent.includes('Nobody here but us chickens'));
  assert.equal(pfp.document.title, 'Favorite Pages | Danbooru');
});

test('a logged-out visitor gets a message instead of the list', async () => {
  const pfp = loadScript({
    url: LIST_URL,
    userId: null,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND, {loggedIn: false}),
  });
  await pageReady(pfp);
  await waitFor(() => pfp.$('#a-not-found.pfp-ready'));
  const message = pfp.$('#a-not-found .pfp-page-message');
  assert.equal(message.textContent, 'Log in to use Favorite Pages.');
  // Danbooru's Login, back here after (R51).
  assert.equal(message.querySelector('a').getAttribute('href'),
      '/login?url=%2Ffavorite_pages');
  assert.equal(pfp.$('.pfp-list'), null);
  assert.equal(pfp.$('#subnav-new'), null);
});

test('an empty list shows its message', async () => {
  const pfp = await openList([]);
  const message = pfp.$('.pfp-list .pfp-page-message').textContent;
  assert.match(message, /^No favorite pages yet\. Press .+ on any page/);
  assert.equal(rowsOf(pfp).length, 0);
  assert.equal(countLine(pfp), '0 saved pages');
});

test('the subnav gets the list actions and Help & Settings opens',
    async () => {
  const pfp = await openList(many(1));
  const labels = pfp.$$('#subnav-menu .pfp-subnav-action')
      .map((button) => button.textContent);
  assert.deepEqual(labels,
      ['New', 'Export', 'Import', 'Help & Settings']);
  assert.equal(pfp.$('#pfp-dialog'), null);
  pfp.$$('#subnav-menu .pfp-subnav-action')[3].click();
  await waitFor(() => pfp.$('#pfp-dialog'));
});

test('a list with pages leaves every action to the subnav', async () => {
  // User requests, 2026-12-04: Export, Import and Help & Settings are
  // in Danbooru's menu on a phone anyway, and so is New, which no longer
  // sits beside the filter there.
  const pfp = await openList(many(1));
  const actions = ['New', 'Export', 'Import', 'Help & Settings'];
  assert.deepEqual(pfp.$$('.pfp-page button')
      .filter((button) => actions.includes(button.textContent)), []);
  assert.deepEqual(
      pfp.$$('#subnav-menu .pfp-subnav-action').map((a) => a.textContent),
      actions);
});

test('the view settings name their controls and show the order as a chip',
    async () => {
      const pfp = await openList(many(2));
      assert.equal(pfp.$('#pfp-filter').getAttribute('aria-label'), 'Filter');
      assert.equal(pfp.$('#pfp-sort').getAttribute('aria-label'), 'Order');
      assert.deepEqual(
          pfp.$$('.pfp-status-filters .pfp-chip-toggle').map((chip) =>
            [chip.querySelector('input').id, chip.textContent]),
          [['pfp-new-only', 'New items0'], ['pfp-stale-only', 'Stale0']]);
      const label = () => pfp.$('.pfp-sort-label').textContent;
      const dir = pfp.$('.pfp-sort-dir');
      assert.equal(label(), 'Custom order');
      assert.ok(dir.disabled, 'Custom order has no direction');
      choose(pfp, pfp.$('#pfp-sort'), 'created');
      assert.equal(label(), 'Date added');
      assert.ok(!dir.disabled);
      assert.ok(dir.classList.contains('pfp-sort-desc'));
      dir.click();
      assert.ok(!dir.classList.contains('pfp-sort-desc'));
      assert.ok(dir.getAttribute('aria-label').startsWith('Ascending'));
    });

test('e opens Export and q focuses the filter', async () => {
  const pfp = await openList(many(1));
  press(pfp, 'KeyQ');
  assert.equal(pfp.document.activeElement, pfp.$('#pfp-filter'));
  pfp.document.activeElement.blur();
  const event = press(pfp, 'KeyE', {target: pfp.document.body});
  assert.ok(event.defaultPrevented);
  await waitFor(() => pfp.$('#pfp-dialog'));
});

test('a row shows title, link, memo and type', async () => {
  const pfp = await openList([
    {url: '/posts?tags=touhou', title: 'Touhou search', memo: 'to read'},
  ]);
  const row = rowsOf(pfp)[0];
  const link = row.querySelector('.pfp-col-title a');
  assert.equal(link.textContent, 'Touhou search');
  const href = new URL(link.href);
  assert.equal(href.origin + href.pathname + href.search,
      `${SITE}/posts?tags=touhou`);
  assert.equal(row.querySelector('.pfp-row-url').textContent,
      '/posts?tags=touhou');
  assert.equal(row.querySelector('.pfp-memo-text').textContent, 'to read');
  assert.equal(row.querySelector('.pfp-chip').textContent,
      pfp.probe('classify')(`${SITE}/posts?tags=touhou`));
  assert.equal(countLine(pfp), '1 saved page');
});

test('pinned pages come first', async () => {
  const pfp = await openList(many(4, (i) => ({pinned: i === 2})));
  assert.deepEqual(titlesOf(pfp),
      ['Page 02', 'Page 00', 'Page 01', 'Page 03']);
  assert.ok(rowsOf(pfp)[0].classList.contains('pfp-row-pinned'));
  assert.ok(!rowsOf(pfp)[1].classList.contains('pfp-row-pinned'));
});

test('the filter matches title, memo and URL, and says when none do',
    async () => {
      const pfp = await openList([
        {url: '/wiki_pages/alpha', title: 'First', memo: 'zebra notes'},
        {url: '/pools/5', title: 'Mango pool'},
        {url: '/posts?tags=beta_tag', title: 'Third'},
        {url: '/forum_topics/9', title: 'Fourth'},
      ]);
      const filter = pfp.$('#pfp-filter');
      type(pfp, filter, 'MANGO');
      assert.deepEqual(titlesOf(pfp), ['Mango pool']);
      assert.equal(countLine(pfp), '1 of 4 saved pages');
      type(pfp, filter, 'zebra');
      assert.deepEqual(titlesOf(pfp), ['First']);
      type(pfp, filter, 'beta_tag');
      assert.deepEqual(titlesOf(pfp), ['Third']);
      type(pfp, filter, 'nothing like this');
      assert.equal(rowsOf(pfp).length, 0);
      assert.equal(pfp.$('.pfp-list .pfp-page-message').textContent,
          'No pages match the filter.');
      type(pfp, filter, '');
      assert.equal(rowsOf(pfp).length, 4);
    });

test('the order is remembered and a reload uses it', async () => {
  const pfp = await openList([
    {url: '/posts?tags=c', title: 'Charlie'},
    {url: '/posts?tags=a', title: 'Alpha'},
    {url: '/posts?tags=b', title: 'Bravo'},
  ]);
  assert.deepEqual(titlesOf(pfp), ['Charlie', 'Alpha', 'Bravo']);
  choose(pfp, pfp.$('#pfp-sort'), 'title');
  assert.deepEqual(titlesOf(pfp), ['Alpha', 'Bravo', 'Charlie']);
  pfp.$('.pfp-sort-dir').click();
  assert.deepEqual(titlesOf(pfp), ['Charlie', 'Bravo', 'Alpha']);
  await waitFor(async () => {
    const stored = await storedSettings(pfp);
    return stored.value.defaultSort === 'title' &&
        stored.value.defaultSortDir === 'desc';
  });
  const again = await openList([], {indexedDB: pfp.indexedDB});
  assert.equal(again.$('#pfp-sort').value, 'title');
  assert.deepEqual(titlesOf(again), ['Charlie', 'Bravo', 'Alpha']);
});

test('the date order lists the newest first', async () => {
  const pfp = await openList(many(3));
  choose(pfp, pfp.$('#pfp-sort'), 'created');
  assert.deepEqual(titlesOf(pfp), ['Page 02', 'Page 01', 'Page 00']);
  assert.ok(pfp.$('.pfp-sort-dir').getAttribute('aria-label')
      .startsWith('Descending'));
});

test('more rows than a page holds get a paginator that updates the URL',
    async () => {
      const pfp = await openList(many(25));
      assert.equal(rowsOf(pfp).length, 20);
      assert.equal(countLine(pfp), '25 saved pages');
      assert.ok(pfp.$('.pfp-paginator'));
      const next = pfp.$$('.pfp-paginator a.paginator-page')
          .find((link) => link.textContent === '2');
      next.click();
      assert.equal(pfp.window.location.search, '?page=2');
      assert.deepEqual(titlesOf(pfp),
          ['Page 20', 'Page 21', 'Page 22', 'Page 23', 'Page 24']);
      assert.equal(pfp.$('.paginator-current').textContent, '2');
      pfp.$$('.pfp-paginator a.paginator-page')
          .find((link) => link.textContent === '1').click();
      assert.equal(pfp.window.location.search, '');
      assert.equal(rowsOf(pfp).length, 20);
    });

test('the address ?page= opens that list page', async () => {
  const pfp = await openList(many(25), {url: `${LIST_URL}?page=2`});
  assert.equal(rowsOf(pfp).length, 5);
  assert.equal(titlesOf(pfp)[0], 'Page 20');
});

test('a page number past the end shows the last page', async () => {
  const pfp = await openList(many(25), {url: `${LIST_URL}?page=9`});
  assert.equal(rowsOf(pfp).length, 5);
  assert.equal(pfp.window.location.search, '?page=2');
});

test('the ellipsis asks which page to jump to', async () => {
  const pfp = await openList(many(150), {prompt: ' 5 '});
  pfp.$('.paginator-ellipsis').click();
  assert.deepEqual(pfp.dialogs, [{type: 'prompt',
    message: 'Jump to page (1–8):'}]);
  assert.equal(pfp.window.location.search, '?page=5');
  assert.equal(titlesOf(pfp)[0], 'Page 80');
});

test('a jump answer that is not a number does nothing', async () => {
  const pfp = await openList(many(150), {prompt: 'abc'});
  pfp.$('.paginator-ellipsis').click();
  assert.equal(pfp.window.location.search, '');
  const pfp2 = await openList(many(150), {prompt: '99'});
  pfp2.$('.paginator-ellipsis').click();
  assert.equal(pfp2.window.location.search, '?page=8');
});

test('pinning moves a row to the top and is stored; unpinning undoes it',
    async () => {
      const pfp = await openList(many(3));
      rowFor(pfp, 'Page 02').querySelector('.pfp-pin').click();
      await waitFor(() => titlesOf(pfp)[0] === 'Page 02');
      assert.deepEqual(titlesOf(pfp), ['Page 02', 'Page 00', 'Page 01']);
      let stored = await storedRecords(pfp);
      assert.deepEqual(stored.filter((r) => r.pinned).map((r) => r.title),
          ['Page 02']);
      rowFor(pfp, 'Page 02').querySelector('.pfp-pin').click();
      await waitFor(() => !rowFor(pfp, 'Page 02')
          .classList.contains('pfp-row-pinned'));
      // An unpinned page goes to the start of the unpinned part.
      assert.deepEqual(titlesOf(pfp), ['Page 02', 'Page 00', 'Page 01']);
      stored = await storedRecords(pfp);
      assert.ok(stored.every((r) => !r.pinned));
    });

test('ticking rows counts them; Clear unticks', async () => {
  const pfp = await openList(many(4));
  rowFor(pfp, 'Page 00').querySelector('.pfp-select').click();
  rowFor(pfp, 'Page 01').querySelector('.pfp-select').click();
  assert.equal(countLine(pfp), '2 saved pages selected');
  assert.ok(rowFor(pfp, 'Page 00').classList.contains('pfp-row-selected'));
  assert.ok(pfp.$('.pfp-select-all').indeterminate);
  assert.equal(pfp.$('.pfp-bulk-actions').hidden, false);
  pfp.$('.pfp-clear-selection').click();
  assert.equal(countLine(pfp), '4 saved pages');
  assert.equal(pfp.$$('.pfp-select:checked').length, 0);
  assert.equal(pfp.$('.pfp-bulk-actions').hidden, true);
});

test('select all on a short list selects every row, no offer', async () => {
  const pfp = await openList(many(4));
  pfp.$('.pfp-select-all').click();
  assert.equal(countLine(pfp), '4 saved pages selected');
  assert.equal(pfp.$$('.pfp-select:checked').length, 4);
  assert.equal(pfp.$('.pfp-select-banner').hidden, true);
});

test('Select all N offers every row across pages, and says so on removal',
    async () => {
      const pfp = await openList(many(25), {confirm: 'manual'});
      pfp.$('.pfp-select-all').click();
      assert.equal(countLine(pfp), '20 saved pages selected');
      const banner = pfp.$('.pfp-select-banner');
      assert.equal(banner.hidden, false);
      assert.match(banner.textContent, /All 20 on this list page are selected/);
      pfp.$('.pfp-select-banner .pfp-link-button').click();
      assert.equal(countLine(pfp), 'All 25 saved pages selected');
      assert.match(pfp.$('.pfp-select-banner').textContent,
          /All 25 saved pages are selected, on every list page\./);
      pfp.$('.pfp-remove-selected').click();
      await waitFor(() => pfp.$('.pfp-confirm'));
      const form = pfp.$('.pfp-confirm');
      assert.equal(form.querySelector('.pfp-confirm-text').textContent,
          'Remove 25 saved pages from Favorite Pages?');
      assert.equal(form.querySelector('.pfp-confirm-detail').textContent,
          '5 of them are on other list pages.');
      // Several at once: no "Don't ask again" (final review R41).
      assert.equal(form.querySelector('input[name=dontAsk]'), null);
      form.querySelector('.pfp-dialog-buttons button:last-child').click();
      await settle();
      assert.equal(pfp.$('.pfp-confirm'), null);
      assert.equal(rowsOf(pfp).length, 20);
      const stored = await storedRecords(pfp);
      assert.ok(stored.every((r) => r.deletedAt === null));
    });

test('Select all N removes the pages out of sight too', async () => {
  const pfp = await openList(many(25), {confirm: true});
  pfp.$('.pfp-select-all').click();
  pfp.$('.pfp-select-banner .pfp-link-button').click();
  pfp.$('.pfp-remove-selected').click();
  await waitFor(() => rowsOf(pfp).length === 0);
  const stored = await storedRecords(pfp);
  assert.equal(stored.filter((r) => r.deletedAt !== null).length, 25);
});

test('unticking a row drops the selection back to this page', async () => {
  const pfp = await openList(many(25));
  pfp.$('.pfp-select-all').click();
  pfp.$('.pfp-select-banner .pfp-link-button').click();
  rowsOf(pfp)[0].querySelector('.pfp-select').click();
  assert.equal(countLine(pfp), '19 saved pages selected');
  assert.equal(pfp.$('.pfp-select-banner').hidden, true);
});

test('removing the selection asks first, then makes tombstones', async () => {
  const pfp = await openList(many(4), {confirm: true});
  rowFor(pfp, 'Page 01').querySelector('.pfp-select').click();
  rowFor(pfp, 'Page 03').querySelector('.pfp-select').click();
  pfp.$('.pfp-remove-selected').click();
  await waitFor(() => rowsOf(pfp).length === 2);
  assert.deepEqual(pfp.dialogs, [{type: 'confirm',
    message: 'Remove 2 saved pages from Favorite Pages?'}]);
  assert.deepEqual(titlesOf(pfp), ['Page 00', 'Page 02']);
  const stored = await storedRecords(pfp);
  const removed = stored.filter((r) => r.deletedAt !== null);
  // A removal keeps neither title nor memo: its address stands for it.
  assert.deepEqual(titleOrder(removed),
      ['/posts?tags=tag1', '/posts?tags=tag3']);
  assert.ok(removed.every((r) => r.memo === ''));
  assert.equal(stored.length, 4);
  assert.equal(countLine(pfp), '2 saved pages');
});

test('refusing the removal confirm changes nothing', async () => {
  const pfp = await openList(many(3), {confirm: false});
  rowFor(pfp, 'Page 00').querySelector('.pfp-select').click();
  pfp.$('.pfp-remove-selected').click();
  await settle();
  assert.equal(rowsOf(pfp).length, 3);
  assert.equal(countLine(pfp), '1 saved page selected');
  assert.ok((await storedRecords(pfp)).every((r) => r.deletedAt === null));
});

test('a row remove button confirms by title and removes the page',
    async () => {
      const pfp = await openList(many(3), {confirm: false});
      rowFor(pfp, 'Page 01').querySelector('.pfp-remove').click();
      await waitFor(() => pfp.dialogs.length === 1);
      assert.deepEqual(pfp.dialogs, [{type: 'confirm',
        message: 'Remove "Page 01" from Favorite Pages?'}]);
      await settle();
      assert.equal(rowsOf(pfp).length, 3);

      const yes = await openList(many(3), {confirm: true});
      rowFor(yes, 'Page 01').querySelector('.pfp-remove').click();
      await waitFor(() => rowsOf(yes).length === 2);
      assert.deepEqual(titlesOf(yes), ['Page 00', 'Page 02']);
      const gone = (await storedRecords(yes))
          .find((r) => r.url.endsWith('/posts?tags=tag1'));
      assert.ok(gone.deletedAt > 0);
    });

test('the row menu moves a page to the top and the bottom', async () => {
  const pfp = await openList(many(4));
  const labels = openMenu(pfp, 'Page 02').map((item) => item.textContent);
  assert.deepEqual(labels, ['Move up', 'Move down',
    'Move to previous list page', 'Move to next list page',
    'Move to top of list', 'Move to bottom of list']);
  assert.ok(menuItem(pfp, 'Move to previous list page').disabled);
  menuItem(pfp, 'Move to top of list').click();
  await waitFor(() => titlesOf(pfp)[0] === 'Page 02');
  assert.deepEqual(titleOrder(await storedRecords(pfp)),
      ['Page 02', 'Page 00', 'Page 01', 'Page 03']);
  assert.equal(pfp.$('.pfp-menu'), null);

  openMenu(pfp, 'Page 00');
  menuItem(pfp, 'Move to bottom of list').click();
  await waitFor(() => titlesOf(pfp).at(-1) === 'Page 00');
  assert.deepEqual(titleOrder(await storedRecords(pfp)),
      ['Page 02', 'Page 01', 'Page 03', 'Page 00']);
});

test('the row menu moves a page one place up or down (R47)', async () => {
  const pfp = await openList(many(4, (i) => ({pinned: i === 0})));
  openMenu(pfp, 'Page 01');
  assert.ok(menuItem(pfp, 'Move up').disabled, 'not above the pinned');
  menuItem(pfp, 'Move down').click();
  await waitFor(() => titlesOf(pfp)[2] === 'Page 01');
  assert.deepEqual(titleOrder(await storedRecords(pfp)),
      ['Page 00', 'Page 02', 'Page 01', 'Page 03']);
  assert.equal(pfp.$('#pfp-toast').textContent, 'Moved down.');
  // The keyboard stays on the moved row: a second press goes on (P13).
  assert.equal(pfp.document.activeElement,
      rowFor(pfp, 'Page 01').querySelector('.pfp-row-menu-button'));
  openMenu(pfp, 'Page 03');
  assert.ok(menuItem(pfp, 'Move down').disabled, 'the last');
  menuItem(pfp, 'Move up').click();
  await waitFor(() => titlesOf(pfp)[2] === 'Page 03');
  assert.deepEqual(titlesOf(pfp),
      ['Page 00', 'Page 02', 'Page 03', 'Page 01']);
  openMenu(pfp, 'Page 00');
  assert.ok(menuItem(pfp, 'Move up').disabled);
  assert.ok(menuItem(pfp, 'Move down').disabled, 'the only pinned page');
});

test('the row menu moves a page to the next list page', async () => {
  const pfp = await openList(many(25));
  openMenu(pfp, 'Page 03');
  assert.ok(!menuItem(pfp, 'Move to next list page').disabled);
  menuItem(pfp, 'Move to next list page').click();
  await waitFor(() => !titlesOf(pfp).includes('Page 03'));
  assert.equal(rowsOf(pfp).length, 20);
  // Gone from this page: the row in its place.
  assert.equal(pfp.document.activeElement,
      rowFor(pfp, 'Page 04').querySelector('.pfp-row-menu-button'));
  const stored = titleOrder(await storedRecords(pfp));
  assert.equal(stored.indexOf('Page 03'), 20);
  assert.equal(pfp.window.location.search, '');
});

test('the row menu moves a pinned page only within the pinned pages',
    async () => {
      const pfp = await openList(many(4, (i) => ({pinned: i < 2})));
      openMenu(pfp, 'Page 00');
      assert.ok(menuItem(pfp, 'Move to top of pinned pages').disabled);
      menuItem(pfp, 'Move to bottom of pinned pages').click();
      await waitFor(() => titlesOf(pfp)[0] === 'Page 01');
      assert.deepEqual(titlesOf(pfp),
          ['Page 01', 'Page 00', 'Page 02', 'Page 03']);
    });

test('Escape closes the row menu; other orders have no moves', async () => {
  const pfp = await openList(many(3));
  openMenu(pfp, 'Page 01');
  assert.ok(pfp.$('.pfp-menu'));
  press(pfp, 'Escape', {target: pfp.$('.pfp-menu')});
  assert.equal(pfp.$('.pfp-menu'), null);
  choose(pfp, pfp.$('#pfp-sort'), 'title');
  rowFor(pfp, 'Page 01').querySelector('.pfp-row-menu-button').click();
  assert.equal(pfp.$('.pfp-menu'), null);
});

test('the list opens the edit dialog and saves the new title and memo',
    async () => {
      const pfp = await openList(many(3));
      rowFor(pfp, 'Page 01').querySelector('.pfp-edit').click();
      await waitFor(() => pfp.$('#pfp-dialog'));
      assert.equal(pfp.$('.pfp-dialog-heading').textContent,
          'Edit favorite page');
      const title = pfp.$('#pfp-dialog input[name=title]');
      assert.equal(title.value, 'Page 01');
      type(pfp, title, 'Renamed');
      type(pfp, pfp.$('#pfp-dialog textarea[name=memo]'), 'a new memo');
      const primary = pfp.$('#pfp-dialog button[type=submit]');
      assert.equal(primary.textContent, 'Update');
      await waitFor(() => !primary.disabled);
      primary.click();
      await waitFor(() => !pfp.$('#pfp-dialog') && rowFor(pfp, 'Renamed'));
      assert.equal(rowFor(pfp, 'Renamed').querySelector('.pfp-memo-text')
          .textContent, 'a new memo');
      const stored = (await storedRecords(pfp))
          .find((r) => r.id === 'seed-0001');
      assert.equal(stored.title, 'Renamed');
      assert.equal(stored.memo, 'a new memo');
    });

test('New adds a page by its URL', async () => {
  const pfp = await openList(many(2));
  pfp.$('#subnav-new').click();
  await waitFor(() => pfp.$('#pfp-dialog'));
  assert.equal(pfp.$('.pfp-dialog-heading').textContent,
      'Save to Favorite Pages');
  type(pfp, pfp.$('#pfp-dialog input[name=url]'), '/pools/12');
  type(pfp, pfp.$('#pfp-dialog input[name=title]'), 'By hand');
  const primary = pfp.$('#pfp-dialog button[type=submit]');
  await waitFor(() => !primary.disabled);
  primary.click();
  await waitFor(() => rowFor(pfp, 'By hand'));
  assert.equal(titlesOf(pfp)[0], 'By hand');
  const stored = await storedRecords(pfp);
  assert.equal(stored.length, 3);
  assert.equal(stored.find((r) => r.title === 'By hand').url,
      `${SITE}/pools/12`);
});

test('New says why a URL is refused and keeps Save off', async () => {
  const pfp = await openList(many(1));
  pfp.$('#subnav-new').click();
  await waitFor(() => pfp.$('#pfp-dialog'));
  const url = pfp.$('#pfp-dialog input[name=url]');
  const primary = pfp.$('#pfp-dialog button[type=submit]');
  type(pfp, url, 'https://example.com/page');
  assert.equal(pfp.$('.pfp-field-error').textContent,
      'Only danbooru.donmai.us pages can be saved.');
  assert.ok(primary.disabled);
  type(pfp, url, '/login');
  assert.equal(pfp.$('.pfp-field-error').textContent,
      'Login and logout pages are not saved.');
  assert.ok(primary.disabled);
  type(pfp, url, '/posts?tags=tag0');
  await waitFor(() => /Already saved as "Page 00"/.test(
      pfp.$('.pfp-field-error').textContent));
  assert.ok(primary.disabled);
});

test('on a phone the row menu holds Edit and Remove', async () => {
  const pfp = await openList(many(3), {phone: true, confirm: true});
  const labels = openMenu(pfp, 'Page 01').map((item) => item.textContent);
  assert.deepEqual(labels.slice(0, 2), ['Edit', 'Remove']);
  assert.ok(labels.includes('Move to top of list'));
  menuItem(pfp, 'Edit').click();
  await waitFor(() => pfp.$('#pfp-dialog'));
  assert.equal(pfp.$('#pfp-dialog input[name=title]').value, 'Page 01');
  press(pfp, 'Escape', {target: pfp.$('#pfp-dialog form') ||
      pfp.$('#pfp-dialog')});
  assert.equal(pfp.$('#pfp-dialog'), null);

  openMenu(pfp, 'Page 02');
  menuItem(pfp, 'Remove').click();
  await waitFor(() => pfp.dialogs.length > 0);
  assert.deepEqual(pfp.dialogs.at(-1), {type: 'confirm',
    message: 'Remove "Page 02" from Favorite Pages?'});
  await waitFor(() => rowsOf(pfp).length === 2);
  assert.deepEqual(titlesOf(pfp), ['Page 00', 'Page 01']);
});

test('on a desktop the row menu has no Edit or Remove', async () => {
  const pfp = await openList(many(2));
  const labels = openMenu(pfp, 'Page 00').map((item) => item.textContent);
  assert.ok(!labels.includes('Edit'));
  assert.ok(!labels.includes('Remove'));
});

test('another account\'s pages never show', async () => {
  const pfp = await openList([
    {url: '/posts?tags=mine', title: 'Mine'},
    {url: '/posts?tags=theirs', title: 'Theirs', userId: 2},
    {url: '/posts?tags=also', title: 'Also theirs', userId: 2, pinned: true},
  ]);
  assert.deepEqual(titlesOf(pfp), ['Mine']);
  assert.equal(countLine(pfp), '1 saved page');
  type(pfp, pfp.$('#pfp-filter'), 'theirs');
  assert.equal(rowsOf(pfp).length, 0);
  assert.equal((await storedRecords(pfp, 2)).length, 2);
});

test('removed pages are not listed', async () => {
  const pfp = await openList(many(3, (i) => ({
    deletedAt: i === 1 ? Date.now() - DAY : null,
  })));
  assert.deepEqual(titlesOf(pfp), ['Page 00', 'Page 02']);
  assert.equal(countLine(pfp), '2 saved pages');
});

test('tombstones older than 30 days are purged when the list opens',
    async () => {
      const pfp = await openList(many(4, (i) => ({
        deletedAt: [null, Date.now() - 31 * DAY, Date.now() - 29 * DAY,
          Date.now() - DAY][i],
      })));
      await waitFor(async () =>
        (await storedRecords(pfp)).length === 3);
      const stored = await storedRecords(pfp);
      assert.deepEqual(titleOrder(stored), ['Page 00', 'Page 02', 'Page 03']);
      assert.equal(titlesOf(pfp).length, 1);
      // Once a day, after the list shows (final review R35).
      await seed(pfp, [{id: 'old-removal', url: '/pools/1',
        title: 'Old removal',
        deletedAt: Date.now() - 40 * DAY}]);
      const again = await openList([], {indexedDB: pfp.indexedDB});
      await settle(50);
      assert.equal((await storedRecords(again)).length, 4,
          'purged today already');
      again.close();
      pfp.close();
    });

test('the filter waits for typing to pause on a long list', async () => {
  // Final review R36: 10,000 pages took up to 100 ms a key.
  const pfp = await openList(many(1001));
  const filter = pfp.$('#pfp-filter');
  type(pfp, filter, 'Page 1000');
  assert.equal(countLine(pfp), '1,001 saved pages', 'not yet');
  type(pfp, filter, 'Page 999');
  await waitFor(() => countLine(pfp) === '1 of 1,001 saved pages');
  assert.deepEqual(titlesOf(pfp), ['Page 999']);
  pfp.close();
});

test('sortOrderBetween picks a midpoint or an end step; none when two ' +
    'pages share a place', () => {
  const {probe} = loadScript({url: `${SITE}/static/blank`});
  const between = probe('sortOrderBetween');
  const step = probe('SORT_STEP');
  assert.equal(between(null, null), 0);
  assert.equal(between({sortOrder: 4000}, null), 4000 + step);
  assert.equal(between(null, {sortOrder: 4000}), 4000 - step);
  assert.equal(between({sortOrder: 1000}, {sortOrder: 2000}), 1500);
  // Any number strictly between the two will do: a gap is halved until
  // the numbers themselves run out, far past any list a hand arranges.
  assert.equal(between({sortOrder: 1000}, {sortOrder: 1000.5}), 1000.25);
  assert.equal(between({sortOrder: 7}, {sortOrder: 7}), null);
  assert.equal(between({sortOrder: 1}, {sortOrder: 1 + Number.EPSILON}),
      null);
});

test('movePage puts a page where it was dropped', async () => {
  const pfp = loadScript({url: `${SITE}/static/blank`});
  await seed(pfp, many(4));
  const move = async (from, to) =>
    pfp.probe('movePage')(1, await storedRecords(pfp), from, to);
  await move(0, 2);
  assert.deepEqual(titleOrder(await storedRecords(pfp)),
      ['Page 01', 'Page 02', 'Page 00', 'Page 03']);
  await move(3, 0);
  assert.deepEqual(titleOrder(await storedRecords(pfp)),
      ['Page 03', 'Page 01', 'Page 02', 'Page 00']);
});

test('placeMove finds a move by its ids, or refuses it', () => {
  const {probe} = loadScript({url: `${SITE}/static/blank`});
  const page = (id, fields = {}) => ({id, sortOrder: 0, ...fields});
  const list = [page('p1', {pinned: true}), page('a'), page('b'), page('c')];
  const place = (request) => {
    const found = probe('placeMove')(list, request);
    return found && [found.group.map((p) => p.id), found.from, found.to];
  };
  // Down: after the target; up: before it. Positions are in the part.
  assert.deepEqual(place({id: 'a', target: 'c', side: 'after'}),
      [['a', 'b', 'c'], 0, 2]);
  assert.deepEqual(place({id: 'c', target: 'a', side: 'before'}),
      [['a', 'b', 'c'], 2, 0]);
  assert.deepEqual(place({id: 'a', target: 'b', side: 'after'}),
      [['a', 'b', 'c'], 0, 1]);
  // A page gone, or now in the other part: nothing to do.
  assert.equal(place({id: 'a', target: 'gone', side: 'after'}), null);
  assert.equal(place({id: 'gone', target: 'a', side: 'after'}), null);
  assert.equal(place({id: 'a', target: 'p1', side: 'before'}), null);
  assert.equal(place({id: 'a', target: 'a', side: 'after'}), null);
  assert.deepEqual(plain(probe('moveRequest')(['x', 'y', 'z'], 2, 0)),
      {id: 'z', target: 'x', side: 'before'});
});

test('planMove gives the moved page the middle of its gap', () => {
  const {probe} = loadScript({url: `${SITE}/static/blank`});
  const group = [0, 1000, 2000, 3000].map((sortOrder, i) =>
    ({id: `p${i}`, sortOrder}));
  const plan = (from, to) => plain(probe('planMove')(group, from, to));
  assert.deepEqual(plan(3, 1), [['p3', 500]]);
  assert.deepEqual(plan(0, 3), [['p0', 4000]]);
  assert.deepEqual(plan(2, 0), [['p2', -1000]]);
});

test('planMove with no room spaces out the pages around the drop only',
    () => {
      const {probe} = loadScript({url: `${SITE}/static/blank`});
      // Three pages share a place: each device saved one at the top
      // before they synced.
      const group = [0, 1000, 1000, 1000, 2000, 3000].map((sortOrder, i) =>
        ({id: `p${i}`, sortOrder}));
      const plan = (from, to) => plain(probe('planMove')(group, from, to));
      // p5 between p1 and p2: p1 moves down a little to make room.
      const tight = plan(5, 2);
      assert.deepEqual(tight.map(([id]) => id), ['p1', 'p5']);
      const [first, second] = tight.map(([, sortOrder]) => sortOrder);
      assert.ok(0 < first && first < second && second < 1000,
          JSON.stringify(tight));
      // As many neighbours as it takes to leave each at least one apart.
      const packed = [-5000, 0, 0.5, 0.5, 0.5, 1, 5000, 9000].map(
          (sortOrder, i) => ({id: `q${i}`, sortOrder}));
      const wide = plain(probe('planMove')(packed, 7, 3));
      assert.deepEqual(wide.map(([id]) => id), ['q1', 'q2', 'q7', 'q3']);
      const places = [-5000, ...wide.map(([, sortOrder]) => sortOrder), 0.5];
      assert.ok(places.every((n, i) => i === 0 || n - places[i - 1] >= 1),
          JSON.stringify(places));
      // At an end of the list there is room without limit.
      const top = plain(probe('planMove')(
          [{id: 'a', sortOrder: 5}, {id: 'b', sortOrder: 5},
            {id: 'c', sortOrder: 9}], 2, 1));
      assert.deepEqual(top, [['a', 5 - 2000], ['c', 5 - 1000]]);
    });

test('a drop with no room left moves the pages around it, not the list',
    async () => {
      const pfp = loadScript({url: `${SITE}/static/blank`});
      await seed(pfp, many(5, (i) =>
        ({sortOrder: [0, 1000, 1000, 2000, 3000][i], updatedAt: 1})));
      // In the list's order: of two pages at one place, the one saved
      // later comes first.
      const shown = async () => plain(pfp.probe('sortPages')(
          await storedRecords(pfp), 'custom', 'asc'));
      assert.deepEqual(titleOrder(await shown()),
          ['Page 00', 'Page 02', 'Page 01', 'Page 03', 'Page 04']);
      await pfp.probe('movePage')(1, await shown(), 4, 2);
      const stored = await shown();
      assert.deepEqual(titleOrder(stored),
          ['Page 00', 'Page 02', 'Page 04', 'Page 01', 'Page 03']);
      assert.deepEqual(stored.filter((r) => r.updatedAt !== 1)
          .map((r) => r.title), ['Page 02', 'Page 04'],
      'only the pages given a new place are stamped (and synced)');
    });

test('page number helpers read and write ?page=', () => {
  const read = (search) => loadScript({url: `${LIST_URL}${search}`})
      .probe('pageNumberFromUrl()');
  assert.equal(read(''), 1);
  assert.equal(read('?page=3'), 3);
  assert.equal(read('?page=0'), 1);
  assert.equal(read('?page=abc'), 1);
  assert.equal(read('?page=-2'), 1);
  const {probe} = loadScript({url: `${LIST_URL}?page=3`});
  assert.equal(probe('listPageHref')(1), '/favorite_pages');
  assert.equal(probe('listPageHref')(4), '/favorite_pages?page=4');
});

test('on a phone only the round box selects all, not the line around it',
    async () => {
      const pfp = await openList(many(3), {phone: true});
      const box = pfp.$('.pfp-select-all');
      assert.equal(box.getAttribute('aria-label'), 'Select all');
      assert.equal(box.closest('label'), null, 'no label to pass taps on');
      for (const part of ['.pfp-select-all-text', '.pfp-count-narrow',
        '.pfp-select-all-line']) {
        pfp.$(part).click();
      }
      assert.equal(pfp.$$('.pfp-select:checked').length, 0);
      box.click();
      assert.equal(pfp.$$('.pfp-select:checked').length, 3);
    });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const handleOf = (pfp, title) =>
  rowFor(pfp, title).querySelector('.pfp-handle');
const lifted = (pfp, title) =>
  rowFor(pfp, title).classList.contains('pfp-row-dragging');

test('a mouse lifts a row as soon as its handle is pressed', async () => {
  const pfp = await openList(many(3), {reducedMotion: true});
  pointer(pfp, 'pointerdown', handleOf(pfp, 'Page 01'));
  assert.ok(lifted(pfp, 'Page 01'));
  pointer(pfp, 'pointerup', pfp.document);
  await waitFor(() => !lifted(pfp, 'Page 01'));
  assert.deepEqual(titlesOf(pfp), ['Page 00', 'Page 01', 'Page 02']);
});

test('a row dropped after the list changed under it moves that row only',
    async () => {
      // Another tab's save, a sync, going back: the list is read again
      // while the row is lifted, and positions now name other pages
      // (final review R19).
      const pfp = await openList(many(3), {reducedMotion: true});
      const before = await storedRecords(pfp);
      pointer(pfp, 'pointerdown', handleOf(pfp, 'Page 00'));
      // jsdom lays nothing out: any move down takes the row to the end.
      pointer(pfp, 'pointermove', pfp.document, {clientY: 40});
      await pfp.probe('savePage')(1, {url: `${SITE}/posts?tags=new`,
        title: 'New'});
      pfp.probe('notifyPagesChanged')();
      await settle(30);
      assert.deepEqual(titlesOf(pfp), ['Page 00', 'Page 01', 'Page 02'],
          'nothing is redrawn under the pointer');
      pointer(pfp, 'pointerup', pfp.document, {clientY: 40});
      await waitFor(() => titlesOf(pfp).length === 4);
      const after = plain(pfp.probe('sortPages')(await storedRecords(pfp),
          'custom', 'asc'));
      assert.deepEqual(titleOrder(after).filter((title) => title !== 'New'),
          ['Page 01', 'Page 02', 'Page 00'], 'it went where it was dropped');
      const kept = (record) => before.some((old) =>
        old.id === record.id && old.updatedAt === record.updatedAt);
      assert.deepEqual(after.filter((record) => !kept(record))
          .map((record) => record.title).sort(), ['New', 'Page 00'],
      'no other page is given a new place');
      assert.deepEqual(titlesOf(pfp), titleOrder(after));
    });

test('a row dropped next to a page removed meanwhile stays put', async () => {
  const pfp = await openList(many(3), {reducedMotion: true});
  const before = await storedRecords(pfp);
  pointer(pfp, 'pointerdown', handleOf(pfp, 'Page 00'));
  pointer(pfp, 'pointermove', pfp.document, {clientY: 40});
  const gone = before.find((record) => record.title === 'Page 02');
  await pfp.probe('deletePage')(1, gone.id);
  pfp.probe('notifyPagesChanged')();
  await settle(30);
  pointer(pfp, 'pointerup', pfp.document, {clientY: 40});
  await waitFor(() => titlesOf(pfp).length === 2);
  assert.deepEqual(titlesOf(pfp), ['Page 00', 'Page 01']);
  const after = await storedRecords(pfp);
  assert.deepEqual(after.filter((record) => record.deletedAt === null)
      .map((record) => [record.title, record.updatedAt]),
  before.filter((record) => record.id !== gone.id)
      .map((record) => [record.title, record.updatedAt]));
  await waitFor(() => pfp.$('#pfp-toast'));
  assert.equal(pfp.$('#pfp-toast').textContent,
      'The list changed meanwhile, so the page was not moved.');
});

test('a finger lifts a row only after resting on its handle', async () => {
  const pfp = await openList(many(3), {reducedMotion: true, phone: true});
  const handle = handleOf(pfp, 'Page 01');
  const touchmove = () => {
    const event = new pfp.window.Event('touchmove',
        {bubbles: true, cancelable: true});
    handle.dispatchEvent(event);
    return event.defaultPrevented;
  };
  pointer(pfp, 'pointerdown', handle, {pointerType: 'touch'});
  assert.equal(lifted(pfp, 'Page 01'), false);
  assert.equal(touchmove(), false, 'the page may still scroll');
  await sleep(120);
  pointer(pfp, 'pointermove', pfp.document,
      {pointerType: 'touch', clientY: 4});
  assert.equal(lifted(pfp, 'Page 01'), false, 'a small wobble is no move');
  await waitFor(() => lifted(pfp, 'Page 01'));
  assert.equal(touchmove(), true, 'lifted: the page stays still');
  pointer(pfp, 'pointerup', pfp.document, {pointerType: 'touch'});
  await waitFor(() => !lifted(pfp, 'Page 01'));
  assert.equal(touchmove(), false);
});

test('a row a finger lifts is ringed and buzzes once; a mouse lifts plainly',
    async () => {
      // User request, 2026-12-04: nothing showed when the wait was over.
      const pfp = await openList(many(3), {reducedMotion: true, phone: true});
      const buzzes = [];
      pfp.window.navigator.vibrate = (ms) => {
        buzzes.push(ms);
        return true;
      };
      const ringed = (title) =>
        rowFor(pfp, title).classList.contains('pfp-row-lifted');
      pointer(pfp, 'pointerdown', handleOf(pfp, 'Page 01'),
          {pointerType: 'touch'});
      await sleep(120);
      assert.equal(ringed('Page 01'), false, 'not while the finger waits');
      await waitFor(() => lifted(pfp, 'Page 01'));
      assert.equal(ringed('Page 01'), true);
      assert.deepEqual(buzzes, [30]);
      pointer(pfp, 'pointerup', pfp.document, {pointerType: 'touch'});
      await waitFor(() => !lifted(pfp, 'Page 01'));
      assert.equal(ringed('Page 01'), false, 'let go, the ring goes');
      pointer(pfp, 'pointerdown', handleOf(pfp, 'Page 02'));
      assert.ok(lifted(pfp, 'Page 02'));
      assert.equal(ringed('Page 02'), false, 'a mouse lifts at once');
      pointer(pfp, 'pointerup', pfp.document);
      await waitFor(() => !lifted(pfp, 'Page 02'));
      assert.deepEqual(buzzes, [30]);
    });

test('a finger that moves or scrolls first never lifts the row', async () => {
  const pfp = await openList(many(3), {reducedMotion: true, phone: true});
  pointer(pfp, 'pointerdown', handleOf(pfp, 'Page 01'),
      {pointerType: 'touch'});
  pointer(pfp, 'pointermove', pfp.document,
      {pointerType: 'touch', clientY: 30});
  pointer(pfp, 'pointerdown', handleOf(pfp, 'Page 02'),
      {pointerType: 'touch', pointerId: 2});
  // The browser took this one for a scroll.
  pointer(pfp, 'pointercancel', pfp.document,
      {pointerType: 'touch', pointerId: 2});
  await sleep(400);
  assert.equal(lifted(pfp, 'Page 01'), false);
  assert.equal(lifted(pfp, 'Page 02'), false);
  pointer(pfp, 'pointerdown', handleOf(pfp, 'Page 00'),
      {pointerType: 'touch', pointerId: 3});
  pointer(pfp, 'pointerup', pfp.document,
      {pointerType: 'touch', pointerId: 3});
  await sleep(400);
  assert.equal(lifted(pfp, 'Page 00'), false, 'a quick tap is no drag');
});
