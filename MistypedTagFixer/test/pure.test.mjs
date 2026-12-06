/**
 * @fileoverview Tests of the script's pure functions: reading the tag
 * box, replacing typos and the dictionary. Run with
 * `node --test "MistypedTagFixer/test/*.test.mjs"` from the repository root.
 */

import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {describe, test} from 'node:test';

const require = createRequire(import.meta.url);
const mtf = require('../MistypedTagFixer.user.js');

/**
 * @param {!Object<string, string>} pairs typo → correct tag.
 * @return {!Object<string, {to: string}>}
 */
function typosOf(pairs) {
  const typos = Object.create(null);
  for (const [typo, to] of Object.entries(pairs)) {
    typos[typo] = {to, addedAt: 1, uses: 0, lastUsedAt: 0};
  }
  return typos;
}

/**
 * @param {string} text
 * @return {!Array<string>} Each term as `kind:name`.
 */
function kinds(text) {
  return mtf.scanTerms(text).map(term => `${term.kind}=${term.name}`);
}

/** @return {!Storage} A stand-in for localStorage. */
function fakeStorage() {
  const items = new Map();
  return {
    getItem: key => items.has(key) ? items.get(key) : null,
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: key => items.delete(key),
  };
}

describe('scanTerms', () => {
  test('splits plain tags on any whitespace', () => {
    assert.deepEqual(
        kinds(' 1girl  long_hair\nsolo\t'),
        ['tag=1girl', 'tag=long_hair', 'tag=solo']);
  });

  test('gives each term its place in the text', () => {
    const text = 'a  bb\nccc';
    assert.deepEqual(
        mtf.scanTerms(text).map(term => text.slice(term.start, term.end)),
        ['a', 'bb', 'ccc']);
  });

  test('lower-cases tag names', () => {
    assert.deepEqual(kinds('Long_Hair'), ['tag=long_hair']);
  });

  test('reads a leading - as a removal', () => {
    assert.deepEqual(kinds('-solo'), ['removal=solo']);
  });

  test('reads -char:x as the removal of x', () => {
    assert.deepEqual(kinds('-char:Chen -co:touhou'),
        ['removal=chen', 'removal=touhou']);
  });

  test('keeps a lone - as a tag', () => {
    assert.deepEqual(kinds('-'), ['tag=-']);
  });

  test('reads every category prefix', () => {
    assert.deepEqual(
        kinds('ch:a co:b gen:c char:d copy:e art:f meta:g general:h ' +
              'character:i copyright:j artist:k'),
        'abcdefghijk'.split('').map(name => `category=${name}`));
  });

  test('reads a prefix whatever its letter case', () => {
    assert.deepEqual(kinds('CHAR:Chen'), ['category=chen']);
  });

  test('reads a quoted category value as one term', () => {
    assert.deepEqual(kinds('char:"Hakurei Reimu" solo'),
        ['category=hakurei_reimu', 'tag=solo']);
  });

  test('starts the next term right after a closing quote', () => {
    assert.deepEqual(kinds('source:"a b"solo'),
        ['metatag=source', 'tag=solo']);
  });

  test('reads other edit metatags as metatags', () => {
    assert.deepEqual(
        kinds('rating:s parent:123 -pool:5 source:https://example.com/a'),
        ['metatag=rating', 'metatag=parent', 'metatag=-pool',
          'metatag=source']);
  });

  test('skips a quoted metatag value whole', () => {
    assert.deepEqual(
        kinds('source:"long hari \\" x" long_hair'),
        ['metatag=source', 'tag=long_hair']);
  });

  test('keeps an escaped space in an unquoted value', () => {
    assert.deepEqual(kinds('newpool:my\\ pool solo'),
        ['metatag=newpool', 'tag=solo']);
  });

  test('reads a colon that is no metatag as part of the tag', () => {
    assert.deepEqual(kinds('re:zero 16:9 :d'),
        ['tag=re:zero', 'tag=16:9', 'tag=:d']);
  });

  test('reads a search-only metatag as a tag, as Danbooru does', () => {
    assert.deepEqual(kinds('score:5'), ['tag=score:5']);
  });

  test('reads a metatag with an unclosed quote as a tag', () => {
    assert.deepEqual(kinds('pool:"foo bar'), ['tag=pool:"foo', 'tag=bar']);
  });

  test('reads -rating:s as a removal, not a metatag', () => {
    assert.deepEqual(kinds('-rating:s'), ['removal=rating:s']);
  });

  test('leaves GroupingTags group names and brackets out', () => {
    assert.deepEqual(
        kinds('1girl hair[ long_hair blue_hair ] solo'),
        ['tag=1girl', 'tag=long_hair', 'tag=blue_hair', 'tag=solo']);
  });

  test('reads tags that touch the brackets', () => {
    const text = 'hair[long_hair blue_hair]';
    const terms = mtf.scanTerms(text);
    assert.deepEqual(
        terms.map(term => text.slice(term.start, term.end)),
        ['long_hair', 'blue_hair']);
  });

  test('takes a group name with spaces before the bracket', () => {
    assert.deepEqual(kinds('hair  [ long_hair ]'), ['tag=long_hair']);
  });

  test('keeps the brackets of an inner group as text', () => {
    assert.deepEqual(kinds('g[ a[b] c ]'),
        ['tag=a[b]', 'tag=c']);
  });

  test('keeps escaped brackets as part of a tag', () => {
    assert.deepEqual(kinds('g[ foo\\[bar\\] baz ]'),
        ['tag=foo[bar]', 'tag=baz']);
  });

  test('keeps a bracket with no group name as text', () => {
    assert.deepEqual(kinds('[foo] bar'), ['tag=[foo]', 'tag=bar']);
  });

  test('keeps an unclosed bracket as text', () => {
    assert.deepEqual(kinds('g[ a b'), ['tag=g[', 'tag=a', 'tag=b']);
  });

  test('reads nothing from empty input', () => {
    assert.deepEqual(mtf.scanTerms(''), []);
    assert.deepEqual(mtf.scanTerms(null), []);
    assert.deepEqual(mtf.scanTerms(undefined), []);
  });

  test('reads a long box with many brackets quickly', () => {
    const text = 'g[ a ] '.repeat(20000) + '[ '.repeat(20000);
    const started = Date.now();
    mtf.scanTerms(text);
    assert.ok(Date.now() - started < 2000);
  });
});

describe('explicitNames', () => {
  test('lists the tags added with a category prefix', () => {
    assert.deepEqual(
        mtf.explicitNames('1girl char:Chen gen:new_tag -art:bkub rating:s'),
        ['chen', 'new_tag']);
  });

  test('lists each name once and no empty name', () => {
    assert.deepEqual(mtf.explicitNames('char:a ch:a gen:'), ['a']);
  });
});

describe('replaceTypos', () => {
  const typos = typosOf({logn_hair: 'long_hair', bleu_eyes: 'blue_eyes'});

  test('replaces a typo and keeps everything else as typed', () => {
    assert.deepEqual(
        mtf.replaceTypos(' 1girl  logn_hair\nsolo ', typos),
        {text: ' 1girl  long_hair\nsolo ', used: ['logn_hair']});
  });

  test('replaces every occurrence and reports each typo once', () => {
    assert.deepEqual(
        mtf.replaceTypos('logn_hair bleu_eyes logn_hair', typos),
        {text: 'long_hair blue_eyes long_hair',
          used: ['logn_hair', 'bleu_eyes']});
  });

  test('matches whatever the letter case', () => {
    assert.equal(mtf.replaceTypos('Logn_Hair', typos).text, 'long_hair');
  });

  test('changes nothing when no typo is there', () => {
    const text = '1girl long_hair  solo';
    assert.deepEqual(mtf.replaceTypos(text, typos), {text, used: []});
  });

  test('leaves a removal alone', () => {
    const text = '-logn_hair -gen:logn_hair';
    assert.deepEqual(mtf.replaceTypos(text, typos), {text, used: []});
  });

  test('leaves a category-prefixed tag alone', () => {
    const text = 'gen:logn_hair char:"logn_hair"';
    assert.deepEqual(mtf.replaceTypos(text, typos), {text, used: []});
  });

  test('leaves metatag values alone', () => {
    const text = 'source:logn_hair newpool:"logn_hair bleu_eyes"';
    assert.deepEqual(mtf.replaceTypos(text, typos), {text, used: []});
  });

  test('does not match inside a longer tag', () => {
    const text = 'very_logn_hair logn_hair_ornament';
    assert.deepEqual(mtf.replaceTypos(text, typos), {text, used: []});
  });

  test('replaces inside a GroupingTags group, keeping the group', () => {
    assert.equal(
        mtf.replaceTypos('hair[ logn_hair blue_hair ] solo', typos).text,
        'hair[ long_hair blue_hair ] solo');
    assert.equal(
        mtf.replaceTypos('hair[logn_hair]', typos).text,
        'hair[long_hair]');
  });

  test('never replaces a group name', () => {
    const text = 'logn_hair[ solo ]';
    assert.deepEqual(mtf.replaceTypos(text, typos), {text, used: []});
  });

  test('is idempotent', () => {
    const once = mtf.replaceTypos('logn_hair g[ bleu_eyes ] x', typos).text;
    assert.deepEqual(mtf.replaceTypos(once, typos), {text: once, used: []});
  });

  test('follows a chain to its end', () => {
    const chain = typosOf({a: 'b', b: 'c'});
    assert.equal(mtf.replaceTypos('a b', chain).text, 'c c');
  });

  test('replaces nothing on a chain that goes round', () => {
    const loop = typosOf({a: 'b', b: 'a'});
    assert.deepEqual(mtf.replaceTypos('a b', loop), {text: 'a b', used: []});
  });

  test('takes tags named like Object properties as plain keys', () => {
    assert.deepEqual(
        mtf.replaceTypos('constructor toString __proto__', typos),
        {text: 'constructor toString __proto__', used: []});
    assert.equal(
        mtf.replaceTypos(
            'constructor', typosOf({constructor: 'construction'})).text,
        'construction');
  });

  test('takes an empty box', () => {
    assert.deepEqual(mtf.replaceTypos('', typos), {text: '', used: []});
    assert.deepEqual(mtf.replaceTypos(null, typos), {text: '', used: []});
  });
});

describe('resolveTypo', () => {
  test('gives null for a tag that is no typo', () => {
    assert.equal(mtf.resolveTypo('solo', typosOf({a: 'b'})), null);
  });

  test('gives null past the longest chain', () => {
    const typos = typosOf({a: 'b', b: 'c', c: 'd', d: 'e', e: 'f', f: 'g'});
    assert.equal(mtf.resolveTypo('a', typos), null);
    assert.equal(mtf.resolveTypo('b', typos), 'g');
  });
});

describe('names', () => {
  test('normalizeTagName follows Tag.normalize_name', () => {
    assert.equal(mtf.normalizeTagName('  Long Hair '), 'long_hair');
    assert.equal(mtf.normalizeTagName(null), '');
  });

  test('splitTags splits a Danbooru tag string', () => {
    assert.deepEqual(mtf.splitTags(' 1girl solo  long_hair '),
        ['1girl', 'solo', 'long_hair']);
    assert.deepEqual(mtf.splitTags(undefined), []);
  });

  test('isTagName takes real tag names', () => {
    for (const name of ['long_hair', '1girl', ':d', 're:zero', ';)',
      'fate_(series)', 'a'.repeat(170)]) {
      assert.equal(mtf.isTagName(name), true, name);
    }
  });

  test('isTagName refuses what cannot be a tag', () => {
    for (const name of ['', 'Long_hair', 'long hair', 'a,b', 'a*', '-a',
      '~a', '_a', 'a_', 'a__b', '(a)', '한글', 'a​b', 'a'.repeat(171),
      null, undefined, 5, {}]) {
      assert.equal(mtf.isTagName(name), false, String(name));
    }
  });
});

describe('dictionary', () => {
  test('addTypo stores a pair', () => {
    const dict = mtf.emptyDict();
    assert.equal(mtf.addTypo(dict, 'logn_hair', 'long_hair', 10, 1), '');
    assert.deepEqual(
        {...dict.typos.logn_hair},
        {to: 'long_hair', addedAt: 10, uses: 0, lastUsedAt: 0});
  });

  test('addTypo refuses what is no pair', () => {
    const dict = mtf.emptyDict();
    assert.equal(mtf.addTypo(dict, 'a b', 'c', 1, null), 'invalid');
    assert.equal(mtf.addTypo(dict, 'a', '', 1, null), 'invalid');
    assert.equal(mtf.addTypo(dict, 'a', 'a', 1, null), 'same');
    assert.deepEqual(Object.keys(dict.typos), []);
  });

  test('addTypo refuses a tag with more posts than the limit', () => {
    const dict = mtf.emptyDict();
    assert.equal(
        mtf.addTypo(dict, 'tatara_kogasa', 'kogal', 1,
            mtf.LOW_COUNT_MAX + 1),
        'real-tag');
    assert.equal(
        mtf.addTypo(dict, 'kogla', 'kogal', 1, mtf.LOW_COUNT_MAX), '');
    assert.equal(mtf.addTypo(dict, 'kogall', 'kogal', 1, null), '');
  });

  test('addTypo refuses a pair that would go round', () => {
    const dict = mtf.emptyDict();
    mtf.addTypo(dict, 'a', 'b', 1, null);
    assert.equal(mtf.addTypo(dict, 'b', 'a', 2, null), 'cycle');
    assert.deepEqual(Object.keys(dict.typos), ['a']);
  });

  test('addTypo follows the correct tag when it is a typo too', () => {
    const dict = mtf.emptyDict();
    mtf.addTypo(dict, 'b', 'c', 1, null);
    mtf.addTypo(dict, 'a', 'b', 2, null);
    assert.equal(dict.typos.a.to, 'c');
  });

  test('addTypo points older pairs at the new end', () => {
    const dict = mtf.emptyDict();
    mtf.addTypo(dict, 'a', 'b', 1, null);
    mtf.addTypo(dict, 'b', 'c', 2, null);
    assert.equal(dict.typos.a.to, 'c');
    assert.equal(mtf.replaceTypos('a b', dict.typos).text, 'c c');
  });

  test('addTypo replaces a pair for the same typo', () => {
    const dict = mtf.emptyDict();
    mtf.addTypo(dict, 'a', 'b', 1, null);
    assert.equal(mtf.addTypo(dict, 'a', 'c', 2, null), '');
    assert.equal(dict.typos.a.to, 'c');
  });

  test('addTypo stops ignoring the typo', () => {
    const dict = mtf.emptyDict();
    mtf.ignoreTag(dict, 'a', 1);
    mtf.addTypo(dict, 'a', 'b', 2, null);
    assert.deepEqual(Object.keys(dict.ignored), []);
  });

  test('addTypo refuses a new pair when full, but not a known one', () => {
    const dict = mtf.emptyDict();
    for (let n = 0; n < mtf.MAX_ENTRIES; n++) {
      dict.typos[`t${n}`] = {to: 'x', addedAt: 1, uses: 0, lastUsedAt: 0};
    }
    assert.equal(mtf.addTypo(dict, 'one_more', 'x', 2, null), 'full');
    assert.equal(mtf.addTypo(dict, 't0', 'y', 2, null), '');
  });

  test('addWatch stores a pair even for a large tag', () => {
    const dict = mtf.emptyDict();
    assert.equal(mtf.addWatch(dict, 'tatara_kogasa', 'kogal', 5), '');
    assert.deepEqual({...dict.watches.tatara_kogasa},
        {to: 'kogal', addedAt: 5});
    assert.equal(mtf.addWatch(dict, 'a', 'a', 5), 'same');
    assert.equal(mtf.addWatch(dict, 'A', 'b', 5), 'invalid');
  });

  test('ignoreTag and the removals', () => {
    const dict = mtf.emptyDict();
    assert.equal(mtf.ignoreTag(dict, 'rare_tag', 7), '');
    assert.equal(dict.ignored.rare_tag, 7);
    assert.equal(mtf.ignoreTag(dict, 'bad tag', 7), 'invalid');
    mtf.addTypo(dict, 'a', 'b', 1, null);
    mtf.addWatch(dict, 'c', 'd', 1);
    mtf.unignoreTag(dict, 'rare_tag');
    mtf.removeTypo(dict, 'a');
    mtf.removeWatch(dict, 'c');
    assert.deepEqual(
        JSON.parse(JSON.stringify(dict)),
        {version: 1, typos: {}, watches: {}, ignored: {}, picks: {}});
  });

  test('noteUses counts on the pairs that exist', () => {
    const dict = mtf.emptyDict();
    mtf.addTypo(dict, 'a', 'b', 1, null);
    mtf.noteUses(dict, ['a', 'gone'], 50);
    mtf.noteUses(dict, ['a'], 60);
    assert.equal(dict.typos.a.uses, 2);
    assert.equal(dict.typos.a.lastUsedAt, 60);
  });
});

describe('storage', () => {
  test('a dictionary comes back as it was stored', () => {
    const storage = fakeStorage();
    const dict = mtf.emptyDict();
    mtf.addTypo(dict, 'logn_hair', 'long_hair', 10, 1);
    mtf.addWatch(dict, 'tatara_kogasa', 'kogal', 11);
    mtf.ignoreTag(dict, 'rare_tag', 12);
    assert.equal(mtf.saveDict(storage, dict), true);
    assert.deepEqual(
        JSON.parse(JSON.stringify(mtf.loadDict(storage))),
        JSON.parse(JSON.stringify(dict)));
  });

  test('nothing stored reads as an empty dictionary', () => {
    assert.deepEqual(
        JSON.parse(JSON.stringify(mtf.loadDict(fakeStorage()))),
        {version: 1, typos: {}, watches: {}, ignored: {}, picks: {}});
  });

  test('text that is no JSON reads as an empty dictionary', () => {
    const storage = fakeStorage();
    storage.setItem(mtf.STORAGE_KEY, '{not json');
    assert.deepEqual(Object.keys(mtf.loadDict(storage).typos), []);
  });

  test('storage that throws reads as empty and saves as false', () => {
    const broken = {
      getItem() {
        throw new Error('denied');
      },
      setItem() {
        throw new Error('full');
      },
    };
    assert.deepEqual(Object.keys(mtf.loadDict(broken).typos), []);
    assert.equal(mtf.saveDict(broken, mtf.emptyDict()), false);
  });

  test('sanitizeDict keeps only entries of the right shape', () => {
    const dict = mtf.sanitizeDict({
      version: 9,
      typos: {
        good: {to: 'fine', addedAt: 5, uses: 2, lastUsedAt: 6},
        no_times: {to: 'fine'},
        'bad name': {to: 'fine'},
        bad_to: {to: 'Not A Tag'},
        same: {to: 'same'},
        not_object: 'fine',
        negative: {to: 'fine', addedAt: -1, uses: 1.5, lastUsedAt: 'x'},
      },
      watches: {good: {to: 'fine', addedAt: 3}, bad: {to: 5}},
      ignored: {good: 4, 'bad name': 4, odd_time: 'x'},
      picks: {
        'kog tatara_kogasa': 7,
        'hair long_hair': 'x',
        'no_second_half': 7,
        'three halves here': 7,
        'kog Not_A_Tag': 7,
        'Kog kogal': 7,
      },
      extra: true,
    });
    assert.deepEqual(JSON.parse(JSON.stringify(dict)), {
      version: 1,
      typos: {
        good: {to: 'fine', addedAt: 5, uses: 2, lastUsedAt: 6},
        no_times: {to: 'fine', addedAt: 0, uses: 0, lastUsedAt: 0},
        negative: {to: 'fine', addedAt: 0, uses: 0, lastUsedAt: 0},
      },
      watches: {good: {to: 'fine', addedAt: 3}},
      ignored: {good: 4, odd_time: 0},
      picks: {'kog tatara_kogasa': 7, 'hair long_hair': 0},
    });
  });

  test('sanitizeDict takes anything without throwing', () => {
    for (const raw of [null, undefined, 5, 'x', [], {typos: []},
      {typos: null, watches: 5, ignored: 'x', picks: [1]}]) {
      assert.deepEqual(
          JSON.parse(JSON.stringify(mtf.sanitizeDict(raw))),
          {version: 1, typos: {}, watches: {}, ignored: {}, picks: {}});
    }
  });

  test('sanitizeDict takes a stored __proto__ key as no entry', () => {
    const dict = mtf.sanitizeDict(
        JSON.parse('{"typos": {"__proto__": {"to": "fine"}}}'));
    assert.deepEqual(Object.keys(dict.typos), []);
    assert.equal(Object.getPrototypeOf(dict.typos), null);
  });

  test('sanitizeDict keeps at most the limit of entries', () => {
    const typos = {};
    for (let n = 0; n < mtf.MAX_ENTRIES + 50; n++) {
      typos[`t${n}`] = {to: 'x'};
    }
    assert.equal(
        Object.keys(mtf.sanitizeDict({typos}).typos).length,
        mtf.MAX_ENTRIES);
  });

  test('updateDict keeps what another tab stored meanwhile', () => {
    const storage = fakeStorage();
    mtf.updateDict(storage, dict => mtf.addTypo(dict, 'a', 'b', 1, null));
    // Another tab adds its own pair.
    mtf.updateDict(storage, dict => mtf.addTypo(dict, 'c', 'd', 2, null));
    const {dict, result, saved} =
        mtf.updateDict(storage, dict => mtf.addWatch(dict, 'e', 'f', 3));
    assert.equal(result, '');
    assert.equal(saved, true);
    assert.deepEqual(Object.keys(dict.typos), ['a', 'c']);
    assert.deepEqual(Object.keys(mtf.loadDict(storage).watches), ['e']);
  });
});

describe('pending note', () => {
  test('postIdOfPath reads an edit form\'s action', () => {
    assert.equal(mtf.postIdOfPath('/posts/123'), 123);
    for (const path of ['/posts', '/posts/', '/posts/123/edit',
      '/posts/123.js', '/posts/abc', '/posts/0', '/uploads/5',
      '/posts/99999999999999999999', '']) {
      assert.equal(mtf.postIdOfPath(path), null, path);
    }
  });

  test('makePending notes an edit with its old tags', () => {
    assert.deepEqual(
        mtf.makePending({
          isUpload: false,
          postId: 5,
          oldTagString: '1girl  Solo ',
          text: 'char:chen 1girl',
        }, 77),
        {kind: 'edit', postId: 5, oldTags: ['1girl', 'solo'],
          explicit: ['chen'], picks: [], at: 77});
  });

  test('makePending notes an edit of a post with no tags', () => {
    assert.deepEqual(
        mtf.makePending(
            {isUpload: false, postId: 5, oldTagString: '', text: ''}, 1),
        {kind: 'edit', postId: 5, oldTags: [], explicit: [], picks: [],
          at: 1});
  });

  test('makePending notes an upload whatever else the form has', () => {
    assert.deepEqual(
        mtf.makePending({
          isUpload: true,
          postId: null,
          oldTagString: null,
          text: 'gen:a b',
        }, 3),
        {kind: 'upload', explicit: ['a'], picks: [], at: 3});
  });

  test('makePending notes nothing for any other form', () => {
    assert.equal(
        mtf.makePending(
            {isUpload: false, postId: null, oldTagString: 'a', text: 'a'},
            1),
        null);
    assert.equal(
        mtf.makePending(
            {isUpload: false, postId: 5, oldTagString: null, text: 'a'}, 1),
        null);
  });
});

describe('detection', () => {
  const page = {
    postId: 123,
    tags: ['1girl', 'logn_hair', 'new_thing', 'solo'],
    uploaderId: 7,
    userId: 7,
    notice: '',
  };
  const edit = {
    kind: 'edit',
    postId: 123,
    oldTags: ['1girl', 'solo'],
    explicit: ['new_thing'],
    picks: [],
    at: 1000,
  };
  const upload =
      {kind: 'upload', explicit: ['new_thing'], picks: [], at: 1000};

  test('sanitizePending keeps a note of the right shape', () => {
    assert.deepEqual(mtf.sanitizePending(edit), edit);
    assert.deepEqual(mtf.sanitizePending(upload), upload);
    assert.deepEqual(
        mtf.sanitizePending({kind: 'edit', postId: 5, at: 1,
          oldTags: ['a', 5, null], explicit: 'x', extra: true}),
        {kind: 'edit', postId: 5, oldTags: ['a'], explicit: [], picks: [],
          at: 1});
  });

  test('sanitizePending refuses anything else', () => {
    for (const raw of [null, 'x', [], {}, {kind: 'edit', at: 1},
      {kind: 'edit', postId: -1, at: 1}, {kind: 'edit', postId: '5', at: 1},
      {kind: 'upload'}, {kind: 'upload', at: '1'}, {kind: 'other', at: 1}]) {
      assert.equal(mtf.sanitizePending(raw), null, JSON.stringify(raw));
    }
  });

  test('an edit adds the tags that were not there, prefixed ones aside',
      () => {
        assert.deepEqual(mtf.addedTags(edit, page, 2000), ['logn_hair']);
      });

  test('an edit\'s note counts for its post and for ten minutes', () => {
    assert.deepEqual(
        mtf.addedTags(edit, page, 1000 + mtf.EDIT_WINDOW_MS),
        ['logn_hair']);
    assert.deepEqual(
        mtf.addedTags(edit, page, 1001 + mtf.EDIT_WINDOW_MS), []);
    assert.deepEqual(mtf.addedTags(edit, page, 999), []);
    assert.deepEqual(
        mtf.addedTags(edit, {...page, postId: 124}, 2000), []);
    assert.deepEqual(mtf.addedTags(null, page, 2000), []);
  });

  test('an upload adds all its tags, prefixed ones aside', () => {
    assert.deepEqual(
        mtf.addedTags(upload, page, 2000), ['1girl', 'logn_hair', 'solo']);
  });

  test('an upload\'s note counts for the user\'s own new post only',
      () => {
        assert.deepEqual(
            mtf.addedTags(upload, page, 1000 + mtf.UPLOAD_WINDOW_MS).length,
            3);
        assert.deepEqual(
            mtf.addedTags(upload, page, 1001 + mtf.UPLOAD_WINDOW_MS), []);
        assert.deepEqual(
            mtf.addedTags(upload, {...page, uploaderId: 8}, 2000), []);
        assert.deepEqual(
            mtf.addedTags(
                upload, {...page, uploaderId: null, userId: null}, 2000),
            []);
        assert.deepEqual(
            mtf.addedTags(upload, {
              ...page,
              notice: 'Duplicate of post #5; merging tags',
            }, 2000),
            []);
      });

  test('findSuspects takes general tags on few posts', () => {
    const info = {
      new_tag: {category: 0, postCount: 1},
      three: {category: 0, postCount: 3},
      four: {category: 0, postCount: 4},
      artist: {category: 1, postCount: 1},
      character: {category: 4, postCount: 2},
      copyright: {category: 3, postCount: 1},
      meta: {category: 5, postCount: 1},
      ignored: {category: 0, postCount: 1},
      '한글': {category: 0, postCount: 1},
    };
    const dict = mtf.emptyDict();
    mtf.ignoreTag(dict, 'ignored', 1);
    assert.deepEqual(
        mtf.findSuspects(
            [...Object.keys(info), 'unknown', 'new_tag'],
            tag => info[tag] ?? null, dict),
        [{tag: 'new_tag', postCount: 1}, {tag: 'three', postCount: 3}]);
  });

  test('suggestionsPath asks for the closest tags', () => {
    const url = new URL(mtf.suggestionsPath('re:zero'), 'https://x.test');
    assert.equal(url.pathname, '/tags.json');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      'search[fuzzy_name_matches]': 're:zero',
      'search[order]': 'similarity',
      'search[hide_empty]': 'true',
      'only': 'name,post_count,is_deprecated',
      'limit': '10',
    });
  });

  test('pickSuggestions keeps real tags, the closest first', () => {
    // danbooru.donmai.us answered this for logn_hair on 2026-12-06, but
    // for the first row.
    const rows = [
      {name: 'logn_hair', post_count: 1, is_deprecated: false},
      {name: 'long_hair', post_count: 6481879, is_deprecated: false},
      {name: 'leg_hair', post_count: 7723, is_deprecated: false},
      {name: 'dog_hair', post_count: 2, is_deprecated: false},
      {name: 'old_hair', post_count: 50, is_deprecated: true},
      {name: 'long_hair', post_count: 6481879, is_deprecated: false},
      {name: 'Bad Name', post_count: 50},
      {name: 'log_hair', post_count: 9},
      {name: 'lon_hair', post_count: 9},
      'x',
      null,
    ];
    assert.deepEqual(
        mtf.pickSuggestions(rows, [], 'logn_hair'),
        ['long_hair', 'leg_hair', 'log_hair']);
    assert.deepEqual(mtf.pickSuggestions({error: 'x'}, null, 'a'), []);
    assert.deepEqual(mtf.pickSuggestions(null, 'x', 'a'), []);
  });

  test('pickSuggestions puts close and common tags first', () => {
    // Both answers as danbooru.donmai.us gave them for slol on
    // 2026-12-06, cut short.
    const similar = [
      {name: 'slox', post_count: 11, is_deprecated: false},
      {name: 'slon', post_count: 3, is_deprecated: false},
      {name: 'slot', post_count: 2, is_deprecated: false},
      {name: 'slope', post_count: 12, is_deprecated: false},
      {name: 'sl-', post_count: 5, is_deprecated: false},
    ];
    const nearby = [
      {name: 'solo', post_count: 7344527},
      {name: 'smile', post_count: 5000000},
      {name: 'loli', post_count: 218232},
      {name: 'snow', post_count: 58424},
      {name: 'slope', post_count: 12},
    ];
    assert.deepEqual(
        mtf.pickSuggestions(similar, nearby, 'slol'),
        ['solo', 'loli', 'snow']);
    assert.deepEqual(
        mtf.pickSuggestions(similar, [], 'slol'), ['slox', 'slope', 'sl-']);
    // One edit closer outweighs up to a hundred times the posts.
    assert.deepEqual(
        mtf.pickSuggestions([], [
          {name: 'abef', post_count: 5000000},
          {name: 'abce', post_count: 100000},
          {name: 'abgh', post_count: 20000000},
        ], 'abcd'),
        ['abgh', 'abce', 'abef']);
  });

  test('pickSuggestions keeps only close tags of the first letters', () => {
    const nearby = [
      {name: 'sxyz', post_count: 9000000},
      {name: 'solo', post_count: 7000000},
      {name: 'bow', post_count: 500000},
    ];
    // Two edits for a typo of four characters or more.
    assert.deepEqual(mtf.pickSuggestions([], nearby, 'slol'), ['solo']);
    // One for three.
    assert.deepEqual(
        mtf.pickSuggestions([], [...nearby, {name: 'bmo', post_count: 200}],
            'bwo'),
        ['bow', 'bmo']);
    assert.deepEqual(mtf.pickSuggestions([], [{name: 'box', post_count: 9}],
        'bwo'), []);
    // The first search keeps to Danbooru's own distance.
    assert.deepEqual(
        mtf.pickSuggestions([{name: 'sxyz', post_count: 9}], [], 'slol'),
        ['sxyz']);
    // Ties go by name.
    assert.deepEqual(
        mtf.pickSuggestions([], [
          {name: 'aab', post_count: 500}, {name: 'aaa', post_count: 500},
        ], 'aac'),
        ['aaa', 'aab']);
  });

  test('nearbyPath asks for the tags of the first letters', () => {
    const query = path =>
      Object.fromEntries(new URL(path, 'https://x.test').searchParams);
    assert.deepEqual(query(mtf.nearbyPath('slol')), {
      'search[name_regex]': '^[sl].{1,5}$',
      'search[post_count]': '>100',
      'search[is_deprecated]': 'false',
      'search[order]': 'count',
      'only': 'name,post_count',
      'limit': '1000',
    });
    const regex = tag => query(mtf.nearbyPath(tag))['search[name_regex]'];
    assert.equal(regex('bwo'), '^[bw].{0,4}$');
    assert.equal(regex('logn_hair'), '^[lo].{6,10}$');
    assert.equal(regex('aab'), '^[a].{0,4}$');
    // Only letters and digits go in the brackets.
    assert.equal(regex('1_tag'), '^[1].{2,6}$');
    assert.equal(regex('a]^\\x'), '^[a].{2,6}$');
    assert.equal(mtf.nearbyPath('ab'), null);
    assert.equal(mtf.nearbyPath('!?x'), null);
  });

  test('editDistance counts edits, a swap as one', () => {
    for (const [a, b, edits] of [
      ['', '', 0],
      ['solo', 'solo', 0],
      ['', 'abc', 3],
      ['abc', '', 3],
      ['logn_hair', 'long_hair', 1],
      ['slol', 'solo', 2],
      ['1gril', '1girl', 1],
      ['ksirt', 'skirt', 1],
      ['bwo', 'bow', 1],
      ['smiel', 'smile', 1],
      ['breats', 'breasts', 1],
      ['kitten', 'sitting', 3],
      ['ca', 'abc', 3],
    ]) {
      assert.equal(mtf.editDistance(a, b), edits, `${a} ${b}`);
      assert.equal(mtf.editDistance(b, a), edits, `${b} ${a}`);
    }
  });
});

describe('fixing a post', () => {
  test('tagCheckPath asks for the tag and what it is an alias of', () => {
    const [path, query] = mtf.tagCheckPath('k-on!_(x)&a').split('?');
    assert.equal(path, '/tags.json');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(query)), {
      'search[name_or_alias_matches]': 'k-on!_(x)&a',
      'only': 'name,post_count,is_deprecated',
      'limit': '10',
    });
  });

  test('checkedTag takes a tag with posts as it is', () => {
    const rows = [
      {name: 'long_hair_between_eyes', post_count: 5},
      {name: 'long_hair', post_count: 6481879, is_deprecated: false},
    ];
    assert.deepEqual(
        mtf.checkedTag(rows, 'long_hair'), {name: 'long_hair', known: true});
  });

  test('checkedTag follows an alias', () => {
    // danbooru.donmai.us answered satori111 this way on 2026-12-06.
    const rows = [
      {name: 'satori111', post_count: 0, is_deprecated: false},
      {name: 'uko_magi', post_count: 76, is_deprecated: false},
    ];
    assert.deepEqual(
        mtf.checkedTag(rows, 'satori111'), {name: 'uko_magi', known: true});
  });

  test('checkedTag does not know a tag nobody uses', () => {
    const unknown = {name: 'lnog_hair', known: false};
    for (const rows of [
      [],
      [{name: 'lnog_hair', post_count: 0}],
      [{name: 'lnog_hair', post_count: 12, is_deprecated: true}],
      [{name: 'Bad Name', post_count: 12}],
      [{name: 'lnog_hair'}],
      [null, 'lnog_hair', 3],
      {name: 'lnog_hair', post_count: 12},
      null,
      undefined,
    ]) {
      assert.deepEqual(mtf.checkedTag(rows, 'lnog_hair'), unknown);
    }
  });

  test('fixTagString removes the typo and adds the tag', () => {
    assert.equal(
        mtf.fixTagString('logn_hair', 'long_hair'), '-logn_hair long_hair');
    assert.equal(mtf.fixTagString('re:zeor', 're:zero'), '-re:zeor re:zero');
    assert.equal(mtf.fixTagString('a[b]', 'a_(b)'), '-a[b] a_(b)');
  });

  test('fixTagString refuses what Danbooru would read otherwise', () => {
    for (const [typo, correct] of [
      ['logn_hair', 'rating:e'],
      ['logn_hair', 'char:long_hair'],
      ['logn_hair', '-long_hair'],
      ['logn_hair', 'long hair'],
      ['logn_hair', ''],
      ['gen:logn_hair', 'long_hair'],
      ['logn hair', 'long_hair'],
      ['', 'long_hair'],
      ['Logn_Hair', 'long_hair'],
    ]) {
      assert.equal(mtf.fixTagString(typo, correct), null, `${typo}|${correct}`);
    }
  });

  test('fixProblem reads the post after the edit', () => {
    const problem = tags => mtf.fixProblem(tags, 'logn_hair', 'long_hair');
    assert.equal(problem('1girl long_hair solo'), '');
    assert.equal(problem('long_hair'), '');
    assert.equal(problem('1girl logn_hair long_hair'), 'typo-left');
    assert.equal(problem('1girl logn_hair'), 'typo-left');
    assert.equal(problem('1girl solo'), 'correct-missing');
    assert.equal(problem('1girl very_long_hair'), 'correct-missing');
    assert.equal(problem(''), 'correct-missing');
    assert.equal(problem(undefined), 'unread');
    assert.equal(problem(null), 'unread');
    assert.equal(problem(['long_hair']), 'unread');
  });

  test('sameTags compares the tags, not their layout', () => {
    const old = '1girl long_hair solo';
    for (const text of [
      '1girl long_hair solo',
      '1girl long_hair solo ',
      'solo\n1girl   long_hair',
      'hair[ long_hair ]\n1girl solo',
      '1GIRL long_hair solo',
      '1girl 1girl long_hair solo',
    ]) {
      assert.equal(mtf.sameTags(text, old), true, text);
    }
    for (const text of [
      '1girl long_hair',
      '1girl long_hair solo smile',
      '1girl long_hair smile',
      '1girl long_hair solo -smile',
      '1girl long_hair -solo',
      '1girl long_hair solo rating:g',
      '1girl long_hair char:solo',
      '',
    ]) {
      assert.equal(mtf.sameTags(text, old), false, text);
    }
    assert.equal(mtf.sameTags('', ''), true);
    assert.equal(mtf.sameTags(' \n', ''), true);
  });
});

describe('watch pairs', () => {
  /**
   * @param {!Object<string, string>} pairs tag → the tag maybe meant.
   * @return {!Object} A dictionary with those watch pairs.
   */
  function watching(pairs) {
    const dict = mtf.emptyDict();
    for (const [tag, to] of Object.entries(pairs)) {
      assert.equal(mtf.addWatch(dict, tag, to, 5), '');
    }
    return dict;
  }

  test('findWatched picks the added tags that are watched', () => {
    const dict = watching({tatara_kogasa: 'kogal', blue_eyes: 'blue_hair'});
    assert.deepEqual(
        mtf.findWatched(
            ['1girl', 'tatara_kogasa', 'tatara_kogasa', 'constructor'],
            ['1girl', 'tatara_kogasa', 'constructor', 'solo'], dict),
        [{tag: 'tatara_kogasa', to: 'kogal'}]);
    assert.deepEqual(mtf.findWatched([], ['1girl'], dict), []);
    // Only an added tag: one the post had before is not asked about.
    assert.deepEqual(
        mtf.findWatched(['1girl'], ['1girl', 'blue_eyes'], dict), []);
  });

  test('findWatched leaves a pair alone when both tags are on the post',
      () => {
        const dict = watching({tatara_kogasa: 'kogal'});
        assert.deepEqual(
            mtf.findWatched(
                ['tatara_kogasa'], ['kogal', 'tatara_kogasa'], dict),
            []);
      });

  test('a saved typo cannot be watched', () => {
    const dict = mtf.emptyDict();
    assert.equal(mtf.addTypo(dict, 'logn_hair', 'long_hair', 1, 1), '');
    assert.equal(mtf.addWatch(dict, 'logn_hair', 'log', 2), 'typo');
    assert.deepEqual(Object.keys(dict.watches), []);
    // The correct tag of a pair can be.
    assert.equal(mtf.addWatch(dict, 'long_hair', 'very_long_hair', 2), '');
  });

  test('a watched tag saved as a typo is no longer watched', () => {
    const dict = watching({kogla: 'kogal', other: 'tag'});
    assert.equal(mtf.addTypo(dict, 'kogla', 'kogal', 9, 1), '');
    assert.deepEqual(Object.keys(dict.watches), ['other']);
  });
});

describe('export and import', () => {
  /** @return {!Object} A dictionary with one of each. */
  function sample() {
    const dict = mtf.emptyDict();
    mtf.addTypo(dict, 'logn_hair', 'long_hair', 10, 1);
    mtf.noteUses(dict, ['logn_hair'], 20);
    mtf.addWatch(dict, 'tatara_kogasa', 'kogal', 11);
    mtf.ignoreTag(dict, 'rare_tag', 12);
    return dict;
  }

  /** @return {!Object} The dictionary as plain data. */
  const plain = dict => JSON.parse(JSON.stringify(dict));

  const NOW = Date.UTC(2026, 11, 6, 3, 4, 5);
  /** What a result of mergeDicts has when nothing happened. */
  const NOTHING = {
    typos: 0, watches: 0, ignored: 0, picks: 0, leftOut: 0, same: 0,
    realTags: [], entries: [],
  };
  /**
   * @param {!Object} result mergeDicts'.
   * @return {!Array<string>} Its entries, a line each.
   */
  const lines = result => result.entries.map(
      ({part, name, to, reason, doubt}) =>
        `${part} ${name}${to && ` → ${to}`}: ` +
            `${reason || 'added'}${doubt ? ' (doubt)' : ''}`);

  test('an export is read back as it was', () => {
    const dict = sample();
    const text = mtf.exportText(dict, NOW);
    assert.match(text, /\n {2}"typos": \{\n/);
    assert.deepEqual(JSON.parse(text), {
      format: 'mtf-export',
      version: 1,
      exportedAt: '2026-12-06T03:04:05.000Z',
      ...plain({typos: dict.typos, watches: dict.watches,
        ignored: dict.ignored, picks: dict.picks}),
    });
    const read = mtf.readImport(text, NOW);
    assert.deepEqual(plain(read), {dict: plain(dict), problem: '', dropped: 0});
    assert.deepEqual(
        plain(mtf.readImport(mtf.exportText(mtf.emptyDict(), NOW), NOW).dict),
        plain(mtf.emptyDict()));
  });

  test('an export\'s file is named by the day', () => {
    assert.equal(
        mtf.exportFileName(new Date(2026, 11, 6, 23, 59).getTime()),
        'mistyped-tag-fixer-2026-12-06.json');
    assert.equal(
        mtf.exportFileName(new Date(2027, 0, 2, 0, 0).getTime()),
        'mistyped-tag-fixer-2027-01-02.json');
  });

  test('readImport refuses what is no export', () => {
    const file = fields =>
      JSON.stringify({format: 'mtf-export', version: 1, ...fields});
    for (const [text, problem] of [
      ['', 'empty'], [' \n', 'empty'], [null, 'empty'], [{}, 'empty'],
      ['logn_hair long_hair', 'not-json'],
      [file({typos: {a: {to: 'b'}}}).slice(0, -1), 'not-json'],
      ['['.repeat(200000), 'not-json'],
      ['null', 'not-export'], ['[]', 'not-export'], ['"x"', 'not-export'],
      ['5', 'not-export'], ['{}', 'not-export'],
      // The lists as they are stored, with no word of what they are.
      ['{"version":1,"typos":{"logn_hair":{"to":"long_hair"}}}',
        'not-export'],
      ['{"format":"pfp-export","version":1,"typos":{}}', 'not-export'],
      [file({}), 'not-export'],
      [file({typos: []}), 'not-export'],
      [file({typos: {}, picks: 'kog tatara_kogasa'}), 'not-export'],
      [file({typos: {}, watches: null}), 'not-export'],
      [file({typos: {}, version: 2}), 'newer'],
      [file({typos: {}, version: 0}), 'not-export'],
      [file({typos: {}, version: '1'}), 'not-export'],
      [file({typos: {}, version: 1.5}), 'not-export'],
    ]) {
      assert.deepEqual(
          mtf.readImport(text, NOW), {dict: null, problem, dropped: 0},
          String(text).slice(0, 60));
    }
    // One list is enough.
    assert.equal(mtf.readImport(file({ignored: {}}), NOW).problem, '');
  });

  test('readImport reads nothing too large to be an export', () => {
    // The fullest lists there can be, every name at its longest.
    const dict = mtf.emptyDict();
    const long = (letter, i) =>
      (letter + i).padEnd(mtf.MAX_TAG_LENGTH, letter);
    for (let i = 0; i < mtf.MAX_ENTRIES; i++) {
      dict.typos[long('a', i)] = {to: long('b', i),
        addedAt: NOW, uses: 123456, lastUsedAt: NOW};
      dict.watches[long('c', i)] = {to: long('d', i), addedAt: NOW};
      dict.ignored[long('e', i)] = NOW;
      dict.picks[mtf.pickKey(long('f', i), long('g', i))] = NOW;
    }
    const text = mtf.exportText(dict, NOW);
    assert.ok(text.length < mtf.MAX_IMPORT_CHARS, String(text.length));
    assert.equal(mtf.readImport(text, NOW).dropped, 0);
    const padded = text + ' '.repeat(mtf.MAX_IMPORT_CHARS - text.length);
    assert.equal(mtf.readImport(padded, NOW).problem, '');
    // Not parsed at all: this is not even JSON.
    assert.equal(
        mtf.readImport('x'.repeat(mtf.MAX_IMPORT_CHARS + 1), NOW).problem,
        'too-big');
  });

  test('readImport keeps only what has the right shape', () => {
    const typos = JSON.parse(`{
      "logn_hair": {"to": "long_hair", "addedAt": 3, "uses": 2,
        "lastUsedAt": 4, "extra": "<b>"},
      "Bad Name": {"to": "long_hair"},
      "same": {"to": "same"},
      "x": 5,
      "y": {"to": {"toString": "long_hair"}},
      "__proto__": {"to": "long_hair"},
      "constructor": {"to": "long_hair", "uses": -1, "addedAt": 1.5}
    }`);
    const read = mtf.readImport(JSON.stringify({
      format: 'mtf-export',
      version: 1,
      typos,
      watches: {'<img/src=x>': {to: 'javascript:alert(1)'}},
      ignored: {'rare_tag': 'yesterday', 'a,b': 1, 'é': 1},
      picks: {'kog tatara_kogasa': 9, 'kog': 9},
      extra: {x: 1},
    }), NOW);
    assert.equal(read.problem, '');
    assert.deepEqual(plain(read.dict), {
      version: 1,
      typos: {
        logn_hair: {to: 'long_hair', addedAt: 3, uses: 2, lastUsedAt: 4},
        // A tag name like any other: the lists have no prototype.
        constructor: {to: 'long_hair', addedAt: 0, uses: 0, lastUsedAt: 0},
      },
      // Odd, and yet tag names: shown as text, sent as text.
      watches: {'<img/src=x>': {to: 'javascript:alert(1)', addedAt: 0}},
      ignored: {rare_tag: 0},
      picks: {'kog tatara_kogasa': 9},
    });
    assert.equal(Object.getPrototypeOf(read.dict.typos), null);
    assert.equal({}.to, undefined);
    // Bad Name, same, x, y and __proto__; a,b and é; kog.
    assert.equal(read.dropped, 8);
  });

  test('readImport takes no more entries than a list holds', () => {
    const ignored = {};
    for (let i = 0; i < mtf.MAX_ENTRIES + 5; i++) {
      ignored[`tag_${i}`] = 1;
    }
    const read = mtf.readImport(
        JSON.stringify({format: 'mtf-export', version: 1, ignored}), NOW);
    assert.equal(Object.keys(read.dict.ignored).length, mtf.MAX_ENTRIES);
    assert.equal(read.dropped, 5);
  });

  test('an import\'s times are no later than now', () => {
    const read = mtf.readImport(JSON.stringify({
      format: 'mtf-export',
      version: 1,
      typos: {
        a: {to: 'b', addedAt: NOW + 1, uses: 2, lastUsedAt: NOW * 9},
        c: {to: 'd', addedAt: NOW - 1, uses: 0, lastUsedAt: 7},
      },
      watches: {e: {to: 'f', addedAt: Number.MAX_SAFE_INTEGER}},
      ignored: {g: NOW + 1000, h: 5},
      picks: {'i j': 1e15, 'k l': 6},
    }), NOW);
    assert.deepEqual(plain(read.dict), {
      version: 1,
      typos: {
        a: {to: 'b', addedAt: NOW, uses: 2, lastUsedAt: NOW},
        c: {to: 'd', addedAt: NOW - 1, uses: 0, lastUsedAt: 7},
      },
      watches: {e: {to: 'f', addedAt: NOW}},
      ignored: {g: NOW, h: 5},
      picks: {'i j': NOW, 'k l': 6},
    });
  });

  test('importProblemText says why a text is no import', () => {
    assert.match(mtf.importProblemText('too-big'), /too large/);
    assert.match(mtf.importProblemText('not-json'), /not JSON/);
    assert.match(mtf.importProblemText('newer'), /Update the script/);
    assert.equal(mtf.importProblemText('not-export'),
        'That is not an export of this script.');
    assert.equal(mtf.importProblemText('constructor'),
        'That is not an export of this script.');
  });

  test('mergeDicts adds what is not here yet', () => {
    const dict = sample();
    const incoming = mtf.emptyDict();
    incoming.typos.logn_hair = {to: 'long_hair', addedAt: 1, uses: 9,
      lastUsedAt: 9};
    incoming.typos.bleu_eyes = {to: 'blue_eyes', addedAt: 30, uses: 4,
      lastUsedAt: 40};
    incoming.watches.tatara_kogasa = {to: 'kogal', addedAt: 1};
    incoming.watches.cat = {to: 'cat_ears', addedAt: 31};
    incoming.ignored.rare_tag = 1;
    incoming.ignored.other_rare_tag = 32;
    mtf.keepPick(dict, 'hair', 'long_hair', 5);
    mtf.keepPick(incoming, 'hair', 'long_hair', 33);
    mtf.keepPick(incoming, 'kog', 'tatara_kogasa', 34);
    const before = plain(dict);
    const result = mtf.mergeDicts(dict, incoming, () => 1);
    assert.deepEqual(result, {
      typos: 1, watches: 1, ignored: 1, picks: 1, leftOut: 0, same: 4,
      realTags: [],
      entries: [
        {part: 'typos', name: 'bleu_eyes', to: 'blue_eyes', reason: '',
          doubt: false},
        {part: 'watches', name: 'cat', to: 'cat_ears', reason: '',
          doubt: false},
        {part: 'ignored', name: 'other_rare_tag', to: '', reason: '',
          doubt: false},
        {part: 'picks', name: 'kog tatara_kogasa', to: '', reason: '',
          doubt: false},
      ],
    });
    assert.deepEqual(plain(dict), {
      version: 1,
      typos: {
        ...before.typos,
        // Uses are this browser's: an imported pair starts at none.
        bleu_eyes: {to: 'blue_eyes', addedAt: 30, uses: 0, lastUsedAt: 0},
      },
      watches: {...before.watches, cat: {to: 'cat_ears', addedAt: 31}},
      ignored: {...before.ignored, other_rare_tag: 32},
      // A pick kept here keeps its time.
      picks: {'hair long_hair': 5, 'kog tatara_kogasa': 34},
    });
  });

  test('mergeDicts changes nothing that is here', () => {
    const dict = sample();
    const before = plain(dict);
    const incoming = mtf.emptyDict();
    // Each tag is here already, with another meaning.
    incoming.typos.logn_hair = {to: 'lion_hair', addedAt: 99, uses: 0,
      lastUsedAt: 0};
    incoming.typos.tatara_kogasa = {to: 'kogal', addedAt: 99, uses: 0,
      lastUsedAt: 0};
    incoming.typos.rare_tag = {to: 'real_tag', addedAt: 99, uses: 0,
      lastUsedAt: 0};
    incoming.watches.tatara_kogasa = {to: 'karakasa', addedAt: 99};
    incoming.watches.logn_hair = {to: 'long_hair', addedAt: 99};
    incoming.watches.rare_tag = {to: 'real_tag', addedAt: 99};
    incoming.ignored.logn_hair = 99;
    incoming.ignored.tatara_kogasa = 99;
    const asked = [];
    const result = mtf.mergeDicts(dict, incoming, name => {
      asked.push(name);
      return 0;
    });
    assert.deepEqual(
        {...result, entries: []}, {...NOTHING, leftOut: 8});
    assert.deepEqual(lines(result), [
      'typos logn_hair → lion_hair: here',
      'typos tatara_kogasa → kogal: here',
      'typos rare_tag → real_tag: here',
      'watches tatara_kogasa → karakasa: here',
      'watches logn_hair → long_hair: here',
      'watches rare_tag → real_tag: here',
      'ignored logn_hair: here',
      'ignored tatara_kogasa: here',
    ]);
    assert.deepEqual(plain(dict), before);
    assert.deepEqual(asked, []);
  });

  test('mergeDicts takes no real tag as a typo', () => {
    const dict = mtf.emptyDict();
    const incoming = mtf.emptyDict();
    for (const typo of ['long_hair', 'few', 'unasked', 'solo', 'none']) {
      incoming.typos[typo] = {to: 'x', addedAt: 1, uses: 0, lastUsedAt: 0};
    }
    incoming.typos.none.to = 'no_tag';
    const counts = {long_hair: 6481879, few: 3, solo: 4, none: 0, x: 9,
      no_tag: 0};
    const result = mtf.mergeDicts(
        dict, incoming, name => counts[name] ?? null);
    assert.deepEqual({...result, entries: []}, {
      ...NOTHING, typos: 2, leftOut: 3, realTags: ['long_hair', 'solo'],
    });
    assert.deepEqual(lines(result), [
      'typos long_hair → x: real-tag',
      'typos few → x: added',
      // Danbooru was not asked about it: not taken.
      'typos unasked → x: unchecked',
      'typos solo → x: real-tag',
      // The tag it is a typo of has no posts: taken, and pointed out.
      'typos none → no_tag: added (doubt)',
    ]);
    assert.deepEqual(Object.keys(dict.typos), ['few', 'none']);
  });

  test('mergeDicts keeps the pairs from going round', () => {
    const dict = mtf.emptyDict();
    mtf.addTypo(dict, 'b', 'c', 1, 0);
    const incoming = mtf.emptyDict();
    incoming.typos.a = {to: 'b', addedAt: 2, uses: 0, lastUsedAt: 0};
    incoming.typos.c = {to: 'a', addedAt: 2, uses: 0, lastUsedAt: 0};
    const result = mtf.mergeDicts(dict, incoming, () => 1);
    assert.deepEqual(
        lines(result), ['typos a → b: added', 'typos c → a: cycle']);
    assert.deepEqual(
        Object.entries(dict.typos).map(([typo, entry]) => [typo, entry.to]),
        [['b', 'c'], ['a', 'c']]);
    // Typos, watch pairs and ignored tags of one import do not overlap.
    const mixed = mtf.emptyDict();
    mixed.typos.x = {to: 'y', addedAt: 1, uses: 0, lastUsedAt: 0};
    mixed.watches.x = {to: 'z', addedAt: 1};
    mixed.ignored.x = 1;
    assert.deepEqual(lines(mtf.mergeDicts(mtf.emptyDict(), mixed, () => 1)), [
      'typos x → y: added', 'watches x → z: here', 'ignored x: here',
    ]);
  });

  test('mergeDicts stops at a full list', () => {
    const dict = mtf.emptyDict();
    for (let i = 0; i < mtf.MAX_ENTRIES; i++) {
      dict.ignored[`tag_${i}`] = 1;
      dict.picks[`typed tag_${i}`] = 1;
    }
    const incoming = mtf.emptyDict();
    incoming.ignored.one_more = 1;
    incoming.ignored.tag_5 = 7;
    incoming.picks['typed one_more'] = 1;
    const result = mtf.mergeDicts(dict, incoming, () => 0);
    assert.deepEqual(
        {...result, entries: []}, {...NOTHING, leftOut: 2, same: 1});
    assert.deepEqual(lines(result),
        ['ignored one_more: full', 'picks typed one_more: full']);
    assert.equal(Object.keys(dict.ignored).length, mtf.MAX_ENTRIES);
  });

  test('planImport says what an import would do, and does nothing', () => {
    const dict = sample();
    const before = JSON.stringify(dict);
    const incoming = mtf.emptyDict();
    incoming.typos.bleu_eyes = {to: 'blue_eyes', addedAt: 30, uses: 4,
      lastUsedAt: 40};
    incoming.typos.rare_tag = {to: 'x', addedAt: 30, uses: 0, lastUsedAt: 0};
    incoming.watches.cat = {to: 'cat_ears', addedAt: 31};
    incoming.ignored.rare_tag = 1;
    const plan = mtf.planImport(dict, incoming, () => 1);
    assert.deepEqual({...plan, entries: []}, {
      ...NOTHING, typos: 1, watches: 1, leftOut: 1, same: 1,
    });
    assert.deepEqual(lines(plan), [
      'typos bleu_eyes → blue_eyes: added',
      'typos rare_tag → x: here',
      'watches cat → cat_ears: added',
    ]);
    assert.equal(JSON.stringify(dict), before);
    assert.equal(mtf.previewText(plan, 0),
        '2 entries to add, 1 here already, 1 left out.');
    assert.equal(mtf.previewText(plan, 3),
        '2 entries to add, 1 here already, 1 left out, 3 not usable.');
    assert.equal(
        mtf.previewText({...NOTHING, entries: [plan.entries[0]]}, 0),
        '1 entry to add.');
    assert.equal(mtf.previewText({...NOTHING, same: 4}, 0),
        '0 entries to add, 4 here already.');
  });

  test('pickEntries keeps the entries that were chosen', () => {
    const incoming = mtf.emptyDict();
    incoming.typos.a = {to: 'b', addedAt: 1, uses: 0, lastUsedAt: 0};
    incoming.typos.c = {to: 'd', addedAt: 2, uses: 0, lastUsedAt: 0};
    incoming.watches.e = {to: 'f', addedAt: 3};
    incoming.ignored.g = 4;
    incoming.ignored.h = 5;
    incoming.picks['i j'] = 6;
    const plan = mtf.planImport(mtf.emptyDict(), incoming, () => 1);
    assert.deepEqual(
        plain(mtf.pickEntries(incoming, plan.entries)), plain(incoming));
    const some = plan.entries.filter(
        entry => ['c', 'g', 'i j'].includes(entry.name));
    assert.deepEqual(plain(mtf.pickEntries(incoming, new Set(some))), {
      version: 1,
      typos: {c: {to: 'd', addedAt: 2, uses: 0, lastUsedAt: 0}},
      watches: {},
      ignored: {g: 4},
      picks: {'i j': 6},
    });
    // What the import does not hold is not made up, not even as a name
    // with nothing under it.
    const madeUp = mtf.pickEntries(incoming, [
      {part: 'typos', name: 'zzz'}, {part: 'version', name: 'x'},
      {part: 'constructor', name: 'name'},
      {part: 'ignored', name: 'toString'},
    ]);
    assert.deepEqual(plain(madeUp), plain(mtf.emptyDict()));
    assert.deepEqual(
        ['typos', 'watches', 'ignored', 'picks'].map(
            part => Object.keys(madeUp[part]).length),
        [0, 0, 0, 0]);
    assert.deepEqual(plain(mtf.pickEntries(incoming, [])),
        plain(mtf.emptyDict()));
  });

  test('importNames lists the tags to ask Danbooru about', () => {
    const dict = sample();
    const incoming = mtf.emptyDict();
    const typo = to => ({to, addedAt: 1, uses: 0, lastUsedAt: 0});
    // Here already, in one list or another: nothing to ask.
    incoming.typos.logn_hair = typo('lion_hair');
    incoming.typos.tatara_kogasa = typo('kogal');
    incoming.typos.rare_tag = typo('real_tag');
    incoming.typos.smlie = typo('smile');
    incoming.typos.smiel = typo('smile');
    incoming.typos.bleu_eyes = typo('blue_eyes');
    incoming.watches.cat = {to: 'cat_ears', addedAt: 1};
    incoming.ignored.dog = 1;
    assert.deepEqual(mtf.importNames(dict, incoming),
        ['smlie', 'smile', 'smiel', 'bleu_eyes', 'blue_eyes']);
    assert.deepEqual(mtf.importNames(dict, mtf.emptyDict()), []);
  });

  test('leftOutText says why an entry was left out', () => {
    for (const reason of ['here', 'real-tag', 'unchecked', 'cycle', 'full']) {
      assert.notEqual(mtf.leftOutText(reason), 'not usable', reason);
    }
    assert.equal(mtf.leftOutText('invalid'), 'not usable');
    assert.equal(mtf.leftOutText('toString'), 'not usable');
  });

  test('importText says what an import did', () => {
    assert.equal(
        mtf.importText({typos: 1, watches: 2, ignored: 0, picks: 3,
          leftOut: 0, realTags: []}),
        'Imported 1 typo pair, 2 watch pairs, 0 ignored tags and ' +
            '3 kept picks.');
    assert.equal(
        mtf.importText({typos: 0, watches: 1, ignored: 1, picks: 1,
          leftOut: 1, realTags: []}),
        'Imported 0 typo pairs, 1 watch pair, 1 ignored tag and ' +
            '1 kept pick. 1 entry left out: here already with another ' +
            'meaning, or not usable.');
    assert.equal(
        mtf.importText({typos: 0, watches: 0, ignored: 0, picks: 0,
          leftOut: 7, realTags: ['a', 'b']}),
        'Imported 0 typo pairs, 0 watch pairs, 0 ignored tags and ' +
            '0 kept picks. 7 entries left out: here already with another ' +
            'meaning, or not usable. Real tags are not taken as typos: ' +
            'a, b.');
    assert.match(
        mtf.importText({typos: 0, watches: 0, ignored: 0, picks: 0,
          leftOut: 6, realTags: ['a', 'b', 'c', 'd', 'e', 'f']}),
        /as typos: a, b, c, d, e…$/);
  });

  test('nameBatches keeps each request small', () => {
    assert.deepEqual(mtf.nameBatches([]), []);
    assert.deepEqual(mtf.nameBatches(['a', 'b']), [['a', 'b']]);
    const many = Array.from({length: 250}, (unused, i) => `tag_${i}`);
    const batches = mtf.nameBatches(many);
    assert.deepEqual(batches.map(batch => batch.length), [100, 100, 50]);
    assert.deepEqual(batches.flat(), many);
    const long = Array.from(
        {length: 30}, (unused, i) => `${i}`.padEnd(170, 'x'));
    const longBatches = mtf.nameBatches(long);
    assert.deepEqual(longBatches.flat(), long);
    assert.ok(longBatches.length > 1);
    for (const batch of longBatches) {
      assert.ok(batch.join(' ').length <= 1500 + 170, batch.length);
    }
  });

  test('countsPath asks for the tags by name', () => {
    const [path, query] = mtf.countsPath(['a&b', 'c_(d)']).split('?');
    assert.equal(path, '/tags.json');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(query)), {
      'search[name_space]': 'a&b c_(d)',
      'only': 'name,post_count',
      'limit': '1000',
    });
  });

  test('postCountIn reads one tag\'s count', () => {
    const rows = [
      {name: 'long_hair_between_eyes', post_count: 5},
      {name: 'long_hair', post_count: 6481879},
      {name: 'odd', post_count: -1},
      null,
    ];
    assert.equal(mtf.postCountIn(rows, 'long_hair'), 6481879);
    assert.equal(mtf.postCountIn(rows, 'long'), 0);
    assert.equal(mtf.postCountIn(rows, 'odd'), 0);
    assert.equal(mtf.postCountIn(null, 'long_hair'), 0);
    assert.equal(mtf.postCountIn({name: 'long_hair'}, 'long_hair'), 0);
  });

  test('usesText counts a pair\'s uses', () => {
    assert.equal(mtf.usesText(0), 'not used yet');
    assert.equal(mtf.usesText(1), 'used once');
    assert.equal(mtf.usesText(12), 'used 12 times');
  });
});

describe('autocomplete picks', () => {
  const plain = value => JSON.parse(JSON.stringify(value));

  /**
   * @param {string} value
   * @param {!Object=} more
   * @return {!Object} A menu item: a tag found by one of its words.
   */
  const item = (value, more = {}) =>
    ({value, type: 'tag-word', antecedent: '', deprecated: false, ...more});

  // What the site listed for `kog` on 2026-12-06.
  const KOG_MENU = [
    'tatara_kogasa', 'kogal', 'tsukioka_kogane', 'koga_mitsuki',
    'kogitsunemaru', 'koganei_niko', 'kogure_ruka', 'koga_koharu',
    'kogami_akira', 'kogatarou',
  ].map(name => item(name));

  const KOG_PICK = {
    typed: 'kog',
    chosen: 'tatara_kogasa',
    others: [
      'kogal', 'koga_mitsuki', 'kogitsunemaru', 'koganei_niko',
      'kogure_ruka', 'koga_koharu', 'kogami_akira', 'kogatarou',
    ],
  };

  test('blindPick notes a first item the text does not start', () => {
    assert.deepEqual(mtf.blindPick('kog', KOG_MENU), KOG_PICK);
  });

  test('blindPick notes a whole tag that an older menu replaced', () => {
    // The menu is still the one for `kog`.
    assert.deepEqual(
        mtf.blindPick('kogal', KOG_MENU),
        {typed: 'kogal', chosen: 'tatara_kogasa', others: ['kogal']});
    // The typed tag is not in the menu at all: it is looked up later.
    assert.deepEqual(
        mtf.blindPick('shirt', [item('tatara_kogasa'), item('kogal')]),
        {typed: 'shirt', chosen: 'tatara_kogasa', others: []});
  });

  test('blindPick leaves a completed start alone', () => {
    assert.equal(
        mtf.blindPick(
            'long_h', [item('long_hair'), item('long_hair_between_eyes')]),
        null);
    assert.equal(mtf.blindPick('kogal', [item('kogal')]), null);
    assert.equal(mtf.blindPick('kog', []), null);
  });

  test('blindPick takes an alias or a misspelling as the start', () => {
    assert.equal(
        mtf.blindPick('sakura', [
          item('cherry_blossoms', {antecedent: 'sakura'}),
          item('sakura_miko'),
        ]),
        null);
    assert.equal(
        mtf.blindPick('logn_hair', [
          item('long_hair',
              {type: 'tag-autocorrect', antecedent: 'logn_hair'}),
        ]),
        null);
  });

  test('blindPick leaves alone what is no tag or can lead nowhere', () => {
    // A user's name, a pool's.
    assert.equal(
        mtf.blindPick('kog', [
          item('tatara_kogasa', {type: 'user'}), item('kogal'),
        ]),
        null);
    // Nothing else starts with the text, which is no tag's name.
    assert.equal(mtf.blindPick('/lh', [item('long_hair')]), null);
    assert.equal(mtf.blindPick('kog*', [item('tatara_kogasa')]), null);
    assert.equal(mtf.blindPick('', KOG_MENU), null);
    assert.equal(mtf.blindPick('Kog', KOG_MENU), null);
    assert.equal(mtf.blindPick('한글', KOG_MENU), null);
  });

  test('blindPick keeps only usable other tags, each once', () => {
    const pick = mtf.blindPick('ko', [
      item('tatara_kogasa'),
      item('kogal'),
      item('kogal'),
      item('tatara_kogasa'),
      item('kousaka', {type: 'user'}),
      item('kodomo', {deprecated: true}),
      item('Ko Bad'),
      item('long_hair'),
      ...Array.from({length: 20}, (unused, index) => item(`ko_${index}`)),
    ]);
    assert.equal(pick.others.length, 10);
    assert.deepEqual(pick.others.slice(0, 3), ['kogal', 'ko_0', 'ko_1']);
  });

  test('makePending carries the picks whose tags are still there', () => {
    const picks = [
      KOG_PICK,
      {typed: 'ha', chosen: 'long_hair', others: ['hat']},
      {typed: 'x', chosen: 'Not A Tag', others: []},
    ];
    assert.deepEqual(
        mtf.makePending({
          isUpload: false, postId: 5, oldTagString: '1girl',
          text: '1girl Tatara_Kogasa solo ', picks,
        }, 9).picks,
        [KOG_PICK]);
    assert.deepEqual(
        mtf.makePending({
          isUpload: true, postId: null, oldTagString: null,
          text: 'long_hair', picks,
        }, 9).picks,
        [{typed: 'ha', chosen: 'long_hair', others: ['hat']}]);
  });

  test('sanitizePending keeps only picks of the right shape', () => {
    const many = Array.from(
        {length: 30},
        (unused, index) => ({typed: 'a', chosen: `tag_${index}`, others: []}));
    const pending = mtf.sanitizePending({
      kind: 'upload',
      at: 1,
      picks: [
        {typed: 'kog', chosen: 'tatara_kogasa', others: ['kogal', 5, 'A B']},
        {typed: 'kog', chosen: 'tatara_kogasa'},
        {typed: 5, chosen: 'tatara_kogasa', others: []},
        {typed: 'kog', chosen: 'Bad Tag', others: []},
        'kog',
        null,
        ...many,
      ],
    });
    assert.equal(pending.picks.length, 20);
    assert.deepEqual(
        pending.picks[0],
        {typed: 'kog', chosen: 'tatara_kogasa', others: ['kogal']});
    assert.deepEqual(
        mtf.sanitizePending({kind: 'upload', at: 1, picks: 'x'}).picks, []);
  });

  test('keepPick and removePick', () => {
    const dict = mtf.emptyDict();
    assert.equal(mtf.keepPick(dict, 'kog', 'tatara_kogasa', 5), '');
    assert.equal(mtf.keepPick(dict, 'kog', 'Bad Tag', 5), 'invalid');
    assert.equal(mtf.keepPick(dict, 'k g', 'kogal', 5), 'invalid');
    assert.deepEqual(plain(dict.picks), {'kog tatara_kogasa': 5});
    assert.equal(mtf.pickKey('kog', 'tatara_kogasa'), 'kog tatara_kogasa');
    mtf.removePick(dict, 'kog tatara_kogasa');
    assert.deepEqual(plain(dict.picks), {});
    for (let index = 0; index < mtf.MAX_ENTRIES; index++) {
      dict.picks[`a tag_${index}`] = 1;
    }
    assert.equal(mtf.keepPick(dict, 'kog', 'tatara_kogasa', 5), 'full');
    assert.equal(mtf.keepPick(dict, 'a', 'tag_0', 6), '');
  });

  test('openPicks leaves out kept picks and ignored tags', () => {
    const dict = mtf.emptyDict();
    const other = {typed: 'ha', chosen: 'long_hair', others: ['hat']};
    assert.deepEqual(mtf.openPicks([KOG_PICK, other], dict), [KOG_PICK, other]);
    mtf.keepPick(dict, 'kog', 'tatara_kogasa', 1);
    mtf.ignoreTag(dict, 'long_hair', 1);
    assert.deepEqual(mtf.openPicks([KOG_PICK, other], dict), []);
    // Another text for the same tag is another pick.
    const again = {...KOG_PICK, typed: 'koga'};
    assert.deepEqual(mtf.openPicks([again], dict), [again]);
  });

  test('typedToCheck names the texts that may be tags not in the menu', () => {
    assert.deepEqual(
        mtf.typedToCheck([
          KOG_PICK,
          {typed: 'kogal', chosen: 'tatara_kogasa', others: ['kogal']},
          {typed: 'shirt', chosen: 'tatara_kogasa', others: []},
          {typed: 'shirt', chosen: 'skirt', others: []},
          {typed: 'long_', chosen: 'very_long_hair', others: ['long_hair']},
        ]),
        ['kog', 'shirt']);
  });

  test('largeTagsPath asks for the large tags among the names', () => {
    const url = new URL(mtf.largeTagsPath(['kog', 'shirt']), 'https://x');
    assert.equal(url.pathname, '/tags.json');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      'search[name_space]': 'kog shirt',
      'search[post_count]': '>100',
      'search[is_deprecated]': 'false',
      'only': 'name,post_count',
      'limit': '1000',
    });
  });

  test('largeTagsIn reads only what was asked about', () => {
    assert.deepEqual(
        [...mtf.largeTagsIn([
          {name: 'shirt', post_count: 3102324},
          {name: 'kog', post_count: 100},
          {name: 'other', post_count: 5000},
          {name: 'old', post_count: 5000, is_deprecated: true},
          {name: 'no_count'},
          null,
        ], ['shirt', 'kog', 'old', 'no_count'])],
        ['shirt']);
    assert.deepEqual([...mtf.largeTagsIn(null, ['shirt'])], []);
    assert.deepEqual([...mtf.largeTagsIn({name: 'shirt'}, ['shirt'])], []);
  });

  test('findPicked asks about the added tags with someone to mean', () => {
    const dict = mtf.emptyDict();
    assert.deepEqual(
        mtf.findPicked(
            ['tatara_kogasa', 'solo'], ['1girl', 'solo', 'tatara_kogasa'],
            [KOG_PICK], dict, new Set()),
        [{
          tag: 'tatara_kogasa',
          typed: 'kog',
          candidates: ['kogal', 'koga_mitsuki', 'kogitsunemaru'],
        }]);
    // The tag was on the post before, or did not get onto it.
    assert.deepEqual(
        mtf.findPicked(['solo'], ['tatara_kogasa'], [KOG_PICK], dict,
            new Set()),
        []);
  });

  test('findPicked puts a typed large tag first', () => {
    const dict = mtf.emptyDict();
    const pick = {typed: 'shirt', chosen: 'tatara_kogasa', others: []};
    assert.deepEqual(
        mtf.findPicked(['tatara_kogasa'], ['tatara_kogasa'], [pick], dict,
            new Set(['shirt'])),
        [{tag: 'tatara_kogasa', typed: 'shirt', candidates: ['shirt']}]);
    // Not a large tag: nothing could have been meant.
    assert.deepEqual(
        mtf.findPicked(['tatara_kogasa'], ['tatara_kogasa'], [pick], dict,
            new Set()),
        []);
    const both = {typed: 'kog', chosen: 'tatara_kogasa', others: ['kogal']};
    assert.deepEqual(
        mtf.findPicked(['tatara_kogasa'], ['tatara_kogasa'], [both], dict,
            new Set(['kog']))[0].candidates,
        ['kog', 'kogal']);
  });

  test('findPicked leaves out tags that are on the post', () => {
    const dict = mtf.emptyDict();
    const pick = {typed: 'kog', chosen: 'tatara_kogasa', others: ['kogal']};
    // Both were meant.
    assert.deepEqual(
        mtf.findPicked(['tatara_kogasa', 'kogal'],
            ['kogal', 'tatara_kogasa'], [pick], dict, new Set()),
        []);
    assert.deepEqual(
        mtf.findPicked(['tatara_kogasa'], ['kogal', 'tatara_kogasa'],
            [KOG_PICK], dict, new Set())[0].candidates,
        ['koga_mitsuki', 'kogitsunemaru', 'koganei_niko']);
  });

  test('findPicked follows the dictionary', () => {
    const added = ['tatara_kogasa'];
    const kept = mtf.emptyDict();
    mtf.keepPick(kept, 'kog', 'tatara_kogasa', 1);
    assert.deepEqual(
        mtf.findPicked(added, added, [KOG_PICK], kept, new Set()), []);
    const ignored = mtf.emptyDict();
    mtf.ignoreTag(ignored, 'tatara_kogasa', 1);
    assert.deepEqual(
        mtf.findPicked(added, added, [KOG_PICK], ignored, new Set()), []);
  });

  test('findPicked asks once about a tag picked twice', () => {
    const first = {typed: 'ko', chosen: 'tatara_kogasa', others: ['kogal']};
    const questions = mtf.findPicked(
        ['tatara_kogasa'], ['tatara_kogasa'], [first, KOG_PICK],
        mtf.emptyDict(), new Set());
    assert.equal(questions.length, 1);
    assert.equal(questions[0].typed, 'kog');
  });
});
