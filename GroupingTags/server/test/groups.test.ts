import {describe, expect, it} from 'vitest';
import {LIMITS, checkGroups, groupsFrom} from '../../src/core/rules';

describe('checkGroups', () => {
  it('takes groups as they are, without doubles and empty groups', () => {
    const checked = checkGroups({Arona: ['a', 'b', 'a'], Empty: []});
    expect(checked).toMatchObject({ok: true, text: '{"Arona":["a","b"]}'});
  });

  it.each([
    ['not an object', null, 'not_groups'],
    ['a list', [], 'not_groups'],
    ['a name with a space', {'A b': ['x']}, 'name: A b'],
    ['a name too long', {['a'.repeat(65)]: ['x']}, `name: ${'a'.repeat(64)}`],
    ['tags that are no list', {A: 'x'}, 'tags: A'],
    ['a tag with a space', {A: ['a b']}, 'tag: a b'],
    ['an upper case tag', {A: ['Abc']}, 'tag: Abc'],
    ['a tag that is no text', {A: [1]}, 'tag: 1'],
    ['an empty tag', {A: ['']}, 'tag: '],
  ])('refuses %s', (_, value, detail) => {
    expect(checkGroups(value)).toEqual({ok: false, detail});
  });

  it('refuses too many groups and too much text', () => {
    const names = Array.from({length: LIMITS.groups + 1}, (_, i) => `G${i}`);
    expect(
      checkGroups(Object.fromEntries(names.map(name => [name, ['x']]))),
    ).toEqual({ok: false, detail: 'too_many_groups'});
    const tags = Array.from({length: 250}, (_, i) =>
      `${i}_`.padEnd(LIMITS.tag, 'x'),
    );
    expect(checkGroups({A: tags})).toEqual({ok: false, detail: 'too_large'});
  });

  it('keeps groups with names that objects have already', () => {
    const text = '{"__proto__":["a"],"constructor":["b"]}';
    expect(checkGroups(JSON.parse(text))).toMatchObject({ok: true, text});
    expect(JSON.stringify(groupsFrom(text))).toBe(text);
  });
});
