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

test('a denied page is denied however Rails would still route to it', () => {
  // Rails squeezes doubled slashes, drops trailing ones and reads a final
  // extension as the format (Danbooru 03c4210, final review R13).
  const cases = [
    ['/login.html', 'auth'],
    [`${SITE}//login`, 'auth'],
    // Without the site, // starts another host.
    ['//login', 'external'],
    ['/login/', 'auth'],
    ['/settings/', 'form'],
    ['/settings.html', 'form'],
    ['/settings.html/', 'form'],
    ['/users/1/api_keys.html', 'account'],
    ['/users//1/api_keys/', 'account'],
    ['/api_keys.html', 'account'],
    ['/users/deactivate/', 'account'],
    ['/users/1/deactivate.html', 'account'],
    ['/posts/5/edit.html', 'form'],
    ['/forum_topics/new/', 'form'],
    ['/password_reset.html', 'token'],
    ['/favorite_pages.html', 'self'],
    // Pre-release check P11: Rails reads `1abc` as the id 1 and `x-y` as
    // the format, and these two redirect to denied pages.
    ['/users/1abc/api_keys', 'account'],
    ['/users/me/password/edit', 'account'],
    ['/users/1abc/deactivate', 'account'],
    ['/logout.x-y', 'auth'],
    ['/password_reset.x-y', 'token'],
    ['/password_reset.x_y', 'token'],
    ['/.well-known/change-password', 'account'],
    ['/maintenance/user/deletion', 'account'],
  ];
  for (const [input, reason] of cases) {
    assert.deepEqual(sanitize(input), {ok: false, reason}, input);
  }
  // The two kept forms stay savable in any of these forms, and an accepted
  // URL keeps the path it was given.
  for (const input of ['/uploads/new.html', '/uploads/new/', '/dmails/new']) {
    assert.deepEqual(sanitize(input), {ok: true, url: `${SITE}${input}`}, input);
  }
  assert.deepEqual(probe('routedPath')('//posts//1.json/'), '/posts/1');
  assert.deepEqual(probe('routedPath')('/'), '/');
  assert.deepEqual(probe('routedPath')('//'), '/');
});

test('secrets carried in a link are dropped from it', () => {
  // Each one is a key to something on Danbooru (03c4210): a message's
  // permanent read link, an upgrade code, an unsubscribe signature.
  const cases = [
    ['/dmails/12?key=secret', `${SITE}/dmails/12`],
    ['/redeem?code=abcd1234', `${SITE}/redeem`],
    ['/maintenance/user/email_notification?user_id=1&sig=x',
      `${SITE}/maintenance/user/email_notification?user_id=1`],
    ['/posts?tags=a&key=1&code=2&sig=3', `${SITE}/posts?tags=a`],
  ];
  for (const [input, url] of cases) {
    assert.deepEqual(sanitize(input), {ok: true, url}, input);
  }
});

test('a refusal never carries a url, an acceptance never a reason', () => {
  for (const input of ['/posts', '/login', 'https://example.com/']) {
    const result = sanitize(input);
    assert.equal('url' in result, result.ok);
    assert.equal('reason' in result, !result.ok);
  }
});
