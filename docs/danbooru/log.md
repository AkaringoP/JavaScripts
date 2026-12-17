# Log

What changed on Danbooru, and which earlier beliefs turned out wrong, newest first. A date is the day the commit reached `master` (`git log --format=%cd`); a change whose commit the fork does not hold is dated by the commits it falls between. The pages carry the details; this is the list to read after a gap.

## Changes on Danbooru

| Date | Change | Source | Page |
|---|---|---|---|
| 2026-12-17 | Live site runs `dcf6114`, which the fork does not hold yet | live, `status.json` | [README](README.md) |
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
