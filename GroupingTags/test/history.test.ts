import {describe, expect, it} from 'vitest';

import {describeEntries, diffGroups} from '../src/core/history';
import type {HistoryEntry} from '../src/core/history';
import type {Groups} from '../src/parser';

const entry = (
  id: number,
  version: number | null,
  groups: Groups,
): HistoryEntry => ({
  id,
  version,
  groups,
  userId: 1,
  cause: version === null ? 'upload' : 'save',
  createdAt: id,
});

describe('diffGroups', () => {
  it('names each group that changed, and its tags', () => {
    expect(
      diffGroups(
        {Same: ['x'], Less: ['x', 'y'], Gone: ['z']},
        {Same: ['x'], Less: ['y', 'w'], New: ['v']},
      ),
    ).toEqual([
      {name: 'Less', kind: 'changed', added: ['w'], removed: ['x']},
      {name: 'Gone', kind: 'gone', added: [], removed: ['z']},
      {name: 'New', kind: 'new', added: ['v'], removed: []},
    ]);
  });
});

describe('describeEntries', () => {
  const entries = [
    entry(4, 3, {A: ['x', 'y']}),
    entry(3, null, {Old: ['z']}),
    entry(2, 2, {A: ['x']}),
  ];

  it('compares a version with the one before it', () => {
    const [newest, unshown] = describeEntries(entries, false);
    expect(newest.changes).toEqual([
      {name: 'A', kind: 'changed', added: ['y'], removed: []},
    ]);
    // Old groups that never showed changed nothing: all of them are told.
    expect(unshown.changes).toEqual([
      {name: 'Old', kind: 'new', added: ['z'], removed: []},
    ]);
  });

  it('waits with a version whose predecessor is not there yet', () => {
    expect(describeEntries(entries, false).map(d => d.entry.id)).toEqual([
      4, 3,
    ]);
    const all = [...entries, entry(1, 1, {A: ['w']})];
    expect(describeEntries(all, true).map(d => d.entry.id)).toEqual([
      4, 3, 2, 1,
    ]);
  });
});
