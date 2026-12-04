/**
 * The Settings tab's sync row once sync is on (feature E, E.7): Sync now,
 * the last sync and the last error, turning sync off with or without the
 * Gists, starting afresh after the key Gist was deleted, and the stale
 * device's two choices. Plus the Backup wording in Export, Import and
 * Help. GitHub is test/fake-github.mjs.
 */
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {IDBFactory} from 'fake-indexeddb';
import {
  LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, plain, seed, settle, storedRecords, waitFor,
} from './harness.mjs';
import {FakeGitHub, TOKEN} from './fake-github.mjs';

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

async function open(github, device, options = {}) {
  const pfp = loadScript({
    url: `${SITE}/posts`,
    body: danbooruBody('<p>x</p>'),
    github: (request) => github.handle(request),
    fetch: async () => jsonResponse([]),
    ...device,
    ...options,
  });
  opened.push(pfp);
  await pageReady(pfp);
  return pfp;
}

/** A browser with sync on for account 1 (and `more`), its list synced. */
async function synced(github, device = browser(), pages = [
  {url: '/posts?tags=a'}], more = []) {
  const setup = await open(github, device);
  await seed(setup, pages);
  const result = plain(await setup.probe('connectAccount')(USER, TOKEN,
      () => false));
  assert.equal(result.ok, true);
  if (more.length) {
    const connection = JSON.parse(device.gmValues.get('syncConnection'));
    setup.probe('saveConnection')({...connection,
      accounts: [...connection.accounts, ...more]});
  }
  return {device, setup};
}

/** The list page with Help & Settings open on Settings. */
async function settingsOf(github, device, options = {}) {
  const pfp = await open(github, device, {url: LIST_URL,
    title: 'Page not found | Danbooru', body: danbooruBody(NOT_FOUND),
    ...options});
  await waitFor(() => pfp.$('.pfp-list'));
  pfp.$$('.pfp-subnav-action')
      .find((b) => b.textContent === 'Help & Settings').click();
  await waitFor(() => pfp.$('#pfp-tab-settings'));
  pfp.$('#pfp-tab-settings').click();
  await waitFor(() => pfp.$('.pfp-sync-setting .pfp-sync-buttons button'));
  return pfp;
}

const row = (pfp) => pfp.$('.pfp-sync-setting');
const rowButton = (pfp, name) => [...(row(pfp)?.querySelectorAll('button') ??
  [])].find((b) => b.textContent === name);
const dialogButton = (pfp, name) => [...(pfp.$('#pfp-dialog')
    ?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
const toast = (pfp) => pfp.$('.pfp-toast')?.textContent ?? '';
const connection = (device) => device.gmValues.has('syncConnection') ?
  JSON.parse(device.gmValues.get('syncConnection')) : null;

// --------------------------------------------------------------------------
// Sync now, the last sync and errors

test('Sync now syncs, says what changed, and the row shows the new time',
    async () => {
      const github = new FakeGitHub();
      const {device, setup} = await synced(github);
      await setup.probe('finishSync')(1, {syncedAt: Date.UTC(2026, 0, 2)});
      const pfp = await settingsOf(github, device);
      assert.match(row(pfp).textContent, /Last synced /);
      const names = [...row(pfp).querySelectorAll('button')]
          .map((b) => b.textContent);
      assert.deepEqual(names, ['Sync now', 'Turn off…']);
      const before = github.seen.length;
      rowButton(pfp, 'Sync now').click();
      assert.equal(rowButton(pfp, 'Sync now')?.disabled ?? true, true);
      await waitFor(() => /Synced: nothing changed here\./.test(toast(pfp)));
      assert.ok(github.seen.length > before);
      await waitFor(() => rowButton(pfp, 'Sync now')?.disabled === false);
      const state = plain(await pfp.probe('readSyncState')(1));
      assert.ok(state.syncedAt > Date.UTC(2026, 0, 2));
    });

test('the last error is shown with what to do, and Sync now clears it',
    async () => {
      const github = new FakeGitHub();
      const {device, setup} = await synced(github);
      await setup.probe('finishSync')(1, {error: 'server'});
      const pfp = await settingsOf(github, device);
      assert.match(row(pfp).querySelector('.pfp-sync-warning').textContent,
          /GitHub had trouble answering/);
      rowButton(pfp, 'Sync now').click();
      await waitFor(() => /Synced/.test(toast(pfp)));
      await waitFor(() => !row(pfp).querySelector('.pfp-sync-warning'));
      // A failure says so in a toast, and the row says why.
      github.failNext(500);
      rowButton(pfp, 'Sync now').click();
      await waitFor(() => /Sync failed/.test(toast(pfp)));
      await waitFor(() => row(pfp).querySelector('.pfp-sync-warning'));
    });

test('what a sync the user asked for did, in words', async () => {
  const pfp = await open(new FakeGitHub(), browser());
  const say = (outcome) => pfp.probe('outcomeText')(outcome);
  assert.equal(say({state: 'synced', wrote: true, counts: {added: 2,
    updated: 0, removed: 1}}), 'Synced: 2 added, 1 removed here.');
  assert.equal(say({state: 'synced', wrote: false, counts: {}}),
      'Synced: nothing changed here.');
  assert.match(say({state: 'skipped', why: 'busy'}), /Another tab/);
  assert.equal(say({state: 'off'}), 'Sync is off.');
  assert.equal(say({state: 'failed', error: 'server'}), null);
});

test('a refused token or a missing permission offers connecting again',
    async () => {
      for (const error of ['auth', 'permission']) {
        const github = new FakeGitHub();
        const {device, setup} = await synced(github);
        await setup.probe('finishSync')(1, {error});
        const pfp = await settingsOf(github, device);
        assert.ok(rowButton(pfp, 'Connect again…'), error);
        assert.ok(rowButton(pfp, 'Sync now'), error);
      }
    });

// --------------------------------------------------------------------------
// Turning off

async function turnOffWindow(pfp) {
  rowButton(pfp, 'Turn off…').click();
  await waitFor(() => dialogButton(pfp, 'Turn off'));
  assert.equal(pfp.$('.pfp-settings'), null, 'Help & Settings gave way');
  // Not the "Also delete" box, where a Space would tick it (R49).
  assert.equal(pfp.document.activeElement, dialogButton(pfp, 'Turn off'));
}

test('turning off keeps the Gists and the list, forgets the token and the ' +
    'key, and sends nothing more', async () => {
  const github = new FakeGitHub();
  const {device} = await synced(github);
  const pfp = await settingsOf(github, device);
  await turnOffWindow(pfp);
  const link = pfp.$('#pfp-dialog a');
  assert.equal(link.href, 'https://github.com/settings/applications');
  assert.equal(link.target, '_blank');
  dialogButton(pfp, 'Turn off').click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  assert.equal(toast(pfp), 'Sync is off.');
  assert.equal(connection(device), null);
  assert.equal(device.gmValues.has('syncKey'), false);
  assert.equal(github.gists.size, 2);
  assert.equal((await storedRecords(pfp)).length, 1);
  assert.deepEqual(plain(await pfp.probe('readSyncState')(1)).syncedAt, 0);
  const sent = github.seen.length;
  assert.deepEqual(plain(await pfp.probe('syncAccount')(USER, 'now')),
      {state: 'off'});
  await pfp.probe('savePage')(1, {url: `${SITE}/posts?tags=new`,
    title: 'New'});
  await settle(20);
  assert.equal(github.seen.length, sent);
});

test('turning off one account leaves the browser\'s others syncing',
    async () => {
      const github = new FakeGitHub();
      const {device} = await synced(github, browser(), [{url: '/posts?tags=a'}],
          [2]);
      const pfp = await settingsOf(github, device);
      await turnOffWindow(pfp);
      assert.match(pfp.$('#pfp-dialog').textContent,
          /1 other Danbooru account on this browser keeps syncing/);
      dialogButton(pfp, 'Turn off').click();
      await waitFor(() => pfp.$('#pfp-dialog') === null);
      assert.deepEqual(connection(device).accounts, [2]);
      assert.equal(device.gmValues.has('syncKey'), true);
    });

test('turning off and deleting the Gists: both go, and the browser forgets ' +
    'the connection for every account', async () => {
  const github = new FakeGitHub();
  const {device} = await synced(github, browser(), [{url: '/posts?tags=a'}],
      [2]);
  const pfp = await settingsOf(github, device);
  await turnOffWindow(pfp);
  const box = pfp.$('#pfp-dialog input[name=deleteGists]');
  box.checked = true;
  box.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
  const go = dialogButton(pfp, 'Turn off and delete');
  assert.equal(go.className, 'button-danger');
  go.click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  assert.equal(toast(pfp), 'Sync is off, and the Gists were deleted.');
  assert.equal(github.gists.size, 0);
  assert.equal(connection(device), null);
  assert.equal(device.gmValues.has('syncKey'), false);
  assert.equal((await storedRecords(pfp)).length, 1, 'the list stays');
});

test('deleting the Gists takes the data Gist the key names, even one ' +
    'another device made again', async () => {
  const github = new FakeGitHub();
  const a = browser();
  const {setup} = await synced(github, a);
  const b = browser();
  const second = await open(github, b);
  await second.probe('connectAccount')(USER, TOKEN, () => false);
  const old = JSON.parse(a.gmValues.get('syncKey'));
  github.gists.delete(old.dataGistId);
  assert.equal(plain(await second.probe('syncAccount')(USER, 'now')).state,
      'synced');
  assert.equal(github.gists.size, 2, 'B made the data Gist again');
  await setup.probe('turnOffSync')(USER, {deleteGists: true});
  assert.equal(github.gists.size, 0);
});

test('a delete GitHub refuses changes nothing here and says so', async () => {
  const github = new FakeGitHub();
  const {device} = await synced(github);
  const before = connection(device);
  const pfp = await settingsOf(github, device);
  await turnOffWindow(pfp);
  const box = pfp.$('#pfp-dialog input[name=deleteGists]');
  box.checked = true;
  box.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
  const handle = github.handle;
  github.handle = (request) => request.method === 'DELETE' ?
    {status: 502, body: {}} : handle(request);
  dialogButton(pfp, 'Turn off and delete').click();
  const error = () => pfp.$('#pfp-dialog .pfp-field-error');
  await waitFor(() => error() && !error().hidden);
  assert.match(error().textContent,
      /GitHub had trouble answering.*Sync is still on\./);
  assert.deepEqual(connection(device), before);
  assert.equal(device.gmValues.has('syncKey'), true);
  assert.equal(dialogButton(pfp, 'Turn off and delete').disabled, false);
});

// --------------------------------------------------------------------------
// The key Gist deleted

test('the key Gist deleted: Start afresh makes a new pair from the list ' +
    'here, and another device joins it', async () => {
  const github = new FakeGitHub();
  const a = browser();
  const {setup} = await synced(github, a);
  const b = browser();
  const second = await open(github, b);
  await second.probe('connectAccount')(USER, TOKEN, () => false);
  const old = JSON.parse(a.gmValues.get('syncKey'));
  github.gists.delete(old.keyGistId);
  assert.equal(plain(await setup.probe('syncAccount')(USER, 'now')).error,
      'keyGone');
  const pfp = await settingsOf(github, a);
  assert.match(row(pfp).textContent,
      /key Gist, which holds the key .+, was deleted.*Start afresh makes a new key/);
  assert.equal(rowButton(pfp, 'Sync now'), undefined);
  rowButton(pfp, 'Start afresh').click();
  await waitFor(() => /Synced/.test(toast(pfp)));
  const fresh = JSON.parse(a.gmValues.get('syncKey'));
  assert.notEqual(fresh.keyGistId, old.keyGistId);
  assert.equal(github.gists.has(old.dataGistId), false, 'the old list went');
  assert.equal(github.gists.size, 2);
  assert.equal(plain(await pfp.probe('readSyncState')(1)).error, '');
  // The other device: key gone, then it joins the new pair.
  assert.equal(plain(await second.probe('syncAccount')(USER, 'now')).error,
      'keyGone');
  const joined = plain(await second.probe('startAfreshFor')(USER));
  assert.equal(joined.state, 'synced');
  assert.equal(JSON.parse(b.gmValues.get('syncKey')).keyGistId,
      fresh.keyGistId);
  assert.equal(github.gists.size, 2);
});

test('Start afresh with the key Gist there after all only syncs',
    async () => {
      const github = new FakeGitHub();
      const {device, setup} = await synced(github);
      const key = JSON.parse(device.gmValues.get('syncKey'));
      const outcome = plain(await setup.probe('startAfreshFor')(USER));
      assert.equal(outcome.state, 'synced');
      assert.ok(github.gists.has(key.dataGistId));
      assert.equal(JSON.parse(device.gmValues.get('syncKey')).keyGistId,
          key.keyGistId);
    });

// --------------------------------------------------------------------------
// A device away over a year

test('a stale device: the row explains both choices, and Follow the ' +
    'synced list removes what the file lost', async () => {
  const github = new FakeGitHub();
  const old = Date.now() - 500 * DAY;
  const {device, setup} = await synced(github, browser(), [
    {url: '/posts?tags=p1', createdAt: old, updatedAt: old},
    {url: '/posts?tags=p2', createdAt: old, updatedAt: old}]);
  // Another device removed p2 long ago, its tombstone purged.
  const key = JSON.parse(device.gmValues.get('syncKey'));
  const name = await setup.probe('dataFileName')(key, 1);
  const gist = github.gists.get(key.dataGistId);
  const file = JSON.parse(await setup.probe('unseal')(key, 1,
      gist.files.get(name)));
  file.pages = file.pages.filter((p) => !p.url.endsWith('p2'));
  gist.files.set(name, await setup.probe('seal')(key, 1,
      JSON.stringify(file)));
  gist.revision++;
  await setup.probe('finishSync')(1, {syncedAt: Date.now() - 400 * DAY});
  assert.equal(plain(await setup.probe('syncAccount')(USER, 'now')).error,
      'stale');
  const pfp = await settingsOf(github, device, {confirm: 'manual'});
  assert.match(row(pfp).textContent, /over a year ago/);
  assert.match(row(pfp).textContent, /Merge all: such pages come back/);
  assert.ok(rowButton(pfp, 'Merge all'));
  // It removes pages: it asks with how many, and does not look like
  // Merge all (final review R45).
  assert.equal(rowButton(pfp, 'Follow the synced list').className,
      'button-outline-danger');
  const question = async () => {
    rowButton(pfp, 'Follow the synced list').click();
    await waitFor(() => pfp.$('.pfp-confirm'));
    const form = pfp.$('.pfp-confirm');
    assert.equal(form.querySelector('.pfp-confirm-text').textContent,
        'Remove 1 saved page that the synced list lacks?');
    assert.match(form.querySelector('.pfp-confirm-detail').textContent,
        /^"[^"]+"\. They haven't changed here since this device last synced/);
    return [...form.querySelectorAll('.pfp-dialog-buttons button')];
  };
  const [, cancel] = await question();
  cancel.click();
  await waitFor(() => rowButton(pfp, 'Follow the synced list') &&
      !rowButton(pfp, 'Follow the synced list').disabled);
  assert.equal(plain(await pfp.probe('readSyncState')(1)).error, 'stale');
  assert.equal((await storedRecords(pfp)).filter((r) => !r.deletedAt).length,
      2, 'a no changes nothing');
  assert.equal(pfp.$('#pfp-toast'), null, 'and is no failure (P12)');
  const [yes] = await question();
  assert.equal(yes.textContent, 'Remove them');
  yes.click();
  await waitFor(() => /Synced: 1 removed here\./.test(toast(pfp)));
  const active = (await storedRecords(pfp)).filter((r) => !r.deletedAt)
      .map((r) => r.url.split('=')[1]);
  assert.deepEqual(active, ['p1']);
  await waitFor(() => rowButton(pfp, 'Sync now'));
});

test('a stale device that picks Merge all keeps everything', async () => {
  const github = new FakeGitHub();
  const {device, setup} = await synced(github);
  await setup.probe('finishSync')(1, {syncedAt: Date.now() - 400 * DAY});
  assert.equal(plain(await setup.probe('syncAccount')(USER, 'now')).error,
      'stale');
  const pfp = await settingsOf(github, device);
  rowButton(pfp, 'Merge all').click();
  await waitFor(() => /Synced/.test(toast(pfp)));
  assert.equal(plain(await pfp.probe('readSyncState')(1)).error, '');
});

// --------------------------------------------------------------------------
// Backup, by name

test('Export, Import and Help say Backup, and Help points to sync',
    async () => {
      const pfp = await open(new FakeGitHub(), browser(), {url: LIST_URL,
        title: 'Page not found | Danbooru', body: danbooruBody(NOT_FOUND)});
      await waitFor(() => pfp.$('.pfp-list'));
      pfp.$$('.pfp-subnav-action')
          .find((b) => b.textContent === 'Help & Settings').click();
      await waitFor(() => pfp.$('.pfp-help'));
      const help = pfp.$('.pfp-help').textContent;
      assert.doesNotMatch(help, /Sync \/ Backup/);
      assert.match(help, /Sync through GitHub \(Settings tab\)/);
      assert.match(help, /take a Backup now and then/);
      dialogButton(pfp, 'Close').click();
      pfp.$$('.pfp-subnav-action')
          .find((b) => b.textContent === 'Import').click();
      await waitFor(() => pfp.$('textarea[name=paste]'));
      const box = pfp.$('textarea[name=paste]');
      box.value = JSON.stringify({schema_version: 1,
        exported_at: new Date().toISOString(), user_id: 1,
        user_name: 'tester', kind: 'sync', pages: []});
      box.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
      await waitFor(() => pfp.$('.pfp-import-counts'));
      assert.match(pfp.$('.pfp-import-preview').textContent,
          /a Backup of this account/);
    });

// --------------------------------------------------------------------------
// Back to Settings (user request, 2026-12-04)

/** Help & Settings shows again on its Settings tab, the sync row focused. */
async function backInSettings(pfp, focused) {
  await waitFor(() => pfp.$('.pfp-dialog-heading')?.textContent ===
    'Help & Settings');
  assert.equal(pfp.$('#pfp-tab-settings').getAttribute('aria-selected'),
      'true');
  await waitFor(() => pfp.document.activeElement?.textContent === focused);
  assert.ok(row(pfp).contains(pfp.document.activeElement));
}

test('Cancel, Esc or the backdrop in a window the sync row opened goes back ' +
    'to Settings; Close at the end closes', async () => {
  const github = new FakeGitHub();
  const device = browser();
  // GitHub's 5 s between polls, made short.
  const pfp = await settingsOf(github, device, {before: (window) => {
    const real = window.setTimeout.bind(window);
    window.setTimeout = (fn, ms = 0, ...rest) =>
      real(fn, ms >= 5000 && ms <= 15000 ? 30 : ms, ...rest);
  }});
  const openSync = async () => {
    rowButton(pfp, 'Turn on…').click();
    await waitFor(() => pfp.$('.pfp-dialog-heading')?.textContent ===
      'Sync through GitHub');
  };
  await openSync();
  dialogButton(pfp, 'Cancel').click();
  await backInSettings(pfp, 'Turn on…');
  await openSync();
  dialogButton(pfp, 'Connect with GitHub').click();
  await waitFor(() => pfp.$('.pfp-sync-code'));
  pfp.$('#pfp-dialog form').dispatchEvent(new pfp.window.KeyboardEvent(
      'keydown', {key: 'Escape', bubbles: true}));
  await backInSettings(pfp, 'Turn on…');
  await openSync();
  const overlay = pfp.$('#pfp-dialog');
  overlay.dispatchEvent(new pfp.window.MouseEvent('pointerdown',
      {bubbles: true}));
  overlay.dispatchEvent(new pfp.window.MouseEvent('click', {bubbles: true}));
  await backInSettings(pfp, 'Turn on…');
  assert.equal(github.gists.size, 0, 'nothing was connected');
  // To the end: Close closes, Help & Settings stays shut.
  await openSync();
  github.polls = ['pending'];
  dialogButton(pfp, 'Connect with GitHub').click();
  await waitFor(() => /Sync is on/.test(pfp.$('.pfp-sync')?.textContent));
  dialogButton(pfp, 'Close').click();
  await settle(10);
  assert.equal(pfp.$('#pfp-dialog'), null);
});

test('Turn off… goes back to Settings on Cancel, and closes once sync is off',
    async () => {
      const github = new FakeGitHub();
      const {device} = await synced(github);
      const pfp = await settingsOf(github, device);
      rowButton(pfp, 'Turn off…').click();
      await waitFor(() => dialogButton(pfp, 'Turn off'));
      dialogButton(pfp, 'Cancel').click();
      await backInSettings(pfp, 'Sync now');
      assert.ok(connection(device), 'still on');
      rowButton(pfp, 'Turn off…').click();
      await waitFor(() => dialogButton(pfp, 'Turn off'));
      dialogButton(pfp, 'Turn off').click();
      await waitFor(() => toast(pfp) === 'Sync is off.');
      await settle(10);
      assert.equal(pfp.$('#pfp-dialog'), null);
    });

test('a sync window opened elsewhere, or closed by the page leaving, does ' +
    'not open Help & Settings', async () => {
  const github = new FakeGitHub();
  const pfp = await open(github, browser());
  pfp.probe('openSyncDialog')(USER);
  await waitFor(() => dialogButton(pfp, 'Cancel'));
  dialogButton(pfp, 'Cancel').click();
  await settle(10);
  assert.equal(pfp.$('#pfp-dialog'), null);
  const list = await settingsOf(github, browser());
  rowButton(list, 'Turn on…').click();
  await waitFor(() => dialogButton(list, 'Connect with GitHub'));
  list.window.dispatchEvent(new list.window.Event('pagehide'));
  await settle(10);
  assert.equal(list.$('#pfp-dialog'), null);
});

// --------------------------------------------------------------------------
// The final review's cases (R9, R17)

test('the published script turns sync off or deletes the Gists only on a ' +
    'real press', async () => {
  const github = new FakeGitHub();
  const {device} = await synced(github);
  const before = connection(device);
  const source = readFileSync(new URL(
      '../dist/PersonalFavoritePages.user.js', import.meta.url), 'utf8');
  const pfp = await settingsOf(github, device, {source});
  assert.equal(pfp.probe, undefined, 'the published bundle, no test hook');
  await turnOffWindow(pfp);
  const box = pfp.$('#pfp-dialog input[name=deleteGists]');
  box.checked = true;
  box.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
  const go = dialogButton(pfp, 'Turn off and delete');
  // Clicks a script made up (isTrusted false), as every click here is.
  go.click();
  go.dispatchEvent(new pfp.window.MouseEvent('click',
      {bubbles: true, cancelable: true}));
  await settle(50);
  assert.ok(pfp.$('#pfp-dialog'), 'the window is still open');
  assert.equal(go.disabled, false);
  assert.equal(github.gists.size, 2);
  assert.equal(github.seen.filter((r) => r.method === 'DELETE').length, 0);
  assert.deepEqual(connection(device), before);
  assert.equal(device.gmValues.has('syncKey'), true);
  // Without the Gists it is the same button: nothing either.
  box.checked = false;
  box.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
  dialogButton(pfp, 'Turn off').click();
  await settle(50);
  assert.deepEqual(connection(device), before);
});

test('Sync now while GitHub asks to wait says until when, not that ' +
    'another tab is syncing', async () => {
  const github = new FakeGitHub();
  const {device, setup} = await synced(github);
  const retryAt = Date.now() + 10 * 60 * 1000;
  await setup.probe('finishSync')(1, {error: 'rate', retryAt});
  const pfp = await settingsOf(github, device);
  const sent = github.seen.length;
  rowButton(pfp, 'Sync now').click();
  await waitFor(() => toast(pfp) !== '');
  assert.match(toast(pfp), /GitHub asks to wait until .+ before more requests/);
  assert.doesNotMatch(toast(pfp), /Another tab/);
  assert.equal(github.seen.length, sent, 'nothing was sent meanwhile');
  const say = (outcome) => pfp.probe('outcomeText')(outcome);
  assert.match(say({state: 'skipped', why: 'not due', retryAt}),
      /GitHub asks to wait until/);
  assert.match(say({state: 'skipped', why: 'busy'}), /Another tab/);
});

test('deleting the Gists takes the key Gist first; a data Gist GitHub ' +
    'would not delete goes at the next press', async () => {
  const github = new FakeGitHub();
  const {device} = await synced(github);
  const key = JSON.parse(device.gmValues.get('syncKey'));
  const pfp = await settingsOf(github, device);
  await turnOffWindow(pfp);
  const box = pfp.$('#pfp-dialog input[name=deleteGists]');
  box.checked = true;
  box.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
  const deletes = () => github.seen.filter((r) => r.method === 'DELETE')
      .map((r) => r.url.split('/').pop());
  // The second delete fails.
  const handle = github.handle;
  github.handle = (request) => request.method === 'DELETE' &&
      deletes().length === 1 ? (github.seen.push(request),
    {status: 502, body: {}}) : handle(request);
  dialogButton(pfp, 'Turn off and delete').click();
  const error = () => pfp.$('#pfp-dialog .pfp-field-error');
  await waitFor(() => error() && !error().hidden);
  assert.match(error().textContent, /Sync is still on\./);
  // The key Gist went first: no device can make a data Gist for it now.
  assert.deepEqual(deletes(), [key.keyGistId, key.dataGistId]);
  assert.deepEqual([...github.gists.keys()], [key.dataGistId]);
  assert.ok(connection(device), 'still connected');
  // Pressed again: the key is gone already, the data Gist goes.
  github.handle = handle;
  dialogButton(pfp, 'Turn off and delete').click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  assert.equal(github.gists.size, 0);
  assert.equal(connection(device), null);
  assert.equal(device.gmValues.has('syncKey'), false);
});
