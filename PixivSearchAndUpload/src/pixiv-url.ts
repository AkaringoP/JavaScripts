// Reading pixiv's addresses the way Danbooru does
// (app/logical/source/url/pixiv.rb in danbooru/danbooru at bbd9f40): a post's
// source is read with the same rules, so a thumbnail and the post made from
// it agree on the artwork, the page and the revision.

/** What an image address on pixiv's image servers names. */
export interface PixivImage {
  /** The artwork's ID. */
  readonly artworkId: string;
  /**
   * The page, from 0. Null for a ugoira and for addresses that name no page
   * (old samples).
   */
  readonly page: number | null;
  /**
   * When this revision of the artwork was uploaded, as written in the
   * address: "YYYY/MM/DD/hh/mm/ss" in Japan time. Null for old addresses,
   * which have a user name in its place.
   */
  readonly date: string | null;
  /** Whether the image belongs to a ugoira: a frame, a sample or the archive. */
  readonly ugoira: boolean;
}

/** Kinds of image whose path holds the date of the revision. */
const DATED_IMAGE_TYPES = new Set([
  'img-original',
  'img-master',
  'img-zip-ugoira',
  'img-inf',
  'custom-thumb',
]);

/** Danbooru's image_url?: the hosts that serve artwork images. */
function isImageHost(host: string): boolean {
  return (
    host === 'i.pximg.net' ||
    host === 'i-f.pximg.net' ||
    /^(?:i|img)\d+\.pixiv\.net$/.test(host)
  );
}

/** Whether the host is pixiv's site, or phixiv's copy of its pages. */
function isPageHost(host: string): boolean {
  return /(?:^|\.)(?:pixiv|phixiv)\.net$/.test(host) && !isImageHost(host);
}

/** The address, or null when it is not one. */
function parseUrl(address: string): URL | null {
  return URL.canParse(address) ? new URL(address) : null;
}

/** The non-empty segments of a path. */
function segmentsOf(url: URL): string[] {
  return url.pathname.split('/').filter(segment => segment !== '');
}

/**
 * What a file name says. Danbooru splits the name, without its extension, at
 * "_": "<id>_p<page>", "<id>-<hash>_p<page>", "<id>_big_p<page>",
 * "<id>_ugoira<frame>", "<id>_master1200" and so on.
 */
function parseFileName(
  basename: string,
): {artworkId: string; page: number | null; ugoiraName: boolean} | null {
  // Danbooru's URL#filename: everything before the last dot, or nothing.
  const name = /^(.*)\./.exec(basename)?.[1];
  if (name === undefined) {
    return null;
  }
  const parts = name.split('_');
  const id = /^(\d+)(?:-[0-9a-f]{32})?$/.exec(parts[0] ?? '')?.[1];
  if (id === undefined) {
    return null;
  }
  const second = parts[1] ?? '';
  const pageMatch =
    /^p(\d+)$/.exec(second) ??
    (second === 'big' && parts.length === 3
      ? /^p(\d+)$/.exec(parts[2] ?? '')
      : null);
  const pageText = pageMatch?.[1];
  return {
    artworkId: id,
    page: pageText === undefined ? null : Number(pageText),
    ugoiraName: second.startsWith('ugoira'),
  };
}

/**
 * Reads an image address on pixiv's image servers. Null when it names no
 * artwork: novel covers, profile images, backgrounds, contest banners,
 * pixiv's own static files, other hosts.
 */
export function parsePixivImage(address: string): PixivImage | null {
  const url = parseUrl(address);
  if (url === null || !isImageHost(url.hostname)) {
    return null;
  }
  const segments = segmentsOf(url);
  const count = segments.length;
  const basename = segments[count - 1] ?? '';
  // ".../<type>/img/<YYYY>/<MM>/<DD>/<hh>/<mm>/<ss>/<file>"
  const type = segments[count - 9] ?? '';
  const date = segments.slice(count - 7, count - 1);
  if (
    DATED_IMAGE_TYPES.has(type) &&
    segments[count - 8] === 'img' &&
    date.length === 6 &&
    date.every(part => /^\d+$/.test(part))
  ) {
    const file = parseFileName(basename);
    if (file === null) {
      return null;
    }
    // Danbooru's ugoira_frame_url?: a sample or original without a page.
    const ugoira =
      type === 'img-zip-ugoira' ||
      file.ugoiraName ||
      ((type === 'img-original' || type === 'img-master') &&
        file.page === null);
    return {
      artworkId: file.artworkId,
      page: ugoira ? null : file.page,
      date: date.join('/'),
      ugoira,
    };
  }
  // Old addresses: ".../img/<user name>/<file>".
  if (segments[count - 3] === 'img') {
    const file = parseFileName(basename);
    return file === null
      ? null
      : {artworkId: file.artworkId, page: file.page, date: null, ugoira: false};
  }
  return null;
}

/**
 * The artwork a page address shows: "/artworks/<id>" (with or without a
 * language), "/i/<id>", "member_illust.php?illust_id=<id>". Null for any
 * other page.
 */
export function parseArtworkPage(address: string): string | null {
  const url = parseUrl(address);
  if (url === null || !isPageHost(url.hostname)) {
    return null;
  }
  const segments = segmentsOf(url);
  const count = segments.length;
  const last = segments[count - 1] ?? '';
  const before = segments[count - 2];
  if (before === 'artworks' && /^\d+$/.test(last)) {
    return last;
  }
  if (count === 2 && before === 'i' && /^\d+$/.test(last)) {
    return last;
  }
  const illustId = url.searchParams.get('illust_id');
  if (
    last === 'member_illust.php' &&
    illustId !== null &&
    /^\d+$/.test(illustId)
  ) {
    return illustId;
  }
  return null;
}
