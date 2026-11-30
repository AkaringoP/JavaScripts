import type {FetchResult} from './response';

/** How long a request may take. Danbooru answers a slow search with a 500 after about 11 s. */
export const FETCH_TIMEOUT_MS = 15_000;

/** Extra time before the request is given up on if the manager never reports. */
const WATCHDOG_GRACE_MS = 1_000;

/** The part of GM_xmlhttpRequest's options that gmFetch sets. */
export interface XhrDetails {
  readonly url: string;
  readonly method: 'GET';
  readonly timeout: number;
  readonly onload: (response: {
    readonly status: number;
    readonly responseText: string;
  }) => void;
  readonly onerror: () => void;
  readonly ontimeout: () => void;
  readonly onabort: () => void;
}

/** GM_xmlhttpRequest, as far as gmFetch uses it. */
export type XhrFunction = (details: XhrDetails) => {readonly abort: () => void};

/**
 * GETs an address through the userscript manager, which sends Danbooru's
 * cookies and is not bound by the page's origin. Always resolves, once: with
 * the response, or with what went wrong. A manager that never reports is
 * given up on, and the request aborted, a second after the timeout.
 */
export async function gmFetch(
  xhr: XhrFunction,
  url: string,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<FetchResult> {
  return new Promise<FetchResult>(resolve => {
    let settled = false;
    let handle: {readonly abort: () => void} | undefined;
    const watchdog = setTimeout(() => {
      settle({kind: 'timeout'});
      handle?.abort();
    }, timeoutMs + WATCHDOG_GRACE_MS);
    /** Resolves with the first result only. */
    function settle(result: FetchResult): void {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(watchdog);
      resolve(result);
    }
    try {
      handle = xhr({
        url,
        method: 'GET',
        timeout: timeoutMs,
        onload: response => {
          settle({
            kind: 'response',
            status: response.status,
            text: response.responseText,
          });
        },
        onerror: () => {
          settle({kind: 'network'});
        },
        ontimeout: () => {
          settle({kind: 'timeout'});
        },
        onabort: () => {
          settle({kind: 'network'});
        },
      });
    } catch {
      settle({kind: 'network'});
    }
  });
}
