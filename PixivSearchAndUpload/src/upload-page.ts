import {BLOCKED_AT_CLASS, BLOCKED_CLASS} from './paint/style';

/**
 * Danbooru's form for posting one uploaded file (UploadPostComponent in the
 * Danbooru source): its container names the media asset. The page of an
 * upload still being fetched, and that of an upload of several files, has
 * none.
 */
const CONTAINER = '.upload-container[data-media-asset-id]';
/** The form itself, which is the post's. */
export const UPLOAD_FORM = '.upload-form';
/** What Danbooru says of a file whose very pixels are a post already. */
const IDENTICAL = '.upload-pixel-perfect-duplicate-warning';
/**
 * Where its badges are. A viewer who may not see the picture gets none, only
 * the line under the button.
 */
const BADGES = '.upload-warning-badges';
/** The post's source in it, which Danbooru fills in from the upload. */
const SOURCE = '#post_source';

/** The file a page of Danbooru is about to post. */
export interface UploadPage {
  /** The media asset's number. */
  readonly assetId: string;
  /** The source the post would get. */
  readonly source: string;
  /** Whether a post has the same pixels: a pixel-perfect duplicate. */
  readonly isIdentical: boolean;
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
    isIdentical: container.querySelector(IDENTICAL) !== null,
  };
}

/**
 * Switches the form's Post button off and says why above Danbooru's own
 * badge. Danbooru takes a pixel-perfect duplicate: it refuses only the same
 * file. Its Ctrl+Enter clicks the button, and Enter in a field needs one
 * that is on, so no way is left.
 * @param page The page of an upload form.
 * @param prepare Adds the script's style to the page.
 */
export function blockUpload(page: Document, prepare: () => void): void {
  const button = page.querySelector(`${UPLOAD_FORM} [type="submit"]`);
  if (!(
    button instanceof HTMLInputElement || button instanceof HTMLButtonElement
  )) {
    console.warn('[PDSU] Post button not found, upload not blocked');
    return;
  }
  button.disabled = true;
  const badges = page.querySelector(BADGES);
  if (badges === null) {
    return;
  }
  prepare();
  const reason = page.createElement('div');
  reason.className = BLOCKED_CLASS;
  reason.setAttribute('role', 'alert');
  reason.textContent = 'An identical post already exists.\nUpload is blocked.';
  badges.classList.add(BLOCKED_AT_CLASS);
  badges.append(reason);
}
