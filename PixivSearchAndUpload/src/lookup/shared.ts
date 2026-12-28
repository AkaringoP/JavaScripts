import type {PostSummary} from './response';

/**
 * How long an answer is kept for the other tabs and for a reload. Long
 * enough for a work opened in a new tab from a list, or a page loaded
 * again; short, because what is kept tells which works were on screen.
 */
export const SHARED_MAX_AGE_MS = 30 * 60_000;
/** Artworks kept at most: the latest answered. */
export const SHARED_MAX_ENTRIES = 500;
/** How long answers gather before they are written, in one write. */
export const SHARED_WRITE_DELAY_MS = 2_000;

/** The version of what is stored; another version is not read. */
const VERSION = 1;

/** An answer kept: an artwork's posts, and when Danbooru gave them. */
export interface SharedAnswer {
  readonly posts: readonly PostSummary[];
  readonly checkedAt: number;
}

/** The manager's storage under one key, which every pixiv tab shares. */
export interface SharedStore {
  readonly read: () => unknown;
  readonly write: (value: string) => void;
}

/** A field of an object of unknown shape. */
function field(value: object, name: string): unknown {
  return Object.prototype.hasOwnProperty.call(value, name)
    ? (Reflect.get(value, name) as unknown)
    : undefined;
}

/** Whether a value is a post as the lookup keeps one. */
function isPost(value: unknown): value is PostSummary {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const is = (name: string, ...types: string[]): boolean => {
    const found = field(value, name);
    return found === null
      ? types.includes('null')
      : types.includes(typeof found);
  };
  return (
    Number.isInteger(field(value, 'id')) &&
    is('page', 'number', 'null') &&
    is('date', 'string', 'null') &&
    is('ugoira', 'boolean') &&
    is('deleted', 'boolean') &&
    is('banned', 'boolean') &&
    is('badRevision', 'boolean') &&
    is('rating', 'string', 'null') &&
    is('score', 'number', 'null')
  );
}

/** Whether an answer given at a time may still be used at `now`. */
function inTime(checkedAt: number, now: number): boolean {
  return checkedAt <= now && now - checkedAt <= SHARED_MAX_AGE_MS;
}

/** Reads one stored answer. Null when it is not whole. */
function readAnswer(value: unknown): SharedAnswer | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const checkedAt = field(value, 't');
  const posts = field(value, 'p');
  if (
    typeof checkedAt !== 'number' ||
    !Array.isArray(posts) ||
    !posts.every(isPost)
  ) {
    return null;
  }
  return {posts, checkedAt};
}

/**
 * Reads what is stored: the answers kept for the Danbooru at `base` that
 * may still be used. Anything else (nothing stored, another version,
 * another Danbooru, an answer that is not whole or too old) is passed over.
 */
export function parseShared(
  value: unknown,
  base: string,
  now: number,
): Map<string, SharedAnswer> {
  const answers = new Map<string, SharedAnswer>();
  if (typeof value !== 'string') {
    return answers;
  }
  let stored: unknown;
  try {
    stored = JSON.parse(value) as unknown;
  } catch {
    return answers;
  }
  if (
    typeof stored !== 'object' ||
    stored === null ||
    field(stored, 'v') !== VERSION ||
    field(stored, 'base') !== base
  ) {
    return answers;
  }
  const kept = field(stored, 'answers');
  if (typeof kept !== 'object' || kept === null || Array.isArray(kept)) {
    return answers;
  }
  for (const [id, item] of Object.entries(kept)) {
    const answer = readAnswer(item);
    if (/^\d+$/.test(id) && answer !== null && inTime(answer.checkedAt, now)) {
      answers.set(id, answer);
    }
  }
  return answers;
}

/** What is stored for these answers. */
export function serializeShared(
  base: string,
  answers: ReadonlyMap<string, SharedAnswer>,
): string {
  return JSON.stringify({
    v: VERSION,
    base,
    answers: Object.fromEntries(
      [...answers].map(([id, answer]) => [
        id,
        {t: answer.checkedAt, p: answer.posts},
      ]),
    ),
  });
}

/**
 * Puts two sets of answers together: of an artwork in both, the later
 * answer; nothing too old; the SHARED_MAX_ENTRIES latest, latest first.
 */
export function mergeShared(
  stored: ReadonlyMap<string, SharedAnswer>,
  fresh: ReadonlyMap<string, SharedAnswer>,
  now: number,
): Map<string, SharedAnswer> {
  const merged = new Map(stored);
  for (const [id, answer] of fresh) {
    if (answer.checkedAt >= (merged.get(id)?.checkedAt ?? 0)) {
      merged.set(id, answer);
    }
  }
  return new Map(
    [...merged]
      .filter(([, answer]) => inTime(answer.checkedAt, now))
      .sort(([, a], [, b]) => b.checkedAt - a.checkedAt)
      .slice(0, SHARED_MAX_ENTRIES),
  );
}

/**
 * The answers every pixiv tab shares, in the manager's storage: a tab
 * opened from a list, or a page loaded again, shows at once what was
 * answered in the last SHARED_MAX_AGE_MS. It asks Danbooru nothing for a
 * work found; the others are asked again at once (`isStale`), since they
 * may have been posted meanwhile.
 *
 * What the other tabs kept is read at the start and when `read` is called
 * (a return to the tab). This tab's answers are written together, a while
 * after the first of them, added to what is stored then.
 */
export class SharedAnswers {
  private readonly store: SharedStore;
  private readonly base: string;
  /** What was stored when last read, and this tab's answers since. */
  private known = new Map<string, SharedAnswer>();
  /** This tab's answers not written yet. */
  private readonly fresh = new Map<string, SharedAnswer>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Reads what is stored.
   * @param store The manager's storage for the answers.
   * @param base Danbooru's address, ending in "/".
   */
  constructor(store: SharedStore, base: string) {
    this.store = store;
    this.base = base;
    this.read();
  }

  /** Reads again what is stored: the other tabs may have added to it. */
  read(): void {
    this.known = mergeShared(
      parseShared(this.store.read(), this.base, Date.now()),
      this.fresh,
      Date.now(),
    );
  }

  /** The answer kept for an artwork, if it may still be used. */
  get(artworkId: string): SharedAnswer | undefined {
    const answer = this.known.get(artworkId);
    return answer !== undefined && inTime(answer.checkedAt, Date.now())
      ? answer
      : undefined;
  }

  /** Keeps an answer of this tab, to be written with the next write. */
  put(artworkId: string, answer: SharedAnswer): void {
    this.known.set(artworkId, answer);
    this.fresh.set(artworkId, answer);
    this.timer ??= setTimeout(() => {
      this.flush();
    }, SHARED_WRITE_DELAY_MS);
  }

  /**
   * Writes this tab's answers now, added to what is stored: before the tab
   * is hidden or left. Nothing is written when there is nothing new.
   */
  flush(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.fresh.size === 0) {
      return;
    }
    this.read();
    this.fresh.clear();
    this.store.write(serializeShared(this.base, this.known));
  }
}
