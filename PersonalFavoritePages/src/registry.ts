// State that several parts of the script share, and the hooks that keep
// the page in step (phase 2, T2.4 #6). ES modules cannot assign another
// module's `let`, so what more than one module changes lives in the
// objects below.
import {DEFAULT_SETTINGS, LOG_PREFIX} from './config';
import type {Settings} from './config';

/** Closes an overlay. The popover's takes {leaveHistory}. */
export type OverlayClose = (options?: {leaveHistory?: boolean}) => void;

export const app: {
  /** Settings in effect; replaced once the stored ones have loaded. */
  settings: Settings;
  /** Settles once `settings` holds the stored values (or the defaults). */
  settingsReady: Promise<void>;
} = {
  settings: DEFAULT_SETTINGS,
  settingsReady: Promise.resolve(),
};

export const overlays: {
  /** Tears down the open save dialog or modal. */
  dialogClose: OverlayClose | null;
  /** Tears down the open popover. */
  popoverClose: OverlayClose | null;
} = {
  dialogClose: null,
  popoverClose: null,
};

// Danbooru has no Turbo: every navigation is a full page load, so init()
// runs once per page. Back/forward can restore a page from the bfcache with
// its DOM as it was left; the hooks below re-sync it.

/** UI that shows saved state registers here to be re-read on restore. */
export const stateRefreshers = new Set<() => void>();
/** Transient UI (dialogs, popovers, toasts) registers its close here. */
export const overlayClosers = new Set<() => void>();

export function runAll(callbacks: Set<() => void>): void {
  for (const callback of callbacks) {
    try {
      callback();
    } catch (err) {
      console.error(LOG_PREFIX, err);
    }
  }
}

/**
 * Called when a sync has brought pages in: the list page, and the panel
 * while open, check those never checked (user request, 2026-12-04).
 */
export const syncArrivals = new Set<() => void>();

/** Re-syncs every saved-state indicator after the list changed. */
export function notifyPagesChanged(): void {
  runAll(stateRefreshers);
}
