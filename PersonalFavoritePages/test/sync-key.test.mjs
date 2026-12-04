/**
 * Sync's file format and key (feature E, E.3): the sealed file (gzip,
 * AES-GCM, bound to its key and account), the account's file name, the
 * key Gist and the data Gist it names by a tag, taken only from the
 * user's own secret Gists (final review R10, R11), against
 * test/fake-github.mjs.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadScript, plain} from './harness.mjs';
import {
  ACCESS, FakeGitHub, OWNER, OWNER_ID, STRANGER, TOKEN, tagFile,
} from './fake-github.mjs';

const KEY_FILE = 'pfp-sync-key.json';
const KEY_DESCRIPTION =
  'Danbooru Personal Favorite Pages: sync key (keep private)';
const DATA_DESCRIPTION =
  'Danbooru Personal Favorite Pages: synced list (encrypted)';

function setup(github = new FakeGitHub(), options = {}) {
  const loaded = loadScript({github: github.handle, ...options});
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

/** A key file as the script writes it, for seeding. */
function keyFile(keyId, tag, extra = {}) {
  return JSON.stringify({format: 'pfp-sync-key', version: 1, keyId,
    secret: Buffer.alloc(32, keyId.charCodeAt(0)).toString('base64'),
    tag, ...extra});
}

/**
 * Seeds a key pair as another device made it: the data Gist, named by
 * the key's tag, then the key Gist. Returns both ids and the tag.
 */
function seedPair(github, keyId, tag = keyId.replace(/./g,
    (letter) => (letter.charCodeAt(0) % 10))) {
  const dataGistId = github.seed({description: DATA_DESCRIPTION,
    files: {[tagFile(tag)]: 'readme'}});
  const keyGistId = github.seed({description: KEY_DESCRIPTION,
    files: {[KEY_FILE]: keyFile(keyId, tag)}});
  return {keyGistId, dataGistId, tag};
}

const KEY_A = {keyId: 'aaaaaaaaaaaaaaaa',
  secret: Buffer.alloc(32, 1).toString('base64')};
const KEY_B = {keyId: 'bbbbbbbbbbbbbbbb',
  secret: Buffer.alloc(32, 2).toString('base64')};

test('a sealed list opens again with its key, for its account', async () => {
  const {probe} = setup();
  const text = JSON.stringify({schema_version: 1, pages: [
    {title: '日本語のタイトル ✓', memo: 'x'.repeat(5000)}]});
  const sealed = await probe('seal')(KEY_A, 7, text);
  const file = JSON.parse(sealed);
  assert.deepEqual(Object.keys(file).sort(), ['data', 'format', 'keyId',
    'version']);
  assert.equal(file.format, 'pfp-sync');
  assert.equal(file.version, 1);
  assert.equal(file.keyId, KEY_A.keyId);
  assert.ok(!sealed.includes('タイトル') && !sealed.includes('xxxx'));
  // gzip first: 5,000 repeated characters take far less room.
  assert.ok(sealed.length < 1000, `${sealed.length} characters`);
  assert.equal(await probe('unseal')(KEY_A, 7, sealed), text);
  assert.equal(probe('sealedKeyId')(sealed), KEY_A.keyId);
  // A new IV every time.
  assert.notEqual(await probe('seal')(KEY_A, 7, text), sealed);
});

test('a large list is sealed and opened whole', async () => {
  const {probe} = setup();
  const pages = Array.from({length: 10000}, (_, i) => ({
    url: `https://danbooru.donmai.us/posts?tags=tag_${i}_${(i * 7919) % 10007}`,
    title: `Saved page ${i}`, memo: `memo ${i * 31}`}));
  const text = JSON.stringify({schema_version: 1, pages});
  const sealed = await probe('seal')(KEY_A, 7, text);
  assert.ok(sealed.length < text.length / 3, `${sealed.length} characters`);
  assert.equal(await probe('unseal')(KEY_A, 7, sealed), text);
});

test('a sealed file opens with nothing else', async () => {
  const {probe} = setup();
  const sealed = await probe('seal')(KEY_A, 7, '{"pages":[]}');
  const problem = async (key, userId, text) =>
    (await failure(probe('unseal')(key, userId, text))).problem;
  // Another key's number: read the key Gist again.
  assert.equal(await problem(KEY_B, 7, sealed), 'key');
  // The same number with other bytes, another account, a changed byte.
  assert.equal(await problem({...KEY_B, keyId: KEY_A.keyId}, 7, sealed),
      'corrupt');
  assert.equal(await problem(KEY_A, 8, sealed), 'corrupt');
  const file = JSON.parse(sealed);
  const bytes = Buffer.from(file.data, 'base64');
  bytes[bytes.length - 1] ^= 1;
  assert.equal(await problem(KEY_A, 7, JSON.stringify({...file,
    data: bytes.toString('base64')})), 'corrupt');
  assert.equal(await problem(KEY_A, 7, JSON.stringify({...file,
    data: 'AAAA'})), 'corrupt');
  // Another key number written in: bound into the seal.
  assert.equal(await problem({...KEY_A, keyId: 'cccccccccccccccc'}, 7,
      JSON.stringify({...file, keyId: 'cccccccccccccccc'})), 'corrupt');
  // A newer script's file is never taken for a broken one.
  assert.equal(await problem(KEY_A, 7, JSON.stringify({...file, version: 2})),
      'version');
  assert.equal(await problem(KEY_A, 7, '{"pages":[]}'), 'format');
  assert.equal(await problem(KEY_A, 7, 'not json'), 'format');
  assert.equal(await problem(KEY_A, 7, ''), 'format');
  const err = await failure(probe('unseal')(KEY_B, 7, sealed));
  assert.equal(err.name, 'SyncFileError');
  assert.ok(!err.message.includes(KEY_A.secret));
});

test('a file that unpacks to more than an import may hold is refused',
    async () => {
      const {probe} = setup();
      // 81 MiB of one character packs into about 80 KiB.
      const sealed = await probe('seal')(KEY_A, 7, ' '.repeat(81 << 20));
      assert.ok(sealed.length < 200_000);
      const err = await failure(probe('unseal')(KEY_A, 7, sealed));
      assert.equal(err.problem, 'corrupt');
    });

test('an account\'s file name hides its id and is the same on every device',
    async () => {
      const {probe} = setup();
      const name = await probe('dataFileName')(KEY_A, 12345);
      assert.match(name, /^pfp-[0-9a-f]{32}\.json$/);
      assert.ok(!name.includes('12345'));
      const other = setup().probe;
      assert.equal(await other('dataFileName')(KEY_A, 12345), name);
      assert.notEqual(await probe('dataFileName')(KEY_A, 12346), name);
      assert.notEqual(await probe('dataFileName')(KEY_B, 12345), name);
    });

test('the first device makes the key Gist and the data Gist', async () => {
  const {github, probe} = setup();
  github.seed({description: 'something else', files: {'notes.txt': 'hi'}});
  const {key, made} = plain(await probe('setUpKey')(ACCESS));
  assert.equal(made, true);
  assert.equal(github.gists.size, 3);
  const keyGist = github.gists.get(key.keyGistId);
  const dataGist = github.gists.get(key.dataGistId);
  assert.equal(keyGist.public, false);
  assert.equal(dataGist.public, false);
  assert.equal(keyGist.description, KEY_DESCRIPTION);
  assert.equal(dataGist.description, DATA_DESCRIPTION);
  assert.deepEqual([...keyGist.files.keys()], [KEY_FILE]);
  // The data Gist is named by the key's tag, in its readme's name.
  assert.match(key.tag, /^[0-9a-f]{16}$/);
  assert.deepEqual([...dataGist.files.keys()], [tagFile(key.tag)]);
  assert.match(dataGist.files.get(tagFile(key.tag)), /do not edit/);
  const file = JSON.parse(keyGist.files.get(KEY_FILE));
  assert.deepEqual(Object.keys(file).sort(),
      ['format', 'keyId', 'note', 'secret', 'tag', 'version']);
  assert.equal(file.format, 'pfp-sync-key');
  assert.equal(file.version, 1);
  assert.equal(file.keyId, key.keyId);
  assert.equal(file.secret, key.secret);
  assert.equal(file.tag, key.tag);
  assert.match(file.note, /never share/);
  assert.match(key.keyId, /^[0-9a-f]{16}$/);
  assert.equal(Buffer.from(key.secret, 'base64').length, 32);
  assert.ok(key.etag, 'the key Gist is read back, ETag and all');
  // The key opens what it seals.
  const sealed = await probe('seal')(key, 1, 'list');
  assert.equal(await probe('unseal')(key, 1, sealed), 'list');
});

test('neither Gist says where the other is', async () => {
  const {github, probe} = setup();
  // Long ids: a short one such as g1 turns up in a random secret now and
  // then.
  github.next = 7301946285113;
  const {key} = plain(await probe('setUpKey')(ACCESS));
  const text = (id) => JSON.stringify([github.gists.get(id).description,
    ...github.gists.get(id).files]);
  // The key Gist's link alone: the key, and no way to the list.
  assert.ok(!text(key.keyGistId).includes(key.dataGistId));
  // The data Gist's link alone: the tag, which opens nothing.
  assert.ok(!text(key.dataGistId).includes(key.keyGistId));
  assert.ok(!text(key.dataGistId).includes(key.secret));
  assert.ok(!text(key.dataGistId).includes(key.keyId));
});

test('every key is new', async () => {
  const one = plain(await setup().probe('setUpKey')(ACCESS)).key;
  const two = plain(await setup().probe('setUpKey')(ACCESS)).key;
  assert.notEqual(one.keyId, two.keyId);
  assert.notEqual(one.secret, two.secret);
  assert.notEqual(one.tag, two.tag);
});

test('another device finds the key and makes nothing', async () => {
  const github = new FakeGitHub();
  const first = plain(await setup(github).probe('setUpKey')(ACCESS)).key;
  // Enough other Gists that the key Gist is on the list's third page.
  for (let i = 0; i < 230; i++) {
    github.seed({files: {[`other${i}.txt`]: 'x'}});
  }
  const {loaded, probe} = setup(github);
  const {key, made} = plain(await probe('setUpKey')(ACCESS));
  assert.equal(made, false);
  // The key as the first has it; where the data Gist is, it has yet to
  // look.
  assert.deepEqual({...key, etag: ''}, {...first, etag: '', dataGistId: ''});
  const located = plain(await probe('locateDataGist')(ACCESS, key));
  assert.deepEqual({...located, etag: ''}, {...first, etag: ''});
  assert.equal(github.gists.size, 232);
  assert.ok(loaded.gmRequests.every((r) => r.method === 'GET'));
});

test('of two devices that set up at once, the older key Gist wins',
    async () => {
      const github = new FakeGitHub();
      const older = seedPair(github, 'aaaaaaaaaaaaaaaa');
      const later = seedPair(github, 'bbbbbbbbbbbbbbbb');
      const other = github.seed({files: {'notes.txt': 'mine'}});
      const {probe} = setup(github);
      const found = plain(await probe('findKey')(ACCESS));
      assert.equal(found.keyId, 'aaaaaaaaaaaaaaaa');
      assert.equal(found.keyGistId, older.keyGistId);
      assert.equal(found.tag, older.tag);
      // The later pair goes, its data Gist found by its key's tag.
      assert.deepEqual([...github.gists.keys()],
          [older.dataGistId, older.keyGistId, other]);
      assert.ok(!github.gists.has(later.keyGistId));
    });

test('two key Gists made in the same second: every device picks one',
    async () => {
      const github = new FakeGitHub();
      const first = seedPair(github, 'aaaaaaaaaaaaaaaa');
      const second = seedPair(github, 'bbbbbbbbbbbbbbbb');
      const when = github.gists.get(first.keyGistId).created_at;
      github.gists.get(second.keyGistId).created_at = when;
      // The list is newest first: the later id comes first in it.
      const found = plain(await setup(github).probe('findKey')(ACCESS));
      assert.equal(found.keyGistId, first.keyGistId);
      assert.ok(!github.gists.has(second.keyGistId));
    });

test('a device that set up just after another gives way to it', async () => {
  const github = new FakeGitHub();
  const older = seedPair(github, 'aaaaaaaaaaaaaaaa');
  // GitHub's list lags: the first look finds nothing.
  github.failNext(200, {}, []);
  const {probe} = setup(github);
  const {key, made} = plain(await probe('setUpKey')(ACCESS));
  assert.equal(made, false);
  assert.equal(key.keyGistId, older.keyGistId);
  // Its own pair is gone again.
  assert.deepEqual([...github.gists.keys()],
      [older.dataGistId, older.keyGistId]);
});

test('a pair the list does not show yet is the device\'s own', async () => {
  const github = new FakeGitHub();
  let lists = 0;
  // Both looks at the list come back empty.
  const {probe} = setup(github, {github: (request) =>
    /\/gists\?/.test(request.url) && ++lists ? {status: 200, body: []} :
      github.handle(request)});
  const {key, made} = plain(await probe('setUpKey')(ACCESS));
  assert.equal(made, true);
  assert.equal(lists, 2);
  assert.deepEqual([...github.gists.keys()].sort(),
      [key.dataGistId, key.keyGistId].sort());
  assert.ok(github.gists.get(key.dataGistId).files.has(tagFile(key.tag)));
});

test('a key file the script cannot use is passed over, never deleted',
    async () => {
      const github = new FakeGitHub();
      const own = github.seed({files: {[KEY_FILE]: '{"mine": true}'}});
      // One from before the key file held a tag (it named the data Gist).
      const old = github.seed({files: {[KEY_FILE]: JSON.stringify({
        format: 'pfp-sync-key', version: 1, keyId: 'cccccccccccccccc',
        secret: Buffer.alloc(32, 3).toString('base64'), dataGistId: 'g1'})}});
      const pair = seedPair(github, 'aaaaaaaaaaaaaaaa');
      const {probe} = setup(github);
      assert.equal(plain(await probe('findKey')(ACCESS)).keyGistId,
          pair.keyGistId);
      assert.ok(github.gists.has(own));
      assert.ok(github.gists.has(old));
      // A newer script's key: never replaced by a second key.
      const newer = new FakeGitHub();
      newer.seed({files: {[KEY_FILE]: keyFile('aaaaaaaaaaaaaaaa',
          '1111111111111111', {version: 2})}});
      const err = await failure(setup(newer).probe('setUpKey')(ACCESS));
      assert.equal(err.problem, 'version');
      assert.equal(newer.gists.size, 1);
    });

test('a key file in a Gist that is not the user\'s own secret one is ' +
    'never taken, and nothing is deleted for it', async () => {
  // What someone else wrote can reach the user's list of Gists: a Gist
  // they forked holds its files. Its key would be one a stranger knows.
  const planted = (github, spec) => github.seed({
    description: KEY_DESCRIPTION,
    files: {[KEY_FILE]: keyFile('eeeeeeeeeeeeeeee', '9999999999999999')},
    ...spec});
  const kinds = {
    'a public fork': {isPublic: true, forkOf: {id: 'x1', owner: STRANGER},
      authors: [STRANGER]},
    'a secret fork': {forkOf: {id: 'x1', owner: STRANGER},
      authors: [STRANGER]},
    'a fork whose original is gone': {authors: [STRANGER,
      {login: OWNER, id: OWNER_ID}]},
    'one made public': {isPublic: true},
  };
  for (const [kind, spec] of Object.entries(kinds)) {
    // Older than the real pair: the oldest would win.
    const github = new FakeGitHub();
    const fake = planted(github, spec);
    const real = seedPair(github, 'aaaaaaaaaaaaaaaa');
    // A data Gist for the planted key's tag would be the next to go.
    const bait = github.seed({files: {[tagFile('9999999999999999')]: 'x'}});
    const all = [...github.gists.keys()];
    const {loaded, probe} = setup(github);
    const found = plain(await probe('findKey')(ACCESS));
    assert.equal(found.keyGistId, real.keyGistId, kind);
    assert.equal(found.keyId, 'aaaaaaaaaaaaaaaa', kind);
    assert.deepEqual([...github.gists.keys()], all, kind);
    assert.ok(loaded.gmRequests.every((r) => r.method === 'GET'), kind);
    // Newer than the real pair: it would be the one to clean up.
    const later = new FakeGitHub();
    const pair = seedPair(later, 'aaaaaaaaaaaaaaaa');
    planted(later, spec);
    const before = [...later.gists.keys()];
    assert.equal(plain(await setup(later).probe('findKey')(ACCESS))
        .keyGistId, pair.keyGistId, kind);
    assert.deepEqual([...later.gists.keys()], before, kind);
    // Alone: the user has no key, and gets a new one beside it.
    const alone = new FakeGitHub();
    const only = planted(alone, spec);
    const {key, made} = plain(await setup(alone).probe('setUpKey')(ACCESS));
    assert.equal(made, true, kind);
    assert.notEqual(key.keyGistId, only, kind);
    assert.notEqual(key.keyId, 'eeeeeeeeeeeeeeee', kind);
    assert.ok(alone.gists.has(only), kind);
    assert.ok(fake && bait);
  }
});

test('a key Gist that stops being the user\'s own secret one counts as ' +
    'gone', async () => {
  const github = new FakeGitHub();
  const {probe} = setup(github);
  const {key} = plain(await probe('setUpKey')(ACCESS));
  const gist = github.gists.get(key.keyGistId);
  gist.public = true;
  gist.revision++;
  assert.equal(plain(await probe('checkKey')(ACCESS, key)).state, 'gone');
  assert.equal(plain(await probe('locateDataGist')(ACCESS, key)), null);
  assert.equal(github.gists.size, 2);
  // Another account's Gist by the same id is no key either.
  gist.public = false;
  gist.revision++;
  assert.equal(plain(await probe('checkKey')({...ACCESS, owner: 8}, key))
      .state, 'gone');
});

test('a data Gist is the user\'s own secret one that holds the tag\'s file',
    async () => {
      const github = new FakeGitHub();
      // Older than the real one: the oldest would be taken.
      const tag = '1111111111111111';
      const fork = github.seed({files: {[tagFile(tag)]: 'planted'},
        forkOf: {id: 'x1', owner: STRANGER}, authors: [STRANGER]});
      const open = github.seed({files: {[tagFile(tag)]: 'public'},
        isPublic: true});
      const pair = seedPair(github, 'aaaaaaaaaaaaaaaa', tag);
      const {probe} = setup(github);
      const key = plain(await probe('findKey')(ACCESS));
      assert.equal(plain(await probe('locateDataGist')(ACCESS, key))
          .dataGistId, pair.dataGistId);
      // With the real one gone, a new one is made: the others are no
      // more the user's list than before, and stay.
      github.gists.delete(pair.dataGistId);
      const made = plain(await probe('locateDataGist')(ACCESS, key));
      assert.ok(![fork, open, pair.dataGistId].includes(made.dataGistId));
      assert.ok(github.gists.has(fork) && github.gists.has(open));
    });

test('nothing is left when setting up fails', async () => {
  const github = new FakeGitHub();
  let count = 0;
  // The list, the data Gist, then the key Gist fails.
  const {probe} = setup(github, {github: (request) =>
    ++count === 3 ? {status: 502, body: {message: 'Bad Gateway'}} :
      github.handle(request)});
  const err = await failure(probe('setUpKey')(ACCESS));
  assert.equal(err.failure, 'server');
  assert.equal(github.gists.size, 0);
  // A wrong token makes nothing either.
  const other = new FakeGitHub();
  const denied = await failure(setup(other).probe('setUpKey')(
      {...ACCESS, token: 'gho_wrong'}));
  assert.equal(denied.failure, 'auth');
  assert.equal(other.gists.size, 0);
});

test('checking the key costs no download while nothing moved', async () => {
  const github = new FakeGitHub();
  const {loaded, probe} = setup(github);
  const {key} = plain(await probe('setUpKey')(ACCESS));
  const sent = loaded.gmRequests.length;
  const same = plain(await probe('checkKey')(ACCESS, key));
  assert.equal(same.state, 'same');
  assert.equal(loaded.gmRequests.length, sent + 1);
  assert.equal(loaded.gmRequests.at(-1).headers['If-None-Match'], key.etag);
  // Another device made the data Gist again: a new tag.
  const gist = github.gists.get(key.keyGistId);
  const file = JSON.parse(gist.files.get(KEY_FILE));
  github.handle({method: 'PATCH', url: `https://api.github.com/gists/${gist.id}`,
    headers: {Authorization: `Bearer ${TOKEN}`},
    data: JSON.stringify({files: {[KEY_FILE]: {content:
      JSON.stringify({...file, tag: '7777777777777777'})}}})});
  const changed = plain(await probe('checkKey')(ACCESS, key));
  assert.equal(changed.state, 'changed');
  assert.equal(changed.key.tag, '7777777777777777');
  // Where that tag's Gist is, the device has to look.
  assert.equal(changed.key.dataGistId, '');
  assert.equal(changed.key.keyId, key.keyId);
  assert.notEqual(changed.key.etag, key.etag);
  // Only the description changed: the same key, a newer ETag, and the
  // data Gist the device knew.
  const known = {...changed.key, dataGistId: 'g9'};
  gist.description = 'renamed';
  gist.revision++;
  const renamed = plain(await probe('checkKey')(ACCESS, known));
  assert.equal(renamed.state, 'same');
  assert.equal(renamed.key.dataGistId, 'g9');
  assert.notEqual(renamed.key.etag, changed.key.etag);
  // The key file removed, then the Gist deleted.
  gist.files.delete(KEY_FILE);
  gist.files.set('other.txt', 'x');
  gist.revision++;
  assert.equal(plain(await probe('checkKey')(ACCESS, renamed.key)).state,
      'gone');
  github.gists.delete(gist.id);
  assert.equal(plain(await probe('checkKey')(ACCESS, renamed.key)).state,
      'gone');
});

test('a deleted data Gist is made again under a new tag, written into ' +
    'the key file', async () => {
  const github = new FakeGitHub();
  const {probe} = setup(github);
  const {key} = plain(await probe('setUpKey')(ACCESS));
  github.gists.delete(key.dataGistId);
  const now = plain(await probe('locateDataGist')(ACCESS, key));
  assert.notEqual(now.dataGistId, key.dataGistId);
  assert.notEqual(now.tag, key.tag);
  assert.equal(now.keyId, key.keyId);
  assert.equal(now.secret, key.secret);
  const dataGist = github.gists.get(now.dataGistId);
  assert.equal(dataGist.description, DATA_DESCRIPTION);
  assert.equal(dataGist.public, false);
  assert.deepEqual([...dataGist.files.keys()], [tagFile(now.tag)]);
  const file = JSON.parse(github.gists.get(key.keyGistId).files
      .get(KEY_FILE));
  assert.equal(file.tag, now.tag);
  assert.equal(file.secret, key.secret);
  assert.equal(file.dataGistId, undefined);
  // A second device that missed it takes the new one, making none.
  const before = github.gists.size;
  const second = plain(await setup(github).probe('locateDataGist')(
      ACCESS, key));
  assert.equal(second.dataGistId, now.dataGistId);
  assert.equal(second.tag, now.tag);
  assert.equal(github.gists.size, before);
});

test('no data Gist is made when the key Gist is gone too', async () => {
  const github = new FakeGitHub();
  const {probe} = setup(github);
  const {key} = plain(await probe('setUpKey')(ACCESS));
  github.gists.delete(key.dataGistId);
  github.gists.delete(key.keyGistId);
  assert.equal(plain(await probe('locateDataGist')(ACCESS, key)), null);
  assert.equal(github.gists.size, 0);
});

test('of two devices making the data Gist again, the key file\'s last ' +
    'word holds and the other\'s is deleted', async () => {
  const github = new FakeGitHub();
  const {key} = plain(await setup(github).probe('setUpKey')(ACCESS));
  github.gists.delete(key.dataGistId);
  const theirTag = '2222222222222222';
  const theirs = github.seed({description: DATA_DESCRIPTION,
    files: {[tagFile(theirTag)]: 'readme'}});
  // Another device writes the key file right after this one does.
  const {probe} = setup(github, {github: (request) => {
    const answer = github.handle(request);
    if (request.method === 'PATCH') {
      const gist = github.gists.get(key.keyGistId);
      const file = JSON.parse(gist.files.get(KEY_FILE));
      gist.files.set(KEY_FILE, JSON.stringify({...file, tag: theirTag}));
      gist.revision++;
    }
    return answer;
  }});
  const result = plain(await probe('locateDataGist')(ACCESS, key));
  assert.equal(result.tag, theirTag);
  assert.equal(result.dataGistId, theirs);
  assert.deepEqual([...github.gists.keys()].sort(),
      [key.keyGistId, theirs].sort());
});

test('starting afresh: a new key, the old data Gist deleted', async () => {
  const github = new FakeGitHub();
  const {probe} = setup(github);
  const {key} = plain(await probe('setUpKey')(ACCESS));
  github.gists.delete(key.keyGistId);
  // A Gist the device's copy might name is not what goes: the one that
  // holds the old key's tag is, and only as the user's own.
  const other = github.seed({files: {'notes.txt': 'mine'}});
  const {key: fresh, made} = plain(await probe('startAfresh')(ACCESS,
      {...key, dataGistId: other}));
  assert.equal(made, true);
  assert.notEqual(fresh.keyId, key.keyId);
  assert.notEqual(fresh.secret, key.secret);
  assert.notEqual(fresh.tag, key.tag);
  assert.ok(!github.gists.has(key.dataGistId));
  assert.deepEqual([...github.gists.keys()].sort(),
      [fresh.dataGistId, fresh.keyGistId, other].sort());
  // Another device already started afresh: its key is taken.
  const second = setup(github).probe;
  const again = plain(await second('startAfresh')(ACCESS, key));
  assert.equal(again.made, false);
  assert.equal(again.key.keyId, fresh.keyId);
  assert.equal(github.gists.size, 3);
});

test('the device keeps its copy of the key in the manager\'s storage',
    async () => {
      const github = new FakeGitHub();
      const gmValues = new Map();
      const {probe} = setup(github, {gmValues});
      assert.equal(probe('readLocalKey')(), null);
      const {key} = plain(await probe('setUpKey')(ACCESS));
      probe('saveLocalKey')(key);
      assert.deepEqual([...gmValues.keys()], ['syncKey']);
      // Another tab of the browser reads the same copy.
      const tab = setup(github, {gmValues}).probe;
      assert.deepEqual(plain(tab('readLocalKey')()), key);
      // A device that has yet to find the data Gist.
      probe('saveLocalKey')({...key, dataGistId: ''});
      assert.equal(plain(tab('readLocalKey')()).dataGistId, '');
      const {tag: unused, ...untagged} = key;
      for (const broken of [{...key, secret: 'short'}, {...key, keyId: 'x'},
        {...key, dataGistId: '../x'}, {...key, etag: 1}, {...key, tag: 'x'},
        untagged, 'text']) {
        gmValues.set('syncKey', JSON.stringify(broken));
        assert.equal(tab('readLocalKey')(), null);
      }
      probe('saveLocalKey')(key);
      tab('forgetLocalKey')();
      assert.equal(gmValues.size, 0);
      assert.equal(probe('readLocalKey')(), null);
    });
