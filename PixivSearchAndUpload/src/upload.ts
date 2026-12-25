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

/**
 * The address to upload a page of a work by: the original pixiv gives the
 * page beside its picture (the touch app's data-big after "See all") when
 * it names the same artwork, page and revision, else the picture shown.
 * Danbooru takes an original as it is; for a sample it tries the original's
 * extensions in turn (jpg, png, gif) until one exists.
 */
export function pageOriginal(shown: string, original: string | null): string {
  const named = parsePixivImage(original ?? '');
  const own = parsePixivImage(shown);
  return original !== null &&
    named !== null &&
    own !== null &&
    !named.ugoira &&
    named.page !== null &&
    named.artworkId === own.artworkId &&
    named.page === own.page &&
    named.date === own.date &&
    new URL(original).pathname.startsWith('/img-original/')
    ? original
    : shown;
}

/** What the round button of the zoom viewer does when tapped. */
export type FixedAction =
  | {readonly kind: 'open'; readonly url: string}
  | {readonly kind: 'upload'; readonly url: string}
  | {readonly kind: 'retry'}
  | {readonly kind: 'wait'};

/**
 * What the round button does for the picture viewed: opens its post when it
 * is on Danbooru, uploads it when it is missing, partly posted or revised,
 * tries a failed lookup again, and waits for one under way.
 *
 * A picture that is one page of a work opens the post of that page. One
 * that stands for the whole work opens its post, or a search of its posts
 * when there are several. What is uploaded follows uploadUrl: the picture
 * when its address names its page, the whole work otherwise.
 *
 * `picture` is the address of the picture viewed, and `page` the page it is
 * of its work, from 0, or null when it stands for the whole work.
 */
export function fixedAction(
  base: string,
  artworkId: string,
  entry: Readonly<Entry> | undefined,
  judgement: Judgement,
  picture: string | null,
  page: number | null,
): FixedAction {
  switch (judgement.verdict) {
    case 'found': {
      const only = entry?.posts.length === 1 ? entry.posts[0]?.id : undefined;
      const one = page === null ? only : (judgement.postId ?? undefined);
      if (one !== undefined) {
        return {kind: 'open', url: new URL(`posts/${String(one)}`, base).href};
      }
      const url = new URL('posts', base);
      url.searchParams.set('tags', `pixiv:${artworkId} status:any`);
      return {kind: 'open', url: url.href};
    }
    case 'partial':
    case 'revised':
    case 'missing':
      return {kind: 'upload', url: uploadUrl(base, artworkId, picture)};
    case 'failed':
      return {kind: 'retry'};
    case 'checking':
      return {kind: 'wait'};
  }
}
