// Tag memo flags (A2.1): the pure rules. Which tags the tag box holds,
// which saved pages are about a tag, and how flags are labelled and
// ordered. No DOM, no storage. Danbooru's rules are from
// danbooru/danbooru bbd9f40 (post_edit.rb, tag_category.rb, routes.rb).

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
 * Category prefixes that add the tag after them (`art:bkub` adds bkub).
 * `ch:` and `co:` only set the category: Danbooru does not add their tag
 * (TagCategory.short_name_mapping has no entry for them).
 */
const ADDING_PREFIXES = new Set([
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

/** Tag categories (TagCategory.mapping). */
export const CATEGORY = Object.freeze({
  general: 0,
  artist: 1,
  copyright: 3,
  character: 4,
  meta: 5,
});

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
  const groups: string[] = [];
  const ranges: Array<{start: number; end: number}> = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('[', i);
    if (open === -1) break;
    if (open > 0 && text[open - 1] === '\\') {
      i = open + 1;
      continue;
    }
    const name = /([a-zA-Z0-9_-]+)\s*$/.exec(text.slice(0, open));
    if (!name) {
      i = open + 1;
      continue;
    }
    let depth = 1;
    let close = -1;
    for (let j = open + 1; j < text.length; j++) {
      if (text[j] === '[' && text[j - 1] !== '\\') depth++;
      else if (text[j] === ']' && text[j - 1] !== '\\') depth--;
      if (depth === 0) {
        close = j;
        break;
      }
    }
    if (close === -1) {
      i = open + 1;
      continue;
    }
    groups.push(...splitWords(text.slice(open + 1, close)));
    ranges.push({start: name.index, end: close + 1});
    i = close + 1;
  }
  let loose = '';
  let cursor = 0;
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    loose += `${text.slice(cursor, range.start)} `;
    cursor = range.end;
  }
  loose += text.slice(cursor);
  return [...groups, ...splitWords(loose)];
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
 * Whether a metatag's value goes on into the next word: an open quote,
 * or a backslash before the space (post_edit.rb's quoted values).
 * @param value What follows the colon so far.
 */
function valueContinues(value: string): boolean {
  const quote = value[0];
  if (quote === '"' || quote === "'") {
    return value.length < 2 || !value.endsWith(quote);
  }
  return /(^|[^\\])(\\\\)*\\$/.test(value);
}

/**
 * The tags in a tag box, as Danbooru reads them: lower case, each once,
 * in the order written. Metatags are left out, except a category prefix
 * that adds its tag (`art:bkub`). A leading `-` (removing the tag) is
 * dropped, so the tag still shows its memo.
 * @param text The tag box's text.
 */
export function splitTagInput(text: string): string[] {
  const words = groupedWords(text);
  const tags = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const colon = word.indexOf(':');
    const prefix = colon > 0 ? word.slice(0, colon).toLowerCase() : '';
    if (EDIT_METATAGS.has(prefix)) {
      let value = word.slice(colon + 1);
      while (valueContinues(value) && i + 1 < words.length) {
        value += ` ${words[++i]}`;
      }
      if (ADDING_PREFIXES.has(prefix) && value) tags.add(value.toLowerCase());
      continue;
    }
    const tag = (word.startsWith('-') ? word.slice(1) : word).toLowerCase();
    if (tag) tags.add(tag);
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
