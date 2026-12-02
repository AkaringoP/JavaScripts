# Changelog

All notable changes to **Danbooru Highlight Important Tags** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
