/**
 * Feature C, C.3: when watched pages are asked about, and what is kept of
 * the answers (features/watch-check.ts, claimWatchCheck and
 * recordWatchCheck in storage/page-state.ts). Danbooru's answers follow
 * danbooru/danbooru `03c4210` and the live checks of C.0 (TASK.md): a
 * list's JSON gives its newest items first, `limit` of them.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, plain, press, putPageState, seed, seededDatabase, waitFor,
} from './harness.mjs';

const ME = {id: 1, name: 'tester'};
const POST_FIELDS = 'id%2Cis_deleted%2Cis_banned';
const MINUTE = 60 * 1000;
const at = (path) => SITE + path;
const blank = (options = {}) =>
  loadScript({url: `${SITE}/static/blank`, ...options});

/**
 * Danbooru as the watch checks see it.
 * @param {!Object<string, (!Array<number>|function(): !Object)>} lists
 *     The ids a list gives, newest first, by its path and decoded query
 *     without `limit` and `only` (`/posts.json?tags=touhou`, `/notes.json`);
 *     or a function that gives the whole response.
 * @param {!Object<number, string>=} artists Artist names by id.
 * @return {function(string): !Promise<!Object>}
 */
function danbooru(lists, artists = {}) {
  return async (href) => {
    const url = new URL(href, SITE);
    const params = url.searchParams;
    if (url.pathname === '/artists.json') {
      const ids = params.get('search[id]').split(',').map(Number);
      return jsonResponse(ids.filter((id) => id in artists)
          .map((id) => ({id, name: artists[id]})));
    }
    const limit = Number(params.get('limit'));
    const query = [...params].filter(([name]) => !['limit', 'only']
        .includes(name)).map(([name, value]) => `${name}=${value}`).join('&');
    const answer = lists[url.pathname + (query ? `?${query}` : '')];
    if (!answer) throw new Error(`unexpected request ${href}`);
    if (typeof answer === 'function') return answer();
    return jsonResponse(answer.slice(0, limit).map((id) => ({id})));
  };
}

/** A page's watch state, or null. */
async function watchOf(pfp, id) {
  return plain((await pfp.probe('listPageStates')(1)).get(id)?.watch ?? null);
}

/** A watch state without the time of its check. */
function untimed(watch) {
  const {checkedAt, ...rest} = watch;
  assert.ok(Number.isFinite(checkedAt), 'a check sets its time');
  return rest;
}

/** Warnings of the watch checks (a blank page also lacks the navbar). */
const watchWarnings = (pfp) =>
  pfp.warnings.filter((warning) => /watch|artist/.test(warning));

/**
 * A check's request: a post search asks for its newest 20 posts with
 * whether each is deleted or banned (final review R27), a list for its
 * newest item.
 */
const checkUrl = (path) => at(`${path}${path.includes('?') ? '&' : '?'}` +
    (path.startsWith('/posts.json') ?
      `limit=20&only=${POST_FIELDS}` : 'limit=1&only=id'));

test('a round asks about each watched page that is due, once', async () => {
  const now = Date.now();
  const pfp = blank({fetch: danbooru({
    '/posts.json?tags=touhou': [120, 110, 100],
    '/notes.json': [50, 40],
    '/comments.json?group_by=comment': [9],
  })});
  const [seen, synced, recent, off] = await seed(pfp, [
    {url: '/posts?tags=touhou', watch: true},
    {url: '/notes', watch: true},
    {url: '/comments?group_by=comment', watch: true},
    {url: '/post_versions'},
  ]);
  await putPageState(pfp, [seen.id],
      {watch: {seenId: 100, checkedAt: now - 11 * MINUTE}});
  await putPageState(pfp, [recent.id],
      {watch: {seenId: 9, checkedAt: now - 9 * MINUTE}});
  await pfp.probe('checkWatches')(ME, 0);
  assert.deepEqual(pfp.requests, [
    checkUrl('/notes.json'),
    checkUrl('/posts.json?tags=touhou'),
  ], 'never checked here first, then the longest ago; one item each');

  const found = await watchOf(pfp, seen.id);
  assert.ok(found.checkedAt >= now);
  assert.deepEqual(untimed(found), {seenId: 100, topId: 120});
  assert.equal(pfp.probe('hasNewItems')(found), true);
  const quiet = await watchOf(pfp, synced.id);
  assert.deepEqual(untimed(quiet), {seenId: 50, topId: 50},
      'no starting point: the first check takes it, quietly');
  assert.equal(pfp.probe('hasNewItems')(quiet), false);
  assert.deepEqual(await watchOf(pfp, recent.id),
      {seenId: 9, checkedAt: now - 9 * MINUTE}, 'nine minutes: not yet');
  assert.equal(await watchOf(pfp, off.id), null);

  pfp.requests.length = 0;
  await pfp.probe('checkWatches')(ME, 0);
  assert.deepEqual(pfp.requests, [], 'within ten minutes: no request');
  assert.deepEqual(watchWarnings(pfp), []);
  pfp.close();
});

test('a check never moves the starting point', async () => {
  const old = Date.now() - 11 * MINUTE;
  const pfp = blank({fetch: danbooru({
    '/posts.json?tags=a': [300],
    '/posts.json?tags=b': [],
    '/posts.json?tags=c': [],
  })});
  const [lower, emptied, synced] = await seed(pfp, [
    {url: '/posts?tags=a', watch: true},
    {url: '/posts?tags=b', watch: true},
    {url: '/posts?tags=c', watch: true},
  ]);
  await putPageState(pfp, [lower.id],
      {watch: {seenId: 500, topId: 600, checkedAt: old}});
  await putPageState(pfp, [emptied.id], {watch: {seenId: 5, checkedAt: old}});
  await pfp.probe('checkWatches')(ME, 0);
  const top = await watchOf(pfp, lower.id);
  assert.deepEqual(untimed(top), {seenId: 500, topId: 300},
      'the newest item went: nothing new, and the point stays');
  assert.equal(pfp.probe('hasNewItems')(top), false);
  assert.deepEqual(untimed(await watchOf(pfp, emptied.id)),
      {seenId: 5, topId: 0}, 'an emptied list');
  assert.deepEqual(untimed(await watchOf(pfp, synced.id)),
      {seenId: 0, topId: 0}, 'an empty list as the starting point');
  pfp.close();
});

test('when a page is due, and what a stored state keeps', async () => {
  const pfp = blank();
  const due = pfp.probe('isWatchDue');
  const now = Date.now();
  for (const [watch, want, why] of [
    [undefined, true, 'no state'],
    [{seenId: 1}, true, 'never checked here'],
    [{checkedAt: now - 10 * MINUTE}, true, 'ten minutes'],
    [{checkedAt: now - 10 * MINUTE + 1}, false, 'just under'],
    [{checkedAt: now}, false, 'just now'],
    [{checkedAt: now + MINUTE}, true, 'ahead of now: a clock set back'],
  ]) {
    assert.equal(due(watch, now), want, why);
  }

  const hasNew = pfp.probe('hasNewItems');
  for (const [watch, want] of [
    [undefined, false], [{seenId: 1, topId: 2}, true],
    [{seenId: 2, topId: 2}, false], [{seenId: 3, topId: 2}, false],
    [{topId: 2}, false], [{seenId: 0, topId: 1}, true], [{seenId: 0}, false],
  ]) {
    assert.equal(hasNew(watch), want, JSON.stringify(watch));
  }

  const rows = [
    ['a', {seenId: 1, topId: 2, checkedAt: 3}, {seenId: 1, topId: 2,
      checkedAt: 3}],
    ['b', {seenId: 1, topId: -1, checkedAt: 'x'}, {seenId: 1}],
    ['c', {checkedAt: 5}, {checkedAt: 5}],
    ['d', {topId: 1.5, checkedAt: NaN}, null],
    ['e', {seenId: '1'}, null],
  ];
  for (const [id, watch] of rows) await putPageState(pfp, [id], {watch});
  const states = await pfp.probe('listPageStates')(1);
  for (const [id, , want] of rows) {
    assert.deepEqual(plain(states.get(id).watch ?? null), want, id);
  }
  pfp.close();
});

test('a failed check keeps what was stored and waits its turn',
    async () => {
      const old = Date.now() - 11 * MINUTE;
      const pfp = blank({fetch: danbooru({
        '/posts.json?tags=a': () => jsonResponse({success: false}, 500),
        '/posts.json?tags=b': () => jsonResponse({success: false}),
        '/posts.json?tags=c': () => jsonResponse([{name: 'x'}]),
        '/posts.json?tags=d': () => jsonResponse([{id: 0}]),
        '/posts.json?tags=e': [7],
      })});
      const pages = await seed(pfp, ['a', 'b', 'c', 'd', 'e'].map((tag) =>
        ({url: `/posts?tags=${tag}`, watch: true})));
      await putPageState(pfp, pages.map((page) => page.id),
          {watch: {seenId: 1, topId: 2, checkedAt: old}});
      await pfp.probe('checkWatches')(ME, 0);
      assert.equal(pfp.requests.length, 5);
      for (const page of pages.slice(0, 4)) {
        const watch = await watchOf(pfp, page.id);
        assert.deepEqual(untimed(watch), {seenId: 1, topId: 2}, page.url);
        assert.ok(watch.checkedAt > old, 'tried: asked again in ten minutes');
      }
      assert.deepEqual(untimed(await watchOf(pfp, pages[4].id)),
          {seenId: 1, topId: 7}, 'the others are still asked about');
      assert.equal(pfp.warnings.filter((w) => /watch check failed/.test(w))
          .length, 4);

      pfp.requests.length = 0;
      await pfp.probe('checkWatches')(ME, 0);
      assert.deepEqual(pfp.requests, []);
      pfp.close();
    });

test('a page is claimed and its answer kept only while it is watched ' +
    'at the address asked about', async () => {
  const pfp = blank();
  const claim = pfp.probe('claimWatchCheck');
  const record = pfp.probe('recordWatchCheck');
  const now = Date.now();
  const [page, theirs, off, removed] = await seed(pfp, [
    {url: '/posts?tags=a', watch: true},
    {url: '/posts?tags=b', watch: true, userId: 2},
    {url: '/posts?tags=c'},
    {url: '/posts?tags=d', watch: true, deletedAt: 1},
  ]);
  const located = ({id, url}) => ({id, url});
  assert.equal(await claim(1, [theirs, off, removed].map(located), now, 0),
      null, 'another account\'s, not watched, removed');
  assert.equal(await claim(1, [{id: page.id, url: at('/posts?tags=z')}],
      now, 0), null, 'another address');
  assert.deepEqual(plain(await claim(1, [located(page)], now, 0)),
      {page: located(page)});
  assert.deepEqual(await watchOf(pfp, page.id), {checkedAt: now});
  assert.equal(await claim(1, [located(page)], now, 0), null, 'claimed');

  assert.equal(await record(1, located(page), 10), false,
      'the first answer is the starting point: nothing new');
  assert.deepEqual(await watchOf(pfp, page.id),
      {seenId: 10, topId: 10, checkedAt: now});
  assert.equal(await record(1, located(page), 12), true, 'new now');
  assert.equal(await record(1, located(page), 12), false, 'still new');
  assert.equal(await record(1, located(page), 9), true, 'no longer');
  assert.equal(await record(1, {id: page.id, url: at('/posts?tags=z')}, 20),
      false);
  assert.equal(await record(2, located(page), 20), false);
  assert.deepEqual(await watchOf(pfp, page.id),
      {seenId: 10, topId: 9, checkedAt: now});
  await assert.rejects(record(1, located(page), -1), /not an item id/);

  assert.equal(await pfp.probe('unwatchPage')(1, page.id), true);
  assert.equal(await record(1, located(page), 20), false, 'turned off');
  assert.equal(await watchOf(pfp, page.id), null);
  pfp.close();
});

test('checks are claimed a gap apart', async () => {
  const pfp = blank();
  const claim = pfp.probe('claimWatchCheck');
  const now = Date.now();
  const [a, b, ahead] = (await seed(pfp, [
    {url: '/posts?tags=a', watch: true},
    {url: '/posts?tags=b', watch: true},
    {url: '/posts?tags=c', watch: true},
  ])).map(({id, url}) => ({id, url}));
  assert.deepEqual(plain(await claim(1, [a, b], now, 1000)), {page: a});
  assert.deepEqual(plain(await claim(1, [a, b], now + 400, 1000)),
      {waitMs: 600});
  assert.deepEqual(plain(await claim(1, [a, b], now + 1000, 1000)),
      {page: b});
  assert.equal(await claim(1, [a, b], now + 5000, 1000), null,
      'nothing due: no wait');
  await putPageState(pfp, [ahead.id], {watch: {checkedAt: now + MINUTE}});
  assert.deepEqual(plain(await claim(1, [ahead], now, 1000)), {page: ahead},
      'a time ahead of now holds nothing up');

  // A clock set back during a round makes every page claimed due again.
  const back = now - 2 * MINUTE;
  const round = new Set([a.id]);
  assert.deepEqual(plain(await claim(1, [a, b], back, 1000, round)),
      {page: b}, 'due again, but claimed this round already');
  round.add(b.id);
  assert.equal(await claim(1, [a, b], back, 1000, round), null,
      'a round asks about each page once');
  pfp.close();
});

test('a clock set back during a round still asks about each page once',
    async () => {
      let pfp;
      let page;
      let setBack = 3;
      pfp = blank({fetch: async (href) => {
        // As if the clock went back a minute while Danbooru answered: the
        // claim's time is now ahead of the clock, so the page is due again.
        if (setBack-- > 0) {
          await putPageState(pfp, [page.id],
              {watch: {seenId: 1, checkedAt: Date.now() + MINUTE}});
        }
        return jsonResponse([{id: 2}]);
      }});
      [page] = await seed(pfp, [{url: '/posts?tags=a', watch: true}]);
      await pfp.probe('checkWatches')(ME, 0);
      assert.equal(pfp.requests.length, 1);
      pfp.close();
    });

test('two tabs ask about each page once, a second apart', async () => {
  const indexedDB = await seededDatabase([
    {url: '/posts?tags=a', watch: true},
    {url: '/posts?tags=b', watch: true},
  ]);
  const fetch = danbooru({'/posts.json?tags=a': [1], '/posts.json?tags=b': [2]});
  const one = blank({fetch, indexedDB});
  const two = blank({fetch, indexedDB});
  await Promise.all([
    one.probe('checkWatches')(ME),
    two.probe('checkWatches')(ME),
  ]);
  assert.deepEqual([...one.requests, ...two.requests].sort(),
      [checkUrl('/posts.json?tags=a'), checkUrl('/posts.json?tags=b')]);
  const times = [...(await one.probe('listPageStates')(1)).values()]
      .map((state) => state.watch.checkedAt);
  assert.ok(Math.abs(times[0] - times[1]) >= 1000,
      `claimed ${Math.abs(times[0] - times[1])} ms apart`);
  one.close();
  two.close();
});

test('a tab runs one round at a time', async () => {
  const pfp = blank({fetch: danbooru({'/posts.json?tags=a': [1]})});
  await seed(pfp, [{url: '/posts?tags=a', watch: true}]);
  const first = pfp.probe('checkWatches')(ME, 0);
  assert.equal(pfp.probe('checkWatches')(ME, 0), first, 'joins the round');
  await first;
  assert.equal(pfp.requests.length, 1);
  pfp.close();
});

test('the first pages in the custom order, up to the limit', async () => {
  const lists = {'/posts.json?tags=extra': [5]};
  for (let i = 0; i < 31; i++) lists[`/posts.json?tags=t${i}`] = [i + 1];
  const pfp = blank({fetch: danbooru(lists)});
  // As a Sync can bring them: 31 watched, the last one pinned.
  const pages = await seed(pfp, Array.from({length: 31}, (_, i) =>
    ({url: `/posts?tags=t${i}`, watch: true, pinned: i === 30})));
  await pfp.probe('checkWatches')(ME, 0);
  const asked = pfp.requests.map((href) =>
    new URL(href).searchParams.get('tags'));
  assert.equal(asked.length, 30);
  assert.equal(asked[0], 't30', 'pinned first');
  assert.ok(!asked.includes('t29'), 'past the limit: not asked about');
  assert.equal(await watchOf(pfp, pages[29].id), null);

  const extra = await pfp.probe('savePage')(1,
      {url: at('/posts?tags=extra'), title: 'Extra'});
  pfp.requests.length = 0;
  assert.equal(await pfp.probe('startWatching')(ME, extra), 'full');
  assert.equal(pfp.requests.length, 1, 'asked, then refused');
  pfp.close();
});

test('a wiki or artist page is checked through the posts with its tag',
    async () => {
      const lists = {
        '/posts.json?tags=touhou': [5],
        '/posts.json?tags=ningen_mame': [7],
        '/posts.json?tags=wlop': [8],
      };
      const pfp = blank({fetch: danbooru(lists,
          {11: 'ningen_mame', 12: 'wlop'})});
      const [wiki, named, other, unnamed] = await seed(pfp, [
        {url: '/wiki_pages/Touhou', watch: true},
        {url: '/artists/11', watch: true},
        {url: '/artists/12', watch: true},
        {url: '/artists/13', watch: true},
      ]);
      await pfp.probe('checkWatches')(ME, 0);
      assert.deepEqual(pfp.requests, [
        '/artists.json?search%5Bid%5D=11%2C12%2C13&only=id%2Cname&limit=1000',
        checkUrl('/posts.json?tags=touhou'),
        checkUrl('/posts.json?tags=ningen_mame'),
        checkUrl('/posts.json?tags=wlop'),
      ], 'the artists named in one lookup');
      assert.deepEqual(untimed(await watchOf(pfp, wiki.id)),
          {seenId: 5, topId: 5});
      assert.deepEqual(untimed(await watchOf(pfp, named.id)),
          {seenId: 7, topId: 7});
      assert.deepEqual(untimed(await watchOf(pfp, other.id)),
          {seenId: 8, topId: 8});
      assert.deepEqual(untimed(await watchOf(pfp, unnamed.id)), {},
          'not named: passed over until its next turn');

      pfp.requests.length = 0;
      await pfp.probe('checkWatches')(ME, 0);
      assert.deepEqual(pfp.requests, [], 'not asked again within its turn');

      const old = Date.now() - 11 * MINUTE;
      for (const page of [named, unnamed]) {
        await putPageState(pfp, [page.id], {watch: {seenId: 7,
          checkedAt: old}});
      }
      await pfp.probe('checkWatches')(ME, 0);
      assert.deepEqual(pfp.requests, [
        checkUrl('/posts.json?tags=ningen_mame'),
      ], 'a name from the cache; one Danbooru did not name waits a day ' +
        '(final review R38)');
      assert.deepEqual(watchWarnings(pfp), []);
      pfp.close();
    });

test('an artist lookup that fails passes the artists over', async () => {
  const pfp = blank({fetch: async (href) =>
    new URL(href, SITE).pathname === '/artists.json' ?
      jsonResponse({success: false}, 500) :
      danbooru({'/posts.json?tags=touhou': [5]})(href)});
  const [wiki, artist] = await seed(pfp, [
    {url: '/wiki_pages/touhou', watch: true},
    {url: '/artists/11', watch: true},
  ]);
  await pfp.probe('checkWatches')(ME, 0);
  assert.equal(pfp.requests.length, 2);
  assert.deepEqual(untimed(await watchOf(pfp, wiki.id)),
      {seenId: 5, topId: 5});
  assert.deepEqual(untimed(await watchOf(pfp, artist.id)), {});
  assert.ok(pfp.warnings.some((w) => /artist names unavailable/.test(w)));
  pfp.close();
});

test('opening the list page or the panel runs a round', async () => {
  const fetch = danbooru({'/posts.json?tags=touhou': [5]});
  const list = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    indexedDB: await seededDatabase([{url: '/posts?tags=touhou', watch: true}]),
    fetch,
  });
  await pageReady(list);
  await waitFor(async () => (await watchOf(list, 'seed-0000'))?.topId === 5);
  assert.deepEqual(list.requests, [checkUrl('/posts.json?tags=touhou')]);
  list.close();

  const page = loadScript({
    body: danbooruBody('<p>content</p>'),
    indexedDB: await seededDatabase([{url: '/posts?tags=touhou', watch: true}]),
    fetch,
  });
  await pageReady(page);
  assert.deepEqual(page.requests, [], 'not on opening any page');
  press(page, 'KeyL', {shiftKey: true});
  await waitFor(async () => (await watchOf(page, 'seed-0000'))?.topId === 5);
  assert.deepEqual(page.requests, [checkUrl('/posts.json?tags=touhou')]);
  page.close();
});

test('the panel checks the watches beside the pages never checked, not ' +
    'after them (P4)', async () => {
  const answer = danbooru({'/posts.json?tags=touhou': [5]});
  const page = loadScript({
    body: danbooruBody('<p>content</p>'),
    indexedDB: await seededDatabase([
      {url: '/posts?tags=touhou', watch: true},
      {url: '/pools/7'},
    ]),
    // The never-checked pool's answer never comes.
    fetch: (href) => new URL(href, SITE).pathname === '/pools.json' ?
      new Promise(() => {}) : answer(href),
  });
  await pageReady(page);
  press(page, 'KeyL', {shiftKey: true});
  await waitFor(async () => (await watchOf(page, 'seed-0000'))?.topId === 5);
  assert.ok(page.requests.some((r) => r.startsWith('/pools.json')));
  page.close();
});

test('a check takes the newest post the search shows', async () => {
  // Danbooru's JSON lists deleted and banned posts; its gallery hides them
  // unless the account shows deleted posts or the search names a status,
  // and banned ones from all but approvers (PostPreviewComponent,
  // PostSets::Post#show_deleted?, danbooru/danbooru 03c4210; seen on the
  // site 2026-12-04). NEW for a hidden post opened "No posts found"
  // (final review R27).
  const rows = [
    {id: 130, is_deleted: true, is_banned: false},
    {id: 125, is_deleted: false, is_banned: true},
    {id: 120, is_deleted: false, is_banned: false},
  ];
  const answer = (list) => () => jsonResponse(list);
  const cases = [
    ['/posts?tags=touhou', ME, 120],
    ['/posts?tags=touhou', {...ME, showDeletedPosts: true}, 130],
    ['/posts?tags=touhou', {...ME, isApprover: true}, 125],
    ['/posts?tags=touhou+status:any', ME, 130],
    ['/posts?tags=touhou+-is:deleted', ME, 130],
    ['/posts?tags=touhou+(status:deleted+or+status:active)', ME, 130],
    ['/posts?tags=touhou+mystatus:any', ME, 120],
  ];
  for (const [url, user, top] of cases) {
    const pfp = blank({fetch: danbooru({
      [`/posts.json?tags=${new URL(url, SITE).searchParams.get('tags')}`]:
        answer(rows),
    })});
    const [page] = await seed(pfp, [{url, watch: true}]);
    await putPageState(pfp, [page.id], {watch: {seenId: 100}});
    await pfp.probe('checkWatches')(user, 0);
    assert.deepEqual(untimed(await watchOf(pfp, page.id)),
        {seenId: 100, topId: top}, `${url} ${JSON.stringify(user)}`);
    pfp.close();
  }
});

test('a search whose newest posts are all hidden shows no NEW', async () => {
  const pfp = blank({fetch: danbooru({
    '/posts.json?tags=banned_artist': () => jsonResponse([
      {id: 130, is_deleted: false, is_banned: true},
      {id: 125, is_deleted: true, is_banned: false},
    ]),
  })});
  const [page] = await seed(pfp, [{url: '/posts?tags=banned_artist', watch: true}]);
  await putPageState(pfp, [page.id], {watch: {seenId: 100}});
  await pfp.probe('checkWatches')(ME, 0);
  const watch = await watchOf(pfp, page.id);
  assert.deepEqual(untimed(watch), {seenId: 100, topId: 0});
  assert.equal(pfp.probe('hasNewItems')(watch), false);
  assert.deepEqual(watchWarnings(pfp), []);
});

test('the account\'s gallery settings come from Danbooru\'s page',
    async () => {
      const read = (userData) => {
        const pfp = blank({userData});
        const user = plain(pfp.probe('getCurrentUser')());
        pfp.close();
        return user;
      };
      assert.deepEqual(read({}), {id: 1, name: 'tester',
        showDeletedPosts: false, isApprover: false});
      assert.deepEqual(read({'show-deleted-posts': 'true',
        'is-approver': 'false'}), {id: 1, name: 'tester',
        showDeletedPosts: true, isApprover: false});
      assert.deepEqual(read({'show-deleted-posts': 'false',
        'is-approver': 'true'}), {id: 1, name: 'tester',
        showDeletedPosts: false, isApprover: true});
    });

test('turning a watch on checks the order and takes the newest item',
    async () => {
      const pfp = blank({fetch: danbooru({
        '/posts.json?tags=touhou': [30, 20, 10],
        '/notes.json': [],
        '/post_versions.json': [10, 20],
        '/tag_aliases.json': [5, 5],
        '/post_appeals.json': () => jsonResponse([{name: 'x'}]),
        '/posts.json?tags=ningen_mame': [7, 6],
      }, {11: 'ningen_mame'})});
      const pages = await seed(pfp, [
        {url: '/posts?tags=touhou'}, {url: '/notes'}, {url: '/post_versions'},
        {url: '/tag_aliases'}, {url: '/post_appeals'}, {url: '/artists/11'},
        {url: '/artists/13'}, {url: '/pools/1'}, {url: '/post_flags'},
      ]);
      const [search, empty, unordered, tied, malformed, artist, unnamed, pool,
        failing] = pages;
      const start = pfp.probe('startWatching');
      const watched = async (page) => (await pfp.probe('getPageByUrl')(1,
          page.url))?.watch === true;

      assert.equal(await start(ME, search), 'watching');
      assert.equal(pfp.requests.at(-1),
          at(`/posts.json?tags=touhou&limit=20&only=${POST_FIELDS}`));
      assert.equal(untimed(await watchOf(pfp, search.id)).seenId, 30);
      assert.equal(await start(ME, empty), 'watching');
      assert.deepEqual(untimed(await watchOf(pfp, empty.id)), {seenId: 0});

      for (const page of [unordered, tied]) {
        assert.equal(await start(ME, page), 'notInOrder', page.url);
        assert.equal(await watched(page), false);
        assert.equal(await watchOf(pfp, page.id), null);
      }
      await assert.rejects(start(ME, malformed), /unexpected response/);
      await assert.rejects(start(ME, failing), /unexpected request/);
      assert.equal(await watched(failing), false);

      pfp.requests.length = 0;
      assert.equal(await start(ME, artist), 'watching');
      assert.deepEqual(pfp.requests, [
        '/artists.json?search%5Bid%5D=11&only=id%2Cname&limit=1000',
        at(`/posts.json?tags=ningen_mame&limit=20&only=${POST_FIELDS}`),
      ]);
      assert.equal(untimed(await watchOf(pfp, artist.id)).seenId, 7);

      pfp.requests.length = 0;
      assert.equal(await start(ME, unnamed), 'unnamed');
      assert.equal(pfp.requests.length, 1, 'only the name was asked for');
      assert.equal(await start(ME, pool), 'unwatchable');
      assert.equal(pfp.requests.length, 1, 'no request');
      assert.equal(await start(ME, search), 'watching', 'already');
      pfp.close();
    });
