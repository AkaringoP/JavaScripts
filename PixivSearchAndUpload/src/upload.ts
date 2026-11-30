import type {Judgement} from './judge';
import type {Entry} from './lookup/lookup';
import {parsePixivImage} from './pixiv-url';

/** The artwork page on pixiv, as Danbooru takes it for a source. */
export function artworkUrl(artworkId: string): string {
  return `https://www.pixiv.net/artworks/${artworkId}`;
}

/**
 * The address that starts an upload on Danbooru.
 *
 * A picture of one page, with its revision's date and page in its address,
 * uploads that page: Danbooru finds the original from it, whatever size it
 * is. Anything else uploads the whole artwork, every page: no picture, a
 * placeholder, a ugoira (its address names no page; its picture would
 * upload one frame as a still), an old address without a date, a picture
 * of another artwork.
 */
export function uploadUrl(
  base: string,
  artworkId: string,
  picture: string | null,
): string {
  const url = new URL('uploads/new', base);
  const named = parsePixivImage(picture ?? '');
  if (
    picture !== null &&
    named?.artworkId === artworkId &&
    named.page !== null &&
    named.date !== null
  ) {
    url.searchParams.set('url', picture);
    url.searchParams.set('ref', artworkUrl(artworkId));
  } else {
    url.searchParams.set('url', artworkUrl(artworkId));
  }
  return url.href;
}

/** What the fixed button of an artwork page does when tapped. */
export type FixedAction =
  | {readonly kind: 'open'; readonly url: string}
  | {readonly kind: 'upload'; readonly url: string}
  | {readonly kind: 'retry'}
  | {readonly kind: 'wait'};

/**
 * What the fixed button does for the artwork shown: opens its post when it
 * is on Danbooru (a search of its posts when there are several), uploads
 * the whole work when it is missing, partly posted or revised, tries a
 * failed lookup again, and waits for one under way.
 */
export function fixedAction(
  base: string,
  artworkId: string,
  entry: Readonly<Entry> | undefined,
  judgement: Judgement,
): FixedAction {
  switch (judgement.verdict) {
    case 'found': {
      const only = entry?.posts.length === 1 ? entry.posts[0] : undefined;
      if (only !== undefined) {
        return {
          kind: 'open',
          url: new URL(`posts/${String(only.id)}`, base).href,
        };
      }
      const url = new URL('posts', base);
      url.searchParams.set('tags', `pixiv:${artworkId} status:any`);
      return {kind: 'open', url: url.href};
    }
    case 'partial':
    case 'revised':
    case 'missing':
      return {kind: 'upload', url: uploadUrl(base, artworkId, null)};
    case 'failed':
      return {kind: 'retry'};
    case 'checking':
      return {kind: 'wait'};
  }
}
