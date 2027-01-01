/**
 * @fileoverview The categories of the post's tags, and the order of the tags
 * in a group.
 */
import type {Groups} from '../parser';

/** Danbooru's number for the category of characters. */
const CHARACTER = 4;

/** The categories whose tags cannot be grouped: artist, copyright, meta. */
const RESTRICTED = [1, 3, 5];

/**
 * Reads the category of every tag in the sidebar (`li.tag-type-4`). It has
 * the post's tags as they were when the page was drawn, without a request.
 */
export function readTagCategories(): Map<string, number> {
  const categories = new Map<string, number>();
  document
    .querySelectorAll<HTMLElement>('#tag-list li[data-tag-name]')
    .forEach(li => {
      const type = /(?:^|\s)tag-type-(\d)/.exec(li.className);
      if (type) categories.set(li.dataset.tagName!, Number(type[1]));
    });
  return categories;
}

/** The tags of the groups that are an artist, a copyright or a meta tag. */
export function findRestrictedTags(
  groups: Groups,
  categories: ReadonlyMap<string, number>,
): string[] {
  return Object.values(groups)
    .flat()
    .filter(tag =>
      RESTRICTED.includes(categories.get(tag.toLowerCase()) ?? -1),
    );
}

/** Sorts each group in place: the characters first, then by the alphabet. */
export function sortGroupTags(
  groups: Groups,
  categories: ReadonlyMap<string, number>,
): void {
  const rank = (tag: string): number =>
    categories.get(tag.toLowerCase()) === CHARACTER ? 0 : 1;
  for (const tags of Object.values(groups)) {
    tags.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }
}
