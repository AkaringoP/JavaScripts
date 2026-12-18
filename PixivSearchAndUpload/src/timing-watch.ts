import type {WatchStore} from './recheck';
import {
  TIMING_WINDOW_MS,
  pageTiming,
  readTimings,
  withForm,
  withPage,
} from './timing';
import type {Timing} from './timing';

/** How often the upload page's requests are read while it waits. */
const READ_MS = 500;
/** The form page: /uploads/<id>, or /uploads/<id>/assets for a work's pages. */
const FORM_PAGE = /^\/uploads\/(\d+)(\/assets)?$/;

/** A time of a timing entry; 0 when the entry or the time is missing. */
function timeOf(entry: PerformanceEntry | undefined, name: string): number {
  const value: unknown =
    entry === undefined ? undefined : Reflect.get(entry, name);
  return typeof value === 'number' ? value : 0;
}

/** The page's own load, as the browser timed it. */
function navigation(): PerformanceEntry | undefined {
  return performance.getEntriesByType('navigation')[0];
}

/**
 * The measuring build, on Danbooru's pages: reads how the upload page and
 * the form went from the browser's timing of their loads and requests, and
 * adds it to the tap that opened them. It sends nothing and changes
 * nothing in the page.
 */
export function watchTimings(store: WatchStore): void {
  const {pathname} = location;
  const origin = performance.timeOrigin;
  const save = (change: (list: Timing[]) => Timing[]): void => {
    const raw = store.read();
    const next = JSON.stringify(change(readTimings(raw)));
    if (next !== raw) {
      store.write(next);
    }
  };
  if (pathname === '/uploads/new') {
    const source = new URL(location.href).searchParams.get('url');
    if (source === null) {
      return;
    }
    // The page checks the upload four times a second: the browser keeps
    // 250 entries unless told otherwise.
    performance.setResourceTimingBufferSize(1_000);
    const read = (): void => {
      const entries = performance.getEntriesByType('resource').map(entry => ({
        name: entry.name,
        startTime: entry.startTime,
        responseEnd: timeOf(entry, 'responseEnd'),
      }));
      const page = pageTiming(
        origin,
        {responseEnd: timeOf(navigation(), 'responseEnd')},
        entries,
      );
      save(list => withPage(list, source, page));
    };
    read();
    const timer = setInterval(read, READ_MS);
    setTimeout(() => {
      clearInterval(timer);
    }, TIMING_WINDOW_MS);
    window.addEventListener('pagehide', read);
    return;
  }
  const match = FORM_PAGE.exec(pathname);
  const uploadId = match?.[1];
  if (uploadId === undefined) {
    return;
  }
  const read = (): void => {
    const loaded = timeOf(navigation(), 'loadEventEnd');
    save(list =>
      withForm(list, uploadId, {
        navAt: origin,
        readyAt: origin + timeOf(navigation(), 'domContentLoadedEventEnd'),
        loadAt: loaded > 0 ? origin + loaded : null,
        assets: match?.[2] !== undefined,
      }),
    );
  };
  read();
  // The load ends after its listeners: read once more after it.
  if (document.readyState === 'complete') {
    setTimeout(read, 0);
  } else {
    window.addEventListener(
      'load',
      () => {
        setTimeout(read, 0);
      },
      {once: true},
    );
  }
}
