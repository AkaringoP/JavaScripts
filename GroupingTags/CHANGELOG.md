# Changelog

All notable changes to **Danbooru Grouping Tags** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - Unreleased

### Removed
- The Gist sync and import. Groups stay in the browser they were made in. The script deletes the GitHub token it kept; the gist itself stays in your GitHub account, where you can delete it and revoke the token.

### Changed
- A group that is not closed, or whose name the syntax does not allow, stops the submit with a message. Before, `Name[` was sent to Danbooru as a tag and the post's saved groups were deleted.
- `Name[tag]` without a space inside the brackets is a tag, not a group, and a space before the bracket (`Name [ tag ]`) stops the submit with the same message. Typing `[` after a name still adds the spaces.
- Group colors keep away from the colors of Danbooru's tag categories, so a group no longer looks like an artist or a character. Most groups get a new color.
- The on/off switch stands at the right end of the Rating row, above the end of the tag box. On a phone it has a line of its own.

### Fixed
- Editing a post that has a tag with brackets (`00_qan[t]`, `under_night_in-birth_exe:late[st]`) no longer removes that tag and adds a piece of it.
- The tag box works with Danbooru's "Colored tag input" beta feature: it was two lines high with the text drawn twice.
- Typing `[`, `]` or Tab in another field (Source, a comment) is left alone.
- A group may be called `constructor`, `toString` and the like.
- A tag typed with upper case letters stays in its group after the save.
- A backslash typed before a tag's bracket is taken out when the post has no groups, too.
