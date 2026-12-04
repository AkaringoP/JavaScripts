/**
 * Tag memo flags (A2.1): the pure rules — splitting the tag box, the tag
 * a saved page is about, labels, order and matching. Danbooru's rules
 * follow danbooru/danbooru 8980b0a, the code danbooru.donmai.us ran on
 * 2026-12-03 (post_edit.rb PostEdit, tag_category.rb; routes.rb as of
 * bbd9f40); the grouping cases are GroupingTags' own parser tests
 * (GroupingTags/test/parser.test.ts).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadScript, plain} from './harness.mjs';

const {probe} = loadScript();
const split = (text) => plain(probe('splitTagInput')(text));
const tagOf = (path) =>
  plain(probe('tagFromSavedUrl')(`https://danbooru.donmai.us${path}`));

test('the tag box: words, lower case, each once', () => {
  assert.deepEqual(split(''), []);
  assert.deepEqual(split('  \n '), []);
  assert.deepEqual(split('1girl  Solo\nsmile\tsolo 1GIRL '),
      ['1girl', 'solo', 'smile']);
});

test('a leading - is dropped, so a tag being removed keeps its memo', () => {
  assert.deepEqual(split('-solo smile -'), ['solo', 'smile']);
});

test('-char:tag removes tag, so it keeps its memo too (6b167f9)', () => {
  assert.deepEqual(
      split('-char:Chen -ch:reimu -co:touhou -Artist:bkub -gen:smile'),
      ['chen', 'reimu', 'touhou', 'bkub', 'smile']);
  assert.deepEqual(split('-rating:s -source:x -re:zero'),
      ['rating:s', 'source:x', 're:zero'],
      'any other prefix stays part of the tag');
  assert.deepEqual(split('-art: solo'), ['art:', 'solo'],
      'nothing after the colon: the word is the tag');
});

test('metatags are not tags; any other colon is part of the tag', () => {
  assert.deepEqual(
      split('rating:g parent:123 -parent:5 source:https://x.test/a ' +
            'status:pending pool:7 -pool:7 newpool:abc fav:me -fav:me ' +
            'favgroup:1 -favgroup:1 newfavgroup:x child:9 -child:9 ' +
            'upvote:self downvote:self -upvote:self -downvote:self ' +
            'disapproved:poor -status:deleted re:zero solo'),
      ['re:zero', 'solo']);
  assert.deepEqual(split('Rating:S RE:Zero'), ['re:zero'],
      'metatag names in any case');
  assert.deepEqual(split(':) :d'), [':)', ':d'], 'emoticon tags stay');
  assert.deepEqual(split('\u017Fource:x \uFF52ating:g'),
      ['\u017Fource:x', '\uFF52ating:g'],
      'metatag names are ASCII only (033dba8)');
});

test('every category prefix adds its tag, ch: and co: too (c48ecc8)',
    () => {
      assert.deepEqual(
          split('art:bkub artist:Kantoku copy:touhou copyright:x ' +
                'char:reimu character:y gen:smile general:z meta:highres'),
          ['bkub', 'kantoku', 'touhou', 'x', 'reimu', 'y', 'smile', 'z',
            'highres']);
      assert.deepEqual(split('ch:Chen co:touhou_project solo'),
          ['chen', 'touhou_project', 'solo']);
      assert.deepEqual(split('art: solo'), ['solo'],
          'nothing after the colon');
      assert.deepEqual(split('char:"Hatsune Miku" art:a\\ b'),
          ['hatsune_miku', 'a_b'], 'spaces in the value become _');
    });

test('a quoted or escaped metatag value spans words', () => {
  assert.deepEqual(split('newpool:"my long pool" solo'), ['solo']);
  assert.deepEqual(split("source:'a b c' smile"), ['smile']);
  assert.deepEqual(split('source:a\\ b smile'), ['smile']);
  assert.deepEqual(split('source:"a" smile'), ['smile'], 'closed at once');
  assert.deepEqual(split('source:"a\\\\" smile'), ['smile'],
      'a value can end in a backslash (ba568c0)');
  assert.deepEqual(split('source:"a\\" b" smile'), ['smile'],
      'an escaped quote does not close it');
  assert.deepEqual(split('source:a\\\\ b smile'), ['smile'],
      'unquoted, a backslash before a space always escapes it');
  assert.deepEqual(split('source:"a"Solo'), ['solo'],
      'the next term starts right after the closing quote');
  assert.deepEqual(split('newpool:"never closed smile'),
      ['newpool:"never', 'closed', 'smile'],
      'an unclosed quote is no metatag: each word is a tag (6b167f9)');
});

test('GroupingTags syntax, read as GroupingTags reads it', () => {
  // [input, tags]: GroupingTags' parser cases, flattened groups first.
  const cases = [
    ['Group[ tag1 tag2 ]', ['tag1', 'tag2']],
    ['Group[ tag[1] tag2 ]', ['tag[1]', 'tag2']],
    ['loose1 Group[ tag1 ] loose2', ['tag1', 'loose1', 'loose2']],
    ['tag[3] Group[ tag4 ]', ['3', 'tag4']],
    ['G1[ t1 ] G2[ t2 ]', ['t1', 't2']],
    [':[ tag ]', [':[', 'tag', ']']],
    ['abc\\[n]', ['abc[n]']],
    ['Group[ tag\\[1\\] ]', ['tag[1]']],
    ['abc[ tag1 tag2 ] def\\[n] tag3', ['tag1', 'tag2', 'def[n]', 'tag3']],
  ];
  for (const [input, tags] of cases) {
    assert.deepEqual(split(input), tags, input);
  }
  assert.deepEqual(split('Outfit[ Dress art:bkub ] -smile rating:g'),
      ['dress', 'bkub', 'smile'], 'metatags and - inside a group too');
});

test('a tag box full of brackets is read in one pass', () => {
  // Danbooru tags may hold `[` after their first letter, up to 1,250 a
  // post (final review R15: each unclosed `[` was looked for again from
  // the start, seconds on a phone).
  const open = Array.from({length: 1250}, (unused, i) =>
    `tag_${'x'.repeat(40)}${i}[1`).join(' ');
  const nested = `${'a['.repeat(2000)} b ${']'.repeat(1999)}`;
  for (const text of [open, nested, `${open} ${nested}`]) {
    const started = performance.now();
    split(text);
    assert.ok(performance.now() - started < 250,
        `${Math.round(performance.now() - started)} ms`);
  }
  // Read as before: an unclosed `[` is part of its word, a group whose
  // `[` is closed holds its tags.
  assert.deepEqual(split('tag_a[1 tag_b[2]'), ['2', 'tag_a[1']);
  assert.deepEqual(split('x[ y[ z ] w'), ['z', 'x[', 'w']);
});

test('the tag a saved page is about', () => {
  assert.deepEqual(tagOf('/wiki_pages/hatsune_miku'),
      {kind: 'wiki', tag: 'hatsune_miku'});
  assert.deepEqual(tagOf('/wiki_pages/Hatsune%20Miku'),
      {kind: 'wiki', tag: 'hatsune_miku'}, 'decoded, lower case, _');
  assert.deepEqual(tagOf('/wiki_pages/re%3Azero?version=2'),
      {kind: 'wiki', tag: 're:zero'}, 'query ignored');
  assert.deepEqual(tagOf('/wiki_pages/.hack%2F%2F'),
      {kind: 'wiki', tag: '.hack//'});
  assert.deepEqual(tagOf('/artists/123'), {kind: 'artist', id: 123});
  // A tag of digits: Danbooru links its wiki as ~300 (final review R29).
  assert.deepEqual(tagOf('/wiki_pages/~300'), {kind: 'wiki', tag: '300'});
  for (const path of ['/wiki_pages/123', '/wiki_pages/touhou.json',
    '/wiki_pages/touhou.xml', '/artists/123.json', '/artists',
    '/wiki_pages', '/wiki_pages/a/edit', '/posts?tags=touhou',
    '/pools/5', '/artists/abc', '/wiki_pages/%E0%A4%A']) {
    assert.equal(tagOf(path), null, path);
  }
  assert.equal(plain(probe('tagFromSavedUrl')('not a url')), null);
});

test('flag labels: up to four characters, else four and …', () => {
  const label = probe('flagLabel');
  assert.equal(label('solo'), 'solo');
  assert.equal(label('ab'), 'ab');
  assert.equal(label('smile'), 'smil…');
  assert.equal(label('hatsune_miku'), 'hats…');
  assert.equal(label('初音ミク'), '初音ミク');
  assert.equal(label('初音ミクさん'), '初音ミク…');
  assert.equal(label('😀😀😀😀😀'), '😀😀😀😀…', 'emoji are not cut');
  assert.equal(label('hatsune_x'), label('hatsune_y'),
      'two tags may share a label');
});

test('flag order: artist, copyright, character, general, unknown, meta',
    () => {
      const C = plain(probe('TAG_CATEGORY'));
      const flags = [
        {tag: 'highres', category: C.meta},
        {tag: 'smile', category: C.general},
        {tag: 'pending', category: null},
        {tag: 'reimu', category: C.character},
        {tag: 'touhou', category: C.copyright},
        {tag: 'zun', category: C.artist},
        {tag: 'bkub', category: C.artist},
        {tag: 'blush', category: C.general},
        {tag: 'absurdres', category: C.meta},
      ];
      const sorted = plain(probe('sortFlags')(flags)).map((f) => f.tag);
      assert.deepEqual(sorted, ['bkub', 'zun', 'touhou', 'reimu', 'blush',
        'smile', 'pending', 'absurdres', 'highres']);
      assert.equal(flags[0].tag, 'highres', 'the input is left as it was');
    });

test('matching: one entry per tag with every memo saved for it', () => {
  const index = new Map([
    ['bkub', [{memo: 'artist page'}, {memo: 'wiki page'}]],
    ['touhou', [{memo: 'series'}]],
    ['empty', []],
  ]);
  const flags = plain(probe('matchMemos')(['solo', 'bkub', 'touhou',
    'empty'], index));
  assert.deepEqual(flags, [
    {tag: 'bkub', memos: [{memo: 'artist page'}, {memo: 'wiki page'}]},
    {tag: 'touhou', memos: [{memo: 'series'}]},
  ]);
});
