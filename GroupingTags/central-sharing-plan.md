# GroupingTags — Central Sharing Plan

Planning note, 2026-12-03. Nothing here is implemented yet.

## Direction

- Group data is shared contribution data, like Highlight Important Tags. Many users add groups to posts and everyone reads the same set. The goal is one central store.
- The Gist sync was a stopgap, and it is gone (see below). Until a central store exists, groups stay in the browser they were made in.
- Per-person device sync, like PersonalFavoritePages plans with encrypted gists, does not fit here. Group data is meant to be public, so there is nothing to hide. Per-user copies also never merge into one shared set.

## Where the central store lives (open)

| Route | What it is | Identity | Who runs it |
|---|---|---|---|
| A. Native Danbooru feature | [`groupingtags-server-integration-design.md`](groupingtags-server-integration-design.md): tables, versions, policy, search syntax | Danbooru account (same-origin requests) | Danbooru. Needs upstream to accept it |
| B. Own backend, shared with HIT | Small API on Cloudflare Workers. The script calls it with `GM_xmlhttpRequest` | A separate login (see below) | The script author |

- No work on route A exists in the `AkaringoP/danbooru` fork (checked `bbd9f40`, 2026-11-11). The `tag_group:` wiki prefix in `wiki_page.rb` is unrelated.
- If B comes first, follow the data model of A: one shared set of groups per post, a version row per change, last write wins per post. Moving to A later is then a data move, not a redesign.

### Things route B has to settle

- **Identity.** Needed for history and abuse handling.
  - Option 1: GitHub OAuth device flow, using the same OAuth app as PersonalFavoritePages sync.
  - Option 2: a proof of the Danbooru account. The page shows the user id, but the server cannot verify it without the user's API key.
- **Stale groups.** Tags on a post change (removed, aliased). Drop missing tags from groups on read or on save, and soft delete a group that becomes empty, as route A does.
- **Abuse and moderation.** Rate limits per user, a history view, reverts. Who moderates is undecided.
- **Load.** Script users read groups on every post page. The free Workers quota (100,000 requests a day) is per Cloudflare account, so it is shared with HIT. Reads need caching.
- **Storage.**
  - D1 or Durable Objects fit posts, groups and versions.
  - KV does not fit: writes propagate slowly, and the free tier allows 1,000 writes a day.
- **Device sync.** Comes for free, since every device reads the central store.

## The Gist sync is removed

Removed on 2027-01-01, after 1.0.1. What it did, checked at `92c3f6b`:

- **Upload only.** It merged local data into the gist and never wrote gist data back, though its button said "Sync Now (Upload/Download)".
- **One gist per device.** A second device made its own gist instead of finding the first.
- **Deletions did not reach the gist.** There were no tombstones.
- **Other devices imported by hand**, with the gist id.

So it was a backup, not a sync, and it needed a classic GitHub token with the `gist` scope (every gist of the account), kept as plain text.

What is left of it:

- **The user's gist** ("Danbooru Grouping Tags Data") stays in their GitHub account. They can delete it and revoke the token.
- **The manager's storage** is cleaned by the script on its next run: the token, the gist id and the sync's state (`GIST_SYNC_KEYS` in `src/main.ts`).
- **`isImported`** stays on rows that were imported from another user's gist and not changed since.
- **No way to carry groups to another browser** until the central store exists.

## Moving existing data to the central store

- One-time upload: on first run of the central version, send the user's IndexedDB groups as their contributions, without the rows marked `isImported` (another user's work). This matches the migration item in section 10 of the design doc.
- Two users' uploads can cover the same post. This needs a rule: first upload wins and later ones go to history, or the newer `updatedAt` wins.
- Tell users they can delete the gist the removed sync left and revoke its token.

## Not in scope

- PersonalFavoritePages keeps its own encrypted Gist sync (feature E, v2.4.0). Its data is personal; this data is shared. The two can share a GitHub OAuth app only if route B uses GitHub login.

## Open questions

1. Route A, route B, or B first and then A?
2. For route B: how users sign in.
3. For route B: how it fits with HIT's backend, if HIT has one designed (the HIT repo was not visible in this session), and how the free quota is split.
4. The rule for conflicting uploads when existing data moves over.
5. Who moderates, and how reverts work.
