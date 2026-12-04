import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  SITE, danbooruBody, loadScript, pageReady, plain, pointer, press,
  seededDatabase, storedRecords, waitFor,
} from './harness.mjs';

const PAGE_URL = `${SITE}/posts?tags=touhou`;
const SAVE_BUTTON = '#nav-favorite-pages-save';

/** Loads a Danbooru search page with the navbar, ready for use. */
async function ready(options = {}) {
  const pfp = loadScript({
    url: PAGE_URL,
    title: 'touhou | Danbooru',
    body: danbooruBody('<p>content</p>'),
    ...options,
  });
  await pageReady(pfp);
  return pfp;
}

/** Shift+B on the page; resolves once the dialog is up. */
async function openByKey(pfp) {
  press(pfp, 'KeyB', {shiftKey: true});
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
}

/** @return {?Element} A button of the open dialog by its label. */
function dialogButton(pfp, text) {
  return pfp.$$('#pfp-dialog button').find(
      (button) => button.textContent === text) || null;
}

/** Sets a field's value the way typing does. */
function type(pfp, field, value) {
  field.value = value;
  field.dispatchEvent(new pfp.window.Event('input', {bubbles: true}));
}

function toastText(pfp) {
  // The words alone, without a button such as Undo.
  const toast = pfp.$('#pfp-toast .pfp-toast-text');
  return toast ? toast.textContent : null;
}

function click(pfp, element, detail = 1) {
  element.dispatchEvent(new pfp.window.MouseEvent(
      'click', {bubbles: true, cancelable: true, detail}));
}

const isSaved = (pfp) => pfp.$(SAVE_BUTTON).classList.contains('pfp-saved');

test('the navbar gets a save and a list button after More, once',
    async () => {
      const pfp = await ready();
      const item = pfp.$('#nav-more').nextElementSibling;
      assert.ok(item.classList.contains('pfp-nav-item'));
      assert.deepEqual(
          [...item.children].map((node) => node.id),
          ['nav-favorite-pages-save', 'nav-favorite-pages-panel',
            'nav-favorite-pages']);
      pfp.probe('initNavItem')(pfp.probe('getCurrentUser')());
      assert.equal(pfp.$$('#nav-favorite-pages-save').length, 1);
      assert.equal(pfp.$$('#nav-favorite-pages').length, 1);
      assert.equal(pfp.$(SAVE_BUTTON).title,
          'Save this page to Favorite Pages');
    });

test('logged out there is no navbar item and Shift+B does nothing',
    async () => {
      const pfp = await ready({
        userId: null,
        body: danbooruBody('<p>content</p>', {loggedIn: false}),
      });
      assert.equal(pfp.$('.pfp-nav-item'), null);
      const event = press(pfp, 'KeyB', {shiftKey: true});
      await pageReady(pfp);
      assert.equal(event.defaultPrevented, false);
      assert.equal(pfp.$('#pfp-dialog'), null);
      assert.equal(pfp.$('#pfp-toast'), null);
    });

test('Shift+B opens the dialog with the tab title and the URL', async () => {
  const pfp = await ready();
  await openByKey(pfp);
  assert.equal(pfp.$('#pfp-dialog-heading').textContent,
      'Save to Favorite Pages');
  assert.equal(pfp.$('input[name=title]').value, 'touhou');
  assert.equal(pfp.$('.pfp-url-text').textContent, '/posts?tags=touhou');
  assert.ok(dialogButton(pfp, 'Save'));
  assert.equal(dialogButton(pfp, 'Remove'), null);
});

test('Shift+B and Shift+L give way where Danbooru has them', async () => {
  // The upload page's Dock to Bottom and Dock to Left links
  // (upload_post_component.html.erb, danbooru/danbooru 03c4210; final
  // review R24): Danbooru clicks them whatever the script does.
  const docks = '<div class="popup-menu"><ul class="popup-menu-content">' +
    '<li><a href="#" id="dock-right-link" data-shortcut="shift+r">' +
    'Dock to Right</a></li>' +
    '<li><a href="#" id="dock-bottom-link" data-shortcut="shift+b">' +
    'Dock to Bottom</a></li>' +
    '<li><a href="#" id="dock-left-link" data-shortcut="shift+l">' +
    'Dock to Left</a></li></ul></div>';
  const pfp = await ready({
    url: `${SITE}/uploads/1`,
    body: danbooruBody(docks),
  });
  for (const code of ['KeyB', 'KeyL']) {
    const event = press(pfp, code, {shiftKey: true});
    assert.equal(event.defaultPrevented, false, code);
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(pfp.$('#pfp-dialog'), null);
  assert.equal(pfp.$('.pfp-popover'), null);
  // The navbar buttons still work there.
  pfp.$(SAVE_BUTTON).click();
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
});

test('the keys wait while a modal window of Danbooru\'s is open', async () => {
  // The `?` key's shortcuts window is a jQuery UI modal: it takes the
  // focus back from anything outside it (jquery-ui 1.14.2 dialog.js,
  // _allowInteraction), so a window of ours over it could not be typed in
  // (shortcuts.js, danbooru/danbooru 03c4210; final review R31).
  const pfp = await ready({
    body: danbooruBody('<div class="ui-dialog ui-widget ui-front" ' +
      'role="dialog"><div>Keyboard Shortcuts</div></div>' +
      '<div class="ui-widget-overlay ui-front"></div>'),
  });
  for (const code of ['KeyB', 'KeyL']) {
    assert.equal(press(pfp, code, {shiftKey: true}).defaultPrevented, false,
        code);
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(pfp.$('#pfp-dialog'), null);
  assert.equal(pfp.$('.pfp-popover'), null);
  pfp.$('.ui-widget-overlay').remove();
  await openByKey(pfp);
});

test('a data-shortcut holding several keys counts each', async () => {
  const pfp = await ready({
    body: danbooruBody(
        '<a href="#" id="x" data-shortcut="shift+x shift+l">X</a>'),
  });
  assert.equal(press(pfp, 'KeyL', {shiftKey: true}).defaultPrevented,
      false);
  await openByKey(pfp);
});

test('Save stores the sanitised URL, title and memo, and says so',
    async () => {
      const pfp = await ready({url: `${PAGE_URL}&api_key=secret&z=1`});
      pfp.$(SAVE_BUTTON).click();
      await waitFor(() => pfp.$('#pfp-dialog') !== null);
      type(pfp, pfp.$('input[name=title]'), 'My touhou search');
      type(pfp, pfp.$('textarea[name=memo]'), 'for later');
      dialogButton(pfp, 'Save').click();
      await waitFor(() => pfp.$('#pfp-dialog') === null && isSaved(pfp));
      const [record] = await storedRecords(pfp);
      assert.equal(record.url, PAGE_URL);
      assert.equal(record.title, 'My touhou search');
      assert.equal(record.memo, 'for later');
      assert.equal(record.deletedAt, null);
      assert.equal(toastText(pfp), 'Saved to Favorite Pages.');
      assert.equal(pfp.$(SAVE_BUTTON).title,
          'Edit this page in Favorite Pages');
    });

test('on a saved page the dialog edits it and keeps the record id',
    async () => {
      const indexedDB = await seededDatabase([
        {url: PAGE_URL, title: 'Old title', memo: 'old memo'},
      ]);
      const pfp = await ready({indexedDB});
      await waitFor(() => isSaved(pfp));
      await openByKey(pfp);
      assert.equal(pfp.$('#pfp-dialog-heading').textContent,
          'Edit favorite page');
      assert.equal(pfp.$('input[name=title]').value, 'Old title');
      assert.equal(pfp.$('textarea[name=memo]').value, 'old memo');
      type(pfp, pfp.$('input[name=title]'), 'New title');
      type(pfp, pfp.$('textarea[name=memo]'), 'new memo');
      dialogButton(pfp, 'Update').click();
      await waitFor(() => pfp.$('#pfp-dialog') === null);
      const records = await storedRecords(pfp);
      assert.equal(records.length, 1);
      assert.equal(records[0].id, 'seed-0000');
      assert.equal(records[0].title, 'New title');
      assert.equal(records[0].memo, 'new memo');
      assert.equal(toastText(pfp), 'Updated.');
      assert.ok(isSaved(pfp));
    });

test('Remove leaves a tombstone and the button goes back to unsaved',
    async () => {
      const indexedDB = await seededDatabase([
        {url: PAGE_URL, title: 'Old title'},
      ]);
      const pfp = await ready({indexedDB, confirm: true});
      await waitFor(() => isSaved(pfp));
      await openByKey(pfp);
      dialogButton(pfp, 'Remove').click();
      await waitFor(() => pfp.$('#pfp-dialog') === null && !isSaved(pfp));
      // Asked as every single removal is (final review R41).
      assert.deepEqual(pfp.dialogs, [{type: 'confirm',
        message: 'Remove "Old title" from Favorite Pages?'}]);
      const records = await storedRecords(pfp);
      assert.equal(records.length, 1);
      assert.equal(records[0].id, 'seed-0000');
      assert.equal(typeof records[0].deletedAt, 'number');
      assert.equal(toastText(pfp), 'Removed from Favorite Pages.');
      assert.equal(pfp.$(SAVE_BUTTON).title,
          'Save this page to Favorite Pages');

      // Undo brings it back as it was, and the button with it.
      const undo = pfp.$('#pfp-toast .pfp-toast-action');
      assert.equal(undo.textContent, 'Undo');
      undo.click();
      await waitFor(() => isSaved(pfp));
      assert.equal(toastText(pfp), 'Back in Favorite Pages.');
      const [back] = await storedRecords(pfp);
      assert.equal(back.id, 'seed-0000');
      assert.equal(back.title, 'Old title');
      assert.equal(back.deletedAt, null);
    });

test('title and memo are limited to 300 and 1,000 characters', async () => {
  const pfp = await ready();
  await openByKey(pfp);
  const title = pfp.$('input[name=title]');
  const memo = pfp.$('textarea[name=memo]');
  assert.equal(title.getAttribute('maxlength'), '300');
  assert.equal(memo.getAttribute('maxlength'), '1000');
  const counters = () => pfp.$$('.pfp-count').map((node) => node.textContent);
  assert.deepEqual(counters(), ['6 / 300', '0 / 1000']);
  type(pfp, title, 'a'.repeat(301));
  type(pfp, memo, 'b'.repeat(1001));
  assert.deepEqual(counters(), ['301 / 300', '1001 / 1000']);
  assert.ok(pfp.$('.pfp-count').classList.contains('pfp-count-over'));
  dialogButton(pfp, 'Save').click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  const [record] = await storedRecords(pfp);
  assert.equal(record.title.length, 300);
  assert.equal(record.memo.length, 1000);
});

test('an empty title falls back to the address', async () => {
  const pfp = await ready();
  await openByKey(pfp);
  type(pfp, pfp.$('input[name=title]'), '   ');
  dialogButton(pfp, 'Save').click();
  await waitFor(() => pfp.$('#pfp-dialog') === null);
  const [record] = await storedRecords(pfp);
  assert.equal(record.title, '/posts?tags=touhou');
});

test('a page that cannot be saved says why instead', async () => {
  const cases = [
    ['/login', 'Login and logout pages are not saved.'],
    ['/posts/1/edit', 'Writing and editing forms are not saved.'],
  ];
  for (const [path, reason] of cases) {
    const pfp = await ready({url: SITE + path, title: 'Page | Danbooru'});
    await waitFor(() => pfp.$(SAVE_BUTTON).title === reason);
    assert.ok(pfp.$(SAVE_BUTTON).classList.contains('pfp-blocked'));
    const event = press(pfp, 'KeyB', {shiftKey: true});
    assert.equal(event.defaultPrevented, true);
    assert.equal(toastText(pfp), reason);
    assert.ok(pfp.$('#pfp-toast').classList.contains('pfp-toast-error'));
    assert.equal(pfp.$('#pfp-dialog'), null);
    assert.deepEqual(await storedRecords(pfp), []);
  }
});

test('a forum topic saves as the latest page when the box is ticked',
    async () => {
      const pfp = await ready({
        url: `${SITE}/forum_topics/7?page=3`, title: 'Topic | Danbooru',
      });
      await openByKey(pfp);
      const box = pfp.$('input[name=latest]');
      assert.equal(box.closest('label').hidden, false);
      assert.equal(box.closest('label').textContent, 'Open the latest page');
      assert.equal(box.checked, true);
      assert.equal(pfp.$('.pfp-url-text').textContent,
          '/forum_topics/7?page=last');
      dialogButton(pfp, 'Save').click();
      await waitFor(() => pfp.$('#pfp-dialog') === null);
      const [record] = await storedRecords(pfp);
      assert.equal(record.url, `${SITE}/forum_topics/7?page=last`);
    });

test('unticking the latest-page box keeps the page being viewed',
    async () => {
      const pfp = await ready({
        url: `${SITE}/forum_topics/7?page=3`, title: 'Topic | Danbooru',
      });
      await openByKey(pfp);
      const box = pfp.$('input[name=latest]');
      box.checked = false;
      box.dispatchEvent(new pfp.window.Event('change', {bubbles: true}));
      assert.equal(pfp.$('.pfp-url-text').textContent,
          '/forum_topics/7?page=3');
      await waitFor(() => !dialogButton(pfp, 'Save').disabled);
      dialogButton(pfp, 'Save').click();
      await waitFor(() => pfp.$('#pfp-dialog') === null);
      const [record] = await storedRecords(pfp);
      assert.equal(record.url, `${SITE}/forum_topics/7?page=3`);
    });

test('a report running to today saves with the latest end date',
    async () => {
      const pfp = await ready({
        url: `${SITE}/reports/posts?search[from]=2026-01-01` +
            '&search[to]=2099-01-01',
        title: 'Post Report | Danbooru',
      });
      await openByKey(pfp);
      const box = pfp.$('input[name=latest]');
      assert.equal(box.closest('label').hidden, false);
      assert.equal(box.closest('label').textContent,
          'End on the latest date');
      assert.equal(box.checked, true);
      dialogButton(pfp, 'Save').click();
      await waitFor(() => pfp.$('#pfp-dialog') === null);
      const [record] = await storedRecords(pfp);
      const params = new URL(record.url).searchParams;
      assert.equal(params.get('search[to]'), 'latest');
      assert.equal(params.get('search[from]'), '2026-01-01');
    });

test('other pages do not offer the latest box', async () => {
  const pfp = await ready();
  await openByKey(pfp);
  assert.equal(pfp.$('input[name=latest]').closest('label').hidden, true);
});

test('a double click on the save button saves without the dialog',
    async () => {
      const pfp = await ready();
      const button = pfp.$(SAVE_BUTTON);
      pointer(pfp, 'pointerdown', button, {pointerType: 'mouse'});
      click(pfp, button, 1);
      click(pfp, button, 2);
      await waitFor(() => isSaved(pfp));
      assert.equal(pfp.$('#pfp-dialog'), null);
      const [record] = await storedRecords(pfp);
      assert.equal(record.url, PAGE_URL);
      assert.equal(record.title, 'touhou');
      assert.equal(toastText(pfp), 'Saved to Favorite Pages.');
      assert.ok(button.classList.contains('pfp-quick-saved'));
    });

test('a single mouse click opens the dialog once the wait is over',
    async () => {
      const pfp = await ready();
      const button = pfp.$(SAVE_BUTTON);
      pointer(pfp, 'pointerdown', button, {pointerType: 'mouse'});
      click(pfp, button, 1);
      assert.equal(pfp.$('#pfp-dialog'), null);
      await waitFor(() => pfp.$('#pfp-dialog') !== null);
      assert.deepEqual(await storedRecords(pfp), []);
    });

test('a slow double click leaves the dialog it opened open', async () => {
  // The second click lands on the backdrop of the dialog the first one
  // opened (final review R21): it does not close it.
  const pfp = await ready();
  const button = pfp.$(SAVE_BUTTON);
  pointer(pfp, 'pointerdown', button, {pointerType: 'mouse'});
  click(pfp, button, 1);
  await waitFor(() => pfp.$('#pfp-dialog') !== null);
  const backdrop = () => {
    const overlay = pfp.$('#pfp-dialog');
    pointer(pfp, 'pointerdown', overlay, {pointerType: 'mouse'});
    click(pfp, overlay, 2);
  };
  backdrop();
  assert.notEqual(pfp.$('#pfp-dialog'), null);
  // Later, a press on the backdrop closes it as before.
  await new Promise((resolve) =>
    setTimeout(resolve, pfp.probe('BACKDROP_GRACE_MS')));
  backdrop();
  assert.equal(pfp.$('#pfp-dialog'), null);
  assert.deepEqual(await storedRecords(pfp), []);
});

test('a long touch on a phone saves without the dialog', async () => {
  const pfp = await ready({phone: true});
  const button = pfp.$(SAVE_BUTTON);
  pointer(pfp, 'pointerdown', button,
      {pointerType: 'touch', clientX: 5, clientY: 5});
  assert.ok(button.classList.contains('pfp-pressing'));
  await waitFor(() => isSaved(pfp), 3000);
  assert.equal(pfp.$('#pfp-dialog'), null);
  const [record] = await storedRecords(pfp);
  assert.equal(record.url, PAGE_URL);
  // The release after the hold is not a tap.
  pointer(pfp, 'pointerup', button, {pointerType: 'touch'});
  click(pfp, button, 1);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(pfp.$('#pfp-dialog'), null);
});

test('Esc and Cancel close the dialog without saving', async () => {
  const pfp = await ready();
  await openByKey(pfp);
  const event = press(pfp, 'Escape', {target: pfp.$('input[name=title]')});
  assert.equal(event.defaultPrevented, true);
  assert.equal(pfp.$('#pfp-dialog'), null);
  await openByKey(pfp);
  dialogButton(pfp, 'Cancel').click();
  assert.equal(pfp.$('#pfp-dialog'), null);
  assert.deepEqual(await storedRecords(pfp), []);
  assert.equal(isSaved(pfp), false);
});

test('keys pressed in the open dialog do not reach the page', async () => {
  const pfp = await ready();
  await openByKey(pfp);
  let reached = 0;
  pfp.document.addEventListener('keydown', () => reached++);
  const form = pfp.$('#pfp-dialog form');
  press(pfp, 'KeyB', {shiftKey: true, target: form});
  press(pfp, 'KeyL', {shiftKey: true, target: form});
  // Aimed at the page behind it, they do not reach it either (final
  // review R44: a key meant for the memo could turn the page).
  press(pfp, 'KeyB', {shiftKey: true, target: pfp.document.body});
  press(pfp, 'KeyD', {target: pfp.document.body});
  assert.equal(pfp.$$('.pfp-overlay').length, 1);
  assert.equal(pfp.$$('#pfp-dialog').length, 1);
  assert.equal(reached, 0);
});

test('the button re-reads storage after a bfcache restore', async () => {
  const indexedDB = await seededDatabase([{url: PAGE_URL, title: 'T'}]);
  const first = await ready({indexedDB});
  await waitFor(() => isSaved(first));
  const [record] = await storedRecords(first);
  const second = await ready({indexedDB});
  await second.probe('deletePage')(1, record.id);

  first.window.dispatchEvent(new first.window.PageTransitionEvent(
      'pageshow', {persisted: false}));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.ok(isSaved(first), 'a normal pageshow reads nothing');

  first.window.dispatchEvent(new first.window.PageTransitionEvent(
      'pageshow', {persisted: true}));
  await waitFor(() => !isSaved(first));
});

test('notifyPagesChanged refreshes the saved state', async () => {
  const pfp = await ready();
  assert.equal(isSaved(pfp), false);
  const other = await ready({indexedDB: pfp.window.indexedDB});
  await other.probe('savePage')(1, {url: PAGE_URL, title: 'T'});
  pfp.probe('notifyPagesChanged')();
  await waitFor(() => isSaved(pfp));
});

test('on a JSON document Shift+B explains and adds no navbar UI',
    async () => {
      const pfp = await ready({
        url: `${SITE}/posts.json?tags=touhou`,
        contentType: 'application/json',
        body: '',
      });
      const event = press(pfp, 'KeyB', {shiftKey: true});
      assert.equal(event.defaultPrevented, true);
      assert.equal(toastText(pfp),
          'Open Favorite Pages and use New to save API addresses.');
      assert.equal(pfp.$('.pfp-nav-item'), null);
      assert.equal(pfp.$('#pfp-dialog'), null);
      assert.deepEqual(await storedRecords(pfp), []);
    });

test('one account\'s save is not seen by another on the same browser',
    async () => {
      const first = await ready();
      await openByKey(first);
      dialogButton(first, 'Save').click();
      await waitFor(() => isSaved(first));

      const second = await ready({
        indexedDB: first.window.indexedDB, userId: 2, userName: 'other',
      });
      assert.equal(isSaved(second), false);
      await openByKey(second);
      assert.equal(second.$('#pfp-dialog-heading').textContent,
          'Save to Favorite Pages');
      dialogButton(second, 'Save').click();
      await waitFor(() => second.$('#pfp-dialog') === null && isSaved(second));

      const mine = plain(await storedRecords(first, 1));
      const theirs = plain(await storedRecords(second, 2));
      assert.equal(mine.length, 1);
      assert.equal(theirs.length, 1);
      assert.notEqual(mine[0].id, theirs[0].id);
      assert.equal(mine[0].userId, 1);
      assert.equal(theirs[0].userId, 2);
    });
