import {parseArtworkPage} from '../pixiv-url';
import {distanceToViewport} from './geometry';
import {OWN_ATTRIBUTE, readTile, tileSignature} from './tile';
import type {Tile} from './tile';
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
/** How often scrolling may wake the lookups up. */
const SCROLL_WAKE_MS = 200;
/**
 * Attributes whose change means a thumbnail shows another artwork or its
 * picture arrived. pixiv sets many others in bursts (data-gtm-*), which are
 * left alone.
 */
const WATCHED_ATTRIBUTES = ['src', 'href', 'data-tx', 'data-ga4-entity-id'];

/** What the scanner hands its findings to. */
export interface ScanHost {
  /** Thumbnails that appeared, or were read again because they changed. */
  readonly found: (tiles: readonly Tile[]) => void;
  /** A thumbnail gone from the page, or replaced by a new reading. */
  readonly lost: (tile: Tile) => void;
  /** Called after every scan, to check what is shown on every thumbnail. */
  readonly scanned: () => void;
  /** Called when scrolling or resizing may have brought thumbnails near. */
  readonly moved: () => void;
  /** Called when the tab is shown again, or the browser back online. */
  readonly returned: () => void;
}

/** Whether a node is, or is inside, one of the script's own elements. */
function isOwn(node: Node): boolean {
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest(`[${OWN_ATTRIBUTE}]`) !== null && element !== null;
}

/**
 * Finds the thumbnails in the page and keeps them up to date: when elements
 * are added, when a thumbnail starts to show another artwork, and every
 * POLL_MS while the tab is shown.
 */
export class Scanner {
  private readonly host: ScanHost;
  private readonly tiles = new Map<Element, Tile>();
  private readonly byArtwork = new Map<string, Set<Tile>>();
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private wakeTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  /** Sets up nothing yet: see start(). */
  constructor(host: ScanHost) {
    this.host = host;
  }

  /** Every thumbnail in the page. */
  allTiles(): IterableIterator<Tile> {
    return this.tiles.values();
  }

  /** The thumbnails of an artwork in the page. */
  tilesOf(artworkId: string): readonly Tile[] {
    return [...(this.byArtwork.get(artworkId) ?? [])];
  }

  /**
   * How far the nearest thumbnail of an artwork is from the viewport; null
   * when none is in the page.
   */
  distance(artworkId: string): number | null {
    let nearest: number | null = null;
    for (const tile of this.byArtwork.get(artworkId) ?? []) {
      if (tile.cell.isConnected) {
        const distance = distanceToViewport(
          tile.cell.getBoundingClientRect(),
          window.innerWidth,
          window.innerHeight,
        );
        nearest = nearest === null ? distance : Math.min(nearest, distance);
      }
    }
    return nearest;
  }

  /** Scans now, and from then on whenever the page changes. */
  start(): void {
    new MutationObserver(records => {
      if (records.some(record => this.matters(record))) {
        this.scheduleScan();
      }
    }).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: WATCHED_ATTRIBUTES,
    });
    const onMove = (): void => {
      this.scheduleWake();
    };
    document.addEventListener('scroll', onMove, {capture: true, passive: true});
    window.addEventListener('resize', onMove, {passive: true});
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
   * Reads every thumbnail in the page, and the artwork page's summary and
   * pages, and forgets those gone.
   */
  scan(): void {
    const current = parseArtworkPage(location.href);
    const seen = new Set<Element>();
    const found: Tile[] = [];
    // Reads what an element shows unless that is what it showed before.
    const consider = (
      key: Element,
      signature: string,
      read: () => Tile | null,
    ): void => {
      seen.add(key);
      const known = this.tiles.get(key);
      if (known?.signature === signature) {
        return;
      }
      if (known !== undefined) {
        this.remove(known);
      }
      const tile = read();
      if (tile !== null) {
        this.add(tile);
        found.push(tile);
      }
    };
    const links = document.querySelectorAll<HTMLAnchorElement>(
      'a[href*="/artworks/"]',
    );
    for (const link of links) {
      if (!isOwn(link)) {
        const signature = tileSignature(link, current);
        consider(link, signature, () => readTile(link, current, signature));
      }
    }
    const row = document.querySelector<HTMLElement>(SUMMARY_ROW);
    if (row !== null && current !== null) {
      const signature = summarySignature(row, current);
      consider(row, signature, () => readSummary(row, current, signature));
    }
    const main = document.querySelector(MAIN_IN_VIEW);
    if (main !== null && current !== null) {
      const signature = mainSignature(main, current);
      consider(main, signature, () => readMain(main, current, signature));
    }
    for (const [key, tile] of this.tiles) {
      if (!seen.has(key)) {
        this.remove(tile);
      }
    }
    if (found.length > 0) {
      this.host.found(found);
    }
    this.host.scanned();
  }

  /** Whether a change can concern a thumbnail. */
  private matters(record: MutationRecord): boolean {
    if (isOwn(record.target)) {
      return false;
    }
    if (record.type === 'attributes') {
      return true;
    }
    return Array.from(record.addedNodes).some(
      node => node instanceof Element && !isOwn(node),
    );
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

  /** Tells the host about a scroll, at most every SCROLL_WAKE_MS. */
  private scheduleWake(): void {
    if (this.wakeTimer !== null) {
      return;
    }
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null;
      this.host.moved();
    }, SCROLL_WAKE_MS);
  }

  /** Records a thumbnail and marks its cell. */
  private add(tile: Tile): void {
    this.tiles.set(tile.key, tile);
    const set = this.byArtwork.get(tile.artworkId) ?? new Set<Tile>();
    set.add(tile);
    this.byArtwork.set(tile.artworkId, set);
    tile.cell.dataset['pdsuArtwork'] = tile.artworkId;
  }

  /** Forgets a thumbnail and unmarks its cell. */
  private remove(tile: Tile): void {
    this.tiles.delete(tile.key);
    const set = this.byArtwork.get(tile.artworkId);
    set?.delete(tile);
    if (set?.size === 0) {
      this.byArtwork.delete(tile.artworkId);
    }
    if (tile.cell.dataset['pdsuArtwork'] === tile.artworkId) {
      delete tile.cell.dataset['pdsuArtwork'];
    }
    this.host.lost(tile);
  }
}
