/**
 * The message menu item, the profile row, the site map link and the
 * keyboard shortcuts box.
 *
 * Fixtures follow danbooru/danbooru at bbd9f40, trimmed to the elements,
 * ids and classes the script queries:
 * app/components/forum_post_component/forum_post_component.html.erb,
 * app/components/comment_component/comment_component.html.erb,
 * app/components/popup_menu_component/popup_menu_component.html.erb,
 * app/components/user_profile_component/user_profile_component.html.erb
 * (table.user-statistics), app/views/static/site_map.html.erb (Profile list)
 * and app/views/static/keyboard_shortcuts.html.erb.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  loadScript, danbooruBody, pageReady, waitFor, settle, pointer,
  seededDatabase, storedRecords, SITE,
} from './harness.mjs';

/** PopupMenuComponent: div.popup-menu > a.popup-menu-button + ul. */
const popupMenu = (items) => `<div class="popup-menu inline-flex">
<a class="popup-menu-button" href="#">…</a>
<ul class="popup-menu-content">${items}</ul></div>`;

const li = (link) => `<li>${link}</li>`;

/** forum_post_component: article.forum-post, .content > .prose. */
function forumPost(id, {author = 'alice', html = '<p>Hello there</p>',
  extraMenu = ''} = {}) {
  const menu = popupMenu(
      li(`<a href="/forum_posts/${id}/edit" class="edit_forum_post_link">` +
          'Edit</a>') +
      li('<a href="#" class="forum-post-copy-id">Copy ID</a>') +
      li('<a href="#" class="forum-post-copy-link">Copy Link</a>'));
  return `<article class="forum-post message" id="forum_post_${id}">
<div class="author"><div class="author-name">
<a class="user user-member" href="/users/5">${author}</a></div></div>
<div class="content"><div class="prose">${html}</div>
<div class="mt-2 flex">${menu}</div>${extraMenu}</div></article>`;
}

/** comment_component: article.comment, .content > .body.prose. */
function comment(id, postId, {author = 'bob', html = '<p>Nice art</p>'} = {}) {
  const menu = popupMenu(
      li('<a href="#" class="comment-copy-id">Copy ID</a>') +
      li('<a href="#" class="comment-copy-link">Copy Link</a>'));
  return `<article id="comment_${id}" class="comment message"
data-id="${id}" data-post-id="${postId}">
<div class="author"><div class="author-name">
<a class="user user-member" href="/users/6">${author}</a></div></div>
<div class="content"><div class="body prose">${html}</div>
<div class="flex">${menu}</div></div></article>`;
}

const forumPage = (content) => ({
  url: `${SITE}/forum_topics/42`,
  title: 'Touhou chat | Danbooru',
  body: danbooruBody(`<div id="c-forum-topics">${content}</div>`),
});

/** Presses the "…" button of the n-th menu in the article. */
function openMenu(loaded, article, n = 0) {
  const button = article.querySelectorAll('a.popup-menu-button')[n];
  pointer(loaded, 'pointerdown', button);
  return button.closest('.popup-menu');
}

const itemOf = (menu) => menu.querySelector('.pfp-message-menu-item a');

test('a forum post gets Save to Favorite Pages on the press that opens ' +
    'its menu, under Copy Link', async () => {
  const loaded = loadScript(forumPage(forumPost(7)));
  await pageReady(loaded);
  const article = loaded.$('#forum_post_7');
  assert.equal(itemOf(article), null);
  const menu = openMenu(loaded, article);
  const item = menu.querySelector('li.pfp-message-menu-item');
  assert.equal(item.textContent.trim(), 'Save to Favorite Pages');
  assert.equal(item.previousElementSibling.querySelector('a').className,
      'forum-post-copy-link');
  pointer(loaded, 'pointerdown', menu.querySelector('.popup-menu-button'));
  assert.equal(menu.querySelectorAll('.pfp-message-menu-item').length, 1);
});

test('choosing it opens the save dialog with the forum post URL, a title ' +
    'from the topic and the author, and the text as memo', async () => {
  const loaded = loadScript(forumPage(forumPost(7, {author: 'alice'})));
  await pageReady(loaded);
  itemOf(openMenu(loaded, loaded.$('#forum_post_7'))).click();
  await waitFor(() => loaded.$('.pfp-dialog') !== null);
  assert.equal(loaded.$('.pfp-url-text').textContent, '/forum_posts/7');
  assert.equal(
      loaded.$('[name=title]').value, `Touhou chat — alice's comment`);
  assert.equal(loaded.$('[name=memo]').value, 'Hello there');
});

test('on a page that is not the topic the forum post is titled by number',
    async () => {
      const loaded = loadScript({
        url: `${SITE}/forum_posts?search%5Bcreator_name%5D=alice`,
        title: 'Forum posts | Danbooru',
        body: danbooruBody(forumPost(7)),
      });
      await pageReady(loaded);
      itemOf(openMenu(loaded, loaded.$('#forum_post_7'))).click();
      await waitFor(() => loaded.$('.pfp-dialog') !== null);
      assert.equal(
          loaded.$('[name=title]').value, `forum #7 — alice's comment`);
    });

test('a comment on its post page is titled by the post, elsewhere by its ' +
    'number', async () => {
  const onPost = loadScript({
    url: `${SITE}/posts/9`,
    title: 'hatsune_miku by artist | Danbooru',
    body: danbooruBody(comment(3, 9)),
  });
  await pageReady(onPost);
  itemOf(openMenu(onPost, onPost.$('#comment_3'))).click();
  await waitFor(() => onPost.$('.pfp-dialog') !== null);
  assert.equal(onPost.$('.pfp-url-text').textContent, '/comments/3');
  assert.equal(onPost.$('[name=title]').value,
      `hatsune_miku by artist — bob's comment`);
  assert.equal(onPost.$('[name=memo]').value, 'Nice art');

  const onIndex = loadScript({
    url: `${SITE}/comments`,
    title: 'Comments | Danbooru',
    body: danbooruBody(comment(3, 9)),
  });
  await pageReady(onIndex);
  itemOf(openMenu(onIndex, onIndex.$('#comment_3'))).click();
  await waitFor(() => onIndex.$('.pfp-dialog') !== null);
  assert.equal(onIndex.$('[name=title]').value, `post #9 — bob's comment`);
});

test('the memo leaves out quotes, hides spoilers and joins lines', async () => {
  const html = '<blockquote><p>alice said: old words</p></blockquote>' +
      '<p>First line<br>second line</p>' +
      '<p>The end is <span class="spoiler">Vader</span> here</p>';
  const loaded = loadScript(forumPage(forumPost(7, {html})));
  await pageReady(loaded);
  itemOf(openMenu(loaded, loaded.$('#forum_post_7'))).click();
  await waitFor(() => loaded.$('.pfp-dialog') !== null);
  assert.equal(loaded.$('[name=memo]').value,
      'First line second line The end is [spoiler] here');
});

/** The memo the save dialog starts with for a message of `html`. */
async function excerptOf(html) {
  const loaded = loadScript(forumPage(forumPost(7, {html})));
  await pageReady(loaded);
  itemOf(openMenu(loaded, loaded.$('#forum_post_7'))).click();
  await waitFor(() => loaded.$('.pfp-dialog') !== null);
  return {memo: loaded.$('[name=memo]').value,
    over: loaded.$('.pfp-count-over') !== null, loaded};
}

test('a message goes into the memo whole, up to the memo\'s 1,000',
    async () => {
      const words = 'word '.repeat(200).trim();
      assert.equal((await excerptOf(`<p>${words}</p>`)).memo, words);
      const full = 'a'.repeat(1000);
      assert.equal((await excerptOf(`<p>${full}</p>`)).memo, full);
    });

test('a longer message is cut to 999 characters and an ellipsis', async () => {
  const {memo, over, loaded} = await excerptOf(
      `<p>${'word '.repeat(300)}</p>`);
  assert.equal(memo.length, 1000);
  assert.ok(memo.endsWith('word…'));
  assert.ok(!over, 'the counter stays within the limit');
  loaded.$('.pfp-dialog [type=submit]').click();
  await waitFor(async () => (await storedRecords(loaded)).length === 1);
  assert.equal((await storedRecords(loaded))[0].memo, memo);
});

test('the cut counts as the memo field does: emoji take two', async () => {
  const {memo, over} = await excerptOf(`<p>${'😀'.repeat(600)}</p>`);
  assert.equal(memo, `${'😀'.repeat(499)}…`);
  assert.ok(!over);
});

test('a saved message reads Edit in Favorite Pages, and the dialog edits it',
    async () => {
      const loaded = loadScript(forumPage(forumPost(7)));
      await pageReady(loaded);
      let menu = openMenu(loaded, loaded.$('#forum_post_7'));
      itemOf(menu).click();
      await waitFor(() => loaded.$('.pfp-dialog') !== null);
      loaded.$('.pfp-dialog button[type=submit]').click();
      await waitFor(() => loaded.$('.pfp-dialog') === null);
      assert.deepEqual(
          (await storedRecords(loaded)).map((r) => r.url),
          [`${SITE}/forum_posts/7`]);

      menu = openMenu(loaded, loaded.$('#forum_post_7'));
      await waitFor(() => itemOf(menu).textContent.trim() ===
          'Edit in Favorite Pages');
      assert.ok(itemOf(menu).classList.contains('pfp-saved'));
      itemOf(menu).click();
      await waitFor(() => loaded.$('.pfp-dialog') !== null);
      assert.equal(loaded.$('.pfp-dialog button[type=submit]').textContent,
          'Update');
    });

test('a message being edited: only the menu with its Copy Link counts, ' +
    'not the DText editor\'s own', async () => {
  // The editor's menus (Insert image, ...) sit inside the post's content.
  const editorMenu = popupMenu(
      li('<a href="#" class="dtext-insert-image">Image</a>'));
  const loaded = loadScript(
      forumPage(forumPost(7, {extraMenu: editorMenu})));
  await pageReady(loaded);
  const article = loaded.$('#forum_post_7');
  const own = openMenu(loaded, article, 0);
  const editors = openMenu(loaded, article, 1);
  assert.notEqual(own, editors);
  assert.equal(own.querySelectorAll('.pfp-message-menu-item').length, 1);
  assert.equal(editors.querySelectorAll('.pfp-message-menu-item').length, 0);
});

test('a menu outside forum posts and comments is left alone', async () => {
  const loaded = loadScript({
    url: `${SITE}/posts/9`,
    title: 'A post | Danbooru',
    body: danbooruBody('<section id="x">' +
        popupMenu(li('<a href="#" class="comment-copy-link">Copy</a>')) +
        '</section>'),
  });
  await pageReady(loaded);
  pointer(loaded, 'pointerdown', loaded.$('#x .popup-menu-button'));
  assert.equal(loaded.$('.pfp-message-menu-item'), null);
});

/** The statistics table of user_profile_component, trimmed. */
const STATISTICS = (rows) => `<div id="c-users"><div id="a-show">
<table width="100%" class="user-statistics table-sm"><tbody>
<tr><th>User ID</th><td>1</td></tr>
<tr><th>Favorites</th><td><a href="/posts?tags=ordfav%3Atester">4</a></td></tr>
${rows}
<tr><th>Post Changes</th><td><a href="/post_versions">9</a></td></tr>
</tbody></table></div></div>`;
const GROUPS_ROW = '<tr><th>Favorite Groups</th>' +
    '<td><a href="/favorite_groups">0</a></td></tr>';

test('on your own profile the table gets a Favorite Pages row after ' +
    'Favorite Groups, linking to the list with the count', async () => {
  const indexedDB = await seededDatabase([
    {url: '/wiki_pages/touhou'}, {url: '/pools/5'},
  ]);
  const loaded = loadScript({
    url: `${SITE}/users/1`, title: 'tester | Danbooru', indexedDB,
    body: danbooruBody(STATISTICS(GROUPS_ROW)),
  });
  await pageReady(loaded);
  const row = loaded.$('tr.pfp-profile-row');
  assert.equal(row.querySelector('th').textContent, 'Favorite Pages');
  assert.equal(row.previousElementSibling.querySelector('th').textContent,
      'Favorite Groups');
  await waitFor(() => row.querySelector('a').textContent === '2');
  assert.equal(row.querySelector('a').getAttribute('href'),
      '/favorite_pages');
  assert.equal(loaded.$$('tr.pfp-profile-row').length, 1);
});

test('/profile counts as your own, another user\'s profile gets no row',
    async () => {
      const mine = loadScript({
        url: `${SITE}/profile`, title: 'tester | Danbooru',
        body: danbooruBody(STATISTICS(GROUPS_ROW)),
      });
      await pageReady(mine);
      assert.ok(mine.$('tr.pfp-profile-row'));

      const other = loadScript({
        url: `${SITE}/users/77`, title: 'other | Danbooru',
        body: danbooruBody(STATISTICS(GROUPS_ROW)),
      });
      await pageReady(other);
      assert.equal(other.$('tr.pfp-profile-row'), null);
    });

test('a profile without the statistics table warns instead of throwing',
    async () => {
      const loaded = loadScript({
        url: `${SITE}/profile`, title: 'tester | Danbooru',
        body: danbooruBody('<div id="c-users"></div>'),
      });
      await pageReady(loaded);
      assert.ok(loaded.warnings.some((text) => text.includes('[PFP]') &&
          text.includes('statistics table not found')), loaded.warnings);
    });

test('without a Favorite Groups row the profile row goes to the end of the ' +
    'table and a warning says so', async () => {
  const loaded = loadScript({
    url: `${SITE}/profile`, title: 'tester | Danbooru',
    body: danbooruBody(STATISTICS('').replace(
        /<tr><th>Favorites<\/th>.*?<\/tr>/, '')),
  });
  await pageReady(loaded);
  const rows = loaded.$$('table.user-statistics tr');
  assert.equal(rows.at(-1).className, 'pfp-profile-row');
  assert.ok(loaded.warnings.some((text) => text.includes('[PFP]') &&
      text.includes('Favorite Groups row not found')), loaded.warnings);
});

/** The Profile list of site_map.html.erb (an `ul` of `li`s, h2 first). */
const SITE_MAP = (profile) => `<div id="c-static"><div id="a-site-map">
<section class="flex-auto space-y-4">
<ul><li><h2>Profile</h2></li>${profile}</ul>
<ul><li><h2>Users</h2></li><li><a href="/users">Users</a></li></ul>
</section></div></div>`;
const PROFILE_ITEMS = [
  '<li><a href="/profile">Profile</a></li>',
  '<li><a href="/favorites">Favorites</a></li>',
  '<li><a href="/favorite_groups">Favorite groups</a></li>',
  '<li><a href="/saved_searches">Saved searches</a></li>',
].join('');

test('the site map lists Favorite pages right under Favorite groups, once',
    async () => {
      const loaded = loadScript({
        url: `${SITE}/static/site_map`, title: 'Site Map | Danbooru',
        body: danbooruBody(SITE_MAP(PROFILE_ITEMS)),
      });
      await pageReady(loaded);
      const link = loaded.$('.pfp-sitemap-link a');
      assert.equal(link.textContent, 'Favorite pages');
      assert.equal(link.getAttribute('href'), '/favorite_pages');
      assert.equal(loaded.$('.pfp-sitemap-link').previousElementSibling
          .textContent, 'Favorite groups');
      assert.equal(loaded.$$('.pfp-sitemap-link').length, 1);
      // Only the Profile list got it.
      assert.equal(loaded.$('.pfp-sitemap-link').closest('ul')
          .querySelector('h2').textContent, 'Profile');
    });

test('a site map without the Profile list or Favorite groups warns',
    async () => {
      const noList = loadScript({
        url: `${SITE}/static/site_map`, title: 'Site Map | Danbooru',
        body: danbooruBody('<div id="c-static"></div>'),
      });
      await pageReady(noList);
      assert.equal(noList.$('.pfp-sitemap-link'), null);
      assert.ok(noList.warnings.some((text) => text.includes('[PFP]') &&
          text.includes('Profile section not found')), noList.warnings);

      const noGroups = loadScript({
        url: `${SITE}/static/site_map`, title: 'Site Map | Danbooru',
        body: danbooruBody(SITE_MAP('<li><a href="/profile">Profile</a></li>')),
      });
      await pageReady(noGroups);
      assert.ok(noGroups.$('.pfp-sitemap-link'));
      assert.ok(noGroups.warnings.some((text) => text.includes('[PFP]') &&
          text.includes('"Favorite groups" link not found')),
      noGroups.warnings);
    });

/** keyboard_shortcuts.html.erb, trimmed to two boxes. */
const SHORTCUTS = `<div id="c-static"><div id="a-keyboard-shortcuts">
<h1>Keyboard Shortcuts</h1><div class="md:flex gap-4">
<section class="flex-auto"><div><h2>Global</h2><ul class="space-y-2">
<li><kbd class="key">q</kbd> Focus search box</li></ul></div></section>
<section class="flex-auto space-y-8"><div><h2>Favorite Groups</h2>
<ul class="space-y-2"><li><kbd class="key">e</kbd> Edit favorite group</li>
</ul></div></section></div></div></div>`;

const keysOf = (item) =>
  [...item.querySelectorAll('kbd.key')].map((k) => k.textContent).join('+');

test('the keyboard shortcuts page gets a Favorite Pages box after Favorite ' +
    'Groups, listing the keys', async () => {
  const loaded = loadScript({
    url: `${SITE}/static/keyboard_shortcuts`,
    title: 'Keyboard Shortcuts | Danbooru',
    body: danbooruBody(SHORTCUTS),
  });
  await pageReady(loaded);
  const box = loaded.$('.pfp-shortcuts');
  assert.equal(box.previousElementSibling.querySelector('h2').textContent,
      'Favorite Groups');
  assert.equal(box.querySelector('h2').textContent, 'Favorite Pages');
  const items = [...box.querySelectorAll('li')];
  assert.deepEqual(items.map(keysOf), ['shift+b', 'shift+l', 'e', 'i']);
  assert.match(items[0].textContent, /Save this page/);
  assert.equal(loaded.$$('.pfp-shortcuts').length, 1);
});

test('the ? window is noticed when Danbooru fills it in later', async () => {
  const loaded = loadScript({
    url: `${SITE}/posts`, title: 'Posts | Danbooru',
    body: danbooruBody('<div id="c-posts"></div>'),
  });
  await pageReady(loaded);
  assert.equal(loaded.$('.pfp-shortcuts'), null);

  // Some other jQuery UI dialog first: not the shortcuts, left alone.
  const other = loaded.document.createElement('div');
  other.className = 'ui-dialog';
  other.innerHTML = '<h2>Something else</h2>';
  loaded.document.body.appendChild(other);
  await settle();
  assert.equal(loaded.$('.pfp-shortcuts'), null);

  const dialog = loaded.document.createElement('div');
  dialog.className = 'ui-dialog ui-widget';
  dialog.innerHTML = SHORTCUTS;
  loaded.document.body.appendChild(dialog);
  await waitFor(() => dialog.querySelector('.pfp-shortcuts') !== null);
  assert.equal(dialog.querySelectorAll('.pfp-shortcuts').length, 1);
  assert.equal(dialog.querySelector('.pfp-shortcuts h2').textContent,
      'Favorite Pages');
});
