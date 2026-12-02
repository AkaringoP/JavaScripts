import {describe, expect, it} from 'vitest';
import {danbooruClient} from '../src/danbooru';

function client(
  respond: (url: string, init?: RequestInit) => Response | Promise<Response>,
) {
  const seen: Array<{url: string; init?: RequestInit}> = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({url: String(input), init});
    return respond(String(input), init);
  }) as typeof fetch;
  return {api: danbooruClient(fetchFn, 701499), seen};
}

describe('danbooruClient', () => {
  it('asks for only the fields it needs, with its user agent', async () => {
    const {api, seen} = client(() =>
      Response.json({id: 1, uploader_id: 2, tag_string: 'a b'}),
    );
    expect(await api.getPost(1)).toEqual({
      ok: true,
      value: {id: 1, uploader_id: 2, tag_string: 'a b'},
    });
    expect(seen[0].url).toBe(
      'https://danbooru.donmai.us/posts/1.json?only=id,uploader_id,tag_string',
    );
    expect(new Headers(seen[0].init?.headers).get('User-Agent')).toBe(
      'HighlightImportantTags/0.1.0; user #701499',
    );
  });

  it('escapes the DMail key', async () => {
    const {api, seen} = client(() => Response.json({}));
    await api.getDmail(5, 'a+b/c==');
    expect(seen[0].url).toContain('/dmails/5.json?key=a%2Bb%2Fc%3D%3D&');
  });

  it('tells a missing record from a refusal and from Danbooru being unreachable', async () => {
    const status = (s: number, headers = {}) =>
      client(() => new Response('', {status: s, headers})).api.getUser(1);
    expect(await status(404)).toEqual({ok: false, reason: 'not_found'});
    expect(await status(403)).toEqual({ok: false, reason: 'forbidden'});
    expect(await status(403, {'cf-mitigated': 'challenge'})).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    expect(await status(502)).toEqual({ok: false, reason: 'unavailable'});
    const thrown = client(() => {
      throw new TypeError('network');
    }).api;
    expect(await thrown.getUser(1)).toEqual({ok: false, reason: 'unavailable'});
  });
});
