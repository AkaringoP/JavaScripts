import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadScript, plain} from './harness.mjs';

const {probe} = loadScript();
const sanitize = (input) => plain(probe('sanitizeUrl')(input));
const SITE = 'https://danbooru.donmai.us';

test('accepted URLs come back in one canonical form', () => {
  const cases = [
    ['/posts?tags=touhou', `${SITE}/posts?tags=touhou`],
    [`${SITE}/posts?tags=touhou`, `${SITE}/posts?tags=touhou`],
    ['http://danbooru.donmai.us/pools/1', `${SITE}/pools/1`],
    // Stripped parameters (Resolved 26) and the post-detail search.
    ['/posts?tags=a&commit=Search&z=1', `${SITE}/posts?tags=a`],
    ['/posts?tags=a&api_key=x&login=y', `${SITE}/posts?tags=a`],
    ['/posts/123?q=touhou', `${SITE}/posts/123`],
    // Empty search[...] dropped, hash and credentials cleared.
    ['/forum_topics?search[title]=&search[id]=5#top',
      `${SITE}/forum_topics?search%5Bid%5D=5`],
    // One path for an encoded and a plain colon.
    ['/wiki_pages/help%3Ahome', `${SITE}/wiki_pages/help:home`],
    // The two form pages kept as tools.
    ['/uploads/new?url=x', `${SITE}/uploads/new?url=x`],
    ['/dmails/new', `${SITE}/dmails/new`],
  ];
  for (const [input, url] of cases) {
    assert.deepEqual(sanitize(input), {ok: true, url}, input);
  }
});

test('refused URLs give a reason with a message', () => {
  const messages = probe('REJECT_MESSAGES');
  const cases = [
    ['', 'invalid'],
    [null, 'invalid'],
    ['http://[', 'invalid'],
    ['https://example.com/posts', 'external'],
    ['http://danbooru.donmai.us.evil.test/', 'external'],
    ['blob:https://danbooru.donmai.us/1234', 'external'],
    ['/users/1?email_verification_key=k', 'token'],
    ['/password_reset/edit', 'token'],
    ['/login', 'auth'],
    ['/session/new', 'auth'],
    ['/users/5/api_keys', 'account'],
    ['/users/5/password/edit', 'account'],
    ['/users/deactivate', 'account'],
    ['/posts/5/edit', 'form'],
    ['/forum_topics/new', 'form'],
    ['/settings', 'form'],
    ['/favorite_pages', 'self'],
    ['/favorite_pages/', 'self'],
    ['/login.json', 'auth'],
  ];
  for (const [input, reason] of cases) {
    const result = sanitize(input);
    assert.deepEqual(result, {ok: false, reason}, String(input));
    assert.equal(typeof messages[reason], 'string');
  }
});

test('a refusal never carries a url, an acceptance never a reason', () => {
  for (const input of ['/posts', '/login', 'https://example.com/']) {
    const result = sanitize(input);
    assert.equal('url' in result, result.ok);
    assert.equal('reason' in result, !result.ok);
  }
});
