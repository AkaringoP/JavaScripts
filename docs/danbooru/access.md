# Who may open which page

Checked against danbooru `2ba6c60` (2026-12-23), the commit the live site ran on 2026-12-24: every GET route in `config/routes.rb` against its policy in `app/policies/`. The changes to both up to `dbde9fb` (2026-12-29), live that day, are in.

## Facts

### How Danbooru decides and answers
- Access is decided per controller action by a policy (`authorize`), not by the address. The defaults: listing and showing are open to everyone (`index?` true, `show?` = `index?`); creating and updating need a Member or above who is neither banned nor Restricted (`unbanned?`), and `new?` / `edit?` follow them.
  Source: `app/policies/application_policy.rb`
- A page the account may not open is a 403 with the template `static/access_denied` ("Access denied"); a record that does not exist a 404; a search over the tag limit, an unreadable search value or a failed validation a 422. JSON gets `{"success": false, "error", "message", "backtrace"}` with the same status.
  Source: `app/controllers/application_controller.rb` (`rescue_exception`, `render_error_page`)
- Some pages ask for the password again first: a redirect to `/session/confirm_password?url=…` when the login is not recent (`requires_reauthentication`). `/api_keys`, `/ip_bans`, `/site_credentials`, `/ip_geolocations`, `/user_actions`, `/admin/dmca_requests`, `/emails`, another user's email or events, the 2FA and backup code pages, `/bans/new`, a name change, `/users/<id>/deactivate|promote|demote`.
  Source: `app/controllers/application_controller.rb` (`requires_reauthentication`) and those controllers, at `dbde9fb`
- An Approver or above without 2FA is sent to `/users/<id>/totp/edit` from every page, and gets a 403 on JSON, when the site requires it (`require_2fa_for_approvers?`; the live setting is not known).
  Source: `app/controllers/application_controller.rb` (`require_2fa`), `app/models/user.rb` (`requires_2fa?`); `d89f730a6`
- Every error page, whatever the controller that raised it, has `<body class="c-static a-error">` with `data-controller="static"` and `data-action="error"`. The catch-all 404 for an address with no route is `static#not_found` (`a-not-found`).
  Source: `app/helpers/application_helper.rb` (`body_attributes`), `config/routes.rb` (`match "*other"`)
- Levels: see [search-tag-limit.md](search-tag-limit.md). A Restricted or banned account still reads what a Member reads; only writing is closed to it.
  Source: `app/policies/application_policy.rb` (`unbanned?`)

### Pages by who may open them
- **Everyone, logged out included**: posts and post searches, `/posts/random`, `/posts/<id>/events|favorites|replacements|artist_commentary`, `/explore/posts/*`, artists, `/artist_urls`, `/artist_versions`, wiki pages and `/wiki_page_versions`, tags, `/tag_aliases`, `/tag_implications`, `/tag_versions`, pools, `/pool_versions`, comments, notes, `/note_versions`, `/artist_commentaries`, `/artist_commentary_versions`, `/post_versions`, `/post_events`, `/post_flags`, `/post_appeals`, `/post_approvals`, `/post_disapprovals`, `/post_replacements`, `/bulk_update_requests`, `/forum_topics`, `/forum_posts`, `/bans`, `/mod_actions`, `/user_feedbacks`, `/users`, `/users/<id>`, `/media_assets`, `/media_metadata`, `/ai_tags`, `/dtext_links`, `/jobs`, `/moderator/dashboard`, `/status`, `/statistics`, `/metrics`, `/upgrade`, `/dmca`, the static pages.
  Source: the policies of those controllers, which leave `index?` / `show?` at the default; `app/policies/moderator_dashboard_policy.rb` (empty)
- **Any logged-in account**: `/reports/<id>`, `/iqdb_queries` and `/posts/<id>/similar`, `/source`, `/user_name_change_requests`, `/moderation_reports` (its own reports only).
  Source: `report_policy.rb`, `iqdb_client_policy.rb`, `source_policy.rb`, `user_name_change_request_policy.rb`, `moderation_report_policy.rb`
- **The account itself only**: `/dmails` and `/dmails/<id>` (a Moderator also a reported one), `/saved_searches`, `/api_keys`, `/login_sessions` (where the account is logged in; `/login_sessions/<id>` redirects to the list), `/settings` (`/users/<id>/settings`: also a Superadmin), `/users/<id>/email` (also a Superadmin, of a lower level), `/users/<id>/password/edit`, `/users/<id>/totp/edit`, `/users/<id>/backup_codes`, `/users/<id>/change_name`, `/users/<id>/deactivate`, `/users/custom_style`, `/user_upgrades/<id>` (recipient or purchaser), `/profile`.
  Source: `dmail_policy.rb`, `saved_search_policy.rb`, `api_key_policy.rb`, `login_session_policy.rb` (`82111b446`), `settings_policy.rb`, `email_address_policy.rb`, `backup_code_policy.rb`, `user_policy.rb`, `user_upgrade_policy.rb`
- **The account itself, or a Moderator**: `/uploads/<id>` and its assets, `/upload_media_assets/<id>`.
  Source: `upload_policy.rb`, `upload_media_asset_policy.rb`
- **By the record**: a forum topic by its `min_level`, and with it its posts and the BUR on them (see [forum-and-burs.md](forum-and-burs.md)); `/favorite_groups/<id>` when public, else its owner or a Superadmin; `/mod_actions/<id>` by its category; `/post_votes/<id>` its voter, or anyone for an upvote of a user without private favorites; `/comment_votes/<id>` its voter or a Moderator; `/media_assets/<id>/<variant>` only when the post is visible to the viewer.
  Source: `forum_topic_policy.rb`, `forum_post_policy.rb`, `bulk_update_request_policy.rb`, `favorite_group_policy.rb`, `mod_action_policy.rb`, `post_vote_policy.rb`, `comment_vote_policy.rb`, `media_asset_policy.rb`
- **Approver and above**: `/modqueue`.
  Source: `modqueue_policy.rb`
- **Moderator and above**: `/ip_bans`, `/ip_addresses/<ip>`, `/ip_geolocations`, `/user_actions` and `/users/<id>/actions`, `/users/<id>/promote` and `/demote`, `/bans/new`.
  Source: `ip_ban_policy.rb`, `ip_address_policy.rb`, `ip_geolocation_policy.rb`, `user_action_policy.rb`, `user_policy.rb` (`promote?`), `ban_policy.rb`
- **Admin and above**: `/news_updates`, `/site_credentials` (a private credential: its creator), `/admin/users/<id>/edit`. **Superadmin**: `/emails`, `/admin/dmca_requests`, `/good_job`.
  Source: `news_update_policy.rb`, `site_credential_policy.rb`, `dmca_request_policy.rb`, `email_address_policy.rb` (`c20ae868a`), `config/initializers/good_job.rb`
- **Logged out only**: `/users/new`, `/password_reset`. **Nobody**: `/upgrade_codes`, `/user_upgrades/<id>/payment`.
  Source: `user_policy.rb` (`new?`), `password_reset_policy.rb`, `upgrade_code_policy.rb`, `user_upgrade_policy.rb`

### Lists that open for everyone but show less
- A list is not refused for what it would hold: its rows are narrowed to what the viewer may see (`visible`). `/uploads`, `/upload_media_assets`, `/user_events`, `/forum_topic_visits`, `/user_upgrades`, `/rate_limits`: the account's own (Moderators: uploads of everyone, events of lower levels). `/moderation_reports`: its own, all for a Moderator. `/favorites`: its own and those of users without private favorites (an Admin: all). `/forum_topics`, `/forum_posts`, `/forum_post_votes`, `/reactions`: without what is above the viewer's level. `/user_feedbacks`: without deleted ones below Moderator.
  Source: the `visible` method of `upload_policy.rb`, `user_event_policy.rb`, `forum_topic_visit_policy.rb`, `user_upgrade_policy.rb`, `rate_limit_policy.rb`, `moderation_report_policy.rb`, `favorite_policy.rb`, `forum_post_vote_policy.rb`, `reaction_policy.rb`, `user_feedback_policy.rb`
- A search by a field the viewer may not see gives the viewer's own rows or none, not an error (`visible_for_search`): flags by flagger, disapprovals by user, post events by creator, users by `updated_at` or `favorite_count`, jobs by their parameters.
  Source: `post_flag_policy.rb`, `post_disapproval_policy.rb`, `post_event_policy.rb`, `user_policy.rb`, `background_job_policy.rb`
- A post's page opens for everyone; its image is withheld when the post is hidden from the viewer (see [posts-api.md](posts-api.md), `Post#visible?`).

### Secrets carried in an address
- `/dmails/<id>?key=…` reads that message without logging in (a signed id, purpose `dmail_link`).
  Source: `app/controllers/dmails_controller.rb` (`show`)
- `/users/<id>/email/verify?email_verification_key=…`, `/password_reset/edit?user[signed_id]=…`, `/login_verification/new?signed_login_event=…` (and `/login?signed_login_event=…`, which redirects there), `/maintenance/user/email_notification?user_id=…&sig=…` (unsubscribes), `/redeem?code=…` and `/upgrade_codes/redeem?code=…`.
  Source: `emails_controller.rb`, `password_resets_controller.rb`, `login_verifications_controller.rb`, `sessions_controller.rb`, `maintenance/user/email_notifications_controller.rb`, `upgrade_codes_controller.rb`
- `api_key` and `login` authenticate any request as query parameters. No other GET parameter is a credential.
  Source: `app/logical/session_loader.rb`; a search of `app/controllers` for `signed`, `verifier`, `key`, `sig`, `code`, `token` at `2ba6c60`

### Forms and redirects an address does not give away
- GET pages that are forms without ending in `/new` or `/edit`: `/users/<id>/promote`, `/users/<id>/demote`, `/users/<id>/change_name` (action `new`), `/users/<id>/deactivate`, `/dmca` (action `new`), `/settings` (action `show`). `/upgrade` is `user_upgrades#new` (`data-action="new"`) though it is a page to read.
  Source: `config/routes.rb`
- Redirects: `/users/<id>/edit` → `/users/<id>/settings`; `/users/<id>/api_keys` → `/api_keys`; `/wiki_pages/show_or_new?title=x` → `/wiki_pages/x` (it is a route of its own, not a wiki titled `show_or_new`); `/artists/show_or_new?name=x` → the artist or the new-artist form; `/uploads/batch` → `/uploads/new`; `/user_upgrades/new` → `/upgrade`; `/.well-known/change-password` → `/password/edit`; `/maintenance/user/deletion` → `/users/deactivate`; `/delayed_jobs` → `/jobs`; the old `/post/…`, `/artist/…`, `/pool/…`, `/forum/…`, `/tag/…`, `/user/…`, `/wiki/…`, `/help/…` addresses.
  Source: `config/routes.rb`, `app/controllers/wiki_pages_controller.rb` (`show_or_new`)

## Conflicts
- None known.

## Superseded
- Until `82111b446` (2026-12-29) there was no `/login_sessions`.
- Until `c20ae868a` (2026-12-29) `/emails` was open to Moderators, and `/users/<id>/email` to a Moderator for a lower level.
- Until `f50f1971c` (2026-12-26) `/moderator/post/posts/<id>/confirm_move_favorites` was a form for Approvers; the "move favorites" feature is gone.

## Used by
- Danbooru-Personal-Favorite-Pages: `DENY_RULES`, `STRIPPED_PARAMS`, `TOKEN_PARAMS`, `ACCOUNT_SUBPAGES` and `FORM_ACTIONS` in `src/config.ts` (what may be saved: by the address, never by who may open it); `integrations/current-page.ts` (an error page, `static` / `error`, is not saved); `features/watch-view.ts` (`REFUSAL_MESSAGES`: a 403 or 422 when a watch is turned on); `features/page-status.ts` (`missing` for what is hidden from the account); `WATCHABLE_LISTS` (all open to any logged-in account). Known and left: `/upgrade` is refused by the navbar's save as a form; the moderator forms above can be saved; `/wiki_pages/show_or_new` is read as a wiki title.
