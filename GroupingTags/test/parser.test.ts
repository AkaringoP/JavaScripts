/**
 * @fileoverview Unit tests for the parser module.
 * Covers group extraction, nested bracket handling, and tag reconstruction logic.
 */
import {describe, it, expect} from 'vitest';
import {
  emptyGroups,
  findBrokenGroup,
  findGroups,
  findLooseCopies,
  finishedGroupTags,
  flattenTags,
  normalizeGroups,
  opensGroup,
  groupMember,
  asBracketTag,
  canOpenGroup,
  parseGroupedTags,
  planMoves,
  reconstructTags,
  removeMissingTagsFromGroups,
} from '../src/parser';

describe('Parser Logic', () => {
  describe('parseGroupedTags', () => {
    const cases = [
      {
        name: 'Simple Group',
        input: 'Group[ tag1 tag2 ]',
        expectedGroups: {Group: ['tag1', 'tag2']},
        expectedOriginal: [],
      },
      {
        name: 'Nested Brackets inside group',
        input: 'Group[ tag[1] tag2 ]',
        expectedGroups: {Group: ['tag[1]', 'tag2']},
        expectedOriginal: [],
      },
      {
        name: 'Loose tags and group',
        input: 'loose1 Group[ tag1 ] loose2',
        expectedGroups: {Group: ['tag1']},
        expectedOriginal: ['loose1', 'loose2'],
      },
      {
        name: 'Nested Brackets in loose tags',
        input: 'tag[3] Group[ tag4 ]',
        // No white space between the brackets: a tag's name.
        expectedGroups: {Group: ['tag4']},
        expectedOriginal: ['tag[3]'],
      },
      {
        name: 'Multiple Groups',
        input: 'G1[ t1 ] G2[ t2 ]',
        expectedGroups: {G1: ['t1'], G2: ['t2']},
        expectedOriginal: [],
      },
      {
        name: 'Strict Naming (Emoticon check)',
        input: ':[ tag ]',
        expectedGroups: {},
        // logic update: ':[ ' splits to ':[', 'tag', ']'
        expectedOriginal: [':[', 'tag', ']'],
      },
      {
        name: 'Escaped Bracket (Start)',
        input: 'abc\\[n]',
        expectedGroups: {},
        expectedOriginal: ['abc[n]'],
      },
      {
        name: 'Escaped Bracket in Group',
        input: 'Group[ tag\\[1\\] ]',
        expectedGroups: {Group: ['tag[1]']},
        expectedOriginal: [],
      },
      {
        name: 'User Scenario: Mixed Group and Escaped Tag',
        input: 'abc[ tag1 tag2 ] def\\[n] tag3',
        expectedGroups: {abc: ['tag1', 'tag2']},
        expectedOriginal: ['def[n]', 'tag3'],
      },
    ];

    cases.forEach(c => {
      it(c.name, () => {
        const result = parseGroupedTags(c.input);
        expect(result.groups).toEqual(c.expectedGroups);
        expect(result.originalTags).toEqual(c.expectedOriginal);
      });
    });
  });

  describe('reconstructTags', () => {
    it('should reconstruct basic groups', () => {
      const groups = {Group: ['tag[1]', 'tag2']};
      const input = 'Group[ tag[1] tag2 ]';

      // Note: reconstructTags now requires correct ordering logic if implemented
      const reconstructed = reconstructTags(input, groups);

      expect(reconstructed).toContain('Group[');
      expect(reconstructed).toContain('tag[1]');
      expect(reconstructed).toContain('tag2');
    });
    it('should append a trailing space after EVERY group', () => {
      const groups = {g1: ['foo'], g2: ['bar']};
      const input = 'g1[ foo ] g2[ bar ]';
      const result = reconstructTags(input, groups);

      // Expectation: "g1[ foo ] \n\ng2[ bar ] "
      // Check that g1 ends with space before newline
      expect(result).toMatch(/g1\[ foo \] \n\n/);
      // Check that last part ends with space
      expect(result.endsWith(' ')).toBe(true);
    });
  });

  describe("Danbooru's tags with brackets", () => {
    const tags = [
      '00_qan[t]',
      '00_qan[t]_full_saber',
      '00_qan[t]_(cosplay)',
      'under_night_in-birth_exe:late[st]',
      'under_night_in-birth_exe:late[cl-r]',
      'ibuki_tsubasa_(doki_doki[dive!])',
      'kaina[not_arm.]',
      'ken_([k=k])',
      'haison_shoujo_[ni]_gaiden_~senshi_bankou~',
      'fearless]',
    ];

    tags.forEach(tag => {
      it(`keeps ${tag}, loose and in a group`, () => {
        expect(parseGroupedTags(`1girl ${tag} solo`)).toEqual({
          groups: {},
          originalTags: ['1girl', tag, 'solo'],
        });
        const loose = reconstructTags(`1girl ${tag} gem `, {G: ['gem']});
        expect(flattenTags(loose).trim().split(/\s+/).sort()).toEqual(
          ['1girl', tag, 'gem'].sort(),
        );
        const grouped = reconstructTags(`1girl ${tag} gem `, {G: [tag, 'gem']});
        expect(parseGroupedTags(grouped)).toEqual({
          groups: {G: [tag, 'gem']},
          originalTags: ['1girl'],
        });
        expect(findBrokenGroup(grouped, new Set([tag]))).toBeNull();
      });
    });
  });

  it('does not take a tag before a spaced bracket as a name', () => {
    expect(parseGroupedTags('solo [abc] 1girl').originalTags).toEqual([
      'solo',
      '[abc]',
      '1girl',
    ]);
  });

  ['constructor', 'toString', 'valueOf', '__proto__'].forEach(name => {
    it(`takes ${name} as a group name`, () => {
      const {groups, originalTags} = parseGroupedTags(`${name}[ a ] x`);
      expect(Object.entries(groups)).toEqual([[name, ['a']]]);
      expect(originalTags).toEqual(['x']);
      const {updatedGroups} = removeMissingTagsFromGroups(groups, ['a']);
      expect(Object.keys(updatedGroups)).toEqual([name]);
    });
  });

  it('makes one group of names that differ in case', () => {
    expect(parseGroupedTags('Mei[ a b ] mei[ b c ] x')).toEqual({
      groups: {Mei: ['a', 'b', 'c']},
      originalTags: ['x'],
    });
  });

  it('saves and finds tags in lower case', () => {
    const saved = normalizeGroups(
      parseGroupedTags('Clothes[ Shirt shirt Hat ]').groups,
    );
    expect(saved).toEqual({Clothes: ['shirt', 'hat']});
    expect(reconstructTags('hat shirt ', {Clothes: ['Shirt']})).toBe(
      'hat\n\nClothes[ shirt ] ',
    );
    expect(removeMissingTagsFromGroups({C: ['Shirt']}, ['shirt']).changed).toBe(
      false,
    );
  });

  describe('findBrokenGroup', () => {
    const known = new Set(['shirt', 'gem', '00_qan[t]', 'odd[']);
    const broken: [string, string][] = [
      ['G[ gem shirt', 'G['],
      ['G[gem shirt', 'G[gem'],
      ['G[ gem H[ shirt ]', 'G['],
      ['G[ gem H[ shirt ] x ]', 'H['],
      ['Clothes [ shirt ]', '['],
      ['a:b[ shirt ]', 'a:b['],
      ['Clothes[shirt]', 'Clothes[shirt]'],
    ];
    broken.forEach(([text, word]) => {
      it(`finds ${text}`, () => {
        expect(findBrokenGroup(text, known)).toBe(word);
      });
    });

    const fine = [
      'G[ gem shirt ] 1girl',
      '00_qan[t] els_qan[t] 1girl',
      'odd[ 1girl',
      'new\\[ 1girl',
      'pool:"my a[b c]" 1girl',
      ':] ] 1girl',
    ];
    fine.forEach(text => {
      it(`accepts ${text}`, () => {
        expect(findBrokenGroup(text, known)).toBeNull();
      });
    });
  });

  it('tells a group being typed from a tag', () => {
    expect(opensGroup('1girl Clothes[', 13)).toBe(true);
    expect(opensGroup('00_qan[t]', 6)).toBe(false);
    expect(opensGroup('00_qan\\[', 7)).toBe(false);
    expect(opensGroup('exe:late[', 8)).toBe(false);
    expect(opensGroup('G[ 00_qan[ ]', 9)).toBe(false);
  });

  it('takes a bracket after an underscore for a part of a tag', () => {
    expect(opensGroup('haison_shoujo[', 13)).toBe(true);
    expect(opensGroup('haison_shoujo_[', 14)).toBe(false);
    expect(canOpenGroup('odd_', findGroups('Odd_[ a ] '))).toBe(true);
    expect(canOpenGroup('odd_', findGroups('Odd[ a ] '))).toBe(false);
  });

  it('reads a group of one word as the tag it may be', () => {
    expect(asBracketTag('a 00_qan[ t ] b', '00_QAN')).toEqual({
      start: 2,
      end: 13,
      tag: '00_qan[t',
    });
    // The space after the bracket goes when it would end the line.
    expect(asBracketTag('00_qan[  ] ', '00_qan')).toMatchObject({
      end: 11,
      tag: '00_qan[',
    });
    expect(asBracketTag('00_qan[ t ] \nb', '00_qan')?.end).toBe(12);
    expect(asBracketTag('00_qan[ t u ] ', '00_qan')).toBeNull();
    expect(asBracketTag('00_qan[t] ', '00_qan')).toBeNull();
  });

  it('keeps in a group only what puts a tag of it on the post', () => {
    expect(groupMember('Blush')).toBe('blush');
    expect(groupMember('char:mei')).toBe('mei');
    expect(groupMember('GEN:bow')).toBe('bow');
    expect(groupMember(':p')).toBe(':p');
    for (const word of ['-blush', 'rating:e', 'parent:1', '-pool:2', 'art:x']) {
      expect(groupMember(word)).toBeNull();
    }
    const text = 'Mei[ -blush rating:e char:mei Bow 00_qan\\[t\\] ] smile';
    expect(normalizeGroups(parseGroupedTags(text).groups)).toEqual({
      Mei: ['mei', 'bow', '00_qan[t]'],
    });
    // Danbooru still gets every word.
    expect(flattenTags(text).split(' ')).toEqual(
      expect.arrayContaining(['-blush', 'rating:e', 'char:mei', 'Bow']),
    );
    expect(finishedGroupTags(text, 0).get('Mei')).toEqual(
      new Set(['mei', 'bow', '00_qan[t]']),
    );
  });

  it('gives the place of each group', () => {
    const text = 'x A[ 00_qan[t] b ] B[]';
    expect(findGroups(text)).toEqual([
      {name: 'A', start: 2, open: 3, close: 17},
      {name: 'B', start: 19, open: 20, close: 21},
    ]);
    expect(Object.getPrototypeOf(emptyGroups())).toBeNull();
  });

  it("keeps Danbooru's line for each category", () => {
    const text = 'artist \ncopyright \nmiku rin \n1girl solo smile \nhighres ';
    const grouped = reconstructTags(text, {A: ['miku', 'smile'], B: ['rin']});
    expect(grouped).toBe(
      'artist \ncopyright \n1girl solo \nhighres\n\nA[ miku smile ] \n\nB[ rin ] ',
    );
    // Again with other groups, from a text that has some.
    expect(reconstructTags(grouped, {A: ['miku']})).toBe(
      'artist \ncopyright \n1girl solo \nhighres smile rin\n\nA[ miku ] ',
    );
    expect(flattenTags(grouped)).toBe(
      'artist \ncopyright \n1girl solo \nhighres miku smile rin ',
    );
    expect(flattenTags(' \n ')).toBe('');
  });

  it('puts the tags of the groups back where Danbooru had them', () => {
    const original = 'artist \nmiku rin \nhighres \n1girl bow hat smile ';
    const flat = (text: string) => flattenTags(text, original);
    expect(
      flat('artist \nrin \nhighres \n1girl hat\n\nA[ miku smile bow ] '),
    ).toBe(original);
    // All of a line was in groups.
    expect(flat('artist \nhighres\n\nA[ rin hat ] B[ miku Bow 1girl ]')).toBe(
      'artist \nmiku rin \nhighres \n1girl Bow hat ',
    );
    expect(flat('A[ smile miku ]')).toBe('miku \nsmile ');
    // New ones stand at the end, and what the user moved stays there.
    expect(flat('hat new \nhighres\n\nA[ other bow smile ]')).toBe(
      'bow hat new smile \nhighres other ',
    );
    expect(
      reconstructTags('miku \n1girl A[ bow rin ]', {A: ['bow']}, original),
    ).toBe('miku rin \n1girl\n\nA[ bow ] ');
  });

  describe('tags typed into a group', () => {
    it('are finished once the caret is off them', () => {
      const text = 'x A[ Miku 00_qan[t] ] B[ rin ]';
      const at = (caret: number) => [
        ...(finishedGroupTags(text, caret).get('A') ?? []),
      ];
      expect(at(text.indexOf('Miku') + 4)).toEqual(['00_qan[t]']);
      expect(at(text.indexOf('Miku') + 5)).toEqual(['miku']);
      expect(at(text.length)).toEqual(['miku', '00_qan[t]']);
    });

    const take = (text: string, ...tags: string[]) =>
      findLooseCopies(text, new Set(tags)).reduceRight(
        (rest, {start, end}) => rest.slice(0, start) + rest.slice(end),
        text,
      );

    it('are found outside the groups only', () => {
      expect(take('a miku b \nc A[ miku ] miku d', 'miku')).toBe(
        'a b \nc A[ miku ] d',
      );
      expect(take('a Miku mikumiku A[ miku ]', 'miku')).toBe(
        'a mikumiku A[ miku ]',
      );
      expect(take('00_qan[t] 1girl A[ 00_qan[t] ]', '00_qan[t]')).toBe(
        '1girl A[ 00_qan[t] ]',
      );
    });

    it('take the line along that they leave empty', () => {
      expect(take('art \nmiku \n1girl \n\nA[ miku ]', 'miku')).toBe(
        'art \n1girl \n\nA[ miku ]',
      );
      expect(take('art \nmiku rin \n1girl', 'miku', 'rin')).toBe('art \n1girl');
    });
  });
});

describe('planMoves', () => {
  const IMPLIED: Record<string, string[]> = {
    black_jacket: ['jacket'],
    open_jacket: ['jacket'],
    frilled_corset: ['frills', 'corset'],
    sub: ['fearless]'],
  };
  const move = (text: string, ...added: [group: string, tag: string][]) => {
    const edits = planMoves(
      text,
      added.map(([group, tag]) => ({group, tag})),
      tag => IMPLIED[tag] ?? [],
    );
    return edits.reduceRight(
      (result, {start, end, text}) =>
        result.slice(0, start) + text + result.slice(end),
      text,
    );
  };

  it('brings along what a tag implies', () => {
    expect(
      move('corset frills hat G[ frilled_corset  ] ', ['G', 'frilled_corset']),
    ).toBe('hat G[ frilled_corset frills corset  ] ');
  });

  it('adds no tag the text does not have', () => {
    expect(move('corset G[ frilled_corset ]', ['G', 'frilled_corset'])).toBe(
      'G[ frilled_corset corset ]',
    );
  });

  it('writes a shared one once in a group, and in every group', () => {
    expect(
      move(
        'jacket A[ black_jacket open_jacket ] B[ open_jacket ]',
        ['A', 'black_jacket'],
        ['A', 'open_jacket'],
        ['B', 'open_jacket'],
      ),
    ).toBe('A[ black_jacket jacket open_jacket ] B[ open_jacket jacket ]');
  });

  it('brings nothing along for the more general tag', () => {
    expect(move('black_jacket jacket G[ jacket ]', ['G', 'jacket'])).toBe(
      'black_jacket G[ jacket ]',
    );
  });

  it('keeps a bracket in the name from closing the group', () => {
    expect(move('fearless] G[ sub ]', ['G', 'sub'])).toBe(
      'G[ sub fearless\\] ]',
    );
  });
});
