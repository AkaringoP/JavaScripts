# Where the groups are kept

In IndexedDB of the browser: database `GroupingTagsDB`, version 1, store
`post_tags`, one row a post.

| Field | Meaning |
|---|---|
| `postId` | The key |
| `updatedAt` | When the row was last written, in milliseconds |
| `groups` | Group name to tags |
| `isImported` | True on a row that versions up to 1.0.1 imported from another user's Gist and that was not changed since |

A post without groups has no row.

## One way to write

`changeGroups(postId, change)` in `db.ts` is the only code that writes. It
reads the row and writes it in one transaction, and `change` gets the groups
as they are saved at that moment. Nothing else may write what it read
earlier: another tab, or the other half of the same page, may have saved in
between.

`mergeGroups(base, mine, theirs)` in `core/merge.ts` is what a caller does in
`change`:

- `base`: the saved groups as this place last read them.
- `mine`: what the user made of them here.
- `theirs`: the groups as they are saved now.

When nothing was saved in between, the result is `mine`. Else it is
`theirs`, with the tags the user put into a group here and without the ones
taken out here.

## When the browser fails

A count that did not come is unknown, and so are groups that could not be
read: they are not "no groups".

| What fails | What the user sees | What happens |
|---|---|---|
| Reading, when the page loads | A message, once a page | No circles. The box has no groups. A submit leaves the saved groups alone |
| Saving, at a submit | A message | Nothing is sent. The box keeps its groups |
| Saving, from a circle's menu | A message | The circles stay as they were |
| Implications | Nothing: a warning in the console | The tag moves alone |

## Only one host

IndexedDB belongs to one host, so the script runs on danbooru.donmai.us
alone: safebooru would have groups of its own.

## What is left of the Gist sync

Versions up to 1.0.1 could copy the groups to a GitHub Gist. `main()`
deletes what that kept in the manager's storage (`GIST_SYNC_KEYS`: the
GitHub token, the Gist's id, the sync's state). `isImported` stays on the
rows, so that a later move to a central store can leave out groups that
another user made. The plans for that store are
[central-sharing-plan.md](../central-sharing-plan.md) and
[groupingtags-server-integration-design.md](../groupingtags-server-integration-design.md).
