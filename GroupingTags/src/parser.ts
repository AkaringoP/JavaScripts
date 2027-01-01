/**
 * @fileoverview The group syntax, `Name[ tag1 tag2 ]`, in the text of the tag
 * box: finding the groups, taking them out of the text and putting them back.
 *
 * Danbooru has tags with brackets in their names (`00_qan[t]`). A tag's name
 * never holds white space, so `Name[...]` is a group only when there is white
 * space, or nothing at all, between the brackets.
 */

/** Group names with their tags. Made by `emptyGroups`, never by `{}`. */
export type Groups = Record<string, string[]>;

export interface ParsedTags {
  groups: Groups;
  /** The tags outside any group. */
  originalTags: string[];
}

/** Where a group stands in the text. */
export interface GroupRange {
  name: string;
  /** Index of the name's first character. */
  start: number;
  /** Index of the `[`. */
  open: number;
  /** Index of the matching `]`. */
  close: number;
}

/** What a group may be called. */
export const GROUP_NAME = /^[a-zA-Z0-9_-]+$/;

/**
 * An object with no prototype, as a group may be called `constructor` or
 * `toString`, which a plain object already has.
 */
export function emptyGroups(): Groups {
  return Object.create(null) as Groups;
}

/** A bracket after a backslash is part of a tag, whatever is around it. */
function isBracket(text: string, index: number, bracket: '[' | ']'): boolean {
  return text[index] === bracket && text[index - 1] !== '\\';
}

/** How many brackets are open just before the index. */
export function bracketDepth(text: string, index: number): number {
  let depth = 0;
  for (let i = 0; i < index; i++) {
    if (isBracket(text, i, '[')) depth++;
    else if (isBracket(text, i, ']') && depth > 0) depth--;
  }
  return depth;
}

/** The `]` that closes the `[` at the index, or -1. */
function closingBracket(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (isBracket(text, i, '[')) depth++;
    else if (isBracket(text, i, ']') && --depth === 0) return i;
  }
  return -1;
}

/** The start of the word that ends just before the index. */
export function wordStart(text: string, index: number): number {
  let start = index;
  while (start > 0 && /\S/.test(text[start - 1])) start--;
  return start;
}

/** Every group in the text, in order. Groups do not nest. */
export function findGroups(text: string): GroupRange[] {
  const found: GroupRange[] = [];
  let i = 0;
  while ((i = text.indexOf('[', i)) !== -1) {
    const open = i++;
    if (!isBracket(text, open, '[')) continue;
    const start = wordStart(text, open);
    const name = text.slice(start, open);
    if (!GROUP_NAME.test(name)) continue;
    const close = closingBracket(text, open);
    if (close === -1) continue;
    const content = text.slice(open + 1, close);
    if (content === '' || /\s/.test(content)) {
      found.push({name, start, open, close});
    }
    i = close + 1;
  }
  return found;
}

/** Whether a `[` typed just before the index starts a group. */
export function opensGroup(text: string, open: number): boolean {
  if (!isBracket(text, open, '[') || bracketDepth(text, open) > 0) return false;
  if (!GROUP_NAME.test(text.slice(wordStart(text, open), open))) return false;
  const close = closingBracket(text, open);
  return close === -1 || findGroups(text).some(group => group.open === open);
}

function splitWords(text: string): string[] {
  return text.split(/\s+/).filter(word => word.length > 0);
}

/** `00_qan\[t\]`, as typed, is the tag `00_qan[t]`. */
export function unescapeBrackets(text: string): string {
  return text.replace(/\\([[\]])/g, '$1');
}

/** Whether the word has a `[` or `]` without its other half. */
function isUnbalanced(word: string): boolean {
  let depth = 0;
  for (let i = 0; i < word.length; i++) {
    if (isBracket(word, i, '[')) depth++;
    else if (isBracket(word, i, ']') && --depth < 0) return true;
  }
  return depth !== 0;
}

/**
 * A tag as it is put into the text. Only one with an unbalanced bracket
 * (`fearless]`) needs the backslash: it would end or start a group.
 */
function escapeTag(tag: string): string {
  return isUnbalanced(tag) ? tag.replace(/[[\]]/g, '\\$&') : tag;
}

/** The text with the groups cut out, and what stood inside each. */
function cutGroups(text: string): {
  loose: string;
  groups: {name: string; content: string}[];
} {
  let loose = '';
  let cursor = 0;
  const groups = findGroups(text).map(({name, start, open, close}) => {
    loose += text.slice(cursor, start) + ' ';
    cursor = close + 1;
    return {name, content: text.slice(open + 1, close)};
  });
  return {loose: loose + text.slice(cursor), groups};
}

/**
 * Splits the text of the tag box into groups and the tags outside them. Two
 * groups with one name become one.
 *
 * @example
 * parseGroupedTags('Group[ tag1 ] 00_qan[t]');
 * // {groups: {Group: ['tag1']}, originalTags: ['00_qan[t]']}
 */
export function parseGroupedTags(text: string): ParsedTags {
  const {loose, groups: cut} = cutGroups(text);
  const groups = emptyGroups();
  for (const {name, content} of cut) {
    const tags = splitWords(content).map(unescapeBrackets);
    groups[name] = groups[name]
      ? Array.from(new Set([...groups[name], ...tags]))
      : tags;
  }
  return {groups, originalTags: splitWords(loose).map(unescapeBrackets)};
}

/**
 * Finds a word that was meant as a group but is not one: `Name[` never
 * closed, a name the syntax does not allow, a space before the `[`, or
 * `Name[tag]` round a tag the post has. Danbooru would take it as a tag and
 * make a new one (`name[` is a valid name there).
 *
 * @param text The text of the tag box.
 * @param knownTags The post's tags, in lower case: these are never an error.
 * @returns The word, or null when the text is fine.
 */
export function findBrokenGroup(
  text: string,
  knownTags: ReadonlySet<string>,
): string | null {
  const {loose, groups} = cutGroups(text);
  const words = [loose, ...groups.map(group => group.content)].flatMap(
    splitWords,
  );
  const isBroken = (word: string): boolean => {
    if (knownTags.has(unescapeBrackets(word).toLowerCase())) return false;
    // Part of a quoted name with spaces (pool:"a [b c]") is no group.
    if (word.includes('"')) return false;
    if (word === '[') return true;
    const open = [...word].findIndex((_, i) => isBracket(word, i, '['));
    if (open < 1) return false;
    const close = closingBracket(word, open);
    if (close === -1) return true;
    return (
      close === word.length - 1 &&
      GROUP_NAME.test(word.slice(0, open)) &&
      knownTags.has(word.slice(open + 1, close).toLowerCase())
    );
  };
  return words.find(isBroken) ?? null;
}

/**
 * The text with its groups taken apart: every tag once, no group syntax. Ends
 * with a space, ready for the next tag.
 */
export function flattenTags(text: string): string {
  const {groups, originalTags} = parseGroupedTags(text);
  const tags = new Set([...Object.values(groups).flat(), ...originalTags]);
  return tags.size > 0 ? [...tags].join(' ') + ' ' : '';
}

/**
 * The groups as they are saved: in lower case, as Danbooru saves tags, so that
 * they are found on the post again.
 */
export function normalizeGroups(groups: Groups): Groups {
  const normalized = emptyGroups();
  for (const [name, tags] of Object.entries(groups)) {
    normalized[name] = [...new Set(tags.map(tag => tag.toLowerCase()))];
  }
  return normalized;
}

/**
 * Puts the saved groups back into the text. A saved tag the text no longer has
 * is left out; the tags of a group keep their saved order (characters first).
 *
 * @param currentText The text of the tag box, with or without groups.
 * @param groupData The saved groups.
 * @returns The loose tags, then one group a paragraph.
 */
export function reconstructTags(
  currentText: string,
  groupData: Groups,
): string {
  const currentTags = splitWords(flattenTags(currentText));
  const byName = new Map(currentTags.map(tag => [tag.toLowerCase(), tag]));
  const used = new Set<string>();
  const formedGroups: string[] = [];

  for (const [name, tags] of Object.entries(groupData)) {
    const present = tags.map(t => t.toLowerCase()).filter(t => byName.has(t));
    if (present.length === 0) continue;
    present.forEach(tag => used.add(tag));
    const words = present.map(tag => escapeTag(byName.get(tag)!));
    formedGroups.push(`${name}[ ${words.join(' ')} ] `);
  }

  const loose = currentTags
    .filter(tag => !used.has(tag.toLowerCase()))
    .map(escapeTag)
    .join(' ');
  return [loose, ...formedGroups].filter(part => part !== '').join('\n\n');
}

/**
 * Takes the tags a post no longer has out of its groups, and the groups left
 * empty with them.
 */
export function removeMissingTagsFromGroups(
  groups: Groups,
  currentTags: string[],
): {updatedGroups: Groups; changed: boolean} {
  const current = new Set(currentTags.map(tag => tag.toLowerCase()));
  const updatedGroups = emptyGroups();
  let changed = false;

  for (const [name, tags] of Object.entries(groups)) {
    const kept = tags.filter(tag => current.has(tag.toLowerCase()));
    if (kept.length !== tags.length || kept.length === 0) changed = true;
    if (kept.length > 0) updatedGroups[name] = kept;
  }

  return {updatedGroups, changed};
}
