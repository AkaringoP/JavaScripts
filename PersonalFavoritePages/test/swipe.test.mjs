/**
 * Danbooru's swipe navigation (swipeable.js, danbooru/danbooru 03c4210):
 * on post searches, posts and forum topics it reads touchstart and
 * touchend on document.body and turns a quick sideways swipe into the next
 * or previous page, leaving out only form fields and its own .ui-dialog.
 * Touches that start in the script's windows and its memo flags stay
 * there (final review R23): a swipe that closes the drawer, or one over
 * the save dialog, used to turn the page and lose what was typed.
 */
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {
  SITE, LIST_URL, NOT_FOUND, danbooruBody, jsonResponse, loadScript,
  pageReady, press, seededDatabase, settle, waitFor,
} from './harness.mjs';

const opened = [];
after(async () => {
  await settle(20);
  for (const pfp of opened) pfp.close();
});

/** Counts the touches document.body hears, as Danbooru's swipe does. */
function listenAsDanbooru(pfp) {
  const heard = [];
  for (const type of ['touchstart', 'touchend']) {
    pfp.document.body.addEventListener(type, (event) => {
      heard.push(event.type);
    }, {passive: true});
  }
  return heard;
}

function swipe(pfp, target) {
  for (const type of ['touchstart', 'touchend']) {
    target.dispatchEvent(new pfp.window.TouchEvent(type,
        {bubbles: true, cancelable: true}));
  }
}

async function postPage(options = {}) {
  const pfp = loadScript({
    url: `${SITE}/posts/1`,
    body: danbooruBody('<p id="content">content</p>'),
    indexedDB: await seededDatabase([
      {url: '/wiki_pages/touhou', title: 'Touhou', memo: 'series memo'},
    ]),
    ...options,
  });
  opened.push(pfp);
  await pageReady(pfp);
  return pfp;
}

test('a page touch still reaches Danbooru', async () => {
  const pfp = await postPage();
  const heard = listenAsDanbooru(pfp);
  swipe(pfp, pfp.$('#content'));
  assert.deepEqual(heard, ['touchstart', 'touchend']);
});

test('a touch on the save dialog stays in it', async () => {
  const pfp = await postPage({phone: true});
  const heard = listenAsDanbooru(pfp);
  press(pfp, 'KeyB', {shiftKey: true});
  await waitFor(() => pfp.$('.pfp-dialog textarea') !== null);
  swipe(pfp, pfp.$('.pfp-dialog textarea'));
  swipe(pfp, pfp.$('.pfp-dialog'));
  swipe(pfp, pfp.$('.pfp-overlay'));
  assert.deepEqual(heard, []);
});

test('a swipe on the drawer stays in it', async () => {
  const pfp = await postPage({phone: true});
  const heard = listenAsDanbooru(pfp);
  pfp.$('#main-menu .pfp-nav-panel').click();
  await waitFor(() => pfp.$$('.pfp-drawer .pfp-option').length === 1);
  swipe(pfp, pfp.$('.pfp-drawer .pfp-option'));
  swipe(pfp, pfp.$('.pfp-drawer-overlay'));
  assert.deepEqual(heard, []);
});

test('a touch on a window opened with openModal stays in it', async () => {
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
  });
  opened.push(pfp);
  await pageReady(pfp);
  await waitFor(() => pfp.$('.pfp-list') !== null);
  const heard = listenAsDanbooru(pfp);
  pfp.$$('.pfp-subnav-action')
      .find((button) => button.textContent === 'Help & Settings').click();
  await waitFor(() => pfp.$('.pfp-help') !== null);
  swipe(pfp, pfp.$('.pfp-help'));
  assert.deepEqual(heard, []);
});

test('a scrub over the memo flags stays with them', async () => {
  const pfp = await postPage({
    phone: true,
    body: danbooruBody(`<section id="edit"><form id="form" action="/posts/1">
<div class="input fixed-width-container">
 <span data-tag-counter data-for="#post_tag_string"><span class="tag-count">
 </span></span>
 <div class="input post_tag_string">
  <textarea id="post_tag_string">touhou smile</textarea></div>
</div>
<div id="related-tags-container"></div></form></section>`),
    fetch: async () =>
      jsonResponse([{name: 'touhou', category: 3}, {name: 'smile', category: 0}]),
  });
  await waitFor(() => pfp.$$('#pfp-tag-flags .pfp-flag').length === 1);
  const heard = listenAsDanbooru(pfp);
  swipe(pfp, pfp.$('#pfp-tag-flags .pfp-flag'));
  pfp.$('#pfp-tag-flags .pfp-flag').click();
  await waitFor(() => pfp.$('.pfp-flag-panel') !== null);
  swipe(pfp, pfp.$('.pfp-flag-panel'));
  assert.deepEqual(heard, []);
  swipe(pfp, pfp.$('#post_tag_string'));
  assert.deepEqual(heard, ['touchstart', 'touchend'],
      'the tag box is the page\'s: Danbooru leaves it out itself');
});
