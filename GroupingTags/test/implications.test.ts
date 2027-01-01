/**
 * @fileoverview Unit tests for the tags a tag implies, and for groups that
 * take and give them together.
 */
import {describe, it, expect, vi} from 'vitest';
import {
  Implications,
  withImplied,
  withoutImplied,
} from '../src/core/implications';

const DIRECT: Record<string, string[]> = {
  frilled_corset: ['frills', 'corset'],
  black_jacket: ['jacket'],
  brown_jacket: ['jacket'],
  a: ['b'],
  b: ['c'],
};

/** Answers as Danbooru does: one level, an entry for every name asked. */
const answer = async (names: string[]) =>
  new Map(names.map(name => [name, DIRECT[name] ?? []]));

describe('Implications', () => {
  it('follows a chain to its end', async () => {
    const implications = new Implications(answer);
    expect(implications.knows('a')).toBe(false);
    await implications.load(['a']);
    expect(implications.impliedBy('a')).toEqual(['b', 'c']);
    expect(implications.knows('a')).toBe(true);
  });

  it('asks for each tag once, also at the same time', async () => {
    const fetchNames = vi.fn(answer);
    const implications = new Implications(fetchNames);
    await Promise.all([
      implications.load(['black_jacket', 'jacket']),
      implications.load(['black_jacket']),
    ]);
    await implications.load(['black_jacket']);
    expect(fetchNames).toHaveBeenCalledTimes(1);
  });

  it('splits many tags over requests', async () => {
    const fetchNames = vi.fn(answer);
    const tags = Array.from({length: 250}, (_, i) => `tag_${i}`);
    await new Implications(fetchNames).load(tags);
    expect(fetchNames.mock.calls.map(([names]) => names.length)).toEqual([
      100, 100, 50,
    ]);
  });

  it('asks again after a request that failed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchNames = vi.fn(answer).mockRejectedValueOnce(new Error('503'));
    const implications = new Implications(fetchNames);
    await implications.load(['black_jacket']);
    expect(implications.knows('black_jacket')).toBe(false);
    await implications.load(['black_jacket']);
    expect(implications.impliedBy('black_jacket')).toEqual(['jacket']);
    warn.mockRestore();
  });

  it('ends on a circle', async () => {
    const circle = new Implications(
      async names => new Map(names.map(n => [n, [n === 'x' ? 'y' : 'x']])),
    );
    await circle.load(['x']);
    expect(circle.impliedBy('x')).toEqual(['y']);
  });
});

describe('a tag put into a group and taken out', () => {
  const impliedBy = (tag: string) => DIRECT[tag] ?? [];

  it('brings only what the post has', () => {
    const post = new Set(['frilled_corset', 'corset']);
    expect(
      withImplied(['hat'], 'frilled_corset', ['frills', 'corset'], post),
    ).toEqual(['hat', 'frilled_corset', 'corset']);
  });

  it('takes what it implies out again', () => {
    expect(
      withoutImplied(
        ['hat', 'frilled_corset', 'frills', 'corset'],
        'frilled_corset',
        impliedBy,
      ),
    ).toEqual(['hat']);
  });

  it('leaves what another tag of the group implies', () => {
    expect(
      withoutImplied(
        ['black_jacket', 'brown_jacket', 'jacket'],
        'black_jacket',
        impliedBy,
      ),
    ).toEqual(['brown_jacket', 'jacket']);
  });
});
