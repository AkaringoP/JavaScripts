# Danbooru Mistyped Tag Fixer

A Tampermonkey userscript for Danbooru that catches a tag made by a typo
right after you save, fixes it in one click, and remembers the fix so the
same typo is corrected silently on later submits.

The rest of this guide comes with the 1.0.0 release.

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
