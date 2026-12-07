/**
 * @fileoverview A stand-in for GitHub's Gist API, ported from
 * AkaringoP/Danbooru-Personal-Favorite-Pages (test/fake-github.mjs), where
 * it follows GitHub as that project's spike found it on the site:
 * - secret Gists made, read, written and deleted with the token only;
 * - a Gist says whose it is (`owner`), whether it is `public`, and, when
 *   read by its id, what it is a fork of (`fork_of`) and who wrote each
 *   version (`history`), as GitHub's REST description has them
 *   (`base-gist` for the list, `gist-simple` for one Gist);
 * - a file's content in an answer stops at 900 KiB (921,600 characters,
 *   `truncated`), and its raw_url on gist.githubusercontent.com gives it
 *   whole without the token;
 * - If-None-Match answers 304 when nothing changed; If-Match on a PATCH is
 *   a 400, whatever the ETag;
 * - the list comes 100 at a time (`per_page`, `page`) with a Link header
 *   while more follow;
 * - GET /user names the account, with the headers `userHeaders` holds (a
 *   classic token's `X-OAuth-Scopes`, an expiry);
 * - the device flow on github.com: a code, then each poll takes the
 *   next of `polls` ('pending', 'slow_down', 'denied', 'expired', or
 *   'token' when they run out), answered 200 as GitHub does.
 */

export const TOKEN = 'gho_testtoken';
export const TRUNCATE_AT = 921600;
const API = 'https://api.github.com';
const RAW = 'https://gist.githubusercontent.com';
const SITE = 'https://github.com';
export const OWNER = 'tester';
/** The account's id, as GET /user and every Gist's `owner` give it. */
export const OWNER_ID = 7;
/** Another GitHub account, for Gists the user forked. */
export const STRANGER = {login: 'stranger', id: 99};
export const USER_CODE = 'WDJB-MJHT';
const DEVICE_CODE = 'device-code-1';

/** @return {!Object} A JSON answer. */
const json = (status, body, headers = {}) => ({status, body, headers});

/** Each answer's ETag, as GitHub gives it (weak). */
const etagOf = (gist) => `W/"${gist.id}-${gist.revision}"`;

export class FakeGitHub {
  constructor() {
    /** @type {!Map<string, !Object>} */
    this.gists = new Map();
    this.next = 1;
    this.clock = Date.parse('2026-12-01T00:00:00Z');
    /** Answers given in place of the next requests, in order. */
    this.failures = [];
    /** Every request, as the harness recorded it. */
    this.seen = [];
    /** Headers on GET /user. */
    this.userHeaders = {};
    /** The device flow's answers to come, one per poll. */
    this.polls = [];
    /** The forms posted to the device flow, in order. */
    this.forms = [];
    this.handle = this.handle.bind(this);
  }

  /** @return {string} The next ISO time; each call is a second later. */
  tick() {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  /**
   * Adds a Gist as if made earlier (another device, another app).
   * @param {{description?: string, files: !Object<string, string>,
   *     isPublic?: boolean, forkOf?: !Object, authors?: !Array<?Object>}}
   *     spec `forkOf`: the Gist it was forked from (the user's fork of
   *     it). `authors`: who wrote its versions (the user alone unless
   *     given; a fork keeps its original's).
   * @return {string} Its id.
   */
  seed({description = '', files, isPublic = false, forkOf = null,
    authors = [{login: OWNER, id: OWNER_ID}]}) {
    const id = `g${this.next++}`;
    const time = this.tick();
    this.gists.set(id, {id, description, public: isPublic, created_at: time,
      updated_at: time, revision: 1, files: new Map(Object.entries(files)),
      forkOf, authors});
    return id;
  }

  /**
   * The next request gets this answer instead.
   * @param {number} status
   * @param {!Object<string, string>=} headers
   * @param {*=} body
   */
  failNext(status, headers = {}, body = {message: 'Failure'}) {
    this.failures.push(json(status, body, headers));
  }

  /** @return {!Object} A Gist as the API shows it. */
  view(gist, withContent) {
    const files = {};
    for (const [name, text] of gist.files) {
      const truncated = text.length > TRUNCATE_AT;
      files[name] = {
        filename: name,
        size: text.length,
        raw_url: `${RAW}/${OWNER}/${gist.id}/raw/r${gist.revision}/${name}`,
        ...(withContent ? {truncated,
          content: truncated ? text.slice(0, TRUNCATE_AT) : text} : {}),
      };
    }
    return {id: gist.id, description: gist.description, public: gist.public,
      created_at: gist.created_at, updated_at: gist.updated_at, files,
      owner: {login: OWNER, id: OWNER_ID},
      // Only a Gist read by its id says these.
      ...(withContent ? {fork_of: gist.forkOf,
        history: gist.authors.map((user, i) => ({user, version: `v${i}`}))} :
        {})};
  }

  /**
   * @param {!Object} request What the harness recorded.
   * @return {!Object} The answer.
   */
  handle(request) {
    this.seen.push(request);
    if (this.failures.length) return this.failures.shift();
    const url = new URL(request.url);
    if (url.origin === RAW) return this.raw(url);
    if (url.origin === SITE) return this.deviceFlow(url, request);
    if (url.origin !== API) return json(404, {message: 'Not Found'});
    if (request.headers.Authorization !== `Bearer ${TOKEN}`) {
      return json(401, {message: 'Bad credentials'});
    }
    const body = request.data ? JSON.parse(request.data) : undefined;
    const path = url.pathname;
    if (path === '/user' && request.method === 'GET') {
      return json(200, {login: OWNER, id: OWNER_ID}, this.userHeaders);
    }
    if (path === '/gists' && request.method === 'POST') {
      const id = this.seed({description: body.description,
        files: Object.fromEntries(Object.entries(body.files)
            .map(([name, file]) => [name, file.content]))});
      const gist = this.gists.get(id);
      gist.public = body.public;
      return json(201, this.view(gist, true), {ETag: etagOf(gist)});
    }
    if (path === '/gists' && request.method === 'GET') {
      const perPage = Number(url.searchParams.get('per_page') ?? 30);
      const page = Number(url.searchParams.get('page') ?? 1);
      // Newest first, as GitHub lists them.
      const all = [...this.gists.values()].reverse();
      const slice = all.slice((page - 1) * perPage, page * perPage);
      const more = page * perPage < all.length;
      return json(200, slice.map((gist) => this.view(gist, false)), more ?
        {Link: `<${API}/gists?per_page=${perPage}&page=${page + 1}>; ` +
          'rel="next"'} : {});
    }
    const match = /^\/gists\/([^/]+)$/.exec(path);
    const gist = match && this.gists.get(decodeURIComponent(match[1]));
    if (!gist) return json(404, {message: 'Not Found'});
    if (request.method === 'GET') {
      if (request.headers['If-None-Match'] === etagOf(gist)) {
        return {status: 304, headers: {ETag: etagOf(gist)}};
      }
      return json(200, this.view(gist, true), {ETag: etagOf(gist)});
    }
    if (request.method === 'PATCH') {
      if (request.headers['If-Match']) {
        return json(400, {message: 'Bad Request'});
      }
      for (const [name, file] of Object.entries(body.files ?? {})) {
        if (file === null) gist.files.delete(name);
        else gist.files.set(name, file.content);
      }
      gist.revision++;
      gist.updated_at = this.tick();
      return json(200, this.view(gist, true), {ETag: etagOf(gist)});
    }
    if (request.method === 'DELETE') {
      this.gists.delete(gist.id);
      return {status: 204};
    }
    return json(404, {message: 'Not Found'});
  }

  /** github.com's device flow: form posts answered as JSON. */
  deviceFlow(url, request) {
    if (request.method !== 'POST' ||
      request.headers.Accept !== 'application/json') {
      return {status: 404, body: 'Not Found'};
    }
    const form = Object.fromEntries(new URLSearchParams(request.data ?? ''));
    this.forms.push({path: url.pathname, form});
    if (form.client_id !== 'Ov23libXEmxRQb2KWlj5') {
      return json(200, {error: 'incorrect_client_credentials'});
    }
    if (url.pathname === '/login/device/code') {
      return json(200, {device_code: DEVICE_CODE, user_code: USER_CODE,
        verification_uri: `${SITE}/login/device`, expires_in: 899,
        interval: 5});
    }
    if (url.pathname === '/login/oauth/access_token') {
      if (form.device_code !== DEVICE_CODE || form.grant_type !==
        'urn:ietf:params:oauth:grant-type:device_code') {
        return json(200, {error: 'bad_verification_code'});
      }
      const next = this.polls.shift() ?? 'token';
      if (next === 'token') {
        return json(200, {access_token: TOKEN, token_type: 'bearer',
          scope: 'gist'});
      }
      const error = {pending: 'authorization_pending',
        slow_down: 'slow_down', denied: 'access_denied',
        expired: 'expired_token'}[next];
      return json(200, next === 'slow_down' ? {error, interval: 10} :
        {error});
    }
    return {status: 404, body: 'Not Found'};
  }

  /** A raw file: any revision's address gives the file as it is now. */
  raw(url) {
    const [, , id, , , name] = url.pathname.split('/');
    const text = this.gists.get(id)?.files.get(name);
    return text === undefined ? {status: 404, body: '404: Not Found'} :
      {status: 200, body: text};
  }
}

/**
 * GM_xmlhttpRequest over a handler such as FakeGitHub's `handle`: the
 * request as the script made it goes to `handle`, and its answer comes
 * back as the manager gives one.
 * @param {function(!Object): ?Object} handle An answer, or null for none
 *     (onerror). An answer may name a `finalUrl`.
 * @return {function(!Object)}
 */
export function gmRequestOver(handle) {
  return (details) => {
    Promise.resolve().then(() => {
      const answer = handle(details);
      if (!answer) {
        details.onerror?.({});
        return;
      }
      const headers = Object.entries(answer.headers ?? {})
          .map(([name, value]) => `${name}: ${value}`).join('\r\n');
      details.onload?.({
        status: answer.status,
        responseText: answer.body === undefined ? '' :
          typeof answer.body === 'string' ? answer.body :
          JSON.stringify(answer.body),
        responseHeaders: headers,
        finalUrl: answer.finalUrl ?? details.url,
      });
    });
  };
}
