/** What a browser says about itself, as far as the gate needs it. */
export interface BrowserInfo {
  /** navigator.userAgent. */
  readonly userAgent: string;
  /**
   * navigator.userAgentData.mobile, or undefined where the browser has no
   * userAgentData (Firefox, Safari).
   */
  readonly uaDataMobile: boolean | undefined;
}

/**
 * Whether pixiv serves this browser its mobile pages.
 *
 * pixiv decides by the user agent, not by the width of the window: a phone
 * held sideways still gets the mobile pages, and a narrow desktop window
 * still gets the desktop ones. Home and tag search are one responsive app
 * for both, so the markup cannot tell them apart either.
 */
export function isMobileBrowser(info: BrowserInfo): boolean {
  return info.uaDataMobile ?? info.userAgent.includes('Mobi');
}

/**
 * Whether the script runs in this browser: always on a phone, and on a
 * desktop unless the user has switched the desktop pages off.
 */
export function runsHere(info: BrowserInfo, desktopPages: boolean): boolean {
  return isMobileBrowser(info) || desktopPages;
}

/** Reads what the gate needs from the browser. */
export function readBrowserInfo(nav: Navigator): BrowserInfo {
  // userAgentData is not in TypeScript's DOM types.
  const data: unknown = Reflect.get(nav, 'userAgentData');
  const mobile =
    typeof data === 'object' && data !== null && 'mobile' in data
      ? data.mobile
      : undefined;
  return {
    userAgent: nav.userAgent,
    uaDataMobile: typeof mobile === 'boolean' ? mobile : undefined,
  };
}
