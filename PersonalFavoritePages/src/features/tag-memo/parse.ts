// Tag memo flags (A2.1): the pure rules. Which tags the tag box holds,
// which saved pages are about a tag, and how flags are labelled and
// ordered. No DOM, no storage. The tag box is read as Danbooru's
// post_edit.rb reads it at danbooru/danbooru 8980b0a, the code
// danbooru.donmai.us ran on 2026-12-03 (tag_category.rb too); routes.rb
// as of bbd9f40.
import {TAG_CATEGORY as CATEGORY} from '../../config';

/**
 * Category prefixes (TagCategory.mapping). Each adds the tag after it
 * (`art:bkub` adds bkub; `ch:` and `co:` too since c48ecc8), and after a
 * `-` it is dropped (`-char:chen` removes chen, since 6b167f9).
 */
const CATEGORY_PREFIXES = new Set([
  'ch',
  'co',
  'gen',
  'char',
  'copy',
  'art',
  'meta',
  'general',
  'character',
  'copyright',
  'artist',
]);

/**
 * The metatags the tag box understands (PostEdit::METATAGS). A word
 * starting with one of these and a colon is not a tag; any other colon
 * belongs to the tag (re:zero).
 */
const EDIT_METATAGS = new Set([
  'parent',
  '-parent',
  'rating',
  'source',
  'status',
  ...CATEGORY_PREFIXES,
  'newpool',
  'newfavgroup',
  'pool',
  '-pool',
  'favgroup',
  '-favgroup',
  'fav',
  '-fav',
  'child',
  '-child',
  'upvote',
  'downvote',
  '-upvote',
  '-downvote',
  'disapproved',
  '-status',
]);

/**
 * A metatag's name and colon, ASCII only, so `ſource:` is a tag
 * (METATAG_NAME_REGEX, since 033dba8).
 */
const METATAG_NAME = /-?[a-zA-Z0-9_]+:/y;

/** Flag order: artist, copyright, character, general, unknown, meta. */
const CATEGORY_RANK = new Map<number | null, number>([
  [CATEGORY.artist, 0],
  [CATEGORY.copyright, 1],
  [CATEGORY.character, 2],
  [CATEGORY.general, 3],
  [null, 4],
  [CATEGORY.meta, 5],
]);

/** Longest flag label before it is cut with "…". */
const LABEL_CHARS = 4;

/**
 * GroupingTags' syntax, read the way its parser reads it
 * (GroupingTags/src/parser.ts, parseGroupedTags): `name[ tag tag ]`
 * holds tags, brackets nest, `\[` and `\]` are literal. A word right
 * before `[` is a group name, so a loose `tag[1]` is the group `tag`
 * holding `1`, as there.
 * @param text
 * @return Every word that is a tag or a metatag, groups' first.
 */
function groupedWords(text: string): string[] {
  // Each bracket is looked at once, and each `[` matched to its `]` in the
  // same pass (final review R15: looking again from every `[` took
  // seconds on a tag box with a few hundred of them).
  const isBracket = (j: number, bracket: string) =>
    text[j] === bracket && text[j - 1] !== '\\';
  const closes = new Map<number, number>();
  const opens: number[] = [];
  const order: number[] = [];
  for (let j = 0; j < text.length; j++) {
    if (isBracket(j, '[')) {
      opens.push(j);
      order.push(j);
    } else if (isBracket(j, ']') && opens.length) {
      closes.set(opens.pop()!, j);
    }
  }
  const groups: string[] = [];
  const ranges: Array<{start: number; end: number}> = [];
  let i = 0;
  for (const open of order) {
    if (open < i) continue;
    const start = nameBefore(text, open);
    const close = closes.get(open);
    if (start === -1 || close === undefined) continue;
    groups.push(...splitWords(text.slice(open + 1, close)));
    ranges.push({start, end: close + 1});
    i = close + 1;
  }
  let loose = '';
  let cursor = 0;
  for (const range of ranges) {
    loose += `${text.slice(cursor, range.start)} `;
    cursor = range.end;
  }
  loose += text.slice(cursor);
  return [...groups, ...splitWords(loose)];
}

/**
 * @param text
 * @param open Where a `[` is.
 * @return Where the group name before it starts (letters, digits, `_`
 *     and `-`, then any whitespace up to the `[`); -1 for none.
 */
function nameBefore(text: string, open: number): number {
  let j = open;
  while (j > 0 && /\s/.test(text[j - 1])) j--;
  const end = j;
  while (j > 0 && /[a-zA-Z0-9_-]/.test(text[j - 1])) j--;
  return j < end ? j : -1;
}

/**
 * @param text
 * @return Its words, with `\[` and `\]` unescaped.
 */
function splitWords(text: string): string[] {
  return text
    .split(/\s+/)
    .filter(word => word.length > 0)
    .map(word => word.replace(/\\\[/g, '[').replace(/\\\]/g, ']'));
}

/**
 * Reads a metatag at `start` as post_edit.rb's `metatag` and
 * `quoted_string` do. A quoted value runs to its closing quote (a
 * backslash escapes the next character, since ba568c0) and the next
 * term starts right after it; an unquoted one runs to a space that no
 * backslash escapes.
 * @param input The tag box, its words joined by single spaces.
 * @param start
 * @return Where the metatag ends, and the tag it adds (a category
 *     prefix's value, else ''); null when Danbooru reads the word as a
 *     tag instead: an unknown name, or a quote never closed (6b167f9).
 */
function readMetatag(
  input: string,
  start: number,
): {end: number; tag: string} | null {
  METATAG_NAME.lastIndex = start;
  const name = METATAG_NAME.exec(input)?.[0];
  if (!name) return null;
  const metatag = name.slice(0, -1).toLowerCase();
  if (!EDIT_METATAGS.has(metatag)) return null;
  const from = start + name.length;
  const quote = input[from];
  let value: string;
  let end: number;
  if (quote === '"' || quote === "'") {
    let i = from + 1;
    while (i < input.length && input[i] !== quote) {
      i += input[i] === '\\' ? 2 : 1;
    }
    if (i >= input.length) return null;
    value = input
      .slice(from + 1, i)
      .replace(quote === '"' ? /\\(["\\])/g : /\\(['\\])/g, '$1');
    end = i + 1;
  } else {
    let i = from;
    while (i < input.length && input[i] !== ' ') {
      i += input[i] === '\\' && input[i + 1] === ' ' ? 2 : 1;
    }
    value = input.slice(from, i).replace(/\\ /g, ' ');
    end = i;
  }
  const tag = CATEGORY_PREFIXES.has(metatag)
    ? value.toLowerCase().replace(/\s/g, '_')
    : '';
  return {end, tag};
}

/**
 * The tags in a tag box, as Danbooru reads them: lower case, each once,
 * in the order written. Metatags are left out, except a category prefix,
 * which adds its tag (`art:bkub`). A leading `-` (removing the tag) is
 * dropped, with a category prefix after it, so the tag still shows its
 * memo. A word Danbooru cannot read as a metatag is a tag, as there.
 * Runs of whitespace count as one space, so where a value ends in an
 * escaped space before more whitespace or the end (`art:foo\ `), this
 * reads `foo\` and Danbooru `foo_`, a name no tag can have.
 * @param text The tag box's text.
 */
export function splitTagInput(text: string): string[] {
  const input = groupedWords(text).join(' ');
  const tags = new Set<string>();
  let i = 0;
  while (i < input.length) {
    if (input[i] === ' ') {
      i++;
      continue;
    }
    const metatag = readMetatag(input, i);
    if (metatag) {
      if (metatag.tag) tags.add(metatag.tag);
      i = metatag.end;
      continue;
    }
    const space = input.indexOf(' ', i);
    const end = space === -1 ? input.length : space;
    let word = input.slice(i, end);
    i = end;
    // A lone `-` is no tag Danbooru can add.
    if (word === '-') continue;
    if (word.startsWith('-')) {
      word = word.slice(1);
      const colon = word.indexOf(':');
      const rest = word.slice(colon + 1);
      if (
        colon !== -1 &&
        rest &&
        CATEGORY_PREFIXES.has(word.slice(0, colon).toLowerCase())
      ) {
        word = rest;
      }
    }
    tags.add(word.toLowerCase());
  }
  return [...tags];
}

/** What a saved page is about, when it is about a tag. */
export type SavedTag =
  {kind: 'wiki'; tag: string} | {kind: 'artist'; id: number};

/**
 * The tag a saved page is about: a wiki page's title, or an artist's id
 * (its name comes from Danbooru). A wiki page saved by its number, an
 * API address and every other page are about no tag.
 * @param url A saved (sanitized) URL.
 */
export function tagFromSavedUrl(url: string): SavedTag | null {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  // routes.rb: a wiki page's id is anything up to a format suffix.
  if (/\.(json|xml|html)$/.test(path)) return null;
  const artist = /^\/artists\/(\d+)$/.exec(path);
  if (artist) return {kind: 'artist', id: Number(artist[1])};
  const wiki = /^\/wiki_pages\/([^/]+)$/.exec(path);
  if (!wiki || /^\d+$/.test(wiki[1])) return null;
  let title: string;
  try {
    title = decodeURIComponent(wiki[1]);
  } catch {
    return null;
  }
  const tag = title.trim().toLowerCase().replace(/\s+/g, '_');
  return tag ? {kind: 'wiki', tag} : null;
}

/**
 * A flag's label: the tag as it is up to four characters, else its first
 * four and "…". Characters, not UTF-16 units, so an emoji is never cut.
 * @param tag
 */
export function flagLabel(tag: string): string {
  const chars = Array.from(tag);
  return chars.length <= LABEL_CHARS
    ? tag
    : `${chars.slice(0, LABEL_CHARS).join('')}…`;
}

/**
 * Flags in their order: artist, copyright, character, general, then the
 * ones whose category is not known yet, then meta; by name within each.
 * @param flags
 * @return A sorted copy.
 */
export function sortFlags<T extends {tag: string; category: number | null}>(
  flags: readonly T[],
): T[] {
  const rank = (flag: T) =>
    CATEGORY_RANK.get(flag.category) ?? CATEGORY_RANK.get(null)!;
  return [...flags].sort(
    (a, b) => rank(a) - rank(b) || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0),
  );
}

/**
 * The tag box's tags that have memos: one entry per tag, with every memo
 * saved for it (an artist can be saved as an artist page and as a wiki
 * page).
 * @param tags From splitTagInput.
 * @param index Memos by tag name.
 */
export function matchMemos<T>(
  tags: readonly string[],
  index: ReadonlyMap<string, readonly T[]>,
): Array<{tag: string; memos: readonly T[]}> {
  return tags.flatMap(tag => {
    const memos = index.get(tag);
    return memos && memos.length ? [{tag, memos}] : [];
  });
}
