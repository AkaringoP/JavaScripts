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

## A broken group stops the submit

`name[` is a valid tag name on Danbooru, so an unclosed group would become a
new tag. `findBrokenGroup` finds it and the submit waits with a message. A
tag the post has already is never an error, and a `\` before the `[` lets a
new one through. The backslash is taken out before the submit.

Artist, copyright and meta tags cannot be in a group
(`findRestrictedTags`). The categories come from the sidebar
(`readTagCategories`), so a tag that is new to the post has none and passes.

## Typing

`input_handler.ts` completes `Name[` to `Name[ | ]`, moves the caret out with
Tab, and goes to the group when its name is typed again. A phone's keyboard
does not say which key was pressed, so the `[` is also found in the `input`
event.

**The caret moves freely.** Moving it changes no text, and the arrow keys
walk through a group and out of it, with Ctrl too. Spaces at the brackets
are made when a letter is typed: one typed right before the `]` gets a space
after it. The one place the caret does not rest is right after a group's
`[`, where a letter typed would join the bracket and the group would be
none: going left it moves on, out of the group, and a click there goes one
step in (`stepOffBracket`).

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
listener on the form. It holds back only a submit whose text holds groups:

1. It checks the groups and saves them.
2. It writes the tags alone into the box.
3. It waits a task (`requestSubmit` does nothing inside the dispatch of a
   submit) and sends the form on with `requestSubmit(submitter)`.

Its own listener lets that second submit pass, so the listeners after it,
other userscripts and Danbooru's rails-ujs, see the tags Danbooru will get.

Every other submit goes on at once, untouched: with the script off, with no
group in the text, or when another script sends on text this script already
flattened. The saved groups follow such a submit after its dispatch, and
only when no listener cancelled it (`followPlainSubmit`): tags the post lost
leave their groups, and groups the user took out of the box are deleted.

When the groups cannot be saved, nothing is sent and the box keeps its
groups. The message says that switching the script off sends the tags alone.

## The groups in the box and in the store

`main.ts` remembers the saved groups the box last took in (`shownGroups`).
What the user did since is the difference between those and the box. When
the groups are read again, or saved, that difference is brought into what is
saved by now (`mergeGroups`, see [storage.md](storage.md)). So a box that is
read again keeps a group typed and not saved, and a group the user took out
stays out.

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
