/**
 * @fileoverview Unit tests for the colors of the groups.
 */
import {describe, it, expect} from 'vitest';
import {huesAwayFrom, stringToColor} from '../src/utils';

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

  it('gives a name one color, and names with near hashes different ones', () => {
    const hues = huesAwayFrom(DARK, true);
    const colors = ['Fuyuko', 'Asahi', 'Mei'].map(name =>
      stringToColor(name, true, hues),
    );
    expect(stringToColor('Mei', true, hues)).toBe(colors[2]);
    const [fuyuko, asahi, mei] = colors.map(c => Number(/\d+/.exec(c)![0]));
    expect(asahi - fuyuko).toBeGreaterThan(40);
    expect(mei - asahi).toBeGreaterThan(40);
  });
});
