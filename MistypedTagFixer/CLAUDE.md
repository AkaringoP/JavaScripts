# MistypedTagFixer - Claude Instructions

## Overview

A userscript that asks about a tag made by a typo right after a save, fixes the post on request, and remembers the pair so the same typo is replaced silently on later submits. `@name` "Danbooru Mistyped Tag Fixer", code prefix `mtf`. Single file (`MistypedTagFixer.user.js`, about 8,900 lines, no build), `@run-at document-start`, `danbooru.donmai.us` only.

The header grants `GM_xmlhttpRequest`, `GM_getValue`, `GM_setValue`, `GM_deleteValue` with `@connect` `github.com`, `api.github.com`, `gist.githubusercontent.com`, for sync and the typing habits, so the script runs in the manager's sandbox: Danbooru's own `Danbooru.Autocomplete`, `jQuery` and `fetch` are reached through `unsafeWindow` (`pageWindow`, `pageFetch`).

User guide: [README.md](README.md). Releases: [CHANGELOG.md](CHANGELOG.md). Design log: `TASK.md` (gitignored, local only); the decisions that matter are summarised here.

## Working Principles (extends root [/CLAUDE.md])

- **Self-verify after each edit**: the Evaluator Rubric below, not only at the end.
- **Version bump on every functional change** (`@version`; patch = fix, minor = feature), with a `CHANGELOG.md` entry.
- **Check the Danbooru source** before relying on its behaviour; the facts below were read at `AkaringoP/danbooru` `3315bd4` (the live site was `61ca1b8`, 2026-12-07) and each place in the code names its file.
- **Phones are verified by the user** (Tampermonkey on Firefox for Android). There is no auto-update from a working branch: the user reinstalls from the branch's raw URL.
- **Doc**: when what a user sees changes (a label, a message, a limit, a rule for asking), update `README.md`, which quotes the labels word for word.

## Critical Rules (not mechanically enforced)

- **A real tag is never replaced without asking.** Only `typos` are replaced silently (`replaceTypos`, on submit, in quick edit and in the tag scripts). `watches`, `picks` and `ignored` only decide what is asked. A typo pair's first tag must be on `LOW_COUNT_MAX` (3) posts or fewer when the pair is added (`typoPairProblem`).
- **No `innerHTML`.** All DOM through `makeElement`; tag names and server answers go in as `textContent`.
- **A tag written with a category prefix is left alone** (`char:foo`, `explicitNames`): neither corrected nor asked about. `-typo` and metatags are not touched either (`scanTerms`).
- **The submit listener works synchronously and never calls `preventDefault`**: it runs in the capture phase on `document`, before BottomUpTagRemoval's and GroupingTags' handlers on the form, and gives the same result when called again.
- **Edits are sent as the page** (`pageFetch`): in Firefox a userscript's own fetch goes out as the extension, without Danbooru's SameSite=Lax session cookie, and the CSRF check answers 403. Objects handed to the page are made by the page's own JSON (`page.JSON.parse(JSON.stringify(…))`): Firefox lets a page read no object of a userscript's.
- **A fix is a delta edit**: `PUT /posts/<id>.json` with `post[old_tag_string]=''` and `post[tag_string]='-typo correct'` (`fixTagString`), then a read to check it (`fixProblem`); the PUT answers no tags.
- **Typing habits never leave the manager's storage**: not synced, not sent, not shown as a list (user decisions S6–S8). Forget acts only on a real click.
- **Sync** (the only way lists leave the browser; no export, import or sharing between people, user decisions D12, D14): off until turned on; the token lives only in the manager's storage (`GM_setValue`), never in `localStorage`, a log or an error message; only the user's own secret Gists that are no fork are read, written or deleted; what cannot be undone acts only on a real click (`isTrusted`); a pasted token is sent only when token-shaped. The OAuth app is a public client id with GitHub's device flow, no client secret.
- **Requests to Danbooru only when a card comes or the user presses something.** Opening a post page asks nothing. The one exception is the slip lookup trial of the test builds (user decision S13): after a save with picks of added tags, its search and counts, no card; it is taken out with its log before 1.1.0 is released.
- **CSS** in the one `GLOBAL_CSS` constant, prefix `mtf-`, colours from Danbooru's theme variables. Phone buttons 44px (by size or an overhanging `::before`).

## How It Works

| Part (section in the file) | What it does |
|---|---|
| `TAG TEXT` | `scanTerms`, `splitTags`, `replaceTypos`: reading a tag box as Danbooru's `PostEdit` does |
| `DICTIONARY` | The lists in `localStorage` `mtf:v1` (`typos`, `watches`, `ignored`, `picks`, and `removed`, the removals kept a year for sync); `loadDict` / `updateDict`, every entry rebuilt by `sanitizeDict`; `MAX_ENTRIES` 2,000 a list |
| `SUBMIT` | On submit: `correctTagBox`, and a note of the edit in `sessionStorage` (`makePending`: the post, its old tags, the picks) for the page that opens next. Autocomplete picks are noted on Tab or a tap of one of the menu's first `pickPositions` items (`notedPick`, `notePick`), each with its place and whether it is blind (`blindPick`) |
| `HABITS` | The typing habits in the manager's storage `mtf:habits` (`{v, prunedDay, entries: {pickKey: [count, lastDay, position]}}`): `sanitizeHabits`, `countHabits`, `pruneHabits` (unused `HABIT_KEEP_MS` 90 days, checked once a day, though `sanitizeHabits` leaves those out already on every read; over `MAX_HABITS` 10,000, those under `HABIT_EVICT_MIN` 10 uses first, oldest last use first), `recordHabits` (one read and one write), `forgetHabits` |
| `SLIP TRIAL` | Test builds only (TASK.md 5.4, 5.9): `runSlipTrial` from `detectOnLoad`; `lookupPicks` (`LOOKUP_TYPED_MIN` 4 letters or more, 5 at first, lowered after 140 of the first 186 picks were shorter; skips counted by reason, `short1`–`short3` by length, `pattern` for `*` and `/`, `SLIP_SMALL_MAX` posts or fewer, not trusted, no habit's tag, no habit slip, not watched; smallest first), `lookUpSlips` (a pick after another: `slipRegex` one search, at most `SLIP_SEARCH_MAX` a save, then `SLIP_VERIFY` candidates counted with `contextTags` in turn, the picked tag's count one lower as this post is in it (not for a pair counted in the last 5 minutes, `recentCounts`: Danbooru caches a count 5 minutes), `judgeContext`, `wideAsks`, `SLIP_COUNT_BUDGET`), the log `mtf:slip-log` (`writeSlipLog`: the save at once, its entries when the lookups end or on `pagehide`, those not done as `left`; the call in `detectOnLoad` in its own try, so the trial stops no card) and the Typo list section (`makeSlipTrialSection`) |
| `DETECTION` | `detectOnLoad` on the page after the save: the added tags (`addedTags`), then `askAbout`: `findWatched` > `findPicked` > `findSuspects` (general, `LOW_COUNT_MAX` posts or fewer, not ignored), one question a tag |
| `POST LISTS` | `/posts` with `#mode-box`: the tag scripts corrected (`correctTagScripts`, on load, on the field's blur, when the typo pairs change); previews' `data-tags` followed by a MutationObserver (`watchPreviews`), a change counted only from the tag script (mode `tag-script`) or a quick edit noted on its click; edits within `LIST_BATCH_MS` of the first asked about together (`askAboutList`), one `ListQuestion` a tag, later posts joining it; a tag's count read as if it went on one post; tags that cannot be typos kept for the page (`settledTags`) |
| `CARDS` | The questions box (`makeToasts`, `waiting`, `showWaiting`, setting `questionsShown`), the three cards (`makeWatchCard`, `makePickCard`, `makeTypoCard`) over a `CardTarget` (the posts a card is about), `runFix` (one post on its page, or every post of a list card with the tag script changed first), `fixPost`, the autocomplete on a card's input (`attachAutocomplete`, `fitMenu`) |
| `TYPO LIST` | `/typo_list`, drawn over Danbooru's 404 page (`#a-not-found`; cloak and title at document-start, the rest on `DOMContentLoaded`): the four lists, filter, adding with a check of the tags (`checkTag`: the tag by its exact name, then its alias), settings (each note in the tip of an ⓘ, `makeHelp`; Escape heard in the capture phase, as the page keeps its keys from `document`), the sync section |
| `GITHUB`, `GIST`, `SYNC` | Requests through `GM_xmlhttpRequest`, the device flow, one secret Gist with `mtf-sync.json`, merge by the later change per entry, the schedule (page open, tab back in view, every 5 minutes, 5 s after a change), one tab at a time |

## Key Design Decisions

- **Three cards, one question a tag**: watch pair > pick > typo. A fixed card takes no place in the box; on a post's page the page reloads once the last question is gone (not while the edit form is dirty).
- **Picks** (`blindPick`): every tag taken by Tab or a tap of one of the first `pickPositions` items (a setting, 3 by default) is noted with its place (`MAX_PICKS` 100, of them `MAX_BLIND_PICKS` 20 blind, which a plain pick never pushes out, `trimPicks`); only a blind one is asked about: the first item, and only when its tag does not start with the typed text (or the text is itself a large tag, `EXACT_FIRST_POSTS`). A kept pick says what a text puts in; another tag for that text is asked about, as the menu's order follows post counts.
- **Post lists**: Danbooru changes a preview in place (`posts/update.js.erb`), so the previews' `data-tags` are the signal. The script's own writes after a fix are skipped (`ownTagWrites`). The wait runs from the first edit, so the card comes while posts are still being tagged; `runFix` takes in the edits not asked about yet before it ends (`askAboutListNow`). A watch pair's or a pick's fix changes the tag script in use only; a typo pair corrects them all.
- **Habits count** (`askAbout`, `askAboutList` with `batchHabits`): the picks whose tags the save added; a tag no card asks about at once, a tag a card asks about when the card closes at its `ask` step with no fix started (`cardHabits`, `correctedCards`, in `closeCard`; not by Close all); on a post list a pick of a tag with an open question on the page joins it (`ListQuestion.habits`, `placeHabits`), of one answered counts at once; nothing when a lookup failed; a tag script's pick once a page (`scriptHabits`). No read on a page with nothing to count. The save's own counts are written `HABIT_WRITE_DELAY_MS` after the cards are drawn (`recordHabitsSoon`), and at once before a reload or on `pagehide` (`flushHabits`). Measured (Chromium slowed 4 times, 10,000 entries all of 3 uses or more, 20 picks): 0.21 s to check, 0.15 s to count and write.
- **Slips by habit** (`findPicked` with the record and `infoOf`, `slipCandidates`): a pick whose text is one neighbouring key off (`isSlip`, `keyNeighbours` built from `KEY_ROWS` and `PHONE_KEY_ROWS`) from a habit's text, or, typed longer, from that text and what follows it in the tag where it starts a word (`isSlipOf`; never another word of the tag: that asked about most 3–6 letter picks); the habit with `HABIT_MIN` 3 uses and `HABIT_RATIO` 3 × (own + 1), not a tag the menu may have listed (`menuMayList`) nor on the post; same menu place first, then uses; after a kept pick's tag, before a blind pick's other candidates. Only for a text of `SLIP_TYPED_MIN` 5 letters or more (4 letters asked about 3–6 in 10 small tags picked on purpose, in a simulation with 300–1,000 habits; 5 letters 4–11 in 100) that put in a tag of `SLIP_SMALL_MAX` 1,000 posts or fewer (its count from the post's tag list or the list's lookup; unknown: no slip) that is no habit's tag. A pick of `HABIT_MIN` uses is trusted (`isTrusted`): no question and no lookup. A habit unused 90 days is dropped when the record is read (`sanitizeHabits`), not only when pruned. The record is read once a save with a pick of an added tag (`readHabits`), its offered habits and each pick's candidates worked out once (`habitsToOffer`).
- **Tag checks are two exact searches**, not `search[name_or_alias_matches]`, which took 1.5–2 s on the site against 0.2 s each (2026-12-07).
- **The autocomplete menu never lies over its input** (`fitMenu`): its height is the room on its side of the input, it scrolls past that, and it opens on the other side when that has more room.
- **Sync merge**: per entry the later change wins, a removal included; removals are remembered `REMOVED_KEEP_MS` (a year), `MAX_REMOVED` a list. Times from the future are pulled back (`clampTimes`).

## Danbooru markup and behaviour the script depends on (`3315bd4`; the tag editor at `70794d9`)

`form#form` with `#post_tag_string` and `#post_old_tag_string` (the upload form has no old tags); the post's tag list `li.tag-type-<n>[data-tag-name]` with `span.post-count[title]`; the post container's `data-id`, `data-tags`, `data-uploader-id`; `.tag-editor .tag-count` (`tag_editor_component.html.erb`, read at upstream `70794d9`, the live site on 2026-12-13; the Typo list link goes in before it, as its sibling: Alpine's `x-text` rewrites the counter's own text. `[data-tag-counter]` until `5ae5759`, 2026-12-11; the quick edit form has a counter too since then, and gets no link); jQuery UI's `ul.ui-autocomplete` with `li.ui-menu-item[data-autocomplete-value]`, `Autocomplete.onTab` taking the first item; `#mode-box`, `input#tag-script-field`, `localStorage` `tag-script-<id>` and `current_tag_script_id`, `body[data-mode-menu]`, `#quick-edit-form[data-post-id]`, `article.post-preview[data-id][data-tags]` (`post_mode_menu.js`, `posts.js`); `#a-not-found` (404 page); `/static/site_map`'s Profile list; `#notice`; the session cookie's `SameSite=Lax`; `/tags.json` (`search[name]`, `search[name_space]`, `search[fuzzy_name_matches]`) and `/tag_aliases.json` (`search[antecedent_name]`, `only=consequent_tag[…]`). For the slip trial (read at `5f682e5`): `search[name_regex]` is a Postgres ERE (Searchable's `where_regex`, flag `e`; `slipRegex` escapes every character but letters, digits and `_` outside brackets, checked against Postgres 16), and `/counts/posts.json?tags=a b` answers `{"counts": {"posts": n}}`, an exact count cached 5 minutes, null on a timeout, 60 a minute and 15 at once (`counts_controller.rb`, `PostQuery#fast_count`, `post_query_policy.rb`).

## Evaluator Rubric (run before declaring done; from the repository root)

| # | Gate | Command | Notes |
|---|---|---|---|
| G1 | Syntax | `node --check MistypedTagFixer/MistypedTagFixer.user.js` | |
| G2 | Tests | `node --test --test-timeout=240000 "MistypedTagFixer/test/*.test.mjs"` | About 360 tests, 100 s. The page tests need Playwright with Chromium (skipped without) |
| G3 | Line length | `awk 'length > 80 && FNR > 25 {print FNR}' MistypedTagFixer/MistypedTagFixer.user.js` prints nothing | The header's lines are exempt |
| G4 | Behaviour | Manual: Tampermonkey on PC Chrome and Firefox for Android | User-run |

## Testing Notes

- `test/pure.test.mjs`: the pure functions. Under Node the script has no `document` and exports them (`ENTRY POINTS`); a function a test needs must be on that list.
- `test/page.test.mjs`: the script in headless Chromium on stand-ins for Danbooru's pages (`open`, an `api` function answering its requests; `runSandboxed` runs it apart from the page as a manager does, with `unsafeWindow`). `LIST_PAGE`, `listServer` and `useListMode` are the post list with Danbooru's tag script and quick edit handlers.
- `test/sync.test.mjs` with `test/fake-github.mjs`: GitHub's Gist API and device flow.
- Real jQuery UI is not in the tests: layout of the autocomplete menu was checked once in headless Chromium with jQuery UI 1.14 (v0.14.4).

## Known limits

Listed in `CHANGELOG.md` under 1.0.0. Two improvements were left for when a list passes 1,000 entries: read the dictionary once a submit, and draw the Typo list page in parts with a delayed filter.
