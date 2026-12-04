/**
 * Feature C, decision 3: saved forum topics show NEW while Danbooru has
 * them as unread for the account. The check (features/watch-check.ts,
 * claimTopicCheck and recordUnreadTopics in storage/page-state.ts), the
 * visit that reads a topic (markTopicRead), and NEW on the list page, in
 * the panel and as the navbar dot. Danbooru's side is from
 * danbooru/danbooru `bbd9f40`: `ForumTopic.search` with
 * `search[is_read]=false` gives the topics updated after the account last
 * read them (`unread_by_user`), leaving out those hidden from it, and
 * opening any page of a topic's HTML reads it (`mark_as_read!`). The
 * user checked the logged-in answers on danbooru.donmai.us (2026-12-03).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {
  LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, plain, press, putPageState, seed, settle, waitFor,
} from './harness.mjs';

const ME = {id: 1, name: 'tester'};
const MINUTE = 60 * 1000;
const KINDS = ['alias', 'post', 'pool', 'forumTopic', 'forumPost',
  'comment', 'artist', 'bur', 'tag'];
const CLAIM_KEY = 'forumReadCheckedAt:1';

/**
 * Danbooru answering the unread request: of the topics asked about, those
 * in `unread`. Any other request throws.
 * @param {function(): !Set<number>} unread Read at each request.
 * @param {function(!Array<number>): (!Object|undefined)=} answer Replaces
 *     the answer to a request, by the ids it asks about.
 */
function danbooru(unread, answer = () => undefined) {
  return async (href) => {
    const url = new URL(href, SITE);
    const params = url.searchParams;
    if (url.pathname !== '/forum_topics.json' ||
        params.get('search[is_read]') !== 'false') {
      throw new Error(`unexpected request ${href}`);
    }
    const ids = params.get('search[id]').split(',').map(Number);
    const replaced = answer(ids);
    if (replaced) return replaced;
    const unreadNow = unread();
    return jsonResponse(ids.filter((id) => unreadNow.has(id))
        .map((id) => ({id})));
  };
}

const blank = (options = {}) =>
  loadScript({url: `${SITE}/static/blank`, ...options});

/** The page ids whose stored state says unread, sorted. */
async function unreadIds(pfp, userId = 1) {
  const states = plain([...(await pfp.probe('listPageStates')(userId))]);
  return states.filter(([, state]) => state.unread === true)
      .map(([id]) => id).sort();
}

/** Sets when this browser last checked the account's topics. */
async function setClaim(pfp, time) {
  const requestToPromise = pfp.probe('requestToPromise');
  await pfp.probe('withStore')('settings', 'readwrite', (store) =>
    requestToPromise(store.put({key: CLAIM_KEY, value: time})));
}

/** The time of the account's last topic check, or undefined. */
async function claimTime(pfp) {
  const requestToPromise = pfp.probe('requestToPromise');
  const row = await pfp.probe('withStore')('settings', 'readonly', (store) =>
    requestToPromise(store.get(CLAIM_KEY)));
  return row?.value;
}

const unreadPath = (ids) => '/forum_topics.json?search%5Bid%5D=' +
  `${ids.join('%2C')}&search%5Bis_read%5D=false&only=id&limit=1000`;

test('the unread request asks about every saved topic at once', () => {
  const pfp = blank();
  assert.equal(pfp.probe('unreadTopicsPath')([10, 2147483647]),
      unreadPath([10, 2147483647]));
  pfp.close();
});

test('a round asks which saved topics are unread, once a check interval',
    async () => {
      let unread = new Set([10, 30]);
      const pfp = blank({fetch: danbooru(() => unread)});
      const records = await seed(pfp, [
        {url: '/forum_topics/10'},
        {url: '/forum_topics/10?page=last'},
        {url: '/forum_topics/20'},
        {url: '/forum_topics/30.json'},
        {url: '/forum_topics?search[title_matches]=x'},
        {url: '/forum_topics/40', deletedAt: Date.now()},
        {url: '/forum_topics/50', userId: 2},
        {url: '/pools/5'},
      ]);
      const ids = records.map(({id}) => id);
      const before = Date.now();
      await pfp.probe('checkWatches')(ME, 0);
      assert.deepEqual(pfp.requests, [unreadPath([10, 20])],
          'each topic once; not its JSON, a removed page or another ' +
          'account\'s');
      assert.deepEqual(await unreadIds(pfp), [ids[0], ids[1]],
          'every saved page of an unread topic');
      assert.ok(await claimTime(pfp) >= before);
      const shows = pfp.probe('showsNew');
      const states = await pfp.probe('listPageStates')(1);
      assert.equal(shows(records[0], states.get(ids[0])), true);
      assert.equal(shows(records[2], states.get(ids[2])), false);

      pfp.requests.length = 0;
      await pfp.probe('checkWatches')(ME, 0);
      assert.deepEqual(pfp.requests, [], 'within ten minutes: no request');

      // Ten minutes on, topic 10 was read elsewhere and 20 has news.
      unread = new Set([20]);
      await setClaim(pfp, Date.now() - 11 * MINUTE);
      await pfp.probe('checkWatches')(ME, 0);
      assert.deepEqual(pfp.requests, [unreadPath([10, 20])]);
      assert.deepEqual(await unreadIds(pfp), [ids[2]]);
      assert.deepEqual(pfp.warnings.filter((w) => /topic/.test(w)), []);
      pfp.close();
    });

test('no saved topic, no request and no claim', async () => {
  const pfp = blank({fetch: danbooru(() => new Set())});
  await seed(pfp, [{url: '/forum_topics'}, {url: '/forum_posts/3'}]);
  await pfp.probe('checkWatches')(ME, 0);
  assert.deepEqual(pfp.requests, []);
  assert.equal(await claimTime(pfp), undefined);
  pfp.close();
});

test('many topics go in batches; a failure keeps what came before',
    async () => {
      const topics = Array.from({length: 1200}, (_, i) => 1000 + i);
      let failing = 1;
      const pfp = blank({fetch: danbooru(() => new Set(topics),
          () => (failing-- === 0 ? jsonResponse({}, 500) :
            undefined))});
      await seed(pfp, topics.map((id) => ({url: `/forum_topics/${id}`})));
      await pfp.probe('checkWatches')(ME, 0);
      assert.equal(pfp.requests.length, 2, 'the second one failed');
      const asked = pfp.requests.map((href) =>
        new URL(href, SITE).searchParams.get('search[id]').split(','));
      const first = asked[0].length;
      assert.ok(first < 1000 && first > 500, 'cut at 4000 characters');
      assert.deepEqual(asked[1].slice(0, 2), topics.slice(first, first + 2)
          .map(String), 'the second goes on where the first stopped');
      assert.equal((await unreadIds(pfp)).length, first,
          'the first answer is kept');
      assert.ok(pfp.warnings.some((w) => /forum topic check failed/.test(w)));

      pfp.requests.length = 0;
      await pfp.probe('checkWatches')(ME, 0);
      assert.deepEqual(pfp.requests, [], 'a failed check keeps its claim');

      await setClaim(pfp, 0);
      await pfp.probe('checkWatches')(ME, 0);
      const all = pfp.requests.flatMap((href) =>
        new URL(href, SITE).searchParams.get('search[id]').split(','));
      assert.equal(pfp.requests.length, 3);
      assert.deepEqual(all, topics.map(String), 'every topic, once');
      assert.ok(pfp.requests.every((href) =>
        new URL(href, SITE).searchParams.get('search[id]')
            .split(',').length <= 1000));
      assert.equal((await unreadIds(pfp)).length, 1200);
      pfp.close();
    });

test('an answer is kept only for pages still saved at that address',
    async () => {
      let pfp;
      const answer = (ids) => {
        // Meanwhile, one page is removed and another edited.
        void pfp.probe('deletePage')(1, 'seed-0000');
        void pfp.probe('updatePage')(1, 'seed-0001',
            {url: `${SITE}/forum_topics/21`});
        return jsonResponse(ids.map((id) => ({id})));
      };
      pfp = blank({fetch: danbooru(() => new Set(), answer)});
      await seed(pfp, [
        {url: '/forum_topics/10'},
        {url: '/forum_topics/20'},
        {url: '/forum_topics/30'},
      ]);
      await pfp.probe('checkWatches')(ME, 0);
      await settle();
      assert.deepEqual(await unreadIds(pfp), ['seed-0002']);
      pfp.close();
    });

test('the topic check and the watch checks keep one request a gap',
    () => {
      const pfp = blank();
      const run = async () => {
        await seed(pfp, [{url: '/posts?tags=a', watch: true}]);
        const page = {id: 'seed-0000', url: `${SITE}/posts?tags=a`};
        const topic = pfp.probe('claimTopicCheck');
        const watch = pfp.probe('claimWatchCheck');
        const now = Date.now();
        assert.equal(await topic(1, now, 1000), true);
        assert.equal(await topic(1, now + 2000, 1000), false,
            'claimed: not due for ten minutes');
        assert.deepEqual(plain(await watch(1, [page], now + 400, 1000)),
            {waitMs: 600}, 'a watch waits for the topic check\'s gap');
        assert.equal(plain(await watch(1, [page], now + 1000, 1000)).page.id,
            page.id);
        await setClaim(pfp, now - 11 * MINUTE);
        assert.deepEqual(plain(await topic(1, now + 1300, 1000)),
            {waitMs: 700}, 'and the topic check waits for a watch\'s');
        assert.equal(await topic(1, now + 2000, 1000), true);
        assert.equal(await topic(1, now + 2000 - 20 * MINUTE, 1000), true,
            'a time ahead of now (a clock set back) holds nothing up');
      };
      return run().finally(() => pfp.close());
    });

test('two tabs ask about the topics once', async () => {
  const indexedDB = new IDBFactory();
  const fetch = danbooru(() => new Set([10]));
  const seeder = blank({indexedDB});
  await seed(seeder, [{url: '/forum_topics/10'}]);
  seeder.close();
  const tabs = [blank({indexedDB, fetch}), blank({indexedDB, fetch})];
  await Promise.all(tabs.map((tab) => tab.probe('checkWatches')(ME, 0)));
  assert.deepEqual(tabs.flatMap((tab) => tab.requests),
      [unreadPath([10])]);
  assert.deepEqual(await unreadIds(tabs[0]), ['seed-0000']);
  tabs.forEach((tab) => tab.close());
});

/**
 * A browser's database: saved pages, the unread topics among them, today's
 * daily checks and the topic check done, so opening a page asks nothing.
 * @param {!Array<!Object>} pages makeRecord fields.
 * @param {!Array<number>} unread Indexes of the pages stored as unread.
 */
async function database(pages, unread = []) {
  const indexedDB = new IDBFactory();
  const seeder = blank({indexedDB});
  const records = await seed(seeder, pages);
  for (const [i, record] of records.entries()) {
    await putPageState(seeder, [record.id], unread.includes(i) ?
      {check: {checkedAt: 1}, unread: true} : {check: {checkedAt: 1}});
  }
  const claim = seeder.probe('claimDailyCheck');
  for (const kind of KINDS) await claim(1, kind, Date.now());
  await setClaim(seeder, Date.now());
  seeder.close();
  return {indexedDB, records};
}

async function visit(path, indexedDB, options = {}) {
  const pfp = loadScript({
    url: SITE + path,
    body: danbooruBody('<p>content</p>'),
    fetch: danbooru(() => new Set()),
    indexedDB,
    ...options,
  });
  await pageReady(pfp);
  return pfp;
}

test('opening a topic clears its NEW, with no request', async () => {
  const {indexedDB, records} = await database([
    {url: '/forum_topics/10'},
    {url: '/forum_topics/10?page=last'},
    {url: '/forum_topics/20'},
  ], [0, 1, 2]);
  const ids = records.map(({id}) => id);
  const pfp = await visit('/forum_topics/10?page=3', indexedDB);
  await waitFor(async () => (await unreadIds(pfp)).length === 1);
  assert.deepEqual(await unreadIds(pfp), [ids[2]],
      'any page of the topic reads it: both its saved pages');
  assert.ok(pfp.$('.pfp-nav-panel.pfp-has-new'), 'topic 20 is unread');
  assert.deepEqual(pfp.requests, []);
  pfp.close();

  const last = await visit('/forum_topics/20', indexedDB);
  await waitFor(() => last.$('.pfp-nav-panel') &&
    !last.$('.pfp-nav-panel.pfp-has-new'));
  assert.deepEqual(await unreadIds(last), []);
  assert.deepEqual(last.requests, []);
  last.close();
});

test('only a topic\'s HTML reads it, and only for this account',
    async () => {
      const {indexedDB, records} = await database([
        {url: '/forum_topics/10'},
        {url: '/forum_topics/10', userId: 2},
      ], [0]);
      await (async () => {
        const seeder = blank({indexedDB});
        await putPageState(seeder, [records[1].id],
            {userId: 2, unread: true});
        seeder.close();
      })();
      for (const path of ['/forum_topics', '/forum_posts/10',
        '/forum_topics/11']) {
        const pfp = await visit(path, indexedDB);
        await settle();
        assert.deepEqual(await unreadIds(pfp), [records[0].id], path);
        pfp.close();
      }
      const other = await visit('/forum_topics/10', indexedDB,
          {userId: 2, userName: 'other'});
      await waitFor(async () => (await unreadIds(other, 2)).length === 0);
      assert.deepEqual(await unreadIds(other), [records[0].id],
          'another account\'s reading leaves this one\'s');
      other.close();
    });

async function openList(indexedDB, options = {}) {
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    fetch: danbooru(() => new Set()),
    indexedDB,
    ...options,
  });
  await pageReady(pfp);
  await waitFor(() => pfp.$('.pfp-row'));
  return pfp;
}

const rowFor = (pfp, title) => pfp.$$('.pfp-row').find((row) =>
  row.querySelector('.pfp-col-title > a').textContent === title);
const chipsOf = (element) => [...element.querySelectorAll('.pfp-status')]
    .map((chip) => chip.textContent);

test('the list shows NEW on unread topics, and the New items filter ' +
    'lists them',
    async () => {
      const {indexedDB} = await database([
        {url: '/forum_topics/10', title: 'Unread'},
        {url: '/forum_topics/20', title: 'Read'},
        {url: '/pools/5', title: 'Pool'},
      ], [0]);
      const pfp = await openList(indexedDB);
      const chip = rowFor(pfp, 'Unread').querySelector('.pfp-status-new');
      assert.equal(chip.tagName, 'SPAN', 'the title opens the topic');
      assert.equal(chip.textContent, 'NEW');
      assert.equal(chip.title, 'New posts since you last looked');
      assert.deepEqual(chipsOf(rowFor(pfp, 'Read')), []);
      assert.equal(rowFor(pfp, 'Unread').querySelector('.pfp-watch'), null,
          'a topic has no bell');
      assert.equal(pfp.$('.pfp-new-count').textContent, '1');
      const box = pfp.$('#pfp-new-only');
      box.checked = true;
      box.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
      assert.deepEqual(pfp.$$('.pfp-row .pfp-col-title > a')
          .map((link) => link.textContent), ['Unread']);
      assert.ok(pfp.$('.pfp-nav-panel.pfp-has-new'));
      assert.deepEqual(pfp.requests, [], 'checked a moment ago');
    });

test('the list page asks when it is time, and shows the answer',
    async () => {
      const {indexedDB} = await database([
        {url: '/forum_topics/10', title: 'Topic'},
      ]);
      const seeder = blank({indexedDB});
      await setClaim(seeder, Date.now() - 11 * MINUTE);
      seeder.close();
      const pfp = await openList(indexedDB,
          {fetch: danbooru(() => new Set([10]))});
      await waitFor(() => chipsOf(rowFor(pfp, 'Topic')).length === 1);
      assert.deepEqual(chipsOf(rowFor(pfp, 'Topic')), ['NEW']);
      assert.deepEqual(pfp.requests, [unreadPath([10])]);
      await waitFor(() => pfp.$('.pfp-nav-panel.pfp-has-new'));
    });

test('the panel puts unread topics in "New", opening them as saved',
    async () => {
      const {indexedDB} = await database([
        {url: '/forum_topics/10?page=last', title: 'Topic'},
        {url: '/pools/5', title: 'Pool'},
      ], [0]);
      const pfp = await visit('/static/blank', indexedDB);
      press(pfp, 'KeyL', {shiftKey: true});
      await waitFor(() => pfp.$$('.pfp-option').length === 3);
      const group = pfp.$('.pfp-option-group');
      assert.deepEqual([...group.querySelectorAll('.pfp-option-title')]
          .map((title) => title.textContent), ['Topic']);
      const options = pfp.$$('.pfp-option');
      assert.equal(options[0].getAttribute('href'),
          `${SITE}/forum_topics/10?page=last`);
      assert.equal(options[0].querySelector('.pfp-option-url').textContent,
          'NEW/forum_topics/10?page=last');
      assert.deepEqual(options.map((option) => chipsOf(option)),
          [['NEW'], ['NEW'], []]);
      press(pfp, 'Enter');
      await waitFor(() => pfp.navigations.length === 1);
      assert.deepEqual(pfp.navigations,
          [{method: 'assign', url: `${SITE}/forum_topics/10?page=last`}]);
      assert.deepEqual(await unreadIds(pfp), ['seed-0000'],
          'opening it reads it there');
      assert.deepEqual(pfp.requests, []);
    });
