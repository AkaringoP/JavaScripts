/**
 * Feature B on the list page and the panel (B.6): status chips, dimmed
 * and struck-through pages, "Stale only", and the answers to an alias.
 * The labels follow Danbooru's forum topic labels (danbooru/danbooru
 * 317f586, forum.scss).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {
  LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, plain, press, putPageState, seed, storedRecords, waitFor,
} from './harness.mjs';

const KINDS = ['alias', 'post', 'pool', 'forumTopic', 'forumPost',
  'comment', 'artist', 'bur', 'tag'];

const PAGES = [
  {url: '/posts/1', title: 'Deleted post'},
  {url: '/bulk_update_requests/2', title: 'Failed BUR'},
  {url: '/bulk_update_requests/3', title: 'Approved BUR'},
  {url: '/forum_topics/4', title: 'Busy topic'},
  {url: '/wiki_pages/old_tag', title: 'Deprecated tag'},
  {url: '/wiki_pages/eye_contact', title: 'Aliased wiki'},
  {url: '/wiki_pages/kept_tag', title: 'Kept wiki'},
  {url: '/posts?tags=a', title: 'Plain search'},
];

const STATES = {
  0: {check: {checkedAt: 1, deleted: true}},
  1: {check: {checkedAt: 1, bur: 'failed'}},
  2: {check: {checkedAt: 1, bur: 'approved'}},
  3: {check: {checkedAt: 1, locked: true, pendingBurs: 2}},
  4: {check: {checkedAt: 1, deprecated: true}},
  5: {check: {checkedAt: 1, empty: true}, alias: {to: 'looking_at_viewer'}},
  6: {check: {checkedAt: 1, empty: true}, alias: {to: 'x', kept: true}},
};

/**
 * A database holding `fields` and their states, with today's checks done,
 * so a list page draws what is stored without asking Danbooru.
 */
async function database(fields = PAGES, states = STATES) {
  const indexedDB = new IDBFactory();
  const seeder = loadScript({url: `${SITE}/static/blank`, indexedDB});
  const records = await seed(seeder, fields);
  for (const [i, state] of Object.entries(states)) {
    await putPageState(seeder, [records[i].id], state);
  }
  const claim = seeder.probe('claimDailyCheck');
  for (const kind of KINDS) await claim(1, kind, Date.now());
  seeder.close();
  return indexedDB;
}

async function openList(indexedDB, options = {}) {
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    fetch: async () => jsonResponse([]),
    indexedDB,
    ...options,
  });
  await pageReady(pfp);
  await waitFor(() => pfp.$('.pfp-row'));
  return pfp;
}

const rowFor = (pfp, title) => pfp.$$('.pfp-row').find((row) =>
  row.querySelector('.pfp-col-title a').textContent === title);
const chipsOf = (element) => [...element.querySelectorAll('.pfp-status')]
    .map((chip) => chip.textContent);
const titles = (pfp) => pfp.$$('.pfp-row .pfp-col-title > a')
    .map((link) => link.textContent);
const menuLabels = (pfp) => pfp.$$('.pfp-menu .pfp-menu-item')
    .map((item) => item.textContent);
const menuItem = (pfp, label) => pfp.$$('.pfp-menu .pfp-menu-item')
    .find((item) => item.textContent === label);
const toast = (pfp) => pfp.$('#pfp-toast')?.textContent ?? '';

test('rows show what the checks found, dimmed or struck through',
    async () => {
      const pfp = await openList(await database());
      const look = (title) => {
        const row = rowFor(pfp, title);
        return [chipsOf(row), row.classList.contains('pfp-row-dim'),
          row.classList.contains('pfp-row-strike')];
      };
      assert.deepEqual(look('Deleted post'), [['Deleted'], true, false]);
      assert.deepEqual(look('Failed BUR'), [['FAILED'], false, false],
          'a failed BUR may still be applied');
      assert.deepEqual(look('Approved BUR'), [['APPROVED'], true, false]);
      assert.deepEqual(look('Busy topic'),
          [['Locked', '2 PENDING'], true, false]);
      assert.deepEqual(look('Deprecated tag'),
          [['DEPRECATED'], false, true]);
      assert.deepEqual(look('Aliased wiki'),
          [['ALIASED → looking_at_viewer'], false, false]);
      assert.deepEqual(look('Kept wiki'), [[], false, false]);
      assert.deepEqual(look('Plain search'), [[], false, false]);
      assert.equal(rowFor(pfp, 'Failed BUR').querySelector('.pfp-status')
          .className, 'pfp-status pfp-status-failed');
      assert.equal(pfp.$$('button.pfp-status').length, 1,
          'only ALIASED is a button');
      // The saved topic's unread check (feature C) is not a daily one.
      assert.deepEqual(
          pfp.requests.filter((url) => !url.includes('is_read')), [],
          'today\'s checks are done');
    });

test('the Stale filter shows only what needs a look, and stops moves',
    async () => {
      const pfp = await openList(await database());
      const box = pfp.$('#pfp-stale-only');
      assert.equal(pfp.$('.pfp-stale-count').textContent, '5');
      assert.ok(pfp.$$('.pfp-col-handle').length > 0);
      box.checked = true;
      box.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
      assert.deepEqual(titles(pfp).sort(), ['Aliased wiki', 'Approved BUR',
        'Busy topic', 'Deleted post', 'Deprecated tag']);
      assert.deepEqual(pfp.$$('.pfp-col-handle'), [],
          'no dragging in a filtered list');
      box.checked = false;
      box.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
      assert.equal(titles(pfp).length, PAGES.length);
    });

test('the ALIASED chip offers Replace, Keep and Remove', async () => {
  const indexedDB = await database();
  const pfp = await openList(indexedDB);
  const chip = () => rowFor(pfp, 'Aliased wiki')
      ?.querySelector('button.pfp-status-alias');
  chip().click();
  assert.deepEqual(menuLabels(pfp),
      ['Replace with looking_at_viewer', 'Keep as it is', 'Remove']);
  menuItem(pfp, 'Keep as it is').click();
  await waitFor(() => toast(pfp).startsWith('Kept'));
  await waitFor(() => !chip());
  assert.deepEqual(chipsOf(rowFor(pfp, 'Aliased wiki')), [],
      'kept: no chip, and no EMPTY either');
  const states = await pfp.probe('listPageStates')(1);
  assert.deepEqual(plain(states.get('seed-0005').alias),
      {to: 'looking_at_viewer', kept: true});

  const again = await openList(await database());
  rowFor(again, 'Aliased wiki').querySelector('button.pfp-status').click();
  menuItem(again, 'Replace with looking_at_viewer').click();
  await waitFor(() => toast(again) === 'Moved to looking_at_viewer.');
  const record = (await storedRecords(again))
      .find((r) => r.id === 'seed-0005');
  assert.deepEqual([record.url, record.title],
      [SITE + '/wiki_pages/looking_at_viewer', 'Aliased wiki']);
  await waitFor(() => rowFor(again, 'Aliased wiki') &&
    !chipsOf(rowFor(again, 'Aliased wiki')).length);
});

test('Replace is not offered when the new tag\'s wiki is saved', async () => {
  const pfp = await openList(await database([
    ...PAGES, {url: '/wiki_pages/looking_at_viewer', title: 'New wiki'},
  ]));
  rowFor(pfp, 'Aliased wiki').querySelector('button.pfp-status').click();
  const replace = pfp.$('.pfp-menu .pfp-menu-item');
  assert.equal(replace.textContent,
      'Replace: looking_at_viewer is saved already');
  assert.ok(replace.disabled);
});

test('Remove in the ALIASED chip\'s menu asks first', async () => {
  const indexedDB = await database();
  const removed = async (pfp) => (await storedRecords(pfp))
      .find((r) => r.id === 'seed-0005').deletedAt !== null;
  const no = await openList(indexedDB, {confirm: false});
  rowFor(no, 'Aliased wiki').querySelector('button.pfp-status').click();
  menuItem(no, 'Remove').click();
  await waitFor(() => no.dialogs.length === 1);
  assert.equal(no.dialogs[0].type, 'confirm');
  assert.ok(rowFor(no, 'Aliased wiki'));
  assert.equal(await removed(no), false);
  no.close();

  const yes = await openList(indexedDB, {confirm: true});
  rowFor(yes, 'Aliased wiki').querySelector('button.pfp-status').click();
  menuItem(yes, 'Remove').click();
  await waitFor(() => !rowFor(yes, 'Aliased wiki'));
  assert.equal(await removed(yes), true);
  assert.equal(titles(yes).length, PAGES.length - 1);
});

test('on a phone, ⋯ asks about the alias first', async () => {
  const pfp = await openList(await database(), {phone: true});
  rowFor(pfp, 'Aliased wiki').querySelector('.pfp-row-menu-button').click();
  assert.deepEqual(menuLabels(pfp).slice(0, 4),
      ['Replace with looking_at_viewer', 'Keep as it is', 'Edit', 'Remove']);
  assert.ok(pfp.$('.pfp-menu .pfp-menu-separator'));
});

test('the panel shows the same chips, ALIASED only as a label', async () => {
  const pfp = loadScript({
    body: danbooruBody('<p>content</p>'),
    indexedDB: await database(),
  });
  await pageReady(pfp);
  press(pfp, 'KeyL', {shiftKey: true});
  await waitFor(() => pfp.$$('.pfp-option').length === PAGES.length);
  const option = (title) => pfp.$$('.pfp-option').find((element) =>
    element.querySelector('.pfp-option-title').textContent === title);
  assert.deepEqual(chipsOf(option('Busy topic')), ['Locked', '2 PENDING']);
  assert.ok(option('Deleted post').classList.contains('pfp-option-dim'));
  assert.ok(option('Deprecated tag').classList
      .contains('pfp-option-strike'));
  assert.ok(!option('Failed BUR').classList.contains('pfp-option-dim'));
  assert.equal(option('Aliased wiki').querySelector('.pfp-status').tagName,
      'SPAN');
  assert.equal(option('Busy topic').querySelector('.pfp-option-url')
      .textContent, 'Locked2 PENDING/forum_topics/4');
});
