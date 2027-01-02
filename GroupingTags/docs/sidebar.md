# The sidebar

## Circles

`SidebarInjector` puts a circle into the row of each character and general
tag. The other categories cannot be in a group and get none.

| The tag is in | Its circle |
|---|---|
| No group | Shown under the mouse only, always on a touch screen |
| One group | The group's color |
| Several groups | Black, or white on a dark page |

## The menu

A click on a circle opens `toggleGroupMenu` under it, or over it at the end
of what is in sight (`visualViewport`). The circle glows while its menu is open: on a phone it shows
which tag was tapped.

The circle is a `span` with the role of a button, not a `button`: Danbooru
styles every one of those, with more weight than a class has. Tab reaches
it, Enter or Space opens its menu, and its label names the tag and its
groups for a screen reader. When the menu closes the keyboard is back at the
circle, also after the circles were drawn anew.

- The menu lists the post's groups by name, long names cut at 16
  characters, and a line for a new group.
- **It saves when it closes, however it closes, except by Esc**: a click
  outside, the same circle again, another circle (which then opens its own
  menu), Enter, or the close line.
- Its keys (`1` to `9`, Space, Enter, Esc) are taken in the capture phase
  while it is open, never from a text field, so Danbooru's shortcuts wait.
  Each line names its key. The line of a new group names Enter while its
  name is typed, when Space is no key of the menu.
- A tag put into a group brings the tags it implies (`withImplied`). Taken
  out, it takes them along unless another tag of the group implies them
  (`withoutImplied`).
- Saving applies only what was toggled in this menu to the groups as they
  are saved by then ([storage.md](storage.md)).

## Picking the tags of a group

A group named in the menu is not saved at once: `pickTags` opens a small
window under the circle (`askTags` in `pick-popover.ts`), of the menu's
look. It lists the characters and the general tags of the post in one
column that scrolls, with a box each, the tag of the menu ticked.

- **Nothing is saved before it is answered**, so that the group is one
  change of the history and one request. Done, Enter and a click outside
  answer it, as the menu is closed. Cancel or Esc leaves no group. Done has
  the keyboard first: the name's Enter and one more make a group of the
  one tag.
- It is no window over the whole page: the post stays in sight, and a
  click on another circle answers it and opens that circle's menu.
- It opens on the side of the circle with more room, and is as low as that
  room, so that the circle stays in sight. On a phone the keyboard of the
  name is still up then: it is placed again when the keyboard goes down,
  until the first touch.
- A ticked tag brings the tags of the post it implies, as in the menu.
  Their boxes are ticked and cannot be changed, with the tag that brings
  them named under them. They go when that tag goes.
- It sends what was ticked and what was unticked, not the whole group:
  another tab may have changed it since.
- A save that does not go through, or a verification that is cancelled,
  opens it again with the same choice.
- In the view by group the heading of a group has a button at its end that
  opens it for that group, its tags ticked. It is not in the menu of a
  circle, which says of one tag which groups it is in: the heading stands
  for the group. The view by tag has no such place, and no such button.
  With no tag left the group is taken off the post.
- That button is a plus without a frame, faint until the mouse or the
  keyboard is on it, as the actions of a section are in other sidebars.

## Groups that are not shared

Beside the view switch a small line says when only this browser has the
groups, with "Share" or "Try again" for a user who is logged in
(`PostGroups.status`). "Share all…" follows on a post with old groups when
other posts have some too ([storage.md](storage.md)). Nothing stands there otherwise. While groups are on
their way it stays empty, so that it does not flash at every save.

Groups the server refused are said in a warning color. A blocked user gets
no "Try again" before the block ends: it would end the same. Any change of
the groups sends them again.

Touch screens (`hover: none`) get their sizes in `styles.ts` alone: lines of
36 pixels, rows 24 pixels apart. More than that looks out of place beside
Danbooru's text of 14 pixels. The close line is the same element, drawn
as an arrow or as "Done". Done also makes the group whose name is in the
field, since a phone's keyboard may have no Enter.

## The view by group

"View: Groups" moves the rows of the characters and the general tags under
headings of their groups, then "Ungrouped". A tag in several groups has its
row in the first and copies in the others. "View: Default" puts the rows
back where Danbooru had them and removes the copies.

- The view chosen last is kept in the manager's storage
  (`grouping_tags_view`) and is the view of every post from then on.
- A gap parts the characters from the general tags of a list, "Ungrouped"
  included, where a list has both.
- A group's heading has the page's text color, and the group's color in the
  line under it: as text, many of the colors are too light to read.

## Colors

`groupColors` in `colors.ts` gives colors to all groups of a post at once,
in their saved order.

- The hues to choose from are those at least 25 degrees, on the OKLab
  circle, from every category color. The category colors are read from the
  page's CSS variables.
- Each name seeds the random numbers of Borland C's `rand()`, the ones
  StarCraft uses, and draws hues until one is 20 degrees from the groups
  before it. The same name draws the same colors again.
- The first three draws are thrown away: near seeds (`Girl1`, `Girl2`) start
  with near numbers.
