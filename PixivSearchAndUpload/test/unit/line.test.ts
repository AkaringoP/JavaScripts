import {describe, expect, it} from 'vitest';

import type {Judgement, Verdict} from '../../src/judge';
import {lineOf} from '../../src/paint/line';

/** A judgement of a verdict, with a post to open when given. */
function judgement(
  verdict: Verdict,
  postId: number | null = null,
  rechecking = false,
): Judgement {
  return {verdict, label: `${verdict} label`, postId, rechecking};
}

describe('lineOf', () => {
  it('names the post, as Pixiv Image Searches and Stuff did', () => {
    expect(lineOf(judgement('found', 123), 1)).toBe('post #123');
  });

  it('counts the posts when there are several', () => {
    expect(lineOf(judgement('found', 123), 3)).toBe('(3 sources)');
  });

  it('says when only some pages are posted', () => {
    expect(lineOf(judgement('partial', 7), 1)).toBe('post #7 · some pages');
    expect(lineOf(judgement('partial', 7), 2)).toBe('(2 sources) · some pages');
  });

  it('says when Danbooru has an older version only', () => {
    expect(lineOf(judgement('revised', 9), 1)).toBe('post #9 · older version');
    expect(lineOf(judgement('revised', 9), 2)).toBe(
      '(2 sources) · older version',
    );
  });

  it.each([
    ['missing', '(no sources)'],
    ['failed', '(error)'],
    ['checking', 'Searching...'],
  ] as const)('words %s as %j', (verdict, text) => {
    expect(lineOf(judgement(verdict), 0)).toBe(text);
  });

  it('keeps the known answer while it is looked up again', () => {
    expect(lineOf(judgement('found', 5, true), 1)).toBe('post #5');
  });

  it('counts the posts when the post to open is not known', () => {
    expect(lineOf(judgement('found'), 1)).toBe('(1 source)');
  });
});
