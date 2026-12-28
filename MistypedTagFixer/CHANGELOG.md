# Changelog

All notable changes to **Danbooru Mistyped Tag Fixer** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.1] - 2026-12-28

### Fixed
- **A card that was missed comes back.** The questions after a save were shown once, on the page right after it: leave that page without answering (a link clicked too soon, the next upload started) and the cards were gone when you came back. A question not answered is now kept in the tab (`sessionStorage`, `mtf:held`) for 5 minutes after the post's page is left, and asked again when the page opens again in that time, by the back button, a link or a reload. The card is the one shown before; a card that counts a pick as a habit counts it when answered, as before, and nothing is looked up again but a typo card's similar tags. A typo card left after its pair was saved comes back at "Fix this post now?".
- A question is let go when its card is closed (Close all included) or its post fixed, when its tag is no longer on the post, when the lists answered it meanwhile (the tag ignored, the pick kept, the watch pair removed or its other tag on the post too), and 5 minutes after the page was left or its tab last hidden. Up to 20 posts are kept at a time.
- A page the browser shows again as it was left (the back/forward cache) follows the same rule: the cards answered meanwhile on the post's page opened anew, and all of them after the 5 minutes, are taken away, their picks not counted.
- When the page is left while Danbooru's answers are still awaited (1.1.0: up to 4 seconds), the questions that wait for none are kept the same way.

### Changed
- Reloading the post's page asks again what was not answered (1.0.0: a reload asked nothing).

### Known limits
- Not on post lists (quick edit, the tag script): their cards are shown once, as before.
- The questions are kept for the tab: the post's page opened in a new tab does not ask again.
- A card asked again is the one drawn before: a pick that became a habit since, by other saves, is still asked about.
- A question that waited for Danbooru's answer when the page was left (a pick being looked up) is not kept; its pick is looked up again at the next save, as in 1.1.0.

## [1.1.0] - 2026-12-16

### Added
- **Menu items picked by place** (Typo list page, Settings; the first 3 by default): a tap on one of the autocomplete menu's first items is noted, not only on the first. A pick from any of these places can be asked about as a slip (below); the 1.0.0 pick card still comes for the first item only.
- **Typing habits.** Each pick whose tag the save added is counted as a pair of typed text and tag, with the day last used, in the userscript manager's storage (`mtf:habits`; not synced, never sent). It counts when no card asks about the tag, or the card is closed at its question (Dismiss, Don't ask again, ×; not Close all, not once a fix was started); a tag script's pick once a page. Up to 10,000 pairs; when full, those used fewer than 10 times go first; a pair unused for 90 days is forgotten. The Typo list page shows how many are kept and has **Forget typing habits**.
- **Slips of a key.** A pick from any of the places noted whose text is one neighbouring key off from what you usually type for another tag gets the pick card, with that tag to swap in (the other tag taken at least 3 times, and 3 times as often as this pick plus one). Only for a text of 5 letters or more that put in a tag on 1,000 posts or fewer, not one taken by habit. Neighbouring keys: the letters of a computer's and a phone's keyboard, and a computer's number row and punctuation keys, with Shift or without. On post pages and post lists; no request to Danbooru.
- **Slips looked up.** After a save on a post's page, a pick of 4 letters or more that put in a tag on 1,000 posts or fewer, and that the typing habits say nothing about, is looked up on Danbooru: the tags whose names start with the text one key off (`/tags.json` `name_regex`, one request), then, for the 3 with the most posts, how often each and the picked tag go with the post's largest copyright tag, then its largest character tag (`/counts/posts.json`, at most 10 a save; the picked tag's count taken one lower, this post being in it), then the post counts alone; at most 5 searches a save, one pick after another. A tag 10 times as common with the copyright or the character, or with 100 times the posts, gets the pick card. The picked tag's count is not taken one lower when the pair was counted in the last 5 minutes, as Danbooru may answer from its cache: those pairs are kept in the userscript manager's storage (`mtf:slip-counts`). The save's cards wait for the lookups, 4 seconds at the longest, and no request is sent after that. A pick whose lookup gave no answer (a failed request, a count not known, the save's requests used up, not done in time) is not counted as a habit, and is looked up again the next time; when the page is left while Danbooru's answers are awaited, the picks that wait for none, and that no card would ask about, count at once. Not on post lists.
- **The script's name and version** at the foot of the Typo list page.

### Changed
- A save's note carries up to 100 autocomplete picks, each with its place in the menu. The picks that may be asked about stay at 20, as in 1.0.0, and the others never push them out.
- A pick taken 3 times or more for the same text is trusted and asks nothing, the 1.0.0 pick card for the first item included.
- Typo list page, Settings: each setting's note is in a tip behind an ⓘ at the end of its row, shown under the pointer or after a tap or a click, instead of a line of text under it.
- The log of the 1.1.0 test builds (`mtf:slip-log`) is deleted from the userscript manager's storage after the first save with a pick.

### Known limits
- Two tabs saving at the same moment can lose one count of the typing habits, or the slip lookup's note of a pair counted (the picked tag's next count in 5 minutes is then taken one lower).
- With a full record of 10,000 habits, a save with 20 picks takes about 0.21 s to check and 0.15 s to count and write, measured in Chromium slowed 4 times with every habit used 3 times or more (0.12 s and 0.07 s with 5,000).

## [1.0.1] - 2026-12-13

### Fixed
- The **Typo list** link by the tag counter of the edit and upload forms is back. Danbooru rebuilt its tag box on 2026-12-11 (`TagEditorComponent`), and the counter the link was put in is no longer there; the link now goes beside the new counter. Cards, silent correction and the Typo list page itself were not affected.

## [1.0.0] - 2026-12-07

First release.

### Added
- **Typo card.** Right after a save, a general tag the save added that is on 3 posts or fewer is asked about, with similar tags to pick from or a field for the correct tag (with Danbooru's autocomplete). The pair is saved, and **Fix now** takes the typo off the post and puts the correct tag on, leaving the other tags alone.
- **Silent correction.** Saved typo pairs are replaced in the tag box when Submit or Update is pressed: upload form, post edit form, quick edit and the tag script. Only plain tags; `-typo`, `char:typo` and metatags stay as written.
- **Watch pairs.** For two real tags that get mixed up: when the first is added, a card asks whether the second was meant, and swaps them on request. Nothing is replaced without asking.
- **Pick card and kept picks.** When Tab or a tap took the autocomplete's first item and that tag does not start with the typed text, the other tags the menu had are offered after the save. **Don't ask again** keeps the pick.
- **Ignored tags.** A typo card's **Don't ask again**.
- **Questions box.** The cards of a save in one box at the top right, three at a time by default, foldable.
- **Post lists.** Quick edit and the tag script are followed on `/posts`: one card for each tag whatever number of posts it went on, a fix for all of them, and the tag script corrected first.
- **Typo list page** at `/typo_list`: the four lists with a filter, adding and removing, the setting for the questions shown at once, and sync.
- **Sync through GitHub** (off until turned on): the lists in one secret Gist of the user's own GitHub account, by GitHub's device flow or a pasted token.

### Permissions
- The header asks for `GM_xmlhttpRequest`, `GM_getValue`, `GM_setValue`, `GM_deleteValue` and the hosts `github.com`, `api.github.com`, `gist.githubusercontent.com`, for sync only. A userscript manager may ask about them on install or update. With sync off the script talks to Danbooru only.

### Known limits
- Nothing is checked while typing.
- A typo pair's first tag is checked to be no real tag (more than 3 posts) only when the pair is added. If the name becomes a real tag later, it is still replaced on submit; the pair's use count on the Typo list page is the only trace.
- On a post list, a click whose answer comes back after a card's fix has finished is not fixed with the others.
- Cost grows with the lists. Measured with all four lists at 2,000 entries and 5,000 remembered removals each (1.49 million characters, Chromium slowed 4 times): a submit takes about 0.6 s and showing the questions 0.5–0.7 s (0.05 s and 0.2 s with empty lists); the Typo list page opens 8,000 unfolded rows in 1.1 s, redraws them on every filter key, and takes 1.2 s for a removal. Worth another look when a list passes 1,000 entries.
- The lists share Danbooru's `localStorage` (about 5.2 million characters) with other scripts on the site. Full lists reach that only with tag names of 60 characters on average; then saving says "Could not save this.", the form is still sent, and sync keeps failing.
- No sharing of lists between people, and no export or import: sync is the one way from browser to browser.
