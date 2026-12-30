# X (Twitter) Danbooru Search and Upload

A userscript for x.com that tells you, for every image in a tweet, whether it is already on [Danbooru](https://danbooru.donmai.us), lets you start an upload of that image with one tap or click, and tells you on Danbooru's upload page when someone else posts the image first. It works on the mobile web version of X (Firefox for Android + Tampermonkey), where it is built for one-handed use, and on a desktop (Chrome or Firefox + Tampermonkey).

[**Click here to install (v2.4.1)**](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/XSearchAndUpload/XSearchAndUpload.user.js) — requires [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).

## Quick start

1. Install the script and open x.com.
2. Log in to Danbooru in the same browser. The script works logged out, but more slowly (see [Accounts and limits](#accounts-and-limits)).
3. Scroll. Under each tweet's images a thin bar appears, one segment per image, and each image gets a small round Danbooru button in its top-left corner.

## The status bar

The bar sits between the images and the reply / repost / like row. Each state has its own shape as well as its own colour, so it reads in bright light and without colour vision. The colours are X's own for the theme you use (a brighter green on a dark theme, a deeper one on a light theme).

| Segment | Meaning |
| :--- | :--- |
| Solid green | On Danbooru |
| Green diagonal stripes | The tweet is only partly on Danbooru (fewer posts than images) |
| Red outline | Not on Danbooru |
| Faint red outline | Photo grid only: probably not on Danbooru, still being checked |
| Blue dashes | The lookup failed |
| Thin grey line, pulsing | Checking, or waiting until the tweet is near the screen |

The bar only shows the state; it opens nothing. For details (how many posts, or why a lookup failed), tap a segment on a phone, which shows them next to it for a moment, or point at it with a mouse. Opening the post, uploading and retrying are done with the button on the image and with the button in the photo viewer (below).

The script finds posts by their **source**: a tweet counts as posted when a Danbooru post names that tweet (or that image file) as its source. Two consequences:

- An image uploaded from another site (Pixiv, Fanbox, …) shows as *not on Danbooru*. Danbooru's own duplicate check on the upload page still catches identical files.
- When only some images of a tweet are posted, the bar cannot tell which ones: every segment shows stripes, labelled for example `1 of 4 images posted`. Use the upload button of the image you care about; if that exact file is already posted, Danbooru sends you to the existing post.

A tweet shown as *not on Danbooru* or *partly posted* is looked up again when it comes back onto the page more than 10 minutes later, in case someone has posted it since.

### On a profile's Media tab

Each photo in the grid gets one bar along its bottom edge. It is green as soon as any post exists for that tweet (there are no stripes here), red when there is none, and grey until that is known. The script first asks Danbooru for everything posted from that author. That turns the posted photos green together and the rest **faint red: probably not on Danbooru**. Each faint one is then checked by itself, from where you are in the grid and four requests at a time, and turns full red once that is confirmed. Now and then one turns green instead: a post that names the tweet in another way (the author's earlier user name, or only the image file). When the script meets posts of two tweets under an earlier name, it asks once for everything posted under that name too. An author with more than 2000 posts gets no faint red; those photos stay grey until each is checked. While you scroll fast through the grid nothing is checked; the checks start where you stop. Video and GIF tiles get no bar. A tap or click on a bar here opens the photo, like the rest of its tile. Open a photo for the exact, per-image answer and the upload button.

## The upload button

Tapping or clicking the button on an image opens Danbooru's upload page for **that image only**, with the tweet set as its source. The whole tweet is opened instead when the image cannot be named exactly: videos and GIFs, images served as `webp`, and tweets whose author name is not in the link.

- The button gets a green ring once its image is known to be on Danbooru.
- The button darkens and shrinks while pressed. After a tap its icon stays dimmed, so you can see which images you have already opened.
- A second tap within 1.5 seconds is ignored, so a double tap does not open two tabs.
- On a phone, a long press offers the browser's link menu; that link always uploads the whole tweet.
- With a mouse, `Ctrl`+click, `⌘`+click and a middle click open the upload page in a background tab. The link in the right-click menu uploads the whole tweet.

## In the photo viewer

When you open an image full screen, one button in the bottom-left corner stands for the image you are looking at and follows you as you move through the photos. Its border shows the state (solid green: on Danbooru, dashed green: tweet partly posted, solid red: not on Danbooru, dashed blue: lookup failed, dotted grey: checking). Tap or click it to open the post, to upload that image, or to retry, depending on the state.

## While you upload

On Danbooru's upload page the script keeps asking, every 2 seconds while the tab is shown, whether the image you are about to post has become a post. If someone else posts it while your form is open, a message with a red edge says **Sniped just now: post #…** and stays until you tap or click it, which opens that post, or close it with its cross.

- Nothing is said of an image that was posted before you opened the form (Danbooru's page says that itself), nor of the post you make.
- A file whose pixels are exactly those of a post already (Danbooru's **Pixel-Perfect Duplicate**) cannot be posted: the script switches the Post button off and says so above Danbooru's badge, which leads to the post.
- Only for uploads from X. Uploads from other sites are left to the scripts for those sites.

## After you upload

Come back to X and the tweet is checked again by itself. The bar keeps its old state and pulses while this runs.

- Returning to the X tab checks at once, and a few more times over the next minute if the post is not there yet.
- With the upload page in a window of its own next to X, clicking into the X window or moving the mouse back over the page checks too (at most once every 15 seconds).
- A tweet stays watched until its post shows up, for up to 30 minutes and 12 lookups.
- Every X tab that shows the tweet does this, not only the one the upload was opened from. Open a tweet in a tab of its own, upload from there, and the profile's Media tab or the timeline you came from turns green when you go back to it.

**Like** on a tweet also re-checks it, whether you press the button or, on a desktop, use X's `L` shortcut on the focused tweet. This can be turned off in the menu.

## Menu commands

Open your userscript manager's menu on x.com:

| Command | What it does |
| :--- | :--- |
| `Danbooru URL (<host>)` | Use another Danbooru host. Enter a full URL; the page reloads after a change |
| `Like = re-check: on / off` | Turn the Like trigger on or off. Applies at once |
| `XDSU legend` | Shows the meaning of the five bar states |

## Accounts and limits

Danbooru limits how many search terms one request may hold, and the script reads your limit and sizes its requests to it:

| Account | Tweets per request |
| :--- | :--- |
| Not logged in | 2 |
| Member | 3 |
| Gold and above | 6 |

Messages you may see near the bottom of the screen (centred in a desktop-sized window, in the bottom-left corner on a phone and in the photo viewer):

- **Not logged in to Danbooru – lookups limited.** Tap it to log in. If you *are* logged in and still see it, your browser is not sending Danbooru's cookie with the script's requests; lookups still work, two tweets at a time.
- **Danbooru safe mode is on – only rating:g posts are visible.** Posts with other ratings will show as *not on Danbooru*. This comes from your account setting or from using `safebooru.donmai.us`.
- **Danbooru blocked the request – open Danbooru once.** Usually a browser check on Danbooru's side. Open Danbooru in a tab or window, pass the check, and come back to X.

A message that comes up while the X tab is in the background waits until you look at the tab.

## What is not covered

- Images inside quoted tweets.
- Userscript managers that only provide the promise-style `GM.*` API (Userscripts for Safari on iOS, Greasemonkey 4).
- If you also run a general "upload to Danbooru" script that supports X, you will see its button as well (typically at the end of the action row). The two do not interfere; exclude x.com in that script's settings if you want only one. This script needs no other for X: it has the upload buttons and, on Danbooru's upload page, the notice when an upload is sniped. Where Upload To Danbooru (Mod) gives that notice too, its copy is hidden.

## For maintainers

Single file, no build step: `XSearchAndUpload.user.js`. The sections in the file, in order: Danbooru's upload page (the one section that runs there, and the only one), config, styles, helpers, toast, state, DOM scan, search queue, account check, coloring, clicks and failures, photo viewer pill, re-check after an upload, Like trigger, long sessions, MutationObserver and polling.

### How a lookup works

1. A scan walks the `article` elements that are tweets of their own (not the article of a quoted tweet, which sits inside another tweet or a `div[role="link"]` quote frame), identifies the tweet from its own permalink, and creates one bar segment and one **ref** per media tile. A ref is `{tweetId, imageHash, photoIndex, bar, btn, …}` and lives in `imageRefs`. A scan runs when an element is added inside a tweet, or one that is or holds a tweet or a media image; on a 2 s poll, which catches every other change; and on return to the tab.
2. Each tweet id is queued. A batch is `GET /posts.json?limit=100&only=id,source,is_deleted,is_banned&tags=status:any ~source:*<id>* …`. Results are sorted back to tweets by parsing each post's source exactly, so the wildcard cannot mis-assign a post. The id stands by itself because with `status/` in front a lookup took four times as long (see 2.4.1 in the history); an id under 15 digits (a tweet from before late 2010) is still asked for as `~source:*status/<id>*`, since so short a number is in other sites' addresses too.
3. A tweet with no post gets a second lookup per image by media hash (`~source:*media/<hash>*`), which finds older posts whose source is the raw image URL. The segment is shown red in the meantime and turns green if this finds something.
4. A photo-grid tile (a link to `/status/<id>/photo/<n>` outside every `article`) is a ref with `grid: true`. On that author's own profile (the first path segment of the page names them) it also carries the author's name, and the author is looked up first: `status:any source:*/<user>/status/*`, 200 posts a page, up to 10 pages, filed by tweet id in `authorCache`; a full first page is followed by pages 2-3 together, then 4-7, then 8-10, and no further page is read once the author's tiles have left the page. A post found there makes the tile green; a tile it leaves open waits for that lookup to end and then goes through steps 2 and 3. Until its own lookup answers, such a tile is `missingWeak` (faint red) when the author lookup reached the author's last post (`complete`), and `searching` otherwise (more posts than were read, or the lookup failed). A user name, other than the author's, that tiles' own lookups find on posts of `AUTHOR_ALIAS_MIN_TWEETS` tweets becomes an alias of the author (`learnAliases`, at most `AUTHOR_MAX_ALIASES`; one post may carry a source typed by hand): its posts are read the same way into the same map, and the tweet lookups still queued for tiles it answers are dropped. On any other grid (search results, where every tile may have another author) there is no author lookup and the tiles go straight to steps 2 and 3. The author lookup only ever proves "posted" (the author may have changed their name, and a post's source may be the raw image URL); "probably not posted" is shown but always checked. Only grid tiles read it: the viewer button looks its tweet up itself.
5. `applyColors()` turns cache state into segment state. It is the only code that writes segment state to the DOM, and it writes only when its per-ref key changes.

### On Danbooru's upload page

The header also matches `*://*.donmai.us/uploads/*`. On such a page the script runs its first section, `watchUpload()`, and returns before anything of X: no menu, no account check, no styles of the bars.

- The page is read once: the media asset of the form (`.upload-container[data-media-asset-id]`) and the post's source (`#post_source`). Without a form (an upload still being fetched, one of several files), or with a source that is not a tweet or one of its media files (`X_SOURCE_RE`), nothing is asked and nothing is added. Only the asset's number goes into the address asked for.
- A pixel-perfect duplicate (`.upload-pixel-perfect-duplicate-warning`, drawn with the page as a badge and as a line under the button) is blocked and not watched: `blockUpload()` disables the Post button, which stops Enter and Danbooru's Ctrl+Enter too, and puts the reason (`.xdsu-blocked`) above the badges. Deleted posts count as well, since Danbooru compares with every post.
- It asks `GET /media_assets/<id>.json?only=id,post[id]` at once and `SNIPE_CHECK_MS` after each answer, one request at a time and none from a hidden tab. A post in the first answer was there before the form opened: nothing is said. A post that appears after the file was seen without one is someone else's: one notice (`.xdsu-sniped`), and no more requests. After the form is submitted the post that appears is the user's own.
- The notice stays until its link is used (the post opens in a new tab) or its cross. The style added with it hides the notice of Upload To Danbooru (`.ex-utb-posted-toast`), which tells the same.
- The section is self-contained: it comes before the constants of the rest and uses none of them.

### Rules that must keep holding

- **One request at a time, except on a photo grid.** `flushPending()` is called only from the `scheduleFlush()` timer. Wake the queue with `scheduleFlush()` or, to lift a pause, `resumeQueue()`. While a grid tile is in the page, `runLookups()` keeps up to `GRID_PARALLEL` tweet and hash lookups in flight: one that answers paints its tiles and its place goes to the next, chosen by where the viewport is then. After a 429 or a block the tab is back to one, and a lookup that was waiting to retry goes back into the queue instead of retrying into the pause. Account checks and author lookups run without tweet or hash lookups beside them (an author lookup sends several of its own pages at once). While a grid scrolls faster than `SCROLL_FAST_SCREENS_PER_S` no tweet or hash lookup is started, so the lookups in flight when the scroll stops are not ones for tiles that have passed.
- **The viewport decides.** `takeBatch()` takes keys whose segment is within one screen height of the viewport, nearest first. Farther keys stay queued without a request; keys with no connected segment are dropped from queue and cache. "In the DOM" does not mean "on screen": X keeps many tweets mounted.
- **Cache writes are guarded.** `runBatch()` captures the entry objects before it awaits and writes only into entries that are still the same object. A refresh may delete an entry while its request is in flight.
- **A retry keeps the entry object** (`retryEntry()`), so `tries` and `at` survive and the guard above passes.
- **Segments are `<span role="img">` elements from creation** and are never replaced; only their state, label and `data-match-url` change. Refs point at the element, so swapping it would orphan the ref. A segment swallows clicks and taps (they would otherwise land on the photo or the Like button); a tap shows its label as a tip (`showTip()`), a mouse click does nothing. A photo-grid bar takes no clicks at all: they go to the tile.
- **Markers are not trusted blindly.** An article is skipped as done only while its bar is in place before the Like row, has one segment per tile, and every tile still has its button.
- **A tweet is identified by its own permalink**, never a quoted tweet's (`div[role="link"]`), and the page URL is a fallback only for the focal tweet of a detail page.
- **Both of X's markups are matched.** Until December 2026 X marked tweets and their parts with `data-testid` (`tweet`, `tweetPhoto`, `like`, …) and the time with `<time>`. Its current web app has no `data-testid` at all: a timeline tweet is `div[role="article"] > article[role="none"]`, the focal tweet of a tweet's page `div[tabindex="-1"] > article`, a photo is `a[data-engagement-action="media"]`, the action row's buttons sit in `[data-engagement-action="reply|retweet|like|…"]` inside `[role="group"]`, the time is a link whose id ends in `-time`, and a quoted tweet is an `article` inside `div[data-slot="embedded-tweet-frame"][role="link"]`. The selectors are the constants next to `ARTICLE_SELECTOR`; the keyboard focus now sits on the element around the article (`articleOf()`). X rolls such changes out gradually, so keep the old selectors until they are gone everywhere.
- **The per-image upload URL is built only from known facts**: the media hash, a `jpg`/`png` format read from the image URL, and a tweet URL that names the user. Danbooru downloads exactly the format it is given, so guessing uploads a converted file.
- **Response handling** (`classifyResponse()`): a tag-limit 422 splits the batch and lowers the batch size; 401/403 and 429 pause the queue for 60 s; other 4xx fail without retry; 5xx, timeouts and network errors retry once, then back off 30 s / 2 min / 10 min. A return to the tab lifts a pause and retries at once; a window focus does so at most once per `RETURN_GAP_MS`.
- **Returns are counted against returns.** A return noticed while the tab stayed visible (focus, the mouse coming back) re-checks only if no return did so in the last `RETURN_GAP_MS`. The timed re-checks that follow a return to the tab do not count: the post may have been made since.
- **Nothing is sent from a tab that has never been shown**, and toasts show only while the tab is visible.
- **Only the user's own tap opens a tab, and only an address the script holds.** A script in the page (X's, or another extension's) can click the script's elements and write on them, and a tab the manager opens is not held back by the browser as a page's own would be. So the upload button, the viewer button, a toast and the notice on Danbooru act on `isTrusted` clicks only, and what they open comes from the script (the tap handler's own values, `pillDoes`, the toast queue), never from `href` or a `data-` attribute read back. The `href` on an element is for the long-press and right-click menus.
- **Nothing leaves the browser except to the Danbooru set**: tweet IDs, media hashes and, on a profile's Media tab, the profile's name (`posts.json`), a request for the account's profile, and on Danbooru's upload page the asset's number. A tap opens Danbooru with the image's and the tweet's address. The script reads no cookie and no storage of the page, and what it reads of the profile is `id`, `tag_query_limit` and `enable_safe_mode`.
- **Layout follows the viewport width, press behaviour the pointer type.** The toast's place depends on `min-width`; button sizes and hover cues depend on `pointer` and `hover`.
- **No timers when idle**: the viewer's URL watcher runs only while the viewer is open, and nothing reschedules a flush while only out-of-range keys are queued.

### Danbooru behaviour the script relies on

Checked against the Danbooru source in November 2026.

- A post uploaded from a tweet has `https://x.com/<user>/status/<id>` as its source: no `/photo/N`, no media hash. This is why "posted" is judged by counting posts against images.
- The search-term limit is 2 logged out, 3 for Members, unlimited from Gold; `source:` costs one term each and `status:` is free. `/profile.json` answers logged out too and reports the limit (`tag_query_limit`, `null` meaning unlimited). It is asked for whole: `only=` cannot name `enable_safe_mode` (the settings are listed for the answer as strings, `User::ACTIVE_BOOLEAN_ATTRIBUTES`, and `only` picks by symbol in `ParameterBuilder`; seen on the live site on 2026-12-01, logged out). The profile holds the name, the blacklist and other settings, no e-mail address and no API key (`UserPolicy#api_attributes`).
- `source:` matches without regard to case, and a page holds at most 200 posts.
- Danbooru itself sets no rate limit on reading (only on writing). What sits in front of it is unknown, which is why a 429 or a block ends the parallel lookups for the tab.
- `uploads/new?url=<image URL>&ref=<tweet URL>` uploads that one image with the tweet as its source.
- Safe mode adds `rating:g` to every search on the server side; it cannot be switched off per request.
- New posts are searchable immediately.
- The page for posting one uploaded file is `UploadPostComponent`: `.upload-container[data-media-asset-id]` around `form.upload-form`, whose `#post_source` holds the source Danbooru worked out. A media asset has at most one post, the one of its file, and a second post of the same file is refused; `/media_assets/<id>.json?only=id,post[id]` tells the post (`app/components/upload_post_component/`, `app/models/media_asset.rb`, `app/models/post.rb`, checked at `bbd9f40`).

### Values worth knowing

| Name | Purpose |
| :--- | :--- |
| `MAX_QUERY_BATCH` | Upper bound on tweets per request, whatever the account allows. Measured 2026-12-26 with the old search term: 12 tweets took 7 s, 24 ran into Danbooru's time limit |
| `BARE_ID_MIN_DIGITS` | Shortest tweet id asked for by itself, without `status/` in front |
| `GRID_PARALLEL` | Lookups in flight at once while a photo grid is in the page |
| `AUTHOR_PAGE_SIZE`, `AUTHOR_MAX_PAGES` | Size and number of the pages an author lookup reads |
| `AUTHOR_MAX_ALIASES`, `AUTHOR_ALIAS_MIN_TWEETS` | Earlier user names of an author that get a lookup of their own, and the tweets a name must be seen on first |
| `AUTHOR_CACHE_MAX` | Authors whose posts are kept in a tab left open for long |
| `SCROLL_FAST_SCREENS_PER_S`, `SCROLL_FAST_HOLD_MS` | The scroll speed above which a photo grid starts no lookup, and how long after the last fast step that holds |
| `RECHECK_DELAYS_MS` | Delays of the re-checks after returning from an upload |
| `WATCH_MAX_CHECKS`, `WATCH_MAX_AGE_MS` | How many lookups, and how long, a tweet is watched after an upload |
| `RETURN_GAP_MS` | Shortest time between two re-checks caused by focus or the mouse coming back |
| `PROFILE_MAX_AGE_MS` | Age past which the account check is repeated on a return, and up to which another tab's check is taken over |
| `RESULT_MAX_AGE_MS` | Age past which a "not posted" or "partly posted" result is looked up again when the tweet is mounted again |
| `CACHE_MAX_ENTRIES`, `CACHE_TRIM_TO` | Bound on the lookup results kept in a tab left open |
| `ERROR_BACKOFF_MS`, `PAUSE_MS` | Retry back-off and the length of a queue pause |
| `TOAST_BOTTOM`, `PILL_POS` | Position of the toast and of the viewer button on a phone; tune these on a real phone |
| `WIDE_MIN_WIDTH_PX`, `WIDE_TOAST_BOTTOM` | Viewport width from which the toast is centred, and its height there |
| `SNIPE_CHECK_MS`, `SNIPE_TIMEOUT_MS` | On Danbooru's upload page: the wait between two questions about the file, and when a request counts as lost |
| `TIP_MS`, `TIP_GAP_PX` | How long the tip of a tapped segment stays, and its distance from the bar |
| `SMALL_TILE_PX` | Tiles lower than this keep the 32px upload button |

Stored with `GM_setValue`, and so shared by every X tab:

- `booru` (host URL), `likeRecheck`, `detectedBatch` (last known batch size).
- `watch`: tweets awaiting a re-check after an upload. An entry stays for 30 minutes, so that every X tab that has the tweet in its page can take it up at its next re-check (`adoptStoredWatch`); a tab that saw the post count rise, or made 12 lookups, is done with the entry for itself (`watchDone`) and leaves it stored.
- `accountCheck`: the last successful account check (host, time, batch size, logged in or not, safe mode; no id or name). A tab that starts or comes back takes it over when it is at most 10 minutes old, logged in and without safe mode. So a tab opened within 10 minutes of logging out shows the "not logged in" message only after its own next check.

### Verifying a change

x.com (login wall) and Danbooru (browser check) cannot be driven from automation, so changes are verified in the harness under `test/`: Playwright Chromium, stub `GM_*` functions (the request stub returns controlled status codes and bodies), synthetic tweet markup that matches the script's selectors, and the script injected unmodified. The default page is a phone (360x800, touch); `run_desktop.js` uses desktop pages (1280x800 and 1920x1080, mouse, no touch).

```bash
cd XSearchAndUpload/test
node run_all.js              # every scenario against ../XSearchAndUpload.user.js, about 10 minutes
node run_lookup.js current s8_tag_limit   # one file, one scenario
```

It needs Playwright with Chromium (`npm i -g playwright && npx playwright install chromium`, or point `NODE_PATH` at a `node_modules` that has it). Several scenarios wait in real time (60 s queue pauses, retry back-off); `run_lookup.js` alone takes about 8 minutes, and `run_all.js` runs the files side by side and prints the time of each. After a change, run the files that cover it; run everything when the queue or other shared code changed, and before a release.

| File | Covers |
| :--- | :--- |
| `run_core.js`, `run_core_extra.js` | Happy path, remounts, refresh races, tweet identification |
| `run_fixes.js` | Icon fallback, video/GIF tiles, the URL setting, failed hash lookups |
| `run_upload.js` | Re-check after an upload, the Like trigger, the upload button, per-image upload URLs |
| `run_lookup.js` | Response handling, retries, account limits and the shared account check, queue order, toasts |
| `run_scroll.js` | The viewport-first queue, with tweets that stay mounted while the page scrolls |
| `run_matching.js` | Judging by post count, labels, photo numbers |
| `run_bar.js` | The display-only bar and the tip a tap shows, state shapes and contrast, menu commands |
| `run_markers.js` | The observer, bars and buttons restored after re-renders |
| `run_viewer.js` | The photo viewer button |
| `run_desktop.js` | Desktop pages: mouse clicks and modifiers, hover and focus, returns by focus and mouse, hidden tabs, long sessions, the photo grid and its lookups (author pages, faint red, earlier user names, fast scrolls), hostile post sources, uploads opened from another X tab, the `L` key, the toast's place. A grid scenario that expects an author lookup must set the page path to that author's profile |
| `run_sniped.js` | Danbooru's upload page: the notice when someone else posts the file first, the block of a pixel-perfect duplicate, and what the script stays out of there |
| `run_markup2026.js` | X's markup without `data-testid` (December 2026): timeline and focal tweets, quoted tweets, videos and GIFs, the upload button, the Like button and the `L` key, the photo grid under the app's Tailwind base styles, and the look of 2.3.0 under X's theme colours |
| `x-dom-probe.user.js` | Not a test: a userscript for the real site. Its "probe" button records the selectors and an outline of the tweets on the page, to copy or save. Use it when X changes its markup |
| `compare.js`, `compare_dom.js` | Run two versions on the same page and diff requests and DOM; for changes that must not alter behaviour |
| `perf.js` | Cost of one scan on a page with 25 media tweets; `--viewport` picks the page size, `--churn` adds unrelated DOM changes |

To compare against an earlier version, put a copy next to the runners (`git show main:XSearchAndUpload/XSearchAndUpload.user.js > base.user.js`) and run `node compare.js base,current`; every runner takes such names in place of `current`. Copies named `*.user.js` and the `out/` folder are ignored by git.

When writing a scenario, keep tweets mounted and laid out near the viewport, as on the real site, or queue behaviour is not exercised. A phone page needs x.com's `width=device-width` viewport when its layout width matters (`run_viewer.js` adds it); without it Chromium lays the page out 980px wide. Things only a real browser can show: tap accuracy in Firefox for Android, X's own overlays and the viewer's layout, whether the manager sends Danbooru's cookie, and whether the browser reports the mouse coming back to a window that is not focused.

### Style

The script follows the [Google JavaScript Style Guide](https://google.github.io/styleguide/jsguide.html): 80 columns, JSDoc on every function, line breaks after operators. It lints clean with `eslint-config-google` apart from two kinds of report that are expected: `new-cap` on the `GM_*` calls, and `max-len` on the metadata block and the embedded icon, which cannot be wrapped.

### History

The November 2026 audit rewrote most of the script in steps:

| Commit | Change |
| :--- | :--- |
| `3477ab1` | Broken behaviour: 404 icon, lookups stuck grey, a race on refresh, button rebuild loop, video tiles, URL setting |
| `0f658fa` | Re-check after returning from an upload, per-image upload, upload button rework |
| `d1ede33` | Response handling and retries, account limit detection, smaller responses, toast |
| `1d4e53c` | Lookups ordered by distance to the viewport |
| `039c900` | "Posted" judged by post count; photo numbers read from links |
| `c265499` | Tappable bar, shape per state, menu commands |
| `3387c1e` | Cleanup, restore of bars and buttons after re-renders |
| `e56e78d`, `0cbf6cb` | Photo viewer button, header fields |
| `3897d86` | Scenario harness under `test/` |
| `c701738` | Google JavaScript Style: 80 columns, JSDoc, operator placement |

All of the above was released together as **2.0.0**.

**2.1.0** made the script at home on a desktop and added the photo grid:

| Commit | Change |
| :--- | :--- |
| `130e917`, `9d0badb` | Desktop pages and scenarios in the harness; runners exit promptly |
| `51e3604`, `8a4982c` | Re-check on window focus and when the mouse comes back; watched tweets outlive the first minute; toasts wait for a visible tab |
| `07e3668` | Account check shared by tabs; nothing sent from a tab never shown |
| `0d877ec` | Stale "not posted" results looked up again; caches bounded |
| `528f898`, `cb565db` | Hover and focus cues, modifier and middle clicks, the `L` shortcut |
| `fc57e90` | Scans only for changes that can touch a tweet or the viewer |
| `b606ee0` | The bar only shows the state; it no longer acts on taps |
| `a6f1bfa`, `82d1e65`, `391d46b` | Bars on a profile's photo grid; lookup by author; parallel lookups there |
| `b224839` | The toast's place in a desktop-sized window |

**2.2.0** added the notice on Danbooru's upload page when someone else posts the file first, for uploads from X (`@match *://*.donmai.us/uploads/*`). With it Upload To Danbooru (Mod) is no longer needed for X.

**2.4.2** switches the Post button off on Danbooru's upload page for a pixel-perfect duplicate from X, with the reason above Danbooru's badge. It was a part of UploadBountyHelper before.

**2.4.1** asks Danbooru for a tweet by its id alone (`source:*<id>*`), not by `source:*status/<id>*`. The word in front of the number cost most of the time. Measured on the live site on 2026-12-26 with a Contributor account, each form two or three times: one tweet 0.94 s with the word and 0.39 s without (an empty request took 0.2 s); six tweets in one request 4.5 s and 1.2 s; eight single requests at once 1.2 s and 0.5 s. The same measurement settled the size of a request: 12 tweets in one took 7 s and 24 ran into the 9 s time limit, so it stays at 6. A source written `…/statuses/<id>` is found now too. The two other searches were measured the same day and left as they are. An image by its hash took 0.23–0.27 s with `media/` in front and 0.23–0.24 s without, six in one request 0.26–0.35 s either way: nothing to gain, and no sign that a common word in a term is slow by itself (why `status/` before a long number is, the measurements do not say). A page of the author lookup took 0.31–0.72 s as `source:*/<name>/status/*` and 0.25–0.37 s as `source:*/<name>/*` (six authors, 5 to 112 posts); the shorter form would also bring every post of other sites that has the name between two slashes (`deviantart.com/<name>/art/…`), which could fill the 10 pages before the tweets are read, so 0.2 s a page was not worth it. Scenario `d34_bare_terms` in `test/run_desktop.js`.

**2.4.0** makes a profile's photo grid answer sooner. Until then a tile the author lookup had no post for stayed grey until that lookup had read every page, one after another, and the tile's own lookup had answered (three tweets a request for a Member). Now such a tile is faint red as soon as the author lookup has reached the author's last post, and its own lookup only confirms it. The author's pages after the first are read several at once, up to 10 instead of 5 (2000 posts). A post found under another user name starts a lookup of that name, so an author who changed the name does not need a lookup per tile. No lookup is started while the grid scrolls fast. A failed page of the author lookup is asked for once more, as a failed tile lookup always was. An answer from Danbooru is read more strictly: an item without a whole-number post id is left out. A post's source is text anyone on Danbooru can edit, and one that carried a name every object has (`constructor`, `__proto__`) in the place of the media hash broke the whole hash lookup it was answered in (in 2.3.0 and before): the other images of that lookup then stayed *not on Danbooru* for good. The results are now sorted in a `Map`, and a lookup whose own code throws shows as failed instead of waiting. Author lookups are dropped from memory past 20 authors, and a stored watch entry needs a tweet id made of digits. A tweet opened for upload from one X tab is now re-checked in the other X tabs that show it too, when you return to them; until then only the tab the upload was opened from did, and it removed the stored entry once it saw the post. With every request answered after 0.6 s in the harness, the tiles on screen had a colour after 2.2 s instead of 2.8 s (an author with 300 posts) and 3.1 s instead of 5.5 s (over 1000 posts), and at once instead of after 0.9 s where a fast scroll stopped. Danbooru's limits were read at `danbooru/danbooru` commit `b63e8c6`: a `source:` term counts against the search-term limit (2, 3, or none from Gold), unlike `pixiv:`, which is why tiles cannot be asked for a hundred at a time as PixivSearchAndUpload does.

**2.3.0** restyles the controls after that app. The upload button and the viewer button are round, translucent and blurred like X's own media buttons, and answer a press at once (darker and smaller, springing back with X's timing); the upload button sits 8px inside the media's round corner. A tapped button dims only its icon. The bar's segments have round ends and are 6px thick on touch screens too (8px before, in the same 24px strip); the bar takes X's theme colours (`--x-green-600`, `--x-red-500`, `--x-blue-600`, `--x-fg-secondary`), with the former palette as the fallback. What sits on a photo cannot know its background, so the button's ring, the viewer button and the photo grid's bar bring a dark backing and bright colours of their own (the grid bar's green was about 1.3:1 against its backing over a white photo, and is about 6:1 now). Toasts and the tap tooltip use the page's font. The `L` key now also re-checks a tweet when the focus is inside the tweet it quotes. The look was checked on x.com's server-rendered pages with X's stylesheet.

**2.2.2** (released together with 2.3.0) follows X's new web app of December 2026, which dropped every `data-testid`: without them no tweet was found on the timeline or a tweet's page, so neither bars nor upload buttons appeared there (the photo grid and the viewer button kept working). The app is also styled with Tailwind, whose base styles make every element `border-box`; that squashed the state inside a photo-grid tile's bar to 0px, so the grid's bars all looked the same. The grid bar now keeps `content-box`. Videos and GIFs have no link in the new markup, so they had lost their segment and button; their tile is now the element two levels above the `<video>`. The new markup was read from x.com's server-rendered pages (logged out, mobile); `run_markup2026.js` rebuilds it.

**2.2.1**: buttons, toasts and the notice act on the user's own tap only, and open the address the script holds. Before, a script in the page could write its own address on the viewer button or a toast and click it, and the script opened that address in a new tab. The scenarios that clicked from a page script now ask the harness for a real click (`userClick` in `test/h.js`).

`@version` in the header and the `VERSION` constant must be changed together.

### Open items

- The markup of December 2026 was read from pages x.com renders for a logged-out visitor. Where the logged-in app differs (sensitive media, a tweet that mixes photos and a video), run `test/x-dom-probe.user.js` on the real site and compare.
- In the photo viewer, *on Danbooru* and *not on Danbooru* differ only by border colour, as do *partly posted* and *lookup failed*. The bar does not have this problem.
- When the tweet is not mounted underneath the viewer, the image for a per-image upload is taken from what is on screen, and the whole tweet is opened when that is uncertain. This was checked against the desktop viewer's markup in Chrome; the phone's was not captured.
- On a desktop the script was tried by hand in Chrome only. The desktop scenarios also pass in Playwright's Firefox (`XDSU_BROWSER=firefox node run_desktop.js`) except `d16_hover_focus`: on the synthetic page the Tab key does not move on from the upload button there, with 2.0.0 as well. Whether that happens on the real site in Firefox was not checked.
- 500px, the width from which the toast is centred, is taken to be where X drops its bottom navigation; it was not measured.
- The `L` shortcut is not handled inside the photo viewer, where no tweet has the focus.
- Only a profile's photo grid was seen on the real site. Whether X's other photo grids (the media tab of a search) use the same markup was not checked; where they do, they get bars too, looked up tile by tile.
- A page of an author lookup that fails is asked for once more after 1.5 s. If that fails too, the author is not tried again for 10 minutes, and that grid's tiles are looked up one by one.
- On the photo grid a partly posted tweet shows green, and an author with more than 2000 posts is read only that far; that grid's tiles are then looked up one by one, without the faint red.
- The notice on Danbooru's upload page was checked on a page built from Danbooru's templates, not on the real one.
- Possible additions that were left out: lookup results shared between tabs or kept across a page reload, and telling apart the images of a partly posted tweet.
