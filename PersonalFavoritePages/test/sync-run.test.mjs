/**
 * Sync itself (feature E, E.4): an account's list against its file in
 * the data Gist, merged as a Sync import would be, on a schedule, one tab
 * at a time. Devices are loads with their own IndexedDB and manager
 * storage, sharing one test/fake-github.mjs.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {SITE, loadScript, plain, seed, storedRecords, waitFor} from
  './harness.mjs';
import {FakeGitHub, TOKEN} from './fake-github.mjs';

/** A browser: its database and manager storage. */
function browser() {
  return {indexedDB: new IDBFactory(), gmValues: new Map()};
}

/** A page of `device` (a browser), talking to `github`. */
function open(github, device, options = {}) {
  return loadScript({github: github.handle, ...device, ...options});
}

/** Connects the device as E.6 will: the key, then the token for `ids`. */
async function connect(loaded, ids = [1]) {
  const {key} = await loaded.probe('setUpKey')(TOKEN);
  loaded.probe('saveLocalKey')(key);
  loaded.probe('saveConnection')({token: TOKEN, accounts: ids});
  return plain(key);
}

const USER = {id: 1, name: 'tester'};

/** @return {!Promise<!Object>} The account's synced file, opened. */
async function fileOf(github, probe, key, userId = 1) {
  const name = await probe('dataFileName')(key, userId);
  const text = github.gists.get(key.dataGistId)?.files.get(name);
  if (text === undefined) return null;
  return JSON.parse(await probe('unseal')(key, userId, text));
}

const sync = (loaded, reason = 'now', user = USER) =>
  loaded.probe('syncAccount')(user, reason).then(plain);

const urls = async (loaded, userId = 1) =>
  (await storedRecords(loaded, userId)).filter((r) => !r.deletedAt)
      .map((r) => r.url).sort();

test('the first sync uploads the list, removals and all', async () => {
  const github = new FakeGitHub();
  const device = open(github, browser());
  const records = await seed(device, [
    {url: '/posts?tags=a', memo: 'memo a'},
    {url: '/posts?tags=b', deletedAt: Date.now() - 1000}]);
  const key = await connect(device);
  const outcome = await sync(device);
  assert.equal(outcome.state, 'synced');
  assert.equal(outcome.wrote, true);
  const file = await fileOf(github, device.probe, key);
  assert.equal(file.kind, 'sync');
  assert.equal(file.user_id, 1);
  assert.deepEqual(file.pages.map((p) => p.id).sort(),
      records.map((r) => r.id).sort());
  assert.equal(file.pages.find((p) => p.url.endsWith('=a')).memo, 'memo a');
  // The file's name is the account's HMAC, nothing else is in the Gist.
  const names = [...github.gists.get(key.dataGistId).files.keys()];
  assert.equal(names.length, 2);
  assert.ok(names.every((n) => n === 'pfp-sync-readme.md' ||
    /^pfp-[0-9a-f]{32}\.json$/.test(n)));
  const state = plain(await device.probe('readSyncState')(1));
  assert.equal(state.error, '');
  assert.equal(state.claimedAt, 0);
  assert.match(state.hash, /^[0-9a-f]{64}$/);
  assert.ok(state.syncedAt > 0);
});

test('two devices end with each other\'s pages and removals', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  const b = open(github, browser());
  await seed(a, [{url: '/posts?tags=from_a'}, {url: '/posts?tags=both'}]);
  await connect(a);
  assert.equal((await sync(a)).wrote, true);
  await b.probe('savePage')(1, {url: `${SITE}/posts?tags=from_b`,
    title: 'B'});
  await connect(b);
  const joined = await sync(b);
  assert.equal(joined.state, 'synced');
  assert.equal(joined.counts.added, 2);
  assert.equal(joined.wrote, true);
  assert.equal((await sync(a)).counts.added, 1);
  const all = [`${SITE}/posts?tags=both`, `${SITE}/posts?tags=from_a`,
    `${SITE}/posts?tags=from_b`];
  assert.deepEqual(await urls(a), all);
  assert.deepEqual(await urls(b), all);
  // A removal on B removes the page on A too.
  const both = (await storedRecords(b)).find((r) => r.url.endsWith('both'));
  await b.probe('deletePage')(1, both.id);
  await sync(b);
  const back = await sync(a);
  assert.equal(back.counts.removed, 1);
  assert.deepEqual(await urls(a), all.filter((u) => !u.endsWith('both')));
});

test('an unchanged list writes nothing and downloads nothing', async () => {
  const github = new FakeGitHub();
  const device = open(github, browser());
  await seed(device, [{url: '/posts?tags=a'}]);
  await connect(device);
  await sync(device);
  // The read after a write takes the file whole (the ETag in hand is from
  // before the write); from then on an unchanged file is not downloaded.
  assert.equal((await sync(device)).wrote, false);
  const before = device.gmRequests.length;
  const outcome = await sync(device);
  assert.equal(outcome.wrote, false);
  const sent = device.gmRequests.slice(before);
  assert.deepEqual(sent.map((r) => r.method), ['GET', 'GET']);
  // The key Gist and the data Gist both answered 304.
  assert.ok(sent.every((r) => r.headers['If-None-Match']));
});

test('a write another device overwrote is written again', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  await seed(a, [{url: '/posts?tags=a'}]);
  const key = await connect(a);
  await sync(a);
  const name = await a.probe('dataFileName')(key, 1);
  const gist = github.gists.get(key.dataGistId);
  const older = gist.files.get(name);
  await a.probe('savePage')(1, {url: `${SITE}/posts?tags=late`, title: 'L'});
  await sync(a, 'change');
  // Another device's write, from before this one's change, lands last.
  gist.files.set(name, older);
  gist.revision++;
  const again = await sync(a);
  assert.equal(again.wrote, true);
  const file = await fileOf(github, a.probe, key);
  assert.ok(file.pages.some((p) => p.url.endsWith('tags=late')));
});

test('changes merge by the newer edit, both ways', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  const b = open(github, browser());
  const [page] = await seed(a, [{url: '/posts?tags=x', title: 'old'}]);
  await connect(a);
  await sync(a);
  await connect(b);
  await sync(b);
  await b.probe('updatePage')(1, page.id, {title: 'from b'});
  await sync(b);
  await sync(a);
  assert.equal((await storedRecords(a))[0].title, 'from b');
  await a.probe('updatePage')(1, page.id, {memo: 'memo from a'});
  await sync(a);
  await sync(b);
  const [onB] = await storedRecords(b);
  assert.equal(onB.title, 'from b');
  assert.equal(onB.memo, 'memo from a');
});

test('applying another device\'s changes redraws the page', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  const b = open(github, browser());
  await seed(a, [{url: '/posts?tags=a'}]);
  await connect(a);
  await sync(a);
  await connect(b);
  let redrawn = 0;
  b.probe('stateRefreshers').add(() => redrawn++);
  await sync(b);
  assert.equal(redrawn, 1);
  await sync(b);
  assert.equal(redrawn, 1, 'nothing applied, nothing redrawn');
});

test('another key in the key Gist: the device takes it', async () => {
  const github = new FakeGitHub();
  const a = open(github, browser());
  const b = open(github, browser());
  await seed(a, [{url: '/posts?tags=a'}]);
  const key = await connect(a);
  await sync(a);
  // B has an old copy of the key with another number: the key Gist has
  // the one the file is sealed under.
  await connect(b);
  const stale = {...key, keyId: '0123456789abcdef', etag: ''};
  b.probe('saveLocalKey')(stale);
  const outcome = await sync(b);
  assert.equal(outcome.state, 'synced');
  assert.equal(outcome.counts.added, 1);
  assert.equal(plain(b.probe('readLocalKey')()).keyId, key.keyId);
});

test('a file that does not open is never overwritten', async () => {
  for (const [problem, change] of [
    ['key', (file) => ({...file, keyId: 'ffffffffffffffff'})],
    ['corrupt', (file) => ({...file, data: file.data.slice(0, -8) +
      'AAAAAAAA'})],
    ['version', (file) => ({...file, version: 2})],
    ['format', () => ({hello: 'world'})],
  ]) {
    const github = new FakeGitHub();
    const device = open(github, browser());
    await seed(device, [{url: '/posts?tags=a'}]);
    const key = await connect(device);
    await sync(device);
    const name = await device.probe('dataFileName')(key, 1);
    const gist = github.gists.get(key.dataGistId);
    const broken = JSON.stringify(change(JSON.parse(gist.files.get(name))));
    gist.files.set(name, broken);
    gist.revision++;
    await device.probe('savePage')(1, {url: `${SITE}/posts?tags=b`,
      title: 'B'});
    const outcome = await sync(device);
    assert.deepEqual(outcome, {state: 'failed', error: problem}, problem);
    assert.equal(gist.files.get(name), broken, problem);
    assert.equal(plain(await device.probe('readSyncState')(1)).error, problem);
    assert.equal((await storedRecords(device)).length, 2);
  }
});

test('a file of another account\'s list is not taken', async () => {
  const github = new FakeGitHub();
  const device = open(github, browser());
  await seed(device, [{url: '/posts?tags=a'}]);
  const key = await connect(device);
  await sync(device);
  const name = await device.probe('dataFileName')(key, 1);
  const gist = github.gists.get(key.dataGistId);
  // Sealed for this account, but the export says another one.
  const text = await device.probe('seal')(key, 1, JSON.stringify({
    schema_version: 1, kind: 'sync', user_id: 2, user_name: 'other',
    pages: [{id: 'x1', url: `${SITE}/posts?tags=evil`, title: 'E', memo: '',
      sortOrder: 0, pinned: false, createdAt: 1, updatedAt: 1,
      deletedAt: null}]}));
  gist.files.set(name, text);
  gist.revision++;
  const outcome = await sync(device);
  assert.deepEqual(outcome, {state: 'failed', error: 'unreadable'});
  assert.deepEqual(await urls(device), [`${SITE}/posts?tags=a`]);
  assert.equal(gist.files.get(name), text);
});

test('a deleted data Gist is made again and the list written to it',
    async () => {
      const github = new FakeGitHub();
      const device = open(github, browser());
      await seed(device, [{url: '/posts?tags=a'}]);
      const key = await connect(device);
      await sync(device);
      github.gists.delete(key.dataGistId);
      const outcome = await sync(device);
      assert.equal(outcome.wrote, true);
      const now = plain(device.probe('readLocalKey')());
      assert.notEqual(now.dataGistId, key.dataGistId);
      assert.equal(now.keyId, key.keyId);
      const file = await fileOf(github, device.probe, now);
      assert.equal(file.pages.length, 1);
    });

test('a deleted key Gist stops sync until the user chooses', async () => {
  const github = new FakeGitHub();
  const device = open(github, browser());
  await seed(device, [{url: '/posts?tags=a'}]);
  const key = await connect(device);
  await sync(device);
  github.gists.delete(key.keyGistId);
  const writes = () => github.seen.filter((r) => r.method !== 'GET').length;
  const before = writes();
  assert.deepEqual(await sync(device), {state: 'failed', error: 'keyGone'});
  assert.equal(writes(), before);
  const sent = device.gmRequests.length;
  for (const reason of ['open', 'change']) {
    assert.deepEqual(await sync(device, reason),
        {state: 'skipped', why: 'not due'});
  }
  assert.equal(device.gmRequests.length, sent, 'no requests while it waits');
  assert.equal((await sync(device, 'now')).error, 'keyGone');
});

test('a revoked token fails without touching the list, and waits',
    async () => {
      const github = new FakeGitHub();
      const device = open(github, browser());
      await seed(device, [{url: '/posts?tags=a'}]);
      await connect(device);
      await sync(device);
      github.failNext(401, {}, {message: 'Bad credentials'});
      assert.deepEqual(await sync(device), {state: 'failed', error: 'auth'});
      assert.equal((await storedRecords(device)).length, 1);
      assert.deepEqual(await sync(device, 'open'),
          {state: 'skipped', why: 'not due'});
    });

test('a rate limit waits until GitHub says', async () => {
  const github = new FakeGitHub();
  const device = open(github, browser());
  await seed(device, [{url: '/posts?tags=a'}]);
  await connect(device);
  const reset = Math.floor(Date.now() / 1000) + 600;
  github.failNext(403, {'X-RateLimit-Remaining': '0',
    'X-RateLimit-Reset': String(reset)});
  assert.deepEqual(await sync(device), {state: 'failed', error: 'rate'});
  assert.equal(plain(await device.probe('readSyncState')(1)).retryAt,
      reset * 1000);
  assert.deepEqual(await sync(device, 'now'),
      {state: 'skipped', why: 'not due'});
});

test('a failed sync is tried again later, a little longer each time',
    async () => {
      const github = new FakeGitHub();
      let offline = false;
      const device = open({handle: (request) => {
        if (offline) throw new Error('offline');
        return github.handle(request);
      }}, browser());
      await seed(device, [{url: '/posts?tags=a'}]);
      await connect(device);
      await sync(device);
      const state = async () => plain(await device.probe('readSyncState')(1));
      const synced = (await state()).hash;
      offline = true;
      await device.probe('savePage')(1, {url: `${SITE}/posts?tags=b`,
        title: 'B'});
      assert.deepEqual(await sync(device), {state: 'failed', error: 'network'});
      assert.deepEqual([(await state()).claimedAt, (await state()).fails,
        (await state()).hash], [0, 1, synced]);
      // The list changed, but the last try failed a moment ago: it waits.
      const notDue = {state: 'skipped', why: 'not due'};
      assert.deepEqual(await sync(device, 'change'), notDue);
      assert.deepEqual(await sync(device, 'open'), notDue);
      // The user's own try goes at once.
      assert.equal((await sync(device, 'now')).error, 'network');
      assert.equal((await state()).fails, 2);
      // After two failures the wait is two minutes, not one.
      const failedAt = Date.now();
      const later = (ms) => {
        device.window.Date.now = () => failedAt + ms;
      };
      later(61_000);
      assert.deepEqual(await sync(device, 'open'), notDue);
      later(121_000);
      assert.equal((await sync(device, 'open')).error, 'network');
      assert.equal((await state()).fails, 3);
      // Back on line, its wait over: the change goes, and the count starts
      // again.
      offline = false;
      later(121_000 + 239_000);
      assert.deepEqual(await sync(device, 'change'), notDue);
      later(121_000 + 241_000);
      assert.equal((await sync(device, 'change')).wrote, true);
      assert.equal((await state()).fails, 0);
    });

test('when a sync is due', async () => {
  const {probe} = open(new FakeGitHub(), browser());
  const due = (state, reason, hash = 'h', now = 10_000_000) =>
    probe('isSyncDue')({claimedAt: 0, triedAt: 0, syncedAt: 0, hash: 'h',
      error: '', fails: 0, retryAt: 0, ...state}, reason, hash, now);
  const now = 10_000_000;
  // Opening a page: every five minutes, or a minute after a change.
  assert.equal(due({triedAt: now - 299_000}, 'open'), false);
  assert.equal(due({triedAt: now - 300_000}, 'open'), true);
  assert.equal(due({triedAt: now - 59_000}, 'open', 'new'), false);
  assert.equal(due({triedAt: now - 60_000}, 'open', 'new'), true);
  // A clock set back holds nothing up.
  assert.equal(due({triedAt: now + 5000}, 'open'), true);
  // A change: only when the list differs from the last sync's.
  assert.equal(due({triedAt: now}, 'change', 'h'), false);
  assert.equal(due({triedAt: now}, 'change', 'new'), true);
  // Waiting for the user, except when the user asks.
  for (const error of ['auth', 'permission', 'keyGone']) {
    assert.equal(due({error}, 'open', 'new'), false, error);
    assert.equal(due({error}, 'change', 'new'), false, error);
    assert.equal(due({error}, 'now'), true, error);
  }
  // After a failure every sync but the user's own waits: a minute, then
  // twice as long each time, an hour at most.
  const failed = (fails, ago) =>
    ({error: 'network', fails, triedAt: now - ago});
  assert.equal(due(failed(1, 59_000), 'change', 'new'), false);
  assert.equal(due(failed(1, 60_000), 'change', 'new'), true);
  assert.equal(due(failed(1, 60_000), 'change', 'h'), false,
      'nothing here to send');
  assert.equal(due(failed(1, 60_000), 'open'), true);
  assert.equal(due(failed(3, 239_000), 'open', 'new'), false);
  assert.equal(due(failed(3, 240_000), 'open', 'new'), true);
  assert.equal(due(failed(40, 3_599_000), 'open'), false);
  assert.equal(due(failed(40, 3_600_000), 'open'), true);
  assert.equal(due(failed(40, 0), 'now'), true);
});

test('of two tabs, one syncs', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const one = open(github, device);
  const two = open(github, device);
  await seed(one, [{url: '/posts?tags=a'}]);
  await connect(one);
  const outcomes = await Promise.all([sync(one), sync(two)]);
  assert.deepEqual(outcomes.map((o) => o.state).sort(), ['skipped', 'synced']);
  assert.equal(outcomes.find((o) => o.state === 'skipped').why, 'busy');
  // A claim left by a tab that closed mid-sync lapses after two minutes.
  await one.probe('claimSync')(1, Date.now(), () => true);
  assert.deepEqual(await sync(two), {state: 'skipped', why: 'busy'});
  await one.probe('withStore')('settings', 'readwrite', async (store) => {
    const row = await one.probe('requestToPromise')(store.get('sync:1'));
    row.value.claimedAt = Date.now() - 120_000;
    await one.probe('requestToPromise')(store.put(row));
  });
  assert.equal((await sync(two)).state, 'synced');
});

test('sync stays off for accounts it was not turned on for', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const one = open(github, device);
  await seed(one, [{url: '/posts?tags=a'}]);
  await one.probe('withStore')('pages', 'readwrite', (store) =>
    one.probe('requestToPromise')(store.put({id: 'other-1', userId: 2,
      url: `${SITE}/posts?tags=secret`, title: 'S', memo: '', type: 'search',
      sortOrder: 0, pinned: false, createdAt: 1, updatedAt: 1,
      deletedAt: null})));
  const key = await connect(one, [1]);
  assert.deepEqual(await sync(one, 'now', {id: 2, name: 'alt'}),
      {state: 'off'});
  await sync(one);
  // Account 1's file holds account 1's pages only; no file for account 2.
  const file = await fileOf(github, one.probe, key);
  assert.deepEqual(file.pages.map((p) => p.url), [`${SITE}/posts?tags=a`]);
  assert.equal(await fileOf(github, one.probe, key, 2), null);
  // A page of account 2 sends nothing.
  const alt = open(github, device, {userId: 2, userName: 'alt'});
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(alt.gmRequests.length, 0);
  // No connection at all: nothing either.
  const fresh = open(github, browser());
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(fresh.gmRequests.length, 0);
});

test('a page syncs as it opens, and again after the list changes',
    async () => {
      const github = new FakeGitHub();
      const device = browser();
      const setup = open(github, device);
      await seed(setup, [{url: '/posts?tags=a'}]);
      const key = await connect(setup);
      // Timers shortened: the five-second quiet becomes 50 ms.
      const page = open(github, device, {before(window) {
        const setTimeout = window.setTimeout.bind(window);
        window.setTimeout = (fn, ms, ...rest) =>
          setTimeout(fn, Math.min(ms, 50), ...rest);
      }});
      await waitFor(async () => (await fileOf(github, page.probe, key)) !==
        null);
      await page.probe('savePage')(1, {url: `${SITE}/posts?tags=b`,
        title: 'B'});
      await waitFor(async () => (await fileOf(github, page.probe, key))
          ?.pages.length === 2);
      // The sync's own writes start no other.
      const sent = page.gmRequests.length;
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.equal(page.gmRequests.length, sent);
    });

/** A page whose timers all fire within 50 ms (the five-second quiet too). */
function quickPage(github, device) {
  return open(github, device, {before(window) {
    const setTimeout = window.setTimeout.bind(window);
    window.setTimeout = (fn, ms, ...rest) =>
      setTimeout(fn, Math.min(ms, 50), ...rest);
  }});
}

test('an upload that keeps failing is tried once, then waits', async () => {
  const github = new FakeGitHub();
  let failing = false;
  const handle = (request) => {
    if (failing && request.method === 'PATCH') {
      github.seen.push(request);
      return {status: 500, body: {message: 'Server Error'}, headers: {}};
    }
    return github.handle(request);
  };
  const device = browser();
  const setup = open({handle}, device);
  await seed(setup, [{url: '/posts?tags=a'}]);
  const key = await connect(setup);
  const page = quickPage({handle}, device);
  await waitFor(async () => (await fileOf(github, page.probe, key)) !== null);
  failing = true;
  await page.probe('savePage')(1, {url: `${SITE}/posts?tags=b`, title: 'B'});
  const fails = async () =>
    plain(await page.probe('readSyncState')(1)).fails;
  await waitFor(async () => (await fails()) === 1);
  // A failed sync used to start the next by itself, every few seconds for
  // as long as GitHub kept failing: its own merge and purge wrote to the
  // list, and a write is what a sync waits for.
  const sent = page.gmRequests.length;
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(page.gmRequests.length, sent, 'nothing more while it waits');
  assert.equal(await fails(), 1);
});

test('a failed upload is tried again by the page once its wait is over',
    async () => {
      const github = new FakeGitHub();
      const device = browser();
      let page = null;
      let failing = false;
      const handle = (request) => {
        if (failing && request.method === 'PATCH') {
          // One failure, and the minute's wait gone by the time the page
          // has heard of it.
          failing = false;
          const now = Date.now();
          page.window.Date.now = () => now + 61_000;
          return {status: 500, body: {message: 'Server Error'}, headers: {}};
        }
        return github.handle(request);
      };
      const setup = open({handle}, device);
      await seed(setup, [{url: '/posts?tags=a'}]);
      const key = await connect(setup);
      page = quickPage({handle}, device);
      await waitFor(async () =>
        (await fileOf(github, page.probe, key)) !== null);
      failing = true;
      await page.probe('savePage')(1, {url: `${SITE}/posts?tags=b`,
        title: 'B'});
      await waitFor(async () => (await fileOf(github, page.probe, key))
          ?.pages.length === 2);
      assert.equal(plain(await page.probe('readSyncState')(1)).fails, 0);
    });

test('a sync that finds nothing new here tells nobody the list changed',
    async () => {
      const github = new FakeGitHub();
      const one = open(github, browser());
      const two = open(github, browser());
      await seed(one, [{url: '/posts?tags=a'},
        {url: '/posts?tags=gone', deletedAt: Date.now() - 1000}]);
      await connect(one);
      await sync(one);
      await connect(two);
      await sync(two);
      let calls = 0;
      one.probe('pageWriteListeners').add(() => calls++);
      // Another device wrote the file again (so it is downloaded and
      // merged), with nothing this device lacks.
      await two.probe('savePage')(1, {url: `${SITE}/posts?tags=b`,
        title: 'B'});
      await sync(two);
      await sync(one);
      assert.equal(calls, 1, 'the page it took in');
      // The file as new again (another ETag), with nothing in it this
      // device lacks: downloaded and merged, and nothing written here.
      for (const gist of github.gists.values()) gist.revision++;
      assert.equal((await sync(one)).wrote, false);
      assert.equal(calls, 1, 'merging and purging wrote nothing');
    });

test('writes to the pages store, and only those, call the listeners',
    async () => {
      const {probe} = open(new FakeGitHub(), browser());
      let calls = 0;
      probe('pageWriteListeners').add(() => calls++);
      await probe('savePage')(1, {url: `${SITE}/posts?tags=a`, title: 'A'});
      assert.equal(calls, 1);
      await probe('listAllRecords')(1);
      await probe('withStore')('settings', 'readwrite', (store) =>
        probe('requestToPromise')(store.put({key: 'x', value: 1})));
      assert.equal(calls, 1);
      await probe('withStore')('pages', 'readwrite', () => {
        throw new Error('rolled back');
      }).catch(() => {});
      assert.equal(calls, 1);
    });

test('a tab coming back into view, or out of the back-forward cache, syncs ' +
    'when one is due', async () => {
  const github = new FakeGitHub();
  const one = open(github, browser());
  await seed(one, [{url: '/posts?tags=a'}]);
  await connect(one);
  await sync(one);
  const stop = one.probe('startSync')(USER);
  const reads = () => github.seen.filter((r) => r.method === 'GET').length;
  const settled = async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return reads();
  };
  const start = await settled();
  const {document, window} = one.window;
  const shown = () => document.dispatchEvent(new window.Event('visibilitychange'));
  const restored = (persisted) => window.dispatchEvent(Object.defineProperty(
      new window.Event('pageshow'), 'persisted', {value: persisted}));
  // Synced a moment ago: nothing is due.
  shown();
  restored(true);
  assert.equal(await settled(), start);
  const longAgo = () => one.probe('withStore')('settings', 'readwrite',
      async (store) => {
        const row = await one.probe('requestToPromise')(store.get('sync:1'));
        row.value.triedAt = Date.now() - 300_000;
        await one.probe('requestToPromise')(store.put(row));
      });
  // A first load's pageshow is not a return.
  await longAgo();
  restored(false);
  assert.equal(await settled(), start);
  shown();
  const afterShown = await settled();
  assert.ok(afterShown > start, 'back in view: synced');
  await longAgo();
  restored(true);
  assert.ok(await settled() > afterShown, 'out of the cache: synced');
  // Stopped: no more.
  stop();
  await longAgo();
  const before = reads();
  shown();
  assert.equal(await settled(), before);
});
