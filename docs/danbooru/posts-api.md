# Posts API

Checked against danbooru `957c3be` (2026-12-27), the commit the live site runs since 2026-12-28.

## Facts

### Reading posts
- `/posts.json?tags=…` takes the search from `tags` only; `post[tags]` is no longer read (it was the fallback when there was no `tags` until `0dd2471`, 2026-12-18), so an address with only `post[tags]` lists every post.
  Source: `app/controllers/posts_controller.rb` (`PostsController#post_set`, checked at `0dd2471`; in the live site's `745ef3c` on 2026-12-19)
- `limit` (or a `limit:` metatag, else the account's per-page setting) is clamped to 200 posts a page for every level; only the sitemap format gets 1,000.
  Source: `app/logical/post_sets/post.rb` (`PostSets::Post::MAX_PER_PAGE`, `#per_page`, `#max_per_page`)
- `/posts/{id}.json` answers any post, hidden or not (`show?` is always true). The HTML page answers 451 ("Page Removed") for a banned post when the viewer is below Approver; a post hidden only by a restricted tag is not a 451.
  Source: `app/controllers/posts_controller.rb` (`#show`, `Post#banblocked?`), `app/policies/application_policy.rb` (`#show?`)
- `/posts.json?random=true` redirects to the same search with `random:<per page>` added, keeping only `tags`, `page`, `limit` and the format; `only=` is lost. `/posts/random.json?tags=…` answers one post object, or 404 when nothing matches; it goes through the search tag limit.
  Source: `app/controllers/posts_controller.rb` (`#index`, `#random`), `app/models/post.rb` (`Post.user_tag_match`)
- A random post costs very differently by how it is asked. `order:random` is `reorder("random()")`: the database sorts every post the search matches, under the viewer's statement timeout (3 s below Gold, 9 s from Gold). `random:<n>` (what `/posts.json?random=true` adds and `/posts/random.json` runs) draws n random MD5s and takes the nearest post of the search to each, by the MD5 index; on a small search it is biased and may return fewer than n. Both cost one search term. Live, logged out, 2026-12-22: `original order:random is:sfw` and `1girl order:random is:sfw` answered 500 (`ActiveRecord::QueryCanceled`) after about 4 s, `touhou order:random is:sfw` 200 in 3.9 s, `1girl random:1 is:sfw` 200 in 0.18 s. Ask for a random post with `random:1`, never `order:random`.
  Source: `app/models/post.rb` (`Post.random`, `order_matches`: `when "random"`), `app/logical/post_query_builder.rb` (`find_metatag(:random)`), `app/models/user.rb` (`statement_timeout`); checked at `f7128f8`
- `/posts/random.json` and `/posts.json` add no status filter: deleted and banned posts can come back. The only implicit terms are safe mode's `rating:g` and its tags.
  Source: `app/logical/post_query.rb` (`PostQuery#with_implicit_metatags`, `#implicit_metatags`)
- `tags` must be a string: an array (`tags[]=…`) is a 400 on `/posts`, `/posts/random`, `/counts/posts` and `/comments`. So is one for `url` and `ref` on `/source` and `title` on `/wiki_pages/show_or_new`.
  Source: `app/controllers/posts_controller.rb` (`tags_param`), `counts_controller.rb`, `comments_controller.rb`, `sources_controller.rb`, `wiki_pages_controller.rb` in `app/controllers/`; `119cc64e`, `32fd1ac7`, `35477ce1`
  Live: 2026-12-29 (Danbooru change report), `/posts/random.json?tags[]=1girl` → 400
- `/explore/posts/popular` counts a day, week or month from midnight in the viewer's account time zone, and the midnight that ends it is not in it.
  Source: `app/controllers/explore/posts_controller.rb` (`parse_date`, `popular_posts`); `803111e`

- How long a `pixiv:` lookup takes does not grow with the artworks it names. Live, 2026-12-25, logged out, 24 requests of `/posts.json?limit=200&only=id,pixiv_id,source,is_deleted,is_banned,tag_string_meta&tags=status:any pixiv:<ids>`: 0.14 to 0.26 s for 1 to 60 artworks, 0.20 to 0.23 s for 100 of which a fifth are posted (about 1 KB compressed), 0.31 to 0.47 s when all 100 are (about 4 KB). So gathering artworks into one request saves requests but no time, and waiting to gather them costs more than it saves.
  Source: live requests from a cloud machine, 2026-12-25 (times include the network; not in the source)

### `only=`
- `only=` names fields separated by commas; an association takes nested fields in brackets (`media_asset[variants]`). Names that are not API fields of the record are left out without an error. At most 1,000 characters and 8 levels; a malformed or too long value is a 422.
  Source: `app/logical/parameter_builder.rb` (`ParameterBuilder#only_array`, `MAX_LENGTH`, `MAX_DEPTH`, `#build_only_hash`), `app/controllers/application_controller.rb` (`ParameterBuilder::Error` → 422)
- A post's includable associations: `uploader approver flags appeals events parent children notes comments approvals disapprovals replacements artist_commentary media_asset media_metadata ai_tags dtext_links embedding_wiki_pages`. One response includes at most 10,000 associated records.
  Source: `app/models/post.rb` (`Post.available_includes`), `app/logical/parameter_builder.rb` (`MAX_INCLUDED_RECORDS`)

### Fields
- Every `posts` column is a field (`id created_at updated_at score up_score down_score fav_count source md5 rating is_pending is_flagged is_deleted is_banned uploader_id approver_id parent_id tag_string tag_count tag_count_general tag_count_artist tag_count_character tag_count_copyright tag_count_meta file_ext file_size image_width image_height bit_flags …`), plus `has_large`, `has_visible_children`, `media_asset` and `tag_string_general`, `tag_string_character`, `tag_string_copyright`, `tag_string_artist`, `tag_string_meta`.
  Source: `db/structure.sql` (`posts`), `app/policies/post_policy.rb` (`PostPolicy#api_attributes`), `app/logical/tag_category.rb` (`TagCategory#categories`)
- `bit_flags` bit 0 is `has_embedded_notes`; the other two bits are unused.
  Source: `app/models/post.rb` (`has_bit_flags %w[has_embedded_notes _unused_has_cropped _unused_is_taken_down]`)
- There is no top-level `variants`. The image sizes are `media_asset.variants`, each `{type, url, width, height, file_ext}`: `180x180` jpg, `360x360` jpg, `720x720` webp (not for Flash), `sample` (jpg, or webm for ugoira; wide static images and ugoira only), `full` (jpg, webp or avif originals only), `original`. `preview_file_url` is the `180x180` variant.
  Source: `app/models/media_asset.rb` (`MediaAsset#variant_types`, `Variant#serializable_hash`, `Variant#file_ext`), `app/models/post.rb` (`#preview_file_url`)
- `only=…,media_asset[variants]` returned those five sizes for a post.
  Live: 2026-11-16 (Danbooru-Insights), login state not recorded
- `media_asset.file_key` is 12 random letters and digits (9 until 2026-12-16; every asset's key was made again then). Image addresses are still built from the MD5 (`/original/<md5[0..1]>/<md5[2..3]>/<md5>.<ext>`). The default config also offers names by file key (`/original/<file_key>.<ext>`) or by id, with scripts to rename the stored files and keep symlinks at the MD5 names, so an MD5 address keeps working after a switch. A script should take image addresses from `file_url` or `variants[].url`, not build them.
  Source: `app/models/media_asset.rb` (`FILE_KEY_LENGTH`, `.generate_file_key`), `config/danbooru_default_config.rb` (`#media_asset_file_path`), `script/fixes/149_list_media_asset_files_to_rename.rb`, `script/fixes/150_rename_media_asset_files.rb`
  Live: 2026-12-17 (docs/danbooru check), anonymous: `file_key` 12 characters, `file_url` still MD5-based
- `created_at`, `updated_at` and the other times are written in the request's time zone: the viewer's account zone, which the page shows as `<body data-current-user-time-zone>` (a Rails zone name such as `Seoul`). A logged-out viewer gets `Eastern Time (US & Canada)`.
  Source: `app/logical/session_loader.rb` (`#set_time_zone`), `app/models/user.rb` (`attribute :time_zone, default:`), `config/application.rb` (`config.time_zone`), `app/helpers/application_helper.rb` (`USER_DATA_ATTRIBUTES`)
- A publicly cached answer (`/related_tag.json`, `/autocomplete.json`) writes its times in the site's default zone, whoever asked first; the offset in each time still names the same moment.
  Source: `app/controllers/application_controller.rb` (`expires_in`); `0e4e570f9`
- The `posts.status` column (active, pending, flagged, appealed, deleted) is written since `d2a788c12` but kept out of the API (`attributes -= [:status]`, "not backfilled yet"); `is_pending`, `is_flagged`, `is_deleted` and `is_banned` are what the JSON gives.
  Source: `app/models/post.rb` (`enum :status`), `app/policies/post_policy.rb` (`api_attributes`); `d2a788c12`, `b95c5db70`
- A vote changes `score` without touching `updated_at`, so `order:change` does not see it.
  Source: `app/models/post_vote.rb` (`#update_score_on_create`: `Post.update_counters`)
- Deleting a post sets `is_deleted` and clears `is_pending` and `is_flagged`; a pending post cannot be flagged. `status:active` is not pending, deleted or flagged.
  Source: `app/models/post.rb` (`#delete!`, `scope :active`), `app/models/post_flag.rb` (validation "is pending and cannot be flagged")

### `source` and its site
- A post's `source` is an empty string when there is none. It need not be a URL: the post form takes any text (an http(s) address is kept as given, other text is stripped and NFC-normalized), while an upload's own source must be an http(s) URL.
  Source: `app/models/post.rb` (`normalizes :source`, `.normalize_source`), `app/models/upload.rb` (`validate_source`)
- `source:X` matches `source ILIKE 'X*'` (so `source:*pixiv.net*` finds it anywhere); `source:none` or an empty value matches posts without one. `source:` is a counted term.
  Source: `app/models/post.rb` (`.source_matches`), `app/logical/post_query.rb` (`UNLIMITED_METATAGS`)
- Danbooru knows a site by its domains: each source URL parser declares `site "Name", url:, domains:` (or the same in a block), 158 sites in all, and a URL is matched through its registrable domain (`Source::Site.find_by_domain(url.domain)`, then the parser's `match?`). Several sites share a domain: general CDNs (`cloudfront.net`, `amazonaws.com`, `imgix.net`, `googleapis.com`, `googleusercontent.com`, `ggpht.com`), `pixiv.net` / `pximg.net` (Pixiv, Fanbox, Booth, Pixiv Comic, Pixiv Sketch, Pixiv Factory), `dlsite.com` (DLsite, Ci-En), `twimg.com` (Twitter, TwitPic), and Naver's four sites (`naver.com`, `naver.net`, `pstatic.net`); there `match?` decides by the host and sometimes the path (`booth.pximg.net`, `ci-en.dlsite.com`, `pixiv.net/fanbox/…`). Blogger is matched by its second-level name (`blogspot.<any country>`).
  Source: `app/logical/source/site.rb` (`Source::Site`), `app/logical/source/url.rb` (`.site`, `.parse!`), `app/logical/source/url/*.rb` (`site` declarations, `match?`), checked at `dcf6114` and unchanged at `f7128f8`

### Hidden, deleted and banned posts
- A post is hidden from a viewer (`Post#visible?`) when it is banned and the viewer is below Approver, when it has a restricted tag and the viewer is below Gold and not its uploader, or in safe mode when it is not rated `g`. The restricted tags are `Danbooru.config.restricted_tags` (empty in the default config; the site's list is not in the source).
  Source: `app/models/post.rb` (`#visible?`, `#banblocked?`, `#levelblocked?`, `#safeblocked?`), `config/danbooru_default_config.rb` (`#restricted_tags`)
- A hidden post stays in search results. Its JSON lacks `md5`, `file_url`, `large_file_url` and `preview_file_url`, and its `media_asset` lacks `md5`, `pixel_hash`, `file_key` and `variants`; `id`, `source`, tags, rating and status flags still come. So a page of a search is as long as for any viewer, and a page shorter than `limit` is the last one.
  Source: `app/policies/post_policy.rb` (`#api_attributes`), `app/policies/media_asset_policy.rb` (`#api_attributes`, `#can_see_image?`); `id` and `source` checked at `b63e8c6`
- `user:X status:banned` with `only=…,preview_file_url` returned the banned posts with tags and rating and without `preview_file_url`.
  Live: 2026-11-15 (Danbooru-Insights), login state not recorded
- A search without a `status:` term includes deleted posts in JSON and in the count (`user:X` counts the same as `user:X status:any`).
  Source: `app/logical/post_query.rb` (`#with_implicit_metatags`), `app/models/post.rb` (`.status_matches`)
  Live: 2026-10-18 and 2026-10-29 (Danbooru-Insights), login state not recorded
- The HTML gallery draws a thumbnail only for a visible post, and for a deleted one only when the account's "show deleted posts" is on (`data-current-user-show-deleted-posts`) or the search has `status:` or `is:` with `all any active unmoderated modqueue deleted appealed` (negated or not).
  Source: `app/components/post_preview_component.rb` (`#render?`), `app/logical/post_sets/post.rb` (`#show_deleted?`, `#has_status_metatag?`), `app/views/posts/index.html.erb`
  Live: 2026-12-04 (Danbooru-Personal-Favorite-Pages), logged in

### Search terms scripts use
- `source:<text>` matches a source that starts with the text, without regard to case; a `*` in the text stands for anything (`source:*/name/status/*`). The match is an `ILIKE` on `posts.source`, served by a trigram index, and runs under the viewer's statement timeout. An empty value, or an unquoted `none`, matches posts without a source. The term costs one against the search-term limit.
  Source: `app/models/post.rb` (`source_matches`), `app/logical/concerns/searchable.rb` (`where_ilike`), `db/structure.sql` (`index_posts_on_source_trgm`), `app/logical/post_query.rb` (`UNLIMITED_METATAGS`); checked at `b63e8c6`
- What a `source:*…*` term costs depends on its text, and not in a way the source explains. `/posts.json?limit=100&tags=status:any source:*status/<tweet id>*` took 0.94 s, `source:*/<id>*` 0.57 s and `source:*<id>*` 0.39 s (19-digit ids of posted tweets; a request without a search 0.2 s). Several terms joined by `~` add up: 2 / 6 terms 1.7 s / 4.5 s with `status/`, 0.5 s / 1.2 s with the id alone; 12 terms with `status/` 7 s, 24 and 48 a 500 after 11 s (the 9 s statement timeout). Requests sent at once do not slow each other: eight single-term requests at once 1.2 s with `status/`, 0.5 s with the id alone; four 6-term requests at once 4.7–5.1 s.
  Live: 2026-12-26 (XSearchAndUpload), Contributor, from a browser console on the site; each figure from two or three requests
- Not every word in a term costs: `source:*media/<hash>*` (a 15-character media hash of pbs.twimg.com) took 0.23–0.27 s and `source:*<hash>*` 0.23–0.24 s; six such terms in one request 0.26–0.35 s either way. `source:*/<name>/status/*` with `limit=200` took 0.31–0.72 s and `source:*/<name>/*` 0.25–0.37 s (six user names, 5 to 112 posts; the shorter form also returned two posts of other addresses for one name). `source:https://pbs.twimg.com/media/` with `limit=60` took 1.5 s.
  Live: 2026-12-26 (XSearchAndUpload), Contributor, from a browser console on the site
- `user:NAME` matches the uploader by current name (lower case, spaces as underscores; past names do not match); an unknown name matches nothing, without an error. `user:any` / `user:none` exist.
  Source: `app/models/post.rb` (`.uploader_matches`), `app/models/user.rb` (`.find_by_name`, `.name_matches`, `.normalize_name`)
- No `order:` is `id DESC`. `order:id` / `order:id_asc` is oldest first, `order:id_desc` newest first, `order:change` is `updated_at DESC, id DESC`, `order:score` is `score DESC, id DESC`, `order:created_at` is `created_at DESC`.
  Source: `app/models/post.rb` (`.order_matches`), `app/logical/post_query_builder.rb` (`ORDER_METATAGS`)
- With `date:` or `age:`, no order or `order:id_desc` sorts by `created_at DESC` and `order:id` by `created_at ASC`. `ordfav:`, `ordfavgroup:`, `ordpool:` and `ordvote:` filter as well as sort.
  Source: `app/logical/post_query_builder.rb` (`PostQueryBuilder#posts`), `app/models/post.rb` (`.ordfav_matches`, `.ordpool_matches`, `.ordfavgroup_matches`, `.ordvote_matches`)
- `id:>N` is `id > N`; `id:` takes `A..B`, `A...B` (end excluded), `<`, `>=` and comma lists of at most 1,000 items. A longer list, or a value that is not a number, is a 422 (see [pagination.md](pagination.md), "Lists inside a search"), for every range metatag (`score:`, `date:`, `age:`, `filesize:`, `md5:` …).
  Source: `app/logical/concerns/searchable/value_parser.rb` (`Searchable::ValueParser#parse`, `MAX_ITEMS`), `app/models/post.rb` (`.metatag_matches` "id"), `app/logical/concerns/searchable.rb` (`attribute_matches`); `4948f7c2c`
- In a tag edit, a metatag with a value that cannot be read (`-child:foo`) is skipped and the rest of the edit applies. A saved search and a BUR's mass update with such a value fail validation.
  Source: `app/models/post.rb` (the metatags applied on save: `rescue Searchable::SearchError`), `app/logical/post_query.rb` (`error`), `app/models/saved_search.rb`, `app/logical/bulk_update_request/command/mass_update.rb`; `4948f7c2c`, `282c622f2`
- `or` binds loosest: `cat or dog id:>N` is `cat or (dog id:>N)`.
  Source: `app/logical/post_query/parser.rb` (grammar comment, `or_clause`)
- `pool:none`, `pool:any`, `pool:series` and `pool:collection` leave deleted pools out; `pool:<name or id>` finds a deleted pool's posts as well.
  Source: `app/models/post.rb` (`pool_matches`); `f7b5fc9b0`
- `date:` reads a value with `Time.zone.parse` in the viewer's zone; a value with `Z` or an offset is read in that zone. A bare date is a whole day: `date:D` is that day, `date:>D` starts at the next midnight, `date:<=D` and `date:A..D` end at the next midnight. A value with a time is exact, and `A...B` never includes `B`. `date:` searches are counted and cached per user.
  Source: `app/logical/concerns/searchable/value_parser.rb` (`#parse`, `#whole_day?`, `#end_value`, `#parse_value`), `app/logical/post_query.rb` (`#is_user_dependent_search?`)
- A date is written `2021-11-05`, `2021/11/5`, `2021.11.05`, `20211105` (in `date:` only, not in `search[created_at]`), or day first with a four-digit year (`5/11/2021`); a time and a zone may follow (`2021-11-05T15:00`, `2021-11-05 15:00 -0500`, `Z`, `UTC`). Anything else (`date:2026-12`, `date:monday`) is a 422: "'2026-12' is not a valid date. Use the format YYYY-MM-DD".
  Source: `app/logical/concerns/searchable/value_parser.rb` (`DATE_FORMAT`, `parse_value`); `9bf3ecb`, `fe8879f`, `3f76441`
  Live: 2026-12-28, anonymous, `/counts/posts.json?tags=date:2026-12`
- `age:<1d` means newer than one day (the comparison is reversed); a month is 365.25/12 days, a year 365.25 days. It does not depend on the zone.
  Source: `app/logical/concerns/searchable/value_parser.rb` (`#reverse_range`), `app/logical/concerns/searchable/duration_parser.rb` (`.parse_duration`)
- `ratio:` takes `16:9`, `16/9` or a decimal (`1.78`, `.5`, `178e-2`), rounded to two places. Any other value, numbers of more than 20 digits included, is a 422 ("'x' is not a valid ratio"). An asset with no height is skipped (the division is by `NULLIF(image_height, 0)`).
  Source: `app/logical/concerns/searchable/value_parser.rb` (`#parse_value`, `:ratio`), `app/models/post.rb` (`.metatag_matches` "ratio"), `app/logical/media_asset_query.rb`; `97e6781dd`, `4948f7c2c`
- A `date:` or `age:` time outside what Postgres holds is clamped to it (year −4711 to 294275), so `age:<99999y` is a search, not an error; a `filesize:` too large for a float is a 422 like any value that cannot be read.
  Source: `app/logical/concerns/searchable.rb` (`clamp_to_column_range`), `app/logical/concerns/searchable/value_parser.rb` (`parse_value`: `FloatDomainError`); `65989b6e0`, `4948f7c2c`
- `user:X order:id id:>0` for an account whose posts start millions of ids in took 3.4 s and answered 500 (`QueryCanceled`) logged out, 7–8 s logged in; `date:` from the join day took 0.35 s and `id:>` the first post 0.66 s.
  Live: 2026-11-16 (Danbooru-Insights), anonymous and logged in
- A post's page takes the search it was reached from as `q`, not `tags`: `/posts/<id>?q=<search>` fills the page's search box with it and makes "‹ prev" / "next ›" walk that search (`show_seq`, which reads `q`, else `tags`, else `status:any`). A search result's thumbnails link that way, and `/posts/random?tags=` redirects to it.
  Source: `app/views/posts/show.html.erb` (`:tags => params[:q]`), `app/components/post_navbar_component/post_navbar_component.html.erb`, `app/logical/post_search_context.rb`, `app/controllers/posts_controller.rb` (`#show_seq`, `#random`); `f7128f8`

### Post history
- `/post_versions.json` fields include `post_id`, `updater_id`, `version`, `tags`, `added_tags`, `removed_tags` (arrays), `rating`, `source`, `parent_id`, `*_changed`, `created_at`, `updated_at`. `search[is_new]=true` is `version = 1`, `false` is the other versions. `search[post_id]=<one id>` is ordered by `version DESC`, as old versions' ids and times are out of order. Searches by the post, its uploader or the updater: [uploads.md](uploads.md).
  Source: `db/migrate/20210921164936_recreate_post_versions.rb`, `app/models/post_version.rb` (`.search`), `app/policies/post_version_policy.rb`
- A version is written only when the tags, rating, source or parent change; `has_embedded_notes` and votes make none. Versions are written through a queue to a separate archive service.
  Source: `app/models/post.rb` (`#create_version`, `#saved_change_to_watched_attributes?`), `app/models/post_version.rb` (`.queue`)

### Updating
- `PUT /posts/{id}.json` takes `post[tag_string]`, `old_tag_string`, `rating`, `old_rating`, `source`, `old_source`, `parent_id`, `old_parent_id`, `has_embedded_notes`.
  Source: `app/policies/post_policy.rb` (`#permitted_attributes_for_update`)
- `post[parent_id]` must be digits (or empty): `123abc` fails with "Parent is not a valid post ID". A `parent:` or `-parent:` term whose value is neither digits nor `parent:none` fails the whole edit with "Could not update parent (parent:… is not a valid post ID)"; an empty value is ignored. Setting a child of the post as its parent swaps the two, so it also needs the right to edit that child.
  Source: `app/models/post.rb` (`#validate_parent_id`, `#validate_parent_metatags`, `#validate_parent_swap_permission`), `app/logical/post_edit.rb` (`#invalid_parent_metatags`)
- With `post[old_tag_string]`, the edit is a change against what the user saw: the post's current tags, plus the tags new to the edit, minus `-tag` terms and the tags dropped from the old string. Tags another editor added meanwhile stay. Without it the old string is the current one, so the edit replaces the tags. `old_tag_string=''` with `-typo correct` adds and removes only those.
  Source: `app/models/post.rb` (`#merge_old_changes`), `app/logical/post_edit.rb` (`PostEdit#tag_names`, `#user_added_tag_names`, `#implicit_removed_tag_names`)
- Added tags that are invalid or deprecated are dropped without an error, and added tags go through aliases. A failed update answers 422 `{errors}`; otherwise 200 with the post's JSON.
  Source: `app/logical/post_edit.rb` (`#effective_added_tag_names`, `#user_added_tag_names`), `app/controllers/posts_controller.rb` (`#respond_with_post_after_update`)
- One edit takes at most 100 metatags that run after the save (`pool:`, `favgroup:`, `child:`, …); more is refused ("You can't use more than 100 metatags like pool: or favgroup: in one edit"). One that fails (no such pool, no permission) leaves a warning, and the rest still apply.
  Source: `app/models/post.rb` (`MAX_METATAGS`, `validate_metatag_count`, `apply_post_metatags`); `cac93fe67`, `e707f3c3a`, `be725d517`

## Conflicts
- Deleted posts in the default search: an earlier Danbooru-Insights note (v9.8.7) said they are excluded. They are included (source above; live checks 2026-10-18 and 2026-10-29); the project corrected its note. Danbooru's own comments on `PostQuery#with_implicit_metatags` and in `RelatedTagQuery#initialize` still say `-status:deleted` is implicit; the code adds only safe-mode terms.
- Statement timeout: Danbooru-Insights calls 3 s "the logged-out limit". It is every level below Gold (anonymous, Restricted, Member); Gold and above get 9 s (`app/models/user.rb`, `User.statement_timeout`). The source holds.
- LocateInGallery's note: `MAX_SCAN_LIMIT = 1000` for Gold users, falling back to 200. `/posts.json` caps every level at 200 (`PostSets::Post::MAX_PER_PAGE`); the fallback is what works.
- MistypedTagFixer's note: "the PUT answers no tags". At `75a7dcc` a successful JSON update renders `post.to_json`, which holds `tag_string` (`PostsController#respond_with_post_after_update`). The source holds; the script's read-back after the PUT is unaffected.
- Danbooru-Insights asked `/posts.json` for a top-level `variants` until T-506; Danbooru never had one, and `only=` drops unknown names silently.

## Superseded
- Until `9bf3ecb`, `fe8879f` and `3f76441` (2026-12-24, live 2026-12-27) a date was whatever `Time.zone.parse` could guess: `date:2026-12` and `date:monday` were searches.
- Until `f7b5fc9b0` (2026-12-26, live 2026-12-28): `pool:none` left out, and `pool:any` found, posts that were only in deleted pools.
- Until `4948f7c2c` (2026-12-20, live 2026-12-22) a range metatag value that could not be read (`score:foo`, a `ratio:` that is no ratio, an `id:` list over 1,000) matched nothing with no error, and everything when negated.
- `date:>D` with a bare date was `created_at > D 00:00` (D's posts included), and `date:A..B` ended at `B 00:00`. Since a change between danbooru `87898439a` (2026-11-06) and `cf5a8dbdb` (2026-12-12; the commit is not in the fork's history) a bare date means the whole day. Danbooru-Insights' T-304 note described the old behaviour; its milestone search is `date:>=<month start>` since 2026-12-17.
- Until 2026-12-16 `post[parent_id]` and a `parent:` value were read as their leading digits (`123abc` set post #123 as the parent), and an empty `parent:` removed the parent (`e89107b`, `f7002aa`).
- Until 2026-12-16 `media_asset.file_key` was 9 characters (`babc2ef`, `69211f5`).

## Used by
- Danbooru-Insights: `core/post-record.ts` (`SYNC_POST_FIELDS`, `toPostRecord`), `core/source-sites.ts` (the Source pie's site table, from the `site` declarations), the syncs (`quickSyncAllPosts`, `syncAllPosts`, `findFirstPostAnchor`), the fields backfill (`id:a..b order:id`), the change catch-up (`order:change`), Grass days and hours (`created_at`'s zone, `timestampHour`), `getBestThumbnailUrl` and the milestone lookup (`media_asset[variants]`, hidden posts), the suspicious-upload lookup (`id:<csv> status:any`, `tag_string_meta`), mintag and abandoned detection (`/post_versions.json`, `is_new`, `added_tags`, `version`), tag page `milestoneLookup`, `firstPostsDateTerm`, `monthPostsQuery` (bare `date:` in the account zone), Popular Posts (`popularPostQuery`: `random:1`, `status:active`, `age:..1mo`), pie pictures and the profile card's picture (`id:a,b,c` lookups, `core/best-posts.ts`, `core/profile-card.ts`), the Source and Artist pies (`source`, `tag_string_artist` kept as `src` / `art`), Tag Analytics' active count (`Post.active`); the pie tooltip's picture link (`pictureUrl`, `/posts/<id>?q=`).
- Danbooru-Personal-Favorite-Pages: feature C watches (`watchCheckUrl`, `isShownPost`, `newItemsUrl`, `postQueryOf`, `watchProblem`'s order metatags), feature B daily checks (`is_deleted`, `is_banned` by `id:` list).
- Danbooru-Mobile-Note-Assist: `api/posts.ts` (`fetchPostMeta`, `fetchPostEditBase`, `apiUpdatePost`: `old_tag_string`, `has_embedded_notes`, `bit_flags`).
- MistypedTagFixer: `fixPost` (`old_tag_string=''` delta edit, read back with `only=id,tag_string`).
- NextRandomPost: `/posts/random.json`, `buildApiQuery` (`-status:deleted`, `-is:banned`, `DELETED_VISIBLE_STATUSES`), `detectHiddenPost` (451, `only=id,is_banned`).
- LocateInGallery: limit detection, the `order:id` calculation.
- XSearchAndUpload: lookups by `source:` (`runBatch`: a tweet id or a media hash per term, a tweet id by itself since 2.4.1: `BARE_ID_MIN_DIGITS`, `MAX_QUERY_BATCH`); the author lookup of a profile's photo grid (`readAuthorPosts`: `status:any source:*/<name>/status/*`, `limit=200`, `only=id,source,is_deleted,is_banned`, a short page taken as the last one).
