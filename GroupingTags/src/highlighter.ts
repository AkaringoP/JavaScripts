import {groupColors} from './colors';
import {findGroups} from './parser';
import {detectDarkTheme} from './utils';

/** How long the box waits after the last key before it shows its colors. */
const IDLE_DELAY_MS = 2000;

/** What the text of the backdrop takes from the tag box, to lie under it. */
const COPIED_STYLES = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-stretch',
  'font-kerning',
  'font-variant-ligatures',
  'line-height',
  'letter-spacing',
  'text-transform',
  'text-indent',
  'text-rendering',
  'text-align',
  'tab-size',
  'word-spacing',
  'padding-top',
  'padding-bottom',
  'padding-left',
  'border-width',
  'box-sizing',
];

/**
 * Colors the names and brackets of the groups in the tag box. A textarea
 * has one color, so the colored text is in a backdrop behind it.
 *
 * While the user types, the box shows its own text: the backdrop, drawn a
 * moment later, would lag behind the letters. Left alone for two seconds, or
 * without the focus, its text turns transparent and the backdrop shows.
 */
export class SyntaxHighlighter {
  private textarea: HTMLTextAreaElement;
  private container!: HTMLElement;
  private backdrop!: HTMLElement;
  private debounceTimer: number | null = null;
  private idleTimer: number | null = null;
  private boxMargin: string | null = null;

  constructor(
    textarea: HTMLTextAreaElement,
    private readonly checkEnabled: () => boolean,
  ) {
    this.textarea = textarea;
    this.init();
  }

  /** Draws the colors, or none, after the script was switched on or off. */
  redraw() {
    this.update();
    this.showOwnText();
  }

  private init() {
    const parent = this.textarea.parentElement;
    if (!parent || parent.classList.contains('gh-container')) return;

    this.container = document.createElement('div');
    this.container.className = 'gh-container';
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'gh-backdrop';
    parent.insertBefore(this.container, this.textarea);
    this.container.append(this.backdrop, this.textarea);

    // The container shows the background the transparent box had.
    const {backgroundColor, borderRadius} = window.getComputedStyle(
      this.textarea,
    );
    this.container.style.backgroundColor = backgroundColor;
    this.container.style.borderRadius = borderRadius;
    this.textarea.classList.add('gh-input');
    this.syncStyles();

    const onText = () => {
      this.onInputDebounced();
      this.showOwnText();
    };
    this.textarea.addEventListener('input', onText);
    this.textarea.addEventListener('change', onText);
    // Text set by a script, such as the autocomplete, sends no input event.
    this.textarea.addEventListener('keyup', e => {
      this.onInputDebounced();
      // A modifier or a shortcut (Ctrl+C) changes nothing: waking the box for
      // it would make the colors flicker. A paste sends an input event. A key
      // that moves the caret wakes it with any modifier: the caret is only
      // visible in the box's own text.
      const isModifier = ['Control', 'Alt', 'Shift', 'Meta'].includes(e.key);
      const isShortcut = e.ctrlKey || e.altKey || e.metaKey;
      const movesCaret = /^(Arrow|Home|End|Page)/.test(e.key);
      if (movesCaret || (!isModifier && !isShortcut)) this.showOwnText();
    });
    this.textarea.addEventListener('scroll', () => this.syncScroll());
    new ResizeObserver(() => this.syncStyles()).observe(this.textarea);
    this.textarea.addEventListener('focus', () => this.showOwnText());
    // A click into a box that has the focus already.
    this.textarea.addEventListener('mousedown', () => this.showOwnText());
    this.textarea.addEventListener('blur', () => this.showBackdrop());

    this.redraw();
  }

  /** Gives the backdrop the box's text metrics, and both the theme's colors. */
  private syncStyles() {
    const computed = window.getComputedStyle(this.textarea);
    for (const prop of COPIED_STYLES) {
      this.backdrop.style.setProperty(prop, computed.getPropertyValue(prop));
    }

    // The container stands where the box stood, margins included.
    // Read once: in the container the box has no margins left to read.
    this.boxMargin ??= computed.margin;
    this.container.style.margin = this.boxMargin;

    // The box's scrollbar takes room from its text: the backdrop has none.
    const borders =
      (parseFloat(computed.borderLeftWidth) || 0) +
      (parseFloat(computed.borderRightWidth) || 0);
    const scrollbar = Math.max(
      0,
      this.textarea.offsetWidth - this.textarea.clientWidth - borders,
    );
    const padRight = parseFloat(computed.paddingRight) || 0;
    this.backdrop.style.paddingRight = `${padRight + scrollbar}px`;

    this.container.classList.toggle('gh-dark', detectDarkTheme());
  }

  private syncScroll() {
    this.backdrop.scrollTop = this.textarea.scrollTop;
    this.backdrop.scrollLeft = this.textarea.scrollLeft;
  }

  private onInputDebounced() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = window.setTimeout(() => {
      this.update();
      this.debounceTimer = null;
    }, 30);
  }

  /** Shows the box's own text, until it is left alone for a while. */
  private showOwnText() {
    // Text a script wrote: nobody types, and the colors can show at once.
    if (document.activeElement !== this.textarea) {
      this.showBackdrop();
      return;
    }
    this.textarea.classList.remove('gh-ghost');
    this.backdrop.classList.remove('gh-visible');

    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(
      () => this.showBackdrop(),
      IDLE_DELAY_MS,
    );
  }

  /** Shows the colored text in place of the box's own. */
  private showBackdrop() {
    this.update();
    this.textarea.classList.add('gh-ghost');
    this.backdrop.classList.add('gh-visible');
  }

  private update() {
    const text = this.textarea.value;
    const html = this.parseText(text);

    this.backdrop.innerHTML = text.endsWith('\n') ? html + ' <br>' : html;
    this.syncScroll();
  }

  private parseText(text: string): string {
    const escapeHtml = (str: string) =>
      str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    let html = '';
    let cursor = 0;
    const groups = this.checkEnabled() ? findGroups(text) : [];
    const colors = groupColors(
      groups.map(group => group.name),
      detectDarkTheme(),
    );
    for (const {name, start, open, close} of groups) {
      const style = `style="color: ${colors.get(name)}; font-weight: bold;"`;
      html += escapeHtml(text.slice(cursor, start));
      html += `<span ${style}>${escapeHtml(name)}[</span>`;
      html += escapeHtml(text.slice(open + 1, close));
      html += `<span ${style}>]</span>`;
      cursor = close + 1;
    }
    return html + escapeHtml(text.slice(cursor));
  }
}

/**
 * Colors the groups' names and brackets in Danbooru's own colored tag box
 * (the `colored_tag_input` beta feature).
 *
 * Danbooru draws the text in an overlay behind a transparent textarea, as
 * `SyntaxHighlighter` does, and the two on one textarea draw over each other.
 * So there only the color is added to Danbooru's overlay. Nothing that changes
 * the width of the text: it has to stay under the textarea's.
 */
export class NativeOverlayMarker {
  private observer: MutationObserver;

  constructor(
    private overlay: HTMLElement,
    private readonly checkEnabled: () => boolean,
  ) {
    // Danbooru replaces the overlay's nodes at every redraw.
    this.observer = new MutationObserver(() => this.redraw());
    this.redraw();
  }

  /** Colors what Danbooru drew, unless the script is switched off. */
  redraw() {
    this.observer.disconnect();
    this.mark();
    this.observer.observe(this.overlay, {childList: true});
  }

  private mark() {
    if (!this.checkEnabled()) return;
    const groups = findGroups(this.overlay.textContent ?? '');
    const colors = groupColors(
      groups.map(group => group.name),
      detectDarkTheme(),
    );
    for (const group of groups) {
      const color = colors.get(group.name)!;
      this.color(group.start, group.open + 1, color);
      this.color(group.close, group.close + 1, color);
    }
  }

  /** Colors the overlay's text between two offsets. */
  private color(from: number, to: number, color: string) {
    const walker = document.createTreeWalker(
      this.overlay,
      NodeFilter.SHOW_TEXT,
    );
    const nodes: {node: Text; start: number}[] = [];
    let offset = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (offset < to && offset + node.length > from) {
        nodes.push({node, start: offset});
      }
      offset += node.length;
    }
    for (const {node, start} of nodes) {
      const range = document.createRange();
      range.setStart(node, Math.max(0, from - start));
      range.setEnd(node, Math.min(node.length, to - start));
      const span = document.createElement('span');
      span.style.color = color;
      range.surroundContents(span);
    }
  }
}
