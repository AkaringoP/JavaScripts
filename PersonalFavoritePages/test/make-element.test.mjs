import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadScript} from './harness.mjs';

const {window, probe} = loadScript();
const makeElement = probe('makeElement');

test('makeElement returns the element the tag names', () => {
  assert.ok(makeElement('input') instanceof window.HTMLInputElement);
  assert.ok(makeElement('button') instanceof window.HTMLButtonElement);
  assert.ok(makeElement('label') instanceof window.HTMLLabelElement);
});

test('text goes in as text, never as markup', () => {
  const memo = '<img src=x onerror="alert(1)"><b>bold</b>';
  const node = makeElement('p', {text: memo});
  assert.equal(node.textContent, memo);
  assert.equal(node.children.length, 0);
});

test('props: class and attributes, true / false / null', () => {
  const node = makeElement('button', {
    'className': 'a b',
    'type': 'button',
    'aria-expanded': false,
    'disabled': true,
    'title': null,
    'data-n': 3,
  });
  assert.equal(node.className, 'a b');
  assert.equal(node.getAttribute('type'), 'button');
  assert.equal(node.hasAttribute('aria-expanded'), false);
  assert.equal(node.getAttribute('disabled'), '');
  assert.equal(node.hasAttribute('title'), false);
  assert.equal(node.getAttribute('data-n'), '3');
});

test('on<event> props become listeners', () => {
  let clicks = 0;
  const node = makeElement('button', {onclick: () => clicks++});
  node.click();
  assert.equal(clicks, 1);
  assert.equal(node.hasAttribute('onclick'), false);
});

test('children: strings become text, null entries are skipped', () => {
  const node = makeElement('div', {}, [
    'a', null, makeElement('span', {text: 'b'}), undefined, '<i>c</i>',
  ]);
  assert.equal(node.textContent, 'ab<i>c</i>');
  assert.equal(node.children.length, 1);
});

test('makeField wraps its controls with a label span', () => {
  const field = probe('makeField')('label', 'Title', makeElement('input'));
  assert.ok(field instanceof window.HTMLLabelElement);
  assert.equal(field.className, 'pfp-field');
  assert.equal(field.querySelector('.pfp-field-label').textContent, 'Title');
  assert.ok(field.querySelector('input'));
});
