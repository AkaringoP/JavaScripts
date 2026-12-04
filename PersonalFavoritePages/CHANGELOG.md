# Changelog

All notable changes to **Danbooru Personal Favorite Pages** are documented in this file, every release included. The README's Changelog lists the major and minor versions only.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Dates are UTC, the day the release reached `main`.

## [2.4.0] - 2026-12-04

Written against Danbooru's code at danbooru/danbooru `03c4210` (2026-12-03; the styles checked later at `bbd9f40` are the same there), and GitHub's device flow and Gist API as they answered on 2026-12-03.

### Changed: permissions
- **The script now asks your userscript manager for more than before** (`@grant none` until v2.3.x): `GM_xmlhttpRequest`, `GM_getValue`, `GM_setValue` and `GM_deleteValue`, with requests to `github.com`, `api.github.com` and `gist.githubusercontent.com` (`@connect`). They are for sync through GitHub only, which is off until you turn it on; with it off, nothing is sent to GitHub. **Your manager may show the new permissions when it updates the script, or ask the first time sync reaches GitHub**: allow them to use sync.

### Added
- **Sync through GitHub.** Turn it on in **Help & Settings → Settings**, connect with GitHub's code (or a token you make), and the list stays the same on your devices: when a page opens, when you come back to the tab, every 5 minutes, and a few seconds after a change. It goes through two secret Gists in your own GitHub account, one with the list encrypted (AES-GCM) and one with its key; neither names the other, nor your Danbooru account. Each device connects once and merges its own list in; the newer change wins. Another Danbooru account in the same browser turns it on with one press.
- The Settings row shows the GitHub account and the last sync, says why a sync failed and what to do, and has **Sync now** and **Turn off…** (which can also delete the two Gists). **Connect again…** shows when GitHub refuses the token, or 7 days before a token from GitHub's page expires (the quick panel says so too).
- While sync is on, removed pages are kept as removal records for a year, so every device hears of them. A device away for longer asks first: **Merge all** or **Follow the synced list**.
- Importing your own Backup offers to turn sync on, until you dismiss the hint.
- **Undo** on the message after removing pages, from anywhere they are removed. A page saved again or changed by a sync meanwhile is left as it is.
- **Don't ask again** on the question before removing a page, and **Ask before removing a page** in Settings to turn it back on.
- **Move up** and **Move down** in a page's `⋯` menu (custom order).
- **NEW pages first in the panel** in Settings: off, the pages marked NEW keep their place with the label.
- **Select all** and **Select none** in the preview of an import that adds pages.
- After a daily check, a line above the list names the pages that newly need a look, until you dismiss it.

### Changed
- The Export choice **Sync / Backup** is now **Backup**. **Share** files carry the saved pages' addresses and titles only, with memos only if you tick **Include memos**: no pins, dates, watches or account id.
- Questions open in a window of the script's own instead of the browser's, and the page behind any of its windows stays still: keys, Tab and the browser's find in page stay in the window. A single ticked page is removed as from its row.
- The list page's view settings are a filter box with a magnifier and chips: the order, its direction, **New items** (was **New only**) and **Stale** (was **Stale only**), each with a count. The quick panel has the same top, and shows a page's memo in italics under its address; on a PC, pointing at a memo shows it whole.
- On a phone: the memo unfolds in a box under the card; ticking fills the round mark with waves; a card lifted by `≡` shows a ring until it is let go; no **New** pill beside the filter.
- A forum post's or comment's memo holds the message's own words up to a memo's 1,000 characters.
- Windows fade in and out; the phone's panel slides with a fade; Help's topics fold smoothly, and the browser's find opens the topic it finds the words in.
- A faint bell says what to leave out of a sorted search to watch it; pages that can never be watched have no bell.
- Messages stay longer; colours meet contrast guidelines in both themes; buttons on touch screens are at least 44px.
- On the upload page `Shift+B` and `Shift+L` are Danbooru's (they dock its window); use the navbar buttons there. The script's keys also wait while one of Danbooru's own windows, such as `?`, is open.
- Titles and memos are cleaned the same way whether saved, edited or imported.

### Fixed
- The save rules read an address the way Danbooru routes it, so `/login.html`, `/settings/` and the like are refused as their plain forms are.
- An upload or message-writing page (`/uploads/new`, `/uploads/batch`, `/dmails/new`) that Add imports from another file comes without what follows its `?`, so opening it never starts an upload or fills in a message.
- A deleted or banned post makes a search NEW only when the search shows it to you. Clicking NEW on a search with `or` opens only the new items.
- A wiki page whose tag is a number opens and is checked as Danbooru reads it, and order metatags such as `ordfav:` are found wherever they stand in a search.
- A forum topic's latest page is found with at most 200 posts to a page, as Danbooru allows.
- Typing in the tag box no longer stalls on many bracketed tags, and a memo edited while its flag's panel is open shows at once.
- Moving a page while the list changes in another tab moves the page you meant; a slow double click on the bookmark no longer closes the save dialog; closing Danbooru's edit window no longer leaves an empty flag row.
- A swipe in the phone's panel no longer turns the page, and a tap in the phone menu or a drag in a window no longer pulls to refresh.
- The list page, the filter, the quick panel and the NEW dot are much faster with thousands of pages.
- Keys reach the topmost window when windows are stacked, and the focus comes back where it was.
- The phone's list keeps its row stripes, and the daily checks are saved after each batch.


Written against Danbooru's code at danbooru/danbooru `03c4210` (2026-12-02; the forum's read state at `bbd9f40`) and tested against the answers danbooru.donmai.us gave on 2026-12-03 without an account. The forum's read state was checked there logged in.

### Added
- **Watch for new items.** The bell on a list row watches a post search, a list Danbooru shows newest first (versions, notes, comments, forum posts, tag aliases and implications, BURs, mod actions, users and more), or a tag's wiki or artist page, which watches the posts with its tag. Up to 30 pages can be watched.
- When the list page or the quick panel opens, each watched page is asked about at most once every 10 minutes, and **NEW** marks one with items made after the newest you saw on this device. **Click NEW to open only those.** Opening the page itself also counts as seeing them.
- **NEW on saved forum topics** while Danbooru has them as unread for your account, like the forum's own New label. Opening the topic clears it.
- **New only** on the list page. The quick panel lists the pages marked NEW first, under **New**, and a dot on the panel button in the navbar says some page shows NEW.
- A faint bell says why a page cannot be watched. Editing a watched page into an address that cannot be watched says, before you save, that it stops the watch.
- Watches go with your own Sync / Backup exports; what you have seen stays on each device. Export files keep their format: v2.2 and v1.x import them and leave the watches out.
- Help has a topic on NEW, and the README lists every request the script makes to Danbooru.

## [2.2.0] - 2026-12-03

Written against Danbooru's code at danbooru/danbooru `317f586` (danbooru.donmai.us ran `8980b0a`, an ancestor, on 2026-12-03) and tested against the answers danbooru.donmai.us gave that day without an account.

### Added
- **Pages that changed on Danbooru.** Once a day the list page asks Danbooru about the posts, pools, forum topics, forum posts, comments, artists, BURs and wiki pages' tags you saved, and labels what changed, on the list page and in the quick panel: **Deleted**, **Banned**, **Locked**, **Unavailable** (gone, or hidden from your account), a BUR's **PENDING** / **APPROVED** / **REJECTED** / **FAILED**, a topic's **N PENDING**, **DEPRECATED**, **EMPTY** and **ALIASED → tag**. Gone pages and approved or rejected BURs fade; deprecated and empty tags are struck through.
- A page saved, edited or moved since its last check is checked the next time the list page opens, whatever the day.
- **Stale only** on the list page lists just the pages that need a look. After a check, one message names the pages that newly do, and what moved.
- **ALIASED → tag** on a saved wiki page whose tag was aliased to a tag that is not an artist's: **Replace with** the new tag's wiki, **Keep as it is**, or **Remove** (click the label, or `⋯` on a phone). Opening the old wiki page shows the same choice in a band at the top. Keep holds until the tag is aliased somewhere else.
- An artist entry merged into another when its tag was aliased moves to that artist.
- Help has a topic on the labels, Stale only and aliases.

### Changed
- **A saved wiki page whose tag was aliased no longer moves to the new tag on its own unless the tag is an artist's**, neither in the daily check nor when the old page is opened. It asks instead (above). An artist's wiki page still moves.
- The quick panel's pick starts at the page you are on when it is saved and listed, not at the first page.
- The database is now version 2, with a store for what the checks found; your saved pages are unchanged. **Once v2.2.0 has opened it, v2.1.x and older cannot**: going back to an older version leaves the list unreadable until v2.2.0 or later is installed again. A tab still running an older version stops reading the list until it is reloaded.

## [2.1.1] - 2026-12-03

Follows Danbooru as danbooru.donmai.us ran it on 2026-12-03 (danbooru/danbooru `8980b0a`). Version 2.1.0 was written against an older copy of its code (`bbd9f40`, 2026-11-11).

### Fixed
- `ch:tag` and `co:tag` in the tag box now show the tag's memo flag. Danbooru adds the tag for them since `c48ecc8` (2026-11-13); before that it only set the category.
- `-char:tag` (a `-` before any category prefix) now shows the tag's memo flag, like `-tag`. Danbooru reads it as `-tag` since `6b167f9` (2026-11-15).
- An unclosed quote in a metatag (`source:"…`) no longer hides the flags of the tags after it. Danbooru reads each of those words as a tag since `6b167f9`.
- Metatag values read as Danbooru reads them: a quoted value can end in a backslash (`ba568c0`), and `char:"Hatsune Miku"` shows the flag of `hatsune_miku`.
- The daily alias check on the list page and the memo flags' category lookup ask about at most 500 tags at a time. Danbooru answers a longer list with an error since `8f97937` (2026-11-22), so with many saved wiki pages with short names the alias check failed every day.

## [2.1.0] - 2026-12-03

### Added
- **Memos while tagging.** On the upload page and the post edit form, a tag in the tag box whose saved wiki or artist page has a memo gets a flag above the related tags (in the edit dialog, above the tag box). A click, `Enter` or a single tap opens the memo, with Copy memo, Edit memo, Open page and Remove page. A mouse over a flag, or a hold then a slide on a phone, shows its name.
- **Show this memo while tagging** in the save dialog turns a page's flag off. It is off and disabled while the memo is empty.
- **One entry per artist.** Saving an artist's wiki page while its artist page is saved (or the other way round) offers **Move it here** or Cancel. A quick save opens the dialog in that case.
- **Help & Settings** on the list page. Help folds into short topics. Settings holds the memo band, the memo flags, quick save, the latest page and date, and 20, 50 or 100 rows to a list page.

### Changed
- A memo loses the whitespace in front, and whitespace at its end becomes one space, so tags pasted from it don't open Danbooru's autocomplete. Saving, editing and importing all do this.
- The memo band's switch moved from Help to Settings.

### Fixed
- The daily alias check counts its addresses as they are sent (a parenthesis takes three characters), so a batch no longer runs past its limit.

## [2.0.1] - 2026-12-02

### Changed
- The list page's code is split into modules. Nothing changes in use.

## [2.0.0] - 2026-12-02

### Changed
- Rebuilt in TypeScript. Everything works as before.
- The install address moved to the `build` branch. A 1.x install moves over by itself through 1.1.1.

### Fixed
- Phones: only the round box ticks every row on the list page, not a tap anywhere on the "Select all" line.
- Phones: a row's `≡` handle drags only after a short hold, so a quick swipe from it scrolls the page.
- Phones: the panel keeps the page you tapped highlighted while it opens.

## [1.1.1] - 2026-12-02

### Changed
- Transition release at the old install address: its update address is now the `build` branch, so a 1.x install updates to 1.1.1 and then to 2.x. Nothing else changes.

## [1.1.0] - 2026-12-02

### Added
- A saved page with a memo shows it in a band at the top of the page. Click it for the whole memo; Edit and Hide are on the band. **Show memos on saved pages** in Help turns it off.

## [1.0.3] - 2026-12-02

### Fixed
- The export file name keeps letters of any script, so a Korean or Japanese account name no longer turns into underscores.
- When `/favorite_pages` is not Danbooru's 404 page, the list page stands down and gives the tab its own title back.

### Changed
- Sorting by type and filtering are faster with many pages (10,000 pages: 0.41 s to 0.02 s).

## [1.0.2] - 2026-11-01

### Fixed
- While a forum post or comment is being edited, the save item no longer appears in the DText editor's own menus.

## [1.0.1] - 2026-11-01

### Fixed
- The hint shown when saving a `.json` page names the list page's **New** button.

## [1.0.0] - 2026-11-01

### Added
- Saving from the navbar, `Shift+B`, a double-click or long press (saves without the dialog), or a forum post's or comment's `…` menu.
- The list page `/favorite_pages`: pins, custom order, filter, sort and removal across pages.
- The quick panel (`Shift+L`), a drawer on phones.
- Export / Import: Sync with your own export, or Add from anyone's.
- Forum topics saved at their latest page and reports at their latest date; aliased wiki pages followed.
- Help, and the keyboard shortcuts listed on Danbooru's shortcuts page.

[2.3.0]: https://github.com/AkaringoP/JavaScripts/pull/15
[2.2.0]: https://github.com/AkaringoP/JavaScripts/pull/14
[2.1.1]: https://github.com/AkaringoP/JavaScripts/pull/13
[2.1.0]: https://github.com/AkaringoP/JavaScripts/pull/12
[2.0.1]: https://github.com/AkaringoP/JavaScripts/pull/11
[2.0.0]: https://github.com/AkaringoP/JavaScripts/pull/9
[1.1.1]: https://github.com/AkaringoP/JavaScripts/pull/10
[1.1.0]: https://github.com/AkaringoP/JavaScripts/pull/8
[1.0.3]: https://github.com/AkaringoP/JavaScripts/pull/6
[1.0.2]: https://github.com/AkaringoP/JavaScripts/commit/f315954
[1.0.1]: https://github.com/AkaringoP/JavaScripts/commit/c07ae97
[1.0.0]: https://github.com/AkaringoP/JavaScripts/commit/95cdc5d
