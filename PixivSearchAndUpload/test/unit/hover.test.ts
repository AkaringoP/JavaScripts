import {describe, expect, it} from 'vitest';

import {tipLeft} from '../../src/paint/hover';

describe('tipLeft', () => {
  it("lines a tip up with the left of a line narrower than it, as a thumbnail's", () => {
    expect(tipLeft({left: 100, width: 184}, 300, 1920)).toBe(100);
  });

  it('centres a tip under a line wider than it, as under a picture of an artwork page', () => {
    expect(tipLeft({left: 341, width: 912}, 200, 1920)).toBe(697);
  });

  it('keeps a tip inside the screen, 4px from its edges', () => {
    expect(tipLeft({left: 1800, width: 100}, 300, 1920)).toBe(1616);
    expect(tipLeft({left: -40, width: 100}, 300, 1920)).toBe(4);
  });
});
