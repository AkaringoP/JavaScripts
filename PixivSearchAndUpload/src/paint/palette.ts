import type {Verdict} from '../judge';

/**
 * The colour of each state. A bar sits on a band of black at BAND_OPACITY
 * over the picture, and each colour stands out by at least 3:1 from that
 * band over a white picture and over a black one. Each state also has its
 * own shape (see bar.ts), so the bar reads without colour.
 */
export const PALETTE: Readonly<Record<Verdict, string>> = {
  found: '#3dd56d',
  partial: '#3dd56d',
  revised: '#ffb347',
  missing: '#ff0000',
  failed: '#8c9bff',
  checking: '#b3b3b3',
};

/**
 * Opacity of the band of black under a bar. 0.8 (was 0.75) since red is
 * plain red (2.0.5): at 0.75 it stood out by 2.6:1 over a white picture.
 */
export const BAND_OPACITY = 0.8;

/**
 * The band under a desktop's line of words: plain black, so every colour
 * stands out by 4.5:1 whatever is under the line, as words of its size
 * need (the 80% band let a white page through: plain red stood out by
 * 3.2:1).
 */
export const LINE_BAND = '#000000';
