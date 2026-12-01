import {describe, expect, it} from 'vitest';

import {distanceToViewport, sameBox} from '../../src/scan/geometry';
import type {Box} from '../../src/scan/geometry';

const VIEW = {width: 378, height: 675};

/** A box at left, top of the given size. */
function box(left: number, top: number, width = 100, height = 100): Box {
  return {left, top, width, height};
}

describe('distanceToViewport', () => {
  it('is 0 for a box on screen, even in part', () => {
    expect(distanceToViewport(box(10, 10), VIEW.width, VIEW.height)).toBe(0);
    expect(distanceToViewport(box(10, -50), VIEW.width, VIEW.height)).toBe(0);
    expect(distanceToViewport(box(10, 600), VIEW.width, VIEW.height)).toBe(0);
  });

  it('measures how far below or above the screen a box is', () => {
    expect(distanceToViewport(box(10, 975), VIEW.width, VIEW.height)).toBe(300);
    expect(distanceToViewport(box(10, -400), VIEW.width, VIEW.height)).toBe(
      300,
    );
  });

  it('measures how far to the side a box is, as in a carousel', () => {
    expect(distanceToViewport(box(578, 10), VIEW.width, VIEW.height)).toBe(200);
    expect(distanceToViewport(box(-300, 10), VIEW.width, VIEW.height)).toBe(
      200,
    );
  });

  it('takes the larger of the two', () => {
    expect(distanceToViewport(box(578, 975), VIEW.width, VIEW.height)).toBe(
      300,
    );
  });

  it('puts a box that is not laid out infinitely far', () => {
    expect(distanceToViewport(box(0, 0, 0, 0), VIEW.width, VIEW.height)).toBe(
      Number.POSITIVE_INFINITY,
    );
  });
});

describe('sameBox', () => {
  it('allows a pixel of rounding', () => {
    expect(sameBox(box(0, 0, 126, 126), box(0.5, 0, 126, 125.5))).toBe(true);
    expect(sameBox(box(0, 0, 126, 126), box(0, 0, 126, 128))).toBe(false);
    expect(sameBox(box(0, 0, 126, 126), box(4, 0, 126, 126))).toBe(false);
  });
});
