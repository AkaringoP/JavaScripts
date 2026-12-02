import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadScript} from './harness.mjs';

const {probe} = loadScript();
const fileName = probe('exportFileName');
const today = probe('localDate(0)').replace(/-/g, '');

/**
 * @param {string} name
 * @return {string} The account part of the file name.
 */
const accountPart = (name) => fileName({name}, 'sync')
    .replace(/^danbooru-favorite-pages-/, '')
    .replace(new RegExp(`-${today}\\.json$`), '');

test('the file name carries the account, the date and the kind', () => {
  assert.equal(fileName({name: 'AkaringoP'}, 'sync'),
      `danbooru-favorite-pages-AkaringoP-${today}.json`);
  assert.equal(fileName({name: 'AkaringoP'}, 'share'),
      `danbooru-favorite-pages-AkaringoP-${today}-share.json`);
});

test('letters and digits of any script stay', () => {
  assert.equal(accountPart('노아'), '노아');
  assert.equal(accountPart('あかりんご'), 'あかりんご');
  assert.equal(accountPart('名前123'), '名前123');
  assert.equal(accountPart('user_name-2'), 'user_name-2');
  // A decomposed letter keeps its combining mark.
  assert.equal(accountPart('café'), 'café');
});

test('everything else becomes one underscore per run', () => {
  assert.equal(accountPart('a.b c'), 'a_b_c');
  assert.equal(accountPart('a\\/:*?"<>|b'), 'a_b');
  assert.equal(accountPart('노아 (테스트)'), '노아_테스트_');
  assert.equal(accountPart('line\nbreak‮'), 'line_break_');
});

test('a name with nothing left falls back to "user"', () => {
  assert.equal(accountPart(''), 'user');
});
