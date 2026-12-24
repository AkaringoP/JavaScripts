# Log

What changed on Danbooru, and which earlier beliefs turned out wrong, newest first. A date is the day the commit reached `master` (`git log --format=%cd`); a change whose commit the fork does not hold is dated by the commits it falls between. The pages carry the details; this is the list to read after a gap.

## Changes on Danbooru

| Date | Change | Source | Page |
|---|---|---|---|
| 2026-12-22 | The settings page has its own controller: `/users/<id>/edit` redirects to `/users/<id>/settings`, `<body>` is `c-settings a-show` (was `c-users a-edit`), JSON updates go inside `user` (live 2026-12-24) | `1c5695acf` | [session-and-csp](session-and-csp.md) |
| 2026-12-22 | The colored tag input beta's `div.colored-tag-input` is inside the tag box's `div.input`, not round it; the overlay and the textarea both fill it, with no ResizeObserver (live 2026-12-24) | `80bc0c00c` | [markup](markup.md) |
| 2026-12-22 | Every page brought up to `f3daafd` (2026-12-21), the commit the live site runs (`status.json` read 2026-12-22, image built 00:17 UTC): the changes of `dcf6114..f3daafd` listed below, each checked against the source at that commit, and the cited files' diffs read | live, `status.json` | [README](README.md) |
| 2026-12-22 | Checked for Danbooru-Insights v10: a report names a user only by `pretty_name`, found again with `/users.json` `search[name_comma]` (exact) or `search[name]`; post #1's party hat (`is_danbirthday?`) follows the viewer's time zone | `app/models/user.rb`, `app/helpers/posts_helper.rb`, `f7128f8` | [counts-and-reports](counts-and-reports.md), [markup](markup.md) |
| 2026-12-21 | The tag edit window (Shift+E) is `dialog#edit-dialog.dialog-component`, in the page from the start and moved to `<body>` when first opened, not a jQuery UI dialog; jQuery UI's dialog and button widgets and the `.ui-dialog*`, `.ui-button*`, `.ui-widget-overlay` styles are gone (live 2026-12-22) | `8ac39909d`, `b34803c30` | [markup](markup.md) |
| 2026-12-21 | A login from a new location is verified on `/login_verification/new?signed_login_event=…` with a button (`POST /login_verification`); `/login?signed_login_event=…` redirects there (live 2026-12-22) | `b9bf6edf0`, `90a061b97`, `0b0414d7b` | [session-and-csp](session-and-csp.md) |
| 2026-12-20 | A range list over 1,000 items and a range value that cannot be read (`search[id]=abc`, `score:foo`, a bad date, MD5 or ratio) answer 422 instead of matching nothing (live 2026-12-22) | `4948f7c2c`, `578d0a6bd` | [pagination](pagination.md), [posts-api](posts-api.md) |
| 2026-12-20 | Time searches take no bare numbers; `_gt` / `_lt` / `_eq` dates are read in the account's time zone, and a value they cannot read is a 422 (live 2026-12-22) | `fb45db307`, `6ddfcc069`, `b88a38277` | [pagination](pagination.md) |
| 2026-12-20 | A tag edit skips a metatag whose value cannot be read; saved searches and BUR mass updates with one fail validation (live 2026-12-22) | `4948f7c2c`, `282c622f2` | [posts-api](posts-api.md) |
| 2026-12-20 | Publicly cached answers write their times in the site's default zone; `/autocomplete.json` is cached publicly for metatags and wildcards too, so more answers come without `X-Rate-Limit` (live 2026-12-22) | `0e4e570f9`, `462d0f959` | [posts-api](posts-api.md), [rate-limits](rate-limits.md) |
| 2026-12-20 | The API key pages moved from `/users/<id>/api_keys` to `/api_keys`; the old list and new addresses redirect (live 2026-12-22) | `2249e39c3` | [session-and-csp](session-and-csp.md) |
| 2026-12-20 | The post's image area is drawn by `PostMediaComponent` (same markup); the note form pages use it, so they follow the blacklist, and the blur is on `.image-container picture img`, not `#image` (live 2026-12-22) | `4665215ae`, `da06944e4` | [markup](markup.md), [notes](notes.md) |
| 2026-12-19 | Forum posts and comments have one limit of 1,000 lines (the 500 outside `[expand]` is gone) and are shown whole; missing required fields on bans, feedbacks, BURs and pools fail validation instead of a 500 (live 2026-12-22) | `bdd4581e3`, `f7002dbe7`, `79064cd6e` | [forum-and-burs](forum-and-burs.md) |
| 2026-12-19 | A user's own settings are saved by `PUT /settings`; the `posts.status` column is written but kept out of the API (live 2026-12-22) | `f07b258ab`, `d2a788c12` | [session-and-csp](session-and-csp.md), [posts-api](posts-api.md) |
| 2026-12-19 | Tab panels are the Alpine component `tabPanel`; the settings page's tabs are links (`/settings?tab=<slug>`) that select the tab and put it in the address | `cbaca6aea`, `a9c8add70` | [markup](markup.md) |
| 2026-12-19 | Notes got HTML pages (`/notes/new`, `/notes/<id>/edit`); "Add note" (`a#translate`) links to `/notes/new?note[post_id]=<id>` instead of `#`; a note without a position fails validation instead of a 500 | `d47b7ec82`, `0d38dd78e`, `8a5a1bd44` | [notes](notes.md), [markup](markup.md) |
| 2026-12-18 | The note edit window moved from a jQuery UI dialog (`.ui-dialog.note-edit-dialog`) to `dialog.dialog-component.note-edit-dialog`, loaded from `/notes/new.js?note[post_id]=<id>` and removed from the DOM on close; clicking another note while it is open switches to that note. The only jQuery UI dialog left is the tag edit dialog | `7be4f95eb`, `32caebe20`, `d47b7ec82` | [notes](notes.md), [markup](markup.md) |
| 2026-12-18 | `Danbooru.Dialog.load` returns a promise of the dialog and can preload (`show: false`) and cache (`cache: true`) its HTML | `7be4f95eb` | [markup](markup.md) |
| 2026-12-18 | The artist commentary on a post is a tab panel (`.tab-panel-component` in `#artist-commentary`); the `#original-artist-commentary` / `#translated-artist-commentary` ids and `menu#commentary-sections` are gone | `6a1e0f84c`, `d4ea27fc6` | [markup](markup.md) |
| 2026-12-18 | DText wiki links without a tag keep `dtext-tag-does-not-exist` but lose the dotted underline and title; links to empty tags say "This tag has no posts" | `7feb8b20e`, `f0e30b4b2`, `3e10d7916` | [markup](markup.md) |
| 2026-12-18 | Malformed params answer 400 or 422 instead of 500: a model-named param that is not a hash (GET too), a `tags` that is not a string, id params that are arrays or hashes, numbers out of range, exact-match search values the attribute cannot hold | `6a8995b9a`, `6580e9c69`, `7208e7f66`, `49e067696`, `c7d43a33f` | [session-and-csp](session-and-csp.md), [pagination](pagination.md) |
| 2026-12-18 | A forum topic created without an original post, or with an empty one, fails validation instead of answering 400 | `53aedcddd`, `188c0d783` | [forum-and-burs](forum-and-burs.md) |
| 2026-12-18 | `/posts` no longer reads `post[tags]` as the search when `tags` is missing; such an address lists every post (live from `745ef3c`, 2026-12-19) | `0dd2471` | [posts-api](posts-api.md) |
| 2026-12-18 | Checked: the source URL parsers' `site` declarations (158 sites, their domains and the shared ones) are unchanged from `dcf6114` to `f7128f8` | `app/logical/source/url/*.rb` | [posts-api](posts-api.md) |
| 2026-12-17 | Failed tag-script and quick-edit updates are collected in `Danbooru.Post.update_errors` and shown together in `#notice` (up to 5, then "and N more"); request failures (403, 429) are no longer silent | `d4ebe3d` | [markup](markup.md) |
| 2026-12-17 | Undoing a post version that would make the post invalid answers a validation error, no longer a 500 | `ca80b23`, `a59c901` | [tags-and-wiki](tags-and-wiki.md) |
| 2026-12-17 | Every page rechecked against `dcf6114`, the live site's commit (fetched through the fork by id) | live, `status.json` | [README](README.md) |
| 2026-12-16 | Announced: the XML API is turned off on 2027-01-15, leaving JSON as the only API format (not in the code yet at `f3daafd`, 2026-12-21) | live, forum topic #39152 | [session-and-csp](session-and-csp.md) |
| 2026-12-16 | `/source` no longer sends requests to sites Danbooru does not know (custom-domain Tumblr, Misskey, Carrd…) unless `upload_media_asset_id` or `post_id` names a visible upload or post whose source is that URL; redirects are followed only to the same host or a known site; artist URL searches match a custom domain only when an artist lists it | `4e69f7a`, `63dbeda` | [uploads](uploads.md), [tags-and-wiki](tags-and-wiki.md) |
| 2026-12-16 | `/artists/new` no longer takes `artist[source]`; the "Create new artist" link passes the name, other names and URLs itself; the missing-artist-tag warning lost its link | `ecbd61c` | [uploads](uploads.md) |
| 2026-12-16 | A `parent:` metatag or `post[parent_id]` that is not a post id fails the edit (it was read as its leading digits; an empty `parent:` is ignored, it removed the parent); swapping with a child needs the right to edit the child | `e89107b`, `f7002aa`, `641bc07` | [posts-api](posts-api.md), [tags-and-wiki](tags-and-wiki.md) |
| 2026-12-16 | `media_asset.file_key` is 12 characters (9 before) and every key was made again; scripts to rename image files from MD5 to file key exist; image URLs still use the MD5 on 2026-12-17 | `babc2ef`, `69211f5`, `dcf6114`; live | [posts-api](posts-api.md) |
| 2026-12-16 | `ratio:` takes only `16:9`, `16/9` or a decimal; other values, oversized numbers included, match nothing | `c2f112f` | [posts-api](posts-api.md) |
| 2026-12-16 | `ratio:` skips assets with no height (it divided by zero); huge `filesize:`, `age:` and `date:` values no longer raise | `97e6781dd`, `65989b6e0` | [posts-api](posts-api.md) |
| 2026-12-16 | Copy Link items carry the real URL in `href` and copy through `$copyLink($event)`; page scripts leave Ctrl / ⌘ / Shift / Alt clicks to the browser | `cb3f566`, `663b1a9`, `57e5575` | [markup](markup.md) |
| 2026-12-16 | `<body>` lost `data-current-user-ip-addr`; `Post.LOW_TAG_COUNT` / `HIGH_TAG_COUNT` removed | `bbd2965`, `5265c3a` | [markup](markup.md) |
| 2026-12-16 | "Mark all as read" (shift+r) is no longer offered inside a forum topic | `3358034` | [forum-and-burs](forum-and-burs.md) |
| 2026-12-16 | Malformed requests rejected outside a controller get their own status (mostly 400) and a bare error page or JSON chosen by the path's extension, no longer a 500 | `00d461a`, `3af45f2`, `f9f9870`, `57f1ce0` | [session-and-csp](session-and-csp.md) |
| 2026-12-15 | The profile statistics' "User Activity" row lost an unclosed `td`; `/comments/<id>.atom` answers 406, not 500 | `c38a6a3`, `c38cd60` | [markup](markup.md), [session-and-csp](session-and-csp.md) |
| 2026-12-15 | The upload page's status checks try a failed request again with a doubling wait, five tries in all, then stop with an error notice (they stuck or looped for ever before); `FileUploadComponent.POLL_DELAY` became `Utility.upload_poll_delay` | `f96ec32`, `683b689` | [uploads](uploads.md) |
| 2026-12-14 | Alias, implication, BUR and upload statuses became string enums (the `STATUSES` constants are gone); values and searches unchanged | `dc8a74e` | [tags-and-wiki](tags-and-wiki.md), [forum-and-burs](forum-and-burs.md) |
| 2026-12-15 | The `?` keyboard shortcuts, flag, pool and favorite group dialogs moved from jQuery UI modals (`.ui-widget-overlay`) to the non-modal `<dialog class="dialog-component">`; page shortcuts ignore keys inside any `dialog` / `.ui-dialog`. jQuery UI dialogs are left only in `notes.js` and `posts.js` | `5ea9b78`, `17d830f`, `3e36f46`, `f56266f52` (written 2026-12-05) | [markup](markup.md) |
| 2026-12-15 | The note editor reads `data-body` with `attr` (a body that looks like JSON is kept as text); a `#note-<id>` link to a missing note no longer breaks `notes.js` | `b8ccdd722`, `07e73dc6f` | [notes](notes.md) |
| 2026-12-14 | Seasonal promotion clause (`is_promotion?`: unlimited tags for Member and up) removed | `cd9b4a9` | [search-tag-limit](search-tag-limit.md) |
| 2026-12-13 | `/tags/<name>` looks a tag up by name, `/tags/~<digits>` one whose name is digits | `284d9c68b` | [tags-and-wiki](tags-and-wiki.md) |
| 2026-12-12 or earlier | Reports bucket by and read `from` / `to` in the viewer's account time zone (UTC before); a bare date in `date:` is a whole day (`date:>D` from D+1 00:00, `..D` through D's end) | between `03b398f0a` (2026-11-23) and `cf5a8dbdb` (2026-12-12); changing commits not in the fork | [counts-and-reports](counts-and-reports.md), [posts-api](posts-api.md) |
| 2026-12-11 | Tag box became `TagEditorComponent` (`.tag-editor .tag-count`), replacing `span[data-tag-counter]`; closing the edit dialog stopped calling `show()` on what stands before the tag box. `/post_versions` for one post is ordered by version | `5ae5759`, `842808605` | [markup](markup.md), [uploads](uploads.md) |
| 2026-12-09 | Forum topics can be ignored or marked unread; ignored ones read as read, marked-unread ones as unread | `2734d2c` | [forum-and-burs](forum-and-burs.md) |
| 2026-12-07 | A Firefox userscript's own `fetch` goes without the session cookie and is answered as for a logged-out visitor; writes get 403 | live (MistypedTagFixer, Danbooru-Personal-Favorite-Pages), logged in | [session-and-csp](session-and-csp.md) |
| 2026-12-02 or earlier | `script-src` no longer allows `'unsafe-eval'` | between `bbd9f40` (2026-11-11) and `317f586` (2026-12-02) | [session-and-csp](session-and-csp.md) |
| 2026-12-01 | Account time zones are validated | `1f1e0fe0c` | [markup](markup.md) |
| 2026-11-27 | Saved searches held to their owner's tag limit | `9e1c04d` | [search-tag-limit](search-tag-limit.md) |
| 2026-11-25 | Reports include the whole `to` day (was `BETWEEN`, reaching `to` 00:00) | `cb1bf4c` | [counts-and-reports](counts-and-reports.md) |
| 2026-11-25 | List search params (`_comma`, `_space`, `_array`) capped at 500 items, 422 above | `8f97937` | [pagination](pagination.md) |
| 2026-11-23 | Forum topic pages hold at most 200 posts (1,000 before) | `24ea092` | [forum-and-burs](forum-and-burs.md), [pagination](pagination.md) |
| 2026-11-15 | Reports are for logged-in accounts only; a logged-out request gets 403 | `0b537fc` | [counts-and-reports](counts-and-reports.md), [rate-limits](rate-limits.md) |
| 2026-11-15 | Invalid metatags (`-char:x`, an unclosed quote…) no longer drop every tag after them; `-char:x` means `-x` | `6b167f9` | [tags-and-wiki](tags-and-wiki.md) |
| 2026-11-15 | The edge limit looks like a count per minute (refusals at 181–228 requests in the previous 60 s; not settled) | live (Danbooru-Insights) | [rate-limits](rate-limits.md) |
| 2026-11-13 | `ch:` and `co:` prefixes add the tag on a post edit | `c48ecc890` | [tags-and-wiki](tags-and-wiki.md) |
| 2026-11-13 | The edge's 429 seen as a Cloudflare challenge (`cf-mitigated: challenge`, HTML, no `X-Rate-Limit` or `Retry-After`) | live (Danbooru-Insights) | [rate-limits](rate-limits.md) |
| 2026-11-11 | Inline event handlers and `javascript:` URLs no longer run (CSP with a nonce, no `'unsafe-inline'`) | live (Danbooru-Insights); nonce present at `bbd9f40` | [session-and-csp](session-and-csp.md) |
| 2026-11-10 | Member tag limit 2 → 3; Gold aligned with Platinum (unlimited tags, 9 s statement timeout, was 6 s); anonymous limit set to 2 | `1b08dd4`, `918d8f9`, `a7bf75e` | [search-tag-limit](search-tag-limit.md) |
| 2026-11-06 | Range lists (`id:1,2,3`, `search[id]=`) capped at 1,000 items; past that they match nothing, with no error | `8789843` | [pagination](pagination.md) |
| 2026-11-05 | `/counts/posts.json` gets a rate limit (60 a minute, burst 15) and checks the search tag limit; only Builders may use `estimate_count` / `skip_cache` | `830210f` | [counts-and-reports](counts-and-reports.md), [rate-limits](rate-limits.md) |
| 2026-10-30 | Every search capped at 200 terms; past that it returns nothing | `6cb48e5` | [search-tag-limit](search-tag-limit.md) |
| 2023-10-15 | Forum topic pages allow page 5,000 at every level | `0ec753c` | [pagination](pagination.md) |
| 2022-06-05 | More metatags made free (only `status`, `rating`, `limit` before) | `05df3a1` | [search-tag-limit](search-tag-limit.md) |
| 2022-05-05 | Gold's numbered-page limit 2,000 → 5,000 | `d12485f` | [pagination](pagination.md) |

## Beliefs that turned out wrong

| Found | Belief | What holds | Where it was believed |
|---|---|---|---|
| 2026-12-22 | `order:random` with `limit=1` is a cheap way to one random post of a tag | It sorts every matching post and times out on a large tag (500 after about 4 s); `random:1` picks by the MD5 index (0.18 s on `1girl`) | Danbooru-Insights (tag dashboard Popular Posts, v10 before release; fixed 2026-12-22) |
| 2026-12-22 | A range list over 1000 items (`search[id]=…`, `id:…`) gives an empty list, no error | A 422 since `4948f7c2c` (2026-12-20, live 2026-12-22) | Danbooru-Personal-Favorite-Pages `config.ts`, `danbooru-api.ts` comments (fixed in 2.9.2; `batches` never sends more) |
| 2026-12-22 | The tag edit window is a jQuery UI dialog (`.ui-dialog` round `#edit-dialog`; `.ui-widget-overlay` worth checking) | A `<dialog>` since `8ac39909d`; no jQuery UI dialog on the site since `b34803c30` | Danbooru-Personal-Favorite-Pages `tag-flags.ts`, `shortcuts.ts`, `keys.ts`, `styles.css` (fixed in 2.9.2) |
| 2026-12-17 | Reports and their dates are in UTC | The viewer's account time zone (`Report#dataframe`, `user.time_zone`) | Danbooru-Insights (monthly history, rankings; fixed 2026-12-17), Danbooru-Personal-Favorite-Pages `config.ts` (said US Eastern) |
| 2026-12-17 | Logged-out reports time out at 3 s | They get 403 since 2026-11-15; the 2026-11-14 checks came the day before | Danbooru-Insights (T-310, ranking message; fixed 2026-12-17) |
| 2026-12-17 | The 3 s statement timeout is the logged-out limit | It is every level below Gold, Members included; Gold and above get 9 s | Danbooru-Insights |
| 2026-12-17 | Every rate-limited response carries `X-Rate-Limit` | Publicly cached responses (related tags, autocomplete) drop it | Danbooru-Insights (`rate-lane.ts`; notes fixed 2026-12-17, the code already coped) |
| 2026-12-17 | Danbooru sets no limit on reads | Counts, reports, related tags, artists, autocomplete, sources, IQDB and others are limited; `/posts.json` is not | XSearchAndUpload `README.md` |
| 2026-12-17 | `/posts.json` takes 1,000 rows a page for Gold | 200 for every level | LocateInGallery `CLAUDE.md` (the script uses 200) |
| 2026-12-17 | A second post of the same file is refused | It is merged: the tags are added to the existing post, which the user is sent to | PixivSearchAndUpload and XSearchAndUpload `README.md` |
| 2026-12-17 | The upload pages use Turbo | Danbooru has no Turbo; every page is a full load | UploadBountyHelper `CLAUDE.md` |
| 2026-12-17 | The `?` shortcuts dialog is a jQuery UI modal (`.ui-widget-overlay`) | A non-modal `<dialog>` since 2026-12-15 | Danbooru-Personal-Favorite-Pages `CLAUDE.md` (hotkeys, R31; fixed in 2.7.2, 2026-12-17) |
| 2026-12-17 | Native note boxes compete with page layers at z-index 100–250 | On a post with embedded notes they sit in `div.embedded-notes`, one stacking context at 100 | Danbooru-Mobile-Note-Assist `CLAUDE.md` |
| 2026-12-17 | A topic above the account's level is hidden only below Moderator | Hidden at every level (`ForumTopicPolicy#visible`) | Danbooru-Personal-Favorite-Pages |
| 2026-11-12 | `user:`, `order:`, `has:`, `fav:`, `ordfav:`, `source:` and `gentags:`-style counts are free (forum #33823) | Only `UNLIMITED_METATAGS` are free | Danbooru-Insights v8.0.3 |
| 2026-10-30 | Meta-category tags do not count toward the tag limit | They count | Danbooru-Insights commit `480cab4` |
| 2026-10-29 | The default post search leaves deleted posts out | They are included; only the HTML gallery hides them | Danbooru-Insights v9.8.7 note (Danbooru's own comments still say so) |
