# Forum topics, forum posts and bulk update requests

Checked against danbooru `957c3be` (2026-12-27), the commit the live site runs since 2026-12-28.

## Facts

### Topics and posts
- `/forum_topics.json` lists the topics the viewer may see, newest `updated_at` first; the JSON list includes deleted topics (`is_deleted: true`), the HTML list hides them by default.
  Source: `app/controllers/forum_topics_controller.rb` (`index`, `defaults: { … is_deleted: "false" }` for HTML only), `app/models/forum_topic.rb` (`default_order`)
- Topic search params: the columns `id`, `is_sticky`, `is_locked`, `is_deleted`, `category`, `min_level`, `title`, `response_count`, `creator`, `updater`; plus `search[is_private]`, `search[status]` (`pending`, `approved`, `rejected`, from the topic's BURs), `search[is_read]`, `search[is_ignored]`, `search[order]` (`sticky`, `id`).
  Source: `app/policies/forum_topic_policy.rb` (`searchable_attributes`), `app/models/forum_topic.rb` (`search`, `scope :pending/:approved/:rejected`)
- Categories: 0 General, 1 Tags, 2 Bugs & Features, 3 Q&A, 4 Contests.
  Source: `app/models/forum_topic.rb` (`enum :category`)
- `response_count` is the topic's number of posts. It goes up when a post is made and down only when one is destroyed; a deleted (hidden) post still counts.
  Source: `app/models/forum_post.rb` (`update_topic_updated_at_on_create`, `update_topic_updated_at_on_destroy`, `delete!`)
- A topic page holds 20 posts by default (`posts_per_page`), at most 200 whatever `?limit=` says, pages up to 5,000. `ForumTopic#last_page` = `ceil(response_count / 20)`.
  Source: `app/controllers/forum_topics_controller.rb` (`show`, `max_limit: 200, page_limit: 5_000`), `config/danbooru_default_config.rb` (`posts_per_page`), `app/models/forum_topic.rb` (`last_page`)
- Danbooru has no `page=last`: a page that is not a number or `a`/`b` cursor reads as page 1.
  Source: `app/logical/pagination_extension.rb` (`paginate`, `page.to_i`)
- `/forum_posts/<id>` (HTML) redirects to its topic page with `#forum_post_<id>`.
  Source: `app/controllers/forum_posts_controller.rb` (`show`), `app/models/forum_post.rb` (`forum_topic_page`)
- `/forum_posts/<id>.json` answers the post itself, `only=` honoured (`id,creator_id,body`), logged out too when its topic is public and the post is not deleted; `body` keeps the DText as written, with CRLF line ends.
  Source: `app/controllers/forum_posts_controller.rb` (`show`), `app/policies/forum_post_policy.rb` (`show?`); danbooru `f7128f8`, live 2026-12-25 (anonymous)
- `/forum_posts.json` lists posts newest id first; search by `search[topic_id]`, `search[creator_id]`, `search[is_deleted]`, `search[body_matches]` (full text), `search[linked_to]` (a wiki title), `search[linked_to_forum_post]`.
  Source: `app/policies/forum_post_policy.rb` (`searchable_attributes`), `app/models/forum_post.rb` (`search`), `app/logical/concerns/searchable.rb` (`default_order`)
- Deleting a topic deletes all its posts; undeleting brings them back.
  Source: `app/models/forum_topic.rb` (`update_posts_on_deletion_or_undeletion`)
- A topic created without `forum_topic[original_post_attributes]`, or with an empty body in it, fails validation; it is not a 400.
  Source: `app/controllers/forum_topics_controller.rb` (`create`, `original_post_params`); `53aedcddd`, `188c0d783`
- A forum post and a comment hold at most 1,000 lines, `[expand]` blocks included ("can't be more than 1000 lines long"), and are shown whole. A ban without a reason, a feedback without a body, a BUR without a script and a pool whose name is set to null fail validation instead of a 500.
  Source: `app/models/forum_post.rb`, `app/models/comment.rb` (`dtext_attribute :body, media_embeds: { max_lines: 1000, … }`), `app/logical/dtext_validator.rb`; `bdd4581e3`, `f7002dbe7`, `79064cd6e`
- Forum posts, comments, dmails, pool descriptions and BUR reasons hold at most 1,000 links (wiki, external, forum and embeds together; a forum post at most 25 to forum posts or topics), each at most 2,048 bytes. Text already over a limit can still be edited as long as no link is added.
  Source: `app/logical/dtext_validator.rb` (`validate_links_and_mentions`), `MAX_LINKS` in `app/models/{forum_post,comment,dmail,pool}.rb`, `app/models/forum_post.rb` (`MAX_FORUM_LINKS`), `app/models/bulk_update_request.rb`, `app/models/dtext_link.rb` (`MAX_LINK_LENGTH`); `9116f0b1e`, `2d43eb098`, `a0aafe3e6`, `4c145ad57`, `0b9900d4e`

### Who sees what
- A topic has a `min_level` (`None` or a user level name); a viewer sees it only when their level is at least that. This holds for every level, Moderators included (an Admin topic is hidden from a Moderator).
  Source: `app/policies/forum_topic_policy.rb` (`visible`, `show?`), `app/models/forum_topic.rb` (`enum :min_level`)
- Below Moderator, deleted forum posts are left out of `/forum_posts.json` and refused on their own; a topic's posts are seen only when the topic is.
  Source: `app/policies/forum_post_policy.rb` (`visible`, `show?`, `show_deleted?`)
- A deleted topic is still shown to anyone who may see its level.
  Source: `app/policies/forum_topic_policy.rb` (`show?`)

### Read state
- A topic is read for a user when (a) it is ignored, or (b) their visit (status `normal`) is at or after the topic's `updated_at`, or (c) their `last_forum_read_at` is at or after it and the topic is not marked unread. `search[is_read]=false` lists the rest.
  Source: `app/models/forum_topic.rb` (`read_by_user`, `unread_by_user`, `is_read?`)
- Opening a topic as HTML marks it read for a logged-in user (an ignored one stays ignored; a marked-unread one becomes normal). The JSON does not. When nothing visible is left unread, the whole forum is marked read.
  Source: `app/controllers/forum_topics_controller.rb` (`show`, `request.format.html?`), `app/models/forum_topic.rb` (`mark_as_read!`)
- Visit statuses: `normal`, `unread` (unread until opened again or the forum is marked read), `ignored` (always read). Set by `PUT /forum_topics/<id>/visit` with `forum_topic_visit[status]`, logged in only.
  Source: `app/models/forum_topic_visit.rb`, `app/controllers/forum_topic_visits_controller.rb` (`update`), `app/policies/forum_topic_visit_policy.rb`
- `POST /forum_topics/mark_all_as_read` sets `last_forum_read_at` to now and drops visits that are not ignored.
  Source: `app/controllers/forum_topics_controller.rb` (`mark_all_as_read`), `app/models/forum_topic_visit.rb` (`prune!`)
- The "Mark all as read" link (`data-shortcut="shift+r"`) is offered on the forum's lists only, not inside a topic; the action itself is unchanged.
  Source: `app/views/forum_topics/_secondary_links.html.erb` (`@forum_topic.nil?`)
- An anonymous viewer has no visits and no `last_forum_read_at`, so `search[is_read]=false` gives every visible topic; a request sent without the session cookie is anonymous.
  Source: `app/models/forum_topic.rb` (`read_by_user`, default `2000-01-01`)
  Live: 2026-12-07 (MistypedTagFixer, Tampermonkey for Firefox for Android), logged in, the userscript's own fetch went without the cookie; see [session-and-csp.md](session-and-csp.md)
- `search[is_read]=false` answers by the account's own read state.
  Live: 2026-12-03 (Danbooru-Personal-Favorite-Pages), logged in

### Bulk update requests
- Statuses: `pending`, `approved`, `rejected`, `processing`, `failed`. `search[status]` takes a comma list.
  Source: `app/models/bulk_update_request.rb` (`enum :status`, `search`)
- Search by `search[forum_topic_id]` and `search[forum_post_id]` (numeric, lists like `1,2`), `search[user_id]` / `search[user_name]`, `search[approver_id]` / `search[approver_name]`, `search[tags_include_any]` / `_include_all` (`tags` is an array column), `search[script_like]` / `_matches`; `search[can_approve]`; `search[order]` defaults to `status_desc`.
  Source: `app/policies/bulk_update_request_policy.rb` (`searchable_attributes`), `app/models/bulk_update_request.rb` (`search`)
- A forum post has at most one BUR (`has_one :bulk_update_request`); a BUR may also have only a topic, or neither.
  Source: `app/models/forum_post.rb`, `app/models/bulk_update_request.rb` (`belongs_to :forum_topic/:forum_post, optional`)
- A BUR is listed only when its forum post is visible to the viewer; one with no post, only when its topic is visible and, below Moderator, not deleted. So below Moderator a BUR whose post or topic was deleted is left out.
  Source: `app/policies/bulk_update_request_policy.rb` (`visible`, `show?`)
- A BUR cannot be approved while another one that is being processed changes one of its tags, or the `_(cosplay)` or `_(style)` tag of one it aliases or renames.
  Source: `app/models/bulk_update_request.rb` (`validate_approval`); `f53ea2e9e`

## Conflicts
- Danbooru-Personal-Favorite-Pages `CLAUDE.md` and `src/features/page-status.ts`: "a deleted forum post, a topic above the account's level and a BUR whose post was deleted are left out for accounts below Moderator". The first and third hold; a topic above the account's level is left out for every level (`ForumTopicPolicy#visible`), not only below Moderator. Also left out below Moderator: a BUR with no post whose topic was deleted. Behaviour of the script is unaffected (an answer that leaves a row out reads as `missing`).

## Superseded
- Until `bdd4581e3` and `f7002dbe7` (2026-12-19, live 2026-12-22) a forum post or a comment could show 500 lines outside `[expand]` blocks and 1,000 in all, and a longer one saved earlier was cut off when shown ("This message is too long and has been cut off.").
- Until `24ea092` (2026-11-23) a topic page took up to 1,000 posts (`?limit=1000`).
- Until `2734d2c` (2026-12-09) there was no ignore or mark-unread; a visit had no status, and `search[is_ignored]` did not exist.
- Until `3358034` (2026-12-16) "Mark all as read" (shift+r) was offered inside a topic too.
- Until `dc8a74e` (2026-12-14) the BUR statuses were the constant `BulkUpdateRequest::STATUSES` (same values).

## Used by
- Danbooru-Personal-Favorite-Pages: `boot/document-start.ts` (latest forum page from `only=response_count`, `FORUM_LIMIT_MAX`), `features/page-status.ts` (topics `is_deleted`, `is_locked`; pending BURs by `forum_topic_id`; forum posts and their BUR by `forum_post_id`; `BUR_STATUSES`; `missing`), `features/watch-check.ts` (unread topics, `search[is_read]=false`, `claimTopicCheck`), reading a topic on a visit (`mark_as_read!`), `features/danbooru-api.ts` (`pageFetch`).
- UploadBountyHelper: `scripts/build-bounty.mjs` (`/forum_posts.json?search[topic_id]=`, `limit=1000`, numbered pages), the forum popover on `/forum_topics/24186`.
- Danbooru-Insights: the activity feed's `forum` type (`/forum_posts.json` by `search[creator_id]`), `core/analytics-data-manager.ts` (`search[body_matches]`); the update notice, `core/update-check.ts` (the first post of the script's topic by id, `/forum_posts/<id>.json?only=id,creator_id,body`, every five minutes at most: the versions under its "Latest edits" heading).
