# JavaScripts

![license](https://img.shields.io/badge/license-MIT-green)
![javascript](https://img.shields.io/badge/javascript-ESNext-yellow)
![typescript](https://img.shields.io/badge/typescript-✓-blue)
![platform](https://img.shields.io/badge/platform-Userscript-orange)
![build](https://img.shields.io/badge/build-Vite-646CFF)

A collection of UserScripts developed by **AkaringoP** (with Claude Code).

## Scripts

| Script Name | Description | Install |
| :--- | :--- | :--- |
| **[Danbooru Insights](https://github.com/AkaringoP/Danbooru-Insights)** *(moved)* | Injects a GitHub-style contribution graph and advanced analytics dashboard into Danbooru profile pages. Now lives in its own dedicated repository. | [Install](https://github.com/AkaringoP/Danbooru-Insights/raw/build/danbooruinsights.user.js) |
| **[Danbooru Next Random Post](./NextRandomPost)** | Navigates to a random post while preserving search query. | [Install](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/NextRandomPost/NextRandomPost.user.js) |
| **[Danbooru Locate in Gallery](./LocateInGallery)** | Finds the gallery page of the current post using O(1) calculation or parallel search. | [Install](https://github.com/AkaringoP/JavaScripts/raw/main/LocateInGallery/LocateInGallery.user.js) |
| **[Danbooru Mobile Note Assist](https://github.com/AkaringoP/Danbooru-Mobile-Note-Assist)** *(moved)* | A touch-friendly note editor for Danbooru posts: tap or draw a box on each bubble, type, style the text, and send every change at once after a summary. An Embed view draws the notes on the image as Danbooru will, with box color, corners, rotation, order, fonts and shadow. Now lives in its own dedicated repository. | [Install](https://github.com/AkaringoP/Danbooru-Mobile-Note-Assist/raw/refs/heads/build/MobileNoteAssist.user.js) |
| **[Danbooru Grouping Tags](./GroupingTags)** | Advanced tag management system featuring visual grouping, character-first sorting, and Gist synchronization. | [Install](https://github.com/AkaringoP/JavaScripts/raw/build/groupingtags.user.js) |
| **[Danbooru Post Timeline](./PostTimeline)** | Displays the upload timeline of a post — source platform publish date, media asset upload, and post creation — in Danbooru's Information section. | [Install](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/PostTimeline/PostTimeline.user.js) |
| **[Danbooru Bottom-Up Tag Removal](./BottomUpTagRemoval)** | When you remove a tag on submit, offers to also remove its implied parent tags via a confirmation popover. Walks transitive implication chains. | [Install](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/BottomUpTagRemoval/BottomUpTagRemoval.user.js) |
| **[X (Twitter) Danbooru Search and Upload](./XSearchAndUpload)** | Runs on x.com / twitter.com. Shows a Danbooru-presence bar under tweet images and adds a one-click Danbooru upload button; on Danbooru's upload page, tells when someone else posts the image first and blocks a pixel-perfect duplicate. For desktop and mobile. | [Install](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/XSearchAndUpload/XSearchAndUpload.user.js) |
| **[Pixiv Danbooru Search and Upload](./PixivSearchAndUpload)** | Runs on pixiv, on phones and desktops. Shows on every thumbnail and artwork whether it is on Danbooru (a bar on a phone, a line of words on a desktop) and adds a one-click Danbooru upload button; on Danbooru's upload page, tells when someone else posts the picture first and blocks a pixel-perfect duplicate. On a desktop it takes the place of Pixiv Image Searches and Stuff (Mod). | [Install](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/PixivSearchAndUpload/PixivSearchAndUpload.user.js) |
| **[Danbooru Upload Bounty Helper](./UploadBountyHelper)** | Shows on Danbooru's artist pages who is in the Upload Bounty forum thread, with a card of the details. On the thread itself, a list of the artists with search, their main series and an uploader ranking. | [Install](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/UploadBountyHelper/UploadBountyHelper.user.js) |
| **[Danbooru Highlight Important Tags](./HighlightImportantTags)** | Lets users mark the few tags a post really needs — 3 marks for the uploader, 7 for everyone else — and shows them highlighted to everyone running the script. Marks are shared through a small server; verification is a DMail to yourself. | [Install](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/HighlightImportantTags/HighlightImportantTags.user.js) |
| **[Danbooru Mistyped Tag Fixer](./MistypedTagFixer)** | Catches a tag made by a typo right after you save, fixes it in one click, and remembers the fix so the same typo is corrected silently on later submits. Also asks about a wrong pick of the autocomplete and about tag pairs you choose to watch; works on posts, uploads, quick edit and the tag script, with optional sync through your own GitHub account. | [Install](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/MistypedTagFixer/MistypedTagFixer.user.js) |
| **[Danbooru Personal Favorite Pages](https://github.com/AkaringoP/Danbooru-Personal-Favorite-Pages)** *(moved)* | Keeps your own list of Danbooru pages — searches, wiki pages, forum topics, reports — per account, with memos, pins, a custom order, a quick panel (`Shift+L`), export / import and optional sync between devices. Now lives in its own dedicated repository; installs from here move there on their next update. | [Install](https://github.com/AkaringoP/Danbooru-Personal-Favorite-Pages/raw/refs/heads/build/PersonalFavoritePages.user.js) |

## How to Install

1.  Install a UserScript manager extension:
    -   **[Tampermonkey](https://www.tampermonkey.net/)** (Recommended)
    -   **[Violentmonkey](https://violentmonkey.github.io/)**
2.  Click the **[Install]** link in the table above.
3.  Confirm the installation in your extension.

## Build Instructions (for contributors)

Scripts with a build step (**GroupingTags**) require Node.js:

```bash
cd GroupingTags
npm install
npm run build         # runs vitest + tsc + vite build
```

The compiled UserScript is output to `dist/*.user.js`.

**PixivSearchAndUpload** needs Node.js 22 or later:

```bash
cd PixivSearchAndUpload
npm ci
npm run build         # lint, type check, unit tests, then the bundle
npm run test:e2e      # the scenarios in Chromium
```

Its bundle is also copied to `PixivSearchAndUpload/PixivSearchAndUpload.user.js` and committed with the sources, so the Install link above is that file.

**HighlightImportantTags** has no build step for the userscript; its server in `HighlightImportantTags/server` is a Cloudflare Worker (Node.js 22 or later):

```bash
cd HighlightImportantTags/server
npm ci
npm run check        # lint, type check, tests in the Workers runtime
```

Deploying it is described in [HighlightImportantTags/README.md](./HighlightImportantTags/README.md#for-the-operator).

> **Danbooru Insights** has its own repository with its own build setup.
> See [AkaringoP/Danbooru-Insights](https://github.com/AkaringoP/Danbooru-Insights) for instructions.

> **Danbooru Mobile Note Assist** has its own repository.
> See [AkaringoP/Danbooru-Mobile-Note-Assist](https://github.com/AkaringoP/Danbooru-Mobile-Note-Assist).

> **Danbooru Personal Favorite Pages** has its own repository with its own build setup.
> See [AkaringoP/Danbooru-Personal-Favorite-Pages](https://github.com/AkaringoP/Danbooru-Personal-Favorite-Pages). What it left here for older installs is listed in [PersonalFavoritePages/README.md](./PersonalFavoritePages/README.md).
