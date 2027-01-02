# The history and the admin's tools

Every version of a post's groups stays on the server ([server.md](server.md)),
with who made it and when. "Tag groups" in the sidebar's History list opens
them, for everyone, logged in or not.

## The window

`history-dialog.ts` shows the versions, newest first.

- The server sends whole versions, 20 at a time. `describeEntries` in
  `core/history.ts` works out what each changed against the one before. The
  last one of a page waits for the next page when that is not there yet.
- Old groups that came when the post had others have no version. They are
  marked "not shown", with all their tags.
- The server knows user ids only. The names come from Danbooru
  (`users.ts`), in one request for a page, with the level: a name has the color
  Danbooru gives it. Without an answer the ids stay.

## Restoring

"Restore…" shows what would change, and "Restore" does it: the groups of that
version are saved as the newest one, by the route and with the limits of any
other save. So a restore is in the history, and can itself be undone.

It is sent with the version the window showed as its base. What others change
in between stays, as with every save.

There is no button to take back one change out of the middle: next to
"Restore" the difference would be hard to see, and the circles do it as fast.

## For admins

The server decides who is an admin, by HIT's list. The script keeps what the
verification answered, only to show or hide the tools. They need a
verification of the last 24 hours and ask for one.

| Tool | Where | What it does |
|---|---|---|
| Revert since… | Under another user's change | Takes back what the user changed from then on, on every post. Counts the posts first (`dry_run`). What others changed later stays. A post that would then have more groups than one may have is left as it is, and counted apart |
| Block user… | Beside it | Opens HIT's admin page, which needs that script. A block there counts for both |
| Admin: stop all changes…, Admin: allow changes… | The userscript manager's menu | Nobody else can save. Groups are still shown, and changes wait in the browsers they were made in |

The menu always has both commands: on a post the server does not say whether
changes are stopped until somebody saves. The admin page does.

## The page with the numbers

`https://danbooru.donmai.us/grouping_tags`, drawn by `stats-page.ts` in place of
Danbooru's "Page not found". It works with the script switched off too.

**Everyone** sees "All time", logged in or not, and nobody's name. The numbers
come from `GET /v1/stats` ([server.md](server.md)) and can be an hour old. Nobody
is asked to verify there who is not known as an admin: a verification makes
changes shared, which only the windows for sharing say. An admin in a new
browser verifies first by changing a group.

**Admins** see all of this, from `GET /v1/admin/overview`, as it is now:

| Part | Says |
|---|---|
| The bar | The period (7, 30 or 90 days), whether changes are stopped and the button for it, a link to the blocks |
| All time | People who ever took part, posts that have groups now, all changes, and how many of them were saves and old groups |
| The period | Active people, those who took part for the first time, posts changed, changes, and the same by day |
| Most active people, Most changed posts | Ten each, in the period |
| Latest changes | Fifty, whatever the period. What a user uploaded in a day is one line |

- **People are users who saved or shared groups.** An admin's reverts do not
  make one. How many only look at groups is not known: the server keeps
  nothing about reading.
- Days are in UTC, and today is the last one of the period. The times of the
  latest changes are the browser's.
- A user is blocked, or taken back, from the history of a post: the latest
  changes link there.
