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

## Source Detection
- `getSourceUrl()` reads the first link in `#post-info-source`. That link is Danbooru's **normalized** page URL (`Post#normalized_source`), not the raw source (the raw one is the `»` link). Match the URL forms Danbooru emits (its `Source::URL::*#page_url`), e.g. `x.com/i/web/status/{id}`, `pawoo.net/web/statuses/{id}`, `www.pixiv.net/fanbox/creator/{uid}/post/{id}`.
- Post sources are user-editable, so `detectSourceFromUrl()` parses with `new URL`, accepts only http(s), checks the hostname with `hostMatches()` (exact or subdomain), and only then matches the path. Never match platform names anywhere in the URL string.

## Key Design Decisions
- All three rows show relative time ("ago") for consistency; deltas moved to tooltips
- All three rows refresh every 60s via `setInterval`; Danbooru's `<time>` is hidden to prevent inconsistent rounding
- Custom CSS tooltips (`.pt-tooltip` / `.pt-tip`) used instead of native `title` to support colored delta text
- Delta colors in tooltips: red = sniper (source→asset < 60s AND asset→post < 15s), green = archive dig (source→asset ≥ 30d)

## Source Date Cache
- GM storage keys `pt_cache_v1_<type>:<id>` (Bluesky: `bluesky:<handle>:<rkey>`, DeviantArt: `deviantart:<url>`). X is never cached (pure calculation).
- Value is an object `{d, t, x?}`: `d` = normalized ISO date (or `null` for a negative entry, only valid with `x`), `t` = write time (ms), `x` = optional expiry (ms). Legacy v1.3 values are plain strings and read as `{d, t: 0}`.
- Every date passes `normalizeDate()` before it is shown or stored; anything that fails validation reads as a cache miss.
- Bounded: `CACHE_MAX_ENTRIES` (2000). Every `CACHE_PRUNE_INTERVAL` (50) writes, counted in `pt_cache_writes`, `pruneCache()` deletes oldest entries down to `CACHE_PRUNE_TARGET` (1800): unreadable/expired first, then legacy, then by `t`. A missing counter prunes on the first write, so upgraded installs shrink right away.
- Why bounded: userscript managers hand the script its whole storage on every page load, and Danbooru does a full page load per post.
- Needs `@grant GM_listValues` and `GM_deleteValue`; pruning is skipped if a manager lacks them.

## Turbo Lifecycle
- `turbo:load` triggers `init()` on Turbo navigation
- `turbo:before-visit` triggers `cleanup()` to clear refresh interval
- Generation counter (`initGeneration`) discards stale async results
- Duplicate guard via `#pt-source-row` prevents double execution

## Third-Party Cookie Handling
- `GM_xmlhttpRequest` cookie forwarding is affected when the target domain differs from `danbooru.donmai.us`
- `readCookies(url)` uses `GM_cookie.list` to read from the browser's unpartitioned cookie store and attaches cookies manually via the `Cookie` header
- `HAS_GM_COOKIE` constant: when `false` (Safari, Violentmonkey, Greasemonkey), auth-required platforms show "unavailable" instead of "login required"
- When `HAS_GM_COOKIE` is `true` (Chrome/Firefox + Tampermonkey), auth-failure shows "login required (log in)" with a link
