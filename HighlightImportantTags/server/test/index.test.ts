import {createScheduledController} from 'cloudflare:test';
import {env} from 'cloudflare:workers';
import {describe, expect, it} from 'vitest';
import worker from '../src/index';
import {addMark} from '../src/store';

function get(path: string): Promise<Response> {
  return worker.fetch(new Request(`https://hit.test${path}`), env);
}

describe('read routes', () => {
  it("returns a post's marks and limits", async () => {
    await addMark(env.DB, {
      post: {id: 7, uploaderId: 1, tags: new Set(['a'])},
      tag: 'a',
      slot: 'community',
      userId: 2,
      now: 100,
    });
    const res = await get('/v1/posts/7');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      post_id: 7,
      tags: [{tag: 'a', slot: 'community', user_id: 2, created_at: 100}],
      limits: {uploader: 3, community: 7},
    });
  });

  it('returns the merged history', async () => {
    const res = await get('/v1/posts/7/history');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('answers 404 for anything else', async () => {
    expect((await get('/v1/posts/abc')).status).toBe(404);
    expect((await get('/')).status).toBe(404);
  });
});

describe('the daily clean-up', () => {
  it('deletes verification attempts older than 30 days', async () => {
    const now = 1_800_000_000;
    await env.DB.batch(
      [now - 40 * 86400, now - 86400].map(at =>
        env.DB.prepare(
          "INSERT INTO auth_events (user_id, outcome, ip_hash, net_hash, created_at) VALUES (1, 'ok', 'h', 'h', ?)",
        ).bind(at),
      ),
    );
    await worker.scheduled(
      createScheduledController({scheduledTime: now * 1000}),
      env,
    );
    const {results} = await env.DB.prepare(
      'SELECT created_at FROM auth_events',
    ).all<{created_at: number}>();
    expect(results).toEqual([{created_at: now - 86400}]);
  });
});
