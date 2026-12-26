import type {Judgement} from './judge';
import type {Entry} from './lookup/lookup';

/** How long an upload is watched for. */
export const WATCH_MAX_AGE_MS = 30 * 60 * 1000;
/** How many lookups the rechecks may start for one upload. */
export const WATCH_MAX_CHECKS = 12;
/**
 * The waits between the rechecks that follow a return to the tab: at once,
 * then 5, 20 and 60 s on.
 */
export const RECHECK_DELAYS_MS: readonly number[] = [5_000, 15_000, 40_000];
/**
 * A glance back to a tab that stayed shown (see glanced) looks the uploads
 * up again only if no return or glance did in this long.
 */
export const RETURN_GAP_MS = 15_000;
/**
 * How many lookups glances may start for one upload, besides the rechecks'
 * own: a glance must not use up what a return is for.
 */
export const GLANCE_MAX_CHECKS = 12;
/** Returns told within this long are one (pageshow and visibilitychange). */
const SAME_RETURN_MS = 500;
/**
 * An answer that the work is missing, partly posted or revised is asked
 * again when a thumbnail of it is shown again this long after: someone may
 * have posted it since.
 */
export const RESULT_MAX_AGE_MS = 10 * 60 * 1000;

/** What the rechecks need from the rest of the script. */
export interface RecheckHost {
  /** The posts known for an artwork. */
  readonly postCount: (artworkId: string) => number;
  /**
   * Looks an artwork shown in the page up again. False when no lookup was
   * queued: it is not shown, or is being looked up.
   */
  readonly refresh: (artworkId: string) => boolean;
  readonly isVisible: () => boolean;
}

/** The manager's storage, which every pixiv tab shares. */
export interface WatchStore {
  readonly read: () => unknown;
  readonly write: (value: string) => void;
}

/** An upload: when it was opened, and the posts known then. */
interface Watched {
  readonly t0: number;
  readonly n0: number;
}

/** Whether a value is a stored upload. */
function isWatched(value: unknown): value is Watched {
  return (
    typeof value === 'object' &&
    value !== null &&
    't0' in value &&
    'n0' in value &&
    Number.isFinite(value.t0) &&
    Number.isFinite(value.n0)
  );
}

/**
 * The uploads stored, those well formed and younger than WATCH_MAX_AGE_MS.
 * Anything else stored is passed over.
 */
function readWatched(raw: unknown, now: number): Map<string, Watched> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(typeof raw === 'string' ? raw : '[]');
  } catch {
    return new Map();
  }
  const entries = Array.isArray(parsed) ? (parsed as unknown[]) : [];
  return new Map(
    entries.flatMap(item => {
      if (!Array.isArray(item)) {
        return [];
      }
      const [id, watched] = item as unknown[];
      return typeof id === 'string' &&
        isWatched(watched) &&
        now - watched.t0 <= WATCH_MAX_AGE_MS
        ? [[id, watched] as const]
        : [];
    }),
  );
}

/**
 * Watches the artworks opened for upload, and looks them up again when the
 * user comes back to the tab, until they have more posts.
 *
 * A return starts a ladder: a pass at once, then one after each of
 * RECHECK_DELAYS_MS while the tab stays shown. A pass looks every upload
 * shown in the page up again, and drops those that have more posts than
 * when they were opened, are older than WATCH_MAX_AGE_MS, or had
 * WATCH_MAX_CHECKS lookups. The list lives in the manager's storage, so
 * every pixiv tab rechecks the uploads of all; the count of lookups is this
 * tab's.
 */
export class Rechecker {
  private readonly host: RecheckHost;
  private readonly store: WatchStore;
  /** The lookups the returns started for each upload. */
  private readonly checks = new Map<string, number>();
  /** The lookups the glances started for each upload. */
  private readonly glances = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When the last return was told. */
  private lastReturnAt = Number.NEGATIVE_INFINITY;
  /** When a return or a glance last looked the uploads up. */
  private lastPassAt = Number.NEGATIVE_INFINITY;

  /** Starts nothing until an upload or a return. */
  constructor(host: RecheckHost, store: WatchStore) {
    this.host = host;
    this.store = store;
  }

  /** Watches an artwork opened for upload. One watched already starts afresh. */
  watch(artworkId: string): void {
    const now = Date.now();
    const watched = readWatched(this.store.read(), now);
    watched.set(artworkId, {t0: now, n0: this.host.postCount(artworkId)});
    this.store.write(JSON.stringify([...watched]));
    this.checks.set(artworkId, 0);
    this.glances.set(artworkId, 0);
  }

  /**
   * The user came back to the tab: starts the ladder over. The same return
   * told twice at once starts it once.
   */
  returned(): void {
    const now = Date.now();
    if (now - this.lastReturnAt < SAME_RETURN_MS) {
      return;
    }
    this.lastReturnAt = now;
    // A return with nothing watched (the page coming up is one) does not
    // count against a glance.
    if (readWatched(this.store.read(), now).size > 0) {
      this.lastPassAt = now;
    }
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.step(0);
  }

  /**
   * The user came back to a tab that stayed shown, as on a desktop: the
   * window got the focus back, or the mouse came back over the page (an
   * upload done in another window). Looks the uploads up again once, with
   * no ladder, unless a return or a glance did in the last RETURN_GAP_MS:
   * focus changes are frequent. The ladder's own steps do not count. A
   * glance's lookups are counted apart from a return's, up to
   * GLANCE_MAX_CHECKS for an upload, and end no watch: uploads opened
   * behind are often posted long after, and found by the return then.
   */
  glanced(): void {
    const now = Date.now();
    // With nothing watched it does nothing, and does not count either: a
    // glance before an upload must not hold back the one after it.
    if (
      !this.host.isVisible() ||
      now - this.lastPassAt < RETURN_GAP_MS ||
      readWatched(this.store.read(), now).size === 0
    ) {
      return;
    }
    this.lastPassAt = now;
    this.pass(true);
  }

  /** One step of the ladder, and the timer for the next while any is left. */
  private step(index: number): void {
    this.timer = null;
    if (!this.host.isVisible()) {
      return;
    }
    const left = this.pass();
    const delay = RECHECK_DELAYS_MS[index];
    if (left > 0 && delay !== undefined) {
      this.timer = setTimeout(() => {
        this.step(index + 1);
      }, delay);
    }
  }

  /**
   * Looks every upload up again; returns how many are still watched. For a
   * glance, the uploads it has lookups left for.
   */
  private pass(glance = false): number {
    const raw = this.store.read();
    const watched = readWatched(raw, Date.now());
    const done = [...watched].filter(([id, {n0}]) => {
      if (this.host.postCount(id) > n0) {
        return true;
      }
      const counts = glance ? this.glances : this.checks;
      const before = counts.get(id) ?? 0;
      // Only a lookup that went out counts.
      if ((glance && before >= GLANCE_MAX_CHECKS) || !this.host.refresh(id)) {
        return false;
      }
      counts.set(id, before + 1);
      return !glance && before + 1 >= WATCH_MAX_CHECKS;
    });
    done.forEach(([id]) => watched.delete(id));
    // A count ends with its watch: an upload watched again, from any tab,
    // starts afresh.
    [this.checks, this.glances].forEach(counts => {
      [...counts.keys()]
        .filter(id => !watched.has(id))
        .forEach(id => counts.delete(id));
    });
    const value = JSON.stringify([...watched]);
    if (raw !== undefined && value !== raw) {
      this.store.write(value);
    }
    return watched.size;
  }
}

/**
 * Whether a thumbnail shown again should have its artwork asked again: its
 * answer says missing, partly posted or revised, and is older than
 * RESULT_MAX_AGE_MS or was taken over from another tab or from before a
 * reload, however new: who loads a page again wants to see what was posted
 * since. A work found is not asked again, nor one being looked up or failed
 * (failures have their own retries).
 */
export function isStale(
  entry: Readonly<Entry> | undefined,
  judgement: Judgement,
  now: number,
): boolean {
  return (
    entry?.state === 'done' &&
    (entry.remembered || now - entry.checkedAt > RESULT_MAX_AGE_MS) &&
    (judgement.verdict === 'missing' ||
      judgement.verdict === 'partial' ||
      judgement.verdict === 'revised')
  );
}
