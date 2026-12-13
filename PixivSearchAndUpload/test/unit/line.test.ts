import {describe, expect, it} from 'vitest';

import type {Judgement, Verdict} from '../../src/judge';
import type {PostSummary} from '../../src/lookup/response';
import {
  lineAction,
  lineOf,
  postsCounted,
  searchLinks,
  tipLines,
} from '../../src/paint/line';

/** A judgement of a verdict, with a post to open when given. */
function judgement(
  verdict: Verdict,
  postId: number | null = null,
  rechecking = false,
): Judgement {
  return {verdict, label: `${verdict} label`, postId, rechecking};
}

describe('lineOf', () => {
  it('names the post, as Pixiv Image Searches and Stuff did', () => {
    expect(lineOf(judgement('found', 123), 1)).toBe('post #123');
  });

  it('counts the posts when there are several', () => {
    expect(lineOf(judgement('found', 123), 3)).toBe('(3 sources)');
  });

  it('says when only some pages are posted', () => {
    const partly = {...judgement('partial', 7), pages: {posted: 2, of: 32}};
    expect(lineOf(partly, 1)).toBe('post #7 · 2/32');
    expect(lineOf(partly, 2)).toBe('(2 sources) · 2/32');
    // A page whose posts name no page: it is not known which are posted.
    expect(lineOf(judgement('partial', 7), 1)).toBe('post #7 · some pages');
  });

  it('says when Danbooru has an older version only', () => {
    expect(lineOf(judgement('revised', 9), 1)).toBe('post #9 · older');
    expect(lineOf(judgement('revised', 9), 2)).toBe('(2 sources) · older');
  });

  it.each([
    ['missing', '(no sources)'],
    ['failed', '(error)'],
    ['checking', 'Searching...'],
  ] as const)('words %s as %j', (verdict, text) => {
    expect(lineOf(judgement(verdict), 0)).toBe(text);
  });

  it('keeps the known answer while it is looked up again', () => {
    expect(lineOf(judgement('found', 5, true), 1)).toBe('post #5');
  });

  it('counts the posts when the post to open is not known', () => {
    expect(lineOf(judgement('found'), 1)).toBe('(1 source)');
  });
});

const BASE = 'https://danbooru.donmai.us/';

/** A post of page `page`, rated and scored. */
function post(
  id: number,
  page: number | null,
  more: Partial<PostSummary> = {},
): PostSummary {
  return {
    id,
    page,
    date: null,
    ugoira: false,
    deleted: false,
    banned: false,
    badRevision: false,
    rating: 'g',
    score: 3,
    ...more,
  };
}

describe('postsCounted', () => {
  const posts = [post(1, 0), post(2, 1), post(3, null), post(4, 1)];

  it('counts every post for a whole work', () => {
    expect(postsCounted(posts, null)).toEqual(posts);
  });

  it('counts the posts of the page for a page', () => {
    expect(postsCounted(posts, 1).map(found => found.id)).toEqual([2, 4]);
  });

  it('counts the posts that name no page when none names the page', () => {
    // The judgement of such a page rests on them: "its sources name no
    // page".
    expect(postsCounted(posts, 2).map(found => found.id)).toEqual([3]);
  });

  it('counts nothing for a page no post is of', () => {
    expect(postsCounted([post(1, 0)], 2)).toEqual([]);
  });
});

describe('lineAction', () => {
  it('opens the post when there is one', () => {
    expect(lineAction(BASE, '77', judgement('found', 5), [post(5, 0)])).toEqual(
      {
        kind: 'open',
        url: 'https://danbooru.donmai.us/posts/5',
      },
    );
  });

  it.each(['found', 'partial', 'revised'] as const)(
    'opens a search of the posts when a %s work has several',
    verdict => {
      expect(
        lineAction(BASE, '77', judgement(verdict, 5), [post(5, 0), post(6, 1)]),
      ).toEqual({
        kind: 'open',
        url: 'https://danbooru.donmai.us/posts?tags=pixiv%3A77+status%3Aany',
      });
    },
  );

  it('opens the one post of a work only partly posted', () => {
    expect(
      lineAction(BASE, '77', judgement('partial', 6), [post(6, 1)]),
    ).toEqual({kind: 'open', url: 'https://danbooru.donmai.us/posts/6'});
  });

  it('tries a failed lookup again', () => {
    expect(lineAction(BASE, '77', judgement('failed'), [])).toEqual({
      kind: 'retry',
    });
  });

  it.each(['missing', 'checking'] as const)('does nothing for %s', verdict => {
    expect(lineAction(BASE, '77', judgement(verdict), [])).toEqual({
      kind: 'none',
    });
  });
});

describe('searchLinks', () => {
  it.each([
    [
      'a list thumbnail, square',
      'https://i.pximg.net/c/360x360_70/img-master/img/2024/01/02/03/04/05/77_p0_square1200.jpg',
      'https://i.pximg.net/img-master/img/2024/01/02/03/04/05/77_p0_master1200.jpg',
    ],
    [
      'a custom thumbnail',
      'https://i.pximg.net/c/250x250_80_a2/custom-thumb/img/2024/01/02/03/04/05/77_p0_custom1200.jpg',
      'https://i.pximg.net/img-master/img/2024/01/02/03/04/05/77_p0_master1200.jpg',
    ],
    [
      'an original',
      'https://i.pximg.net/img-original/img/2024/01/02/03/04/05/77_p2.png',
      'https://i.pximg.net/img-original/img/2024/01/02/03/04/05/77_p2.png',
    ],
  ])(
    'searches with the sample of %s, as Pixiv Image Searches and Stuff did',
    (what, picture, searched) => {
      expect(what).not.toBe('');
      expect(searchLinks(BASE, picture)).toEqual({
        iqdb: `https://danbooru.donmai.us/iqdb_queries?url=${encodeURIComponent(searched)}`,
        saucenao: `https://saucenao.com/search.php?db=999&url=${encodeURIComponent(searched)}`,
      });
    },
  );

  it('has none without a picture of pixiv', () => {
    expect(searchLinks(BASE, null)).toBeNull();
    expect(searchLinks(BASE, 'data:image/gif;base64,R0lG')).toBeNull();
  });
});

describe('tipLines', () => {
  const base = 'https://danbooru.donmai.us/';

  it('says the state, then each post with its rating and score', () => {
    expect(
      tipLines(base, judgement('partial', 5), [
        post(5, 0, {rating: 's', score: 12}),
        post(6, 2, {rating: 'e', score: 0, deleted: true}),
      ]),
    ).toEqual([
      {post: null, text: 'partial label'},
      {
        post: {text: 'post #5', url: 'https://danbooru.donmai.us/posts/5'},
        text: 'page 1 · Sensitive · score 12',
      },
      {
        post: {text: 'post #6', url: 'https://danbooru.donmai.us/posts/6'},
        text: 'page 3 · Explicit · score 0 · deleted',
      },
    ]);
  });

  it('links each post on the Danbooru used', () => {
    const [, line] = tipLines(
      'https://testbooru.donmai.us/',
      judgement('found', 5),
      [post(5, 0)],
    );
    expect(line?.post?.url).toBe('https://testbooru.donmai.us/posts/5');
  });

  it('leaves out what a post does not say', () => {
    expect(
      tipLines(base, judgement('found', 5), [
        post(5, null, {rating: null, score: null}),
      ]),
    ).toEqual([
      {post: null, text: 'found label'},
      {
        post: {text: 'post #5', url: 'https://danbooru.donmai.us/posts/5'},
        text: '',
      },
    ]);
  });

  it('lists five posts at most', () => {
    const posts = Array.from(Array(8).keys(), i => post(i + 1, i));
    const lines = tipLines(base, judgement('found', 1), posts);
    expect(lines).toHaveLength(7);
    expect(lines.at(-1)).toEqual({post: null, text: 'and 3 more'});
  });
});
