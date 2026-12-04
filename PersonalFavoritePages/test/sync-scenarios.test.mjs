/**
 * Feature E's scenarios across devices and accounts (E.8), the ones the
 * other sync tests leave out: two devices writing at the same moment, a
 * removal kept through the retention time, the key Gist found on a later
 * page of the Gist list, two accounts in one data Gist, no request at all
 * while sync is off, and Backups read both ways with v2.3.0
 * (test/fixtures/backup-v2.3.0.json, exported by the published v2.3.0 on
 * 2026-12-03; it read this build's export of the same pages back, E.8).
 */
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {IDBFactory} from 'fake-indexeddb';
import {
  LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, plain, press, seed, settle, storedRecords, waitFor,
} from './harness.mjs';
import {FakeGitHub, STRANGER, TOKEN} from './fake-github.mjs';

const opened = [];
after(async () => {
  await settle(20);
  for (const pfp of opened) pfp.close();
});

const USER = {id: 1, name: 'tester'};
const DAY = 24 * 60 * 60 * 1000;

function browser() {
  return {indexedDB: new IDBFactory(), gmValues: new Map()};
}

/** A page of the browser; `github` answers it (a FakeGitHub or a function). */
function open(github, device, options = {}) {
  const pfp = loadScript({
    github: typeof github === 'function' ? github :
      (request) => github.handle(request),
    fetch: async () => jsonResponse([]),
    ...device,
    ...options,
  });
  opened.push(pfp);
  return pfp;
}

/** Turns sync on for `user` as the window does. */
async function connect(pfp, user = USER) {
  const result = plain(await pfp.probe('connectAccount')(user, TOKEN,
      () => false));
  assert.equal(result.ok, true, JSON.stringify(result));
  return result;
}

const sync = (pfp, reason = 'now', user = USER, options = {}) =>
  pfp.probe('syncAccount')(user, reason, options).then(plain);

const active = async (pfp, userId = 1) =>
  (await storedRecords(pfp, userId)).filter((r) => !r.deletedAt)
      .map((r) => r.url.replace(`${SITE}/posts?tags=`, '')).sort();

/** The account's file in the data Gist, as stored (sealed). */
async function sealedFile(github, device, probe, userId) {
  const key = JSON.parse(device.gmValues.get('syncKey'));
  const name = await probe('dataFileName')(key, userId);
  return github.gists.get(key.dataGistId)?.files.get(name);
}

// --------------------------------------------------------------------------

test('two devices writing at the same moment: the next syncs keep both ' +
    'changes', async () => {
  const github = new FakeGitHub();
  const a = browser();
  const b = browser();
  const one = open(github, a);
  await seed(one, [{url: '/posts?tags=base'}]);
  await connect(one);
  // B answers through a gate: its write waits until A's sync is done.
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  let held = false;
  const two = open(async (request) => {
    if (request.method === 'PATCH' && !held) {
      held = true;
      await gate;
    }
    return github.handle(request);
  }, b);
  await connect(two);
  // Both change their list, then sync at once: B reads, A reads and
  // writes, B writes over it.
  await one.probe('savePage')(1, {url: `${SITE}/posts?tags=from_a`,
    title: 'A'});
  await two.probe('savePage')(1, {url: `${SITE}/posts?tags=from_b`,
    title: 'B'});
  const late = sync(two);
  await waitFor(() => held);
  assert.equal((await sync(one)).wrote, true);
  release();
  assert.equal((await late).wrote, true);
  // The file lost A's change; A's next sync writes it again, B's takes it.
  assert.equal((await sync(one)).wrote, true);
  await sync(two);
  await sync(one);
  assert.deepEqual(await active(one), ['base', 'from_a', 'from_b']);
  assert.deepEqual(await active(two), ['base', 'from_a', 'from_b']);
});

test('a page removed on one device stays removed through the retention ' +
    'time, whatever the other device held', async () => {
  const github = new FakeGitHub();
  const a = browser();
  const b = browser();
  const old = Date.now() - 400 * DAY;
  const removed = Date.now() - 300 * DAY;
  // The same page: removed on A 300 days ago, still saved on B, which
  // last changed it before that.
  const one = open(github, a);
  await seed(one, [{url: '/posts?tags=keep', id: 'keep-0001'},
    {url: '/posts?tags=gone', id: 'gone-0001', createdAt: old,
      updatedAt: removed, deletedAt: removed}]);
  const two = open(github, b);
  await seed(two, [{url: '/posts?tags=gone', id: 'gone-0001',
    createdAt: old, updatedAt: old}]);
  await connect(one);
  await connect(two);
  assert.deepEqual(await active(two), ['keep']);
  // The list page's purge and every later sync keep it removed.
  const list = open(github, b, {url: LIST_URL,
    title: 'Page not found | Danbooru', body: danbooruBody(NOT_FOUND)});
  await pageReady(list);
  await waitFor(() => list.$('.pfp-list'));
  await sync(two);
  await sync(one);
  assert.deepEqual(await active(one), ['keep']);
  assert.deepEqual(await active(two), ['keep']);
  const tombstone = (await storedRecords(two))
      .find((r) => r.id === 'gone-0001');
  assert.equal(tombstone.deletedAt, removed, 'the removal travelled');
});

test('the key Gist is found on a later page of a long Gist list', async () => {
  const github = new FakeGitHub();
  const first = open(github, browser());
  await seed(first, [{url: '/posts?tags=a'}]);
  await connect(first);
  // 150 newer Gists: GitHub lists newest first, so the key is on page 2.
  for (let i = 0; i < 150; i++) {
    github.seed({files: {[`note-${i}.txt`]: 'x'}});
  }
  const before = github.gists.size;
  const second = open(github, browser());
  const result = await connect(second);
  assert.equal(result.made, false);
  assert.equal(github.gists.size, before, 'no second pair');
  assert.deepEqual(await active(second), ['a']);
  assert.ok(github.seen.some((r) => /[?&]page=2\b/.test(r.url)));
});

test('two accounts in one data Gist: each sync touches its own file and ' +
    'records only', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const OTHER = {id: 2, name: 'alt'};
  const one = open(github, device);
  await seed(one, [{url: '/posts?tags=mine'}]);
  await connect(one);
  const two = open(github, device, {userId: 2, userName: 'alt'});
  await seed(two, [{url: '/posts?tags=theirs', userId: 2,
    id: 'theirs-0001'}]);
  await connect(two, OTHER);
  const theirFile = await sealedFile(github, device, two.probe, 2);
  const theirRecords = await storedRecords(two, 2);
  // Account 1 changes and syncs, twice.
  await one.probe('savePage')(1, {url: `${SITE}/posts?tags=more`,
    title: 'M'});
  assert.equal((await sync(one)).wrote, true);
  await one.probe('deletePage')(1, (await storedRecords(one, 1))
      .find((r) => r.url.endsWith('=mine')).id);
  assert.equal((await sync(one)).wrote, true);
  assert.equal(await sealedFile(github, device, two.probe, 2), theirFile);
  assert.deepEqual(await storedRecords(two, 2), theirRecords);
  // And the other way round.
  const mine = await sealedFile(github, device, one.probe, 1);
  await two.probe('savePage')(2, {url: `${SITE}/posts?tags=alt_more`,
    title: 'AM'});
  assert.equal((await sync(two, 'now', OTHER)).wrote, true);
  assert.equal(await sealedFile(github, device, one.probe, 1), mine);
  assert.deepEqual(await active(one, 1), ['more']);
  assert.deepEqual(await active(two, 2), ['alt_more', 'theirs']);
});

/** Walks the script's windows: list page, panel, Export, Import, Settings. */
async function walk(github, device) {
  const pfp = open(github, device, {url: LIST_URL,
    title: 'Page not found | Danbooru', body: danbooruBody(NOT_FOUND)});
  await pageReady(pfp);
  await waitFor(() => pfp.$('.pfp-list'));
  const action = (name) => pfp.$$('.pfp-subnav-action')
      .find((b) => b.textContent === name).click();
  const close = async () => {
    pfp.$$('#pfp-dialog button')
        .find((b) => ['Cancel', 'Close'].includes(b.textContent)).click();
    await waitFor(() => pfp.$('#pfp-dialog') === null);
  };
  press(pfp, 'KeyL', {shiftKey: true});
  await waitFor(() => pfp.$('.pfp-popover'));
  press(pfp, 'Escape');
  await waitFor(() => pfp.$('.pfp-popover') === null);
  action('Export');
  await waitFor(() => pfp.$('#pfp-dialog'));
  await close();
  action('Import');
  await waitFor(() => pfp.$('textarea[name=paste]'));
  const box = pfp.$('textarea[name=paste]');
  box.value = JSON.stringify({schema_version: 1,
    exported_at: new Date().toISOString(), user_id: 1, user_name: 'tester',
    kind: 'sync', pages: []});
  box.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
  await waitFor(() => pfp.$('.pfp-import-counts'));
  await close();
  action('Help & Settings');
  await waitFor(() => pfp.$('#pfp-tab-settings'));
  pfp.$('#pfp-tab-settings').click();
  await waitFor(() => pfp.$('.pfp-sync-setting button'));
  await close();
  await pfp.probe('savePage')(1, {url: `${SITE}/posts?tags=walk`,
    title: 'W'});
  await settle(30);
  return pfp;
}

test('sync off sends nothing to GitHub, never turned on or turned off',
    async () => {
      const github = new FakeGitHub();
      const never = browser();
      const page = await walk(github, never);
      assert.equal(page.gmRequests.length, 0);
      assert.equal(github.seen.length, 0);
      // Turned on, then off.
      const device = browser();
      const setup = open(github, device);
      await seed(setup, [{url: '/posts?tags=a'}]);
      await connect(setup);
      await setup.probe('turnOffSync')(USER);
      const after = await walk(github, device);
      assert.equal(after.gmRequests.length, 0);
    });

// --------------------------------------------------------------------------
// Backups and v2.3.0

const V23 = JSON.parse(readFileSync(
    new URL('./fixtures/backup-v2.3.0.json', import.meta.url), 'utf8'));

test('a v2.3.0 Backup is read as this account\'s, and this build writes ' +
    'the same file for the same pages', async () => {
  const pfp = open(new FakeGitHub(), browser(), {url: `${SITE}/static/blank`});
  await pageReady(pfp);
  const parsed = plain(pfp.probe('parseImport')(JSON.stringify(V23), USER));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.mode, 'sync');
  assert.equal(parsed.pages.length, V23.pages.length);
  assert.deepEqual(parsed.invalid ?? {}, {});
  // The same records here export as v2.3.0 exported them.
  await seed(pfp, V23.pages.map(({type, ...page}) => ({
    ...page, url: page.url.slice(SITE.length),
    tagMemo: page.tagMemo ? undefined : false,
    watch: page.watch || undefined,
  })));
  const records = await pfp.probe('listAllRecords')(1);
  const mine = plain(pfp.probe('exportData')(USER, records,
      {kind: 'sync', includeMemos: true}));
  assert.deepEqual(Object.keys(mine).sort(), Object.keys(V23).sort());
  assert.deepEqual(mine.pages, V23.pages);
  assert.equal(mine.schema_version, V23.schema_version);
});

/** Syncs the devices in turn, a few rounds. @return Whether any wrote. */
async function rounds(devices, count = 3) {
  const wrote = [];
  for (let i = 0; i < count; i++) {
    for (const device of devices) wrote.push((await sync(device)).wrote);
  }
  return wrote.some(Boolean);
}

/** A record's fields changed in place, as an older version stored them. */
async function rewrite(pfp, id, change) {
  await pfp.probe('withStore')('pages', 'readwrite', async (store) => {
    const record = await pfp.probe('requestToPromise')(store.get(id));
    await pfp.probe('requestToPromise')(store.put({...record, ...change}));
  });
}

test('an edit that changes nothing is no change: nothing is sent', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  const b = open(github, browser());
  const [page] = await seed(a, [{url: '/posts?tags=x', title: 'X'}]);
  await connect(a);
  await sync(a);
  await connect(b);
  assert.equal(await rounds([b, a], 1), false);
  // Update pressed with nothing changed.
  const stored = await a.probe('updatePage')(1, page.id,
      {url: page.url, title: page.title, memo: page.memo});
  assert.equal(stored.updatedAt, page.updatedAt);
  assert.equal(await rounds([a, b]), false);
});

test('a record stamped without a change settles in one round', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  const b = open(github, browser());
  const [page] = await seed(a, [{url: '/posts?tags=x', title: 'X'}]);
  await connect(a);
  await sync(a);
  await connect(b);
  await sync(b);
  // What an edit that changed nothing left behind before v2.4: a newer
  // time on one device, the same content on both.
  await rewrite(a, page.id, {updatedAt: page.updatedAt + 5});
  assert.equal((await sync(a)).wrote, true);
  assert.equal((await sync(b)).wrote, false, 'it takes the time');
  assert.equal((await storedRecords(b))[0].updatedAt, page.updatedAt + 5);
  assert.equal(await rounds([a, b]), false);
});

test('text kept from before it was cleaned settles without a rewrite',
    async () => {
      const github = new FakeGitHub();
      const a = open(github, browser());
      const b = open(github, browser());
      // As v2.3 stored them: a full-width space, a run of spaces and a
      // control character in the title, old Mac line ends in the memo.
      const untidy = 'Touhou　Project  \u0007x';
      await seed(a, [{url: '/posts?tags=y', title: untidy,
        memo: 'one\rtwo  '}]);
      await connect(a);
      await sync(a);
      await connect(b);
      assert.equal(await rounds([b, a]), false,
          'the same record to both: neither writes its own form');
      assert.deepEqual((await storedRecords(a)).map((r) => [r.title, r.memo]),
          [[untidy, 'one\rtwo  ']], 'kept as it was');
      assert.deepEqual((await storedRecords(b)).map((r) => [r.title, r.memo]),
          [['Touhou Project x', 'one\ntwo ']]);
    });

test('a watch kept at an address that can no longer be watched settles ' +
    '(P8)', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  const b = open(github, browser());
  // v2.3.0 let a post search through `post[tags]` be watched; its order
  // is read there since (final review R30).
  const [page] = await seed(a, [{url: '/posts?post[tags]=order:score'}]);
  await rewrite(a, page.id, {watch: true});
  await connect(a);
  await sync(a);
  await connect(b);
  assert.equal(await rounds([b, a]), false,
      'neither writes its own reading of the watch');
});

test('two records whose addresses now read the same settle (P9)',
    async () => {
      const github = new FakeGitHub();
      const a = open(github, browser());
      const b = open(github, browser());
      const [secret] = await seed(a, [
        {url: '/dmails/6', title: 'With its key'},
        {url: '/dmails/5', title: 'Plain'},
      ]);
      // Saved before `key` was stripped (final review R13).
      await rewrite(a, secret.id, {url: `${SITE}/dmails/5?key=abcdef`});
      await connect(a);
      await sync(a);
      assert.equal(await rounds([a]), false, 'alone');
      await connect(b);
      assert.equal(await rounds([b, a]), false, 'with another device');
    });

test('two devices whose clocks differ by an hour settle around a ' +
    'removal\'s year (P15)', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  // An hour behind.
  const b = open(github, browser(), {before: (window) => {
    const real = window.Date.now.bind(window.Date);
    window.Date.now = () => real() - 60 * 60 * 1000;
  }});
  const now = Date.now();
  const year = 365 * DAY;
  // Removed a year and half an hour ago: past A's purge age, not B's.
  const fields = [
    {url: '/posts?tags=gone', updatedAt: now - year - 30 * 60 * 1000,
      deletedAt: now - year - 30 * 60 * 1000, createdAt: now - 2 * year},
    {url: '/posts?tags=kept', updatedAt: now - 2 * year,
      createdAt: now - 2 * year},
  ];
  await seed(a, fields);
  await seed(b, fields);
  await connect(b);
  await connect(a);
  await sync(b);
  await sync(a);
  assert.equal(await rounds([b, a]), false);
});

test('saving cleans text as an import does', async () => {
  const pfp = open(new FakeGitHub(), browser());
  const saved = await pfp.probe('savePage')(1, {
    url: `${SITE}/posts?tags=y`, title: ' Touhou　Project  ‮x\n',
    memo: '  one\r\ntwo  \u0000'});
  assert.deepEqual([saved.title, saved.memo],
      ['Touhou Project x', 'one\ntwo ']);
  const edited = await pfp.probe('updatePage')(1, saved.id,
      {title: 'a \t b', memo: 'm‮'});
  assert.deepEqual([edited.title, edited.memo], ['a b', 'm']);
  // Cut text ends clean too: what was cleaned once comes out the same.
  const clean = pfp.probe('cleanText');
  const cut = clean(`${'x'.repeat(299)} y`, 300, false);
  assert.equal(cut, 'x'.repeat(299));
  assert.equal(clean(cut, 300, false), cut);
  const exported = JSON.stringify(pfp.probe('exportData')(USER,
      await pfp.probe('listAllRecords')(1), {kind: 'sync'}));
  const [entry] = pfp.probe('parseImport')(exported, USER).pages;
  assert.deepEqual([entry.title, entry.memo], [edited.title, edited.memo]);
});

test('a removal a device never had the page of is kept and passed on',
    async () => {
      const github = new FakeGitHub();
      const a = open(github, browser());
      const b = open(github, browser());
      const c = open(github, browser());
      const page = {id: 'page-on-two-devices', url: '/posts?tags=gone',
        title: 'Gone'};
      await seed(a, [{url: '/posts?tags=kept'}, page]);
      await seed(c, [page]);
      await connect(a);
      await sync(a);
      // A removes it; B, new, takes the list in and is the next to write.
      await a.probe('deletePage')(1, page.id);
      await sync(a);
      await connect(b);
      await sync(b);
      assert.equal((await storedRecords(b)).length, 2,
          'the removal is here too');
      assert.equal(await rounds([b, a]), false);
      await b.probe('savePage')(1, {url: `${SITE}/posts?tags=new`,
        title: 'New'});
      assert.equal((await sync(b)).wrote, true);
      // C still has the page: B's file removes it there.
      await connect(c);
      await sync(c);
      assert.deepEqual(await active(c), ['kept', 'new']);
      assert.equal(await rounds([a, b, c]), false);
      assert.deepEqual(await active(a), ['kept', 'new']);
    });

test('a page moved onto an address that another device saved later goes ' +
    'back to its own', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  const b = open(github, browser());
  const [moved] = await seed(a, [{url: '/posts?tags=p', title: 'P'}]);
  await connect(a);
  await sync(a);
  await connect(b);
  await sync(b);
  await a.probe('updatePage')(1, moved.id, {url: `${SITE}/posts?tags=q`});
  await new Promise((resolve) => setTimeout(resolve, 5));
  await b.probe('savePage')(1, {url: `${SITE}/posts?tags=q`, title: 'Q'});
  await sync(a);
  await sync(b);
  // Neither device used to take the other's record: each wrote its own
  // list at every sync, for good.
  assert.equal(await rounds([a, b]), false);
  // The address is the page's that was saved last; the moved page is
  // not lost for it, it is where the other device still had it.
  const pages = async (pfp) => (await storedRecords(pfp)).map((r) =>
    [r.url.replace(`${SITE}/posts?tags=`, ''), r.title]).sort();
  assert.deepEqual(await pages(a), [['p', 'P'], ['q', 'Q']]);
  assert.deepEqual(await pages(b), [['p', 'P'], ['q', 'Q']]);
  assert.deepEqual((await storedRecords(a)).map((r) => r.id).sort(),
      (await storedRecords(b)).map((r) => r.id).sort());
});

test('a page moved onto an address after another device saved it there ' +
    'takes the address', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  const b = open(github, browser());
  const [moved] = await seed(a, [{url: '/posts?tags=p', title: 'P'}]);
  await connect(a);
  await sync(a);
  await connect(b);
  await sync(b);
  await b.probe('savePage')(1, {url: `${SITE}/posts?tags=q`, title: 'Q'});
  await new Promise((resolve) => setTimeout(resolve, 5));
  await a.probe('updatePage')(1, moved.id, {url: `${SITE}/posts?tags=q`});
  await sync(a);
  await sync(b);
  assert.equal(await rounds([a, b]), false);
  for (const device of [a, b]) {
    assert.deepEqual((await storedRecords(device)).map((r) =>
      [r.id, r.url, r.title]), [[moved.id, `${SITE}/posts?tags=q`, 'P']]);
  }
});

// --------------------------------------------------------------------------
// The final review's store and key cases (R7, R10, R11)

test('a key file someone else wrote, forked into the account, is never ' +
    'the key: a new device takes the real one and nothing is deleted',
async () => {
  const github = new FakeGitHub();
  const theirs = {keyId: 'eeeeeeeeeeeeeeee',
    secret: Buffer.alloc(32, 9).toString('base64')};
  const planted = (tag, isPublic) => ({
    description: 'Danbooru Personal Favorite Pages: sync key (keep private)',
    files: {'pfp-sync-key.json': JSON.stringify({format: 'pfp-sync-key',
      version: 1, ...theirs, tag})},
    isPublic, forkOf: {id: 'theirs', owner: STRANGER}, authors: [STRANGER]});
  // A secret Gist the user forked before sync was ever on: older than
  // the real pair. Its tag names a Gist of the user's own.
  const older = github.seed(planted('1111111111111111', false));
  const own = github.seed({files: {
    'pfp-sync-1111111111111111.md': 'the user\'s own notes'}});
  const a = browser();
  const one = open(github, a);
  await seed(one, [{url: '/posts?tags=a', memo: 'private'}]);
  await connect(one);
  const real = JSON.parse(a.gmValues.get('syncKey'));
  assert.notEqual(real.keyId, theirs.keyId);
  assert.equal(github.gists.size, 4, 'the real pair was made beside them');
  // And a public one forked later, naming the real data Gist's tag.
  const newer = github.seed(planted(real.tag, true));
  const before = [...github.gists.keys()];
  const b = browser();
  const two = open(github, b);
  await connect(two);
  const joined = JSON.parse(b.gmValues.get('syncKey'));
  assert.equal(joined.keyId, real.keyId);
  assert.equal(joined.keyGistId, real.keyGistId);
  assert.equal(joined.dataGistId, real.dataGistId);
  assert.deepEqual(await active(two), ['a']);
  assert.deepEqual([...github.gists.keys()], before);
  // The list is sealed with the real key: theirs opens nothing.
  const sealed = await sealedFile(github, a, one.probe, 1);
  assert.equal(JSON.parse(sealed).keyId, real.keyId);
  await assert.rejects(two.probe('unseal')(theirs, 1, sealed));
  // Later syncs leave them alone too, and deleting the Gists takes the
  // real pair only.
  await two.probe('savePage')(1, {url: `${SITE}/posts?tags=b`, title: 'B'});
  assert.equal((await sync(two)).wrote, true);
  assert.equal((await sync(one)).counts.added, 1);
  assert.deepEqual([...github.gists.keys()], before);
  await two.probe('turnOffSync')(USER, {deleteGists: true});
  assert.deepEqual([...github.gists.keys()], [older, own, newer]);
});

test('neither Gist says where the other is', async () => {
  const github = new FakeGitHub();
  // Long ids: a short one such as g1 turns up in random ciphertext now
  // and then.
  github.next = 7301946285113;
  const a = browser();
  const one = open(github, a);
  await seed(one, [{url: '/posts?tags=a'}]);
  await connect(one);
  const key = JSON.parse(a.gmValues.get('syncKey'));
  const everything = (id) => JSON.stringify([id,
    github.gists.get(id).description,
    [...github.gists.get(id).files.entries()]]);
  // The key Gist's link gives the key and a tag, not the data Gist's id;
  // the data Gist's link gives sealed files, not the key Gist's id.
  assert.doesNotMatch(everything(key.keyGistId),
      new RegExp(key.dataGistId));
  assert.ok(!everything(key.dataGistId).includes(key.keyGistId));
  assert.ok(!everything(key.dataGistId).includes(key.secret));
  const file = JSON.parse(github.gists.get(key.keyGistId).files
      .get('pfp-sync-key.json'));
  assert.deepEqual(Object.keys(file).sort(),
      ['format', 'keyId', 'note', 'secret', 'tag', 'version']);
  assert.match(file.tag, /^[0-9a-f]{16}$/);
  assert.ok(github.gists.get(key.dataGistId).files
      .has(`pfp-sync-${file.tag}.md`));
});

test('another account\'s large file in the data Gist is neither ' +
    'downloaded nor in the way', async () => {
  const github = new FakeGitHub();
  let raws = 0;
  const answer = (request) => {
    if (request.url.startsWith('https://gist.githubusercontent.com/')) {
      raws++;
      return {status: 429, body: 'Too Many Requests'};
    }
    return github.handle(request);
  };
  const a = browser();
  const one = open(answer, a);
  await seed(one, [{url: '/posts?tags=a'}]);
  await connect(one);
  const key = JSON.parse(a.gmValues.get('syncKey'));
  // Another Danbooru account's file, over 900 KiB.
  const gist = github.gists.get(key.dataGistId);
  gist.files.set(`pfp-${'0'.repeat(32)}.json`, 'x'.repeat(1_000_000));
  gist.revision++;
  await one.probe('savePage')(1, {url: `${SITE}/posts?tags=b`, title: 'B'});
  assert.equal((await sync(one)).wrote, true);
  // A new device finds the data Gist by its tag without reading a file.
  const two = open(answer, browser());
  await connect(two);
  assert.deepEqual(await active(two), ['a', 'b']);
  assert.equal(raws, 0);
});
