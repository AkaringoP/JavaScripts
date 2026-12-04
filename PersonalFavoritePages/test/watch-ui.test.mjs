/**
 * Feature C, C.5: watching on the list page and in the panel. The bell
 * on a row (and why a page cannot be watched), the NEW label that opens
 * only the new items and reads them, "New only", "Not checked" past the
 * limit, the panel's "New" group, the navbar dot, and the edit dialog's
 * notice. NEW takes the look of the "New" label on Danbooru's forum
 * (`topic-status label new`, forum.scss and 040_colors.scss,
 * danbooru/danbooru `bbd9f40`). Danbooru's answers as in
 * watch-check.test.mjs (`03c4210`, C.0).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {
  LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, plain, press, putPageState, seed, settle, storedRecords,
  waitFor,
} from './harness.mjs';

const KINDS = ['alias', 'post', 'pool', 'forumTopic', 'forumPost',
  'comment', 'artist', 'bur', 'tag'];
const MINUTE = 60 * 1000;

/**
 * A browser's database: saved pages, their states, today's daily checks
 * done, and the tag memo cache's artist names. Every state gets a check
 * of its own, so the list page asks Danbooru nothing for feature B.
 * @param {!Array<!Object>} pages makeRecord fields.
 * @param {!Object<number, !Object>=} watches Watch states by page index.
 * @param {!Object<number, string>=} artists Cached names by artist id.
 */
async function database(pages, watches = {}, artists = {}) {
  const indexedDB = new IDBFactory();
  const seeder = loadScript({url: `${SITE}/static/blank`, indexedDB});
  const records = await seed(seeder, pages);
  for (const [i] of records.entries()) {
    const watch = watches[i];
    await putPageState(seeder, [records[i].id],
        watch ? {check: {checkedAt: 1}, watch} : {check: {checkedAt: 1}});
  }
  const claim = seeder.probe('claimDailyCheck');
  for (const kind of KINDS) await claim(1, kind, Date.now());
  const names = Object.entries(artists).map(([id, name]) => [Number(id), name]);
  if (names.length) {
    await seeder.probe('writeTagCache')(1, {artists: new Map(names)},
        Date.now());
  }
  seeder.close();
  return {indexedDB, records};
}

/**
 * Danbooru answering a watch request (`…json?…&limit=N&only=id`) with the
 * ids listed for its path and decoded query without `limit` and `only`;
 * any other request fails the test's expectations by throwing.
 */
function danbooru(lists = {}) {
  return async (href) => {
    const url = new URL(href, SITE);
    const query = [...url.searchParams]
        .filter(([name]) => !['limit', 'only'].includes(name))
        .map(([name, value]) => `${name}=${value}`).join('&');
    const answer = lists[url.pathname + (query ? `?${query}` : '')];
    if (!answer) throw new Error(`unexpected request ${href}`);
    if (typeof answer === 'function') return answer();
    const limit = Number(url.searchParams.get('limit'));
    return jsonResponse(answer.map((id) => ({id})).slice(0, limit));
  };
}

async function openList(indexedDB, lists = {}, options = {}) {
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    fetch: danbooru(lists),
    indexedDB,
    ...options,
  });
  await pageReady(pfp);
  await waitFor(() => pfp.$('.pfp-row'));
  return pfp;
}

async function visit(path, indexedDB, lists = {}) {
  const pfp = loadScript({
    url: SITE + path,
    body: danbooruBody('<p>content</p>'),
    fetch: danbooru(lists),
    indexedDB,
  });
  await pageReady(pfp);
  return pfp;
}

const rowFor = (pfp, title) => pfp.$$('.pfp-row').find((row) =>
  row.querySelector('.pfp-col-title > a').textContent === title);
const bellOf = (pfp, title) => rowFor(pfp, title)?.querySelector('.pfp-watch');
const chipsOf = (element) => [...element.querySelectorAll('.pfp-status')]
    .map((chip) => chip.textContent);
const titles = (pfp) => pfp.$$('.pfp-row .pfp-col-title > a')
    .map((link) => link.textContent);
const toast = (pfp) => pfp.$('#pfp-toast')?.textContent ?? '';
const toastIsError = (pfp) =>
  pfp.$('#pfp-toast')?.classList.contains('pfp-toast-error');

async function watchOf(pfp, id) {
  return plain((await pfp.probe('listPageStates')(1)).get(id)?.watch ?? null);
}
async function recordOf(pfp, id) {
  return (await storedRecords(pfp)).find((record) => record.id === id);
}
function tick(pfp, id, on = true) {
  const box = pfp.$(`#${id}`);
  box.checked = on;
  box.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
}
function click(pfp, element, init = {}) {
  const event = new pfp.window.MouseEvent(init.type ?? 'click', {
    bubbles: true, cancelable: true, button: 0, ...init});
  element.dispatchEvent(event);
  return event;
}
function type(pfp, field, value) {
  field.value = value;
  field.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
}

test('a watch kept at an address that cannot be watched now can be ' +
    'turned off from its bell (P10)', async () => {
  const {indexedDB} = await database([
    {url: '/posts?post[tags]=order:score', title: 'Sorted', watch: true},
    {url: '/forum_topics', title: 'Forum', watch: true},
  ]);
  const pfp = await openList(indexedDB);
  for (const title of ['Sorted', 'Forum']) {
    const bell = bellOf(pfp, title);
    assert.ok(bell, title);
    assert.equal(bell.getAttribute('aria-pressed'), 'true');
    assert.equal(bell.getAttribute('aria-disabled'), null);
    assert.match(bell.title, /^Watched, but never checked: .* Click to stop watching it\.$/);
    bell.click();
    await waitFor(async () => !(await storedRecords(pfp))
        .find((record) => record.title === title).watch);
  }
  // Off, the one that could be watched elsewhere has a faint bell; the
  // other none.
  await waitFor(() => bellOf(pfp, 'Forum') === null);
  assert.equal(bellOf(pfp, 'Sorted').getAttribute('aria-disabled'), 'true');
});

test('rows that can be watched get a bell; others say what to change or ' +
    'have none', async () => {
      const now = Date.now();
      const {indexedDB} = await database([
        {url: '/posts?tags=a', title: 'Search', watch: true},
        {url: '/comments?group_by=comment', title: 'Comments'},
        {url: '/wiki_pages/touhou', title: 'Wiki'},
        {url: '/artists/9', title: 'Artist'},
        {url: '/posts?tags=a+order:score', title: 'By score'},
        {url: '/wiki_pages/help:api', title: 'Help wiki'},
        {url: '/forum_topics?search[title]=x', title: 'Topic list'},
        {url: '/pools/5', title: 'Pool'},
        {url: '/forum_topics/4', title: 'Topic'},
        {url: '/posts?tags=a+random:5', title: 'Random'},
        {url: '/users?name=albert', title: 'One user'},
        {url: '/forum_topics', title: 'Forum'},
      ], {0: {seenId: 1, topId: 1, checkedAt: now}});
      const pfp = await openList(indexedDB);
      const look = (title) => {
        const bell = bellOf(pfp, title);
        return bell && [bell.getAttribute('aria-pressed'),
          bell.getAttribute('aria-disabled'), bell.title];
      };
      assert.deepEqual(look('Search'), ['true', null,
        'Watching for new posts']);
      assert.deepEqual(look('Comments'), ['false', null,
        'Watch for new items']);
      assert.deepEqual(look('Wiki'), ['false', null, 'Watch for new posts']);
      assert.deepEqual(look('Artist'), ['false', null, 'Watch for new posts']);
      assert.deepEqual(look('By score'), [null, 'true',
        'Cannot be watched: Only the newest-first order can be watched. ' +
        'To watch its new posts, save this search without order:score.']);
      assert.deepEqual(look('Random'), [null, 'true',
        'Cannot be watched: A random pick cannot be watched. To watch its ' +
        'new posts, save this search without random.']);
      // No other address of these could be watched either: no bell, as
      // for the pages of other kinds (user decision, 2026-12-04).
      for (const title of ['Help wiki', 'Topic list', 'Forum', 'One user']) {
        assert.equal(look(title), null, title);
      }
      assert.equal(look('Pool'), null);
      assert.equal(look('Topic'), null);
      assert.equal(bellOf(pfp, 'Search').getAttribute('aria-label'),
          'Watch "Search" for new posts');
      assert.equal(pfp.$$('thead .pfp-col-watch').length, 1);
      assert.equal(pfp.$$('tbody .pfp-col-watch').length, 12,
          'every row keeps the column');
      assert.deepEqual(pfp.requests, []);
    });

test('a bell that says why shows the reason and changes nothing',
    async () => {
      const {indexedDB} = await database([
        {url: '/posts?tags=a+order:score', title: 'By score'},
      ]);
      const pfp = await openList(indexedDB);
      bellOf(pfp, 'By score').click();
      assert.equal(toast(pfp), 'Only the newest-first order can be ' +
          'watched. To watch its new posts, save this search without ' +
          'order:score.');
      assert.equal(bellOf(pfp, 'By score').getAttribute('aria-label'),
          'Cannot watch "By score": Only the newest-first order can be ' +
          'watched. To watch its new posts, save this search without ' +
          'order:score.');
      await settle();
      assert.deepEqual(pfp.requests, []);
      assert.equal((await recordOf(pfp, 'seed-0000')).watch, undefined);
    });

test('the bell turns watching on, asking Danbooru, and off again',
    async () => {
      const {indexedDB} = await database([
        {url: '/posts?tags=a', title: 'Search'},
        {url: '/pools/5', title: 'Pool'},
      ]);
      const pfp = await openList(indexedDB,
          {'/posts.json?tags=a': [30, 20, 10]});
      bellOf(pfp, 'Search').focus();
      bellOf(pfp, 'Search').click();
      await waitFor(() =>
        bellOf(pfp, 'Search')?.getAttribute('aria-pressed') === 'true');
      assert.equal(toast(pfp),
          'Watching for new posts: checked when this list or the panel ' +
          'opens.');
      assert.equal(toastIsError(pfp), false);
      assert.deepEqual(pfp.requests,
          [`${SITE}/posts.json?tags=a&limit=20&only=id%2Cis_deleted%2Cis_banned`]);
      assert.equal((await recordOf(pfp, 'seed-0000')).watch, true);
      assert.equal((await watchOf(pfp, 'seed-0000')).seenId, 30);
      assert.equal(pfp.document.activeElement, bellOf(pfp, 'Search'),
          'the keyboard stays on the bell');
      assert.equal(bellOf(pfp, 'Search').title, 'Watching for new posts');

      bellOf(pfp, 'Search').click();
      await waitFor(() =>
        bellOf(pfp, 'Search')?.getAttribute('aria-pressed') === 'false');
      assert.equal(toast(pfp), 'No longer watched.');
      assert.equal((await recordOf(pfp, 'seed-0000')).watch, undefined);
      assert.equal(await watchOf(pfp, 'seed-0000'), null);
      assert.equal(pfp.requests.length, 1, 'turning off asks nothing');
    });

test('a second press while Danbooru is asked does nothing', async () => {
  const {indexedDB} = await database([{url: '/posts?tags=a', title: 'S'}]);
  let answer;
  const pfp = await openList(indexedDB, {
    '/posts.json?tags=a': () => new Promise((resolve) => {
      answer = () => resolve(jsonResponse([{id: 2}, {id: 1}]));
    }),
  });
  bellOf(pfp, 'S').click();
  await waitFor(() => answer);
  assert.equal(bellOf(pfp, 'S').getAttribute('aria-busy'), 'true');
  bellOf(pfp, 'S').click();
  await settle();
  assert.equal(pfp.requests.length, 1);
  answer();
  await waitFor(() => bellOf(pfp, 'S')?.getAttribute('aria-pressed') ===
      'true');
  assert.equal(bellOf(pfp, 'S').getAttribute('aria-busy'), null);
  assert.equal(pfp.requests.length, 1);
});

test('the bell says why watching could not start', async () => {
  const pages = [
    {url: '/posts?tags=a', title: 'Out of order'},
    {url: '/posts?tags=b', title: 'Failing'},
    {url: '/artists/9', title: 'Nameless'},
    {url: '/posts?tags=c', title: 'Garbled'},
    {url: '/posts?tags=d', title: 'Unreachable'},
  ];
  const {indexedDB} = await database(pages);
  const pfp = await openList(indexedDB, {
    '/posts.json?tags=a': [10, 20],
    '/posts.json?tags=b': () => jsonResponse({error: 'x'}, 500),
    '/artists.json?search[id]=9': [],
    '/posts.json?tags=c': () => jsonResponse({id: 1}),
    '/posts.json?tags=d': () => Promise.reject(new TypeError('offline')),
  });
  const tryWatch = async (title, text) => {
    pfp.$('#pfp-toast')?.remove();
    bellOf(pfp, title).click();
    await waitFor(() => toast(pfp));
    assert.equal(toast(pfp), text);
    assert.equal(toastIsError(pfp), true);
    await settle();
    assert.equal(bellOf(pfp, title).getAttribute('aria-pressed'), 'false');
  };
  await tryWatch('Out of order', 'Danbooru does not list this page newest ' +
      'first, so it cannot be watched.');
  await tryWatch('Nameless', 'Danbooru gave no name for this artist, so ' +
      'its posts cannot be watched.');
  await tryWatch('Failing',
      'Danbooru could not be asked (HTTP 500). Try again later.');
  await tryWatch('Garbled', 'Danbooru could not be asked. Try again later.');
  await tryWatch('Unreachable',
      'Danbooru could not be asked. Try again later.');
  const stored = await storedRecords(pfp);
  assert.deepEqual(stored.map((record) => record.watch),
      [undefined, undefined, undefined, undefined, undefined]);
  const states = await pfp.probe('listPageStates')(1);
  assert.deepEqual([...states.values()].filter((state) => state.watch), []);
});

test('the bell says when the limit is reached', async () => {
  const now = Date.now();
  const pages = Array.from({length: 31}, (_, i) => ({
    url: `/posts?tags=t${i}`, title: `S${i}`, watch: i < 30 || undefined}));
  const watches = Object.fromEntries(Array.from({length: 30},
      (_, i) => [i, {seenId: 1, topId: 1, checkedAt: now}]));
  const {indexedDB} = await database(pages, watches);
  const pfp = await openList(indexedDB, {'/posts.json?tags=t30': [5]},
      {});
  // The rows past the first list page are out of sight: S30 is last.
  pfp.window.history.replaceState(null, '', `${LIST_URL}?page=2`);
  pfp.window.dispatchEvent(new pfp.window.PopStateEvent('popstate'));
  await waitFor(() => bellOf(pfp, 'S30'));
  bellOf(pfp, 'S30').click();
  await waitFor(() => toast(pfp));
  assert.equal(toast(pfp),
      'At most 30 pages can be watched. Stop watching one first.');
  assert.equal((await recordOf(pfp, 'seed-0030')).watch, undefined);
});

test('NEW opens only the new items and reads them', async () => {
  const now = Date.now();
  const {indexedDB} = await database([
    {url: '/posts?tags=a', title: 'Search', watch: true},
    {url: '/comments?group_by=comment', title: 'Comments', watch: true},
    {url: '/wiki_pages/touhou', title: 'Wiki', watch: true},
    {url: '/artists/9', title: 'Named artist', watch: true},
    {url: '/artists/8', title: 'Unnamed artist', watch: true},
    {url: '/posts?tags=b', title: 'Seen', watch: true},
    {url: '/posts?tags=c', title: 'Not watched'},
  ], {
    0: {seenId: 5, topId: 9, checkedAt: now},
    1: {seenId: 50, topId: 70, checkedAt: now},
    2: {seenId: 7, topId: 8, checkedAt: now},
    3: {seenId: 3, topId: 4, checkedAt: now},
    4: {seenId: 3, topId: 4, checkedAt: now},
    5: {seenId: 9, topId: 9, checkedAt: now},
    6: {seenId: 1, topId: 2, checkedAt: now},
  }, {9: 'kantoku'});
  const pfp = await openList(indexedDB);
  const newOf = (title) =>
    rowFor(pfp, title).querySelector('.pfp-status-new');
  const hrefOf = (title) => newOf(title)?.getAttribute('href');
  assert.equal(hrefOf('Search'), `${SITE}/posts?tags=a+id%3A%3E5`);
  assert.equal(hrefOf('Comments'),
      `${SITE}/comments?group_by=comment&search%5Bid_gt%5D=50`);
  assert.equal(hrefOf('Wiki'), `${SITE}/posts?tags=touhou+id%3A%3E7`);
  assert.equal(hrefOf('Named artist'),
      `${SITE}/posts?tags=kantoku+id%3A%3E3`);
  assert.equal(newOf('Unnamed artist').tagName, 'SPAN',
      'no name cached: a label only');
  assert.equal(newOf('Seen'), null);
  assert.equal(newOf('Not watched'), null, 'a stale state of no watch');
  assert.equal(newOf('Search').textContent, 'NEW');
  assert.equal(newOf('Search').title, 'Open only the new posts');
  assert.equal(newOf('Comments').title, 'Open only the new items');
  assert.deepEqual(chipsOf(rowFor(pfp, 'Search')), ['NEW']);

  // A plain click reads first, then leaves.
  const event = click(pfp, newOf('Search'));
  assert.equal(event.defaultPrevented, true);
  await waitFor(() => pfp.navigations.length === 1);
  assert.deepEqual(pfp.navigations, [
    {method: 'assign', url: `${SITE}/posts?tags=a+id%3A%3E5`}]);
  assert.deepEqual(await watchOf(pfp, 'seed-0000'),
      {seenId: 9, topId: 9, checkedAt: now});

  // A new tab: read, and the label goes.
  const ctrl = click(pfp, newOf('Wiki'), {ctrlKey: true});
  assert.equal(ctrl.defaultPrevented, false);
  await waitFor(() => !newOf('Wiki'));
  assert.equal((await watchOf(pfp, 'seed-0002')).seenId, 8);
  const middle = click(pfp, newOf('Comments'), {type: 'auxclick', button: 1});
  assert.equal(middle.defaultPrevented, false);
  await waitFor(() => !newOf('Comments'));
  assert.equal((await watchOf(pfp, 'seed-0001')).seenId, 70);
  click(pfp, newOf('Named artist'), {type: 'auxclick', button: 2});
  await settle();
  assert.equal((await watchOf(pfp, 'seed-0003')).seenId, 3,
      'a right click opens nothing');
  assert.equal(pfp.navigations.length, 1);
  assert.equal((await recordOf(pfp, 'seed-0000')).updatedAt,
      (await storedRecords(pfp))[0].createdAt, 'the record is left as it is');
  assert.deepEqual(pfp.requests, []);
});

test('the New items filter lists the watched pages with new items', async () => {
  const now = Date.now();
  const {indexedDB} = await database([
    {url: '/posts?tags=a', title: 'New A', watch: true},
    {url: '/posts?tags=b', title: 'Seen B', watch: true},
    {url: '/posts?tags=c', title: 'New C', watch: true},
    {url: '/pools/5', title: 'Pool'},
    {url: '/posts?tags=d', title: 'Unwatched D'},
  ], {
    0: {seenId: 1, topId: 2, checkedAt: now},
    1: {seenId: 2, topId: 2, checkedAt: now},
    2: {seenId: 0, topId: 2, checkedAt: now},
    // A state left from a watch that is off: not new.
    4: {seenId: 0, topId: 2, checkedAt: now},
  });
  const pfp = await openList(indexedDB);
  assert.equal(pfp.$('.pfp-new-count').textContent, '2');
  assert.ok(pfp.$$('.pfp-col-handle').length > 0);
  tick(pfp, 'pfp-new-only');
  assert.deepEqual(titles(pfp), ['New A', 'New C']);
  assert.deepEqual(pfp.$$('.pfp-col-handle'), [],
      'no dragging in a filtered list');
  tick(pfp, 'pfp-stale-only');
  assert.deepEqual(titles(pfp), [], 'both: what is both');
  tick(pfp, 'pfp-stale-only', false);
  tick(pfp, 'pfp-new-only', false);
  assert.equal(titles(pfp).length, 5);
});

test('past the limit, watched pages say they are not checked', async () => {
  const now = Date.now();
  // 31 watched (a Sync can bring more than the limit): the last in the
  // custom order is not checked, and a pinned page comes first.
  const pages = Array.from({length: 32}, (_, i) => ({
    url: `/posts?tags=t${i}`, title: `S${i}`, watch: i < 31 || undefined,
    pinned: i === 30}));
  const watches = Object.fromEntries(Array.from({length: 31},
      (_, i) => [i, {seenId: 1, topId: 1, checkedAt: now}]));
  const {indexedDB} = await database(pages, watches);
  const pfp = await openList(indexedDB);
  // 20 rows a page: the end of the order is on the second.
  pfp.window.history.replaceState(null, '', `${LIST_URL}?page=2`);
  pfp.window.dispatchEvent(new pfp.window.PopStateEvent('popstate'));
  await waitFor(() => rowFor(pfp, 'S31'));
  assert.deepEqual(titles(pfp).slice(-3), ['S28', 'S29', 'S31']);
  await waitFor(() => chipsOf(rowFor(pfp, 'S29')).length);
  assert.deepEqual(chipsOf(rowFor(pfp, 'S29')), ['Not checked']);
  assert.deepEqual(chipsOf(rowFor(pfp, 'S28')), []);
  assert.equal(rowFor(pfp, 'S30'), undefined, 'pinned: on the first page');
  assert.deepEqual(chipsOf(rowFor(pfp, 'S31')), [], 'not watched');
  assert.match(bellOf(pfp, 'S29').title, /not checked: more than 30/);
  assert.deepEqual(pfp.requests, []);
});

test('the panel puts the pages with new items first', async () => {
  const now = Date.now();
  const {indexedDB} = await database([
    {url: '/posts?tags=a', title: 'Search', watch: true, pinned: true},
    {url: '/pools/5', title: 'Pool'},
    {url: '/artists/8', title: 'Unnamed artist', watch: true},
    {url: '/posts?tags=b', title: 'Seen', watch: true},
  ], {
    0: {seenId: 5, topId: 9, checkedAt: now},
    2: {seenId: 3, topId: 4, checkedAt: now},
    3: {seenId: 9, topId: 9, checkedAt: now},
  });
  const pfp = await visit('/pools/5', indexedDB);
  await waitFor(() => pfp.$('.pfp-nav-panel.pfp-has-new'));
  press(pfp, 'KeyL', {shiftKey: true});
  await waitFor(() => pfp.$$('.pfp-option').length === 6);
  const group = pfp.$('.pfp-option-group');
  assert.equal(group.getAttribute('role'), 'group');
  assert.equal(group.getAttribute('aria-label'), 'New');
  assert.deepEqual([...group.querySelectorAll('.pfp-option-title')]
      .map((title) => title.textContent), ['Search', 'Unnamed artist']);
  const options = pfp.$$('.pfp-option');
  assert.deepEqual(options.map((option) => option.getAttribute('href')), [
    `${SITE}/posts?tags=a+id%3A%3E5`,
    `${SITE}/artists/8`,
    `${SITE}/posts?tags=a`,
    `${SITE}/pools/5`,
    `${SITE}/artists/8`,
    `${SITE}/posts?tags=b`,
  ]);
  assert.equal(options[0].querySelector('.pfp-option-url').textContent,
      'NEW/posts?tags=a+id:>5');
  assert.deepEqual(options.map((option) => chipsOf(option)),
      [['NEW'], ['NEW'], ['NEW'], [], ['NEW'], []]);
  assert.equal(pfp.$('.pfp-option[aria-selected="true"]'), options[3],
      'the pick starts at the page being viewed');
  assert.equal(options[3].getAttribute('aria-current'), 'page');
  assert.equal(pfp.$('.pfp-popover-message').hidden, true,
      'the group is not counted against the rows shown');
  assert.deepEqual(pfp.requests, [], 'nothing is due');

  // Up three to the first "New" option; Enter reads it, then goes.
  press(pfp, 'ArrowUp');
  press(pfp, 'ArrowUp');
  press(pfp, 'ArrowUp');
  press(pfp, 'Enter');
  await waitFor(() => pfp.navigations.length === 1);
  assert.deepEqual(pfp.navigations,
      [{method: 'assign', url: `${SITE}/posts?tags=a+id%3A%3E5`}]);
  assert.equal((await watchOf(pfp, 'seed-0000')).seenId, 9);
});

test('NEW pages first off: no New group, each keeps its place and label',
    async () => {
      const now = Date.now();
      const {indexedDB} = await database([
        {url: '/posts?tags=a', title: 'Search', watch: true},
        {url: '/pools/5', title: 'Pool'},
        {url: '/posts?tags=b', title: 'Seen', watch: true},
      ], {
        0: {seenId: 5, topId: 9, checkedAt: now},
        2: {seenId: 9, topId: 9, checkedAt: now},
      });
      const setup = loadScript({url: `${SITE}/static/blank`, indexedDB});
      await setup.probe('saveSettings')({newFirst: false});
      setup.close();
      const pfp = await visit('/pools/5', indexedDB);
      await waitFor(() => pfp.$('.pfp-nav-panel.pfp-has-new'));
      press(pfp, 'KeyL', {shiftKey: true});
      await waitFor(() => pfp.$$('.pfp-option').length === 3);
      assert.equal(pfp.$('.pfp-option-group'), null);
      const options = pfp.$$('.pfp-option');
      assert.deepEqual(options.map((option) => option.getAttribute('href')),
          [`${SITE}/posts?tags=a`, `${SITE}/pools/5`, `${SITE}/posts?tags=b`],
          'each opens as saved');
      assert.deepEqual(options.map((option) => chipsOf(option)),
          [['NEW'], [], []]);
    });

test('the panel: a typed filter drops the group, a click reads too',
    async () => {
      const now = Date.now();
      const {indexedDB} = await database([
        {url: '/posts?tags=a', title: 'Search A', watch: true},
        {url: '/posts?tags=b', title: 'Search B', watch: true},
        {url: '/posts?tags=c', title: 'Search C', watch: true},
      ], {
        0: {seenId: 5, topId: 9, checkedAt: now},
        1: {seenId: 1, topId: 2, checkedAt: now},
        2: {seenId: 3, topId: 6, checkedAt: now},
      });
      const pfp = await visit('/static/blank', indexedDB);
      press(pfp, 'KeyL', {shiftKey: true});
      await waitFor(() => pfp.$$('.pfp-option').length === 6);
      const input = pfp.$('.pfp-popover-filter');
      type(pfp, input, 'search');
      assert.equal(pfp.$('.pfp-option-group'), null);
      assert.equal(pfp.$$('.pfp-option').length, 3);
      type(pfp, input, '');
      assert.equal(pfp.$$('.pfp-option').length, 6);
      // A right click opens a menu, not the page.
      click(pfp, pfp.$$('.pfp-option')[1], {type: 'auxclick', button: 2});
      await settle();
      assert.equal((await watchOf(pfp, 'seed-0001')).seenId, 1);
      // A middle click on a "New" option opens a tab: read it, and the
      // panel follows.
      click(pfp, pfp.$$('.pfp-option')[1], {type: 'auxclick', button: 1});
      await waitFor(() => pfp.$$('.pfp-option').length === 5);
      assert.equal((await watchOf(pfp, 'seed-0001')).seenId, 2);
      // So does a Ctrl+click, left to the browser.
      const ctrl = click(pfp, pfp.$$('.pfp-option')[1], {ctrlKey: true});
      assert.equal(ctrl.defaultPrevented, false);
      await waitFor(() => pfp.$$('.pfp-option').length === 4);
      assert.equal((await watchOf(pfp, 'seed-0002')).seenId, 6);
      assert.deepEqual(pfp.navigations, []);
      // A plain click on one reads it, then leaves.
      const event = click(pfp, pfp.$$('.pfp-option')[0]);
      assert.equal(event.defaultPrevented, true);
      await waitFor(() => pfp.navigations.length === 1);
      assert.deepEqual(pfp.navigations,
          [{method: 'assign', url: `${SITE}/posts?tags=a+id%3A%3E5`}]);
      assert.equal((await watchOf(pfp, 'seed-0000')).seenId, 9);
    });

test('the panel shows what a check finds while it is open', async () => {
  const {indexedDB} = await database([
    {url: '/pools/5', title: 'Pool'},
    {url: '/posts?tags=a', title: 'Search', watch: true},
  ], {1: {seenId: 5, checkedAt: Date.now() - 11 * MINUTE}});
  const pfp = await visit('/static/blank', indexedDB,
      {'/posts.json?tags=a': [8]});
  press(pfp, 'KeyL', {shiftKey: true});
  await waitFor(() => pfp.$$('.pfp-option').length === 3);
  assert.deepEqual(pfp.$$('.pfp-option-title').map((t) => t.textContent),
      ['Search', 'Pool', 'Search']);
  assert.equal(pfp.$('.pfp-option[aria-selected="true"] .pfp-option-title')
      .textContent, 'Pool', 'the pick stays where it was');
  assert.equal(pfp.$('.pfp-option').getAttribute('href'),
      `${SITE}/posts?tags=a+id%3A%3E5`);
  // The dot too.
  await waitFor(() => pfp.$('.pfp-nav-panel.pfp-has-new'));
  press(pfp, 'ArrowUp');
  press(pfp, 'Enter', {shiftKey: true});
  await waitFor(() => pfp.opened.length === 1);
  assert.deepEqual(pfp.opened.map(({url}) => url),
      [`${SITE}/posts?tags=a+id%3A%3E5`]);
  await waitFor(() => !pfp.$('.pfp-nav-panel.pfp-has-new'));
  assert.equal((await watchOf(pfp, 'seed-0001')).seenId, 8);
});

test('the navbar dot shows stored news only, and follows the list',
    async () => {
      const now = Date.now();
      const {indexedDB} = await database([
        {url: '/posts?tags=a', title: 'Search', watch: true},
        {url: '/posts?tags=b', title: 'Unwatched with a state'},
      ], {
        0: {seenId: 1, topId: 1, checkedAt: now},
        1: {seenId: 1, topId: 5, checkedAt: now},
      });
      const quiet = await visit('/static/blank', indexedDB);
      await settle();
      const button = quiet.$('.pfp-nav-panel');
      assert.equal(button.classList.contains('pfp-has-new'), false);
      assert.equal(button.getAttribute('aria-label'),
          'Open the Favorite Pages panel');
      assert.deepEqual(quiet.requests, []);
      quiet.close();

      // A check found something: the dot, and its words.
      const seeder = await visit('/static/blank', indexedDB);
      await seeder.probe('recordWatchCheck')(1,
          {id: 'seed-0000', url: `${SITE}/posts?tags=a`}, 4);
      seeder.close();
      const pfp = await visit('/static/blank', indexedDB);
      await waitFor(() => pfp.$('.pfp-nav-panel.pfp-has-new'));
      assert.equal(pfp.$('.pfp-nav-panel').getAttribute('aria-label'),
          'Open the Favorite Pages panel: some pages show NEW');
      assert.match(pfp.$('.pfp-nav-panel').title,
          /\(Shift\+L\): some pages show NEW$/);
      assert.deepEqual(pfp.requests, []);
      pfp.close();

      // Visiting the search reads it, and the dot goes.
      const reader = await visit('/posts?tags=a', indexedDB,
          {'/posts.json?tags=a': [4]});
      await waitFor(() => reader.requests.length === 1);
      await waitFor(() => !reader.$('.pfp-nav-panel.pfp-has-new'));
      assert.ok(reader.$('.pfp-nav-panel'), 'still there');
    });

test('the dot is on the list page too, and goes with the last watch',
    async () => {
      const now = Date.now();
      const {indexedDB} = await database([
        {url: '/posts?tags=a', title: 'Search', watch: true},
      ], {0: {seenId: 1, topId: 4, checkedAt: now}});
      const pfp = await openList(indexedDB);
      await waitFor(() => pfp.$('.pfp-nav-panel.pfp-has-new'));
      bellOf(pfp, 'Search').click();
      await waitFor(() => toast(pfp) === 'No longer watched.');
      await waitFor(() => !pfp.$('.pfp-nav-panel.pfp-has-new'));
      assert.equal(pfp.$('.pfp-new-count').textContent, '0');
    });

test('the edit dialog says when an edit stops a watch', async () => {
  const now = Date.now();
  const {indexedDB} = await database([
    {url: '/posts?tags=a', title: 'Watched', watch: true},
    {url: '/posts?tags=b', title: 'Plain'},
    {url: '/comments?group_by=comment', title: 'Comments', watch: true},
  ], {
    0: {seenId: 1, topId: 4, checkedAt: now},
    2: {seenId: 1, topId: 1, checkedAt: now},
  });
  const pfp = await openList(indexedDB);
  const note = () => [...pfp.$$('#pfp-dialog .pfp-field-note')]
      .filter((p) => !p.hidden).map((p) => p.textContent);
  const edit = async (title) => {
    rowFor(pfp, title).querySelector('.pfp-edit').click();
    await waitFor(() => pfp.$('#pfp-dialog'));
    return pfp.$('#pfp-dialog input[name=url]');
  };
  let url = await edit('Plain');
  type(pfp, url, '/posts?tags=b+order:score');
  assert.deepEqual(note(), [], 'not watched: nothing to say');
  pfp.$('#pfp-dialog button[type=button]:last-child').click();
  await waitFor(() => !pfp.$('#pfp-dialog'));

  url = await edit('Comments');
  type(pfp, url, '/comments');
  assert.deepEqual(note(), ['Updating stops watching it for new items: ' +
      'Comments grouped by post cannot be watched. Search them, or list ' +
      'them by comment.']);
  pfp.$('#pfp-dialog button[type=button]:last-child').click();
  await waitFor(() => !pfp.$('#pfp-dialog'));

  url = await edit('Watched');
  assert.deepEqual(note(), []);
  type(pfp, url, '/posts?tags=a+order:score');
  assert.deepEqual(note(), ['Updating stops watching it for new posts: ' +
      'Only the newest-first order can be watched. To watch its new posts, ' +
      'save this search without order:score.']);
  type(pfp, url, '/posts?tags=a+b');
  assert.deepEqual(note(), [], 'still watchable');
  type(pfp, url, '/posts?tags=a+random:5');
  const primary = pfp.$('#pfp-dialog button[type=submit]');
  await waitFor(() => !primary.disabled);
  primary.click();
  await waitFor(() => !pfp.$('#pfp-dialog'));
  assert.equal(toast(pfp), 'Updated. No longer watched.');
  const record = await recordOf(pfp, 'seed-0000');
  assert.equal(record.watch, undefined);
  assert.equal(record.url, `${SITE}/posts?tags=a+random%3A5`);
  await waitFor(() => !rowFor(pfp, 'Watched').querySelector('.pfp-watch')
      ?.matches('[aria-pressed="true"]'));
  assert.equal(bellOf(pfp, 'Watched').getAttribute('aria-disabled'), 'true');
  await waitFor(() => !pfp.$('.pfp-nav-panel.pfp-has-new'));
});
