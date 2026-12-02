/**
 * @fileoverview Entry point of the hit-api Worker. Only the read routes for
 * now; the write routes come with authentication (TASK.md, Phase 1).
 */

import {readHistory, readState} from './store';

const POST_ROUTE = /^\/v1\/posts\/(\d{1,10})(\/history)?$/;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {'Content-Type': 'application/json; charset=utf-8'},
  });
}

export default {
  async fetch(request: Request, env: Cloudflare.Env): Promise<Response> {
    const url = new URL(request.url);
    const match = POST_ROUTE.exec(url.pathname);
    if (request.method !== 'GET' || match === null) {
      return json({error: 'not_found', message: 'No such route.'}, 404);
    }
    const postId = Number(match[1]);
    return match[2]
      ? json(await readHistory(env.DB, postId))
      : json(await readState(env.DB, postId));
  },
} satisfies ExportedHandler<Cloudflare.Env>;
