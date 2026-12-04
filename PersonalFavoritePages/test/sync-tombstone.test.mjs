/**
 * Removals under sync (feature E, E.5): a synced account keeps its
 * tombstones a year, every synced device purges at that age before it
 * writes, and a device away longer asks before it merges.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {LIST_URL, NOT_FOUND, SITE, danbooruBody, loadScript, pageReady, plain,
  seed, settle, storedRecords, waitFor} from './harness.mjs';
import {ACCESS, FakeGitHub, OWNER_ID, TOKEN} from './fake-github.mjs';

const DAY = 24 * 60 * 60 * 1000;
const USER = {id: 1, name: 'tester'};

function browser() {
  return {indexedDB: new IDBFactory(), gmValues: new Map()};
}

function open(github, device, options = {}) {
  return loadScript({github: github.handle, ...device, ...options});
}

async function connect(loaded) {
  const {key} = await loaded.probe('setUpKey')(ACCESS);
  loaded.probe('saveLocalKey')(key);
  loaded.probe('saveConnection')({token: TOKEN, accounts: [1],
    gitHubId: OWNER_ID});
  return plain(key);
}

const sync = (loaded, reason = 'now', options = {}) =>
  loaded.probe('syncAccount')(USER, reason, options).then(plain);

async function fileOf(github, probe, key) {
  const name = await probe('dataFileName')(key, 1);
  const text = github.gists.get(key.dataGistId)?.files.get(name);
  return text === undefined ? null :
    JSON.parse(await probe('unseal')(key, 1, text));
}

/** Writes the account's file as another device would. */
async function writeFile(github, probe, key, data) {
  const name = await probe('dataFileName')(key, 1);
  const gist = github.gists.get(key.dataGistId);
  gist.files.set(name, await probe('seal')(key, 1, JSON.stringify(data)));
  gist.revision++;
}

/** Sets when this browser last synced the account. */
const syncedAgo = (loaded, ms) =>
  loaded.probe('finishSync')(1, {syncedAt: Date.now() - ms});

test('a synced account keeps its tombstones a year', async () => {
  const {probe} = loadScript();
  assert.equal(probe('tombstoneTtl')(1), 30 * DAY);
  probe('saveConnection')({token: TOKEN, accounts: [1],
    gitHubId: OWNER_ID});
  assert.equal(probe('tombstoneTtl')(1), 365 * DAY);
  assert.equal(probe('tombstoneTtl')(2), 30 * DAY);
});

test('the list page purges at the account\'s age', async () => {
  const removed = {url: '/posts?tags=gone', deletedAt: Date.now() - 40 * DAY};
  for (const [on, kept] of [[false, 0], [true, 1]]) {
    const device = browser();
    const seeder = loadScript({url: `${SITE}/static/blank`, ...device});
    await seed(seeder, [{url: '/posts?tags=a'}, removed]);
    if (on) seeder.probe('saveConnection')({token: TOKEN, accounts: [1],
    gitHubId: OWNER_ID});
    seeder.close();
    const list = loadScript({url: LIST_URL, ...device,
      body: danbooruBody(NOT_FOUND)});
    await pageReady(list);
    await waitFor(() => list.$('.pfp-list > *'));
    await settle(20);
    const left = (await storedRecords(list)).filter((r) => r.deletedAt);
    assert.equal(left.length, kept, on ? 'sync on' : 'sync off');
  }
});

test('every synced device purges at a year, so none writes back',
    async () => {
      const github = new FakeGitHub();
      const a = open(github, browser());
      const b = open(github, browser());
      const old = Date.now() - 400 * DAY;
      const records = [{url: '/posts?tags=a'},
        {url: '/posts?tags=old', createdAt: old, updatedAt: old,
          deletedAt: old},
        {url: '/posts?tags=recent', deletedAt: Date.now() - 40 * DAY}];
      await seed(a, records);
      await seed(b, records);
      const key = await connect(a);
      await connect(b);
      assert.equal((await sync(a)).wrote, true);
      const file = await fileOf(github, a.probe, key);
      assert.deepEqual(file.pages.map((p) => p.url).sort(),
          [`${SITE}/posts?tags=a`, `${SITE}/posts?tags=recent`]);
      // B held the same old tombstone: purged there too, nothing to write.
      assert.equal((await sync(b)).wrote, false);
      assert.equal((await sync(a)).wrote, false);
      assert.equal((await storedRecords(b)).length, 2);
    });

test('a device away longer than a year asks before it merges', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  await seed(a, [{url: '/posts?tags=a'}]);
  const key = await connect(a);
  await sync(a);
  const before = await fileOf(github, a.probe, key);
  await syncedAgo(a, 400 * DAY);
  const outcome = await sync(a);
  assert.deepEqual(outcome, {state: 'failed', error: 'stale'});
  assert.deepEqual(await fileOf(github, a.probe, key), before);
  // It waits for the user: not on a page opening or a change, even with
  // the list changed here.
  await a.probe('savePage')(1, {url: `${SITE}/posts?tags=b`, title: 'B'});
  const sent = a.gmRequests.length;
  for (const reason of ['open', 'change']) {
    assert.deepEqual(await sync(a, reason), {state: 'skipped',
      why: 'not due'});
  }
  assert.equal(a.gmRequests.length, sent);
  // Asked again without a choice, it stops again.
  assert.equal((await sync(a)).error, 'stale');
  // A first sync on a device is never stale; nor a recent one.
  await syncedAgo(a, 300 * DAY);
  assert.equal((await sync(a)).state, 'synced');
});

/**
 * A device last synced 400 days ago with p1, p2 (both older still); since
 * then another device removed p2 and its tombstone was purged; this
 * device saved p3 while away.
 */
async function awayDevice() {
  const github = new FakeGitHub();
  const a = open(github, browser());
  const old = Date.now() - 500 * DAY;
  await seed(a, [
    {url: '/posts?tags=p1', createdAt: old, updatedAt: old},
    {url: '/posts?tags=p2', createdAt: old, updatedAt: old}]);
  const key = await connect(a);
  await sync(a);
  const file = await fileOf(github, a.probe, key);
  await writeFile(github, a.probe, key, {...file,
    pages: file.pages.filter((p) => !p.url.endsWith('p2'))});
  await syncedAgo(a, 400 * DAY);
  await a.probe('savePage')(1, {url: `${SITE}/posts?tags=p3`, title: 'P3'});
  assert.equal((await sync(a)).error, 'stale');
  return {github, a, key};
}

test('"merge" keeps everything here, the long-removed page included',
    async () => {
      const {github, a, key} = await awayDevice();
      const outcome = await sync(a, 'now', {stale: 'merge'});
      assert.equal(outcome.state, 'synced');
      assert.equal(outcome.wrote, true);
      const active = (await fileOf(github, a.probe, key)).pages
          .filter((p) => !p.deletedAt).map((p) => p.url.split('=')[1]).sort();
      assert.deepEqual(active, ['p1', 'p2', 'p3']);
      assert.equal(plain(await a.probe('readSyncState')(1)).error, '');
    });

test('"drop" removes what the file lost, and keeps what changed here',
    async () => {
      const {github, a, key} = await awayDevice();
      let redrawn = 0;
      a.probe('stateRefreshers').add(() => redrawn++);
      const outcome = await sync(a, 'now', {stale: 'drop'});
      assert.equal(outcome.state, 'synced');
      assert.equal(outcome.counts.removed, 1);
      assert.ok(redrawn > 0);
      const here = await storedRecords(a);
      assert.deepEqual(here.filter((r) => !r.deletedAt)
          .map((r) => r.url.split('=')[1]).sort(), ['p1', 'p3']);
      // Removed as a tombstone, so it travels as a removal.
      const p2 = here.find((r) => r.url.endsWith('p2'));
      assert.ok(p2.deletedAt > Date.now() - 60_000);
      const file = (await fileOf(github, a.probe, key)).pages;
      assert.deepEqual(file.filter((p) => !p.deletedAt)
          .map((p) => p.url.split('=')[1]).sort(), ['p1', 'p3']);
      // Back to normal syncing.
      assert.equal((await sync(a, 'change')).state, 'skipped');
    });

test('a stale device with no file yet has nothing to ask about',
    async () => {
      const github = new FakeGitHub();
      const a = open(github, browser());
      await seed(a, [{url: '/posts?tags=a'}]);
      const key = await connect(a);
      await syncedAgo(a, 400 * DAY);
      const outcome = await sync(a);
      assert.equal(outcome.state, 'synced');
      assert.equal((await fileOf(github, a.probe, key)).pages.length, 1);
    });
