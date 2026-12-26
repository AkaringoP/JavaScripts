import {describe, expect, it} from 'vitest';

import type {Judgement} from '../../src/judge';
import type {Entry} from '../../src/lookup/lookup';
import type {PostSummary} from '../../src/lookup/response';
import {
  artworkUrl,
  fixedAction,
  pageOriginal,
  uploadUrl,
} from '../../src/upload';

const BASE = 'https://danbooru.donmai.us/';
const DATE = '2024/05/06/07/08/09';

/** The parameters of an address on Danbooru. */
function paramsOf(address: string): Record<string, string> {
  const url = new URL(address);
  expect(`${url.origin}/`).toBe(BASE);
  expect(url.pathname).toBe('/uploads/new');
  return Object.fromEntries(url.searchParams);
}

describe('uploadUrl', () => {
  it('uploads a page by its picture, with the artwork as the referrer', () => {
    const picture = `https://i.pximg.net/img-master/img/${DATE}/123_p2_master1200.jpg`;
    expect(paramsOf(uploadUrl(BASE, '123', picture))).toEqual({
      url: picture,
      ref: 'https://www.pixiv.net/artworks/123',
    });
  });

  it('takes a small picture of the page as well: Danbooru finds the original', () => {
    const picture = `https://i.pximg.net/c/100x100/img-master/img/${DATE}/123_p3_master1200.jpg`;
    expect(paramsOf(uploadUrl(BASE, '123', picture))['url']).toBe(picture);
  });

  it.each(
    [
      ['no picture', null],
      ['a placeholder', 'data:image/png;base64,AAAA'],
      ['a blob', 'blob:https://www.pixiv.net/1234'],
      [
        'a ugoira',
        `https://i.pximg.net/img-master/img/${DATE}/123_master1200.jpg`,
      ],
      [
        "another artwork's picture",
        `https://i.pximg.net/img-master/img/${DATE}/999_p0_master1200.jpg`,
      ],
      [
        'a picture that names no page',
        `https://i.pximg.net/c/250x250_80_a2/custom-thumb/img/${DATE}/123_custom1200.jpg`,
      ],
      [
        'a picture without a date',
        'https://i.pximg.net/img01/img/name/123_p0.jpg',
      ],
      [
        'a profile image',
        `https://i.pximg.net/user-profile/img/${DATE}/1_abc.jpg`,
      ],
    ].map(([what, picture]) => ({what, picture: picture ?? null})),
  )('uploads the whole artwork for $what', ({picture}) => {
    expect(paramsOf(uploadUrl(BASE, '123', picture))).toEqual({
      url: 'https://www.pixiv.net/artworks/123',
    });
  });

  it('names the artwork page as Danbooru takes it', () => {
    expect(artworkUrl('123')).toBe('https://www.pixiv.net/artworks/123');
  });
});

/** A post of the artwork. */
function post(id: number): PostSummary {
  return {
    id,
    page: 0,
    date: DATE,
    ugoira: false,
    deleted: false,
    banned: false,
    badRevision: false,
    rating: null,
    score: null,
  };
}

/** An answered entry. */
function done(posts: readonly PostSummary[]): Entry {
  return {
    state: 'done',
    posts,
    complete: true,
    checkedAt: 1,
    tries: 0,
    reason: null,
    small: false,
    remembered: false,
  };
}

/** A judgement of the whole artwork. */
function judged(
  verdict: Judgement['verdict'],
  postId: number | null = null,
): Judgement {
  return {verdict, label: verdict, postId, rechecking: false};
}

describe('pageOriginal', () => {
  const SAMPLE = `https://i.pximg.net/img-master/img/${DATE}/123_p2_master1200.jpg`;
  const ORIGINAL = `https://i.pximg.net/img-original/img/${DATE}/123_p2.png`;

  it('takes the original pixiv gives a page, which spares Danbooru the search', () => {
    expect(pageOriginal(SAMPLE, ORIGINAL)).toBe(ORIGINAL);
  });

  it('takes it for the small picture of a page not shown yet as well', () => {
    const small = `https://i.pximg.net/c/100x100/img-master/img/${DATE}/123_p2_master1200.jpg`;
    expect(pageOriginal(small, ORIGINAL)).toBe(ORIGINAL);
  });

  it.each([
    ['none', null],
    ['an empty one', ''],
    ['a sample', SAMPLE],
    [
      'a cropped original',
      `https://i.pximg.net/c/ic0:400:1280/img-original/img/${DATE}/123_p2.png`,
    ],
    ['another page', `https://i.pximg.net/img-original/img/${DATE}/123_p3.png`],
    [
      'another artwork',
      `https://i.pximg.net/img-original/img/${DATE}/124_p2.png`,
    ],
    [
      'another revision',
      'https://i.pximg.net/img-original/img/2025/01/01/00/00/00/123_p2.png',
    ],
    [
      'a ugoira frame',
      `https://i.pximg.net/img-original/img/${DATE}/123_ugoira0.jpg`,
    ],
    [
      'another host',
      'https://example.com/img-original/img/2024/05/06/07/08/09/123_p2.png',
    ],
  ] as const)(
    'keeps the picture shown when the original is %s',
    (...[, original]) => {
      expect(pageOriginal(SAMPLE, original)).toBe(SAMPLE);
    },
  );
});

describe('fixedAction', () => {
  const PICTURE = `https://i.pximg.net/img-original/img/${DATE}/123_p1.png`;

  it('opens the post of a work found once', () => {
    expect(
      fixedAction(BASE, '123', done([post(5)]), judged('found', 5), null, null),
    ).toEqual({
      kind: 'open',
      url: `${BASE}posts/5`,
    });
  });

  it('searches the posts of a work found more than once', () => {
    const action = fixedAction(
      BASE,
      '123',
      done([post(6), post(5)]),
      judged('found', 5),
      null,
      null,
    );
    expect(action.kind).toBe('open');
    const url = new URL(action.kind === 'open' ? action.url : '');
    expect(url.pathname).toBe('/posts');
    expect(url.searchParams.get('tags')).toBe('pixiv:123 status:any');
  });

  it('opens the post of the page viewed, whatever other pages are posted', () => {
    expect(
      fixedAction(
        BASE,
        '123',
        done([post(6), post(5)]),
        judged('found', 6),
        PICTURE,
        1,
      ),
    ).toEqual({kind: 'open', url: `${BASE}posts/6`});
  });

  it.each(['missing', 'partial', 'revised'] as const)(
    'uploads the picture viewed when it is %s',
    verdict => {
      const action = fixedAction(
        BASE,
        '123',
        done([]),
        judged(verdict),
        PICTURE,
        1,
      );
      expect(action).toEqual({
        kind: 'upload',
        url: uploadUrl(BASE, '123', PICTURE),
      });
      expect(paramsOf(action.kind === 'upload' ? action.url : '')).toEqual({
        url: PICTURE,
        ref: 'https://www.pixiv.net/artworks/123',
      });
    },
  );

  it('uploads the whole work when the picture viewed names no page', () => {
    const ugoira = `https://i.pximg.net/img-original/img/${DATE}/123_ugoira0.jpg`;
    expect(
      fixedAction(BASE, '123', done([]), judged('missing'), ugoira, null),
    ).toEqual({kind: 'upload', url: uploadUrl(BASE, '123', null)});
  });

  it('tries a failed lookup again', () => {
    expect(
      fixedAction(BASE, '123', undefined, judged('failed'), PICTURE, 1),
    ).toEqual({
      kind: 'retry',
    });
  });

  it('waits while the lookup runs', () => {
    expect(
      fixedAction(BASE, '123', undefined, judged('checking'), PICTURE, 1),
    ).toEqual({
      kind: 'wait',
    });
  });
});
