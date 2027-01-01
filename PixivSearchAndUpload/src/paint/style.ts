import {BAND_OPACITY, LINE_BAND, PALETTE} from './palette';

/** The class of every bar. */
export const BAR_CLASS = 'pdsu-bar';
/** The class of a bar over a picture: a strip along its bottom edge. */
export const STRIP_CLASS = 'pdsu-strip';
/** The class of a thumbnail's line of words on a desktop. */
export const LINE_CLASS = 'pdsu-line';
/** The class of the desktop's tip for a line. */
export const HOVER_CLASS = 'pdsu-hover';
/** The class of a line of words in that tip. */
export const HOVER_LINE_CLASS = 'pdsu-hover-line';
/** The class of an artwork page's summary bar, which is not over a picture. */
export const SUMMARY_CLASS = 'pdsu-summary';
/** The class of a segment of a bar. */
export const SEGMENT_CLASS = 'pdsu-bar-seg';
/** The class of the upload button on a picture. */
export const UPLOAD_CLASS = 'pdsu-upload';
/** The class of the zoom viewer's round button, fixed to the screen. */
export const FIXED_CLASS = 'pdsu-fixed';
/** The class of the toast. */
export const TOAST_CLASS = 'pdsu-toast';
/** The class of the cross on a toast that stays. */
export const TOAST_CLOSE_CLASS = 'pdsu-toast-close';
/** The class of the reason why an upload is blocked. */
export const BLOCKED_CLASS = 'pdsu-blocked';
/** The class put on Danbooru's badges, which that reason stands above. */
export const BLOCKED_AT_CLASS = 'pdsu-blocked-at';
/** The class of the tip that reads out a summary's segment. */
export const TIP_CLASS = 'pdsu-tip';
/** The class of the legend. */
export const LEGEND_CLASS = 'pdsu-legend';
/** The class of a sample bar in the legend. */
export const SAMPLE_CLASS = 'pdsu-sample';

/** The band of black that bars and buttons sit on. */
const BAND = `rgba(0, 0, 0, ${String(BAND_OPACITY)})`;
/** The thin light edge around the band, for dark pictures. */
const EDGE = 'rgba(255, 255, 255, 0.35)';

/**
 * The script's whole style, added to the page once, with the first thing it
 * shows.
 *
 * A bar over a picture is a strip along its bottom edge, the picture's
 * whole width and 6px of its height with the band, so that it hides as
 * little of the picture as the 4px line of the script before this one. It
 * takes no taps: they reach the picture, and pixiv's bookmark button in
 * the corner. A summary sits above the row of reactions instead, on a band
 * of its own. Each state has its own shape as well as colour, on each
 * segment and on the round button's ring, and keeps it in a strip.
 *
 * A work that is looked up pulses on its artwork page's summary and on the
 * round button. The bars over pictures show the thin line still: a pulse
 * started on each thumbnail that comes near was the largest single cost of
 * the script on a scrolling list. An answer that is looked up again pulses
 * everywhere.
 *
 * The upload button takes the top-left corner of a picture, 40px to tap,
 * over pixiv's R-18 badge or rank. Its ring is green when the picture is
 * on Danbooru. On a picture without a bar (a page of the vertical viewer)
 * the ring shows the state instead, drawn like the round button's and
 * inside the button's 26px. The round button of the zoom viewer
 * stays in the bottom-left corner of the screen; the script lifts it above
 * the viewer's controls, which lie along the bottom.
 *
 * A toast sits at the bottom centre, clear of the edge. The summary is
 * the one bar that takes taps: each segment, 6px high, takes them 24px high
 * and shows its words in a tip. The legend draws each state with a sample
 * bar.
 *
 * What is drawn stays under what pixiv lays over the page (its panels, the
 * row of reactions that sticks to the window). A desktop's line lies outside
 * the cell, in the flow of the list, where a z-index would compete with
 * those: it has none. Under a picture of the artwork page it has the row of
 * reactions' own, which comes later and wins: pixiv's clear buttons lie over
 * the pictures there and would take its clicks. What lies in a cell, over
 * its picture, is kept in there: most of pixiv's desktop cells have a
 * z-index of their own, and isolation does the same for the others.
 *
 * A toast that stays (see Toaster.alert) has a red edge and a cross.
 *
 * Upload To Danbooru's buttons are hidden: this script has its own on the
 * same pictures. So is its notice on Danbooru's upload page, where this
 * script tells the same. It runs only on phones, so they stay on a
 * desktop.
 */
export const STYLE = `
  .${BAR_CLASS} {
    position: relative;
    display: flex;
    gap: 3px;
    box-sizing: content-box;
    height: 6px;
    margin: 0;
    padding: 3px;
    border-radius: 6px;
    background: ${BAND};
    box-shadow: 0 0 0 1px ${EDGE};
  }
  .${BAR_CLASS}.${STRIP_CLASS} {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 5;
    gap: 2px;
    height: 4px;
    padding: 1px 0;
    border-radius: 0;
    box-shadow: 0 -1px 0 ${EDGE};
    pointer-events: none;
  }
  .${STRIP_CLASS} > .${SEGMENT_CLASS} {
    border-radius: 0;
  }
  .${BAR_CLASS}.${SUMMARY_CLASS} {
    margin: 0 12px 8px;
  }
  .${LINE_CLASS} {
    display: block;
    box-sizing: border-box;
    height: 16px;
    margin: 0;
    padding: 0 2px;
    overflow: hidden;
    background: ${LINE_BAND};
    font: bold 13px/16px sans-serif;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  figure .${LINE_CLASS} {
    position: relative;
    z-index: 1;
  }
  .${LINE_CLASS}[data-acts] {
    cursor: pointer;
  }
  .${LINE_CLASS}[data-acts]:hover {
    text-decoration: underline;
  }
  @media (hover: hover) and (pointer: fine) {
    .${SUMMARY_CLASS} > .${SEGMENT_CLASS} {
      cursor: pointer;
    }
  }
  .${HOVER_CLASS} {
    position: fixed;
    z-index: 2147483000;
    display: none;
    box-sizing: border-box;
    max-width: 360px;
    padding: 6px 10px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.9);
    box-shadow: 0 0 0 1px ${EDGE};
    color: #fff;
    font: 12px/1.5 sans-serif;
    text-align: left;
  }
  .${HOVER_CLASS}[data-shown] {
    display: block;
  }
  .${HOVER_CLASS} a {
    margin-right: 12px;
    color: #8cc8ff;
    text-decoration: underline;
  }
  .${HOVER_LINE_CLASS} a {
    margin-right: 0;
  }
  .${LINE_CLASS}[data-inside] {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 5;
  }
  .${LINE_CLASS}[data-rechecking] {
    opacity: 0.7;
  }
  .${LINE_CLASS}[data-state="found"],
  .${LINE_CLASS}[data-state="partial"] {
    color: ${PALETTE.found};
  }
  .${LINE_CLASS}[data-state="revised"] {
    color: ${PALETTE.revised};
  }
  .${LINE_CLASS}[data-state="missing"] {
    color: ${PALETTE.missing};
  }
  .${LINE_CLASS}[data-state="failed"] {
    color: ${PALETTE.failed};
  }
  .${LINE_CLASS}[data-state="checking"] {
    color: ${PALETTE.checking};
  }
  .${SUMMARY_CLASS} > .${SEGMENT_CLASS} {
    position: relative;
  }
  .${SUMMARY_CLASS} > .${SEGMENT_CLASS}::after {
    content: "";
    position: absolute;
    inset: -12px 0 -6px;
  }
  .${LINE_CLASS}.${SAMPLE_CLASS} {
    display: inline-block;
    width: 180px;
    margin: 0 12px 0 0;
    vertical-align: middle;
  }
  .${BAR_CLASS}.${SAMPLE_CLASS} {
    flex: none;
    width: 64px;
    margin: 0 12px 0 0;
  }
  .${SEGMENT_CLASS} {
    display: block;
    flex: 1 1 auto;
    box-sizing: border-box;
    height: 100%;
    border-radius: 3px;
  }
  .${SEGMENT_CLASS}[data-state="found"] {
    background: ${PALETTE.found};
  }
  .${SEGMENT_CLASS}[data-state="partial"] {
    background: repeating-linear-gradient(
      135deg, ${PALETTE.partial} 0 3px, transparent 3px 6px);
  }
  .${SEGMENT_CLASS}[data-state="revised"] {
    border-radius: 0;
    background: linear-gradient(${PALETTE.revised} 0 2px, transparent 2px 4px,
      ${PALETTE.revised} 4px);
  }
  .${SEGMENT_CLASS}[data-state="missing"] {
    box-shadow: inset 0 0 0 2px ${PALETTE.missing};
  }
  .${STRIP_CLASS} > .${SEGMENT_CLASS}[data-state="revised"] {
    background: linear-gradient(${PALETTE.revised} 0 1px, transparent 1px 3px,
      ${PALETTE.revised} 3px);
  }
  .${STRIP_CLASS} > .${SEGMENT_CLASS}[data-state="missing"] {
    box-shadow: inset 0 0 0 1px ${PALETTE.missing};
  }
  .${SEGMENT_CLASS}[data-state="failed"] {
    background: repeating-linear-gradient(
      90deg, ${PALETTE.failed} 0 4px, transparent 4px 10px);
  }
  .${SEGMENT_CLASS}[data-state="checking"] {
    background: linear-gradient(${PALETTE.checking}, ${PALETTE.checking})
      center / 100% 2px no-repeat;
  }
  .${SUMMARY_CLASS} > .${SEGMENT_CLASS}[data-state="checking"],
  .${BAR_CLASS}[data-rechecking] > .${SEGMENT_CLASS},
  .${FIXED_CLASS}[data-state="checking"],
  .${FIXED_CLASS}[data-rechecking] {
    animation: pdsu-pulse 0.8s ease-in-out infinite alternate;
  }
  .${UPLOAD_CLASS} {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 6;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 40px;
    height: 40px;
    margin: 0;
    padding: 0;
    -webkit-tap-highlight-color: transparent;
  }
  .${UPLOAD_CLASS} > svg {
    box-sizing: border-box;
    width: 26px;
    height: 26px;
    padding: 4px;
    border-radius: 50%;
    background: ${BAND};
    box-shadow: 0 0 0 1px ${EDGE};
    fill: #fff;
  }
  @media (pointer: fine) {
    .${UPLOAD_CLASS} {
      width: 32px;
      height: 32px;
    }
  }
  @media (hover: hover) {
    .${UPLOAD_CLASS}:hover > svg {
      background: rgba(0, 0, 0, 0.95);
    }
  }
  @media (hover: hover) and (pointer: fine) {
    [data-pdsu-artwork] {
      isolation: isolate;
    }
    .${UPLOAD_CLASS} {
      cursor: pointer;
    }
    .${UPLOAD_CLASS} > svg {
      transition: transform 0.12s ease-out;
    }
    .${UPLOAD_CLASS}:hover > svg {
      transform: scale(1.15);
    }
    .${UPLOAD_CLASS}:active > svg {
      transform: scale(0.95);
    }
  }
  .${UPLOAD_CLASS}:focus-visible {
    outline: 2px solid #8cc8ff;
    outline-offset: -2px;
  }
  .${UPLOAD_CLASS}[data-posted] > svg {
    box-shadow: 0 0 0 2px ${PALETTE.found};
  }
  .${UPLOAD_CLASS}[data-state] > svg {
    padding: 2px;
    border: 2px solid ${PALETTE.checking};
    box-shadow: 0 0 0 1px ${EDGE};
  }
  .${UPLOAD_CLASS}[data-state="found"] > svg {
    border-color: ${PALETTE.found};
  }
  .${UPLOAD_CLASS}[data-state="partial"] > svg {
    border-style: dashed;
    border-color: ${PALETTE.partial};
  }
  .${UPLOAD_CLASS}[data-state="revised"] > svg {
    padding: 0;
    border: 4px double ${PALETTE.revised};
  }
  .${UPLOAD_CLASS}[data-state="missing"] > svg {
    border-color: ${PALETTE.missing};
  }
  .${UPLOAD_CLASS}[data-state="failed"] > svg {
    border-style: dotted;
    border-color: ${PALETTE.failed};
  }
  .${UPLOAD_CLASS}[data-state="checking"] > svg {
    padding: 3px;
    border-width: 1px;
  }
  .${FIXED_CLASS} {
    position: fixed;
    left: 12px;
    bottom: calc(12px + env(safe-area-inset-bottom, 0px));
    z-index: 2147483000;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 48px;
    height: 48px;
    margin: 0;
    border: 3px solid ${PALETTE.checking};
    border-radius: 50%;
    background: ${BAND};
    box-shadow: 0 0 0 1px ${EDGE};
    -webkit-tap-highlight-color: transparent;
  }
  .${FIXED_CLASS} > svg {
    width: 22px;
    height: 22px;
    fill: #fff;
  }
  .${FIXED_CLASS}[data-state="found"] {
    border-color: ${PALETTE.found};
  }
  .${FIXED_CLASS}[data-state="partial"] {
    border-style: dashed;
    border-color: ${PALETTE.partial};
  }
  .${FIXED_CLASS}[data-state="revised"] {
    border-style: double;
    border-width: 5px;
    border-color: ${PALETTE.revised};
  }
  .${FIXED_CLASS}[data-state="missing"] {
    border-color: ${PALETTE.missing};
  }
  .${FIXED_CLASS}[data-state="failed"] {
    border-style: dotted;
    border-color: ${PALETTE.failed};
  }
  .${FIXED_CLASS}[data-state="checking"] {
    border-width: 2px;
  }
  .${TOAST_CLASS} {
    position: fixed;
    left: 50%;
    bottom: calc(72px + env(safe-area-inset-bottom, 0px));
    z-index: 2147483000;
    display: none;
    box-sizing: border-box;
    width: max-content;
    max-width: calc(100% - 32px);
    margin: 0;
    padding: 10px 14px;
    border-radius: 8px;
    background: rgba(0, 0, 0, 0.85);
    box-shadow: 0 0 0 1px ${EDGE};
    color: #fff;
    font: 14px/1.4 sans-serif;
    text-decoration: none;
    transform: translateX(-50%);
    -webkit-tap-highlight-color: transparent;
  }
  @media (hover: hover) {
    .${TOAST_CLASS}[href] {
      cursor: pointer;
    }
  }
  .${TOAST_CLASS}[data-shown] {
    display: block;
  }
  .${TOAST_CLASS}[data-sticky] {
    padding-right: 8px;
    box-shadow: 0 0 0 2px ${PALETTE.missing};
  }
  .${TOAST_CLOSE_CLASS} {
    display: inline-block;
    width: 24px;
    height: 24px;
    margin-left: 10px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.2);
    line-height: 24px;
    text-align: center;
  }
  .${BLOCKED_AT_CLASS} {
    position: relative;
  }
  .${BLOCKED_CLASS} {
    position: absolute;
    left: 50%;
    bottom: calc(100% + 8px);
    z-index: 10;
    width: max-content;
    padding: 6px 10px;
    border-radius: 5px;
    background: #b91c1c;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3);
    color: #fff;
    font-size: 12px;
    line-height: 1.4;
    text-align: center;
    white-space: pre-line;
    transform: translateX(-50%);
  }
  .${BLOCKED_CLASS}::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 100%;
    border: 6px solid transparent;
    border-top-color: #b91c1c;
    transform: translateX(-50%);
  }
  .${TIP_CLASS} {
    position: fixed;
    z-index: 2147483000;
    display: none;
    box-sizing: border-box;
    max-width: calc(100% - 12px);
    padding: 6px 10px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.85);
    box-shadow: 0 0 0 1px ${EDGE};
    color: #fff;
    font: 13px/1.4 sans-serif;
    pointer-events: none;
  }
  .${TIP_CLASS}[data-shown] {
    display: block;
  }
  .${LEGEND_CLASS} {
    position: fixed;
    left: 50%;
    top: 50%;
    z-index: 2147483000;
    box-sizing: border-box;
    width: calc(100% - 32px);
    max-width: 420px;
    max-height: calc(100% - 32px);
    overflow-y: auto;
    padding: 14px 16px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.9);
    box-shadow: 0 0 0 1px ${EDGE};
    color: #fff;
    font: 14px/1.5 sans-serif;
    transform: translate(-50%, -50%);
  }
  .${LEGEND_CLASS} > div {
    display: flex;
    align-items: center;
    margin: 8px 0;
  }
  .${LEGEND_CLASS} > p {
    margin: 8px 0;
  }
  @keyframes pdsu-pulse {
    from { opacity: 1; }
    to { opacity: 0.35; }
  }
  @media (prefers-reduced-motion: reduce) {
    .${SUMMARY_CLASS} > .${SEGMENT_CLASS}[data-state="checking"],
    .${BAR_CLASS}[data-rechecking] > .${SEGMENT_CLASS},
    .${FIXED_CLASS}[data-state="checking"],
    .${FIXED_CLASS}[data-rechecking] {
      animation: none;
    }
    .${BAR_CLASS}[data-rechecking] > .${SEGMENT_CLASS},
    .${FIXED_CLASS}[data-rechecking] {
      opacity: 0.6;
    }
    .${UPLOAD_CLASS} > svg {
      transition: none;
    }
  }
  .ex-utb-upload-button,
  .ex-utb-posted-toast {
    display: none !important;
  }
`;
