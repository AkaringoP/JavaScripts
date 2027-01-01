# Pixiv Danbooru Search and Upload

A userscript for [pixiv](https://www.pixiv.net), on a phone and on a desktop, that tells you, for every artwork, whether it is already on [Danbooru](https://danbooru.donmai.us), lets you start an upload with one tap or click, and tells you on Danbooru's upload page when someone else posts the picture first. It was built for a phone held in one hand (Firefox for Android + Tampermonkey) and is the pixiv counterpart of [X (Twitter) Danbooru Search and Upload](../XSearchAndUpload). Since 2.0.0 it also runs on desktop pixiv, where it takes the place of *Pixiv Image Searches and Stuff (Mod)*: see [On a desktop](#on-a-desktop).

[**Click here to install (v2.0.0)**](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/PixivSearchAndUpload/PixivSearchAndUpload.user.js) — requires [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).

Everything below is checked in a browser harness built from pixiv's real markup, and was tried on a phone (Firefox for Android) before 1.0.0. The desktop pages (2.0.0) were built and checked from a capture of desktop pixiv; a first look on a real desktop (2026-12-11) is 2.0.1 to 2.0.5, which show their lines on every kind of list there; the rest of that check is still open. What was not seen on a real device is listed under [Open items](#open-items).

## Quick start

1. Install the script in the browser, on the phone or on the desktop, and open pixiv.
2. Log in to Danbooru in the same browser. Lookups work logged out too; uploads need an account, and the script tells you when you are logged out.
3. Where this script runs, the two Mods are not needed for pixiv any more:
   - *Pixiv Image Searches and Stuff (Mod)* does the same lookups, and both would mark the same thumbnails. Switch it off in that browser.
   - *Upload To Danbooru (Mod)*: this script has the upload buttons, and on Danbooru's upload page the notice when an upload is sniped. Add `*://www.pixiv.net/*` to its user excludes in the manager, and keep it for the other sites you use it on. Where both run, this script hides the Mod's buttons and its notice, so nothing shows twice.
   - To keep the Mods on a desktop instead, switch `PC pages` off in this script's menu there: then it does nothing on that desktop.
4. Scroll. On a phone a thin strip appears along the bottom edge of each thumbnail, and a small Danbooru button in its top-left corner. On a desktop the button is the same and a line of words under the picture takes the strip's place.

The sections that follow describe the phone. [On a desktop](#on-a-desktop) says what is different there.

## The status bar

The bar is a thin strip along the bottom edge of a thumbnail, the thumbnail's whole width, so that it hides as little of the picture as it can. Each state has its own shape as well as its own colour, so it reads in bright light and without colour vision.

| Bar | Meaning |
| :--- | :--- |
| Solid green | On Danbooru: every page of the version shown has a post |
| Green stripes | Some pages are on Danbooru |
| Amber double line | Revised: Danbooru has only an older version of the artwork |
| Red outline | Not on Danbooru |
| Blue dashes | The lookup failed |
| Thin grey line | Checking |

On a thumbnail the bar only shows the state: a tap goes to the artwork, as it does without the script. The details are on the artwork page (below), and the menu has a legend.

The script finds posts by the artwork's pixiv ID: a work counts as posted when a Danbooru post names it as its source. A few consequences:

- A picture uploaded from another site (X, Fanbox, …) shows as *not on Danbooru*. Danbooru's own duplicate check on the upload page still catches identical files.
- **Versions.** An artist can replace the pictures of an artwork. The script compares the date in the picture's address with the date in each post's source. When Danbooru has only an older version, the bar is amber: the new one may be worth uploading. The exception is a post tagged `has_bad_revision`, which says the newer version is the worse one; then the bar is green.
- Deleted and banned posts count as posted.

A work shown as *not on Danbooru*, *partly posted* or *revised* is looked up again when its thumbnail comes back onto a page more than 10 minutes later, in case someone has posted it since.

Bars are drawn, and artworks looked up, five screens ahead of where you are. The rest of a long list waits until you scroll near it.

## On an artwork page

- **The summary bar** sits above the row with the like and bookmark buttons. A work of up to 8 pages has one segment per page; a longer work, a single picture and a ugoira have one. Tap a segment to read it for a moment: `Page 2 is not on Danbooru (other pages are)`, `12 of 80 pages on Danbooru`, `On Danbooru, but an older version (2020-05-05)`, `Lookup failed: Danbooru did not answer in time`.
- **The upload button on the picture** uploads the whole work, every page of it, until "See all" is tapped. Its green ring means every page is on Danbooru.
- **After "See all"**, every page has a bar of its own, judged for that page alone, and its own upload button, which uploads that page.
- **The artist's other works** under the picture list the work you are looking at as well. Its thumbnail there has a bar and an upload button like the rest; the button uploads the whole work.

## In pixiv's viewers

Tap the picture of an artwork and pixiv shows it full screen.

- **One picture, to zoom** (a work of one page, or a page after "See all"). A round button sits in the bottom-left corner of the screen, above pixiv's zoom controls. It stands for the picture you are looking at: its ring shows that picture's state, and a tap opens its post, uploads that picture, or tries again after a failed lookup. While the picture is checked it does nothing.
- **The pages one under the other** (a work of several pages). Every page has an upload button in its top-left corner, and the button's ring shows that page's state, in the colours and shapes of the round button: solid green, dashed green, amber double, red, blue dots, thin grey.

## The upload button

The button in the top-left corner of a picture opens Danbooru's upload page in a new tab.

- On a list it uploads the **whole work**: Danbooru's upload page takes every page and marks the ones already posted.
- On an artwork page, on the picture shown before "See all", it uploads the **whole work** too. After "See all", on each page, and in pixiv's viewers it uploads **that page**, with the artwork as its referrer. A ugoira is always uploaded as a whole work.
- It gets a green ring once what it uploads is known to be on Danbooru.
- A second tap within 1.5 seconds is ignored, so a double tap does not open two tabs.
- A long press offers the browser's link menu.
- It covers pixiv's R-18 badge or ranking number in that corner. The buttons on lists can be switched off in the menu; those on an artwork page stay.

## While you upload

On Danbooru's upload page the script keeps asking while the tab is shown (every 2 seconds at first, less often the longer the form stays open, and less often while Danbooru refuses), whether the picture you are about to post has become a post. If someone else posts it while your form is open, a message with a red edge says **Sniped just now: post #…** and stays until you tap it, which opens that post, or send it away with its cross.

- Nothing is said of a picture that was posted before you opened the form (Danbooru's page says that itself), nor of the post you make.
- A file whose pixels are exactly those of a post already (Danbooru's **Pixel-Perfect Duplicate**) cannot be posted: the script switches the Post button off and says so above Danbooru's badge, which leads to the post.
- Only for uploads from pixiv.

## After you upload

Come back to the pixiv tab and the work is looked up again by itself: at once, then 5, 20 and 60 seconds later while the post is not there yet. The bar and the buttons keep their old state and pulse while this runs. A work stays watched until a post shows up, for up to 30 minutes and 12 lookups, in every pixiv tab.

**Like** on an artwork page also looks that work up again. This can be turned off in the menu.

**Results are kept for half an hour** and shared between pixiv tabs, so a work opened in a new tab or a page loaded again shows them at once. Danbooru is asked again right away for every work that was not wholly posted, so loading a page again shows what was posted since; only for works found is nothing asked. The results are kept in the userscript manager's storage on this device, as a list of the pixiv works that were on screen and their posts; nothing of it is sent anywhere.

## On a desktop

Since 2.0.0 the script runs on desktop pixiv as it is installed. The lookups, the judgement of each state, the upload addresses and the notice on Danbooru's upload page are the phone's. What differs is where things are shown and what a mouse and a keyboard do. To stop it on a desktop, switch `PC pages` off in the menu: it then leaves the page alone.

**A line of words under each thumbnail**, where *Pixiv Image Searches and Stuff* put its own, instead of the phone's strip. Its colour is the state's, on black.

| Line | Meaning |
| :--- | :--- |
| `post #123` | On Danbooru, in that one post |
| `(3 sources)` | On Danbooru, in that many posts |
| `… · 2/5` | 2 of the work's 5 pages are on Danbooru (`… · some pages` on a page whose posts name no page) |
| `… · older` | Danbooru has only an older version of the artwork |
| `(no sources)` | Not on Danbooru |
| `(error)` | The lookup failed |
| `Searching...` | Checking |

- **A click** on a line opens its post, or a search of the work's posts when there are several; on `(error)` it looks the work up again. A middle click, or a click with Ctrl or Command, opens the tab behind. A line of a work that is not on Danbooru does nothing: the upload button is for that.
- **A hover** of half a second on a line shows a tip (a pointer only passing over shows none): the state in words, then each post with its page, rating and score (up to five; click a `post #` to open that post), and two links for the picture, **IQDB** (Danbooru's search by look, which needs an account) and **SauceNAO**. SauceNAO is another site: it gets the picture's address only when you click the link.
- The line sits between the picture and its title, and pushes what is under the picture down by its height (16px), as the line of Pixiv Image Searches and Stuff did. On a feed card of the home page it lies over the picture's bottom edge.

**On an artwork page** each picture has its line right under it, as wide as the picture, and its upload button in its top-left corner. While one picture of a work of several pages is shown, its button uploads the whole work and it has no line: pixiv's "show all" button lies over that place, and the summary bar under it tells each page's state. Once the pages are shown, each has its line and its button, and the button uploads that page's original. The summary bar sits between the pictures and the row of reactions, as on a phone, and a segment reads itself out while the mouse rests on it (half a second), or for a moment on a click. Click a picture to open pixiv's viewer: there every page has an upload button whose ring shows that page's state.

**The upload button** is 32px. Under the mouse the pointer becomes a hand and the button grows a little and darkens; it gives way while pressed. A click opens the upload in front; a middle click, or one with Ctrl or Command, opens it behind, so several can be queued. Tab reaches the buttons and Enter uploads. The browser's menu on a button (right click) offers the link as usual.

**After you upload**, the work is looked up again when you come back to the tab, as on a phone. A desktop often leaves the pixiv tab shown while the upload is done in another window: the window getting the focus back, or the mouse coming back over the page, looks the watched uploads up again too, at most once every 15 seconds.

**Not on a desktop:** Like does not look the work up again there.

## Menu commands

Open your userscript manager's menu on pixiv:

| Command | What it does |
| :--- | :--- |
| `Danbooru: <host>` | Use another Danbooru. Enter its address; the page reloads after a change |
| `Legend` | Shows the meaning of the six bar states and of the buttons; on a desktop, of the six lines, and what a click and a hover do. A click on it or beside it, or Escape, closes it; it scrolls on a screen too low for it |
| `Upload buttons on lists: on / off` | Turns the buttons on list thumbnails on or off. Applies at once |
| `Like looks the work up again: on / off` | Turns the Like trigger on or off. Applies at once. On a phone only: a desktop's like is not watched |
| `PC pages: on / off` | On a desktop only. On as installed (since 2.0.0). Switched off, the script does nothing on that desktop, and this is its one entry there: for a desktop that keeps the two Mods. The page reloads after a change |

## Messages

Three messages may come up at the bottom of the screen, each at most once per tab; the first two at most once in 5 minutes, however many pixiv tabs you open. A tap opens the page that fixes it.

- **Not logged in to Danbooru: uploads need an account.** Tap it to log in. If you *are* logged in and still see it, your browser is not sending Danbooru's cookie with the script's requests; lookups still work.
- **Danbooru's safe mode is on: works not rated General show as missing.** This comes from your account's settings; tap it to open them.
- **Danbooru blocked the lookups.** Usually a browser check on Danbooru's side. Tap it to open Danbooru, pass the check, and come back to pixiv.

A message that comes up while the pixiv tab is in the background waits until you look at the tab. Unlike on X, your account's level makes no difference to the lookups: a search by pixiv ID is not counted against Danbooru's search-term limit.

## What is not covered

- On a desktop, the Like trigger, and anything at all once `PC pages` is switched off.
- Novels, FANBOX, pixiv Sketch and pixivコミック.
- Userscript managers that only provide the promise-style `GM.*` API (Userscripts for Safari on iOS, Greasemonkey 4).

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
| `PixivSearchAndUpload.user.js` | The built userscript. Never edited by hand; rebuilt and committed with every change to `src/`. On `main` it is the release, the file the Install link names; on a branch its raw address installs the build in progress |
| `vite.config.ts` | The build, and the userscript's header. `@grant` lines come from the `GM_*` imports in `src/`, `@version` from `package.json` |
| `src/gate.ts` | Whether the script runs in this browser: a phone, or a desktop with `PC pages` on |
| `src/pixiv-url.ts` | Reads pixiv image and page addresses with Danbooru's rules: artwork, page, revision date, ugoira |
| `src/lookup/` | Looks artworks up on Danbooru: the queue (`lookup.ts`), the answers every tab shares (`shared.ts`), reading answers (`response.ts`), requests through the manager (`gm-fetch.ts`, `manager-xhr.ts`) |
| `src/scan/` | Finds the thumbnails in the page and the pages after "See all" (`scanner.ts`, `tile.ts`), the artwork page's summary (`work.ts`), the pictures in pixiv's two viewers (`viewer.ts`) and the desktop's artwork page and viewer (`pc-work.ts`), and measures how far they are from the screen (`geometry.ts`) |
| `src/judge.ts` | Decides what a thumbnail shows from what the lookup knows |
| `src/upload.ts` | The addresses that start an upload or open a post, and what the round button does |
| `src/snipe.ts`, `src/upload-page.ts` | On Danbooru's upload page: reading the form, the block of a pixel-perfect duplicate, and the watch that tells when someone else posts the file first |
| `src/recheck.ts` | The uploads watched, and when they and old answers are looked up again |
| `src/account.ts` | The check of the account asking Danbooru: logged in, safe mode |
| `src/settings.ts`, `src/menu.ts` | The settings kept in the manager's storage, and the menu that changes them |
| `src/paint/` | The bars (`bar.ts`), the desktop's lines of words (`line.ts`) and their tip (`hover.ts`), the buttons (`button.ts`), what keeps both to an artwork page's pictures (`picture.ts`), the toasts (`toast.ts`), the tips (`tip.ts`), the legend (`legend.ts`), their colours (`palette.ts`) and the one style sheet (`style.ts`) |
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

- A **thumbnail** is a link to an artwork's page (`/artworks/<id>`) that holds a picture of that artwork, or a placeholder for one (an `img` with a `data:` address, or the Next.js app's `figure`). The ID comes from the link, never from an image file name, which may be a user's. A link to the artwork the page itself shows is a thumbnail like any other (the artist's other works, under the picture, list the work itself), except on the main picture and in the list of pages, which the artwork page reads its own way (below). Links without a picture (titles) and links whose only picture is not an artwork (profile images) are not thumbnails.
- Its **cell**, where its state is shown, is of the positioned elements from the picture up to the link's parent the outermost one that covers the picture exactly. It is the same element whether the picture or its placeholder is in place.
- A link's **signature** (the page's artwork, the link's address, its pictures' addresses, its placeholders) tells when a reused element shows another artwork or its picture arrived: then it is read again. A picture of another artwork in a link is what a reused element shows for a moment; the thumbnail is kept, without that picture's page and date, until the picture follows.
- A scan runs at start, when elements are added or removed (not the script's own coming), when `src`, `href`, `data-tx` or `data-ga4-entity-id` change, and every 2 s while the tab is shown, for what no change of those kinds tells (a section shown by a class, the address changing first). A link is read once; it is read again when something inside it changed, when it comes back into the page, or when the page moves to another artwork. A scan with nothing new is one query for the links and a look at each thumbnail known.
- A thumbnail read **waits** until it is within one screen height of the screen, sideways as well (carousels). Then it is handed on together with every waiting thumbnail within five screen heights: they are looked up and drawn on, and not measured again. A waiting thumbnail's place on the page is measured once; while the page scrolls (looked at every 150 ms) only the nearest is measured, and all of them again if it is not where it was, or if something inside the page scrolled.
- A thumbnail handed on is looked up at once, and drawn on at once when it is close: on the screen or within half a screen of it (`CLOSE_VIEWPORTS`). One farther off is drawn on when its answer is there, bar and button together, so the page changes once for it and not once for "checking" and once more for the answer. If the answer is late, it is drawn on as checking once it comes close (looked at while the page scrolls, every 150 ms, and after every scan); a failed lookup is an answer too. This is for list thumbnails: the pictures of the artwork a page shows are few and are drawn on at once. A work answered before (kept from an earlier visit, or looked up again) is drawn on at once with what is known.
- Five screens at a go, because every change to a list costs the browser a pass over the whole page (see "What it costs").
- The cell's page badge gives the work's page count: a number alone ("4"), or none for one page. A counter ("2 /3", "1/4"; the Next.js home shows a work's pages in a row this way) makes the thumbnail stand for that one page.
- Each cell carries `data-pdsu-artwork` from when it is read; its bar and button come when it is handed on.

On an artwork page (touch app), `src/scan/work.ts` and `tile.ts`:

- The **summary** is keyed on the details view's row of reactions (`.illust-details-view .work-interactions`) and goes just above the part of the view that holds it. Its artwork is the address's; it shows only once the main picture's `data-tx`, or after "See all" every page's link, names that artwork, so it goes away while the touch app moves between artworks (the address changes first) and on leaving the page. Its page count is the counter on the main picture ("1/4"), or the number of pages listed after "See all", which removes the counter; one without a counter has one page. The version is the date in the main picture's or the pages' addresses.
- The **zoom viewer** (`.illust-details-big`, the address's fragment `#big_<page>`) takes the place of the details view, so the summary goes while it is open. Its picture (`img.scaled-image`, by the address of the original) is what the round button stands for; like the summary it is at no distance, wherever its element lies in the page. It stands for its page of the work, or for the whole work when the work has one page. The viewer does not say how many there are: the scanner remembers what the last summary read said.
- A **page of the vertical viewer** (`#manga-viewer .page-container`) holds that page's sample and, once loaded, its original; the first picture in the box that names the artwork is the one uploaded. It gets an upload button and no bar. Its box is made a positioned one when it is not (the capture recorded no styles there).
- A **page** is a link to the artwork shown inside `.manga-page`, the list "See all" shows. Its page and version come from its picture's address, which is a small picture of the same page (`c/100x100/…_p2_…`) until the page comes near. The picture is the image in the link that names a page of the artwork, not the link's first image: Upload To Danbooru puts its button, with an image of its icon, first in each link (seen on the phone, 1.0.2). Links inside that list to another artwork (the list of the artwork left behind) are nothing. A thumbnail of the artwork shown elsewhere (the artist's other works list it too) is a thumbnail like the others, with a bar and a button for the whole work.

### How a lookup works

`src/lookup/lookup.ts`.

1. Artworks wanted are queued. One request asks for up to 100 of them: `GET /posts.json?limit=200&only=id,pixiv_id,source,is_deleted,is_banned,tag_string_meta&tags=status:any pixiv:<id>,<id>,…`. The posts are filed under their artworks by `pixiv_id`, and each post's page and revision date are read from its source with Danbooru's own rules (`src/pixiv-url.ts`).
2. A full page (200 posts) is followed by the next one, `page=b<lowest post ID>`. At most ten pages are read for a batch. If they are not enough, the artworks with posts are answered but marked incomplete, and the others are asked for again in batches of ten; one that such a small batch cannot finish either fails as `too-many-posts`.
3. What is wanted is asked for at once, together with all that was wanted in the same turn: the scanner hands a burst of thumbnails on in one go, and Danbooru answers in about 0.2 s whether the request names 1 artwork or 100 (live, 2026-12-25, logged out, 24 requests: 0.14 to 0.26 s up to 100 artworks of which a fifth are posted, 0.31 to 0.47 s when all 100 are; 0.2 to 4 KB compressed), so waiting to gather more cost more than it saved (until 2.1.0 every request waited 250 ms first). What is wanted while a request is out goes with the next one, as soon as the answer is in; what is wanted within 250 ms of the last request (`FLUSH_GAP_MS`) waits for that time to pass, so a page that fills one thumbnail at a time does not get a request for each.
4. One request at a time, for the artworks nearest the viewport first, and only for those within five screen heights of it; farther ones wait for a scroll, or for a new thumbnail of them in range (an artwork page lists its pages above its summary). Nothing is sent from a hidden tab or while offline, and no timer runs while nothing is due.
5. Answers are written into the entries taken when the request went out, so an artwork forgotten meanwhile is not touched.
6. At most 2,400 artworks are remembered. Past that, the ones asked for longest ago that the page no longer shows are forgotten; they are looked up again if they come back.
7. Every whole answer of Danbooru is also kept for the other tabs and for a reload (`src/lookup/shared.ts`, `answers` in the manager's storage): an artwork wanted for the first time in a tab takes the answer kept for it, with the time Danbooru gave it, and is not asked for if it was found. Answers are kept for 30 minutes (`SHARED_MAX_AGE_MS`), the 500 latest (`SHARED_MAX_ENTRIES`), for the Danbooru set only. A tab reads what is kept when it starts and when it is returned to; it writes its own answers together 2 s after the first of them (`SHARED_WRITE_DELAY_MS`), and at once when it is hidden or left, added to what the other tabs wrote meanwhile. A "missing", "partly posted" or "revised" answer taken over is shown at once, pulsing, and looked up again however new it is (`Entry.remembered`, `isStale`): 2.2.0 did so only past 10 minutes, and a work looked up between the posts of its pages kept saying 1/3 over several reloads (2026-12-26). Off the screen such a thumbnail waits for the new answer like one never answered, so nothing pulses there. A lookup again (an upload watched, the round button) always asks Danbooru. Failures and answers that are not whole are not kept.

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

`src/judge.ts` decides, `src/paint/` draws. Every state has a shape of its own as well as a colour, so a bar reads without colour too. A bar over a picture is a strip along the bottom edge of the cell, its whole width: 4px of state on a band of black at 80% (75% before 2.0.5), 6px in all, under a hairline of light. It is as little of the picture as the 4px line the script before this one drew there, and the shapes are kept at that height (the double line 1px each, the outline 1px). It takes no taps: they reach the thumbnail, and pixiv's bookmark button, whose lower edge it runs under. Each colour stands out from the band by at least 3:1 over a white picture and over a black one (`test/unit/palette.test.ts`). A desktop's line of words lies on plain black (`LINE_BAND`) instead, as its words need 4.5:1, which the band over a white page gave red only 3.2:1 of. The words go in the bar's `aria-label`; a phone shows no tooltips, so explaining the states on screen comes with the legend.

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
- The page is written to only when what a bar shows changes, or when the page removed the bar; a bar that changes is updated in place. The style is added with the first bar. A link that stops being a thumbnail (it comes to point somewhere else) loses its bar.
- **No pulse on pictures.** A bar over a picture shows Checking still. A pulse started on each thumbnail that came near was the largest single cost of the script on a scrolling list (see "What it costs"). The summary and the fixed button pulse, and an answer looked up again pulses everywhere.
- **Artwork page.** The summary has a segment for each page of a work of up to 8 pages, each judged like a page of its own, and one segment for a longer work ("12 of 80 pages on Danbooru"), a single page or a ugoira. Its words are those of the whole work. A page after "See all" is judged alone: Missing when only other pages are posted. The summary is not over a picture: it keeps the full band, 6px of state and 12px in all, inset 12px like the row below it.

### Buttons

`src/paint/button.ts`, `src/upload.ts`.

- **Upload button.** In the top-left corner of every picture: list thumbnails, an artwork page's main picture, its pages after "See all", and the pages of the vertical viewer. It is 40px to tap and covers pixiv's R-18 badge or rank there (the other corners hold the page count and the bookmark button). It has a green ring when what it uploads is on Danbooru: the work for a thumbnail and for an artwork page's main picture, its page for a picture of one page. Each page after "See all" is drawn in its own box (`.manga-page`), which holds the one page, rather than in a box matched to the picture's size. On a page of the vertical viewer, which has no bar, the ring shows the page's state instead, by shape as well as colour like the round button's (solid, dashed, double, red, dotted, thin), drawn inside the button's 26px; the button's words say it too.
- **What it uploads.** A picture whose address names its page and revision date uploads that page (`uploads/new?url=<picture>&ref=<artwork page>`); Danbooru finds the original from any size, the 100px placeholder of a page not shown yet included. A page after "See all" is uploaded by the original the touch app gives beside its picture (`data-big`, `img-original/…_p<page>.<ext>`), when it names the same artwork, page and revision: Danbooru takes an original as it is and need not try its extensions one by one. Anything else uploads the whole work (`uploads/new?url=<artwork page>`): a list thumbnail, the main picture of a work of several pages (until "See all", the one button for the work), a ugoira, a placeholder, an old address without a date.
- **The upload goes through Danbooru's own page, not sent from pixiv.** A measuring build (2026-12-18, `c629088`, reverted after) timed uploads from the tap to Danbooru's form. Sending the upload from pixiv would save only the time Danbooru's page takes to load and send it: 0.6 s on average on a phone (5 uploads, 2.5 to 8.3 s in all) and on a desktop (10 uploads, 2.1 to 7.6 s, 4.9 s on average). Most of the wait is Danbooru fetching and reading the file from pixiv (0.7 to 6.0 s), the same either way. It was not taken: it needs Danbooru's form token and a new way to upload, for about a tenth of the wait.
- **Round button.** In the zoom viewer only, in the bottom-left corner of the screen, 48px, lifted to 12px above the viewer's controls (`.zoom-controls`, which lie along the bottom; their place is read when the button is drawn and at every scan). It stands for the picture viewed. Its ring shows that picture's state, by shape as well as colour (solid, dashed, double, red, dotted, thin and pulsing). A tap opens the post judged for its page, or for a work of one page its post (a search for `pixiv:<id> status:any` when there are several); uploads that picture, by the original's address, when it is missing, partly posted or revised; looks it up again after a failure (lifting a pause); and does nothing while it is checked. It follows the viewer from picture to picture and goes when the viewer closes. An artwork page has none: its summary shows the state, and each picture has its upload button.
- **Taps.** A tap opens a new tab in front through the manager (`GM_openInTab`) and goes no further: not to pixiv's link behind the button, nor to the button's own. A second tap within 1.5 s does nothing.
- **Links.** The round button is a real link. An upload button becomes one when a finger comes down on it (`pointerdown`), in time for a long press to offer the browser's link menu; until then it has no address. Chromium follows every link of a page across the screen while the page scrolls, so 1,500 buttons that are links cost a list as much again as pixiv's own 1,500 links (see "What it costs").
- **Upload To Danbooru.** While this script runs, the buttons of Upload To Danbooru (`.ex-utb-upload-button`) are hidden: this script has its own on the same pictures. On a desktop with `PC pages` switched off they stay.

### Looking up again

`src/recheck.ts`, with `Lookup.refresh` in `src/lookup/lookup.ts`.

- **Uploads.** An artwork opened for upload with any of the script's buttons is watched. The list is kept in the manager's storage (`GM_setValue`, key `watch`), so every pixiv tab looks up the uploads of all, and it outlives a tab the browser threw away.
- **On a return.** When the tab is shown again, every watched artwork shown in the page is looked up again at once, then 5, 20 and 60 s later while the tab stays shown. An upload stops being watched once it has more posts than when it was opened, after 30 minutes, or after 12 lookups; a pass that could not look it up (not shown, or being looked up) does not count. Nothing is sent from a hidden tab. The same return told twice within half a second (a page from the browser's cache fires `pageshow` and `visibilitychange`) starts one ladder.
- **A return on a desktop that left the tab shown** (with `PC pages` on): the window getting the focus back, or the mouse coming back over the page, looks the watched uploads up once, with no ladder, unless a return or such a glance did in the last 15 s; one while nothing is watched does not count (the page coming up is a return too). Such glances start up to 12 lookups for an upload, counted apart from a return's 12, and end no watch: an upload opened behind is often posted long after, and found by the return then. The focus also lifts a pause and tries failed lookups again, at most once per 15 s.
- **While it is looked up.** The bar, the buttons and the round button keep the last answer and pulse (still, at 60%, with reduced motion). When the answer comes, all of them change together. A lookup again that fails turns the round button into a retry, without an address.
- **A like.** A tap on the artwork page's like button looks that work up again. Other buttons of the row do nothing.
- **Old answers.** A thumbnail shown again (new elements, as on a return to a list) whose work was answered missing, partly posted or revised more than 10 minutes ago is looked up again. A work found is not, nor one that failed: failures have their own retries.

### The account and messages

`src/account.ts`, `src/paint/toast.ts`.

- **The account.** `/profile.json` tells whether the requests are logged in (`id` is null when not) and whether the account's safe mode is on (`enable_safe_mode`). The check starts once the page shows its first artwork, and runs again when the tab is shown if the last one is older than 10 minutes, or 5 minutes when it found a problem; one at a time, never from a hidden tab or offline.
- **Shared.** A check is stored in the manager's storage (key `account`: the Danbooru, when, and the two answers; nothing that names the account). A tab takes over a check another tab made in the last 10 minutes if it found nothing wrong, and in the last 5 minutes if it found a problem (shorter, as the user may fix it in another tab), without a toast: the tab that made it told. So a problem costs one request and one toast every 5 minutes at most, however many tabs are opened.
- **Toasts.** Three, each at most once per tab, and the account's at most once in 5 minutes across tabs: logged out ("uploads need an account", taps to the login page), safe mode ("works not rated General show as missing", taps to the settings) and a block ("open Danbooru once", taps to Danbooru; raised by a lookup that failed as blocked). One at a time, 8 s each, at the bottom centre, 72px up. One that comes while the tab is hidden waits for the return. A tap opens its page in a new tab and takes it away.

### Menu, legend and tips

`src/menu.ts`, `src/settings.ts`, `src/paint/legend.ts`, `src/paint/tip.ts`.

| Entry | Does |
| :--- | :--- |
| `Danbooru: <host>` | Asks for the Danbooru to use (`prompt`: the manager's menu has no text field). `https://` is added when left out; the query and fragment are dropped. Stored (key `danbooru`), then the page reloads to use it. Anything but an https address of a named host is refused (plain http only for `localhost`: it would send Danbooru's cookie in the clear), and a toast says how to write it. Default `https://danbooru.donmai.us/`. A host outside `donmai.us` is not in `@connect`: depending on the manager, it asks the user first or refuses the requests |
| `Legend` | A panel over the page: each state drawn with the bars' own style and its meaning, and what the buttons do. A tap on it or beside it closes it; one beside it goes no further. At most the screen's height less 32px, and scrolls within (a phone held sideways is 378px high) |
| `Upload buttons on lists: on/off` | The list thumbnails' upload buttons. Applies at once, keeps the artwork page's buttons, is stored (`listButtons`) and confirmed by a toast; the entry is relabelled in place |
| `Like looks the work up again: on/off` | The like recheck. The same way (`likeRechecks`) |

- **Tips.** The artwork page's summary is the one bar that takes taps. A tap on a segment shows its words just above it (below when there is no room), inside the screen, for 2.5 s; a tap again starts them over; a scroll or a touch elsewhere takes the tip away. On a desktop a mouse that rests on a segment for 500 ms gets its tip for as long as it stays (`pointerover` and `pointerout` of a mouse; a touch is left to the tap), and a segment shows a hand where the pointer is fine and can hover. A segment is 6px high but takes taps from 12px above to 6px below.

### On a desktop

`src/gate.ts`, `src/scan/pc-work.ts`, `src/paint/line.ts`, `src/paint/hover.ts`; the markup is under "pixiv's desktop markup". The lookup, the judgement, the upload addresses, the watch list and the account check are the phone's. What a desktop adds is gathered in a few places: the gate, the readers of the desktop artwork page, the lines in place of the strip, and what a mouse and a keyboard do.

- **List thumbnails** are found by the same rule as a phone's (a link to an artwork that holds its picture or a `figure`), with no table of pages: the following feed, tag search, a user's works, bookmarks, the home grid and the lists under an artwork all come out with the cell `div.sc-aa16d79e-0`. A ranking's link is the picture's box and nothing more, and its page badge lies next to the link: `readPageInfo` reads beside a cell only when the cell is its link. Beside a touch-app cell lies the rank, a number alone, which is why it reads beside no other cell (1.7.1).
- **The line** (`Lines`) takes the strip's place on thumbnails, on the artwork page's pictures and on the pages once they are shown. Its words are `lineOf`'s; it counts the posts `postsCounted` gives (a page's own, or those that name no page when none names it, as the page's judgement does). Where it goes is `placeOf`'s, and it never hangs out of a cell: pixiv's thumbnail keeps its cell alone in a box of the cell's size that cuts off what goes past it (`div.sc-6e4417e3-3`, `overflow: hidden`), so a line hung under the picture is not seen (2.0.0 did that; the capture it was built from had the margin of Pixiv Image Searches and Stuff under every cell, which looked like room). The line goes in the flow, and pushes what follows down by its 16px: after the cell when the cell itself cuts off (the home grid) and for a picture of the artwork page; after the box around the cell when the cell is alone in a box that cuts off (every list of the standard thumbnail: the feeds, tag search, and on an artwork page the works before and after, the artist's strip, the related works); after the row when the cell lies in a row beside things that are no links (the ranking's page count and bookmark button). It lies inside the cell, over the picture's bottom edge, when the cell is inside its link in a box that cuts off (a feed card of the home page, in a row that scrolls sideways), or in a row of several links. `placeOf` reads styles only (`overflow`, `display`), no boxes. In a list the line has no `z-index`: it lies outside the cell, so until 2.2.2 its 5 put it over pixiv's own panels ("Recommended users" opened over a list, seen 2027-01-01). Under a picture of the artwork page it has 1, over the clear buttons pixiv lays on the pictures (`sc-f86547a8-0`, no `z-index`) and under the row of reactions (`sc-7e4ee3ac-0`, 1 and later in the page). Buttons and bars stay in their cell: `div.sc-aa16d79e-0` has a `z-index` of its own, and `isolation` does it for the others (home grid, ranking, artwork page) on a desktop. It is updated in place, and keeps the tile it stands for now: pixiv may reuse an element for another artwork with the same words.
- **A click on a line** is `lineAction`'s: the post, a search for `pixiv:<id> status:any`, or a retry. Like the buttons it acts on the user's own click only, stops there, and has no address of its own. **The tip** (`HoverTip`, `tipLines`, `searchLinks`) goes under the line, lined up with its left, or under its middle where the line is wider than the tip (an artwork page's, whose words are in the middle; `tipLeft`). It shows once the pointer has rested on the line for `SHOW_MS` (500 ms; a `pointerleave` before that drops it, and coming back from the tip to its line shows it again at once), stays while the pointer is on the line or on the tip, and goes when its line is gone from the page (`settle()` after every scan: an element removed under the pointer fires no `pointerleave`) or the page scrolls (`scrolled()`: the line moved away under it). Each post in it (`tipLines`) is a plain link to the post on the Danbooru set, and the searches are plain links too, which the browser opens in a new tab. The searches take the picture's sample (`master1200`) in place of a thumbnail's cut.
- **The artwork page** (`pc-work.ts`): each picture is `main figure a[href*="/img-original/"]` and its cell is that link. The link is as wide as the figure, and a picture narrower than it (a tall one: pixiv sizes pictures to the window's height) sits in its middle, so the button goes in the picture's corner, not the link's, and the line under it is as wide as the picture and lies right under it; a `ResizeObserver` on both (`paint/picture.ts`) keeps them so when the window changes. While one picture of a work of several pages is shown it stands for the whole work, and its button uploads the artwork page. It has no line then: pixiv's "show all" (`button.sc-e8a6a7d6-0`, absolute, 112px high) lies over the 112px above the row of reactions, which is where the line goes after the picture, and moves with the row; the summary says the same page by page. Once the pages are shown each stands for its page and uploads the link's original, extension and all. A ugoira is a `canvas` and uploads the whole work. The summary is keyed on `main .gtm-main-bookmark` and goes between the pictures and the row of reactions. The page count is the counter's ("1/8"), remembered for the viewer.
- **The viewer** opened by a click on a picture: each page is `a[data-page][href*="/img-original/"]`, with an upload button whose ring shows the page's state, as in the phone's vertical viewer. There is no round button on a desktop.
- **Buttons for a mouse** (`pointer: fine`): 32px, with a focus ring. Under the pointer (`hover: hover` too) the cursor is a hand and the disc darkens and grows to 1.15 times over 0.12 s; pressed (`:active`) it is 0.95 times. The cursor has to be set: the button is a link with no address until a pointer comes down on it, and the browser shows a link with no address with the plain arrow. With `prefers-reduced-motion` the size changes at once. A phone's buttons keep their look. `onTap` takes `click` and `auxclick`: a plain left click opens in front, a middle click or one with Ctrl or Command behind (`GM_openInTab` with `active: false`). Enter acts as a click does, under the same 1.5 s lock, and a key held down acts once. The browser's menu on a button sets its address and watches the work: the page cannot tell whether the menu went on to open the link, and a watch nothing comes of ends by itself.
- **Returns** are under "Looking up again". **The legend** draws the six lines and says what a click and a hover do; toasts say "Click"; the menu has no like switch, since a desktop's like is not watched.
- **Not handled:** the like trigger.

### On Danbooru's upload page

`src/snipe.ts`, `src/upload-page.ts`; the header matches `*://*.donmai.us/uploads/*` for it.

- The page is read once, when the script starts: the media asset of the form (`.upload-container[data-media-asset-id]`) and the post's source (`#post_source`). Without a form (an upload still being fetched, one of several files, another page under `/uploads/`) or with a source that is not on pixiv, the script does nothing: no request, no style, no listener.
- A pixel-perfect duplicate (`.upload-pixel-perfect-duplicate-warning`, drawn with the page as a badge and as a line under the button) is blocked and not watched: `blockUpload` disables the Post button, which stops Enter and Danbooru's Ctrl+Enter too, and puts the reason (`.pdsu-blocked`) above the badges. No request goes out. Deleted posts count as well, since Danbooru compares with every post.
- `SnipeWatch` asks `GET /media_assets/<id>.json?only=id,post[id]` at once and then a while after each answer, through the manager like the lookups: 2 s for the first 5 minutes the form is open, 10 s until half an hour, then a minute. After an answer that cannot be read (a block, a 429, an error) the wait doubles, up to a minute, until one can. A post in the first answer was there before the form opened: nothing is said. A post that appears after the file was seen without one is someone else's: one toast, and no more requests. Once the form is submitted (`submit` on `.upload-form`) the post that appears is the user's own. An answer that cannot be read counts as nothing, except for the wait.
- The toast is an alert: it stays until tapped (the post opens in a new tab) or sent away by its cross. The style goes in when the watch starts, since it also hides the notice of Upload To Danbooru (`.ex-utb-posted-toast`), which tells the same.
- No menu and no settings there: the Danbooru asked is the one the page is on.

### Rules that must keep holding

- **A desktop can switch it off, and then it is left alone.** `main()` tells a phone from a desktop (`src/gate.ts`): `navigator.userAgentData.mobile` where the browser has it, else "Mobi" in the user agent. pixiv decides the same way, not by the window's width. On a desktop it runs unless the user switched `PC pages` off (`desktopPages` in the manager's storage, on unless a stored `false`; on by default since 2.0.0). Switched off, `main()` returns before it reads or changes the page: it registers that one menu entry on pixiv and nothing else, and on Danbooru's upload page nothing at all.
- **On Danbooru the script only watches, and blocks one thing.** On an upload page it reads the media asset's number, the post's source and whether Danbooru calls the file a pixel-perfect duplicate. It switches the Post button off for such a duplicate; for any other file it asks about that asset (one request at a time, none from a hidden tab), and shows one toast. It does nothing at all for a file that is not from pixiv, and the number is the only thing of the page that goes into an address.
- **One request at a time**, for the artworks nearest the viewport first and only for those within five screens of it. Nothing is sent from a hidden tab or while offline, and no timer runs while nothing is due.
- **Answers go into the entries taken when the request went out.** An artwork forgotten or looked up again meanwhile is not touched by a late answer.
- **A link is read once.** It is read again when something inside it changed, when it comes back into the page, or when the page moves to another artwork. A scan with nothing new reads nothing from the layout except the place of the nearest waiting thumbnail and, with the zoom viewer open, of its controls.
- **Five screens at a go.** Every change to a list costs the browser a pass over the whole page, so the script draws on a few screens in one change, and on nothing farther away. Do not draw a row at a time, and do not add elements for thumbnails that are not near.
- **The page is written to only when what is shown changes**, and a bar or button that changes is updated in place: the same elements, new attributes.
- **Every element of the script carries `data-pdsu-own`**, and the observer passes over them. Nothing the script draws or changes may set off a scan.
- **What an element shows is decided by what it points at now.** The artwork's ID comes from the link, never from an image file name. A reused element is told by its signature.
- **An upload address is built only from known facts.** A picture whose address names its artwork, page and revision date uploads that page; anything else, a ugoira included, uploads the whole work.
- **A tap on one of the script's buttons stops there**: it reaches neither pixiv's link behind it nor the button's own address. A bar over a picture takes no taps.
- **Only the user's own tap or click opens a tab, and only an address the script holds** (on a desktop, a line's click too: it has no address, the script works it out when clicked). A script in the page (pixiv's, or another extension's) can click the script's elements and write on them, and a tab the manager opens is not held back by the browser as a page's own would be. So a button or toast acts on `isTrusted` clicks only, and what it opens is kept in the script (`Buttons.targets`, `FixedButton.shown`, the toast's queue), never read back from `href` or a `data-` attribute. The `href` on an element is for the long-press menu and for screen readers.
- **The script sends nothing except to the Danbooru set**: the IDs of the artworks near the screen (`posts.json`), a request for the account's profile, and on Danbooru's upload page the asset's number. A tap opens Danbooru with the picture's and the artwork's address. The one address of another site is the SauceNAO link in the desktop's tip, which carries the picture's address: it is a plain link (`rel="noopener noreferrer"`), and nothing goes there unless the user clicks it. The tip's other links (each `post #`, IQDB) are plain links too: the browser opens them, and holds them back as it does any page's link. The script reads no cookie and no storage of the page, and what it reads of the profile is `id` and `enable_safe_mode`.
- **No pulse on a picture for a first lookup, and no upload button that is a link before it is touched.** Both were among the largest costs of the script on a scrolling list (see "What it costs").
- **The two Mods' files are left alone** by work on this script, unless the owner asks. At run time the script hides Upload To Danbooru's buttons and notice only where it runs itself, and it does nothing to what Pixiv Image Searches and Stuff draws.
- **What is stored names no account**: the Danbooru address, three switches, the uploads being watched (`watch`), the last account check (`account`: the host, when, logged out or not, safe mode or not) and the answers of the last half hour (`answers`: pixiv artwork IDs and their posts). The answers tell what was on screen: keep them no longer than `SHARED_MAX_AGE_MS` and no more than `SHARED_MAX_ENTRIES`, and send them nowhere.
- **The header changes only after the owner confirms**: `@name`, `@match`, `@connect`, `@updateURL` and the like. `@grant` follows the `GM_*` imports and `@version` follows `package.json`.
- **Real markup only.** Scenario pages are built from the excerpts in `test/fixtures/`. The captures of the R-18 list pages are never committed, and the capture tool's replacement rules are never loosened.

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
| `uploads/new?url=<address>&ref=<referrer>` starts an upload. Given an original (`img-original`), Danbooru takes it as it is. Given a sample image address with a date and a page number, it finds the original itself, asking pixiv for jpg, png, gif in turn until one exists. Given an artwork address it takes every page, and marks the pages already posted | `app/controllers/uploads_controller.rb`, `app/logical/source/extractor/pixiv.rb` (`image_urls`), `app/logical/source/url/pixiv.rb` (`full_image_url`, `candidate_full_image_urls`), `app/views/upload_media_assets/_preview.html.erb` |
| A ugoira's sample image address uploads its first frame as a still. A ugoira must be uploaded by its artwork address | `app/logical/source/url/pixiv.rb` (`ugoira_frame_url?`) |
| Reading `posts.json` is not rate limited by Danbooru itself (only the Atom format is); Cloudflare sits in front | `app/policies/application_policy.rb`, `app/policies/post_policy.rb` |
| A search without an order is sorted by post ID, newest first, so `page=b<id>` neither skips nor repeats a post | `app/logical/post_query_builder.rb` (`posts`), `app/models/post.rb` (`order_matches`) |
| Posts the account may not see (banned, restricted) are still listed by `posts.json`, with their source and `pixiv_id`; only the MD5 and file addresses are left out | `app/policies/post_policy.rb` (`api_attributes`) |
| Too many search terms: HTTP 422 with `{"success": false, "error": "PostQuery::TagLimitError", …}` | `app/controllers/application_controller.rb`, live |
| Safe mode adds `rating:g` to every search. `/profile.json` answers when logged out too (`id: null`) | `app/logical/post_query.rb` (`implicit_metatags`), `app/controllers/users_controller.rb` |
| A request is in safe mode when the account's `enable_safe_mode` is on, or on a safe-mode host or with `safe_mode=1`; the script uses neither of the last two. `/profile.json` gives the asking account's own settings, `enable_safe_mode` among them. Live: with `only=id,enable_safe_mode` the setting is left out, so the whole profile is read (about 1.5 KB): the settings are listed for the answer as strings (`User::ACTIVE_BOOLEAN_ATTRIBUTES`) and `only` picks by symbol, so it cannot name them. Checked again on 2026-12-01, logged out: `only=id,is_banned,enable_safe_mode,level` answers `id`, `level` and `is_banned`. The profile holds the name, the blacklist and other settings, no e-mail address and no API key | `app/logical/session_loader.rb` (`set_safe_mode`), `app/policies/user_policy.rb` (`api_attributes`), `app/models/user.rb`, `app/logical/parameter_builder.rb` (`build_only_hash`), live |
| `/login` and `/settings` are the login page and the account's settings | `config/routes.rb` |
| The page for posting one uploaded file is `UploadPostComponent`: `.upload-container[data-media-asset-id]` around `form.upload-form`, whose `#post_source` holds the source Danbooru worked out for the upload (for pixiv, the original's address). While the upload is being fetched the page has no form and reloads every second; an upload of several files has no form on its first page either | `app/components/upload_post_component/upload_post_component.html.erb`, `app/views/uploads/show.html.erb`, `app/controllers/uploads_controller.rb` (`show`), `app/models/upload_media_asset.rb` (`canonical_url`) |
| A post's `rating` (one letter: g, s, q, e for General, Sensitive, Questionable, Explicit) and `score` can be asked for with `only=`; the lookup asks for both since 1.4.0, for the desktop's tip. Live: `posts.json?only=id,rating,score` answers them | `db/structure.sql` (`posts`), `app/models/post.rb` (`RATINGS`), live |
| `/iqdb_queries?url=<picture>` shows the posts that look like the picture. It needs an account (`IqdbClientPolicy`) and takes one search a second (burst 20); the desktop's tip links to it, and nothing is asked until the user clicks | `config/routes.rb` (`resource :iqdb_queries`), `app/controllers/iqdb_queries_controller.rb`, `app/policies/iqdb_client_policy.rb` |
| A media asset has at most one post, the one of its file (MD5), and a second post of the same file is refused. `/media_assets/<id>.json?only=id,post[id]` tells the post | `app/models/media_asset.rb` (`has_one :post`, `available_includes`), `app/models/post.rb` (`validates :md5`) |

### Values worth knowing

| Name | Value | Purpose |
| :--- | :--- | :--- |
| `NEAR_VIEWPORTS`, `AHEAD_VIEWPORTS` (`scan/scanner.ts`) | 1, 5 | How near a waiting thumbnail has to come, in screen heights, and how far around it thumbnails are then drawn on and looked up |
| `CLOSE_VIEWPORTS` | 0.5 | How close, in screen heights, a thumbnail has to be to be drawn on before its answer is there |
| `SCAN_DELAY_MS`, `POLL_MS`, `MOVE_DELAY_MS` | 100 ms, 2 s, 150 ms | How long changes settle before a scan, the poll, and how often a scrolling page is looked at |
| `MAX_IDS_PER_REQUEST`, `SMALL_BATCH_IDS` (`lookup/lookup.ts`) | 100, 10 | Artworks in one request, and in the requests that follow a batch with too many posts |
| `PAGE_SIZE`, `MAX_PAGES` | 200, 10 | Posts in a page of answers, and how many pages are read for a batch |
| `FLUSH_GAP_MS` | 250 ms | The least time from a request to the next that is not its sequel; the first waits for nothing |
| `RETRY_DELAY_MS`, `ERROR_BACKOFF_MS`, `PAUSE_MS` | 1.5 s; 30 s, 2 min, 10 min; 60 s | The one quick retry, the waits after failures, and the pause after a block or a 429 |
| `FETCH_TIMEOUT_MS` (`lookup/gm-fetch.ts`) | 15 s | When a request counts as timed out |
| `MAX_ENTRIES` | 2,400 | Artworks remembered in a tab left open |
| `SHARED_MAX_AGE_MS`, `SHARED_MAX_ENTRIES`, `SHARED_WRITE_DELAY_MS` (`lookup/shared.ts`) | 30 min, 500, 2 s | How long and how many answers are kept for the other tabs and a reload, and how long a tab's answers gather before one write |
| `RECHECK_DELAYS_MS` (`recheck.ts`) | 5 s, 15 s, 40 s | The waits between the lookups that follow a return to the tab |
| `WATCH_MAX_AGE_MS`, `WATCH_MAX_CHECKS` | 30 min, 12 | How long, and for how many lookups, an upload is watched |
| `RETURN_GAP_MS`, `GLANCE_MAX_CHECKS` | 15 s, 12 | On a desktop: the least time between two glances' lookups, and how many lookups glances start for one upload, besides the 12 |
| `SNIPE_CHECK_MS`, `SNIPE_SLOW_MS`, `SNIPE_SLOWEST_MS` (`snipe.ts`) | 2 s, 10 s, 1 min | How long after an answer an open upload form is asked about again: in its first 5 minutes, until half an hour, and after; the last is also the most a wait grows to after answers that could not be read |
| `RESULT_MAX_AGE_MS` | 10 min | Age past which a "missing", "partly posted" or "revised" answer of this tab is asked again when its thumbnail is shown again; one taken over from another tab or a reload is asked again at once |
| `ACCOUNT_MAX_AGE_MS`, `ACCOUNT_PROBLEM_AGE_MS` (`account.ts`) | 10 min, 5 min | Age past which the account check is repeated on a return, and up to which another tab's check is taken over: one that found nothing wrong, and one that found a problem |
| `MAX_SEGMENTS` (`judge.ts`) | 8 | Pages up to which a summary has a segment for each |
| `TAP_LOCK_MS` (`paint/button.ts`) | 1.5 s | Time within which a second tap on a button is ignored |
| `TOAST_MS`, `TIP_MS` | 8 s, 2.5 s | How long a message and a tip stay |

Stored with `GM_setValue`, and so shared by every pixiv tab:

- `danbooru` (the address), `listButtons`, `likeRechecks`, `desktopPages`.
- `watch`: the uploads awaiting a lookup, each with when it was opened and how many posts were known then. An entry goes when its post count rises, after 12 lookups started by returns, or after 30 minutes; the list is cleaned on every return to a tab.
- `account`: the last account check (host, time, logged out or not, safe mode or not; no ID or name).
- `answers`: what Danbooru answered in the last 30 minutes, for the 500 artworks answered last: the Danbooru asked, and for each pixiv artwork ID the time and its posts (post ID, page, revision date, ugoira, deleted, banned, bad revision, rating, score). It tells which works were on screen in that time, R-18 ones too; the owner chose half an hour over a day for that reason (2026-12-25). It is rewritten without what is too old with every write, and is not cleared when the tabs close: an entry too old is never read.

### Verifying a change

pixiv (a login) and Danbooru (a browser check) cannot be driven from automation, so changes are verified here:

```bash
npm run check      # lint, type check, unit tests: under a minute
npm run test:e2e   # bundle, then every scenario in Chromium: about 90 s
npm run perf       # what the script costs a long page: about 40 minutes for everything
```

- **Unit tests** (`test/unit/`) cover what needs no browser: reading pixiv addresses, reading Danbooru's answers, the lookup queue with fake timers, judging, upload addresses, the rechecks, the account check, the settings, the colours' contrast.
- **Scenarios** (`test/e2e/`) run the built file in Chromium as a phone (378x675, touch, Firefox for Android's user agent), with stand-ins for the `GM_*` functions and for Danbooru (`danbooru-stub.ts`, which follows Danbooru's own limits) and pages built from the markup excerpts.
- **Write the test first**, and after a change to `src/` change a line of it on purpose and see a test fail. A change no test notices is either a scenario that is missing or code nothing needs.

| File | Covers |
| :--- | :--- |
| `skeleton.test.ts` | Starting on a phone and on a desktop, idle on a desktop with `PC pages` switched off, the harness itself |
| `scan.test.ts` | Which links are thumbnails in each markup, reused and added thumbnails, what is looked up when |
| `bars.test.ts` | The states, their shapes and words, lazy pictures, bars kept right |
| `work.test.ts` | The artwork page: summary, pages after "See all", moving between artworks, retries after a failure |
| `pc.test.ts` | The desktop pages built from the P0 capture: laid out as captured, left alone with `PC pages` switched off; with it on, the line of words under each list thumbnail, the artwork page and the viewer, a line's click and its tip, the upload buttons for a mouse and a keyboard, the rechecks on a return to a window that stayed shown, and the legend and toasts for a mouse |
| `upload.test.ts` | Upload buttons and their addresses, the round button of the zoom viewer, the pages of the vertical viewer, Upload To Danbooru's buttons |
| `recheck.test.ts` | Lookups after an upload, the like, old answers |
| `sniped.test.ts` | Danbooru's upload page: the notice when someone else posts the file first, the block of a pixel-perfect duplicate, and everything it stays out of |
| `account.test.ts` | The account check, the block, the toasts |
| `menu.test.ts` | The menu, the legend, the tips |
| `long.test.ts` | Long lists and carousels, what the page does to its links, going back, timers, what sets off a scan |

Only a real phone can show: how well taps land and whether the buttons are in reach, what pixiv's own controls and themes do around the bars, whether the manager sends Danbooru's cookie with the script's requests, and how the page feels after an hour.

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
- *The poll every 2 s* stays: 5.7 ms a pass, and it finds what no observed change tells.
- *The `data-pdsu-own` mark* on the script's elements stays: it is how the observer passes over what the script drew itself. Without it each burst of drawing sets off a scan (scenario "does not scan the page again for what it drew itself").

**2.2.0** (2026-12-25; the touch app's and the desktop's following feed, 600 and 1,500 thumbnails, CPU slowed four times, each build next to the one before it in the same run):

- *The first request sent at once* (`FLUSH_GAP_MS`) changed no count: 19 and 31 requests on the touch feed, 16 and 26 on the desktop's, the same bytes, and timings within the noise. What it gains is the 250 ms each first answer used to wait, which the stand-in does not show.
- *A thumbnail ahead drawn on only with its answer* (`CLOSE_VIEWPORTS`), one change to the page for a burst, not two. It had been weighed for 0.9.0 (105 ms less in the 6 s trace) and left, because on a network the answer can come after the thumbnail is on the screen; now such a thumbnail is drawn on as checking once it is within half a screen. On the touch feed the main thread was busy less while scrolling in each of four comparisons over two runs (342 against 568 and 383 against 498 ms per second at 600; 486 against 602 and 604 against 641 at 1,500). On the desktop feed it was within the noise (596 against 644 and 671 against 617 at 600; 819 against 736 and 744 against 708 at 1,500): a line under a picture changes the height of its row either way. The first of the two runs shared the machine with other work.
- *The answers every tab shares* (`src/lookup/shared.ts`) cost nothing that shows next to the build before them: the same requests on a page nobody answered before, 0.2 MB more heap, and one write every 2 s while answers come, which takes 0.6 to 1.8 ms unslowed for 500 artworks (19 to 228 KB, by how many of them have posts). What they gain is not in this run: a page loaded again, or a work opened in a new tab, shows at once what was answered in the last half hour, and asks nothing for the works found (scenarios in `test/e2e/shared.test.ts`).

**Requests.** One for each burst of thumbnails that comes near, up to 100 artworks in it. A run ends with every thumbnail passed (the 1,500, and 600 more that the list grew by): 0.9.0 made 31 requests for them, where 100 at a time would be 21, and 0.8.0 with its range of one screen made 61. The Mod made 16, gathering a second's worth each time; its first, for all 1,500 artworks at once, is over Danbooru's limit of 1,000 and found nothing. On 600 thumbnails, where the Mod's requests all go through: 19 requests and 80 KB against the Mod's 17 and 220 KB (217 against 610 bytes a post for the fields asked for). Going back to a list sends nothing (scenario "asks nothing on the way back to a list it has seen"). Sending a request at once, without the 250 ms it waited until 2.1.0, left the counts as they were: 19 and 31 requests on the touch feed of 600 and 1,500, 16 and 26 on the desktop feed, the same bytes, against 2.1.0 in the same run (2026-12-25).

**On a desktop** (with `PC pages` on; P9, 2026-12-11): the same run on the desktop following feed and tag search, built from the desktop excerpts, on the captured desktop (1920x911), CPU slowed four times, ms:

| Following feed | Page alone | Mod | 1.7.0 | Page alone, 12-18 | `f2b366a`, 12-18 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| 60 thumbnails (one page of the feed): start | 4 | 102 | 53 | 3 | 65 |
| 60: scrolling, main thread busy per second | 63 | 62 | 63 | 55 | 79 |
| 60: requests, bytes | | 13, 121 KB | 9, 49 KB | | 9, 49 KB |
| 600: start | 10 | 1,021 | 126 | 13 | 123 |
| 600: one pass (the poll) | | 15 | 3.7 | | 8.0 |
| 600: scrolling, script, layout and style per second | 16 | 36 | 51 | 16 | 59 |
| 600: scrolling, main thread busy per second | 442 | 520 | 664 | 562 | 726 |
| 600: the list growing, per second | 66 | 179 | 90 | 95 | 129 |
| 1,500: start | 0 | 2,015 | 391 | 0 | 243 |
| 1,500: scrolling, main thread busy per second | 710 | 733 | 896 | 699 | 859 |

The last two columns are a run of 2026-12-18 on the build after 2.0.7 with the changes of that day (`f2b366a`; the measuring build's timings included, which cost nothing on a list). Runs here differ by up to a fifth from one to the next, the page alone too (562 against 442), so compare within a run. Two pairs run back to back that day: against 2.0.7 the build was even at 1,500 (start 206 against 211, busy 803 against 760) and read slower at 600 (busy 816 against 657, a pass 5.5 against 3.6 ms); against the build before that day's changes (`c629088`) even at both (a pass 4.4 against 4.0 and 12.5 against 12.4 ms, busy 631 against 660 and 904 against 924). The start on 1,500 fell from 391 to about 240 since 1.7.0 (2.0.0 measured 394, 2.0.7 237 in one run).

The tag search reads the same. The following feed, tag search, bookmarks and an artist's works are pages of 48 to 60 thumbnails: there the script costs what the Mod does, or less, and asks for less (49 against 121 KB). Long lists come from the home page and the ranking, which go on as they scroll. On them the start, the poll and a growing list cost a fifth to an eighth of the Mod's, and scrolling costs more, for the reason given above for the phone: the script draws on the thumbnails as they come near, in bursts five screens deep, and each burst costs the browser a pass over the whole page; the Mod drew on everything at the start. About 150 ms a second more with the CPU slowed four times, some 40 ms on the desktop itself. Left as it is, with the trials above. On 1,500 the Mod sends fewer requests (15 against 28) because its first asks for all 1,500 at once, over Danbooru's limit of 1,000, and finds nothing.

**Long sessions.** At most 2,400 artworks are remembered. The watched uploads are cleaned from the manager's storage on every return to the tab. With nothing to do, the one timer is the poll, and it stops while the tab is hidden; the timer that writes the answers for the other tabs runs for 2 s after an answer and ends.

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
- After "See all": `.manga-pages > .manga-page > a > img`, one per page; pages not yet shown start as `c/100x100/…` placeholders. Each link goes to `/artworks/<id>#big_<page>`, the zoom viewer of its page (`touch-artwork-pages-utb.json`; the earlier capture tool dropped the fragment). The main picture and its counter are gone; the pages take their place above the row of reactions, which stays.
- A ugoira's image has no page number (`<id>_master1200.jpg`), with `.illust-details-ugoira-container > canvas` over it; in lists it carries `.ugoira-play-icon`.
- Reactions row: `.work-interactions` with `.work-interactions-like` and `.works-bookmark-button`.
- Two viewers, opened by the address's fragment and closed by dropping it: `#manga` (vertical, `img.page` per page) and `#big_<page>` (zoom, `.illust-details-big img.scaled-image`). Both end up showing the **original** file (`img-original/…_p<N>.<ext>`).
- Nothing is fixed to the screen: the 48px header scrolls away and there is no bottom navigation. On the Next.js home a 48px tab row is sticky below the header.
- Themes: dark is `rgb(31, 31, 31)` on `body`; light is white.

Not seen yet: muted or hidden works.

### pixiv's desktop markup

From a DOM capture made on 2026-12-11 (Chrome on Windows, 1920x911, dark theme, both Mods running; `test/fixtures/pc-*.json`). Every desktop page is one React app (styled-components `sc-*` classes mixed with Tailwind's); there is no touch app. Moving between pages is in-page navigation.

| Where | Structure | Notes |
| :--- | :--- | :--- |
| List thumbnail (following feed, tag search, a user's works, bookmarks, home grid, lists under an artwork) | `div.sc-aa16d79e-0` (relative) `> a[data-ga4-label=thumbnail_link][data-gtm-value=<id>][href=/artworks/<id>] > img` | The bookmark heart is in the cell, outside the link, bottom right; the R-18 badge (top left) and the page count (top right) are inside the link. A thumbnail off screen has a `figure` in place of the `img` |
| Around a list thumbnail's cell | `li > div.sc-6e4417e3-5 > div.sc-6e4417e3-3` (relative, `overflow: hidden`) `> div.sc-aa16d79e-0`, then the title and the author as the next children of `div.sc-6e4417e3-5` | The box around the cell is the cell's size and cuts off what goes past it. In the capture it was 14px taller (12px in the side column): the inline `margin-bottom: 1em` Pixiv Image Searches and Stuff sets on the cell. The fixtures have that margin taken out |
| Lists of an artwork page | Works before and after: `nav.sc-24832d43-0` (flex) `> div.sc-24832d43-1 > div.sc-6e4417e3-5 > …`, 90px cells. The artist's works: `nav.sc-a6d4c106-3` (`overflow: auto`, a set height) `> div` (relative, 16px padding above and below) `> div` (absolute, one per work) `> div > div.sc-6e4417e3-5 > …`, 136px cells. Related works: `ul > li > div.sc-6e4417e3-5 > …`, as the feeds | The same thumbnail. The strip's items are placed absolutely in a box of a set height: a line under a cell fits in the 16px under the items (`pc-artwork-lists.json`) |
| Tag page header (tag search, the tag's top page) | `div[data-ga4-label=header] > a[href=/artworks/<id>] > img` beside the tag's name and counts | The tag's picture links to an artwork but is no thumbnail of a list: `readTile` passes over a link inside `[data-ga4-label=header]` (2.0.6). Before that it got a line after the whole header, across the page |
| Home grid | `div.group.relative.overflow-hidden > a > div > img` | The cell cuts off what goes past it |
| Home feed card | `a[href=/artworks/<id>#<page>] > div.rounded-8.overflow-hidden > div (relative) > figure`, a counter "1" "/2" | One item for each page of the work, in a row that scrolls sideways. Only one item was captured, not the row around it |
| Ranking `/ranking.php` | `ol > li[id=<rank>] > div.group.relative > a.relative[href=/artworks/<id>] > img` | The picture is not cropped. The page count and the bookmark button are next to the link, not in it; the rank ("#1") is a link of its own above |
| Artwork page | `main figure`, each picture `div[role=presentation] > a[href=<original>] > img` (`master1200`) | A counter "1/8" for several pages; one picture before the pages are shown, all of them after. A ugoira is a `canvas`, with no `img` |
| Row of reactions | a sticky `section` under the pictures with the like button and `.gtm-main-bookmark` | |
| Viewer (a click on a picture; the address gets `#1`) | `a[data-page=<N>][href=<original>] > div[role=img]` | Recorded as events, without boxes or styles |

- The R-18 following feed is `/bookmark_new_illust_r18.php`, not the phone's `?mode=r18`.
- Coming back from an artwork to a list draws the list again (165 links removed and added in the recording); no element was seen reused. The home feed only grows while it scrolls (284 links added in 31 s, none removed).
- Themes: `html[data-theme=light]`; the dark theme has no attribute, or `data-theme=dark` in a narrow window. A window 750px wide gets the same markup.
- The two Mods there: Upload To Danbooru puts a button in the thumbnail's cell and one inside the picture's link on the artwork page; Pixiv Image Searches and Stuff puts its links and its line (`div.pisas-dummydiv`) under the picture in the cell and marks each `img` with a `pisas` attribute. One excerpt of `pc-list.json` keeps them on purpose.

### History

| Version | Commit | Change |
| :--- | :--- | :--- |
| | `d206fb4`, `1b1751b`, `19fd263` | The DOM capture tool for mobile pixiv, and what its review found |
| 0.1.0 | `7930495`, `0d6c83f`, `4136164` | The project with its checks, the browser harness, the markup excerpts |
| 0.1.0 | `9851715` | The lookup pipeline |
| 0.2.0 | `76e8dca` | Thumbnails found and looked up |
| 0.3.0 | `c54ffc3` | State bars on list thumbnails |
| 0.4.0 | `b593d95` | Artwork page: the summary and the bars of the pages |
| 0.5.0 | `d40d7ce` | Upload buttons and the fixed button; Upload To Danbooru's buttons hidden |
| 0.6.0 | `57ce23d` | An upload is looked up again on the return |
| 0.7.0 | `6d96a5b` | Account check and toasts |
| 0.8.0 | `71e8697` | Menu, legend and tips |
| 0.9.0 | `aea2df9`, `2242ab2` | Drawing and lookups near the screen only; the cost measured against the Mod |
| 0.10.0 | `bdc06bf` | From the first look on a phone: bars over pictures as a strip along the bottom edge; the round button moved from the artwork page to the zoom viewer, for the picture viewed; upload buttons on the pages of the vertical viewer |
| 0.11.0 | `ae05387` | The buttons on the vertical viewer's pages show each page's state on their ring |
| 0.12.0 | `8e79580` | A thumbnail of the artwork shown gets its bar and button like any other |
| 0.13.0 | `7308ee3` | On Danbooru's upload page, a notice when someone else posts the file first, as Upload To Danbooru (Mod) gives: with it the Mod is no longer needed for pixiv on a phone |
| 0.13.1 | `52d7e6c` | Buttons and toasts act on the user's own tap only, and open the address the script holds: a script in the page could write its own address on a button and click it |
| 1.0.0 | `405e9bd` | Release: `@updateURL` and `@downloadURL` point at the bundle on `main` |
| 1.0.1 | `e693179` | From the phone: the button on the picture of a work of several pages, before "See all", uploads the whole work. Each page after "See all" is drawn in its own box |
| 1.0.2 | `13086ec` | From the phone: the pages after "See all" keep their buttons and strips when Upload To Danbooru puts its own button in their links |
| 1.1.0 | `8fe2cca` | The desktop pages begin: a `PC pages` switch in the menu on a desktop, off by default. Switched on, the script runs there as on a phone; the desktop markup is not handled yet |
| 1.2.0 | `9c929f7` | Desktop lists (behind `PC pages`): a line of words under each thumbnail, as Pixiv Image Searches and Stuff gave (`post #N`, `(N sources)`, `(no sources)`), instead of the strip; the page count of a desktop ranking, which lies beside the picture |
| 1.3.0 | `c0c4ed9` | Desktop artwork page and viewer (behind `PC pages`): a line under each picture (the whole work while one picture of several pages is shown, each page once they are), the summary between the picture and the row of reactions, upload buttons that take each page's original, and a button with a ring on each page of the viewer |
| 1.4.0 | `79389ce` | Desktop lines (behind `PC pages`): a click opens the post, or a search of the work's posts, or looks a failed work up again; middle click or Ctrl opens it behind. A hover shows a tip with the state, each post's page, rating and score, and links to IQDB and SauceNAO for the picture. The lookup asks for `rating` and `score` |
| 1.5.0 | `28c9ca1` | Desktop upload buttons: 32px for a mouse (`pointer: fine`), darker under it; a middle click or one with Ctrl or Command opens the upload behind; Tab reaches them and Enter uploads (behind `PC pages`); opening the link from the browser's menu watches the work. A phone's buttons are as they were |
| 1.6.0 | `1d99486` | Desktop returns (behind `PC pages`): the window getting the focus back, or the mouse coming back over the page, looks the uploads up again once, at most once per 15 s and not counted while nothing is watched; the focus also tries failed lookups again; a page brought back from the browser's cache is a return. The same return told twice at once starts one ladder |
| 1.7.0 | `13ac483` | Desktop (behind `PC pages`): the legend shows the six lines and says what a click and a hover do; toasts say "Click", with a pointer; no like switch in the menu. Escape closes the legend on a phone as well. The toast's place, bottom centre, was checked against the desktop capture: pixiv keeps only its bottom-right corner there |
| 1.7.1 | `7f9620a` | Found by a review of the desktop work. Phones: a ranking's rank was read as the page count of a work of one page (1.2.0 read beside every cell for the desktop ranking's badge; now only beside a cell that is its link). Desktop (behind `PC pages`): a feed card of the home page shows its line, over the picture's bottom edge (its link cuts off what hangs below); a page's line counts the posts whose sources name no page, not "(0 sources)"; a line acts for the artwork its thumbnail shows now when pixiv reuses the elements; glances no longer use up an upload's 12 rechecks (they have 12 of their own); Enter held on an upload button uploads once |
| 2.0.0 | `4ad58b4` | **Desktop pixiv.** `PC pages` is on as installed: the script runs on a desktop unless it is switched off there (a stored `false`), and takes the place of Pixiv Image Searches and Stuff. The header's `@description` names both kinds of pages. The desktop's tip goes when pixiv takes its line away under the pointer. Not tried on a real desktop yet (see Open items) |
| 2.0.1 | `ff80851` | First look on a real desktop (2026-12-11): the lines under thumbnails did not show. pixiv keeps a thumbnail's cell alone in a box of its size that cuts off what goes past it, and 2.0.0 hung the line out of the cell; the room seen under the pictures in the capture was the margin of Pixiv Image Searches and Stuff, which ran on the captured pages. The line now goes in the flow of the list, after the box around the cell (after the row in a ranking), and pushes the title down by its 14px; nothing hangs out of a cell any more. The fixtures have that margin taken out, the three lists of an artwork page were added (`pc-artwork-lists.json`), and the scenarios check that a line is seen, not only where its box is |
| 2.0.2 | `282d100` | Asked for after the desktop check: the line's words are larger (13px, the line 16px high: the artist's strip on an artwork page has 16px under its items, and a taller line would reach under its scroll bar); each `post #` in the tip is a link to the post |
| 2.0.3 | `2ff7d58` | Desktop artwork page: the one picture shown of a work of several pages has no line any more. pixiv's "show all" button lies over the place above the row of reactions where the line went (seen on a real desktop); the summary bar under it tells each page's state, and once the pages are shown each has its line |
| 2.0.4 | `9b218bb` | Desktop lines say less, to fit a thumbnail: a work partly posted says how many of its pages are (`post #N · 2/5`, from the judgement's new `pages`), not "some pages"; an older version says `· older`. Both were cut off on 184px thumbnails. `(no sources)` is plain red (`#ff0000`) |
| 2.0.5 | `778c06e` | Red is plain red (`#ff0000`) on a phone too: the bars, the upload buttons' rings, the round button, the desktop line. The band under a bar and a line is black at 80% (was 75%), so that red still stands out from it by 3:1 over a white picture. First release of the desktop pages on `main` |
| 2.0.6 | `9743842` | Desktop tag pages: the tag's picture in the header is no thumbnail any more. It had a line across the page under the header (seen on a real desktop), and an upload button |
| 2.0.7 | `a3d744d` | Asked for after the desktop check: the tip of a line shows only once the pointer has rested on the line for half a second, so a pointer passing over the list opens none. What it says is read when it shows |
| 2.1.0 | `719c784` | Review and the owner's desktop look. A page after "See all" on a phone uploads by its original (`data-big`), so Danbooru need not try its extensions. The notice on Danbooru's upload page asks every 2 s for 5 minutes, then every 10 s, then every 60 s after 30 minutes, and waits longer while answers do not come (at most 60 s). A problem with the account that one pixiv tab found (logged out, for one) holds for the other tabs for 5 minutes, with no second toast; the Danbooru address must be https (http for `localhost` only). The legend closes with a click beside it, which goes no further, and scrolls on a low screen. Desktop: the lines are on plain black; a segment of the summary reads itself out under a resting pointer; a scroll takes a tip away; on the artwork page the upload button sits in the picture's corner and the line is as wide as the picture and right under it, both kept so when the window changes, and a page's tip shows under the middle of its line; the upload button shows a hand under the mouse, grows a little and gives way while pressed. Sending uploads from pixiv was measured and not taken ("What it uploads") |
| 2.2.0 | `9732f6f`, `333357e`, `c2e67a1` | Lookups. The first request is sent at once (it waited 250 ms). A list thumbnail more than half a screen away is drawn on when its answer is there, once. Answers are kept for half an hour and shared between pixiv tabs and over a reload (`answers` in the manager's storage) |
| 2.2.1 | `94bd006` | A page loaded again, or another tab, asks again at once for works missing, partly posted or revised; 2.2.0 showed the kept answer for up to 10 minutes |
| 2.2.2 | `501bdfe` | On Danbooru's upload page, the Post button is off for a pixel-perfect duplicate from pixiv, and the reason stands above Danbooru's badge. It was a part of UploadBountyHelper before |
| 2.2.3 | `611ff8f` | A desktop's lines, and the buttons on the home page and the ranking, stay under what pixiv opens over the page |

The version is `package.json`'s: the header's `@version` and the version the script reports are both taken from it at build time.

### Open items

- **Tried on a phone** (Firefox for Android, 2026-12-01). Lists, the artwork page and its summary, and the buttons of the vertical viewer showed as meant; what came back from the first look is 0.10.0 to 0.12.0. Not seen on the phone yet: whether taps land and the buttons are in reach of a thumb; overlap with pixiv's own controls; a phone held sideways; whether Danbooru's cookie goes with the script's requests (the logged-out message tells); the lookups after coming back from an upload; an hour of use.
- **The long press on an upload button.** The button becomes a link when a finger comes down on it. That this is in time for the browser's link menu was checked in Chromium's touch emulation only.
- **Scrolling fast still costs more than with the Mod** (see "What it costs"). A thumbnail ahead of the screen is drawn on only once its answer is there since 2026-12-25, which showed on the touch list and not on the desktop's. Not measured on a phone.
- **A work of very many pages.** Whether "See all" draws every page of, say, 80 at once was not captured. If it draws only some, the summary counts too few pages after it.
- **pixiv's viewers.** Their markup was captured without boxes or styles. That the zoom viewer keeps its controls along the bottom of the screen is from a screenshot, and the boxes of the vertical viewer's pages are taken as they are. On the phone the buttons of the vertical viewer's pages sit in their corners; where the round button sits in the zoom viewer is still to check. A toast that comes while the zoom viewer is open may cover the round button for its 8 s.
- **The old list markup** of the R-18 lists is tested from an excerpt written by hand from the analysis, since those captures are not committed. Muted or hidden works were never captured.
- **A Danbooru outside `donmai.us`** is not in `@connect`: the manager asks first or refuses.
- **Danbooru's upload page.** The scenarios run on a page built from Danbooru's templates, not on a capture of the real one. To check on a phone: that the notice comes when someone else posts the file first, and that Upload To Danbooru's does not show next to it.
- **Release.** The script is released as the bundle on `main`, the file the Install link names; nothing is deployed. Since 1.0.0 `@updateURL` and `@downloadURL` point at that file, so a copy installed from a branch moves to `main` with its next update. The CI job (`.github/workflows/build.yml`) runs on pushes and pull requests to `main`; its first run, on the merge of 1.0.0, passed.
- **Tried on a real desktop only in part.** The desktop pages (2.0.0) rest on one capture and the scenarios built from it. The first look (2026-12-11, an artwork page) showed the upload buttons in place and no lines under the thumbnails, which is 2.0.1. With 2.0.1 (2026-12-11) the lines show on the three lists of an artwork page, the following feed, tag search, the home page and the ranking (there the line spans the row, the picture's box and the room beside it, and pushes the title down). The tip shows on hover there; what the owner asked for after that look is 2.0.2 to 2.0.5 (larger words, post links in the tip, no line under the one picture of a work of several pages, shorter words, plain red). Still to check there: the place of the upload buttons in the viewer opened by a click on a picture, whose links were recorded without boxes or styles (if a link there is inline, its button has no room: capture the open viewer then); a click on a line and on the tip's links; middle click and Ctrl; the lookups after coming back from an upload done in another window; that nothing shows twice once the Mods are off for pixiv.
- **A right click on an upload button** watches the work for 30 minutes whether or not the menu went on to open the link: the page cannot tell. It costs at most the watch's lookups.
- **Left out so far:** a link to an IQDB search for works shown as missing on a phone (the desktop's tip has it), and the like trigger on a desktop.
- **A page posted under another artwork's address** is not counted. An artist who posts one picture alone and then again in a set gives it two pixiv IDs; Danbooru refuses the second file as a duplicate, so its post keeps the first ID and a search for the set's ID does not find it (posts 12859213, 12859227 and 12859230: a set of three that reads 2/3, 2026-12-26). Danbooru's upload page knows by the file itself, which the script does not have.
- **Answers shared between tabs** are read when a tab starts and when it is returned to. A tab that stays in front does not learn what another tab was answered meanwhile (the manager can tell it, with `GM_addValueChangeListener`, which is one more `@grant` and was not asked for); it asks Danbooru itself, as before.
