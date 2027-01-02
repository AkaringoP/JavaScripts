# Where the groups are kept

On the server ([server.md](server.md)), where everyone who uses the script
sees and changes them. The browser keeps a copy of each post it showed, and
whatever the server does not have yet.

## What the browser keeps

Database `GroupingTagsShared`, store `posts`, one row a post:

| Field | Meaning |
|---|---|
| `postId` | The key |
| `server` | The newest version and groups the server answered |
| `mine` | The groups as the user wants them, when the server does not have them so |
| `hold` | Why `mine` is not shared: `waiting`, `private` or `refused`, and whose it is. With a block, until when (`blockedUntil`) |
| `isOldReplaced` | The user changed the old groups below while they were shown: they are not shown any more |
| `isOldSent` | The server got the old ones with the button for all of them |

A post without groups has no row. What is shown is `mine`, or `server`
(`viewOf` in `core/shared.ts`).

**Groups from before there was a server** are in a database of their own,
`GroupingTagsDB`, which is only read: an update that fails leaves them as they
were, and a tab that still runs an older version keeps the database open, so
its form cannot be changed. They are shown on a post the server has nothing
about. `isImported` is on rows that versions up to 1.0.1 imported from another
user's Gist: the script does not offer to share those.

## One way to change them

`PostGroups` in `post-groups.ts` is the one place that reads and changes the
post's groups. The tag box and the sidebar show what it has and hear of every
change (`onChange`).

1. **Opening a post**: the copy is shown at once, then the server is asked and
   its answer shown. Nothing is asked with the script switched off.
2. **A change** is written to the browser first and then sent, so no trouble
   with the server loses it. `change` gets a function that makes the new groups
   from the ones saved at that moment, in one transaction: another tab, or the
   other half of the page, may have saved in between.
3. **An answer** is taken in with the user's own changes on top (`takeAnswer`).

`mergeGroups(base, mine, theirs)` in `core/merge.ts` brings changes together,
here and on the server:

- `base`: the saved groups as this place last read them.
- `mine`: what the user made of them here.
- `theirs`: the groups as they are saved now.

When nothing was saved in between, the result is `mine`. Else it is
`theirs`, with the tags the user put into a group here and without the ones
taken out here. Names that differ in case are one group. It is spelled as in
`theirs`, unless the user changed the spelling here.

**Only a change of the groups is sent.** A tag that leaves the post stays in
its saved group, where nobody sees it, until the groups change: an edit of
the tags alone must not share anything or ask for a verification.

## Who the user is

The server needs to know the account. `sign-in.ts` proves it with a DMail from
the account to itself, through the server of Highlight Important Tags, and
keeps the token per account in the userscript manager for 90 days. The window
(`sign-in-dialog.ts`) comes with the first change of groups:

| Choice | What happens |
|---|---|
| Verify | The change is shared |
| Keep in this browser only | The change is kept as `private`. The window does not come by itself again, only with "Share" |
| Cancel | Nothing is changed, and a submit waits |

A toast (`toast.ts`) says how the verification ended: passed, not passed but
worth another try, or refused. The window keeps the reason of a failure, as
the user still has to choose. A submit leaves the page at once, so the toast
of a success is carried to the next page in `sessionStorage`.

## Sharing all old groups

"Share all…" beside the view switch and "Share old groups…" in the userscript
manager's menu open one window (`old-groups-dialog.ts`). `core/uploads.ts`
chooses what goes, `old-groups.ts` sends it.

| Old groups of a post | Sent |
|---|---|
| The user's own | Yes, also when the server has others: those stay, and the server keeps these in the history |
| `isImported` | No: another user made them |
| Changed here while they were shown (`isOldReplaced`) | No: the newer ones took their place. A change made while the server's groups hid them leaves them to share |
| Against a rule on names or size | No |

- A request has 50 posts and 250 KB at most. Over 15 requests, they go 2.5 s
  apart: the server takes 30 a minute, and a save must still get through.
- After each request its posts are marked `isOldSent`. A run that was stopped,
  or the next day after a limit, goes on with the rest.
- The old database is not written to. When nothing in it is left to share, its
  number of posts is noted in the manager's storage. Every post page asks, and
  reading 5,000 posts takes 0.4 s, counting them 2 ms.
- When the server answers that a marked post never had groups, it lost what
  it had: the marks of all posts go, and so does the note that nothing is
  left. "Share" is back on that post at once, "Share all…" on the next page.
- Old groups are read in lower case, each tag once: an old release kept a tag
  as it was typed, and the box would take the difference for a change.

## When something fails

A count that did not come is unknown, and so are groups that could not be
read: they are not "no groups". **Trouble with the server never holds tags
back.**

| What fails | What the user sees | What happens |
|---|---|---|
| The server, when a post is opened | Nothing | The copy is shown |
| The server, at a save, or a limit of it | "Not shared yet" beside the view switch | Tags are sent. The groups are sent when the post is opened again |
| The save, as the user is blocked or the groups got too many | "Not shared", with the reason | Tags are sent. The groups stay, and "Try again" (not offered while a block stands) sends them |
| A rule the script can check (50 groups, 64 characters) | A message | Nothing is sent. The box keeps its groups |
| The server, while all old groups are sent | The window says why it stopped, and how many posts are left | What was sent stays. The button sends the rest |
| The browser cannot read the groups | A message, once a page | No circles. The box has no groups. A submit leaves the saved groups alone. A group typed all the same is read for again, and holds the submit back when that fails: it would take the place of groups nobody saw |
| The browser cannot keep a change | A message | Nothing is sent. The box and the circles stay as they were |
| Implications | Nothing: a warning in the console | The tag moves alone |

A save whose answer got lost may have arrived. It is sent again, and the
server writes nothing when nothing changes.

## Only one host

IndexedDB belongs to one host, so the script runs on danbooru.donmai.us
alone: safebooru would have copies of its own.

## What is left of the Gist sync

Versions up to 1.0.1 could copy the groups to a GitHub Gist. `main()`
deletes what that kept in the manager's storage (`GIST_SYNC_KEYS`: the
GitHub token, the Gist's id, the sync's state).
