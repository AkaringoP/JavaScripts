// Requests to GitHub for sync (feature E, E.2). Danbooru's CSP allows only
// same-origin requests, so they go through the manager's
// GM_xmlhttpRequest (@connect in vite.config.ts). The token goes in the
// Authorization header to api.github.com only, and never into an error,
// a log or a message.
import {GM_xmlhttpRequest} from '$';
import {GITHUB_API, GITHUB_API_VERSION, GITHUB_TIMEOUT_MS} from '../../config';

/** What a request to GitHub can run into, and what to do about it. */
export type GitHubFailure =
  /** No answer (offline, timed out, blocked). Try again later. */
  | 'network'
  /** The token is wrong or was revoked (401). Connect again. */
  | 'auth'
  /** The token lacks a permission (403); `permission` names it. */
  | 'permission'
  /** Too many requests; `retryAt` says when to try again. */
  | 'rate'
  /** The Gist is not there (404): deleted, or not this token's. */
  | 'missing'
  /** GitHub refused what was sent (422 and other 4xx). */
  | 'invalid'
  /** GitHub's own trouble (5xx). Try again later. */
  | 'server';

/** A failed request to GitHub. Its message holds nothing secret. */
export class GitHubError extends Error {
  /**
   * @param failure
   * @param status The HTTP status; 0 for no answer.
   * @param detail GitHub's own message, when it gave one.
   * @param extra `retryAt` (ms since the epoch) for 'rate', `permission`
   *     for 'permission' when GitHub named it.
   */
  constructor(
    readonly failure: GitHubFailure,
    readonly status: number,
    detail = '',
    readonly extra: {retryAt?: number; permission?: string} = {},
  ) {
    super(
      `GitHub ${failure}${status ? ` (${status})` : ''}${detail ? `: ${detail}` : ''}`,
    );
    this.name = 'GitHubError';
  }
}

/**
 * The token and the GitHub account it is (its id, which a renamed login
 * keeps): whose Gists the key and the data may be taken from.
 */
export type GitHubAccess = {token: string; owner: number};

/** An answer from GitHub. */
export type GitHubAnswer = {
  status: number;
  text: string;
  /** Header names in lower case. */
  headers: Map<string, string>;
};

/** @return The raw header block as a map, names in lower case. */
function parseHeaders(block: string): Map<string, string> {
  const headers = new Map<string, string>();
  for (const line of block.split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at > 0) {
      headers.set(
        line.slice(0, at).trim().toLowerCase(),
        line.slice(at + 1).trim(),
      );
    }
  }
  return headers;
}

/** @return Whether two addresses are on one origin. */
function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

/**
 * One request through the manager. Never with the browser's cookies for
 * GitHub (`anonymous`), and reads never from the browser's cache: GitHub
 * lets an answer be kept 60 s, and Firefox for Android gave a read right
 * after a write from before it (E.0). Never along a redirect: none of
 * these addresses redirects, and one that did would take the token's
 * header with it (final review R17). A manager that follows one anyway
 * gives the address it ended at, and an answer from another host counts
 * as none.
 * @param method
 * @param url
 * @param headers
 * @param body
 * @return The answer, whatever its status; throws GitHubError 'network'
 *     when there is none.
 */
export function request(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<GitHubAnswer> {
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method,
      url,
      headers: {'Cache-Control': 'no-cache', ...headers},
      data: body,
      anonymous: true,
      nocache: true,
      redirect: 'error',
      timeout: GITHUB_TIMEOUT_MS,
      onload: response => {
        if (response.finalUrl && !sameOrigin(response.finalUrl, url)) {
          reject(new GitHubError('network', 0, 'redirected'));
          return;
        }
        resolve({
          status: response.status,
          text: response.responseText ?? '',
          headers: parseHeaders(response.responseHeaders ?? ''),
        });
      },
      onerror: () => reject(new GitHubError('network', 0)),
      ontimeout: () => reject(new GitHubError('network', 0, 'timed out')),
      onabort: () => reject(new GitHubError('network', 0, 'aborted')),
    });
  });
}

/** GitHub's token formats (ghp_, gho_, ghu_, ghs_, ghr_, github_pat_). */
const TOKEN_PATTERN = /\b(?:gh[oprsu]_|github_pat_)\w+/g;

/**
 * @return GitHub's message in an error answer, if any, with anything
 *     shaped like a token masked.
 */
function messageOf(answer: GitHubAnswer): string {
  try {
    const body = JSON.parse(answer.text) as {message?: unknown};
    return typeof body.message === 'string'
      ? body.message.slice(0, 200).replace(TOKEN_PATTERN, '[token]')
      : '';
  } catch {
    return '';
  }
}

/**
 * @param answer A answer with a status of 300 or more.
 * @param now
 * @return What it means (GitHub's REST docs, "Rate limits" and
 *     "Troubleshooting"): a 403 or 429 with no requests left or a
 *     Retry-After is a rate limit; any other 403 is a missing permission,
 *     which a fine-grained token's answer names in
 *     X-Accepted-GitHub-Permissions.
 */
export function failureOf(answer: GitHubAnswer, now = Date.now()): GitHubError {
  const {status, headers} = answer;
  const detail = messageOf(answer);
  if (status === 403 || status === 429) {
    const retryAfter = Number(headers.get('retry-after'));
    if (retryAfter > 0) {
      return new GitHubError('rate', status, detail, {
        retryAt: now + retryAfter * 1000,
      });
    }
    if (headers.get('x-ratelimit-remaining') === '0') {
      const reset = Number(headers.get('x-ratelimit-reset'));
      return new GitHubError('rate', status, detail, {
        retryAt: reset > 0 ? reset * 1000 : now + 60_000,
      });
    }
    // A secondary rate limit may come as a 403 that says so in its
    // message alone; GitHub asks for a minute's wait then (its REST
    // documentation, "Rate limits"; pre-release check P16).
    if (status === 429 || /rate limit/i.test(detail)) {
      return new GitHubError('rate', status, detail, {retryAt: now + 60_000});
    }
    const permission = headers.get('x-accepted-github-permissions');
    return new GitHubError(
      'permission',
      status,
      detail,
      permission ? {permission} : {},
    );
  }
  if (status === 401) return new GitHubError('auth', status, detail);
  if (status === 404) return new GitHubError('missing', status, detail);
  if (status >= 500) return new GitHubError('server', status, detail);
  return new GitHubError('invalid', status, detail);
}

/**
 * A request to GitHub's REST API with the token.
 * @param token
 * @param method
 * @param path From the API's root (`/gists/…`).
 * @param body Sent as JSON.
 * @param headers More headers (If-None-Match).
 * @return The answer when its status is below 300, or 304.
 */
export async function callApi(
  token: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<GitHubAnswer> {
  const answer = await request(
    method,
    `${GITHUB_API}${path}`,
    {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
      ...headers,
    },
    body === undefined ? undefined : JSON.stringify(body),
  );
  if (answer.status < 300 || answer.status === 304) return answer;
  throw failureOf(answer);
}

/**
 * @param answer
 * @return Its body as JSON; GitHubError 'invalid' when it is not.
 */
export function jsonOf(answer: GitHubAnswer): unknown {
  try {
    return JSON.parse(answer.text);
  } catch {
    throw new GitHubError('invalid', answer.status, 'not JSON');
  }
}
