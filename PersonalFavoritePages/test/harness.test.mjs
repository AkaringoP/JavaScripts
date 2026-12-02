import {test} from 'node:test';
import assert from 'node:assert/strict';
import {instrumentedSource, loadScript} from './harness.mjs';

test('the probe goes in exactly once, before the document-start code', () => {
  // A Windows checkout (core.autocrlf) has CRLF line ends.
  const source = instrumentedSource().replace(/\r\n/g, '\n');
  const probe = source.indexOf('window.pfpProbe');
  assert.ok(probe > 0);
  assert.equal(source.indexOf('window.pfpProbe', probe + 1), -1);
  assert.ok(probe < source.indexOf('retitleListPage();\n  }\n  openLatest'));
});

test('the script loads and the probe reaches its scope', () => {
  const {probe} = loadScript();
  assert.equal(typeof probe('makeElement'), 'function');
  assert.equal(probe('LIST_PATH'), '/favorite_pages');
});

test('the logged-in account comes from the body attributes', () => {
  assert.deepEqual({...loadScript({userId: 42, userName: 'noa'})
      .probe('getCurrentUser()')}, {id: 42, name: 'noa'});
  assert.equal(loadScript({userId: null}).probe('getCurrentUser()'), null);
});
