import {describe, expect, it} from 'vitest';

import {classifyResponse, isTransient} from '../../src/lookup/response';
import type {FetchResult} from '../../src/lookup/response';

/** A response with a JSON body. */
function json(status: number, body: unknown): FetchResult {
  return {kind: 'response', status, text: JSON.stringify(body)};
}

const ORIGINAL = 'https://i.pximg.net/img-original/img/2024/01/02/03/04/05';

describe('classifyResponse', () => {
  it('reads the posts of a page, by artwork', () => {
    const outcome = classifyResponse(
      json(200, [
        {
          id: 12,
          pixiv_id: 111,
          source: `${ORIGINAL}/111_p1.png`,
          is_deleted: false,
          is_banned: false,
          tag_string_meta: 'highres has_bad_revision',
          rating: 's',
          score: 7,
        },
        {
          id: 11,
          pixiv_id: 222,
          source: 'https://www.pixiv.net/artworks/222',
          is_deleted: true,
          is_banned: true,
          tag_string_meta: '',
        },
        {
          id: 10,
          pixiv_id: 333,
          source:
            'https://i.pximg.net/img-zip-ugoira/img/2024/01/02/03/04/05/333_ugoira1920x1080.zip',
          is_deleted: false,
          is_banned: false,
          tag_string_meta: 'ugoira',
        },
      ]),
    );
    expect(outcome).toEqual({
      kind: 'posts',
      page: {
        count: 3,
        lowestId: 10,
        found: [
          {
            artworkId: '111',
            post: {
              id: 12,
              page: 1,
              date: '2024/01/02/03/04/05',
              ugoira: false,
              deleted: false,
              banned: false,
              badRevision: true,
              rating: 's',
              score: 7,
            },
          },
          {
            // A source that is the artwork's page names no page or date.
            artworkId: '222',
            post: {
              id: 11,
              page: null,
              date: null,
              ugoira: false,
              deleted: true,
              banned: true,
              badRevision: false,
              rating: null,
              score: null,
            },
          },
          {
            artworkId: '333',
            post: {
              id: 10,
              page: null,
              date: '2024/01/02/03/04/05',
              ugoira: true,
              deleted: false,
              banned: false,
              badRevision: false,
              rating: null,
              score: null,
            },
          },
        ],
      },
    });
  });

  it('counts posts it cannot read, so that paging goes on', () => {
    const outcome = classifyResponse(
      json(200, [
        {id: 5, pixiv_id: null, source: 'https://example.com/a.png'},
        {id: 4, pixiv_id: 111, source: 42},
        'nonsense',
      ]),
    );
    expect(outcome).toEqual({
      kind: 'posts',
      page: {count: 3, lowestId: 4, found: []},
    });
  });

  it('reads an empty page', () => {
    expect(classifyResponse(json(200, []))).toEqual({
      kind: 'posts',
      page: {count: 0, lowestId: null, found: []},
    });
  });

  it.each([
    // A maintenance page served with 200.
    {
      name: 'a 200 that is not a list',
      result: {kind: 'response', status: 200, text: '<html>down</html>'},
      reason: 'bad-response',
      retryNow: false,
    },
    {
      name: 'a 200 with a JSON object',
      result: json(200, {success: false, message: 'Downbooru'}),
      reason: 'bad-response',
      retryNow: false,
    },
    {
      name: 'a network error',
      result: {kind: 'network'},
      reason: 'network',
      retryNow: true,
    },
    {
      name: 'a timeout',
      result: {kind: 'timeout'},
      reason: 'timeout',
      retryNow: true,
    },
    {
      name: '503',
      result: {kind: 'response', status: 503, text: 'Service Unavailable'},
      reason: 'server',
      retryNow: true,
    },
    {
      name: '500 with JSON',
      result: json(500, {success: false, error: 'ActiveRecord::QueryCanceled'}),
      reason: 'server',
      retryNow: true,
    },
    {
      // Danbooru itself sends neither for a search: Cloudflare or a
      // firewall does.
      name: '403',
      result: {
        kind: 'response',
        status: 403,
        text: '<html>Just a moment</html>',
      },
      reason: 'blocked',
      retryNow: false,
    },
    {
      name: '401',
      result: {kind: 'response', status: 401, text: ''},
      reason: 'blocked',
      retryNow: false,
    },
    {
      name: '429',
      result: {kind: 'response', status: 429, text: ''},
      reason: 'rate-limited',
      retryNow: false,
    },
    {
      name: 'the search-term limit',
      result: json(422, {
        success: false,
        error: 'PostQuery::TagLimitError',
        message: 'You cannot search for more than 2 tags at a time.',
      }),
      reason: 'tag-limit',
      retryNow: false,
    },
    {
      name: 'another 4xx',
      result: json(404, {
        success: false,
        error: 'ActionController::RoutingError',
      }),
      reason: 'client',
      retryNow: false,
    },
  ] as const)('fails on $name', ({result, reason, retryNow}) => {
    expect(classifyResponse(result)).toEqual({
      kind: 'failure',
      reason,
      retryNow,
    });
  });
});

describe('isTransient', () => {
  it('names the failures that are tried again later', () => {
    expect(isTransient('network')).toBe(true);
    expect(isTransient('timeout')).toBe(true);
    expect(isTransient('server')).toBe(true);
    expect(isTransient('bad-response')).toBe(true);
    expect(isTransient('blocked')).toBe(false);
    expect(isTransient('rate-limited')).toBe(false);
    expect(isTransient('client')).toBe(false);
    expect(isTransient('tag-limit')).toBe(false);
    expect(isTransient('too-many-posts')).toBe(false);
  });
});
