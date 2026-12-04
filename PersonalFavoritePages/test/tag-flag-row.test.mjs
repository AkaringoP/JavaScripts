/**
 * Tag memo flags (A2.8-A2.11): naming and opening a flag with the mouse,
 * the keyboard and touch; scrubbing; the memo panel and its actions. The
 * form follows danbooru/danbooru bbd9f40 posts/partials/show/_edit.html.erb.
 * Layout-bound behaviour (sideways scrolling, fades, scrub auto-scroll)
 * is checked in headless Chrome instead.
 */
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {
  SITE, danbooruBody, jsonResponse, loadScript, pageReady, pointer,
  seededDatabase, settle, storedRecords, waitFor,
} from './harness.mjs';

function editForm(tags) {
  return `<section id="edit"><form id="form" action="/posts/1">
<div class="input fixed-width-container">
 <div class="flex justify-between"><label for="post_tag_string">Tags</label>
  <span data-tag-counter data-for="#post_tag_string"><span class="tag-count">
  </span></span></div>
 <div class="input post_tag_string">
  <textarea id="post_tag_string">${tags}</textarea></div>
</div>
<div id="related-tags-container"></div></form></section>`;
}

const SAVED = [
  {url: '/wiki_pages/touhou', title: 'Touhou', memo: 'series memo'},
  {url: '/wiki_pages/smile', title: 'Smile', memo: '<b>not bold</b>\nline 2'},
  {url: '/artists/10', title: 'ZUN (artist)', memo: 'artist page memo'},
  {url: '/wiki_pages/zun', title: 'ZUN (wiki)', memo: 'wiki page memo'},
];

const opened = [];
after(async () => {
  await settle(20);
  for (const pfp of opened) pfp.close();
});

async function postPage(options = {}) {
  const indexedDB = await seededDatabase(SAVED);
  const pfp = loadScript({
    url: `${SITE}/posts/1`, indexedDB,
    body: danbooruBody(editForm('touhou smile zun')),
    fetch: async (url) => url.startsWith('/artists.json') ?
      jsonResponse([{id: 10, name: 'zun'}]) :
      jsonResponse([{name: 'touhou', category: 3}, {name: 'smile', category: 0}]),
    ...options,
  });
  opened.push(pfp);
  await pageReady(pfp);
  await waitFor(() => pfp.$$('#pfp-tag-flags .pfp-flag').length === 3 &&
    !pfp.$('.pfp-flag[data-category="unknown"]'));
  return pfp;
}

const flag = (pfp, tag) => pfp.$(`.pfp-flag[data-tag="${tag}"]`);
const states = (pfp) => Object.fromEntries(
    pfp.$$('#pfp-tag-flags .pfp-flag').map((f) => [f.dataset.tag,
      f.dataset.state || '-']));
const nameLine = (pfp) => pfp.$('.pfp-flag-name-line');
const panel = (pfp) => pfp.$('.pfp-flag-panel');

/** A touch tap: down, up, then the click the browser sends. */
function tap(pfp, target, {move = 0} = {}) {
  pointer(pfp, 'pointerdown', target,
      {pointerType: 'touch', clientX: 10, clientY: 10});
  if (move) {
    pointer(pfp, 'pointermove', pfp.document,
        {pointerType: 'touch', clientX: 10 + move, clientY: 10});
  }
  pointer(pfp, 'pointerup', pfp.document,
      {pointerType: 'touch', clientX: 10 + move, clientY: 10});
  target.dispatchEvent(new pfp.window.MouseEvent('click',
      {bubbles: true, cancelable: true, detail: 1}));
}

function mouseClick(pfp, target) {
  pointer(pfp, 'pointerdown', target);
  pointer(pfp, 'pointerup', pfp.document);
  target.dispatchEvent(new pfp.window.MouseEvent('click',
      {bubbles: true, cancelable: true, detail: 1}));
}

test('a mouse over a flag names it; leaving puts it down', async () => {
  const pfp = await postPage();
  pointer(pfp, 'pointerover', flag(pfp, 'touhou'));
  assert.equal(states(pfp).touhou, 'named');
  assert.equal(nameLine(pfp).hidden, false);
  assert.equal(nameLine(pfp).querySelector('.pfp-flag-name').textContent,
      'touhou');
  assert.equal(nameLine(pfp).querySelector('.pfp-flag-meta').textContent,
      'Wiki page · Copyright');
  assert.equal(nameLine(pfp).querySelector('.pfp-flag-hint').textContent,
      'Click to read the memo');
  pointer(pfp, 'pointerout', flag(pfp, 'touhou'),
      {relatedTarget: pfp.document.body});
  assert.equal(states(pfp).touhou, '-');
  assert.equal(nameLine(pfp).hidden, true);
});

test('a click opens one memo at a time; again closes it', async () => {
  const pfp = await postPage();
  mouseClick(pfp, flag(pfp, 'touhou'));
  assert.equal(states(pfp).touhou, 'open');
  assert.equal(flag(pfp, 'touhou').getAttribute('aria-expanded'), 'true');
  assert.equal(panel(pfp).querySelector('.pfp-flag-memo-text').textContent,
      'series memo');
  mouseClick(pfp, flag(pfp, 'smile'));
  assert.deepEqual(states(pfp), {zun: '-', touhou: '-', smile: 'open'});
  assert.equal(pfp.$$('.pfp-flag-panel').length, 1);
  mouseClick(pfp, flag(pfp, 'smile'));
  assert.equal(panel(pfp), null);
  assert.equal(states(pfp).smile, 'named', 'the mouse is still over it');
});

test('the keyboard: focus names, Enter opens, the close button closes',
    async () => {
      const pfp = await postPage();
      flag(pfp, 'zun').focus();
      assert.equal(states(pfp).zun, 'named');
      flag(pfp, 'zun').click(); // Enter on a button
      assert.equal(states(pfp).zun, 'open');
      pfp.$('.pfp-flag-close').focus();
      pfp.$('.pfp-flag-close').click();
      assert.equal(panel(pfp), null);
      assert.equal(pfp.document.activeElement, flag(pfp, 'zun'),
          'focus goes back to the flag');
    });

test('× closes as pressing the flag again does: nothing stays picked',
    async () => {
      const pfp = await postPage();
      tap(pfp, flag(pfp, 'touhou'));
      assert.equal(states(pfp).touhou, 'open');
      const close = pfp.$('.pfp-flag-close');
      const down = new pfp.window.MouseEvent('mousedown',
          {bubbles: true, cancelable: true});
      close.dispatchEvent(down);
      assert.equal(down.defaultPrevented, true, 'the tag box keeps focus');
      close.click();
      assert.equal(panel(pfp), null);
      assert.equal(states(pfp).touhou, '-');
      assert.equal(nameLine(pfp).hidden, true);
    });

test('touch: a tap opens the memo, another closes it', async () => {
  const pfp = await postPage();
  tap(pfp, flag(pfp, 'touhou'));
  assert.equal(states(pfp).touhou, 'open', 'one tap is enough');
  assert.equal(panel(pfp).querySelector('.pfp-flag-memo-text').textContent,
      'series memo');
  tap(pfp, flag(pfp, 'smile'));
  assert.deepEqual(states(pfp), {zun: '-', touhou: '-', smile: 'open'},
      'another flag takes over');
  tap(pfp, flag(pfp, 'smile'));
  assert.equal(panel(pfp), null);
  assert.equal(states(pfp).smile, '-', 'no hover left behind');
});

test('touch: a tap elsewhere puts a scrubbed name down, not a memo',
    async () => {
      const pfp = await postPage();
      pointer(pfp, 'pointerdown', flag(pfp, 'touhou'),
          {pointerType: 'touch', clientX: 10, clientY: 10});
      await settle(350);
      pointer(pfp, 'pointerup', pfp.document,
          {pointerType: 'touch', clientX: 10, clientY: 10});
      assert.equal(states(pfp).touhou, 'named');
      pointer(pfp, 'pointerdown', pfp.$('#post_tag_string'),
          {pointerType: 'touch'});
      assert.equal(states(pfp).touhou, '-');

      tap(pfp, flag(pfp, 'touhou'));
      assert.equal(states(pfp).touhou, 'open');
      pointer(pfp, 'pointerdown', pfp.$('#post_tag_string'),
          {pointerType: 'touch'});
      assert.equal(states(pfp).touhou, 'open');
      assert.ok(panel(pfp));
    });

test('touch: a swipe is no tap', async () => {
  const pfp = await postPage();
  tap(pfp, flag(pfp, 'touhou'), {move: 40});
  assert.equal(states(pfp).touhou, '-');
});

test('touch: resting then sliding names the flag under the finger',
    async () => {
      const pfp = await postPage();
      pointer(pfp, 'pointerdown', flag(pfp, 'zun'),
          {pointerType: 'touch', clientX: 10, clientY: 10});
      await settle(350);
      assert.equal(states(pfp).zun, 'named', 'lifted after the hold');
      pfp.document.elementFromPoint = () => flag(pfp, 'smile');
      pointer(pfp, 'pointermove', pfp.document,
          {pointerType: 'touch', clientX: 80, clientY: 10});
      assert.equal(states(pfp).smile, 'named');
      pointer(pfp, 'pointerup', pfp.document,
          {pointerType: 'touch', clientX: 80, clientY: 10});
      flag(pfp, 'zun').dispatchEvent(new pfp.window.MouseEvent('click',
          {bubbles: true, cancelable: true, detail: 1}));
      assert.equal(states(pfp).smile, 'named',
          'the flag let go of stays named; the click after is ignored');
      assert.equal(panel(pfp), null);
      assert.equal(nameLine(pfp).querySelector('.pfp-flag-hint').textContent,
          'Tap to read the memo');
      tap(pfp, flag(pfp, 'smile'));
      assert.equal(states(pfp).smile, 'open', 'a tap on it opens it');
    });

test('the panel shows memos as text, with their actions', async () => {
  const pfp = await postPage();
  mouseClick(pfp, flag(pfp, 'smile'));
  const text = panel(pfp).querySelector('.pfp-flag-memo-text');
  assert.equal(text.textContent, '<b>not bold</b>\nline 2');
  assert.equal(text.querySelector('b'), null);
  const labels = [...panel(pfp).querySelectorAll('.pfp-flag-action')]
      .map((a) => a.textContent);
  assert.deepEqual(labels,
      ['Copy memo', 'Edit memo', 'Open page', 'Remove page']);
  const open = [...panel(pfp).querySelectorAll('a')]
      .find((a) => a.textContent === 'Open page');
  assert.equal(open.href, `${SITE}/wiki_pages/smile`);
  assert.equal(open.target, '_blank');
});

test('two pages for one tag: a memo each, with its source and actions',
    async () => {
      const pfp = await postPage();
      mouseClick(pfp, flag(pfp, 'zun'));
      const memos = [...panel(pfp).querySelectorAll('.pfp-flag-memo')];
      assert.equal(memos.length, 2);
      assert.deepEqual(memos.map((m) =>
        m.querySelector('.pfp-flag-memo-text').textContent),
      ['artist page memo', 'wiki page memo']);
      assert.deepEqual(memos.map((m) =>
        m.querySelector('.pfp-flag-meta').textContent),
      ['Artist page', 'Wiki page']);
      assert.deepEqual(memos.map((m) =>
        [...m.querySelectorAll('.pfp-flag-action')].map((a) => a.textContent)),
      [['Edit memo', 'Open page', 'Remove page'],
        ['Edit memo', 'Open page', 'Remove page']]);
      const last = panel(pfp).lastElementChild;
      assert.deepEqual([...last.querySelectorAll('.pfp-flag-action')]
          .map((a) => a.textContent), ['Copy memo']);
      assert.equal(panel(pfp).querySelector('.pfp-flag-panel-head ' +
        '.pfp-flag-meta').textContent, 'Artist page, Wiki page · Artist');
    });

test('Copy memo copies the memos with a blank line between', async () => {
  const pfp = await postPage();
  mouseClick(pfp, flag(pfp, 'zun'));
  const copy = [...panel(pfp).querySelectorAll('button')]
      .find((b) => b.textContent === 'Copy memo');
  const down = new pfp.window.MouseEvent('mousedown',
      {bubbles: true, cancelable: true});
  copy.dispatchEvent(down);
  assert.equal(down.defaultPrevented, true, 'the tag box keeps its focus');
  copy.click();
  await waitFor(() => copy.textContent === 'Copied');
  assert.equal(pfp.clipboard.text, 'artist page memo\n\nwiki page memo');
});

test('Copy memo failing says so', async () => {
  const pfp = await postPage({clipboardFails: true});
  mouseClick(pfp, flag(pfp, 'touhou'));
  [...panel(pfp).querySelectorAll('button')]
      .find((b) => b.textContent === 'Copy memo').click();
  await waitFor(() => pfp.$('#pfp-toast'));
  assert.match(pfp.$('#pfp-toast').textContent, /^Could not copy/);
});

test('a memo edited meanwhile shows in the open panel and is what Copy ' +
    'copies', async () => {
  // Edited in the save dialog, another tab or a sync: the flags stay the
  // same, the memo does not (final review R18).
  const pfp = await postPage();
  mouseClick(pfp, flag(pfp, 'touhou'));
  const memoText = () =>
    panel(pfp).querySelector('.pfp-flag-memo-text').textContent;
  assert.equal(memoText(), 'series memo');
  const button = flag(pfp, 'touhou');
  const record = (await storedRecords(pfp))
      .find((r) => r.url === `${SITE}/wiki_pages/touhou`);
  await pfp.probe('updatePage')(1, record.id, {memo: 'series memo, edited'});
  pfp.probe('notifyPagesChanged')();
  await waitFor(() => memoText() === 'series memo, edited');
  assert.equal(flag(pfp, 'touhou'), button, 'the flag itself stays');
  assert.equal(states(pfp).touhou, 'open');
  [...panel(pfp).querySelectorAll('button')]
      .find((b) => b.textContent === 'Copy memo').click();
  await waitFor(() => pfp.clipboard.text === 'series memo, edited');
});

test('Edit memo opens the save dialog on that page', async () => {
  const pfp = await postPage();
  mouseClick(pfp, flag(pfp, 'touhou'));
  [...panel(pfp).querySelectorAll('button')]
      .find((b) => b.textContent === 'Edit memo').click();
  await waitFor(() => pfp.$('#pfp-dialog'));
  assert.equal(pfp.$('#pfp-dialog-heading').textContent,
      'Edit favorite page');
  assert.equal(pfp.$('textarea[name=memo]').value, 'series memo');
});

test('Remove page asks; cancelling changes nothing', async () => {
  const pfp = await postPage({confirm: false});
  mouseClick(pfp, flag(pfp, 'touhou'));
  [...panel(pfp).querySelectorAll('button')]
      .find((b) => b.textContent === 'Remove page').click();
  await settle(30);
  assert.equal(pfp.dialogs.at(-1).message,
      'Remove "Touhou" from Favorite Pages?');
  const records = await storedRecords(pfp);
  assert.ok(records.every((r) => r.deletedAt === null));
  assert.ok(flag(pfp, 'touhou'));
});

test('Remove page removes it, the flag goes, the caret comes back',
    async () => {
      const pfp = await postPage({confirm: true});
      const field = pfp.$('#post_tag_string');
      field.focus();
      field.setSelectionRange(3, 5);
      mouseClick(pfp, flag(pfp, 'zun'));
      const removeArtist = panel(pfp).querySelector('.pfp-flag-memo')
          .querySelector('.pfp-flag-remove');
      removeArtist.click();
      await waitFor(() =>
        flag(pfp, 'zun').querySelector('.pfp-flag-cap').textContent === '');
      const records = await storedRecords(pfp);
      assert.ok(records.find((r) => r.url === `${SITE}/artists/10`)
          .deletedAt !== null);
      assert.equal(pfp.document.activeElement, field);
      assert.deepEqual([field.selectionStart, field.selectionEnd], [3, 5]);
      assert.equal(pfp.$('#pfp-toast .pfp-toast-text').textContent,
          'Removed from Favorite Pages.');
    });

test('only an overflowing row takes sideways swipes', async () => {
  const pfp = await postPage();
  const strip = pfp.$('.pfp-flag-strip');
  assert.equal(strip.classList.contains('pfp-overflowing'), false,
      'three flags fit: a swipe scrolls the page');
  Object.defineProperty(strip, 'scrollWidth', {value: 900});
  Object.defineProperty(strip, 'clientWidth', {value: 300});
  strip.dispatchEvent(new pfp.window.Event('scroll'));
  assert.equal(strip.classList.contains('pfp-overflowing'), true);
  assert.ok(strip.classList.contains('pfp-fade-end'));
});
