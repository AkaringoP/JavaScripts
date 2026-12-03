import {describe, expect, it} from 'vitest';
import {
  MarkEvent,
  Post,
  checkAdd,
  checkMove,
  checkReplace,
  isValidTag,
  mergeHistory,
  staleCommunityTags,
  undoMark,
} from '../src/rules';

const post: Post = {id: 1, uploaderId: 10, tags: new Set(['a', 'b', 'c'])};

function event(fields: Partial<MarkEvent>): MarkEvent {
  return {
    id: 1,
    post_id: 1,
    tag: 'a',
    slot: 'community',
    action: 'add',
    cause: 'user',
    user_id: 20,
    mark_user_id: 20,
    mark_created_at: 1000,
    created_at: 1000,
    ...fields,
  };
}

describe('isValidTag', () => {
  it('accepts Danbooru tag names', () => {
    expect(isValidTag('cherry_blossoms')).toBe(true);
    expect(isValidTag(':d')).toBe(true);
    expect(isValidTag('x'.repeat(170))).toBe(true);
  });

  it('rejects empty, long, spaced and upper-case names', () => {
    expect(isValidTag('')).toBe(false);
    expect(isValidTag('x'.repeat(171))).toBe(false);
    expect(isValidTag('two words')).toBe(false);
    expect(isValidTag('Upper')).toBe(false);
  });
});

describe('checkAdd', () => {
  it('needs the tag on the post', () => {
    expect(checkAdd(post, 'z', 'community', 20)).toBe('tag_not_on_post');
  });

  it('keeps uploader slots for the uploader', () => {
    expect(checkAdd(post, 'a', 'uploader', 20)).toBe('uploader_slot_locked');
    expect(checkAdd(post, 'a', 'uploader', 10)).toBeNull();
    expect(checkAdd(post, 'a', 'community', 20)).toBeNull();
  });
});

describe('checkReplace', () => {
  const marks = [
    {tag: 'gone', slot: 'uploader' as const, user_id: 10, created_at: 1},
    {tag: 'a', slot: 'uploader' as const, user_id: 10, created_at: 1},
    {tag: 'old', slot: 'community' as const, user_id: 10, created_at: 1},
  ];

  it('accepts the uploader replacing their own asleep mark', () => {
    expect(checkReplace(marks, 'gone', 'uploader', post, 10)).toBeNull();
  });

  it('refuses awake marks, community marks, other users and community adds', () => {
    expect(checkReplace(marks, 'a', 'uploader', post, 10)).toBe(
      'invalid_replace',
    );
    expect(checkReplace(marks, 'old', 'uploader', post, 10)).toBe(
      'invalid_replace',
    );
    expect(checkReplace(marks, 'gone', 'uploader', post, 20)).toBe(
      'invalid_replace',
    );
    expect(checkReplace(marks, 'gone', 'community', post, 10)).toBe(
      'invalid_replace',
    );
    expect(checkReplace(marks, 'none', 'uploader', post, 10)).toBe(
      'invalid_replace',
    );
  });
});

describe('checkMove', () => {
  it('lets only the uploader move a mark to the uploader slot', () => {
    expect(checkMove(post, 'a', 'uploader', 10)).toBeNull();
    expect(checkMove(post, 'a', 'uploader', 20)).toBe('uploader_slot_locked');
    expect(checkMove(null, 'a', 'uploader', 10)).toBe('uploader_slot_locked');
    expect(checkMove(post, 'z', 'uploader', 10)).toBe('tag_not_on_post');
  });

  it('leaves a move to the community slot to the database', () => {
    expect(checkMove(null, 'a', 'community', 20)).toBeNull();
  });
});

describe('staleCommunityTags', () => {
  it('lists community marks whose tag left the post, not uploader marks', () => {
    const marks = [
      {tag: 'a', slot: 'community' as const, user_id: 20, created_at: 1},
      {tag: 'x', slot: 'community' as const, user_id: 20, created_at: 1},
      {tag: 'y', slot: 'uploader' as const, user_id: 10, created_at: 1},
    ];
    expect(staleCommunityTags(marks, post)).toEqual(['x']);
  });
});

describe('undoMark', () => {
  const removal = event({
    action: 'remove',
    user_id: 20,
    mark_user_id: 30,
    mark_created_at: 500,
    created_at: 1000,
  });

  it('restores owner, date and kind within the hour', () => {
    expect(undoMark(removal, 20, 10, 1000 + 3599)).toEqual({
      tag: 'a',
      slot: 'community',
      user_id: 30,
      created_at: 500,
    });
  });

  it('does nothing after an hour, for another user, or after another event', () => {
    expect(undoMark(removal, 20, 10, 1000 + 3600)).toBeNull();
    expect(undoMark(removal, 21, 10, 1001)).toBeNull();
    expect(undoMark(event({action: 'add'}), 20, 10, 1001)).toBeNull();
    expect(undoMark(null, 20, 10, 1001)).toBeNull();
  });

  it('does not undo a prune', () => {
    expect(
      undoMark({...removal, cause: 'prune', user_id: 0}, 0, 10, 1001),
    ).toBeNull();
  });

  it('brings an uploader mark back only for the uploader', () => {
    const uploaderRemoval = {
      ...removal,
      slot: 'uploader' as const,
      user_id: 99,
    };
    expect(undoMark(uploaderRemoval, 99, 10, 1001)).toBeNull();
    const own = {...uploaderRemoval, user_id: 10, mark_user_id: 10};
    expect(undoMark(own, 10, 10, 1001)?.slot).toBe('uploader');
  });
});

describe('mergeHistory', () => {
  it("merges one user's events within an hour into their net result", () => {
    const entries = mergeHistory([
      event({id: 1, tag: 'a', action: 'add', created_at: 0}),
      event({id: 2, tag: 'b', action: 'add', created_at: 100}),
      event({id: 3, tag: 'b', action: 'remove', created_at: 200}),
      event({
        id: 4,
        tag: 'c',
        action: 'remove',
        slot: 'uploader',
        created_at: 300,
      }),
    ]);
    expect(entries).toEqual([
      {
        user_id: 20,
        from: 0,
        to: 300,
        added: [{tag: 'a', slot: 'community'}],
        removed: [{tag: 'c', slot: 'uploader'}],
        converted: [],
      },
    ]);
  });

  it('starts a new entry after an hour or after another user', () => {
    const entries = mergeHistory([
      event({id: 1, tag: 'a', created_at: 0}),
      event({id: 2, tag: 'b', created_at: 3600}),
      event({id: 3, tag: 'c', user_id: 21, created_at: 3601}),
      event({id: 4, tag: 'd', created_at: 3602}),
    ]);
    expect(entries.map(e => [e.user_id, e.added.map(a => a.tag)])).toEqual([
      [20, ['d']],
      [21, ['c']],
      [20, ['b']],
      [20, ['a']],
    ]);
  });

  it('reports moves as conversions and drops entries with no net change', () => {
    const entries = mergeHistory([
      event({id: 1, tag: 'a', action: 'move', slot: 'uploader', created_at: 0}),
      event({id: 2, tag: 'b', action: 'add', user_id: 21, created_at: 1}),
      event({id: 3, tag: 'b', action: 'remove', user_id: 21, created_at: 2}),
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0].converted).toEqual([
      {tag: 'a', from: 'community', to: 'uploader'},
    ]);
  });

  it('shows prunes as a clean-up, apart from the add that caused them', () => {
    const entries = mergeHistory([
      event({id: 1, tag: 'a', action: 'remove', cause: 'prune', created_at: 0}),
      event({id: 2, tag: 'b', action: 'add', created_at: 0}),
    ]);
    expect(
      entries.map(e => [e.user_id, e.removed.length, e.added.length]),
    ).toEqual([
      [20, 0, 1],
      [0, 1, 0],
    ]);
  });
});
