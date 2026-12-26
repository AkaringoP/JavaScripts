import {classifyResponse, isTransient} from './response';
import type {
  FailureReason,
  FetchResult,
  Outcome,
  PostSummary,
} from './response';

/**
 * The fields of posts.json the lookup asks for. The rating and the score
 * are for the desktop's tooltip (PD6); they add a few bytes a post.
 */
export const LOOKUP_FIELDS =
  'id,pixiv_id,source,is_deleted,is_banned,tag_string_meta,rating,score';
/** Posts per page: Danbooru's PostSets::Post::MAX_PER_PAGE. */
export const PAGE_SIZE = 200;
/**
 * Artworks per request. pixiv: does not count against the search-term limit
 * and takes a list of up to 1,000; 100 IDs keep the address near 1 KB.
 */
export const MAX_IDS_PER_REQUEST = 100;
/** Artworks per request when a batch had more posts than it could read. */
export const SMALL_BATCH_IDS = 10;
/** Pages read for one batch at most. */
export const MAX_PAGES = 10;
/** A 5xx, timeout or network error is asked once more after this long. */
export const RETRY_DELAY_MS = 1_500;
/** No request after a block, a 429 or two failed batches in a row. */
export const PAUSE_MS = 60_000;
/** When a failed artwork is tried again, by the number of its failures. */
export const ERROR_BACKOFF_MS = [30_000, 120_000, 600_000] as const;
/**
 * The least time from one request to the next one that is not its sequel:
 * what is wanted one by one in that time goes out together. The first
 * request waits for nothing (Danbooru answers in about 0.2 s, less than
 * this).
 */
export const FLUSH_GAP_MS = 250;
/**
 * Artworks remembered at most. Beyond it, those no longer on the page are
 * forgotten, oldest first; those on the page are all kept.
 */
export const MAX_ENTRIES = 2_400;

/** Failures a return to the tab, or the network coming back, tries again. */
const RESUMABLE: ReadonlySet<FailureReason> = new Set<FailureReason>([
  'network',
  'timeout',
  'server',
  'bad-response',
  'blocked',
  'rate-limited',
]);

/** Where an artwork's lookup stands. */
export type EntryState = 'pending' | 'loading' | 'done' | 'failed';

/** What is known about an artwork on Danbooru. */
export interface Entry {
  state: EntryState;
  /** Its posts, newest first. Empty until done. */
  posts: readonly PostSummary[];
  /**
   * False when the lookup stopped at MAX_PAGES: the artwork has posts, but
   * maybe more than those listed.
   */
  complete: boolean;
  /** When it was last answered or failed; 0 before. */
  checkedAt: number;
  /** Failures in a row. */
  tries: number;
  /** Why it failed. Null unless failed. */
  reason: FailureReason | null;
  /** Looked up in a small batch, after a batch with too many posts. */
  small: boolean;
  /**
   * Taken over from what the tabs remember, and not answered by Danbooru in
   * this tab yet.
   */
  remembered: boolean;
}

/** What the lookup needs from the page it runs in. */
export interface LookupHost {
  /** GETs an address. Never rejects. */
  readonly fetch: (url: string) => Promise<FetchResult>;
  /**
   * How far, in CSS pixels, the nearest thumbnail of an artwork is from the
   * viewport: 0 when one is visible. Infinite when the artwork is on the
   * page but too far to be looked up yet. Null when it is not on the page.
   */
  readonly distance: (artworkId: string) => number | null;
  /** Whether the tab is shown. Nothing is sent from a hidden tab. */
  readonly isVisible: () => boolean;
  /** Whether the browser is online. */
  readonly isOnline: () => boolean;
  /** Called after the entries of these artworks changed. */
  readonly onChange: (artworkIds: readonly string[]) => void;
  /**
   * What is remembered of an artwork from another tab or before a reload:
   * its posts and when Danbooru gave them. An artwork wanted for the first
   * time takes it as its answer, and is not asked for.
   */
  readonly remembered?: (artworkId: string) => Remembered | undefined;
  /** Called with each whole answer of Danbooru, to remember it. */
  readonly remember?: (artworkId: string, answer: Remembered) => void;
}

/** An answer as it is remembered between tabs. */
export interface Remembered {
  readonly posts: readonly PostSummary[];
  readonly checkedAt: number;
}

/** An entry for an artwork not asked for yet. */
function newEntry(): Entry {
  return {
    state: 'pending',
    posts: [],
    complete: true,
    checkedAt: 0,
    tries: 0,
    reason: null,
    small: false,
    remembered: false,
  };
}

/** How long a failed artwork waits before it is tried again. */
function backoffAfter(tries: number): number {
  const index = Math.min(Math.max(tries, 1), ERROR_BACKOFF_MS.length) - 1;
  return ERROR_BACKOFF_MS[index] ?? ERROR_BACKOFF_MS[0];
}

/** The address of one page of a lookup. */
export function lookupUrl(
  base: string,
  artworkIds: readonly string[],
  below: number | null,
): string {
  const params = new URLSearchParams({
    limit: String(PAGE_SIZE),
    only: LOOKUP_FIELDS,
    tags: `status:any pixiv:${artworkIds.join(',')}`,
  });
  if (below !== null) {
    // The next page: posts with a lower ID. The order is by ID, newest
    // first, so this neither skips nor repeats a post.
    params.set('page', `b${String(below)}`);
  }
  return `${base}posts.json?${params.toString()}`;
}

/** Waits. */
async function sleep(ms: number): Promise<void> {
  await new Promise<void>(resolve => {
    setTimeout(resolve, ms);
  });
}

/** An artwork waiting to be looked up, as a batch is chosen. */
interface Candidate {
  readonly id: string;
  readonly distance: number;
  readonly small: boolean;
  /** Its place in the cache, to prefer the newest among equals. */
  readonly order: number;
}

/**
 * Looks artworks up on Danbooru by their pixiv IDs.
 *
 * One request at a time, nearest to the viewport first, up to
 * MAX_IDS_PER_REQUEST artworks a request. What is wanted goes out at once,
 * with all that was wanted in the same turn; what is wanted while a
 * request is out goes with the next, and what is wanted within
 * FLUSH_GAP_MS of the last request waits for the gap to pass. A block or a 429 pauses
 * everything for PAUSE_MS; a 5xx, a timeout or a network error is asked once
 * more, then tried again after ERROR_BACKOFF_MS. Answers are written only
 * into the entries that existed when the request went out.
 */
export class Lookup {
  private readonly host: LookupHost;
  private readonly base: string;
  private readonly cache = new Map<string, Entry>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When the timer fires. */
  private timerAt = 0;
  private running = false;
  /** When the last request of a new batch went out; 0 before the first. */
  private sentAt = 0;
  private pausedUntil = 0;
  private failedBatches = 0;

  /**
   * Starts with nothing known and no request out.
   * @param host What the lookup needs from the page.
   * @param base Danbooru's address, ending in "/".
   */
  constructor(host: LookupHost, base: string) {
    this.host = host;
    this.base = base;
  }

  /** What is known about an artwork, or undefined if it was not wanted. */
  get(artworkId: string): Readonly<Entry> | undefined {
    return this.cache.get(artworkId);
  }

  /**
   * Looks the artworks up unless they were already, or are remembered.
   * Called when their thumbnails come near the viewport.
   */
  want(artworkIds: Iterable<string>): void {
    for (const id of artworkIds) {
      if (!this.cache.has(id)) {
        const known = this.host.remembered?.(id);
        this.cache.set(
          id,
          known === undefined
            ? newEntry()
            : {...newEntry(), ...known, state: 'done', remembered: true},
        );
      }
    }
    this.trim();
    this.schedule();
  }

  /** Forgets an artwork. An answer already on its way is not written. */
  forget(artworkId: string): void {
    this.cache.delete(artworkId);
  }

  /** The page scrolled: an artwork queued may have come near. */
  wake(): void {
    this.schedule();
  }

  /**
   * Looks an artwork shown in the page up again, answered or failed,
   * keeping what is known shown meanwhile (someone may have posted it
   * since). False when nothing was queued: the artwork is not known, not in
   * the page any more, or being looked up.
   */
  refresh(artworkId: string): boolean {
    const entry = this.cache.get(artworkId);
    if (
      (entry?.state !== 'done' && entry?.state !== 'failed') ||
      this.host.distance(artworkId) === null
    ) {
      return false;
    }
    entry.state = 'pending';
    this.host.onChange([artworkId]);
    this.schedule();
    return true;
  }

  /**
   * The user asked to try a failed artwork again: lifts a pause and asks
   * for it at once, whatever the failure was. Anything else is left alone.
   */
  retry(artworkId: string): void {
    const entry = this.cache.get(artworkId);
    if (entry?.state !== 'failed') {
      return;
    }
    this.pausedUntil = 0;
    entry.state = 'pending';
    this.host.onChange([artworkId]);
    this.schedule();
  }

  /**
   * The user came back to the tab, or the browser back online: lifts a
   * pause and tries every failure that may have passed, at once.
   */
  resume(): void {
    this.pausedUntil = 0;
    this.failedBatches = 0;
    const retried: string[] = [];
    for (const [id, entry] of this.cache) {
      if (
        entry.state === 'failed' &&
        entry.reason !== null &&
        RESUMABLE.has(entry.reason)
      ) {
        entry.state = 'pending';
        retried.push(id);
      }
    }
    if (retried.length > 0) {
      this.host.onChange(retried);
    }
    this.schedule();
  }

  /** Keeps the cache within MAX_ENTRIES where the page allows. */
  private trim(): void {
    for (const [id, entry] of this.cache) {
      if (this.cache.size <= MAX_ENTRIES) {
        return;
      }
      if (entry.state !== 'loading' && this.host.distance(id) === null) {
        this.cache.delete(id);
      }
    }
  }

  /** Whether a request may go out now. */
  private maySend(now: number): boolean {
    return (
      this.host.isVisible() && this.host.isOnline() && now >= this.pausedUntil
    );
  }

  /**
   * How long until there is something to send, or null when nothing is due
   * and nothing will be without an outside event (want, wake, resume).
   */
  private nextWait(now: number): number | null {
    if (!this.host.isVisible() || !this.host.isOnline()) {
      return null;
    }
    let soonest = Number.POSITIVE_INFINITY;
    for (const [id, entry] of this.cache) {
      if (entry.state === 'pending') {
        if (Number.isFinite(this.host.distance(id))) {
          soonest = 0;
        }
      } else if (
        entry.state === 'failed' &&
        entry.reason !== null &&
        isTransient(entry.reason)
      ) {
        soonest = Math.min(
          soonest,
          entry.checkedAt + backoffAfter(entry.tries) - now,
        );
      }
    }
    if (soonest === Number.POSITIVE_INFINITY) {
      return null;
    }
    return Math.max(soonest, this.pausedUntil - now, 0);
  }

  /** Sets the timer for the next flush, or clears it if there is no work. */
  private schedule(): void {
    if (this.running) {
      // The running flush schedules again when it ends.
      return;
    }
    const now = Date.now();
    const wait = this.nextWait(now);
    if (wait === null) {
      this.clearTimer();
      return;
    }
    const at = Math.max(now + wait, this.sentAt + FLUSH_GAP_MS);
    if (this.timer !== null && this.timerAt <= at) {
      return;
    }
    this.clearTimer();
    this.timerAt = at;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, at - now);
  }

  /** Clears the flush timer. */
  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Sends batches, one after the other, while there are any due. */
  private async flush(): Promise<void> {
    this.running = true;
    try {
      while (this.maySend(Date.now())) {
        this.requeueDueFailures(Date.now());
        const batch = this.takeBatch();
        if (batch.length === 0) {
          break;
        }
        this.sentAt = Date.now();
        await this.runBatch(batch);
      }
    } catch (error: unknown) {
      console.error('[PDSU] lookup failed', error);
    } finally {
      this.running = false;
    }
    this.schedule();
  }

  /**
   * Failed artworks whose wait is over go back in the queue; those no longer
   * on the page are forgotten.
   */
  private requeueDueFailures(now: number): void {
    for (const [id, entry] of this.cache) {
      if (
        entry.state !== 'failed' ||
        entry.reason === null ||
        !isTransient(entry.reason) ||
        now < entry.checkedAt + backoffAfter(entry.tries)
      ) {
        continue;
      }
      if (this.host.distance(id) === null) {
        this.cache.delete(id);
      } else {
        entry.state = 'pending';
      }
    }
  }

  /**
   * The artworks of the next request: the nearest pending ones near enough,
   * newest first among equals. Pending artworks no longer on the page are
   * forgotten. Small and normal batches are not mixed.
   */
  private takeBatch(): string[] {
    const candidates: Candidate[] = [];
    let order = 0;
    for (const [id, entry] of this.cache) {
      order += 1;
      if (entry.state !== 'pending') {
        continue;
      }
      const distance = this.host.distance(id);
      if (distance === null) {
        this.cache.delete(id);
      } else if (Number.isFinite(distance)) {
        candidates.push({id, distance, small: entry.small, order});
      }
    }
    candidates.sort((a, b) =>
      a.distance === b.distance ? b.order - a.order : a.distance - b.distance,
    );
    const first = candidates[0];
    if (first === undefined) {
      return [];
    }
    const size = first.small ? SMALL_BATCH_IDS : MAX_IDS_PER_REQUEST;
    return candidates
      .filter(candidate => candidate.small === first.small)
      .slice(0, size)
      .map(candidate => candidate.id);
  }

  /** Asks once, and once more at once for a 5xx, timeout or network error. */
  private async ask(url: string): Promise<Outcome> {
    const first = classifyResponse(await this.host.fetch(url));
    if (first.kind === 'posts' || !first.retryNow) {
      return first;
    }
    await sleep(RETRY_DELAY_MS);
    return classifyResponse(await this.host.fetch(url));
  }

  /** Looks a batch up, reading up to MAX_PAGES pages. */
  private async runBatch(ids: readonly string[]): Promise<void> {
    const entries = ids.map(id => this.cache.get(id));
    for (const entry of entries) {
      if (entry !== undefined) {
        entry.state = 'loading';
      }
    }
    this.host.onChange(ids);
    const found = new Map<string, PostSummary[]>(ids.map(id => [id, []]));
    let below: number | null = null;
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const outcome = await this.ask(lookupUrl(this.base, ids, below));
      if (outcome.kind === 'failure') {
        this.fail(ids, entries, outcome.reason);
        return;
      }
      for (const {artworkId, post} of outcome.page.found) {
        found.get(artworkId)?.push(post);
      }
      if (outcome.page.count < PAGE_SIZE || outcome.page.lowestId === null) {
        this.answer(ids, entries, found, true);
        return;
      }
      below = outcome.page.lowestId;
    }
    this.answerCapped(ids, entries, found);
  }

  /**
   * Calls fn for each entry of the batch. The entries are the objects taken
   * when the request went out: one forgotten meanwhile is no longer in the
   * cache, so an answer written into it reaches nothing.
   */
  private forEachEntry(
    ids: readonly string[],
    entries: readonly (Entry | undefined)[],
    fn: (entry: Entry, id: string) => void,
  ): void {
    ids.forEach((id, i) => {
      const entry = entries[i];
      if (entry !== undefined) {
        fn(entry, id);
      }
    });
  }

  /** Writes the posts found into the batch's entries. */
  private answer(
    ids: readonly string[],
    entries: readonly (Entry | undefined)[],
    found: ReadonlyMap<string, readonly PostSummary[]>,
    complete: boolean,
  ): void {
    const now = Date.now();
    this.failedBatches = 0;
    this.forEachEntry(ids, entries, (entry, id) => {
      entry.state = 'done';
      entry.posts = found.get(id) ?? [];
      entry.complete = complete;
      entry.remembered = false;
      entry.checkedAt = now;
      entry.tries = 0;
      entry.reason = null;
      if (complete) {
        this.host.remember?.(id, {posts: entry.posts, checkedAt: now});
      }
    });
    this.host.onChange(ids);
  }

  /**
   * A batch whose posts filled MAX_PAGES pages. Artworks with posts are
   * answered, marked incomplete. The others go back in the queue to be
   * looked up in small batches; if they were in one already, they fail.
   */
  private answerCapped(
    ids: readonly string[],
    entries: readonly (Entry | undefined)[],
    found: ReadonlyMap<string, readonly PostSummary[]>,
  ): void {
    const now = Date.now();
    this.failedBatches = 0;
    this.forEachEntry(ids, entries, (entry, id) => {
      const posts = found.get(id) ?? [];
      if (posts.length > 0) {
        Object.assign(entry, {
          state: 'done',
          posts,
          complete: false,
          remembered: false,
          checkedAt: now,
          tries: 0,
          reason: null,
        });
      } else if (entry.small) {
        Object.assign(entry, {
          state: 'failed',
          checkedAt: now,
          tries: entry.tries + 1,
          reason: 'too-many-posts',
        });
      } else {
        Object.assign(entry, {state: 'pending', small: true});
      }
    });
    this.host.onChange(ids);
  }

  /** Records a failed batch and pauses where that is called for. */
  private fail(
    ids: readonly string[],
    entries: readonly (Entry | undefined)[],
    reason: FailureReason,
  ): void {
    const now = Date.now();
    if (reason === 'rate-limited') {
      // Asked again once the pause is over.
      this.forEachEntry(ids, entries, entry => {
        entry.state = 'pending';
      });
      this.pausedUntil = now + PAUSE_MS;
      this.host.onChange(ids);
      return;
    }
    const failed = new Set(ids);
    const markFailed = (entry: Entry): void => {
      Object.assign(entry, {
        state: 'failed',
        checkedAt: now,
        tries: entry.tries + 1,
        reason,
      });
    };
    this.forEachEntry(ids, entries, markFailed);
    if (reason === 'blocked') {
      // Everything queued would be refused too. It is tried again on a
      // return to the tab, when the user may have passed the check.
      for (const [id, entry] of this.cache) {
        if (entry.state === 'pending') {
          markFailed(entry);
          failed.add(id);
        }
      }
      this.pausedUntil = now + PAUSE_MS;
    } else if (isTransient(reason)) {
      this.failedBatches += 1;
      if (this.failedBatches >= 2) {
        this.failedBatches = 0;
        this.pausedUntil = now + PAUSE_MS;
      }
    }
    this.host.onChange([...failed]);
  }
}
