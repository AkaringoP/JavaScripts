import {describe, expect, it} from 'vitest';

import {judge, judgeSegments} from '../../src/judge';
import type {Subject} from '../../src/judge';
import type {Entry} from '../../src/lookup/lookup';
import type {PostSummary} from '../../src/lookup/response';

/** The revision a thumbnail shows in these tests. */
const NOW = '2024/05/06/07/08/09';
/** An older revision. */
const BEFORE = '2020/01/02/03/04/05';

/** A post of a page of the current revision, active. */
function post(
  id: number,
  page: number | null,
  more: Partial<PostSummary> = {},
): PostSummary {
  return {
    id,
    page,
    date: NOW,
    ugoira: false,
    deleted: false,
    banned: false,
    badRevision: false,
    rating: null,
    score: null,
    ...more,
  };
}

/** An answered entry with these posts. */
function done(posts: readonly PostSummary[], more: Partial<Entry> = {}): Entry {
  return {
    state: 'done',
    posts,
    complete: true,
    checkedAt: 1000,
    tries: 0,
    reason: null,
    small: false,
    remembered: false,
    ...more,
  };
}

/** A whole artwork of n pages showing the current revision. */
function artwork(pageCount: number, more: Partial<Subject> = {}): Subject {
  return {pageCount, page: null, date: NOW, ...more};
}

describe('judge: before an answer', () => {
  it('is checking while nothing is known', () => {
    expect(judge(undefined, artwork(1))).toMatchObject({
      verdict: 'checking',
      postId: null,
      rechecking: false,
    });
  });

  it('keeps the last answer while it is looked up again', () => {
    const entry = done([post(5, 0)], {state: 'loading'});
    expect(judge(entry, artwork(1))).toMatchObject({
      verdict: 'found',
      postId: 5,
      rechecking: true,
    });
    expect(judge(done([], {state: 'pending'}), artwork(1))).toMatchObject({
      verdict: 'missing',
      rechecking: true,
    });
    expect(judge(done([post(5, 0)]), artwork(1)).rechecking).toBe(false);
  });

  it('is checking while pending or loading', () => {
    expect(
      judge(done([], {state: 'pending', checkedAt: 0}), artwork(1)).verdict,
    ).toBe('checking');
    expect(
      judge(done([], {state: 'loading', checkedAt: 0}), artwork(1)).verdict,
    ).toBe('checking');
  });

  it('is checking again when a failed lookup is tried again', () => {
    const entry = done([], {state: 'pending', reason: 'network', tries: 1});
    expect(judge(entry, artwork(1))).toMatchObject({
      verdict: 'checking',
      rechecking: false,
    });
  });
});

describe('judge: failures', () => {
  it.each([
    ['network', 'could not be reached'],
    ['timeout', 'did not answer in time'],
    ['server', 'had an error'],
    ['bad-response', 'unexpected page'],
    ['blocked', 'open Danbooru once'],
    ['client', 'refused'],
    ['tag-limit', 'search-term limit'],
    ['too-many-posts', 'Too many posts'],
  ] as const)('names the reason: %s', (reason, words) => {
    const result = judge(
      done([], {state: 'failed', reason, tries: 1}),
      artwork(1),
    );
    expect(result.verdict).toBe('failed');
    expect(result.label).toContain('Lookup failed');
    expect(result.label).toContain(words);
  });
});

describe('judge: a whole artwork', () => {
  it('is missing without posts', () => {
    expect(judge(done([]), artwork(3))).toMatchObject({
      verdict: 'missing',
      label: 'Not on Danbooru',
      postId: null,
    });
  });

  it('is found with a post of its one page', () => {
    expect(judge(done([post(7, 0)]), artwork(1))).toMatchObject({
      verdict: 'found',
      label: 'On Danbooru',
      postId: 7,
    });
  });

  it('is found with a post of every page', () => {
    const posts = [post(4, 3), post(3, 2), post(2, 1), post(1, 0)];
    expect(judge(done(posts), artwork(4))).toMatchObject({
      verdict: 'found',
      label: 'On Danbooru: all 4 pages',
      postId: 4,
    });
  });

  it('is partly posted with one post of a work of ten pages, and found with ten', () => {
    expect(judge(done([post(1, 0), post(2, 2)]), artwork(10))).toMatchObject({
      verdict: 'partial',
      label: '2 of 10 pages on Danbooru: 1, 3',
    });
    const posts = Array.from(Array(10).keys(), i => post(i + 1, i));
    expect(judge(done(posts), artwork(10)).verdict).toBe('found');
  });

  it('is partly posted with posts of some pages, and names them', () => {
    expect(judge(done([post(3, 2), post(1, 0)]), artwork(4))).toMatchObject({
      verdict: 'partial',
      label: '2 of 4 pages on Danbooru: 1, 3',
      postId: 3,
      pages: {posted: 2, of: 4},
    });
  });

  it('counts the posts that name no page among the pages posted', () => {
    const posts = [post(1, 0), post(2, null)];
    expect(judge(done(posts), artwork(4)).pages).toEqual({posted: 2, of: 4});
  });

  it('counts the pages posted only for a work partly posted', () => {
    expect(judge(done([post(1, 0)]), artwork(1)).pages).toBeUndefined();
    const all = [post(2, 1), post(1, 0)];
    expect(judge(done(all), artwork(2)).pages).toBeUndefined();
  });

  it('passes over posts of pages the work does not have', () => {
    expect(judge(done([post(2, 5), post(1, 0)]), artwork(2))).toMatchObject({
      verdict: 'partial',
      label: '1 of 2 pages on Danbooru: 1',
    });
  });

  it('says all pages when every page is named, whatever else is posted', () => {
    const posts = [post(3, null), post(2, 1), post(1, 0)];
    expect(judge(done(posts), artwork(2)).label).toBe(
      'On Danbooru: all 2 pages (some sources name no page)',
    );
  });

  it('does not list the pages of a long work', () => {
    const posts = [post(1, 0), post(2, 5), post(3, 9)];
    expect(judge(done(posts), artwork(40)).label).toBe(
      '3 of 40 pages on Danbooru',
    );
  });

  it('counts posts whose source names no page', () => {
    const posts = [post(1, 0), post(2, null), post(3, null), post(4, null)];
    expect(judge(done(posts), artwork(4))).toMatchObject({
      verdict: 'found',
      label: 'On Danbooru: 4 posts for 4 pages (some sources name no page)',
    });
    expect(judge(done(posts.slice(0, 2)), artwork(4))).toMatchObject({
      verdict: 'partial',
      label: '2 of 4 pages on Danbooru (some sources name no page)',
    });
  });

  it('is revised when Danbooru has only an older version', () => {
    const posts = [post(1, 0, {date: BEFORE})];
    expect(judge(done(posts), artwork(1))).toMatchObject({
      verdict: 'revised',
      label: 'On Danbooru, but an older version (2020-01-02)',
      postId: 1,
    });
  });

  it('is found when the newer version is marked as a bad revision', () => {
    const posts = [post(1, 0, {date: BEFORE, badRevision: true})];
    expect(judge(done(posts), artwork(1))).toMatchObject({
      verdict: 'found',
      label:
        'On Danbooru (the older version, kept: the revision is marked bad)',
    });
  });

  it('is found when any post of the older version marks the revision bad', () => {
    const posts = [
      post(2, 1, {date: BEFORE}),
      post(1, 0, {date: BEFORE, badRevision: true}),
    ];
    expect(judge(done(posts), artwork(2)).verdict).toBe('found');
  });

  it('judges only the current version when both are there', () => {
    const posts = [post(2, 1, {date: BEFORE}), post(1, 0)];
    expect(judge(done(posts), artwork(2))).toMatchObject({
      verdict: 'partial',
      label: '1 of 2 pages on Danbooru: 1',
      postId: 1,
    });
  });

  it('does not compare versions while the thumbnail has no picture yet', () => {
    const posts = [post(1, 0, {date: BEFORE})];
    expect(judge(done(posts), artwork(1, {date: null})).verdict).toBe('found');
  });

  it('counts a post whose source has no date as the current version, and says so', () => {
    const posts = [post(1, null, {date: null})];
    expect(judge(done(posts), artwork(1))).toMatchObject({
      verdict: 'found',
      label: 'On Danbooru (no source names a page or version)',
    });
  });

  it('adds no note for an old image address, which has a page but no date', () => {
    const posts = [post(1, 0, {date: null})];
    expect(judge(done(posts), artwork(1)).label).toBe('On Danbooru');
  });

  it('counts posts whose sources are artwork pages page by page, and says so', () => {
    const one = [post(1, null, {date: null})];
    expect(judge(done(one), artwork(10))).toMatchObject({
      verdict: 'partial',
      label: '1 of 10 pages on Danbooru (no source names a page or version)',
    });
    const all = Array.from(Array(10).keys(), i =>
      post(i + 1, null, {date: null}),
    );
    expect(judge(done(all), artwork(10))).toMatchObject({
      verdict: 'found',
      label:
        'On Danbooru: 10 posts for 10 pages (no source names a page or version)',
    });
  });

  it('puts every note in one pair of brackets', () => {
    const posts = [post(1, 0, {deleted: true}), post(2, null, {deleted: true})];
    expect(judge(done(posts, {complete: false}), artwork(3)).label).toBe(
      '2 of 3 pages on Danbooru (some sources name no page; deleted; more posts than were read)',
    );
  });

  it('is found for a ugoira with its archive posted, without a note', () => {
    // An archive's address has a date but no page; a ugoira has no badge.
    const posts = [post(9, null, {ugoira: true})];
    expect(judge(done(posts), artwork(1))).toMatchObject({
      verdict: 'found',
      label: 'On Danbooru',
    });
  });

  it('says when the only posts are deleted or banned, and links the least hidden', () => {
    expect(
      judge(done([post(5, 0, {deleted: true})]), artwork(1)),
    ).toMatchObject({
      verdict: 'found',
      label: 'On Danbooru (deleted)',
      postId: 5,
    });
    expect(judge(done([post(6, 0, {banned: true})]), artwork(1)).label).toBe(
      'On Danbooru (banned)',
    );
    const mixed = [post(8, 0, {banned: true}), post(7, 0, {deleted: true})];
    expect(judge(done(mixed), artwork(1))).toMatchObject({
      label: 'On Danbooru (deleted or banned)',
      postId: 7,
    });
    const withActive = [post(8, 0, {deleted: true}), post(7, 0)];
    expect(judge(done(withActive), artwork(1))).toMatchObject({
      label: 'On Danbooru',
      postId: 7,
    });
  });

  it('says when not every post could be read', () => {
    const entry = done([post(1, 0)], {complete: false});
    expect(judge(entry, artwork(1)).label).toBe(
      'On Danbooru (more posts than were read)',
    );
  });
});

describe('judge: one page of a work', () => {
  const page2 = (more: Partial<Subject> = {}): Subject => ({
    pageCount: 3,
    page: 1,
    date: NOW,
    ...more,
  });

  it('is found with a post of that page', () => {
    expect(judge(done([post(2, 1), post(1, 0)]), page2())).toMatchObject({
      verdict: 'found',
      label: 'Page 2 is on Danbooru',
      postId: 2,
    });
  });

  it('is missing when only other pages are posted', () => {
    expect(judge(done([post(1, 0)]), page2())).toMatchObject({
      verdict: 'missing',
      label: 'Page 2 is not on Danbooru (other pages are)',
      postId: null,
    });
  });

  it('is partly posted when the sources name no page', () => {
    expect(judge(done([post(1, null)]), page2())).toMatchObject({
      verdict: 'partial',
      label: 'The work is on Danbooru; its sources name no page',
      postId: 1,
    });
  });

  it('is revised when that page is there only in an older version', () => {
    expect(judge(done([post(2, 1, {date: BEFORE})]), page2()).verdict).toBe(
      'revised',
    );
  });

  it('is found when that page is there in both versions', () => {
    const posts = [post(3, 1), post(2, 1, {date: BEFORE})];
    expect(judge(done(posts), page2())).toMatchObject({
      verdict: 'found',
      postId: 3,
    });
  });

  it('is missing when only other pages are there in an older version', () => {
    expect(judge(done([post(1, 0, {date: BEFORE})]), page2()).verdict).toBe(
      'missing',
    );
  });

  it('counts a post that names no page or version as maybe this page', () => {
    const posts = [post(3, null, {date: null}), post(2, 1, {date: BEFORE})];
    expect(judge(done(posts), page2()).verdict).toBe('partial');
  });
});

describe('judgeSegments: the summary of an artwork page', () => {
  const verdicts = (entry: Entry | undefined, subject: Subject): string[] =>
    judgeSegments(entry, subject).map(j => j.verdict);

  it('has one segment for a work of one page', () => {
    expect(judgeSegments(done([post(1, 0)]), artwork(1))).toEqual([
      judge(done([post(1, 0)]), artwork(1)),
    ]);
  });

  it('has one segment for a ugoira, its archive posted', () => {
    const posts = [post(9, null, {ugoira: true})];
    expect(verdicts(done(posts), artwork(1))).toEqual(['found']);
  });

  it('has a segment for each page of a work of up to eight pages', () => {
    const posts = [post(3, 2), post(1, 0)];
    expect(verdicts(done(posts), artwork(4))).toEqual([
      'found',
      'missing',
      'found',
      'missing',
    ]);
    expect(judgeSegments(done(posts), artwork(4))[1]?.label).toBe(
      'Page 2 is not on Danbooru (other pages are)',
    );
    expect(verdicts(done(posts), artwork(8))).toHaveLength(8);
  });

  it('has one segment for the whole of a longer work', () => {
    const posts = [post(3, 2), post(1, 0)];
    expect(judgeSegments(done(posts), artwork(9))).toEqual([
      judge(done(posts), artwork(9)),
    ]);
  });

  it('shows every page the same while nothing is known, or on a failure', () => {
    expect(verdicts(undefined, artwork(3))).toEqual([
      'checking',
      'checking',
      'checking',
    ]);
    const failed = done([], {state: 'failed', reason: 'network', tries: 1});
    expect(verdicts(failed, artwork(2))).toEqual(['failed', 'failed']);
    expect(verdicts(done([]), artwork(2))).toEqual(['missing', 'missing']);
  });

  it('shows the pages posted only in an older version as revised', () => {
    const posts = [post(1, 0, {date: BEFORE})];
    expect(verdicts(done(posts), artwork(2))).toEqual(['revised', 'missing']);
  });
});
