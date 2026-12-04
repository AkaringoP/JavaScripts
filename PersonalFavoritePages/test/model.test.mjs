import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SITE, loadScript, plain} from './harness.mjs';

const {probe} = loadScript();
const at = (path) => SITE + path;

/**
 * @param {number} days From today.
 * @return {string} That local date as YYYY-MM-DD.
 */
function localDate(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((n) => String(n).padStart(2, '0')).join('-');
}

/**
 * A page loaded with Danbooru's controller and action on <body>.
 * @param {string} path
 * @param {!Object=} options loadScript options, plus controller / action.
 */
function pageAt(path, {controller, action, ...options} = {}) {
  return loadScript({
    url: at(path),
    before(window) {
      if (controller) window.document.body.dataset.controller = controller;
      if (action) window.document.body.dataset.action = action;
    },
    ...options,
  });
}

test('every saved address gets a type', () => {
  const classify = probe('classify');
  const cases = [
    ['/posts/1', 'post'],
    ['/pools/2', 'pool'],
    ['/wiki_pages/touhou', 'wiki'],
    ['/artists/3', 'artist'],
    ['/forum_topics/4?page=last', 'forum'],
    ['/forum_posts/5', 'forum'],
    ['/users/6', 'user'],
    ['/profile', 'user'],
    ['/comments/7', 'comment'],
    ['/posts', 'post-search'],
    ['/', 'post-search'],
    ['/posts?tags=touhou', 'post-search'],
    ['/posts.json?tags=touhou', 'api'],
    ['/tag_aliases.xml', 'api'],
    ['/tags', 'list'],
    ['/tags/', 'list'],
    ['/pools/gallery', 'list'],
    ['/modqueue', 'list'],
    ['/forum_topics', 'list'],
    ['/explore/posts/popular?search%5Bdate%5D=2026-11-01', 'list'],
    ['/explore/posts/popular', 'other'],
    ['/static/site_map', 'other'],
    ['/statistics', 'other'],
    ['/uploads/new', 'other'],
  ];
  for (const [path, type] of cases) {
    assert.equal(classify(at(path)), type, path);
  }
});

test('the open page can be saved unless the page itself says no', () => {
  const reason = (path, options) => {
    const checked = pageAt(path, options).probe('checkCurrentPage()');
    return checked.ok ? checked.url : checked.reason;
  };
  assert.equal(reason('/posts?tags=touhou&z=5'), at('/posts?tags=touhou'));
  assert.equal(reason('/posts', {contentType: 'application/json'}),
      'notHtml');
  assert.equal(reason('/posts', {userId: null}), 'loggedOut');
  assert.equal(reason('/login'), 'auth');
  assert.equal(reason('/no_such_page',
      {controller: 'static', action: 'not-found'}), 'errorPage');
  assert.equal(reason('/posts/1',
      {controller: 'static', action: 'error'}), 'errorPage');
  // A failed submit re-renders the form at the collection's address.
  assert.equal(reason('/forum_topics',
      {controller: 'forum-topics', action: 'create'}), 'form');
  assert.equal(reason('/uploads/new',
      {controller: 'uploads', action: 'new'}), at('/uploads/new'));
  // The kept forms however Rails routes to them (final review R13).
  assert.equal(reason('/uploads/new.html',
      {controller: 'uploads', action: 'new'}), at('/uploads/new.html'));
  assert.equal(reason('/dmails/new/',
      {controller: 'dmails', action: 'new'}), at('/dmails/new/'));
  assert.equal(reason('/forum_topics/new.html',
      {controller: 'forum-topics', action: 'new'}), 'form');
});

test('a title comes from the tab, without Danbooru\'s suffix', () => {
  const suggest = (title, path = '/pools/1') =>
    loadScript({url: at(path), title}).probe(`suggestTitle('${at(path)}')`);
  assert.equal(suggest('Touhou Wiki | Danbooru'), 'Touhou Wiki');
  assert.equal(suggest(''), '/pools/1');
  assert.equal(suggest('https://danbooru.donmai.us/pools/1'), '/pools/1',
      'a tab showing its address has no title to offer');
});

test('a search page adds its main condition to the title', () => {
  const form = (action, submit = true) =>
    `<form class="search-form inline-form" action="${action}" ` +
    'method="get"><input type="text" name="search[name_matches]">' +
    '<input type="text" name="search[category]">' +
    (submit ? '<input type="submit" value="Search">' : '') + '</form>';
  const suggest = (title, body, path) => loadScript({url: at(path), title,
    body}).probe(`suggestTitle(${JSON.stringify(at(path))})`);
  const path = '/tags?search%5Bcategory%5D=1&search%5Bname_matches%5D=a*';
  assert.equal(suggest('Tags | Danbooru', form('/tags'), path), 'Tags | a*');
  assert.equal(suggest('a* Tags | Danbooru', form('/tags'), path), 'a* Tags',
      'not twice');
  assert.equal(suggest('Tags | Danbooru', form('/tags', false), path),
      'Tags', 'the subnav quick search has no submit button');
  assert.equal(suggest('Tags | Danbooru', form('/artists'), path), 'Tags',
      'another page\'s form');
  const tricky = '<form class="search-form" action="/tags" method="get">' +
    '<input type="text" name="search[name_matches]">' +
    '<input type="hidden" name="method" value="post">' +
    '<input type="hidden" name="action" value="/elsewhere">' +
    '<button type="submit">Search</button></form>';
  assert.equal(suggest('Tags | Danbooru', tricky, path), 'Tags | a*',
      'fields named method and action do not hide the form');
});

test('a forum topic or report can follow its newest state', () => {
  const withLatest = probe('withLatest');
  const topic = at('/forum_topics/7?page=3');
  assert.equal(withLatest(topic, true), at('/forum_topics/7?page=last'));
  assert.equal(withLatest(at('/forum_topics/7?page=last'), false),
      at('/forum_topics/7'));
  assert.equal(withLatest(topic, false), topic, 'not following: as it is');
  const report = at('/reports/posts?search%5Bto%5D=2026-01-01');
  assert.equal(withLatest(report, true),
      at('/reports/posts?search%5Bto%5D=latest'));
  assert.equal(withLatest(at('/reports/posts?search%5Bto%5D=latest'), false),
      at(`/reports/posts?search%5Bto%5D=${localDate(1)}`));
  assert.equal(withLatest(at('/pools/1?page=2'), true), at('/pools/1?page=2'));
});

test('which pages follow their newest state by default', () => {
  const byDefault = probe('latestByDefault');
  const report = (to) =>
    byDefault(at(`/reports/posts?search%5Bto%5D=${to}`));
  assert.equal(byDefault(at('/forum_topics/7?page=3')), true);
  assert.equal(byDefault(at('/reports/posts')), true);
  assert.equal(report('latest'), true);
  assert.equal(report(localDate(0)), true);
  assert.equal(report(localDate(30)), true);
  assert.equal(report(localDate(-1)), false, 'a range in the past stays');
  assert.equal(report('last week'), false);
  assert.equal(byDefault(at('/posts?tags=a')), false);
});

test('a report saved as latest opens with tomorrow as its end', () => {
  const openable = probe('openableUrl');
  assert.equal(openable(at('/reports/posts?search%5Bto%5D=latest')),
      at(`/reports/posts?search%5Bto%5D=${localDate(1)}`));
  for (const path of ['/reports/posts?search%5Bto%5D=2026-01-01',
    '/forum_topics/7?page=last', '/posts?tags=latest']) {
    assert.equal(openable(at(path)), at(path));
  }
});

test('a saved address points at the target its daily check asks about',
    () => {
      const target = (path) => {
        const found = probe('targetOf')(at(path));
        return found && {kind: found.kind, key: found.key};
      };
      assert.deepEqual(target('/posts/123'), {kind: 'post', key: 123});
      assert.deepEqual(target('/posts/123?q=blue_sky'),
          {kind: 'post', key: 123});
      assert.deepEqual(target('/pools/5'), {kind: 'pool', key: 5});
      assert.deepEqual(target('/forum_topics/7?page=last'),
          {kind: 'forumTopic', key: 7});
      assert.deepEqual(target('/forum_posts/9'), {kind: 'forumPost', key: 9});
      assert.deepEqual(target('/comments/11'), {kind: 'comment', key: 11});
      assert.deepEqual(target('/artists/13'), {kind: 'artist', key: 13});
      assert.deepEqual(target('/bulk_update_requests/15'),
          {kind: 'bur', key: 15});
      assert.deepEqual(target('/wiki_pages/Blue%20Sky'),
          {kind: 'tag', key: 'blue_sky'});
      assert.deepEqual(target('/wiki_pages/help:tag_aliases'),
          {kind: 'tag', key: 'help:tag_aliases'},
          'asked about like any title; Danbooru knows no such tag');
      // As Danbooru reads a wiki address (WikiPage.find_by_id_or_title,
      // normalize_title, to_param; danbooru/danbooru 03c4210; final review
      // R29): digits alone are a page id, and a tag of digits is `~300`.
      assert.deepEqual(target('/wiki_pages/~300'), {kind: 'tag', key: '300'});
      assert.deepEqual(target('/wiki_pages/~Blue_Sky'),
          {kind: 'tag', key: 'blue_sky'});
      assert.deepEqual(target('/wiki_pages/__blue%20%20sky_'),
          {kind: 'tag', key: 'blue_sky'});
      for (const path of ['/posts', '/posts?tags=blue_sky', '/pools',
        '/pools/5/edit', '/users/1', '/posts/0', '/posts/2147483648',
        '/posts/99999999999999999999', '/artists/show_or_new?name=x',
        '/posts/12.json', '/forum_topics/7/edit', '/wiki_pages/123']) {
        assert.equal(target(path), null, path);
      }
    });

test('a tag\'s wiki page is at the address Danbooru links it at', () => {
  const wikiPageUrl = probe('wikiPageUrl');
  assert.equal(wikiPageUrl('blue_sky'), at('/wiki_pages/blue_sky'));
  assert.equal(wikiPageUrl('300'), at('/wiki_pages/~300'),
      'digits alone would be a page id');
  assert.equal(wikiPageUrl('re:zero'), at('/wiki_pages/re:zero'));
});

test('a stored check keeps only what is well-formed', () => {
  const read = (raw) => {
    const state = probe('readTargetState')(raw);
    return state === undefined ? undefined : JSON.parse(JSON.stringify(state));
  };
  assert.deepEqual(read({checkedAt: 5, deleted: true, locked: true}),
      {checkedAt: 5, deleted: true, locked: true});
  assert.deepEqual(read({checkedAt: 5, bur: 'processing', pendingBurs: 2,
    aliasedTo: 'new_name'}),
  {checkedAt: 5, bur: 'processing', pendingBurs: 2, aliasedTo: 'new_name'});
  assert.deepEqual(read({checkedAt: 5, deleted: 'yes', bur: 'closed',
    pendingBurs: 0, aliasedTo: '', other: 1}), {checkedAt: 5});
  assert.equal(read({deleted: true}), undefined, 'no time, no check');
  assert.equal(read(null), undefined);
});

test('describeStatus: chips, dimming, strike and stale per finding', () => {
  const describe = probe('describeStatus');
  const show = (check, alias) => {
    const {chips, dim, strike, stale, alias: asking} = plain(describe(
        check || alias ? {id: 'a', userId: 1, check, alias} : undefined));
    return {chips: chips.map((chip) => `${chip.text}:${chip.tone}`),
      dim, strike, stale, asking};
  };
  const at = {checkedAt: 1};
  const none = {chips: [], dim: false, strike: false, stale: false,
    asking: null};
  assert.deepEqual(show(), none, 'never checked');
  assert.deepEqual(show(at), none, 'nothing found');
  assert.deepEqual(show({...at, deleted: true, banned: true}), {...none,
    chips: ['Deleted:gone', 'Banned:gone'], dim: true, stale: true});
  assert.deepEqual(show({...at, missing: true}).chips, ['Unavailable:gone']);
  assert.deepEqual(show({...at, deleted: true, locked: true,
    pendingBurs: 2}), {...none, chips: ['Deleted:gone', 'Locked:gone',
    '2 PENDING:pending'], dim: true, stale: true});
  assert.deepEqual(show({...at, pendingBurs: 1}), {...none,
    chips: ['1 PENDING:pending']}, 'a pending BUR is no reason to dim');
  for (const [bur, chip, dim] of [
    ['pending', 'PENDING:pending', false],
    ['approved', 'APPROVED:approved', true],
    ['processing', 'APPROVED:approved', true],
    ['rejected', 'REJECTED:rejected', true],
    ['failed', 'FAILED:failed', false],
  ]) {
    assert.deepEqual(show({...at, bur}),
        {...none, chips: [chip], dim, stale: dim}, bur);
  }
  assert.deepEqual(show({...at, deprecated: true, empty: true}), {...none,
    chips: ['DEPRECATED:tag', 'EMPTY:tag'], strike: true, stale: true});
  assert.deepEqual(show({...at, empty: true}, {to: 'gaze'}), {...none,
    chips: ['ALIASED → gaze:alias'], stale: true, asking: 'gaze'},
  'the alias explains the empty tag');
  assert.deepEqual(show({...at, empty: true}, {to: 'gaze', kept: true}),
      none, 'kept: nothing to show');
  assert.equal(plain(describe({id: 'a', userId: 1, check: {...at,
    deleted: true, aliasedTo: 'new_name'}})).chips[0].title,
  'Merged into new_name when its tag was aliased');
});
