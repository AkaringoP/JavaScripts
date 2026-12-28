# Danbooru facts

How Danbooru behaves, as the userscripts in this repository and its sibling repositories (Danbooru-Insights, Danbooru-Mobile-Note-Assist, Danbooru-Personal-Favorite-Pages) rely on it. One page per topic; read this index first and open only the pages a task needs.

Checked against danbooru `957c3be` (2026-12-27), the commit the live site runs since 2026-12-28 (`version.danbooru_version` in `https://danbooru.donmai.us/status.json`). The `AkaringoP/danbooru` fork's `master` may lag behind it; an upstream commit can be fetched through the fork by its full id (`git fetch origin <sha>`).

## Pages

| Page | What it holds |
|---|---|
| [search-tag-limit.md](search-tag-limit.md) | Terms per search by the viewer's level, the free metatags, the 422 |
| [pagination.md](pagination.md) | Numbered page limits, `a`/`b` cursors, list and id-list sizes in a search |
| [rate-limits.md](rate-limits.md) | Per-action server limits, `X-Rate-Limit`, the Cloudflare edge 429 |
| [posts-api.md](posts-api.md) | `/posts.json` fields, deleted and banned posts, hidden posts, `media_asset[variants]` |
| [counts-and-reports.md](counts-and-reports.md) | `/counts/posts.json` and its `null`, `/reports/posts.json` buckets and ranges |
| [tags-and-wiki.md](tags-and-wiki.md) | Aliases, implications, tag categories, wiki titles, artists and their wikis |
| [forum-and-burs.md](forum-and-burs.md) | Forum topics and posts, read state, BURs, what each level sees |
| [notes.md](notes.md) | Note boxes, embedded notes, the sanitizer, notes#preview |
| [uploads.md](uploads.md) | Upload URLs and forms, source lookups, versions |
| [session-and-csp.md](session-and-csp.md) | Content Security Policy, CSRF, the session cookie, requests from a userscript |
| [access.md](access.md) | Who may open which page by level, the 403 / 404 / 422 answers and the error page's body, secrets carried in an address |
| [markup.md](markup.md) | Selectors, `data-*` attributes, CSS variables and page scripts the userscripts depend on |
| [log.md](log.md) | What changed on Danbooru and when, and which earlier beliefs were wrong |

## How a page is written

```markdown
# Title

Checked against danbooru `f3daafd` (2026-12-21).

## Facts
- One fact per bullet, in plain words.
  Source: `app/models/user.rb` (`User#tag_query_limit`)
- A fact only the live site shows.
  Live: 2026-11-12 (Danbooru-Insights), anonymous

## Conflicts
- Where two sources disagree (the code and a forum post, two projects' notes, the code and the live site), both sides and which one holds.

## Superseded
- What was true before, until when, and what replaced it.

## Used by
- Project: module or feature that relies on the facts above.
```

- **Every fact has a source**: a path in `danbooru` with the class, method or constant, or a live check with its date, the project that made it and whether it was logged in. A fact without one is not written.
- **Conflicts stay conflicts**: when two sources disagree, both are written down with which one holds and why; neither is silently dropped.
- **Superseded facts stay**: an old value is moved to Superseded with its end date, not deleted. Scripts and notes written against it still exist.
- **Used by**: lists what to check when the fact changes.
- **Rechecking**: when the fork is updated, read `git diff <checked commit>..<new commit>` over the files a page cites, fix what moved, and update the commit line. Add a line to [log.md](log.md) for every change of behaviour.
- Project notes (`CLAUDE.md`, `.claude/rules/`) link here rather than repeat a fact, but keep the few they cannot work without.
