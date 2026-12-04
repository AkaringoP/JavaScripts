import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, plain, press, putPageState, seed, settle, storedRecords,
  waitFor} from './harness.mjs';
import {FakeGitHub, TOKEN} from './fake-github.mjs';

// Feature B's daily checks (features/page-status.ts). Danbooru's answers
// follow danbooru/danbooru 317f586 (TASK B.1).

const ME = {id: 1, name: 'tester'};
const at = (path) => SITE + path;

/**
 * Danbooru as the checks see it: each list answers with the records it
 * holds among those asked for. `world` holds rows by id (tags by name,
 * `aliases` by old tag as {to, category}; `burs` is a list).
 * @param {!Object} world
 * @param {function(!URL): boolean=} fail Requests answered with a 500.
 */
function danbooru(world, fail = () => false) {
  return async (href) => {
    const url = new URL(href, SITE);
    const params = url.searchParams;
    if (fail(url)) return jsonResponse({success: false}, 500);
    const list = (name) => params.get(name).split(',').map(Number);
    const pick = (table, ids) => ids.filter((id) => table && id in table)
        .map((id) => ({id, ...table[id]}));
    const burs = world.burs || [];
    switch (url.pathname) {
      case '/posts.json':
        return jsonResponse(pick(world.posts,
            params.get('tags').replace(/^id:/, '').split(',').map(Number)));
      case '/pools.json':
        return jsonResponse(pick(world.pools, list('search[id]')));
      case '/comments.json':
        return jsonResponse(pick(world.comments, list('search[id]')));
      case '/forum_topics.json':
        return jsonResponse(pick(world.topics, list('search[id]')));
      case '/forum_posts.json':
        return jsonResponse(pick(world.forumPosts, list('search[id]')));
      case '/artists.json': {
        if (params.has('search[id]')) {
          return jsonResponse(pick(world.artists, list('search[id]')));
        }
        // Merged artists' new names; Danbooru's names are lower case.
        const names = params.get('search[name_space]').split(' ');
        const live = params.get('search[is_deleted]') === 'false';
        return jsonResponse(Object.entries(world.artists || {})
            .filter(([, row]) => names.includes(row.name) &&
              !(live && row.is_deleted))
            .map(([id, row]) => ({id: Number(id), name: row.name})));
      }
      case '/tag_aliases.json':
        return jsonResponse(params.get('search[antecedent_name_space]')
            .split(' ').filter((tag) => world.aliases && tag in world.aliases)
            .map((tag) => ({antecedent_name: tag,
              consequent_name: world.aliases[tag].to,
              consequent_tag: {category: world.aliases[tag].category}})));
      case '/tags.json':
        return jsonResponse(params.get('search[name_space]').split(' ')
            .filter((name) => world.tags && name in world.tags)
            .map((name) => ({name, ...world.tags[name]})));
      case '/bulk_update_requests.json': {
        let rows = burs;
        if (params.has('search[id]')) {
          const ids = list('search[id]');
          rows = rows.filter((bur) => ids.includes(bur.id));
        }
        if (params.has('search[forum_post_id]')) {
          const ids = list('search[forum_post_id]');
          rows = rows.filter((bur) => ids.includes(bur.forum_post_id));
        }
        if (params.has('search[forum_topic_id]')) {
          const ids = list('search[forum_topic_id]');
          rows = rows.filter((bur) => ids.includes(bur.forum_topic_id));
        }
        if (params.has('search[status]')) {
          rows = rows.filter((bur) => bur.status === params.get('search[status]'));
        }
        const limit = Number(params.get('limit'));
        const page = Number(params.get('page') || 1);
        return jsonResponse(rows.slice((page - 1) * limit, page * limit));
      }
      default:
        throw new Error(`unexpected request ${href}`);
    }
  };
}

/** A script on a blank page, answered by `respond`. */
function script(respond, indexedDB = new IDBFactory()) {
  return loadScript({url: `${SITE}/static/blank`, fetch: respond, indexedDB});
}

/**
 * @param {!Loaded} pfp
 * @return {!Promise<!Object<string, ?Object>>} Each saved page's findings
 *     (its check without the time) by path; null when never checked.
 */
async function findingsByPath(pfp) {
  const states = await pfp.probe('listPageStates')(1);
  const found = {};
  for (const record of await storedRecords(pfp)) {
    const check = states.get(record.id)?.check;
    let findings = null;
    if (check) {
      const {checkedAt, ...rest} = plain(check);
      assert.ok(Number.isFinite(checkedAt));
      findings = rest;
    }
    found[record.url.slice(SITE.length)] = findings;
  }
  return found;
}

/** The paths asked for, without their queries. */
const paths = (pfp) => pfp.requests.map((r) => new URL(r, SITE).pathname);

const WORLD = {
  posts: {1: {is_deleted: true}, 2: {is_banned: true}, 4: {}},
  pools: {5: {is_deleted: true}},
  topics: {7: {is_deleted: true, is_locked: true}, 8: {}},
  forumPosts: {9: {}, 11: {}},
  comments: {12: {is_deleted: true}},
  artists: {
    13: {name: 'User_Old', is_deleted: true,
      tag_alias: {consequent_name: 'new_name'}},
    14: {name: 'banned_one', is_banned: true, tag_alias: null},
  },
  burs: [
    {id: 15, status: 'rejected', forum_topic_id: 99, forum_post_id: 98},
    {id: 20, status: 'pending', forum_topic_id: 7, forum_post_id: 9},
    {id: 21, status: 'pending', forum_topic_id: 7, forum_post_id: 30},
    {id: 22, status: 'processing', forum_topic_id: 8, forum_post_id: 11},
  ],
  tags: {
    blue_sky: {is_deprecated: true, post_count: 5, category: 0},
    empty_tag: {is_deprecated: false, post_count: 0, category: 0},
    touhou: {is_deprecated: false, post_count: 100, category: 3},
  },
};

const SAVED = [
  '/posts/1', '/posts/2', '/posts/3', '/posts/4', '/pools/5', '/pools/6',
  '/forum_topics/7?page=last', '/forum_topics/8', '/forum_posts/9',
  '/forum_posts/10', '/forum_posts/11', '/comments/12', '/artists/13',
  '/artists/14', '/bulk_update_requests/15', '/bulk_update_requests/16',
  '/wiki_pages/blue_sky', '/wiki_pages/empty_tag', '/wiki_pages/help:foo',
  '/wiki_pages/touhou', '/posts?tags=blue_sky',
];

test('each saved page gets what Danbooru says about it', async () => {
  const pfp = script(danbooru(WORLD));
  await seed(pfp, [
    ...SAVED.map((url) => ({url})),
    {url: '/posts/40', userId: 2},
  ]);
  await pfp.probe('checkPageStates')(ME);
  assert.deepEqual(await findingsByPath(pfp), {
    '/posts/1': {deleted: true},
    '/posts/2': {banned: true},
    '/posts/3': {missing: true},
    '/posts/4': {},
    '/pools/5': {deleted: true},
    '/pools/6': {missing: true},
    '/forum_topics/7?page=last': {deleted: true, locked: true,
      pendingBurs: 2},
    '/forum_topics/8': {},
    '/forum_posts/9': {bur: 'pending'},
    '/forum_posts/10': {missing: true},
    '/forum_posts/11': {bur: 'processing'},
    '/comments/12': {deleted: true},
    '/artists/13': {deleted: true, aliasedTo: 'new_name'},
    '/artists/14': {banned: true},
    '/bulk_update_requests/15': {bur: 'rejected'},
    '/bulk_update_requests/16': {missing: true},
    '/wiki_pages/blue_sky': {deprecated: true},
    '/wiki_pages/empty_tag': {empty: true},
    '/wiki_pages/help:foo': {},
    '/wiki_pages/touhou': {},
    '/posts?tags=blue_sky': null,
  });
  const posts = new URL(pfp.requests.find((r) => r.includes('/posts.json')),
      SITE).searchParams;
  assert.equal(posts.get('tags'), 'id:1,2,3,4',
      'another account\'s post is not asked about');
  assert.equal(posts.get('limit'), '200');
  assert.equal(posts.get('only'), 'id,is_deleted,is_banned');
  assert.deepEqual(paths(pfp), [
    '/tag_aliases.json', '/posts.json', '/pools.json', '/forum_topics.json',
    '/bulk_update_requests.json', '/forum_posts.json',
    '/bulk_update_requests.json', '/comments.json', '/artists.json',
    '/artists.json', '/bulk_update_requests.json', '/tags.json',
  ], 'one request per list, aliases first, then kinds in order; the ' +
      'merged artist\'s new name is looked up');
  const artists = new URL(pfp.requests.find((r) =>
    r.includes('/artists.json')), SITE).searchParams;
  assert.equal(artists.get('only'),
      'id,name,is_deleted,is_banned,tag_alias[consequent_name]');
  const pending = new URL(pfp.requests[4], SITE).searchParams;
  assert.equal(pending.get('search[status]'), 'pending');
});

test('ids go in batches Danbooru answers whole', async () => {
  const pfp = script(danbooru({}));
  // 201 posts: one page of /posts.json holds 200. 700 pools with
  // four-digit ids: the characters run out before 1,000 ids.
  await seed(pfp, [
    ...Array.from({length: 201}, (_, i) => ({url: `/posts/${i + 1}`})),
    ...Array.from({length: 700}, (_, i) => ({url: `/pools/${i + 1000}`})),
  ]);
  await pfp.probe('checkPageStates')(ME);
  const asked = (path, param, prefix = '') => pfp.requests
      .filter((r) => new URL(r, SITE).pathname === path)
      .map((r) => new URL(r, SITE).searchParams.get(param)
          .slice(prefix.length).split(','));
  const posts = asked('/posts.json', 'tags', 'id:');
  assert.deepEqual(posts.map((ids) => ids.length), [200, 1]);
  const pools = asked('/pools.json', 'search[id]');
  assert.equal(pools.length, 2);
  const queryLength = (text) =>
    new URLSearchParams({q: text}).toString().length - 2;
  for (const ids of pools) {
    assert.ok(ids.length <= 1000);
    assert.ok(queryLength(ids.join(',')) <= 4000);
  }
  assert.equal(pools.flat().length, 700);
  const found = Object.values(await findingsByPath(pfp));
  assert.equal(found.length, 901);
  assert.ok(found.every((f) => f.missing === true));
});

test('tag names go 500 a request, a list search\'s most', async () => {
  // Short names: 501 fit in the characters a request takes, but Danbooru
  // answers a list of more than 500 with 422 (Searchable, 8f97937).
  const pfp = script(danbooru({}));
  await seed(pfp, Array.from({length: 501},
      (_, i) => ({url: `/wiki_pages/t${i}`})));
  await pfp.probe('checkPageStates')(ME);
  const lists = pfp.requests
      .filter((r) => new URL(r, SITE).pathname === '/tags.json')
      .map((r) => new URL(r, SITE).searchParams.get('search[name_space]')
          .split(' '));
  assert.deepEqual(lists.map((names) => names.length), [500, 1]);
  assert.equal(new Set(lists.flat()).size, 501);
});

test('a long check stores each request\'s answer as it comes: what was ' +
    'answered stays when a later one fails (P4)', async () => {
  let failing = true;
  const pfp = script(danbooru({}, (url) => failing &&
    url.pathname === '/posts.json' &&
    url.searchParams.get('tags').includes('id:201,')));
  await seed(pfp, Array.from({length: 250}, (_, i) =>
    ({url: `/posts/${i + 1}`})));
  await pfp.probe('checkPageStates')(ME, undefined, 'unchecked');
  const found = await findingsByPath(pfp);
  assert.deepEqual(found['/posts/200'], {missing: true});
  assert.equal(found['/posts/201'], null);
  assert.equal(Object.values(found).filter(Boolean).length, 200);
  // The next run asks about the rest only.
  failing = false;
  const before = pfp.requests.length;
  await pfp.probe('checkPageStates')(ME, undefined, 'unchecked');
  const asked = pfp.requests.slice(before).map((r) =>
    new URL(r, SITE).searchParams.get('tags').slice(3).split(','));
  assert.deepEqual(asked.map((ids) => ids.length), [50]);
  assert.ok(Object.values(await findingsByPath(pfp)).every(Boolean));
});

test('a kind is asked about once a day, by one of two tabs', async () => {
  const indexedDB = new IDBFactory();
  const respond = danbooru(WORLD);
  const first = script(respond, indexedDB);
  const records = await seed(first, [{url: '/posts/1'}, {url: '/pools/5'}]);
  // Checked on an earlier day: only the day's check asks about them.
  await putPageState(first, records.map((r) => r.id),
      {check: {checkedAt: 1}});
  const tabs = [script(respond, indexedDB), script(respond, indexedDB)];
  await Promise.all(tabs.map((tab) => tab.probe('checkPageStates')(ME)));
  assert.deepEqual(tabs.flatMap(paths).sort(),
      ['/pools.json', '/posts.json']);
  await first.probe('checkPageStates')(ME);
  assert.deepEqual(first.requests, [], 'not again the same day');
});

test('pages saved or moved after the day\'s check are asked about at once',
    async () => {
      const indexedDB = new IDBFactory();
      const respond = danbooru({...WORLD,
        aliases: {eye_contact: {to: 'looking_at_viewer', category: 0}},
        tags: {...WORLD.tags, eye_contact: {post_count: 0, category: 0}}});
      const first = script(respond, indexedDB);
      await seed(first, [{url: '/forum_topics/8', title: 'Quiet topic'},
        {url: '/wiki_pages/touhou'}, {url: '/posts/4'}]);
      await first.probe('checkPageStates')(ME);
      assert.deepEqual(paths(first), ['/tag_aliases.json', '/posts.json',
        '/forum_topics.json', '/bulk_update_requests.json', '/tags.json'],
      'the day\'s checks');

      // Later the same day: one page moved by Edit, two saved.
      await first.probe('updatePage')(1, 'seed-0000',
          {url: at('/forum_topics/7?page=last'), title: 'Busy topic'});
      const save = first.probe('savePage');
      await save(1, {url: at('/wiki_pages/blue_sky'), title: 'Blue sky'});
      await save(1, {url: at('/wiki_pages/eye_contact'), title: 'Eye'});
      const later = script(respond, indexedDB);
      const {notes} = await later.probe('checkPageStates')(ME);
      // Each request's list, in no particular order.
      const asked = (path, param, by = ',') => later.requests
          .filter((r) => new URL(r, SITE).pathname === path)
          .map((r) => new URL(r, SITE).searchParams.get(param)
              .split(by).sort());
      assert.deepEqual(paths(later), ['/tag_aliases.json',
        '/forum_topics.json', '/bulk_update_requests.json', '/tags.json'],
      'only kinds with pages never checked');
      assert.deepEqual(asked('/tag_aliases.json',
          'search[antecedent_name_space]', ' '), [['blue_sky', 'eye_contact']]);
      assert.deepEqual(asked('/forum_topics.json', 'search[id]'), [['7']]);
      assert.deepEqual(asked('/tags.json', 'search[name_space]', ' '),
          [['blue_sky', 'eye_contact']]);
      const found = await findingsByPath(later);
      assert.deepEqual([found['/forum_topics/7?page=last'],
        found['/wiki_pages/blue_sky'], found['/wiki_pages/eye_contact']],
      [{deleted: true, locked: true, pendingBurs: 2}, {deprecated: true},
        {empty: true}]);
      const states = await later.probe('listPageStates')(1);
      const eye = (await storedRecords(later))
          .find((r) => r.url.endsWith('/eye_contact'));
      assert.deepEqual(plain(states.get(eye.id).alias),
          {to: 'looking_at_viewer'});
      assert.equal(notes.join(' '), '3 saved pages need ' +
          'a look: Eye, Blue sky, Busy topic. The Stale filter lists them.');

      const again = script(respond, indexedDB);
      await again.probe('checkPageStates')(ME);
      assert.deepEqual(again.requests, [], 'once checked, daily again');
    });

test('a failed check of new pages is tried again, the day kept',
    async () => {
      const indexedDB = new IDBFactory();
      let fail = false;
      const respond = danbooru(WORLD, (url) => fail);
      const first = script(respond, indexedDB);
      await seed(first, [{url: '/pools/5'}, {url: '/wiki_pages/touhou'}]);
      await first.probe('checkPageStates')(ME);
      const save = first.probe('savePage');
      await save(1, {url: at('/pools/6'), title: 'New'});
      await save(1, {url: at('/wiki_pages/blue_sky'), title: 'New wiki'});

      fail = true;
      const failed = script(respond, indexedDB);
      await failed.probe('checkPageStates')(ME);
      for (const step of ['wiki alias', 'pool', 'tag']) {
        assert.ok(failed.warnings.some((text) =>
          text.includes(`${step} check failed`)), step);
      }
      const found = await findingsByPath(failed);
      assert.deepEqual([found['/pools/6'], found['/wiki_pages/blue_sky']],
          [null, null]);

      fail = false;
      const again = script(respond, indexedDB);
      await again.probe('checkPageStates')(ME);
      assert.deepEqual(again.requests.map((r) => {
        const params = new URL(r, SITE).searchParams;
        return params.get('search[id]') ||
          params.get('search[name_space]') ||
          params.get('search[antecedent_name_space]');
      }), ['blue_sky', '6', 'blue_sky'],
      'the day\'s checks stay done: only the new pages');
      const later = await findingsByPath(again);
      assert.deepEqual([later['/pools/6'], later['/wiki_pages/blue_sky']],
          [{missing: true}, {deprecated: true}]);
    });

test('a wiki page moved on is checked at its new address at once',
    async () => {
      const pfp = script(danbooru({
        aliases: {old_artist: {to: 'new_artist', category: 1}},
        tags: {new_artist: {post_count: 0}},
      }));
      const [wiki] = await seed(pfp, [{url: '/wiki_pages/old_artist'}]);
      await putPageState(pfp, [wiki.id], {check: {checkedAt: 1}});
      // The tags' day is done; the aliases' has come.
      await pfp.probe('claimDailyCheck')(1, 'tag', Date.now());
      await pfp.probe('checkPageStates')(ME);
      assert.deepEqual(paths(pfp), ['/tag_aliases.json', '/tags.json']);
      assert.deepEqual(await findingsByPath(pfp),
          {'/wiki_pages/new_artist': {empty: true}});
    });

test('a failed kind keeps what it had and is tried again', async () => {
  const indexedDB = new IDBFactory();
  let poolsFail = true;
  const respond = danbooru(WORLD,
      (url) => poolsFail && url.pathname === '/pools.json');
  const pfp = script(respond, indexedDB);
  const [, pool] = await seed(pfp, [{url: '/posts/1'}, {url: '/pools/6'}]);
  await putPageState(pfp, [pool.id], {check: {checkedAt: 1, deleted: true}});
  await pfp.probe('checkPageStates')(ME);
  assert.ok(pfp.warnings.some((text) => text.includes('pool check failed')));
  assert.deepEqual(await findingsByPath(pfp),
      {'/posts/1': {deleted: true}, '/pools/6': {deleted: true}});

  poolsFail = false;
  const again = script(respond, indexedDB);
  await again.probe('checkPageStates')(ME);
  assert.deepEqual(paths(again), ['/pools.json'], 'posts wait a day');
  assert.deepEqual((await findingsByPath(again))['/pools/6'],
      {missing: true});
});

test('a forum topic counts its pending BURs over full pages', async () => {
  const burs = Array.from({length: 1003}, (_, i) =>
    ({id: i + 1, status: 'pending', forum_topic_id: 7, forum_post_id: 0}));
  const pfp = script(danbooru({topics: {7: {}}, burs}));
  await seed(pfp, [{url: '/forum_topics/7'}]);
  await pfp.probe('checkPageStates')(ME);
  assert.deepEqual(await findingsByPath(pfp),
      {'/forum_topics/7': {pendingBurs: 1003}});
  assert.deepEqual(pfp.requests
      .filter((r) => r.includes('/bulk_update_requests.json'))
      .map((r) => new URL(r, SITE).searchParams.get('page')), ['1', '2']);
});

test('the answers refresh the flags\' cache, adding nothing', async () => {
  const pfp = script(danbooru(WORLD));
  await seed(pfp, [{url: '/artists/13'}, {url: '/artists/14'},
    {url: '/wiki_pages/blue_sky'}, {url: '/wiki_pages/touhou'}]);
  const now = Date.now();
  await pfp.probe('writeTagCache')(1, {
    artists: new Map([[13, 'old_name']]),
    categories: new Map([['blue_sky', 1]]),
  }, now - 1000);
  await pfp.probe('checkPageStates')(ME);
  const cache = await pfp.probe('readTagCache')(1, Date.now());
  assert.deepEqual(plain([...cache.artists]), [[13, 'user_old']]);
  assert.deepEqual(plain([...cache.categories]), [['blue_sky', 0]]);
});

test('an artist merged into another moves on to that one', async () => {
  // TagMover#merge_artists! marks the old artist deleted, with its tag
  // aliased; one renamed instead (#move_artist!) keeps its id.
  const merged = (name, to) =>
    ({name, is_deleted: true, tag_alias: {consequent_name: to}});
  const indexedDB = new IDBFactory();
  const respond = danbooru({artists: {
    13: merged('user_old', 'new_name'), 30: {name: 'new_name'},
    40: merged('second', 'other'), 41: {name: 'other'},
    43: merged('third', 'taken'), 44: {name: 'taken'},
    45: merged('gone', 'nobody'),
    46: merged('again', 'twice'), 47: merged('twice', 'x'),
    50: {name: 'renamed_now'},
  }});
  const pfp = script(respond, indexedDB);
  await seed(pfp, [
    {url: '/artists/13', title: 'User Old | Artist Profile', memo: 'kept'},
    {url: '/artists/40', title: 'Mine', pinned: true},
    {url: '/artists/43'}, {url: '/artists/44'}, {url: '/artists/45'},
    {url: '/artists/46'}, {url: '/artists/50'},
  ]);
  const {notes} = await pfp.probe('checkPageStates')(ME);
  const records = await storedRecords(pfp);
  assert.deepEqual(records.map((r) =>
    [r.id, r.url.slice(SITE.length), r.title, r.memo, r.pinned]), [
    ['seed-0000', '/artists/30', 'New Name | Artist Profile', 'kept', false],
    ['seed-0001', '/artists/41', 'Mine', '', true],
    ['seed-0002', '/artists/43', 'Page 2', '', false],
    ['seed-0003', '/artists/44', 'Page 3', '', false],
    ['seed-0004', '/artists/45', 'Page 4', '', false],
    ['seed-0005', '/artists/46', 'Page 5', '', false],
    ['seed-0006', '/artists/50', 'Page 6', '', false],
  ], 'the new artist saved already, no live artist under the new name ' +
      'or one renamed: left where they are');
  assert.deepEqual(await findingsByPath(pfp), {
    '/artists/30': null,
    '/artists/41': null,
    '/artists/43': {deleted: true, aliasedTo: 'taken'},
    '/artists/44': {},
    '/artists/45': {deleted: true, aliasedTo: 'nobody'},
    '/artists/46': {deleted: true, aliasedTo: 'twice'},
    '/artists/50': {},
  }, 'a moved page is checked at its new address the next time');
  const lookup = new URL(pfp.requests.filter((r) =>
    r.includes('/artists.json'))[1], SITE).searchParams;
  assert.deepEqual(lookup.get('search[name_space]').split(' ').sort(),
      ['new_name', 'nobody', 'other', 'taken', 'twice']);
  assert.equal(lookup.get('search[is_deleted]'), 'false');
  assert.equal(lookup.get('only'), 'id,name');
  assert.equal(notes.join(' '), 'Moved 2 artist pages to ' +
      'the artists they were merged into: user_old → new_name, ' +
      'second → other. 3 saved pages need a look: Page 2, Page 4, ' +
      'Page 5. The Stale filter lists them.');

  const next = script(respond, indexedDB);
  await next.probe('checkPageStates')(ME);
  assert.deepEqual(next.requests.map((r) =>
    new URL(r, SITE).searchParams.get('search[id]')), ['30,41']);
  const found = await findingsByPath(next);
  assert.deepEqual([found['/artists/30'], found['/artists/41']], [{}, {}]);
});

test('saved wiki pages of aliased tags: an artist\'s moves, others wait',
    async () => {
      const pfp = script(danbooru({
        aliases: {
          old_artist: {to: 'new_artist', category: 1},
          eye_contact: {to: 'looking_at_viewer', category: 0},
        },
        artists: {13: {name: 'user_old', is_deleted: true,
          tag_alias: {consequent_name: 'new_name'}}, 30: {name: 'new_name'}},
        tags: {new_artist: {post_count: 3}, eye_contact: {post_count: 0}},
      }));
      await seed(pfp, [
        {url: '/wiki_pages/old_artist', title: 'Old Artist Wiki'},
        {url: '/wiki_pages/eye_contact'},
        {url: '/artists/13'},
      ]);
      const {notes} = await pfp.probe('checkPageStates')(ME);
      const states = await pfp.probe('listPageStates')(1);
      assert.deepEqual((await storedRecords(pfp)).map((r) =>
        [r.url.slice(SITE.length), r.title, plain(states.get(r.id) || null)]), [
        ['/wiki_pages/new_artist', 'New Artist Wiki', {id: 'seed-0000',
          userId: 1, check: {checkedAt: states.get('seed-0000').check.checkedAt}}],
        ['/wiki_pages/eye_contact', 'Page 1', {id: 'seed-0001', userId: 1,
          alias: {to: 'looking_at_viewer'},
          check: {checkedAt: states.get('seed-0001').check.checkedAt,
            empty: true}}],
        ['/artists/30', 'Page 2', null],
      ], 'the moved wiki is checked as its new tag the same day');
      assert.equal(notes.join(' '), 'Moved 1 artist wiki ' +
          'page to the tag it was aliased to: old_artist → new_artist. ' +
          'Moved 1 artist page to the artist it was merged into: ' +
          'user_old → new_name. 1 saved page needs a look: Page 1. ' +
          'The Stale filter lists them.', 'one line');
    });

test('pages that went stale are named once', async () => {
  const indexedDB = new IDBFactory();
  const first = script(danbooru(WORLD), indexedDB);
  await seed(first, [{url: '/posts/1', title: 'Gone post'},
    {url: '/posts/4'}, {url: '/pools/5', title: 'Gone pool', pinned: true}]);
  const firstRun = await first.probe('checkPageStates')(ME);
  assert.equal(firstRun.notes.join(' '), '2 saved pages need a ' +
      'look: Gone pool, Gone post. The Stale filter lists them.',
  'as the list shows them, pinned first');

  // The next day: asked again, the same answers, nothing to say.
  const restore = first.probe('restoreDailyCheckTime');
  await restore(1, 'post', 0);
  await restore(1, 'pool', 0);
  const next = script(danbooru(WORLD), indexedDB);
  const nextRun = await next.probe('checkPageStates')(ME);
  assert.deepEqual(paths(next), ['/posts.json', '/pools.json']);
  assert.deepEqual(plain(nextRun.notes), []);

  // A day later another post is deleted: only that one is news.
  await restore(1, 'post', 0);
  const later = script(danbooru({...WORLD,
    posts: {...WORLD.posts, 4: {is_deleted: true}}}), indexedDB);
  const laterRun = await later.probe('checkPageStates')(ME);
  assert.equal(laterRun.notes.join(' '), '1 saved page needs a ' +
      'look: Page 1. The Stale filter lists them.');
});

test('the list page runs the checks in the background', async () => {
  const indexedDB = new IDBFactory();
  const seeder = script(undefined, indexedDB);
  await seed(seeder, [{url: '/posts/1'}]);
  seeder.close();
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    indexedDB,
    fetch: danbooru(WORLD),
  });
  await pageReady(pfp);
  await waitFor(async () =>
    (await findingsByPath(pfp))['/posts/1'] !== null, 3000);
  assert.deepEqual(paths(pfp), ['/posts.json']);
});

/** The status chips of the panel's options or the list's rows. */
const chips = (pfp, selector) => pfp.$$(selector)
    .flatMap((row) => [...row.querySelectorAll('.pfp-status')])
    .map((chip) => chip.textContent);

test('the panel asks about pages never checked here, not the day\'s round',
    async () => {
      const indexedDB = new IDBFactory();
      const seeder = script(undefined, indexedDB);
      await seed(seeder, [{url: '/posts/1'}, {url: '/forum_posts/9'}]);
      await putPageState(seeder, ['seed-0000'], {check: {checkedAt: 1}});
      seeder.close();
      const pfp = loadScript({
        body: danbooruBody('<p>content</p>'),
        indexedDB,
        fetch: danbooru(WORLD),
      });
      await pageReady(pfp);
      press(pfp, 'KeyL', {shiftKey: true});
      await waitFor(async () =>
        (await findingsByPath(pfp))['/forum_posts/9'] !== null, 3000);
      assert.deepEqual((await findingsByPath(pfp))['/forum_posts/9'],
          {bur: 'pending'});
      assert.deepEqual(paths(pfp), ['/forum_posts.json',
        '/bulk_update_requests.json'], 'no post asked about: checked before');
      await waitFor(() => chips(pfp, '.pfp-option').includes('PENDING'));

      // The list page's round is still to come today.
      const list = loadScript({
        url: LIST_URL,
        title: 'Page not found | Danbooru',
        body: danbooruBody(NOT_FOUND),
        indexedDB,
        fetch: danbooru(WORLD),
      });
      await pageReady(list);
      await waitFor(async () =>
        (await findingsByPath(list))['/posts/1']?.deleted === true, 3000);
    });

test('pages a sync brings in are checked at once on the open list page',
    async () => {
      const github = new FakeGitHub();
      const other = loadScript({
        url: `${SITE}/static/blank`,
        github: (request) => github.handle(request),
        fetch: async () => jsonResponse([]),
        indexedDB: new IDBFactory(),
        gmValues: new Map(),
      });
      await seed(other, [{url: '/forum_posts/9', title: 'Pending BUR'}]);
      assert.equal(plain(await other.probe('connectAccount')(ME, TOKEN,
          () => false)).ok, true);

      const pfp = loadScript({
        url: LIST_URL,
        title: 'Page not found | Danbooru',
        body: danbooruBody(NOT_FOUND),
        github: (request) => github.handle(request),
        fetch: danbooru(WORLD),
        indexedDB: new IDBFactory(),
        gmValues: new Map(),
      });
      await pageReady(pfp);
      await waitFor(() => pfp.$('.pfp-list') !== null);
      await settle();
      assert.equal(plain(await pfp.probe('connectAccount')(ME, TOKEN,
          () => false)).ok, true);
      await waitFor(async () =>
        (await findingsByPath(pfp))['/forum_posts/9'] !== null, 3000);
      assert.deepEqual((await findingsByPath(pfp))['/forum_posts/9'],
          {bur: 'pending'});
      await waitFor(() => chips(pfp, '.pfp-row').includes('PENDING'));
      other.close();
    });
