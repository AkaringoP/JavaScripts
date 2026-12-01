# PixivSearchAndUpload - Claude Instructions

## Overview
Danbooru-presence bars and an upload button for pixiv's mobile pages, and
on Danbooru's upload page a notice when someone else posts the file first;
the pixiv counterpart of `XSearchAndUpload`. TypeScript, built with Vite and
vite-plugin-monkey into `PixivSearchAndUpload.user.js`. `README.md` holds
what was learned about pixiv's markup and about Danbooru; read its
maintainer part, "Rules that must keep holding" first, before changing
behaviour.

## Commands
| Command | Does |
|---|---|
| `npm ci` | Install (Node 22+) |
| `npm run check` | Lint with no warnings allowed, type check, unit tests |
| `npm run bundle` | Build `src/` into `PixivSearchAndUpload.user.js` |
| `npm run test:e2e` | Bundle, then run the scenarios in Chromium |
| `npm run perf` | Bundle, then measure what the script costs a long page, next to the Mod and the page alone (README, "What it costs"). About 40 minutes for everything; narrow it with `PDSU_PERF_SIZES`, `PDSU_PERF_LAYOUTS`, `PDSU_PERF_SUBJECTS` |
| `npm run fix` | Apply formatting and auto-fixes |
| `node test/run_capture.js` | Scenarios of the DOM capture tool |

## Rules
- **Strictest checks.** Google TypeScript Style with every stricter compiler
  and lint check on (`tsconfig.json`, `eslint.config.js`). Do not loosen a
  rule to make code pass. An `eslint-disable`, `@ts-expect-error`, `any`,
  `!` or unchecked `as` needs a comment that says why it cannot be avoided.
- **Tests first.** Logic that needs no browser goes in a pure function with a
  `test/unit` test written before it. Behaviour that involves the page or
  requests gets a `test/e2e` scenario first.
- **Real markup only.** Scenario pages are built from the excerpts in
  `test/fixtures/`. Markup that was guessed does not count as tested; ask for
  a new capture instead (`test/capture.user.js`).
- **The bundle is committed.** After any change to `src/` run
  `npm run bundle` and commit `PixivSearchAndUpload.user.js` with it. Never
  edit that file.
- **Header.** It lives in `vite.config.ts`. `@name`, `@match`, `@connect`
  and the like change only with the user's confirmation (the present values
  were confirmed on 2026-11-30, the match for `*.donmai.us/uploads/*` on
  2026-12-01). `@version` follows `package.json`.
- **Release.** The release is the bundle on `main`; nothing is deployed.
  `@updateURL` and `@downloadURL` are added with 1.0.0, pointing at
  `https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/PixivSearchAndUpload/PixivSearchAndUpload.user.js`,
  and not before: a phone that installed a build from a branch has to keep
  updating from that branch until then.
- **Browser only.** No Node API in `src/`, no HTML built from strings, CSS in
  one constant injected by the script.
- **Mobile only for now.** On a desktop browser the script must not read or
  change the page. Whether to support desktop pixiv is the user's decision.
- **Danbooru.** Check behaviour in the Danbooru source first and add it to
  the README's table with the file and commit.
- **Capture tool.** `test/capture.user.js` is plain JavaScript in Google
  JavaScript Style. Its replacement rules protect what the user browses:
  never loosen them. Captures of the R-18 list pages are used for analysis
  only and are not committed.
