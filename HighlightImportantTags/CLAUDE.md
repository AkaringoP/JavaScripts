# HighlightImportantTags - Claude Instructions

## Overview

Users mark the important tags of a Danbooru post; everyone running the script sees the marks. Per post: 3 **uploader** slots (only the uploader changes them) and 7 **community** slots (any verified user adds or removes). Two parts:

- **`HighlightImportantTags.user.js`**: single-file userscript (GJS). Runs on `/posts/*` (draws marks, lets users mark) and `/important_tags` (admin page over Danbooru's 404). `GM_xmlhttpRequest` to the backend; same-origin `fetch` to Danbooru only for the verification DMail.
- **`server/`**: Cloudflare Worker + D1 (TypeScript, GTS, `wrangler`). Deployed as `https://hit-api.akaringop.workers.dev`, database `hit`. Holds the marks and enforces every rule.

User-facing documentation: [README.md](README.md). The full design log is `TASK.md` / `TASK.ko.md` (gitignored, local only); the decisions that matter are summarised below so they survive without it.

## Working Principles (extends root [/CLAUDE.md](../CLAUDE.md))

- **The server decides, the script draws.** Every rule (slots, locks, limits, blocks) is enforced in `server/`; the script only shows what the server answers and redraws from the `state` every write returns, refusals included.
- **Check Danbooru's source before relying on its behaviour** (root rule). Checked against `danbooru/danbooru` at `bbd9f400` (2026-11-11) and the live site on 2026-12-01/02.
- **Phones are verified by the user** (Android Firefox and Windows Chrome, both Tampermonkey). `@updateURL` points at `main`; before a merge the user installs from the branch's raw URL.
- **Backend changes need a deploy by the user** (`npx wrangler deploy` from `server/`); this environment cannot reach `workers.dev`. Say so when a change needs one.

## Critical Rules

### Userscript

- **Never change the tag list's layout.** Danbooru's desktop sidebar is a fixed 245px; anything that takes room in a row makes long tags wrap. Icons are `position: absolute` over the right end of the row's first line; rows whose first line reaches the icon get `.hit-tight` (icon on hover only). Touch areas grow with a `::before`, never with the icon's size. The read-side test checks that no row changes width or height.
- **Phones (`hover: none`) hide empty outlines** until **Mark tags** (in the first `h3` of `#tag-list`) is tapped; outlines on every row read as "all marked".
- **Colours**: community = highlighter yellow, uploader = purple, per theme (`body[data-current-user-theme="dark"|"halloween_night"]`). **No green or red**: the "highlight recently added tags" script and Danbooru's diffs use them for added and removed tags. Danbooru's palette variables do not change with the theme.
- **Danbooru styles every `<button>`**; icon buttons reset it under `#tag-list`.
- **Verification DMail goes out as the page**: in Firefox a content script's `fetch()` is sent as the extension and fails Danbooru's CSRF origin check, so `danbooruFetch` uses `content.fetch` when present. Absolute URLs only. The DMail is deleted in every outcome.
- **Tokens** are stored per Danbooru user id (`hit.token.<id>`: token, role, expires_at, verified_at). `role` only shows or hides controls. Admin actions need a token from the last day: `authed(..., admin = true)` verifies first when `verified_at` is older than 23.5 h. Every token request goes through `authed`, which verifies again once on 401.
- **A failed read backs off 10 minutes** (`hit.backoffUntil`) and draws nothing.
- **Text into the DOM** only through `textContent` / `append(string)`. Tag names come from other users.
- **Danbooru markup relied on**: `body` data attributes (`postId`, `postUploaderId`, `currentUserId`, `currentUserTheme`), `#tag-list li[data-tag-name]` with `a.search-tag` + `.post-count`, `#tag-list h3`, `#post-history ul`, `#a-not-found`, `meta[name="csrf-token"]`.

### Server

- **One `db.batch()` per write**, a D1 transaction. Conditions live in the SQL (slot count in the `INSERT`/`UPDATE`, owner in the `DELETE`), never in an earlier read. The history event is written under the same condition as the change, so a mark never exists without its event.
- **Uploader marks are never pruned**; an asleep one keeps its slot. Community marks whose tag left the post are pruned on the next add.
- **Undo**: an add whose last event on that tag is the same user's removal within an hour restores the old mark (owner, date, kind), cause `undo`.
- **Events are never merged**; the history is merged only for display (`mergeHistory`).
- **Revert** plans from `events`, applies 12 tags per request under "row still as the user left it", skips tags someone else changed later, reports marks that no longer fit, logs cause `revert`, and continues by `cursor`.
- **User agent** to Danbooru must be `HighlightImportantTags/<version>; user #<OPERATOR_USER_ID>` (Danbooru's rule for hosting providers; without it Workers get a Cloudflare challenge).
- **Without `TOKEN_SECRET`** (≥ 32 chars) every non-GET request and every admin route is refused.

## Files

| Path | What |
|---|---|
| `HighlightImportantTags.user.js` | The userscript |
| `test/harness.cjs` | Serves `fixtures/*.html` as Danbooru pages, fakes `GM_*` and the backend, records DMail requests |
| `test/{read,write,admin}-side.test.cjs` | Playwright checks per phase |
| `server/src/rules.ts` | Pure rules: tag checks, undo, history merge |
| `server/src/store.ts` | Reads and writes in D1 |
| `server/src/limits.ts` | Freeze, blocks, per-user limits |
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
