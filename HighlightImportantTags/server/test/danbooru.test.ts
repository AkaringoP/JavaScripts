import {describe, expect, it} from 'vitest';
import {VERSION, danbooruClient} from '../src/danbooru';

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
      `HighlightImportantTags/${VERSION}; user #701499`,
    );
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(VERSION).not.toBe('0.1.0');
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
    expect(await status(429)).toEqual({ok: false, reason: 'unavailable'});
    const thrown = client(() => {
      throw new TypeError('network');
    }).api;
    expect(await thrown.getUser(1)).toEqual({ok: false, reason: 'unavailable'});
  });

  it('treats an answer of the wrong shape as Danbooru being unavailable', async () => {
    const answer = (body: unknown) => client(() => Response.json(body)).api;
    const unavailable = {ok: false, reason: 'unavailable'};
    expect(await answer({id: 1, uploader_id: 2}).getPost(1)).toEqual(
      unavailable,
    );
    expect(
      await answer({id: 1, uploader_id: '2', tag_string: 'a'}).getPost(1),
    ).toEqual(unavailable);
    const user = {id: 1, created_at: '2020-01-01T00:00:00Z', is_banned: false};
    expect(await answer(user).getUser(1)).toEqual({ok: true, value: user});
    expect(await answer({...user, created_at: 'soon'}).getUser(1)).toEqual(
      unavailable,
    );
    expect(
      await answer({id: 1, created_at: user.created_at}).getUser(1),
    ).toEqual(unavailable);
    const dmail = {
      id: 5,
      owner_id: 1,
      from_id: 1,
      to_id: 1,
      body: 'x',
      created_at: '2026-12-01T00:00:00Z',
    };
    expect(await answer(dmail).getDmail(5, 'k')).toEqual({
      ok: true,
      value: dmail,
    });
    expect(await answer({...dmail, body: null}).getDmail(5, 'k')).toEqual(
      unavailable,
    );
    expect(await client(() => new Response('<html>')).api.getUser(1)).toEqual(
      unavailable,
    );
  });
});
