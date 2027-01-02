# Changelog

All notable changes to **Danbooru Grouping Tags** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.2] - 2027-01-02

### Added
- Tags with a bracket in their name, such as `00_qan[t]`, can be typed as they are. The name still makes a group first, and a message offers the tags that begin so: one tap puts the tag in the group's place. Typed on to its `]`, the group becomes the tag by itself.
- A `[` typed after an underscore makes no group: `haison_shoujo_[ni]_gaiden_~senshi_bankou~` is typed as it is. A group whose name ends with an underscore still opens.

### Fixed
- A `]` typed at the end of a group goes over the one that is there. Before, it made a second bracket: the tags typed after it were outside the group, and the bracket left over was sent to Danbooru as a word.
- A tag with a bracket can be typed inside a group: `G[ 00_qan[t] ]`. Before, a space came into the tag and the post was not saved.
- Backspace in a group without tags takes its brackets away, so a `[` typed by mistake is gone with one key. Before, it took three and left a `]` behind.
- A group no longer keeps the words that put no tag of it on the post: `-tag`, metatags such as `rating:e`, and tags named as artist, copyright or meta. `char:name` is kept as `name`. Danbooru gets these words as before.

## [1.2.1] - 2027-01-02

### Changed
- The case of letters in a group's name makes no difference: with `Mei` on the post, typing `mei` puts the tag into `Mei`. Before, they were two groups with two colors. Posts that have both show them as one, with the tags of both. To spell a name differently, change it in the tag box.
- Switching "Grouping" off puts the tags of the groups back where Danbooru had them: the characters on their line, the general tags in the order of the alphabet. Before, they came on one line at the end. The same goes for a tag you take out of a group in the sidebar.

### Fixed
- The switch works at once in both directions. On a page opened with "Grouping" off, switching it on shows the circles, the view switch and the group colors without loading the page again. Switching it off takes them away. Before, only the text of the tag box changed.
- The sidebar no longer jumps for a moment when you save groups: "Not shared yet" was shown until they were sent.

## [1.2.0] - 2027-01-02

### Added
- Groups are shared: everyone who uses the script sees the same groups on a post and can change them. When two people change them at once, both changes stay. What you change is kept in a public history with your Danbooru user id.
- The first change of groups asks you to verify your account with a DMail to yourself, as Highlight Important Tags does. "Keep in this browser only" keeps your groups to yourself instead. An edit of the tags alone never asks and shares nothing.
- A message tells how the verification ended: green when it passed, brown when another try can help, red when it cannot, with the reason.
- A line beside the view switch says when only your browser has a post's groups, with a button to share them. Groups from before this release are shown where nobody shared any, and stay in your browser until you share them or change them.
- "Share all…" on that line, and "Share old groups…" in the userscript manager's menu, share all your old groups at once. A window says how many posts it is before anything is sent. Groups that are on a post already stay, and yours go into its history. Groups imported from other users are not sent, nor ones you chose to keep to yourself.
- "Tag groups" in the sidebar's History list shows who changed the groups of a post, and when. "Restore" brings an earlier state back, after showing what would change.
- When the server does not answer, your tags are saved all the same, and the groups are sent the next time you open the post.
- A new group asks for its tags: after you name it, a small list of the post's tags opens by the circle. Tick the tags of the group, and "Done", Enter or a click outside saves them all at once. Enter right after the name makes the group of the one tag, as before.
- In "View: Groups" the + at the end of a group's name opens the same list for that group.
- A page at `https://danbooru.donmai.us/grouping_tags` shows how many people share groups, on how many posts, and how many changes there were. Admins of the server also see the details there. The script runs on that address too.

### Changed
- On a touch screen the menu of a circle is smaller: its text is as large as the page's, and "Done" is a small button at the right.
- On a phone the menu of a circle near the end of the screen no longer opens out of sight.
- The script connects to two servers, `groupingtags-api.akaringop.workers.dev` for the groups and `hit-api.akaringop.workers.dev` for the verification. Your userscript manager may ask you to allow it.
- A post can have 50 groups, and a name 64 characters. More stop the submit with a message.
- Messages are at the bottom right of the screen, as in Danbooru Insights. They stay as long as they take to read, close with a click, and stand above each other when there are several.
- A group whose last tag is taken out is gone from the menu at once.
- While the name of a new group is typed, the menu names Enter beside it, the key that makes the group.
- The view you chose, Default or Groups, is the view of the next post too.
- In the view by group a gap parts the characters from the general tags, in each group and in "Ungrouped".
- In the view by group a group's name has the color of the page's text, and the group's color is in the line under it: many colors were hard to read on a light page.
- The circles can be reached with Tab and opened with Enter or Space, and a screen reader names the tag and its groups.

### Fixed
- A tag that became an artist, copyright or meta tag after it was put into a group no longer stops the post's tags from being saved. Only such a tag you put into a group yourself does.

## [1.1.0] - 2027-01-01

### Added
- A tag typed into a group is taken from where it stood outside the groups, as if you had cut it from there: with `mayuzumi_fuyuko` on the post, typing `Fuyuko[ mayuzumi_fuyuko` and a space moves it. Undo brings it back.
- The tags a tag implies come into the group with it, when the post has them: `frilled_corset` brings `frills` and `corset`, and never the other way round. In the tag box and with the circles of the sidebar. Taking a tag out with its circle takes those out too, unless another tag of the group implies them.
- Keys for the open menu of a circle: 1 to 9 put the tag into a group or take it out, from top to bottom, Space starts a new group, Enter saves and closes, Esc closes without saving. The menu shows the keys.
- On a touch screen the circles of the tags without a group are visible, the tags with a circle stand 24 pixels apart, and the menu has lines of 44 pixels and a Done button, which also makes the group whose name you typed. `[` completes the group with keyboards that do not name their keys.
- The userscript manager finds new releases by itself.

### Removed
- The Gist sync and import. Groups stay in the browser they were made in. The script deletes the GitHub token it kept; the gist itself stays in your GitHub account, where you can delete it and revoke the token.

### Changed
- The menu of a circle shows the groups' names beside their circles, long ones cut short, and the whole line can be clicked. Before, it showed one name at a time under the mouse, and none with more than five groups.
- The menu opens under its circle, or over it at the end of the screen, and the circle glows: on a phone you see which tag you tapped. A second tap on the circle saves and closes the menu, as does a tap on another circle, which opens its own.
- A group that is not closed, or whose name the syntax does not allow, stops the submit with a message. Before, `Name[` was sent to Danbooru as a tag and the post's saved groups were deleted.
- `Name[tag]` without a space inside the brackets is a tag, not a group, and a space before the bracket (`Name [ tag ]`) stops the submit with the same message. Typing `[` after a name still adds the spaces.
- Group colors keep away from the colors of Danbooru's tag categories, so a group no longer looks like an artist or a character, and the groups of one post keep away from each other. Most groups get a new color. They are drawn from the group's name with the random numbers of Borland C, the ones StarCraft uses: the same name rolls the same colors again, as a replay does.
- The on/off switch stands beside the heading of the tag box, "Tags", and is called "Grouping". It is Danbooru's own switch, in the colors of your theme, and starts where the Rating buttons start. Before, it stood in the Rating row.
- Saving asks Danbooru for nothing: before, it asked for the post twice.

### Fixed
- Groups are no longer lost without a word:
  - Groups saved in another tab are kept when an older tab saves, from the tag box or from a circle.
  - Groups typed in the tag box and not saved yet stay there when a circle of the sidebar saves.
  - A group taken out of the tag box stays out when a circle of the sidebar saves.
  - When the browser cannot read or save the groups, a message says so. A submit whose groups cannot be saved waits, with the groups still in the box.
- The arrow keys take the caret out of a group. Before, it was put back whenever it came to a bracket, so Ctrl with an arrow could not leave, and moving the caret there added a space.
- The caret is visible when Ctrl with an arrow moves it in a box that was showing its colors.
- Danbooru's line for each tag category stays when the post has groups.
- The tag counter counts tags only, not `Hair[` and `]`.
- The Groups view has no empty "Character" heading, and leaves no copies of tags behind.
- A letter typed right after Tab lands outside the group.
- Editing a post that has a tag with brackets (`00_qan[t]`, `under_night_in-birth_exe:late[st]`) no longer removes that tag and adds a piece of it.
- The tag box works with Danbooru's "Colored tag input" beta feature: it was two lines high with the text drawn twice.
- Typing `[`, `]` or Tab in another field (Source, a comment) is left alone.
- A group may be called `constructor`, `toString` and the like.
- A tag typed with upper case letters stays in its group after the save.
- A backslash typed before a tag's bracket is taken out when the post has no groups, too.
