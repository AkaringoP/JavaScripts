import {flattenTags} from './parser';

/**
 * Danbooru's tag counter ("59 / 20 tags") counts every word of the tag box,
 * the `Hair[` and the `]` of a group among them. This puts the number of tags
 * in its place.
 *
 * Danbooru rewrites the counter when its own count changes, so the counter is
 * watched as well as the box.
 */
export class TagCounter {
  constructor(
    private input: HTMLTextAreaElement,
    private checkEnabled: () => boolean,
  ) {
    const counter = input.closest('.tag-editor')?.querySelector('.tag-count');
    if (!counter) return;
    const update = () => this.update(counter);
    new MutationObserver(update).observe(counter, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    input.addEventListener('input', update);
    // A tag picked from the autocomplete sends no native input event.
    document.addEventListener('selectionchange', update);
    update();
  }

  private update(counter: Element) {
    if (!this.checkEnabled()) return;
    const tags = flattenTags(this.input.value).toLowerCase().split(/\s+/);
    const count = new Set(tags.filter(tag => tag !== '')).size;
    const shown = counter.textContent ?? '';
    const right = shown.replace(/^\s*\d+/, String(count));
    // Writing the same text again would wake the observer for ever.
    if (right !== shown) counter.textContent = right;
  }
}
