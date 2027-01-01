# Development

TypeScript, bundled by Vite and
[vite-plugin-monkey](https://github.com/lisonge/vite-plugin-monkey) into one
file, `dist/groupingtags.user.js`. The userscript header is written by the
build from `vite.config.ts` and the version in `package.json`.

## Setup

```bash
npm install
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Vite's dev server |
| `npm run build` | The unit tests, then the bundle in `dist/` |
| `npm run lint` | The writing check, then GTS (ESLint and Prettier) |
| `npm run fix` | GTS, fixing what it can |
| `npm run test` | The unit tests (Vitest) |
| `npm run test:e2e` | The bundle, then the scenarios in a browser |

## Tests

**Unit tests** (`test/*.test.ts`) cover what works on text and data alone:
the group syntax, the moves of typed tags, implications, colors, the order
of tags, and the merge of groups changed in two places.

**Scenarios** (`test/e2e/`) run the built script in Chromium on a page made
in the shape Danbooru gives a post (`test/e2e/harness.ts`): the tag box, the
circles and their menu, two tabs, a browser that cannot read or save. No
request reaches the network. They need a browser once:

```bash
npx playwright-core install chromium
```

`GROUPINGTAGS_CHROMIUM` names another Chromium to use.

The page of the scenarios is a model. What only the site can show (its CSS,
its autocomplete, a logged-in edit form, Firefox) is checked by hand before a
release.

## The writing check

`scripts/check-writing.mjs` counts what the
[shared standards](https://github.com/AkaringoP/Danbooru-Insights/blob/main/docs/shared-standards.md)
forbid and a program can find: em dashes, task and release numbers in
comments, emoji in code, empty `catch` blocks, links to files that are not
there. `writing-budget.json` holds the counts that are allowed to stay, which
are those of the two plans for the central store. A count over its budget
fails `npm run lint`; a count under it asks for the budget to be lowered.

## Releases

The version is in `package.json`. A release adds its section to the
CHANGELOG, with what a user sees.

A push to `main` runs `.github/workflows/build.yml` of the repository: lint,
unit tests, build, scenarios. When they pass, `dist/groupingtags.user.js`
goes to the `build` branch, where the userscript managers of the users look
for updates.

Work happens on `feature/<short-name>` or `hotfix/<short-name>`, from
`main`. `main` takes no direct commit.
