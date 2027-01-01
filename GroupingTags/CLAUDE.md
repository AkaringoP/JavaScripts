# GroupingTags - Claude Instructions

## Overview
A userscript that adds tag grouping syntax to the Danbooru tag editor.
Users can organize tags into named groups (e.g., `Clothes[ shirt pants ]`) which are persisted in IndexedDB and flattened on submission.

TypeScript project built with Vite + vite-plugin-monkey. Output: `dist/groupingtags.user.js`

## Build & Test
- `npm run dev` — Vite dev server
- `npm run build` — Type check + tests + build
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
- **Group colors** (`groupColors` in `colors.ts`) are for all groups of a post at once, in their saved order. Each name seeds Borland C's `rand()` (an homage to StarCraft) and draws hues until one is 20 degrees from the groups before it. The hues are those at least 25 degrees (on the OKLab circle) from every category color, which are read from the page's CSS variables (`--artist-tag-color` and so on). The first three draws are thrown away: near seeds (`Girl1`, `Girl2`) start with near numbers.
- **A tag finished in a group is taken from outside the groups** (`takeLooseCopies` in `input_handler.ts`): finished means the caret is off it. Only tags new in a group since the last look count, and after a deletion or an undo the text is taken as it is, so that an undo is not done over. It listens to `selectionchange` too: Danbooru's autocomplete sends its input event through jQuery, which native listeners do not hear.
- **Implied tags come along** (`core/implications.ts`), from the more specific tag to the more general ones only, and only those the post has: nothing is ever added to the post. In the tag box `planMoves` writes them after the tag; the sidebar uses `withImplied` and `withoutImplied`. A tag may be in several groups, so a `jacket` implied by the tags of two groups is in both. The box asks for all its tags when it gets the focus (one request for a usual post), later for a new tag alone; until the answer comes the tag itself has moved already, and without an answer only that happens. A deletion in the text takes nothing else out.
- **Tag categories come from the sidebar** (`readTagCategories`), not from `/posts/ID.json`.
- **The tag counter** (`tag-counter.ts`) is corrected in the page, not through Danbooru's `tagEditor` object: a userscript with grants may not see properties the page put on its elements.
- **The circle's menu** (`toggleGroupMenu`) saves when it closes, however it closes, except by Esc. Its keys are taken in the capture phase while it is open, never from a text field, so Danbooru's shortcuts wait. Touch screens (`hover: none`) get their sizes in `styles.ts` alone; the close line is the same element, drawn as an arrow or as "Done".
- All CSS is in `GLOBAL_CSS` (`styles.ts`).
- **Only danbooru.donmai.us**: IndexedDB belongs to one host, so safebooru would have groups of its own. It waits for the central store.
- `dist/` output is a single bundled `.user.js` — do not edit directly
- **Groups live in IndexedDB only.** The Gist sync of versions up to 1.0.1 is gone; `main()` deletes what it kept in the manager's storage (the GitHub token, the Gist's id, its state: `GIST_SYNC_KEYS`). `PostTagData.isImported` stays on rows those versions imported from another user's Gist, so a later move to a central store can leave them out (see `central-sharing-plan.md`).
- **The submit is handed on, never sent around the other listeners** (v1.0.1): the listener is on `document` in the capture phase, so it runs before any listener on the form (BottomUpTagRemoval's among them). It holds back only a submit whose text holds groups: it saves them, flattens the text, waits a task (`requestSubmit` does nothing inside the dispatch of a submit) and sends the form on with `requestSubmit(submitter)`, which its own listener lets pass (`isHandingOn`), so the listeners after it and Danbooru's rails-ujs see the tags Danbooru will get. Every other submit (the script off, no group syntax, or another script sending on text this script already flattened) goes on at once, untouched; the saved groups follow it after the dispatch, only when no listener cancelled it (`followPlainSubmit`). Holding back a submit another script sends on would bring it back to that script after it stopped expecting it: BottomUpTagRemoval would ask a second time. Up to v1.0 every submit was cancelled and sent with `form.submit()`, which fires no submit event, so BottomUpTagRemoval never ran on post pages, even with the toggle off.
