# GroupingTags: notes for Claude

A Tampermonkey userscript that adds named groups of tags,
`Name[ tag1 tag2 ]`, to Danbooru's tag box and sidebar. The groups are shared
through a server of the script's own (`server/`) and Danbooru gets the tags alone. TypeScript,
bundled by Vite and vite-plugin-monkey into `dist/groupingtags.user.js`.

This page holds what every change needs. What a feature does and why is in
`docs/`, one page a subject: **read the page before changing the feature,
and change it with the feature** ([where to look](#where-to-look)). The
rules of the repository are in [../CLAUDE.md](../CLAUDE.md).

## Working principles

- **Search before reading**: find the target with Grep or Glob.
- **Report before changing behaviour** a user can see, and wait for the confirmation.
- **Test right after an edit**: the unit tests of the file, or the scenarios of the part.
- **Trust the gates, not a feeling** that it looks fine. When one fails, fix the cause: no suppression, no way around.
- **Name the changed files** and how they changed in every report.
- **One task at a time.**
- **The userscript header and `dist/` are generated** (`vite.config.ts`): never edit them by hand.

## Writing rules

For code, comments, documents and commits:
[shared-standards.md](https://github.com/AkaringoP/Danbooru-Insights/blob/main/docs/shared-standards.md).
`scripts/check-writing.mjs` checks the ones a program can find.

- **A comment says why the code is as it is now.** Not what the next line does, how it used to work or who asked.
- **No task numbers, and no release numbers** unless the code handles data that release wrote (`isImported`).
- **No commented-out code.** No em dash.
- **A `catch` that swallows an error says why that is safe.**
- **Unknown is unknown**: groups that could not be read are not "no groups", and the user is told.
- **One helper, one place.** Search before writing a small one (`splitWords`, `tagOf`, `emptyGroups`).
- **Commit subjects** are `type(groupingtags): what changed`, the type one of `feat`, `fix`, `docs`, `refactor`, `test`, `chore`. One change a commit. Claude's co-author line stays.
- **The CHANGELOG says what a user sees.** A decision goes into [docs/decisions.md](docs/decisions.md) with its date and reason.

## Code rules

- TypeScript by [GTS](https://google.github.io/styleguide/tsguide.html).
- **`findGroups` in `parser.ts` decides what a group is.** Never match brackets with a regex of your own: Danbooru has tags like `00_qan[t]`.
- **Groups are objects from `emptyGroups()`**, without a prototype, since a group may be called `constructor`.
- **`PostGroups` in `post-groups.ts` is the only way to read and change groups**, with `mergeGroups` for the user's changes. Never write groups that were read earlier.
- **Trouble with the server never holds tags back**, and nothing is sent that the user did not change or press "Share" for.
- **The script never adds a tag to a post**, and sends the submit on with `requestSubmit`, never around the other listeners.
- **Artist, copyright and meta tags cannot be in a group.**
- **All CSS is in `GLOBAL_CSS`** (`src/styles.ts`). A fixed value is a class, not an inline style. No backtick in a CSS comment: the styles are a template literal, and it ends them.
- **Only danbooru.donmai.us**, and no request to a host other than the two in `@connect` (`api.ts`). None at all with the script switched off.
- **Before relying on how Danbooru behaves**, look in [../docs/danbooru](../docs/danbooru/README.md), then in its source, and record what was found there.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Vite's dev server |
| `npm run build` | The unit tests, then the bundle in `dist/` |
| `npm run lint`, `npm run fix` | The writing check and GTS |
| `npm run test` | The unit tests |
| `npm run test:e2e` | The bundle, then the scenarios in a browser |

## Gates

Work is done when all pass. CI runs them before a release is deployed.

| # | Gate | Command |
|---|---|---|
| 1 | Types | `npx tsc -p .` |
| 2 | Writing, lint and style | `npm run lint` |
| 3 | Unit tests and the build | `npm run build` |
| 4 | Scenarios | `npm run test:e2e` |
| 5 | The server, after a change to it, to `src/core/merge.ts`, `src/core/rules.ts` or `src/parser.ts` | `npm run check` in `server/` |

A visible change is also looked at in a browser, light and dark, with a
mouse and on a touch screen. The scenarios' page is a model of Danbooru's,
not its CSS.

## Branches and releases

- `main` holds releases and takes no direct commit. Work happens on `feature/<short-name>` or `hotfix/<short-name>`, from `main`.
- The version is in `package.json`. A release adds its section to the CHANGELOG.
- A push to `main` deploys `dist/groupingtags.user.js` to the `build` branch, where installed scripts look for updates.

## Where to look

| Before changing | Read |
|---|---|
| Anything in a new place | [architecture.md](docs/architecture.md) |
| The syntax, typing, the submit, colors in the box, the counter | [tag-box.md](docs/tag-box.md) |
| The circles, their menu, the view by group, group colors | [sidebar.md](docs/sidebar.md) |
| Reading or saving groups, failures of the browser | [storage.md](docs/storage.md) |
| A test, a command, a release | [development.md](docs/development.md) |
| Why it is this way | [decisions.md](docs/decisions.md), [CHANGELOG.md](CHANGELOG.md) |
| The server and the central store | [server.md](docs/server.md), [groupingtags-server-integration-design.md](groupingtags-server-integration-design.md) |
| The history of a post, restoring, the admin's tools | [history.md](docs/history.md) |
