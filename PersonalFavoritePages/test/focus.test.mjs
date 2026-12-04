/**
 * Focus and keys in the script's windows (final review R44, R46, R49):
 * keys aimed at the page behind an open window go nowhere, Tab stays in
 * it, and the save dialog asks before Esc or the backdrop drop what was
 * typed. A closing window fades out (user decision, 2026-12-04): it
 * stays until its fade ends, but no longer counts as open.
 */
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {
  LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, pointer, press, seededDatabase, settle, storedRecords, waitFor,
} from './harness.mjs';

const opened = [];
after(async () => {
  await settle(20);
  for (const pfp of opened) pfp.close();
});

async function openList() {
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    fetch: async () => jsonResponse([]),
    indexedDB: await seededDatabase([{url: '/pools/1', title: 'Pool 1'}]),
  });
  opened.push(pfp);
  await pageReady(pfp);
  await waitFor(() => pfp.$('.pfp-row'));
  return pfp;
}

async function openHelp(pfp) {
  pfp.$$('.pfp-subnav-action')
      .find((b) => b.textContent === 'Help & Settings').click();
  await waitFor(() => pfp.$('#pfp-dialog'));
  return pfp.$('#pfp-dialog form');
}

const buttonOf = (scope, text) => [...scope.querySelectorAll('button')]
    .find((button) => button.textContent === text);

test('a window whose focus went to the page behind still owns the keys ' +
    '(R44)', async () => {
  const pfp = await openList();
  const reached = [];
  pfp.document.addEventListener('keydown', (event) =>
    reached.push(event.key));
  const form = await openHelp(pfp);
  assert.equal(form.getAttribute('tabindex'), '-1');
  // A click on its text: the window takes the focus.
  form.focus();
  press(pfp, 'KeyL', {shiftKey: true});
  assert.equal(pfp.$('.pfp-popover'), null);
  // A click on the page behind it.
  pfp.document.activeElement.blur();
  press(pfp, 'KeyL', {shiftKey: true});
  press(pfp, 'KeyB', {shiftKey: true});
  assert.deepEqual(reached, []);
  assert.equal(pfp.$('.pfp-popover'), null);
  assert.equal(pfp.$$('.pfp-overlay').length, 1);
  press(pfp, 'Tab');
  assert.ok(form.contains(pfp.document.activeElement), 'Tab comes back in');
  pfp.document.activeElement.blur();
  press(pfp, 'Escape');
  assert.equal(pfp.$('#pfp-dialog'), null);
  press(pfp, 'KeyD');
  assert.deepEqual(reached, ['d'], 'closed, the keys are the page\'s');
});

test('Settings tab: Shift+Tab from the tab goes round to Close, not ' +
    'out of the window (R46)', async () => {
  const pfp = await openList();
  const form = await openHelp(pfp);
  pfp.$('#pfp-tab-settings').click();
  pfp.$('#pfp-tab-settings').focus();
  press(pfp, 'Tab', {shiftKey: true});
  const close = form.querySelector('.pfp-dialog-buttons button:last-child');
  assert.equal(close.textContent, 'Close');
  assert.equal(pfp.document.activeElement, close);
  press(pfp, 'Tab');
  assert.equal(pfp.document.activeElement, pfp.$('#pfp-tab-settings'));
});

test('Export: Shift+Tab from the second choice goes round to Cancel, ' +
    'and Enter behind the window presses nothing (P6)', async () => {
  const pfp = await openList();
  pfp.$$('.pfp-subnav-action')
      .find((b) => b.textContent === 'Export').click();
  await waitFor(() => pfp.$('#pfp-dialog'));
  const form = pfp.$('#pfp-dialog form');
  const share = form.querySelector('input[name="kind"][value="share"]');
  share.click();
  share.focus();
  press(pfp, 'Tab', {shiftKey: true});
  const cancel = form.querySelector('.pfp-dialog-buttons button:last-child');
  assert.equal(cancel.textContent, 'Cancel');
  assert.equal(pfp.document.activeElement, cancel);
  // The group is one stop: Tab from Cancel comes to the ticked choice.
  press(pfp, 'Tab');
  assert.equal(pfp.document.activeElement, share);

  // The focus behind the window (a ⋯ of the list): Enter and Space go
  // nowhere, other keys keep their default.
  const behind = pfp.$('.pfp-row button');
  behind.focus();
  assert.equal(press(pfp, 'Enter').defaultPrevented, true);
  assert.equal(press(pfp, ' ', {key: ' '}).defaultPrevented, true);
  assert.equal(press(pfp, 'KeyC', {ctrlKey: true}).defaultPrevented, false);
  assert.ok(pfp.$('#pfp-dialog'));
});

test('a window\'s buttons ignore Enter held down and a click just ' +
    'after it opened (P5)', async () => {
  const pfp = await openList();
  const form = await openHelp(pfp);
  const close = form.querySelector('.pfp-dialog-buttons button:last-child');
  close.dispatchEvent(new pfp.window.MouseEvent('click',
      {bubbles: true, cancelable: true, detail: 2}));
  assert.ok(pfp.$('#pfp-dialog'), 'a double click\'s second half');
  close.focus();
  assert.equal(press(pfp, 'Enter', {repeat: true}).defaultPrevented, true);
  await settle(500);
  close.dispatchEvent(new pfp.window.MouseEvent('click',
      {bubbles: true, cancelable: true, detail: 1}));
  await waitFor(() => !pfp.$('#pfp-dialog'));
});

/** A search page, saved or not, with its save dialog open. */
async function saveDialog(saved) {
  const url = `${SITE}/posts?tags=touhou`;
  const pfp = loadScript({url, title: 'touhou | Danbooru',
    body: danbooruBody('<p>content</p>'), confirm: 'manual',
    indexedDB: await seededDatabase(saved ? [{url, title: 'Touhou'}] : [])});
  opened.push(pfp);
  await pageReady(pfp);
  if (saved) await waitFor(() => pfp.$('#nav-favorite-pages-save.pfp-saved'));
  press(pfp, 'KeyB', {shiftKey: true});
  await waitFor(() => pfp.$('#pfp-dialog'));
  return pfp;
}

function type(pfp, field, value) {
  field.value = value;
  field.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
}

test('the save dialog: untouched, Esc closes it at once', async () => {
  const pfp = await saveDialog(false);
  press(pfp, 'Escape');
  assert.equal(pfp.$('#pfp-dialog'), null);
  assert.equal(pfp.$('.pfp-confirm'), null);
});

test('the save dialog: typed text is not dropped by Esc or the backdrop ' +
    'without asking (R49)', async () => {
  const pfp = await saveDialog(false);
  const memo = pfp.$('textarea[name=memo]');
  memo.focus();
  type(pfp, memo, 'to read later');
  press(pfp, 'Escape');
  await waitFor(() => pfp.$('.pfp-confirm'));
  const question = pfp.$('.pfp-confirm');
  assert.equal(question.querySelector('.pfp-confirm-text').textContent,
      'Discard this page?');
  const [discard, keep] =
    [...question.querySelectorAll('.pfp-dialog-buttons button')];
  assert.equal(discard.textContent, 'Discard');
  assert.equal(keep.textContent, 'Keep editing');
  keep.click();
  await waitFor(() => !pfp.$('.pfp-confirm'));
  assert.ok(pfp.$('#pfp-dialog'));
  assert.equal(memo.value, 'to read later');
  assert.equal(pfp.document.activeElement, memo, 'back to the memo');

  // The backdrop asks the same.
  const overlay = pfp.$('#pfp-dialog');
  await settle(600);
  pointer(pfp, 'pointerdown', overlay);
  overlay.click();
  await waitFor(() => pfp.$('.pfp-confirm'));
  buttonOf(pfp.$('.pfp-confirm'), 'Discard').click();
  await waitFor(() => !pfp.$('#pfp-dialog'));
  assert.equal(pfp.$('.pfp-confirm'), null);
  assert.equal((await storedRecords(pfp)).length, 0);
});

test('the save dialog: a changed title asks as "Discard your changes?"; ' +
    'typing it back as it was does not', async () => {
  const pfp = await saveDialog(true);
  const title = pfp.$('input[name=title]');
  const before = title.value;
  type(pfp, title, 'Renamed');
  press(pfp, 'Escape');
  await waitFor(() => pfp.$('.pfp-confirm'));
  assert.equal(pfp.$('.pfp-confirm-text').textContent,
      'Discard your changes?');
  // Esc in the question answers it: keep editing.
  press(pfp, 'Escape');
  await waitFor(() => !pfp.$('.pfp-confirm'));
  assert.ok(pfp.$('#pfp-dialog'));
  type(pfp, title, before);
  press(pfp, 'Escape');
  assert.equal(pfp.$('#pfp-dialog'), null);
  // Cancel was asked for: it never asks.
  press(pfp, 'KeyB', {shiftKey: true});
  await waitFor(() => pfp.$('#pfp-dialog'));
  type(pfp, pfp.$('input[name=title]'), 'Renamed again');
  buttonOf(pfp.$('#pfp-dialog'), 'Cancel').click();
  assert.equal(pfp.$('#pfp-dialog'), null);
  assert.equal(pfp.$('.pfp-confirm'), null);
  assert.equal((await storedRecords(pfp))[0].title, before);
});

/**
 * Keeps the windows' fades going until the test ends them: jsdom has no
 * animations, so a closing window would otherwise go at once.
 * @param {!Object} pfp
 * @return {!Array<{element: !Element, end: function()}>} The fades, in
 *     the order they started.
 */
function holdFades(pfp) {
  const fades = [];
  pfp.window.Element.prototype.getAnimations = function() {
    if (!this.classList.contains('pfp-closing')) return [];
    let end;
    const finished = new Promise((resolve) => {
      end = resolve;
    });
    fades.push({element: this, end});
    return [{finished}];
  };
  return fades;
}

test('a closing window stays until its fade ends, out of reach', async () => {
  const pfp = await openList();
  const fades = holdFades(pfp);
  const form = await openHelp(pfp);
  press(pfp, 'Escape');
  const leaving = pfp.$('.pfp-overlay');
  assert.ok(leaving?.contains(form), 'still there while it fades');
  assert.ok(leaving.classList.contains('pfp-closing'));
  assert.equal(leaving.inert, true);
  assert.deepEqual(fades.map((fade) => fade.element), [leaving]);
  assert.ok(!leaving.contains(pfp.document.activeElement),
      'the focus went back');
  // Its Close is pressed again on the way out: nothing more happens.
  buttonOf(form, 'Close').click();
  assert.equal(fades.length, 1);
  fades[0].end();
  await waitFor(() => !leaving.isConnected);
  assert.equal(pfp.$('.pfp-overlay'), null);
});

test('a window opened while another fades out takes its place at once',
    async () => {
      const pfp = await openList();
      const fades = holdFades(pfp);
      await openHelp(pfp);
      press(pfp, 'Escape');
      assert.ok(pfp.$('.pfp-overlay.pfp-closing'));
      // Shift+L opens nothing while a window is open: the fading one is
      // not.
      press(pfp, 'KeyL', {shiftKey: true});
      await waitFor(() => pfp.$('#pfp-popover'));
      assert.deepEqual(pfp.$$('.pfp-overlay').map((overlay) => overlay.id),
          ['pfp-popover'], 'the fading one went');
      const panel = pfp.$('#pfp-popover');
      assert.ok(panel.classList.contains('pfp-instant'),
          'no fade in over the one going');
      await waitFor(() => pfp.$('.pfp-option'));
      press(pfp, 'Escape');
      assert.ok(panel.classList.contains('pfp-closing'));
      assert.ok(!panel.classList.contains('pfp-instant'),
          'it fades out as any other');
      fades.at(-1).end();
      await waitFor(() => !panel.isConnected);
    });

test('a fade that never ends: the window goes after a second', async () => {
  const pfp = await openList();
  holdFades(pfp);
  await openHelp(pfp);
  press(pfp, 'Escape');
  const leaving = pfp.$('.pfp-overlay.pfp-closing');
  assert.ok(leaving);
  await waitFor(() => !leaving.isConnected, 3000);
});

test('the page behind a modal window is inert, a window under a question ' +
    'too; the panel holds nothing (user request, 2026-12-04)', async () => {
  const pfp = await saveDialog(false);
  const body = pfp.document.body;
  // Inert from before: left as it is.
  const before = pfp.document.createElement('div');
  before.setAttribute('inert', '');
  body.appendChild(before);
  const held = () => [...body.children]
      .filter((node) => node.hasAttribute('data-pfp-held'));
  const dialog = pfp.$('#pfp-dialog');
  assert.ok(held().length > 0);
  for (const node of body.children) {
    if (node === dialog || node === before) continue;
    assert.ok(node.hasAttribute('inert'), node.id || node.className);
  }
  assert.equal(dialog.hasAttribute('inert'), false);

  const memo = pfp.$('textarea[name=memo]');
  memo.focus();
  type(pfp, memo, 'typed');
  press(pfp, 'Escape');
  await waitFor(() => pfp.$('.pfp-confirm'));
  assert.ok(dialog.hasAttribute('inert'), 'the dialog under the question');
  assert.equal(pfp.$('.pfp-confirm').closest('.pfp-overlay')
      .hasAttribute('inert'), false);
  buttonOf(pfp.$('.pfp-confirm'), 'Keep editing').click();
  await waitFor(() => !pfp.$('.pfp-confirm'));
  assert.equal(dialog.hasAttribute('inert'), false);
  assert.equal(pfp.document.activeElement, memo);

  buttonOf(dialog, 'Cancel').click();
  await waitFor(() => !pfp.$('#pfp-dialog'));
  assert.deepEqual(held(), []);
  assert.deepEqual([...body.children].filter((node) =>
    node.hasAttribute('inert')), [before], 'only what was inert before');

  // The quick panel is read beside the page.
  press(pfp, 'KeyL', {shiftKey: true});
  await waitFor(() => pfp.$('.pfp-popover'));
  assert.deepEqual(held(), []);
});
