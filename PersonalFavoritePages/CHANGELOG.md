# Changelog

All notable changes to **Danbooru Personal Favorite Pages** are documented in this file, every release included. The README's Changelog lists the major and minor versions only.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Dates are UTC, the day the release reached `main`.

## [2.3.0] - 2026-12-03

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

[2.3.0]: https://github.com/AkaringoP/JavaScripts/commits/main/PersonalFavoritePages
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
