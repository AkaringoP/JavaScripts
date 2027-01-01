// Builds scenario pages from the markup excerpts in test/fixtures/. Each
// element keeps its name and attributes; its captured display, position,
// overflow and size become inline styles, so that boxes come out where they
// were on the phone without pixiv's style sheets.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

/** A captured element or text, as in test/fixtures/README.md. */
export interface FixtureNode {
  readonly t?: string;
  readonly a?: Readonly<Record<string, unknown>>;
  readonly s?: {
    readonly d?: string;
    readonly p?: string;
    readonly o?: string;
    readonly z?: string;
  };
  readonly r?: readonly [number, number, number, number];
  readonly c?: readonly FixtureNode[];
  readonly '#'?: unknown;
}

/** One excerpt of a fixture file. */
export interface Excerpt {
  readonly what: string;
  readonly tree: FixtureNode;
}

/** Elements that would load or run something; not rendered. */
const SKIPPED = new Set([
  'script',
  'style',
  'link',
  'meta',
  'noscript',
  'template',
  'iframe',
]);
/** Elements without a closing tag. */
const VOID = new Set(['img', 'input', 'br', 'hr', 'source', 'wbr']);
/** Displays that give an element no box of its own to size. */
const NO_BOX = new Set(['inline', 'contents', 'none']);
/** Elements that take a width and height even when inline. */
const REPLACED = new Set(['img', 'svg', 'canvas', 'video', 'input']);

/** Whether a value is a plain object. */
function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads a fixture node. The files are written by the extraction script and
 * checked by these tests; a malformed one fails loudly here.
 */
function asNode(value: unknown): FixtureNode {
  if (!isObject(value)) {
    throw new Error(`not a fixture node: ${JSON.stringify(value)}`);
  }
  // The shape is checked where each field is read.
  return value;
}

/** Loads the excerpts of test/fixtures/<name>.json. */
export function loadExcerpts(name: string): readonly Excerpt[] {
  const path = fileURLToPath(
    new URL(`../fixtures/${name}.json`, import.meta.url),
  );
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isObject(parsed) || !Array.isArray(parsed['excerpts'])) {
    throw new Error(`${name}.json has no excerpts`);
  }
  return parsed['excerpts'].map((item: unknown) => {
    if (!isObject(item) || typeof item['what'] !== 'string') {
      throw new Error(`${name}.json has an excerpt without a description`);
    }
    return {what: item['what'], tree: asNode(item['tree'])};
  });
}

/** The excerpt of a file with the given description. */
export function excerpt(name: string, what: string): FixtureNode {
  const found = loadExcerpts(name).find(e => e.what === what);
  if (found === undefined) {
    throw new Error(`${name}.json has no excerpt "${what}"`);
  }
  return found.tree;
}

/** Escapes text for HTML. */
function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** A 1x1 image, for data: addresses the capture cut short. */
const BLANK_IMAGE =
  'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEAAAAALAAAAAABAAEAAAIBTAA7';

/** A hidden text ({n, k, t}) stands for that many letters. */
function textOf(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  const length = isObject(value) ? value['n'] : undefined;
  return 'x'.repeat(typeof length === 'number' ? length : 1);
}

/** The inline style that puts an element's box where it was captured. */
function styleOf(node: FixtureNode, positioned: FixtureNode | null): string {
  const declarations: string[] = [];
  const original = node.a?.['style'];
  if (typeof original === 'string' && !original.includes('url(')) {
    declarations.push(original.replace(/;?\s*$/, ''));
  }
  const display = node.s?.d;
  if (display !== undefined) {
    declarations.push(`display:${display}`);
  }
  const position = node.s?.p;
  if (position !== undefined) {
    declarations.push(`position:${position}`);
  }
  const layer = node.s?.z;
  if (layer !== undefined) {
    declarations.push(`z-index:${layer}`);
  }
  if (node.s?.o?.includes('hidden') === true) {
    declarations.push('overflow:hidden');
  } else if (node.s?.o === 'auto') {
    declarations.push('overflow:auto');
  }
  const box = node.r;
  const sized = REPLACED.has(node.t ?? '')
    ? display !== 'none'
    : !NO_BOX.has(display ?? 'inline');
  if (box !== undefined && sized) {
    declarations.push(
      `width:${String(box[2])}px`,
      `height:${String(box[3])}px`,
    );
    declarations.push('box-sizing:border-box', 'margin:0');
  }
  const anchor = positioned?.r;
  if (
    (position === 'absolute' || position === 'fixed') &&
    box !== undefined &&
    anchor !== undefined
  ) {
    declarations.push(
      `left:${String(box[0] - anchor[0])}px`,
      `top:${String(box[1] - anchor[1])}px`,
    );
  }
  return declarations.join(';');
}

/** Renders a node and what is under it as HTML. */
export function renderNode(
  node: FixtureNode,
  positioned: FixtureNode | null = null,
): string {
  if (node.t === undefined) {
    return '#' in node ? escapeHtml(textOf(node['#'])) : '';
  }
  if (SKIPPED.has(node.t)) {
    return '';
  }
  const attributes = Object.entries(node.a ?? {})
    // The capture cut long values short ("…(268)"): an SVG path so cut is
    // not one, and the browser would complain.
    .filter(
      ([name, value]) =>
        name !== 'style' && !(name === 'd' && String(value).includes('…')),
    )
    .map(([name, value]) => {
      const text = textOf(value);
      // A data: address cut short would not load and log an error.
      const usable =
        text.startsWith('data:') && text.includes('…') ? BLANK_IMAGE : text;
      return ` ${name}="${escapeHtml(usable)}"`;
    })
    .join('');
  const style = styleOf(node, positioned);
  const open = `<${node.t}${attributes}${style === '' ? '' : ` style="${escapeHtml(style)}"`}>`;
  if (VOID.has(node.t)) {
    return open;
  }
  const position = node.s?.p;
  const anchor =
    position !== undefined && position !== 'static' ? node : positioned;
  const children = (node.c ?? []).map(asNode);
  const isText = (child: FixtureNode | undefined): boolean =>
    child !== undefined && child.t === undefined && '#' in child;
  const inner = children.map(
    (child, i) =>
      // Adjacent texts would be parsed as one; an empty comment keeps them
      // apart, as React's server rendering does.
      (isText(child) && isText(children[i - 1]) ? '<!---->' : '') +
      renderNode(child, anchor),
  );
  return `${open}${inner.join('')}</${node.t}>`;
}

/**
 * A copy of a node with its artwork's stand-in ID replaced everywhere: in
 * links, data attributes and image addresses.
 */
export function withArtworkId(
  node: FixtureNode,
  from: string,
  to: string,
): FixtureNode {
  return asNode(JSON.parse(JSON.stringify(node).replaceAll(from, to)));
}

/** The revision date in the first artwork image of an excerpt, if any. */
export function dateOf(node: FixtureNode): string | null {
  const match = /i\.pximg\.net\/[^"]*?\/img\/(\d{4}(?:\/\d{2}){5})\//.exec(
    JSON.stringify(node),
  );
  return match?.[1] ?? null;
}

/** The stand-in artwork ID a thumbnail excerpt links to. */
export function artworkIdOf(node: FixtureNode): string {
  const match = /\/artworks\/(\d+)/.exec(JSON.stringify(node));
  if (match?.[1] === undefined) {
    throw new Error('the excerpt links to no artwork');
  }
  return match[1];
}

/**
 * Copies of a thumbnail excerpt for artworks first, first + 1, … and the
 * IDs used.
 */
export function thumbnails(
  node: FixtureNode,
  first: number,
  count: number,
): {readonly html: string; readonly ids: readonly string[]} {
  const from = artworkIdOf(node);
  const ids = Array.from(Array(count).keys(), i => String(first + i));
  return {
    html: ids.map(id => renderNode(withArtworkId(node, from, id))).join(''),
    ids,
  };
}
