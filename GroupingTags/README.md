# Danbooru Grouping Tags

A userscript for [Danbooru](https://danbooru.donmai.us) that lets you put the
tags of a post into named groups, such as one group for each character of a
picture with several. Danbooru gets the same tags as before: the groups are
kept in your browser.

```
1girl solo highres

Mei[ mei_(some_series) long_hair hair_bow ]
Outfit[ black_jacket frilled_corset ]
```

## Install

1. Install a userscript manager such as [Tampermonkey](https://www.tampermonkey.net/).
2. Open **[groupingtags.user.js](https://github.com/AkaringoP/JavaScripts/raw/build/groupingtags.user.js)** and confirm.

The script runs on the post pages of danbooru.donmai.us. The switch
"Grouping Tags" at the end of the edit form's Rating row turns it on and off.

## In the tag box

<img width="651" height="308" alt="The tag box with two groups" src="https://github.com/user-attachments/assets/3237a7fa-0726-4896-aa18-96d88a25a76c" />

- **A group** is a name, a bracket, tags and a closing bracket, with spaces
  inside: `Mei[ long_hair hair_bow ]`. Type `Mei[` and the script writes the
  rest and puts the caret inside. A name has letters, numbers, `_` and `-`.
- **Tab** leaves the group. Typing the name of a group that is there already
  takes you to its end.
- **A tag the post has already** moves into the group when you type it there:
  no need to cut and paste it. Undo brings it back.
- **What the tag implies comes along**, if the post has it: `frilled_corset`
  brings `frills` and `corset`.
- **Colors**: each group has a color of its own, away from the colors of
  Danbooru's tag categories. The names and brackets show it when you stop
  typing for a moment.
- **A tag with brackets** such as `00_qan[t]` stays a tag: a group has a
  space inside its brackets. To type such a tag by hand, put `\` before its
  bracket: `00_qan\[t]`.
- **Artist, copyright and meta tags** cannot be in a group.
- **A group that is not closed** stops the submit with a message, as would a
  space between the name and the bracket.

When you submit, Danbooru gets the tags alone, on the lines it wrote them.
The groups are saved in your browser and shown again the next time you open
the post.

## In the sidebar

<img width="400" height="445" alt="Circles beside the tags of the sidebar" src="https://github.com/user-attachments/assets/1b2378a6-700e-4d89-a0e9-ac4264521a54" />

Each character and general tag has a circle at its left, in the color of its
group. A tag without a group shows it under the mouse, or always on a touch
screen. A tag in several groups has a black or white one.

- **Click a circle** for a menu of the post's groups. Click a group to put
  the tag in or take it out, or "New Group" to make one. The menu saves when
  it closes.
- **Keys**, while the menu is open: `1` to `9` for the groups from top to
  bottom, `Space` for a new group, `Enter` to save and close, `Esc` to close
  without saving.
- **View: Groups**, in the list above the tags, shows the sidebar by group.

The circles work without opening the edit form.

## Where the groups are kept

In the browser you made them in (IndexedDB). They are not sent anywhere and
are not shared between browsers or devices. If the browser cannot read or
save them, the script says so.

## Development

How to build and test it: [docs/development.md](docs/development.md). What
changed in each release: [CHANGELOG.md](CHANGELOG.md).

Parts of this script were written with Claude, an AI model by Anthropic. The
commits that were say so.

## License

MIT
