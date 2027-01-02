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

/** A piece of the text. The end is the index after its last character. */
export interface TextRange {
  start: number;
  end: number;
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

/** `Mei` and `mei` are one group: several people write its name. */
export function isSameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** The name as the groups spell it, undefined when none has it. */
export function findName(groups: Groups, name: string): string | undefined {
  return Object.keys(groups).find(other => isSameName(other, name));
}

/**
 * Makes groups of names and tags, one of those with the same name. It is
 * spelled as the first of them.
 */
export function uniteGroups(
  entries: Iterable<readonly [name: string, tags: readonly string[]]>,
): Groups {
  // By the name in lower case, and in one go: a request can have thousands.
  const united = new Map<string, {name: string; tags: Set<string>}>();
  for (const [name, tags] of entries) {
    const key = name.toLowerCase();
    const group = united.get(key) ?? {name, tags: new Set()};
    united.set(key, group);
    for (const tag of tags) group.tags.add(tag);
  }
  const groups = emptyGroups();
  for (const {name, tags} of united.values()) groups[name] = [...tags];
  return groups;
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

/** Whether a `[` typed at the index starts a group. */
export function opensGroup(text: string, open: number): boolean {
  if (!isBracket(text, open, '[') || bracketDepth(text, open) > 0) return false;
  const name = text.slice(wordStart(text, open), open);
  const groups = findGroups(text);
  if (!canOpenGroup(name, groups)) return false;
  const close = closingBracket(text, open);
  return close === -1 || groups.some(group => group.open === open);
}

/**
 * Whether a `[` typed after the word makes a group of it. After an underscore
 * it does not, unless there is a group of that name: nobody ends a name with
 * one, and tags such as `haison_shoujo_[ni]_gaiden` have it.
 */
export function canOpenGroup(
  word: string,
  groups: readonly GroupRange[],
): boolean {
  if (!GROUP_NAME.test(word)) return false;
  return !word.endsWith('_') || groups.some(({name}) => isSameName(name, word));
}

/**
 * The group of that name when it holds no more than one word, as it does
 * while a tag such as `00_qan[t]` is typed.
 *
 * @returns Where its text is, and the tag that text would be without the
 *     spaces. The space the box put after the group is part of that text
 *     when it would end the line.
 */
export function asBracketTag(
  text: string,
  name: string,
): {start: number; end: number; tag: string} | null {
  const group = findGroups(text).find(group => isSameName(group.name, name));
  if (!group) return null;
  const word = text.slice(group.open + 1, group.close).trim();
  if (/\s/.test(word)) return null;
  const after = text.slice(group.close + 1);
  return {
    start: group.start,
    end: group.close + 1 + (/^ (?=\s|$)/.test(after) ? 1 : 0),
    tag: `${group.name}[${word}`,
  };
}

/** The words of a text: its tags, when it has no groups. */
export function splitWords(text: string): string[] {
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
  const groups = uniteGroups(
    cut.map(({name, content}) => [
      name,
      splitWords(content).map(unescapeBrackets),
    ]),
  );
  return {groups, originalTags: splitWords(loose).map(unescapeBrackets)};
}

/** Danbooru's names for the categories a group can hold, and for the others. */
const GROUPED_PREFIX = /^(?:ch|char|character|gen|general):(?=.)/i;
const OTHER_PREFIX = /^(?:art|artist|co|copy|copyright|meta):/i;
/** What Danbooru reads as an order about the post, and not as a tag. */
const METATAG =
  /^(?:parent|rating|source|status|newpool|newfavgroup|pool|favgroup|fav|child|upvote|downvote|disapproved):/i;

/**
 * The tag a word of a group stands for, as Danbooru saves it.
 *
 * @param word The word without the backslashes of the group syntax.
 * @returns Null for a word that puts no tag of a group on the post: a tag
 *     taken away (-tag), a metatag, or a tag of another category by its
 *     prefix. Danbooru still gets the word.
 */
export function groupMember(word: string): string | null {
  const tag = word.toLowerCase();
  if (tag.startsWith('-') || METATAG.test(tag) || OTHER_PREFIX.test(tag)) {
    return null;
  }
  return tag.replace(GROUPED_PREFIX, '');
}

/** The words between two places of the text. */
function wordsBetween(
  text: string,
  from: number,
  to: number,
): (TextRange & {word: string})[] {
  return [...text.slice(from, to).matchAll(/\S+/g)].map(({0: word, index}) => ({
    word,
    start: from + index,
    end: from + index + word.length,
  }));
}

/** A word of the text as Danbooru saves the tag. */
function tagOf(word: string): string {
  return unescapeBrackets(word).toLowerCase();
}

/** The group the index is in: after its opening bracket, up to the closing. */
export function groupAt(text: string, index: number): GroupRange | null {
  return (
    findGroups(text).find(({open, close}) => open < index && index <= close) ??
    null
  );
}

/**
 * The tags inside each group, by the group's name, without the one the caret
 * touches: that one may still be half typed.
 */
export function finishedGroupTags(
  text: string,
  caret: number,
): Map<string, Set<string>> {
  const finished = new Map<string, Set<string>>();
  for (const {name, open, close} of findGroups(text)) {
    const tags = finished.get(name) ?? new Set();
    finished.set(name, tags);
    for (const {word, start, end} of wordsBetween(text, open + 1, close)) {
      const tag = groupMember(unescapeBrackets(word));
      if (tag !== null && (caret < start || caret > end)) tags.add(tag);
    }
  }
  return finished;
}

/**
 * Where the given tags stand outside the groups, in order. Each range takes
 * the space after the tag along, and the line break of a line left empty.
 */
export function findLooseCopies(
  text: string,
  tags: ReadonlySet<string>,
): TextRange[] {
  const copies: TextRange[] = [];
  let startsLine = false;
  let from = 0;
  const end = {start: text.length, close: text.length};
  for (const {start: to, close} of [...findGroups(text), end]) {
    for (const {word, start, end} of wordsBetween(text, from, to)) {
      if (!tags.has(tagOf(word))) continue;
      let after = end;
      while (after < to && /[ \t]/.test(text[after])) after++;
      // Nothing is left of the line before this tag.
      startsLine =
        start === 0 ||
        text[start - 1] === '\n' ||
        (startsLine && copies.at(-1)?.end === start);
      if (startsLine && text[after] === '\n') after++;
      copies.push({start, end: after});
    }
    from = close + 1;
  }
  return copies;
}

/** A change of the text: what stands in the range becomes `text`. */
export interface TextEdit extends TextRange {
  text: string;
}

/** Every tag in the text, in a group or not. */
export function tagsInText(text: string): Set<string> {
  const {groups, originalTags} = parseGroupedTags(text);
  return new Set(
    [...originalTags, ...Object.values(groups).flat()].map(tag =>
      tag.toLowerCase(),
    ),
  );
}

/**
 * The edits that finish putting tags into groups: the tags they imply are
 * written after them, when the text has these somewhere, and the copies of
 * both outside the groups go.
 *
 * @param added The tags that came into a group, with the group's name.
 * @returns The edits in the order of the text. They do not overlap.
 */
export function planMoves(
  text: string,
  added: readonly {group: string; tag: string}[],
  impliedBy: (tag: string) => string[],
): TextEdit[] {
  const present = tagsInText(text);
  const words = findGroups(text).flatMap(({name, open, close}) =>
    wordsBetween(text, open + 1, close).map(({word, end}) => ({
      group: name,
      tag: tagOf(word),
      end,
    })),
  );
  const taken = new Set<string>();
  const edits: TextEdit[] = [];
  for (const {group, tag} of added) {
    taken.add(tag);
    const place = words.find(w => w.group === group && w.tag === tag);
    if (!place) continue;
    const implied = impliedBy(tag).filter(
      name =>
        present.has(name) &&
        !words.some(w => w.group === group && w.tag === name),
    );
    if (implied.length === 0) continue;
    for (const name of implied) {
      taken.add(name);
      words.push({group, tag: name, end: place.end});
    }
    edits.push({
      start: place.end,
      end: place.end,
      text: implied.map(name => ' ' + escapeTag(name)).join(''),
    });
  }
  const copies = findLooseCopies(text, taken);
  return [...edits, ...copies.map(copy => ({...copy, text: ''}))].sort(
    (a, b) => a.start - b.start,
  );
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
    if (knownTags.has(tagOf(word))) return false;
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
 * The tags outside the groups, a list for each line of the text that has any:
 * Danbooru puts each tag category on a line of its own.
 */
function looseLines(text: string): string[][] {
  return cutGroups(text)
    .loose.split('\n')
    .map(line => splitWords(line).map(unescapeBrackets))
    .filter(line => line.length > 0);
}

/** The lines without the tags that came before, and without empty lines. */
function dropRepeated(lines: string[][]): string[][] {
  const seen = new Set<string>();
  return lines
    .map(line => line.filter(tag => !seen.has(tag) && seen.add(tag)))
    .filter(line => line.length > 0);
}

/** Lines of tags as Danbooru writes them: a space also before each break. */
function joinLines(lines: string[][]): string {
  return lines.map(line => line.join(' ')).join(' \n');
}

/**
 * Puts tags on the lines Danbooru had them on, each by the alphabet, as
 * Danbooru sorts them. One it did not have goes to the end, where a new tag
 * is typed.
 *
 * @param lines The tags that are on lines already. They keep their places.
 * @param original The text of the box as Danbooru wrote it.
 */
function putOnLines(lines: string[][], tags: string[], original: string) {
  const lineOf = new Map(
    original
      .split('\n')
      .flatMap((line, i) =>
        splitWords(line.toLowerCase()).map((tag): [string, number] => [tag, i]),
      ),
  );
  const home = (tag: string) => lineOf.get(tag.toLowerCase()) ?? -1;
  for (const tag of tags.filter(name => home(name) !== -1)) {
    let line = lines.find(others => others.some(o => home(o) === home(tag)));
    if (!line) {
      // All of its line is in groups: the line comes back.
      const next = lines.findIndex(others =>
        others.some(o => home(o) > home(tag)),
      );
      line = [];
      lines.splice(next === -1 ? lines.length : next, 0, line);
    }
    const name = tag.toLowerCase();
    const next = line.findIndex(other => other.toLowerCase() > name);
    line.splice(next === -1 ? line.length : next, 0, tag);
  }
  const added = tags.filter(name => home(name) === -1);
  if (lines.length === 0) lines.push([]);
  lines[lines.length - 1].push(...added);
}

/**
 * The text with its groups taken apart: every tag once, no group syntax.
 * Ends with a space, ready for the next tag.
 *
 * @param original The text of the box as Danbooru wrote it: the tags of the
 *     groups go back to where they were in it.
 */
export function flattenTags(text: string, original = ''): string {
  const lines = dropRepeated(looseLines(text));
  const loose = new Set(lines.flat());
  const grouped = new Set(Object.values(parseGroupedTags(text).groups).flat());
  const tags = [...grouped].filter(tag => !loose.has(tag));
  if (tags.length > 0) putOnLines(lines, tags, original);
  return lines.length > 0 ? joinLines(lines) + ' ' : '';
}

/**
 * The groups as they are saved: the tags as Danbooru saves them, so that they
 * are found on the post again, and without the words that put no tag there.
 */
export function normalizeGroups(groups: Groups): Groups {
  return uniteGroups(
    Object.entries(groups).map(([name, tags]) => [
      name,
      tags.map(groupMember).filter(tag => tag !== null),
    ]),
  );
}

/**
 * Puts the saved groups back into the text. A saved tag the text no longer has
 * is left out; the tags of a group keep their saved order (characters first).
 *
 * @param currentText The text of the tag box, with or without groups.
 * @param groupData The saved groups.
 * @param original The text of the box as Danbooru wrote it, for the tags that
 *     are in no group any more.
 * @returns The loose tags on the lines they had, then one group a paragraph.
 */
export function reconstructTags(
  currentText: string,
  groupData: Groups,
  original = '',
): string {
  const lines = flattenTags(currentText, original).split('\n').map(splitWords);
  const currentTags = lines.flat();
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

  const loose = joinLines(
    lines
      .map(line => line.filter(tag => !used.has(tag.toLowerCase())))
      .filter(line => line.length > 0)
      .map(line => line.map(escapeTag)),
  );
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
