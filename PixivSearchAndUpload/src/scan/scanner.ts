import {parseArtworkPage} from '../pixiv-url';
import {distanceToViewport, sameBox} from './geometry';
import type {Box} from './geometry';
import {OWN_ATTRIBUTE, readTile, tileSignature} from './tile';
import type {Tile} from './tile';
import {
  VIEWED_PAGES,
  ZOOMED_PICTURE,
  readViewed,
  readZoomed,
  viewedSignature,
  zoomedSignature,
} from './viewer';
import {
  PC_BOOKMARK,
  PC_PICTURE_LINKS,
  PC_UGOIRA,
  PC_VIEWED,
  pcPictureSignature,
  pcSummarySignature,
  pcUgoiraSignature,
  pcViewedSignature,
  readPcPicture,
  readPcSummary,
  readPcUgoira,
  readPcViewed,
} from './pc-work';
import {
  MAIN_IN_VIEW,
  SUMMARY_ROW,
  mainSignature,
  readMain,
  readSummary,
  summarySignature,
} from './work';

/** How long changes to the page settle before they are scanned. */
const SCAN_DELAY_MS = 100;
/** A scan also runs this often while the tab is shown, for what the observer misses. */
const POLL_MS = 2_000;
/** While the page scrolls, what came near is looked for this often. */
const MOVE_DELAY_MS = 150;
/**
 * Attributes whose change means a thumbnail shows another artwork or its
 * picture arrived. pixiv sets many others in bursts (data-gtm-*), which are
 * left alone.
 */
const WATCHED_ATTRIBUTES = ['src', 'href', 'data-tx', 'data-ga4-entity-id'];
/** The links that may be thumbnails. */
const LINK = 'a[href*="/artworks/"]';
/**
 * A tile within this many viewport heights of the viewport is near: it is
 * time to draw on it and look it up.
 */
const NEAR_VIEWPORTS = 1;
/**
 * When a tile is near, every tile within this many viewport heights is
 * handed on with it. Each time the script changes a list the browser lays
 * it out and paints it again, the whole of it (pixiv's lists are one run
 * of inline boxes), at a cost that follows the length of the page: so it
 * draws on a few screens at a go, not on a row at a time. Five, not three,
 * took a fifth off the main thread's time on a scrolling list of 1,500
 * thumbnails; eight took no more off. On a phone, six screens of a list of
 * three columns are under the 100 artworks of one request.
 */
const AHEAD_VIEWPORTS = 5;

/**
 * A tile within this many viewport heights of the viewport is close: it is
 * drawn on at once, whether its answer is there or not. One farther off is
 * drawn on with its answer, so that the page changes once for it, not
 * twice. Half a screen is more than a page scrolls between two looks at it
 * (MOVE_DELAY_MS) at 2,000 px/s.
 */
const CLOSE_VIEWPORTS = 0.5;

/** What the scanner hands its findings to. */
export interface ScanHost {
  /**
   * Tiles to draw on and look up from now on: one of them came near the
   * viewport, the others are a few screens around it. Each tile comes once.
   * `close` holds those close to the viewport (see CLOSE_VIEWPORTS).
   */
  readonly near: (tiles: readonly Tile[], close: ReadonlySet<Tile>) => void;
  /**
   * An element handed on before was read again, with the same cell: `next`
   * takes the place of `previous` (its picture arrived, or it shows another
   * artwork).
   */
  readonly replaced: (previous: Tile, next: Tile) => void;
  /** A tile gone from the page, or whose element is none any more. */
  readonly lost: (tile: Tile) => void;
  /** Called after every scan, to check what is drawn is still there. */
  readonly scanned: () => void;
  /** Called while the page scrolls or its size changes. */
  readonly moved: () => void;
  /** Called when the tab is shown again, or the browser back online. */
  readonly returned: () => void;
}

/** Whether a node is, or is inside, one of the script's own elements. */
function isOwn(node: Node): boolean {
  const element = node instanceof Element ? node : node.parentElement;
  return element !== null && element.closest(`[${OWN_ATTRIBUTE}]`) !== null;
}

/**
 * The link a change concerns: the link itself, whatever its address is now,
 * or the artwork link around the element.
 */
function linkOf(target: Node): Element | null {
  if (target instanceof HTMLAnchorElement) {
    return target;
  }
  return target instanceof Element ? target.closest(LINK) : null;
}

/**
 * Whether a tile stands for the artwork the page shows as a whole: it is
 * at no distance, wherever its element is.
 */
function isOfThePage(tile: Tile): boolean {
  return tile.kind === 'summary' || tile.kind === 'zoomed';
}

/** Adds a value to the set under a key. */
function addTo<K, V>(sets: Map<K, Set<V>>, key: K, value: V): void {
  const set = sets.get(key);
  if (set === undefined) {
    sets.set(key, new Set([value]));
  } else {
    set.add(value);
  }
}

/** Takes a value from the set under a key. */
function takeFrom<K, V>(sets: Map<K, Set<V>>, key: K, value: V): void {
  const set = sets.get(key);
  set?.delete(value);
  if (set?.size === 0) {
    sets.delete(key);
  }
}

/**
 * Finds the tiles in the page and keeps them up to date, at a cost that
 * follows what changed, not how long the page is.
 *
 * - A link is read once. It is read again when something in it changed
 *   (the observer names it), when it comes back into the page, or when the
 *   page moved to another artwork.
 * - A tile waits until it comes near the viewport; then it is handed on,
 *   with those a few screens around it, and not looked at again. A waiting
 *   tile is measured once: where it is while the page scrolls is worked
 *   out from that. Only the nearest is measured each time, and all of them
 *   again if it is not where it was.
 * - A scan runs when elements come or go, when a watched attribute changes,
 *   and every POLL_MS while the tab is shown. A scan with nothing new costs
 *   one query for the links and a look at each tile.
 */
export class Scanner {
  private readonly host: ScanHost;
  private readonly tiles = new Map<Element, Tile>();
  private readonly byArtwork = new Map<string, Set<Tile>>();
  /**
   * Tiles that have not come near yet, and where each one's cell was when
   * last measured, from the top left of the page.
   */
  private readonly waiting = new Map<Tile, Box | null>();
  /** Whether something that scrolls inside the page did, since last looked. */
  private innerScroll = false;
  /** Links read, and not changed since. */
  private seen = new WeakSet<Element>();
  /** Links in which something changed since the last scan. */
  private readonly dirty = new Set<Element>();
  /** The artwork the page showed at the last scan. */
  private current: string | null = null;
  /** How many pages the last summary read said its artwork has. */
  private pages: {readonly artworkId: string; readonly count: number} | null =
    null;
  private viewport = {width: 0, height: 0};
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private moveTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  /** Watches nothing yet: see start(). */
  constructor(host: ScanHost) {
    this.host = host;
  }

  /** The tiles of an artwork in the page. */
  tilesOf(artworkId: string): readonly Tile[] {
    return [...(this.byArtwork.get(artworkId) ?? [])];
  }

  /**
   * How far the nearest tile of an artwork is from the viewport: null when
   * none is in the page, infinite when none is within AHEAD_VIEWPORTS. The
   * artwork the page shows is at no distance, wherever its summary is.
   */
  distance(artworkId: string): number | null {
    const tiles = this.byArtwork.get(artworkId);
    if (tiles === undefined) {
      return null;
    }
    let nearest = Number.POSITIVE_INFINITY;
    for (const tile of tiles) {
      if (isOfThePage(tile)) {
        return 0;
      }
      nearest = Math.min(nearest, this.distanceOf(tile));
    }
    return nearest <= this.viewport.height * AHEAD_VIEWPORTS
      ? nearest
      : Number.POSITIVE_INFINITY;
  }

  /** Whether a tile is close to the viewport now (see CLOSE_VIEWPORTS). */
  isClose(tile: Tile): boolean {
    return (
      isOfThePage(tile) ||
      this.distanceOf(tile) <= this.viewport.height * CLOSE_VIEWPORTS
    );
  }

  /** Scans now, and from then on whenever the page changes. */
  start(): void {
    new MutationObserver(records => {
      this.onMutations(records);
    }).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: WATCHED_ATTRIBUTES,
    });
    const measure = (): void => {
      // Read here, not at each use: the read makes the browser bring its
      // layout up to date.
      this.viewport = {width: window.innerWidth, height: window.innerHeight};
    };
    // Whatever scrolls: the page, a carousel, a dialog. The last two move
    // the tiles in them on the page: they are measured again.
    document.addEventListener(
      'scroll',
      event => {
        this.innerScroll ||= event.target !== document;
        this.scheduleMove();
      },
      {capture: true, passive: true},
    );
    window.addEventListener(
      'resize',
      () => {
        measure();
        this.innerScroll = true;
        this.scheduleMove();
      },
      {passive: true},
    );
    measure();
    document.addEventListener('visibilitychange', () => {
      this.onVisibility();
    });
    window.addEventListener('online', () => {
      this.host.returned();
    });
    this.onVisibility();
    this.scan();
  }

  /**
   * Reads the links not read yet and those that changed, and the artwork
   * page's summary and main picture, forgets the tiles that are gone, and
   * hands on the tiles that came near.
   */
  scan(): void {
    const current = parseArtworkPage(location.href);
    if (current !== this.current) {
      // Whether a link is a thumbnail depends on the artwork shown.
      this.current = current;
      this.seen = new WeakSet();
    }
    const look = (link: HTMLAnchorElement): void => {
      this.seen.add(link);
      const signature = tileSignature(link, current);
      this.consider(link, signature, () => readTile(link, current, signature));
    };
    for (const link of this.dirty) {
      if (link instanceof HTMLAnchorElement && link.isConnected) {
        look(link);
      }
    }
    this.dirty.clear();
    for (const link of document.querySelectorAll<HTMLAnchorElement>(LINK)) {
      if (!this.seen.has(link)) {
        look(link);
      }
    }
    const row =
      current === null
        ? null
        : document.querySelector<HTMLElement>(SUMMARY_ROW);
    if (row !== null && current !== null) {
      const signature = summarySignature(row, current);
      this.consider(row, signature, () => readSummary(row, current, signature));
    }
    const main = current === null ? null : document.querySelector(MAIN_IN_VIEW);
    if (main !== null && current !== null) {
      const signature = mainSignature(main, current);
      this.consider(main, signature, () => readMain(main, current, signature));
    }
    // The desktop's artwork page: its summary, its pictures or ugoira, and
    // the pages of its viewer. None of them is on a phone's pages.
    const bookmark =
      current === null
        ? null
        : document.querySelector<HTMLElement>(PC_BOOKMARK);
    if (bookmark !== null && current !== null) {
      const signature = pcSummarySignature(bookmark, current);
      this.consider(bookmark, signature, () =>
        readPcSummary(bookmark, current, signature),
      );
    }
    if (current !== null) {
      const links = Array.from(
        document.querySelectorAll<HTMLAnchorElement>(PC_PICTURE_LINKS),
      );
      for (const link of links) {
        const signature = pcPictureSignature(link, current, links.length);
        this.consider(link, signature, () =>
          readPcPicture(link, current, signature, links.length),
        );
      }
    }
    const canvas =
      current === null ? null : document.querySelector<HTMLElement>(PC_UGOIRA);
    if (canvas !== null && current !== null) {
      const signature = pcUgoiraSignature(canvas, current);
      this.consider(canvas, signature, () =>
        readPcUgoira(canvas, current, signature),
      );
    }
    // The zoom viewer does not say how many pages its work has: the
    // artwork page did, before the viewer took its place.
    const summaryKey = row ?? bookmark;
    const summary =
      summaryKey === null ? undefined : this.tiles.get(summaryKey);
    if (summary !== undefined) {
      this.pages = {artworkId: summary.artworkId, count: summary.pageCount};
    }
    const zoomed =
      current === null ? null : document.querySelector(ZOOMED_PICTURE);
    if (zoomed !== null && current !== null) {
      const pages = this.pages?.artworkId === current ? this.pages.count : null;
      const signature = zoomedSignature(zoomed, current, pages);
      this.consider(zoomed, signature, () =>
        readZoomed(zoomed, current, signature, pages),
      );
    }
    if (current !== null) {
      for (const box of document.querySelectorAll<HTMLElement>(VIEWED_PAGES)) {
        const signature = viewedSignature(box, current);
        this.consider(box, signature, () =>
          readViewed(box, current, signature),
        );
      }
    }
    if (current !== null) {
      const pages = this.pages?.artworkId === current ? this.pages.count : null;
      for (const link of document.querySelectorAll<HTMLAnchorElement>(
        PC_VIEWED,
      )) {
        const signature = pcViewedSignature(link, current);
        this.consider(link, signature, () =>
          readPcViewed(link, current, signature, pages),
        );
      }
    }
    const single = new Set<Element | null>([
      row,
      main,
      zoomed,
      bookmark,
      canvas,
    ]);
    for (const [key, tile] of this.tiles) {
      const gone =
        (tile.kind === 'summary' ||
          tile.kind === 'main' ||
          tile.kind === 'zoomed') &&
        !(key instanceof HTMLAnchorElement)
          ? !single.has(key)
          : !key.isConnected;
      if (gone) {
        this.forget(tile);
      }
    }
    this.handOn(false);
    this.host.scanned();
  }

  /** How far a tile is from the viewport now. */
  private distanceOf(tile: Tile): number {
    return distanceToViewport(
      tile.cell.getBoundingClientRect(),
      this.viewport.width,
      this.viewport.height,
    );
  }

  /** Measures where a waiting tile's cell is on the page. */
  private place(tile: Tile, scrollX: number, scrollY: number): Box {
    const rect = tile.cell.getBoundingClientRect();
    const box = {
      left: rect.left + scrollX,
      top: rect.top + scrollY,
      width: rect.width,
      height: rect.height,
    };
    this.waiting.set(tile, box);
    return box;
  }

  /**
   * Hands the waiting tiles on if one of them came near: that one and all
   * within AHEAD_VIEWPORTS. The artwork page's summary does not wait: it
   * is drawn wherever it is. Nor does the zoom viewer's picture, which the
   * round button stands for.
   * @param fresh Whether to measure every waiting tile again.
   */
  private handOn(fresh: boolean): void {
    if (this.waiting.size === 0) {
      return;
    }
    const {scrollX, scrollY} = window;
    const {width, height} = this.viewport;
    const distances = new Map<Tile, number>();
    const measureAll = (again: boolean): void => {
      for (const [tile, placed] of this.waiting) {
        const box =
          placed === null || again
            ? this.place(tile, scrollX, scrollY)
            : placed;
        distances.set(
          tile,
          isOfThePage(tile)
            ? 0
            : distanceToViewport(
                {...box, left: box.left - scrollX, top: box.top - scrollY},
                width,
                height,
              ),
        );
      }
    };
    measureAll(fresh);
    if (!fresh) {
      // The nearest by what is remembered: if it is not where it was, the
      // page moved under the tiles, and all are measured again.
      let nearest: Tile | null = null;
      let least = Number.POSITIVE_INFINITY;
      for (const [tile, distance] of distances) {
        if (distance < least) {
          least = distance;
          nearest = tile;
        }
      }
      const remembered = nearest === null ? null : this.waiting.get(nearest);
      if (
        nearest !== null &&
        remembered !== null &&
        remembered !== undefined &&
        !sameBox(remembered, this.place(nearest, scrollX, scrollY))
      ) {
        measureAll(true);
      }
    }
    const near = height * NEAR_VIEWPORTS;
    const ahead = height * AHEAD_VIEWPORTS;
    const within = [...distances].filter(([, distance]) => distance <= ahead);
    if (within.some(([, distance]) => distance <= near)) {
      for (const [tile] of within) {
        this.waiting.delete(tile);
      }
      const close = height * CLOSE_VIEWPORTS;
      this.host.near(
        within.map(([tile]) => tile),
        new Set(
          within
            .filter(([, distance]) => distance <= close)
            .map(([tile]) => tile),
        ),
      );
    }
  }

  /**
   * Reads what an element shows unless that is what it showed before. A
   * new reading with the same cell replaces the old one in place.
   */
  private consider(
    key: Element,
    signature: string,
    read: () => Tile | null,
  ): void {
    const known = this.tiles.get(key);
    if (known?.signature === signature) {
      return;
    }
    const tile = read();
    const inPlace =
      known !== undefined &&
      tile?.cell === known.cell &&
      !this.waiting.has(known);
    if (known !== undefined && !inPlace) {
      this.forget(known);
    }
    if (tile === null) {
      return;
    }
    this.tiles.set(key, tile);
    addTo(this.byArtwork, tile.artworkId, tile);
    tile.cell.dataset['pdsuArtwork'] = tile.artworkId;
    if (known !== undefined && inPlace) {
      takeFrom(this.byArtwork, known.artworkId, known);
      this.host.replaced(known, tile);
    } else {
      this.waiting.set(tile, null);
    }
  }

  /** Forgets a tile, and tells the host if it was handed on. */
  private forget(tile: Tile): void {
    this.tiles.delete(tile.key);
    takeFrom(this.byArtwork, tile.artworkId, tile);
    if (tile.cell.dataset['pdsuArtwork'] === tile.artworkId) {
      delete tile.cell.dataset['pdsuArtwork'];
    }
    if (!this.waiting.delete(tile)) {
      this.host.lost(tile);
    }
  }

  /**
   * Notes the links in which something changed, and scans when a change can
   * concern a tile. The script's own elements coming is none; one of them
   * going is (the page may have taken it away).
   */
  private onMutations(records: readonly MutationRecord[]): void {
    let scan = false;
    for (const record of records) {
      const {target} = record;
      if (isOwn(target)) {
        continue;
      }
      const link = linkOf(target);
      if (record.type === 'attributes') {
        if (link !== null) {
          this.dirty.add(link);
        }
        scan = true;
        continue;
      }
      const added = Array.from(record.addedNodes).filter(
        node => node instanceof Element && !isOwn(node),
      );
      const removed = Array.from(record.removedNodes).filter(
        node => node instanceof Element,
      );
      // Links that come (back) into the page are read again: they may have
      // changed while they were out of it.
      for (const node of added) {
        if (node instanceof Element) {
          this.seen.delete(node);
          node.querySelectorAll(LINK).forEach(inner => this.seen.delete(inner));
        }
      }
      if (added.length > 0 || removed.some(node => !isOwn(node))) {
        if (link !== null) {
          this.dirty.add(link);
        }
        scan = true;
      } else if (removed.length > 0) {
        scan = true;
      }
    }
    if (scan) {
      this.scheduleScan();
    }
  }

  /** Polls while the tab is shown, and scans on a return. */
  private onVisibility(): void {
    const shown = document.visibilityState === 'visible';
    if (shown && this.pollTimer === null) {
      this.pollTimer = setInterval(() => {
        this.scan();
      }, POLL_MS);
    } else if (!shown && this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (shown) {
      this.scan();
      this.host.returned();
    }
  }

  /** Scans once the page has settled. */
  private scheduleScan(): void {
    if (this.scanTimer !== null) {
      return;
    }
    this.scanTimer = setTimeout(() => {
      this.scanTimer = null;
      this.scan();
    }, SCAN_DELAY_MS);
  }

  /** Looks for what came near, at most every MOVE_DELAY_MS. */
  private scheduleMove(): void {
    if (this.moveTimer !== null) {
      return;
    }
    this.moveTimer = setTimeout(() => {
      this.moveTimer = null;
      this.handOn(this.innerScroll);
      this.innerScroll = false;
      this.host.moved();
    }, MOVE_DELAY_MS);
  }
}
