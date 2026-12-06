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
