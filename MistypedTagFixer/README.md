# Danbooru Mistyped Tag Fixer

A Tampermonkey userscript for Danbooru that catches a tag made by a typo
right after you save, fixes it in one click, and remembers the fix so the
same typo is corrected silently on later submits.

## At a Glance

- **Asks right after you save.** A new general tag on 3 posts or fewer
  (`logn_hair`) gets a card with the tags it may have been.
- **Fixes in one click.** Pick the correct tag and the post is fixed where
  it is: the typo comes off, the correct tag goes on, the other tags stay.
- **Remembers.** The pair `logn_hair → long_hair` is saved, and from then on
  the typo is replaced in the tag box the moment you press Submit or
  Update. Nothing is shown.
- **Catches a wrong pick of the autocomplete.** `kog` + Tab puts in
  `tatara_kogasa` when you meant `kogal`: a card asks.
- **Watch pairs** for two real tags you mix up: asked about, never replaced.
- **Works on posts, uploads, quick edit and the tag script.**
- **Optional sync** between your browsers through your own GitHub account.
- Nothing is checked while you type, and a real tag is never changed
  without asking.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. Open the
   [install link](https://github.com/AkaringoP/JavaScripts/raw/refs/heads/main/MistypedTagFixer/MistypedTagFixer.user.js)
   and confirm.

The script asks for a few permissions because of sync (see
[Privacy and storage](#privacy-and-storage)); with sync off it talks to
Danbooru only.

## How It Works

### Questions after a save

When a save added a tag worth a look, a box opens at the top right of the
page: **N tags to check**, with one card for each tag. There are three
kinds of card, and a tag gets one only, in this order:

| Card | Asked when you added | The card shows | Buttons |
| :--- | :--- | :--- | :--- |
| **Watch pair** | the first tag of one of your [watch pairs](#watch-pairs) | `tatara_kogasa · watch pair`, then → `kogal` | the other tag (swaps the two), **Keep**, **Stop watching** |
| **Pick** | a tag the autocomplete put in for text it does not start with, or for text one key off from what you usually type for another tag | `tatara_kogasa · typed kog`, then → the tags that may have been meant | those tags (each swaps), **Dismiss**, **Don't ask again** |
| **Typo** | a general tag on 3 posts or fewer | `logn_hair · new tag, 1 post`, then → similar tags | those tags (each saves the pair), **Fix to another tag…**, **Don't ask again** |

The box shows three cards at a time (a setting), the rest wait. **–** folds
it to a pill, **×** on a card closes that card, **Close all** closes them
all. Closing remembers nothing: the same tag is asked about the next time.

The questions are about the save you just made. One you did not answer is
kept for 5 minutes after you leave the post's page: open the page again in
that time, in the same tab (the back button, a link, a reload), and its
card is there again. It is let go once its card is closed (**Close all**
closes them all) or its post is fixed, when the tag is no longer on the
post, and 5 minutes after you left the page or its tab was last hidden: a
page the browser shows again as you left it has no cards either by then.
Not on post lists.

### The typo card

1. Click one of the similar tags, or **Fix to another tag…** and type the
   correct tag (Danbooru's own autocomplete helps). The tag is checked: one
   with no posts asks **Use it anyway?**, and an alias is saved as the tag
   it leads to.
2. The pair is saved: "Saved: logn_hair → long_hair". If other posts have
   the typo, a link lists them.
3. **Fix now** fixes the post. On a post's page the page reloads once the
   last card is gone (not while the edit form holds changes you have not
   saved). **Not now** keeps the pair and leaves the post.

**Don't ask again** puts the tag in **Ignored tags**: use it for a rare tag
you add on purpose.

Only general tags are asked about. Artist, character, copyright and meta
tags are not, and neither is a tag you wrote with a category prefix
(`char:foo`, `gen:foo`): a prefix marks a tag as written on purpose.

### Silent correction

When you press Submit or Update, every saved typo in the tag box is
replaced by its correct tag before the form is sent. Nothing is shown; the
Typo list page counts how often each pair was used.

- Only plain tags are replaced. `-typo`, `char:typo` and metatags stay as
  written.
- It works in the upload form, a post's edit form, quick edit and the tag
  script, and inside GroupingTags' group syntax.
- Only typo pairs do this. Watch pairs, picks and ignored tags never change
  what you send.

A typo pair's first tag must not be a real tag: adding a pair for a tag
with more than 3 posts is refused ("Add it as a watch pair instead").

### Watch pairs

A watch pair is for **two real tags you mix up**. A typo pair cannot hold
them: it would replace a real tag every time, also when you meant it. A
watch pair only asks.

**When to use one**

- The autocomplete gives you the wrong one of two tags, and you do not
  always notice: `tatara_kogasa → kogal`.
- Two tags are easy to confuse by name or meaning, and one of them is the
  rarer one you put in by mistake.
- You paste or type tags in full, where the pick card (which follows the
  autocomplete) sees nothing.

**Adding one**

1. Open the **Typo list** page and go to **Watch pairs**.
2. Put the tag you add by mistake in **Tag** and the tag you mean in
   **Meant tag**, then **Add**. Both are checked with Danbooru: a name with
   no posts asks once more (**Add anyway**), and an alias is saved as the
   tag it leads to.

A tag has one watch pair. Adding another for the same tag replaces it. A
tag saved as a typo cannot be watched (it never reaches a post).

**What happens then**

Whenever a save adds the first tag to a post, a card comes:
`tatara_kogasa · watch pair`, then → `kogal`.

- **kogal** swaps the two on the post.
- **Keep** leaves the post as it is. Nothing is remembered: the next time
  you add the tag, the card asks again.
- **Stop watching** removes the pair.

No card comes when the post has the second tag too (both were meant), when
the tag was on the post already, or when you wrote it with a category
prefix.

**Good to know**

- A watch pair costs a card every time you add its first tag, so keep the
  list to the pairs that really bite you. For a tag you use often on
  purpose, the pick card with **Don't ask again** fits better.
- A watch pair comes before a kept pick: while the pair is there, its tag
  is asked about however it was typed.
- The direction matters. `tatara_kogasa → kogal` asks when `tatara_kogasa`
  is added, not when `kogal` is. Add both directions if you slip both ways.

### Picks of the autocomplete

Tab (or a tap) takes the first item of the autocomplete menu. That is the
tag you want when it starts with what you typed; it may not be when it
matched another word of the tag or an alias (`kog` → `tatara_kogasa`), or
when the menu was still the one of the text before. Such a pick is noted,
and if the tag is on the post after the save, the pick card shows the
other tags the menu had.

- A tag chip swaps the two tags on the post.
- **Dismiss** closes the card for this time.
- **Don't ask again** saves a **kept pick**: this text is meant to put in
  this tag. It is not asked about again; the same text putting in another
  tag is (the menu's order changes with the tags' post counts).

A tap on the second or third item is taken by its place just as often, so
it is noted too (**Menu items picked by place** in the settings: the first
1, 2, 3 or 5 items, 3 at first). A pick from any of these places is asked
about when it looks like a slip of the finger (below); a pick card for the
reason above still comes for the first item only.

**Typing habits.** Every such pick whose tag is on the post after the save
is counted: what you typed, the tag it put in, how often and when last.

- **A slip of the finger is asked about.** You usually type `hatsub` and
  take `hatsuboshi_gakuen_school_uniform`; this time you typed `batsub`
  (on a phone `b` is under `h`) and the menu put in `batsubyou`. The pick
  card asks, with `hatsuboshi_gakuen_school_uniform` to swap in. A text
  counts as a slip when one key of it is a neighbouring key of what you
  type for the other tag (or, typed longer, of that and what follows it
  in the tag): the letters of a computer's and a phone's keyboard, and on
  a computer the number row and the punctuation keys too, with Shift or
  without (`-` and `_` are one key). That other tag must have been taken
  at least 3 times, and 3 times as often as this pick (plus one); tags
  from the same place in the menu come first. Only a text of 5 letters
  or more is looked at (shorter ones are one key off from too much), and
  only when the tag it put in is on 1,000 posts or fewer and is not one
  you take by habit yourself. Nothing is asked of Danbooru for this.
- **A slip your habits do not know is looked up.** On a post's page,
  after the save, a pick of 4 letters or more that put in a tag on 1,000
  posts or fewer, and that your habits say nothing about, is looked up on
  Danbooru: the tags whose names start with your text one key off, then,
  for the 3 with the most posts, how often each goes with the post's
  largest copyright tag (then its largest character tag) against the tag
  you picked. A tag at least 10 times as common there gets the pick card,
  with that tag to swap in; when those tags say nothing, one with 100
  times the posts on the whole site does. The counts have the post you
  just saved in them, so the picked tag's is taken one lower (not when
  the same pair was counted in the last 5 minutes: Danbooru may then
  answer from its cache, from before). At most 5 searches and 10 counts
  a save. The cards of the save wait for this, 4 seconds at the longest;
  what is not looked up by then asks nothing, and no more is sent. Not
  on post lists.
- **A habit asks nothing.** A text you took the same tag for 3 times or
  more is trusted: its pick is not asked about any more, the pick card
  for the first item included, and it is not looked up.

A pick counts when no card asks about its tag, or when
the card is closed at its question with **Dismiss**, **Don't ask again**
or **×**. It does not count when you start a fix from the card (a typo
card closed while you type the correct tag included), when **Close all**
closes the card, or when a lookup for it gave no answer (a request
failed, a count was not known, the requests of the save ran out, or it
was not done in time): it is looked up again the next time. When you
leave the page while Danbooru's answers are awaited, the picks that wait
for none, and that no card would ask about, count at once, and the
questions that wait for none are kept for the post's page opened again
(see [Questions after a save](#questions-after-a-save)). A tag
script's pick
counts once, however many posts it goes on. Texts shorter
than 3 letters, patterns (`*`) and abbreviations (`/`) are not counted.
The record keeps 10,000 pairs: when it is full, those used fewer than 10
times go first, the one unused longest first. A pair unused for 90 days is
forgotten, and no longer counted on the Typo list page. See [Privacy and storage](#privacy-and-storage).

### Post lists: quick edit and the tag script

On `/posts`, quick edit and the tag script change posts without loading a
page, so the cards come on the list itself.

- **One card for each tag**, whatever number of posts it went on: "on 5
  posts". The card comes about 1.5 seconds after the first post; posts
  tagged after that join it while it is open.
- **Fix** fixes every post on the card, one after another ("Fixing 2 /
  5…"), and the previews take their new tags. If some fail, **Retry**
  sends those again.
- **The tag script is corrected first**, so the posts you click meanwhile
  get the right tag. A typo pair corrects every stored script; a watch
  pair's or a pick's fix changes the script in use only.
- A tag you answered on a page is not asked about again on that page.

### Why no card came

- The tag is not general, or is on more than 3 posts.
- The tag is in **Ignored tags**, or was written with a category prefix.
- For a pick card: you took that tag for the same text 3 times or more
  (a habit), or it is a **kept pick**. A typo card may still come for the
  tag. A slip is looked for only in a text of 5 letters or more, for a
  tag on 1,000 posts or fewer that you do not take by habit.
- The tag was on the post before your edit.
- An upload that ended on another post ("Duplicate of post #…").
- The question was answered or its card closed, or the post's page was
  opened again more than 5 minutes after you left it, or in a new tab.

## The Typo list page

`/typo_list` — open it from **Typo list** by the tag counter of an edit or
upload form, from the questions box, or from the site map's Profile
section.

| Section | What it holds | How entries get there |
| :--- | :--- | :--- |
| **Typo pairs** | typo → correct tag, with how often it was used | a typo card, or **Add** here |
| **Watch pairs** | tag → the tag you may have meant | **Add** here |
| **Ignored tags** | tags never asked about | a typo card's **Don't ask again** |
| **Kept picks** | typed text → the tag it is meant to put in | a pick card's **Don't ask again** |
| **Settings** | Questions shown at once (1, 2, 3, 5, All); Menu items picked by place (The first, The first 2, The first 3, The first 5); Typing habits: how many are kept, and **Forget typing habits** (asks "Forget all typing habits? This cannot be undone." first). Each setting's note is behind the ⓘ at the end of its row: under the pointer, or after a tap or a click (a second tap, a tap elsewhere or Esc hides it) | |
| **Sync** | sync through GitHub | |

The lists are folded at first. **Filter by tag** searches all four; the
bin by an entry removes it, and removing an ignored tag or a kept pick
makes the script ask again. A list holds 2,000 entries at most. The foot
of the page names the script and the version installed ("Danbooru
Mistyped Tag Fixer v" and the number).

## Sync through GitHub

Your typo pairs, watch pairs, ignored tags and kept picks are kept in the
browser you made them in. Sync keeps them the same in every browser you
use, through your own GitHub account (a free one will do). It is off until
you turn it on, and once on it runs by itself.

### Turning it on

1. Open the **Typo list** page (`/typo_list`: the link by the tag counter
   of an edit or upload form, or the site map's Profile section) and go to
   **Sync** at the bottom.
2. Press **Turn on sync…**, then **Connect with GitHub**.
3. A code shows, and it is copied for you. Press **Open GitHub**, sign in,
   enter the code (paste it, or type it if pasting fills only the first
   box) and allow **Mistyped Tag Fixer Sync**.
4. Back on Danbooru the page says **Sync is on.**

Do the same once in each browser. A browser that connects finds the lists
your other browsers synced and adds its own.

Instead of the code you can use a token you make on GitHub (**Use a token
instead**): a fine-grained token with the Gists permission (Read and
write), or a classic token with the `gist` scope. Only text shaped like a
GitHub token (`github_pat_…`, `ghp_…`, `gho_…`) is sent to GitHub.

### What it keeps on GitHub

- One **secret Gist** in your account, named "Danbooru Mistyped Tag Fixer:
  synced typo list (keep private)", holding the file `mtf-sync.json`. A
  Gist is a small file GitHub keeps for you.
- Only you can change or delete it. A secret Gist is not listed anywhere,
  but it opens for anyone who has its link: **never share that link**.
- The file is not encrypted. It holds your lists and when each entry was
  added, changed or removed, nothing else.
- Your lists leave the browser only for that Gist, and only while sync is
  on. With sync off, the script sends nothing to GitHub.
- The GitHub token is kept in your userscript manager's storage, never in
  Danbooru's site storage, and is sent only to GitHub's API.
- Only your own secret Gists that are not forks are ever read, written or
  deleted.

### When it runs

When a Danbooru page opens, when you come back to the tab, every 5 minutes
while the tab is in view, and 5 seconds after you change the lists. One tab
syncs at a time. **Sync now** runs it at once.

When two browsers change the same entry, the later change wins; a removal
is passed on like any other change. A removal is remembered for a year so
that a browser that was away for a while does not bring the entry back.

### When something goes wrong

The Typo list page shows the last sync and, if it failed, why.

- GitHub could not be reached, or had trouble: sync tries again by itself,
  waiting longer each time (up to an hour).
- GitHub asks to wait (rate limit): sync waits until the time it names.
- The token was revoked or cannot use your Gists: press **Connect
  again…**.
- The file in the Gist is not one the script can read: it is left alone.
  Turn sync off with **Also delete the synced Gist**, then turn it on
  again.
- The lists were synced by a newer version: update the script.

### Turning it off

**Turn off…** forgets the token in this browser; your lists stay here.
Tick **Also delete the synced Gist** to delete it on GitHub as well. Other
browsers that still sync make it again, so turn sync off there too. To take
back the app's access altogether, revoke **Mistyped Tag Fixer Sync** in
GitHub's settings (Applications → Authorized OAuth Apps).

## Privacy and storage

- The lists are kept in the browser, in Danbooru's site storage
  (`localStorage`), for the browser and not for a Danbooru account.
- Without sync the script talks to Danbooru only: tag lookups when a card
  comes or a pair is added, and the edit when you press a fix. Opening a
  post page asks nothing. The one exception is the slip lookup: its
  search and counts go out after a save with a pick to look up, whether
  a card comes of them or not (see above).
- With sync on, the lists go to one secret Gist in your own GitHub account
  and nowhere else (see above).
- The typing habits (pairs of typed text and tag, with a count and the day
  last used; no posts) are kept in the userscript manager's storage, which
  Danbooru's pages and other scripts cannot read. They are never synced and
  never sent anywhere. The Typo list page shows how many there are, and
  **Forget typing habits** deletes them all.
- The questions you have not answered yet (the post, the tag, the tags
  offered for it and the picks behind it) are kept in the tab's own storage
  (`sessionStorage`), which Danbooru's pages can read. They are asked for 5
  minutes after you leave the post's page; a note older than that is
  cleared when a post's page next opens in the tab, and all go with the
  tab. They are never sent.
- The pairs of tags the slip lookup counted in the last 5 minutes (a
  copyright or character tag and the tag you picked, with the time) are
  kept in the same storage and never sent.
- The permissions in the header are for sync, the typing habits and the
  slip lookup: `GM_xmlhttpRequest` to reach GitHub (`github.com`,
  `api.github.com`, `gist.githubusercontent.com`), and `GM_getValue` /
  `GM_setValue` / `GM_deleteValue` to keep the GitHub token, the typing
  habits and the slip lookup's recent counts in the userscript manager's
  storage. Your manager may ask about them when the script is installed or
  updated.
- There is no way to share lists with other people, on purpose: everyone
  tends their own, and a pair from someone else would change your tags
  without asking.

## Known limits

- Tags are not checked while you type; the script acts when you submit and
  right after the save.
- A typo pair's first tag is checked to be no real tag only when the pair
  is added. If that name later becomes a real tag, it is still replaced;
  the pair's use count on the Typo list page is the trace.
- On a post list, a click whose answer comes back after a card's fix has
  finished is not fixed with the others.
- With very large lists (around a thousand entries or more) submitting and
  the Typo list page get slower: with all four lists full, about half a
  second on a slow computer.
- The lists share Danbooru's site storage (about 5 million characters)
  with other scripts.
  If it is full, saving says "Could not save this." and the form is sent
  as written.

## Compatibility

- Tampermonkey on Chrome (PC) and on Firefox for Android.
- Made to run beside Bottom-Up Tag Removal, Grouping Tags, Personal
  Favorite Pages and Highlight Important Tags.
- `danbooru.donmai.us` only.

## Development

One file, no build. From the repository root:

```bash
node --check MistypedTagFixer/MistypedTagFixer.user.js
```

```bash
node --test --test-timeout=240000 "MistypedTagFixer/test/*.test.mjs"
```

The page tests need Playwright with Chromium.

## Changelog

See [CHANGELOG.md](./CHANGELOG.md).

## License

MIT
