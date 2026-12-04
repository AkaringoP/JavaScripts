# Danbooru Personal Favorite Pages

A Tampermonkey userscript that keeps your own list of Danbooru **pages** — searches, wiki pages, forum topics, reports, users, posts, anything you open again and again — with a title, a memo and an order of your choosing.

Danbooru's favorites hold posts, and saved searches hold tag searches. This holds the rest: `/post_versions?search[updater_name]=…`, a forum thread you follow, `/reports/posts?…`, the wiki page you keep checking, an API address.

[**Click here to install**](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/build/PersonalFavoritePages.user.js) — requires [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).

Permissions: the list itself needs none. **Sync through GitHub**, off until you turn it on, needs the manager's requests to `github.com`, `api.github.com` and `gist.githubusercontent.com` and its own storage (`GM_xmlhttpRequest`, `GM_getValue`, `GM_setValue`, `GM_deleteValue`), for the sign-in and the token. From v2.4.0 on, your manager may show these permissions when it updates the script, or ask the first time sync reaches GitHub.

## At a glance

- **Save the page you are on** from the navbar or with `Shift+B` — or without any dialog, by double-clicking the button (holding it on a phone).
- **Find it again** in a quick panel (`Shift+L`) that filters as you type, or on the full list page at `/favorite_pages`.
- **Arrange it your way**: pin pages to the top, drag them into order, add memos.
- **See why you saved it**: a saved page shows its memo at the top when you open it.
- **Memos while tagging**: tags with a memo get a flag above the related tags when you upload or edit a post.
- **See what changed**: deleted posts, locked topics, BURs decided, tags deprecated or aliased — the list marks them once a day.
- **See what is new**: watch a search, a list or a tag's posts, and **NEW** shows when items came in since you last looked; saved forum topics show **NEW** while you have not read them.
- **Take it with you**: export to a file or the clipboard, import on another device or from another user.
- **Sync** (if you want it): keep the list the same on your devices through two secret Gists in your own GitHub account, the list encrypted.
- **Per account**: each Danbooru account you log in with has a list of its own.

## Saving a page

| Where | What it does |
| :--- | :--- |
| Bookmark button in the navbar, or `Shift+B` | Opens the save dialog for the page you are on (title, memo). On a page already saved it edits the entry instead. |
| Double-click the bookmark (PC) / hold it for a second (phone) | Saves at once with the suggested title and no memo. A saved page opens the edit dialog instead, so a slip never removes anything. |
| A forum post's or comment's `…` menu | **Save to Favorite Pages**, under Copy Link. The title names the topic or post and the author; the memo holds the message's own words, up to a memo's 1,000 characters (longer, it ends on …). |
| **New** on the list page | Adds any Danbooru address by hand, including `.json` API addresses. |

A few kinds of page can follow their newest state, set by a box in the save dialog:

- **Forum topics** can open at their **latest page** (on by default).
- **Reports** (`/reports/…`) can **end on the latest date**, so a report you saved last month still includes today (on by default when the report already runs up to today).

## The memo on a saved page

When you open a page you saved with a memo, the memo shows in a one-line band at the top of the page. A forum topic saved at its latest page shows it on every page of the topic.

- **Click the band** to read the whole memo, line breaks and all; click again to fold it.
- **Edit** opens the save dialog for the page, and the band follows what you save.
- **Hide** puts the band away until you leave the page.
- **Turning it off**: untick **Memo at the top of saved pages** in **Help & Settings → Settings** on the list page.

The band uses the entry the navbar button already looks up, so it adds no storage reads or requests. Memos are shown as plain text: an address in a memo is not turned into a link.

## Memos while tagging

On the upload page and a post's edit form, every tag you type that has a memo (on its saved **wiki page**, or its **artist page**) gets a small flag in a row just above the related tags: its category's colour on top, the tag's first four letters down the side. Flags follow the tag box as you type, tick related tags or pick from autocomplete.

- **On a computer**: point at a flag to see its full name; click it (or press Enter on it) to read the memo below the row. Click it again, or ×, to close.
- **On a phone**: tap a flag to read its memo; tap it again, or ×, to close. Hold a flag for a moment and slide along the row to read the names one by one; tap the one you stop on to read its memo.
- Under the memo: **Copy memo**, **Edit memo**, **Open page** (in a new tab, so the tags you are typing stay) and **Remove page**.
- A memo is saved without spaces in front, and with spaces at its end cut down to one. End a memo of tags with a space, and pasting it into the tag box will not open the autocomplete.
- **One entry per artist**: when you save an artist's wiki page while its artist page is saved (or the other way round), the save dialog offers **Move it here** (the saved entry moves to this page with its memo, place and pin) or **Cancel**. A quick save opens the dialog in that case. An artist that is still saved both ways (from before, or by an import) shows one flag with a **2** and both memos.
- In the edit window (`Shift+E`), the row sits between "Tags" and the tag box.
- **Turning it off for a page**: untick **Show this memo while tagging** in that page's save dialog; **Memo flags while tagging** in Settings turns them all off. Memos on searches, pools and other pages never show here; they have the band above.

Flags need two things from Danbooru the first time: an artist page's name, and the category of a tag the page does not show. Both are remembered for a week.

## Refused pages

Pages that make no sense to keep are refused with a short reason: login and account-security pages, editing forms, one-time links, error pages, and other sites. Clutter such as `api_key`, `login`, `commit=Search` and the `z=` search marker is removed from saved addresses, so the same search is never saved twice.

## The list page

Open it from **Favorite Pages** in the navbar, the site map ("More »"), or the count on your profile page. It lives at `/favorite_pages`.

- **Filter** by title, memo or address in the box with the magnifier (`q` jumps to it), and **sort** with the chip beside it or under it: custom order, date added, title or type, and the arrow next to it turns the order round (custom order has none). The order you pick is remembered, here and in the quick panel. The **New items** and **Stale** chips keep just the pages marked NEW, or those that changed on Danbooru (below); the number on each says how many.
- **Pin** (the pin icon next to a title) keeps a page at the top in every order. New pages go right under the pinned ones.
- **Custom order**: drag the `≡` handle with the mouse. With a finger, rest it on `≡` until the card pops out with a coloured ring round it, then move it. The `⋯` menu moves a page one place up or down, to the previous or next list page, or to the top or bottom. Pinned pages and the rest each keep to their own part.
- **Removing a page asks first.** Tick **Don't ask again** to remove single pages at once from then on; **Ask before removing a page** in Settings turns the question back on.
- **Undo**: the message after you remove pages (one or several, from the list, the save dialog, a tag memo's panel or an alias's Remove) has an **Undo** button that puts the pages back as they were, memo, place and pin included. A page saved again, or changed by a sync, in the meantime is left as it is.
- **Remove several at once**: tick them and press **Remove selected**; two or more always ask (one ticked is removed as from its row). After ticking a whole list page, **Select all N** takes every match on every page; the question says how many are on other list pages.
- 20 pages per list page (50 or 100 in Settings); the `…` in the page numbers asks for a page to jump to.

## The quick panel

`Shift+L` (or the list button next to the bookmark in the navbar) opens a panel over any page: type to filter, `↑` `↓` to pick, `Enter` to open, `Shift+Enter` for a new tab, `Esc` to close. It has the list page's filter box and order chips, and pinned pages come first with a pin. Under each title come its address and, in italics, its memo; on a PC, point at a memo to read it whole, as on the list page. On a page you saved, the pick starts at that page, so `↑` `↓` reach its neighbours at once. It shows the same labels as the list page (below), and the pages marked **NEW** come first, under **New** (or, with **NEW pages first in the panel** off in Settings, keep their place with the label).

## On a phone

- The bookmark, the list button and the **Favorite Pages** link sit together in Danbooru's menu.
- The list button slides the panel in from the right. Swipe it back to the right, or press **Back**, to close it.
- The list page turns into cards: a round tick on the left, `⋯` (with Edit and Remove) and the `≡` handle on the right, and a **Memo** button that unfolds the memo in a box under the card. The watch bell sits just before `⋯`. A long address shows in two lines; **Edit** shows it whole.
- **New**, **Export**, **Import** and **Help & Settings** are in Danbooru's menu (`☰`), under **Favorite Pages**. An empty list offers **New** and **Import**.

## Sync through GitHub

Your list is stored in the browser, so another browser or device starts empty. Sync keeps the list the same on all of them, through your own GitHub account (a free one will do). It is off until you turn it on, and while it is off nothing leaves the browser.

### Turning it on (first device)

1. On the list page (`/favorite_pages`), open **Help & Settings** (on a phone, in Danbooru's menu `☰`, under **Favorite Pages**), then the **Settings** tab, and press **Turn on…** under **Sync through GitHub**.
2. The window says what sync does. Press **Connect with GitHub**.
3. The window shows a code. Press **Open GitHub**: GitHub's page opens in a new tab and the code is on your clipboard.
   - **PC**: paste the code into GitHub's boxes.
   - **Phone**: pasting may fill only GitHub's first box; type the code as the window shows it, then come back to the Danbooru tab.
4. Sign in to GitHub if it asks, and approve **PFP Sync**. GitHub asks for access to your Gists only, and notes that PFP Sync is not an app of its own: it is this script. The code works for 15 minutes, and the window waits for you.
5. The window makes the two Gists, syncs once and says what came in. Press **Close**.

**Use a token instead** (on the first two screens) connects with a token you make on GitHub's page, if you would rather not use the code: the link fills in the name and the Gists permission, you pick an expiry, press **Generate token**, and paste the token into the window. It stays in your userscript manager on that device.

### The second device, and the ones after

Install the script there, log in to the same Danbooru account, and turn sync on the same way with the **same GitHub account**. The device finds the list your other devices synced and merges its own into it: nothing on either side is lost, and for a page changed on both, the newer change wins. Each device connects once.

Another Danbooru account in the same browser turns sync on with one press of **Turn on**, in the same Gists, without asking GitHub again; each account's list stays its own.

### Once it is on

- **When it syncs**: when a Danbooru page opens, when you come back to the tab, every 5 minutes, and a few seconds after you change the list. A page on `http://` does not sync; open Danbooru over `https://`.
- **Settings** shows the GitHub account, the last sync and, if it failed, why and what to do. **Sync now** syncs at once and says what changed.
- **Connect again…** shows up when GitHub refuses the token, and from 7 days before a token you made on GitHub's page expires (the quick panel says so too). A token from **Connect with GitHub** does not expire.
- **Removed pages** are kept as removal records for a year while sync is on, so every device hears of the removal. A device that has not synced for over a year asks first: **Merge all** brings back pages the others removed long ago; **Follow the synced list** removes them here.
- **Backups**: take one now and then all the same (**Export → Backup**). It is your own copy, whatever happens to the Gists.

### Turning it off

**Turn off…** in Settings stops sync for this account on this device. The list here stays as it is, and so do the Gists: your other devices go on syncing. Tick **Also delete the two Gists** to delete them too: every device and account then stops syncing (the other devices say so and offer **Start afresh**).

The script never takes its own access away on GitHub. To do that, revoke **PFP Sync** in GitHub's **Settings → Applications → Authorized OAuth Apps** (the Turn off window links there), or delete the token you made.

### Questions

- **What is a secret Gist?** A Gist is a small file GitHub keeps for you at gist.github.com. A secret one is not listed on your profile and does not show up in searches, but anyone who has its link can open it. Only you can change or delete it.
- **Why two Gists?** One holds your list, encrypted (AES-GCM, 256-bit); the other holds the key that opens it. Neither says where the other is, and the list's file is named by a code made from the key, not by your Danbooru account. One link alone gives no one your list.
- **What if I shared a link by mistake?** The list's Gist alone cannot be read; the key's Gist alone does not lead to the list. If both got out, turn sync off with **Also delete the two Gists**, turn it on again (a new key is made), and press **Start afresh** on your other devices.
- **Can the script see my other Gists?** GitHub's Gist permission covers all your Gists; GitHub has none narrower. The script lists them only to find its own two, and changes or deletes no other.
- **What is sent to GitHub?** The encrypted list (your Backup: titles, memos, order, pins, watches and removal records, but not the labels from the daily checks or what you have seen). Nothing is sent to any other site.
- **Do I need it?** No. Export and Import (below) carry the list over by hand, and the script works the same without sync.

## Other devices and backups

Without sync, **Export** and **Import** (on the list page, or `e` / `i`) carry the list to another browser or device.

**Export** — pick what to take, then how:

- **Backup**: everything, with memos, pins and recent removals. To keep a copy, or to carry the list to another device by hand.
- **Share**: the saved pages' addresses and titles in your order, memos only if you tick **Include memos**. No pins, dates or account id. For another user.
- **Download** saves `danbooru-favorite-pages-<name>-<date>.json`; **Copy** puts the same text on the clipboard, to paste into Import elsewhere.

**Import** — choose the file, drop it anywhere on the list page, or paste the copied text. Nothing changes until you press **Apply** under a preview of what would happen.

- **Your own Backup merges**: for each page the newer change wins — titles, memos, order, pins and removals alike. A page you removed stays removed; re-importing the same file changes nothing.
  "Newer" goes by each device's clock when the change was made, so keep your devices' clocks right. A time later than now in a file is read as now, so a device with a clock running fast cannot win every merge from then on.
- **Any other file only adds pages** (another account's export, or a Share export). Pages you already have are skipped, nothing you saved changes, and pins and watches in the file are ignored. You can untick pages in the preview; a long one shows them 200 at a time, with **Show … more** below. An upload or message-writing page (`/uploads/new`, `/uploads/batch`, `/dmails/new`) comes without what follows its `?`, so opening it never starts an upload or fills in a message.
- **Watches** go with your own Backup, and with sync, like pins. What you have seen stays on each device: a watch that comes from another device starts from what is there when it is first checked.

Imported files are treated as untrusted: they are checked for size before being read, every address goes through the same checks as a page you save yourself (Danbooru only, no `javascript:` links, keys removed), text is stripped of hidden and direction-changing characters, and everything is shown as plain text. If a file claims to be yours but names another account, the preview warns you. Importing your own Backup offers to turn sync on, until you dismiss the hint. Its preview lists every page it would add, change or remove (the first 20 under each heading, then **Show … more**).

## Where your list is kept

- In the browser's own storage (IndexedDB) on `danbooru.donmai.us`, separately for each Danbooru account. Nothing is sent anywhere else unless you turn sync on; then the list goes, encrypted, to your own Gists only. The sync token and key stay in your userscript manager's storage, never in the list or an export.
- Up to **10,000** pages per account.
- When disk space runs low, browsers may clear a site's data. **Export → Protect** asks the browser to keep this list (Firefox asks you to allow it; Chrome decides by itself). Exporting now and then keeps a copy either way.
- Removed pages are kept as removal records for 30 days (a year while sync is on), so that a Backup or a sync carries the removal to your other devices. A removal record keeps the address but neither the title nor the memo.

## Pages that changed on Danbooru

Once a day, when you open the list page, it asks Danbooru about what your saved pages point at: posts, pools, forum topics and forum posts, comments, artists, BURs, and the tags of wiki pages. A page you save, edit or that moves, and one a sync brings in from another device, is asked about the next time you open the list or the quick panel, whatever the day (at once, if the sync comes while one of them is open). Searches and other lists are not checked.

What changed shows as a label next to the title, in the style of Danbooru's forum labels, on the list page and in the quick panel:

| Label | Means | The page is |
| :--- | :--- | :--- |
| **Deleted**, **Banned** | Deleted or banned on Danbooru | Faded |
| **Locked** | A forum topic that takes no new posts | Faded |
| **Unavailable** | Danbooru no longer lists it: gone for good, or hidden from your account (a deleted forum post, a topic above your level) | Faded |
| **PENDING**, **APPROVED**, **REJECTED**, **FAILED** | A BUR's status, or that of the BUR a forum post made | Faded once approved or rejected |
| **2 PENDING** | A forum topic's pending BURs | — |
| **DEPRECATED**, **EMPTY** | A wiki page's tag can no longer be added, or is on no posts | Struck through (still worth reading) |
| **ALIASED → tag** | A wiki page's tag was aliased (below) | — |

- **Stale** (a chip by the filter) shows just the pages that need a look: faded, struck through or aliased. After a check, a line above the list names the pages that newly need one, until you dismiss it.
- **An artist follows on its own.** When an artist's tag is aliased, its saved wiki page moves to the new tag's wiki, and an artist entry merged into another moves to that artist. A title you wrote yourself stays as it is.
- **Any other aliased wiki page asks first**, since an alias can change what a tag means. Click **ALIASED → tag** (or `⋯` on a phone) for **Replace with** the new tag's wiki, **Keep as it is** (asked again only if the tag is later aliased elsewhere) or **Remove**. Opening the old wiki page shows the same choice in a band at the top. Replace is not offered when the new tag's wiki is saved already.

The labels are kept on this device only; exports and sync leave them out, and each device asks for its own (above).

## New items and unread forum topics

The **bell** on a row of the list page watches the page for new items:

- **Post searches** in Danbooru's usual newest-first order (`order:id_desc` too, but no other `order:`, and not `random:`).
- **Lists** that Danbooru shows newest first: post, note, wiki, artist and commentary versions, notes, comments (searched, or listed by comment), forum posts, dmails, tag aliases and implications, BURs, flags, appeals, approvals and disapprovals, replacements, favorites, votes, mod actions, artists, users and bans. Sorted any other way, a list cannot be watched.
- **A tag's wiki page, or an artist page**: the bell watches the posts with that tag.

A search or list that could be watched if it were saved another way (sorted otherwise, a random pick…) shows a faint bell; click it to see what to change. Pages that can never be watched, such as the forum's topic list, have no bell. Up to **30** pages can be watched.

- **NEW** marks a watched page that has items made after the newest one you saw on this device. **Click NEW to open only those** (`id:>N` added to a search, `search[id_gt]=N` to a list); that counts as seeing them. So does opening the page as you saved it (for a wiki or artist page: the posts with its tag, first page).
- **When it is checked**: when you open the list page or the quick panel, each watched page at most once every 10 minutes, one request a second. Turning a watch on starts from what is there now, so nothing is new at first.
- **New items** (the chip beside Stale) lists the pages marked NEW; the quick panel shows them first, under **New**; and a dot on the panel button in the navbar says some page shows NEW.
- **Only posts the search shows you count**: a deleted post, unless your Danbooru settings show deleted posts or the search names a `status:`, and a banned one, unless you are an approver, do not make a search NEW, as Danbooru hides them from the search too.
- **New means made after**: an old post that gains the tag, or a list item that changes, is not new. To catch tags added to old posts, save and watch `/post_versions?search[added_tags_include_any]=tag`.
- If a Sync import brings more than 30 watches, those past the first 30 in your custom order say **Not checked**. Editing a watched page into an address that cannot be watched stops the watch; the dialog says so first.

**Saved forum topics need no bell.** They show **NEW** while Danbooru has them as unread for your account, just like the **New** label on the forum: checked with the watches, all topics in one request. Opening any page of the topic clears it; a topic read on another device clears at the next check.

Favorite Pages only asks when you open the list or the panel, and only whether something is new. For each new comment, wiki edit or pool change on the things you follow, as it happens, use [EventListener](https://github.com/BrokenEagle/JavaScripts) instead.

## Requests to Danbooru

Besides sync (above), which talks only to GitHub and only while it is on, the script asks nothing of any other site, and asks Danbooru only for small JSON answers:

- **Daily checks** (above): a few requests per kind of page, batched, once a day; a page saved, edited or moved since, or brought in by a sync, is asked about the next time the list page or the quick panel opens.
- **Watches and forum topics**: when the list page or the quick panel opens, at most once every 10 minutes for each watched page and once for all saved topics, one request a second across your tabs. One more when you turn a watch on, and one when you open a watched page, to note the newest item you saw.
- **Memos while tagging and watched artists**: the names of saved artists and the categories of tags with memos, each remembered for a week.
- **A forum topic you open at its latest page**: its post count, to find that page.

What the checks find, and what you have seen, stay on this device; exports leave them out.

## Keyboard shortcuts

| Key | Where | Action |
| :--- | :--- | :--- |
| `Shift+B` | Any page¹ | Save this page (or edit it) |
| `Shift+L` | Any page¹ | Open the quick panel |
| `e` / `i` | List page | Export / Import |
| `q` | List page | Focus the filter (Danbooru's own "focus search box") |
| `↑` `↓` `Enter` `Shift+Enter` `Esc` | Quick panel | Pick, open, open in a new tab, close |
| `Ctrl+Enter` / `Esc` | Save dialog | Save / cancel |

¹ Except where Danbooru has the same key: on the upload page `Shift+B` and `Shift+L` dock its window to the bottom and to the left, so use the navbar buttons there.

The keys also show in Danbooru's own keyboard shortcuts window (`?`), under **Favorite Pages**. **Help & Settings** on the list page sums all of this up, and its **Settings** tab turns the memo band, the memo flags and quick save on or off, chooses whether forum topics and reports save at their latest page and date, sets 20, 50 or 100 rows to a list page, chooses whether NEW pages come first in the quick panel and whether removing a page asks first, and turns sync through GitHub on or off.

## Compatibility

- Tested with Tampermonkey on Chrome (Windows) and a userscript manager on Firefox for Android.
- Runs on `danbooru.donmai.us` only; other Danbooru sites have separate storage.

## Changelog

Major and minor versions; every release, fixes included, is in [CHANGELOG.md](CHANGELOG.md).

- **v2.4.0** (2026-12-04) — Sync through GitHub: turn it on in Settings and the list stays the same on your devices, through two secret Gists in your own GitHub account, the list encrypted. The manager may ask about the new permissions on update. **Undo** after removing pages; **Don't ask again** on the remove question; move a page one place up or down; view settings as chips; the Export choice **Sync / Backup** is now **Backup**, and Share files carry addresses and titles only (memos if you tick them).
- **v2.3.0** (2026-12-03) — New items: the bell watches a post search, a list or a tag's posts, and **NEW** marks the pages with items made since you last looked on this device (click it for only those). Saved forum topics show **NEW** while you have not read them. **New only** on the list page, a **New** group at the top of the quick panel, and a dot on the panel button.
- **v2.2.0** (2026-12-03) — Pages that changed on Danbooru: once a day the list page marks deleted, banned, locked and unavailable pages, BUR statuses, a topic's pending BURs, and deprecated, empty and aliased tags, in the list and the quick panel; **Stale only** lists them. Aliased wiki pages that are not an artist's now ask before moving (Replace, Keep or Remove); an artist's pages still follow on their own, merged artists included. The quick panel starts at the page you are on. Once v2.2.0 has run, a browser cannot go back to an older version.
- **v2.1.0** (2026-12-03) — Memos while tagging: tags with a memo get a flag above the related tags on the upload page and the post edit form; open it to read, copy or edit the memo. A per-page switch in the save dialog. The list page's Help becomes **Help & Settings**: a folding guide, and settings for the memo band, the memo flags, quick save, the latest page and date, and 20, 50 or 100 rows to a list page.
- **v2.0.0** (2026-12-02) — Rebuilt in TypeScript; everything works as before. The install address moved to the `build` branch (the link above); a 1.x install moves over by itself on an update. On phones: only the round box ticks every row, a row's `≡` handle drags after a short hold so a quick swipe scrolls the page, and the panel keeps the page you tapped highlighted while it opens.
- **v1.1.0** (2026-12-02) — A saved page shows its memo in a band at the top (click for the whole memo, Edit, Hide; off in Help).
- **v1.0.0** (2026-11-01) — Initial release: saving from the navbar, `Shift+B` or a message's `…` menu; the list page with pins, custom order and bulk removal; the quick panel (`Shift+L`) and phone drawer; Export / Import; latest forum pages and report dates; aliased wiki pages followed.

## License

MIT. See the repository [LICENSE](https://github.com/AkaringoP/JavaScripts/blob/main/LICENSE) for details.
