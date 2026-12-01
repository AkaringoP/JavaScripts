/**
 * Danbooru's form for posting one uploaded file (UploadPostComponent in the
 * Danbooru source): its container names the media asset. The page of an
 * upload still being fetched, and that of an upload of several files, has
 * none.
 */
const CONTAINER = '.upload-container[data-media-asset-id]';
/** The form itself, which is the post's. */
export const UPLOAD_FORM = '.upload-form';
/** The post's source in it, which Danbooru fills in from the upload. */
const SOURCE = '#post_source';

/** The file a page of Danbooru is about to post. */
export interface UploadPage {
  /** The media asset's number. */
  readonly assetId: string;
  /** The source the post would get. */
  readonly source: string;
}

/** Reads the upload form of a page; null where the page has none. */
export function readUploadPage(page: Document): UploadPage | null {
  const container = page.querySelector(CONTAINER);
  const assetId = container?.getAttribute('data-media-asset-id') ?? '';
  if (container === null || !/^\d+$/.test(assetId)) {
    return null;
  }
  const source = container.querySelector(SOURCE);
  return {
    assetId,
    source: source instanceof HTMLInputElement ? source.value : '',
  };
}
