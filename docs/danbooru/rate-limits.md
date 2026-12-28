# Rate limits

Checked against danbooru `957c3be` (2026-12-27), the commit the live site runs since 2026-12-28.

## Facts

### The model
- Every limit is a token bucket per action. `rate` is the points refilled per second, `burst` the most points a bucket holds, `cost` the points a request takes (1 by default), and `minimum_points` the floor (-30 by default).
  Source: `app/models/rate_limit.rb` (`RateLimit.create_or_update!`), `app/logical/rate_limiter.rb` (`RateLimiter#initialize`)
- A request is refused (`limited`) when the refilled points minus `cost` would be below 0. A refused request is still charged.
  Source: `app/models/rate_limit.rb` (`create_or_update!`, the `limited =` and `points =` SQL)
- While the refilled points are already below 0, a request is charged `rate` (one second's refill) instead of `cost`, down to the floor. So asking again while limited pushes the wait further out. A request refused with points between 0 and `cost` pays the full `cost`.
  Source: `app/models/rate_limit.rb` (`create_or_update!`, the `CASE WHEN … < 0` branch)
- A new bucket starts full: `burst - cost` after its first request. Buckets untouched for an hour are deleted, so they start full again.
  Source: `app/models/rate_limit.rb` (`create_or_update!`, `RateLimit.expired`, `prune!`), `app/jobs/prune_rate_limits_job.rb`
- One action has a bucket per key. The keys are the user (`user.cache_key`, `users/<id>`, logged in only), the IP subnet (`ip/<subnet>`: an IPv4 /24 or an IPv6 /64), and the session (`session/<id>`, only when the request carries the signed session cookie). Every key is charged. The request is refused when any key is limited.
  Source: `app/logical/rate_limiter.rb` (`RateLimiter.build`, `#limited?`), `app/logical/danbooru/ip_address.rb` (`IpAddress#subnet`)
- So a browser tab has three buckets per action (user, subnet, session), an API key two (user, subnet), and other users on the same /24 share the subnet bucket.
  Source: `app/logical/rate_limiter.rb` (`RateLimiter.build`)
- The bucket's name is the policy's `action:` when it gives one, else `<controller>:<action>` (`counts:posts`, `reports:show`, `related_tags:show`). Tiered limits name one bucket per tier family (`notes:write`, `notes:write:post-<id>`, `notes:write:note-<id>`, `…:invalid`).
  Source: `app/controllers/application_controller.rb` (`check_rate_limit`)
- The limit is checked inside `authorize`, after the permission check. A request refused with 403 is not charged; a request that fails later (a 422 over the search tag limit on `/counts/posts.json`, an invalid note) is charged.
  Source: `app/controllers/application_controller.rb` (`authorize`, `check_rate_limit`), `app/controllers/counts_controller.rb` (`posts`)
- A policy method `rate_limit_for_<action>` sets the limit. Without one, a GET or HEAD takes `rate_limit_for_read`, which is no limit, and any other method takes `rate_limit_for_write`: 1 point a second below Gold, 4 from Gold (`User.api_regen_multiplier`), burst 200.
  Source: `app/policies/application_policy.rb` (`rate_limit`, `rate_limit_for_read`, `rate_limit_for_write`), `app/models/user.rb` (`User.api_regen_multiplier`)
- Limits are on by default (`rate_limits_enabled?` is true).
  Source: `config/danbooru_default_config.rb` (`rate_limits_enabled?`)

### Limited reads
- `/counts/posts.json`: 1 a second, burst 15.
  Source: `app/policies/post_query_policy.rb` (`rate_limit_for_posts`)
- `/reports/<model>.json` (`reports#show`): 1 every 3 s, burst 15. `/reports` (index) has no limit. `show` refuses anonymous users before the limit (`show?`).
  Source: `app/policies/report_policy.rb` (`rate_limit_for_show`, `show?`)
- `/related_tag.json`: 1 a second, burst 30.
  Source: `app/policies/related_tag_query_policy.rb` (`rate_limit_for_show`)
- `/artists.json` (index): 1 a second, burst 30 anonymous; 2 a second, burst 40 logged in.
  Source: `app/policies/artist_policy.rb` (`rate_limit_for_index`)
- `/autocomplete.json`: 5 a second, burst 100. `/source.json`: 1 every 3 s, burst 50. `/iqdb_queries`: 1 a second, burst 20. `/notes/preview.json`: 2 a second, burst 60. `/status.json`: 2 a second, burst 10 (none while Postgres is down). `/explore/posts/popular.json`: 1 a minute, burst 50 (JSON only). Post search as Atom: 1 every 2 s, burst 50.
  Source: `autocomplete_service_policy.rb`, `source_policy.rb`, `iqdb_client_policy.rb`, `note_policy.rb` (`rate_limit_for_preview`), `server_status_policy.rb`, `explore_post_policy.rb` (`rate_limit_for_popular`), `post_policy.rb` (`rate_limit_for_index`), all in `app/policies/`
- Every other read has no Rails limit: `/posts.json` (HTML and JSON), `/posts/<id>.json`, `/tags.json`, `/forum_topics.json`, the `*_versions.json` lists and so on.
  Source: `app/policies/application_policy.rb` (`rate_limit_for_read`), `app/policies/post_policy.rb` (`rate_limit_for_index` only for Atom)

### Limited writes (per minute, burst)
- Post update (tags, rating, source…): the write default, 60 (Gold+ 240) a minute, burst 200. Posts have no `rate_limit_for_update`.
  Source: `app/policies/post_policy.rb`, `app/policies/application_policy.rb` (`rate_limit_for_write`)
- Notes create, update, delete: by tier, the first that applies: invalid note 5/s burst 5; a note the user edited in the last hour 12/min burst 80; a post the user noted in the last hour 12/min burst 80 (Builder+), 4/min burst 60 (noting for over 24 h), else 1/min burst 30; any other post 12/min burst 60 (Builder+), 2/min burst 30 (noting for over 24 h), else 1 per 1.5 min burst 10.
  Source: `app/policies/note_policy.rb` (`rate_limit_for_write`)
- Uploads: invalid 1/s burst 1; Builder+ 24/min burst 60; then by the user's history, 8, 4, 2 or 1 a minute (burst 60, 30, 15, 10). Post create (`posts:create`): Contributor 6/min burst 40, down to 1 per 2 min burst 15 for a new uploader; 1/min burst 1 for everyone when the newest post id is within 100 below a million mark.
  Source: `app/policies/upload_policy.rb` (`rate_limit_for_create`), `app/policies/post_policy.rb` (`rate_limit_for_create`, `imminent_get?`)
- DMails: Builder+ 4/min burst 60; sent DMails older than 24 h 1/min burst 5; else 1 per 2 min burst 5.
  Source: `app/policies/dmail_policy.rb` (`rate_limit_for_create`)
- Forum posts (and BURs, which make one): Builder+ 1/min burst 10; posting for over 24 h 1/min burst 3; else 1 per 2 min burst 2. Forum topics: 1/min burst 2, or 1 per 3 min burst 1 for a first topic. Invalid ones 1/s.
  Source: `app/policies/forum_post_policy.rb`, `app/policies/forum_topic_policy.rb` (`valid_create_rate_limit`)
- Comments: commenting for over 24 h 1/min burst 3, else 1 per 2 min burst 2; invalid 1/s burst 1. Comment edits take the write default.
  Source: `app/policies/comment_policy.rb` (`rate_limit_for_create`)
- Others: favorites 60/min burst 20 (8/min burst 10 for new voters), post votes 60/min up and 30/min down, burst 20 (new voters 8/min up, 1/min down), comment votes, wiki pages, artists, artist commentaries, favorite groups, user feedback each have their own tiers.
  Source: `favorite_policy.rb`, `post_vote_policy.rb`, `comment_vote_policy.rb`, `wiki_page_policy.rb`, `artist_policy.rb`, `artist_commentary_policy.rb`, `favorite_group_policy.rb`, `user_feedback_policy.rb` in `app/policies/`
- Changing the email address: 1 per 10 min burst 3 (2 per 10 min burst 5 for an Admin changing the address of a lower account, below Moderator); 1/s burst 5 only for an address that is malformed, not for one already taken.
  Source: `app/policies/email_address_policy.rb` (`rate_limit_for_update`); `1e96938c1`

### What a response says
- A limited action's response carries `X-Rate-Limit`, set before the decision, so a 200 and a 429 both have it. It is the `RateLimiter` as JSON: `action`, `cost`, `rate`, `burst`, `minimum_points`, `enabled`, and `limits`, `{"<key>": <points after this request>}` per key. The keys hold the user id, the IP subnet and the session id.
  Source: `app/controllers/application_controller.rb` (`check_rate_limit`), `app/logical/rate_limiter.rb` (`#as_json`)
- The wait until the next request passes is `(cost - lowest points) / rate` seconds.
  Source: `app/models/rate_limit.rb` (`create_or_update!`)
- A response cached publicly has no `X-Rate-Limit`. `/related_tag.json` (not HTML) is cached publicly for 4 hours when its search does not depend on the user and did not time out. `/autocomplete.json` (with a format in the path) is cached publicly for tags, artists, wiki pages, pools, emoji and OpenSearch, and for a tag query unless it is completing a metatag that depends on the user (`USER_METATAGS`, `PRIVATE_METATAGS`); other metatags and wildcards are cached since `462d0f959`.
  Source: `app/controllers/application_controller.rb` (`skip_session_if_publicly_cached`), `app/controllers/related_tags_controller.rb` (`show`), `app/logical/related_tag_query.rb` (`cache_publicly?`), `app/controllers/autocomplete_controller.rb`, `app/logical/autocomplete_service.rb` (`cache_publicly?`)
- A refused request gets 429 with "You're doing that too fast. Wait a minute and try again." (JSON: `{success: false, error: "RateLimiter::RateLimitError", message}`). Danbooru sends no `Retry-After`.
  Source: `app/controllers/application_controller.rb` (`rescue_exception`, `render_error_page`); no `Retry-After` is set anywhere in `app/`
- `/rate_limits.json` lists the logged-in user's own buckets (the user key only; none for anonymous).
  Source: `app/controllers/rate_limits_controller.rb`, `app/policies/rate_limit_policy.rb` (`visible`)
- The repository has no request limit in front of Rails: no `limit_req` in `config/nginx.conf`, no Rack::Attack.
  Source: `config/nginx.conf`, `Gemfile`

### The Cloudflare edge
- A 429 from the edge has `server: cloudflare`, `cf-mitigated: challenge`, a "Just a moment..." HTML challenge page as its body, and no `X-Rate-Limit` or `Retry-After`. A `fetch` cannot pass the challenge; requests often pass again once the rate drops.
  Live: 2026-11-13 (Danbooru-Insights), login state not recorded
- The rule is not public. It looks like a count per minute, not settled: the requests in the 60 s before a refusal were 181, 187, 190, 191, 202, 219 and 228; one was refused right after a 5 s pause had brought the last 10 s down to 20; 188–228 a minute have also passed; runs without a 429 peaked at 182 or below in 60 s.
  Live: 2026-11-15 (Danbooru-Insights), login state not recorded

## Conflicts
- Danbooru-Insights `CLAUDE.md` ("Rate Limiting") and `src/core/rate-lane.ts` say every response of a limited action carries `X-Rate-Limit`. The source drops it from publicly cached responses, which includes most `/related_tag.json` answers (4 h, search not user-dependent). The source holds; a lane must not expect the header on every 200 there. The lanes already kept their own estimate on a reply without it; the notes were corrected and a test added on 2026-12-17.
- XSearchAndUpload `README.md`: "Danbooru itself sets no rate limit on reading (only on writing)". True for its `/posts.json` reads, but several reads are limited (counts, reports, related tags, artists, autocomplete, sources, IQDB, Atom). The source holds.
- Danbooru-Insights' notes write the reports limit as `/reports/*`. Only `reports#show` (`/reports/posts.json`) is limited, and it refuses anonymous users (403) before the limit, while the same notes described logged-out report requests timing out (T-310, 2026-11-14; Insights sends a logged-out viewer no report since 2026-12-17). The source at `75a7dcc` holds; when the login rule came in is not visible in the shallow fork.

## Superseded
- Before 2026-11-05 `/counts/posts.json` had no Rails limit (Danbooru-Insights notes, from Danbooru's `production` branch read 2026-11-11).
- "About 50 requests per 10 s" at the edge, from two refusals at 49 in 10 s (2026-11-13). Ruled out 2026-11-15 by a refusal at 20 in 10 s (Danbooru-Insights, live).
- "About 240 requests per 2 minutes" at the edge. Ruled out when 305 passed in 120 s (Danbooru-Insights, live, by 2026-11-15).
- "10 requests a second overall", often quoted, is in neither Rails nor `config/nginx.conf` (Danbooru-Insights, checked 2026-11-13; still so at `75a7dcc`).

## Used by
- Danbooru-Insights: `src/core/rate-lane.ts` (lanes for counts, reports, related tags, re-synced from `X-Rate-Limit`), `src/core/rate-limiter.ts` (edge 429 = no `X-Rate-Limit`; global pause), `src/config.ts` (`RATE_LIMITER`), `src/core/fetch-retry.ts`, the diagnostic panel's `429 received` and `Sync traffic` entries.
- Danbooru-Mobile-Note-Assist: `confirm/batch.ts` (`sendBatch` skips the rest after a 429), `state/sanitized-html.ts` and `config.ts` (`PREVIEW_MIN_INTERVAL_MS` from notes#preview's 2/s, `PREVIEW_RATE_LIMIT_PAUSE_MS`).
- PostTimeline: the `sources:show` budget (`pt_source_budget`, reads `X-Rate-Limit`, 60 s pause after a 429, never logs its keys).
- PixivSearchAndUpload: the 429 pause; `/iqdb_queries` link (1/s, burst 20).
- XSearchAndUpload: `classifyResponse()` (429 pauses the queue 60 s).
- Danbooru-Personal-Favorite-Pages: `features/danbooru-api.ts` (`/artists.json` lookups in the daily checks and tag memo flags, under the artists index limit).
