/**
 * @fileoverview A post's groups may be changed in two places at once: in two
 * tabs, or in the tag box and the sidebar of one page. Each place knows the
 * groups as it last read them, and what the user made of them since.
 */
import {emptyGroups, uniteGroups} from '../parser';
import type {Groups} from '../parser';

/** The groups in a form that does not depend on their order. */
function canonical(groups: Groups): string {
  const names = Object.keys(groups).sort();
  return JSON.stringify(names.map(name => [name, [...groups[name]].sort()]));
}

interface Group {
  name: string;
  tags: readonly string[];
}

/**
 * The groups by their names in lower case: `Mei` and `mei` are one, also
 * where a browser has stored both.
 */
function byName(groups: Groups): Map<string, Group> {
  return new Map(
    Object.entries(uniteGroups(Object.entries(groups))).map(([name, tags]) => [
      name.toLowerCase(),
      {name, tags},
    ]),
  );
}

/** Whether both have the same groups, spelled alike, with the same tags. */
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
 *     here. A group left without tags is not in it. A name is spelled as it
 *     is saved now, unless the user changed that here.
 */
export function mergeGroups(
  base: Groups,
  mine: Groups,
  theirs: Groups,
): Groups {
  if (sameGroups(base, theirs)) return mine;
  const merged = emptyGroups();
  const [before, here, saved] = [base, mine, theirs].map(byName);
  for (const key of new Set([...saved.keys(), ...here.keys()])) {
    const was = before.get(key);
    const now = here.get(key);
    const other = saved.get(key);
    const wasIn = (tag: string) => was?.tags.includes(tag) ?? false;
    const kept = (other?.tags ?? []).filter(
      tag => !wasIn(tag) || now?.tags.includes(tag),
    );
    const added = (now?.tags ?? []).filter(tag => !wasIn(tag));
    const tags = [...new Set([...kept, ...added])];
    const isRespelled = was && now && was.name !== now.name;
    const {name} = (isRespelled ? now : (other ?? now))!;
    if (tags.length > 0) merged[name] = tags;
  }
  return merged;
}
