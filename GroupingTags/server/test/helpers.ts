import {env} from 'cloudflare:workers';
import {Caller, IdentityService} from '../src/identity';
import {handle} from '../src/index';

export const NOW = 1_800_000_000;
export const ADMIN = 10;
/** An admin whose token is older than a day. */
export const OLD_ADMIN = 11;
export const BLOCKED = 66;

/** hit-api, for which a token is `user-<id>`. */
export const hit: IdentityService = {
  async check(token: string): Promise<Caller | null> {
    const userId = Number(/^user-(\d+)$/.exec(token)?.[1]);
    if (!userId) return null;
    return {
      userId,
      isAdmin: userId === ADMIN || userId === OLD_ADMIN,
      freshAdmin: userId === ADMIN,
      block: userId === BLOCKED ? {reason: 'spam', expires_at: null} : null,
    };
  },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

export interface Answer {
  status: number;
  body: Body;
}

interface Options {
  user?: number;
  now?: number;
  hit?: IdentityService;
}

async function send(
  method: string,
  path: string,
  body: unknown,
  options: Options,
): Promise<Answer> {
  const headers = new Headers({'Content-Type': 'application/json'});
  if (options.user) headers.set('Authorization', `Bearer user-${options.user}`);
  const request = new Request(`https://api.test${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await handle(request, env, {
    hit: options.hit ?? hit,
    now: () => options.now ?? NOW,
  });
  return {status: res.status, body: await res.json()};
}

export const get = (path: string, options: Options = {}) =>
  send('GET', path, undefined, options);
export const post = (path: string, body: unknown, options: Options = {}) =>
  send('POST', path, body, options);

export function save(
  postId: number,
  base: number,
  groups: object,
  options: Options = {user: 1},
): Promise<Answer> {
  return post(`/v1/posts/${postId}/groups`, {base, groups}, options);
}

/** Puts versions in without the limits: `user` saved `groups` at `at`. */
export async function seed(
  rows: Array<{
    post: number;
    version: number | null;
    user: number;
    cause?: 'save' | 'upload' | 'revert';
    groups?: object;
    at?: number;
  }>,
): Promise<void> {
  await env.DB.batch(
    rows.map(row =>
      env.DB.prepare(
        'INSERT INTO versions (post_id, version, user_id, cause, groups, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).bind(
        row.post,
        row.version,
        row.user,
        row.cause ?? 'save',
        JSON.stringify(row.groups ?? {A: ['x']}),
        row.at ?? NOW,
      ),
    ),
  );
}
