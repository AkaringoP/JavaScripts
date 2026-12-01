import type {Verdict} from '../judge';
import {OWN_ATTRIBUTE} from '../scan/tile';
import {BAR_CLASS, LEGEND_CLASS, SAMPLE_CLASS, SEGMENT_CLASS} from './style';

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

/**
 * Shows what the bars and buttons mean, over the page, until tapped. Drawn
 * with the bars' own style, so each state shows its shape.
 */
export function showLegend(prepare: () => void): void {
  if (document.querySelector(`.${LEGEND_CLASS}`) !== null) {
    return;
  }
  prepare();
  const panel = document.createElement('div');
  panel.setAttribute(OWN_ATTRIBUTE, '');
  panel.className = LEGEND_CLASS;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Legend');
  panel.append(
    line('p', 'The bar on each picture:'),
    ...ROWS.map(row),
    line(
      'p',
      'The button in the top-left corner uploads the picture, or on a list and on a work of several pages before "See all" the whole work; a green ring: it is on Danbooru. Where a picture has no bar, the ring shows its state. On an artwork page, a tap on the bar above the likes reads it out. With a picture zoomed (tap it), the round button in the corner of the screen opens its post, uploads it or tries again.',
    ),
    line('p', 'Tap to close.'),
  );
  panel.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    panel.remove();
  });
  document.body.append(panel);
}
