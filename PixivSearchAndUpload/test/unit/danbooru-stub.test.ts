import {describe, expect, it} from 'vitest';

import {answerDanbooru, pixivPost} from '../e2e/danbooru-stub';
import type {DanbooruData} from '../e2e/danbooru-stub';

const BASE = 'https://danbooru.donmai.us';

/** The IDs of the posts in a /posts.json answer. */
function ids(body: string): number[] {
  const parsed: unknown = JSON.parse(body);
  if (!Array.isArray(parsed)) {
    throw new Error(`not a list of posts: ${body}`);
  }
  return parsed.map((post: unknown) =>
    typeof post === 'object' && post !== null && 'id' in post
      ? Number(post.id)
      : Number.NaN,
  );
}

/** Asks the stub for posts with the given query string. */
function search(
  query: string,
  data: DanbooruData,
): ReturnType<typeof answerDanbooru> {
  return answerDanbooru(`${BASE}/posts.json?${query}`, data);
}

const SITE: DanbooruData = {
  posts: [
    pixivPost(10, 111, 0),
    pixivPost(11, 111, 1),
    pixivPost(12, 222, 0, {is_deleted: true}),
    pixivPost(13, 333, 0),
  ],
};

describe('answerDanbooru: /posts.json', () => {
  it('finds posts by a list of pixiv IDs, newest first', () => {
    const answer = search('tags=status:any+pixiv:111,222&limit=200', SITE);
    expect(answer.status).toBe(200);
    expect(ids(answer.body)).toEqual([12, 11, 10]);
  });

  it('leaves deleted posts out without status:any', () => {
    expect(ids(search('tags=pixiv:111,222', SITE).body)).toEqual([11, 10]);
  });

  it('returns only the fields asked for', () => {
    const answer = search('tags=pixiv:333&only=id,source', SITE);
    expect(JSON.parse(answer.body)).toEqual([
      {
        id: 13,
        source:
          'https://i.pximg.net/img-original/img/2024/01/02/03/04/05/333_p0.png',
      },
    ]);
  });

  it('pages with page=b<id> and caps the limit at 200', () => {
    const many: DanbooruData = {
      posts: Array.from(Array(450).keys(), i => pixivPost(1000 + i, 7, i)),
    };
    const first = ids(search('tags=status:any+pixiv:7&limit=999', many).body);
    expect(first).toHaveLength(200);
    expect(first[0]).toBe(1449);
    const lowest = Math.min(...first);
    const second = ids(
      search(`tags=status:any+pixiv:7&limit=200&page=b${lowest}`, many).body,
    );
    expect(second).toHaveLength(200);
    expect(Math.max(...second)).toBe(lowest - 1);
    const third = ids(
      search(
        `tags=status:any+pixiv:7&limit=200&page=b${Math.min(...second)}`,
        many,
      ).body,
    );
    expect(third).toHaveLength(50);
  });

  it('matches nothing when the list is longer than Danbooru allows', () => {
    const list = Array.from(Array(1001).keys(), i => 111 + i).join(',');
    expect(ids(search(`tags=status:any+pixiv:${list}`, SITE).body)).toEqual([]);
  });

  it('does not count status: and pixiv: against the search-term limit', () => {
    expect(search('tags=status:any+pixiv:111', SITE).status).toBe(200);
    const tooMany = search('tags=status:any+pixiv:111+1girl+solo+smile', SITE);
    expect(tooMany.status).toBe(422);
    expect(JSON.parse(tooMany.body)).toMatchObject({
      success: false,
      error: 'PostQuery::TagLimitError',
    });
  });
});

describe('answerDanbooru: other paths', () => {
  it('answers /profile.json as logged out by default', () => {
    const answer = answerDanbooru(`${BASE}/profile.json`, SITE);
    expect(JSON.parse(answer.body)).toMatchObject({id: null, level: 0});
  });

  it('answers 404 elsewhere', () => {
    expect(answerDanbooru(`${BASE}/nothing.json`, SITE).status).toBe(404);
  });
});
