#!/usr/bin/env node
// UploadBountyHelper: builds bounty.json
// Node 20+, ES module, zero npm dependencies (uses built-in fetch).
// Usage: node build-bounty.mjs <output_path>

import { writeFile, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { extractWorks, noteAbout, ownWords } from './notes.mjs';

const TOPIC_ID = 24186;
const APPROVER_LEVEL_THRESHOLD = 37;
const FORUM_LIMIT = 1000;
const USERS_LIMIT = 1000;
const ALIAS_LIMIT = 1000;
const ARTISTS_LIMIT = 1000;
const TAGS_LIMIT = 1000;
// Names asked for in one request: at most this many, and no more than fit the
// address. Danbooru's nginx refuses a request line over 8 KB.
const NAMES_CHUNK_SIZE = 100;
const NAMES_QUERY_MAX_LENGTH = 6000;
const SCHEMA_VERSION = 1;
// The window of `post_count_30d_delta`, counted back from the build.
const POSTS_COUNT_WINDOW_DAYS = 30;
const STATS_FETCH_CONCURRENCY = 5;
const POSTS_PAGE_LIMIT = 200;  // the most /posts.json gives a page
// An artist with more posts than this is not read whole: the statistics then
// come from counts and a related-tag sample.
const STATS_MAX_POSTS = 2000;
const IMPLICATIONS_LIMIT = 1000;
// A narrower work names its series when it holds at least this share of the
// series' posts (Final Fantasy VII for Final Fantasy, but not Fate/Grand Order
// for Fate at 72%).
const SERIES_DESCEND_SHARE = 0.8;
const SERIES_SHOWN = 3;
// The list only grows, but for a name corrected now and then. One that lost
// more than this lost it to answers that were wrong without failing.
const MIN_ARTISTS_KEPT_SHARE = 0.9;
// Anybody may write in the thread, and a wikilink may hold any text: longer
// names than Danbooru allows are dropped, so that a post cannot bloat the file.
const MAX_TAG_NAME_LENGTH = 170;
const MAX_USER_NAME_LENGTH = 50;
const MAX_OTHER_NAME_LENGTH = 100;
const MAX_OTHER_NAMES = 50;
const SOURCE_URL = `https://danbooru.donmai.us/forum_topics/${TOPIC_ID}`;
const API_BASE = 'https://danbooru.donmai.us';
const USER_AGENT = 'UploadBountyHelper-build/0.4 (github.com/AkaringoP/JavaScripts)';

const PIXIV_USER_RE = /pixiv\.net\/(?:en\/)?users\/(\d+)/i;
const PIXIV_USER_RE_G = /pixiv\.net\/(?:en\/)?users\/(\d+)/gi;
// Match `x.com/<handle>` / `twitter.com/<handle>` but not subdomains. The
// boundary `[^.\w]` excludes letters and dots (avoids `hellox.com` and
// `sub.x.com`) while allowing `/` and `:` (the typical scheme separators).
const X_HANDLE_RE = /(?:^|[^.\w])(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})(?:[/?#]|$)/i;
const X_HANDLE_RE_G = /(?:^|[^.\w])(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})(?:[/?#]|$)/gi;
// `x.com/i/user/<numeric>` is an internal redirect form, not a real handle.
const X_INTERNAL_HANDLE = 'i';
const WIKILINK_RE = /\[\[([^\]|]+?)(?:\|[^\]]*)?\]\]/g;
// The group is what was struck out: the completed artists.
const STRIKE_BLOCK_RE = /\[s\]([\s\S]*?)\[\/s\]/gi;

/**
 * Emit a structured single-line JSON log record to stderr.
 * @param {string} level
 * @param {string} msg
 * @param {Object} [meta]
 */
function log(level, msg, meta = {}) {
  process.stderr.write(JSON.stringify({ level, msg, ...meta }) + '\n');
}

/**
 * Single-shot HTTPS GET via system `curl`. Node's built-in fetch (undici) and
 * node:https both get rejected by Danbooru's Cloudflare edge on long query
 * strings (~500+ chars), likely a TLS fingerprint heuristic. curl avoids this
 * and is guaranteed on both `ubuntu-latest` runners and macOS.
 * @param {string} url
 * @return {Promise<{status: number, body: string}>}
 */
function curlGetOnce(url) {
  return new Promise((resolve, reject) => {
    const args = [
      '-sS',
      '-A', USER_AGENT,
      '-H', 'Accept: application/json',
      '-w', '\n%{http_code}',
      '--max-time', '30',
      url,
    ];
    const proc = spawn('curl', args);
    const stdout = [];
    const stderr = [];
    proc.stdout.on('data', c => stdout.push(c));
    proc.stderr.on('data', c => stderr.push(c));
    proc.on('error', reject);
    proc.on('close', code => {
      const err = Buffer.concat(stderr).toString('utf8').trim();
      if (code !== 0) {
        reject(new Error(`curl exit ${code}: ${err || '(no stderr)'}`));
        return;
      }
      const out = Buffer.concat(stdout).toString('utf8');
      const lastNl = out.lastIndexOf('\n');
      const body = lastNl >= 0 ? out.slice(0, lastNl) : '';
      const status = parseInt(lastNl >= 0 ? out.slice(lastNl + 1) : out, 10);
      resolve({ status, body });
    });
  });
}

/**
 * Fetch a JSON resource with 1s/2s/4s exponential backoff on 5xx/429/network
 * errors. 4xx (other than 429) fails fast.
 * @param {string} url
 * @param {{attempt?: number}} [opts]
 * @return {Promise<*>}
 */
// Cloudflare refuses a client after about 180 requests in a minute, whatever
// they ask for. This keeps to 150.
const REQUEST_GAP_MS = 400;
let nextRequestAt = 0;

/** Waits for the turn of the next request. */
async function takeTurn() {
  const at = Math.max(Date.now(), nextRequestAt);
  nextRequestAt = at + REQUEST_GAP_MS;
  await new Promise(resolve => setTimeout(resolve, at - Date.now()));
}

async function fetchJson(url, { attempt = 0 } = {}) {
  const MAX_ATTEMPTS = 3;
  const BACKOFF_MS = [1000, 2000, 4000];
  // A refused request is charged as well, so asking again soon only pushes the
  // end of the limit further away.
  const RATE_LIMITED_MS = [10000, 30000];
  try {
    await takeTurn();
    const { status, body } = await curlGetOnce(url);
    if (status >= 200 && status < 300) return JSON.parse(body);
    if (status >= 400 && status < 500 && status !== 429) {
      throw new Error(`HTTP ${status} (fail-fast) for ${url}`);
    }
    throw new Error(`HTTP ${status} for ${url}`);
  } catch (err) {
    if (attempt >= MAX_ATTEMPTS - 1 || err.message.includes('fail-fast')) {
      throw err;
    }
    const wait = (err.message.startsWith('HTTP 429') ? RATE_LIMITED_MS : BACKOFF_MS)[attempt];
    log('warn', 'retry', {
      url,
      attempt: attempt + 1,
      wait_ms: wait,
      error: err.message,
    });
    await new Promise(r => setTimeout(r, wait));
    return fetchJson(url, { attempt: attempt + 1 });
  }
}

/**
 * Step 1: paginate `forum_posts.json` for `topicId`. Stops when a page is
 * empty or shorter than `FORUM_LIMIT`. An answer of another form ends the
 * build: taken for the last page, it would leave out every post after it.
 * @param {number} topicId
 * @return {Promise<!Array<!Object>>}
 */
async function fetchForumPosts(topicId) {
  const posts = [];
  for (let page = 1; ; page += 1) {
    const url = `${API_BASE}/forum_posts.json?search%5Btopic_id%5D=${topicId}` +
        `&limit=${FORUM_LIMIT}&page=${page}`;
    const batch = await fetchJson(url);
    if (!Array.isArray(batch)) throw new Error('forum_posts.json returned non-array');
    if (batch.length === 0) break;
    posts.push(...batch);
    if (batch.length < FORUM_LIMIT) break;
  }
  return posts;
}

/**
 * Step 2: users by id. A row without the documented fields is dropped.
 * @param {!Array<number>} ids
 * @return {Promise<!Map<number, !Object>>}
 */
async function fetchUsers(ids) {
  if (ids.length === 0) return new Map();
  const url = `${API_BASE}/users.json?search%5Bid%5D=${ids.join(',')}` +
      `&only=id,name,level,level_string&limit=${USERS_LIMIT}`;
  const users = await fetchJson(url);
  if (!Array.isArray(users)) throw new Error('users.json returned non-array');
  let dropped = 0;
  const map = new Map();
  for (const u of users) {
    if (!u || typeof u.id !== 'number' ||
        typeof u.name !== 'string' || u.name.length === 0 ||
        u.name.length > MAX_USER_NAME_LENGTH ||
        typeof u.level !== 'number' || typeof u.level_string !== 'string') {
      dropped += 1;
      continue;
    }
    map.set(u.id, u);
  }
  if (dropped > 0) log('warn', 'users.json shape rejects', { dropped });
  return map;
}

/**
 * Step 2: keep the posts whose creator is at the threshold level or above.
 * @param {!Array<!Object>} posts
 * @param {!Map<number, !Object>} userMap
 * @param {number} threshold
 * @return {!Array<!Object>}
 */
function filterApproverPlus(posts, userMap, threshold) {
  return posts.filter(p => {
    const u = userMap.get(p.creator_id);
    return u && u.level >= threshold;
  });
}

/** Normalize a wikilink target to Danbooru tag form. */
function normalizeName(raw) {
  return raw.trim().toLowerCase().replace(/\s+/g, '_');
}

/**
 * Strip `[quote]` blocks, then split remaining text into active (outside any
 * `[s]...[/s]`) and completed (inner of each strike block) buckets. A quote
 * repeats somebody else's recommendation, so its content is discarded.
 * @param {string|null|undefined} body
 * @return {{active: string, completed: string}}
 */
function preprocessBody(body) {
  if (!body) return { active: '', completed: '' };
  const strikeChunks = [];
  const active = ownWords(body).replace(STRIKE_BLOCK_RE, (_, inner) => {
    strikeChunks.push(inner);
    return '';
  });
  return { active, completed: strikeChunks.join('\n') };
}

/**
 * Step 3: the normalized wikilink targets, in source order.
 * @param {string} cleanedBody
 * @return {!Array<string>}
 */
function extractWikilinks(cleanedBody) {
  const out = [];
  for (const m of cleanedBody.matchAll(WIKILINK_RE)) {
    const name = normalizeName(m[1]);
    if (name && name.length <= MAX_TAG_NAME_LENGTH) out.push(name);
  }
  return out;
}

/**
 * Step 3, without wikilinks: the Pixiv user and X profile URLs in the text,
 * in one form. Internal `x.com/i/user/<id>` redirects are
 * skipped (they have no usable handle).
 * @param {string} cleanedBody
 * @return {!Array<string>}
 */
function extractExtUrls(cleanedBody) {
  const urls = new Set();
  for (const m of cleanedBody.matchAll(PIXIV_USER_RE_G)) {
    urls.add(`https://www.pixiv.net/users/${m[1]}`);
  }
  for (const m of cleanedBody.matchAll(X_HANDLE_RE_G)) {
    const handle = m[1].toLowerCase();
    if (handle !== X_INTERNAL_HANDLE) urls.add(`https://x.com/${handle}`);
  }
  return [...urls];
}

/**
 * The artists of a Pixiv or X URL, possibly none. A failed lookup ends the
 * build: taken for "none", it would drop the artist from the list.
 * @param {string} url
 * @return {Promise<!Array<string>>}
 */
async function lookupArtistsByUrl(url) {
  const apiUrl = `${API_BASE}/artists.json?search%5Burl_matches%5D=` +
      `${encodeURIComponent(url)}&only=name&limit=5`;
  const recs = await fetchJson(apiUrl);
  if (!Array.isArray(recs)) throw new Error('artists.json returned non-array');
  return recs.map(r => r.name).filter(Boolean).map(normalizeName);
}

/**
 * Step 3: for each Approver+ post, gather artist names from both
 * the active body and any `[s]...[/s]` strike content. Wikilinks are preferred
 * when present in the active bucket; ext-URL fallback runs only when active
 * wikilinks are absent (a post with both means the wikilink). The completed
 * bucket has no fallback: a strike-out is a cleanup, not a recommendation.
 * @param {!Array<!Object>} approverPosts
 * @return {Promise<!Array<{post: !Object, activeNames: !Array<string>, completedNames: !Array<string>}>>}
 */
async function extractArtistMentions(approverPosts) {
  const result = [];
  let fallbackPosts = 0;
  let fallbackHits = 0;
  for (const post of approverPosts) {
    const { active, completed } = preprocessBody(post.body);
    let activeNames = extractWikilinks(active);
    const completedNames = extractWikilinks(completed);
    if (activeNames.length === 0) {
      const urls = extractExtUrls(active);
      if (urls.length > 0) {
        fallbackPosts += 1;
        const collected = [];
        for (const url of urls) {
          const matched = await lookupArtistsByUrl(url);
          collected.push(...matched);
        }
        activeNames = [...new Set(collected)];
        if (activeNames.length > 0) fallbackHits += 1;
      }
    }
    result.push({ post, activeNames, completedNames });
  }
  log('info', 'ext-url fallback summary', {
    fallback_posts: fallbackPosts,
    fallback_hits: fallbackHits,
  });
  return result;
}

/**
 * The names as query strings of one request each, under `key`.
 * @param {!Array<string>} names
 * @param {string} key The parameter, e.g. `search[name_array][]`.
 * @return {!Array<string>}
 */
function nameQueries(names, key) {
  const prefix = `${encodeURIComponent(key)}=`;
  const queries = [];
  let parts = [];
  let length = 0;
  for (const name of names) {
    const part = prefix + encodeURIComponent(name);
    if (parts.length === NAMES_CHUNK_SIZE ||
        (parts.length && length + part.length + 1 > NAMES_QUERY_MAX_LENGTH)) {
      queries.push(parts.join('&'));
      parts = [];
      length = 0;
    }
    parts.push(part);
    length += part.length + 1;
  }
  if (parts.length) queries.push(parts.join('&'));
  return queries;
}

/**
 * Step 3: the active aliases among the names, as antecedent to consequent.
 * @param {!Array<string>} names
 * @return {Promise<!Map<string, string>>}
 */
async function resolveAliases(names) {
  const aliasMap = new Map();
  for (const params of nameQueries(names, 'search[antecedent_name_array][]')) {
    const url = `${API_BASE}/tag_aliases.json?${params}` +
        `&search%5Bstatus%5D=active&only=antecedent_name,consequent_name` +
        `&limit=${ALIAS_LIMIT}`;
    const aliases = await fetchJson(url);
    if (!Array.isArray(aliases)) throw new Error('tag_aliases.json returned non-array');
    for (const a of aliases) {
      if (!a || typeof a.antecedent_name !== 'string' ||
          typeof a.consequent_name !== 'string') continue;
      if (a.antecedent_name.length > MAX_TAG_NAME_LENGTH ||
          a.consequent_name.length > MAX_TAG_NAME_LENGTH) continue;
      aliasMap.set(a.antecedent_name, a.consequent_name);
    }
  }
  return aliasMap;
}

/**
 * Step 3: one entry an artist, under the name its aliases lead to, with the
 * earliest post that mentions it and whether any mention is not struck out.
 * @param {!Array<{post: !Object, activeNames: !Array<string>, completedNames: !Array<string>}>} postsWithNames
 * @param {!Map<number, !Object>} userMap
 * @param {!Map<string, string>} aliasMap
 * @return {!Map<string, {post_ids: !Set<number>, approvers: !Map<number, string>, aliased_from: !Set<string>, earliest_created_at: ?number, has_active: boolean}>}
 */
function buildArtistMap(postsWithNames, userMap, aliasMap) {
  const artistMap = new Map();
  for (const { post, activeNames, completedNames } of postsWithNames) {
    const u = userMap.get(post.creator_id);
    if (!u) continue;
    const createdMs = post.created_at ? new Date(post.created_at).getTime() : null;
    const tagged = [];
    for (const n of activeNames) tagged.push({ raw: n, active: true });
    for (const n of completedNames) tagged.push({ raw: n, active: false });
    for (const { raw: rawName, active } of tagged) {
      const canonical = aliasMap.get(rawName) ?? rawName;
      if (!artistMap.has(canonical)) {
        artistMap.set(canonical, {
          post_ids: new Set(),
          approvers: new Map(),
          aliased_from: new Set(),
          earliest_created_at: null,
          has_active: false,
        });
      }
      const entry = artistMap.get(canonical);
      entry.post_ids.add(post.id);
      entry.approvers.set(u.id, u.name);
      if (rawName !== canonical) entry.aliased_from.add(rawName);
      if (active) entry.has_active = true;
      if (createdMs !== null && Number.isFinite(createdMs) &&
          (entry.earliest_created_at === null || createdMs < entry.earliest_created_at)) {
        entry.earliest_created_at = createdMs;
      }
    }
  }
  return artistMap;
}

/**
 * Resolve a single collision by picking the alphabetically smaller canonical
 * tag, so that the same one wins in every run.
 */
function pickCanonicalWinner(prev, current) {
  return prev < current ? prev : current;
}

/**
 * Artist entries by name, many names a request: `/artists.json` allows one
 * request a second, so one for each of the thread's hundreds of names loses
 * most of them to HTTP 429. A request that fails ends the build. The list of
 * the last build stays, where leaving names out would look like a shorter
 * thread.
 * @param {!Array<string>} names
 * @return {Promise<!Map<string, !Array<!Object>>>}
 */
async function fetchArtistRecords(names) {
  const byName = new Map();
  for (const params of nameQueries(names, 'search[name_array][]')) {
    const records = await fetchJson(
        `${API_BASE}/artists.json?${params}` +
        `&only=name,other_names,urls&limit=${ARTISTS_LIMIT}`);
    if (!Array.isArray(records)) throw new Error('artists.json returned non-array');
    for (const rec of records) {
      if (typeof rec?.name !== 'string') continue;
      if (!byName.has(rec.name)) byName.set(rec.name, []);
      byName.get(rec.name).push(rec);
    }
  }
  return byName;
}

/**
 * Step 4: keep the names that are artists (a wikilink may lead to any tag) and
 * add their other names, Pixiv ids and X handles. The names are gone through
 * in sorted order, so that a handle two artists share goes to the same one in
 * every run.
 * @param {!Map<string, !Object>} artistMap
 * @return {Promise<{enriched: !Map, byPixiv: !Map, byX: !Map}>}
 */
async function enrichWithUrls(artistMap) {
  const enriched = new Map();
  const byPixiv = new Map();
  const byX = new Map();
  const tags = [...artistMap.keys()].sort();

  const recordsByTag = await fetchArtistRecords(tags);

  for (const tag of tags) {
    const artistRecords = recordsByTag.get(tag);
    if (!Array.isArray(artistRecords) || artistRecords.length === 0) {
      // Not an artist: a copyright, a character, a general tag.
      continue;
    }
    const pixivIds = new Set();
    const xHandles = new Set();
    const otherNames = new Set();
    for (const rec of artistRecords) {
      for (const name of Array.isArray(rec.other_names) ? rec.other_names : []) {
        if (typeof name === 'string' && name &&
            name.length <= MAX_OTHER_NAME_LENGTH) otherNames.add(name);
      }
      const urls = Array.isArray(rec.urls) ? rec.urls : [];
      for (const urlObj of urls) {
        const u = typeof urlObj === 'string' ? urlObj : urlObj && urlObj.url;
        if (typeof u !== 'string' || !u) continue;
        const pm = u.match(PIXIV_USER_RE);
        if (pm) pixivIds.add(pm[1]);
        const xm = u.match(X_HANDLE_RE);
        if (xm) {
          const handle = xm[1].toLowerCase();
          if (handle !== X_INTERNAL_HANDLE) xHandles.add(handle);
        }
      }
    }
    const entry = artistMap.get(tag);
    enriched.set(tag, {
      post_ids: [...entry.post_ids].sort((a, b) => a - b),
      approvers: [...entry.approvers.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, name]) => name),
      aliased_from: [...entry.aliased_from].sort(),
      other_names: [...otherNames].sort().slice(0, MAX_OTHER_NAMES),
      pixiv_user_ids: [...pixivIds].sort(),
      x_handles: [...xHandles].sort(),
      registered_at_utc: entry.earliest_created_at !== null
          ? new Date(entry.earliest_created_at).toISOString()
          : null,
      completed: !entry.has_active,
    });
    for (const id of pixivIds) {
      const prev = byPixiv.get(id);
      if (prev && prev !== tag) {
        const winner = pickCanonicalWinner(prev, tag);
        log('warn', 'by_pixiv collision', { pixiv_id: id, prev, current: tag, winner });
        byPixiv.set(id, winner);
      } else {
        byPixiv.set(id, tag);
      }
    }
    for (const h of xHandles) {
      const prev = byX.get(h);
      if (prev && prev !== tag) {
        const winner = pickCanonicalWinner(prev, tag);
        log('warn', 'by_x collision', { handle: h, prev, current: tag, winner });
        byX.set(h, winner);
      } else {
        byX.set(h, tag);
      }
    }
  }
  return { enriched, byPixiv, byX };
}

/**
 * Step 4b: the post count of every artist's tag. A name that is no tag is not
 * in the answer and has no posts.
 * @param {!Array<string>} tags
 * @return {Promise<!Map<string, number>>}
 */
async function fetchPostCounts(tags) {
  const counts = new Map();
  for (const params of nameQueries(tags, 'search[name_array][]')) {
    const url = `${API_BASE}/tags.json?${params}` +
        `&only=name,post_count&limit=${TAGS_LIMIT}`;
    const records = await fetchJson(url);
    if (!Array.isArray(records)) throw new Error('tags.json returned non-array');
    for (const r of records) {
      if (typeof r.name === 'string' && Number.isFinite(r.post_count)) {
        counts.set(r.name, r.post_count);
      }
    }
  }
  return counts;
}

/**
 * Read an artist's posts, newest first, with an id cursor (no page limit).
 * Deleted posts are included: they were uploaded all the same.
 * @param {string} tag
 * @return {Promise<!Array<!Object>>}
 */
async function fetchArtistPosts(tag) {
  const posts = [];
  let cursor = '';
  for (;;) {
    const page = await fetchJson(
        `${API_BASE}/posts.json?tags=${encodeURIComponent(`${tag} status:any`)}` +
        `&limit=${POSTS_PAGE_LIMIT}${cursor}` +
        '&only=id,created_at,uploader_id,approver_id,tag_string_copyright');
    if (!Array.isArray(page)) throw new Error('posts.json returned non-array');
    posts.push(...page);
    if (page.length < POSTS_PAGE_LIMIT) return posts;
    cursor = `&page=b${Math.min(...page.map(p => p.id))}`;
  }
}

/** Most first, then by name, so that equal counts never swap between runs. */
function sortCounts(counts) {
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

/** Posts created at `fromMs` or later. */
const countFrom = (posts, fromMs) =>
  posts.filter(p => new Date(p.created_at).getTime() >= fromMs).length;

/**
 * The statistics of an artist whose posts were all read.
 * `approver_id` is null on an Approver's own upload, which needs no approval,
 * so what an Approver did for an artist is both numbers.
 * @param {!Array<!Object>} posts
 * @param {{approvers: !Map<number, string>, registeredMs: ?number}} entry
 * @return {!Object}
 */
export function computeStats(posts, { approvers, registeredMs }) {
  const works = new Map();
  for (const p of posts) {
    for (const w of String(p.tag_string_copyright ?? '').split(' ')) {
      if (w) works.set(w, (works.get(w) ?? 0) + 1);
    }
  }
  const activity = {};
  for (const [id, name] of [...approvers].sort((a, b) => a[0] - b[0])) {
    activity[name] = {
      approved: posts.filter(p => p.approver_id === id).length,
      uploaded: posts.filter(p => p.uploader_id === id).length,
    };
  }
  return {
    posts: posts.length,
    since: registeredMs === null ? null : countFrom(posts, registeredMs),
    approver_activity: activity,
    works: sortCounts(works),
  };
}

/**
 * An artist's works, each post counted under one name of its series. Danbooru
 * adds a work's series to its posts (`deltarune` implies `utdr_(toby_fox)`),
 * so the plain counts hold the same posts twice. Starts at the works nothing
 * else here contains and goes down while one narrower work holds most of it.
 * @param {!Array<!Array>} works `[tag, count]` pairs.
 * @param {!Map<string, !Set<string>>} parentsOf Direct implications.
 * @return {!Array<!Array>}
 */
export function groupSeries(works, parentsOf) {
  const counts = new Map(works);
  const parents = tag => [...parentsOf.get(tag) ?? []].filter(p => counts.has(p));
  const series = new Map();
  for (const [root] of works) {
    if (parents(root).length > 0) continue;
    let name = root;
    for (;;) {
      const child = works.find(([w, n]) =>
        parents(w).includes(name) && n >= SERIES_DESCEND_SHARE * counts.get(name));
      if (!child) break;
      name = child[0];
    }
    series.set(name, counts.get(name));
  }
  return sortCounts(series);
}

/** `/counts/posts.json`; a null count (it timed out) is an error, not 0. */
async function fetchCount(query) {
  const r = await fetchJson(
      `${API_BASE}/counts/posts.json?tags=${encodeURIComponent(query)}`);
  const n = r?.counts?.posts;
  if (!Number.isFinite(n)) throw new Error(`no count for ${query}`);
  return n;
}

/**
 * The statistics of an artist with too many posts to read them all. `age:` is
 * exact to the second, where `date:` is a day of the viewer's time zone. One
 * request after another: counts are limited to one a second.
 */
async function fetchLargeStats(tag, postCount, { approvers, registeredMs }) {
  const seconds = ms => Math.round((Date.now() - ms) / 1000);
  const since = registeredMs === null ? null :
      await fetchCount(`${tag} age:<${seconds(registeredMs)}s`);
  const related = await fetchJson(
      `${API_BASE}/related_tag.json?query=${encodeURIComponent(tag)}` +
      '&category=copyright&limit=50');
  const works = (related?.related_tags ?? [])
      .map(r => [r.tag?.name, Math.round(r.frequency * postCount)])
      .filter(([name, n]) => typeof name === 'string' && n > 0);
  const activity = {};
  for (const [id, name] of [...approvers].sort((a, b) => a[0] - b[0])) {
    activity[name] = {
      approved: await fetchCount(`${tag} approver:${name}`),
      uploaded: await fetchCount(`${tag} user:${name}`),
    };
  }
  return { posts: postCount, since, approver_activity: activity, works: sortCounts(works) };
}

/**
 * Direct implications of the given works, for {@link groupSeries}. A failure
 * ends the build: without them the series would be wrong, not unknown.
 * @param {!Array<string>} names
 * @return {Promise<!Map<string, !Set<string>>>}
 */
async function fetchParents(names) {
  const parentsOf = new Map();
  for (const params of nameQueries(names, 'search[antecedent_name_array][]')) {
    const rows = await fetchJson(
        `${API_BASE}/tag_implications.json?${params}&search%5Bstatus%5D=active` +
        `&only=antecedent_name,consequent_name&limit=${IMPLICATIONS_LIMIT}`);
    if (!Array.isArray(rows)) throw new Error('tag_implications.json returned non-array');
    for (const r of rows) {
      if (!parentsOf.has(r.antecedent_name)) parentsOf.set(r.antecedent_name, new Set());
      parentsOf.get(r.antecedent_name).add(r.consequent_name);
    }
  }
  return parentsOf;
}

/**
 * Step 4c: every artist's `stats` and 30-day growth, both null for one whose
 * posts could not be read. Fetched in parallel; the order of the answers does
 * not reach the output.
 * @param {!Map<string, !Object>} enriched
 * @param {!Map<string, !Object>} artistMap
 */
async function attachStats(enriched, artistMap) {
  const windowMs = POSTS_COUNT_WINDOW_DAYS * 86400000;
  const attach = async (tag) => {
    const entry = enriched.get(tag);
    const mention = artistMap.get(tag);
    const context = {
      approvers: mention.approvers,
      registeredMs: mention.earliest_created_at,
    };
    try {
      if (entry.post_count_at_build > STATS_MAX_POSTS) {
        entry.stats = await fetchLargeStats(tag, entry.post_count_at_build, context);
        entry.post_count_30d_delta =
            await fetchCount(`${tag} age:<${windowMs / 1000}s`);
      } else {
        const posts = await fetchArtistPosts(tag);
        entry.stats = computeStats(posts, context);
        entry.post_count_30d_delta = countFrom(posts, Date.now() - windowMs);
      }
    } catch (err) {
      log('warn', 'artist statistics failed', { tag, error: err.message });
      entry.stats = null;
      entry.post_count_30d_delta = null;
    }
  };
  const tags = [...enriched.keys()].sort();
  const isLarge = tag => enriched.get(tag).post_count_at_build > STATS_MAX_POSTS;
  const small = tags.filter(tag => !isLarge(tag));
  for (let i = 0; i < small.length; i += STATS_FETCH_CONCURRENCY) {
    await Promise.all(small.slice(i, i + STATS_FETCH_CONCURRENCY).map(attach));
  }
  for (const tag of tags.filter(isLarge)) await attach(tag);

  const names = new Set();
  for (const { stats } of enriched.values()) {
    for (const [name] of stats?.works ?? []) names.add(name);
  }
  const parentsOf = await fetchParents([...names].sort());
  for (const { stats } of enriched.values()) {
    if (!stats) continue;
    const series = groupSeries(stats.works, parentsOf);
    const shown = series.slice(0, SERIES_SHOWN);
    stats.series_count = series.length;
    stats.series = shown;
    // Only searched, so without their counts: they would double the file.
    stats.works = stats.works.map(([name]) => name)
        .filter(name => !shown.some(([other]) => other === name));
  }
}

/**
 * Step 4d: what the Approvers wrote about each artist, the newest first, and
 * the single works they named, by the post that names them.
 * @param {!Map<string, !Object>} enriched
 * @param {!Array<{post: !Object}>} postsWithNames
 * @param {!Map<string, string>} aliasMap
 * @param {!Map<number, !Object>} userMap
 * @return {!Map<string, !Object<string, !Array<string>>>}
 */
export function attachNotes(enriched, postsWithNames, aliasMap, userMap) {
  const artistOf = raw => {
    const name = normalizeName(raw);
    const canonical = aliasMap.get(name) ?? name;
    return enriched.has(canonical) ? canonical : null;
  };
  const posts = new Map(postsWithNames.map(({ post }) => [post.id, post]));
  const works = new Map();
  for (const [tag, entry] of enriched) {
    entry.notes = [];
    for (const id of [...entry.post_ids].reverse()) {
      const post = posts.get(id);
      const note = noteAbout(post.body, tag, artistOf);
      if (note) entry.notes.push({ post_id: id, approver: userMap.get(post.creator_id).name, ...note });
      const named = Object.entries(extractWorks(post.body)).filter(([, ids]) => ids.length > 0);
      if (named.length > 0) works.set(`${id}`, Object.fromEntries(named));
    }
  }
  return works;
}

/**
 * Step 5: the file's text, one artist a line and everything sorted: the same
 * input gives the same bytes (the workflow commits only a change), and a
 * change shows as the lines of its artists.
 * @param {{enriched: !Map, byPixiv: !Map, byX: !Map, approvers: !Map, works: !Map}} input
 * @return {string}
 */
function serialize({ enriched, byPixiv, byX, approvers, works }) {
  const lines = map => '{\n' + [...map.keys()].sort()
      .map(key => `${JSON.stringify(key)}: ${JSON.stringify(map.get(key))}`)
      .join(',\n') + '\n}';
  return `{
"schema_version": ${SCHEMA_VERSION},
"source": ${JSON.stringify(SOURCE_URL)},
"approver_level_threshold": ${APPROVER_LEVEL_THRESHOLD},
"artists": ${lines(enriched)},
"approver_users": ${lines(approvers)},
"by_pixiv": ${lines(byPixiv)},
"by_x": ${lines(byX)},
"works": ${lines(works)}
}
`;
}

/**
 * The file of the last build, null when there is none yet.
 * @param {string} path
 * @return {Promise<?string>}
 */
async function readPrevious(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * Ends the build when the list lost too many artists since the last one, so
 * that the last file stays.
 * @param {?string} previous The last file's text, null when there is none.
 * @param {number} count The artists of this build.
 * @param {{allowShrink: boolean}} options `allowShrink` is for a list that is
 *     meant to be shorter.
 */
export function checkArtistCount(previous, count, { allowShrink }) {
  const before = previous === null ? 0 : Object.keys(JSON.parse(previous).artists).length;
  if (count > 0 && count >= before * MIN_ARTISTS_KEPT_SHARE) return;
  const change = `the list went from ${before} artists to ${count}`;
  if (!allowShrink) throw new Error(`${change}: not written. ALLOW_SHRINK=true writes it`);
  log('warn', change);
}

async function main() {
  const outputPath = process.argv[2];
  if (!outputPath) {
    log('error', 'usage: node build-bounty.mjs <output_path>');
    process.exit(2);
  }

  log('info', 'step 1: fetch forum posts', { topic_id: TOPIC_ID });
  const posts = await fetchForumPosts(TOPIC_ID);
  log('info', 'forum posts fetched', { count: posts.length });

  log('info', 'step 2: filter Approver+');
  const creatorIds = [...new Set(posts.map(p => p.creator_id))].sort((a, b) => a - b);
  const userMap = await fetchUsers(creatorIds);
  const approverPosts = filterApproverPlus(posts, userMap, APPROVER_LEVEL_THRESHOLD);
  log('info', 'approver+ posts', {
    total_posts: posts.length,
    approver_posts: approverPosts.length,
    unique_creators: creatorIds.length,
    approver_creators: [...userMap.values()].filter(u => u.level >= APPROVER_LEVEL_THRESHOLD).length,
  });

  log('info', 'step 3: extract mentions (wikilink + ext-URL fallback)');
  const postsWithNames = await extractArtistMentions(approverPosts);
  const rawNames = new Set();
  for (const { activeNames, completedNames } of postsWithNames) {
    for (const n of activeNames) rawNames.add(n);
    for (const n of completedNames) rawNames.add(n);
  }
  const sortedNames = [...rawNames].sort();
  log('info', 'raw mentions extracted', { unique_names: sortedNames.length });
  const aliasMap = await resolveAliases(sortedNames);
  log('info', 'aliases resolved', { alias_count: aliasMap.size });
  const artistMap = buildArtistMap(postsWithNames, userMap, aliasMap);
  log('info', 'artist map built', { canonical_tags: artistMap.size });

  log('info', 'step 4: enrich with URLs');
  const { enriched, byPixiv, byX } = await enrichWithUrls(artistMap);
  log('info', 'enrichment complete', {
    enriched_tags: enriched.size,
    dropped_non_artist: artistMap.size - enriched.size,
    by_pixiv_count: byPixiv.size,
    by_x_count: byX.size,
  });
  const previous = await readPrevious(outputPath);
  checkArtistCount(previous, enriched.size, { allowShrink: process.env.ALLOW_SHRINK === 'true' });

  log('info', 'step 4b: batch-fetch post_count');
  const enrichedTags = [...enriched.keys()];
  const postCounts = await fetchPostCounts(enrichedTags);
  let postCountMissing = 0;
  let postCountCompletedCount = 0;
  for (const [tag, entry] of enriched) {
    const c = postCounts.get(tag);
    if (c === undefined) postCountMissing += 1;
    entry.post_count_at_build = c ?? 0;
    if (entry.completed) postCountCompletedCount += 1;
  }
  log('info', 'post_count attached', {
    tags: enrichedTags.length,
    missing: postCountMissing,
    completed_tags: postCountCompletedCount,
  });

  log('info', 'step 4c: artist statistics');
  await attachStats(enriched, artistMap);
  log('info', 'statistics attached', {
    tags: enrichedTags.length,
    failed: [...enriched.values()].filter(e => !e.stats).length,
  });

  log('info', 'step 4d: the words of the Approvers');
  const works = attachNotes(enriched, postsWithNames, aliasMap, userMap);
  log('info', 'notes attached', {
    notes: [...enriched.values()].reduce((sum, e) => sum + e.notes.length, 0),
    posts_naming_works: works.size,
  });

  log('info', 'step 5: serialize + write', { output: outputPath });
  const named = new Set([...enriched.values()].flatMap(e => e.approvers));
  const approvers = new Map([...userMap.values()].filter(u => named.has(u.name))
      .map(u => [u.name, { id: u.id, level: u.level_string.toLowerCase() }]));
  const json = serialize({ enriched, byPixiv, byX, approvers, works });

  await writeFile(outputPath, json, 'utf8');
  const state = previous === null ? 'new' : previous === json ? 'identical' : 'changed';
  log('info', 'done', { state, bytes: json.length });
}

// Importing the module (to try the pure functions) does not start a build.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(err => {
    log('error', 'fatal', { error: err.message, stack: err.stack });
    process.exit(1);
  });
}
