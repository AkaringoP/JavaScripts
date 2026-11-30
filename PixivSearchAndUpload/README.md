# Pixiv Danbooru Search and Upload

A userscript for the mobile pages of [pixiv](https://www.pixiv.net) that will show, for every artwork, whether it is already on [Danbooru](https://danbooru.donmai.us), and start an upload with one tap. It is the pixiv counterpart of [X (Twitter) Danbooru Search and Upload](../XSearchAndUpload).

**Status: in development.** Version 0.9.0 finds the thumbnails on a phone, looks their artworks up on Danbooru and shows the answer as a bar along the bottom of each thumbnail, a few screens ahead of the screen at a time. On an artwork page a summary bar sits above the row of reactions, and after "See all" each page has its own bar. Every picture has an upload button in its top-left corner, and an artwork page a fixed button that opens the post or uploads the work. Back from an upload, the work is looked up again by itself. It tells when its answers cannot be trusted: logged out, in safe mode, or blocked. The manager's menu sets the Danbooru, shows a legend and switches the list buttons and the like recheck; a tap on an artwork page's summary reads it out. On a desktop it does nothing at all.

## For maintainers

TypeScript, built into one file with Vite and [vite-plugin-monkey](https://github.com/lisonge/vite-plugin-monkey). Node 22 or later.

```bash
npm ci
npm run check      # lint (no warnings allowed), type check, unit tests
npm run bundle     # src/ -> PixivSearchAndUpload.user.js
npm run test:e2e   # bundle, then the scenarios in a browser
npm run perf       # bundle, then what the script costs a page (see "What it costs")
npm run build      # check, then bundle
```

| Path | What it is |
| :--- | :--- |
| `src/` | The userscript. `main.ts` is the entry |
| `PixivSearchAndUpload.user.js` | The built userscript. Never edited by hand; rebuilt and committed with every change to `src/`, so that a branch's raw address installs it |
| `vite.config.ts` | The build, and the userscript's header. `@grant` lines come from the `GM_*` imports in `src/`, `@version` from `package.json` |
| `src/pixiv-url.ts` | Reads pixiv image and page addresses with Danbooru's rules: artwork, page, revision date, ugoira |
| `src/lookup/` | Looks artworks up on Danbooru: the queue (`lookup.ts`), reading answers (`response.ts`), requests through the manager (`gm-fetch.ts`, `manager-xhr.ts`) |
| `src/scan/` | Finds the thumbnails in the page and the pages after "See all" (`scanner.ts`, `tile.ts`) and the artwork page's summary (`work.ts`), and measures how far they are from the screen (`geometry.ts`) |
| `src/judge.ts` | Decides what a thumbnail shows from what the lookup knows |
| `src/upload.ts` | The addresses that start an upload or open a post, and what the fixed button does |
| `src/recheck.ts` | The uploads watched, and when they and old answers are looked up again |
| `src/account.ts` | The check of the account asking Danbooru: logged in, safe mode |
| `src/settings.ts`, `src/menu.ts` | The settings kept in the manager's storage, and the menu that changes them |
| `src/paint/` | The bars (`bar.ts`), the buttons (`button.ts`), the toasts (`toast.ts`), the tips (`tip.ts`), the legend (`legend.ts`), their colours (`palette.ts`) and the one style sheet (`style.ts`) |
| `test/unit/` | vitest tests of logic that needs no browser |
| `test/e2e/` | vitest scenarios that run the built file in Chromium (`harness.ts`), with stand-ins for the `GM_*` functions and for Danbooru (`danbooru-stub.ts`) |
| `test/perf/` | Measures what the script costs a long page, next to the script it replaces and to the page alone (`npm run perf`) |
| `test/fixtures/` | Excerpts of pixiv's real markup. See its README |
| `test/capture.user.js`, `test/run_capture.js` | The tool that captured that markup on a phone, and its scenarios (`node run_capture.js`). Plain JavaScript |

The scenarios need Chromium. In the cloud environment the pre-installed one is used; elsewhere run `npx playwright-core install chromium`, or point `PDSU_CHROMIUM` at a Chrome binary.

### Checks

Google TypeScript Style through [gts](https://github.com/google/gts), made as strict as the tools allow:

- **Compiler** (`tsconfig.json`): `strict`, and on top of it `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`, `noImplicitOverride`, `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedSideEffectImports`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, and library types checked too. `tsconfig.app.json` checks `src/` again without Node's types, so a Node API used in the userscript does not compile.
- **Lint** (`eslint.config.js`): gts, typescript-eslint's `strict-type-checked` and `stylistic-type-checked`, and more: explicit return types, no `any`, no `!`, no unchecked `as`, only booleans in conditions, exhaustive `switch`, GTS naming, JSDoc on every declaration, and in `src/` no HTML built from strings.
- A rule is switched off, or a line exempted, only with a comment that says why.

### How thumbnails are found

`src/scan/`. One rule for all three markups, no table of page paths:

- A **thumbnail** is a link to an artwork's page (`/artworks/<id>`) that holds a picture of that artwork, or a placeholder for one (an `img` with a `data:` address, or the Next.js app's `figure`). The ID comes from the link, never from an image file name, which may be a user's. Links to the artwork the page itself shows are left to the artwork page (below); links without a picture (titles) and links whose only picture is not an artwork (profile images) are not thumbnails.
- Its **cell**, where its state is shown, is of the positioned elements from the picture up to the link's parent the outermost one that covers the picture exactly. It is the same element whether the picture or its placeholder is in place.
- A link's **signature** (the page's artwork, the link's address, its pictures' addresses, its placeholders) tells when a reused element shows another artwork or its picture arrived: then it is read again. A picture of another artwork in a link is what a reused element shows for a moment; the thumbnail is kept, without that picture's page and date, until the picture follows.
- A scan runs at start, when elements are added or removed (not the script's own coming), when `src`, `href`, `data-tx` or `data-ga4-entity-id` change, and every 2 s while the tab is shown, for what no change of those kinds tells (a section shown by a class, the address changing first). A link is read once; it is read again when something inside it changed, when it comes back into the page, or when the page moves to another artwork. A scan with nothing new is one query for the links and a look at each thumbnail known.
- A thumbnail read **waits** until it is within one screen height of the screen, sideways as well (carousels). Then it is handed on together with every waiting thumbnail within five screen heights: they are looked up and drawn on, and not measured again. A waiting thumbnail's place on the page is measured once; while the page scrolls (looked at every 150 ms) only the nearest is measured, and all of them again if it is not where it was, or if something inside the page scrolled.
- Five screens at a go, because every change to a list costs the browser a pass over the whole page (see "What it costs").
- The cell's page badge gives the work's page count: a number alone ("4"), or none for one page. A counter ("2 /3", "1/4"; the Next.js home shows a work's pages in a row this way) makes the thumbnail stand for that one page.
- Each cell carries `data-pdsu-artwork` from when it is read; its bar and button come when it is handed on.

On an artwork page (touch app), `src/scan/work.ts` and `tile.ts`:

- The **summary** is keyed on the details view's row of reactions (`.illust-details-view .work-interactions`) and goes just above the part of the view that holds it. Its artwork is the address's; it shows only once the main picture's `data-tx`, or after "See all" every page's link, names that artwork, so it goes away while the touch app moves between artworks (the address changes first) and on leaving the page. Its page count is the counter on the main picture ("1/4"), or the number of pages listed after "See all", which removes the counter; one without a counter has one page. The version is the date in the main picture's or the pages' addresses.
- A **page** is a link to the artwork shown inside `.manga-page`, the list "See all" shows. Its page and version come from its picture's address, which is a small picture of the same page (`c/100x100/…_p2_…`) until the page comes near. Links inside that list to another artwork (the list of the artwork left behind) are nothing. A thumbnail of the artwork shown elsewhere (the artist's other works list it too) is left alone.

### How a lookup works

`src/lookup/lookup.ts`.

1. Artworks wanted are queued. One request asks for up to 100 of them: `GET /posts.json?limit=200&only=id,pixiv_id,source,is_deleted,is_banned,tag_string_meta&tags=status:any pixiv:<id>,<id>,…`. The posts are filed under their artworks by `pixiv_id`, and each post's page and revision date are read from its source with Danbooru's own rules (`src/pixiv-url.ts`).
2. A full page (200 posts) is followed by the next one, `page=b<lowest post ID>`. At most ten pages are read for a batch. If they are not enough, the artworks with posts are answered but marked incomplete, and the others are asked for again in batches of ten; one that such a small batch cannot finish either fails as `too-many-posts`.
3. One request at a time, for the artworks nearest the viewport first, and only for those within five screen heights of it; farther ones wait for a scroll, or for a new thumbnail of them in range (an artwork page lists its pages above its summary). Nothing is sent from a hidden tab or while offline, and no timer runs while nothing is due.
4. Answers are written into the entries taken when the request went out, so an artwork forgotten meanwhile is not touched.
5. At most 2,400 artworks are remembered. Past that, the ones asked for longest ago that the page no longer shows are forgotten; they are looked up again if they come back.

| Answer | What happens |
| :--- | :--- |
| A list of posts | Filed under the artworks |
| 5xx, timeout, network error | Asked once more after 1.5 s, then the artworks fail and are tried again after 30 s, 2 min and 10 min (then every 10 min) |
| A 2xx that is not a list (a maintenance page) | Fails, tried again like the above |
| 401, 403 (a block in front of Danbooru) | The batch and everything queued fail as `blocked`; nothing is sent for 60 s; tried again on a return to the tab |
| 429 | The batch goes back in the queue; nothing is sent for 60 s |
| Two failed batches in a row | Nothing is sent for 60 s |
| Any other 4xx, the search-term limit | Fails for good |

A return to the tab, or the browser coming back online, lifts a pause and tries every failure except the last row at once.

### What a bar shows

`src/judge.ts` decides, `src/paint/` draws. Every state has a shape of its own as well as a colour, so a bar reads without colour too. The bar lies on a band of black at 75% along the bottom of the cell, stopping short of the bottom-right corner where pixiv puts its bookmark button, and takes no taps: they reach the thumbnail. Each colour stands out from the band by at least 3:1 over a white picture and over a black one (`test/unit/palette.test.ts`). The words go in the bar's `aria-label`; a phone shows no tooltips, so explaining the states on screen comes with the legend.

| State | When | Shape |
| :--- | :--- | :--- |
| Found | Every page of the version shown has a post | Green, solid |
| Partly | Some pages have posts | Green, stripes |
| Revised | Danbooru has only an older version: the posts' revision dates differ from the picture's | Amber, double line |
| Missing | No post | Red outline |
| Failed | The lookup failed; the words say why | Blue, dashes |
| Checking | Not answered yet | Thin grey line; pulsing on an artwork page's summary |

- **Versions.** A post's version is the date in its source address; the thumbnail's is the date in its picture's. Posts of another version count only to tell that an older one is on Danbooru. If one of them has `has_bad_revision`, the newer version is known to be worse and nothing is left to upload: the bar shows Found, and its words say why.
- **Unknowns.** A post whose source names no page (an artwork page, a ugoira archive, an old single-image address) counts as some page of the work; one that names no date counts as the version shown. The words say when no source names a page or version. Until a lazy picture arrives, versions are not compared; when it does, the bar is judged again without a new request.
- **One page.** A thumbnail standing for one page is Found with a post of that page, Revised with a post of that page in an older version only, Partly when the only posts name no page, and Missing otherwise.
- **Hidden posts.** Deleted or banned posts still count; the words say so. The post a bar stands for is the first active one, else deleted, else banned.
- **Read in part.** When a work had more posts than were read (see the lookup's page limit), its words say so.
- The page is written to only when what a bar shows changes, or when the page removed the bar; a bar that changes is updated in place. The style is added with the first bar. A thumbnail that stops being one (in-page navigation to its artwork) loses its bar.
- **No pulse on pictures.** A bar over a picture shows Checking still. A pulse started on each thumbnail that came near was the largest single cost of the script on a scrolling list (see "What it costs"). The summary and the fixed button pulse, and an answer looked up again pulses everywhere.
- **Artwork page.** The summary has a segment for each page of a work of up to 8 pages, each judged like a page of its own, and one segment for a longer work ("12 of 80 pages on Danbooru"), a single page or a ugoira. Its words are those of the whole work. A page after "See all" is judged alone: Missing when only other pages are posted. The summary sits on the same band, inset 12px like the row below it, and is not over a picture.

### Buttons

`src/paint/button.ts`, `src/upload.ts`.

- **Upload button.** In the top-left corner of every picture: list thumbnails, an artwork page's main picture, and its pages after "See all". It is 40px to tap and covers pixiv's R-18 badge or rank there (the other corners hold the page count and the bookmark button). It has a green ring when what it uploads is on Danbooru: the work for a thumbnail, its page for a picture of one page.
- **What it uploads.** A picture whose address names its page and revision date uploads that page (`uploads/new?url=<picture>&ref=<artwork page>`); Danbooru finds the original from any size, the 100px placeholder of a page not shown yet included. Anything else uploads the whole work (`uploads/new?url=<artwork page>`): a list thumbnail, a ugoira, a placeholder, an old address without a date.
- **Fixed button.** On an artwork page, in the bottom-left corner of the screen, 48px. Its ring shows the work's state, by shape as well as colour (solid, dashed, double, red, dotted, thin and pulsing). A tap opens the work's post when it is on Danbooru (a search for `pixiv:<id> status:any` when there are several posts), uploads the whole work when it is missing, partly posted or revised, looks it up again after a failure (lifting a pause), and does nothing while it is checked. It follows the page from artwork to artwork and goes when it leaves.
- **Taps.** A tap opens a new tab in front through the manager (`GM_openInTab`) and goes no further: not to pixiv's link behind the button, nor to the button's own. A second tap within 1.5 s does nothing.
- **Links.** The fixed button is a real link. An upload button becomes one when a finger comes down on it (`pointerdown`), in time for a long press to offer the browser's link menu; until then it has no address. Chromium follows every link of a page across the screen while the page scrolls, so 1,500 buttons that are links cost a list as much again as pixiv's own 1,500 links (see "What it costs").
- **Upload To Danbooru.** While this script runs (on a phone), the buttons of Upload To Danbooru (`.ex-utb-upload-button`) are hidden: this script has its own on the same pictures. On a desktop they stay.

### Looking up again

`src/recheck.ts`, with `Lookup.refresh` in `src/lookup/lookup.ts`.

- **Uploads.** An artwork opened for upload with any of the script's buttons is watched. The list is kept in the manager's storage (`GM_setValue`, key `watch`), so every pixiv tab looks up the uploads of all, and it outlives a tab the browser threw away.
- **On a return.** When the tab is shown again, every watched artwork shown in the page is looked up again at once, then 5, 20 and 60 s later while the tab stays shown. An upload stops being watched once it has more posts than when it was opened, after 30 minutes, or after 12 lookups; a pass that could not look it up (not shown, or being looked up) does not count. Nothing is sent from a hidden tab.
- **While it is looked up.** The bar, the buttons and the fixed button keep the last answer and pulse (still, at 60%, with reduced motion). When the answer comes, all of them change together. A lookup again that fails turns the fixed button into a retry, without an address.
- **A like (D5).** A tap on the artwork page's like button looks that work up again. Other buttons of the row do nothing.
- **Old answers.** A thumbnail shown again (new elements, as on a return to a list) whose work was answered missing, partly posted or revised more than 10 minutes ago is looked up again. A work found is not, nor one that failed: failures have their own retries.

### The account and messages

`src/account.ts`, `src/paint/toast.ts`.

- **The account.** `/profile.json` tells whether the requests are logged in (`id` is null when not) and whether the account's safe mode is on (`enable_safe_mode`). The check starts once the page shows its first artwork, and runs again when the tab is shown if the last one is older than 10 minutes or found a problem; one at a time, never from a hidden tab or offline.
- **Shared.** A check is stored in the manager's storage (key `account`: the Danbooru, when, and the two answers; nothing that names the account). A tab takes over a check another tab made in the last 10 minutes if it found nothing wrong. One that found a problem is made again, as the user may have fixed it in another tab since.
- **Toasts.** Three, each at most once per tab: logged out ("uploads need an account", taps to the login page), safe mode ("works not rated General show as missing", taps to the settings) and a block ("open Danbooru once", taps to Danbooru; raised by a lookup that failed as blocked). One at a time, 8 s each, at the bottom centre above the fixed button. One that comes while the tab is hidden waits for the return. A tap opens its page in a new tab and takes it away.

### Menu, legend and tips

`src/menu.ts`, `src/settings.ts`, `src/paint/legend.ts`, `src/paint/tip.ts`.

| Entry | Does |
| :--- | :--- |
| `Danbooru: <host>` | Asks for the Danbooru to use (`prompt`: the manager's menu has no text field). `https://` is added when left out; the query and fragment are dropped. Stored (key `danbooru`), then the page reloads to use it. Anything but an http(s) address of a named host is refused, and a toast says how to write it. Default `https://danbooru.donmai.us/`. A host outside `donmai.us` is not in `@connect`: depending on the manager, it asks the user first or refuses the requests |
| `Legend` | A panel over the page: each state drawn with the bars' own style and its meaning, and what the buttons do. A tap closes it |
| `Upload buttons on lists: on/off` | The list thumbnails' upload buttons (D2). Applies at once, keeps the artwork page's buttons, is stored (`listButtons`) and confirmed by a toast; the entry is relabelled in place |
| `Like looks the work up again: on/off` | The like recheck (D5). The same way (`likeRechecks`) |

- **Tips.** The artwork page's summary is the one bar that takes taps. A tap on a segment shows its words just above it (below when there is no room), inside the screen, for 2.5 s; a tap again starts them over; a scroll or a touch elsewhere takes the tip away. A segment is 6px high but takes taps from 12px above to 6px below.

### What it costs

`npm run perf` (`test/perf/perf.test.ts`) runs the built script, an earlier build (`PDSU_PERF_BASE=<file>`), Pixiv Image Searches and Stuff (Mod) and the page alone on the same pages: lists built from the markup excerpts, the Danbooru stand-in, Chromium with its CPU slowed four times, and the browser's own counters (`Performance.getMetrics`). The numbers below are from a cloud container on 2026-11-30. They say how the scripts compare, not what a phone takes.

A list of 1,500 thumbnails (the touch app's following feed), in ms:

| | Page alone | Mod | 0.8.0 | 0.9.0 |
| :--- | ---: | ---: | ---: | ---: |
| Start: script, layout and style (`start`) | 0 | 5,053 | 1,196 | 119 |
| Nothing happening, per second (`idlePerSecond`) | 0 | 101 | 51 | 4.4 |
| One pass over the page, the poll (`pass`) | | 34 | 102 | 5.7 |
| Scrolling at 2,000 px/s: script, layout and style per second (`scrollPerSecond`) | 11 | 55 | 176 | 54 |
| Scrolling: main thread busy per second, painting included (`scrollBusyPerSecond`) | 422 | 487 | 1,115 | 677 |
| The list growing by 30 every 0.5 s, per second (`growthPerSecond`) | 69 | 402 | 828 | 93 |
| Requests in the whole run (`requestsAfterAll`) | | 16 | 61 | 31 |
| JS heap (`heapMb`) | 1 MB | 2.0 MB | 3.4 MB | 4.1 MB |
| Animations running, compositor layers (`animations`, `layers`) | 0, 4 | 0, 4 | 1,467, 259 | 0, 4 |

The other layouts (the Next.js grid, an artwork page with related works) and 600 thumbnails read the same way.

**Where 0.8.0 was slower than the Mod, and what changed.**

- *Every scan read every link again* (its address and its pictures' addresses), and painted every tile again. Now a link is read once, and again only when something inside it changed, it came back into the page, or the page moved to another artwork.
- *Everything was drawn on at once.* A bar waiting for its lookup pulsed, wherever on the page: 1,467 animations and 259 layers that never stopped. Now a thumbnail waits until it is one screen away; then it is drawn on and looked up with those five screens around it.
- *Every tile was measured while the page scrolled* (`getBoundingClientRect`, 3 µs each). Now a waiting tile's place is remembered; only the nearest is measured. An `IntersectionObserver` on 1,500 thumbnails was tried and dropped: Chromium works its targets out again in every frame of a scroll.

**What scrolling still costs.** A trace of 6 s of scrolling at 2,000 px/s on the same list, CPU not slowed: the main thread is busy 621 ms with the page alone, 722 ms with the Mod, 804 ms with 0.9.0, and all 6 s with 0.8.0. After the changes above the script stood at 1,125 ms. Three more things, each measured against the build before it (the page alone took between 493 and 648 ms from one run to the next, so the steps do not add up to the ms):

- *A pulse on each thumbnail that came near* started an animation on an element that had no layer of its own: a new layer, and with it a new layout. About 200 ms. Bars over pictures show Checking still now.
- *Upload buttons that were links.* Chromium follows every link of a page across the screen while it scrolls (`IntersectionObserverController::computeIntersections`: 180 ms for pixiv's 1,500 links, 333 ms with 1,500 more). About 100 ms. A button gets its address when it is touched.
- *Three screens at a go.* Each change to the page costs the browser a pass over all of it, painting and compositing: 15 to 25 ms on this list, whatever the change. Five screens at a go make 8 changes in the 6 s, not 14. About 150 ms. Eight screens gained no more.

What is left over the Mod's is that pass, 8 times: the script's own work while scrolling is the Mod's (54 against 55 ms per second above). The Mod makes no change to the page while it scrolls, because it drew on all 1,500 thumbnails at the start, which is its 5 s there.

**Tried or weighed, and left.**

- *Everything drawn at the start, shown when it comes near.* The start went from 167 to 543 ms (CPU slowed) and the 6 s of scrolling from 1,042 to 1,431 ms (the trace): showing a bar is a change to the page like any other, and every button is in the page from the start.
- *A thumbnail ahead drawn only with its answer*, one change for a burst, not two: 105 ms less in the trace, where the stand-in answers at once. On a network the answer often comes after the thumbnail is on the screen, and each tile would need a third state. Worth another look with numbers from a phone (T12).
- *The poll every 2 s* stays: 5.7 ms a pass, and it finds what no observed change tells.
- *The `data-pdsu-own` mark* on the script's elements stays: it is how the observer passes over what the script drew itself. Without it each burst of drawing sets off a scan (scenario "does not scan the page again for what it drew itself").

**Requests.** One for each burst of thumbnails that comes near, up to 100 artworks in it. A run ends with every thumbnail passed (the 1,500, and 600 more that the list grew by): 0.9.0 made 31 requests for them, where 100 at a time would be 21, and 0.8.0 with its range of one screen made 61. The Mod made 16, gathering a second's worth each time; its first, for all 1,500 artworks at once, is over Danbooru's limit of 1,000 and found nothing. On 600 thumbnails, where the Mod's requests all go through: 19 requests and 80 KB against the Mod's 17 and 220 KB (217 against 610 bytes a post for the fields asked for). Going back to a list sends nothing (scenario "asks nothing on the way back to a list it has seen").

**Long sessions.** At most 2,400 artworks are remembered. The watched uploads are cleaned from the manager's storage on every return to the tab. With nothing to do, the one timer is the poll, and it stops while the tab is hidden.

### pixiv's mobile markup

From DOM captures made on 2026-11-30 (see `test/fixtures/`). pixiv serves a browser its mobile pages by user agent, not by window width; the script decides the same way (`src/gate.ts`).

**Two apps answer on a phone.**

| App | Pages | Recognised by |
| :--- | :--- | :--- |
| Next.js (React; the app desktop browsers get, laid out for a phone) | Home `/`, tag search `/tags/<tag>/artworks` | `#__next`, `sc-*` classes, `html[data-theme]` |
| "touch" (Vue) | Following feed `/bookmark_new_illust.php`, bookmarks, a user's works, ranking, `/popular.php`, artwork pages | `data-v-*` attributes, bundles under `s.pximg.net/touch/`, `body.dark` in the dark theme |

**Thumbnails come in three markups.**

| Markup | Structure | Artwork ID | Page count | R-18 |
| :--- | :--- | :--- | :--- | :--- |
| touch | `.works-item[data-tx] a.thumbnail-link[href] .thumbnail img.thumb` | `data-tx`, the link | `.badge-page-count span` | `.badge-x-restrict` |
| touch, old list (the R-18 lists `/popular.php?mode=r18` and `/bookmark_new_illust.php?mode=r18`) | `ul.imglist > li > article > div.imgbox > a[href] > img` | the link | `.page-count` | the list itself |
| Next.js | `[data-ga4-label=thumbnail][data-ga4-entity-id] a[data-ga4-label=thumbnail_link][data-gtm-value] img` | `data-ga4-entity-id` (`illust/<id>`), `data-gtm-value`, the link | a number in a `span` inside the thumbnail | a "R-18" badge |

- Image addresses are `i.pximg.net/c/<size>/img-master/…_p0_square1200.jpg`, `…/custom-thumb/…_p0_custom1200.jpg` or `img-master/…_p0_master1200.jpg`, with the date of the revision in the path. Two file name forms exist: `<id>_p0` and `<id>-<32 hex digits>_p0`.
- **Images load late.** The Next.js app has no `img` at all for a thumbnail off screen, only a `figure`; the touch app has the `img` with a `data:` placeholder. The ID must come from the link or the data attribute, and a bar or button belongs on the thumbnail's cell, not on the image.
- **Elements are reused.** Moving between artworks is in-page navigation, and a thumbnail element stays while its `data-tx` and `href` change to another artwork. What an element shows is decided by what it points at now.
- Lists only grow while scrolling (no virtual scrolling was seen on the home feed or under an artwork). Tag search is paged. Attributes change in bursts after insertion (`data-gtm-recommend-*`, 18,000 changes in 31 s), so scans follow added nodes and a poll, not attribute changes.
- A full-screen modal (`div.charcoal-modal-background`) can scroll while the window does not, so distance to the viewport is measured with element boxes.
- The home feed mixes in novels (`/novel/show.php?id=`). Ads were only in the header.

**Artwork page (touch app).**

- Main image: `.work-main-image img.work-thumb[data-tx]` (`img-master/…_p0_master1200.jpg`). A work of several pages has `.work-main-image.isManga`, a counter `.page-count` ("1/4") and a "See all" button.
- After "See all": `.manga-pages > .manga-page > a > img`, one per page; pages not yet shown start as `c/100x100/…` placeholders. The main picture and its counter are gone; the pages take their place above the row of reactions, which stays.
- A ugoira's image has no page number (`<id>_master1200.jpg`), with `.illust-details-ugoira-container > canvas` over it; in lists it carries `.ugoira-play-icon`.
- Reactions row: `.work-interactions` with `.work-interactions-like` and `.works-bookmark-button`.
- Two viewers, opened by the address's fragment and closed by dropping it: `#manga` (vertical, `img.page` per page) and `#big_<page>` (zoom, `.illust-details-big img.scaled-image`). Both end up showing the **original** file (`img-original/…_p<N>.<ext>`).
- Nothing is fixed to the screen: the 48px header scrolls away and there is no bottom navigation. On the Next.js home a 48px tab row is sticky below the header.
- Themes: dark is `rgb(31, 31, 31)` on `body`; light is white.

Not seen yet: muted or hidden works.

### Danbooru behaviour the script relies on

Checked in the Danbooru source (`danbooru/danbooru` at `bbd9f40`, 2026-11-11) and, where marked, against the live site on 2026-11-30 while logged out.

| Fact | Where |
| :--- | :--- |
| `pixiv:<id>,<id>,…` finds posts by artwork ID. Neither it nor `status:` counts against the search-term limit (2 logged out, 3 for a Member), so one request can ask for many artworks. Live: 147 IDs at once | `app/logical/post_query.rb` (`UNLIMITED_METATAGS`), `app/models/user.rb` (`tag_query_limit`) |
| A list of more than 1,000 items matches nothing, without an error. Live: the address gets too long first (414 at about 1,000 IDs) | `app/logical/range_parser.rb` (`MAX_ITEMS`), `app/logical/concerns/searchable.rb` (`attribute_matches`) |
| At most 200 posts per page; `page=b<post id>` gives the next page below that post | `app/logical/post_sets/post.rb` (`MAX_PER_PAGE`), `app/logical/pagination_extension.rb` |
| `only=id,pixiv_id,source,is_deleted,is_banned,tag_string_meta` works, and `has_bad_revision` is a meta tag, so it is in `tag_string_meta`. Live: 39.6 KB became 14.6 KB for 48 artworks against asking for `tag_string` | live |
| `has_bad_revision` marks a post whose source has since been revised for the worse (cropped, censored, watermarked, …), a revision that "should not be uploaded". The narrower `has_*_revision` tags all imply it (`has_adversarial_noise_revision` through `has_artifacted_revision`), so reading it alone is enough. Live: no post with a narrower tag lacks it | wiki `has_bad_revision`, tag implications, live |
| A post has a `pixiv_id` when its source is any pixiv address, an artwork page included, so a post found may carry no page number or date | `app/models/post.rb` (`parse_pixiv_id`), `app/logical/source/url/pixiv.rb` |
| A post uploaded from pixiv has the original image as its source (`…/img-original/img/<date>/<id>_p<N>.<ext>`): page and revision can be read per post. Live: 197 of the 200 newest pixiv posts, the other 3 ugoira archives | `app/models/upload_media_asset.rb` (`canonical_url`) |
| `posts?tags=pixiv:<id> status:any` lists every post of an artwork, deleted and banned ones too | `app/models/post.rb` (`status_matches`) |
| `uploads/new?url=<address>&ref=<referrer>` starts an upload. Given a sample image address with a date and a page number, Danbooru finds the original itself (jpg, png, gif in turn). Given an artwork address it takes every page, and marks the pages already posted | `app/controllers/uploads_controller.rb`, `app/logical/source/extractor/pixiv.rb` (`image_urls`), `app/logical/source/url/pixiv.rb` (`candidate_full_image_urls`), `app/views/upload_media_assets/_preview.html.erb` |
| A ugoira's sample image address uploads its first frame as a still. A ugoira must be uploaded by its artwork address | `app/logical/source/url/pixiv.rb` (`ugoira_frame_url?`) |
| Reading `posts.json` is not rate limited by Danbooru itself (only the Atom format is); Cloudflare sits in front | `app/policies/application_policy.rb`, `app/policies/post_policy.rb` |
| A search without an order is sorted by post ID, newest first, so `page=b<id>` neither skips nor repeats a post | `app/logical/post_query_builder.rb` (`posts`), `app/models/post.rb` (`order_matches`) |
| Posts the account may not see (banned, restricted) are still listed by `posts.json`, with their source and `pixiv_id`; only the MD5 and file addresses are left out | `app/policies/post_policy.rb` (`api_attributes`) |
| Too many search terms: HTTP 422 with `{"success": false, "error": "PostQuery::TagLimitError", …}` | `app/controllers/application_controller.rb`, live |
| Safe mode adds `rating:g` to every search. `/profile.json` answers when logged out too (`id: null`) | `app/logical/post_query.rb` (`implicit_metatags`), `app/controllers/users_controller.rb` |
| A request is in safe mode when the account's `enable_safe_mode` is on, or on a safe-mode host or with `safe_mode=1`; the script uses neither of the last two. `/profile.json` gives the asking account's own settings, `enable_safe_mode` among them. Live: with `only=id,enable_safe_mode` the setting is left out, so the whole profile is read (about 1.5 KB) | `app/logical/session_loader.rb` (`set_safe_mode`), `app/policies/user_policy.rb` (`api_attributes`), live |
| `/login` and `/settings` are the login page and the account's settings | `config/routes.rb` |
