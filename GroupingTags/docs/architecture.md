# Architecture

The script runs on `https://danbooru.donmai.us/posts/*`. It has three
grants, `GM_getValue`, `GM_setValue` and `GM_deleteValue`, for the on/off
choice. No request leaves Danbooru.

## Modules

| File | What it holds |
|---|---|
| `src/main.ts` | The start: the switch, the groups written into the tag box, the submit |
| `src/parser.ts` | The group syntax. Text in, text or groups out, no page |
| `src/input_handler.ts` | Typing help in the tag box: brackets, Tab, moved tags |
| `src/highlighter.ts` | The colors of the group names in the tag box |
| `src/tag-counter.ts` | Danbooru's tag counter, corrected for the group syntax |
| `src/sidebar.ts` | The circles, their menu and the view by group |
| `src/colors.ts` | The color of each group |
| `src/db.ts` | The groups in IndexedDB |
| `src/core/merge.ts` | Groups changed in two places at once |
| `src/core/implications.ts` | Danbooru's tag implications |
| `src/core/tag-sorter.ts` | The categories of the post's tags, and the order of tags in a group |
| `src/styles.ts` | All CSS, in `GLOBAL_CSS` |
| `src/utils.ts` | The post's id, the theme, messages |

`parser.ts`, `colors.ts` and `core/` do not touch the page, apart from the
request for implications and the reading of the sidebar in `tag-sorter.ts`.
They have the unit tests.

## The way of a group

1. The page loads. `main.ts` reads the post's groups (`readGroups`) and
   writes them into the tag box (`reconstructTags`). `sidebar.ts` reads them
   too and draws the circles.
2. The user types groups, or changes them with a circle's menu.
3. A submit with groups in the text: `main.ts` checks them, saves them
   (`changeGroups`), writes the tags alone into the box (`flattenTags`) and
   sends the form on. A menu that closes saves at once and tells the tag box
   with the event `grouping-tags-db-update`.

Details: [tag-box.md](tag-box.md), [sidebar.md](sidebar.md),
[storage.md](storage.md). Why it is this way: [decisions.md](decisions.md).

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
| `--artist-tag-color` and the like | The colors to keep the groups' colors away from |
| `/tag_implications.json` | What a tag implies |

Facts about Danbooru that were checked in its source are in
[docs/danbooru](../../docs/danbooru/README.md) of this repository.
