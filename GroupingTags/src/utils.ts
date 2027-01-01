/**
 * Detects if the current page is using a dark theme by checking the body's background color brightness.
 * Calculates luminance using the standard formula: `0.299*R + 0.587*G + 0.114*B`.
 *
 * @returns `true` if the background is dark (brightness < 128), `false` otherwise.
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
    6000,
  );
}

/**
 * Displays a simple toast notification at the bottom of the screen.
 *
 * @param message The message to display.
 * @param type The type of toast ('info' | 'error'). Defaults to 'info'.
 * @param duration Duration in milliseconds. Defaults to 3000ms.
 */
export function showToast(
  message: string,
  type: 'info' | 'error' = 'info',
  duration = 3000,
) {
  const toast = document.createElement('div');
  toast.textContent = message;

  // Basic Styles
  Object.assign(toast.style, {
    position: 'fixed',
    bottom: '20px',
    left: '50%',
    transform: 'translateX(-50%) translateY(20px)',
    backgroundColor: type === 'error' ? '#d32f2f' : '#323232',
    color: '#fff',
    padding: '10px 20px',
    borderRadius: '4px',
    fontSize: '14px',
    boxShadow: '0 2px 5px rgba(0,0,0,0.3)',
    opacity: '0',
    transition: 'transform 0.3s, opacity 0.3s',
    zIndex: '10000',
    pointerEvents: 'none',
  });

  document.body.appendChild(toast);

  // Animate In
  requestAnimationFrame(() => {
    toast.style.opacity = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';
  });

  // Remove after duration
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(-50%) translateY(20px)';
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, duration);
}
