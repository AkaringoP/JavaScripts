# GroupingTags — Central Sharing Plan

Planning note, 2026-12-03. Nothing here is implemented yet.

## Direction

- Group data is shared contribution data, like Highlight Important Tags. Many users add groups to posts and everyone reads the same set. The goal is one central store.
- The Gist sync was a stopgap. It lets one person carry their groups between devices while no central store exists. It is not the long-term design.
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

## Until then: the current Gist sync

What the code does now (checked at `92c3f6b`):

- **Upload only.**
  - `SyncManager.syncShard` merges local data into the gist and PATCHes it.
  - It never writes gist data back to IndexedDB, though the settings button says "Sync Now (Upload/Download)".
- **One gist per device.** `initializeGist` creates a new gist on any device with no stored gist id. A second device gets its own gist instead of finding the first.
- **Deletions do not reach the gist.**
  - Removing all groups from a post deletes the local record.
  - Sync only walks local records, so the gist keeps the old groups. There are no tombstones.
- **Other devices import by hand.** They use "Import External Gist" with the gist id.

Decision: keep it as it is and do not build on it.

- **Small fix, as its own task.**
  - Rename the button to match what it does, for example "Back up to Gist (upload)".
  - Correct the README. It promises "Cross-Device Sync" and "User Collaboration".
  - These change visible behavior, so report before doing them.
- **Only if the central store is far off:** make the sync two-way.
  - Read on page open.
  - Find the existing gist with `GET /gists` instead of creating one.
  - Add tombstones for deletions.
  - The connection flow from PersonalFavoritePages sync (device flow) could be reused.
  - Not planned now.

## Moving existing data to the central store

- One-time upload: on first run of the central version, send the user's IndexedDB groups as their contributions. Optionally include their gist. This matches the migration item in section 10 of the design doc.
- Two users' uploads can cover the same post. This needs a rule: first upload wins and later ones go to history, or the newer `updatedAt` wins.
- After the upload, the Gist code and the GitHub token go away (design doc section 7.2). Tell users they can delete the gist and revoke the token.

## Not in scope

- PersonalFavoritePages keeps its own encrypted Gist sync (feature E, v2.4.0). Its data is personal; this data is shared. The two can share a GitHub OAuth app only if route B uses GitHub login.

## Open questions

1. Route A, route B, or B first and then A?
2. For route B: how users sign in.
3. For route B: how it fits with HIT's backend, if HIT has one designed (the HIT repo was not visible in this session), and how the free quota is split.
4. The rule for conflicting uploads when existing data moves over.
5. Who moderates, and how reverts work.
