import {describe, expect, it} from 'vitest';

import {
  DEFAULT_DANBOORU_URL,
  normalizeDanbooruUrl,
  readSettings,
} from '../../src/settings';

describe('normalizeDanbooruUrl', () => {
  it.each([
    ['https://danbooru.donmai.us', 'https://danbooru.donmai.us/'],
    ['https://danbooru.donmai.us/', 'https://danbooru.donmai.us/'],
    ['  testbooru.donmai.us  ', 'https://testbooru.donmai.us/'],
    ['http://localhost:3000', 'http://localhost:3000/'],
    ['https://example.com/booru//', 'https://example.com/booru/'],
    ['https://example.com/booru?x=1#y', 'https://example.com/booru/'],
  ])('takes %j as %j', (typed, address) => {
    expect(normalizeDanbooruUrl(typed)).toBe(address);
  });

  it.each(
    [
      ['nothing', ''],
      ['blanks', '   '],
      ['not text', 42],
      ['another scheme', 'ftp://danbooru.donmai.us'],
      ['plain http to a host on the net', 'http://danbooru.donmai.us'],
      ['a script', ['javascript', 'alert(1)'].join(':')],
      ['a bare word', 'danbooru'],
      ['a bad host', 'https://exa mple.com'],
    ].map(([what, typed]) => ({what, typed})),
  )('refuses $what', ({typed}) => {
    expect(normalizeDanbooruUrl(typed)).toBeNull();
  });
});

describe('readSettings', () => {
  it('has defaults when nothing is stored', () => {
    expect(readSettings(() => undefined)).toEqual({
      danbooruUrl: DEFAULT_DANBOORU_URL,
      listButtons: true,
      likeRechecks: true,
      desktopPages: true,
    });
  });

  it('reads what was stored', () => {
    const stored: Record<string, unknown> = {
      danbooru: 'https://testbooru.donmai.us/',
      listButtons: false,
      likeRechecks: false,
      desktopPages: false,
    };
    expect(readSettings(key => stored[key])).toEqual({
      danbooruUrl: 'https://testbooru.donmai.us/',
      listButtons: false,
      likeRechecks: false,
      desktopPages: false,
    });
  });

  it('passes over values it cannot use', () => {
    const stored: Record<string, unknown> = {
      danbooru: 'ftp://nope',
      listButtons: 'no',
      likeRechecks: 0,
      desktopPages: 'yes',
    };
    expect(readSettings(key => stored[key])).toEqual({
      danbooruUrl: DEFAULT_DANBOORU_URL,
      listButtons: true,
      likeRechecks: true,
      desktopPages: true,
    });
  });
});

describe('the switch for the desktop pages', () => {
  it.each([undefined, true, 'false', 0, null, {}])(
    'is on for %j: only a stored false turns it off (on by default since 2.0.0)',
    value => {
      expect(
        readSettings(key => (key === 'desktopPages' ? value : undefined))
          .desktopPages,
      ).toBe(true);
    },
  );

  it('is off for a stored false', () => {
    expect(
      readSettings(key => (key === 'desktopPages' ? false : undefined))
        .desktopPages,
    ).toBe(false);
  });
});
