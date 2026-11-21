# PostTimeline - Claude Instructions

## Overview
A userscript that displays the upload timeline of a post in Danbooru's Information section.
Single file (`PostTimeline.user.js`). `@grant GM_xmlhttpRequest`, `@grant GM_cookie.list`.

Shows three chronological entries above the Size row:
1. **Source platform** — when the artwork was published on its origin
2. **Asset** — when the media asset was first uploaded to Danbooru
3. **Post** — when the Danbooru post was created

## Supported Platforms

| Platform | Method | Auth | Notes |
|---|---|---|---|
| Pixiv | `/ajax/illust/{id}` API | None (R-18 needs login) | `GM_xmlhttpRequest` for CORS |
| X/Twitter | Snowflake ID bitwise extraction | None | No network request — pure client-side math |
| Bluesky | `public.api.bsky.app` public API | None | Two-step: resolve handle → get post thread |
| Fanbox | `api.fanbox.cc/post.info` API | Session cookie | `GM_cookie.list` for explicit cookie sending |
| Fantia | `fantia.jp/api/v1/posts/{id}` API | Session cookie | `GM_cookie.list` for explicit cookie sending |
| Nico Seiga | HTML scraping of `<span class="created">` | Session cookie | `GM_cookie.list` for explicit cookie sending |
| Pawoo | `pawoo.net/api/v1/statuses/{id}` public API | None | Mastodon instance |
| ArtStation | `artstation.com/projects/{hash}.json` public API | None | Uses `published_at` field |
| DeviantArt | `backend.deviantart.com/oembed` public oEmbed API | None | Uses `pubdate` field (RFC 2822); mature content shows "unavailable". oEmbed needs `/{user}/art/{slug}-{id}` or `sta.sh`; the ID-only `/deviation/{id}` form (what `fav.me` becomes) returns 404 |

Unsupported source URLs cause the script to exit silently.

## Danbooru Fallback (`/source.json`)
- Same-origin `fetch('/source.json?url=<pageUrl>')`, reading only `published_at`. Never `/source.js` (it returns a script to execute).
- Used for (1) sites in `DANBOORU_FALLBACK_SITES` (Danbooru extractors that implement `published_at`; re-post sites Pinterest/Duitang/Minitokyo excluded on purpose), and (2) Pixiv/X/Bluesky/DeviantArt/Pawoo when their own lookup returns no date (`DANBOORU_FALLBACK_TYPES`). Fanbox/Fantia/Seiga/ArtStation have no `published_at` in Danbooru. Entry point: `resolveSourceDate()`.
- Image/video URLs are skipped (`MEDIA_PATH_RE`) except for sites with `imageUrlOk` (X `twimg.com`, Mihuashi).
- Requires Danbooru login (`body[data-current-user-is-anonymous]`); anonymous users get 403, so no request is sent.
- Rate limit `sources:show` (50 burst, 1 point / 3 s) is shared with the upload page's and post editor's "Fetch source data". Two layers keep the script from draining it:
  - Its own budget (`pt_source_budget`): at most `SOURCE_LOCAL_BURST` (30) requests in a burst, refilled at Danbooru's rate. Works even where the `X-Rate-Limit` header is unreadable.
  - Reads `X-Rate-Limit` and pauses all tabs (`pt_source_backoff_until`) when ≤ `SOURCE_BUDGET_RESERVE` (10) points remain, and for 60 s after a 429. Pauses are capped at 5 min; a stored value further out is ignored.
- Requests while limited add a penalty — never retry a 429. Background tabs wait for `visibilitychange`.
- Never store or log the `X-Rate-Limit` keys (they contain user ID, IP subnet, session ID).

## Source Detection
- `getSourceUrl()` reads the first link in `#post-info-source`. That link is Danbooru's **normalized** page URL (`Post#normalized_source`), not the raw source (the raw one is the `»` link). Match the URL forms Danbooru emits (its `Source::URL::*#page_url`), e.g. `x.com/i/web/status/{id}`, `pawoo.net/web/statuses/{id}`, `www.pixiv.net/fanbox/creator/{uid}/post/{id}`.
- Post sources are user-editable, so `detectSourceFromUrl()` parses with `new URL`, accepts only http(s), checks the hostname with `hostMatches()` (exact or subdomain), and only then matches the path. Never match platform names anywhere in the URL string.

## Key Design Decisions
- All three rows show relative time ("ago") for consistency; deltas moved to tooltips
- Rows render independently: the Post row is annotated immediately (its date is on the page), and the Source and Asset rows each replace their "loading..." row as soon as their own lookup settles (`settleLookup` turns a thrown error into "unavailable" for that row only). Deltas and colors need both dates, so they are appended to the existing tooltips (`appendTooltipDelta`) after both settle
- All three rows refresh every 60s via `setInterval` (started once, after the deltas are in); Danbooru's `<time>` is hidden to prevent inconsistent rounding
- Custom CSS tooltips (`.pt-tooltip` / `.pt-tip`) used instead of native `title` to support colored delta text
- Delta colors in tooltips: red = sniper (source→asset < 60s AND asset→post < 15s), green = archive dig (source→asset ≥ 30d)

## Source Date Cache
- GM storage keys `pt_cache_v1_<type>:<id>` (Bluesky: `bluesky:<handle>:<rkey>`, DeviantArt: `deviantart:<url>`). X is never cached (pure calculation).
- Danbooru fallback keys `pt_cache_v1_danbooru:<pageUrl>` (URLs over 300 chars are not looked up at all, since they could not be cached). A date the fallback finds for a platform with its own key is stored under that key instead, but only if the source URL is exactly the canonical page URL for the extracted ID (`isCanonicalPageUrl`) — otherwise a crafted source could overwrite the work's date for every post of that work. Negative entries: "no date" 7 days, Danbooru 5xx 1 hour; 403/429/network errors are not cached.
- Value is an object `{d, t, x?}`: `d` = normalized ISO date (or `null` for a negative entry, only valid with `x`), `t` = write time (ms), `x` = optional expiry (ms). Legacy v1.3 values are plain strings and read as `{d, t: 0}`.
- Every date passes `normalizeDate()` before it is shown or stored; anything that fails validation reads as a cache miss.
- Bounded: `CACHE_MAX_ENTRIES` (2000). Every `CACHE_PRUNE_INTERVAL` (50) writes, counted in `pt_cache_writes`, `pruneCache()` deletes oldest entries down to `CACHE_PRUNE_TARGET` (1800): unreadable/expired first, then legacy, then by `t`. A missing counter prunes on the first write, so upgraded installs shrink right away.
- Why bounded: userscript managers hand the script its whole storage on every page load, and Danbooru does a full page load per post.
- Needs `@grant GM_listValues` and `GM_deleteValue`; pruning is skipped if a manager lacks them.

## Page Lifecycle
- Danbooru does **not** use Turbo (no Turbo/Hotwire dependency; the front end uses Alpine.js), so every post is a full page load and the script is injected fresh each time. The `turbo:load` / `turbo:before-visit` listeners never fire; they are kept only because they are harmless.
- `init()` checks the duplicate guard (`#pt-source-row`) **before** `cleanup()`, so a second call on the same page cannot cancel the first call's lookups.
- `cleanup()` bumps the generation counter (`initGeneration`), clears the refresh interval and aborts in-flight requests; async results from an older generation are discarded.
- `pagehide` handling: see "Request Handling".

## Third-Party Cookie Handling
- `GM_xmlhttpRequest` cookie forwarding is affected when the target domain differs from `danbooru.donmai.us`
- `readCookies(url)` uses `GM_cookie.list` to read from the browser's unpartitioned cookie store and attaches cookies manually via the `Cookie` header
- `HAS_GM_COOKIE` constant: when `false` (Safari, Violentmonkey, Greasemonkey), auth-required platforms show "unavailable" instead of "login required"
- When `HAS_GM_COOKIE` is `true` (Chrome/Firefox + Tampermonkey), auth-failure shows "login required (log in)" with a link
- Public APIs that need no login (Bluesky, Pawoo, DeviantArt oEmbed) are called with `anonymous: true`, so the user's cookies for those sites are not sent. ArtStation keeps cookies: it sits behind Cloudflare, and dropping them might trigger challenges (not verified).

## Request Handling (`gmFetch`)
- Tampermonkey switches to fetch mode for `anonymous` (and `redirect`), and in fetch mode on Chrome `timeout` is ignored. `gmFetch` therefore enforces `GM_FETCH_TIMEOUT_MS` with its own timer, handles `onabort`, and always settles (null on error/timeout/abort).
- `redirect: 'error'` is deliberately **not** used on the cookie-carrying requests (Fanbox/Fantia/Seiga): Tampermonkey checks both the initial and the final URL against `@connect`, so a redirect cannot carry cookies outside the listed hosts anyway, while fetch mode's handling of the manual `Cookie`/`Origin` headers is undocumented and could break login-gated lookups.
- `pagehide` with `persisted === false` aborts all in-flight requests (`GM_xmlhttpRequest` runs in the extension and would otherwise outlive the page) and blocks new Danbooru fallback requests. A page entering the back/forward cache keeps its requests so the timeline completes on return.
