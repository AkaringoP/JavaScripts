import type {Judgement, Verdict} from '../judge';
import {OWN_ATTRIBUTE} from '../scan/tile';
import {lineOf} from './line';
import {
  BAR_CLASS,
  LEGEND_CLASS,
  LINE_CLASS,
  SAMPLE_CLASS,
  SEGMENT_CLASS,
} from './style';

/** Each state, in the legend's order, and what it means. */
const ROWS: readonly (readonly [Verdict, string])[] = [
  ['found', 'On Danbooru'],
  ['partial', 'Some pages on Danbooru'],
  ['revised', 'Only an older version on Danbooru'],
  ['missing', 'Not on Danbooru'],
  ['failed', 'The lookup failed; it is tried again by itself'],
  ['checking', 'Checking; an answer pulses while it is looked up again'],
];

/** An element of the legend with these words. */
function line(tag: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

/** A row: a sample bar in a state, and its meaning. */
function row([verdict, words]: readonly [Verdict, string]): HTMLElement {
  const sample = document.createElement('span');
  sample.className = `${BAR_CLASS} ${SAMPLE_CLASS}`;
  sample.setAttribute('aria-hidden', 'true');
  const segment = document.createElement('span');
  segment.className = SEGMENT_CLASS;
  segment.dataset['state'] = verdict;
  sample.append(segment);
  const element = line('div', '');
  element.append(sample, words);
  return element;
}

/** A desktop's row: a sample line in a state, and its meaning. */
function lineRow([verdict, words]: readonly [Verdict, string]): HTMLElement {
  const judgement: Judgement = {
    verdict,
    label: words,
    postId: 123,
    rechecking: false,
    ...(verdict === 'partial' ? {pages: {posted: 1, of: 3}} : {}),
  };
  const sample = document.createElement('span');
  sample.className = `${LINE_CLASS} ${SAMPLE_CLASS}`;
  sample.dataset['state'] = verdict;
  sample.setAttribute('aria-hidden', 'true');
  sample.textContent = lineOf(judgement, 1);
  const element = line('div', '');
  element.append(sample, words);
  return element;
}

/** What a desktop's legend says under its rows. */
const DESKTOP_WORDS = [
  "Click a line to open its post, or a search of the work's posts when there are several; a failed lookup is tried again. A middle click, or one with Ctrl, opens it behind. Hover over a line for its posts, their rating and score, and links to IQDB and SauceNAO.",
  'The button in the top-left corner uploads the picture, or on a list and on a work of several pages before its pages are shown the whole work; a green ring: it is on Danbooru. In the viewer (click a picture) the ring shows the state of each page. On an artwork page, the bar between the picture and the likes shows each page; click a part of it to read it.',
];

/**
 * Shows what the bars and buttons mean, over the page, until tapped. Drawn
 * with the bars' own style, so each state shows its shape. A desktop's
 * legend shows its lines instead, says what a click and a hover do. It
 * closes with a click or Escape; a click beside it only closes it. It
 * scrolls when the screen is too low for it (a phone held sideways).
 */
export function showLegend(prepare: () => void, desktop = false): void {
  if (document.querySelector(`.${LEGEND_CLASS}`) !== null) {
    return;
  }
  prepare();
  const panel = document.createElement('div');
  panel.setAttribute(OWN_ATTRIBUTE, '');
  panel.className = LEGEND_CLASS;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Legend');
  if (desktop) {
    panel.append(
      line('p', 'The line under each picture:'),
      ...ROWS.map(lineRow),
      ...DESKTOP_WORDS.map(words => line('p', words)),
      line('p', 'Click to close.'),
    );
  } else {
    panel.append(
      line('p', 'The bar on each picture:'),
      ...ROWS.map(row),
      line(
        'p',
        'The button in the top-left corner uploads the picture, or on a list and on a work of several pages before "See all" the whole work; a green ring: it is on Danbooru. Where a picture has no bar, the ring shows its state. On an artwork page, a tap on the bar above the likes reads it out. With a picture zoomed (tap it), the round button in the corner of the screen opens its post, uploads it or tries again.',
      ),
      line('p', 'Tap to close.'),
    );
  }
  const listening = new AbortController();
  const close = (): void => {
    panel.remove();
    listening.abort();
  };
  document.addEventListener(
    'keydown',
    event => {
      if (event.key === 'Escape') {
        close();
      }
    },
    {capture: true, signal: listening.signal},
  );
  window.addEventListener(
    'click',
    event => {
      event.preventDefault();
      event.stopPropagation();
      close();
    },
    {capture: true, signal: listening.signal},
  );
  document.body.append(panel);
}
