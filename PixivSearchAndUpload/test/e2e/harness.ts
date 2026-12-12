// Runs the built userscript in a browser, as a userscript manager would on
// www.pixiv.net: Playwright Chromium, a page served by the test, stand-ins
// for the GM_* functions, and every request the script makes answered by
// the scenario.
import {existsSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {chromium} from 'playwright-core';
import type {Browser, BrowserContextOptions, Page} from 'playwright-core';

/** The bundle "npm run bundle" writes. */
const BUNDLE = fileURLToPath(
  new URL('../../PixivSearchAndUpload.user.js', import.meta.url),
);

/** The browser installed in the cloud environment, when there. */
const PREINSTALLED_CHROMIUM = '/opt/pw-browsers/chromium';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAC' +
    'hwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** A browser to run scenarios as. */
export interface Profile {
  readonly name: string;
  readonly context: BrowserContextOptions;
  /**
   * Firefox and Safari have no navigator.userAgentData. Chromium, which runs
   * the scenarios, does, so it is taken away for their profiles.
   */
  readonly hideUaData: boolean;
}

/** The phone the DOM captures were made on. */
export const FIREFOX_PHONE: Profile = {
  name: 'Firefox for Android',
  context: {
    viewport: {width: 378, height: 675},
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
    userAgent:
      'Mozilla/5.0 (Android 17; Mobile; rv:160.0) Gecko/160.0 Firefox/160.0',
  },
  hideUaData: true,
};

/** A phone whose browser has userAgentData. */
export const CHROME_PHONE: Profile = {
  name: 'Chrome for Android',
  context: {
    viewport: {width: 412, height: 915},
    deviceScaleFactor: 2.625,
    hasTouch: true,
    isMobile: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  },
  hideUaData: false,
};

/** A desktop browser without userAgentData. */
export const FIREFOX_DESKTOP: Profile = {
  name: 'Firefox on a desktop',
  context: {
    viewport: {width: 1280, height: 800},
    hasTouch: false,
    isMobile: false,
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64; rv:160.0) Gecko/20100101 Firefox/160.0',
  },
  hideUaData: true,
};

/** A desktop browser with userAgentData. */
export const CHROME_DESKTOP: Profile = {
  name: 'Chrome on a desktop',
  context: {
    viewport: {width: 1280, height: 800},
    hasTouch: false,
    isMobile: false,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  },
  hideUaData: false,
};

/**
 * The desktop the PC captures were made on (P0, 2026-12-11): Chrome on
 * Windows, a window of 1920x911 at scale 1, a mouse.
 */
export const CHROME_PC: Profile = {
  name: 'Chrome on Windows, as captured',
  context: {
    viewport: {width: 1920, height: 911},
    deviceScaleFactor: 1,
    hasTouch: false,
    isMobile: false,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  },
  hideUaData: false,
};

/** A request the userscript made through GM_xmlhttpRequest. */
export interface StubRequest {
  readonly url: string;
  readonly method: string;
}

/** What a scenario lets a request end in. */
export type StubReply =
  | {readonly kind: 'reply'; readonly status: number; readonly body: string}
  | {readonly kind: 'error'}
  | {readonly kind: 'timeout'};

/** Decides how a request ends, at once or when a scenario lets it. */
export type Responder = (
  request: StubRequest,
) => StubReply | Promise<StubReply>;

/** What the stand-ins keep in the page for scenarios to read. */
export interface PageState {
  /** DOM mutation records since the page loaded. */
  mutations: number;
  /** Addresses passed to GM_openInTab. */
  readonly opened: string[];
  /** For each of them, whether the tab was to open in front. */
  readonly openedInFront: boolean[];
  /**
   * The menu's labels, in order. An entry registered again with the same
   * id is replaced in place, as Tampermonkey does.
   */
  readonly menu: string[];
  /** The values of GM_setValue. Kept across a reload, as a manager does. */
  readonly store: Record<string, unknown>;
  /** Chooses a menu entry by its label, as a tap on it does. */
  readonly choose: (label: string) => void;
}

declare global {
  /** What installStandIns() adds to the page's window. */
  interface Window {
    pdsuTest: PageState;
    pdsuRequest: (url: string, method: string) => Promise<StubReply>;
  }
}

/** How to open a page. */
export interface OpenOptions {
  /** The site. "https://www.pixiv.net" when left out. */
  readonly origin?: string;
  /** The path on the site. "/" when left out. */
  readonly path?: string;
  /** FIREFOX_PHONE when left out. */
  readonly profile?: Profile;
  /** The page's <body> content. An empty React-style root when left out. */
  readonly body?: string;
  /** Answers the script's requests. Every request fails when left out. */
  readonly responder?: Responder;
  /**
   * Installs Playwright's clock before the page loads: time runs as usual
   * until a scenario moves it on with page.clock.
   */
  readonly clock?: boolean;
  /** What the manager's storage holds at first. Empty when left out. */
  readonly store?: Readonly<Record<string, unknown>>;
}

/** An open page and what was seen in it. */
export interface Session {
  readonly page: Page;
  /** Uncaught errors and console.error lines. */
  readonly errors: string[];
  /** Other console lines. */
  readonly logs: string[];
  /** The requests made through GM_xmlhttpRequest. */
  readonly requests: StubRequest[];
  /** Closes the page and its browser context. */
  readonly close: () => Promise<void>;
}

/** Starts the browser the scenarios run in. */
export async function launch(): Promise<Browser> {
  const fromEnv = process.env['PDSU_CHROMIUM'];
  if (fromEnv !== undefined && fromEnv !== '') {
    return chromium.launch({executablePath: fromEnv});
  }
  if (existsSync(PREINSTALLED_CHROMIUM)) {
    return chromium.launch({executablePath: PREINSTALLED_CHROMIUM});
  }
  // The browser of "npx playwright-core install chromium".
  return chromium.launch();
}

/**
 * Runs in the page before any of its scripts: the GM_* stand-ins and the
 * state scenarios read. Everything it uses has to be inside it, since only
 * its source text reaches the page.
 */
function installStandIns({
  hideUaData,
  store,
}: {
  readonly hideUaData: boolean;
  readonly store: Readonly<Record<string, unknown>>;
}): void {
  if (hideUaData) {
    Object.defineProperty(Navigator.prototype, 'userAgentData', {
      get: () => undefined,
      configurable: true,
    });
  }
  // The manager's storage outlives the page: a reload finds it in the tab's
  // session storage.
  const kept = sessionStorage.getItem('pdsuStore');
  const commands = new Map<string, {label: string; run: () => void}>();
  const state: PageState = {
    mutations: 0,
    opened: [],
    openedInFront: [],
    menu: [],
    store:
      kept === null
        ? {...store}
        : // Written below from the same object.
          // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
          (JSON.parse(kept) as Record<string, unknown>),
    choose: label => {
      [...commands.values()].find(command => command.label === label)?.run();
    },
  };
  window.pdsuTest = state;
  new MutationObserver(records => {
    state.mutations += records.length;
  }).observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    characterData: true,
  });

  /** The part of GM_xmlhttpRequest's argument the stand-in honours. */
  interface Details {
    readonly url: string;
    readonly method?: string;
    readonly onload?: (response: {
      status: number;
      responseText: string;
    }) => void;
    readonly onerror?: (response: {status: number}) => void;
    readonly ontimeout?: () => void;
  }

  Object.assign(window, {
    GM_info: {scriptHandler: 'Tampermonkey', version: '5.5.0'},
    GM_getValue: (key: string, fallback: unknown): unknown =>
      key in state.store ? state.store[key] : fallback,
    GM_setValue: (key: string, value: unknown): void => {
      state.store[key] = value;
      sessionStorage.setItem('pdsuStore', JSON.stringify(state.store));
    },
    GM_deleteValue: (key: string): void => {
      // The store is a plain dictionary.
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete state.store[key];
    },
    GM_addStyle: (css: string): HTMLStyleElement => {
      const style = document.createElement('style');
      style.textContent = css;
      document.head.append(style);
      return style;
    },
    GM_openInTab: (
      url: string,
      options?: {readonly active?: boolean},
    ): void => {
      state.opened.push(url);
      state.openedInFront.push(options?.active ?? false);
    },
    GM_registerMenuCommand: (
      label: string,
      run: () => void,
      options?: {readonly id?: string},
    ): string => {
      const id = options?.id ?? label;
      commands.set(id, {label, run});
      state.menu.splice(
        0,
        state.menu.length,
        ...[...commands.values()].map(command => command.label),
      );
      return id;
    },
    GM_xmlhttpRequest: (details: Details): {abort: () => void} => {
      let aborted = false;
      void window
        .pdsuRequest(details.url, details.method ?? 'GET')
        .then(reply => {
          if (aborted) {
            return;
          }
          switch (reply.kind) {
            case 'reply':
              details.onload?.({
                status: reply.status,
                responseText: reply.body,
              });
              break;
            case 'error':
              details.onerror?.({status: 0});
              break;
            case 'timeout':
              details.ontimeout?.();
              break;
          }
        });
      return {
        abort: (): void => {
          aborted = true;
        },
      };
    },
  });
}

/** The page pixiv is replaced with. */
function documentHtml(body: string): string {
  return (
    '<!doctype html><html lang="ko"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    // pixiv's style sheets take the body's margin away.
    `<title>pixiv</title></head><body style="margin:0">${body}</body></html>`
  );
}

/**
 * Opens a page of www.pixiv.net, or of the site named. The userscript is
 * not running yet: see runUserscript().
 */
export async function openPixiv(
  browser: Browser,
  options: OpenOptions = {},
): Promise<Session> {
  const profile = options.profile ?? FIREFOX_PHONE;
  const body = options.body ?? '<div id="root"></div>';
  const responder = options.responder ?? ((): StubReply => ({kind: 'error'}));
  const context = await browser.newContext(profile.context);
  const errors: string[] = [];
  const logs: string[] = [];
  const requests: StubRequest[] = [];
  await context.exposeFunction(
    'pdsuRequest',
    async (url: string, method: string): Promise<StubReply> => {
      const request = {url, method};
      requests.push(request);
      return responder(request);
    },
  );
  await context.addInitScript(installStandIns, {
    hideUaData: profile.hideUaData,
    store: options.store ?? {},
  });
  await context.route('**/*', async route => {
    const request = route.request();
    if (request.resourceType() === 'document') {
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: documentHtml(body),
      });
    } else if (request.resourceType() === 'image') {
      await route.fulfill({status: 200, contentType: 'image/png', body: PNG});
    } else {
      await route.fulfill({status: 204, body: ''});
    }
  });
  if (options.clock === true) {
    await context.clock.install();
  }
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  page.on('console', message => {
    (message.type() === 'error' ? errors : logs).push(message.text());
  });
  await page.goto(
    `${options.origin ?? 'https://www.pixiv.net'}${options.path ?? '/'}`,
  );
  return {
    page,
    errors,
    logs,
    requests,
    close: async () => {
      await context.close();
    },
  };
}

/**
 * Runs the built userscript in the page, as a manager does once the page
 * has loaded. It is evaluated, not added as a <script>, so that it changes
 * nothing in the page by itself.
 */
export async function runUserscript(session: Session): Promise<void> {
  await session.page.evaluate(readFileSync(BUNDLE, 'utf8'));
}
