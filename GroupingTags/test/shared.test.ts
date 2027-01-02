import {describe, expect, it} from 'vitest';

import {changeRow, emptyRow, takeAnswer, viewOf} from '../src/core/shared';
import type {Hold, OldGroups, SharedRow} from '../src/core/shared';
import type {Groups} from '../src/parser';

const WAITING: Hold = {why: 'waiting', userId: 1};
const OLD: OldGroups = {groups: {Old: ['x']}, isImported: false};

/** A row with the version the server has, and what the user wants. */
function row(version: number, groups: Groups, mine?: Groups): SharedRow {
  return {
    server: {version, groups},
    mine: mine ?? null,
    hold: mine ? WAITING : null,
    isOldReplaced: false,
  };
}

describe('viewOf', () => {
  it('shows old groups only on a post the server has nothing about', () => {
    expect(viewOf(emptyRow(), OLD)).toMatchObject({isOld: true});
    expect(viewOf(row(0, {}), OLD)).toMatchObject({groups: OLD.groups});
    expect(viewOf(row(1, {A: ['y']}), OLD)).toMatchObject({
      groups: {A: ['y']},
      isOld: false,
    });
    // The groups of this post were deleted.
    expect(viewOf(row(2, {}), OLD)).toMatchObject({groups: {}, isOld: false});
  });

  it("shows the user's own groups before the server's", () => {
    expect(viewOf(row(1, {A: ['x']}, {B: ['y']}), null)).toEqual({
      groups: {B: ['y']},
      hold: WAITING,
      isOld: false,
    });
  });
});

describe('changeRow', () => {
  const change = (from: SharedRow, to: Groups, old: OldGroups | null = null) =>
    changeRow(from, old, () => to, WAITING);

  it('leaves the row alone when nothing changes', () => {
    const before = row(1, {A: ['x', 'y']});
    expect(change(before, {A: ['y', 'x'], Empty: []})).toBe(before);
  });

  it('keeps what the server does not have yet, and no more', () => {
    const changed = change(row(1, {A: ['x']}), {A: ['x', 'y']});
    expect(changed).toMatchObject({mine: {A: ['x', 'y']}, hold: WAITING});
    expect(change(changed, {A: ['x']})).toMatchObject({mine: null, hold: null});
  });

  it("leaves old groups to share that the server's hid", () => {
    const changed = change(row(1, {A: ['x']}), {A: ['x', 'y']}, OLD);
    expect(changed.isOldReplaced).toBe(false);
    expect(change(emptyRow(), {Old: ['y']}, OLD).isOldReplaced).toBe(true);
  });

  it('does not bring old groups back that the user took out', () => {
    const changed = change(emptyRow(), {}, OLD);
    expect(changed.mine).toBeNull();
    expect(viewOf(changed, OLD).groups).toEqual({});
  });
});

describe('takeAnswer', () => {
  it("puts the user's changes on top of what others did", () => {
    const before = row(1, {A: ['x', 'y']}, {A: ['x'], B: ['z']});
    const after = takeAnswer(
      before,
      {version: 2, groups: {A: ['x', 'y'], C: ['w']}},
      1,
    );
    expect(after).toMatchObject({
      server: {version: 2},
      mine: {A: ['x'], B: ['z'], C: ['w']},
      hold: WAITING,
    });
  });

  it('is done when the server took the groups', () => {
    const mine = {A: ['x']};
    const state = {version: 1, groups: {A: ['x'], B: ['y']}};
    expect(takeAnswer(row(0, {}, mine), state, 0, mine)).toMatchObject({
      server: state,
      mine: null,
      hold: null,
    });
  });

  it('is done when an earlier send arrived whose answer got lost', () => {
    const before = row(0, {}, {A: ['x']});
    const state = {version: 1, groups: {A: ['x']}};
    expect(takeAnswer(before, state, 0).mine).toBeNull();
  });

  it('keeps what the user changed while the groups were on their way', () => {
    const before = row(0, {}, {A: ['x', 'y']});
    const state = {version: 1, groups: {A: ['x']}};
    expect(takeAnswer(before, state, 0, {A: ['x']})).toMatchObject({
      mine: {A: ['x', 'y']},
    });
  });

  it('leaves an answer out that is older than one that came since', () => {
    const before = row(3, {A: ['x']});
    expect(takeAnswer(before, {version: 2, groups: {}}, 2)).toBe(before);
  });

  it('follows a server whose database was restored', () => {
    const before = row(3, {A: ['x']});
    expect(takeAnswer(before, {version: 2, groups: {}}, 3)).toMatchObject({
      server: {version: 2},
    });
  });
});
