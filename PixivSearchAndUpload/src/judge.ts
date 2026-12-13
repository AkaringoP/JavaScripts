import type {Entry} from './lookup/lookup';
import type {FailureReason, PostSummary} from './lookup/response';

/** What a thumbnail shows about its artwork. */
export type Verdict =
  /** Not answered yet. */
  | 'checking'
  /** Every page of the version shown is on Danbooru. */
  | 'found'
  /** Some pages are, or it cannot be told which. */
  | 'partial'
  /** Danbooru has only an older version of the artwork. */
  | 'revised'
  | 'missing'
  | 'failed';

/** The verdict and what to say about it. */
export interface Judgement {
  readonly verdict: Verdict;
  /** For the tooltip and screen readers. */
  readonly label: string;
  /** The post to open, when there is one: active before deleted before banned. */
  readonly postId: number | null;
  /** A known answer shown while it is looked up again. */
  readonly rechecking: boolean;
  /**
   * For a work partly posted: how many of its pages are posted (a post
   * that names no page counts as one), and of how many.
   */
  readonly pages?: {readonly posted: number; readonly of: number};
}

/** A judgement of posts, before it is known whether they are asked again. */
type Answer = Omit<Judgement, 'rechecking'>;

/** The judgement while nothing is known yet. */
const CHECKING: Judgement = {
  verdict: 'checking',
  label: 'Checking Danbooru…',
  postId: null,
  rechecking: false,
};

/** What a thumbnail stands for. */
export interface Subject {
  /** Pages of the artwork: its badge, or 1 without one. */
  readonly pageCount: number;
  /**
   * The page it stands for, from 0, when it shows one page of a work (a row
   * of pages on a feed card); null when it stands for the whole work.
   */
  readonly page: number | null;
  /** The revision it shows, "YYYY/MM/DD/hh/mm/ss"; null until its picture loads. */
  readonly date: string | null;
}

/** Works with more pages than this are not listed page by page. */
const MAX_LISTED_PAGES = 10;
/** Works with more pages than this get one segment in the summary. */
const MAX_SEGMENTS = 8;

const FAILURE_TEXT: Readonly<Record<FailureReason, string>> = {
  network: 'Danbooru could not be reached',
  timeout: 'Danbooru did not answer in time',
  server: 'Danbooru had an error',
  'bad-response': 'Danbooru sent an unexpected page',
  blocked: 'Danbooru blocked the request; open Danbooru once',
  'rate-limited': 'Danbooru asked to slow down',
  client: 'Danbooru refused the request',
  'tag-limit': "Danbooru's search-term limit was reached",
  'too-many-posts': 'Too many posts to read',
};

/** "YYYY/MM/DD/…" as "YYYY-MM-DD". */
function dayOf(date: string): string {
  return date.split('/').slice(0, 3).join('-');
}

/** The post to open: the first active one, else deleted, else banned. */
function representative(
  posts: readonly PostSummary[],
): PostSummary | undefined {
  return (
    posts.find(p => !p.deleted && !p.banned) ??
    posts.find(p => !p.banned) ??
    posts[0]
  );
}

/**
 * What the sources leave unknown: none names a page or version (an artwork
 * page, an old single-image address), or, for a work of several pages, some
 * name no page.
 */
function sourceNotes(
  posts: readonly PostSummary[],
  pageCount: number,
): readonly string[] {
  if (
    posts.length > 0 &&
    posts.every(p => p.page === null && p.date === null)
  ) {
    return ['no source names a page or version'];
  }
  return pageCount > 1 && posts.some(p => p.page === null)
    ? ['some sources name no page']
    : [];
}

/**
 * Notes that qualify a found work, in one pair of brackets: those given
 * first, then hidden posts and posts left unread.
 */
function notes(
  posts: readonly PostSummary[],
  complete: boolean,
  first: readonly string[] = [],
): string {
  const parts = [...first];
  if (posts.length > 0 && posts.every(p => p.deleted || p.banned)) {
    const deleted = posts.some(p => p.deleted);
    const banned = posts.some(p => p.banned);
    if (deleted && banned) {
      parts.push('deleted or banned');
    } else {
      parts.push(deleted ? 'deleted' : 'banned');
    }
  }
  if (!complete) {
    parts.push('more posts than were read');
  }
  return parts.length === 0 ? '' : ` (${parts.join('; ')})`;
}

/** A judgement with the representative of these posts. */
function verdictOf(
  verdict: Verdict,
  label: string,
  posts: readonly PostSummary[],
): Answer {
  return {
    verdict,
    label,
    postId: representative(posts)?.id ?? null,
  };
}

/**
 * Posts of an older version only: revised, unless that version was kept on
 * purpose because the revision is marked bad.
 */
function judgeOlder(older: readonly PostSummary[]): Answer {
  if (older.some(p => p.badRevision)) {
    return verdictOf(
      'found',
      'On Danbooru (the older version, kept: the revision is marked bad)',
      older,
    );
  }
  const day = older.find(p => p.date !== null)?.date ?? null;
  return verdictOf(
    'revised',
    `On Danbooru, but an older version${day === null ? '' : ` (${dayOf(day)})`}`,
    older,
  );
}

/** Judges one page of a work from the current version's posts. */
function judgePage(
  page: number,
  current: readonly PostSummary[],
  complete: boolean,
): Answer {
  const human = String(page + 1);
  const ofPage = current.filter(p => p.page === page);
  if (ofPage.length > 0) {
    return verdictOf(
      'found',
      `Page ${human} is on Danbooru${notes(ofPage, complete)}`,
      ofPage,
    );
  }
  const unnamed = current.filter(p => p.page === null);
  if (unnamed.length > 0) {
    return verdictOf(
      'partial',
      'The work is on Danbooru; its sources name no page',
      unnamed,
    );
  }
  return {
    verdict: 'missing',
    label: `Page ${human} is not on Danbooru (other pages are)`,
    postId: null,
  };
}

/** Judges a whole work from the current version's posts. */
function judgeWork(
  subject: Subject,
  current: readonly PostSummary[],
  complete: boolean,
): Answer {
  const {pageCount} = subject;
  const note = notes(current, complete, sourceNotes(current, pageCount));
  if (pageCount <= 1) {
    return verdictOf('found', `On Danbooru${note}`, current);
  }
  const pages = new Set(
    current.flatMap(p =>
      p.page === null || p.page >= pageCount ? [] : [p.page],
    ),
  );
  const unnamed = current.filter(p => p.page === null).length;
  if (pages.size === pageCount) {
    return verdictOf(
      'found',
      `On Danbooru: all ${String(pageCount)} pages${note}`,
      current,
    );
  }
  const covered = pages.size + unnamed;
  if (covered >= pageCount) {
    return verdictOf(
      'found',
      `On Danbooru: ${String(covered)} posts for ${String(pageCount)} pages${note}`,
      current,
    );
  }
  const listed =
    unnamed === 0 && pageCount <= MAX_LISTED_PAGES
      ? `: ${[...pages]
          .sort((a, b) => a - b)
          .map(p => String(p + 1))
          .join(', ')}`
      : '';
  return {
    ...verdictOf(
      'partial',
      `${String(covered)} of ${String(pageCount)} pages on Danbooru${listed}${note}`,
      current,
    ),
    pages: {posted: covered, of: pageCount},
  };
}

/**
 * Judges what a thumbnail shows from what is known about its artwork.
 *
 * Posts of another version than the one shown count only to tell that
 * Danbooru has an older version, unless that version was kept on purpose
 * (has_bad_revision). Posts whose source names no date count as the current
 * version, those that name no page as some page.
 */
export function judge(
  entry: Readonly<Entry> | undefined,
  subject: Subject,
): Judgement {
  if (entry === undefined) {
    return CHECKING;
  }
  if (entry.state === 'failed') {
    const reason = entry.reason ?? 'network';
    return {
      verdict: 'failed',
      label: `Lookup failed: ${FAILURE_TEXT[reason]}`,
      postId: null,
      rechecking: false,
    };
  }
  const waiting = entry.state === 'pending' || entry.state === 'loading';
  const answered = entry.checkedAt > 0 && entry.reason === null;
  if (waiting && !answered) {
    return CHECKING;
  }
  return {...answerOf(entry, subject), rechecking: waiting};
}

/** Judges the posts of an answered artwork. */
function answerOf(entry: Readonly<Entry>, subject: Subject): Answer {
  const {posts} = entry;
  if (posts.length === 0) {
    return {
      verdict: 'missing',
      label: 'Not on Danbooru',
      postId: null,
    };
  }
  const shown = subject.date;
  const isCurrent = (p: PostSummary): boolean =>
    shown === null || p.date === null || p.date === shown;
  const current = posts.filter(isCurrent);
  const older = posts.filter(p => !isCurrent(p));
  if (subject.page === null) {
    return current.length === 0
      ? judgeOlder(older)
      : judgeWork(subject, current, entry.complete);
  }
  const {page} = subject;
  const currentHere = current.filter(p => p.page === page || p.page === null);
  const olderHere = older.filter(p => p.page === page);
  return currentHere.length === 0 && olderHere.length > 0
    ? judgeOlder(olderHere)
    : judgePage(page, current, entry.complete);
}

/**
 * The segments of an artwork page's summary: one for each page of a work of
 * up to MAX_SEGMENTS pages, one for the whole work otherwise.
 */
export function judgeSegments(
  entry: Readonly<Entry> | undefined,
  subject: Subject,
): readonly Judgement[] {
  const {pageCount} = subject;
  if (pageCount <= 1 || pageCount > MAX_SEGMENTS) {
    return [judge(entry, subject)];
  }
  return Array.from(Array(pageCount).keys(), page =>
    judge(entry, {...subject, page}),
  );
}
