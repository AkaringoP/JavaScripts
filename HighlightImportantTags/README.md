# Danbooru Highlight Important Tags

A UserScript for [Danbooru](https://danbooru.donmai.us/) that lets users mark the few tags a post really needs — "this post is about this", "this tag must be here" — and shows those marks to everyone who runs the script.

Every post has **10 marks**: **3 for its uploader** and **7 for everyone else**. The idea comes from pixiv, where the tags an artist sets on upload cannot be changed by others. The feature was first suggested on Danbooru in [topic #28983](https://danbooru.donmai.us/forum_topics/28983); this script is a working version of it.

## At a Glance

- **Shared.** Marks are kept on a small server, so everyone with the script sees the same ones. Reading needs no login.
- **Two kinds.** Community marks are a **yellow** row with a ☆ star; any verified user can add or remove them. Uploader marks are a **purple** row with a 🔒 lock; only the uploader can change them.
- **Leaves the tag list alone.** The icons sit over the end of each row and take no room, so no tag wraps and no row moves.
- **Undo.** Re-mark a tag within an hour of removing it yourself and the old mark comes back as it was, with its original owner and date, if its kind has a free slot (otherwise it is a new mark).
- **History.** *History → Important tags* in the sidebar shows who changed what, merged per user per hour like Danbooru's own tag history. Tags link to their wiki pages. The server knows users only by id, so the script asks Danbooru for their names when you open the history.
- Desktop and phone. Light and dark themes.

## Install

1. Install a UserScript manager: **[Tampermonkey](https://www.tampermonkey.net/)** (recommended) or **[Violentmonkey](https://violentmonkey.github.io/)**.
2. **[Click here to install](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/HighlightImportantTags/HighlightImportantTags.user.js)**
3. Confirm the installation. The script talks to one server, `hit-api.akaringop.workers.dev`, which the manager lists as a connection.

## Usage

### Seeing marks

Open any post. Marked tags are highlighted in the sidebar tag list. Hover an icon for who marked it and when. To draw them, the script asks the server for that post's marks each time you open a post.

### Marking (logged-in users)

- **Desktop**: hover a tag row and click the outline at its right end. Click a star to remove it.
- **Phone**: tap **☆ Mark tags** at the right of the first tag heading; the outlines appear, each joined to its tag by a light dashed line. Tap one to mark, or tap a star to remove it. **Done** hides them again. Outside **Mark tags** a tap on a marked icon changes nothing and tells you to turn **Mark tags** on.
- A tapped row is shaded from the moment it is pressed until the server answers, so you can see which tag you hit (slide your finger off to cancel).
- **Uploaders** see a 🔒 outline while one of their 3 slots is free. Clicking one of their marked tags (on a phone, in **Mark tags**) opens a small menu: convert it to the other kind, or remove it.
- When a slot kind is full, the server says so and nothing changes.

### When a marked tag leaves the post

Anyone can edit a post's tags, so a marked tag may be removed and come back later.

| | Uploader mark | Community mark |
|---|---|---|
| While the tag is gone | Kept but hidden, and still holds its slot | Hidden; dropped at the next mark or conversion on the post |
| When the tag returns | Shown again as it was | Shown again only if it was not dropped |

Only the uploader is told about their hidden marks, in a line above the tag list with a **Release** button. With all 3 uploader slots held and one hidden, marking a tag offers to replace the hidden one.

### Verification

The first time you mark a tag in a browser, the script asks you to verify your account. It then:

1. gets a one-time code from the server,
2. sends a **DMail from your account to yourself** with that code,
3. lets the server read that one DMail by its share link to confirm it was you,
4. moves the DMail to your deleted DMails, whether or not the check passed.

If you get emails for new DMails, Danbooru also emails you a copy of it. The code in it expires after 10 minutes. The server sees the code and nothing else: no password, no API key, no cookie, and it does not keep the DMail's link. You stay verified in that browser for 90 days. Danbooru accounts need to be at least 7 days old.

## Limits

| Limit | Value |
|---|---|
| Changes by one user | 30 per 10 minutes, 300 per day |
| Removing other users' marks | 20 per hour, 60 per day (undone ones don't count; moving one into the uploader slots counts) |
| Changes to the same tag on the same post | 4 per day |
| Requests to change marks by one user | 30 per minute, 1,000 per day, refused ones included |
| Verifications started in one browser | 3 per hour, 6 per day |
| Verification attempts from one connection | 20 per hour (for IPv6, per /64; 100 per hour per /48) |

## Privacy

The server stores, for each change: the post id, the tag, the kind of mark, your Danbooru **user id** and the time. These make up the public history. For verification attempts it keeps the user id, the outcome and two hashes of the IP address (for IPv6, of its first 64 and first 48 bits) made with a key that changes every day, for 30 days, only to limit repeated attempts; a daily job deletes older ones. To count requests it keeps a counter per user id and day, deleted the next day. It does not store names, DMail contents, tokens or which posts anyone viewed.

## Moderation

The server has admins; for now that is only its operator, the author of this script. An admin can remove any mark, undo one user's changes, block a user from marking (the user is shown the reason and how long it lasts) and pause all changes. The limits above do not apply to admins. Admins verify the same way as everyone, and what they change on a post shows in its history under their own user id. They cannot act on your Danbooru account, and the server keeps no IP addresses for them to see. If your marks were removed or you were blocked by mistake, open an issue on GitHub.

## For the operator

The server is a Cloudflare Worker with a D1 database, in [`server/`](server). Admins are the Danbooru user ids in `server/wrangler.toml` (`ADMIN_USER_IDS`).

### Deploying

From `server/`, on a machine logged in with `npx wrangler login`:

```
npm ci
npx wrangler d1 migrations apply hit --remote   # only when a migration was added; always before the deploy
npx wrangler deploy
```

A daily Cron Trigger (in `wrangler.toml`) deletes verification attempts older than 30 days and old request counts; it shows under the Worker's *Settings → Triggers*.

Setting up from nothing: `npx wrangler d1 create hit` and put its id in `wrangler.toml`; apply the migrations; set the signing key with

```
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))" | npx wrangler secret put TOKEN_SECRET
```

and deploy. Until the key is set the server refuses every write. Set `OPERATOR_USER_ID` to your own Danbooru id: Danbooru asks for it in the user agent of requests from hosting providers.

### Moderating

Admins verify like everyone else; admin actions need a verification from the last 24 hours and the script asks again when needed.

- **History → Important tags** on a post: **Block…** a user (with a reason shown to them, for 1, 7 or 30 days or until lifted) or **Revert since…** their changes from that point on, marks their adds pruned included (a preview first; a tag is put back only while it is still as they left it, so tags in another state now are left alone). Marks that did not fit their slots are tried once more at the end. A tag that ended up as they left it after others changed it in between is put back too, and a mark put back whose tag has since left the post is cleaned up on the next add.
- Admins cannot be blocked.
- **`/important_tags`** on Danbooru: the admin page. Freeze all changes, see and lift blocks, look a user up, and see changes by day, the most active users and posts, and verification results.
- **Rotating `TOKEN_SECRET`** (`wrangler secret put TOKEN_SECRET` with a new value) logs everyone out. Last resort.

## Development

- Userscript checks (Playwright with Chromium, from the repository root):
  `node --test --test-concurrency=1 HighlightImportantTags/test/*.test.cjs`
- Server checks, from `server/`: `npm run check` (lint, types, tests in the Workers runtime).

## License

MIT
