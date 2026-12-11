import type {Judgement, Verdict} from '../judge';
import type {PostSummary} from '../lookup/response';
import {parsePixivImage} from '../pixiv-url';
import {OWN_ATTRIBUTE} from '../scan/tile';
import type {Tile} from '../scan/tile';
import {LINE_CLASS} from './style';

/** What the line adds to the posts for a state that is not plainly found. */
const QUALIFIER: Readonly<Partial<Record<Verdict, string>>> = {
  partial: 'some pages',
  revised: 'older version',
};

/**
 * The words of a thumbnail's line on a desktop, in the manner of Pixiv
 * Image Searches and Stuff, which the desktop user is used to: the post,
 * or the number of posts, or "(no sources)". Partly posted works and older
 * versions say so after the posts; the line's colour tells the state too,
 * and its tooltip the whole of it.
 * @param judgement What is known of the work.
 * @param postCount The posts found for it.
 */
export function lineOf(judgement: Judgement, postCount: number): string {
  switch (judgement.verdict) {
    case 'checking':
      return 'Searching...';
    case 'missing':
      return '(no sources)';
    case 'failed':
      return '(error)';
    case 'found':
    case 'partial':
    case 'revised': {
      const posts =
        postCount === 1 && judgement.postId !== null
          ? `post #${String(judgement.postId)}`
          : `(${String(postCount)} source${postCount === 1 ? '' : 's'})`;
      const qualifier = QUALIFIER[judgement.verdict];
      return qualifier === undefined ? posts : `${posts} · ${qualifier}`;
    }
  }
}

/**
 * The posts a line counts: all of a whole work's; for a page, the posts of
 * that page, or when none names it the posts that name no page, on which
 * the page's judgement rests then.
 * @param posts The work's posts.
 * @param pageOfWork The page the line stands for, or null for the work.
 */
export function postsCounted(
  posts: readonly PostSummary[],
  pageOfWork: number | null,
): PostSummary[] {
  if (pageOfWork === null) {
    return [...posts];
  }
  const ofPage = posts.filter(post => post.page === pageOfWork);
  return ofPage.length > 0 ? ofPage : posts.filter(post => post.page === null);
}

/** What a click on a line does. */
export type LineAction =
  | {readonly kind: 'open'; readonly url: string}
  | {readonly kind: 'retry'}
  | {readonly kind: 'none'};

/**
 * What a click on a thumbnail's line does, as on the link of Pixiv Image
 * Searches and Stuff: opens the post, or a search of the work's posts when
 * there are several (or none that the line names); tries a failed lookup
 * again; and does nothing while the work is checked or when it is not on
 * Danbooru (the upload button is for that).
 * @param base The Danbooru used.
 * @param artworkId The work.
 * @param judgement What the line shows.
 * @param posts The posts the line counts.
 */
export function lineAction(
  base: string,
  artworkId: string,
  judgement: Judgement,
  posts: readonly PostSummary[],
): LineAction {
  switch (judgement.verdict) {
    case 'failed':
      return {kind: 'retry'};
    case 'missing':
    case 'checking':
      return {kind: 'none'};
    case 'found':
    case 'partial':
    case 'revised': {
      const one =
        posts.length === 1 ? (judgement.postId ?? posts[0]?.id) : undefined;
      if (one !== undefined) {
        return {kind: 'open', url: new URL(`posts/${String(one)}`, base).href};
      }
      const url = new URL('posts', base);
      url.searchParams.set('tags', `pixiv:${artworkId} status:any`);
      return {kind: 'open', url: url.href};
    }
  }
}

/** Where a picture can be searched for elsewhere. */
export interface SearchLinks {
  readonly iqdb: string;
  readonly saucenao: string;
}

/**
 * The searches of a picture by its look: Danbooru's IQDB (other posts of
 * it, from other sites) and SauceNAO. As Pixiv Image Searches and Stuff
 * did, they get the picture's sample (master1200) in place of a
 * thumbnail's cut; an original is searched as it is. Null without a
 * picture of pixiv's.
 */
export function searchLinks(
  base: string,
  picture: string | null,
): SearchLinks | null {
  if (picture === null || parsePixivImage(picture) === null) {
    return null;
  }
  const searched = picture
    .replace(/\/c\/[^/]+\/(?:custom-thumb|img-master)\//, '/img-master/')
    .replace(/_(?:square|custom)1200\./, '_master1200.');
  const iqdb = new URL('iqdb_queries', base).href;
  return {
    iqdb: `${iqdb}?url=${encodeURIComponent(searched)}`,
    saucenao: `https://saucenao.com/search.php?db=999&url=${encodeURIComponent(searched)}`,
  };
}

/** Danbooru's names of the ratings. */
const RATINGS: Readonly<Record<string, string>> = {
  g: 'General',
  s: 'Sensitive',
  q: 'Questionable',
  e: 'Explicit',
};

/** Posts listed in a tip at most. */
const TIP_POSTS = 5;

/**
 * The lines of a thumbnail's tip: what the line means, then each post it
 * counts with its page, rating and score (PD6), up to TIP_POSTS.
 */
export function tipLines(
  judgement: Judgement,
  posts: readonly PostSummary[],
): string[] {
  const listed = posts
    .slice(0, TIP_POSTS)
    .map(post =>
      [
        `post #${String(post.id)}`,
        post.page === null ? null : `page ${String(post.page + 1)}`,
        post.rating === null ? null : (RATINGS[post.rating] ?? post.rating),
        post.score === null ? null : `score ${String(post.score)}`,
        post.deleted ? 'deleted' : null,
        post.banned ? 'banned' : null,
      ]
        .filter(part => part !== null)
        .join(' · '),
    );
  const more = posts.length - listed.length;
  return [
    judgement.label,
    ...listed,
    ...(more > 0 ? [`and ${String(more)} more`] : []),
  ];
}

/** What a line shows, to tell whether it has to change. */
function keyOf(judgement: Judgement, text: string): string {
  return [judgement.verdict, judgement.label, judgement.rechecking, text].join(
    '|',
  );
}

/** Whether an element cuts off what goes past its edges. */
function clips(element: Element): boolean {
  const {overflowX, overflowY} = getComputedStyle(element);
  return overflowX !== 'visible' || overflowY !== 'visible';
}

/**
 * Where a tile's line goes: hung below the picture inside its cell; after
 * the cell, in the flow of the list; or inside the cell, over the bottom
 * edge of the picture.
 */
type Place = 'below' | 'after' | 'inside';

/**
 * Finds where a tile's line can be seen. A cell that cuts off what goes
 * past its edges cannot have the line hung below the picture inside it:
 * the line goes after it. A cell that lies inside its link, in a box that
 * cuts off (the rounded picture of a feed card on the home page, one of a
 * row that scrolls sideways), has no room after it either: the line lies
 * over the picture's bottom edge.
 */
function placeOf(tile: Tile, after: boolean): Place {
  if (after || clips(tile.cell)) {
    return 'after';
  }
  for (
    let outer = tile.cell.parentElement;
    outer !== null && tile.key.contains(outer);
    outer = outer.parentElement
  ) {
    if (clips(outer)) {
      return 'inside';
    }
  }
  return 'below';
}

/** What lines need from the rest of the script. */
export interface LineHost {
  /** Adds the script's style to the page, once. */
  readonly prepare: () => void;
  /**
   * What a click on a tile's line does now. A tab opens in front unless
   * the click asks for one behind (middle button, Ctrl or Command).
   */
  readonly act: (tile: Tile) => LineAction;
  readonly open: (url: string, inFront: boolean) => void;
  readonly retry: (tile: Tile) => void;
  /** The pointer came onto a tile's line, or left it. */
  readonly hover: (tile: Tile, line: HTMLElement) => void;
  readonly leave: () => void;
}

/** Whether a click asks for a tab in front: a plain left click. */
function inFront(event: MouseEvent): boolean {
  return event.button === 0 && !event.ctrlKey && !event.metaKey;
}

/**
 * The desktop's lines under list thumbnails: a line of words under each
 * picture, where Pixiv Image Searches and Stuff put its own. It hangs from
 * the bottom of the picture's cell, in the margin pixiv leaves there, and
 * changes nothing of the layout. A cell that cuts off what goes past it
 * (the home page's grid) gets its line after it instead, which pushes what
 * follows down by the line's height, as the line of Pixiv Image Searches
 * and Stuff did; one with no room after it either gets it over the
 * picture's bottom edge (see placeOf). The page is touched only when what
 * a line shows changes. A click on a line opens its post, a hover shows
 * its tip.
 */
export class Lines {
  private readonly host: LineHost;
  /** The tile each line is for now. */
  private readonly tiles = new WeakMap<HTMLElement, Tile>();
  /** The line put for each cell, and what it shows. */
  private readonly lines = new WeakMap<
    HTMLElement,
    {readonly line: HTMLElement; readonly place: Place; key: string}
  >();

  /** Adds nothing to the page until the first line. */
  constructor(host: LineHost) {
    this.host = host;
  }

  /**
   * Shows a judgement on a tile's line. With `after`, the line goes after
   * the cell rather than inside it, whatever the cell: under a picture
   * whose box ends where the picture does and cuts off what goes past it.
   */
  show(
    tile: Tile,
    judgement: Judgement,
    postCount: number,
    after = false,
  ): void {
    const text = lineOf(judgement, postCount);
    const key = keyOf(judgement, text);
    const placed = this.intact(tile) ? this.lines.get(tile.cell) : undefined;
    if (placed?.key === key) {
      // The same words may be another artwork's: an element pixiv reuses.
      this.tiles.set(placed.line, tile);
      return;
    }
    this.host.prepare();
    const place = placed?.place ?? placeOf(tile, after);
    const line = placed?.line ?? this.create();
    if (placed === undefined) {
      line.toggleAttribute('data-after', place === 'after');
      line.toggleAttribute('data-inside', place === 'inside');
    }
    this.tiles.set(line, tile);
    line.toggleAttribute('data-acts', this.host.act(tile).kind !== 'none');
    line.dataset['state'] = judgement.verdict;
    line.toggleAttribute('data-rechecking', judgement.rechecking);
    line.textContent = text;
    line.setAttribute('aria-label', judgement.label);
    if (placed === undefined) {
      // A line the page moved elsewhere goes; the new one takes its place.
      this.hide(tile);
      if (place === 'after') {
        tile.cell.after(line);
      } else {
        tile.cell.append(line);
      }
    }
    this.lines.set(tile.cell, {line, place, key});
  }

  /**
   * Whether a tile's line is where it was put. True for a tile without
   * one: there is nothing to put back.
   */
  intact(tile: Tile): boolean {
    const placed = this.lines.get(tile.cell);
    if (placed === undefined) {
      return true;
    }
    return placed.place === 'after'
      ? placed.line.isConnected && tile.cell.nextElementSibling === placed.line
      : placed.line.parentNode === tile.cell;
  }

  /** Takes a tile's line away. */
  hide(tile: Tile): void {
    this.lines.get(tile.cell)?.line.remove();
    this.lines.delete(tile.cell);
  }

  /**
   * A line, in the manner of a link: a click acts (see lineAction) and goes
   * no further, not to pixiv's link around or behind it; only the user's
   * own click acts. The pointer on it shows its tip.
   */
  private create(): HTMLElement {
    const line = document.createElement('span');
    line.setAttribute(OWN_ATTRIBUTE, '');
    line.className = LINE_CLASS;
    const onClick = (event: MouseEvent): void => {
      if (event.button > 1) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const tile = this.tiles.get(line);
      if (!event.isTrusted || tile === undefined) {
        return;
      }
      const action = this.host.act(tile);
      if (action.kind === 'open') {
        this.host.open(action.url, inFront(event));
      } else if (action.kind === 'retry') {
        this.host.retry(tile);
      }
    };
    line.addEventListener('click', onClick);
    line.addEventListener('auxclick', onClick);
    // A middle click would start scrolling, and reach pixiv's link.
    line.addEventListener('mousedown', event => {
      if (event.button === 1) {
        event.preventDefault();
      }
    });
    line.addEventListener('pointerenter', () => {
      const tile = this.tiles.get(line);
      if (tile !== undefined) {
        this.host.hover(tile, line);
      }
    });
    line.addEventListener('pointerleave', () => {
      this.host.leave();
    });
    return line;
  }
}
