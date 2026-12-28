/**
 * @fileoverview Tests of the script's pure functions: reading the tag
 * box, replacing typos and the dictionary. Run with
 * `node --test "MistypedTagFixer/test/*.test.mjs"` from the repository root.
 */

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {describe, test} from 'node:test';

const require = createRequire(import.meta.url);
const mtf = require('../MistypedTagFixer.user.js');

test('the name and version shown are the header\'s', () => {
  const header = readFileSync(
      new URL('../MistypedTagFixer.user.js', import.meta.url), 'utf8')
      .split('// ==/UserScript==')[0];
  const field = name =>
    new RegExp(`^// @${name} +(.+)$`, 'm').exec(header)[1];
  assert.equal(mtf.SCRIPT_NAME, field('name'));
  assert.equal(mtf.SCRIPT_VERSION, field('version'));
});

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
        {to: 'long_hair', addedAt: 10, uses: 0, lastUsedAt: 0, at: 10});
    // Added before somewhere else: it keeps when it was first added.
    assert.equal(mtf.addTypo(dict, 'bleu', 'blue', 20, 0, 3), '');
    assert.deepEqual(
        {...dict.typos.bleu},
        {to: 'blue', addedAt: 3, uses: 0, lastUsedAt: 0, at: 20});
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
    mtf.addTypo(dict, 'x', 'y', 1, null);
    mtf.addTypo(dict, 'b', 'c', 2, null);
    assert.equal(dict.typos.a.to, 'c');
    assert.equal(mtf.replaceTypos('a b', dict.typos).text, 'c c');
    // That is a change of the older pair; the others are as they were.
    assert.deepEqual([dict.typos.a.addedAt, dict.typos.a.at], [1, 2]);
    assert.deepEqual([dict.typos.x.addedAt, dict.typos.x.at], [1, 1]);
  });

  test('addTypo replaces a pair for the same typo', () => {
    const dict = mtf.emptyDict();
    mtf.addTypo(dict, 'a', 'b', 1, null);
    assert.equal(mtf.addTypo(dict, 'a', 'c', 2, null), '');
    assert.equal(dict.typos.a.to, 'c');
  });

  test('addTypo stops ignoring and watching the typo', () => {
    const dict = mtf.emptyDict();
    mtf.ignoreTag(dict, 'a', 1);
    mtf.addWatch(dict, 'a', 'c', 1);
    mtf.addTypo(dict, 'a', 'b', 2, null);
    assert.deepEqual(Object.keys(dict.ignored), []);
    assert.deepEqual(Object.keys(dict.watches), []);
    // Removed, as a sync is to pass on.
    assert.deepEqual(
        [{...dict.removed.ignored}, {...dict.removed.watches}],
        [{a: 2}, {a: 2}]);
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
        {to: 'kogal', addedAt: 5, at: 5});
    assert.equal(mtf.addWatch(dict, 'cat', 'dog', 9, 4), '');
    assert.deepEqual({...dict.watches.cat}, {to: 'dog', addedAt: 4, at: 9});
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
    mtf.keepPick(dict, 'kog', 'tatara_kogasa', 1);
    mtf.unignoreTag(dict, 'rare_tag', 20);
    mtf.removeTypo(dict, 'a', 21);
    mtf.removeWatch(dict, 'c', 22);
    mtf.removePick(dict, 'kog tatara_kogasa', 23);
    // What is not there leaves no removal.
    mtf.removeTypo(dict, 'never_there', 24);
    assert.deepEqual(JSON.parse(JSON.stringify(dict)), {
      version: 1, typos: {}, watches: {}, ignored: {}, picks: {},
      removed: {
        typos: {a: 21}, watches: {c: 22}, ignored: {rare_tag: 20},
        picks: {'kog tatara_kogasa': 23},
      },
    });
  });

  test('adding an entry again forgets its removal', () => {
    const dict = mtf.emptyDict();
    mtf.addTypo(dict, 'a', 'b', 1, null);
    mtf.addWatch(dict, 'c', 'd', 1);
    mtf.ignoreTag(dict, 'e', 1);
    mtf.keepPick(dict, 'f', 'g', 1);
    mtf.removeTypo(dict, 'a', 2);
    mtf.removeWatch(dict, 'c', 2);
    mtf.unignoreTag(dict, 'e', 2);
    mtf.removePick(dict, 'f g', 2);
    mtf.addTypo(dict, 'a', 'b', 3, null);
    mtf.addWatch(dict, 'c', 'd', 3);
    mtf.ignoreTag(dict, 'e', 3);
    mtf.keepPick(dict, 'f', 'g', 3);
    assert.deepEqual(JSON.parse(JSON.stringify(dict.removed)),
        {typos: {}, watches: {}, ignored: {}, picks: {}});
  });

  test('forgetOldRemovals forgets removals a year old', () => {
    const dict = mtf.emptyDict();
    const now = 10 * mtf.REMOVED_KEEP_MS;
    dict.removed.typos.old = now - mtf.REMOVED_KEEP_MS - 1;
    dict.removed.typos.edge = now - mtf.REMOVED_KEEP_MS;
    dict.removed.picks['a b'] = now - 5;
    mtf.forgetOldRemovals(dict, now);
    assert.deepEqual(JSON.parse(JSON.stringify(dict.removed)), {
      typos: {edge: now - mtf.REMOVED_KEEP_MS}, watches: {}, ignored: {},
      picks: {'a b': now - 5},
    });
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
        {version: 1, typos: {}, watches: {}, ignored: {}, picks: {},
          removed: {typos: {}, watches: {}, ignored: {}, picks: {}}});
  });

  test('a dictionary stored before change times reads as one', () => {
    const storage = fakeStorage();
    storage.setItem(mtf.STORAGE_KEY, JSON.stringify({
      version: 1,
      typos: {a: {to: 'b', addedAt: 5, uses: 2, lastUsedAt: 6}},
      watches: {c: {to: 'd', addedAt: 7}},
      ignored: {e: 8},
    }));
    assert.deepEqual(JSON.parse(JSON.stringify(mtf.loadDict(storage))), {
      version: 1,
      // It changed when it was added.
      typos: {a: {to: 'b', addedAt: 5, uses: 2, lastUsedAt: 6, at: 5}},
      watches: {c: {to: 'd', addedAt: 7, at: 7}},
      ignored: {e: 8},
      picks: {},
      removed: {typos: {}, watches: {}, ignored: {}, picks: {}},
    });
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
        good: {to: 'fine', addedAt: 5, uses: 2, lastUsedAt: 6, at: 9},
        no_times: {to: 'fine'},
        'bad name': {to: 'fine'},
        bad_to: {to: 'Not A Tag'},
        same: {to: 'same'},
        not_object: 'fine',
        negative: {to: 'fine', addedAt: -1, uses: 1.5, lastUsedAt: 'x'},
      },
      watches: {good: {to: 'fine', addedAt: 3, at: 'x'}, bad: {to: 5}},
      ignored: {good: 4, 'bad name': 4, odd_time: 'x'},
      picks: {
        'kog tatara_kogasa': 7,
        'hair long_hair': 'x',
        'no_second_half': 7,
        'three halves here': 7,
        'kog Not_A_Tag': 7,
        'Kog kogal': 7,
      },
      removed: {
        typos: {gone: 9, 'bad name': 9, no_time: 'x', zero: 0, good: 10},
        watches: [],
        ignored: {gone: 9},
        picks: {'kog kogal': 9, 'kog': 9},
        extra: {gone: 9},
      },
      extra: true,
    });
    assert.deepEqual(JSON.parse(JSON.stringify(dict)), {
      version: 1,
      typos: {
        good: {to: 'fine', addedAt: 5, uses: 2, lastUsedAt: 6, at: 9},
        no_times: {to: 'fine', addedAt: 0, uses: 0, lastUsedAt: 0, at: 0},
        negative: {to: 'fine', addedAt: 0, uses: 0, lastUsedAt: 0, at: 0},
      },
      watches: {good: {to: 'fine', addedAt: 3, at: 3}},
      ignored: {good: 4, odd_time: 0},
      picks: {'kog tatara_kogasa': 7, 'hair long_hair': 0},
      // A removal with no time, or of what is there, is no removal.
      removed: {
        typos: {gone: 9}, watches: {}, ignored: {gone: 9},
        picks: {'kog kogal': 9},
      },
    });
  });

  test('sanitizeDict keeps the newest removals', () => {
    const typos = {};
    for (let n = 1; n <= mtf.MAX_REMOVED + 3; n++) {
      typos[`t${n}`] = n;
    }
    const dict = mtf.sanitizeDict({removed: {typos}});
    const kept = Object.keys(dict.removed.typos);
    assert.equal(kept.length, mtf.MAX_REMOVED);
    assert.equal(kept.includes('t1'), false);
    assert.equal(kept.includes('t4'), true);
    assert.equal(Object.getPrototypeOf(dict.removed.typos), null);
  });

  test('sanitizeDict takes anything without throwing', () => {
    for (const raw of [null, undefined, 5, 'x', [], {typos: []},
      {typos: null, watches: 5, ignored: 'x', picks: [1]},
      {removed: 5}, {removed: {typos: null}}]) {
      assert.deepEqual(
          JSON.parse(JSON.stringify(mtf.sanitizeDict(raw))),
          {version: 1, typos: {}, watches: {}, ignored: {}, picks: {},
            removed: {typos: {}, watches: {}, ignored: {}, picks: {}}});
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
      'only': 'name,post_count,is_deprecated,category',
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
      'only': 'name,post_count,category',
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

describe('held questions', () => {
  const NOW = 10 * mtf.HOLD_MS;
  const pick = {typed: 'kog', chosen: 'tatara_kogasa', position: 1,
    blind: true, meant: '', others: ['kogal']};
  const watch = {kind: 'watch', tag: 'tatara_kogasa', to: 'kogal', picks: []};
  const picked = {kind: 'pick', tag: 'tatara_kogasa', typed: 'kog',
    candidates: ['kogal', 'koga_mitsuki'], picks: [pick]};
  const typo = {kind: 'typo', tag: 'logn_hair', postCount: 1, picks: []};
  const plain = held => Object.fromEntries(held);

  test('the constants are those decided', () => {
    assert.equal(mtf.HELD_KEY, 'mtf:held');
    assert.equal(mtf.HOLD_MS, 5 * 60 * 1000);
    assert.equal(mtf.MAX_HELD_POSTS, 20);
    assert.equal(mtf.MAX_HELD_QUESTIONS, 50);
  });

  test('sanitizeHeld keeps questions of the right shape', () => {
    const raw = {
      5: {at: NOW, questions: [watch]},
      6: {at: NOW - 1, questions: [picked, typo]},
    };
    assert.deepEqual(plain(mtf.sanitizeHeld(raw, NOW)), raw);
    // Through storage and back.
    assert.deepEqual(
        plain(mtf.sanitizeHeld(JSON.parse(JSON.stringify(raw)), NOW)), raw);
  });

  test('sanitizeHeld leaves out anything else', () => {
    for (const raw of [null, 'x', [], 5, {}, {x: {at: NOW, questions: [typo]}},
      {0: {at: NOW, questions: [typo]}}, {5: [typo]},
      {5: {at: '1', questions: [typo]}}, {5: {at: NOW, questions: typo}},
      {5: {at: NOW, questions: []}}]) {
      assert.equal(
          mtf.sanitizeHeld(raw, NOW).size, 0, JSON.stringify(raw));
    }
    const questions = [
      null, 'typo', {kind: 'typo'}, {kind: 'typo', tag: 'a b', postCount: 1},
      {kind: 'typo', tag: 'no_count'}, {kind: 'typo', tag: 'x', postCount: -1},
      {kind: 'watch', tag: 'solo'}, {kind: 'watch', tag: 'solo', to: 'solo'},
      {kind: 'pick', tag: 'solo', typed: 'sol', candidates: []},
      {kind: 'pick', tag: 'solo', typed: 'sol', candidates: ['solo', 5]},
      {kind: 'pick', tag: 'solo', candidates: ['duo']},
      {kind: 'other', tag: 'solo'},
      typo,
      // One question a tag: the first.
      {...typo, postCount: 2},
      // A question keeps the picks of its tag only, and at most 3
      // candidates, each once.
      {...picked, extra: true,
        candidates: ['a', 'a', 'b', 'tatara_kogasa', 'c', 'd'],
        picks: [pick, {...pick, chosen: 'solo'}, 'x']},
    ];
    assert.deepEqual(
        plain(mtf.sanitizeHeld({5: {at: NOW, questions, more: 1}}, NOW)),
        {5: {at: NOW, questions: [
          typo, {...picked, candidates: ['a', 'b', 'c']},
        ]}});
    assert.deepEqual(plain(mtf.sanitizeHeld(
        {5: {at: NOW, questions: [{...typo, picks: 'none'}]}}, NOW)),
    {5: {at: NOW, questions: [typo]}});
  });

  test('sanitizeHeld lets go 5 minutes after the page was left, but not ' +
      'of this page\'s post', () => {
    const raw = {
      5: {at: NOW - mtf.HOLD_MS, questions: [typo]},
      6: {at: NOW - mtf.HOLD_MS - 1, questions: [typo]},
      // A clock set back.
      7: {at: NOW + mtf.HOLD_MS, questions: [typo]},
      8: {at: NOW + mtf.HOLD_MS + 1, questions: [typo]},
    };
    assert.deepEqual([...mtf.sanitizeHeld(raw, NOW).keys()], [7, 5]);
    assert.deepEqual([...mtf.sanitizeHeld(raw, NOW, 6).keys()], [6, 7, 5]);
  });

  test('sanitizeHeld keeps the posts left last, and this page\'s', () => {
    const raw = {};
    for (let id = 1; id <= mtf.MAX_HELD_POSTS + 5; id++) {
      raw[id] = {at: NOW - id, questions: [typo]};
    }
    const last = mtf.MAX_HELD_POSTS + 5;
    const ids = held => [...held.keys()];
    assert.deepEqual(ids(mtf.sanitizeHeld(raw, NOW)),
        Array.from({length: mtf.MAX_HELD_POSTS}, (unused, n) => n + 1));
    assert.deepEqual(ids(mtf.sanitizeHeld(raw, NOW, last)), [
      last,
      ...Array.from({length: mtf.MAX_HELD_POSTS - 1}, (unused, n) => n + 1),
    ]);
    const many = Array.from({length: mtf.MAX_HELD_QUESTIONS + 5},
        (unused, n) => ({...typo, tag: `typo_${n}`}));
    assert.equal(
        mtf.sanitizeHeld({5: {at: NOW, questions: many}}, NOW)
            .get(5).questions.length,
        mtf.MAX_HELD_QUESTIONS);
  });

  test('heldToAsk: the tag is still on the post', () => {
    const dict = mtf.emptyDict();
    mtf.addWatch(dict, 'tatara_kogasa', 'kogal', 1);
    const tags = ['1girl', 'tatara_kogasa', 'logn_hair'];
    assert.deepEqual(
        mtf.heldToAsk([watch, typo], tags, dict), [watch, typo]);
    assert.deepEqual(mtf.heldToAsk([watch, typo], ['1girl'], dict), []);
    assert.deepEqual(
        mtf.heldToAsk([picked, typo], ['logn_hair'], dict), [typo]);
  });

  test('heldToAsk: a watch pair as it is watched now', () => {
    const tags = ['1girl', 'tatara_kogasa'];
    const dict = mtf.emptyDict();
    assert.deepEqual(mtf.heldToAsk([watch], tags, dict), []);
    mtf.addWatch(dict, 'tatara_kogasa', 'kogal', 1);
    assert.deepEqual(mtf.heldToAsk([watch], tags, dict), [watch]);
    // Both on the post: both were meant.
    assert.deepEqual(mtf.heldToAsk([watch], [...tags, 'kogal'], dict), []);
    const other = mtf.emptyDict();
    mtf.addWatch(other, 'tatara_kogasa', 'koga_mitsuki', 1);
    assert.deepEqual(mtf.heldToAsk([watch], tags, other), []);
  });

  test('heldToAsk: a pick not kept, with the tags not on the post', () => {
    const tags = ['1girl', 'tatara_kogasa'];
    const dict = mtf.emptyDict();
    assert.deepEqual(mtf.heldToAsk([picked], tags, dict), [picked]);
    assert.deepEqual(mtf.heldToAsk([picked], [...tags, 'kogal'], dict),
        [{...picked, candidates: ['koga_mitsuki']}]);
    assert.deepEqual(
        mtf.heldToAsk([picked], [...tags, 'kogal', 'koga_mitsuki'], dict),
        []);
    mtf.keepPick(dict, 'kog', 'tatara_kogasa', 1);
    assert.deepEqual(mtf.heldToAsk([picked], tags, dict), []);
    const ignoring = mtf.emptyDict();
    mtf.ignoreTag(ignoring, 'tatara_kogasa', 1);
    assert.deepEqual(mtf.heldToAsk([picked], tags, ignoring), []);
  });

  test('heldToAsk: a typo not ignored, its pair saved or not', () => {
    const tags = ['1girl', 'logn_hair'];
    const dict = mtf.emptyDict();
    mtf.addTypo(dict, 'logn_hair', 'long_hair', 1, 1);
    assert.deepEqual(mtf.heldToAsk([typo], tags, dict), [typo]);
    const ignoring = mtf.emptyDict();
    mtf.ignoreTag(ignoring, 'logn_hair', 1);
    assert.deepEqual(mtf.heldToAsk([typo], tags, ignoring), []);
  });
});

describe('fixing a post', () => {
  test('tagCheckPath asks for the tag of that name', () => {
    const [path, query] = mtf.tagCheckPath('k-on!_(x)&a').split('?');
    assert.equal(path, '/tags.json');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(query)), {
      'search[name]': 'k-on!_(x)&a',
      'only': 'name,post_count,is_deprecated',
      'limit': '1',
    });
  });

  test('aliasCheckPath asks for the tag the name is an alias of', () => {
    const [path, query] = mtf.aliasCheckPath('k-on!_(x)&a').split('?');
    assert.equal(path, '/tag_aliases.json');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(query)), {
      'search[antecedent_name]': 'k-on!_(x)&a',
      'search[status]': 'active',
      'only': 'consequent_tag[name,post_count,is_deprecated]',
      'limit': '1',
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

describe('counts', () => {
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
    meant: '',
    others: [
      'kogal', 'koga_mitsuki', 'kogitsunemaru', 'koganei_niko',
      'kogure_ruka', 'koga_koharu', 'kogami_akira', 'kogatarou',
    ],
  };

  // A blind pick as a submit's note carries it.
  const KOG_NOTED = {...KOG_PICK, position: 1, blind: true};

  test('blindPick notes a first item the text does not start', () => {
    assert.deepEqual(mtf.blindPick('kog', KOG_MENU), KOG_PICK);
  });

  test('blindPick notes a whole tag that an older menu replaced', () => {
    // The menu is still the one for `kog`.
    assert.deepEqual(
        mtf.blindPick('kogal', KOG_MENU), {
          typed: 'kogal', chosen: 'tatara_kogasa', meant: '',
          others: ['kogal'],
        });
    // The typed tag is not in the menu at all: it is looked up later.
    assert.deepEqual(
        mtf.blindPick('shirt', [item('tatara_kogasa'), item('kogal')]),
        {typed: 'shirt', chosen: 'tatara_kogasa', meant: '', others: []});
  });

  test('blindPick leaves a completed start alone', () => {
    assert.equal(
        mtf.blindPick(
            'long_h', [item('long_hair'), item('long_hair_between_eyes')]),
        null);
    assert.equal(mtf.blindPick('kogal', [item('kogal')]), null);
    assert.equal(mtf.blindPick('kog', []), null);
  });

  // What the site listed for `ichin` on 2026-12-07: two aliases first.
  const ICHIN_MENU = [
    item('asuna_(blue_archive)', {antecedent: 'ichinose_asuna'}),
    item('asuna_(bunny)_(blue_archive)',
        {antecedent: 'ichinose_asuna_(bunny)'}),
    ...[
      'ichinose_shiki', 'ichinose_uruha', 'ichinose_kotomi',
      'ichinomiya_(blantte)', 'ichinose_minori', 'ichininmae_no_lady',
      'ichinose_honami_(youjitsu)', 'ichinose_uruha_(6th_costume)',
    ].map(name => item(name)),
  ];

  test('blindPick notes a tag found by the start of an alias', () => {
    assert.deepEqual(mtf.blindPick('ichin', ICHIN_MENU), {
      typed: 'ichin',
      chosen: 'asuna_(blue_archive)',
      meant: '',
      others: [
        'ichinose_shiki', 'ichinose_uruha', 'ichinose_kotomi',
        'ichinomiya_(blantte)', 'ichinose_minori', 'ichininmae_no_lady',
        'ichinose_honami_(youjitsu)', 'ichinose_uruha_(6th_costume)',
      ],
    });
    // The site's `se`: school_uniform by seifuku.
    assert.deepEqual(
        mtf.blindPick('se', [
          item('school_uniform', {antecedent: 'seifuku'}),
          item('fate_(series)'),
          item('sex'),
          item('serafuku'),
          item('cum', {antecedent: 'semen'}),
        ]),
        {
          typed: 'se', chosen: 'school_uniform', meant: '',
          others: ['sex', 'serafuku'],
        });
  });

  test('blindPick takes an alias or a misspelling typed in full', () => {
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

  test('blindPick: a kept pick asks nothing of a tag the text starts',
      () => {
        const kept = {'kog tatara_kogasa': 5};
        // kogal typed in full after kog was kept for tatara_kogasa.
        assert.equal(
            mtf.blindPick('kogal', [item('kogal'), item('tatara_kogasa')],
                kept),
            null);
        // The menu's order changed: another tag is asked about.
        assert.deepEqual(
            mtf.blindPick(
                'kotone', [item('fujita_kotone'), item('shiomi_kotone')],
                {'kotone shiomi_kotone': 5}),
            {
              typed: 'kotone', chosen: 'fujita_kotone',
              meant: 'shiomi_kotone', others: ['shiomi_kotone'],
            });
      });

  test('blindPick: the first tag with a qualifier is no other tag', () => {
    // What the site listed for `kogasa` on 2026-12-07.
    assert.deepEqual(
        plain(mtf.blindPick('kogasa', [
          item('tatara_kogasa'),
          item('tatara_kogasa_(umbrella)'),
          item('tatara_kogasa_(cosplay)'),
          item('tatara_kogasa_(beach_umbrella_castaway)'),
          item('tatara_kogasa_(umbrella)_(cosplay)'),
        ])).others,
        []);
    // Another tag of the same name with a qualifier still is.
    assert.deepEqual(
        mtf.blindPick(
            'asuna', [item('yuuki_asuna'), item('asuna_(blue_archive)')])
            .others,
        ['asuna_(blue_archive)']);
  });

  test('makePending carries the picks whose tags are still there', () => {
    const picks = [
      KOG_NOTED,
      {typed: 'ha', chosen: 'long_hair', others: ['hat']},
      {typed: 'x', chosen: 'Not A Tag', others: []},
      mtf.notedPick('so', [item('solo'), item('solo_focus')], 1),
    ];
    assert.deepEqual(
        mtf.makePending({
          isUpload: false, postId: 5, oldTagString: '1girl',
          text: '1girl Tatara_Kogasa solo ', picks,
        }, 9).picks,
        [KOG_NOTED, {
          typed: 'so', chosen: 'solo', position: 1, blind: false,
          meant: '', others: [],
        }]);
    assert.deepEqual(
        mtf.makePending({
          isUpload: true, postId: null, oldTagString: null,
          text: 'long_hair', picks,
        }, 9).picks,
        [{
          typed: 'ha', chosen: 'long_hair', position: 1, blind: true,
          meant: '', others: ['hat'],
        }]);
  });

  test('notedPick: the first item is blind when blindPick says so', () => {
    assert.deepEqual(mtf.notedPick('kog', KOG_MENU, 1), KOG_NOTED);
    assert.deepEqual(
        mtf.notedPick('kotone', KOTONE_MENU, 1,
            {'kotone shiomi_kotone': 1}),
        {
          ...mtf.blindPick(
              'kotone', KOTONE_MENU, {'kotone shiomi_kotone': 1}),
          position: 1, blind: true,
        });
    // A kept pick for exactly the text: the tag of that name is one to
    // ask about, though nothing was completed.
    assert.equal(
        mtf.notedPick('kogal', [item('kogal'), item('tatara_kogasa')], 1,
            {'kogal tatara_kogasa': 1}).blind,
        true);
  });

  test('notedPick notes a completed start, not as a blind pick', () => {
    const menu = [item('long_hair'), item('long_hair_between_eyes')];
    assert.deepEqual(mtf.notedPick('long_h', menu, 1), {
      typed: 'long_h', chosen: 'long_hair', position: 1, blind: false,
      meant: '', others: [],
    });
    // The tag a kept pick says the text puts in.
    assert.deepEqual(
        mtf.notedPick('kog', KOG_MENU, 1, {'kog tatara_kogasa': 1}), {
          typed: 'kog', chosen: 'tatara_kogasa', position: 1, blind: false,
          meant: '', others: [],
        });
  });

  test('notedPick: an item further down is never blind', () => {
    assert.deepEqual(mtf.notedPick('kog', KOG_MENU, 2), {
      typed: 'kog', chosen: 'kogal', position: 2, blind: false,
      meant: '', others: [],
    });
    assert.deepEqual(mtf.notedPick('kog', KOG_MENU, 3), {
      typed: 'kog', chosen: 'tsukioka_kogane', position: 3, blind: false,
      meant: '', others: [],
    });
    // No kept pick makes it one.
    assert.equal(
        mtf.notedPick('kog', KOG_MENU, 2, {'kog koga_mitsuki': 1}).blind,
        false);
  });

  test('notedPick leaves alone what is no pick of a tag', () => {
    // The text is the tag: nothing was completed.
    assert.equal(mtf.notedPick('kogal', [item('kogal')], 1), null);
    assert.equal(mtf.notedPick('kogal', KOG_MENU, 2), null);
    // No such item.
    for (const position of [0, -1, 11, 1.5, NaN, undefined, '1']) {
      assert.equal(mtf.notedPick('kog', KOG_MENU, position), null, position);
    }
    assert.equal(mtf.notedPick('kog', [], 1), null);
    // What is no tag, at its own place only.
    const mixed = [item('tatara_kogasa'), item('kogal', {type: 'user'}),
      item('Not A Tag')];
    assert.equal(mtf.notedPick('kog', mixed, 1).chosen, 'tatara_kogasa');
    assert.equal(mtf.notedPick('kog', mixed, 2), null);
    assert.equal(mtf.notedPick('kog', mixed, 3), null);
    // What cannot be typed text.
    for (const typed of ['', 'Kog', '한글']) {
      assert.equal(mtf.notedPick(typed, KOG_MENU, 1), null, typed);
      assert.equal(mtf.notedPick(typed, KOG_MENU, 2), null, typed);
    }
    // A pattern or an abbreviation is a pick by place too, never blind.
    for (const typed of ['kog*', '/lh']) {
      assert.equal(mtf.notedPick(typed, KOG_MENU, 1).blind, false, typed);
    }
  });

  test('sanitizePicks reads a note of 1.0.0 as a blind first pick', () => {
    assert.deepEqual(
        mtf.sanitizePending({kind: 'upload', at: 1, picks: [KOG_PICK]}).picks,
        [KOG_NOTED]);
  });

  test('sanitizePicks keeps a place and whether the pick was blind', () => {
    const pick = fields => ({
      typed: 'kog', chosen: 'tatara_kogasa', meant: 'kogal',
      others: ['kogal'], ...fields,
    });
    const read = fields => {
      const {position, blind, meant, others} = mtf.sanitizePending(
          {kind: 'upload', at: 1, picks: [pick(fields)]}).picks[0];
      return [position, blind, meant, others];
    };
    assert.deepEqual(read({position: 1, blind: true}),
        [1, true, 'kogal', ['kogal']]);
    // What is not blind keeps no tags to offer.
    assert.deepEqual(read({position: 1, blind: false}), [1, false, '', []]);
    assert.deepEqual(read({position: 3, blind: false}), [3, false, '', []]);
    assert.deepEqual(read({position: 5}), [5, false, '', []]);
    // Only the first item's pick can be blind.
    assert.deepEqual(read({position: 2, blind: true}), [2, false, '', []]);
    // A place that cannot be leaves the pick out.
    for (const position of [0, 6, -1, 2.5, '2', null]) {
      assert.deepEqual(
          mtf.sanitizePending({
            kind: 'upload', at: 1, picks: [pick({position, blind: true})],
          }).picks,
          [], String(position));
    }
    // Only `false` says a first pick was not blind.
    for (const blind of [undefined, null, 0, 'no']) {
      assert.equal(read({position: 1, blind})[1], true, String(blind));
    }
  });

  test('sanitizePending keeps only picks of the right shape', () => {
    const many = Array.from(
        {length: 130},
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
    // The first 20 blind ones (1.0.0's notes are blind).
    assert.equal(pending.picks.length, mtf.MAX_BLIND_PICKS);
    assert.equal(mtf.MAX_BLIND_PICKS, 20);
    assert.deepEqual(pending.picks[0], {
      typed: 'kog', chosen: 'tatara_kogasa', position: 1, blind: true,
      meant: '', others: ['kogal'],
    });
    assert.deepEqual(
        mtf.sanitizePending({kind: 'upload', at: 1, picks: 'x'}).picks, []);
  });

  test('sanitizePending keeps 20 blind picks and 100 in all', () => {
    const picks = Array.from({length: 130}, (unused, index) => ({
      typed: 'a', chosen: `tag_${index}`, others: [],
      position: index % 4 === 0 ? 1 : 2, blind: index % 4 === 0,
    }));
    const kept = mtf.sanitizePending({kind: 'upload', at: 1, picks}).picks;
    assert.equal(mtf.MAX_PICKS, 100);
    assert.equal(kept.length, 100);
    assert.equal(kept.filter(pick => pick.blind).length, 20);
    // The first 20 blind ones, and the others in their order.
    assert.equal(kept.filter(pick => pick.blind).at(-1).chosen, 'tag_76');
    assert.deepEqual(
        kept.filter(pick => !pick.blind).slice(0, 2).map(pick => pick.chosen),
        ['tag_1', 'tag_2']);
  });

  test('trimPicks takes out the oldest, a blind one last', () => {
    const notes = blinds => new Map(blinds.map((blind, index) => [
      `tag_${index}`, {chosen: `tag_${index}`, blind},
    ]));
    const tags = map => [...map.keys()].map(tag => Number(tag.slice(4)));
    // 21 blind ones: the oldest goes.
    const blind = notes(Array(21).fill(true));
    mtf.trimPicks(blind);
    assert.deepEqual(tags(blind), Array.from({length: 20}, (u, i) => i + 1));
    // 101 in all: the oldest that is not blind goes, though a blind
    // one is older.
    const mixed = notes([true, ...Array(100).fill(false)]);
    mtf.trimPicks(mixed);
    assert.deepEqual(tags(mixed).slice(0, 3), [0, 2, 3]);
    assert.equal(mixed.size, 100);
    // Within both caps nothing goes.
    const small = notes([true, false, true]);
    mtf.trimPicks(small);
    assert.deepEqual(tags(small), [0, 1, 2]);
  });

  test('readSettings takes only known values', () => {
    const storage = value => ({getItem: () => value});
    const defaults = {questionsShown: 3, pickPositions: 3};
    assert.deepEqual(plain(mtf.readSettings(null)), defaults);
    assert.deepEqual(
        plain(mtf.readSettings(storage('{"questionsShown":0}'))),
        {questionsShown: 0, pickPositions: 3});
    assert.deepEqual(
        plain(mtf.readSettings(storage('{"pickPositions":1}'))),
        {questionsShown: 3, pickPositions: 1});
    assert.deepEqual(
        plain(mtf.readSettings(
            storage('{"questionsShown":1,"pickPositions":5}'))),
        {questionsShown: 1, pickPositions: 5});
    for (const bad of ['{"questionsShown":4}', '{"questionsShown":"1"}',
      '{"pickPositions":4}', '{"pickPositions":0}', '{"pickPositions":"2"}',
      '[]', 'not json', null]) {
      assert.deepEqual(plain(mtf.readSettings(storage(bad))), defaults, bad);
    }
    assert.deepEqual(mtf.QUESTION_LIMITS, [1, 2, 3, 5, 0]);
    assert.deepEqual(mtf.PICK_POSITIONS, [1, 2, 3, 5]);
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
    // A longer text only narrows the menu: the kept pick speaks for
    // it. A shorter one may have meant another tag.
    const longer = {...KOG_PICK, typed: 'kogas'};
    const shorter = {...KOG_PICK, typed: 'ko'};
    assert.deepEqual(mtf.openPicks([longer, shorter], dict), [shorter]);
    // A pick kept for a longer text speaks for that text.
    mtf.keepPick(dict, 'kogas', 'kogasa-san\'s_father', 2);
    assert.deepEqual(mtf.openPicks([longer], dict), [longer]);
  });

  test('menuMatches: the start of a tag or a word of its own', () => {
    for (const name of [
      'kotone_(blue_archive)', 'shiomi_kotone', 'tsunose_kotone',
      'a_kotone_(x)', 'kotonex_kotone',
    ]) {
      assert.equal(mtf.menuMatches(name, 'kotone'), true, name);
    }
    for (const name of ['kotonoha_akane', 'akotone', 'shiomi_kotonex']) {
      assert.equal(mtf.menuMatches(name, 'kotone'), false, name);
    }
    assert.equal(mtf.menuMatches('tsukioka_kogane', 'kog'), false);
    assert.equal(mtf.menuMatches('kogal', 'kog'), true);
  });

  // What the site listed for `kotone` on 2026-12-07: fujita_kotone had
  // just come above shiomi_kotone.
  const KOTONE_MENU = [
    item('fujita_kotone'),
    item('shiomi_kotone'),
    item('lyra_(pokemon)', {antecedent: 'kotone_(pokemon)'}),
    item('kotone_(blue_archive)'),
    item('tsunose_kotone'),
    item('kotone_(kotone11152)'),
    item('tenjin_kotone'),
    item('kotone_a'),
  ];

  test('blindPick offers the tags that have the text as a word', () => {
    assert.deepEqual(mtf.blindPick('kotone', KOTONE_MENU), {
      typed: 'kotone',
      chosen: 'fujita_kotone',
      meant: '',
      others: [
        'shiomi_kotone', 'kotone_(blue_archive)', 'tsunose_kotone',
        'kotone_(kotone11152)', 'tenjin_kotone', 'kotone_a',
      ],
    });
  });

  test('keptPickFor takes the longest kept text, then the latest', () => {
    const picks = {
      'ko kimono': 1,
      'kot shiomi_kotone': 2,
      'kot fujita_kotone': 3,
      'kotone_b shiomi_kotone': 4,
      'bad': 5,
    };
    assert.deepEqual(
        plain(mtf.keptPickFor(picks, 'kotone')),
        {typed: 'kot', chosen: 'fujita_kotone'});
    assert.deepEqual(
        plain(mtf.keptPickFor(picks, 'ko')), {typed: 'ko', chosen: 'kimono'});
    assert.equal(mtf.keptPickFor(picks, 'k'), null);
    assert.equal(mtf.keptPickFor({}, 'kotone'), null);
  });

  test('blindPick follows a kept pick for the text', () => {
    // shiomi_kotone was kept for `kotone` while it came first.
    const picks = {'kotone shiomi_kotone': 1};
    assert.deepEqual(mtf.blindPick('kotone', KOTONE_MENU, picks), {
      typed: 'kotone',
      chosen: 'fujita_kotone',
      meant: 'shiomi_kotone',
      others: [
        'shiomi_kotone', 'kotone_(blue_archive)', 'tsunose_kotone',
        'kotone_(kotone11152)', 'tenjin_kotone', 'kotone_a',
      ],
    });
    // The kept tag is put in, by this text or a longer one.
    assert.equal(
        mtf.blindPick('kotone', [item('shiomi_kotone')], picks), null);
    assert.equal(
        mtf.blindPick('kogas', KOG_MENU, {'kog tatara_kogasa': 1}), null);
    // Another tag that starts with the text is asked about too.
    assert.deepEqual(
        mtf.blindPick('kog', [item('kogal'), item('tatara_kogasa')],
            {'kog tatara_kogasa': 1}),
        {typed: 'kog', chosen: 'kogal', meant: 'tatara_kogasa', others: []});
    // What is no tag is not.
    assert.equal(
        mtf.blindPick('kog', [item('kogal', {type: 'user'})],
            {'kog tatara_kogasa': 1}),
        null);
  });

  test('keepPick takes the place of the text\'s other pick', () => {
    const dict = mtf.emptyDict();
    mtf.keepPick(dict, 'kotone', 'shiomi_kotone', 1);
    mtf.keepPick(dict, 'koto', 'shiomi_kotone', 1);
    mtf.keepPick(dict, 'kotone', 'fujita_kotone', 2);
    assert.deepEqual(
        plain(dict.picks),
        {'koto shiomi_kotone': 1, 'kotone fujita_kotone': 2});
    assert.deepEqual(
        plain(dict.removed.picks), {'kotone shiomi_kotone': 2});
  });

  test('findPicked offers the kept tag first', () => {
    const pick = {
      typed: 'kotone', chosen: 'fujita_kotone', meant: 'shiomi_kotone',
      others: ['shiomi_kotone', 'kotone_(blue_archive)', 'tsunose_kotone'],
    };
    assert.deepEqual(
        plain(mtf.findPicked(
            ['fujita_kotone'], ['fujita_kotone'], [pick], mtf.emptyDict(),
            new Set(['kotone']))),
        [{
          tag: 'fujita_kotone',
          typed: 'kotone',
          candidates: [
            'shiomi_kotone', 'kotone', 'kotone_(blue_archive)',
          ],
        }]);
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
    // A pick that is not blind was not put in in place of the text.
    assert.deepEqual(
        mtf.typedToCheck([
          {typed: 'shirt', chosen: 'skirt', position: 2, blind: false,
            meant: '', others: []},
        ]),
        []);
  });

  test('findPicked asks nothing about a pick that is not blind', () => {
    const dict = mtf.emptyDict();
    const added = ['kogal', 'tatara_kogasa'];
    const notBlind = [
      mtf.notedPick('kog', KOG_MENU, 2),
      mtf.notedPick('kog', KOG_MENU, 1, {'kog tatara_kogasa': 1}),
    ];
    assert.deepEqual(
        mtf.findPicked(added, added, notBlind, dict, new Set(['kog'])), []);
    // The blind pick of the same tag still is asked about.
    assert.deepEqual(
        mtf.findPicked(added, added, [...notBlind, KOG_NOTED], dict,
            new Set()).map(question => question.tag),
        ['tatara_kogasa']);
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

describe('typing habits', () => {
  const DAY = 20000;
  const pick = (typed, chosen, position = 1) =>
    ({typed, chosen, position, blind: false, meant: '', others: []});
  const habits = entries => ({prunedDay: DAY, entries});

  test('the constants are those decided', () => {
    assert.equal(mtf.MAX_HABITS, 10000);
    assert.equal(mtf.HABIT_EVICT_MIN, 10);
    assert.equal(mtf.HABIT_KEEP_MS, 90 * 24 * 60 * 60 * 1000);
    assert.equal(mtf.HABITS_KEY, 'mtf:habits');
    assert.equal(mtf.dayOf(90 * 24 * 60 * 60 * 1000 + 5), 90);
  });

  test('isHabitText: typed text of 3 or more, no pattern', () => {
    for (const typed of ['hat', 'hatsub', 'long_h', 'k-on', 'a_(b']) {
      assert.equal(mtf.isHabitText(typed), true, typed);
    }
    for (const typed of ['ha', '', 'kog*', '/lh', 'Hats', '한글', 5]) {
      assert.equal(mtf.isHabitText(typed), false, String(typed));
    }
  });

  test('countHabits counts a pair once more, with today and its place',
      () => {
        const record = habits({'hatsub x': [2, DAY - 5, 1]});
        mtf.countHabits(record, [
          pick('hatsub', 'x', 3),
          pick('hatsub', 'hatsuboshi_gakuen_school_uniform'),
          pick('ha', 'hat'),
          pick('kog*', 'tatara_kogasa'),
          pick('kog', 'Not A Tag'),
        ], DAY);
        assert.deepEqual(record.entries, {
          'hatsub x': [3, DAY, 3],
          'hatsub hatsuboshi_gakuen_school_uniform': [1, DAY, 1],
        });
        // The entry counted last goes to the end.
        mtf.countHabits(record, [pick('hatsub', 'x')], DAY);
        assert.deepEqual(Object.keys(record.entries), [
          'hatsub hatsuboshi_gakuen_school_uniform', 'hatsub x',
        ]);
        assert.deepEqual(record.entries['hatsub x'], [4, DAY, 1]);
      });

  test('a pair counts in the same save as often as it is in it', () => {
    const record = habits({});
    mtf.countHabits(record, [pick('kog', 'kogal'), pick('kog', 'kogal')],
        DAY);
    assert.deepEqual(record.entries, {'kog kogal': [2, DAY, 1]});
  });

  test('pruneHabits forgets what was unused for 90 days, once a day',
      () => {
        const entries = () => ({
          'old tag_a': [50, DAY - 91, 1],
          'edge tag_b': [1, DAY - 90, 1],
          'kept tag_c': [1, DAY - 89, 1],
          'new tag_d': [1, DAY, 1],
        });
        const record = {prunedDay: DAY - 1, entries: entries()};
        mtf.pruneHabits(record, DAY);
        assert.deepEqual(Object.keys(record.entries),
            ['kept tag_c', 'new tag_d']);
        assert.equal(record.prunedDay, DAY);
        // Pruned today already: nothing more until tomorrow.
        const again = {prunedDay: DAY, entries: entries()};
        mtf.pruneHabits(again, DAY);
        assert.equal(Object.keys(again.entries).length, 4);
        // What would go is not counted as kept meanwhile.
        assert.equal(mtf.liveHabits(again, DAY), 2);
      });

  test('pruneHabits: over the cap, few uses go first, oldest first', () => {
    const record = habits({
      'aaa many_old': [10, DAY - 80, 1],
      'bbb few_new': [9, DAY, 1],
      'ccc few_old': [1, DAY - 3, 1],
      'ddd many_new': [40, DAY, 1],
      'eee few_mid': [3, DAY - 1, 1],
    });
    mtf.pruneHabits(record, DAY, 3);
    assert.deepEqual(Object.keys(record.entries),
        ['aaa many_old', 'bbb few_new', 'ddd many_new']);
    // With no entry of few uses left, the oldest of the rest.
    mtf.pruneHabits(record, DAY, 1);
    assert.deepEqual(Object.keys(record.entries), ['ddd many_new']);
  });

  test('pruneHabits: among the same day, the one counted first goes', () => {
    const record = habits({
      'aaa x': [1, DAY, 1], 'bbb x': [1, DAY, 1], 'ccc x': [1, DAY, 1],
    });
    mtf.pruneHabits(record, DAY, 2);
    assert.deepEqual(Object.keys(record.entries), ['bbb x', 'ccc x']);
  });

  test('pruneHabits keeps a full record at its cap', () => {
    const entries = {};
    for (let index = 0; index < mtf.MAX_HABITS + 10; index++) {
      entries[`typed${index} tag_${index}`] =
          [index % 20 + 1, DAY - (index % 50), 1];
    }
    const record = habits({...entries});
    mtf.pruneHabits(record, DAY);
    assert.equal(Object.keys(record.entries).length, mtf.MAX_HABITS);
    // The ten gone had fewer than 10 uses.
    const gone = Object.keys(entries).filter(
        key => !Object.hasOwn(record.entries, key));
    assert.equal(gone.length, 10);
    assert.ok(gone.every(key => entries[key][0] < 10));
  });

  test('sanitizeHabits keeps only entries of the right shape', () => {
    const raw = {
      v: 1,
      prunedDay: DAY - 2,
      entries: {
        'hatsub hatsuboshi_gakuen_school_uniform': [3, DAY - 1, 2],
        'future tag_a': [1, DAY + 400, 1],
        'big tag_b': [1e9, DAY, 1],
        'ha hat': [1, DAY, 1],
        'kog* tag_c': [1, DAY, 1],
        'Bad Key': [1, DAY, 1],
        'zero tag_d': [0, DAY, 1],
        'place tag_e': [1, DAY, 4],
        'float tag_f': [1.5, DAY, 1],
        'neg tag_g': [1, -1, 1],
        'obj tag_h': {count: 1},
        // Unused 90 days: gone, though not pruned yet.
        'stale tag_i': [50, DAY - 90, 1],
        'aging tag_j': [1, DAY - 89, 1],
      },
    };
    assert.deepEqual(mtf.sanitizeHabits(raw, DAY), {
      prunedDay: DAY - 2,
      entries: {
        'hatsub hatsuboshi_gakuen_school_uniform': [3, DAY - 1, 2],
        'future tag_a': [1, DAY, 1],
        'big tag_b': [1000000, DAY, 1],
        'place tag_e': [1, DAY, 4],
        'aging tag_j': [1, DAY - 89, 1],
      },
    });
    for (const bad of [null, 'x', [], {v: 2, entries: {}}, {entries: {}}]) {
      assert.deepEqual(
          mtf.sanitizeHabits(bad, DAY), mtf.emptyHabits(), String(bad));
    }
    // A pruning day ahead is pulled back.
    assert.equal(
        mtf.sanitizeHabits({v: 1, prunedDay: DAY + 9, entries: {}}, DAY)
            .prunedDay,
        DAY);
  });

  test('sanitizeHabits keeps the latest of what is far too much', () => {
    const entries = {};
    const total = 4 * mtf.MAX_HABITS + 3;
    for (let index = 0; index < total; index++) {
      entries[`typed${index} tag_${index}`] = [1, DAY, 1];
    }
    const kept = Object.keys(
        mtf.sanitizeHabits({v: 1, prunedDay: DAY, entries}, DAY).entries);
    assert.equal(kept.length, 4 * mtf.MAX_HABITS);
    assert.equal(kept[0], 'typed3 tag_3');
    assert.equal(kept.at(-1), `typed${total - 1} tag_${total - 1}`);
  });

  test('storedHabits round-trips through sanitizeHabits', () => {
    const record = habits({'hatsub x': [3, DAY, 2]});
    assert.deepEqual(
        mtf.sanitizeHabits(
            JSON.parse(JSON.stringify(mtf.storedHabits(record))), DAY),
        record);
  });
});

describe('slips of a key', () => {
  const DAY = 20000;
  const pick = (typed, chosen, position = 1) =>
    ({typed, chosen, position, blind: false, meant: '', others: []});
  const neighbours = char => [...mtf.keyNeighbours().get(char) ?? []].sort();

  test('the table is symmetric', () => {
    for (const [char, others] of mtf.keyNeighbours()) {
      for (const other of others) {
        assert.ok(mtf.keyNeighbours().get(other)?.has(char),
            `${char} ${other}`);
      }
    }
  });

  test('the letters are those of the work document', () => {
    // A computer's rows and a phone's, where the third row sits half a
    // key further right.
    const expected = {
      q: 'aw', w: 'aeqs', e: 'drsw', r: 'detf', t: 'fgry',
      y: 'ghtu', u: 'hijy', i: 'jkou', o: 'iklp', p: 'lo',
      a: 'qswz', s: 'adewxz', d: 'cefrsxz', f: 'cdgrtvx',
      g: 'bcfhtvy', h: 'bgjnuvy', j: 'bhikmnu', k: 'ijlmno',
      l: 'kmop', z: 'adsx', x: 'cdfsz', c: 'dfgvx', v: 'bcfgh',
      b: 'ghjnv', n: 'bhjkm', m: 'jkln',
    };
    for (const [char, letters] of Object.entries(expected)) {
      assert.equal(
          neighbours(char).filter(other => /[a-z]/.test(other)).join(''),
          [...letters].sort().join(''), char);
    }
  });

  test('the number row and the punctuation have neighbours', () => {
    const expect = (char, chars) =>
      assert.deepEqual(neighbours(char), [...chars].sort(), char);
    expect('1', ['!', '2', '`', 'q']);
    expect('9', ['(', '0', '8', 'i', 'o']);
    // A letter typed with Shift held reaches the shifted digits.
    expect('q', ['!', '1', '2', '@', 'a', 'w']);
    // With Shift: `_` is on the key of `-`, and `-` is a neighbour.
    expect('_', [')', '+', '-', 'p', '{']);
    expect('(', ['*', ')', '9', 'i', 'o']);
    expect(')', ['(', '0', '_', 'o', 'p']);
    expect('-', ['0', '=', '[', '_', 'p']);
    expect("'", ['"', ';', '[', ']', '/']);
    expect('.', [',', '/', ';', '>', 'l']);
    expect('`', ['1', '~']);
    // A letter with Shift held is the same letter.
    assert.ok(!mtf.keyNeighbours().get('a').has('a'));
  });

  test('isSlip: one key off, no more', () => {
    // On a phone b is under h; on a computer g is next to it.
    assert.equal(mtf.isSlip('batsub', 'hatsub'), true);
    assert.equal(mtf.isSlip('gatsub', 'hatsub'), true);
    assert.equal(mtf.isSlip('ratsub', 'hatsub'), false);
    assert.equal(mtf.isSlip('hatsun', 'hatsub'), true);
    assert.equal(mtf.isSlip('2gi', '1gi'), true);
    assert.equal(mtf.isSlip('long-', 'long_'), true);
    assert.equal(mtf.isSlip('hatsub', 'hatsub'), false);
    assert.equal(mtf.isSlip('gatsun', 'hatsub'), false);
    assert.equal(mtf.isSlip('hatsu', 'hatsub'), false);
    assert.equal(mtf.isSlip('hqtsub', 'hatsub'), true);
    assert.equal(mtf.isSlip('hptsub', 'hatsub'), false);
  });

  test('isSlipOf: the habit\'s text, and what follows it', () => {
    const uniform = 'hatsuboshi_gakuen_school_uniform';
    assert.equal(mtf.isSlipOf('gatsub', 'hatsub', uniform), true);
    assert.equal(mtf.isSlipOf('gats', 'hatsub', uniform), true);
    // A habit typed shorter goes on along the tag.
    assert.equal(mtf.isSlipOf('gatsubo', 'hatsub', uniform), true);
    // Another word of the tag is not what the user types for it.
    assert.equal(mtf.isSlipOf('fakuen', 'hatsub', uniform), false);
    assert.equal(mtf.isSlipOf('fakuen', 'gakuen', uniform), true);
    assert.equal(mtf.isSlipOf('fakuen_s', 'gakuen', uniform), true);
    assert.equal(mtf.isSlipOf('akuen', 'hatsub', uniform), false);
    // A habit's text in the middle of a word is not followed.
    assert.equal(mtf.isSlipOf('btsubos', 'atsub', uniform), false);
    // An alias typed for the tag, and no further.
    assert.equal(
        mtf.isSlipOf('sajura', 'sakura', 'cherry_blossoms'), true);
    assert.equal(
        mtf.isSlipOf('sajurab', 'sakura', 'cherry_blossoms'), false);
    assert.equal(mtf.isSlipOf('sakura', 'sakura', 'cherry_blossoms'),
        false);
  });

  test('menuMayList: a word of the tag starts with the text', () => {
    assert.equal(mtf.menuMayList('hatsuboshi_gakuen', 'gaku'), true);
    assert.equal(mtf.menuMayList('hatsuboshi_gakuen', 'hats'), true);
    assert.equal(mtf.menuMayList('hatsuboshi_gakuen', 'akuen'), false);
    assert.deepEqual(mtf.wordStarts('a_(b)_c'), [0, 2, 3, 5, 6]);
  });

  test('isTrusted from HABIT_MIN uses', () => {
    const habits = {prunedDay: DAY, entries: {
      'kog tatara_kogasa': [3, DAY, 1], 'kogas tatara_kogasa': [2, DAY, 1],
    }};
    assert.equal(mtf.HABIT_MIN, 3);
    assert.equal(mtf.isTrusted(pick('kog', 'tatara_kogasa'), habits), true);
    assert.equal(
        mtf.isTrusted(pick('kogas', 'tatara_kogasa'), habits), false);
    assert.equal(mtf.isTrusted(pick('kog', 'kogal'), habits), false);
    assert.equal(mtf.isTrusted(pick('kog', 'tatara_kogasa'), null), false);
  });

  const UNIFORM = 'hatsuboshi_gakuen_school_uniform';
  const HABITS = {prunedDay: DAY, entries: {
    [`hatsub ${UNIFORM}`]: [12, DAY, 1],
    'hatsun hatsune_miku': [40, DAY, 2],
    'gatsu gatsu_(artist)': [1, DAY, 1],
    'katsub katsubu_(series)': [5, DAY, 1],
  }};

  test('slipCandidates: the user\'s cases', () => {
    const none = new Set();
    // batsub → batsubyou: b is under h on a phone.
    assert.deepEqual(
        mtf.slipCandidates(pick('batsub', 'batsubyou'), HABITS, none, 10),
        [UNIFORM]);
    // gatsub → gatsubi: g is next to h; katsub is not a slip (k–g no).
    assert.deepEqual(
        mtf.slipCandidates(pick('gatsub', 'gatsubi'), HABITS, none, 10),
        [UNIFORM]);
    // On the post already: both were meant.
    assert.deepEqual(
        mtf.slipCandidates(pick('gatsub', 'gatsubi'), HABITS,
            new Set([UNIFORM]), 10), []);
  });

  test('slipCandidates: not for short texts, large tags or usual ones',
      () => {
        const none = new Set();
        const habits = {prunedDay: DAY, entries: {
          ...HABITS.entries,
          'bre breasts': [50, DAY, 1],
          'gatsub gatsubi': [1, DAY, 1],
        }};
        assert.equal(mtf.SLIP_TYPED_MIN, 5);
        assert.equal(mtf.SLIP_SMALL_MAX, 1000);
        // Four letters one key off reach too many habits.
        assert.deepEqual(
            mtf.slipCandidates(pick('gre', 'green_eyes'), habits, none, 10),
            []);
        assert.deepEqual(
            mtf.slipCandidates(pick('gats', 'gatsubi'), habits, none, 10),
            []);
        assert.deepEqual(
            mtf.slipCandidates(pick('gatsu', 'gatsubi'), habits, none, 10),
            [UNIFORM, 'hatsune_miku']);
        const slip = pick('gatsub', 'gatsubi');
        assert.deepEqual(
            mtf.slipCandidates(slip, habits, none, 1000), [UNIFORM]);
        // A tag on many posts, or of posts not known.
        assert.deepEqual(mtf.slipCandidates(slip, habits, none, 1001), []);
        assert.deepEqual(mtf.slipCandidates(slip, habits, none, null), []);
        // A tag the user takes by habit, from any text.
        const usual = {prunedDay: DAY, entries: {
          ...habits.entries, 'gatsubi_ gatsubi': [3, DAY, 1]}};
        assert.deepEqual(mtf.slipCandidates(slip, usual, none, 10), []);
      });

  test('slipCandidates: uses, the ratio and the place decide', () => {
    const habits = {prunedDay: DAY, entries: {
      'hatsub tag_a': [3, DAY, 1],
      'hatsub tag_b': [9, DAY, 2],
      'hatsub tag_c': [2, DAY, 1],
      'gatsub gatsubi': [2, DAY, 1],
    }};
    // own 2: (2 + 1) × 3 = 9 uses needed.
    assert.deepEqual(
        mtf.slipCandidates(pick('gatsub', 'gatsubi'), habits, new Set(), 10),
        ['tag_b']);
    // With no habit of its own, 3; the same place first.
    assert.deepEqual(
        mtf.slipCandidates(pick('gatsub', 'other_tag', 1), habits,
            new Set(), 10),
        ['tag_a', 'tag_b']);
    assert.deepEqual(
        mtf.slipCandidates(pick('gatsub', 'other_tag', 2), habits,
            new Set(), 10),
        ['tag_b', 'tag_a']);
    // What cannot be a habit's text asks nothing.
    assert.deepEqual(
        mtf.slipCandidates(pick('ga', 'other_tag'), habits, new Set(), 10),
        []);
  });

  test('slipCandidates leaves out a tag the menu may have listed', () => {
    const habits = {prunedDay: DAY, entries: {
      'hatsun gatsun_word': [9, DAY, 1],
    }};
    // `gatsun` starts gatsun_word: it was in the menu.
    assert.deepEqual(
        mtf.slipCandidates(pick('gatsun', 'x_tag'), habits, new Set(), 10),
        []);
  });

  const SMALL = () => ({postCount: 10});

  test('findPicked asks about a slip, and not about a trusted pick', () => {
    const dict = mtf.emptyDict();
    const slip = pick('gatsub', 'gatsubi');
    assert.deepEqual(
        mtf.findPicked(['gatsubi'], ['gatsubi'], [slip], dict, new Set(),
            HABITS, SMALL),
        [{tag: 'gatsubi', typed: 'gatsub', candidates: [UNIFORM]}]);
    // The tag's posts not known: no slip.
    assert.deepEqual(
        mtf.findPicked(['gatsubi'], ['gatsubi'], [slip], dict, new Set(),
            HABITS),
        []);
    // Without habits, a pick that is not blind asks nothing.
    assert.deepEqual(
        mtf.findPicked(['gatsubi'], ['gatsubi'], [slip], dict, new Set()),
        []);
    // A trusted pick asks nothing, a blind one neither.
    const trusted = {...HABITS, entries: {...HABITS.entries,
      'gatsub gatsubi': [3, DAY, 1]}};
    assert.deepEqual(
        mtf.findPicked(['gatsubi'], ['gatsubi'],
            [{...slip, blind: true, others: ['gatsubu']}], dict, new Set(),
            trusted, SMALL),
        []);
    // A kept pick or an ignored tag asks nothing either.
    const kept = mtf.emptyDict();
    mtf.keepPick(kept, 'gatsub', 'gatsubi', 1);
    assert.deepEqual(
        mtf.findPicked(['gatsubi'], ['gatsubi'], [slip], kept, new Set(),
            HABITS, SMALL),
        []);
  });

  test('findPicked: the kept pick\'s tag, the slips, the menu\'s tags',
      () => {
        const blind = {...pick('gatsub', 'gatsubi'), blind: true,
          meant: 'gatsu_meant', others: ['gatsubu', 'gatsuby']};
        assert.deepEqual(
            mtf.findPicked(['gatsubi'], ['gatsubi'], [blind],
                mtf.emptyDict(), new Set(), HABITS, SMALL)[0].candidates,
            ['gatsu_meant', UNIFORM, 'gatsubu']);
      });

  test('findPicked: the lookup\'s tags after the slips', () => {
    const dict = mtf.emptyDict();
    const found = new Map([['gatsub gatsubi', ['gatsu_found', UNIFORM]]]);
    const blind = {...pick('gatsub', 'gatsubi'), blind: true,
      meant: 'gatsu_meant', others: ['gatsubu', 'gatsuby']};
    const candidates = (picks, large, habits) => mtf.findPicked(
        ['gatsubi'], ['gatsubi'], picks, dict, new Set(large), habits,
        SMALL, found)[0].candidates;
    assert.deepEqual(candidates([blind], [], HABITS),
        ['gatsu_meant', UNIFORM, 'gatsu_found']);
    // Before the typed text that is a large tag and the menu's others.
    assert.deepEqual(
        candidates([{...blind, meant: ''}], ['gatsub'], null),
        ['gatsu_found', UNIFORM, 'gatsub']);
    // A pick that is not blind is asked about with them alone.
    assert.deepEqual(
        candidates([pick('gatsub', 'gatsubi')], ['gatsub'], null),
        ['gatsu_found', UNIFORM]);
    // Another text's lookup says nothing of this pick; a tag on the post
    // is left out; a trusted pick asks nothing.
    assert.deepEqual(
        mtf.findPicked(['gatsubi'], ['gatsubi'],
            [pick('gatsun', 'gatsubi')], dict, new Set(), null, SMALL,
            found),
        []);
    assert.deepEqual(
        mtf.findPicked(['gatsubi'], ['gatsubi', 'gatsu_found'],
            [pick('gatsub', 'gatsubi')], dict, new Set(), null, SMALL,
            found)[0].candidates,
        [UNIFORM]);
    const trusted = {...HABITS, entries: {...HABITS.entries,
      'gatsub gatsubi': [3, DAY, 1]}};
    assert.deepEqual(
        mtf.findPicked(['gatsubi'], ['gatsubi'],
            [pick('gatsub', 'gatsubi')], dict, new Set(), trusted, SMALL,
            found),
        []);
  });
});

describe('slip lookup', () => {
  const pick = (typed, chosen, position = 1) =>
    ({typed, chosen, position, blind: false, meant: '', others: []});

  test('the constants are those decided', () => {
    assert.equal(mtf.LOOKUP_TYPED_MIN, 4);
    assert.equal(mtf.SLIP_VERIFY, 3);
    assert.equal(mtf.SLIP_CONTEXT_RATIO, 10);
    assert.equal(mtf.SLIP_CONTEXT_MIN, 5);
    assert.equal(mtf.SLIP_WIDE_RATIO, 100);
    assert.equal(mtf.SLIP_COUNT_BUDGET, 10);
    assert.equal(mtf.SLIP_SEARCH_MAX, 5);
    assert.equal(mtf.SLIP_WAIT_MS, 4000);
    assert.equal(mtf.SLIP_COUNTS_KEY, 'mtf:slip-counts');
    assert.equal(mtf.TRIAL_LOG_KEY, 'mtf:slip-log');
  });

  test('slipRegex: one key off at each place', () => {
    assert.equal(mtf.slipRegex('batsub'),
        '^([ghjnv]atsub|b[qswz]tsub|ba([56fgry]|\\%|\\^)sub|' +
        'bat[adewxz]ub|bats([78hijy]|\\&)b|batsu[ghjnv])');
    // Punctuation is escaped, outside brackets; `*` and `,` never come.
    assert.equal(mtf.slipRegex('a.b(c'),
        '^([qswz]\\.b\\(c|a(l|\\/|\\;|\\>)b\\(c|a\\.[ghjnv]\\(c|' +
        'a\\.b([9io]|\\))c|a\\.b\\([dfgvx])');
    assert.ok(!mtf.slipRegex('kamome').includes(','));
    assert.ok(!mtf.slipRegex('tatara').includes('\\*'));
    assert.equal(mtf.placeOf(['x']), 'x');
    assert.equal(mtf.placeOf(['.']), '\\.');
    assert.equal(mtf.placeOf(['-', 'p', '0']), '([0p]|\\-)');
    // Only the first 12 characters are varied.
    const long = mtf.slipRegex('abcdefghijklmnop');
    assert.ok(long.startsWith('^([qswz]bcdefghijkl|'));
    assert.ok(long.endsWith('|abcdefghijk([kmop]|\\.|\\:|\\;|\\<|\\>))'));
    assert.ok(!long.includes('mnop'));
  });

  test('the requests', () => {
    const search = new URL(mtf.slipSearchPath('^(x)'), 'https://d.test');
    assert.equal(search.pathname, '/tags.json');
    assert.deepEqual(Object.fromEntries(search.searchParams), {
      'search[name_regex]': '^(x)',
      'search[hide_empty]': 'true',
      'search[is_deprecated]': 'false',
      'search[order]': 'count',
      'only': 'name,post_count,category',
      'limit': '20',
    });
    assert.equal(mtf.countPath('gakuen_idolmaster', 'batsubyou'),
        '/counts/posts.json?tags=gakuen_idolmaster+batsubyou');
    assert.equal(mtf.countIn({counts: {posts: 5348}}), 5348);
    for (const bad of [{counts: {posts: null}}, {}, null, {counts: 3},
      {counts: {posts: -1}}, {counts: {posts: '3'}}]) {
      assert.equal(mtf.countIn(bad), null, JSON.stringify(bad));
    }
  });

  test('lookupCandidates: the largest that may have been meant', () => {
    const rows = [
      {name: 'small_tag', post_count: 3, category: 0},
      {name: 'hatsuboshi_gakuen_school_uniform', post_count: 5350,
        category: 0},
      {name: 'batsubyou', post_count: 432, category: 4},
      {name: 'on_post', post_count: 9000, category: 0},
      {name: 'natsuba002', post_count: 172, category: 1},
      {name: 'x_batsub_y', post_count: 800, category: 0},
      {name: 'tatsubon', post_count: 159, category: 1},
      {name: 'Bad Name', post_count: 9999},
      'junk',
    ];
    assert.deepEqual(
        mtf.lookupCandidates(rows, pick('batsub', 'batsubyou'),
            new Set(['on_post'])),
        [
          {name: 'hatsuboshi_gakuen_school_uniform', postCount: 5350,
            category: 0},
          {name: 'natsuba002', postCount: 172, category: 1},
          {name: 'tatsubon', postCount: 159, category: 1},
        ]);
    assert.deepEqual(
        mtf.lookupCandidates('error', pick('batsub', 'x'), new Set()), []);
  });

  test('contextTags: the largest copyright, then character', () => {
    const tags = new Map([
      ['original', {category: 3, postCount: 900000}],
      ['gakuen_idolmaster', {category: 3, postCount: 9000}],
      ['idolmaster', {category: 3, postCount: 500000}],
      ['hanami_saki', {category: 4, postCount: 3000}],
      ['batsubyou', {category: 4, postCount: 432}],
      ['1girl', {category: 0, postCount: 7000000}],
    ]);
    assert.deepEqual(mtf.contextTags(tags, 'batsubyou'),
        ['idolmaster', 'hanami_saki']);
    // The picked tag is never its own context.
    assert.deepEqual(mtf.contextTags(tags, 'hanami_saki'),
        ['idolmaster', 'batsubyou']);
    assert.deepEqual(
        mtf.contextTags(new Map([['1girl', {category: 0, postCount: 1}]]),
            'x'), []);
  });

  test('judgeContext: the cases of the design', () => {
    const judge = (chosen, count) => mtf.judgeContext(chosen, {c: count});
    assert.deepEqual(judge(0, 108), {decided: true, asks: ['c']});
    assert.deepEqual(judge(3, 40), {decided: true, asks: ['c']});
    // Too few to tell: the next context.
    assert.deepEqual(judge(0, 2), {decided: false, asks: []});
    assert.deepEqual(judge(0, 0), {decided: false, asks: []});
    // The picked tag common there: that is the answer.
    assert.deepEqual(judge(5, 40), {decided: true, asks: []});
    // Its count not known: nothing asked.
    assert.deepEqual(judge(null, 900), {decided: true, asks: []});
    // A candidate's count not known is left out.
    assert.deepEqual(mtf.judgeContext(0, {a: null, b: 60}),
        {decided: true, asks: ['b']});
    assert.deepEqual(mtf.wideAsks(10, [
      {name: 'a', postCount: 1000}, {name: 'b', postCount: 999},
    ]), ['a']);
    assert.deepEqual(mtf.wideAsks(0, [{name: 'a', postCount: 100}]),
        ['a']);
  });

  test('lookupPicks: which picks', () => {
    const DAY = 20000;
    const info = new Map([
      ['batsubyou', {category: 4, postCount: 432}],
      ['tiny_tag', {category: 0, postCount: 4}],
      ['large_tag', {category: 0, postCount: 1001}],
      ['trusted_tag', {category: 0, postCount: 10}],
      ['usual_tag', {category: 0, postCount: 10}],
      ['watched_tag', {category: 0, postCount: 10}],
    ]);
    const record = {prunedDay: DAY, entries: {
      'truste trusted_tag': [3, DAY, 1],
      'usual usual_tag': [3, DAY, 1],
    }};
    const picks = mtf.lookupPicks([
      pick('batsub', 'batsubyou'),
      pick('batsub', 'batsubyou'),
      pick('tinyt', 'tiny_tag'),
      pick('tiny', 'tiny_tag'),
      pick('tin', 'tiny_tag'),
      pick('ti', 'tiny_tag'),
      pick('t', 'tiny_tag'),
      pick('tiny*', 'tiny_tag'),
      pick('/tt', 'tiny_tag'),
      pick('large', 'large_tag'),
      pick('notin', 'unknown_tag'),
      pick('truste', 'trusted_tag'),
      pick('usualx', 'usual_tag'),
      pick('watch', 'watched_tag'),
      pick('watch', 'watched_tag'),
      pick('~tiny_t', 'tiny_tag'),
      pick('artist:tiny', 'tiny_tag'),
      pick('re:tiny', 'tiny_tag'),
    ], tag => info.get(tag) ?? null, record, new Set(),
    new Set(['watched_tag']));
    // The smallest tag first, the same pick once. Not: texts under 4
    // letters, a pattern, an abbreviation, a text no tag starts with, a
    // large or unknown tag, a trusted pick, a habit's tag, a watched tag.
    assert.deepEqual(picks.map(({typed}) => typed),
        ['tinyt', 'tiny', 're:tiny', 'batsub']);
    // Without a record, no habit to go by.
    assert.deepEqual(
        mtf.lookupPicks([pick('truste', 'trusted_tag')],
            tag => info.get(tag) ?? null, null, new Set(), new Set())
            .length, 1);
  });

  test('recentCounts: the pairs counted in the last 5 minutes', () => {
    const now = 10 * 60 * 1000;
    assert.deepEqual(mtf.recentCounts({
      'c a': now - 1000,
      'c old': now - 5 * 60 * 1000,
      'c later': now + 1,
      'c odd': 'x',
    }, now), {'c a': now - 1000});
    assert.deepEqual(mtf.recentCounts(null, now), {});
    assert.deepEqual(mtf.recentCounts([1, 2], now), {});
  });
});

describe('sync merge', () => {
  /** @return {!Object} The dictionary as plain data. */
  const plain = dict => JSON.parse(JSON.stringify(dict));
  /**
   * @param {!Object} dict
   * @return {!Object} The dictionary as storage gives it back.
   */
  const stored = dict => mtf.sanitizeDict(plain(dict));
  const pair = (to, at, more = {}) =>
    ({to, addedAt: at, uses: 0, lastUsedAt: 0, at, ...more});

  test('each entry comes from the side where it changed last', () => {
    const here = mtf.emptyDict();
    const there = mtf.emptyDict();
    here.typos.a = pair('b', 10);
    there.typos.a = pair('c', 20);
    here.typos.d = pair('e', 30);
    there.typos.d = pair('f', 20);
    // Only on one side.
    here.watches.g = {to: 'h', addedAt: 5, at: 5};
    there.ignored.i = 6;
    there.picks['j k'] = 7;
    // A removal newer than the entry, and an entry newer than the removal.
    here.ignored.l = 8;
    there.removed.ignored.l = 9;
    here.removed.picks['m n'] = 10;
    there.picks['m n'] = 11;
    for (const [a, b] of [[here, there], [there, here]]) {
      assert.deepEqual(plain(mtf.mergeSync(a, b)), {
        version: 1,
        typos: {a: pair('c', 20), d: pair('e', 30)},
        watches: {g: {to: 'h', addedAt: 5, at: 5}},
        ignored: {i: 6},
        picks: {'j k': 7, 'm n': 11},
        removed: {typos: {}, watches: {}, ignored: {l: 9}, picks: {}},
      });
    }
    // Neither side is changed.
    assert.deepEqual(Object.keys(here.typos), ['a', 'd']);
    assert.equal(here.typos.a.to, 'b');
  });

  test('a change at the same moment falls the same way on both sides',
      () => {
        const here = mtf.emptyDict();
        const there = mtf.emptyDict();
        here.typos.a = pair('b', 10);
        there.typos.a = pair('c', 10);
        here.ignored.d = 5;
        there.removed.ignored.d = 5;
        const one = plain(mtf.mergeSync(here, there));
        assert.deepEqual(one, plain(mtf.mergeSync(there, here)));
        assert.equal(one.typos.a.to, 'c');
        // A removal wins over an entry of the same moment.
        assert.deepEqual(one.ignored, {});
        assert.deepEqual(one.removed.ignored, {d: 5});
      });

  test('uses are the larger count of the same pair', () => {
    const here = mtf.emptyDict();
    const there = mtf.emptyDict();
    here.typos.a = pair('b', 10, {uses: 5, lastUsedAt: 50});
    there.typos.a = pair('b', 10, {uses: 3, lastUsedAt: 60});
    // Another pair for the same typo starts its own count.
    here.typos.c = pair('d', 10, {uses: 9, lastUsedAt: 90});
    there.typos.c = pair('e', 20, {uses: 1, lastUsedAt: 25});
    for (const [a, b] of [[here, there], [there, here]]) {
      const merged = mtf.mergeSync(a, b);
      assert.deepEqual({...merged.typos.a},
          pair('b', 10, {uses: 5, lastUsedAt: 60}));
      assert.deepEqual({...merged.typos.c},
          pair('e', 20, {uses: 1, lastUsedAt: 25}));
    }
  });

  test('a typo is neither watched nor ignored', () => {
    const here = mtf.emptyDict();
    const there = mtf.emptyDict();
    // The typo pair is the newest: the others go.
    here.typos.a = pair('b', 30);
    there.watches.a = {to: 'c', addedAt: 20, at: 20};
    there.ignored.a = 10;
    // The tag was watched later: the typo pair goes.
    here.typos.d = pair('e', 10);
    there.watches.d = {to: 'f', addedAt: 20, at: 20};
    there.ignored.d = 15;
    // Ignored later.
    here.typos.g = pair('h', 10);
    there.ignored.g = 40;
    // At the same moment the typo pair stays.
    here.typos.i = pair('j', 50);
    there.ignored.i = 50;
    for (const [a, b] of [[here, there], [there, here]]) {
      const merged = plain(mtf.mergeSync(a, b));
      assert.deepEqual(Object.keys(merged.typos).sort(), ['a', 'i']);
      assert.deepEqual(merged.watches,
          {d: {to: 'f', addedAt: 20, at: 20}});
      assert.deepEqual(merged.ignored, {d: 15, g: 40});
      // Each fix is a removal at the time of what won.
      assert.deepEqual(merged.removed, {
        typos: {d: 20, g: 40},
        watches: {a: 30},
        ignored: {a: 30, i: 50},
        picks: {},
      });
    }
  });

  test('typo pairs that go round are cut at the oldest', () => {
    const here = mtf.emptyDict();
    const there = mtf.emptyDict();
    here.typos.a = pair('b', 10);
    there.typos.b = pair('c', 30);
    there.typos.c = pair('a', 20);
    // A chain longer than MAX_CHAIN.
    const names = ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'];
    names.slice(0, -1).forEach((name, index) => {
      (index % 2 ? here : there).typos[name] =
          pair(names[index + 1], 100 + index);
    });
    for (const [a, b] of [[here, there], [there, here]]) {
      const merged = mtf.mergeSync(a, b);
      assert.deepEqual(Object.keys(merged.typos).sort(),
          ['b', 'c', 'n1', 'n2', 'n3', 'n4', 'n5']);
      assert.deepEqual(plain(merged.removed.typos), {a: 30, n0: 105});
      for (const typo of Object.keys(merged.typos)) {
        assert.notEqual(mtf.resolveTypo(typo, merged.typos), null, typo);
      }
    }
  });

  test('each list keeps its newest entries', () => {
    const here = mtf.emptyDict();
    const there = mtf.emptyDict();
    for (let n = 0; n < mtf.MAX_ENTRIES; n++) {
      here.ignored[`h${n}`] = 2 * n + 1;
      there.ignored[`t${n}`] = 2 * n;
    }
    for (let n = 0; n < mtf.MAX_REMOVED; n++) {
      here.removed.picks[`a h${n}`] = 2 * n + 1;
      there.removed.picks[`a t${n}`] = 2 * n;
    }
    const merged = mtf.mergeSync(here, there);
    assert.equal(Object.keys(merged.ignored).length, mtf.MAX_ENTRIES);
    assert.equal(merged.ignored[`h${mtf.MAX_ENTRIES - 1}`] > 0, true);
    assert.equal(Object.hasOwn(merged.ignored, 'h0'), false);
    assert.equal(Object.hasOwn(merged.ignored, 't999'), false);
    assert.equal(Object.hasOwn(merged.ignored, 't1000'), true);
    assert.equal(Object.keys(merged.removed.picks).length, mtf.MAX_REMOVED);
    assert.deepEqual(
        plain(merged), plain(mtf.mergeSync(there, here)));
  });

  test('at the limit, entries of the same time are kept by name', () => {
    // The same entries, stored in another order on each side.
    const here = mtf.emptyDict();
    const there = mtf.emptyDict();
    const names = [];
    for (let n = 0; n <= mtf.MAX_ENTRIES; n++) {
      names.push(`tag_${String(n).padStart(4, '0')}`);
    }
    for (const name of names) {
      here.ignored[name] = 5;
    }
    for (const name of [...names].reverse()) {
      there.ignored[name] = 5;
    }
    for (const [a, b] of [[here, there], [there, here]]) {
      const kept = Object.keys(mtf.mergeSync(a, b).ignored);
      assert.equal(kept.length, mtf.MAX_ENTRIES);
      assert.equal(kept.includes(names.at(-1)), false);
    }
  });

  test('a time far ahead of the clock is set back', () => {
    const now = 1000 * mtf.CLOCK_SLACK_MS;
    const near = now + mtf.CLOCK_SLACK_MS;
    const far = near + 1;
    const dict = mtf.emptyDict();
    dict.typos.a = pair('b', far, {lastUsedAt: far});
    dict.typos.c = pair('d', near, {lastUsedAt: near});
    dict.watches.e = {to: 'f', addedAt: far, at: far};
    dict.ignored.g = far;
    dict.picks['h i'] = near;
    dict.removed.typos.j = far;
    mtf.clampTimes(dict, now);
    assert.deepEqual(plain(dict), {
      version: 1,
      typos: {a: pair('b', now, {lastUsedAt: now}),
        c: pair('d', near, {lastUsedAt: near})},
      watches: {e: {to: 'f', addedAt: now, at: now}},
      ignored: {g: now},
      picks: {'h i': near},
      removed: {typos: {j: now}, watches: {}, ignored: {}, picks: {}},
    });
  });

  /**
   * @param {number} seed
   * @return {function(): number} Numbers in [0, 1), the same for a seed.
   */
  function random(seed) {
    let state = seed >>> 0;
    return () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
  }

  /**
   * @param {!Object} dict
   * @return {!Array<string>} What breaks the rules a dictionary keeps.
   */
  function brokenRules(dict) {
    const broken = [];
    for (const typo of Object.keys(dict.typos)) {
      if (Object.hasOwn(dict.watches, typo) ||
          Object.hasOwn(dict.ignored, typo)) {
        broken.push(`typo ${typo} also watched or ignored`);
      }
      if (mtf.resolveTypo(typo, dict.typos) === null) {
        broken.push(`typo ${typo} goes round`);
      }
    }
    for (const part of ['typos', 'watches', 'ignored', 'picks']) {
      for (const key of Object.keys(dict.removed[part])) {
        if (Object.hasOwn(dict[part], key)) {
          broken.push(`${part} ${key} both there and removed`);
        }
      }
    }
    return broken;
  }

  /**
   * Plays a random history on three browsers and one synced file:
   * changes made through the script's own functions, at times that go
   * up and sometimes stay, and syncs now and then. Then every browser
   * syncs twice.
   *
   * @param {number} seed
   * @return {{devices: !Array<!Object>, file: !Object, states:
   *     !Array<!Object>}} Where they ended, and states met on the way.
   */
  function playHistory(seed) {
    const next = random(seed);
    const pick = list => list[Math.floor(next() * list.length)];
    const tags = ['a', 'b', 'c', 'd', 'e'];
    const devices = [mtf.emptyDict(), mtf.emptyDict(), mtf.emptyDict()];
    let file = mtf.emptyDict();
    const states = [];
    let clock = 100;
    const sync = index => {
      const merged = stored(mtf.mergeSync(devices[index], file));
      devices[index] = merged;
      file = stored(merged);
    };
    for (let step = 0; step < 60; step++) {
      clock += next() < 0.2 ? 0 : 1 + Math.floor(next() * 3);
      const index = Math.floor(next() * devices.length);
      const dict = devices[index];
      const roll = next();
      if (roll < 0.25) {
        sync(index);
        continue;
      }
      if (roll < 0.4) {
        mtf.addTypo(dict, pick(tags), pick(tags), clock, 0);
      } else if (roll < 0.5) {
        mtf.addWatch(dict, pick(tags), pick(tags), clock);
      } else if (roll < 0.58) {
        mtf.ignoreTag(dict, pick(tags), clock);
      } else if (roll < 0.64) {
        mtf.keepPick(dict, pick(tags), pick(tags), clock);
      } else if (roll < 0.72) {
        mtf.noteUses(dict, [pick(tags)], clock);
      } else {
        const part = pick(['typos', 'watches', 'ignored', 'picks']);
        const keys = Object.keys(dict[part]);
        if (keys.length > 0) {
          const remove = {
            typos: mtf.removeTypo, watches: mtf.removeWatch,
            ignored: mtf.unignoreTag, picks: mtf.removePick,
          }[part];
          remove(dict, pick(keys), clock);
        }
      }
      devices[index] = stored(dict);
      states.push(stored(devices[index]));
    }
    for (let round = 0; round < 2; round++) {
      devices.forEach((_, index) => sync(index));
    }
    return {devices, file, states};
  }

  test('browsers that sync end up with the same lists', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const {devices, file} = playHistory(seed);
      for (const dict of devices) {
        assert.deepEqual(plain(dict), plain(file), `seed ${seed}`);
      }
      assert.deepEqual(brokenRules(file), [], `seed ${seed}`);
    }
  });

  test('a merge is the same either way round, and takes in its sides',
      () => {
        for (let seed = 1; seed <= 100; seed++) {
          const {states} = playHistory(seed);
          const next = random(seed * 7919);
          for (let n = 0; n < 10; n++) {
            const a = states[Math.floor(next() * states.length)];
            const b = states[Math.floor(next() * states.length)];
            const merged = mtf.mergeSync(a, b);
            const label = `seed ${seed}, pair ${n}`;
            assert.deepEqual(
                plain(merged), plain(mtf.mergeSync(b, a)), label);
            assert.deepEqual(brokenRules(merged), [], label);
            // Merging again with either side changes nothing.
            for (const side of [a, b, merged]) {
              assert.deepEqual(
                  plain(mtf.mergeSync(merged, side)), plain(merged), label);
            }
          }
        }
      });
});
