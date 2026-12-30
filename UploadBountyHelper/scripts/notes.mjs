/**
 * What an Approver wrote about an artist, and the single works they named, out
 * of the DText of a forum post.
 *
 * Whether a named work is one to approve or one to leave out is not decided
 * here: everybody words it in another way ("EXCEPT", "can't guarantee", "I
 * guess", "-(...)"), and a wrong guess would turn uploaders away from a work
 * that is welcome. The reader gets the words and decides.
 */

/** DText takes most of its tags in angle brackets as well. */
const ANGLE_TAG_RE = /<(\/?(?:s|b|i|u|tn|quote|expand|spoilers?|code|nodtext))>/gi;
const QUOTE_RE = /\[quote\][\s\S]*?\[\/quote\]/gi;
const STRIKE_RE = /\[s\]([\s\S]*?)\[\/s\]/gi;
const WIKILINK_RE = /\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]/g;
/** A work by its address, with what follows the id (a page, a photo). */
const PIXIV_WORK_RE = /https?:\/\/(?:www\.)?pixiv\.net\/(?:(?:en\/)?artworks\/|member_illust\.php\?\S*?illust_id=)(\d+)[^\s\]")]*/gi;
const X_WORK_RE = /https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/\w+\/(?:web\/)?status\/(\d+)[^\s\]")]*/gi;
const ASSET_RE = /https?:\/\/danbooru\.donmai\.us\/media_assets\/(\d+)[^\s\]")]*/gi;
const WORK_RE = /\b(pixiv|twitter|asset) #(\d+)(?:\/p?\d+)?/gi;
const WORK = '(?:pixiv|twitter|asset) #\\d+';

/** The parts of a note that count as one: a labelled link, a `[s]`, a word. */
const TOKEN_RE = /"[^"\n]+":\[[^\]\s]+\]|\[\/?s\]|\w+ #\d+|\s+|[^\s["]+|./g;
const NOTE_MAX_LENGTH = 600;
/** Of a longer row of bare works only the first are named. */
const WORKS_MAX = 12;
const WORKS_SHOWN = 10;

/**
 * The post without what it quotes, its tags in square brackets.
 * @param {?string} body
 * @return {string}
 */
export function ownWords(body) {
  return (body ?? '').replace(/\r/g, '').replace(ANGLE_TAG_RE, '[$1]').replace(QUOTE_RE, '');
}

/** Works by their address become `pixiv #1`, `twitter #1` or `asset #1`. */
function shortenWorks(text) {
  return text
      .replace(PIXIV_WORK_RE, 'pixiv #$1')
      .replace(X_WORK_RE, 'twitter #$1')
      .replace(ASSET_RE, 'asset #$1');
}

/**
 * The works a post names, but for the quoted and the struck-out ones.
 * @param {?string} body
 * @return {{pixiv: !Array<string>, x: !Array<string>, asset: !Array<string>}}
 */
export function extractWorks(body) {
  const works = { pixiv: new Set(), x: new Set(), asset: new Set() };
  const text = shortenWorks(ownWords(body).replace(STRIKE_RE, ''));
  for (const [, site, id] of text.matchAll(WORK_RE)) {
    works[site.toLowerCase() === 'twitter' ? 'x' : site.toLowerCase()].add(id);
  }
  return Object.fromEntries(Object.entries(works).map(([site, ids]) => [site, [...ids]]));
}

/**
 * The text with its line breaks, its wikilinks, `[s]` within a line, and
 * labelled links as `"label":[address]`. Everything else of DText goes.
 */
function plainLines(body) {
  let text = ownWords(body)
      .replace(/\[expand=([^\]]*)\]/gi, '\n$1:\n')
      .replace(/\[\/?(?:expand|code|tn|b|i|u|spoilers?|nodtext)\]/gi, tag =>
        (/expand/i.test(tag) ? '\n' : ''))
      .replace(/\[url\]([\s\S]*?)\[\/url\]/gi, '$1')
      .replace(/(?<!:)\[(https?:\/\/[^\]\s]+)\]/g, '$1')
      .replace(/\[url=([^\]\s]+)\]([\s\S]*?)\[\/url\]/gi, '"$2":[$1]')
      // An address within Danbooru is a form or a search: the words are enough.
      .replace(/(^|[^[])\[([^\][\n]+)\]\(\/\S*?\)/g, '$1$2')
      .replace(/(^|[^[])\[([^\][\n]+)\]\((\S+?)\)/g, '$1"$2":[$3]')
      .replace(/"([^"\n]+)":(https?:\/\/[^\s\])]+|\/[^\s\])]+)/g, '"$1":[$2]')
      .replace(/"([^"\n]+)":\[\/(?:[^\s[\]]|\[[^\s\]]*\])*\]/g, '$1')
      .replace(/^h[1-6]\.\s*/gim, '');
  const links = [];
  text = text.replace(/"[^"\n]+":\[https?:[^\]\s]+\]/g, link => `\u0000${links.push(link) - 1}\u0000`);
  text = shortenWorks(text).replace(/\u0000(\d+)\u0000/g, (_, i) => links[i]);
  text = text.replace(STRIKE_RE, (_, inner) => inner.split('\n')
      .map(line => (line.trim() ? `\u0001${line.trim()}\u0002` : '')).join('\n'));
  return text.replace(/\[\/?s\]/gi, '').replace(/\u0001/g, '[s]').replace(/\u0002/g, '[/s]')
      .split('\n').map(line => line.trim()
          .replace(/^\[s\]\*+\s+/, '* [s]').replace(/^\*+\s+/, '• ').replace(/[ \t]+/g, ' '));
}

/** The lines about one artist, in a post about several. */
function linesAbout(lines, artist, namesOf) {
  const own = lines.map(line => namesOf(line).includes(artist));
  const others = lines.map((line, i) => !own[i] && namesOf(line).length > 0);
  let within = false;
  return lines.filter((_, i) => {
    within = own[i] || (within && !others[i]);
    return within;
  });
}

/** Rows of bare works on one line, and a long one cut. */
function joinWorks(text) {
  const bare = new RegExp(`(?:^(?:\\[/?s\\]|• |${WORK}|[ ,+])+$\\n?){2,}`, 'gim');
  const row = new RegExp(`(?:${WORK}[ ,+]*){${WORKS_MAX},}${WORK}`, 'gi');
  return text
      .replace(bare, lines => `${lines.trim().replace(/• /g, '').split('\n').join(', ')}\n`)
      .replace(/\[\/s\], \[s\]/g, ', ')
      .replace(row, works => {
        const all = works.match(new RegExp(WORK, 'gi'));
        return `${all.slice(0, WORKS_SHOWN).join(', ')} and ${all.length - WORKS_SHOWN} more`;
      });
}

const seen = token => (token.startsWith('"') ? token.replace(/":\[.*/, '').slice(1) :
  /^\[\/?s\]$/.test(token) ? '' : token);

function cut(text) {
  let length = 0;
  let out = '';
  let struck = false;
  for (const token of text.match(TOKEN_RE) ?? []) {
    length += seen(token).length;
    if (length > NOTE_MAX_LENGTH) {
      return { text: `${out.trimEnd()}…${struck ? '[/s]' : ''}`, isCut: true };
    }
    if (token === '[s]') struck = true;
    if (token === '[/s]') struck = false;
    out += token;
  }
  return { text: out, isCut: false };
}

/**
 * What a post says about an artist: the whole of it, or in a post about several
 * the lines from their name to the next one.
 * @param {string} body
 * @param {string} artist The canonical tag.
 * @param {function(string): ?string} artistOf The canonical tag of a linked
 *     name, null for one that is no artist.
 * @return {?{text: string, cut: boolean}} `cut` says that the post has more.
 *     Null when there is nothing but names and addresses.
 */
export function noteAbout(body, artist, artistOf) {
  const namesOf = line => [...line.matchAll(WIKILINK_RE)].map(m => artistOf(m[1])).filter(Boolean);
  let lines = plainLines(body);
  const all = new Set(lines.flatMap(namesOf));
  const isShared = all.size > 1 && all.has(artist);
  if (isShared) {
    lines = linesAbout(lines, artist, namesOf);
    if (lines.filter(Boolean).length === 1) lines = lines.map(line => line.replace(/^• /, ''));
  }

  const isBare = lines.join('\n')
      .replace(WIKILINK_RE, (_, name) => (artistOf(name) ? '' : name))
      .replace(/"[^"\n]+":\[[^\]\s]+\]|https?:\/\/\S+|\w+ #\d+|\[\/?s\]/g, '')
      .match(/\p{L}{3,}/u) === null;
  if (isBare) return null;

  const text = joinWorks(lines.join('\n')
      // The card has the name already.
      .replace(/^\s*(\[s\])?\[\[([^\]|]+)(?:\|[^\]]*)?\]\](\[\/s\])?\s*(?:[:\-–]\s+|\n)/, (all, open, name, close) =>
        (artistOf(name) === artist ? (open && !close ? open : '') : all))
      .replace(WIKILINK_RE, (_, name, label) =>
        label?.trim() || (label === '' ? name.replace(/[ _]\([^)]*\)$/, '') : name).trim()))
      .replace(/\n{2,}/g, '\n').trim();
  const { text: short, isCut } = cut(text);
  return { text: short, cut: isShared || isCut };
}
