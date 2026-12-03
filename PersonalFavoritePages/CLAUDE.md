# PersonalFavoritePages - Claude Instructions

## Overview

A userscript that keeps a per-account list of Danbooru **pages** (searches, wiki pages, forum topics, reports, users, API addresses…) with a title, a memo, pins and a custom order. `@grant none`, `@run-at document-start`, `danbooru.donmai.us` only.

**v2 is TypeScript** (phase 2): strict sources in `src/`, one module per responsibility (Code Structure), built by Vite (vite-plugin-monkey) into the one-file bundle `dist/PersonalFavoritePages.user.js` and published from the `build` branch (Build and Deploy). `PersonalFavoritePages.user.js` at the package root is the transition release (v1.1.1) at the old install path: the v1.1.0 body with its update URLs pointing at the build branch, so a 1.x install updates to it and then to the release there.

- **Storage**: the browser's IndexedDB on the Danbooru origin, separately per account (`body[data-current-user-id]`). Nothing leaves the browser except same-origin Danbooru requests: the latest forum page, the daily alias check, and the tag memo flags' artist names and tag categories (see Key Design Decisions).
- **Entry points**: navbar save button (`Shift+B`; double-click / long-press saves without the dialog), navbar panel button (`Shift+L` popover; a drawer on phones), a forum post's or comment's `…` menu, the list page's **New**, the site map and the profile statistics row.
- **Memo band** (v1.1.0): a saved page with a memo shows it in a one-line band at the top of `#page` (click for the whole memo, Edit, Hide); Settings turns it off.
- **Tag memo flags** (v2.1.0, A2): on the upload page and the post edit form, tags in the tag box whose saved wiki or artist page has a memo get index flags before `#related-tags-container` (in the edit dialog, before the tag box); named on hover, focus or a scrub; opened on click, Enter or a single tap into a memo panel (Copy, Edit, Open, Remove). Per page, the save dialog's "Show this memo while tagging" (`tagMemo`; off and disabled while the memo is empty). An artist is saved once: saving its artist page or wiki page while the other is saved offers **Move it here** (`updatePage` on the saved entry: its id, place, pin and dates stay) or Cancel; a new wiki or artist page cannot be saved until that check answers (a failed lookup lets it save); a quick save opens the dialog instead (`features/tag-memo/artist-twin.ts`; the pair is Danbooru's: artist name = wiki title). Both ways can still exist from before or from an import: one flag with a count.
- **List page** `/favorite_pages`: a virtual page drawn over Danbooru's own 404 page (there is no such Danbooru route).
- **Export / Import**: JSON files or clipboard text; Sync (merge your own export) or Add (anything else, only adds).

User-facing documentation: [README.md](README.md). Design log: `PLAN.md` / `TASK.md` (gitignored, local only). Code comments cite `Resolved N` and `PLAN Dn` from that log; the decisions that matter for future work are summarised below so they survive without it.

## Working Principles (extends root [/CLAUDE.md](../CLAUDE.md))

Root CLAUDE.md covers the universal principles (search before reading, report before changing behavior, report changed files, one task at a time, preserve UserScript headers). Additions specific to this project:

- **Self-verify after each edit**: run T and L (below) right away, not only at the end; U before every commit.
- **CSS is verified by computed values, not by reading rules**: Danbooru's global `button`, `form`, `table.striped` rules out-cascade naive selectors. Check the real computed style in headless Chrome (localhost page, phone widths via `<iframe width=360>`), never trust "the rule is there".
- **Phones are verified by the user**: the reference devices are Windows Chrome + Tampermonkey and Android Firefox + a userscript manager. Tampermonkey updates from the `@updateURL` branch, so a change must be pushed before the user can check it on a phone. During development the user runs the **(dev) variant from the `testbuild` branch** (`https://github.com/AkaringoP/JavaScripts/raw/refs/heads/testbuild/PersonalFavoritePages.user.js`): every push to a `claude/**`, `feature/**` or `hotfix/**` branch that touches this project runs type check, lint and tests and republishes it (`.github/workflows/pfp-testbuild.yml`; the latest push wins). Its version carries the build time (`2.0.0.202612021230`), so each push arrives as an update.
- **Commit / merge / push each need explicit approval** (memory `feedback_commit_approval`).
- **Version bump on every functional change** (patch = fix, minor = feature), in `src/version.ts` (`APP_VERSION`); `vite.config.ts` writes it into the header. Every release, patch ones included, gets an entry in `CHANGELOG.md` (Keep a Changelog, UTC date it reached `main`); the README Changelog lists major / minor versions only (memory `feedback_changelog_policy`).

## Critical Rules (not mechanically enforced — apply them yourself)

- **Account isolation**: every storage function takes `userId` explicitly and reads through the per-user indexes (`by_user`, `by_user_url`, …). No code path may read or write another account's records. `applyImport` gives a record a new id rather than write over an id that belongs to another account on the same browser.
- **`sanitizeUrl` is the single gate** for every stored URL: saving, editing, importing, alias moves. It accepts `https://danbooru.donmai.us` only (scheme and origin — a `blob:` URL has the site's origin), applies the deny rules (login / account security / editing forms / one-time tokens / the list page itself), strips `api_key`, `login`, `commit`, `z`, drops empty `search[...]`, and re-serialises the query so equal searches compare equal. Never store a URL that did not come out of it.
- **No `innerHTML`, ever**: all DOM is built with `makeElement` (`ui/dom.ts`; text goes in as `textContent`). Titles and memos may come from another user's file. Attribute values that are URLs come from `sanitizeUrl` output or constants only. The architecture test fails on any `innerHTML` in `src/` code (comments aside).
- **Brands mark what passed a gate**: `SanitizedUrl` is made only by `sanitizeUrl` and `UserId` only by `getCurrentUser`, and the architecture test fails on a cast to either anywhere else. Storage takes a `UserId`; lookups and the save dialog take a `SanitizedUrl`; writes (`savePage`, `updatePage`) also take plain strings but put them through `sanitizeUrl` again (`requireSavableUrl`).
- **Imported files are untrusted input** (Import section): size checked before reading (20 MB), values counted outside strings before `JSON.parse` (1,000,000), at most 50,000 entries and 10,000 saved pages, each entry rebuilt from its allowed fields, text read only up to 4× its limit and stripped of control and bidi characters, URLs through `sanitizeUrl`. **Sync mode only when `kind === 'sync'` and `user_id` equals the current account**; anything else is Add mode and can only add pages. Nothing is written before Apply; Apply is one transaction, planned again on what is stored at that moment.
- **`withStore` transactions**: the `work` callback may await IndexedDB requests only. Awaiting anything else (fetch, timers) lets the transaction auto-commit early. A throw aborts and rolls back.
- **document-start code is minimal**: only `boot/document-start.ts` runs before the DOM exists — the list-page cloak (`LIST_CLOAK_CSS`, lifted in `initListPage`'s `finally`), the tab title, and the latest-forum-page / latest-report redirects. Everything else waits for `DOMContentLoaded`. Keep it that way, or the 404 page flashes (Resolved 25). In the bundle every module's top level runs before `main.ts`'s body, so a module's top level holds declarations only (the architecture test checks it touches no page object).
- **Hotkeys** match `event.code` (the Korean IME reports ㅠ for Shift+B), skip typing targets, repeats, IME composition and open overlays. Every overlay stops `keydown` propagation so Danbooru's shortcuts and ours never fire behind it.
- **Colours only from Danbooru's semantic CSS variables** in `src/styles.css` (G4). The toast alone has system-colour fallbacks, because it also shows on JSON documents where Danbooru's stylesheet is absent.
- **Danbooru markup the script depends on** (breaks if Danbooru changes it; each place logs a `[PFP]` warning and degrades): `#a-not-found` (404 page), `#nav` / `#main-menu` / `#nav-more`, `#page` (the memo band goes in as its first child; layouts/default.html.erb), `table.user-statistics` (Favorite Groups row), `div.popup-menu > ul.popup-menu-content` (tippy takes the `<ul>` on first open, so the item is added on the press; only the menu holding the message's Copy Link — `a.forum-post-copy-link` / `a.comment-copy-link` — counts, because a message being edited also holds the DText editor's own popup menus), `/static/site_map` Profile list, `/static/keyboard_shortcuts` (also loaded into a jQuery UI `.ui-dialog` by the `?` key), the wiki alias notice (`#wiki-page-body > p.fineprint`), the tag box `#post_tag_string` with its counter `[data-tag-counter][data-for="#post_tag_string"] .tag-count` (rewritten on every change, including the related tags' and autocomplete's jQuery-only ones), `#related-tags-container`, the edit dialog `#edit-dialog` (the same `form#form` node moves in and back; posts.js), tag links' `tag-type-N` with `data-tag-name`, Danbooru's paginator classes (its delegated handler on `.paginator-ellipsis` reloads the page, so ours stops propagation).
- **Firefox for Android quirks**: `navigator.vibrate` is a no-op (the quick-save flash is the feedback); a tap on empty space is retargeted to a nearby button, so list rows carry an empty click listener.

## Code Structure

`src/`, one module per responsibility. Layers, lowest first; a module imports only from its own layer or lower ones, never in a cycle (the architecture test checks both):

| Layer | Modules | Responsibility |
|---|---|---|
| 0 | `config.ts`, `version.ts`, `debug.ts`, `styles.css` | Constants and types of the whole script: limits, save-scope rules (`STRIPPED_PARAMS`, `DENY_RULES`), page types, latest-state patterns, import limits, the fixed hotkeys, `Settings` and `DEFAULT_SETTINGS`. `APP_VERSION`. The test hook (`exposeForTests`, test builds only). All CSS (imported `?inline`) |
| 1 | `model/` | Pure rules, no storage: `url` (`sanitizeUrl`, `classify`, `SanitizedUrl`), `user` (`getCurrentUser`, `UserId`), `title` (`suggestTitle`), `latest` (`openableUrl`, `withLatest`), `record` (`PageRecord`, `ActiveRecord`), `order` (`sortPages`, pins first), `json` |
| 2 | `storage/` | IndexedDB: `db` (`openDB`, `withStore`), `pages` (CRUD, per-account indexes, tombstones, `renumberAll`), `settings` (`readSettings`, alias-check claim), `tag-cache` (A2: artist names and tag categories per account) |
| 3 | `registry.ts` | State several modules share: `app.settings`, `app.settingsReady`, `overlays`; the hook sets `stateRefreshers` and `overlayClosers`, `runAll`, `notifyPagesChanged` |
| 4 | `ui/` | Primitives: `dom` (`makeElement`, `injectStyles`, `fitToVisualViewport`, `describeError`), `toast`, `icons`, `modal` (`openModal`, shared by Export / Import / Help), `keys` (key hints), `text` |
| 5 | `features/` | The script's own windows: `save-dialog`, `popover` (panel and phone drawer), `list-page/` (`index` takes over the 404; `view` is the list — filter, sort, the rows — around one shared `state` object that only it writes; `selection` incl. "Select all N", `pager`, `row-menu`, `drag` for the pointer; `move` incl. `partBounds`, `address`, `title`), `export`, `import/` (`parse`, `plan`, `apply`, `dialog` with the drop zone), `help`, `order` (the order remembered), `wiki-alias` (daily list check), `remove-page` (the confirm-and-remove the list and the memo panel share), `tag-memo/` (A2: `parse` the tag box and labels, `lookup` artist names and categories, `memo-index` memos by tag and categories, `panel` the memo panel) |
| 6 | `integrations/` | What is added to Danbooru's own pages: `navbar` (save and panel buttons, quick save, saved-state tracking), `hotkeys` (`onGlobalKeydown`, `saveCurrentPage`, `quickSaveCurrentPage`), `memo-band`, `message-menu` (`…` menu item), `profile`, `shortcuts`, `sitemap`, `alias` (on-visit move), `current-page`, `tag-flags` (A2: finding the tag box, placing the row, following the box) and `tag-flag-row` (flags, name line, panel slot; mouse, keyboard, touch, scrub, wheel) |
| 7 | `boot/document-start.ts` | `runDocumentStart`: list cloak and tab title, latest forum page / report redirects |
| 8 | `main.ts` | The boot wire: `runDocumentStart()`, then `init` on `DOMContentLoaded`, bfcache `pagehide` / `pageshow`, and the names the tests reach |

Comments cite `Resolved N` and `PLAN Dn` from the design log, and `T2.x` for where phase 2 moved a piece.

## Data Model

- **DB** `PersonalFavoritePagesDB` version 1 (the version doubles as the record schema version).
  - `pages` (keyPath `id`): `{id, userId, url, title, memo, type, sortOrder, pinned, createdAt, updatedAt, deletedAt}`. Indexes `by_user`, `by_user_url` (**unique** `[userId, url]`), `by_user_created`, `by_user_order`. `type` is informative; the UI recomputes it from the URL with `classify`.
  - `pages` also has an optional `tagMemo: false` (A2): stored only when the page's memo is not to show while tagging; absent means on. Exports always write `tagMemo: true|false`; Sync takes the newer side and keeps this device's value when the file has none; Add ignores it.
  - `settings` (keyPath `key`): `global` = `{defaultSort, defaultSortDir, showMemoBand, showTagFlags, quickSave, openLatest, pageSize}`, the whole `Settings` (the hotkeys are fixed constants; `readSettings` passes only known fields, so a new setting is added to `Settings`, `DEFAULT_SETTINGS`, `readSettings` and `saveSettings`), `aliasCheckedAt:<userId>` = last daily alias check, and `tagCache:<userId>` = artist names and tag categories Danbooru gave (`[key, value, time]` lists, 7 days fresh, 2000 each; never exported).
- **Removals are tombstones** (`deletedAt` set) so Sync exports carry them to other devices; purged after 30 days when the list page opens. Saving a removed URL revives its record (same id).
- **Order**: `sortOrder` with gaps of 1000; a drop takes the midpoint, `renumberAll` re-spaces when gaps run out. New pages go to the top of the unpinned part. **Pinned pages come first in every order** and moves never cross the pinned / unpinned boundary.
- **Memo text** (`clampMemo`, saving, editing and importing alike): leading whitespace dropped, trailing whitespace kept as one space (tags copied into the tag box then end on a space and Danbooru's autocomplete stays shut). Titles are trimmed both ends (`clampText`).
- **Limits**: title 300 / memo 1,000 characters, **10,000 saved pages per account** (imports included, removals not counted).
- **Export file** (`schema_version: 1`): `{schema_version, exported_at, user_id, user_name, kind: 'sync'|'share', pages: [...]}`. Sync / Backup takes every record incl. tombstones; Share takes saved pages only, memos on request.

## Key Design Decisions

- **Virtual list page over the 404** (Resolved 3, 25): `/favorite_pages` is Danbooru's catch-all 404. The script hides `#a-not-found`'s content at document-start and replaces it. If the route ever becomes a real Danbooru page (no `#a-not-found`), the list page disables itself and the cloak hides nothing.
- **Save scope = deny list** (Resolved 11, 17, 19): anything worth reopening is savable; login, account security, editing forms (except `/uploads/new`, `/dmails/new`), one-time tokens, error pages and the list itself are refused with a reason. JSON documents cannot confirm the account, so API addresses are added through **New**.
- **Latest state** (Resolved 34, 48): a forum topic saved as `?page=last` opens at its newest page (one `/forum_topics/<id>.json?only=response_count` request at document-start); a report saved with `search[to]=latest` opens with tomorrow's date (Danbooru counts up to the start of the end date).
- **Tag memo lookups** (A2): `/artists.json?search[id]=1,2&only=id,name` and `/tags.json?search[name_space]=a b&only=name,category`, `limit=1000`, batched under 4000 characters counted as the form-encoded address (`features/tag-memo/lookup.ts`, the third module allowed to fetch). A list search takes at most 500 items (`SEARCH_LIST_MAX`; more is a 422 since danbooru `8f97937`), so names and the alias check go 500 at a time; an id list is RangeParser's and takes 1000. Only tags with memos are asked about, each once per page, and the answers are cached.
- **Aliased wiki pages** (Resolved 49, 51): a saved wiki page for an aliased tag moves to the new tag's wiki when opened, and in a daily list-page check (`/tag_aliases.json`, batched, claimed in one transaction so two tabs ask once). A title the user wrote is kept.
- **Sync merge** (Resolved 9, D10): per record, the newer `updatedAt` wins (title, memo, order, pin, removal). A page removed here later stays removed; the same URL saved on two devices becomes one record under the id saved first; a URL change that would collide is left out. Add mode ignores pins, removals and ids in the file and adds a block under the pinned pages.
- **Phones** (Resolved 39, 43–46, 50): ≤ 660px the list becomes cards (round select mark, `⋯` with Edit / Remove, `≡` drag handle on the right); the panel is a right-edge drawer with its own history entry (Back closes it) and swipe-to-close. Dialogs follow the visual viewport (on-screen keyboard, zoom).
- **Help & Settings** (user request, 2026-12-03; was "no Settings window", Resolved 57): the list page's button opens one dialog with two tabs. Help is a mini wiki (one `<details>` per topic, all folded at first, only what is needed; the full guide becomes a GitHub wiki later). Settings holds every switch, never folded away: memo band, memo flags while tagging, quick save, latest page and date, rows on a list page (20 / 50 / 100); a change is saved at once and put back if saving fails. The order last picked is still remembered without asking; the hotkeys stay fixed. Storage protection (`navigator.storage.persist()`, only on a button press) lives in Export.
- **Selection across pages** (Resolved 54): ticking a whole list page offers "Select all N" (Gmail style); unticking any row returns to the visible rows, and removal says how many are out of sight.

## Build and Deploy

- **The header is `vite.config.ts`'s** (`monkey({userscript: …})`), with the version from `src/version.ts`. Never edit a built header. `@name` and `@namespace` never change (Tampermonkey would see another script).
- **Three builds** (`vite build --mode …`): production → `dist/PersonalFavoritePages.user.js`, update and download URLs on the `build` branch; development (`npm run build:dev`) → `dist/dev/`, named "(dev)" with its own namespace so it installs beside the release, URLs on `testbuild`, version `APP_VERSION.<UTC yyyymmddhhmm>`; test (`npm run build:test`) → `test/.out/`, with the test hook. `build.cssMinify: false` keeps `src/styles.css` as written.
- **Release**: merging to `main` runs `build.yml`; its `build-personalfavoritepages` job (lint, type check, tests, build) uploads the bundle and `deploy` publishes it to the `build` branch together with GroupingTags (`force_orphan`, so `deploy` waits for both). The release URL is `https://github.com/AkaringoP/JavaScripts/raw/refs/heads/build/PersonalFavoritePages.user.js`.
- **Development builds**: `.github/workflows/pfp-testbuild.yml` (see Working Principles).
- **The old install path** (`PersonalFavoritePages/PersonalFavoritePages.user.js` on `main`) is not built and never changes again: it is the transition release 1.1.1 (T2T), whose `@updateURL` / `@downloadURL` are the build branch's. Do not delete it: installs that have not checked for updates yet still move over through it. `harness.test.mjs` checks it points where the release is and has the lower version.

## Evaluator Rubric (run before declaring done)

| # | Gate | Command | Notes |
|---|---|---|---|
| T | Type check | `cd PersonalFavoritePages && npm run typecheck` reports no errors | Strict `tsc` (gts config) on `src/` and `vite.config.ts` |
| L | Lint | `cd PersonalFavoritePages && npm run lint` | gts (eslint + prettier, 80 columns) on `src/` and `vite.config.ts`; the v1.x file and `test/` are left out (`eslint.config.js`). `npm run fix` applies prettier |
| U | Tests | `cd PersonalFavoritePages && npm test` all pass | Builds the test bundle and the production bundle first (`pretest`), then the suite (Testing Notes), the architecture test included |
| B | Build | `cd PersonalFavoritePages && npm run build` | `dist/PersonalFavoritePages.user.js` |
| G1 | Bundle syntax | `node -e "new Function(require('fs').readFileSync('PersonalFavoritePages/dist/PersonalFavoritePages.user.js','utf8'))"` | After B |
| G2 | Userscript metadata | Manual: install the testbuild or release in Tampermonkey, `@version` recognised, no permission prompt | `@grant none` |
| G3 | Behaviour | Manual on PC Chrome + Tampermonkey and Android Firefox: save (dialog, quick save, `…` menu), list page (filter, sort, pin, drag, select, remove), popover / drawer, Export / Import | User-run |
| G4 | No colour literals | `grep -rnE '#[0-9a-fA-F]{3,8}\b' PersonalFavoritePages/src \| grep -vi svg` returns nothing | Theme variables only |
| — | Architecture | `test/architecture.test.mjs` (part of U) | Imports only down the layers (Code Structure) and never in a cycle; no page object touched at a module's top level outside `main.ts`; no `innerHTML`, no `@ts-nocheck`; `fetch` only in `boot/document-start.ts`, `features/wiki-alias.ts` and `features/tag-memo/lookup.ts`; casts to `SanitizedUrl` / `UserId` only in their gates |

CI: `build.yml` runs T, L, U and B on pull requests to `main` and pushes to `main`; `pfp-testbuild.yml` runs T, L and U on pushes to working branches.

## Testing Notes

- **In-repo suite** (`test/`, `npm test`, Node 22 `node:test` + jsdom 25 + fake-indexeddb 6), one file per area: `storage`, `import` (reading, merging, Apply, export round trip), `model`, `alias-latest`, `list-page`, `panel` (popover and drawer), `save` (dialog, navbar, quick save), `menus` (message `…` menu, profile row, site map, shortcuts), `export`, `import-dialog`, `help`, plus `sanitize-url`, `make-element`, `sort-filter`, `export-file-name`, `list-title`, `memo-band`, `harness` and `architecture` (rules on the sources, T2.7). About 256 tests in about 15 s, all against the built bundle, so they hold whatever the module layout.
- **Harness** (`test/harness.mjs`): runs the test build of the bundle (`vite build --mode test` → `test/.out/`, ignored) in jsdom. That build differs from the published one only by the hook in `src/debug.ts`: `window.pfpProbe(expression)` evaluates an expression with the names `src/main.ts` hands it in scope, so a test reaches a function or constant by name (`probe('sanitizeUrl')`). A name a test needs must be on that list; a missing bundle or one without the hook fails loudly. `harness.test.mjs` checks the published bundle has no hook and keeps the v1.x header's name, namespace, match, run-at and grant. The bundle runs inside a function that binds `location` to a stand-in, so `location.replace` / `assign` are recorded in `navigations` instead of leaving the page. Stubs for `fetch` (recorded in `requests`), `confirm` / `prompt` (`dialogs`), the clipboard, `navigator.storage`, `window.open`, blob URLs and the phone layout query. `danbooruBody` and `NOT_FOUND` follow Danbooru's navbar, layout and 404 markup (danbooru/danbooru `bbd9f40`); test files that need more Danbooru markup say which templates they follow. `seededDatabase` gives a page records that are stored before it loads; two loads sharing one `indexedDB` are two tabs (or a reload) of one browser.
- **Writing tests**: drive the UI through the DOM and assert on the DOM, stored records and the recorded stubs. Use `probe` for setup and for functions without a UI, not for private UI state, so the tests survive the module split. Every task adds tests for what it touches; a test that finds a bug is reported, not left failing.
- **Out of jsdom's reach**: layout and computed CSS, pointer drags, real touch and the drawer's swipe. Those stay with headless Chrome probes (Playwright is in cloud sessions) and the manual G3 checks.
- jsdom pitfalls met so far: objects from the page realm (records, arrays and Maps the script returns) need `plain()` before `deepEqual`; no `PointerEvent` (the harness `pointer` sends a MouseEvent with `pointerType`), `DataTransfer`, `ClipboardEvent`, `Blob.text()` (`blobText`) or `URL.createObjectURL` (stubbed); `element.click()` has `detail` 0, which the save button reads as a keyboard click; jsdom does not implement a form field named `method` shadowing `form.method`; a window closed while its work is in flight loses `document` under it, so the harness lets work settle before closing windows at the end of a file.

## File Layout

```
PersonalFavoritePages/
├── README.md                        # User-facing
├── CHANGELOG.md                     # Every release (Keep a Changelog)
├── CLAUDE.md                        # This file
├── PersonalFavoritePages.user.js    # Transition release 1.1.1 at the old install path (never delete)
├── src/                             # TypeScript sources (Code Structure) and styles.css
├── vite.config.ts                   # Builds and the userscript header (production, development, test)
├── package.json / package-lock.json # Vite, gts, TypeScript, jsdom, fake-indexeddb
├── tsconfig.json                    # Strict, gts base
├── eslint.config.js / .prettierrc.json # gts lint (from Danbooru-Mobile-Note-Assist)
├── dist/                            # Build output (ignored): PersonalFavoritePages.user.js (→ build branch), dev/ (→ testbuild)
├── test/                            # harness.mjs + *.test.mjs; .out/ = test bundle (ignored)
├── PLAN.md                          # Design log, Resolved decisions (gitignored)
└── TASK.md                          # Phased task tracking (gitignored)
```
