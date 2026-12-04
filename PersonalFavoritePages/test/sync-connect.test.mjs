/**
 * Turning sync on (feature E, E.6): GitHub's device flow and a pasted
 * token, the window's three steps, what each failure leaves and says, a
 * second account on a connected browser, connecting again, the Settings
 * tab's sync row, the token's expiry notice and the Backup import's hint.
 * GitHub is test/fake-github.mjs; its device flow answers as E.0 found
 * GitHub's on PC and phone.
 */
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {
  LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, plain, press, seed, settle, waitFor,
} from './harness.mjs';
import {FakeGitHub, OWNER, OWNER_ID, TOKEN, USER_CODE} from
  './fake-github.mjs';

const opened = [];
after(async () => {
  await settle(20);
  for (const pfp of opened) pfp.close();
});

const USER = {id: 1, name: 'tester'};
const DAY = 24 * 60 * 60 * 1000;

/** A browser: its database and manager storage. */
function browser() {
  return {indexedDB: new IDBFactory(), gmValues: new Map()};
}

/**
 * A page of the browser; GitHub's waits of 5 to 15 s take a moment, and
 * every wait asked for is kept in `delays`.
 */
async function open(github, device, options = {}) {
  const delays = [];
  const pfp = loadScript({
    url: `${SITE}/posts`,
    body: danbooruBody('<p>x</p>'),
    github: (request) => github.handle(request),
    fetch: async () => jsonResponse([]),
    ...device,
    ...options,
    before: (window) => {
      const real = window.setTimeout.bind(window);
      window.setTimeout = (fn, ms = 0, ...rest) => {
        delays.push(ms);
        return real(fn, ms >= 5000 && ms <= 15000 ? 30 : ms, ...rest);
      };
    },
  });
  pfp.delays = delays;
  opened.push(pfp);
  await pageReady(pfp);
  return pfp;
}

const dialog = (pfp) => pfp.$('#pfp-dialog');
const text = (pfp) => dialog(pfp)?.querySelector('.pfp-sync')?.textContent;
const button = (pfp, name) => [...(dialog(pfp)?.querySelectorAll(
    'button, a') ?? [])].find((each) => each.textContent === name);
const click = async (pfp, name) => {
  await waitFor(() => button(pfp, name));
  button(pfp, name).click();
};
const shows = (pfp, pattern) => waitFor(() => pattern.test(text(pfp) ?? ''));
const connection = (device) => device.gmValues.has('syncConnection') ?
  JSON.parse(device.gmValues.get('syncConnection')) : null;
const leftNothing = (github, device) => {
  assert.equal(github.gists.size, 0, 'no Gist left');
  assert.equal(device.gmValues.has('syncConnection'), false);
  assert.equal(device.gmValues.has('syncKey'), false);
};

/** Types a token into the paste view and submits it. */
function pasteToken(pfp, token) {
  const input = dialog(pfp).querySelector('input[name=token]');
  input.value = token;
  button(pfp, 'Connect').click();
}

// --------------------------------------------------------------------------
// The device flow

test('the device flow asks with the client id alone, waits as GitHub ' +
    'says, and slows down on slow_down', async () => {
  const github = new FakeGitHub();
  const pfp = await open(github, browser());
  github.polls = ['pending', 'slow_down', 'pending'];
  const grant = plain(await pfp.probe('requestDeviceCode')());
  assert.equal(grant.userCode, USER_CODE);
  assert.equal(grant.page, 'https://github.com/login/device');
  assert.equal(grant.interval, 5);
  const token = await pfp.probe('waitForToken')(grant, () => false);
  assert.equal(token, TOKEN);
  assert.deepEqual(github.forms.map((f) => f.path), ['/login/device/code',
    ...Array(4).fill('/login/oauth/access_token')]);
  assert.deepEqual(github.forms[0].form,
      {client_id: 'Ov23li2cAXb9MJ4xGiwu', scope: 'gist'});
  assert.deepEqual(github.forms[1].form, {client_id: 'Ov23li2cAXb9MJ4xGiwu',
    device_code: 'device-code-1',
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code'});
  // 5 s, 5 s, then slower: GitHub's 10, then 10 again.
  const waits = pfp.delays.filter((ms) => ms >= 5000 && ms <= 15000);
  assert.deepEqual(waits, [5000, 5000, 10000, 10000]);
  // No secret, no cookie, no token sent to github.com.
  for (const request of github.seen) {
    assert.equal(request.anonymous, true);
    assert.equal(request.headers.Authorization, undefined);
    assert.doesNotMatch(request.data ?? '', /secret/);
  }
});

test('a declined code, an expired one and a closed window each end the ' +
    'wait with their own reason', async () => {
  const github = new FakeGitHub();
  const pfp = await open(github, browser());
  const end = async (polls, cancelled = () => false) => {
    github.polls = polls;
    const grant = await pfp.probe('requestDeviceCode')();
    return pfp.probe('waitForToken')(grant, cancelled).then(
        () => 'token', (err) => err.end ?? err.failure);
  };
  assert.equal(await end(['pending', 'denied']), 'denied');
  assert.equal(await end(['expired']), 'expired');
  const before = github.forms.length;
  assert.equal(await end(['pending'], () => true), 'cancelled');
  // Closed before the first ask: only the code was asked for.
  assert.equal(github.forms.length, before + 1);
  // Past the code's life: no more asks.
  github.polls = ['pending'];
  const grant = plain(await pfp.probe('requestDeviceCode')());
  const late = await pfp.probe('waitForToken')(
      {...grant, expiresAt: Date.now() - 1}, () => false).catch((e) => e.end);
  assert.equal(late, 'expired');
  // An answer GitHub does not document is refused.
  github.polls = [];
  github.failNext(200, {}, {error: 'unsupported_grant_type'});
  const odd = await pfp.probe('waitForToken')(grant, () => false)
      .catch((e) => e.failure);
  assert.equal(odd, 'invalid');
});

test('a code that is not shaped like GitHub\'s is refused', async () => {
  const github = new FakeGitHub();
  const pfp = await open(github, browser());
  github.failNext(200, {}, {device_code: 'x', user_code: '<b>hi</b>'});
  const failure = await pfp.probe('requestDeviceCode')()
      .catch((e) => e.failure);
  assert.equal(failure, 'invalid');
});

// --------------------------------------------------------------------------
// Checking a token

test('a token is checked on GitHub: its login, its expiry, and a classic ' +
    'token\'s gist scope', async () => {
  const github = new FakeGitHub();
  const pfp = await open(github, browser());
  const expiryOf = pfp.probe('expiryOf');
  assert.equal(expiryOf('2026-12-10 15:51:32 UTC'),
      Date.parse('2026-12-10T15:51:32Z'));
  assert.equal(expiryOf(undefined), 0);
  assert.equal(expiryOf('next week'), 0);
  const read = (token = TOKEN) => pfp.probe('readGitHubUser')(token)
      .then(plain, (e) => ({failure: e.failure, ...plain(e.extra)}));
  // A fine-grained token: no scopes header, an expiry.
  github.userHeaders = {
    'GitHub-Authentication-Token-Expiration': '2026-12-10 15:51:32 UTC'};
  assert.deepEqual(await read(), {login: OWNER, gitHubId: OWNER_ID,
    expiresAt: Date.parse('2026-12-10T15:51:32Z')});
  // A classic token with the scope among others, never expiring.
  github.userHeaders = {'X-OAuth-Scopes': 'repo, gist'};
  assert.deepEqual(await read(),
      {login: OWNER, gitHubId: OWNER_ID, expiresAt: 0});
  // A classic token without it.
  github.userHeaders = {'X-OAuth-Scopes': 'repo, read:user'};
  assert.deepEqual(await read(), {failure: 'permission', permission: 'gist'});
  github.userHeaders = {'X-OAuth-Scopes': ''};
  assert.equal((await read()).failure, 'permission');
  // A revoked one.
  assert.equal((await read('ghp_revoked')).failure, 'auth');
  // An answer that does not say which account: its Gists could not be
  // told from anyone's.
  github.userHeaders = {};
  github.failNext(200, {}, {login: OWNER});
  assert.equal((await read()).failure, 'invalid');
});

test('only text shaped like a token is taken', async () => {
  const pfp = await open(new FakeGitHub(), browser());
  const shaped = pfp.probe('isTokenShaped');
  assert.equal(shaped('github_pat_11ABCDEFG0123456789_abcdef'), true);
  assert.equal(shaped('ghp_0123456789abcdefghij'), true);
  assert.equal(shaped('ghp 0123'), false);
  assert.equal(shaped('ghp_x\r\nX-Evil: 1'), false);
  assert.equal(shaped(''), false);
});

// --------------------------------------------------------------------------
// The window

test('Connect with GitHub: the code, then the first sync and what it did',
    async () => {
      const github = new FakeGitHub();
      const device = browser();
      const pfp = await open(github, device);
      await seed(pfp, [{url: '/posts?tags=a'}, {url: '/posts?tags=b'}]);
      github.polls = ['pending'];
      pfp.probe('openSyncDialog')(USER);
      await shows(pfp, /Two secret Gists are made in your GitHub account/);
      assert.equal(pfp.$('.pfp-dialog-heading').textContent,
          'Sync through GitHub');
      // Only the code step's Open GitHub glows (user request, 2026-12-04).
      assert.equal(pfp.$$('#pfp-dialog .pfp-sync-next').length, 0);
      await click(pfp, 'Connect with GitHub');
      await waitFor(() => pfp.$('.pfp-sync-code'));
      assert.equal(pfp.$('.pfp-sync-code').textContent, USER_CODE);
      const link = button(pfp, 'Open GitHub');
      assert.equal(link.href, 'https://github.com/login/device');
      assert.equal(link.target, '_blank');
      assert.match(link.rel, /noopener/);
      assert.deepEqual(pfp.$$('#pfp-dialog .pfp-sync-next')
          .map((b) => b.textContent), ['Open GitHub']);
      // Open GitHub takes the code along, stops glowing, and the code
      // stays shown for typing.
      link.addEventListener('click', (event) => event.preventDefault());
      link.click();
      await waitFor(() => pfp.clipboard.text === USER_CODE);
      assert.equal(pfp.$('#pfp-toast').textContent, 'Code copied');
      assert.equal(pfp.$$('#pfp-dialog .pfp-sync-next').length, 0);
      assert.equal(pfp.$('.pfp-sync-code').textContent, USER_CODE);
      pfp.clipboard.text = '';
      button(pfp, 'Copy code').click();
      await waitFor(() => pfp.clipboard.text === USER_CODE);
      await shows(pfp, /Sync is on: 2 saved pages synced\./);
      assert.match(text(pfp), /other devices/);
      assert.ok(button(pfp, 'Close'), 'Cancel becomes Close');
      const saved = connection(device);
      assert.deepEqual(saved, {token: TOKEN, accounts: [1], login: OWNER,
        gitHubId: OWNER_ID, expiresAt: 0});
      assert.equal(github.gists.size, 2);
      const state = plain(await pfp.probe('readSyncState')(1));
      assert.ok(state.syncedAt > 0);
      // Nothing about the token on the page.
      assert.doesNotMatch(pfp.document.body.innerHTML, /gho_/);
      assert.ok(!pfp.warnings.some((w) => w.includes(TOKEN)));
    });

test('a second device finds the list and says what it added', async () => {
  const github = new FakeGitHub();
  const a = browser();
  const first = await open(github, a);
  await seed(first, [{url: '/posts?tags=a'}, {url: '/posts?tags=b'}]);
  const done = plain(await first.probe('connectAccount')(USER, TOKEN,
      () => false));
  assert.deepEqual({...done, counts: undefined},
      {ok: true, made: true, counts: undefined, saved: 2});
  const b = browser();
  const second = await open(github, b);
  await seed(second, [{url: '/posts?tags=c', id: 'device-b-0001'}]);
  second.probe('openSyncDialog')(USER);
  await click(second, 'Connect with GitHub');
  await shows(second,
      /your synced list was found, and 2 saved pages added here \(3 saved pages/);
  assert.equal(github.gists.size, 2, 'no second pair');
});

test('declined on GitHub: nothing connected, and Try again asks for a ' +
    'new code', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const pfp = await open(github, device);
  github.polls = ['pending', 'denied'];
  pfp.probe('openSyncDialog')(USER);
  await click(pfp, 'Connect with GitHub');
  await shows(pfp, /You declined on GitHub\. Nothing was connected\./);
  leftNothing(github, device);
  const asked = github.forms.filter((f) => f.path === '/login/device/code');
  await click(pfp, 'Try again');
  await waitFor(() => pfp.$('.pfp-sync-code'));
  assert.equal(github.forms.filter((f) => f.path === '/login/device/code')
      .length, asked.length + 1);
});

test('an expired code offers a new one', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const pfp = await open(github, device);
  github.polls = ['expired'];
  pfp.probe('openSyncDialog')(USER);
  await click(pfp, 'Connect with GitHub');
  await shows(pfp, /The code expired before it was approved\./);
  assert.ok(button(pfp, 'Get a new code'));
  leftNothing(github, device);
});

test('closing the window while it waits stops asking GitHub', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const pfp = await open(github, device);
  github.polls = Array(1000).fill('pending');
  pfp.probe('openSyncDialog')(USER);
  await click(pfp, 'Connect with GitHub');
  await waitFor(() => github.forms.length >= 3);
  button(pfp, 'Cancel').click();
  assert.equal(dialog(pfp), null);
  await settle(20);
  const asked = github.forms.length;
  await settle(20);
  assert.ok(github.forms.length <= asked + 1);
  leftNothing(github, device);
});

test('closing the window during the first sync leaves no token, key or ' +
    'Gist behind', async () => {
  const github = new FakeGitHub();
  const device = browser();
  let pfp;
  let made = 0;
  const handle = github.handle;
  github.handle = (request) => {
    const answer = handle(request);
    if (request.method === 'POST' && request.url.endsWith('/gists')) made++;
    // Both Gists are made: close as the sync reads them.
    if (made === 2 && request.method === 'GET' && dialog(pfp)) {
      button(pfp, 'Cancel').click();
    }
    return answer;
  };
  pfp = await open(github, device);
  await seed(pfp, [{url: '/posts?tags=a'}]);
  pfp.probe('openSyncDialog')(USER);
  await click(pfp, 'Connect with GitHub');
  await waitFor(() => made === 2 && dialog(pfp) === null);
  await waitFor(() => github.gists.size === 0);
  leftNothing(github, device);
  assert.deepEqual(plain(await pfp.probe('readSyncState')(1)).syncedAt, 0);
  // The page's own list is as it was.
  assert.equal((await pfp.probe('listPages')(1)).length, 1);
});

test('closing the window once the connection is saved undoes it too',
    async () => {
      const github = new FakeGitHub();
      const device = browser();
      let pfp;
      const handle = github.handle;
      github.handle = (request) => {
        // The first sync is under way: the connection is saved.
        if (device.gmValues.has('syncConnection') && dialog(pfp)) {
          button(pfp, 'Cancel').click();
        }
        return handle(request);
      };
      pfp = await open(github, device);
      await seed(pfp, [{url: '/posts?tags=a'}]);
      pfp.probe('openSyncDialog')(USER);
      await click(pfp, 'Use a token instead');
      await waitFor(() => dialog(pfp).querySelector('input[name=token]'));
      pasteToken(pfp, TOKEN);
      await waitFor(() => dialog(pfp) === null);
      await waitFor(() => github.gists.size === 0 &&
        !device.gmValues.has('syncConnection'));
      leftNothing(github, device);
      assert.equal(plain(await pfp.probe('readSyncState')(1)).syncedAt, 0);
    });

test('a pasted token: shape checked here, then on GitHub, with the next ' +
    'step for each failure', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const pfp = await open(github, device);
  pfp.probe('openSyncDialog')(USER);
  await click(pfp, 'Use a token instead');
  await waitFor(() => dialog(pfp).querySelector('input[name=token]'));
  const input = dialog(pfp).querySelector('input[name=token]');
  assert.equal(input.type, 'password');
  const links = [...dialog(pfp).querySelectorAll('.pfp-sync-links a')];
  assert.match(links[0].href,
      /^https:\/\/github\.com\/settings\/personal-access-tokens\/new\?.*gists=write/);
  assert.match(links[1].href,
      /^https:\/\/github\.com\/settings\/tokens\/new\?scopes=gist/);
  const error = () => dialog(pfp).querySelector('.pfp-field-error');
  // Not a token: said here, nothing sent.
  pasteToken(pfp, 'not a token');
  assert.equal(error().hidden, false);
  assert.equal(github.seen.length, 0);
  // A refused one: back to the token, with why. Just pasted, it was
  // most likely copied short, not revoked (R51).
  pasteToken(pfp, 'ghp_revokedtoken');
  await shows(pfp, /GitHub did not accept this token\. If you pasted it, /);
  await click(pfp, 'Try again');
  await waitFor(() => error() && !error().hidden);
  assert.match(error().textContent, /did not accept/);
  // A classic token without the gist scope.
  github.userHeaders = {'X-OAuth-Scopes': 'repo'};
  pasteToken(pfp, TOKEN);
  await shows(pfp, /lacks the "gist" scope/);
  leftNothing(github, device);
  await click(pfp, 'Try again');
  await waitFor(() => dialog(pfp).querySelector('input[name=token]'));
  // The right one, Enter to send.
  github.userHeaders = {
    'X-OAuth-Scopes': 'gist',
    'GitHub-Authentication-Token-Expiration': '2027-01-01 00:00:00 UTC'};
  const box = dialog(pfp).querySelector('input[name=token]');
  box.value = TOKEN;
  box.dispatchEvent(new pfp.window.KeyboardEvent('keydown',
      {key: 'Enter', bubbles: true, cancelable: true}));
  await shows(pfp, /Sync is on/);
  assert.equal(connection(device).expiresAt, Date.parse('2027-01-01T00:00:00Z'));
});

test('a failure on GitHub\'s side says so and can be tried again; nothing ' +
    'is left', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const pfp = await open(github, device);
  pfp.probe('openSyncDialog')(USER);
  // The code request fails: GitHub's trouble.
  github.failNext(502);
  await click(pfp, 'Connect with GitHub');
  await shows(pfp, /GitHub had trouble answering/);
  // The code, then the first sync's key read is rate limited.
  await click(pfp, 'Try again');
  await waitFor(() => pfp.$('.pfp-sync-code'));
  const reset = Math.floor(Date.now() / 1000) + 600;
  const handle = github.handle;
  let failed = false;
  github.handle = (request) => {
    if (!failed && request.url.endsWith('/user')) {
      failed = true;
      return {status: 403, body: {message: 'API rate limit exceeded'},
        headers: {'X-RateLimit-Remaining': '0',
          'X-RateLimit-Reset': String(reset)}};
    }
    return handle(request);
  };
  await shows(pfp, /GitHub asks to wait until .+ before more requests/);
  leftNothing(github, device);
});

test('a browser connected for one account turns sync on for another with ' +
    'one press, in the same Gists', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const one = await open(github, device);
  await seed(one, [{url: '/posts?tags=a'}]);
  await one.probe('connectAccount')(USER, TOKEN, () => false);
  const two = await open(github, device, {userId: 2, userName: 'other'});
  await seed(two, [{url: '/posts?tags=b', userId: 2, id: 'other-0001'}]);
  two.probe('openSyncDialog')({id: 2, name: 'other'});
  await shows(two, new RegExp(
      `syncs through GitHub \\(${OWNER}\\) for another Danbooru account`));
  const before = github.seen.length;
  await click(two, 'Turn on');
  await shows(two, /Sync is on/);
  assert.deepEqual(connection(device).accounts, [1, 2]);
  assert.equal(github.gists.size, 2);
  assert.equal(github.forms.length, 0, 'no device flow');
  assert.ok(!github.seen.slice(before).some((r) => r.url.endsWith('/user')));
  // Two files in the data Gist, one per account.
  const key = JSON.parse(device.gmValues.get('syncKey'));
  const names = [...github.gists.get(key.dataGistId).files.keys()];
  assert.equal(names.filter((n) => /^pfp-[0-9a-f]{32}\.json$/.test(n))
      .length, 2);
  // Already on: the window does not open again.
  button(two, 'Close').click();
  two.probe('openSyncDialog')({id: 2, name: 'other'});
  await settle();
  assert.equal(dialog(two), null);
});

test('connecting again through the same GitHub account keeps the other ' +
    'accounts on; through another, only this one', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const pfp = await open(github, device);
  await pfp.probe('connectAccount')(USER, TOKEN, () => false);
  pfp.probe('saveConnection')({...connection(device), accounts: [1, 2]});
  const again = plain(await pfp.probe('connectAccount')(USER, TOKEN,
      () => false));
  assert.equal(again.ok, true);
  assert.deepEqual(connection(device).accounts, [2, 1]);
  // The account renamed on GitHub is the same account still.
  pfp.probe('saveConnection')({...connection(device), login: 'renamed'});
  await pfp.probe('connectAccount')(USER, TOKEN, () => false);
  assert.deepEqual(connection(device).accounts, [2, 1]);
  assert.equal(connection(device).login, OWNER);
  pfp.probe('saveConnection')({...connection(device), gitHubId: 8});
  await pfp.probe('connectAccount')(USER, TOKEN, () => false);
  assert.deepEqual(connection(device).accounts, [1]);
  assert.equal(connection(device).gitHubId, OWNER_ID);
  // The window's reconnect mode, while sync is on.
  pfp.probe('openSyncDialog')(USER, {reconnect: true});
  await shows(pfp, /Connect GitHub again to keep syncing/);
  await click(pfp, 'Connect with GitHub');
  await shows(pfp, /Connected again/);
  assert.doesNotMatch(text(pfp), /other devices/);
});

test('a failed reconnect puts the connection and the sync state back',
    async () => {
      const github = new FakeGitHub();
      const device = browser();
      const pfp = await open(github, device);
      await pfp.probe('connectAccount')(USER, TOKEN, () => false);
      const before = connection(device);
      const state = plain(await pfp.probe('readSyncState')(1));
      // The first sync's read of the list fails.
      const {dataGistId} = JSON.parse(device.gmValues.get('syncKey'));
      const handle = github.handle;
      github.handle = (request) =>
        request.method === 'GET' && request.url.endsWith(`/${dataGistId}`) ?
          {status: 500, body: {}} : handle(request);
      const result = plain(await pfp.probe('connectAccount')(USER, TOKEN,
          () => false));
      assert.equal(result.ok, false);
      assert.equal(result.error, 'server');
      assert.deepEqual(connection(device), before);
      const now = plain(await pfp.probe('readSyncState')(1));
      assert.equal(now.syncedAt, state.syncedAt);
      assert.equal(now.hash, state.hash);
      assert.equal(github.gists.size, 2, 'the Gists in use stay');
    });

// --------------------------------------------------------------------------
// What the errors say

test('each error says what to do next', async () => {
  const pfp = await open(new FakeGitHub(), browser());
  const say = (error, extra) => pfp.probe('syncErrorText')(error, extra);
  assert.match(say('auth'), /revoked or has expired\. Connect again/);
  assert.match(say('permission', {permission: 'gist'}), /"gist" scope/);
  assert.match(say('permission', {permission: 'gists=write'}),
      /Gists permission \(Read and write\)/);
  assert.match(say('rate', {retryAt: Date.now() + 60000}), /wait until /);
  assert.match(say('rate'), /wait a while/);
  assert.match(say('network'), /could not be reached/);
  assert.match(say('version'), /newer version.*Update the script/);
  for (const error of ['key', 'corrupt', 'format', 'unreadable']) {
    assert.match(say(error), /nothing was changed or overwritten/);
  }
  assert.match(say('full'), /10,000 pages/);
  assert.match(say('cancelled'), /Nothing was connected/);
  assert.match(say('anything else'), /Something went wrong/);
});

// --------------------------------------------------------------------------
// Settings, the panel and Import

/** The list page of the browser, with Help & Settings on Settings. */
async function settingsOf(github, device) {
  const pfp = await open(github, device, {url: LIST_URL,
    title: 'Page not found | Danbooru', body: danbooruBody(NOT_FOUND)});
  await waitFor(() => pfp.$('.pfp-list'));
  pfp.$$('.pfp-subnav-action')
      .find((b) => b.textContent === 'Help & Settings').click();
  await waitFor(() => pfp.$('#pfp-tab-settings'));
  pfp.$('#pfp-tab-settings').click();
  await waitFor(() => pfp.$('.pfp-sync-setting .pfp-setting-note'));
  return pfp;
}

test('Settings: sync off offers Turn on, which opens the window in place ' +
    'of Help & Settings', async () => {
  const pfp = await settingsOf(new FakeGitHub(), browser());
  const row = pfp.$('.pfp-sync-setting');
  assert.equal(row.querySelector('.pfp-setting-name').textContent,
      'Sync through GitHub');
  assert.match(row.textContent, /nothing leaves this browser/);
  row.querySelector('button').click();
  await waitFor(() => text(pfp));
  assert.equal(pfp.$('.pfp-settings'), null);
  assert.match(text(pfp), /Two secret Gists/);
});

test('Settings: sync on names the GitHub account and the last sync; a ' +
    'token about to expire is pointed out there and in the panel',
async () => {
  const github = new FakeGitHub();
  const device = browser();
  github.userHeaders = {'GitHub-Authentication-Token-Expiration':
    new Date(Date.now() + 3 * DAY).toISOString().replace('T', ' ')
        .replace(/\.\d+Z$/, ' UTC')};
  const setup = await open(github, device);
  await setup.probe('connectAccount')(USER, TOKEN, () => false);
  const pfp = await settingsOf(github, device);
  const row = pfp.$('.pfp-sync-setting');
  assert.equal(row.querySelector('.pfp-setting-name').textContent,
      'Sync through GitHub: on');
  assert.match(row.textContent, new RegExp(`Through GitHub's ${OWNER}\\. ` +
    'Last synced '));
  assert.match(row.querySelector('.pfp-sync-warning').textContent,
      /token expires on .+: connect again/);
  assert.equal(row.querySelector('button').textContent, 'Connect again…');
  // The panel says it too, at the top.
  const page = await open(github, device);
  press(page, 'KeyL', {shiftKey: true});
  await waitFor(() => page.$('.pfp-popover'));
  const notice = page.$('.pfp-popover-notice');
  assert.ok(notice, 'the panel has the notice');
  assert.equal(page.$('.pfp-popover').firstElementChild, notice);
  // A button to the place it names (R51).
  assert.equal(notice.tagName, 'BUTTON');
  notice.click();
  await waitFor(() => page.$('.pfp-settings .pfp-sync-setting'));
  assert.equal(page.$('.pfp-popover'), null);
  assert.equal(page.$('#pfp-tab-settings').getAttribute('aria-selected'),
      'true');
  // Far from expiring: nothing.
  const far = page.probe('tokenExpiryText')(1, Date.now() - 30 * DAY);
  assert.equal(far, null);
  assert.match(page.probe('tokenExpiryText')(1, Date.now() + 4 * DAY),
      /has expired/);
  assert.equal(page.probe('tokenExpiryText')(2), null, 'not synced');
});

test('Settings: a refused token offers connecting again', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const setup = await open(github, device);
  await setup.probe('connectAccount')(USER, TOKEN, () => false);
  await setup.probe('finishSync')(1, {error: 'auth'});
  const pfp = await settingsOf(github, device);
  const row = pfp.$('.pfp-sync-setting');
  assert.match(row.textContent, /GitHub did not accept the token/);
  row.querySelector('button').click();
  await shows(pfp, /Connect GitHub again/);
});

/** Opens Import on the list page and pastes `file`. */
async function importText(pfp, file) {
  pfp.$$('.pfp-subnav-action')
      .find((b) => b.textContent === 'Import').click();
  await waitFor(() => pfp.$('textarea[name=paste]'));
  const box = pfp.$('textarea[name=paste]');
  box.value = JSON.stringify(file);
  box.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
  await waitFor(() => pfp.$('.pfp-import-counts'));
  await settle();
}

const backup = (kind = 'sync') => ({schema_version: 1,
  exported_at: new Date().toISOString(), user_id: 1, user_name: 'tester',
  kind, pages: [{id: 'entry-0001', url: `${SITE}/posts?tags=z`,
    title: 'Z', memo: '', sortOrder: 1000, pinned: false,
    createdAt: Date.now() - 1000, updatedAt: Date.now() - 1000,
    deletedAt: null}]});

async function listPage(github, device) {
  const pfp = await open(github, device, {url: LIST_URL,
    title: 'Page not found | Danbooru', body: danbooruBody(NOT_FOUND)});
  await waitFor(() => pfp.$('.pfp-list'));
  return pfp;
}

test('importing this account\'s Backup points to sync until the hint is ' +
    'dismissed', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const pfp = await listPage(github, device);
  await importText(pfp, backup());
  const hint = () => pfp.$('.pfp-sync-hint');
  assert.equal(hint().hidden, false);
  assert.match(hint().textContent, /Sync through GitHub keeps this list/);
  [...hint().querySelectorAll('button')]
      .find((b) => b.textContent === 'Don\'t show again').click();
  assert.equal(hint().hidden, true);
  await waitFor(async () => pfp.probe('isSyncHintDismissed')(1));
  // Another page of the browser: not again.
  const later = await listPage(github, device);
  await importText(later, backup());
  assert.equal(later.$('.pfp-sync-hint').hidden, true);
  // Another account of the browser: its own hint.
  assert.equal(await later.probe('isSyncHintDismissed')(2), false);
});

test('the hint is not shown for an Add file or with sync on, and Turn on ' +
    'sync opens the window in place of Import', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const pfp = await listPage(github, device);
  await importText(pfp, backup('share'));
  assert.equal(pfp.$('.pfp-sync-hint'), null);
  button(pfp, 'Cancel').click();
  await importText(pfp, backup());
  [...pfp.$('.pfp-sync-hint').querySelectorAll('button')]
      .find((b) => b.textContent === 'Turn on sync…').click();
  await waitFor(() => text(pfp));
  assert.equal(pfp.$('textarea[name=paste]'), null);
  button(pfp, 'Cancel').click();
  await pfp.probe('connectAccount')(USER, TOKEN, () => false);
  await importText(pfp, backup());
  assert.equal(pfp.$('.pfp-sync-hint').hidden, true);
});

// --------------------------------------------------------------------------
// The final review's cases (R9, R16, R17)

test('a password a manager filled in, or an old 40-digit token, is not ' +
    'sent to GitHub', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const pfp = await open(github, device);
  const shaped = pfp.probe('isTokenShaped');
  for (const each of ['Danbooru_passw0rd_123', 'hunter2hunter2',
    '0123456789abcdef0123456789abcdef01234567', 'gh_abcdefgh',
    'ghx_abcdefgh', 'ghp_', 'ghp_abc', `ghp_${'a'.repeat(245)}`,
    ' ghp_abcdefgh', 'ghp_abcd-efgh']) {
    assert.equal(shaped(each), false, each);
  }
  for (const each of ['gho_abcd', 'ghu_abcd', 'ghp_abcd', 'github_pat_abcd',
    `ghp_${'a'.repeat(244)}`]) {
    assert.equal(shaped(each), true, each);
  }
  pfp.probe('openSyncDialog')(USER);
  await click(pfp, 'Use a token instead');
  await waitFor(() => dialog(pfp).querySelector('input[name=token]'));
  const input = dialog(pfp).querySelector('input[name=token]');
  // Not a box a password manager fills with the site's password.
  assert.equal(input.getAttribute('autocomplete'), 'new-password');
  pasteToken(pfp, 'Danbooru_passw0rd_123');
  const error = dialog(pfp).querySelector('.pfp-field-error');
  assert.equal(error.hidden, false);
  assert.match(error.textContent,
      /not a GitHub token: one starts with github_pat_ or ghp_/);
  await settle();
  assert.equal(pfp.gmRequests.length, 0);
  assert.equal(github.seen.length, 0);
  leftNothing(github, device);
});

test('the browser\'s token refused: another account is turned on through ' +
    'a new connection, which keeps the first account on', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const one = await open(github, device);
  await seed(one, [{url: '/posts?tags=a'}]);
  await one.probe('connectAccount')(USER, TOKEN, () => false);
  // Revoked on GitHub since.
  one.probe('saveConnection')({...connection(device),
    token: 'gho_revokedtoken'});
  const two = await open(github, device, {userId: 2, userName: 'other'});
  await seed(two, [{url: '/posts?tags=b', userId: 2, id: 'other-0001'}]);
  two.probe('openSyncDialog')({id: 2, name: 'other'});
  await click(two, 'Turn on');
  await shows(two, /GitHub did not accept the token/);
  assert.match(text(two), /That is the token this browser syncs with\. /);
  assert.match(text(two), /Connect GitHub again to turn sync on for other/);
  // Nothing changed yet, and it is not the same press again.
  assert.deepEqual(connection(device).accounts, [1]);
  assert.equal(connection(device).token, 'gho_revokedtoken');
  assert.equal(plain(await two.probe('readSyncState')(2)).error, '');
  assert.equal(button(two, 'Turn on'), undefined);
  await click(two, 'Connect with GitHub');
  await shows(two, /Sync is on/);
  assert.deepEqual(connection(device).accounts, [1, 2]);
  assert.equal(connection(device).token, TOKEN);
  assert.equal(github.gists.size, 2, 'the same Gists');
});

test('the database failing while connecting ends in a message, not in a ' +
    'window left at Connecting', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const pfp = await open(github, device);
  const db = await pfp.probe('openDB')();
  db.transaction = () => {
    throw new pfp.window.Error('The database is broken');
  };
  const result = plain(await pfp.probe('connectAccount')(USER, TOKEN,
      () => false));
  assert.deepEqual(result, {ok: false, error: 'error'});
  leftNothing(github, device);
  pfp.probe('openSyncDialog')(USER);
  await click(pfp, 'Use a token instead');
  await waitFor(() => dialog(pfp).querySelector('input[name=token]'));
  pasteToken(pfp, TOKEN);
  await shows(pfp, /Something went wrong\. Nothing was changed; try again\./);
  assert.ok(button(pfp, 'Try again'));
  assert.doesNotMatch(text(pfp), /Connecting/);
  leftNothing(github, device);
});

test('on an http page sync is off: nothing is sent, the row says why, and ' +
    'removals are still kept the year', async () => {
  const github = new FakeGitHub();
  const device = browser();
  const setup = await open(github, device);
  await seed(setup, [{url: '/posts?tags=a'}]);
  await setup.probe('connectAccount')(USER, TOKEN, () => false);
  await settle(20);
  const sent = github.seen.length;
  // The manager's storage is the script's on both; the database is each
  // origin's own.
  const http = {gmValues: device.gmValues, indexedDB: new IDBFactory()};
  const site = SITE.replace('https:', 'http:');
  const pfp = await open(github, http, {url: `${site}/favorite_pages`,
    title: 'Page not found | Danbooru', body: danbooruBody(NOT_FOUND)});
  await waitFor(() => pfp.$('.pfp-list'));
  assert.equal(pfp.probe('isSyncAllowed')(), false);
  assert.equal(pfp.probe('readConnection')(), null);
  assert.deepEqual(plain(await pfp.probe('syncAccount')(USER, 'now')),
      {state: 'off'});
  assert.equal(pfp.probe('tokenExpiryText')(1), null);
  // The account is synced all the same: its removals wait a year here
  // too.
  assert.equal(pfp.probe('tombstoneTtl')(1), setup.probe('tombstoneTtl')(1));
  assert.ok(pfp.probe('tombstoneTtl')(1) > pfp.probe('tombstoneTtl')(2));
  pfp.probe('openSyncDialog')(USER);
  await settle();
  assert.equal(dialog(pfp), null);
  pfp.$$('.pfp-subnav-action')
      .find((b) => b.textContent === 'Help & Settings').click();
  await waitFor(() => pfp.$('#pfp-tab-settings'));
  pfp.$('#pfp-tab-settings').click();
  await waitFor(() => pfp.$('.pfp-sync-setting .pfp-setting-note'));
  const row = pfp.$('.pfp-sync-setting');
  assert.equal(row.querySelector('.pfp-setting-note').textContent,
      'Sync runs on https pages only: open this page over https.');
  assert.equal(row.querySelectorAll('button').length, 0);
  await settle(50);
  assert.equal(pfp.gmRequests.length, 0);
  assert.equal(github.seen.length, sent);
  // The connection is as the https pages left it.
  assert.deepEqual(connection(device).accounts, [1]);
});
