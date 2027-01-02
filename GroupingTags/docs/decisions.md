# Decisions

| Date | Decision | Reason |
|---|---|---|
| With 1.0.1 | The submit is handed on with `requestSubmit`, never sent around the other listeners | `form.submit()` fires no submit event, so other userscripts (BottomUpTagRemoval) never ran on post pages, even with the script off |
| With 1.0.1 | Only a submit that has something of its own to save or to flatten is held back | A submit that another script sends on would come back to that script after it stopped expecting it: it would ask a second time |
| 2027-01-01 | The Gist sync is removed | Groups are to be shared through a central store. The sync kept a GitHub token in the manager's storage |
| 2027-01-01 | `isImported` stays on the rows | The central store is to leave out groups that another user made |
| 2027-01-01 | A group needs white space inside its brackets | Danbooru has tags with brackets (`00_qan[t]`). Without the rule the script took them apart |
| 2027-01-01 | A broken group stops the submit | `name[` is a valid tag on Danbooru: it would be made, and the post's groups deleted |
| 2027-01-01 | Tag categories are read from the sidebar | The page has them. Asking `/posts/ID.json` cost a request at every save |
| 2027-01-01 | Group colors keep 25 degrees from the category colors, 20 from each other | A group looked like an artist or a character |
| 2027-01-01 | The colors come from Borland C's `rand()`, seeded by the name | The same name gets the same color on every visit. The generator is a bow to StarCraft |
| 2027-01-01 | Implied tags move from the specific tag to the general ones, and only tags the post has | The script never adds a tag to a post. The other direction would pull tags out of the groups they were put in |
| 2027-01-01 | The circle's menu lists names, and saves on closing except by Esc | Names shown one at a time under the mouse could not be seen on a phone or with many groups |
| 2027-01-01 | The open menu's circle has a steady glow, and nothing else is marked | One mark is enough to show which tag was tapped. A pulse drew the eye away |
| 2027-01-01 | Every write reads the row again in the same transaction and brings in only the user's changes | An older tab deleted the groups a newer one saved, and a circle's save took typed groups out of the box |
| 2027-01-01 | A submit whose groups the browser cannot keep is not sent | Sent, it kept the tags and lost the groups without a word |
| 2027-01-01 | The on/off switch stands beside the heading of the tag box, as Danbooru's own switch with a bold label | At the right end of the Rating row it was far from where the eye is on a wide screen, and looked unlike the page's switches. It changes the tag box, so it stands there, and costs no line in the window that edits the tags alone. There it is right under the Rating row, so it starts where that row's buttons start |
| 2027-01-01 | The caret is not held at a group's brackets: spaces are made when a letter is typed | Held at the brackets, it could not leave a group by the arrow keys, and moving it changed the text |
| 2027-01-01 | The scenarios run on a page made for them, not on a copy of a Danbooru page | A copy holds other people's names and comments, and goes out of date unseen |
| 2027-01-01 | The central store waits for 1.2.0, with a Worker and a database of its own. It shares the sign-in and the block list with HighlightImportantTags | The code that signs users in exists once, and a block counts in both. A store of its own can be changed or emptied without the other script |
| 2027-01-01 | The new Worker asks HighlightImportantTags' Worker who a token belongs to, instead of holding the same secret | A secret in two places has to be changed in both at once, and the block list would be read behind the other Worker's back |
| 2027-01-01 | The central store keeps whole versions of a post's groups in one table, and the server merges | The newest version is the state, so history and state cannot differ. One request a save, even when two people edit at once |
| 2027-01-01 | Groups made before 1.2.0 are sent only by a button, and the first ones on a post win | Some were made for the user alone. Old groups must not write over newer ones |
| 2027-01-01 | The server does not ask Danbooru whether a post has the tags | A tag typed into a group is saved before the post has it. The script shows only tags the post has |
| 2027-01-01 | Trouble with the server never holds tags back. The groups wait in the browser and go out on the next visit to the post | The tags are Danbooru's and do not depend on a server of this script. Kept first and sent then, groups are not lost either |
| 2027-01-01 | Only a change of the groups is sent, and a tag that leaves the post is none | An edit of the tags alone would share old groups, or ask for a verification, without the user having touched a group |
| 2027-01-01 | The window that asks to verify can be answered with "Keep in this browser only", and then does not come by itself again | Sharing is public, under the user's id. Who does not want that keeps what the script did before |
| 2027-01-01 | The shared groups have a database of their own in the browser, and the old one is only read | A tab with an older version keeps the old one open and would block a change of its form. An update that fails leaves the old groups as they were |
| 2027-01-02 | How a verification ended is said by a toast: green, brown when another try can help, red when not. The window keeps the reason of a failure. A success is shown again on the page a submit leads to | The window closes on success without a word, and a submit leaves the page at once. A toast is gone before the user has decided what to do about a failure |
| 2027-01-02 | The button for all old groups leaves out imported ones and ones kept with "Keep in this browser only" | The first are another user's, and the second were kept back on purpose. "Share" on a post still shares those |
| 2027-01-02 | Old groups go out with a button on a post that has some, and a command in the userscript manager's menu | It is done once, so it takes no lasting place on the page. The menu is there for users who do not come across such a post |
| 2027-01-02 | The history has "Restore" for a whole earlier state, and no button to take one change out of the middle | Two buttons that differ only when others edited later are easy to mix up. The circles take back a single change |
| 2027-01-02 | Admins block users on the page of Highlight Important Tags. The history only links there | The block list is one for both scripts, and so is the place where it is kept |
| 2027-01-02 | The window that asks to verify says in sight that a DMail is sent, and the rest of how it works unfolds | Three paragraphs before the first group were not read. What is done to the account is not to be hidden |
| 2027-01-02 | On a touch screen the buttons of a window are 36 pixels high, and the lines of a circle's menu too, not 44 | 44 looks out of place beside Danbooru's text of 14 pixels, and 36 with its gap is still hit well |
| 2027-01-02 | A group named in a circle's menu is saved only after a window asked for its tags, always | A group is made to hold several tags, and made tag by tag it was one change and one request for each. One more Enter makes it of the one tag |
| 2027-01-02 | The tags of an older group are asked for from its heading in the view by group, not from a circle's menu | A circle says of one tag which groups it is in. Which tags a group has is asked where the group stands, and the view by tag has no such place |
| 2027-01-02 | The tags of a group are ticked in a small window by the circle, one column to scroll | Tried first: every circle was a switch of the group until a bar was answered, so a circle said two things by turns. Then a window over the page with the tags in columns: too much for a few ticks, and it hid the post |
| 2027-01-02 | The page at `/grouping_tags` shows everyone the totals, and admins who did what. Its numbers come from the changes alone | How much is shared is good to know for all who share. Counting who only looks would mean keeping who reads what |
| 2027-01-02 | The verification for the admin tools is never the first one of a browser | A token means that the user's changes are shared, and only the windows for sharing say so. Offered on the page with the numbers, it let anyone verify without reading that |
