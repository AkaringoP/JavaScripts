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
  missing: '#ff6b6b',
  failed: '#8c9bff',
  checking: '#b3b3b3',
};

/** Opacity of the band of black under a bar. */
export const BAND_OPACITY = 0.75;
