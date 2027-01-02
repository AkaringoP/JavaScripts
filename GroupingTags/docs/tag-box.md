# The tag box

## The syntax

A group is `Name[ tag1 tag2 ]`. **It is a group only with white space, or
nothing, between the brackets**: Danbooru has tags like `00_qan[t]`, and a
tag name never holds white space. `findGroups` in `parser.ts` is the one
place that decides. The submit, the typing help and the highlighting all ask
it. No other code matches brackets.

Groups are held in objects from `emptyGroups()`, which have no prototype: a
group may be called `constructor`. Tags are saved in lower case, as Danbooru
saves them.

**A group keeps only what puts a tag of it on the post** (`groupMember`). A
`-tag`, a metatag such as `rating:e` and a tag named as artist, copyright or
meta (`art:name`) are words for Danbooru, which gets them as they are typed:
the saved groups leave them out. `char:name` is kept as `name`.

**`Mei` and `mei` are one group**, spelled as it was first written. Groups
become one where they enter (`uniteGroups`: the box, the server's answers,
the browser's storage), and a name that is typed is looked up with
`findName`, never with `in`. To spell a name differently, change it in the box.

## A broken group stops the submit

`name[` is a valid tag name on Danbooru, so an unclosed group would become a
new tag. `findBrokenGroup` finds it and the submit waits with a message. A
tag the post has already is never an error, and a `\` before the `[` lets a
new one through. The backslash is taken out before the submit.

Artist, copyright and meta tags cannot be in a group
(`findRestrictedTags`). The categories come from the sidebar
(`readTagCategories`), so a tag that is new to the post has none and passes.
Only a tag the user put into a group holds the submit back. One that was in
a group already got its category later, or came from a browser without the
script's check: the server knows no categories.

## Typing

`input_handler.ts` completes `Name[` to `Name[ | ]`, moves the caret out with
Tab, and goes to the group when its name is typed again. A `]` typed at the
end of a group goes over the one that is there (`closeGroup`): a second one
would end the group before it and stay behind as a word. Backspace in a group
without tags takes what is left of its brackets away (`removeEmptyGroup`),
so that a `[` typed by mistake costs one key. A phone's keyboard
does not say which key was pressed, so the `[` is also found in the `input`
event.

**The caret moves freely.** Moving it changes no text, and the arrow keys
walk through a group and out of it, with Ctrl too. Spaces at the brackets
are made when a letter is typed: one typed right before the `]` gets a space
after it. The one place the caret does not rest is right after a group's
`[`, where a letter typed would join the bracket and the group would be
none: going left it moves on, out of the group, and a click there goes one
step in (`stepOffBracket`).

**Danbooru has tags with a bracket in their name** (`00_qan[t]`, about
fifteen). A name they begin with makes a group like any other, and a toast
offers up to three of them, the one with the most posts first: its buttons
put the tag in the group's place (`offerTags`, `takeTag`). The buttons have
the size of a tag on a card of Mistyped Tag Fixer, which asks about tags in
the same corner. A name is asked
about once a page. When the `]` is typed and the group's one word makes such
a tag or its beginning, the group becomes the tag (`becomeTag`): the spaces
the box made go. Inside a group a `[` is a tag's and gets no space, so
`G[ 00_qan[t] ]` is typed as it reads. After an undo it is not made a tag again. On
Danbooru the box has the site's own undo, which takes back the whole stretch
of typing and not this one step.
`bracket-tags.ts` asks Danbooru for the names when the first group is typed
and keeps them for a day. Without an answer the group stays a group.

A `[` after an underscore makes no group (`canOpenGroup`), unless there is a
group of that name: no tag and hardly a name ends with one, and the tags
with `_[` are typed as they are, also before the names are known.

**A tag finished in a group is taken from outside the groups.** Finished
means the caret is off it. Only tags new in a group since the last look
count, and after a deletion or an undo the text is taken as it is, so that
an undo is not done over. The handler listens to `selectionchange` too:
Danbooru's autocomplete sets the text through jQuery and sends a jQuery
event, which native listeners do not hear.

**Implied tags come along** (`core/implications.ts`), from the more specific
tag to the more general ones only, and only those the post has: nothing is
ever added to the post. `planMoves` writes them after the tag. A tag may be
in several groups, so a `jacket` implied by the tags of two groups is in
both. The box asks for all its tags when it gets the focus, which is one
request for a usual post, and later for a new tag alone. Until the answer
comes the tag itself has moved already. Without an answer only that happens.
A deletion in the text takes nothing else out.

## The submit

The listener is on `document` in the capture phase, so it runs before any
listener on the form. It holds back only a submit whose text holds groups, or
lost the ones the box had:

1. It checks the groups and saves them, which may ask the user to verify their
   account and waits for the server up to 5 seconds
   ([storage.md](storage.md)).
2. It writes the tags alone into the box, [each in its place](#where-a-tag-goes-that-leaves-its-group).
3. It waits a task (`requestSubmit` does nothing inside the dispatch of a
   submit) and sends the form on with `requestSubmit(submitter)`.

Its own listener lets that second submit pass, so the listeners after it,
other userscripts and Danbooru's rails-ujs, see the tags Danbooru will get.

Every other submit goes on at once, untouched: with the script off, with no
group in the text or taken out of it, or when another script sends on text
this script already flattened. A flattened box gets no groups written into it
again (`flattenedBoxes`), since an answer of the server may come between that
and the submit.

When the browser cannot keep the groups, nothing is sent and the box keeps
them. The message says that switching the script off sends the tags alone.

## The switch

The whole page follows it at once, both ways (`createDisplay` in `main.ts`):
the text of the box and its colors, the circles and the view switch of the
sidebar, the line in the History list. What shows the groups is made when the
script is on for the first time, so a page opened with it off stays as
Danbooru made it. Only the commands in the userscript manager's menu stay
after it is switched off.

## Where a tag goes that leaves its group

Danbooru writes each category on a line of its own (artist, copyright,
character, meta, general), sorted by the alphabet. When the script is
switched off, at a submit, or when a group is gone, `flattenTags` puts the
tags of the groups back there. It reads the lines from the box's
`defaultValue`, the text Danbooru drew the page with, as the script knows no
category of its own. A tag that was not on the post goes to the end, where a
new tag is typed. Tags outside the groups are not moved.

## The groups in the box and in the store

`main.ts` remembers the saved groups the box last took in (`shownGroups`),
without the tags the post does not have, which the box does not show. What
the user did since is the difference between those and the box. When the
groups change elsewhere, or are saved, that difference is brought into what
is saved by now (`mergeGroups`, see [storage.md](storage.md)). So the box
keeps a group typed and not saved, and a group the user took out stays out.

New groups wait for a box that has the focus: new text would move the caret
of a user who is typing. They come when it loses the focus.

## Colors in the box

`SyntaxHighlighter` puts a backdrop behind the textarea and shows it when
the user stops typing for two seconds or the box loses the focus. While
typing, the box shows its own text.

Danbooru's own colored tag box (`.colored-tag-input`, the
`colored_tag_input` beta feature) draws an overlay behind a transparent
textarea too. With it on the page only `NativeOverlayMarker` runs: it colors
the group names in Danbooru's overlay and changes nothing that affects the
width of the text.

## The tag counter

`tag-counter.ts` writes the right number into Danbooru's counter, which
counts `Name[` and `]` as tags. It does so in the page and not through
Danbooru's `tagEditor` object: a userscript with grants may not see the
properties the page put on its elements.
