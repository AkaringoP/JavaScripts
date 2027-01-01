import {showToast} from './toast';

/**
 * Whether the page is dark, by the brightness of its background: Danbooru's
 * theme may follow the system, so no attribute of the page says it.
 */
export function detectDarkTheme(): boolean {
  const bg = window.getComputedStyle(document.body).backgroundColor;
  const rgb = bg.match(/\d+/g);

  if (rgb) {
    const r = parseInt(rgb[0]);
    const g = parseInt(rgb[1]);
    const b = parseInt(rgb[2]);
    return (r * 299 + g * 587 + b * 114) / 1000 < 128;
  }
  return false;
}

/** The id of the post the page shows, from its address (`/posts/12345`). */
export function getPostId(): number | null {
  const match = window.location.pathname.match(/^\/posts\/(\d+)/);
  return match ? parseInt(match[1], 10) : null;
}

/** What went wrong, in the browser's words. */
function reasonOf(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  return String(error);
}

let isReadErrorShown = false;

/**
 * Tells the user that the groups could not be read or saved in this browser:
 * without a word, groups that are not there look like groups that never were.
 * A page says once that it could not read them.
 */
export function reportStoreError(action: 'read' | 'save', error: unknown) {
  console.error(`GroupingTags: could not ${action} the groups`, error);
  if (action === 'read') {
    if (isReadErrorShown) return;
    isReadErrorShown = true;
  }
  showToast(
    `Grouping Tags could not ${action} this post's groups: ${reasonOf(error)}`,
    'error',
  );
}
