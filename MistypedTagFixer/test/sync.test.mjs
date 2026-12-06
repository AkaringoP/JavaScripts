/**
 * @fileoverview Tests of sync's own functions under Node: the requests to
 * GitHub through a stand-in for the manager's GM_xmlhttpRequest, answered
 * by a fake GitHub (fake-github.mjs). Run with
 * `node --test "MistypedTagFixer/test/*.test.mjs"` from the repository
 * root.
 */

import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {beforeEach, describe, test} from 'node:test';

import {FakeGitHub, OWNER, OWNER_ID, TOKEN, USER_CODE, gmRequestOver} from
  './fake-github.mjs';

const require = createRequire(import.meta.url);
const mtf = require('../MistypedTagFixer.user.js');

/** @type {!FakeGitHub} */
let github;

beforeEach(() => {
  github = new FakeGitHub();
  globalThis.GM_xmlhttpRequest = gmRequestOver(github.handle);
});

/**
 * @param {number} status
 * @param {!Object<string, string>=} headers
 * @param {*=} body
 * @return {!Object} An answer as the script reads one.
 */
function answer(status, headers = {}, body = {}) {
  return {status, text: JSON.stringify(body), headers: new Map(
      Object.entries(headers).map(([name, value]) =>
        [name.toLowerCase(), value]))};
}

/**
 * @param {!Promise} promise
 * @return {!Promise<!Error>} What it was rejected with.
 */
async function rejection(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail('not rejected');
}

describe('requests to GitHub', () => {
  test('go with the token, never with cookies, the cache or a redirect',
      async () => {
        await mtf.callApi(TOKEN, 'GET', '/user');
        const [seen] = github.seen;
        assert.equal(seen.url, 'https://api.github.com/user');
        assert.equal(seen.method, 'GET');
        assert.deepEqual(seen.headers, {
          'Cache-Control': 'no-cache',
          'Accept': 'application/vnd.github+json',
          'Authorization': `Bearer ${TOKEN}`,
          'X-GitHub-Api-Version': '2022-11-28',
        });
        assert.equal(seen.data, undefined);
        assert.equal(seen.anonymous, true);
        assert.equal(seen.nocache, true);
        assert.equal(seen.redirect, 'error');
        assert.equal(seen.timeout, 30000);
      });

  test('send a body as JSON', async () => {
    await mtf.callApi(TOKEN, 'POST', '/gists',
        {public: false, files: {'a.json': {content: '1'}}});
    const [seen] = github.seen;
    assert.equal(seen.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(seen.data),
        {public: false, files: {'a.json': {content: '1'}}});
  });

  test('give 304 as an answer, and fail on 300 or more', async () => {
    const id = github.seed({files: {'a': '1'}});
    const first = await mtf.callApi(TOKEN, 'GET', `/gists/${id}`);
    const etag = first.headers.get('etag');
    assert.ok(etag);
    const again = await mtf.callApi(TOKEN, 'GET', `/gists/${id}`,
        undefined, {'If-None-Match': etag});
    assert.equal(again.status, 304);
    const error = await rejection(mtf.callApi(TOKEN, 'GET', '/gists/none'));
    assert.ok(error instanceof mtf.GitHubError);
    assert.equal(error.failure, 'missing');
    assert.equal(error.status, 404);
    github.failNext(302, {Location: 'https://example.com/'});
    assert.equal((await rejection(mtf.callApi(TOKEN, 'GET', '/user')))
        .failure, 'invalid');
  });

  test('count an answer from another host as none', async () => {
    globalThis.GM_xmlhttpRequest = gmRequestOver((request) =>
      ({...github.handle(request), finalUrl: 'https://example.com/user'}));
    const error = await rejection(mtf.callApi(TOKEN, 'GET', '/user'));
    assert.equal(error.failure, 'network');
    assert.equal(error.status, 0);
  });

  test('fail as network when there is no answer', async () => {
    for (const event of ['onerror', 'ontimeout', 'onabort']) {
      globalThis.GM_xmlhttpRequest = (details) => {
        queueMicrotask(() => details[event]({}));
      };
      const error = await rejection(mtf.callApi(TOKEN, 'GET', '/user'));
      assert.equal(error.failure, 'network', event);
    }
  });

  test('never put the token in an error', async () => {
    github.failNext(422, {}, {message: `Bad token ${TOKEN} and ` +
      'github_pat_11ABCDEFG0123456789_abc and ghp_x1'});
    const error = await rejection(mtf.callApi(TOKEN, 'GET', '/user'));
    assert.equal(error.failure, 'invalid');
    assert.equal(error.message,
        'GitHub invalid (422): Bad token [token] and [token] and [token]');
    assert.doesNotMatch(error.message, /gho_|ghp_|github_pat_/);
  });

  test('read a body as JSON, or fail as invalid', () => {
    assert.deepEqual(mtf.jsonOf({status: 200, text: '{"a":1}'}), {a: 1});
    const error = assert.throws(() => mtf.jsonOf({status: 200, text: '<'}),
        (thrown) => thrown instanceof mtf.GitHubError &&
          thrown.failure === 'invalid' && thrown.status === 200);
    assert.equal(error, undefined);
  });
});

describe('failureOf', () => {
  const NOW = 1_000_000;

  test('tells each status what it means', () => {
    const cases = [[401, 'auth'], [404, 'missing'], [422, 'invalid'],
      [400, 'invalid'], [500, 'server'], [502, 'server'],
      [403, 'permission']];
    for (const [status, failure] of cases) {
      const error = mtf.failureOf(answer(status), NOW);
      assert.equal(error.failure, failure, String(status));
      assert.equal(error.status, status);
    }
  });

  test('reads a rate limit and when to try again', () => {
    assert.deepEqual(mtf.failureOf(answer(403, {'Retry-After': '30'}), NOW)
        .extra, {retryAt: NOW + 30000});
    assert.deepEqual(mtf.failureOf(answer(429, {'Retry-After': '5'}), NOW)
        .extra, {retryAt: NOW + 5000});
    const spent = mtf.failureOf(answer(403, {'X-RateLimit-Remaining': '0',
      'X-RateLimit-Reset': '2000'}), NOW);
    assert.equal(spent.failure, 'rate');
    assert.deepEqual(spent.extra, {retryAt: 2000000});
    assert.deepEqual(mtf.failureOf(answer(403,
        {'X-RateLimit-Remaining': '0'}), NOW).extra, {retryAt: NOW + 60000});
    const plain429 = mtf.failureOf(answer(429), NOW);
    assert.equal(plain429.failure, 'rate');
    assert.deepEqual(plain429.extra, {retryAt: NOW + 60000});
    const secondary = mtf.failureOf(answer(403, {},
        {message: 'You have exceeded a secondary rate limit.'}), NOW);
    assert.equal(secondary.failure, 'rate');
    assert.deepEqual(secondary.extra, {retryAt: NOW + 60000});
    assert.equal(mtf.failureOf(answer(403, {'Retry-After': '0'}), NOW)
        .failure, 'permission');
    assert.equal(mtf.failureOf(answer(403, {'X-RateLimit-Remaining': '1'}),
        NOW).failure, 'permission');
  });

  test('names the permission a 403 lacks', () => {
    const error = mtf.failureOf(answer(403,
        {'X-Accepted-GitHub-Permissions': 'gists=write'},
        {message: 'Resource not accessible'}), NOW);
    assert.equal(error.failure, 'permission');
    assert.deepEqual(error.extra, {permission: 'gists=write'});
    assert.equal(error.message,
        'GitHub permission (403): Resource not accessible');
    assert.deepEqual(mtf.failureOf(answer(403), NOW).extra, {});
  });

  test('cuts GitHub\'s message short and reads none from nonsense', () => {
    const long = mtf.failureOf(answer(422, {}, {message: 'x'.repeat(300)}));
    assert.equal(long.message, `GitHub invalid (422): ${'x'.repeat(200)}`);
    assert.equal(mtf.failureOf({status: 500, text: 'oops',
      headers: new Map()}).message, 'GitHub server (500)');
    assert.equal(mtf.failureOf(answer(500, {}, {message: 5})).message,
        'GitHub server (500)');
    assert.equal(mtf.failureOf({status: 500, text: 'null',
      headers: new Map()}).message, 'GitHub server (500)');
  });
});

describe('tokens', () => {
  test('only text shaped like a GitHub token is taken', () => {
    for (const token of [TOKEN, 'ghp_abcd', 'ghu_abcd', 'ghs_abcd',
      'ghr_abcd', 'github_pat_11ABC_def']) {
      assert.ok(mtf.isTokenShaped(token), token);
    }
    for (const text of ['', 'hunter2', 'gho_', 'gho_abc', 'ghx_abcd',
      ' gho_abcd', 'gho_abcd ', 'gho_ab-cd', 'gho_abcd\n',
      `gho_${'a'.repeat(245)}`]) {
      assert.ok(!mtf.isTokenShaped(text), JSON.stringify(text));
    }
    assert.ok(mtf.isTokenShaped(`gho_${'a'.repeat(244)}`));
  });

  test('anything shaped like one is masked', () => {
    assert.equal(mtf.maskTokens(`a ${TOKEN} b ghs_X github_pat_1_2 c`),
        'a [token] b [token] [token] c');
    assert.equal(mtf.maskTokens('xgho_abc'), 'xgho_abc');
  });
});

describe('the GitHub account', () => {
  test('is read with its id', async () => {
    assert.deepEqual(await mtf.readGitHubUser(TOKEN),
        {login: OWNER, id: OWNER_ID});
  });

  test('of a classic token needs the gist scope', async () => {
    github.userHeaders = {'X-OAuth-Scopes': 'repo, gist'};
    assert.equal((await mtf.readGitHubUser(TOKEN)).id, OWNER_ID);
    github.userHeaders = {'X-OAuth-Scopes': 'repo, read:user'};
    const error = await rejection(mtf.readGitHubUser(TOKEN));
    assert.equal(error.failure, 'permission');
    assert.deepEqual(error.extra, {permission: 'gist'});
    github.userHeaders = {'X-OAuth-Scopes': ''};
    assert.equal((await rejection(mtf.readGitHubUser(TOKEN))).failure,
        'permission');
  });

  test('without an id is refused', async () => {
    for (const body of [{login: 'a'}, {login: 'a', id: '7'},
      {login: 'a', id: 0}, {login: 'a', id: 1.5}, null, []]) {
      github.failNext(200, {}, body);
      const error = await rejection(mtf.readGitHubUser(TOKEN));
      assert.equal(error.failure, 'invalid', JSON.stringify(body));
    }
  });

  test('keeps a login only when it is text, cut short', async () => {
    github.failNext(200, {}, {login: 5, id: 3});
    assert.deepEqual(await mtf.readGitHubUser(TOKEN), {login: '', id: 3});
    github.failNext(200, {}, {login: 'a'.repeat(150), id: 3});
    assert.equal((await mtf.readGitHubUser(TOKEN)).login, 'a'.repeat(100));
  });

  test('fails with a refused token', async () => {
    assert.equal((await rejection(mtf.readGitHubUser('gho_other')))
        .failure, 'auth');
  });
});

describe('the device flow', () => {
  /**
   * @param {number=} now
   * @return {!Promise<!Object>} A grant from the fake.
   */
  const grant = (now = Date.now()) => mtf.requestDeviceCode(now);

  test('asks for a code with the client id and the gist scope', async () => {
    assert.deepEqual(await grant(1000), {userCode: USER_CODE,
      page: 'https://github.com/login/device', deviceCode: 'device-code-1',
      interval: 5, expiresAt: 1000 + 899000});
    const [seen] = github.seen;
    assert.equal(seen.method, 'POST');
    assert.equal(seen.url, 'https://github.com/login/device/code');
    assert.equal(seen.headers.Accept, 'application/json');
    assert.equal(seen.headers['Content-Type'],
        'application/x-www-form-urlencoded');
    assert.equal(seen.headers.Authorization, undefined);
    assert.deepEqual(github.forms, [{path: '/login/device/code',
      form: {client_id: 'Ov23libXEmxRQb2KWlj5', scope: 'gist'}}]);
    assert.equal(seen.anonymous, true);
  });

  test('takes GitHub\'s page, at least 5 s, at most 15 minutes', async () => {
    const answers = [
      {user_code: 'AB12-CD34', device_code: 'd', interval: 1,
        expires_in: 5000, verification_uri: 'https://evil.example/'},
      {user_code: 'AB12-CD34', device_code: 'd', interval: 'x'},
    ];
    globalThis.GM_xmlhttpRequest = gmRequestOver(() =>
      ({status: 200, body: answers.shift()}));
    assert.deepEqual(await grant(1000), {userCode: 'AB12-CD34',
      page: 'https://github.com/login/device', deviceCode: 'd', interval: 5,
      expiresAt: 1000 + 15 * 60 * 1000});
    const second = await grant(1000);
    assert.equal(second.interval, 5);
    assert.equal(second.expiresAt, 1000 + 15 * 60 * 1000);
  });

  test('refuses a code that is not one', async () => {
    for (const body of [{device_code: 'd', user_code: 'ab12'},
      {device_code: 'd', user_code: '<b>x</b>'},
      {device_code: 'd', user_code: 'A'.repeat(21)},
      {device_code: '', user_code: 'AB12'}, {user_code: 'AB12'},
      {device_code: 'd'}, {error: 'incorrect_client_credentials'}, null]) {
      globalThis.GM_xmlhttpRequest = gmRequestOver(() =>
        ({status: 200, body}));
      assert.equal((await rejection(grant())).failure, 'invalid',
          JSON.stringify(body));
    }
    github.failNext(503);
    globalThis.GM_xmlhttpRequest = gmRequestOver(github.handle);
    assert.equal((await rejection(grant())).failure, 'server');
  });

  test('waits for the token, slower on slow_down', async () => {
    const waits = [];
    const sleep = async (ms) => {
      waits.push(ms);
    };
    github.polls = ['pending', 'slow_down', 'pending'];
    const token = await mtf.waitForToken(await grant(), () => false, sleep);
    assert.equal(token, TOKEN);
    assert.deepEqual(waits, [5000, 5000, 10000, 10000]);
    const polls = github.forms.slice(1);
    assert.equal(polls.length, 4);
    for (const {path, form} of polls) {
      assert.equal(path, '/login/oauth/access_token');
      assert.deepEqual(form, {client_id: 'Ov23libXEmxRQb2KWlj5',
        device_code: 'device-code-1',
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code'});
    }
  });

  test('slow_down adds 5 s when GitHub names no longer wait', async () => {
    const waits = [];
    const bodies = [{error: 'slow_down'}, {error: 'slow_down', interval: 30},
      {access_token: 'gho_abcd'}];
    globalThis.GM_xmlhttpRequest = gmRequestOver(() =>
      ({status: 200, body: bodies.shift()}));
    const token = await mtf.waitForToken(
        {deviceCode: 'd', interval: 5, expiresAt: Infinity}, () => false,
        async (ms) => {
          waits.push(ms);
        });
    assert.equal(token, 'gho_abcd');
    assert.deepEqual(waits, [5000, 10000, 30000]);
  });

  test('ends on denied, expired, a closed window or nonsense', async () => {
    const sleep = async () => {};
    for (const [poll, end] of [['denied', 'denied'],
      ['expired', 'expired']]) {
      github.polls = ['pending', poll];
      const error = await rejection(
          mtf.waitForToken(await grant(), () => false, sleep));
      assert.ok(error instanceof mtf.DeviceFlowError);
      assert.equal(error.end, end);
    }
    const before = github.forms.length;
    const closed = await rejection(
        mtf.waitForToken(await grant(), () => true, sleep));
    assert.equal(closed.end, 'cancelled');
    assert.equal(github.forms.length, before + 1, 'no poll once closed');
    let asks = 0;
    const closedOnTheWay = await rejection(mtf.waitForToken(await grant(),
        () => ++asks > 1, sleep));
    assert.equal(closedOnTheWay.end, 'cancelled');
    const late = await rejection(mtf.waitForToken(
        {deviceCode: 'd', interval: 5, expiresAt: Date.now() - 1},
        () => false, sleep));
    assert.equal(late.end, 'expired');
    globalThis.GM_xmlhttpRequest = gmRequestOver(() =>
      ({status: 200, body: {error: 'unsupported_grant_type'}}));
    const odd = await rejection(mtf.waitForToken(
        {deviceCode: 'd', interval: 5, expiresAt: Infinity}, () => false,
        sleep));
    assert.ok(odd instanceof mtf.GitHubError);
    assert.equal(odd.message, 'GitHub invalid (200): unsupported_grant_type');
    globalThis.GM_xmlhttpRequest = gmRequestOver(() =>
      ({status: 200, body: {access_token: ''}}));
    assert.equal((await rejection(mtf.waitForToken(
        {deviceCode: 'd', interval: 5, expiresAt: Infinity}, () => false,
        sleep))).failure, 'invalid');
  });
});

/**
 * @param {!Object=} parts Parts of a list, as the stored list holds them.
 * @return {!Object} A whole list in the stored shape.
 */
function listOf(parts = {}) {
  return {version: 1, typos: {}, watches: {}, ignored: {}, picks: {},
    removed: {typos: {}, watches: {}, ignored: {}, picks: {}}, ...parts};
}

/** A list with one typo pair. */
const ONE_PAIR = listOf({typos: {logn_hair: {to: 'long_hair', addedAt: 5,
  uses: 2, lastUsedAt: 6, at: 5}}});

describe('the synced file', () => {
  const NOW = Date.parse('2026-12-01T00:00:00Z');

  test('reads back what was written', () => {
    const text = mtf.syncFileText(mtf.sanitizeDict(ONE_PAIR));
    assert.deepEqual(JSON.parse(text),
        {format: 'mtf-sync', version: 1, dict: ONE_PAIR});
    assert.deepEqual(JSON.parse(JSON.stringify(mtf.readSyncFile(text, NOW))),
        ONE_PAIR);
  });

  test('is rebuilt entry by entry, times set back', () => {
    const later = NOW + 2 * mtf.CLOCK_SLACK_MS;
    const dict = mtf.readSyncFile(JSON.stringify({format: 'mtf-sync',
      version: 1, extra: 1, dict: {typos: {
        'logn_hair': {to: 'long_hair', addedAt: later, uses: 1,
          lastUsedAt: 0, at: later, note: '<b>'},
        'bad name': {to: 'x'},
        'same': {to: 'same'},
      }, ignored: {kog: 'x'}, more: {}}}), NOW);
    assert.deepEqual(JSON.parse(JSON.stringify(dict)), listOf({
      typos: {logn_hair: {to: 'long_hair', addedAt: NOW, uses: 1,
        lastUsedAt: 0, at: NOW}},
      ignored: {kog: 0}}));
    assert.equal(Object.getPrototypeOf(dict.typos), null);
  });

  test('refuses what is not a synced list', () => {
    for (const text of ['', 'x', 'null', '[]', '{}',
      '{"format":"pfp-sync","version":1,"dict":{}}',
      '{"format":"mtf-sync","dict":{}}',
      '{"format":"mtf-sync","version":"1","dict":{}}',
      '{"format":"mtf-sync","version":0,"dict":{}}',
      '{"format":"mtf-sync","version":1.5,"dict":{}}',
      '{"format":"mtf-sync","version":1}',
      '{"format":"mtf-sync","version":1,"dict":[]}']) {
      assert.throws(() => mtf.readSyncFile(text, NOW),
          (error) => error instanceof mtf.SyncFileError &&
            error.reason === 'format', text);
    }
  });

  test('from a newer version asks for an update', () => {
    assert.throws(() => mtf.readSyncFile(
        '{"format":"mtf-sync","version":2,"dict":{}}', NOW),
    (error) => error.reason === 'version');
  });

  test('too long is not read', () => {
    const text = mtf.syncFileText(mtf.emptyDict());
    const long = text.slice(0, -1) + ' '.repeat(
        mtf.MAX_SYNC_CHARS - text.length) + '}';
    assert.equal(long.length, mtf.MAX_SYNC_CHARS);
    assert.ok(mtf.readSyncFile(long, NOW));
    assert.throws(() => mtf.readSyncFile(long + ' ', NOW),
        (error) => error.reason === 'size');
  });

  test('compares lists whatever their order', () => {
    const a = mtf.sanitizeDict(listOf({ignored: {b: 1, a: 2},
      removed: {typos: {x: 3, y: 4}, watches: {}, ignored: {}, picks: {}}}));
    const b = mtf.sanitizeDict(listOf({ignored: {a: 2, b: 1},
      removed: {typos: {y: 4, x: 3}, watches: {}, ignored: {}, picks: {}}}));
    assert.notEqual(JSON.stringify(a), JSON.stringify(b));
    assert.equal(mtf.syncForm(a, NOW), mtf.syncForm(b, NOW));
    const c = mtf.sanitizeDict(listOf({ignored: {a: 2, b: 5}}));
    assert.notEqual(mtf.syncForm(a, NOW), mtf.syncForm(c, NOW));
  });

  test('compares without removals about to be forgotten', () => {
    const edge = NOW - mtf.REMOVED_KEEP_MS + mtf.CLOCK_SLACK_MS;
    const removedAt = (at) => mtf.sanitizeDict(listOf({removed:
      {typos: {}, watches: {}, ignored: {kog: at}, picks: {}}}));
    const none = mtf.syncForm(mtf.emptyDict(), NOW);
    assert.equal(mtf.syncForm(removedAt(edge - 1), NOW), none);
    assert.notEqual(mtf.syncForm(removedAt(edge), NOW), none);
  });
});

describe('the synced Gist', () => {
  const FILE = 'mtf-sync.json';

  test('is made secret, with the list in its file', async () => {
    const made = await mtf.createSyncGist(TOKEN, 'text');
    const gist = github.gists.get(made.id);
    assert.equal(gist.public, false);
    assert.equal(gist.description,
        'Danbooru Mistyped Tag Fixer: synced typo list (keep private)');
    assert.deepEqual([...gist.files], [[FILE, 'text']]);
    assert.equal(made.createdAt, Date.parse(gist.created_at));
  });

  test('is read with its file, and costs nothing unchanged', async () => {
    const id = github.seed({files: {[FILE]: 'list', 'other.md': 'x'}});
    const gist = await mtf.readSyncGist(TOKEN, id, OWNER_ID);
    assert.equal(gist.text, 'list');
    assert.equal(gist.ownerId, OWNER_ID);
    assert.equal(gist.secret, true);
    assert.equal(gist.fork, false);
    assert.equal(await mtf.readSyncGist(TOKEN, id, OWNER_ID, gist.etag), null);
    assert.equal(github.seen.at(-1).headers['If-None-Match'], gist.etag);
    await mtf.writeSyncGist(TOKEN, id, 'new');
    assert.deepEqual([...github.gists.get(id).files],
        [[FILE, 'new'], ['other.md', 'x']]);
    assert.equal((await mtf.readSyncGist(TOKEN, id, OWNER_ID, gist.etag)).text, 'new');
    const write = github.seen.find((seen) => seen.method === 'PATCH');
    assert.equal(write.headers['If-Match'], undefined);
    assert.deepEqual(JSON.parse(write.data),
        {files: {[FILE]: {content: 'new'}}});
  });

  test('without the file reads as no text', async () => {
    const id = github.seed({files: {'other.md': 'x'}});
    assert.equal((await mtf.readSyncGist(TOKEN, id, OWNER_ID)).text, null);
  });

  test('gone fails as missing', async () => {
    const error = await rejection(mtf.readSyncGist(TOKEN, 'g404', OWNER_ID));
    assert.equal(error.failure, 'missing');
  });

  test('a long file is read whole from GitHub\'s raw host', async () => {
    const text = 'x'.repeat(1_000_000);
    const id = github.seed({files: {[FILE]: text}});
    assert.equal((await mtf.readSyncGist(TOKEN, id, OWNER_ID)).text, text);
    const raw = github.seen.at(-1);
    assert.match(raw.url, /^https:\/\/gist\.githubusercontent\.com\//);
    assert.equal(raw.headers.Authorization, undefined);
    assert.equal(raw.anonymous, true);
  });

  test('a long file elsewhere than the raw host is not read', async () => {
    for (const rawUrl of ['https://example.com/x',
      'http://gist.githubusercontent.com/x',
      'https://gist.githubusercontent.com.example.com/x', null]) {
      globalThis.GM_xmlhttpRequest = gmRequestOver(() => ({status: 200,
        body: {id: 'g1', public: false, owner: {id: OWNER_ID}, files: {
          [FILE]: {truncated: true, content: 'x', raw_url: rawUrl}}}}));
      const error = await rejection(mtf.readSyncGist(TOKEN, 'g1', OWNER_ID));
      assert.equal(error.failure, 'invalid', String(rawUrl));
    }
  });

  test('the raw host failing is its trouble, not the Gist gone', async () => {
    const id = github.seed({files: {[FILE]: 'x'.repeat(1_000_000)}});
    for (const [status, headers, failure] of [[404, {}, 'server'],
      [500, {}, 'server'], [429, {'Retry-After': '7'}, 'rate'],
      [429, {}, 'rate']]) {
      const handle = github.handle;
      globalThis.GM_xmlhttpRequest = gmRequestOver((request) =>
        request.url.startsWith('https://gist.githubusercontent.com/') ?
          {status, headers, body: ''} : handle(request));
      const before = Date.now();
      const error = await rejection(mtf.readSyncGist(TOKEN, id, OWNER_ID));
      assert.equal(error.failure, failure, String(status));
      if (failure === 'rate') {
        const wait = headers['Retry-After'] ? 7000 : 60000;
        assert.ok(error.extra.retryAt >= before + wait);
        assert.ok(error.extra.retryAt <= Date.now() + wait);
      }
    }
  });

  test('of someone else is never downloaded', async () => {
    for (const body of [
      {id: 'g1', public: false, owner: {id: 99}},
      {id: 'g1', public: true, owner: {id: OWNER_ID}},
      {id: 'g1', owner: {id: OWNER_ID}},
      {id: 'g1', public: false, owner: {id: OWNER_ID}, fork_of: {id: 'g0'}},
      {id: 'g1', public: false, owner: {id: OWNER_ID},
        history: [{user: {id: 99}}]},
    ]) {
      const seen = [];
      globalThis.GM_xmlhttpRequest = gmRequestOver((request) => {
        seen.push(request.url);
        return {status: 200, body: {...body, files: {[FILE]: {
          truncated: true, content: 'x',
          raw_url: 'https://gist.githubusercontent.com/a/g1/raw/f'}}}};
      });
      const gist = await mtf.readSyncGist(TOKEN, 'g1', OWNER_ID);
      assert.equal(gist.text, null, JSON.stringify(body));
      assert.equal(seen.length, 1);
      assert.ok(!mtf.isOwnSecret(gist, OWNER_ID));
    }
  });

  test('without an id is not one', async () => {
    globalThis.GM_xmlhttpRequest = gmRequestOver(() =>
      ({status: 200, body: {public: false, files: {}}}));
    assert.equal((await rejection(mtf.readSyncGist(TOKEN, 'g1', OWNER_ID))).failure,
        'invalid');
    globalThis.GM_xmlhttpRequest = gmRequestOver(() =>
      ({status: 201, body: {id: ''}}));
    assert.equal((await rejection(mtf.createSyncGist(TOKEN, 'x'))).failure,
        'invalid');
  });

  test('is the user\'s own secret one', () => {
    const own = {ownerId: OWNER_ID, secret: true, fork: false};
    assert.ok(mtf.isOwnSecret(own, OWNER_ID));
    assert.ok(!mtf.isOwnSecret(own, 0));
    assert.ok(!mtf.isOwnSecret({...own, ownerId: 0}, 0));
    assert.ok(!mtf.isOwnSecret({...own, ownerId: 99}, OWNER_ID));
    assert.ok(!mtf.isOwnSecret({...own, secret: false}, OWNER_ID));
    assert.ok(!mtf.isOwnSecret({...own, fork: true}, OWNER_ID));
  });

  test('deleted already counts as deleted', async () => {
    const id = github.seed({files: {[FILE]: 'x'}});
    await mtf.deleteGist(TOKEN, id);
    assert.equal(github.gists.size, 0);
    await mtf.deleteGist(TOKEN, id);
    github.failNext(500);
    assert.equal((await rejection(mtf.deleteGist(TOKEN, id))).failure,
        'server');
  });

  test('is found: the oldest own secret one with the file', async () => {
    github.seed({files: {'other.md': 'a'}});
    const publicOne = github.seed({files: {[FILE]: 'public'},
      isPublic: true});
    const fork = github.seed({files: {[FILE]: 'fork'},
      forkOf: {id: 'x'}});
    const strangers = github.seed({files: {[FILE]: 'stranger'},
      authors: [{login: OWNER, id: OWNER_ID}, {login: 'stranger', id: 99}]});
    const oldest = github.seed({files: {[FILE]: 'mine'}});
    github.seed({files: {[FILE]: 'newer'}});
    assert.deepEqual((await mtf.listSyncGists(TOKEN, OWNER_ID))
        .map((gist) => gist.id), [fork, strangers, oldest, 'g6']);
    const found = await mtf.findSyncGist(TOKEN, OWNER_ID);
    assert.equal(found.id, oldest);
    assert.equal(found.text, 'mine');
    assert.ok(publicOne);
    assert.deepEqual(await mtf.listSyncGists(TOKEN, 99), []);
  });

  test('none is found among other Gists', async () => {
    github.seed({files: {'other.md': 'a'}});
    assert.equal(await mtf.findSyncGist(TOKEN, OWNER_ID), null);
  });

  test('two made in one second: every browser takes the same', async () => {
    const list = [
      {id: 'gB', public: false, owner: {id: OWNER_ID},
        created_at: '2026-12-01T00:00:00Z', files: {[FILE]: {}}},
      {id: 'gA', public: false, owner: {id: OWNER_ID},
        created_at: '2026-12-01T00:00:00Z', files: {[FILE]: {}}},
      {id: 'gC', public: false, owner: {id: OWNER_ID},
        created_at: '2026-11-30T23:59:59Z', files: {[FILE]: {}}},
    ];
    globalThis.GM_xmlhttpRequest = gmRequestOver(() =>
      ({status: 200, body: list}));
    assert.deepEqual((await mtf.listSyncGists(TOKEN, OWNER_ID))
        .map((gist) => gist.id), ['gC', 'gA', 'gB']);
  });

  test('is found past the first 100 Gists', async () => {
    const id = github.seed({files: {[FILE]: 'mine'}});
    for (let i = 0; i < 150; i++) github.seed({files: {'other.md': 'a'}});
    assert.equal((await mtf.findSyncGist(TOKEN, OWNER_ID)).id, id);
    const lists = github.seen.filter((seen) =>
      seen.url.startsWith('https://api.github.com/gists?'));
    assert.deepEqual(lists.map((seen) => new URL(seen.url).search),
        ['?per_page=100&page=1', '?per_page=100&page=2']);
  });

  test('deleted after the list was read is passed over', async () => {
    const first = github.seed({files: {[FILE]: 'first'}});
    const second = github.seed({files: {[FILE]: 'second'}});
    const handle = github.handle;
    globalThis.GM_xmlhttpRequest = gmRequestOver((request) => {
      if (request.url.endsWith(`/gists/${first}`)) {
        github.gists.delete(first);
      }
      return handle(request);
    });
    assert.equal((await mtf.findSyncGist(TOKEN, OWNER_ID)).id, second);
  });

  test('a list that is not one fails as invalid', async () => {
    globalThis.GM_xmlhttpRequest = gmRequestOver(() =>
      ({status: 200, body: {}}));
    assert.equal((await rejection(mtf.listSyncGists(TOKEN, OWNER_ID)))
        .failure, 'invalid');
  });
});
