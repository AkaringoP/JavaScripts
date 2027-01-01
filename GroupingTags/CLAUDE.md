# GroupingTags - Claude Instructions

## Overview
A userscript that adds tag grouping syntax to the Danbooru tag editor.
Users can organize tags into named groups (e.g., `Clothes[ shirt pants ]`) which are persisted in IndexedDB and flattened on submission.

TypeScript project built with Vite + vite-plugin-monkey. Output: `dist/groupingtags.user.js`

## Build & Test
- `npm run dev` — Vite dev server
- `npm run build` — Run tests + compile + build (`vitest run && tsc && vite build`)
- `npm run test` — Run Vitest
- `npm run lint` / `npm run fix` — GTS lint / auto-fix

## External Dependencies
- **vite-plugin-monkey** — Tampermonkey header generation and GM_* API bridging

Uses `GM_getValue`, `GM_setValue`, `GM_deleteValue` via `@grant`. No request leaves Danbooru: there is no `GM_xmlhttpRequest` and no `@connect`.

## Architecture

### Entry Point
`src/main.ts` → `main()`: Initializes toggle UI, form interception, syntax highlighting, and sidebar.

### Data Flow
1. User edits tags with grouping syntax in textarea
2. `parser.ts` parses groups on form submit
3. Groups saved to IndexedDB via `db.ts`, tags flattened for Danbooru submission, and the submit sent on with `form.requestSubmit` (see Key Rules)
4. On page load, groups restored from IndexedDB and re-applied to textarea

## Key Rules
- Artist/Copyright/Meta tags cannot be grouped (validation enforced on submit)
- The grouping syntax is `GroupName[ tag1 tag2 tag3 ]`. **It is a group only with white space (or nothing) between the brackets**: Danbooru has tags like `00_qan[t]`, and a tag name never holds white space. `findGroups` in `parser.ts` is the one place that decides; the submit, the typing help and the highlighting all ask it. Never match brackets with a regex of your own.
- Groups are held in objects from `emptyGroups()` (no prototype), since a group may be called `constructor`. They are saved in lower case, as Danbooru saves tags.
- **Broken group syntax stops the submit** (`findBrokenGroup`): `name[` is a valid tag name on Danbooru, so an unclosed group would become a new tag. A tag the post already has is never an error, and a `\` before the `[` lets a new one through; the backslash is taken out before the submit.
- **Danbooru's own colored tag box** (`.colored-tag-input`, the `colored_tag_input` beta feature) draws an overlay behind a transparent textarea, as `SyntaxHighlighter` does. With it on the page only `NativeOverlayMarker` runs: it colors the group names in Danbooru's overlay and changes nothing that affects the text's width.
- **Group colors** (`stringToColor`) come from the name's hash, over the hues at least 25 degrees (on the OKLab circle) from every category color. The category colors are read from the page's CSS variables (`--artist-tag-color` and so on), so another theme is followed. About a quarter of the circle is left: two groups of one post can look alike.
- `dist/` output is a single bundled `.user.js` — do not edit directly
- **Groups live in IndexedDB only.** The Gist sync of versions up to 1.0.1 is gone; `main()` deletes what it kept in the manager's storage (the GitHub token, the Gist's id, its state: `GIST_SYNC_KEYS`). `PostTagData.isImported` stays on rows those versions imported from another user's Gist, so a later move to a central store can leave them out (see `central-sharing-plan.md`).
- **The submit is handed on, never sent around the other listeners** (v1.0.1): the listener is on `document` in the capture phase, so it runs before any listener on the form (BottomUpTagRemoval's among them). It holds back only a submit whose text holds groups: it saves them, flattens the text, waits a task (`requestSubmit` does nothing inside the dispatch of a submit) and sends the form on with `requestSubmit(submitter)`, which its own listener lets pass (`isHandingOn`), so the listeners after it and Danbooru's rails-ujs see the tags Danbooru will get. Every other submit (the script off, no group syntax, or another script sending on text this script already flattened) goes on at once, untouched; the saved groups follow it after the dispatch, only when no listener cancelled it (`followPlainSubmit`). Holding back a submit another script sends on would bring it back to that script after it stopped expecting it: BottomUpTagRemoval would ask a second time. Up to v1.0 every submit was cancelled and sent with `form.submit()`, which fires no submit event, so BottomUpTagRemoval never ran on post pages, even with the toggle off.
