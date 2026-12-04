/**
 * The script's own question window (ui/confirm.ts; final review R41, R44,
 * R45): one question before a single removal, with "Don't ask again" and
 * a Settings switch that turns it back on; Esc, Cancel and the backdrop
 * answer no; while it is open, keys aimed at the page behind it reach
 * neither Danbooru nor the script.
 */
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {
  LIST_URL, NOT_FOUND, SITE, danbooruBody, jsonResponse, loadScript,
  pageReady, plain, pointer, press, seededDatabase, settle, storedRecords,
  waitFor,
} from './harness.mjs';

const opened = [];
after(async () => {
  await settle(20);
  for (const pfp of opened) pfp.close();
});

async function openList(indexedDB) {
  const pfp = loadScript({
    url: LIST_URL,
    title: 'Page not found | Danbooru',
    body: danbooruBody(NOT_FOUND),
    fetch: async () => jsonResponse([]),
    indexedDB,
    confirm: 'manual',
  });
  opened.push(pfp);
  await pageReady(pfp);
  await waitFor(() => pfp.$('.pfp-row'));
  return pfp;
}

const PAGES = [
  {url: '/pools/1', title: 'Pool 1'},
  {url: '/pools/2', title: 'Pool 2'},
  {url: '/pools/3', title: 'Pool 3'},
];

const rowFor = (pfp, title) => pfp.$$('.pfp-row').find((row) =>
  row.querySelector('.pfp-col-title > a').textContent === title);
const question = (pfp) => pfp.$('.pfp-confirm');
const buttonsOf = (form) =>
  [...form.querySelectorAll('.pfp-dialog-buttons button')];
const alive = async (pfp) =>
  (await storedRecords(pfp)).filter((r) => r.deletedAt === null).length;

/** Clicks a row's ✕ (as a mouse would: focused) and waits for the question. */
async function askToRemove(pfp, title) {
  const remove = rowFor(pfp, title).querySelector('.pfp-remove');
  remove.focus();
  remove.click();
  await waitFor(() => question(pfp));
  return question(pfp);
}

test('a single removal asks once; "Don\'t ask again" stops the question, ' +
    'and Settings turns it back on', async () => {
  const indexedDB = await seededDatabase(PAGES);
  const pfp = await openList(indexedDB);
  const form = await askToRemove(pfp, 'Pool 2');
  assert.equal(form.getAttribute('role'), 'alertdialog');
  assert.equal(form.querySelector('.pfp-confirm-text').textContent,
      'Remove "Pool 2" from Favorite Pages?');
  const [yes, cancel] = buttonsOf(form);
  assert.equal(yes.textContent, 'Remove');
  assert.ok(yes.classList.contains('button-danger'));
  assert.equal(cancel.textContent, 'Cancel');
  assert.equal(pfp.document.activeElement, yes, 'yes is focused');
  const box = form.querySelector('input[name=dontAsk]');
  assert.equal(box.closest('label').textContent, "Don't ask again");
  assert.equal(box.checked, false);

  box.click();
  yes.click();
  await waitFor(() => !rowFor(pfp, 'Pool 2'));
  assert.equal(question(pfp), null);
  assert.equal(pfp.$('#pfp-toast .pfp-toast-text').textContent, 'Removed from Favorite ' +
      'Pages. Help & Settings can turn the question back on.');
  await waitFor(async () =>
    (await pfp.probe('getSettings')()).confirmRemove === false);

  // The next one goes at once.
  rowFor(pfp, 'Pool 3').querySelector('.pfp-remove').click();
  await waitFor(() => !rowFor(pfp, 'Pool 3'));
  assert.equal(question(pfp), null);
  assert.equal(pfp.$('#pfp-toast .pfp-toast-text').textContent,
      'Removed from Favorite Pages.');

  // Settings shows the switch off; on again, the question is back.
  pfp.$$('.pfp-subnav-action')
      .find((b) => b.textContent === 'Help & Settings').click();
  await waitFor(() => pfp.$('#pfp-tab-settings'));
  pfp.$('#pfp-tab-settings').click();
  const toggle = pfp.$('.pfp-settings input[name=confirmRemove]');
  assert.equal(toggle.checked, false);
  toggle.click();
  await waitFor(async () =>
    (await pfp.probe('getSettings')()).confirmRemove === true);
  press(pfp, 'Escape');
  await waitFor(() => !pfp.$('.pfp-settings'));
  await askToRemove(pfp, 'Pool 1');
  assert.equal(await alive(pfp), 1);
});

test('Cancel, Esc and the backdrop answer no and remove nothing',
    async () => {
      const indexedDB = await seededDatabase(PAGES);
      const pfp = await openList(indexedDB);
      const remove = rowFor(pfp, 'Pool 1').querySelector('.pfp-remove');

      let form = await askToRemove(pfp, 'Pool 1');
      // A ticked box means nothing without the yes.
      form.querySelector('input[name=dontAsk]').click();
      buttonsOf(form)[1].click();
      await waitFor(() => !question(pfp));
      assert.equal(pfp.document.activeElement, remove,
          'the focus goes back where it was');

      form = await askToRemove(pfp, 'Pool 1');
      press(pfp, 'Escape', {target: form.querySelector('.pfp-confirm-text')});
      await waitFor(() => !question(pfp));

      form = await askToRemove(pfp, 'Pool 1');
      const overlay = form.parentElement;
      assert.ok(overlay.classList.contains('pfp-overlay'));
      // A press that starts in the window and ends on the backdrop (a
      // text selection) keeps it.
      pointer(pfp, 'pointerdown', form.querySelector('.pfp-confirm-text'));
      overlay.click();
      assert.equal(question(pfp), form);
      pointer(pfp, 'pointerdown', overlay);
      overlay.click();
      await waitFor(() => !question(pfp));

      await settle();
      assert.equal(pfp.$$('.pfp-row').length, 3);
      assert.equal(await alive(pfp), 3);
      assert.equal((await pfp.probe('getSettings')()).confirmRemove, true);
    });

test('the press that opened it does not answer it: a click or tap just ' +
    'after it opened, or Enter held down (P5)', async () => {
  const indexedDB = await seededDatabase(PAGES);
  const pfp = await openList(indexedDB);
  const click = (target) => target.dispatchEvent(new pfp.window.MouseEvent(
      'click', {bubbles: true, cancelable: true, detail: 1}));

  // Enter held on ✕: the keys that repeat land on Remove.
  const form = await askToRemove(pfp, 'Pool 1');
  const [yes] = buttonsOf(form);
  assert.equal(pfp.document.activeElement, yes);
  assert.equal(press(pfp, 'Enter', {repeat: true}).defaultPrevented, true);
  assert.equal(press(pfp, 'Enter').defaultPrevented, false,
      'a new press of Enter answers');
  // The second half of a double click or tap, on Remove or the backdrop.
  click(yes);
  pointer(pfp, 'pointerdown', form.parentElement);
  click(form.parentElement);
  await settle(50);
  assert.equal(question(pfp), form);
  assert.equal(await alive(pfp), 3);
  // A moment later a click answers.
  await settle(500);
  click(yes);
  await waitFor(() => !question(pfp));
  await waitFor(async () => (await alive(pfp)) === 2);

  // The backdrop the same: too soon, then not.
  const again = await askToRemove(pfp, 'Pool 2');
  pointer(pfp, 'pointerdown', again.parentElement);
  click(again.parentElement);
  assert.equal(question(pfp), again);
  await settle(500);
  pointer(pfp, 'pointerdown', again.parentElement);
  click(again.parentElement);
  await waitFor(() => !question(pfp));
  assert.equal(await alive(pfp), 2);
});

test('while it is open, keys aimed at the page behind it go nowhere; ' +
    'Esc there answers no and Tab comes back in (R44)', async () => {
  const indexedDB = await seededDatabase(PAGES);
  const pfp = await openList(indexedDB);
  const reached = [];
  // Danbooru's shortcuts listen on the document.
  pfp.document.addEventListener('keydown', (event) =>
    reached.push(event.key));
  const form = await askToRemove(pfp, 'Pool 1');
  // A click on the page behind it took the focus away.
  pfp.document.activeElement.blur();
  assert.equal(pfp.document.activeElement, pfp.document.body);
  press(pfp, 'KeyL', {shiftKey: true});
  press(pfp, 'KeyD');
  assert.deepEqual(reached, []);
  assert.equal(pfp.$('.pfp-popover'), null, 'not our panel either');
  press(pfp, 'Tab');
  assert.equal(pfp.document.activeElement,
      form.querySelector('input[name=dontAsk]'), 'Tab: the first control');
  pfp.document.activeElement.blur();
  press(pfp, 'Tab', {shiftKey: true});
  assert.equal(pfp.document.activeElement, buttonsOf(form)[1],
      'Shift+Tab: the last');
  // Inside, Tab goes round.
  press(pfp, 'Tab');
  assert.equal(pfp.document.activeElement,
      form.querySelector('input[name=dontAsk]'));
  pfp.document.activeElement.blur();
  press(pfp, 'Escape');
  await waitFor(() => !question(pfp));
  assert.deepEqual(reached, []);
  assert.equal(await alive(pfp), 3);

  // Once it is gone, the keys are the page's again.
  press(pfp, 'KeyD');
  assert.deepEqual(reached, ['d']);
});

test('the save dialog: its Remove asks over it, and a no keeps the page ' +
    'and the dialog', async () => {
  const url = `${SITE}/posts?tags=touhou`;
  const indexedDB = await seededDatabase([{url, title: 'Touhou'}]);
  const pfp = loadScript({url, title: 'touhou | Danbooru',
    body: danbooruBody('<p>content</p>'), indexedDB, confirm: 'manual'});
  opened.push(pfp);
  await pageReady(pfp);
  await waitFor(() => pfp.$('#nav-favorite-pages-save.pfp-saved'));
  press(pfp, 'KeyB', {shiftKey: true});
  await waitFor(() => pfp.$('#pfp-dialog'));
  const remove = pfp.$$('#pfp-dialog button')
      .find((button) => button.textContent === 'Remove');
  remove.click();
  await waitFor(() => question(pfp));
  const overlays = pfp.$$('.pfp-overlay');
  assert.equal(overlays.at(-1), question(pfp).parentElement, 'on top');
  // Esc answers the question only; the dialog stays.
  press(pfp, 'Escape');
  await waitFor(() => !question(pfp));
  await settle();
  assert.ok(pfp.$('#pfp-dialog'));
  assert.equal(pfp.document.activeElement, remove);
  assert.equal(remove.disabled, false);
  assert.ok(pfp.$('#nav-favorite-pages-save.pfp-saved'));
  assert.equal(plain(await storedRecords(pfp))[0].deletedAt, null);
});

test('one ticked page is one removal: asked by its title, with "Don\'t ' +
    'ask again", and not asked once that is off; two still ask', async () => {
  const indexedDB = await seededDatabase(
      [...PAGES, {url: '/pools/4', title: 'Pool 4'}]);
  const pfp = await openList(indexedDB);
  const tick = (title) => rowFor(pfp, title).querySelector('.pfp-select');
  const toast = () => pfp.$('.pfp-toast-text').textContent;
  tick('Pool 1').click();
  pfp.$('.pfp-remove-selected').click();
  await waitFor(() => question(pfp));
  const form = question(pfp);
  assert.equal(form.querySelector('.pfp-confirm-text').textContent,
      'Remove "Pool 1" from Favorite Pages?');
  form.querySelector('input[name=dontAsk]').click();
  buttonsOf(form)[0].click();
  await waitFor(() => !rowFor(pfp, 'Pool 1'));
  assert.equal(toast(), 'Removed from Favorite Pages. Help & Settings can ' +
      'turn the question back on.');
  assert.equal(pfp.$('.pfp-count-wide').textContent, '3 saved pages',
      'the selection is cleared');

  // Asking is off: one ticked goes at once.
  tick('Pool 2').click();
  pfp.$('.pfp-remove-selected').click();
  await waitFor(() => !rowFor(pfp, 'Pool 2'));
  assert.equal(question(pfp), null);
  assert.equal(toast(), 'Removed from Favorite Pages.');

  // Two always ask, by count, with no "Don't ask again".
  tick('Pool 3').click();
  tick('Pool 4').click();
  pfp.$('.pfp-remove-selected').click();
  await waitFor(() => question(pfp));
  assert.equal(question(pfp).querySelector('.pfp-confirm-text').textContent,
      'Remove 2 saved pages from Favorite Pages?');
  assert.equal(question(pfp).querySelector('input[name=dontAsk]'), null);
  buttonsOf(question(pfp))[1].click();
  await settle();
  assert.equal(await alive(pfp), 2);
  assert.equal(pfp.$('.pfp-count-wide').textContent, '2 saved pages selected');
});

test('a removal\'s toast offers Undo, which puts the pages back in their ' +
    'places, also with the question turned off', async () => {
  const indexedDB = await seededDatabase(
      [...PAGES, {url: '/pools/4', title: 'Pool 4', memo: 'kept'}]);
  const pfp = await openList(indexedDB);
  const titles = () => pfp.$$('.pfp-row').map((row) =>
    row.querySelector('.pfp-col-title > a').textContent);
  const toast = () => pfp.$('.pfp-toast-text').textContent;
  const undo = () => pfp.$('#pfp-toast .pfp-toast-action');

  // One, asked: "Don't ask again" ticked.
  const form = await askToRemove(pfp, 'Pool 2');
  form.querySelector('input[name=dontAsk]').click();
  buttonsOf(form)[0].click();
  await waitFor(() => !rowFor(pfp, 'Pool 2'));
  assert.equal(undo().textContent, 'Undo');
  undo().click();
  assert.equal(undo(), null, 'the toast goes as Undo is pressed');
  await waitFor(() => rowFor(pfp, 'Pool 2'));
  assert.equal(toast(), 'Back in Favorite Pages.');
  assert.deepEqual(titles(), ['Pool 1', 'Pool 2', 'Pool 3', 'Pool 4']);

  // Not asked any more: Undo is the way back.
  rowFor(pfp, 'Pool 4').querySelector('.pfp-remove').click();
  await waitFor(() => !rowFor(pfp, 'Pool 4'));
  assert.equal(question(pfp), null);
  undo().click();
  await waitFor(() => rowFor(pfp, 'Pool 4'));
  const pool4 = (await storedRecords(pfp)).find((r) => r.url.endsWith('/4'));
  assert.equal(pool4.memo, 'kept');

  // Several, and one of them saved again before Undo.
  const tick = (title) => rowFor(pfp, title).querySelector('.pfp-select');
  tick('Pool 1').click();
  tick('Pool 3').click();
  pfp.$('.pfp-remove-selected').click();
  await waitFor(() => question(pfp));
  buttonsOf(question(pfp))[0].click();
  await waitFor(() => titles().length === 2);
  assert.equal(toast(), 'Removed 2 saved pages.');
  const button = undo();
  await pfp.probe('savePage')(1, {url: `${SITE}/pools/3`, title: 'Anew'});
  button.click();
  await waitFor(() => rowFor(pfp, 'Pool 1'));
  assert.equal(toast(), 'Put back 1 of 2 saved pages; the others changed ' +
      'since they were removed.');
  assert.deepEqual(titles(), ['Anew', 'Pool 1', 'Pool 2', 'Pool 4']);
});
