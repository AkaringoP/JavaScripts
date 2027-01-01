/**
 * @fileoverview A post's groups may be changed in two places at once: in two
 * tabs, or in the tag box and the sidebar of one page. Each place knows the
 * groups as it last read them, and what the user made of them since.
 */
import {emptyGroups} from '../parser';
import type {Groups} from '../parser';

/** The groups in a form that does not depend on their order. */
function canonical(groups: Groups): string {
  const names = Object.keys(groups).sort();
  return JSON.stringify(names.map(name => [name, [...groups[name]].sort()]));
}

/** The tags of a group, none when there is no such group. */
function tagsOf(groups: Groups, name: string): readonly string[] {
  // A group may be called `constructor`, which a plain object has too.
  return Object.prototype.hasOwnProperty.call(groups, name) ? groups[name] : [];
}

/** Whether both have the same groups with the same tags. */
export function sameGroups(a: Groups, b: Groups): boolean {
  return canonical(a) === canonical(b);
}

/**
 * Brings the user's changes into the groups as they are saved now.
 *
 * @param base The saved groups as this place last read them.
 * @param mine What the user made of them here.
 * @param theirs The groups as they are saved now.
 * @returns `mine` when nothing was saved in between. Else `theirs`, with the
 *     tags the user put into a group here and without the ones taken out
 *     here. A group left without tags is not in it.
 */
export function mergeGroups(
  base: Groups,
  mine: Groups,
  theirs: Groups,
): Groups {
  if (sameGroups(base, theirs)) return mine;
  const merged = emptyGroups();
  const names = new Set([...Object.keys(theirs), ...Object.keys(mine)]);
  for (const name of names) {
    const was = tagsOf(base, name);
    const now = tagsOf(mine, name);
    const kept = tagsOf(theirs, name).filter(
      tag => !was.includes(tag) || now.includes(tag),
    );
    const added = now.filter(tag => !was.includes(tag));
    const tags = [...new Set([...kept, ...added])];
    if (tags.length > 0) merged[name] = tags;
  }
  return merged;
}
