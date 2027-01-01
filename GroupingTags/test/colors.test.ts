/**
 * @fileoverview Unit tests for the colors of the groups.
 */
import {describe, it, expect} from 'vitest';
import {borlandRand, groupColors, huesAwayFrom} from '../src/colors';

// Artist, copyright, character, general, meta: Danbooru's default themes.
const LIGHT = [
  [192, 0, 4],
  [168, 0, 170],
  [0, 171, 44],
  [0, 117, 248],
  [253, 146, 0],
];
const DARK = [
  [255, 138, 139],
  [199, 151, 255],
  [53, 198, 74],
  [0, 155, 230],
  [234, 208, 132],
];

describe('Group colors', () => {
  it('leaves out the hues of the tag categories', () => {
    const light = huesAwayFrom(LIGHT, false);
    const dark = huesAwayFrom(DARK, true);
    // Red, magenta, green, blue and orange, as HSL has them.
    [0, 300, 135, 212, 35].forEach(hue => expect(light).not.toContain(hue));
    // Pink, violet, green, azure and yellow.
    [0, 268, 129, 200, 45].forEach(hue => expect(dark).not.toContain(hue));
    expect(light.length).toBeGreaterThan(60);
    expect(dark.length).toBeGreaterThan(60);
  });

  it('uses every hue when the categories leave none', () => {
    const everywhere = Array.from({length: 36}, (_, i) => [
      128 + 100 * Math.cos((i * Math.PI) / 18),
      128 + 100 * Math.cos((i * Math.PI) / 18 - 2.1),
      128 + 100 * Math.cos((i * Math.PI) / 18 + 2.1),
    ]);
    expect(huesAwayFrom(everywhere, true)).toHaveLength(360);
  });

  const hues = huesAwayFrom(DARK, true);
  const hueOf = (color: string) => Number(/\d+/.exec(color)![0]);

  it('draws what Borland C draws', () => {
    const draws = borlandRand(1);
    const first = [1, 2, 3, 4, 5].map(() => draws.next().value);
    // The start of Borland's sequence for srand(1).
    expect(first).toEqual([346, 130, 10982, 1090, 11656]);
  });

  it('repeats its colors', () => {
    const names = ['Fuyuko', 'Asahi', 'Mei'];
    expect(groupColors(names, true, hues)).toEqual(
      groupColors(names, true, hues),
    );
    // A group added later leaves the others alone.
    const more = groupColors([...names, 'Outfit'], true, hues);
    for (const [name, color] of groupColors(names, true, hues)) {
      expect(more.get(name)).toBe(color);
    }
  });

  it('keeps the groups of one post apart', () => {
    const posts = [
      ['Girl1', 'Girl2', 'Girl3', 'Girl4', 'Girl5'],
      ['Fuyuko', 'Asahi', 'Mei', 'Hair', 'Outfit'],
      ['a', 'b', 'c', 'd', 'e'],
    ];
    for (const names of posts) {
      const drawn = [...groupColors(names, true, hues).values()].map(hueOf);
      for (const [i, hue] of drawn.entries()) {
        expect(hues).toContain(hue);
        for (const other of drawn.slice(0, i)) {
          const apart = Math.abs(hue - other);
          expect(Math.min(apart, 360 - apart)).toBeGreaterThan(8);
        }
      }
    }
  });

  it('still gives a color when there are more groups than hues', () => {
    const names = Array.from({length: 40}, (_, i) => `Group${i}`);
    expect(groupColors(names, false, hues).size).toBe(40);
  });
});
