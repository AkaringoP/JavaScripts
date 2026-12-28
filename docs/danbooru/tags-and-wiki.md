# Tags, aliases, wiki pages and artists

Checked against danbooru `957c3be` (2026-12-27), the commit the live site runs since 2026-12-28.

## Facts

### Categories and names
- Categories by number: 0 general, 1 artist, 3 copyright, 4 character, 5 meta. There is no 2.
  Source: `app/logical/tag_category.rb` (`TagCategory::GENERAL` … `META`, `reverse_mapping`)
- Prefix names: `gen`/`general` 0, `art`/`artist` 1, `copy`/`co`/`copyright` 3, `char`/`ch`/`character` 4, `meta` 5.
  Source: `app/logical/tag_category.rb` (`TagCategory.mapping`)
- A tag shown in a page carries the class `tag-type-<category number>`; DText wiki links to a tag get it too.
  Source: `app/helpers/tags_helper.rb` (`tag_class`), `app/logical/d_text.rb`
- A tag name is normalized by lower-casing, trimming and turning spaces into `_`.
  Source: `app/models/tag.rb` (`Tag.normalize_name`)
- A new tag name is at most 170 characters, plain printable ASCII, no `*` or `,`, no `__`, no trailing `_`, balanced parentheses (bar a short list), not starting with `-`, `~`, `_`, a backtick, `%`, a bracket or `/`, not ending in `.json`/`.xml`/`.html`, not a metatag prefix, not `new search and or not`.
  Source: `app/logical/tag_name_validator.rb` (`TagNameValidator::MAX_TAG_LENGTH`, `validate_each`)
- `Tag#empty?` is `post_count <= 0`; a deprecated tag has `is_deprecated: true`. A deprecated tag "can't be added to new posts" (wiki page notice).
  Source: `app/models/tag.rb` (`empty?`, `scope :deprecated`), `app/views/wiki_pages/show.html.erb`
- A small tag is one with at most 200 posts.
  Source: `app/models/tag.rb` (`SMALL_TAG_THRESHOLD`, `is_small_tag?`)
- `/tags/<name>` shows a tag by name as well as id; a tag whose name is all digits is `/tags/~<name>`.
  Source: `app/models/tag.rb` (`find_by_id_or_name!`), `app/controllers/tags_controller.rb` (`show`)

### `/tags.json`
- Searchable columns include `name`, `category`, `post_count`, `is_deprecated`; a string column takes `search[name]`, `_comma` (`a,b`), `_space` (`a b`), `_array[]`, `_like`, `_regex` (Postgres ERE: the pattern is sent as `(?e)…`).
  Source: `app/policies/tag_policy.rb` (`searchable_attributes`), `app/logical/concerns/searchable.rb` (`search_string_attribute`, `where_regex`)
- A list param (`_comma`, `_space`, `_array`) holds at most 500 items; more is a 422.
  Source: `app/logical/concerns/searchable.rb` (`MAX_SEARCH_LIST_ITEMS`, `limit_search_list!`), `app/controllers/application_controller.rb`
- Also `search[name_matches]` (normalized, `*` wildcard), `search[name_normalize]` (comma list), `search[fuzzy_name_matches]` (trigram + Levenshtein), `search[name_or_alias_matches]`, `search[is_empty]`, `search[hide_empty]`; `search[order]` = `name`, `date`, `count`, `similarity`.
  Source: `app/models/tag.rb` (`Tag.search`)
- `search[name_or_alias_matches]` without `*` looks up the alias first and then matches `name IN (name, consequent)`.
  Source: `app/models/tag.rb` (`name_or_alias_matches`)
- The HTML tag list hides empty tags by default; the JSON list does not, so a tag with 0 posts still comes back: a tag whose posts an alias or a rename moved away keeps its record, with `post_count: 0`. A client that asks counts by name (`search[name_comma]`) for names it stored earlier must read that 0 as "no such tag any more", not as the tag's size.
  Source: `app/controllers/tags_controller.rb` (`index`, `defaults: { hide_empty: true }` for HTML only)
- A category change through `char:foo` and the like is made only when the editor may: Admin, Builder on a small tag, or anyone below 50 posts; never for an artist tag that has an artist entry.
  Source: `app/policies/tag_policy.rb` (`can_change_category?`), `app/models/tag.rb` (`find_or_create_by_name`)
- Updating a tag with a `tag[category]` that is not a whole number fails validation; before, `abc` made it general.
  Source: `app/models/tag.rb` (`validates :category, numericality:`); `c8005f1f6`

### Wildcards
- A wildcard term in a post search expands to the 100 non-empty tags with the most posts.
  Source: `app/logical/post_query_builder.rb` (`MAX_WILDCARD_TAGS`), `app/models/tag.rb` (`wildcard_matches`)

### Aliases and implications
- `/tag_aliases.json` and `/tag_implications.json` statuses: `active`, `deleted`, `retired`. `search[status]` takes one or a list.
  Source: `app/models/tag_relationship.rb` (`enum :status`, `status_matches`), `app/logical/concerns/searchable.rb` (a string enum is searched as a string column)
- Search params: `search[antecedent_name]`, `search[consequent_name]` with `_comma`, `_space`, `_array[]` (exact, ≤ 500 items); `search[antecedent_name_matches]` / `search[consequent_name_matches]` (normalized LIKE, `*` wildcard); `search[name_matches]` (either side); `search[category]` (the consequent tag's category).
  Source: `app/models/tag_relationship.rb` (`SearchMethods`), `app/logical/concerns/searchable.rb`
- Includes for `only=`: `antecedent_tag`, `consequent_tag`, `antecedent_wiki`, `consequent_wiki`, `forum_post`, `forum_topic`, `creator`, `approver` (e.g. `only=consequent_tag[category]`).
  Source: `app/models/tag_relationship.rb` (`available_includes`)
- `/tag_implications.json?search[implied_from]=tag` lists every implication reachable upward from the tag, `search[implied_to]` every one downward, in one request (recursive; the walk itself is not limited to active rows).
  Source: `app/models/tag_implication.rb` (`search`, `ancestors_of`, `descendants_of`)
- One active alias per antecedent; tags added or `-`removed in an edit are replaced by their alias's consequent.
  Source: `app/models/tag_alias.rb` (`to_aliased`), `app/logical/post_edit.rb` (`user_added_tag_names`, `explicit_removed_tag_names`)
- Approving an alias moves everything: category (a general side takes the other's), aliases to the old tag, implications (old ones set deleted, new ones made), `_(cosplay)` and `_(style)` tags, the artist entry, the wiki page, saved searches, blacklists, wiki and pool links, and retags every post.
  Source: `app/logical/tag_mover.rb` (`TagMover#move!`)
- The artist entry: if the new tag has none, the old entry is renamed (same id) and keeps the old name in `other_names`; if it has one, the two merge and the old entry becomes `is_deleted: true` with `other_names = [new name]`, and its `tag_alias` include gives the new name.
  Source: `app/logical/tag_mover.rb` (`move_artist!`, `merge_artists!`), `app/models/artist.rb` (`has_one :tag_alias`)
- The wiki page: if the new tag has none, the old wiki is retitled (the old title then has no wiki); else they merge and the old wiki is deleted with the body "This tag has been moved to [[new]]".
  Source: `app/logical/tag_mover.rb` (`move_wiki!`, `merge_wikis!`)

### Wiki pages
- `/wiki_pages/<id>`: digits alone are an id, anything else a title; HTML redirects an id to the title address.
  Source: `app/models/wiki_page.rb` (`find_by_id_or_title`), `app/controllers/wiki_pages_controller.rb` (`show`)
- A title is lower-cased, a leading `~` dropped, white-space runs made `_`, `_` runs squeezed, `_` trimmed at both ends.
  Source: `app/models/wiki_page.rb` (`normalize_title`)
- A title of digits is addressed and linked as `~<title>` (`/wiki_pages/~300`).
  Source: `app/models/wiki_page.rb` (`to_param`), `app/helpers/application_helper.rb` (`link_to_wiki`)
- A missing title answers HTML 404 with "This wiki page does not exist"; JSON answers 404. A title that is empty once normalized (`/wiki_pages/_`) is a 404 too.
  Source: `app/controllers/wiki_pages_controller.rb` (`show`)
- An aliased tag's wiki page holds, inside `#wiki-page-body`, `p.fineprint` "This tag has been aliased to" + a link `a.wiki-link.tag-type-N` whose text is the new tag's name; for an artist tag the link goes to `/artists/show_or_new?name=<name>`, otherwise to the wiki.
  Source: `app/components/tag_relationships_component/tag_relationships_component.html.erb`, `app/helpers/application_helper.rb` (`link_to_wiki_or_artist`), `test/functional/wiki_pages_controller_test.rb`
- A wiki page holds at most 2,500 links (wiki, external, forum and embeds together), each at most 2,048 bytes. Text already over a limit can still be edited as long as no link is added, and an old version can be restored.
  Source: `app/models/wiki_page.rb` (`MAX_LINKS`, `has_dtext_links`), `app/logical/dtext_validator.rb`, `app/models/dtext_link.rb` (`MAX_LINK_LENGTH`); `9116f0b1e`, `2d43eb098`, `a0aafe3e6`
- The post previews on wiki and artist pages show deleted posts when the account's "Show deleted posts" is on, as the galleries do.
  Source: `app/views/wiki_pages/_posts.html.erb`, `app/views/artists/show.html.erb` (`show_deleted:`); `a8107e47e`

### Artists
- An artist's name is its tag's name and its wiki page's title (`has_one :wiki_page` by title = name; the wiki's `has_one :artist`, active only).
  Source: `app/models/artist.rb`, `app/models/wiki_page.rb`
- Artist names are normalized like tag names.
  Source: `app/models/artist.rb` (`Artist.normalize_name`)
- `/artists/show_or_new?name=` redirects to `/artists/<id>` when an artist has exactly that (unnormalized) name, else shows the new-artist form.
  Source: `app/controllers/artists_controller.rb` (`show_or_new`)
- A `name` given there as an array is a 400.
  Source: `app/controllers/artists_controller.rb` (`show_or_new`); `5b096b8d3`
  Live: 2026-12-28 (Danbooru change report)
- `/artists.json` takes `search[id]` (numeric, `1,2` lists), `search[name]` with `_comma`/`_space`, `search[is_deleted]`, `search[is_banned]`, `search[any_name_matches]`, `search[url_matches]` (≤ 10 URLs); includes `tag_alias`, `wiki_page`, `tag`, `urls`, `members`.
  Source: `app/models/artist.rb` (`search`, `available_includes`)
- `search[url_matches]` with an http(s) address finds the artists through the site's extractor, which sends no request to a site Danbooru does not know: an address on a custom domain matches only an artist that lists that domain among its URLs.
  Source: `app/models/artist.rb` (`.url_matches`), `app/logical/source/extractor.rb` (`#fetch_unknown_sites?`); `4e69f7a`
- A banned artist's HTML page, and its wiki page, answer 451 to anonymous viewers.
  Source: `app/policies/artist_policy.rb` (`can_view_banned?`), `app/controllers/artists_controller.rb` and `wiki_pages_controller.rb` (`show`, `PageRemovedError`)

### Related tags
- `/related_tag.json?search[query]=…&search[category]=…&search[order]=Frequency`: frequency = share of a sample of the search's posts (ordered by md5) holding the tag. Sample 5,000 by default, `search[search_sample_size]` up to 10,000 (100,000 for Builder+); `limit` default 100, max 1000.
  Source: `app/logical/related_tag_query.rb` (`initialize`), `app/logical/related_tag_calculator.rb`, `app/policies/related_tag_query_policy.rb` (`max_search_sample_size`)
- The query is checked against the viewer's search tag limit.
  Source: `app/logical/related_tag_query.rb` (`validate_tag_limit!`)

### Tag edits on posts
- Final tags = current + added − removed, then automatic tags, then every tag implied by the result, recursively. Removing a tag that a remaining tag implies does nothing; implied parents of a removed tag stay.
  Source: `app/logical/post_edit.rb` (`tag_names`), `app/models/tag_implication.rb` (`tags_implied_by`)
- Removed = tags written `-tag` plus tags in `post[old_tag_string]` missing from the new string. `old_tag_string` defaults to the current tags; sending it empty makes `post[tag_string]` a pure delta (`-typo correct`).
  Source: `app/logical/post_edit.rb` (`explicit_removed_tag_names`, `implicit_removed_tag_names`), `app/models/post.rb` (`PostEdit.new(…, old_tag_string || tag_string_was, …)`)
- `char:foo` (any category prefix, any case) adds `foo`; `-char:foo` is `-foo`. An invalid metatag is read as a plain tag; it never stops the rest from being parsed. A `parent:` value that is not a post id is the exception on save: the edit fails (see [posts-api.md](posts-api.md), Updating).
  Source: `app/logical/post_edit.rb` (`tag_categorization_terms`, `tag`, `CATEGORIZATION_METATAGS`)
- Added tags with invalid names and deprecated tags are left out.
  Source: `app/logical/post_edit.rb` (`effective_added_tag_names`)
- A post holds at most 1,250 tags. A non-uploader below Builder changes at most 100 tags a minute.
  Source: `app/models/post.rb` (`MAX_TAG_COUNT`, `MAX_CHANGED_TAGS`, `validate_changed_tags`)
- Undoing a post version (`PUT /post_versions/<id>/undo`) that would leave the post invalid changes nothing and answers the post's validation errors, no longer a 500. "Undo selected" stops at the first failure and says "n/m changes undone. Error: …".
  Source: `app/models/post_version.rb` (`undo!`), `app/controllers/post_versions_controller.rb` (`undo`), `app/javascript/src/javascripts/post_version.js`; `ca80b23`, `a59c901`

## Conflicts
- MistypedTagFixer `CLAUDE.md`: `search[name_or_alias_matches]` "took 1.5–2 s on the site against 0.2 s each" (live 2026-12-07, site at `61ca1b8`). At `75a7dcc` the method looks up the alias first, with a comment that the old `OR` form scanned the whole tags table. The measurement may no longer hold; not re-measured, and the fork's history does not show when it changed.
- UploadBountyHelper `scripts/build-bounty.mjs` comment: Danbooru "caps names well below" 170. The cap is exactly 170 (`TagNameValidator::MAX_TAG_LENGTH`); the script's limit is equal, which is harmless.
- Danbooru-Insights `src/core/top-level-tags.ts` comment names "deleted / declined / retired" implications. The status enum (`TagRelationship`, `enum :status`) has no `declined`.
- Danbooru-Insights `src/core/related-tag-rerank.ts`: frequency from "at most 5,000" posts. 5,000 is only the default sample; `search[search_sample_size]` raises it to 10,000.

## Superseded
- Until `c48ecc890` (2026-11-13) `ch:` and `co:` did not add the tag.
- Until `6b167f9` (2026-11-15) `-<category>:x`, `-rating:`, `-source:`, `-newpool:`, `-newfavgroup:`, `-disapproved:` and an unclosed quote stopped the parser, so every tag after them counted as removed.
- Until `8f97937` (2026-11-25) list search params had no 500-item cap.
- Until `284d9c68b` (2026-12-13) `/tags/<x>` took an id only.
- Until `dc8a74e` (2026-12-14) the statuses were the constant `TagRelationship::STATUSES` (same values).
- Until `4e69f7a` (2026-12-16) `search[url_matches]` fetched pages on any site to find a blog on a custom domain.

## Used by
- BottomUpTagRemoval: implication queries (`search[antecedent_name_array][]`, `search[consequent_name_array][]`, `status=active`, `upwardClosure`), Policy B+ (server re-adds implied tags), `tagNameOfToken` / `canonicalToken` (category prefixes, `-gen:`).
- MistypedTagFixer: `checkTag` (`/tags.json` `search[name]`, `/tag_aliases.json` `search[antecedent_name]`), slip lookup (`search[name_regex]`, `search[name_space]`, `search[fuzzy_name_matches]`), `fixTagString` (delta edit), `explicitNames` / `scanTerms` (prefixes, `-tag`).
- Danbooru-Insights: `core/top-level-tags.ts` (`antecedent_name_comma` + `status=active`), `core/sub-tag-resolver.ts` (`consequent_name_comma`), `core/related-tag-rerank.ts` and `apps/tag-analytics-data.ts` (`/related_tag.json`; category 1 for the tag dashboard's Top Artists and the user dashboard's remote Artist pie, category 3 with `ordfav:` for Fav_Copy), At a glance's tag cards (`/tags.json` `search[name]`, `post_count`), the `*_text` translation pie (`MAX_WILDCARD_TAGS`), `core/analytics-data-manager.ts` (`/tags.json` `name_comma`, `/tag_aliases.json`).
- Danbooru-Personal-Favorite-Pages: `features/page-status.ts` (tags `name_space`, `is_deprecated`, `post_count`; artists `search[id]`, `tag_alias[consequent_name]`), `features/wiki-alias.ts` (aliases `antecedent_name_space`, artists `name_space` + `is_deleted=false`), `integrations/alias.ts` (alias notice), `model/target.ts` (`wikiTagOf`, `wikiPathOf`), `features/tag-memo/` (lookups, artist twin, 1,250 tags), `config.ts` (`TAG_CATEGORY`, `SEARCH_LIST_MAX`).
- UploadBountyHelper: `scripts/build-bounty.mjs` (`MAX_TAG_NAME_LENGTH`, aliases by `antecedent_name_array[]`, `/artists.json`, `/tags.json` `post_count`).
- HighlightImportantTags: history links to `/wiki_pages/<tag>` with `~` before a title of digits.
