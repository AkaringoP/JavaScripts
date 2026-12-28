# Search tag limit

Checked against danbooru `957c3be` (2026-12-27), the commit the live site runs since 2026-12-28.

## Facts

### The limit
- A post search may hold at most N terms, by the level of the **viewer** making the request, not the user being searched: anonymous 2, every logged-in level below Gold (Restricted and Member) 3, Gold and above unlimited.
  Source: `app/models/user.rb` (`User.tag_query_limit`)
- Levels: anonymous 0, Restricted 10, Member 20, Gold 30, Platinum 31, Builder 32, Contributor 35, Approver 37, Moderator 40, Admin 50, Superadmin 60.
  Source: `app/models/user.rb` (`User::Levels`)
- A request that does not carry the session cookie is answered as anonymous, so it gets 2 terms whatever the account. A userscript's own `fetch` in Firefox went out without the cookie and was answered as logged out (two tags a search). See [session-and-csp.md](session-and-csp.md).
  Source: `app/models/user.rb` (`User.anonymous`, level 0)
  Live: 2026-12-07 (Danbooru-Personal-Favorite-Pages, found by MistypedTagFixer on Tampermonkey for Firefox for Android), logged in
- Every search, whatever the level, is also capped at 200 terms in all, free metatags included. Past that the search does not parse and returns no posts (a null search), with no 422.
  Source: `app/logical/post_query/parser.rb` (`MAX_TERMS`, `term`), `app/logical/post_query.rb` (`ast`, `is_null_search?`)

### How terms are counted
- Terms = tag names + wildcards + metatags that are not free, counted on the search after aliases are replaced. A term typed twice counts twice: `AST#tags` calls `uniq`, but the nodes define only `<=>`, so `uniq` compares them by identity.
  Source: `app/logical/post_query.rb` (`PostQuery#term_count`, `#is_free_metatag?`, `PostQuery.normalize`), `app/logical/post_query/ast.rb` (`tags`, `metatags`, `wildcards`, `<=>`)
  Live: 2026-12-29 (Danbooru change report), anonymous: `1girl 1girl solo` 422
- Free whatever the value (`UNLIMITED_METATAGS`): `rating limit id date age filesize filetype md5 width height duration mpixels ratio score upvotes downvotes favcount embedded tagcount pixiv_id pixiv`.
  Source: `app/logical/post_query.rb` (`UNLIMITED_METATAGS`); `d44425870`, `984422c8`
- `status:`, `is:`, `parent:` and `child:` are free but for the values that need a subquery, which cost one term each (the value is read without regard to case): `status:` and `is:` with `appealed`, `modqueue` or `unmoderated`; `is:wiki_image`; `parent:` and `child:` with a post's status (`active deleted pending flagged appealed banned modqueue unmoderated`). `parent:none`, `parent:any` and a post id stay free.
  Source: `app/logical/post_query.rb` (`is_free_metatag?`), `app/logical/autocomplete_service.rb` (`POST_STATUSES`); `540eeb8c`
  Live: 2026-12-29 (Danbooru change report), anonymous: `1girl solo` with `upvotes:>5`, `status:deleted` or `parent:none` 200; with `upvote:<name>`, `status:appealed`, `is:wiki_image` or `parent:deleted` 422
- `upvotes:` and `downvotes:` (a number) are free; `upvote:` and `downvote:` (a user's votes) cost one.
  Source: `app/logical/post_query.rb` (`UNLIMITED_METATAGS`), `app/logical/post_query_builder.rb` (`METATAGS`)
- Every other metatag costs one term: `user:`, `order:`, `has:`, `fav:`, `ordfav:`, `favgroup:`, `pool:`, `source:`, `random:`, `commenter:`, `approver:`, the count metatags (`comments:`, `notes:`…) and the category counts `gentags: arttags: copytags: chartags: metatags:`.
  Source: `app/logical/post_query_builder.rb` (`METATAGS`, `CATEGORY_COUNT_METATAGS`), `app/logical/post_query.rb` (`UNLIMITED_METATAGS`)
- Tag names count one each whatever their category, Meta tags included. `-tag` and each `~tag` count one each, like a plain tag.
  Source: `app/logical/post_query.rb` (`term_count` counts tag nodes, not categories or operators)
  Live: 2026-10-30 (Danbooru-Insights), Member: `~off-topic ~third-party_edit ~ai-generated ~pixel-perfect_duplicate` → "Search Error — You cannot search for more than 2 tags at a time."
- A wildcard (`*_text`) is one term, however many tags it matches (it searches the 100 most used).
  Source: `app/logical/post_query.rb` (`term_count`), `app/logical/post_query_builder.rb` (`MAX_WILDCARD_TAGS`)
- Not checked at all: an empty search and a single non-negated plain tag (no metatag prefix).
  Source: `app/logical/post_query.rb` (`validate_tag_limit!`, `is_empty_search?`, `is_simple_tag?`)
- The terms Danbooru adds itself (safe mode's `rating:g`, the gallery's hiding of deleted posts) are added after the check and never count.
  Source: `app/logical/post_query.rb` (`PostQuery.search`: `validate_tag_limit!` before `with_implicit_metatags`), `app/logical/post_sets/post.rb` (`posts`)
- Examples, anonymous (limit 2): `user:X 1girl` 200; `user:X 1girl solo` 422; `user:X 1girl status:deleted` 200; `user:X 1girl has:commentary` 422; `user:X gentags:<10 1girl` 422.
  Live: 2026-11-12 (Danbooru-Insights), anonymous

### Where it is checked
- `/posts` and `/posts.json`, `/posts/random(.json)`, `/counts/posts.json`, `/related_tag.json`, every `search[post_tags_match]` / `search[*_tags_match]` on other lists, and `search[tags]` wherever `Post.search` runs (`/reports/posts.json` among them).
  Source: `app/logical/post_sets/post.rb` (`posts`), `app/controllers/posts_controller.rb` (`random`), `app/controllers/counts_controller.rb` (`posts`), `app/logical/related_tag_query.rb` (`initialize`), `app/models/post.rb` (`user_tag_match`, `search`), `app/logical/concerns/searchable.rb` (`*_tags_match`), `app/logical/report.rb`
- `/posts.json?random=true` redirects with ` random:<per page>` appended to the search, a term that is not free, and drops `only`; `/posts/random.json` adds nothing.
  Source: `app/controllers/posts_controller.rb` (`index`, `random`)
- A new or changed saved search may not have more terms than its owner's limit ("can't have more than N tags").
  Source: `app/models/saved_search.rb` (`validate_query`)

### The error
- Over the limit: HTTP 422. JSON `{"success": false, "error": "PostQuery::TagLimitError", "message": "You cannot search for more than N tags at a time.", …}`; HTML a page titled "Search Error" with the same sentence.
  Source: `app/controllers/application_controller.rb` (`rescue_exception`, `render_error_page`), `app/views/static/tag_limit_error.html.erb`

### Reading the viewer's limit
- Every HTML page's `<body>` has `data-current-user-level` (0, 10, 20, 30…), `data-current-user-level-string` and `data-current-user-is-gold` / `is-member` … (`"true"` / `"false"`).
  Source: `app/helpers/application_helper.rb` (`USER_DATA_ATTRIBUTES`, `body_attributes`, `data_attributes_for`)
- `/profile.json` gives the asking account's own `tag_query_limit` (Gold and above: `Float::INFINITY`, which the JSON encoder writes as `null`). It answers when logged out too, with `id: null`.
  Source: `app/policies/user_policy.rb` (`api_attributes`), `app/models/user.rb` (`tag_query_limit`)
  Live: 2026-12-01 (XSearchAndUpload), anonymous

## Conflicts
- Danbooru-Insights notes write "anonymous 2, Member 3"; the code gives 3 to every logged-in level below Gold, Restricted (10) included. The code holds; no project handles Restricted separately.

## Superseded
- Until `d44425870`, `984422c8` and `540eeb8c` (2026-12-26 and 27, live 2026-12-28): `status:`, `is:`, `parent:` and `child:` were free with any value, `upvote:` was free and `upvotes:` was not.
- Until 2026-11-10 (`1b08dd4`, `918d8f9`, `a7bf75e`): anonymous and Member 2, Gold 6, Platinum and above unlimited. Then Member 3, anonymous 2, Gold unlimited like Platinum.
- Until 2026-11-05 (`830210f`): `/counts/posts.json` did not apply the limit at all, so over-limit count queries still answered.
- Until 2026-12-14 (`cd9b4a9`): while `Danbooru.config.is_promotion?` was true (a seasonal sale), every level from Member up was unlimited. The default config said false; the live site's own config is not in the source.
- Until 2026-10-30 (`6cb48e5`): no 200-term cap on a search.
- Until 2022-06-05 (`05df3a1`): only `status rating limit` were free.
- Danbooru-Insights v8.0.3 (from forum #33823) treated `user: order: has: fav: ordfav: source:` and `gentags:`-style counts as free. Wrong: only `UNLIMITED_METATAGS` are free.

## Used by
- Danbooru-Insights: `core/search-terms.ts` (`fitsViewerTagLimit`, reads `data-current-user-level`); `countBatch` / `cacheUnlessPartial` (a 422 is deterministic: no retry); the user pies' locked slices (T-408) and the gender pie split into one `user:X <term>` count per term (v8.0.3); tag page `fetchCountWithRetry` (T-308); `enrichThumbnails`; suspicious-upload tags matched client-side instead of a 4-term `~` search.
- Danbooru-Personal-Favorite-Pages: `features/danbooru-api.ts` (`pageFetch`, so requests carry the session); feature C's watched searches (`newItemsUrl` adds the free `id:>N`; `watchProblem` names `fav:` / `pool:` / `upvote:` for the `ord*` metatags).
- NextRandomPost: `buildApiQuery` (free metatags only); `/posts/random.json` instead of `/posts.json?random=true`.
- PixivSearchAndUpload: `pixiv:<id>,…` with `status:` as a free lookup.
- XSearchAndUpload: reads `tag_query_limit` from `/profile.json`; counts `source:` as a term.
