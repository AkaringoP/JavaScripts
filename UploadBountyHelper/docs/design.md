# Design

| Subject | Section |
|---|---|
| What the workflow builds | [The data](#the-data) |
| How the script gets it | [Fetching](#fetching) |
| The thread's list and the artist page's card | [Panels](#panels) |
| The two scripts on one page | [Beside Danbooru-Insights](#beside-danbooru-insights) |
| Why it is this way | [Decisions](#decisions) |

## The data

`build-bounty.mjs` goes through these steps:

1. Read the thread's posts.
2. Keep those of Approvers and above (level 37; 35 is a Contributor).
3. Take the names out of them: `[[wikilinks]]`, or the Pixiv and X addresses of a post without any. Quotes are ignored, and struck-out names are the completed ones. Aliases are resolved.
4. Keep the names that are artists, and add their other names, Pixiv ids, X handles, post counts and statistics.
5. Take out of the posts what is said about each artist, and the single works they name (`notes.mjs`).
6. Write one artist a line, sorted.

The build ends without writing when a request fails, when an answer has another
form than expected, or when the list has less than 90% of the artists of the last
file (`checkArtistCount`). The last file then stays, and GitHub shows the run as
failed. For a list that is meant to be shorter, start the workflow by hand with
`allow_shrink`.

It uses the system's `curl`: Cloudflare refuses Node's own client on long addresses.

### The words of the Approvers

`notes.mjs` turns a post into short text: line breaks, struck-out words, works as
`pixiv #1` and links as `"label":[address]`, which the script makes links of. Of
a post about several artists an artist gets the lines from their name to the next
one. A note has 600 characters at most, a row of works ten. A post with nothing
but names and addresses gives none.

The card gives the artist's names in it the colour of an artist tag: the tag, earlier
tags and the other names, as whole words (`artistNameRe`). `asset #1`, `post #1` and
the like are links.

`works` lists the Pixiv, X and Danbooru asset ids a post names, but for the
struck-out ones. Nothing says whether a work is wanted: about ten posts name works
to approve and about as many works to leave out, each in words of its own.
The script itself does not read `works`, `by_pixiv` and `by_x`: copies not yet updated
mark the upload page with them.

### Statistics of an artist

| Field | Meaning |
|---|---|
| `stats.posts` | Every post, deleted ones too |
| `stats.since` | Posts created since the artist was first recommended |
| `stats.approver_activity` | For each recommending Approver, how many of the artist's posts they approved and uploaded. Danbooru keeps no approver on a Contributor's or Approver's own upload, so the two do not overlap |
| `stats.series` | The three largest series as `[tag, posts]`; `series_count` counts all |
| `stats.works` | The other copyright tags, for the search only |
| `post_count_30d_delta` | Posts of the last 30 days |

An artist with more than 2,000 posts is not read whole: the numbers come from
`/counts/posts.json`, the works from `/related_tag.json`.

### Series

Copyright tags contain each other: a post of `fire_emblem_heroes` has
`fire_emblem` too. A series starts at a tag that no other tag of the artist
contains, and goes down to a narrower one as long as that holds 80% of the
posts. So an artist who draws one game shows that game, and one who draws many
of a series shows the series. `original` counts as a work.

## Fetching

`GM_xmlhttpRequest` and not `fetch`, because Danbooru's content security policy
keeps its pages from `raw.githubusercontent.com`. The data is cached for two hours. An
older cache, or one from before the file had `works`, is renewed before a page shows
its numbers. If nothing comes, the old cache is used.

An artist's posts are asked from Danbooru when a card is opened, once
a page, at most 1,000 posts. Of an artist with more, each tab is asked for when
it is looked at (`periodOf`): the posts of that time, or beyond 1,000 of them
Danbooru's own report (`loadReport`), which allows a request every three seconds
after the first fifteen. The ranking before stays in sight meanwhile. The report
tells no status, and has the uploaders' names only: `/users.json` adds the colours of their levels. It counts by
whole days in the viewer's time zone, and the numbers on the tabs are those of
the build. All requests go through the page's own `fetch`
(`pageFetch`): in Firefox a userscript's own one goes out as the extension,
without the login.

The build asks for names 100 a request, fewer when they are long (`nameQueries`):
Danbooru refuses an address over 8 KB.

## Panels

The thread's list and the artist's card are one kind of panel (`attachPanel`): a
popover under its button, or at 660 px and less a fixed panel over the dimmed
page. That is the width at which Danbooru changes to its phone layout.

- **Visitors**: any panel only says to log in (`LOGIN_PANEL`), without a link: Danbooru's menu has one. Only members can upload, and Danbooru's reports are for them.
- **Closing**: Escape, a click outside, the close button, and on a phone the back button (`createBackEntry`). Escape and the back button close a card in the panel before the panel.
- **Motion**: the panel and the card over the list fade while they rise (phone) or drop from the button (desktop), 400 ms in and 240 ms out, by the Web Animations API (`enter`, `leave`). What comes later, the picture, the status, the line and the ranking, fades in as well, the picture only once it is decoded. A closed one is inert from the start and leaves the page after the fade, so code never waits for it. With "reduce motion" on nothing moves. The card of a resting mouse only fades: it changes from name to name.
- **From tab to tab**: the green mark slides to the tab, sort or page picked (`slideMark`), and what it shows comes in from that side. The mark is a `::before` under the text of all buttons, so it covers none on its way. A checkbox only fades the list, and the search changes it at once: it would blink with each letter.
- **Links**: read from the artist's page on Danbooru when a card opens, one request an
  artist, none on the page itself. Order and icons are Danbooru's, so a new site needs
  no change here. Inactive addresses and the second ones of a profile
  (`SECONDARY_URL_RE`, after `secondary_url?`) are left out, as in Danbooru's own rows. They are one line beside
  the name that scrolls sideways, so that many links do not make the banner higher.
  The mouse wheel scrolls it too, and stops at its ends with a nudge (`nudge`) instead of
  going on with the page.
- **More below**: the card's lower edge fades until its end is in sight (`markMore`). An observer of the end tells, since the body scrolls in most cards and the whole card on a low screen.
- **Swipes**: the forum turns pages on a swipe, so touches do not leave the panel.
- **Typing in the search box draws only the rows again.** Replacing the box would break the input of Korean, Japanese and Chinese.
- **Focus** goes to the panel and not to the search box: a phone would open its keyboard.

The list opens the artist page's card for a name, in a small window that scrolls
inside (`createListCard`). The status bar is under the banner's text there: beside
it the text would break into many short lines.

- **A finger** cannot hover, so its tap opens the card over the dimmed list. A tap beside it closes it.
- **A resting mouse or the keyboard's focus** opens it beside the name, and a click follows the link. It starts at the edge of the name's column: the other names stay in reach, to go from one to the next. The mouse may cross the cell to the card. In a window too narrow for that it opens under or over the name.

The ranking in it draws a bar for each uploader against the first one, as
Danbooru-Insights does, divided by the status of the posts in its colours, and
marks the viewer's own row. The status comes with the posts that the card asks for
anyway. A post counts once: a deleted one that is flagged or banned too is deleted.

Its tabs are the last 30 days and the time since the registration. All time has
none: the link to the full ranking shows it. Without a post in the chosen time the
other opens. Up to 1,000 posts all tabs are cut from the same ones and ask for nothing. The period picked for one artist of the list
stays for the next.

An Approver's own artists come first in the list, whatever the sort, by the ids
in the data. `Mine first` switches that off, and only shows for a viewer who has
registered somebody. They are not repeated on each page: some Approvers have more
of them than a page has rows.

Artists with a forum post since the last visit come before those, with a mark that
opens the post: a new post about an artist listed long ago leaves the date as it
was, and the row would stay pages down. Only post ids are kept in the browser
(`readThread`): the newest seen, and the one the visit before had come to. A visit
lasts twelve hours, or the marks would be gone after one look. In a search they
keep the mark but do not lead, for there the best match does.

The links to somebody's posts have `status:any`, so that they show as many as the
number says, and take two terms of the three a Member may search for: the artist
and the user. A tab for a period adds its first post's id, which costs none.

Artists have the colour of their tag category, and so has the series in the list.
In the card the dots name the series' colours, so the links there are plain. Users
have the colour of their level.

The search looks at the name, the other names, the Approvers and every work, and
compares in one letter form (NFKC) without case, spaces and underscores. Every
word must match. A match that the row does not show is named under it. Artists
found by a name come first, then those found by their largest series, by their
Approver, and by another work; the sort holds within each. With several words
the worst one decides.

The artist card's banner follows the profile card of Danbooru-Insights: white
text over a dark veil on the artist's best rating:g picture, whatever the theme.
Its bar is the status of the posts, with a key in words. The bar of the series is
beside their heading, above the list that names its colours.

## Beside Danbooru-Insights

Both scripts run on `/artists/<id>`. What keeps them apart:

| Danbooru-Insights | So here |
|---|---|
| Appends its button and a status text to the row of the name | Our button goes right after the post count: the order is the same whichever script starts first |
| Finds that row by the first `h1` or `[class*="post-count"]` | No such element or class in ours |
| Its status text takes a third of a phone's row | On a phone the row may wrap, so the text goes below and the name stays on one line |
| Reads the tag from the first link to `/posts?tags=` | Our button is no link, and the card is at the end of the page |
| Its button is a box of 32 px | Ours has the same size, corners and colours |
| Its windows and popovers have history entries (`diModalOpen`, `diPopoverOpen`) | Ours has a mark of its own (`ubmPanelOpen`) and never goes back over theirs |
| Its windows lie at `z-index` 10000 and above | Ours lie below, and below Danbooru's own tooltips (9999) |

## Decisions

| Date | Decision | Reason |
|---|---|---|
| 2026-05-26 | The thread is read by a workflow and not by the script | One small file for every user, no login, no load on Danbooru |
| 2026-05-26 | Only Approvers and above count | The thread is meant for their recommendations; others write in it too |
| 2026-05-28 | Struck-out artists stay in the list as completed | Who was on the list is still worth seeing |
| 2026-12-30 | Statistics are built by the workflow, the uploader ranking is asked when opened | A ranking for every artist would make the file large, and is seldom looked at |
| 2026-12-30 | Artists are looked up a hundred at a time, and a failure ends the build | One request a name ran into the rate limit, and most of the list was silently missing |
| 2026-12-30 | A list that lost more than a tenth is not written | Lookups refused without ending the build once left 8 of 353 artists, and that was published for 48 days before anybody saw it |
| 2026-12-30 | An Approver's approvals and uploads are both shown | Either alone hides what the other says |
| 2026-12-30 | A tap on a name opens the artist card, not the ranking alone | The card shows the series and the Approver as well, and a second tap that follows the link is a rule nobody can see |
| 2026-12-30 | A mouse gets the card too, beside the name and not under it | With the ranking alone the links and the Approver's words were a page away; beside the name's column the card hides no other name |
| 2026-12-30 | Umbrella tags are not dropped from the series | Dropping them lost an artist's largest series when it was spread over several games |
| 2026-12-30 | The panels take Danbooru's colours | They fit every theme, seasonal ones too, without a list |
| 2026-12-30 | The bars show the status and not the rating | Nearly every post is active, so a deleted one is what stands out |
| 2026-12-30 | The script runs on Danbooru only | The mark on Pixiv and X was not worth running on every page of two more sites |
| 2026-12-30 | No sort by the new numbers | The four columns are enough |
| 2026-12-30 | The Approver's words are shown, and never sorted into wanted and unwanted works | Everybody words an exception in another way, and a wrong guess turns uploaders away from a welcome work |
| 2026-12-30 | The words come with the bounty file | Danbooru has the HTML of a post only within the whole thread, and opening that marks the thread as read |
| 2026-12-30 | Nothing on the upload page | The list and the cards are what the script is for. Blocking a pixel-perfect duplicate belongs to the scripts that upload: XSearchAndUpload and PixivSearchAndUpload do it |
