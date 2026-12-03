/**
 * Sync's store (feature E, E.2): requests to GitHub and the user's Gists,
 * against test/fake-github.mjs, which follows GitHub as the E.0 spike
 * found it on the site (TASK.md).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadScript, plain} from './harness.mjs';
import {FakeGitHub, TOKEN, TRUNCATE_AT} from './fake-github.mjs';

function setup() {
  const github = new FakeGitHub();
  const loaded = loadScript({github: github.handle});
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

test('an unchanged Gist answers 304 and the store keeps its copy',
    async () => {
      const {github, loaded, probe} = setup();
      const id = github.seed({files: {'a.json': 'one'}});
      const store = probe('gistFileStore')(TOKEN, id, 'a.json');
      assert.equal(await store.read(), 'one');
      assert.equal(await store.read(), 'one');
      const reads = loaded.gmRequests.filter((sent) => sent.method === 'GET');
      assert.equal(reads[0].headers['If-None-Match'], undefined);
      assert.equal(reads[1].headers['If-None-Match'], `W/"${id}-1"`);
      assert.equal(await probe('readGist')(TOKEN, id, `W/"${id}-1"`), null);
    });

test('the store writes its file, keeps the others, reads the new text',
    async () => {
      const {github, loaded, probe} = setup();
      const id = github.seed({files: {'a.json': 'one', 'b.json': 'other'}});
      const store = probe('gistFileStore')(TOKEN, id, 'a.json');
      assert.equal(await store.read(), 'one');
      await store.write('two');
      assert.equal(github.gists.get(id).files.get('a.json'), 'two');
      assert.equal(github.gists.get(id).files.get('b.json'), 'other');
      const patch = loaded.gmRequests.find((sent) => sent.method === 'PATCH');
      assert.deepEqual(JSON.parse(patch.data),
          {files: {'a.json': {content: 'two'}}});
      assert.equal(patch.headers['If-Match'], undefined,
          'GitHub refuses If-Match on Gists (E.0)');
      assert.equal(await store.read(), 'two');
      const lastRead = loaded.gmRequests.at(-1);
      assert.equal(lastRead.headers['If-None-Match'], undefined,
          'after a write the next read asks afresh');
    });

test('a file the Gist lacks reads as null; a gone Gist is "missing"',
    async () => {
      const {github, probe} = setup();
      const id = github.seed({files: {'a.json': 'one'}});
      assert.equal(await probe('gistFileStore')(TOKEN, id, 'b.json').read(),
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
