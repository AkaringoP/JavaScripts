# JavaScripts Monorepo - Claude Instructions

## Project Overview
A collection of Tampermonkey userscripts for Danbooru and related sites.
GitHub repository: `AkaringoP/JavaScripts`

### Project List
| Project | Language | Build | Description |
|---|---|---|---|
| BottomUpTagRemoval | JS | None (single file) | Confirmation popover that walks implication chains and offers to remove parent tags when a child is removed |
| DanbooruInsights | TS | Vite + vite-plugin-monkey | Contribution graph & analytics dashboard |
| ExternalScripts | JS | None (single files) | Third-party userscripts maintained here; originals kept unchanged in `ExternalScripts/archives/` (see `ExternalScripts/CLAUDE.md`) |
| GroupingTags | TS | Vite + vite-plugin-monkey | Tag grouping |
| HighlightImportantTags | JS + TS server | None (single file); server: wrangler | Marks of a post's important tags (3 uploader + 7 community), shared through a Cloudflare Worker + D1 backend in `server/`; verification by a DMail to yourself (see `HighlightImportantTags/CLAUDE.md`) |
| LocateInGallery | JS | None (single file) | Gallery page location finder |
| MistypedTagFixer | JS | None (single file) | Asks about a tag made by a typo right after a save, fixes the post, and replaces remembered typos silently on submit; watch pairs and autocomplete picks are asked about only. Optional sync through the user's own GitHub Gist, so it has `GM_*` grants (see `MistypedTagFixer/CLAUDE.md`) |
| MobileNoteAssist | JS | None (copy of a release) | Mobile note assistant *(moved to AkaringoP/Danbooru-Mobile-Note-Assist — the `.user.js` here is a copy of its release for older links, refreshed daily by `sync-mobilenoteassist.yml`; don't edit it, see `MobileNoteAssist/README.md`)* |
| NextRandomPost | JS | None (single file) | Random post navigation |
| PersonalFavoritePages | JS | None (transition files only) | Per-account list of saved Danbooru pages *(moved to AkaringoP/Danbooru-Personal-Favorite-Pages in v2.4.1 — the 1.1.1 file at the old install path and the 2.4.1 release in `transition/`, which `build.yml` puts on the `build` branch, are kept for older installs; see `PersonalFavoritePages/README.md`)* |
| PixivSearchAndUpload | TS | Vite + vite-plugin-monkey | Runs on pixiv's mobile and desktop pages; Danbooru-presence bars (a line of words on a desktop) and an upload button. Also on Danbooru's upload pages, for the notice when an upload from pixiv is sniped and the block of a pixel-perfect duplicate. A desktop can switch it off from the menu (`PC pages`); the built `.user.js` is committed (see `PixivSearchAndUpload/CLAUDE.md`) |
| PostTimeline | JS | None (single file) | Post timeline (source publish date, asset upload, post creation) |
| XSearchAndUpload | JS | None (single file) | Runs on x.com / twitter.com; Danbooru-presence bar under tweet images and one-click upload button. Also on Danbooru's upload pages, for the notice when an upload from X is sniped and the block of a pixel-perfect duplicate |

## Common Environment
- All scripts are Tampermonkey userscripts
- Browser environment only (Node.js APIs unavailable)
- JS projects: single `.user.js` file output (no bundler)
- TS projects (DanbooruInsights, GroupingTags, PixivSearchAndUpload): built with Vite, output to `dist/` directory. PixivSearchAndUpload also copies its bundle next to its sources and commits it

## Code Style
- JavaScript: Follow [GJS (Google JavaScript Style Guide)](https://google.github.io/styleguide/jsguide.html)
- TypeScript: Follow [GTS (Google TypeScript Style Guide)](https://google.github.io/styleguide/tsguide.html)

## Working Principles
- **Search before reading**: Always search with qmd first before reading files
- **Report before changing behavior**: Always confirm before making changes that affect existing behavior
- **Report changed files after each task**: Clearly state which files were changed and how
- **One task at a time**: Do not mix multiple tasks in a single session
- **Preserve UserScript headers**: Do not arbitrarily modify metadata blocks such as `@version`, `@match`, `@grant`
- **Check the Danbooru source**: Every script here builds on Danbooru. Before relying on how Danbooru behaves (search syntax and limits, API fields, upload URLs, source parsing, rate limits), look it up in the `danbooru/danbooru` codebase (in cloud sessions the `AkaringoP/danbooru` fork is checked out next to this repository) and record the commit checked. Confirm on the live site what the source cannot show (tag data, limits in front of the app)
- **Danbooru facts live in `docs/danbooru/`**: one page per topic (search tag limit, rate limits, posts API, markup…), each fact with its source and the commit it was checked at; start from [docs/danbooru/README.md](docs/danbooru/README.md). Look there before checking the source, and when a check finds something new or changed, update the page and its `log.md` rather than only a project's notes

## Multi-Model Workflow
When multiple tasks are queued, use a two-model pipeline:
1. **Opus** — Algorithms, core logic, architectural decisions, and code review after each task
2. **Sonnet** — Straightforward implementation (dead code removal, refactoring, mechanical changes)

Process per task:
1. Opus or Sonnet implements (based on complexity)
2. Opus reviews the result
3. If issues found → Sonnet fixes → Opus re-reviews
4. Move to next task once review passes

## Git Branching Strategy
- `main` — Stable releases only. Always deployable.
- `feature/*` — New features and improvements. Branch off from `main`, merge back to `main`.
- `hotfix/*` — Urgent bug fixes. Branch off from `main`, merge back to `main`.
- Direct commits to `main` are not allowed.
- Branch naming: `feature/<short-description>` / `hotfix/<short-description>`

## Notes
- Projects with `@grant none` cannot use GM_* APIs
- External libraries must be loaded via `@require` only (no import/require, except for TS build projects)
- CSS is managed collectively in a `GLOBAL_CSS` constant and injected via JS (no separate CSS files)
