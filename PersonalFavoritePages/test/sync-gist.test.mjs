/**
 * Sync's store (feature E, E.2): requests to GitHub and the user's Gists,
 * against test/fake-github.mjs, which follows GitHub as the E.0 spike
 * found it on the site (TASK.md).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadScript, plain} from './harness.mjs';
import {
  FakeGitHub, OWNER_ID, STRANGER, TOKEN, TRUNCATE_AT,
} from './fake-github.mjs';

function setup() {
  const github = new FakeGitHub();
  // Through `github`, so a test can put another handler in its place.
  const loaded = loadScript({github: (request) => github.handle(request)});
  return {github, loaded, probe: loaded.probe};
}

/** @return {!Promise<*>} The error a promise rejects with. */
async function failure(promise) {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  assert.fail('expected a rejection');
}

test('a Gist is made secret, with the token, never with cookies', async () => {
  const {github, loaded, probe} = setup();
  const made = await probe('createGist')(TOKEN, 'PFP test',
      {'a.json': '{"x":1}'});
  const gist = github.gists.get(made.id);
  assert.equal(gist.public, false);
  assert.equal(gist.description, 'PFP test');
  assert.equal(gist.files.get('a.json'), '{"x":1}');
  assert.equal(made.createdAt, Date.parse(gist.created_at));
  const [sent] = loaded.gmRequests;
  assert.equal(sent.method, 'POST');
  assert.equal(sent.url, 'https://api.github.com/gists');
  assert.equal(sent.headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(sent.headers['X-GitHub-Api-Version'], '2022-11-28');
  assert.equal(sent.headers['Content-Type'], 'application/json');
  assert.equal(sent.anonymous, true);
});

test('every request skips the browser cache', async () => {
  const {github, loaded, probe} = setup();
  const id = github.seed({files: {'a.json': 'one'}});
  await probe('readGist')(TOKEN, id);
  await probe('writeGistFiles')(TOKEN, id, {'a.json': 'two'});
  await probe('findGistsWithFile')(TOKEN, 'a.json');
  await probe('deleteGist')(TOKEN, id);
  assert.equal(loaded.gmRequests.length, 4);
  for (const sent of loaded.gmRequests) {
    assert.equal(sent.nocache, true, sent.url);
    assert.equal(sent.headers['Cache-Control'], 'no-cache', sent.url);
  }
});

test('a read gives every file whole and the ETag', async () => {
  const {github, probe} = setup();
  const id = github.seed({description: 'd',
    files: {'a.json': 'alpha', 'b.json': 'beta'}});
  const gist = await probe('readGist')(TOKEN, id);
  assert.equal(gist.id, id);
  assert.equal(gist.description, 'd');
  assert.deepEqual(plain([...gist.files]),
      [['a.json', 'alpha'], ['b.json', 'beta']]);
  assert.equal(gist.etag, `W/"${id}-1"`);
});

test('a file above 900 KiB is read whole from its raw_url, without the token',
    async () => {
      const {github, loaded, probe} = setup();
      const big = 'x'.repeat(TRUNCATE_AT + 5000);
      const id = github.seed({files: {'big.json': big, 'small.json': 's'}});
      const gist = await probe('readGist')(TOKEN, id);
      assert.equal(gist.files.get('big.json'), big);
      assert.equal(gist.files.get('small.json'), 's');
      const raw = loaded.gmRequests.filter((sent) =>
        sent.url.startsWith('https://gist.githubusercontent.com/'));
      assert.equal(raw.length, 1, 'only the truncated file');
      assert.equal(raw[0].headers.Authorization, undefined);
      assert.equal(raw[0].nocache, true);
      assert.equal(raw[0].anonymous, true);
    });

test('the raw host failing never reads as a Gist that is gone', async () => {
  // Final review R7: a 429 or a passing 404 there was 'missing', which a
  // sync takes for a deleted data Gist, and makes a new one.
  const {github, probe} = setup();
  const id = github.seed({files: {'big.json': 'x'.repeat(TRUNCATE_AT + 1)}});
  const handle = github.handle;
  let answer;
  github.handle = (request) => request.url.startsWith(
      'https://gist.githubusercontent.com/') ? answer : handle(request);
  const read = async (given) => {
    answer = given;
    const err = await failure(probe('readGist')(TOKEN, id));
    return [err.failure, err.status];
  };
  assert.deepEqual(await read({status: 404, body: '404: Not Found'}),
      ['server', 404]);
  assert.deepEqual(await read({status: 503, body: ''}), ['server', 503]);
  assert.deepEqual(await read({status: 403, body: ''}), ['server', 403]);
  // Too many requests: wait as long as it says, a minute when it does not.
  const before = Date.now();
  answer = {status: 429, body: 'Too Many Requests',
    headers: {'Retry-After': '120'}};
  const limited = await failure(probe('readGist')(TOKEN, id));
  assert.equal(limited.failure, 'rate');
  assert.ok(limited.extra.retryAt >= before + 120_000);
  assert.ok(limited.extra.retryAt <= Date.now() + 120_000);
  answer = {status: 429, body: ''};
  const unsaid = await failure(probe('readGist')(TOKEN, id));
  assert.ok(unsaid.extra.retryAt >= before + 60_000);
  assert.ok(unsaid.extra.retryAt <= Date.now() + 60_000);
  // The Gist itself gone is another matter.
  github.gists.delete(id);
  assert.equal((await failure(probe('readGist')(TOKEN, id))).failure,
      'missing');
});

test('a Gist says whose it is, whether it is secret and whether it is ' +
    'a fork', async () => {
  const {github, probe} = setup();
  const own = (gist, owner = OWNER_ID) => probe('isOwnSecret')(gist, owner);
  const read = async (spec) => {
    const id = github.seed({files: {'a.json': 'x'}, ...spec});
    const gist = await probe('readGist')(TOKEN, id);
    return {ownerId: gist.ownerId, secret: gist.secret, fork: gist.fork,
      own: own(gist)};
  };
  assert.deepEqual(await read({}),
      {ownerId: OWNER_ID, secret: true, fork: false, own: true});
  assert.deepEqual(await read({isPublic: true}),
      {ownerId: OWNER_ID, secret: false, fork: false, own: false});
  assert.deepEqual(await read({forkOf: {id: 'x', owner: STRANGER}}),
      {ownerId: OWNER_ID, secret: true, fork: true, own: false});
  // Its original deleted: another account still wrote its first version.
  assert.deepEqual(await read({authors: [STRANGER,
    {login: 'tester', id: OWNER_ID}]}),
  {ownerId: OWNER_ID, secret: true, fork: true, own: false});
  // A version with no account named (GitHub may give null) is no proof.
  assert.equal((await read({authors: [null]})).own, true);
  // The list says whose and whether secret, not what is a fork.
  const [listed] = await probe('findGistsWithFile')(TOKEN, 'a.json');
  assert.deepEqual([listed.ownerId, listed.secret, listed.fork],
      [OWNER_ID, true, undefined]);
  assert.equal(own(listed), true);
  // Nobody's Gists when the account is not known, and fields left out
  // prove nothing.
  assert.equal(own(listed, 0), false);
  assert.equal(own(listed, 8), false);
  const view = github.view.bind(github);
  github.view = (gist, withContent) => {
    const {owner: unused, public: unsaid, ...rest} = view(gist, withContent);
    return rest;
  };
  const bare = await probe('readGist')(TOKEN, listed.id);
  assert.deepEqual([bare.ownerId, bare.secret, own(bare)], [0, false, false]);
});

test('no request follows a redirect, and an answer from elsewhere is ' +
    'none', async () => {
  const {github, loaded, probe} = setup();
  const id = github.seed({files: {'a.json': 'one'}});
  await probe('readGist')(TOKEN, id);
  await probe('writeGistFiles')(TOKEN, id, {'a.json': 'two'});
  assert.ok(loaded.gmRequests.length >= 2);
  assert.ok(loaded.gmRequests.every((sent) => sent.redirect === 'error'));
  // A manager that followed one anyway says where it ended: not GitHub's
  // answer, whatever it holds.
  const handle = github.handle;
  github.handle = (request) => ({...handle(request),
    finalUrl: 'https://example.com/gists/x'});
  const err = await failure(probe('readGist')(TOKEN, id));
  assert.deepEqual([err.failure, err.status], ['network', 0]);
  // The same host, another path, is GitHub still.
  github.handle = (request) => ({...handle(request),
    finalUrl: `https://api.github.com/gists/${id}?x=1`});
  assert.equal((await probe('readGist')(TOKEN, id)).id, id);
});

test('a raw_url anywhere else is not followed', async () => {
  const {github, loaded, probe} = setup();
  const id = github.seed({files: {'big.json': 'x'.repeat(TRUNCATE_AT + 1)}});
  const view = github.view.bind(github);
  github.view = (gist, withContent) => {
    const shown = view(gist, withContent);
    shown.files['big.json'].raw_url = 'https://example.com/steal';
    return shown;
  };
  const err = await failure(probe('readGist')(TOKEN, id));
  assert.equal(err.failure, 'invalid');
  assert.ok(loaded.gmRequests.every((sent) =>
    !sent.url.startsWith('https://example.com')));
});

test('a read since an unchanged version answers 304, "unchanged"',
    async () => {
      // Final review R39: the version is the caller's to keep, so it
      // outlives the page.
      const {github, loaded, probe} = setup();
      const id = github.seed({files: {'a.json': 'one'}});
      const store = probe('gistFileStore')(TOKEN, id, 'a.json');
      const first = plain(await store.read());
      assert.deepEqual(first, {text: 'one', version: `a.json W/"${id}-1"`});
      assert.equal(
          await probe('gistFileStore')(TOKEN, id, 'a.json').read(
              first.version),
          'unchanged');
      // Another file's version says nothing of this one.
      assert.deepEqual(
          plain(await probe('gistFileStore')(TOKEN, id, 'b.json').read(
              first.version)),
          {text: null, version: `b.json W/"${id}-1"`});
      const reads = loaded.gmRequests.filter((sent) => sent.method === 'GET');
      assert.deepEqual(reads.map((sent) => sent.headers['If-None-Match']),
          [undefined, `W/"${id}-1"`, undefined]);
      assert.equal(await probe('readGist')(TOKEN, id, `W/"${id}-1"`), null);
      // Changed since: read whole, with its new version.
      await store.write('two');
      assert.deepEqual(plain(await store.read(first.version)),
          {text: 'two', version: `a.json W/"${id}-2"`});
    });

test('the store writes its file, keeps the others, reads the new text',
    async () => {
      const {github, loaded, probe} = setup();
      const id = github.seed({files: {'a.json': 'one', 'b.json': 'other'}});
      const store = probe('gistFileStore')(TOKEN, id, 'a.json');
      assert.equal((await store.read()).text, 'one');
      await store.write('two');
      assert.equal(github.gists.get(id).files.get('a.json'), 'two');
      assert.equal(github.gists.get(id).files.get('b.json'), 'other');
      const patch = loaded.gmRequests.find((sent) => sent.method === 'PATCH');
      assert.deepEqual(JSON.parse(patch.data),
          {files: {'a.json': {content: 'two'}}});
      assert.equal(patch.headers['If-Match'], undefined,
          'GitHub refuses If-Match on Gists (E.0)');
      assert.equal((await store.read()).text, 'two');
      const lastRead = loaded.gmRequests.at(-1);
      assert.equal(lastRead.headers['If-None-Match'], undefined,
          'a read since no version asks afresh');
    });

test('a file the Gist lacks reads as null; a gone Gist is "missing"',
    async () => {
      const {github, probe} = setup();
      const id = github.seed({files: {'a.json': 'one'}});
      assert.equal(
          (await probe('gistFileStore')(TOKEN, id, 'b.json').read()).text,
          null);
      github.gists.delete(id);
      const err = await failure(
          probe('gistFileStore')(TOKEN, id, 'a.json').read());
      assert.equal(err.failure, 'missing');
      assert.equal(err.status, 404);
    });

test('writing null removes a file', async () => {
  const {github, probe} = setup();
  const id = github.seed({files: {'a.json': 'one', 'b.json': 'two'}});
  await probe('writeGistFiles')(TOKEN, id, {'a.json': null});
  assert.deepEqual([...github.gists.get(id).files.keys()], ['b.json']);
});

test('deleting a Gist already gone is no error', async () => {
  const {github, probe} = setup();
  const id = github.seed({files: {'a.json': 'one'}});
  await probe('deleteGist')(TOKEN, id);
  assert.equal(github.gists.has(id), false);
  await probe('deleteGist')(TOKEN, id);
});

test('Gists with a file are found across pages, oldest first', async () => {
  const {github, loaded, probe} = setup();
  const keys = [];
  for (let n = 0; n < 250; n++) {
    const id = github.seed({description: `n${n}`,
      files: n === 3 || n === 120 || n === 249 ?
        {'pfp-key.json': 'k', 'other.txt': 'o'} : {'notes.md': 'x'}});
    if (n === 3 || n === 120 || n === 249) keys.push(id);
  }
  const found = await probe('findGistsWithFile')(TOKEN, 'pfp-key.json');
  assert.deepEqual(plain(found.map((gist) => gist.id)), keys);
  assert.deepEqual(plain([...found[0].fileNames].sort()),
      ['other.txt', 'pfp-key.json']);
  assert.ok(found[0].createdAt < found[1].createdAt);
  assert.deepEqual(loaded.gmRequests.map((sent) => new URL(sent.url).search),
      ['?per_page=100&page=1', '?per_page=100&page=2',
        '?per_page=100&page=3']);
});

test('a list of exactly 100 asks once more and stops at the empty page',
    async () => {
      const {github, loaded, probe} = setup();
      for (let n = 0; n < 100; n++) github.seed({files: {'a.md': 'x'}});
      assert.deepEqual(
          [...await probe('findGistsWithFile')(TOKEN, 'none.json')], []);
      assert.equal(loaded.gmRequests.length, 1, 'no Link: no next page');
    });

test('what each failure means', async () => {
  const {github, probe} = setup();
  const id = github.seed({files: {'a.json': 'one'}});
  const read = () => failure(probe('readGist')(TOKEN, id));
  const resetAt = Math.floor(Date.now() / 1000) + 600;

  github.failNext(401, {}, {message: 'Bad credentials'});
  let err = await read();
  assert.deepEqual([err.failure, err.status], ['auth', 401]);
  assert.match(err.message, /Bad credentials/);

  github.failNext(403, {'X-RateLimit-Remaining': '0',
    'X-RateLimit-Reset': String(resetAt)});
  err = await read();
  assert.deepEqual([err.failure, err.extra.retryAt], ['rate', resetAt * 1000]);

  const before = Date.now();
  github.failNext(403, {'Retry-After': '60'});
  err = await read();
  assert.equal(err.failure, 'rate');
  assert.ok(err.extra.retryAt >= before + 60000);

  github.failNext(429, {});
  assert.equal((await read()).failure, 'rate');

  // A secondary rate limit says so in its message only (P16).
  github.failNext(403, {}, {message: 'You have exceeded a secondary rate ' +
    'limit. Please wait a few minutes before you try again.'});
  err = await read();
  assert.equal(err.failure, 'rate');
  assert.ok(err.extra.retryAt >= before + 60000);

  github.failNext(403, {'X-Accepted-GitHub-Permissions': 'gists=write'},
      {message: 'Resource not accessible by personal access token'});
  err = await read();
  assert.deepEqual([err.failure, err.extra.permission],
      ['permission', 'gists=write']);

  github.failNext(404);
  assert.equal((await read()).failure, 'missing');
  github.failNext(422, {}, {message: 'Validation Failed'});
  assert.equal((await read()).failure, 'invalid');
  github.failNext(502);
  assert.equal((await read()).failure, 'server');
  github.failNext(200, {}, 'not json{');
  assert.equal((await read()).failure, 'invalid');
});

test('no answer is a network failure, and no error holds the token',
    async () => {
      const offline = loadScript();
      const err = await failure(offline.probe('readGist')(TOKEN, 'g1'));
      assert.deepEqual([err.failure, err.status], ['network', 0]);
      assert.equal(err.name, 'GitHubError');

      const {github, probe} = setup();
      github.failNext(401, {}, {message: `Bad credentials for ${TOKEN}`});
      const echoed = await failure(probe('readGist')(TOKEN, 'g1'));
      assert.equal(echoed.failure, 'auth');
      const wrong = await failure(probe('readGist')('gho_wrong', 'g1'));
      for (const thrown of [err, echoed, wrong]) {
        assert.doesNotMatch(String(thrown.message), /gho_/);
      }
    });

test('a read that names its files fetches only those whole: one account ' +
    'never downloads another\'s large file', async () => {
  const {github, loaded, probe} = setup();
  const big = (letter) => letter.repeat(TRUNCATE_AT + 10);
  const id = github.seed({files: {'mine.json': big('m'),
    'theirs.json': big('t'), 'readme.md': 'small'}});
  const raws = () => loaded.gmRequests.filter((sent) =>
    sent.url.startsWith('https://gist.githubusercontent.com/'))
      .map((sent) => sent.url.split('/').pop());
  const gist = await probe('readGist')(TOKEN, id, '', ['mine.json']);
  assert.deepEqual(raws(), ['mine.json']);
  assert.equal(gist.files.get('mine.json'), big('m'));
  // What the answer gave whole is there; what it cut short and no one
  // asked for is left out, never given in part.
  assert.equal(gist.files.get('readme.md'), 'small');
  assert.equal(gist.files.has('theirs.json'), false);
  // A file's store reads its own file only, and the other's raw host
  // failing is not in its way.
  const handle = github.handle;
  github.handle = (request) => request.url.endsWith('/theirs.json') ?
    {status: 429, body: 'Too Many Requests'} : handle(request);
  const store = probe('gistFileStore')(TOKEN, id, 'mine.json');
  assert.equal((await store.read()).text, big('m'));
  assert.deepEqual(raws(), ['mine.json', 'mine.json']);
  // With no names, every file whole, as before.
  github.handle = handle;
  const whole = await probe('readGist')(TOKEN, id);
  assert.equal(whole.files.get('theirs.json'), big('t'));
  assert.equal(raws().length, 4);
});
