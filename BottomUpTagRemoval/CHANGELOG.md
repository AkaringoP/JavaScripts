# Changelog

All notable changes to **Danbooru Bottom-Up Tag Removal** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.3] - 2026-12-24

### Fixed
- The popover came out light on Danbooru's dark seasonal themes: Halloween Night, and the Christmas Night theme Danbooru is about to add. It now follows every dark theme. An account whose Danbooru theme is Auto gets these on October 31 and on December 24 and 25.

## [1.2.2] - 2026-12-06

### Fixed
- **Update / Submit button did nothing on a mouse click** (no popover, no request, button still enabled) while `Ctrl+Enter` worked — a v1.2.0 regression. It needed three things at once: a tag was removed, the removal needs no popover (no parent to offer, or every parent is still implied), and the cached plan was out of date — typically after adding tags through the related-tags list, which changes the tag box without an `input` event, or when clicking within 300 ms of the last keystroke. The fresh check then answered entirely from the per-page implication cache added in v1.2.0, i.e. in microtasks, and after a real click those run while the browser is still dispatching the submit event the script had just cancelled; `requestSubmit()` is a silent no-op there. `Ctrl+Enter` escaped because Danbooru's shortcut calls `.click()` from script, which delays microtasks until the dispatch is over. The re-submit now waits for the next task.
- Replacing a tag with one of its own parents that is already on the post (`grin` → `smile` while `smile` is there, leaving `smile` twice in the box) offered to remove that parent. A tag that occurs more often in the box than it did at page load was typed in this edit and is no longer offered; the parents it still implies are dropped with it, as for any tag that stays.

### Changed
- When the implication lookup fails while the spinner is showing, the "Submit anyway" dialog appears after one round of retries (~7 s) instead of two (~14 s).

## [1.2.1] - 2026-11-15

Follows the server fix for [danbooru#6812](https://github.com/danbooru/danbooru/issues/6812) (commit `6b167f9`): Danbooru now reads `-char:tag` as `-tag`, and parses any other invalid metatag as a regular tag instead of stopping there and removing every tag after it.

### Removed
- The submit-time rewrite of `-<category>:tag` to `-tag` (v1.2.0 workaround). The tag text is submitted exactly as typed.
- The warning popover for `-rating:` / `-source:` / `-newpool:` / `-newfavgroup:` / `-disapproved:` (v1.2.0 workaround). These no longer cost any tags, and the server reports them itself.

### Unchanged
- `-gen:tag`, `-char:tag`, … still count as removing `tag`, so the popover still offers that tag's parents — now matching the server instead of running ahead of it.
- Everything else from 1.2.0.

## [1.2.0] - 2026-11-15

### Removed
- Letter shortcuts `a`–`z` for candidate rows 10–35. Danbooru binds single letters on the post page (`a` / `d` previous / next post, `f` favorite, `e` edit, …) and those fired together with the row toggle — `a` toggled row 10 *and* left the page. Rows beyond the 9th are click-only; `0`, `1`–`9`, `Esc`, `Ctrl+Enter` are unchanged.

### Fixed
- Rewriting an existing tag with a category prefix (`char:tag`, and `gen:` / `general:` / `character:` / `ch:` / `copy:` / `copyright:` / `co:` / `art:` / `artist:` / `meta:`) was treated as removing the tag and opened the popover. The server keeps such a tag, so it is now treated as present (`ch:` / `co:` since danbooru `c48ecc890`, 2026-11-13).
- Negated category prefixes (`-gen:tag`, `-char:tag`, …) now mean "remove `tag`": the popover handles them like `-tag`, and on submit they are rewritten to `-tag`. Danbooru's edit parser rejects `-<category>:` as an invalid tag name, stops parsing at that token, and treats every tag after it as removed — `1girl -gen:solo smile …` would have left only `1girl`. `-tag` is valid on every server version, so the rewrite stays harmless once the server is fixed. The textarea text is rewritten only on submit paths that reach the server; a cancelled popover leaves it as typed.
- A parent present only in prefixed form (`copy:vocaloid`) can now be removed from the popover.

### Added
- Warning popover for negated metatags Danbooru's parser rejects (`-rating:` `-source:` `-newpool:` `-newfavgroup:` `-disapproved:`). They stop the parse just like `-<category>:` — every tag after them would be deleted — but have no valid meaning to rewrite to. The warning lists the offending tokens, the existing tags that would be lost, and a fix-it hint for `rating` / `source`. **Remove it and continue** drops the tokens and starts a fresh submit (the parent-tag popover still runs); **Cancel** / `Esc` return to editing with the text unchanged. There is no "submit anyway".
- The internal submit-bypass flag could stay set when the re-submit dispatched no `submit` event, silently skipping the popover on the next submit.

### Changed
- Implication lookups are memoized for the lifetime of the page. Typing after a removal no longer re-downloads the same implications on every pause.
- API requests ask only for `id`, `antecedent_name`, `consequent_name` (`only=`).
- The upward search stops after 20 levels (safety cap; real chains are far shallower).

## [1.1.1] - 2026-05-02

### Added
- Small `BottomUpTagRemoval v1.1.1` overline label above the popover title (kicker style, center-aligned, muted, plain text). Acts as a pure identity label — no link — keeping the popover's interactive surfaces limited to checkboxes and Submit/Cancel.
- `SCRIPT_NAME` / `SCRIPT_VERSION` constants in the script body, mirroring the `@version` header for Tampermonkey auto-update.
- `.butr-overline` CSS class (centered, 10px, muted, no divider).

## [1.1.0] - 2026-05-02

### Changed
- Maintenance release. **No user-visible behavior change.**
- Removed dead debug exposure block.
- Documented the fragile dispatch invariant in `applyAndSubmit`.
- Dropped the `positionPopover` form-fallback path: when the Submit anchor is lost, the popover now cancels cleanly instead of guessing a position.

### Added
- Console warning when Danbooru's tag-input selector goes missing on a `/posts/{id}` page (selector observability).

## [1.0.4] - 2026-04-26

### Fixed
- Restore-on-Cancel now correctly drops `-tag`-only seed directives, so cancelling really does return the input to its original state when only the subtraction syntax was used.

## [1.0.3] - 2026-04-26

### Fixed
- Cache-hit bypass no longer requires a second Submit press. When the prefetch has already determined that no popover is needed, the first Submit click goes straight through.

## [1.0.2] - 2026-04-26

### Fixed
- `Ctrl+Enter` while the autocomplete dropdown is still open now submits in a single press. Previously the keystroke was consumed by autocomplete and a second press was needed.

## [1.0.1] - 2026-04-26

### Fixed
- Popover now shows for `-tag` subtraction syntax (Method B). Inputs like `pinafore_dress -pinafore_dress` are detected as removals and offered the same parent-cleanup candidates as a plain delete.

### Changed
- Refined popover label wording and per-depth indentation in the candidate list.

## [1.0.0] - 2026-04-26

### Added
- Initial release.
- Confirmation popover for implied parent tag removal — when a tag is removed on submit, candidate parent tags are queried via `/tag_implications.json` and offered for cleanup.
- Multi-step (transitive) implication chain walking, depth-indented in the popover.
- Per-seed sections in the popover; shared parents are cloned across sections and stay in sync.
- "Delete all" master toggle.
- Cascade-uncheck: unchecking a child also unchecks its parents in the same chain (re-checking a parent does not propagate downward).
- Bypass cases: no removals, no implications, or all candidates still-implied by tags you kept — popover is skipped and submit goes through.
- Detection of both implicit removal (text deletion) and `-tag` subtraction syntax.
- Keyboard shortcuts: `Esc` cancel, `Ctrl+Enter` submit, `0` master, `1`–`9` and `a`–`z` for candidate rows. Per-row hint label shown.
- Optional opt-in **Restore removed tags on Cancel** checkbox; preference persisted via `localStorage` key `butr_restore_on_cancel`.
- Fallback dialog with **Submit anyway** / **Cancel** when the implication API fails (3 retries with 1s/2s/4s backoff before fallback).
- Prefetch of BFS work as the user edits, so the popover usually appears with candidates already filled in.
- Original Submit button is disabled while the popover is open to prevent double-submit.
- Works on `/posts/{id}` and `/posts/{id}/edit`. `@grant none`, no extra permissions.

[1.1.1]: https://github.com/AkaringoP/JavaScripts/commits/main/BottomUpTagRemoval
[1.1.0]: https://github.com/AkaringoP/JavaScripts/commits/main/BottomUpTagRemoval
[1.0.4]: https://github.com/AkaringoP/JavaScripts/commits/main/BottomUpTagRemoval
[1.0.3]: https://github.com/AkaringoP/JavaScripts/commits/main/BottomUpTagRemoval
[1.0.2]: https://github.com/AkaringoP/JavaScripts/commits/main/BottomUpTagRemoval
[1.0.1]: https://github.com/AkaringoP/JavaScripts/commits/main/BottomUpTagRemoval
[1.0.0]: https://github.com/AkaringoP/JavaScripts/commits/main/BottomUpTagRemoval
