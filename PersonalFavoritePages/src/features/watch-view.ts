// Feature C, C.5: what the list page and the panel share about watched
// pages: turning a watch on or off, and opening only a page's new items,
// which reads them (C.4).
import {LOG_PREFIX, WATCH_LIMIT} from '../config';
import {hasNewItems, type WatchState} from '../model/page-state';
import {isWatched, type ActiveRecord} from '../model/record';
import type {SanitizedUrl} from '../model/url';
import type {User} from '../model/user';
import {
  artistIdOf,
  newItemsUrl,
  watchedNoun,
  watchedSearchUrl,
  watchProblem,
} from '../model/watch';
import {notifyPagesChanged} from '../registry';
import {markWatchSeen, type Located} from '../storage/page-state';
import {unwatchPage} from '../storage/pages';
import {readTagCache} from '../storage/tag-cache';
import {describeError} from '../ui/dom';
import {showToast} from '../ui/toast';
import {startWatching, type StartOutcome} from './watch-check';

/** What turning a watch on says, by outcome. */
const START_MESSAGES: Record<StartOutcome, (url: string) => string> = {
  watching: url =>
    `Watching for new ${watchedNoun(url)}: checked when this list or ` +
    'the panel opens.',
  gone: () => 'This page changed meanwhile. Try again.',
  unwatchable: url => watchProblem(url) || 'This page cannot be watched.',
  full: () =>
    `At most ${WATCH_LIMIT} pages can be watched. Stop watching one ` +
    'first.',
  notInOrder: () =>
    'Danbooru does not list this page newest first, so it cannot be ' +
    'watched.',
  unnamed: () =>
    'Danbooru gave no name for this artist, so its posts cannot be ' +
    'watched.',
};

/**
 * @param err What turning a watch on or off threw.
 * @return What to tell the user: a request to Danbooru that failed
 *     (getRows: an HTTP error, an answer that is not a list, no answer at
 *     all) is not a storage error.
 */
function describeWatchError(err: unknown): string {
  const {message = '', name = ''} = (err || {}) as {
    message?: unknown;
    name?: unknown;
  };
  const text = String(message);
  if (/^HTTP [0-9]+$/.test(text)) {
    return `Danbooru could not be asked (${text}). Try again later.`;
  }
  if (text === 'unexpected response' || name === 'TypeError') {
    return 'Danbooru could not be asked. Try again later.';
  }
  return describeError(err);
}

/**
 * The watch switch of a list row: turns watching on (asking Danbooru
 * first, startWatching) or off, says how it went, and has every view of
 * the list re-read it.
 * @param user
 * @param page
 */
export async function toggleWatch(
  user: User,
  page: ActiveRecord,
): Promise<void> {
  try {
    if (isWatched(page)) {
      if (await unwatchPage(user.id, page.id)) showToast('No longer watched.');
    } else {
      const outcome = await startWatching(user, page);
      showToast(START_MESSAGES[outcome](page.url), {
        error: outcome !== 'watching',
      });
    }
  } catch (err) {
    console.error(LOG_PREFIX, err);
    showToast(describeWatchError(err), {error: true});
  }
  notifyPagesChanged();
}

/**
 * Artist names from the tag memo cache, for the addresses of new posts
 * of watched artist pages (no request: the checks fill the cache).
 * @param userId
 * @return Empty when the cache cannot be read.
 */
export async function cachedArtistNames(
  userId: User['id'],
): Promise<Map<number, string>> {
  try {
    return (await readTagCache(userId, Date.now())).artists;
  } catch (err) {
    console.warn(LOG_PREFIX, 'artist names unavailable', err);
    return new Map();
  }
}

/**
 * The address of only a watched page's new items (newItemsUrl): after
 * the last item seen here.
 * @param url The page's stored address.
 * @param watch Its stored state.
 * @param artists Artist names by id (cachedArtistNames).
 * @return Null when it has no new items, or for an artist page whose
 *     name is not known.
 */
export function newItemsHref(
  url: string,
  watch: WatchState | undefined,
  artists: ReadonlyMap<number, string>,
): SanitizedUrl | null {
  if (!hasNewItems(watch)) return null;
  const artist = artistIdOf(url);
  const search = watchedSearchUrl(
    url,
    artist === null ? undefined : artists.get(artist),
  );
  return search && newItemsUrl(search, watch!.seenId!);
}

/**
 * Opening only the new items reads them: the last seen becomes the newest
 * the last check found (markWatchSeen; no request).
 * @param user
 * @param page The page, at its stored address.
 * @param options `leaving`: this tab is about to leave the page, so
 *     nothing on it needs to show the change.
 */
export async function markNewItemsSeen(
  user: User,
  page: Located,
  {leaving = false}: {leaving?: boolean} = {},
): Promise<void> {
  try {
    if ((await markWatchSeen(user.id, page)) && !leaving) {
      notifyPagesChanged();
    }
  } catch (err) {
    console.warn(LOG_PREFIX, 'new items not marked seen', err);
  }
}

/**
 * @param event A click or an auxclick.
 * @return Whether it is a plain left click, which follows the link in
 *     this tab.
 */
export function isPlainClick(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/**
 * The NEW link's click: a plain click waits for the page to be read
 * before it leaves, so the leaving cannot cut the write short; a click
 * that opens another tab (a modifier, the middle button) reads it and
 * lets the browser go on.
 * @param user
 * @param page
 */
export function followNewItems(
  user: User,
  page: Located,
): (event: MouseEvent) => void {
  return event => {
    if (event.defaultPrevented) return;
    const link = event.currentTarget as HTMLAnchorElement;
    if (isPlainClick(event) && event.type === 'click') {
      event.preventDefault();
      void markNewItemsSeen(user, page, {leaving: true}).then(() =>
        location.assign(link.href),
      );
    } else if (event.button === 0 || event.button === 1) {
      void markNewItemsSeen(user, page);
    }
  };
}
