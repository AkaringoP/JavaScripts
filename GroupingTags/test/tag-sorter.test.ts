/**
 * @fileoverview Unit tests for the order of a group's tags and for the tags
 * that cannot be grouped.
 */
import {describe, it, expect} from 'vitest';
import {findRestrictedTags, sortGroupTags} from '../src/core/tag-sorter';

const CATEGORIES = new Map([
  ['himari_(blue_archive)', 4],
  ['rio_(blue_archive)', 4],
  ['black_hair', 0],
  ['blue_archive', 3],
  ['highres', 5],
  ['someone', 1],
]);

describe('sortGroupTags', () => {
  it('puts the characters first, then follows the alphabet', () => {
    const groups = {
      g: ['official_costume', 'Himari_(blue_archive)', 'black_hair'],
      h: ['zebra', 'rio_(blue_archive)', 'himari_(blue_archive)', 'apple'],
    };
    sortGroupTags(groups, CATEGORIES);
    expect(groups).toEqual({
      g: ['Himari_(blue_archive)', 'black_hair', 'official_costume'],
      h: ['himari_(blue_archive)', 'rio_(blue_archive)', 'apple', 'zebra'],
    });
  });
});

describe('findRestrictedTags', () => {
  it('finds artists, copyrights and meta tags, in any case', () => {
    const groups = {
      g: ['black_hair', 'Highres', 'new_tag'],
      h: ['someone', 'blue_archive', 'rio_(blue_archive)'],
    };
    expect(findRestrictedTags(groups, CATEGORIES)).toEqual([
      'Highres',
      'someone',
      'blue_archive',
    ]);
  });
});
