# The central store: server design

Planned for 1.2.0. **Nothing of it is built or deployed yet.** Everyone who
runs the script sees and edits the same groups, as with Highlight Important
Tags (HIT).

## The parts

| Part | Does |
|---|---|
| `groupingtags-api`, a Cloudflare Worker in `GroupingTags/server/` | Holds the groups and their history in a D1 database of its own. Enforces every rule |
| `hit-api`, HIT's Worker | Signs users in and holds the block list, for both scripts |
| The script | Shows what the server answers, and keeps a copy in the browser |

The Worker asks Danbooru for nothing. Reading needs no account. Writing needs
a token from HIT: a Danbooru account at least 7 days old that proved itself
with a DMail to itself.

## Sign-in and blocks come from HIT

HIT gets one new class, `Identity`, that only another Worker of the same
account can call (a service binding). It has one method:

```ts
check(token: string): Promise<null | {
  userId: number;
  isAdmin: boolean;
  freshAdmin: boolean;   // the token is from the last day
  block: null | {reason: string; expires_at: number | null};
}>
```

- The secret that signs tokens stays in HIT alone, and so does the code that
  reads them. A secret in two Workers would have to be changed in both at once.
- One block stops a user in both scripts. It is set and lifted on HIT's admin
  page.
- When HIT does not answer, writes are refused (`auth_unavailable`). Reads go on.

The script gets its token from HIT's `/v1/auth/challenge` and
`/v1/auth/verify`, as HIT's own script does. Each script keeps its own token,
so someone who uses both verifies once in each, every 90 days. Handing a token
from one script to the other through the page would show it to every other
script there.

## The data

One table holds everything. A row is a post's groups after one change, whole.

```sql
CREATE TABLE versions (
  id         INTEGER PRIMARY KEY,
  post_id    INTEGER NOT NULL,
  version    INTEGER,            -- 1, 2, 3 on each post; NULL: kept, never shown
  user_id    INTEGER NOT NULL,   -- who did it; for a revert, the admin
  cause      TEXT    NOT NULL CHECK (cause IN ('save', 'upload', 'revert')),
  groups     TEXT    NOT NULL,   -- JSON: {"Arona": ["blush", "smile"]}
  created_at INTEGER NOT NULL    -- unix seconds
);
CREATE UNIQUE INDEX versions_post ON versions (post_id, version);
CREATE INDEX versions_user ON versions (user_id, created_at);

CREATE TABLE usage (             -- one row per user and day; user 0: everyone
  user_id    INTEGER NOT NULL,
  day        INTEGER NOT NULL,
  minute     INTEGER NOT NULL,   -- of the last request
  per_minute INTEGER NOT NULL,
  requests   INTEGER NOT NULL,
  uploads    INTEGER NOT NULL,   -- posts uploaded
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
```

- **The groups of a post are its highest version.** There is no second table
  to keep in step with the history.
- **No groups is a version too**, `{}`. A post whose groups were deleted is
  not a post that never had any.
- **Nothing is ever changed or deleted** in `versions`.

## Routes

| Route | Who | Does |
|---|---|---|
| `GET /v1/posts/{id}` | Anyone | The post's groups |
| `GET /v1/posts/{id}/history?before={id}` | Anyone | 20 versions, newest first, uploads that were not shown included |
| `POST /v1/posts/{id}/groups` | Token | Saves |
| `POST /v1/uploads` | Token | Sends groups made before 1.2.0, up to 50 posts a request |
| `GET /v1/admin/users/{id}/versions` | Admin | What a user did |
| `POST /v1/admin/reverts` | Admin | Takes a user's changes back, from a time on. `dry_run` only lists them |
| `POST /v1/admin/freeze` | Admin | Stops or allows all writes |

A post's state, in every answer about one post, refusals included:

```json
{"post_id": 1, "version": 3, "groups": {"Arona": ["blush"]}, "user_id": 2, "updated_at": 1798800000}
```

A post without a version has `version` 0 and no groups.

## Saving

The script sends the groups as the user wants them, and the version they
started from:

```json
{"base": 1, "groups": {"Arona": ["blush"]}}
```

The Worker then:

1. Checks the form of the request.
2. Asks HIT who it is, and whether they are blocked.
3. Counts the request and reads the freeze, the newest version and the version
   `base`, in one batch.
4. Brings the user's changes into the newest version with `mergeGroups` of
   `src/core/merge.ts`, the function the script uses between two tabs. Two
   people who edit one post at once both keep their work.
5. Writes the next version. When someone else took that number in between, it
   goes back to reading the newest one, five times at most.

Groups that are the same as before write nothing.

**The tags are not checked against the post.** A user types a new tag into a
group and saves both at once, so the post does not have the tag yet when the
groups arrive. The script shows only tags the post has, so a tag that is not
there is seen by nobody, and the next save drops it.

## Sending the groups of a browser

Only when the user asks for it, with a button. For each post:

| The post | What happens | Answer |
|---|---|---|
| Has no version | The groups become version 1 | `applied` |
| Has one, with the same groups | Nothing | `same` |
| Has one, with other groups, or its groups were deleted | The upload is kept in the history and not shown | `kept` |
| Was already sent by this user | Nothing | `done` |
| Breaks a limit on size or names | Nothing | `invalid` |

Anyone can bring a kept one back by saving it. Rows with `isImported`, which
another user made, are not sent.

## Limits

| What | Limit |
|---|---|
| Groups on a post | 50 |
| A group's name | 64 characters of `a-z A-Z 0-9 _ -`, as in the tag box |
| A tag | 170 characters, Danbooru's own limit. Lower case, no white space |
| The groups of a post, as JSON | 32 KB |
| Saves of a user | 30 in 10 minutes, 300 a day |
| Write requests of a user, refused ones included | 30 a minute, 1,000 a day |
| Uploaded posts | 3,000 a day for a user, 10,000 a day for everyone together |

Admins have no limits of their own, but count toward the total of uploads.
The save limits are a condition of the `INSERT`, so requests sent together
cannot pass them.

**Why a total for uploads.** Cloudflare's free plan allows 100,000 written
rows a day for the whole account. Past that, every query fails until midnight
UTC, HIT's too. An upload writes 3 rows a post, so the total takes 30,000 of
them at most.

## Taking changes back

For each post the user changed since the given time, newest change first, the
Worker merges with the user's version as the base and the version before it as
what is wanted: their change goes, and what others did later stays. The result
is a new version with the cause `revert`. Uploads that were not shown need
nothing. A request does 50 posts and answers a cursor for the next.

There is no limit of its own on deleting other people's groups: every version
is whole, so a revert brings them back exactly.

## Answers that refuse

| Status | `error` | When |
|---|---|---|
| 400 | `invalid_request` | Not the form above, or a `base` the post never had |
| 401 | `unauthorized`, `fresh_token_required` | No valid token; an admin's token older than a day |
| 403 | `blocked`, `not_admin` | `blocked` carries the reason and the end |
| 413, 415 | `too_large`, `unsupported_media_type` | As in HIT: JSON only, read up to a limit |
| 422 | `invalid_groups` | Names the group or tag |
| 429 | `rate_limited` | Carries `limit` and `retry_after` |
| 503 | `writes_frozen`, `auth_unavailable`, `busy` | `busy`: five tries were not enough |

No CORS headers: only a userscript can call it. Every answer has
`Cache-Control: no-store` and `nosniff`.

## What it costs on the free plan

| | Worker requests | Rows read | Rows written |
|---|---|---|---|
| A post page | 1 | 1 | 0 |
| A save | 1 | up to about 300 | 4 |
| An uploaded post | 1 for 50 | 2 | 3 |
| Allowed a day, for the whole account | 100,000 | 5,000,000 | 100,000 |

Post pages are what runs out first, and they share the 100,000 with HIT. So
the script asks only while it is switched on, and uses its copy of a post for
10 minutes. A database holds 500 MB, about half a million versions.

Cloudflare's numbers are from its documentation, through a web search on
2027-01-01 ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/),
[D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/),
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/),
[enforcement since September 2026](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/)).
A call over a service binding has no request fee; that it is free of the daily
count too was not stated.

## What is stored about people

Danbooru user ids with their changes and times, which everyone can read. No
addresses and no names. HIT keeps what it keeps for a verification today.

## Tried out

A prototype of both Workers, started locally from their `wrangler.toml` on
2027-01-01, did the following. It is not in the repository.

- HIT's `Identity` refused a forged token and a blocked user.
- Saves from an old `base` kept both users' changes. Five saves at once on one
  post all came through, after four tries at most.
- Six saves at once with a limit of three: three came through.
- An upload became version 1 on a new post, was kept on a taken one, and did
  nothing the second time.
- The newest version was read with 1 row, and a save wrote 3 rows, to which
  `usage` adds one.

## Order of work

1. HIT: `Identity` and its tests. Deployed first: the other Worker binds to it.
2. `GroupingTags/server/`: reading, saving, limits, uploads, the admin routes.
3. The script: reading and saving, and what it does without the server.
4. The button that sends the browser's groups.
5. The history, the admin's tools, the manual.

The author deploys: `wrangler d1 create groupingtags`, the migrations, then
`wrangler deploy`, HIT before this one. The script's header gets
`GM_xmlhttpRequest` and two `@connect` lines, which the userscript manager may
ask its user to allow.

## Danbooru itself

[groupingtags-server-integration-design.md](../groupingtags-server-integration-design.md)
describes the same feature as a part of Danbooru. Its versions hold a group
each, and these hold a post's groups, from which those can be made.
