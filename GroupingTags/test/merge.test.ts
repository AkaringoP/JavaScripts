/**
 * @fileoverview Unit tests for groups changed in two places at once.
 */
import {describe, it, expect} from 'vitest';
import {mergeGroups, sameGroups} from '../src/core/merge';

describe('sameGroups', () => {
  it('does not mind the order of groups and tags', () => {
    expect(
      sameGroups({a: ['x', 'y'], b: ['z']}, {b: ['z'], a: ['y', 'x']}),
    ).toBe(true);
    expect(sameGroups({a: ['x']}, {a: ['x', 'y']})).toBe(false);
    expect(sameGroups({a: []}, {})).toBe(false);
  });
});

describe('mergeGroups', () => {
  it("takes the user's groups when nothing was saved in between", () => {
    const mine = {b: ['z'], a: ['y']};
    expect(mergeGroups({a: ['x']}, mine, {a: ['x']})).toBe(mine);
  });

  it('keeps a group saved elsewhere when the user changed nothing', () => {
    expect(mergeGroups({}, {}, {a: ['x']})).toEqual({a: ['x']});
  });

  it('adds what the user added to what was saved elsewhere', () => {
    expect(
      mergeGroups({a: ['x']}, {a: ['x', 'y'], c: ['w']}, {a: ['x'], b: ['z']}),
    ).toEqual({a: ['x', 'y'], b: ['z'], c: ['w']});
  });

  it('takes out what the user took out, and nothing else', () => {
    expect(
      mergeGroups(
        {a: ['x', 'y'], b: ['z']},
        {a: ['x']},
        {
          a: ['x', 'y', 'v'],
          b: ['z'],
          c: ['w'],
        },
      ),
    ).toEqual({a: ['x', 'v'], c: ['w']});
  });

  it('leaves out a tag that was taken out elsewhere', () => {
    expect(mergeGroups({a: ['x', 'y']}, {a: ['x', 'y']}, {a: ['x']})).toEqual({
      a: ['x'],
    });
  });

  it('works for a group called constructor', () => {
    expect(
      Object.keys(mergeGroups({}, {constructor: ['x']}, {a: ['y']})).sort(),
    ).toEqual(['a', 'constructor']);
  });

  it('takes names that differ in case for one group', () => {
    // Both made the group at once: it is spelled as the first saved it.
    expect(mergeGroups({}, {mei: ['x']}, {Mei: ['y']})).toEqual({
      Mei: ['y', 'x'],
    });
    expect(
      mergeGroups({Mei: ['x', 'y']}, {Mei: ['y']}, {mei: ['x', 'y', 'z']}),
    ).toEqual({mei: ['y', 'z']});
  });

  it('spells a name as the user changed it', () => {
    expect(mergeGroups({mei: ['x']}, {Mei: ['x']}, {mei: ['x', 'y']})).toEqual({
      Mei: ['x', 'y'],
    });
    const mine = {Mei: ['x']};
    expect(mergeGroups({mei: ['x']}, mine, {mei: ['x']})).toBe(mine);
  });

  it('loses no tag of groups that are still apart', () => {
    expect(mergeGroups({}, {Mei: ['x'], mei: ['y']}, {mei: ['z']})).toEqual({
      mei: ['z', 'x', 'y'],
    });
  });
});
