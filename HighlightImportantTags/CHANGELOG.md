# Changelog

All notable changes to **Danbooru Highlight Important Tags** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.5] - 2026-12-03

Script only; the server is unchanged.

### Changed
- The dashed line is drawn only for empty outlines in **Mark tags**, lighter and sparser (6px dashes, 10px apart). Marked rows have their colour and no line.

### Added
- A tapped row is shaded while its icon is pressed and until the server answers, so a wrong row shows before the finger lifts. The shade is grey, so a yellow row does not turn green. Desktops get it too.

## [0.3.4] - 2026-12-03

Script only; the server is unchanged.

### Changed
- The line between a tag and its icon is dashed, with longer dashes and wider gaps (12px dashes with round ends, 4px apart) instead of dense dots.

## [0.3.3] - 2026-12-03

Script only; the server is unchanged.

### Added
- On phones, a grey dotted line joins each shown icon to its tag, so it is clear which row an icon belongs to. None where the tag reaches the icon, and none on desktops.

## [0.3.2] - 2026-12-03

Script only; the server is unchanged.

### Fixed
- On phones, tapping the lower part of a mark's icon marked or opened the tag below it: the touch area reached into the next row, which is drawn on top. Each icon is now as tall as its row, and its touch area grows only sideways.
- On phones, a tapped row kept showing an empty outline outside **Mark tags** that could not be tapped.

## [0.3.1] - 2026-12-03

Fixes from the security and performance review. Needs the server's migration `0002` and a deploy.

### Changed
- Writes wait up to 20 seconds for the server (reads still 8); after a write with no answer the script reads the post's marks again and redraws.
- The verification dialog and DMail say the DMail is moved to your deleted DMails, and that Danbooru emails a copy to users with DMail emails on. The deletion is sent so that it finishes even if the tab closes.
- Runs on `https://` pages only, and never sends cookies to the server.
- Answers other than the post's marks (history, admin pages, reverts) are checked before they are drawn; a malformed one shows "could not be read". A revert stops on an answer without a valid cursor.
- The verify button, the admin buttons and the block form ignore clicks and submits made by other scripts in the page.
- A revert tries the marks that did not fit their slots once more at the end.

### Server
- Limits hold for requests sent at the same moment; write requests are limited to 30 a minute and 1,000 a day per user, refused ones included; a tag name is checked, and an already marked tag refused, before Danbooru is asked.
- Moving someone else's mark into the uploader slots counts as removing it; an add that replaces a mark counts as two changes.
- Verification: at most 20 attempts an hour per connection (per IPv6 /64) and 100 per IPv6 /48, counted exactly and without logging the refused ones; no per-user lock any more, so nobody can lock someone else out; a block is told only to the blocked user; Danbooru's answers are checked for their shape.
- A revert puts back what the user's adds pruned, works on reverts of any size, removes marks before it puts others back, and is planned from the marks as they are now, so a second account cannot shield changes from it. Admins cannot be blocked.
- Verification attempts are deleted after 30 days by a daily job; every answer is JSON, never cached; POST bodies must be JSON of at most 4 KB, and reading stops there.
- Lighter queries for the admin overview, the user page and the history; the user page no longer counts pruned marks as removals.

## [0.3.0] - 2026-12-02

First version for testing on the live site, with its server deployed.

### Added
- Marks shown in the post sidebar: up to 3 uploader marks (purple, lock) and 7 community marks (yellow, star), with who marked each tag and when.
- Marking, removing and converting marks; the uploader's menu; release and replace for uploader marks whose tag left the post.
- Re-marking a tag within an hour of removing it brings the old mark back as it was.
- Verification by a DMail to yourself, deleted afterwards; 90-day tokens per browser.
- On phones, empty outlines appear only after **Mark tags** is tapped.
- *History → Important tags* in the sidebar: the post's changes, merged per user per hour.
- Admin tools: block, revert a user's changes, freeze all changes, remove any mark, and an admin page at `/important_tags`.
