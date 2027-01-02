# Architecture

The script runs on `https://danbooru.donmai.us/posts/*`, and on `/grouping_tags`
for its page with numbers. Its grants are
`GM_getValue`, `GM_setValue` and `GM_deleteValue`, for the on/off choice and
the sign-in, `GM_registerMenuCommand` for sharing old groups and for admins, and `GM_xmlhttpRequest` for two hosts: the server with the
groups, and the one of Highlight Important Tags that signs users in.

## Modules

| File | What it holds |
|---|---|
| `src/main.ts` | The start: the switch, the groups written into the tag box, the submit |
| `src/parser.ts` | The group syntax. Text in, text or groups out, no page |
| `src/input_handler.ts` | Typing help in the tag box: brackets, Tab, moved tags |
| `src/bracket-tags.ts` | Danbooru's tags with a bracket in their name, asked once a day |
| `src/highlighter.ts` | The colors of the group names in the tag box |
| `src/tag-counter.ts` | Danbooru's tag counter, corrected for the group syntax |
| `src/sidebar.ts` | The circles, their menu and the view by group |
| `src/colors.ts` | The color of each group |
| `src/post-groups.ts` | The groups of the post on the page: the one place that reads and changes them |
| `src/db.ts` | What the browser keeps of them, in IndexedDB |
| `src/api.ts` | Requests to the two servers |
| `src/sign-in.ts`, `src/sign-in-dialog.ts` | The verification of the account, and its window |
| `src/old-groups.ts`, `src/old-groups-dialog.ts` | Sharing all groups from before there was a server, and its window |
| `src/history-dialog.ts`, `src/users.ts` | The history of the post's groups, and the names of its users |
| `src/pick-popover.ts` | The small window that asks which tags of the post a group has |
| `src/admin.ts` | What the server lets its admins do |
| `src/stats-page.ts`, `src/core/overview.ts` | The page with the numbers, and the reading of the answers they come in |
| `src/dialog.ts` | What the windows have in common |
| `src/core/history.ts` | What each version of the groups changed |
| `src/core/uploads.ts` | Which old groups are sent, and in which requests |
| `src/core/shared.ts` | What to show of the browser's and the server's groups, and how an answer is taken in |
| `src/core/rules.ts` | The form groups must have, for the script and the server |
| `src/core/merge.ts` | Groups changed in two places at once |
| `src/core/implications.ts` | Danbooru's tag implications |
| `src/core/tag-sorter.ts` | The categories of the post's tags, and the order of tags in a group |
| `src/styles.ts` | All CSS, in `GLOBAL_CSS` |
| `src/toast.ts` | The messages in the corner of the screen, where Danbooru Insights has its own |
| `src/utils.ts` | The post's id, the theme, making an element, a time as text, the message of a failed read or save |

`parser.ts`, `colors.ts` and `core/` do not touch the page, apart from the
request for implications and the reading of the sidebar in `tag-sorter.ts`.
They have the unit tests.

## The way of a group

1. The page loads. `PostGroups` reads the browser's copy, then asks the
   server. `main.ts` writes the groups into the tag box (`reconstructTags`)
   and `sidebar.ts` draws the circles, each time they change.
2. The user types groups, or changes them with a circle's menu.
3. A submit with groups in the text: `main.ts` checks them, saves them
   (`PostGroups.change`), writes the tags alone into the box (`flattenTags`)
   and sends the form on. A menu that closes saves at once.

Details: [tag-box.md](tag-box.md), [sidebar.md](sidebar.md),
[storage.md](storage.md), [history.md](history.md). Why it is this way: [decisions.md](decisions.md).

## What the script takes from the page

| From the page | For |
|---|---|
| `#post_tag_string` | The tag box |
| `label[for="post_tag_string"]` and the class `toggle-switch` | The place and the look of the on/off switch |
| `.post_rating .radio` | Where the switch starts: under the Rating buttons |
| `#post_old_tag_string` | The tags the post had when the page was drawn |
| `#tag-list li.tag-type-N[data-tag-name]` | The post's tags and their categories (`readTagCategories`), and the rows of the circles |
| `.tag-count` | Danbooru's counter |
| `.colored-tag-input` | Danbooru's own colored tag box, a beta feature |
| `body[data-current-user-id]` | Who is logged in |
| `--artist-tag-color` and the like | The colors to keep the groups' colors away from |
| `#post-history ul` | The place of the link to the history |
| `/users.json` | The names of the users in the history |
| `/tag_implications.json` | What a tag implies |
| `/dmails.json`, `/dmails/ID.json` and the page's CSRF token | The DMail that verifies the account |

Facts about Danbooru that were checked in its source are in
[docs/danbooru](../../docs/danbooru/README.md) of this repository.
