/**
 * The list page's Help dialog. The page around it is Danbooru's 404 page
 * (app/views/static/not_found.html.erb) and navbar, as in test/harness.mjs,
 * danbooru/danbooru at bbd9f40.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  loadScript, danbooruBody, pageReady, waitFor, settle, press, LIST_URL,
  NOT_FOUND,
} from './harness.mjs';

async function listPage() {
  const loaded = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
  });
  await pageReady(loaded);
  await waitFor(() => loaded.$('.pfp-list') !== null);
  return loaded;
}

const helpButton = (loaded) => loaded.$$('.pfp-subnav-action')
    .find((button) => button.textContent === 'Help & Settings');

async function openHelp(loaded) {
  helpButton(loaded).click();
  await waitFor(() => loaded.$('.pfp-help') !== null);
  return loaded.$('.pfp-dialog');
}

test('Help opens a dialog with its sections', async () => {
  const loaded = await listPage();
  const dialog = await openHelp(loaded);
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(dialog.querySelector('h2').textContent,
      'Help & Settings');
  assert.deepEqual(
      [...dialog.querySelectorAll('.pfp-help-section > summary')]
          .map((h) => h.textContent),
      ['Saving a page', 'Finding a page', 'Arranging the list', 'Memos',
        'Pages that changed on Danbooru', 'New items and unread topics',
        'Other devices and backups', 'Where your list is kept']);
});

test('Help tells what NEW means, for watched pages and forum topics',
    async () => {
      const loaded = await listPage();
      const dialog = await openHelp(loaded);
      const topic = [...dialog.querySelectorAll('details.pfp-help-section')]
          .find((details) => details.querySelector('summary').textContent ===
            'New items and unread topics');
      for (const words of ['bell', 'post search', 'wiki or artist page',
        'every 10 minutes', 'made after the newest you saw',
        'open only those', 'added_tags_include_any', 'forum topics',
        'unread', 'New items filter', 'dot']) {
        assert.ok(topic.textContent.includes(words), words);
      }
    });

test('Help tells what the status labels mean and how to answer an alias',
    async () => {
      const loaded = await listPage();
      const dialog = await openHelp(loaded);
      const topic = [...dialog.querySelectorAll('details.pfp-help-section')]
          .find((details) => details.querySelector('summary').textContent ===
            'Pages that changed on Danbooru');
      for (const words of ['Once a day', 'next time you open this list',
        'Unavailable', '2 PENDING', 'DEPRECATED', 'ALIASED',
        'Replace', 'Keep', 'Remove', 'Stale filter']) {
        assert.ok(topic.textContent.includes(words), words);
      }
    });

test('Help is a mini wiki: every topic folded, one click to open',
    async () => {
      const loaded = await listPage();
      const dialog = await openHelp(loaded);
      const topics = [...dialog.querySelectorAll('details.pfp-help-section')];
      assert.ok(topics.every((topic) => !topic.open), 'all folded at first');
      const memos = topics.find((topic) =>
        topic.querySelector('summary').textContent === 'Memos');
      memos.querySelector('summary').click();
      assert.equal(memos.open, true);
      assert.match(memos.textContent, /flag above the related tags/);
      assert.match(memos.textContent, /Move it here/);
    });

test('two tabs: Help first, Settings beside it, arrows between them',
    async () => {
      const loaded = await listPage();
      const dialog = await openHelp(loaded);
      const help = dialog.querySelector('#pfp-tab-help');
      const settings = dialog.querySelector('#pfp-tab-settings');
      assert.equal(help.getAttribute('aria-selected'), 'true');
      assert.equal(settings.getAttribute('aria-selected'), 'false');
      assert.equal(dialog.querySelector('.pfp-settings').hidden, true);
      assert.equal(settings.tabIndex, -1, 'one tab in the Tab order');
      settings.click();
      assert.equal(dialog.querySelector('.pfp-help').hidden, true);
      assert.equal(dialog.querySelector('.pfp-settings').hidden, false);
      assert.equal(dialog.querySelector('.pfp-settings')
          .getAttribute('aria-labelledby'), 'pfp-tab-settings');
      settings.dispatchEvent(new loaded.window.KeyboardEvent('keydown',
          {key: 'ArrowLeft', bubbles: true, cancelable: true}));
      assert.equal(help.getAttribute('aria-selected'), 'true');
      assert.equal(loaded.document.activeElement, help);
    });

test('the hotkeys are drawn as keys and the entry limit is stated',
    async () => {
      const loaded = await listPage();
      const dialog = await openHelp(loaded);
      const keys = [...dialog.querySelectorAll('kbd.key')]
          .map((k) => k.textContent);
      for (const key of ['shift', 'b', 'l', 'e', 'i']) {
        assert.ok(keys.includes(key), `${key} in ${keys}`);
      }
      assert.match(dialog.textContent, /Up to 10,000 pages\./);
    });

test('the README link opens in a new tab without an opener', async () => {
  const loaded = await listPage();
  const dialog = await openHelp(loaded);
  const link = dialog.querySelector('.pfp-help-more a');
  assert.equal(link.getAttribute('href'),
      'https://github.com/AkaringoP/JavaScripts/blob/main/' +
      'PersonalFavoritePages/README.md');
  assert.equal(link.target, '_blank');
  assert.ok(link.rel.split(' ').includes('noopener'));
});

test('Close and Escape close it', async () => {
  const loaded = await listPage();
  let dialog = await openHelp(loaded);
  [...dialog.querySelectorAll('button')]
      .find((button) => button.textContent === 'Close').click();
  assert.equal(loaded.$('.pfp-help'), null);

  dialog = await openHelp(loaded);
  press(loaded, 'Escape', {target: dialog});
  assert.equal(loaded.$('.pfp-help'), null);
});

test('Help does not open twice', async () => {
  const loaded = await listPage();
  await openHelp(loaded);
  helpButton(loaded).click();
  await settle();
  assert.equal(loaded.$$('.pfp-help').length, 1);
  assert.equal(loaded.$$('.pfp-overlay').length, 1);
});

/**
 * Lets the test run the Help topics' folds: jsdom has no animations,
 * so a topic would otherwise fold at once.
 * @param {!Object} loaded
 * @return {!Array<!Object>} The folds, in the order they started:
 *     `keyframes`, `options`, `canceled`, and `finish()`.
 */
function holdFolds(loaded) {
  const folds = [];
  loaded.window.Element.prototype.animate = function(keyframes, options) {
    const fold = {
      keyframes, options, canceled: false, onfinish: null,
      cancel() {
        this.canceled = true;
      },
      finish() {
        this.onfinish?.();
      },
    };
    folds.push(fold);
    return fold;
  };
  return folds;
}

test('a Help topic unfolds and folds smoothly, as our windows come and ' +
    'go (user request, 2026-12-04)', async () => {
  const loaded = await listPage();
  const folds = holdFolds(loaded);
  const dialog = await openHelp(loaded);
  const topic = dialog.querySelector('details.pfp-help-section');
  const body = topic.querySelector('ul');
  topic.querySelector('summary').click();
  assert.equal(topic.open, true, 'open at once, to grow');
  assert.equal(folds.length, 1);
  assert.deepEqual(
      [folds[0].keyframes[0].height, folds[0].keyframes[0].opacity],
      ['0px', 0]);
  assert.equal(folds[0].options.duration, 200);
  assert.equal(folds[0].options.easing, 'ease-out');
  assert.equal(body.style.overflow, 'hidden');
  folds[0].finish();
  assert.equal(topic.open, true);
  assert.equal(body.style.overflow, '');
  topic.querySelector('summary').click();
  assert.equal(topic.open, true, 'still open while it shrinks');
  assert.deepEqual(
      [folds[1].keyframes[1].height, folds[1].keyframes[1].opacity],
      ['0px', 0]);
  assert.equal(folds[1].options.duration, 140);
  folds[1].finish();
  assert.equal(topic.open, false);
});

test('a click while a Help topic folds turns it back', async () => {
  const loaded = await listPage();
  const folds = holdFolds(loaded);
  const dialog = await openHelp(loaded);
  const topic = dialog.querySelector('details.pfp-help-section');
  const summary = topic.querySelector('summary');
  summary.click();
  folds[0].finish();
  summary.click();
  summary.click();
  assert.equal(folds[1].canceled, true);
  assert.equal(folds[2].options.duration, 200, 'growing again');
  folds[2].finish();
  assert.equal(topic.open, true);
  // And the other way: a click while it grows folds it.
  summary.click();
  summary.click();
  summary.click();
  assert.equal(folds[4].canceled, true);
  assert.equal(folds[5].options.duration, 140);
  folds[5].finish();
  assert.equal(topic.open, false);
});

test('under reduced motion a Help topic folds at once', async () => {
  const loaded = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    reducedMotion: true,
  });
  await pageReady(loaded);
  await waitFor(() => loaded.$('.pfp-list') !== null);
  const folds = holdFolds(loaded);
  const dialog = await openHelp(loaded);
  const topic = dialog.querySelector('details.pfp-help-section');
  topic.querySelector('summary').click();
  assert.equal(topic.open, true);
  topic.querySelector('summary').click();
  assert.equal(topic.open, false);
  assert.equal(folds.length, 0);
});

test('a topic find in page unfolds folds the one it unfolded before; a ' +
    'topic the user opened stays (user request, 2026-12-04)', async () => {
  const loaded = await listPage();
  const dialog = await openHelp(loaded);
  const topics = [...dialog.querySelectorAll('details.pfp-help-section')];
  const opened = () => topics.map((topic) => topic.open);
  // The browser unfolds a topic for a match: the open attribute, no click.
  const find = async (topic) => {
    topic.open = true;
    await settle();
  };
  const [first, second, third, fourth] = topics;
  await find(second);
  await find(fourth);
  assert.equal(second.open, false, 'the earlier match\'s topic folds');
  assert.equal(fourth.open, true);
  await find(second);
  assert.equal(fourth.open, false, 'and back again');

  // One the user opens stays open through the next matches.
  third.querySelector('summary').click();
  await settle();
  for (const animation of loaded.document.getAnimations?.() ?? []) {
    animation.finish();
  }
  await find(first);
  assert.deepEqual(opened().slice(0, 4), [true, false, true, false]);
  // One find unfolded and the user then folded is no longer followed.
  first.querySelector('summary').click();
  await settle();
  await find(fourth);
  assert.equal(third.open, true);
  assert.equal(fourth.open, true);
});
