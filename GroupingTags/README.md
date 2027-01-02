# Danbooru Grouping Tags

A userscript for [Danbooru](https://danbooru.donmai.us) that lets you put the
tags of a post into named groups, such as one group for each character of a
picture with several. Everyone who uses the script sees the same groups and
can change them. Danbooru gets the same tags as before.

```
1girl solo highres

Mei[ mei_(some_series) long_hair hair_bow ]
Outfit[ black_jacket frilled_corset ]
```

## Install

1. Install a userscript manager such as [Tampermonkey](https://www.tampermonkey.net/).
2. Open **[groupingtags.user.js](https://github.com/AkaringoP/JavaScripts/raw/build/groupingtags.user.js)** and confirm.

The script runs on the post pages of danbooru.donmai.us. The switch
"Grouping" beside the heading of the tag box turns it on and off.

## In the tag box

<img width="420" alt="The tag box with three groups, each name and bracket in the color of its group" src="https://github.com/user-attachments/assets/9023324c-a4b3-4516-a219-83a078ee0203" />

- **A group** is a name, a bracket, tags and a closing bracket, with spaces
  inside: `Mei[ long_hair hair_bow ]`. Type `Mei[` and the script writes the
  rest and puts the caret inside. A name has letters, numbers, `_` and `-`.
- **Tab** leaves the group. Typing the name of a group that is there already
  takes you to its end. `mei` and `Mei` are the same group.
- **A tag the post has already** moves into the group when you type it there:
  no need to cut and paste it. Undo brings it back.
- **What the tag implies comes along**, if the post has it: `frilled_corset`
  brings `frills` and `corset`.
- **Colors**: each group has a color of its own, away from the colors of
  Danbooru's tag categories. The names and brackets show it when you stop
  typing for a moment.
- **A tag with brackets** such as `00_qan[t]` stays a tag: a group has a
  space inside its brackets. Typed by hand, its name makes a group first and
  a message offers the tag. Type on to the `]`, or tap the tag in the
  message. `\` before a bracket makes it a part of a tag anywhere:
  `00_qan\[t]`.
- **Artist, copyright and meta tags** cannot be in a group.
- **`-tag` and metatags** such as `rating:e` work inside a group as anywhere
  else, and are not kept in it.
- **A group that is not closed** stops the submit with a message, as would a
  space between the name and the bracket.

When you submit, Danbooru gets the tags alone, on the lines it wrote them.
The groups are shared and shown to everyone who opens the post with the
script.

## In the sidebar

<img width="640" alt="The menu of a circle with the name of a new group, and the list that asks for its tags" src="https://github.com/user-attachments/assets/2b409d6f-0563-438a-9637-067e92669f2f" />

Each character and general tag has a circle at its left, in the color of its
group. A tag without a group shows it under the mouse, or always on a touch
screen. A tag in several groups has a black or white one.

- **Click a circle** for a menu of the post's groups. Click a group to put
  the tag in or take it out, or "New Group" to make one. The menu saves when
  it closes.
- **A new group asks for its tags**: after its name, tick the tags it is to
  have in the list that opens, then "Done".
- **Keys**, while the menu is open: `1` to `9` for the groups from top to
  bottom, `Space` for a new group, `Enter` to save and close, `Esc` to close
  without saving.
- **View: Groups**, in the list above the tags, shows the sidebar by group.
  There the + beside a group's name asks for the tags of that group.

The circles work without opening the edit form.

## Where the groups are kept

On a server of the script's own, one version after each change. When two
people change the groups of a post at once, both changes stay.

- **Seeing groups** needs no account. To show them, the script asks the server
  for a post's groups when you open the post with the switch on.
- **Changing groups** needs a verified account, at least seven days old. The
  first time, a window asks you: the script sends a DMail with a one-time code
  from your account to yourself, the server checks it, and the DMail is moved
  to your deleted ones. That lasts 90 days in that browser. An edit of the tags
  alone asks for nothing.
- **What you change is public**: the server keeps each change with your
  Danbooru user id and the time. It gets no password, no API key and no cookie.
- **The history** of a post's groups is under "Tag groups" in the sidebar's
  History list. "Restore…" beside an earlier state brings it back, for everyone.
- **To keep groups to yourself**, answer the window with "Keep in this
  browser only". A small line above the tags then says "Only in this browser",
  with a "Share" button for when you change your mind.
- **When the server does not answer**, your tags are saved all the same. The
  groups wait in your browser ("Not shared yet") and go out the next time you
  open the post.

Groups you made before they were shared stay in your browser and are shown
where the server has none. They are shared when you change the groups of that
post or press "Share". "Share all…" beside it, or "Share old groups…" in the
menu of your userscript manager, shares the ones of all posts. Where others
made groups by then, theirs stay and yours are kept in the history.

How many people share groups, and on how many posts, is on
<https://danbooru.donmai.us/grouping_tags>, a page the script draws.

A user can be blocked from sharing, together with Highlight Important Tags.
The message says why and until when. An admin can also take back what a user
changed, and stop all changes for a while.

## Development

How to build and test it: [docs/development.md](docs/development.md). What
changed in each release: [CHANGELOG.md](CHANGELOG.md).

Parts of this script were written with Claude, an AI model by Anthropic. The
commits that were say so.

## License

MIT
