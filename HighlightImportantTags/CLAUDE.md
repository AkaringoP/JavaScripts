# HighlightImportantTags - Claude Instructions

## Overview

Users mark the important tags of a Danbooru post; everyone running the script sees the marks. Per post: 3 **uploader** slots (only the uploader changes them) and 7 **community** slots (any verified user adds or removes). Two parts:

- **`HighlightImportantTags.user.js`**: single-file userscript (GJS). Runs on `/posts/*` (draws marks, lets users mark) and `/important_tags` (admin page over Danbooru's 404). `GM_xmlhttpRequest` to the backend; same-origin `fetch` to Danbooru only for the verification DMail and for user names.
- **`server/`**: Cloudflare Worker + D1 (TypeScript, GTS, `wrangler`). Deployed as `https://hit-api.akaringop.workers.dev`, database `hit`. Holds the marks and enforces every rule.

User-facing documentation: [README.md](README.md). The full design log is `TASK.md` / `TASK.ko.md` (gitignored, local only); the decisions that matter are summarised below so they survive without it.

## Working Principles (extends root [/CLAUDE.md](../CLAUDE.md))

- **The server decides, the script draws.** Every rule (slots, locks, limits, blocks) is enforced in `server/`; the script only shows what the server answers and redraws from the `state` every write returns, refusals included.
- **Check Danbooru's source before relying on its behaviour** (root rule). Checked against `danbooru/danbooru` at `bbd9f400` (2026-11-11) and the live site on 2026-12-01/02.
- **Phones are verified by the user** (Android Firefox and Windows Chrome, both Tampermonkey). `@updateURL` points at `main`; before a merge the user installs from the branch's raw URL.
- **Backend changes need a deploy by the user** (`npx wrangler deploy` from `server/`); this environment cannot reach `workers.dev`. Say so when a change needs one.

## Critical Rules

### Userscript

- **Never change the tag list's layout.** Danbooru's desktop sidebar is a fixed 245px; anything that takes room in a row makes long tags wrap. Icons are `position: absolute` over the right end of the row's first line and as tall as that line (`height: 1lh`, line-height inherited); rows whose first line reaches the icon get `.hit-tight` (icon on hover only). Touch areas grow with a `::before`, never with the icon's size, and **only sideways**: rows touch and the next row's icon is drawn over this one, so a taller touch area takes taps meant for the row below (0.3.1 on phones). The read-side test checks that no row changes width or height; the write-side test that each icon's top, middle and bottom reach its own row.
- **Phones (`hover: none`) draw a dashed line from the tag to its empty outline** (so only in Mark tags; marked rows have their colour instead): the outline's `::after` (so it shows and fades with it, `pointer-events: none`), 2px tall, the grey of the post counts at 70% under a mask of 6px rounded dashes 10px apart (`LEAD_DASHES`, `space`: whole dashes only), its length `--hit-lead` set by `fitIcons()` together with `.hit-tight` (no line there), after each draw and on resize. Screenshots end `(hover: none)`, so a picture of it needs the rules added back.
- **A tapped row is shaded** (`--hit-press`, an inset `box-shadow` on the row and its icon) while its icon is `:active` and while `.hit-busy`. Neutral grey (black or white at about 10%), never a hue: blue over the yellow row reads as green.
- **Marks change only in Mark tags**, on every device (`page.editing`, off on each page; the switch is in the first shown `h3` of `#tag-list`). Outside it empty outlines are `visibility: hidden` and `onIconClick` answers a marked icon with a toast that points to Mark tags: outlines on every row read as "all marked", and on desktops, outlines shown on hover got marks from stray clicks. So the uploader's and admin's menus open only in Mark tags. A tapped row stays `:hover` on a phone, so hover reveals live in `@media (hover: hover)`. GroupingTags hides and removes headings in its view by group: `keepModeSwitch` then moves the switch to one that shows.
- **Colours**: community = highlighter yellow, uploader = purple, per theme (`body[data-current-user-theme="dark"|"halloween_night"|"christmas_night"]`; a dark theme Danbooru adds goes in the list). **No green or red**: the "highlight recently added tags" script and Danbooru's diffs use them for added and removed tags. Danbooru's palette variables do not change with the theme.
- **Danbooru styles every `<button>`**; icon buttons reset it under `#tag-list`.
- **Verification DMail goes out as the page**: in Firefox a content script's `fetch()` is sent as the extension and fails Danbooru's CSRF origin check, so `danbooruFetch` uses `content.fetch` when present. Absolute URLs only. The DMail is deleted (`is_deleted`, which Danbooru keeps as a soft delete) in every outcome, with `keepalive` so a closing tab does not cut it off. Danbooru emails a copy to users with DMail emails on; the dialog says so.
- **Tokens** are stored per Danbooru user id (`hit.token.<id>`: token, role, expires_at, verified_at). `role` only shows or hides controls. Admin actions need a token from the last day: `authed(..., admin = true)` verifies first when `verified_at` is older than 23.5 h. Every token request goes through `authed`, which verifies again once on 401.
  - **One verification at a time** (`verify`): requests refused together share its dialog and DMail.
  - A refused token is dropped only if it is still the stored one, so a late 401 does not delete the token a verification just stored. A stale admin token, or a `401 fresh_token_required`, is never dropped: it is still good for marking until a new verification replaces it; cancelling abandons only the admin action.
  - While a verification runs, the dialog's `cancel` (Esc, back gesture) is prevented; if the browser closes it anyway, the run's outcome still counts and its error shows as a toast.
- **A failed read backs off 10 minutes** (`hit.backoffUntil`) and draws nothing.
- **Time-outs**: 8 s for reads, 20 s for writes (the Worker may wait 8 s for Danbooru, twice for a verification). A write with no answer reads the post's marks once and redraws. `anonymous: true` on every request: the backend takes no cookies.
- **Every answer is shape-checked before use** (`isPostState`, `isHistory`, `isOverview`, `isUserDetail`, `isBlock`, Danbooru's users in `nameLinks`, ids and dates `Number.isInteger`; a verify answer needs a string token, an integer `expires_at` and role `admin` or `user`); a malformed one shows "could not be read". The verification code must match `CODE_PATTERN` before it goes into a DMail.
- **The verify button and admin actions answer only `event.isTrusted` clicks** (`textButton` does this for every button it makes). No submit buttons: another script's `requestSubmit()` makes a trusted `submit` event, so the block form and the admin page's user lookup run on their `textButton` or a trusted Enter key.
- **User names come from Danbooru, not the server** (which stores ids only). `userLink` shows `user #id` first; links made in the same turn are asked for together (`nameLinks`: `/users.json?search[id]=…&only=id,name,level_string`, 100 ids a request, checked on the live site 2026-12-03) and kept for the page view. Shown as Danbooru's `link_to_user` does: `pretty_name` and the class `user-<level>`, without the class `user`, which would start Danbooru's user tooltips under the dialog. Only where someone opened something (history, admin page): never on a plain post view, which would cost Danbooru a request per view. Tags in the history link to `/wiki_pages/<tag>` (`~` before a title of digits, as `link_to_wiki`).
- **Dates in English** (`en-US`), like the rest of the text; the time zone is the browser's.
- **Text into the DOM** only through `textContent` / `append(string)`. Tag names come from other users.
- **Danbooru markup relied on**: `body` data attributes (`postId`, `postUploaderId`, `currentUserId`, `currentUserTheme`), `#tag-list li[data-tag-name]` with `a.search-tag` + `.post-count`, `#tag-list h3`, `#post-history ul`, `#a-not-found`, `meta[name="csrf-token"]`.

### Server

- **One `db.batch()` per write**, a D1 transaction. Conditions live in the SQL (slot count in the `INSERT`/`UPDATE`, owner in the `DELETE`), never in an earlier read. The history event is written under the same condition as the change, so a mark never exists without its event; an event that follows an `INSERT` also needs `changes() = 1`.
- **Limits are exact**: `limitGate` is the first statement of every non-admin write batch and fails it (an integer overflow) when a cap is reached; `writes.ts` then names the limit with `limitReached` and answers `429`. `preflight` gives the early answer, counts the request (`request_counts`, one row per user and day: 30 a minute, 1,000 a day, refused ones included, so a refusal writes no new row) and reads what an add needs, in one batch. Prunes count toward no limit. An add with `replace` counts as two writes (`events: 2`); moving someone else's mark into the uploader slots counts as removing it.
- **Request order in `writes.ts`**: form and tag names, then `preflight` (and `already_marked` for an add, `not_marked` for a move), then Danbooru, then the store. Nothing reaches Danbooru before the request is counted.
- **Verification**: an invalid or expired challenge is answered without a query. Otherwise one statement reserves one of the address's 20 attempts an hour (`ipKey`: IPv4, or the IPv6 /64) and of its network's 100 (`netKey`: the IPv6 /48, which a tunnel broker gives anyone), as a `pending` row that gets the outcome at the end; an attempt over the limit writes nothing. No per-user count: anyone could use it to lock a user out. The block is checked after the DMail, so only the user learns of it.
- **Entry point**: POST needs `Content-Type: application/json` (`415`) and at most 4 KB (`413`; the stream is read with a limit, not with `text()`). Everything is caught (`500 internal_error`, logged); every answer has `Cache-Control: no-store` and `nosniff`. Danbooru's answers are shape-checked in `danbooru.ts`; a wrong shape or a `429` is `unavailable`.
- **A daily Cron Trigger** (`scheduled()` in `index.ts`) deletes `auth_events` older than 30 days and old `request_counts`.
- **Migrations go before the deploy** (`0002` adds `request_counts` and `auth_events.net_hash`; the code needs them).
- **Uploader marks are never pruned**; an asleep one keeps its slot. Community marks whose tag left the post are pruned on the next add or move (so every move reads the post from Danbooru), logged with the adding or moving user as actor (cause `prune`); the history shows them as user 0, "cleanup" (plain text, no link). The script counts only community marks whose tag is on the page.
- **Undo**: an add whose last event on that tag is the same user's removal within an hour restores the old mark (owner, date, kind), cause `undo`, if that kind has room once this add's prunes are out; otherwise it is a new mark in the slot asked for (cause `user`). Never for an add with `replace`. An undo cancels a removal in the removal limits only when that removal is inside the same window.
- **Events are never merged**; the history is merged only for display (`mergeHistory`).
- **Revert** plans in one query from the user's first and last event per tag (causes `user`, `undo`, `admin`, `prune`) and the mark as it is now: a tag is put back only while its mark is still as the user left it, whoever changed it in between. It applies 8 tags per request (under the 50 queries a Worker may make), marks that only go away first, reports marks that no longer fit, logs cause `revert`, and continues by `cursor`; the script runs the plan once more when some did not fit. Accepted: a tag that ended up as the user left it is put back even if others changed it in between (a later removal included), and a mark put back whose tag left the post is pruned on the next add or move. Admins cannot be blocked.
- **The admin overview** finds the period's first id once and reads by id range (`NOT INDEXED`, or SQLite scans an index for the `GROUP BY`).
- **User agent** to Danbooru must be `HighlightImportantTags/<VERSION>; user #<OPERATOR_USER_ID>` (Danbooru's rule for hosting providers; without it Workers get a Cloudflare challenge). `VERSION` in `danbooru.ts` is the script version the server was last changed with.
- **`Identity`** (`index.ts`) is a second entrypoint, for the Worker of GroupingTags: `check(token)` answers whose token it is, whether they are an admin with a fresh token, and their block. So both scripts share the sign-in and the block list, and the secret stays here. It has no route; only a Worker of the same account reaches it, by a service binding. Changing what it returns breaks GroupingTags' writes: change `GroupingTags/server/src/identity.ts` with it.
- **Logs** keep the Worker's own errors only (`invocation_logs = false`): a request's log would hold the address, which is otherwise stored only hashed.
- **Without `TOKEN_SECRET`** (≥ 32 chars) every non-GET request and every admin route is refused.

## Files

| Path | What |
|---|---|
| `HighlightImportantTags.user.js` | The userscript |
| `test/harness.cjs` | Serves `fixtures/*.html` as Danbooru pages, fakes `GM_*` and the backend (`__backend.delayMs` for a slow one), records DMail requests |
| `test/{read,write,admin}-side.test.cjs` | Playwright checks: drawing; marking and verification; history and admin tools |
| `server/src/rules.ts` | Pure rules: tag checks, undo, history merge |
| `server/src/store.ts` | Reads and writes in D1 |
| `server/src/limits.ts` | Freeze, blocks, requests per minute, per-user limits and the gate |
| `server/src/auth.ts` | Challenges, tokens, the DMail check |
| `server/src/writes.ts`, `admin.ts`, `index.ts` | Routes |
| `server/src/danbooru.ts` | The Danbooru requests |

## Verification

- Userscript: `node --check HighlightImportantTags.user.js`, then from the repository root `node --test --test-concurrency=1 HighlightImportantTags/test/*.test.cjs`.
  - One file at a time: several Chromium instances run the session out of memory.
  - Assert on counts or text, never on element handles: a failing assert on a handle makes node:test inspect Playwright's objects and use gigabytes.
  - In a phone context, any Playwright screenshot stops `(hover: none)` from matching; take screenshots last.
  - Headless Chromium often gets Cloudflare's challenge for Danbooru's stylesheet; set `HIT_DANBOORU_CSS` to a saved copy for real layout, `HIT_SCREENSHOTS=<dir>` to save screenshots.
- Server: from `server/`, `npm run check`. `.npmrc` sets `legacy-peer-deps` (npm 10 crashes on vitest 5's optional peers).
- `@version` bump on every functional change; add a CHANGELOG entry.
