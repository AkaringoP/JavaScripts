import {describe, expect, it} from 'vitest';

import {BAND_OPACITY, LINE_BAND, PALETTE} from '../../src/paint/palette';

/** Relative luminance of an sRGB colour (WCAG 2). */
function luminance(rgb: readonly number[]): number {
  const linear = rgb.map(channel => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return (
    0.2126 * (linear[0] ?? 0) +
    0.7152 * (linear[1] ?? 0) +
    0.0722 * (linear[2] ?? 0)
  );
}

/** The contrast ratio of two colours. */
function contrast(a: readonly number[], b: readonly number[]): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

/** "#rrggbb" as numbers. */
function rgbOf(hex: string): number[] {
  return [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
}

/** The band over a picture of this grey. */
function bandOver(grey: number): number[] {
  const value = Math.round(grey * (1 - BAND_OPACITY));
  return [value, value, value];
}

describe('PALETTE', () => {
  it('shows a work not on Danbooru in plain red, as the owner asked', () => {
    expect(PALETTE.missing).toBe('#ff0000');
  });

  const colours = Object.entries(PALETTE).map(([state, hex]) => ({state, hex}));
  it.each(colours)(
    '$state stands out by 3:1 from the band over a white or a black picture',
    ({hex}) => {
      expect(contrast(rgbOf(hex), bandOver(255))).toBeGreaterThanOrEqual(3);
      expect(contrast(rgbOf(hex), bandOver(0))).toBeGreaterThanOrEqual(3);
    },
  );

  it.each(colours)(
    "$state as a line's words stands out by 4.5:1 from the line's band, whatever is under it",
    ({hex}) => {
      expect(contrast(rgbOf(hex), rgbOf(LINE_BAND))).toBeGreaterThanOrEqual(
        4.5,
      );
    },
  );
});
