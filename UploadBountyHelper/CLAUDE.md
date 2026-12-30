# UploadBountyHelper: notes for Claude

Shows Danbooru's [Upload Bounty Thread](https://danbooru.donmai.us/forum_topics/24186)
on the pages where people act on it. Two pieces:

- `scripts/build-bounty.mjs` runs on GitHub Actions (`../.github/workflows/update-bounty.yml`) and turns the thread into `data/bounty.json`.
- `UploadBountyHelper.user.js`, one file without a build step, reads that JSON and adds to the pages of Danbooru, Pixiv and X.

How each part works and why: [docs/design.md](docs/design.md). **Read its section
before changing a part, and change it with the part.**

## Rules

- **`data/bounty.json` is written by the workflow only.** Never edit it by hand: change the build script and let it run. A push of `scripts/**` to any branch starts the workflow, which commits to that branch.
- **A failed or malformed answer ends the build**, except an artist's statistics (`stats: null`). Taken for "none", it would shorten the list and publish that.
- **The build's output is the same for the same input.** Sort whatever comes from parallel requests or a `Map`.
- **An unknown value is null in the JSON and `—` on the page**, never 0.
- **A new field the panels need raises the number in `CACHE_KEY`**, so that no old cache shows unknowns. `schema_version` goes up only when an older script could not read the file.
- **`@version` goes up with every change a user can notice**: Tampermonkey updates by it.
- **Danbooru's API is asked for one thing only**: an artist's posts, when a ranking or an artist card is opened. Everything else comes from the JSON.
- **The icons exist twice**, as strings in the script and in `assets/*.svg`. Change both.
- **Danbooru has no Turbo**: every page is a full load. Pixiv and X change pages without one.
- **Danbooru-Insights runs on the artist pages too.** Its needs are in [docs/design.md](docs/design.md#beside-danbooru-insights): no `<h1>` and no class with `post-count` in our elements, among others.
- **CSS names begin with `ubm-`.** The panels take Danbooru's own colour variables. The upload page's labels and the artist page's button name Danbooru's dark themes one by one (`dark`, `halloween_night`, `christmas_night`): a new one goes into every such rule.
- **No backtick in a CSS comment**: the styles are template literals, and it ends them.

Writing rules for code, comments, documents and commits: `docs/shared-standards.md`
of `AkaringoP/Danbooru-Insights`. In short: a comment says why the code is as it
is now, without release or task numbers; no em dash; no counts that go out of date.

## Checks

| Check | How |
|---|---|
| The userscript parses | `node -e "new Function(require('fs').readFileSync('UploadBountyHelper.user.js','utf8'))"` |
| The build script parses | `node --check scripts/build-bounty.mjs` |
| The build works and is stable | Run `node scripts/build-bounty.mjs <file outside the repository>` twice and compare. Differences are posts that came in between |
| The pages | In a browser: an upload page of a listed artist, the thread, an artist page with and without Danbooru-Insights, a Pixiv profile, an X timeline. The thread and the artist page at a phone's width as well |

There is no automated test. Only a real device shows Tampermonkey's requests, a
phone's back gesture and Safari.
