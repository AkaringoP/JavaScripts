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
      desktopPages: false,
    });
  });

  it('reads what was stored', () => {
    const stored: Record<string, unknown> = {
      danbooru: 'https://testbooru.donmai.us/',
      listButtons: false,
      likeRechecks: false,
      desktopPages: true,
    };
    expect(readSettings(key => stored[key])).toEqual({
      danbooruUrl: 'https://testbooru.donmai.us/',
      listButtons: false,
      likeRechecks: false,
      desktopPages: true,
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
      desktopPages: false,
    });
  });
});

describe('the switch for the desktop pages', () => {
  it.each([undefined, 'true', 1, null, {}])(
    'stays off for %j: only a stored true turns it on',
    value => {
      expect(
        readSettings(key => (key === 'desktopPages' ? value : undefined))
          .desktopPages,
      ).toBe(false);
    },
  );
});
