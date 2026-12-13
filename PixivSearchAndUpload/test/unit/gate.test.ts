import {describe, expect, it} from 'vitest';

import {isMobileBrowser, runsHere} from '../../src/gate';

/** A user agent and whether pixiv serves it the mobile pages. */
interface Case {
  readonly name: string;
  readonly userAgent: string;
  readonly uaDataMobile?: boolean;
  readonly mobile: boolean;
}

const CASES: readonly Case[] = [
  {
    // The phone the DOM captures were made on.
    name: 'Firefox for Android',
    userAgent:
      'Mozilla/5.0 (Android 17; Mobile; rv:160.0) Gecko/160.0 Firefox/160.0',
    mobile: true,
  },
  {
    name: 'Chrome for Android',
    userAgent:
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
    uaDataMobile: true,
    mobile: true,
  },
  {
    name: 'Safari on an iPhone',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
    mobile: true,
  },
  {
    name: 'Firefox on a desktop',
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64; rv:160.0) Gecko/20100101 Firefox/160.0',
    mobile: false,
  },
  {
    name: 'Chrome on a desktop',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    uaDataMobile: false,
    mobile: false,
  },
  {
    // iPadOS asks for desktop sites: its user agent is a Mac's.
    name: 'Safari on an iPad',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
    mobile: false,
  },
  {
    name: 'Firefox on an Android tablet',
    userAgent:
      'Mozilla/5.0 (Android 15; Tablet; rv:160.0) Gecko/160.0 Firefox/160.0',
    mobile: false,
  },
  {
    // A desktop Chrome emulating a phone keeps a desktop user agent only if
    // the user set one by hand; userAgentData is what Chrome itself reports.
    name: 'userAgentData wins over the user agent string',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    uaDataMobile: true,
    mobile: true,
  },
];

describe('isMobileBrowser', () => {
  it.each(CASES)('$name', ({userAgent, uaDataMobile, mobile}) => {
    expect(isMobileBrowser({userAgent, uaDataMobile})).toBe(mobile);
  });
});

describe('runsHere', () => {
  const phone = {
    userAgent:
      'Mozilla/5.0 (Android 17; Mobile; rv:160.0) Gecko/160.0 Firefox/160.0',
    uaDataMobile: undefined,
  };
  const desktop = {
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
    uaDataMobile: false,
  };

  it('runs on a phone, whatever the switch says', () => {
    expect(runsHere(phone, false)).toBe(true);
    expect(runsHere(phone, true)).toBe(true);
  });

  it('runs on a desktop only once the desktop pages are switched on', () => {
    expect(runsHere(desktop, false)).toBe(false);
    expect(runsHere(desktop, true)).toBe(true);
  });
});
