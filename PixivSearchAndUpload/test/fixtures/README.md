# Markup excerpts

Pieces of pixiv's real markup, mobile and desktop, for building the pages the scenarios run on and for checking that those pages still match what pixiv serves.

Most were cut from two DOM captures made with [`../capture.user.js`](../capture.user.js) on 2026-11-30 (Firefox 160 for Android, Tampermonkey 5.5, a 378x675 viewport, pixiv in Korean). The capture tool had already replaced what identifies the user or the artworks: IDs, dates, hashes, tags, names and all text other than pixiv's interface words and counts. See the tool's header for the rules. On top of that, the excerpts leave out:

- the elements and attributes two other userscripts had added to the pages (`ex-utb-*`, `pisas-*`, `pisas`, `ex-utb`),
- `data-gtm-vis-*` attributes,
- emoji-only texts, which tool 0.1.0 still kept.

`touch-artwork-pages-utb.json` is from a third capture (2026-12-01, tool 0.1.1), and keeps Upload To Danbooru's elements on purpose: they are what its scenarios are about.

The `pc-*.json` files are from the desktop capture (P0, 2026-12-11, tool 0.1.1: Chrome 158 on Windows, Tampermonkey 5.5.1, a 1920x911 window, pixiv in Korean), cleaned the same way. One excerpt of `pc-list.json` keeps the two Mods' elements on purpose, and says so. Pixiv Image Searches and Stuff also left an inline `margin-bottom: 1em` on every thumbnail's cell (and on the ranking's row and the artwork page's picture): the excerpts have it taken out, and where the cell lies in a box that cuts off, the 12px or 14px it added to the height of the boxes around the cell (the box, `div.sc-6e4417e3-5`, the `li`). 2.0.0 took that margin for room pixiv leaves under a picture. The boxes of what follows a cell (title, author) keep the place they were captured at, 14px lower; only sizes are used when a page is built, not places.

Nothing here is cut from the captures of the R-18 list pages. Their markup is described in the project README, and `touch-old-list.json` was written by hand from that description.

## Files

| File | Shows |
| :--- | :--- |
| `touch-list.json` | Touch app, three-column list (following feed): plain, R-18 with several pages, custom thumbnail |
| `touch-list-ranking.json` | Touch app, two-column list (ranking): a loaded thumbnail and one still a placeholder |
| `touch-list-ugoira.json` | Touch app, a ugoira thumbnail |
| `touch-old-list.json` | Touch app, the old list markup of the R-18 lists. Written by hand from the analysis, not cut from a capture (see its `about`) |
| `touch-artwork-multi.json` | Touch app, artwork of several pages before "See all" |
| `touch-artwork-pages.json` | Touch app, the same artwork's pages after "See all", alone and in the details view down to the reactions |
| `touch-artwork-pages-utb.json` | Touch app, the pages of a work of two pages after "See all", from the third capture (2026-12-01, tool 0.1.1): links to `#big_<page>`, and Upload To Danbooru's buttons inside them, kept on purpose |
| `touch-artwork-single.json` | Touch app, one-page artwork (light theme) |
| `touch-artwork-ugoira.json` | Touch app, ugoira artwork |
| `touch-viewer-big.json` | Touch app, the zoom viewer (`#big_<page>`) |
| `touch-viewer-manga.json` | Touch app, the vertical viewer (`#manga`) |
| `next-grid.json` | Next.js app, grid thumbnails (tag search): R-18 with several pages, plain, not loaded yet |
| `next-home.json` | Next.js app, home: carousel items and feed cards |
| `page-markers.json` | What tells the apps and themes apart |
| `pc-list.json` | Desktop, following feed (the markup of the artist and bookmark lists too): plain, R-18 with several pages, custom thumbnail, not loaded yet, and one as the two Mods left it |
| `pc-tags.json` | Desktop, tag search: the same thumbnail in `[data-ga4-label=thumbnail][data-ga4-entity-id]`, and the tag's header (`[data-ga4-label=header]`), whose picture links to an artwork |
| `pc-ranking.json` | Desktop, ranking: another markup; page count and bookmark button beside the link |
| `pc-home.json` | Desktop, home: grid thumbnails, and an item of a feed card's carousel (`#<page>` links) |
| `pc-artwork.json` | Desktop artwork pages from the page root to the reactions: one page, eight pages before and after they are shown (cut to three), a ugoira |
| `pc-artwork-lists.json` | Desktop artwork page, its three lists of thumbnails: the works before and after (side column), the artist's works (a strip that scrolls sideways, items placed absolutely, cut to three), the related works (cut to two, the list's box cut to their row) |
| `pc-viewer.json` | Desktop viewer opened by a click on the picture: links to the originals with `data-page`, pictures as backgrounds; no boxes (from a recording) |
| `pc-page-markers.json` | Desktop `html` and `body`: the theme marks |

## Format

Each file has `about`, `from` (which capture) and a list of `excerpts`, each a `tree` of nodes:

| Key | Meaning |
| :--- | :--- |
| `t` | Element name |
| `a` | Attributes. A text-like value that was hidden is `{n, k, t}`: length, script, stand-in |
| `s` | Computed style where it matters: `d` display, `p` position, `o` overflow, `z` z-index, `bg` background colour, `bi` background image, `of` object-fit |
| `r` | Box in page coordinates: `[x, y, width, height]` |
| `im` | For an image: natural size and whether it had loaded |
| `c` | Children, in order. `{"#": ...}` is a text node: a string when kept, `{n, k, t}` when hidden |

Stand-ins: nine-digit numbers from `100000001` are IDs, `2000/01/01/…` are image dates, `s<n>` tags and names, `w<n>` other words, `x<n>` texts.
