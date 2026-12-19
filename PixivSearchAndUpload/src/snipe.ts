import type {FetchResult} from './lookup/response';
import {parseArtworkPage, parsePixivImage} from './pixiv-url';

/** How often an open upload form is asked about, at first. */
export const SNIPE_CHECK_MS = 2_000;
/** How often once the form has been open five minutes. */
const SNIPE_SLOW_MS = 10_000;
/**
 * How often once it has been open half an hour, and the longest wait after
 * answers that could not be read.
 */
export const SNIPE_SLOWEST_MS = 60_000;

/**
 * The wait before the next ask: slower the longer the form has been open,
 * and twice as long after each answer in a row that could not be read (a
 * block, a request to slow down, an error), up to SNIPE_SLOWEST_MS.
 */
function nextWait(openFor: number, unread: number): number {
  let pace = SNIPE_SLOWEST_MS;
  if (openFor < 5 * 60 * 1000) {
    pace = SNIPE_CHECK_MS;
  } else if (openFor < 30 * 60 * 1000) {
    pace = SNIPE_SLOW_MS;
  }
  return Math.min(pace * 2 ** unread, SNIPE_SLOWEST_MS);
}

/**
 * Whether a post's source is on pixiv: one of its pictures, a ugoira's
 * archive, or an artwork page. Danbooru fills an upload's source in itself,
 * with the original's address.
 */
export function isPixivSource(source: string): boolean {
  return parsePixivImage(source) !== null || parseArtworkPage(source) !== null;
}

/**
 * Reads Danbooru's answer to /media_assets/<id>.json?only=id,post[id]: the
 * post made of the file, null when there is none yet, undefined when the
 * answer does not tell.
 */
export function readAssetPost(result: FetchResult): number | null | undefined {
  if (result.kind !== 'response' || result.status !== 200) {
    return undefined;
  }
  let body: unknown;
  try {
    body = JSON.parse(result.text);
  } catch {
    return undefined;
  }
  if (typeof body !== 'object' || body === null || !('id' in body)) {
    return undefined;
  }
  if (!('post' in body) || body.post === null) {
    return null;
  }
  const {post} = body;
  return typeof post === 'object' && 'id' in post && typeof post.id === 'number'
    ? post.id
    : undefined;
}

/** What a watch needs from the upload page. */
export interface SnipeHost {
  /** Asks for the post made of the file: see readAssetPost. Never rejects. */
  readonly postOf: () => Promise<number | null | undefined>;
  readonly isVisible: () => boolean;
  /** Someone else posted the file while the form was open. */
  readonly sniped: (postId: number) => void;
}

/**
 * Watches the file of an open upload form: Danbooru makes no two posts of
 * one file, so when a post of it appears that this form did not make,
 * someone else was faster, and the user is told once.
 *
 * - A file that is a post at the first answer was posted before the form
 *   opened (Danbooru's own page says so): nothing to tell.
 * - After the form is submitted, the post that appears is the user's own.
 * - One request at a time, a while after the last answer (see nextWait),
 *   and none from a hidden tab: a return starts it again.
 */
export class SnipeWatch {
  private readonly host: SnipeHost;
  /** Whether the file was seen without a post. */
  private seenUnposted = false;
  private settled = false;
  private asking = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  /** Answers in a row that could not be read. */
  private unread = 0;

  /** Asks nothing yet: see start(). */
  constructor(host: SnipeHost) {
    this.host = host;
  }

  /** Asks now, and on from there. */
  start(): void {
    this.startedAt = Date.now();
    void this.check();
  }

  /** The user submitted the form. */
  submitted(): void {
    this.settle();
  }

  /** The tab is shown again. */
  returned(): void {
    if (this.timer === null) {
      void this.check();
    }
  }

  /**
   * Whether there is nothing more to learn. Asked anew after each wait: the
   * form may be submitted while an answer is on its way.
   */
  private isSettled(): boolean {
    return this.settled;
  }

  /** Stops for good. */
  private settle(): void {
    this.settled = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Asks once, and sets the next time unless that settled it. */
  private async check(): Promise<void> {
    this.timer = null;
    if (this.isSettled() || this.asking || !this.host.isVisible()) {
      return;
    }
    this.asking = true;
    const post = await this.host.postOf();
    this.asking = false;
    if (this.isSettled()) {
      return;
    }
    if (typeof post === 'number') {
      this.settle();
      if (this.seenUnposted) {
        this.host.sniped(post);
      }
      return;
    }
    this.seenUnposted ||= post === null;
    this.unread = post === undefined ? this.unread + 1 : 0;
    this.timer = setTimeout(
      () => {
        void this.check();
      },
      nextWait(Date.now() - this.startedAt, this.unread),
    );
  }
}
