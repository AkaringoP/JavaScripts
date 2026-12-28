# Pagination and list sizes

Checked against danbooru `957c3be` (2026-12-27), the commit the live site runs since 2026-12-28.

## Facts

### Numbered pages (`page=N`)
- The highest numbered page a viewer may ask for is 1000 below Gold (anonymous included) and 5000 from Gold. It counts pages, not posts, so at 200 a page it reaches 200,000 rows below Gold.
  Source: `app/models/user.rb` (`User.page_limit`), `app/logical/pagination_extension.rb` (`paginate`)
- It applies to `/posts` and to every list that goes through `paginated_search` (all the `index` actions), HTML and JSON alike.
  Source: `app/models/application_record.rb` (`paginated_search`), `app/logical/pagination_extension.rb` (`paginate`, `page_limit: CurrentUser.user.page_limit`)
- A forum topic's own pages (`/forum_topics/<id>?page=N`) go to 5000 for every level.
  Source: `app/controllers/forum_topics_controller.rb` (`show`, `page_limit: 5_000`)
- Past the limit: HTTP 410, `{"success": false, "error": "PaginationExtension::PaginationError", "message": "You cannot go beyond page N.", …}`; HTML a page titled "Page Limit Exceeded".
  Source: `app/logical/pagination_extension.rb` (`paginate`), `app/controllers/application_controller.rb` (`render_error_page`), `app/views/static/pagination_error.html.erb`
- `page` that is not a number reads as page 1.
  Source: `app/logical/pagination_extension.rb` (`paginate`: `[page.to_i, 1].max`)
- The paginator's "next" link stays numbered up to the page limit, then turns into a `b<id>` cursor.
  Source: `app/logical/pagination_extension.rb` (`next_page`)

### Cursor pages (`page=a<id>`, `page=b<id>`)
- `page=b123` lists the rows with id below 123, `page=a123` those with id above 123; neither has a page limit.
  Source: `app/logical/pagination_extension.rb` (`paginate_sequential_before`, `paginate_sequential_after`)
- Both order by id whatever the search asks for (`order:score`, `search[order]` are overridden), and both list the page newest first: `page=a123` gives the `limit` ids just above 123, highest first.
  Source: `app/logical/pagination_extension.rb` (`reorder("….id DESC/ASC")`, `records`: the `a` page is reversed)
- So the next older page is `b<lowest id on this page>`, the next newer page `a<highest id on this page>`.
  Source: `app/logical/pagination_extension.rb` (`next_page`, `prev_page`)
- On a table with no `id` column a cursor is refused with 410: "You can't use page=a on this page."
  Source: `app/logical/pagination_extension.rb` (`paginate`)

### Rows per page (`limit`)
- A `limit` above the maximum is cut to it without an error; below 1 it becomes 1.
  Source: `app/logical/pagination_extension.rb` (`paginate`: `clamp(1, max_limit)`)
- Posts (`/posts`, `/posts.json`, also `/uploads`, `/media_assets`, the modqueue): at most 200 (`/sitemap` format 1000). Without `limit`, the `limit:` metatag, else the account's "posts per page" (`data-current-user-per-page`; 20 for new accounts and anonymous).
  Source: `app/logical/post_sets/post.rb` (`MAX_PER_PAGE`, `per_page`, `max_per_page`), `app/models/user.rb` (`per_page` default), `config/danbooru_default_config.rb` (`posts_per_page`), `app/helpers/application_helper.rb` (`USER_DATA_ATTRIBUTES`)
- Other lists (`paginated_search`): at most 1000; without `limit`, 20.
  Source: `app/models/application_record.rb` (`paginated_search`: `max_limit: 1_000`), `app/logical/pagination_extension.rb` (`Danbooru.config.posts_per_page`)
- At most 200 in HTML but 1000 in JSON: comments, notes, note versions, wiki page versions, artist commentaries and their versions, bans, user feedbacks, moderation reports.
  Source: `app/controllers/{comments,notes,note_versions,wiki_page_versions,artist_commentaries,artist_commentary_versions,bans,user_feedbacks,moderation_reports}_controller.rb` (`index`, `max_limit: request.format.html? ? 200 : 1_000`)
- `/forum_topics` in HTML shows 40 topics by default; JSON 20.
  Source: `app/controllers/forum_topics_controller.rb` (`index`)
- A forum topic page holds at most 200 posts whatever its `limit`; 20 by default.
  Source: `app/controllers/forum_topics_controller.rb` (`show`, `max_limit: 200`)

### Lists inside a search
- A list search param holds at most 500 items: `search[x_comma]`, `search[x_space]`, `_lower_comma`, `_lower_space`, array params (`search[x][]=`, `search[x_array][]=`), enum and IP lists, tags' `search[name_normalize]` and BURs' `search[status]`. More is HTTP 422 `Searchable::SearchError`, "<param> can't have more than 500 items".
  Source: `app/logical/concerns/searchable.rb` (`MAX_SEARCH_LIST_ITEMS`, `limit_search_list!`, `list_param`, `validate_array_sizes!`), `app/models/tag.rb` (`name_normalize`), `app/models/bulk_update_request.rb` (`status`); commit `8f97937`
- A search attribute that allows only exact matches answers 422 "<key> has an invalid value" for a value it cannot hold (`abc` for a number), in `search[x]`, `_eq`, `_not_eq`, `_array`, `_comma` and `_space`; before it searched for rows where the attribute is empty.
  Source: `app/logical/concerns/searchable.rb` (`search_exact_attribute`), `app/controllers/application_controller.rb` (`rescue_exception`, `Searchable::SearchError`); `c7d43a33f`
- A range list (`search[id]=1,2,3`, `search[score]=>1,<5`, the metatags `id:1,2,3`, `pixiv:1,2,3`, `score:` …) holds at most 1000 items. More is HTTP 422 `Searchable::SearchError`, "Can't search for more than 1000 items in a list" (in a post search, `PostQuery::Error` with the same words).
  Source: `app/logical/concerns/searchable/value_parser.rb` (`MAX_ITEMS`, `items`), `app/logical/concerns/searchable.rb` (`attribute_matches`: `rescue ValueParser::ParseError` → `SearchError`), `app/models/post.rb` (`metatag_matches`), `app/controllers/application_controller.rb` (`rescue_exception`); `4948f7c2c`
- A range value that cannot be read is a 422 as well, in a search param and in a metatag alike: "'abc' is not a valid integer" (or number, date, duration, file size, ratio, MD5), "Search value can't be blank". Before, such a value matched nothing, and everything when negated (`search[id_not]=abc`, `-score:foo`).
  Source: `app/logical/concerns/searchable/value_parser.rb` (`parse_value`), `app/logical/concerns/searchable.rb` (`attribute_matches`, `order_custom`); `4948f7c2c`, `578d0a6bd`
- A time search (`search[created_at]=…`) takes no bare number (`20211105`, `<3600`: 422 "'…' is not a valid date. Use the format YYYY-MM-DD"), and only the date formats a `date:` search takes (see [posts-api.md](posts-api.md)). A value with spaces (`2026-11-05 15:00 -0500`) is read as one date. It is read as ages only when every part has a unit letter (`<1w`, `1d..2d`), else as dates. The dates of `_eq`, `_not_eq`, `_gt`, `_gteq`, `_lt` and `_lteq` are read in the account's time zone unless they name one; a value they cannot read is 422 "<key> must be a date, like 2021-11-05" (an integer, a number or a duration for the other types).
  Source: `app/logical/concerns/searchable.rb` (`search_numeric_attribute`, `comparison_value`), `app/logical/concerns/searchable/value_parser.rb` (`DATE_FORMAT`, `separator`, `parse_value`); `fb45db307`, `6ddfcc069`, `b88a38277`, `9bf3ecb`, `fe8879f`, `3f76441`
- A GET parameter value may be at most 16 KB; longer is HTTP 422 `ParamTooLongError`.
  Source: `app/controllers/application_controller.rb` (`MAX_GET_PARAMETER_LENGTH`, `check_param_length!`)
- An integer is always decimal: `id:010` is post #10, `id:0x1f` a 422.
  Source: `app/logical/concerns/searchable/value_parser.rb` (`parse_value`, `:integer`); `343d81671`
  Live: 2026-12-28, anonymous: `/counts/posts.json?tags=id:0x1f` → 422
- A param that names one user (`search[creator_name]`, `search[user_name]`, `search[updater_name]`, …) reads `*` as it is; a wildcard goes through the association, `search[creator][name]=foo*`. A name nobody has gives an empty list; a value that is not a string is a 422 ("user_name must be a string"). `/users?search[name]=foo*` still takes a wildcard.
  Source: `app/logical/concerns/searchable.rb` (`search_association_attribute`), `app/models/user.rb` (`search`); `19e6b0f7`, `9c3eab4e`, `a1a0f2677`
  Live: 2026-12-29 (Danbooru change report), `/tag_aliases.json`: `search[creator_name]=evaz*` → `[]`, `search[creator][name]=evaz*` → rows
- A search that names two types for a record that can belong to several (a report's or a reaction's model) gives an empty list.
  Source: `app/logical/concerns/searchable.rb` (`search_polymorphic_attribute`); `55e08ea64`
- `/users?search[is_banned]=` takes true or false; anything else is a 422 ("is_banned must be true or false").
  Source: `app/models/user.rb` (`search`); `3ef0b70ec`
- In practice the address runs out before 1000 ids: a `pixiv:` list answered 414 at about 1,000 ids.
  Live: 2026-11-30 (PixivSearchAndUpload), anonymous

## Conflicts
- **"More than 1000 ids gives an empty list".** Danbooru-Personal-Favorite-Pages (`src/config.ts`, the `QUERY_LIMIT` comment: "more gives an empty list, not an error"; `src/features/danbooru-api.ts`) describes the behaviour before `4948f7c2c`; it is a 422 now. The code holds: `batches` never sends more than 1000 ids, and a 422 would be treated as a failed check. Fixed in Danbooru-Personal-Favorite-Pages 2.9.2 (2026-12-22): both comments now say a 422.
- LocateInGallery `CLAUDE.md` gives `MAX_SCAN_LIMIT = 1000` "for Gold users, falls back to 200" and "adaptive limit detection (Gold 1000 / Basic 200)". `/posts.json` takes at most 200 for every level; the script's own source already uses 200 (`MAX_SCAN_LIMIT = 200`). The code holds; the note is out of date.

## Superseded
- Until `19e6b0f7` (2026-12-27, live 2026-12-28): `*` in `search[creator_name]` and the like was a wildcard. Until `a1a0f2677` (2026-12-27): a name nobody had matched the records with no user. Until `3ef0b70ec` (2026-12-26, live 2026-12-28): an unreadable `is_banned` gave every user.
- Until `343d81671` (2026-12-23): an integer with a leading 0 was octal (`id:010` was post #8) and `0x1f` was hexadecimal.
- From 2026-11-06 (`8789843`) to `4948f7c2c` (2026-12-20, live 2026-12-22): a range list of more than 1000 items, and a range value that could not be read, matched nothing: an empty answer with HTTP 200, no error.
- Until 2026-12-17 (`c7d43a33f`): an exact-only search attribute given a value it cannot hold matched the rows where it is NULL.
- Until 2026-11-23 (`24ea092`): a forum topic page took up to 1000 posts (the default maximum), then 200.
- Until 2026-11-25 (`8f97937`, written 2026-11-22): list search params had no item limit.
- Until 2026-11-06 (`8789843`): range lists had no item limit.
- Until 2023-10-14 (`0ec753c`): forum topic pages followed the viewer's page limit, then 5000 for everyone.
- Until 2022-05-05 (`d12485f`): Gold's page limit was 2000 (Platinum and above 5000).

## Used by
- Danbooru-Insights: Full Sync's page-limit segments (`SYNC_SEGMENT_PAGES` 1000, T-212); the change catch-up stopping at the page limit (`needsFullSync`, T-407); the tag page's milestone lookup keeping the page ≤ 1000 (T-304); 200 a page for posts and Grass; `getTopLevelFlags` (`search[antecedent_name_comma]`, 50 names, `limit=1000`); the cursor experiment of T-210 (`page=a<last id>`).
- Danbooru-Mobile-Note-Assist: `api/notes.ts` `fetchServerNotes` (`limit=1000`, then `page=b<lowest id>`).
- Danbooru-Personal-Favorite-Pages: `features/danbooru-api.ts` `batches` (1000 ids, 200 for posts, 500 names, 4000 characters; `SEARCH_LIST_MAX`); the latest forum page (`FORUM_LIMIT_MAX`, `response_count`); the tag memo lookups (`tag-memo/lookup.ts`); the unread topic check (`search[id]`, `limit=1000`).
- PixivSearchAndUpload: 200 posts a page, `page=b<lowest id>`, `pixiv:` lists.
- LocateInGallery: numbered pages of 200 (`MAX_SCAN_LIMIT`) and the account's per-page setting.
- UploadBountyHelper (`scripts/build-bounty.mjs`): `forum_posts.json` pages of 1000; `users.json?search[id]=` with every creator in one request; `search[name_array][]` / `search[antecedent_name_array][]` 100 at a time.
- HighlightImportantTags: `nameLinks` (`users.json?search[id]=`, 100 at a time).
- MistypedTagFixer: `largeTagsPath` (`tags.json?search[name_space]=`).
