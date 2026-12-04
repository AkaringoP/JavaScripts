/**
 * Aliased wiki pages and the latest forum page / report.
 *
 * The wiki fixture follows danbooru/danbooru at 317f586:
 * app/views/wiki_pages/show.html.erb (#wiki-page-body) and
 * TagRelationshipsComponent (the notice, with link_to_wiki_or_artist's
 * a.wiki-link showing the tag name, classed with its tag-type-N; an
 * artist's links to its artist entry).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, plain, putPageState, seededDatabase, settle, storedRecords,
  waitFor} from './harness.mjs';

const at = (path) => SITE + path;
const toast = (pfp) => pfp.$('#pfp-toast')?.textContent ?? '';
/** The list page's line on what the day's checks did (R42). */
const notice = (pfp) => {
  const line = pfp.$('.pfp-list-notice');
  return line && !line.hidden ?
    line.querySelector('.pfp-list-notice-text').textContent : '';
};

/**
 * An old tag's wiki page after the tag was aliased: Danbooru shows "does
 * not exist" and the notice naming the new tag.
 * @param {string} oldTag
 * @param {?string} newTag Null for a page without the notice.
 * @param {!Object=} options loadScript options, and the new tag's
 *     `category` (1 is an artist's; 0 by default).
 */
function aliasedWiki(oldTag, newTag, {category = 0, ...options} = {}) {
  const href = category === 1 ?
      `/artists/show_or_new?name=${newTag}` : `/wiki_pages/${newTag}`;
  const notice = newTag === null ? '' :
      '<p class="fineprint">This tag has been aliased to ' +
      `<a class="tag-type-${category} wiki-link" href="${href}">` +
      `${newTag}</a> ` +
      '(<a class="wiki-link" href="/wiki_pages/help:tag_aliases">learn ' +
      'more</a>).</p>';
  return loadScript({
    url: at(`/wiki_pages/${oldTag}`),
    title: `${oldTag.replace(/_/g, ' ')} Wiki | Danbooru`,
    body: danbooruBody(`<div id="c-wiki-pages"><div id="a-show">
<h1 id="wiki-page-title"><a href="/posts?tags=${oldTag}">${oldTag}</a></h1>
<div id="wiki-page-body" class="prose"><p>This wiki page does not exist.</p>
${notice}</div></div></div>`),
    before(window) {
      window.document.body.dataset.controller = 'wiki-pages';
      window.document.body.dataset.action = 'show';
    },
    ...options,
  });
}

const band = (pfp) => pfp.$('#pfp-alias-band');
const bandText = (pfp) => band(pfp).querySelector('.pfp-alias-band-text')
    .textContent;
const bandActions = (pfp) => [...band(pfp).querySelectorAll('button')]
    .map((button) => button.textContent);
const bandButton = (pfp, label) => [...band(pfp).querySelectorAll('button')]
    .find((button) => button.textContent === label);

/** A loaded page's page_state rows, by page id. */
async function states(pfp) {
  return Object.fromEntries([...await pfp.probe('listPageStates')(1)]
      .map(([id, state]) => [id, plain(state)]));
}

test('an aliased artist wiki page moves on when it is opened', async () => {
  const pfp = aliasedWiki('eye_contact', 'looking_at_viewer', {
    category: 1,
    indexedDB: await seededDatabase([
      {url: '/wiki_pages/eye_contact', title: 'Eye Contact Wiki',
        memo: 'kept'},
    ]),
  });
  await pageReady(pfp);
  await waitFor(() => toast(pfp).includes('moved'));
  assert.equal(toast(pfp), 'Favorite Pages: moved to looking_at_viewer, ' +
      'the tag this one was aliased to.');
  const [record] = await storedRecords(pfp);
  assert.deepEqual([record.id, record.url, record.title, record.memo],
      ['seed-0000', at('/wiki_pages/looking_at_viewer'),
        'Looking At Viewer Wiki', 'kept']);
});

test('a title the user wrote stays when the page moves', async () => {
  const pfp = aliasedWiki('eye_contact', 'looking_at_viewer', {
    category: 1,
    indexedDB: await seededDatabase([
      {url: '/wiki_pages/eye_contact', title: 'Gaze tags'},
    ]),
  });
  await pageReady(pfp);
  await waitFor(() => toast(pfp) !== '');
  assert.equal((await storedRecords(pfp))[0].title, 'Gaze tags');
});

test('when the new tag is saved already, nothing moves', async () => {
  const pfp = aliasedWiki('eye_contact', 'looking_at_viewer', {
    category: 1,
    indexedDB: await seededDatabase([
      {url: '/wiki_pages/eye_contact'},
      {url: '/wiki_pages/looking_at_viewer'},
    ]),
  });
  await pageReady(pfp);
  await waitFor(() => band(pfp));
  assert.equal(bandText(pfp), 'Favorite Pages: this tag was aliased to ' +
      'looking_at_viewer, which is saved already.');
  assert.deepEqual(bandActions(pfp), ['Keep', 'Remove'], 'no Replace');
  assert.equal(toast(pfp), '');
  assert.deepEqual((await storedRecords(pfp)).map((r) => r.url), [
    at('/wiki_pages/eye_contact'), at('/wiki_pages/looking_at_viewer'),
  ]);
  assert.deepEqual(await states(pfp), {'seed-0000': {id: 'seed-0000',
    userId: 1, alias: {to: 'looking_at_viewer'}}}, 'left for the user');
});

test('any other aliased wiki page stays, noted as aliased', async () => {
  const indexedDB = await seededDatabase([
    {url: '/wiki_pages/eye_contact', title: 'Eye Contact Wiki'},
    {url: '/wiki_pages/blue_sky'},
  ]);
  const pfp = aliasedWiki('eye_contact', 'looking_at_viewer', {indexedDB});
  await pageReady(pfp);
  await waitFor(async () => (await states(pfp))['seed-0000']);
  assert.deepEqual((await storedRecords(pfp)).map((r) => [r.url, r.title]), [
    [at('/wiki_pages/eye_contact'), 'Eye Contact Wiki'],
    [at('/wiki_pages/blue_sky'), 'Page 1'],
  ]);
  assert.deepEqual(await states(pfp), {'seed-0000': {id: 'seed-0000',
    userId: 1, alias: {to: 'looking_at_viewer'}}});
  assert.equal(toast(pfp), '');
  assert.deepEqual(pfp.requests, [], 'the notice is enough');
  await waitFor(() => band(pfp));

  // Keep holds while the alias goes to the same tag.
  await putPageState(pfp, ['seed-0001'],
      {alias: {to: 'sky', kept: true}});
  const kept = aliasedWiki('blue_sky', 'sky', {indexedDB});
  await pageReady(kept);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual((await states(kept))['seed-0001'].alias,
      {to: 'sky', kept: true});
  assert.equal(band(kept), null, 'kept: not asked again');
});

test('the alias band asks above the memo band; Replace moves the entry ' +
    'and stays on the page', async () => {
  const pfp = aliasedWiki('eye_contact', 'looking_at_viewer', {
    indexedDB: await seededDatabase([
      {url: '/wiki_pages/eye_contact', title: 'Eye Contact Wiki',
        memo: 'gaze tags'},
    ]),
  });
  await pageReady(pfp);
  await waitFor(() => band(pfp) && pfp.$('#pfp-memo-band'));
  const page = pfp.$('#page');
  assert.equal(page.firstElementChild, band(pfp));
  assert.equal(band(pfp).nextElementSibling, pfp.$('#pfp-memo-band'));
  assert.equal(bandText(pfp),
      'Favorite Pages: this tag was aliased to looking_at_viewer.');
  assert.deepEqual(bandActions(pfp), ['Replace', 'Keep', 'Remove']);
  // Another view changed the list: the memo band is drawn again, and
  // stays under the alias band.
  pfp.probe('notifyPagesChanged')();
  await settle(30);
  assert.equal(page.firstElementChild, band(pfp));
  assert.equal(band(pfp).nextElementSibling, pfp.$('#pfp-memo-band'));

  bandButton(pfp, 'Replace').click();
  await waitFor(() => bandText(pfp).includes('moved'));
  assert.equal(bandText(pfp), 'Favorite Pages: moved to looking_at_viewer.');
  assert.equal(band(pfp).querySelector('.pfp-alias-band-text a').href,
      at('/wiki_pages/looking_at_viewer'));
  assert.deepEqual(bandActions(pfp), ['Hide']);
  const [record] = await storedRecords(pfp);
  assert.deepEqual([record.url, record.title, record.memo],
      [at('/wiki_pages/looking_at_viewer'), 'Looking At Viewer Wiki',
        'gaze tags']);
  assert.deepEqual(pfp.navigations, [], 'the page stays');
  // This page is not saved any more.
  await waitFor(() => pfp.$('#pfp-memo-band') === null);
  bandButton(pfp, 'Hide').click();
  assert.equal(band(pfp), null);
});

test('Keep and Remove from the alias band', async () => {
  const indexedDB = await seededDatabase([{url: '/wiki_pages/eye_contact'}]);
  const keep = aliasedWiki('eye_contact', 'looking_at_viewer', {indexedDB});
  await pageReady(keep);
  await waitFor(() => band(keep));
  bandButton(keep, 'Keep').click();
  await waitFor(() => band(keep) === null);
  assert.deepEqual((await states(keep))['seed-0000'].alias,
      {to: 'looking_at_viewer', kept: true});

  // Aliased on to another tag since: asked again.
  const again = aliasedWiki('eye_contact', 'gaze', {indexedDB});
  await pageReady(again);
  await waitFor(() => band(again));
  let answer = false;
  const remove = aliasedWiki('eye_contact', 'gaze',
      {indexedDB, confirm: () => answer});
  await pageReady(remove);
  await waitFor(() => band(remove));
  bandButton(remove, 'Remove').click();
  await waitFor(() => remove.dialogs.length === 1);
  await waitFor(() => !bandButton(remove, 'Remove').disabled);
  assert.ok(band(remove), 'cancelled: still asking');
  answer = true;
  bandButton(remove, 'Remove').click();
  await waitFor(() => band(remove) === null);
  assert.ok((await storedRecords(remove))[0].deletedAt !== null);
});

test('Keep that fails to save leaves the band asking', async () => {
  // Final review R22: the band went whatever the save did.
  const pfp = aliasedWiki('eye_contact', 'looking_at_viewer',
      {indexedDB: await seededDatabase([{url: '/wiki_pages/eye_contact'}])});
  await pageReady(pfp);
  await waitFor(() => band(pfp));
  const db = await pfp.probe('openDB')();
  const transaction = db.transaction;
  db.transaction = () => {
    throw new pfp.window.Error('The database is broken');
  };
  bandButton(pfp, 'Keep').click();
  await waitFor(() => !bandButton(pfp, 'Keep').disabled);
  assert.ok(band(pfp), 'still asking');
  assert.equal(toast(pfp), 'Could not access browser storage.');
  db.transaction = transaction;
  bandButton(pfp, 'Keep').click();
  await waitFor(() => band(pfp) === null);
  assert.deepEqual((await states(pfp))['seed-0000'].alias,
      {to: 'looking_at_viewer', kept: true});
});

test('no notice, or no saved entry: the wiki page is left alone',
    async () => {
      const plain = aliasedWiki('eye_contact', null, {
        indexedDB: await seededDatabase([{url: '/wiki_pages/eye_contact'}]),
      });
      const unsaved = aliasedWiki('eye_contact', 'looking_at_viewer');
      await Promise.all([pageReady(plain), pageReady(unsaved)]);
      assert.equal((await storedRecords(plain))[0].url,
          at('/wiki_pages/eye_contact'));
      assert.deepEqual(await storedRecords(unsaved), []);
      assert.equal(toast(plain) + toast(unsaved), '');
    });

/** The alias check's requests among a page's requests. */
const aliasRequests = (pfp) => pfp.requests.filter((request) =>
  new URL(request, SITE).pathname === '/tag_aliases.json');

/**
 * The list page with `fields` saved and /tag_aliases.json answered by
 * `aliases` (old tag to {to, category}), or by `respond`.
 */
async function listPage(fields, {aliases = {}, respond, indexedDB} = {}) {
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    indexedDB: indexedDB ?? await seededDatabase(fields),
    fetch: respond ?? (async (url) => {
      // The daily page checks ask too (/tags.json for wiki pages).
      if (new URL(url, SITE).pathname !== '/tag_aliases.json') {
        return jsonResponse([]);
      }
      const asked = new URL(url, SITE).searchParams
          .get('search[antecedent_name_space]').split(' ');
      return jsonResponse(asked.filter((tag) => tag in aliases).map(
          (tag) => ({antecedent_name: tag, consequent_name: aliases[tag].to,
            consequent_tag: {category: aliases[tag].category}})));
    }),
  });
  await pageReady(pfp);
  await waitFor(() => pfp.$('#a-not-found.pfp-ready') !== null);
  return pfp;
}

test('the list page checks saved wiki pages for aliases once a day',
    async () => {
      const pfp = await listPage([
        {url: '/wiki_pages/eye_contact', title: 'Eye Contact Wiki'},
        {url: '/wiki_pages/Blue%20Sky', title: 'Mine'},
        {url: '/wiki_pages/touhou'},
        {url: '/posts?tags=eye_contact'},
        {url: '/wiki_pages/scenery'},
      ], {aliases: {
        eye_contact: {to: 'looking_at_viewer', category: 1},
        blue_sky: {to: 'sky', category: 1},
        scenery: {to: 'landscape', category: 0},
      }});
      await waitFor(() => notice(pfp) !== '');
      assert.equal(toast(pfp), '', 'a line that stays, not a toast');
      assert.equal(aliasRequests(pfp).length, 1);
      const params = new URL(aliasRequests(pfp)[0], SITE).searchParams;
      assert.equal(new URL(aliasRequests(pfp)[0], SITE).pathname,
          '/tag_aliases.json');
      assert.deepEqual(params.get('search[antecedent_name_space]')
          .split(' ').sort(), ['blue_sky', 'eye_contact', 'scenery',
        'touhou']);
      assert.equal(params.get('search[status]'), 'active');
      assert.equal(params.get('only'),
          'antecedent_name,consequent_name,consequent_tag[category]');
      assert.equal(notice(pfp), 'Moved 2 artist wiki pages to the tags they ' +
          'were aliased to: eye_contact → looking_at_viewer, blue_sky → sky. ' +
          '1 saved page needs a look: Page 4. The Stale filter lists them.');
      const urls = (await storedRecords(pfp)).map((r) => [r.url, r.title]);
      assert.deepEqual(urls, [
        [at('/wiki_pages/looking_at_viewer'), 'Looking At Viewer Wiki'],
        [at('/wiki_pages/sky'), 'Mine'],
        [at('/wiki_pages/touhou'), 'Page 2'],
        [at('/posts?tags=eye_contact'), 'Page 3'],
        [at('/wiki_pages/scenery'), 'Page 4'],
      ], 'only artists\' wiki pages move');
      assert.deepEqual(Object.values(await states(pfp))
          .filter((state) => state.alias),
      [{id: 'seed-0004', userId: 1, alias: {to: 'landscape'},
        check: (await states(pfp))['seed-0004'].check}]);
      await waitFor(() => pfp.$$('tr.pfp-row a[href$="looking_at_viewer"]')
          .length > 0);

      const again = await listPage([], {indexedDB: pfp.window.indexedDB});
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.deepEqual(again.requests, [], 'not again the same day');
    });

test('no saved wiki page, no request', async () => {
  const pfp = await listPage([{url: '/posts?tags=a'}]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(pfp.requests, []);
});

test('a failed check is tried again the next time the list opens',
    async () => {
      const failing = await listPage([{url: '/wiki_pages/eye_contact'}],
          {respond: async () => jsonResponse({}, 503)});
      await waitFor(() => failing.warnings.some((text) =>
        text.includes('wiki alias check failed')));
      await new Promise((resolve) => setTimeout(resolve, 50));
      const again = await listPage([], {
        indexedDB: failing.window.indexedDB,
        aliases: {eye_contact: {to: 'looking_at_viewer', category: 1}},
      });
      await waitFor(() => notice(again) !== '');
      assert.equal(aliasRequests(again).length, 1);
      assert.equal((await storedRecords(again))[0].url,
          at('/wiki_pages/looking_at_viewer'));
    });

test('alias requests go in batches that fit an address', async () => {
  const pfp = loadScript({
    fetch: async () => jsonResponse([
      {antecedent_name: 'a1', consequent_name: 'b1'},
      {antecedent_name: 'a2', consequent_name: 'a2'},
      {antecedent_name: 'a3', consequent_name: ''},
      {antecedent_name: 4, consequent_name: 'b4'},
      {antecedent_name: 'a5', consequent_name: 'b5',
        consequent_tag: {category: 1}},
      {antecedent_name: 'a6', consequent_name: 'b6',
        consequent_tag: {category: 99}},
    ]),
  });
  const fetchAliases = pfp.probe('fetchAliases');
  // Short names: more than 500 of them fit in the characters a request
  // takes, but Danbooru answers a list of more than 500 with 422
  // (danbooru/danbooru 8f97937).
  const short = Array.from({length: 1500}, (_, i) => String(i));
  const aliases = await fetchAliases(short);
  assert.equal(pfp.requests.length, 3, 'at most 500 tags a request');
  assert.deepEqual(plain([...aliases]), [
    ['a1', {to: 'b1', category: null}],
    ['a5', {to: 'b5', category: 1}],
    ['a6', {to: 'b6', category: null}],
  ], 'odd rows are skipped; the new tag\'s category comes along');
  assert.equal(new URL(pfp.requests[0], SITE).searchParams.get('only'),
      'antecedent_name,consequent_name,consequent_tag[category]');
  const tags = (request) => new URL(request, SITE).searchParams
      .get('search[antecedent_name_space]').split(' ');
  assert.equal(tags(pfp.requests[0]).length, 500);
  assert.deepEqual(pfp.requests.flatMap(tags), short);

  pfp.requests.length = 0;
  const long = Array.from({length: 30}, (_, i) =>
    `${'x'.repeat(200)}_${i}`);
  await fetchAliases(long);
  assert.equal(pfp.requests.length, 2, 'about 4,000 characters a request');
  assert.deepEqual(pfp.requests.flatMap(tags), long);

  // Counted as sent: each parenthesis takes three characters (%28).
  pfp.requests.length = 0;
  const parens = Array.from({length: 400}, (_, i) =>
    `character_${i}_(some_long_series_name)`);
  await fetchAliases(parens);
  assert.ok(pfp.requests.every((r) => r.length < 4200),
      pfp.requests.map((r) => r.length).join(' '));
  assert.deepEqual(pfp.requests.flatMap(tags), parens);
});

test('a topic opened as ?page=last moves to its newest page', async () => {
  const topic = (path, count) => loadScript({
    url: at(path),
    fetch: async () => jsonResponse({response_count: count}),
  });
  const latest = topic('/forum_topics/7?page=last', 45);
  await waitFor(() => latest.navigations.length > 0);
  assert.deepEqual(latest.requests,
      ['/forum_topics/7.json?only=response_count']);
  assert.deepEqual(latest.navigations,
      [{method: 'replace', url: at('/forum_topics/7?page=3')}]);
  const longer = topic('/forum_topics/7?page=last&limit=10', 45);
  await waitFor(() => longer.navigations.length > 0);
  assert.equal(longer.navigations[0].url,
      at('/forum_topics/7?page=5&limit=10'));
  // A topic page holds 200 posts at most since danbooru/danbooru 24ea092
  // (forum_topics_controller.rb; final review R25): 900 posts asked
  // 1000 at a time are five pages, not one.
  const capped = topic('/forum_topics/7?page=last&limit=1000', 900);
  await waitFor(() => capped.navigations.length > 0);
  assert.equal(capped.navigations[0].url,
      at('/forum_topics/7?page=5&limit=1000'));
});

test('a topic with one page only drops ?page=last from its address',
    async () => {
      const pfp = loadScript({
        url: at('/forum_topics/7?page=last'),
        fetch: async () => jsonResponse({response_count: 20}),
      });
      assert.ok(pfp.$('#pfp-latest-cloak'), 'page 1 is hidden meanwhile');
      await waitFor(() => pfp.window.location.search === '');
      assert.equal(pfp.window.location.href, at('/forum_topics/7'));
      assert.deepEqual(pfp.navigations, []);
      await pageReady(pfp);
      assert.equal(pfp.$('#pfp-latest-cloak'), null);
    });

test('without a post count the topic stays on page 1 and says so',
    async () => {
      const pfp = loadScript({
        url: at('/forum_topics/7?page=last'),
        fetch: async () => jsonResponse({}, 404),
      });
      await pageReady(pfp);
      await waitFor(() => toast(pfp) !== '');
      assert.equal(toast(pfp),
          'Could not find the latest page; showing page 1.');
      assert.equal(pfp.window.location.href, at('/forum_topics/7'));
      assert.deepEqual(pfp.navigations, []);
      assert.equal(pfp.$('#pfp-latest-cloak'), null);
    });

test('other topic pages and reports are not moved', async () => {
  for (const path of ['/forum_topics/7?page=2', '/forum_topics/7',
    '/reports/posts?search%5Bto%5D=2026-01-01', '/posts?page=last']) {
    const pfp = loadScript({url: at(path)});
    await pageReady(pfp);
    assert.deepEqual([pfp.requests, pfp.navigations], [[], []], path);
  }
});
