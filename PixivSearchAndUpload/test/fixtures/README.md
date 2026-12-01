# Markup excerpts

Pieces of pixiv's real mobile markup, for building the pages the scenarios run on and for checking that those pages still match what pixiv serves.

Most were cut from two DOM captures made with [`../capture.user.js`](../capture.user.js) on 2026-11-30 (Firefox 160 for Android, Tampermonkey 5.5, a 378x675 viewport, pixiv in Korean). The capture tool had already replaced what identifies the user or the artworks: IDs, dates, hashes, tags, names and all text other than pixiv's interface words and counts. See the tool's header for the rules. On top of that, the excerpts leave out:

- the elements and attributes two other userscripts had added to the pages (`ex-utb-*`, `pisas-*`, `pisas`, `ex-utb`),
- `data-gtm-vis-*` attributes,
- emoji-only texts, which tool 0.1.0 still kept.

`touch-artwork-pages-utb.json` is from a third capture (2026-12-01, tool 0.1.1), and keeps Upload To Danbooru's elements on purpose: they are what its scenarios are about.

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
