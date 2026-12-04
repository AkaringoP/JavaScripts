// Icons (phase 2, T2.4 #5).
// Inline SVG so no glyph depends on the viewer's fonts; strokes and fills
// use currentColor to follow the theme.
import {makeElement} from './dom';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** One shape of an icon: the SVG tag and its attributes. */
type IconShape = readonly [string, Readonly<Record<string, string | number>>];

const ICON_SHAPES = Object.freeze({
  // Three bars: the list's drag handle, at the row's right end.
  lines: [['path', {d: 'M5 8h14M5 12h14M5 16h14'}]],
  // The phone list's round select mark, ticked or partly ticked: drawn
  // with their ink centred on 12,12 so they sit in the middle of the
  // circle (Resolved 50).
  check: [['path', {d: 'M6 12.5l4 4 8-9'}]],
  dash: [['path', {d: 'M7 12h10'}]],
  // A pushpin: pinned to the top (Resolved 52). CSS fills its head when
  // pinned; the needle is a line either way.
  pin: [
    ['path', {d: 'M8.5 3h7l-1 2.5V10l3 3v2h-11v-2l3-3V5.5z'}],
    ['path', {d: 'M12 15v6'}],
  ],
  edit: [['path', {d: 'M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4'}]],
  remove: [['path', {d: 'M6 6l12 12M18 6L6 18'}]],
  prev: [['path', {d: 'M15 5l-7 7 7 7'}]],
  // A note: the phone list's memo button.
  memo: [['path', {d: 'M5 4h14v16H5z M8.5 9h7M8.5 13h7M8.5 17h4'}]],
  // Bulleted lines: the navbar's panel button.
  list: [
    ['path', {d: 'M9 6h11M9 12h11M9 18h11'}],
    ['circle', {cx: 4.5, cy: 6, r: 1.3}],
    ['circle', {cx: 4.5, cy: 12, r: 1.3}],
    ['circle', {cx: 4.5, cy: 18, r: 1.3}],
  ],
  next: [['path', {d: 'M9 5l7 7-7 7'}]],
  // The list page's view settings (user request, 2026-12-04): the
  // filter's magnifier, New's plus, the order chip's arrows and its
  // opener, and the direction (CSS turns it for descending).
  search: [
    ['circle', {cx: 10.5, cy: 10.5, r: 6.5}],
    ['path', {d: 'M15.5 15.5L20 20'}],
  ],
  plus: [['path', {d: 'M12 5v14M5 12h14'}]],
  sort: [['path', {d: 'M8 18V6M4 10l4-4 4 4M16 6v12M12 14l4 4 4-4'}]],
  chevron: [['path', {d: 'M7 10l5 5 5-5'}]],
  up: [['path', {d: 'M12 19V5M6 11l6-6 6 6'}]],
  more: [
    ['circle', {cx: 5, cy: 12, r: 1.8}],
    ['circle', {cx: 12, cy: 12, r: 1.8}],
    ['circle', {cx: 19, cy: 12, r: 1.8}],
  ],
  // A bell: watching a page for new items (feature C). CSS fills its
  // body while the page is watched.
  bell: [
    ['path', {d: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z', class: 'pfp-bell-body'}],
    ['path', {d: 'M10 21a2 2 0 0 0 4 0'}],
  ],
  // A bookmark with a plus; once saved, CSS fills it and hides the plus.
  bookmark: [
    ['path', {d: 'M6 3.5h12V21l-6-4-6 4z', class: 'pfp-bookmark-body'}],
    ['path', {d: 'M12 7v6M9 10h6', class: 'pfp-bookmark-plus'}],
  ],
} satisfies Record<string, readonly IconShape[]>);

/** @param name A key of ICON_SHAPES. */
export function makeIcon(name: keyof typeof ICON_SHAPES): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `pfp-icon pfp-icon-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of ICON_SHAPES[name]) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) {
      shape.setAttribute(key, String(value));
    }
    svg.appendChild(shape);
  }
  return svg;
}

/**
 * A select checkbox with the round mark the phone list draws in its place
 * (Resolved 50); desktops show the checkbox itself.
 */
export function makeSelectBox(input: HTMLInputElement): HTMLElement {
  return makeElement('span', {className: 'pfp-select-box'}, [
    input,
    makeElement('span', {className: 'pfp-select-mark', 'aria-hidden': 'true'}, [
      makeIcon('check'),
      makeIcon('dash'),
    ]),
  ]);
}
