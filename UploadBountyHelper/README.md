# Danbooru Upload Bounty Helper

Danbooru's **[Upload Bounty Thread](https://danbooru.donmai.us/forum_topics/24186)** is where Approvers recommend artists worth uploading. It is a long forum thread, and nothing on the upload form or on an artist's page tells you that the artist in front of you is in it. This UserScript does.

## What you see

| Page | What is added |
| :--- | :--- |
| Danbooru upload page | A green `BOUNTY` label when the artist is on the list. It opens the Approver's forum post. `BOUNTY: read the post` when the post names the very work you are uploading |
| Danbooru artist page | A green box button beside the artist's name, which opens the bounty card |
| The Bounty Thread | A button beside the title, which opens the list of every bounty artist |

The upload page also warns you when the image is a duplicate of an existing post, and switches the Post button off when it is a pixel-perfect one.

## Install

1. Install a UserScript manager: **[Tampermonkey](https://www.tampermonkey.net/)** (recommended) or **[Violentmonkey](https://violentmonkey.github.io/)**.
2. **[Click here to install](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/UploadBountyHelper/UploadBountyHelper.user.js)**.
3. Confirm. The script asks for a connection to `raw.githubusercontent.com`, where the bounty list is.

There is nothing to set up. You need to be logged in to Danbooru, as you do to upload.

## The list on the Bounty Thread

<img src="https://github.com/user-attachments/assets/20a612c8-b464-4cef-b9cc-138236f4b580" width="700" alt="The list of bounty artists searched for 'legends', with the main series, the posts, the Approver and the date of each">

Each artist has:

- the name, which opens the artist page, and a grid icon, which opens the posts;
- the largest series, its share of the artist's posts, and how many more there are;
- the number of posts, how many came in the last 30 days (`+N`) and since the artist was recommended (`N since`);
- the Approver who recommended the artist, and how many of the artist's posts they approved and uploaded;
- the date of the recommendation, which opens the forum post, and whether the bounty is still active. An artist struck out in the thread is `Completed`.

**The artist's card.** Rest the mouse on a name and the [card of the artist page](#the-card-on-artist-pages) opens beside it; a click opens the artist page. On a touch screen a tap on the name opens the card over the list, with a link to the artist page. The bars of its uploader ranking are divided by the status of the posts (active, deleted, flagged, pending, banned), and the `»` beside an uploader opens their posts of the artist.

**Search.** Type an artist, another name of theirs, a series, or an Approver. Several words must all match. Artists found by their name come first, then those whose largest series matches, then those of a matching Approver, then those who drew the series at all.

**Sort** by name, post count, Approver or date; a second click turns the order around. The order, `Hide completed` and `Mine first` are remembered.

**New posts.** Artists named in a forum post since your last visit are marked `New` and lead the list. The mark opens that post. Opening the list again within 12 hours counts as the same visit, so the marks stay that long. On the very first visit nothing is marked, and a post you wrote yourself never is. A new post shows once the list's data is built again, every eight hours.

**For Approvers**, the artists you recommended come first, in the same order as the others. `Mine first` switches that off.

On a phone the list fills the screen, and the back button closes it, an open card first.

<img src="https://github.com/user-attachments/assets/7d2f21dc-316b-48ba-81c4-baf04e78c5d9" width="300" alt="The list on a phone, one block for each artist">

## The card on artist pages

<img src="https://github.com/user-attachments/assets/65b5fbac-3957-4635-94e7-175b9a49663d" width="440" alt="The bounty card of an artist: the links, the recommendation, the status of the posts, the series, what the Approver wrote and the top uploaders">

The button only shows for artists on the list, dimmed when the bounty is completed. The card has the date and the Approver, the posts since then, the status of all posts, a line of uploads a month with the recommendation marked, the artist's links, the main series, and the top uploaders, of the last 30 days or since the recommendation. `Full ranking` opens Danbooru's own ranking of all time. The Approver's `approved` and `uploaded` open those posts, and under them is what they wrote about the artist in the thread. Behind the top of the card is a picture by the artist, left out here.

## With Danbooru-Insights

[Danbooru-Insights](https://github.com/AkaringoP/Danbooru-Insights) puts its own button on artist pages. The two work side by side.

## How it works

A GitHub Actions job reads the thread every few hours, keeps the recommendations of Approvers and above, and writes them with the artists' statistics to one file in this repository. The script fetches that file and keeps it for two hours.

It asks Danbooru itself only when you open a card: for the artist's posts, and for the artist's page, which has the links. For an artist with more than 1,000 posts it asks for those of the last 30 days or since the recommendation only. If even that is more than 1,000, it takes the ranking from Danbooru's own report, which does not tell the status of the posts, so its bars have one colour.

More in [docs/design.md](docs/design.md).

## Privacy

- No tracking and no analytics.
- Requests go to `raw.githubusercontent.com` for the list, and to Danbooru for a card you open. The latter are made from the Danbooru page you are on, as your own visit is.
- Two keys in the browser's storage: `ubm_bounty_artists_v3` holds the list, `ubm_bt_prefs_v1` your sort order and the two checkboxes of the list.

## FAQ

**The artist is on the list, but the upload page shows no label.**
The artist tag is probably not selected yet. Without one the script goes by the source, if that is a Pixiv or X address. Messages in the browser's console begin with `[UBM]`.

**The label is amber.**
Danbooru has found a similar image. Look at the Similar tab before you upload.

**How fresh is the list?**
The job is set to every 8 hours, and GitHub often starts it later. The thread and the artist pages wait for a list that is at most two hours old in your browser. A new recommendation usually shows within half a day. The uploader ranking is always live.

**Whose recommendations count?**
Those of Approvers, Moderators and Admins.

**A card counts fewer posts than the list.**
With Safe mode on in your Danbooru settings, it counts only posts rated General.

**The label says "read the post".**
The Approver names this very work in the thread. Some lists are of works they will approve, others of works they won't, and the script does not guess which: the label opens the post.

## Compatibility

Written for current versions of Chrome, Firefox and Safari with Tampermonkey. The windows follow Danbooru's theme, the seasonal ones too.

## Changelog

- **v1.2.0** (2026-12-30):
  - Artists named in a forum post since your last visit are marked `New` and come first in the list.
  - Resting the mouse on a name in the list opens the artist's card beside it, where only the uploader ranking opened before.
  - The card shows what the Approver wrote about the artist: which works they leave out, from when on they approve, and other conditions, with the artist's name in colour and links to the works. Its lower edge fades while there is more to scroll to.
  - The card ranks the uploaders of artists with more than 1,000 posts too. Its tab for all time is gone: `Full ranking` shows the same.
  - The list and the cards need you to be logged in. Without an account the buttons say so.
  - The card has the artist's links next to the name, with Danbooru's icons for the sites. Swipe them sideways when there are many, or turn the mouse wheel over them.
  - The upload page tells you when the very work you are uploading is named in the thread. The label then reads `BOUNTY: read the post`.
  - The list and the cards open and close with a soft transition, and tabs, sorts and pages slide from one to the next. Nothing moves with "reduce motion" on in your system.
  - The list says `and 13 more` for an artist's other series, where it said `+13`.
  - Artists struck out in another way of writing are `Completed` too.
- **v1.1.2** (2026-12-30): On a touch screen a tap on an artist in the list opens their bounty card, in a small window over the list. The card ranks the uploaders of the last 30 days too.
- **v1.1.1** (2026-12-30):
  - On phones the back button closes an open ranking first, and the list after it.
  - The ranking opens with the last 30 days, or with all time when nothing came in since.
  - On phones the buttons no longer squeeze an artist's name into two lines.
- **v1.1.0** (2026-12-30):
  - The list is complete again: most artists had dropped out of it because of Danbooru's rate limit.
  - The list fits phones, and shows each artist's main series, the posts since the recommendation and the Approver's activity.
  - A search box finds artists by name, series or Approver.
  - An uploader ranking opens over an artist's name, for 30 days or all time, with the status of the posts.
  - Approvers see the artists they recommended first, if they like.
  - Artist pages have a bounty card.
  - The script runs on Danbooru only: the marks on Pixiv and X are gone.
- **v1.0.2** (2026-12-24): Labels, warnings and the list use their dark colours on Danbooru's dark Halloween and Christmas themes too.
- **v1.0.0** (2026-05-28): A review of the code, checks on the data that is read, and a contrast fix of the sort buttons.
- **v0.3** (2026-05-28): The list on the Bounty Thread.
- **v0.2** (2026-05-27): Marks on Pixiv and X.
- **v0.1.2** (2026-05-26): The warning on duplicates, and the block of pixel-perfect ones.
- **v0.1** (2026-05-26): The label on the upload page.

## License

MIT. See the repository's [LICENSE](https://github.com/AkaringoP/JavaScripts/blob/main/LICENSE).

This script is written with the help of AI (Claude).
