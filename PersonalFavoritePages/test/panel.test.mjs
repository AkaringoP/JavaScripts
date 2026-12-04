import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  danbooruBody, loadScript, pageReady, pointer, press, seededDatabase,
  settle, waitFor, SITE,
} from './harness.mjs';

const PAGES = [
  {url: '/wiki_pages/touhou', title: 'Touhou wiki', memo: 'read later'},
  {url: '/pools/5', title: 'Favourite pool', sortOrder: 5000},
  {url: '/posts?tags=hololive', title: 'Hololive search', sortOrder: 6000},
  {url: '/artists/9', title: 'Pinned artist', pinned: true, sortOrder: 9000},
];

/**
 * Loads a Danbooru page with the pages already stored.
 * @param {!Array<!Object>=} pages
 * @param {!Object=} options Extra loadScript options.
 * @return {!Promise<!Object>}
 */
async function open(pages = PAGES, options = {}) {
  const pfp = loadScript({
    body: danbooruBody('<p>content</p>'),
    indexedDB: await seededDatabase(pages),
    ...options,
  });
  await pageReady(pfp);
  return pfp;
}

const openHotkey = (pfp) => press(pfp, 'KeyL', {shiftKey: true});
const panelOf = (pfp) => pfp.$('.pfp-popover');
const optionsOf = (pfp) => pfp.$$('.pfp-option');
const titlesOf = (pfp) => pfp.$$('.pfp-option-title').map((e) => e.textContent);

/** Opens with Shift+L and waits for the saved pages to be listed. */
async function openAndList(pfp, count = PAGES.length) {
  openHotkey(pfp);
  await waitFor(() => optionsOf(pfp).length === count);
}

function type(pfp, text) {
  const input = pfp.$('.pfp-popover-filter');
  input.value = text;
  input.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
}

const activeTitle = (pfp) =>
  pfp.$('.pfp-option[aria-selected="true"] .pfp-option-title').textContent;

test('Shift+L opens the panel with pinned pages first', async () => {
  const pfp = await open();
  const event = openHotkey(pfp);
  assert.equal(event.defaultPrevented, true);
  assert.ok(panelOf(pfp));
  assert.equal(pfp.document.activeElement, pfp.$('.pfp-popover-filter'));
  await waitFor(() => optionsOf(pfp).length === 4);
  assert.deepEqual(titlesOf(pfp), [
    'Pinned artist', 'Touhou wiki', 'Favourite pool', 'Hololive search',
  ]);
  assert.equal(pfp.$('.pfp-popover-manage').textContent, 'Manage (4) →');
  assert.equal(pfp.$$('.pfp-option-pin:not(.pfp-option-pin-off)').length, 1);
  assert.equal(pfp.$('.pfp-option-memo').textContent, 'read later');
});

test('the navbar list button opens the panel', async () => {
  const pfp = await open();
  const button = pfp.$('#main-menu .pfp-nav-panel');
  await waitFor(() => button.title.includes('Shift+L'));
  button.click();
  assert.ok(panelOf(pfp));
  assert.ok(!pfp.$('.pfp-drawer'), 'a popover on a desktop');
  await waitFor(() => optionsOf(pfp).length === 4);
});

test('an account with no saved pages is told how to save one', async () => {
  const pfp = await open([]);
  openHotkey(pfp);
  await waitFor(() => !pfp.$('.pfp-popover-message').hidden);
  assert.match(pfp.$('.pfp-popover-message').textContent,
      /^No favorite pages yet\. Press Shift\+B/);
  assert.equal(optionsOf(pfp).length, 0);
});

test('a logged-out page gets no panel and no reaction', async () => {
  const pfp = await open(PAGES, {
    userId: null, body: danbooruBody('<p>x</p>', {loggedIn: false}),
  });
  assert.equal(pfp.$('.pfp-nav-panel'), null);
  const event = openHotkey(pfp);
  await settle();
  assert.equal(event.defaultPrevented, false);
  assert.equal(panelOf(pfp), null);
});

test('typing filters the list and says when nothing matches', async () => {
  const pfp = await open();
  await openAndList(pfp);
  type(pfp, 'holo');
  assert.deepEqual(titlesOf(pfp), ['Hololive search']);
  type(pfp, 'READ LATER');
  assert.deepEqual(titlesOf(pfp), ['Touhou wiki']);
  type(pfp, '/pools/');
  assert.deepEqual(titlesOf(pfp), ['Favourite pool']);
  type(pfp, 'zzz');
  assert.equal(optionsOf(pfp).length, 0);
  assert.equal(pfp.$('.pfp-popover-message').textContent,
      'No pages match the filter.');
  type(pfp, '');
  assert.equal(optionsOf(pfp).length, 4);
});

test('arrow keys move the active option, wrapping at the ends', async () => {
  const pfp = await open();
  await openAndList(pfp);
  const input = pfp.$('.pfp-popover-filter');
  assert.equal(activeTitle(pfp), 'Pinned artist');
  assert.equal(input.getAttribute('aria-activedescendant'),
      optionsOf(pfp)[0].id);
  press(pfp, 'ArrowDown');
  assert.equal(activeTitle(pfp), 'Touhou wiki');
  press(pfp, 'ArrowUp');
  press(pfp, 'ArrowUp');
  assert.equal(activeTitle(pfp), 'Hololive search');
  press(pfp, 'ArrowDown');
  assert.equal(activeTitle(pfp), 'Pinned artist');
  assert.equal(pfp.$$('.pfp-option[aria-selected="true"]').length, 1);
});

test('Enter goes to the active option', async () => {
  const pfp = await open();
  await openAndList(pfp);
  press(pfp, 'ArrowDown');
  press(pfp, 'ArrowDown');
  const event = press(pfp, 'Enter');
  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(pfp.navigations, [
    {method: 'assign', url: `${SITE}/pools/5`},
  ]);
  assert.deepEqual(pfp.opened, []);
});

test('Shift+Enter opens the page in a new tab and closes the panel',
    async () => {
      const pfp = await open();
      await openAndList(pfp);
      type(pfp, 'holo');
      press(pfp, 'Enter', {shiftKey: true});
      assert.equal(panelOf(pfp), null);
      await waitFor(() => pfp.opened.length === 1);
      assert.deepEqual(pfp.opened, [{
        url: `${SITE}/posts?tags=hololive`, target: '_blank',
        features: 'noopener',
      }]);
      assert.deepEqual(pfp.navigations, []);
    });

test('Enter with nothing listed goes nowhere', async () => {
  const pfp = await open();
  await openAndList(pfp);
  type(pfp, 'zzz');
  press(pfp, 'Enter');
  assert.deepEqual(pfp.navigations, []);
  assert.ok(panelOf(pfp));
});

test('options are links to the saved address', async () => {
  const pfp = await open();
  await openAndList(pfp);
  const links = pfp.$$('a.pfp-option').map((a) => a.getAttribute('href'));
  assert.deepEqual(links, [
    `${SITE}/artists/9`, `${SITE}/wiki_pages/touhou`, `${SITE}/pools/5`,
    `${SITE}/posts?tags=hololive`,
  ]);
  // The click's own navigation is the browser's; jsdom cannot do it.
  let clicked = null;
  pfp.document.addEventListener('click', (event) => {
    clicked = event.target.closest('a');
    event.preventDefault();
  });
  optionsOf(pfp)[2].click();
  assert.equal(clicked.getAttribute('href'), `${SITE}/pools/5`);
});

test('a report that ends on the latest date opens with tomorrow\'s',
    async () => {
      const pfp = await open([
        {url: '/reports/posts?search[to]=latest', title: 'Uploads report'},
        {url: '/forum_topics/7?page=last', title: 'Topic'},
      ]);
      await openAndList(pfp, 2);
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const pad = (n) => String(n).padStart(2, '0');
      const date = `${tomorrow.getFullYear()}-` +
          `${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`;
      const byTitle = Object.fromEntries(pfp.$$('a.pfp-option').map((a) => [
        a.querySelector('.pfp-option-title').textContent,
        new URL(a.href),
      ]));
      assert.equal(byTitle['Uploads report'].searchParams.get('search[to]'),
          date);
      // A topic's newest page is worked out on arrival, not in the link.
      assert.equal(byTitle['Topic'].searchParams.get('page'), 'last');
    });

test('titles and memos with HTML are shown as text', async () => {
  const pfp = await open([{
    url: '/pools/1', title: '<img src=x onerror=alert(1)>Evil',
    memo: '<b>bold</b> <script>1</script>',
  }]);
  await openAndList(pfp, 1);
  const option = optionsOf(pfp)[0];
  assert.equal(option.querySelector('.pfp-option-title').textContent,
      '<img src=x onerror=alert(1)>Evil');
  assert.equal(option.querySelector('.pfp-option-memo').textContent,
      '<b>bold</b> <script>1</script>');
  assert.equal(panelOf(pfp).querySelector('img, b, script'), null);
});

test('Esc closes the panel and gives the focus back', async () => {
  const pfp = await open(PAGES, {body: danbooruBody(
      '<a id="before" href="#top">before</a>')});
  pfp.$('#before').focus();
  openHotkey(pfp);
  await waitFor(() => optionsOf(pfp).length === 4);
  assert.notEqual(pfp.document.activeElement, pfp.$('#before'));
  const event = press(pfp, 'Escape');
  assert.equal(event.defaultPrevented, true);
  assert.equal(panelOf(pfp), null);
  assert.equal(pfp.document.activeElement, pfp.$('#before'));
});

test('a click outside closes the panel, a click inside does not',
    async () => {
      const pfp = await open();
      await openAndList(pfp);
      const overlay = pfp.$('.pfp-popover-overlay');
      pointer(pfp, 'pointerdown', panelOf(pfp));
      panelOf(pfp).click();
      assert.ok(panelOf(pfp), 'inside');
      pointer(pfp, 'pointerdown', overlay);
      overlay.click();
      assert.equal(panelOf(pfp), null);
    });

test('opening twice does not stack two panels', async () => {
  const pfp = await open();
  await openAndList(pfp);
  const event = press(pfp, 'KeyL', {
    shiftKey: true, target: pfp.document.body,
  });
  assert.equal(event.defaultPrevented, false);
  pfp.$('#main-menu .pfp-nav-panel').click();
  await settle();
  assert.equal(pfp.$$('.pfp-popover').length, 1);
  assert.equal(pfp.$$('.pfp-popover-overlay').length, 1);
});

test('the hotkey is ignored while typing in a field', async () => {
  const pfp = await open(PAGES, {body: danbooruBody(
      '<input id="in" type="text"><textarea id="ta"></textarea>')});
  for (const id of ['#in', '#ta']) {
    const field = pfp.$(id);
    field.focus();
    const event = press(pfp, 'KeyL', {shiftKey: true, target: field});
    assert.equal(event.defaultPrevented, false, id);
  }
  await settle();
  assert.equal(panelOf(pfp), null);
});

test('the hotkey needs exactly Shift, and ignores repeats and IME',
    async () => {
      const pfp = await open();
      const ignored = [
        {},
        {shiftKey: true, ctrlKey: true},
        {shiftKey: true, altKey: true},
        {shiftKey: true, metaKey: true},
        {shiftKey: true, repeat: true},
        {shiftKey: true, isComposing: true},
      ];
      for (const init of ignored) {
        const event = press(pfp, 'KeyL', init);
        assert.equal(event.defaultPrevented, false, JSON.stringify(init));
      }
      await settle();
      assert.equal(panelOf(pfp), null);
    });

test('the hotkey is ignored while another overlay is open', async () => {
  const pfp = await open();
  press(pfp, 'KeyB', {shiftKey: true});
  await waitFor(() => pfp.$('.pfp-overlay'));
  const event = press(pfp, 'KeyL', {
    shiftKey: true, target: pfp.document.body,
  });
  assert.equal(event.defaultPrevented, false);
  assert.equal(panelOf(pfp), null);
});

test('the hotkey works with the Korean IME (code KeyL, key ㅣ)', async () => {
  const pfp = await open();
  const event = press(pfp, 'KeyL', {shiftKey: true, key: 'ㅣ'});
  assert.equal(event.defaultPrevented, true);
  assert.ok(panelOf(pfp));
});

test('keys typed in the panel do not reach the page\'s shortcuts',
    async () => {
      const pfp = await open();
      await openAndList(pfp);
      let seen = 0;
      pfp.document.addEventListener('keydown', () => seen++);
      press(pfp, 'ArrowDown');
      press(pfp, 'KeyB', {shiftKey: true});
      assert.equal(seen, 0);
      assert.equal(pfp.$$('.pfp-overlay').length, 1);
    });

test('on a phone the panel is a drawer that Back closes', async () => {
  const pfp = await open(PAGES, {phone: true});
  const before = pfp.window.history.length;
  pfp.$('#main-menu .pfp-nav-panel').click();
  assert.ok(pfp.$('.pfp-popover.pfp-drawer'));
  assert.ok(pfp.$('.pfp-drawer-overlay'));
  assert.equal(pfp.window.history.length, before + 1);
  await waitFor(() => optionsOf(pfp).length === 4);
  pfp.window.history.back();
  await waitFor(() => panelOf(pfp) === null);
  assert.deepEqual(pfp.navigations, []);
});

test('closing the drawer with Esc takes its history entry away',
    async () => {
      const pfp = await open(PAGES, {phone: true});
      let pops = 0;
      pfp.window.addEventListener('popstate', () => pops++);
      pfp.$('#main-menu .pfp-nav-panel').click();
      await waitFor(() => optionsOf(pfp).length === 4);
      press(pfp, 'Escape', {target: pfp.$('.pfp-popover-filter')});
      assert.equal(panelOf(pfp), null);
      await waitFor(() => pops === 1);
    });

test('a drawer option replaces the drawer\'s history entry', async () => {
  const pfp = await open(PAGES, {phone: true});
  pfp.$('#main-menu .pfp-nav-panel').click();
  await waitFor(() => optionsOf(pfp).length === 4);
  optionsOf(pfp)[1].click();
  assert.deepEqual(pfp.navigations, [
    {method: 'replace', url: `${SITE}/wiki_pages/touhou`},
  ]);
});

test('Enter in the drawer also replaces the history entry', async () => {
  const pfp = await open(PAGES, {phone: true});
  pfp.$('#main-menu .pfp-nav-panel').click();
  await waitFor(() => optionsOf(pfp).length === 4);
  press(pfp, 'Enter');
  assert.deepEqual(pfp.navigations, [
    {method: 'replace', url: `${SITE}/artists/9`},
  ]);
});

test('the option tapped in the drawer takes the highlight', async () => {
  const pfp = await open(PAGES, {phone: true});
  pfp.$('#main-menu .pfp-nav-panel').click();
  await waitFor(() => optionsOf(pfp).length === 4);
  assert.equal(activeTitle(pfp), 'Pinned artist');
  optionsOf(pfp)[2].querySelector('.pfp-option-url').click();
  assert.equal(activeTitle(pfp), 'Favourite pool');
  assert.equal(pfp.$$('.pfp-option[aria-selected="true"]').length, 1);
  assert.deepEqual(pfp.navigations,
      [{method: 'replace', url: `${SITE}/pools/5`}]);
});

test('a clicked option in the popover takes the highlight too', async () => {
  const pfp = await open();
  await openAndList(pfp);
  // The click's own navigation is the browser's; jsdom cannot do it.
  pfp.document.addEventListener('click', (event) => event.preventDefault());
  optionsOf(pfp)[3].click();
  assert.equal(activeTitle(pfp), 'Hololive search');
});

const currentTitles = (pfp) =>
  pfp.$$('.pfp-option[aria-current="page"] .pfp-option-title')
      .map((e) => e.textContent);

function sortBy(pfp, mode) {
  const sort = pfp.$('.pfp-popover-sort');
  sort.value = mode;
  sort.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
}

test('on a saved page the highlight starts at that page', async () => {
  const pfp = await open(PAGES, {url: `${SITE}/pools/5`});
  await openAndList(pfp);
  assert.equal(activeTitle(pfp), 'Favourite pool');
  assert.deepEqual(currentTitles(pfp), ['Favourite pool']);
  assert.equal(pfp.$('.pfp-popover-filter')
      .getAttribute('aria-activedescendant'), optionsOf(pfp)[2].id);
  press(pfp, 'ArrowDown');
  assert.equal(activeTitle(pfp), 'Hololive search');

  type(pfp, 'o');
  assert.deepEqual(titlesOf(pfp),
      ['Touhou wiki', 'Favourite pool', 'Hololive search']);
  assert.equal(activeTitle(pfp), 'Touhou wiki',
      'typing: the first match, though it matches too');
  type(pfp, '');
  assert.equal(activeTitle(pfp), 'Favourite pool', 'cleared: back to it');

  sortBy(pfp, 'title');
  assert.deepEqual(titlesOf(pfp).slice(0, 2),
      ['Pinned artist', 'Favourite pool']);
  assert.equal(activeTitle(pfp), 'Favourite pool', 're-sorted: still it');
});

test('the panel shows the order as the list page does: a chip, then ' +
    'the direction', async () => {
  const pfp = await open();
  await openAndList(pfp);
  const bar = pfp.$('.pfp-popover-bar');
  assert.ok(bar.querySelector('.pfp-search .pfp-icon') &&
      bar.querySelector('.pfp-search .pfp-popover-filter'),
  'the filter in its box with a magnifier');
  const label = () => bar.querySelector('.pfp-sort-label').textContent;
  const dir = bar.querySelector('.pfp-sort-dir');
  assert.ok(bar.querySelector('.pfp-sort-chip .pfp-popover-sort'),
      'the select lies over its chip');
  assert.equal(label(), 'Custom order');
  assert.ok(dir.disabled, 'Custom order has no direction');
  assert.equal(dir.textContent, '', 'an icon, no arrow character');
  sortBy(pfp, 'created');
  assert.equal(label(), 'Date added');
  assert.ok(!dir.disabled);
  assert.ok(dir.classList.contains('pfp-sort-desc'));
  dir.click();
  assert.ok(!dir.classList.contains('pfp-sort-desc'));
  assert.ok(dir.getAttribute('aria-label').startsWith('Ascending'));
  assert.deepEqual(titlesOf(pfp).slice(1),
      ['Touhou wiki', 'Favourite pool', 'Hololive search'],
  'oldest first under the pin');
});

test('a memo shows whole in its tooltip', async () => {
  const pfp = await open();
  await openAndList(pfp);
  const memos = pfp.$$('.pfp-option-memo');
  assert.deepEqual(memos.map((memo) => [memo.textContent, memo.title]),
      [['read later', 'read later']]);
});

test('a topic saved at its latest page is the current one on any page',
    async () => {
      const pfp = await open([...PAGES,
        {url: '/forum_topics/7?page=last', title: 'Topic', sortOrder: 7000}],
      {url: `${SITE}/forum_topics/7?page=2`});
      await openAndList(pfp, PAGES.length + 1);
      assert.equal(activeTitle(pfp), 'Topic');
    });

test('an unsaved page, or one past the panel\'s rows, starts at the top',
    async () => {
      const unsaved = await open(PAGES, {url: `${SITE}/pools/6`});
      await openAndList(unsaved);
      assert.equal(activeTitle(unsaved), 'Pinned artist');
      assert.deepEqual(currentTitles(unsaved), []);

      const many = Array.from({length: 51}, (_, i) =>
        ({url: `/pools/${i + 1}`, title: `Pool ${i + 1}`,
          sortOrder: i * 1000}));
      const pfp = await open(many, {url: `${SITE}/pools/51`});
      await openAndList(pfp, 50);
      assert.equal(activeTitle(pfp), 'Pool 1');
      assert.deepEqual(currentTitles(pfp), []);
    });

test('the drawer has a Close button; the desktop panel needs none (R49)',
    async () => {
      const desk = await open();
      await openAndList(desk);
      assert.equal(desk.$('.pfp-popover-close'), null);

      const pfp = await open(PAGES, {phone: true});
      let pops = 0;
      pfp.window.addEventListener('popstate', () => pops++);
      pfp.$('#main-menu .pfp-nav-panel').click();
      await waitFor(() => optionsOf(pfp).length === 4);
      const close = pfp.$('.pfp-popover-footer .pfp-popover-close');
      assert.equal(close.textContent, 'Close');
      assert.equal(close.nextElementSibling,
          pfp.$('.pfp-popover-manage'), 'beside Manage');
      close.click();
      assert.equal(panelOf(pfp), null);
      await waitFor(() => pops === 1, 1000);
      assert.deepEqual(pfp.navigations, []);
    });

test('Tab goes round the panel through Manage (R49)', async () => {
  const pfp = await open();
  await openAndList(pfp);
  const filter = pfp.$('.pfp-popover-filter');
  const manage = pfp.$('.pfp-popover-manage');
  assert.equal(pfp.document.activeElement, filter);
  press(pfp, 'Tab', {shiftKey: true});
  assert.equal(pfp.document.activeElement, manage, 'the last stop');
  press(pfp, 'Tab');
  assert.equal(pfp.document.activeElement, filter);
});
