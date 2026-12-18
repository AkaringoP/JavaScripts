import {OWN_ATTRIBUTE} from '../scan/tile';
import {LEGEND_CLASS} from './style';

/**
 * The measuring build's panel: the upload timings, one per line, over the
 * page in the legend's style, until clicked or Escape.
 */
export function showTimings(
  prepare: () => void,
  lines: readonly string[],
): void {
  if (document.querySelector(`.${LEGEND_CLASS}`) !== null) {
    return;
  }
  prepare();
  const panel = document.createElement('div');
  panel.setAttribute(OWN_ATTRIBUTE, '');
  panel.className = LEGEND_CLASS;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Upload timings');
  // Ten lines wrap on a phone: the panel scrolls rather than leave the screen.
  panel.style.maxHeight = 'calc(100% - 32px)';
  panel.style.overflowY = 'auto';
  panel.style.fontSize = '12px';
  panel.append(
    ...[...lines, 'Click to close.'].map(text => {
      const line = document.createElement('p');
      line.textContent = text;
      return line;
    }),
  );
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
  panel.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  document.body.append(panel);
}
