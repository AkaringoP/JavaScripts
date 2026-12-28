# Counts, reports and related tags

Checked against danbooru `957c3be` (2026-12-27), the commit the live site runs since 2026-12-28.

## Facts

### `/counts/posts.json`
- `/counts/posts.json?tags=…` answers `{"counts":{"posts":N}}` (XML: root `counts`). The search goes through the viewer's search tag limit (422 over it).
  Source: `app/controllers/counts_controller.rb` (`CountsController#posts`)
- Rate limit 60 a minute, burst 15.
  Source: `app/policies/post_query_policy.rb` (`#rate_limit_for_posts`)
- The count is estimated where it can be: a single plain tag gives the tag's `post_count`; an empty search or a lone `rating:` gives the planner's estimate (exact under 20,000 rows); a lone `pool:` / `ordpool:` the pool's count; a lone `fav:` / `ordfav:` the user's favourite count (null when their favourites are private). Anything else is counted exactly.
  Source: `app/logical/post_query.rb` (`PostQuery#fast_count`, `#estimated_count`)
- An exact count runs under the viewer's statement timeout: 3 s below Gold (anonymous, Restricted, Member), 9 s for Gold and above. A count that times out is `null`, answered with HTTP 200.
  Source: `app/controllers/counts_controller.rb`, `app/models/user.rb` (`User.statement_timeout`), `app/models/application_record.rb` (`.with_timeout`: default value nil)
- Exact counts, `null` included, are cached server-side for 5 minutes, keyed by the normalized search; searches that depend on the viewer (`date:`, `fav:`, `ordfav:`, `upvote:`, `commenter:`, `search:`, `status:`, `parent:` or `child:unmoderated` and others) are keyed per user. `parent:unmoderated` and `child:unmoderated` leave out the posts the viewer disapproved, as `status:unmoderated` does.
  Source: `app/logical/post_query.rb` (`#cached_count`, `#count_cache_key`, `#is_user_dependent_search?`), `app/logical/cache.rb` (`Cache.get` → `Rails.cache.fetch`, no `skip_nil`), `app/models/post.rb` (`parent_matches`, `child_matches`); `6d38062c3`
- So the count of `user:X` is behind for up to 5 minutes after an upload (`user:` is none of the estimated searches). The profile page's "Posts" and `/users/<id>.json` `post_upload_count` are the account's counter, a Rails counter cache moved in the upload's own transaction: it has the upload at once. Both count posts by `uploader_id`, deleted ones included. The counter is not recounted by itself; an account can have its own recounted at `/maintenance/user/count_fixes/new` (`User#refresh_counts!`), so a counter that disagrees with the posts is possible. (Checked at `f7128f8`.)
  Source: `app/models/post.rb` (`belongs_to :uploader, counter_cache: "post_upload_count"`, `user:` → `uploader_matches`), `app/components/user_profile_component/user_profile_component.html.erb` (the row "Posts"), `app/controllers/maintenance/user/count_fixes_controller.rb`, `app/models/user.rb` (`#refresh_counts!`)
- Only Builders and above may send `estimate_count=false` or `skip_cache=true`; for anyone else they are ignored.
  Source: `app/policies/post_query_policy.rb` (`#can_use_exact_counts?`), `app/controllers/counts_controller.rb`
- A count adds no implicit status filter: deleted posts are counted.
  Source: `app/controllers/counts_controller.rb` (`PostQuery.normalize`, no `with_implicit_metatags`)

### `/reports/posts.json`
- Reports are for logged-in accounts only: anonymous viewers are refused (403).
  Source: `app/policies/report_policy.rb` (`ReportPolicy#show?`)
- Rate limit 1 request per 3 s, burst 15. Every logged-in account gets a 10 s statement timeout here (the usual 3 s or 9 s is raised); a report that times out is a 500 ("The database timed out running your query.").
  Source: `app/policies/report_policy.rb` (`#rate_limit_for_show`), `app/controllers/reports_controller.rb` (`ReportsController#show`), `app/controllers/application_controller.rb` (`ActiveRecord::QueryCanceled` → 500)
- Options are `search[...]` params: `tags` (a post search, under the search tag limit), `period` (`second minute hour day week month year`), `group` (posts: `uploader`, `uploader.level`, `approver`, `rating`, `is_deleted`; any other value is ignored), `group_limit` (default 10, at most 200), `columns` (`posts`, `uploaders`; default `posts`), `from`, `to`.
  Source: `app/logical/report.rb` (`Report::DEFINITIONS`, `#group`, `#group_limit`, `#columns`, `#relation`), `app/logical/concerns/aggregatable.rb` (`PERIODS`, `MAX_GROUP_LIMIT`), `app/models/post.rb` (`Post.search`: `tags` through `user_tag_match`)
- `from` and `to` are read as dates only (a time after the date is ignored). `from` defaults to one month ago and `to` to now. A date is a whole day in the viewer's account time zone: `from` starts at its midnight and `to` includes all of its day (`created_at >= from AND < to + 1 day`); the default `to` (now) is used as it is.
  Source: `app/logical/report.rb` (`#from`, `#to`), `config/initializers/core_extensions.rb` (`String#parse_date!`), `app/logical/concerns/aggregatable.rb` (`#date_range`)
- With `period`, buckets are `date_trunc(period)` of `created_at` in the viewer's account time zone (`Report#dataframe` passes `user.time_zone`). The answer is an array `[{"date": "YYYY-MM-DD", "posts": n}, …]`, newest first, with every bucket from `from` to `to` present (0 when empty).
  Source: `app/logical/concerns/aggregatable.rb` (`#timeseries`, `#local_time`, `#generate_timeseries`), `app/logical/report.rb` (`#dataframe`), `app/logical/danbooru/data_frame.rb` (`#as_json`)
- With `period` and `group`, each row is the date and one column per group value (the top `group_limit` values over the range), e.g. `{"date": …, "g": n, "s": n}`.
  Source: `app/logical/report.rb` (`#dataframe`: `crosstab`), `app/logical/danbooru/data_frame.rb` (`#crosstab`)
- A range longer than 2,000 periods is a 422 ("The date range can't be longer than 2000 …").
  Source: `app/logical/concerns/aggregatable.rb` (`MAX_TIMESERIES_BUCKETS`), `app/controllers/application_controller.rb` (`Aggregatable::Error` → 422)
- With `group` and no `period`, the answer is `[{"<group>": value, "posts": n}, …]`: values with posts in the range, most first, at most `group_limit`, null values left out. `uploader` and `approver` come back as the user's name with underscores shown as spaces (`User#pretty_name`).
  Source: `app/logical/concerns/aggregatable.rb` (`#aggregate`), `app/logical/report.rb` (`USER_GROUPS`, `#dataframe`), `app/models/user.rb` (`#pretty_name`)
- A report's user is a name only, and the name cannot always be turned back: `pretty_name` writes a run of underscores between two other characters as one space (`a__b` reads `a b`), and leaves leading and trailing underscores as they are. To find the users, `/users.json?search[name_comma]=a,b,c` matches the names exactly, capitals included, up to 500 a list; `search[name]` (and `search[name_matches]`) matches one name whatever its capitals, reads a space as an underscore and takes `*` as a wildcard.
  Source: `app/models/user.rb` (`#pretty_name`, `SearchMethods#search`, `normalize_name`), `app/policies/user_policy.rb` (`searchable_attributes`: `name`), `app/logical/concerns/searchable.rb` (`_comma`, `where_ilike`, `MAX_SEARCH_LIST_ITEMS`), danbooru `f7128f8`
  Live: 2026-12-22 (Danbooru-Insights), login state not recorded
- A report counts only the records its model's policy lets the viewer see (`visible`), and grouping leaves out records whose attribute the viewer may not see. `PostPolicy` defines no `visible` scope, so the posts report counts deleted, banned and restricted posts alike.
  Source: `app/logical/report.rb` (`#relation`), `app/policies/application_policy.rb` (`#visible`), `app/policies/post_policy.rb`
- Logged in, one `period=month` report from 2005 to today answered for touhou (1.1M posts) and idolmaster (290k posts) without timing out (4 runs).
  Live: 2026-11-14 (Danbooru-Insights), logged in

### `/related_tag.json`
- `/related_tag.json?query=…&category=…` answers `{query, post_count, tag, related_tags, wiki_page_tags}`; each `related_tags` item is `{tag, cosine_similarity, jaccard_similarity, overlap_coefficient, frequency}`, `tag` being the full tag record. `category` takes names or numbers, comma or space separated.
  Source: `app/controllers/related_tags_controller.rb`, `app/logical/related_tag_query.rb` (`#serializable_hash`, `#initialize`), `app/logical/related_tag_calculator.rb` (`RelatedTag#serializable_hash`)
- `frequency` is the share of a sample of the search's posts that have the tag: 5,000 posts by default (`search_sample_size`, at most 10,000 below Builder, 100,000 from Builder), sampled by md5. Items are ordered by frequency unless `order` is `cosine`, `jaccard` or `overlap`; `limit` defaults to 100 (at most 1,000).
  Source: `app/logical/related_tag_calculator.rb` (`#frequent_tags_for_search`, `RelatedTag#frequency`), `app/logical/related_tag_query.rb` (`#related_tags`), `app/policies/related_tag_query_policy.rb` (`#max_search_sample_size`)
- `post_count` is the search's count by the rules above; when it times out, `related_tags` is empty. The answer carries `Cache-Control` for 4 hours, public unless the search depends on the viewer or the count timed out. The query goes through the search tag limit.
  Source: `app/logical/related_tag_query.rb` (`#cache_duration`, `#cache_publicly?`), `app/logical/related_tag_calculator.rb` (`#search_count`, `#frequent_tags_for_post_relation`)
- Rate limit 60 a minute, burst 30.
  Source: `app/policies/related_tag_query_policy.rb` (`#rate_limit_for_show`)

## Conflicts
- Report buckets and dates: Danbooru-Insights' notes (checked against the source 2026-11-13) say the buckets are UTC and the whole tag history is fetched "in UTC months"; Danbooru-Personal-Favorite-Pages' `config.ts` says reports read dates in Danbooru's own zone (US Eastern, `config.time_zone`). At `75a7dcc` both the buckets and `from` / `to` are in the viewer's account zone (`Report#dataframe` → `Aggregatable#timeseries(time_zone: user.time_zone)`). The source holds. For an account left at the default zone this is US Eastern; Insights' UTC month keys lined up only for accounts set to UTC; Insights now follows the account zone (2026-12-17).
- Logged-out reports: Danbooru-Insights' notes describe logged-out report requests that time out at 3 s (T-310, the "logged-out searches stop after 3 seconds" ranking message). Since danbooru `0b537fcac` (2026-11-15) a logged-out viewer gets 403 for every report; the source holds. Insights now sends a logged-out viewer no report and shows the history, milestones and rankings as locked (2026-12-17).
- Statement timeout: Insights calls 3 s "the logged-out limit"; it applies to every level below Gold (`User.statement_timeout`).

## Superseded
- Until danbooru `cb1bf4c` (committed 2026-11-25, written 2026-11-22) a report's range was `created_at BETWEEN from AND to` with `to` a date, so it reached only 00:00 of its day and left the last day out. Since then the whole `to` day is included. (Danbooru-Insights' note: "ask for a later `to` to include today".)
- Until a change between danbooru `03b398f0a` (2026-11-23) and `cf5a8dbdb` (2026-12-12; the commit is not in the fork's history) report buckets were `date_trunc(period, created_at)` on the stored UTC times, with no time zone.
- Until danbooru `0b537fcac` (2026-11-15) reports were open to logged-out viewers under the 3 s timeout: touhou's monthly report then failed whole and in halves, 4 of 9 requests timing out.
  Live: 2026-11-14 (Danbooru-Insights), anonymous
- Until danbooru `830210ff3` (2026-11-05) `/counts/posts.json` had no rate limit, did not check the search tag limit, and let anyone use `estimate_count` and `skip_cache`.

## Used by
- Danbooru-Insights: `fetchRemoteCount` (`CountUnavailableError` on `null`), `countBatch` / `cacheUnlessPartial`, the Grass integrity check, `getTotalPostCount`, `findFirstPostAnchor`'s check count, tag page `fetchCountWithRetry`; `fetchMonthlyHistory` and `core/monthly-report.ts` (period reports, halving on 5xx), `fetchReportRanking`, `parseGroupReport` (T-306 `rating` / `is_deleted`), the ranking failure messages, the rankings' users (`fetchUserMapByNames`: `search[name_comma]`, 100 a request, then `search[name]` for a name not found); At a glance's uploader cards (`core/tag-uploader-rank.ts`: `group=uploader`, `group_limit=200`, the user found by name); the profile card's reports (`core/profile-card.ts`: `rating`, `is_deleted`, `period=month`); the related-tag pies (`/related_tag.json` frequency × post count, T-307 `fetchExactRelatedCounts`).
- Danbooru-Personal-Favorite-Pages: the latest-report redirect (`search[to]=latest` → tomorrow's date, `config.ts`, Resolved 48).
- LocateInGallery: the Calculation strategy (counts the posts before the current one).
- UploadBountyHelper: `scripts/build-bounty.mjs` step 4c (per-tag counts).
