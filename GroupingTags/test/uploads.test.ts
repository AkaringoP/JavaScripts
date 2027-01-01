import {describe, expect, it} from 'vitest';

import {LIMITS} from '../src/core/rules';
import {emptyRow, takeAnswer, viewOf} from '../src/core/shared';
import type {OldGroups, SharedRow} from '../src/core/shared';
import {afterUpload, chooseUploads, packUploads} from '../src/core/uploads';
import type {Groups} from '../src/parser';

const old = (groups: Groups, isImported = false): OldGroups => ({
  groups,
  isImported,
});
const A = {A: ['x']};

describe('chooseUploads', () => {
  it("takes the user's own old groups, and counts what it leaves out", () => {
    const shared: SharedRow = {...emptyRow(), isOldReplaced: true};
    const found = chooseUploads(
      new Map([
        [1, old(A)],
        [2, old(A, true)],
        [3, old({['N'.repeat(65)]: ['x']})],
        [4, old(A)],
        [5, old(A)],
        [6, old(A)],
      ]),
      new Map<number, SharedRow>([
        // Visited, and the server has other groups.
        [1, {...emptyRow(), server: {version: 1, groups: {B: ['y']}}}],
        [4, shared],
        [5, {...shared, mine: A, hold: {why: 'private', userId: 1}}],
        [6, {...emptyRow(), isOldSent: true}],
      ]),
    );
    expect(found).toEqual({
      posts: [{postId: 1, groups: A}],
      imported: 1,
      isPrivate: 1,
      broken: 1,
    });
  });
});

describe('packUploads', () => {
  const posts = (n: number, groups: Groups) =>
    Array.from({length: n}, (_, i) => ({postId: i + 1, groups}));

  it('puts as many posts into a request as it may have', () => {
    expect(packUploads([])).toEqual([]);
    expect(packUploads(posts(120, A)).map(b => b.length)).toEqual([50, 50, 20]);
  });

  it('stays under the size the server reads', () => {
    const large = {A: Array.from({length: 190}, (_, i) => `${i}`.padEnd(160))};
    const batches = packUploads(posts(20, large));
    expect(batches.flat()).toHaveLength(20);
    for (const batch of batches) {
      const sent = batch.map(({postId, groups}) => ({
        post_id: postId,
        groups,
      }));
      const {length} = JSON.stringify({posts: sent});
      expect(length).toBeLessThanOrEqual(LIMITS.uploadBytes);
    }
  });
});

describe('afterUpload', () => {
  it('knows what the post has when the groups became its first', () => {
    const row = afterUpload(emptyRow(), A, 'applied');
    expect(row).toMatchObject({
      server: {version: 1, groups: A},
      isOldSent: true,
    });
  });

  it('leaves the rest to the next visit', () => {
    const row = afterUpload(emptyRow(), A, 'kept');
    expect(row.server).toBeNull();
    // Until then they are shown, and not offered to share.
    expect(viewOf(row, old(A))).toMatchObject({groups: A, isOld: false});
  });

  it('is taken back when the server has nothing any more', () => {
    const row = afterUpload(emptyRow(), A, 'applied');
    const after = takeAnswer(row, {version: 0, groups: {}}, 1);
    expect(viewOf(after, old(A))).toMatchObject({groups: A, isOld: true});
  });
});
