# Page markup

Selectors, `data-*` attributes, CSS variables and page scripts the userscripts depend on.

Checked against danbooru `f3daafd` (2026-12-21), the commit the live site runs.

## Facts

### Layout and navbar
- The page is `<header id="top">` (the navbar), then `<div id="page">` holding the site notices, the flash notice `#notice` and the page's own content, then `<div id="tooltips">` and `footer#page-footer`.
  Source: `app/views/layouts/default.html.erb`, `app/components/navbar_component/navbar_component.html.erb`, `app/components/notice_component/notice_component.html.erb`
- The logo is `a#app-logo` (an `<img>` in a link to `/`), next to `a#app-name`, both in `#app-name-header`.
  Source: `app/components/navbar_component/navbar_component.html.erb`
- `nav#nav` holds `#main-menu` and, when the page has secondary links, `#subnav-menu`. Menu links get the id `nav-` + their text lower-cased with everything but letters and spaces dropped: `#nav-posts`, `#nav-my-account`, `#nav-more` ("More »", a link to `/static/site_map`).
  Source: `app/components/navbar_component.rb` (`nav_link_to`), `app/helpers/application_helper.rb` (`li_link_to`)
- On a phone `nav#nav` is `desktop-only` (hidden) until the ☰ button opens it; Alpine toggles the class (`menuOpen`). So the subnav is only in the closed menu there.
  Source: `app/components/navbar_component/navbar_component.html.erb`
- `.desktop-only` is `display: none !important` at a width of 660px or less; `.mobile-only` is shown only there. Danbooru's scripts use the same width for "mobile" (`isMobile`).
  Source: `app/javascript/src/styles/base/020_base.scss`, `app/javascript/src/javascripts/utility.js` (`isMobile`)
- Page scripts are on `window`: `$` / `jQuery` (jQuery 4.x), `Alpine` (`@alpinejs/csp`), `Danbooru` (`Danbooru.Autocomplete`, `Danbooru.Shortcuts`, `Danbooru.TagEditor`, `Danbooru.Dialog`, `Danbooru.Note`, `Danbooru.Post`, `Danbooru.notice`, `Danbooru.error`, …). jQuery UI 1.14 (only its autocomplete and, on the pool order page, sortable widgets: `$.fn.dialog` and `$.fn.button` are gone), tippy.js and rails-ujs are bundled.
  Source: `app/javascript/packs/application.js`, `package.json`

### `<body>` data attributes
- `<body>` has the classes `c-<controller> a-<action>` (dashes for underscores) and `data-controller`, `data-action`, `data-layout`.
  Source: `app/helpers/application_helper.rb` (`body_attributes`)
- `data-current-user-*` for `id name level level-string theme comment-threshold default-image-size time-zone per-page`, every active boolean preference (`show-deleted-posts`, `disable-mobile-gestures`, `enable-safe-mode`, `new-post-navigation-layout`, …) and every role as `is-<role>` (`is-approver`, `is-gold`, `is-moderator`, …). Booleans are `"true"` / `"false"`; a missing value is the string `"null"`, so an anonymous visitor has `data-current-user-id="null"`.
  Source: `app/helpers/application_helper.rb` (`USER_DATA_ATTRIBUTES`, `data_attributes_for`), `app/models/user.rb` (`BOOLEAN_ATTRIBUTES`, `Roles`)
- `data-current-user-level` is the number: 0 anonymous, 10 Restricted, 20 Member, 30 Gold, 31 Platinum, 32 Builder, 35 Contributor, 37 Approver, 40 Moderator, 50 Admin, 60 Superadmin.
  Source: `app/models/user.rb` (`User::Levels`)
- `data-current-user-time-zone` is a Rails zone name (e.g. `Seoul`), not an IANA id; anonymous visitors get `Eastern Time (US & Canada)`.
  Source: `app/models/user.rb` (`attribute :time_zone, default:`)
- `data-current-user-theme` is `light`, `dark`, `pumpkin_spice` (light) or `halloween_night` (dark). A user (or anonymous visitor, default `auto`) on `auto` gets an inline script at the top of `<body>` that sets it from `prefers-color-scheme` to `dark` / `light`, or on Halloween (31 October, with easter eggs on) to `halloween_night` / `pumpkin_spice`, and follows changes. The theme's colour variables are set on `[data-current-user-theme]`, i.e. on `<body>`.
  Source: `app/models/user.rb` (`enum :theme`, `attribute :theme`), `app/views/layouts/default.html.erb` (`applySystemTheme`), `app/helpers/application_helper.rb` (`halloween?`), `app/javascript/src/styles/base/040_colors.scss` (end of file)
- On the anniversary of the first post, that post's page draws a party hat over the image: `section.image-container` gets the class `danbirthday` when the post is the first post (`Post.first`, post #1) and its `created_at` has today's month and day in the viewer's time zone (`Time.zone`), the day it was made excepted. The same date fills the reports page's "All Time" link (`first_danbirthday`). Post #1 was made at `2005-05-23T23:35:31-04:00`, so the day is 23 May in the Americas' zones and 24 May east of them.
  Source: `app/helpers/posts_helper.rb` (`first_post`, `first_danbirthday`, `is_danbirthday?`), `app/views/posts/show.html.erb`, `app/javascript/src/styles/specific/posts.scss` (`.danbirthday::before`), danbooru `f7128f8`
  Live: 2026-12-22 (Danbooru-Insights), `/posts/1.json` `created_at`, login state not recorded
- On a page about one record the record's numeric, boolean and time fields are on `<body>` too: on a post page `data-post-id`, `data-post-uploader-id`, … .
  Source: `app/helpers/application_helper.rb` (`current_item_data_attributes`), `app/policies/application_policy.rb` (`html_data_attributes`)
- `data-cookie-*` mirrors a few cookies (`news-ticker`, `post-preview-size`, …); `data-beta-features` lists the beta features turned on.
  Source: `app/helpers/application_helper.rb` (`COOKIE_DATA_ATTRIBUTES`, `body_attributes`)

### Post page
- The image sits in `section.image-container.note-container` with `data-id`, `data-tags`, `data-rating`, `data-width`, `data-height`, `data-large-width`, `data-large-height`, `data-flags`, `data-score`, `data-uploader-id`, `data-source`, `data-normalized-source`, `data-can-have-notes` and, when the viewer may see it, `data-file-url`.
  Source: `app/views/posts/show.html.erb`, `app/components/post_media_component.rb` (`data_attributes`), `app/components/post_media_component/post_media_component.html.erb`; `4665215ae`
- The blacklist's blur is on `.image-container picture img`, `.image-container .video-component` and `.image-container .flash-player`, not on `#image`. The note pages (`/notes/new`, `/notes/<id>/edit`) draw the post with the same component, so they follow the blacklist and the viewer's level too.
  Source: `app/components/blacklist_component/blacklist_component.scss`, `app/views/notes/_form.html.erb`; `da06944e4`
- In it: `img#image.fit-width` inside a `<picture>` whose `<source media="(max-width: 660px)">` is the sample (a video or ugoira is the `VideoComponent` with `id="image"`); `div.embedded-notes` when the post has embedded notes; `div#note-preview`.
  Source: `app/views/posts/show.html.erb`
- The notes are `section#notes` (hidden), one `<article data-width data-height data-x data-y data-id data-body>` per active note, holding the sanitized body. Note markup in detail: [notes.md](notes.md).
  Source: `app/views/posts/show.html.erb`
- The artist commentary is `div#artist-commentary.artist-commentary-component` holding a tab panel (below): tabs `a.tab.original-artist-commentary` and `a.tab.translated-artist-commentary`, panels `div.tab-panel` with the same classes; the translated one is shown first when there is a translation.
  Source: `app/components/artist_commentary_component/artist_commentary_component.html.erb`, `app/views/posts/show.html.erb`; `6a1e0f84c`, `d4ea27fc6`
- Head meta tags: `meta[name=post-id]`, `meta[name=post-has-embedded-notes]` (`"true"` / `"false"`), and `meta[name=rating][content=adult]` for rating `e`.
  Source: `app/views/posts/show.html.erb` (`content_for(:html_header)`)
- "Add note" is `a#translate` with `data-shortcut="n"` and `href="/notes/new?note[post_id]=<id>"`; notes.js handles its click, leaving a click with a modifier key to the browser. In note mode `<body>` has the class `mode-translation`; a note's edit window is `dialog.dialog-component.note-edit-dialog` (details: [notes.md](notes.md)).
  Source: `app/views/posts/show.html.erb`, `app/javascript/src/javascripts/notes.js` (`Note.Edit.show`, `mode-translation`), `app/views/notes/new.js.erb`; `7be4f95eb`, `0d38dd78e`
- Native note z-indexes: `div.note-box` 100 (200 while hovered; embedded boxes with `level-1`…`level-5` 101–105 when not hovered), `div.note-body` 150, `div#note-preview` 250. `div.embedded-notes` is absolutely positioned with `z-index: 100` and `contain: paint`. Details: [notes.md](notes.md).
  Source: `app/javascript/src/styles/specific/notes.scss`
- The post's tag list is `section#tag-list` with `li.tag-type-<N>[data-tag-name][data-is-deprecated]`, each holding `a.wiki-link` ("?"), `a.search-tag` and `span.post-count[title]` (the exact count in `title`). Nested child tags carry `tag-nesting-level-<n>`.
  Source: `app/components/categorized_tag_list_entry_component/categorized_tag_list_entry_component.html.erb`, `app/views/posts/show.html.erb`
- The edit form is `section#edit` (hidden until the Edit tab, `a#post-edit-link`, `data-shortcut="e"`) holding `form#form` with the hidden `#post_old_tag_string`, `#post_old_parent_id`, `#post_old_source`, `#post_old_rating`, the tag editor and `#related-tags-container`.
  Source: `app/views/posts/partials/show/_edit.html.erb`
- `a#open-edit-dialog` (`data-shortcut="shift+e"`) opens the tag edit window: `dialog#edit-dialog.dialog-component.dialog-translucent` (title "Edit tags"), in the page closed from the start on a post and on the upload page, moved to `<body>` at its first opening (`Danbooru.Post.editDialog`). Opening moves the same `form#form` node into its `.dialog-content`; closing moves it back into `#c-posts #edit` (or `.upload-edit-container`) and leaves the dialog in the document. Shift+E while it is open brings it to the front. Events `danbooru:open-post-edit-dialog` and `danbooru:close-post-edit-dialog` fire on `document`.
  Source: `app/javascript/src/javascripts/posts.js` (`open_edit_dialog`, `close_edit_dialog`), `app/views/posts/partials/show/_edit.html.erb`, `app/components/upload_post_component/upload_post_component.html.erb`; `8ac39909d`
- The tag edit window is 640px by `max(50vh, 320px)`, fixed to the screen (no pin button), and fades to 0.6 opacity (`.dialog-faded`) once the mouse leaves it. While it is open the tag field's autocomplete menu is appended to the dialog, not to `<body>`. A dialog closes when a form inside it is submitted, unless the submit event was `preventDefault`ed.
  Source: `app/javascript/src/styles/specific/posts.scss` (`#edit-dialog`), `app/components/dialog_component/dialog_component.scss` (`.dialog-translucent`), `app/javascript/src/javascripts/dialog.js` (constructor: `submit.danbooru`, `mouseleave.danbooru`), `posts.js` (`open_edit_dialog`); `8ac39909d`
- Post searches: each thumbnail is `article#post_<id>.post-preview` with `data-id`, `data-tags`, `data-rating`, `data-flags`, `data-score`, `data-uploader-id`. Users who may use the mode menu get `section#mode-box`, `input#tag-script-field` and a hidden `#quick-edit-div` with `form#quick-edit-form` (`data-post-id` set by script): a tag editor with no related tags. The mode menu sets `data-mode-menu` on `<body>`.
  Source: `app/components/post_preview_component.rb` (`data_attributes`), `app/views/posts/index.html.erb`, `app/javascript/src/javascripts/post_mode_menu.js`
- Tag-script and quick-edit updates from a post search go out as `PUT /posts/<id>.js`; their failures are gathered in `Danbooru.Post.update_errors` and shown together in `#notice` as one error when the batch ends: "Post #N: …" for a refused edit, "Couldn't update post #N" with " (access denied)" for a 403 or " (too many requests)" for a 429, the first 5 (`Post.MAX_UPDATE_ERRORS`) and then "and N more". A batch with a failure does not say "Posts updated".
  Source: `app/javascript/src/javascripts/posts.js` (`Post.update`, `show_pending_update_notice`), `app/views/posts/update.js.erb`; `d4ebe3d`

### Tag editor
- The tag box is `.tag-editor` (Alpine `tagEditorComponent`) holding a label, `span.tag-count` and the textarea `#post_tag_string` (`data-autocomplete="tag-edit"`). The post edit form, the upload form and the quick edit form all use it.
  Source: `app/components/tag_editor_component/tag_editor_component.html.erb`, `app/components/tag_editor_component.rb`, `app/views/posts/partials/show/_edit.html.erb`, `app/components/upload_post_component/upload_post_component.html.erb`, `app/views/posts/index.html.erb`
- The tag box's first line is `div.flex.justify-between`: at its left `span.inline-flex.gap-1.items-center` with the `label` (for `post_tag_string`) and what the form puts in the header (on a post, the link `#open-edit-dialog`), at its right `span.tag-count`. The line goes along into the tag edit window.
  Source: `app/components/tag_editor_component/tag_editor_component.html.erb`, `app/views/posts/partials/show/_edit.html.erb`, at `71337cc` (2026-12-30)
- A switch is `input.toggle-switch` (a checkbox without its own look, 2em by 1em), colored by `--toggle-switch-unselected-color`, `--toggle-switch-selected-color` and `--toggle-switch-handle-color`, which each theme sets. A form's boolean field is one, in `div.input.inline-input.inline-toggle-switch` with its label after it ("Embed notes" on a post). In `div.radio-button-group` (the Rating row) an `input` followed by a `label` is drawn as a rating button instead.
  Source: `app/javascript/src/styles/common/simple_form.css`, `app/javascript/src/styles/base/040_colors.css`, `config/initializers/simple_form.rb` (wrapper `inline-toggle-switch`), at `71337cc`; drawn with the live site's CSS, 2027-01-01
- `span.tag-count` reads "N / 20 tags"; Alpine writes it (`x-text="editor.tagCountText"`), so its text changes only when the number of tags does. The count follows jQuery `input` events on the textarea. `.tag-editor` has the `TagEditor` object as its `tagEditor` property.
  Source: `app/javascript/src/javascripts/tag_editor.js` (`TAG_COUNT_GOAL`, `tagCountText`, `initialize`)
- With the `colored_tag_input` beta feature, the tag box's `div.input.post_tag_string` holds `div.colored-tag-input` (with `colored-tag-input-disabled` until it draws) with `div.colored-tag-input-overlay[aria-hidden]` and the textarea in it. The overlay is redrawn on input, on `danbooru:tag-string-changed`, on autocomplete and on related-tag updates. Both fill that box, which has a height of its own (20vh, 10rem at most), is what the user resizes (not in the tag edit window) and hides what runs over.
  Source: `app/components/tag_editor_component/tag_editor_component.html.erb`, `app/javascript/src/javascripts/colored_tag_input.js`, `app/javascript/src/styles/common/colored_tag_input.css`; `80bc0c00c`, checked at the live `2ba6c60` (2026-12-24)
- Related tags: `div#related-tags-container.related-tags[data-media-asset-id]`, after the tag editor in `form#form`.
  Source: `app/views/related_tags/_container.html.erb`
- Autocomplete is jQuery UI's: `ul.ui-autocomplete` with `li.ui-menu-item[data-autocomplete-type][data-autocomplete-value][data-autocomplete-category]`; Tab takes the highlighted item, or the first when none is (`Autocomplete.onTab`).
  Source: `app/components/autocomplete_component/autocomplete_component.html.erb`, `app/javascript/src/javascripts/autocomplete.js`
- A completion is written without a native `input` event. `insertCompletion` sets the text with `$.fn.replaceFieldText`, which assigns `value` directly on a field that has Danbooru's own undo stack (every field with autocomplete, in a browser that knows `beforeinput`), and then calls `$(input).trigger("input")`. jQuery's `trigger` runs the handlers bound through jQuery only: a listener added with `addEventListener('input', …)` does not hear it. The caret moves, so `selectionchange` on the document fires. The same holds for the word deletions the autocomplete handles itself (Ctrl+Backspace, Ctrl+Delete).
  Source: `app/javascript/src/javascripts/autocomplete.js` (`insertCompletion`), `utility.js` (`replaceFieldText`), `undo_stack.js` (`initialize_fields`), at `71337cc` (2026-12-30); seen with the page's own scripts in Chromium, 2027-01-01
- That undo stack keeps one step for a run of inputs of the same type (`insertText`, `deleteContentBackward`, …): a new step is saved only when the type changes and the text differs from the last step. Ctrl+Z after typing takes back everything typed since the last deletion, paste or completion, and a script's own `execCommand('insertText')` falls into the typing run. The native undo is never used: `historyUndo` is cancelled at `beforeinput` (live page's scripts, 2027-01-02).
  Source: `app/javascript/src/javascripts/undo_stack.js` (`save`, `undo`, `initialize_fields`)

### Tag and wiki links
- A tag's category class is `tag-type-<N>`: 0 general, 1 artist, 3 copyright, 4 character, 5 meta.
  Source: `app/helpers/tags_helper.rb` (`tag_class`), `app/logical/tag_category.rb`
- A wiki link is `a.wiki-link` to `/wiki_pages/<title>`, with `~` before a title of digits; an artist tag's link goes to `/artists/show_or_new?name=<tag>` instead.
  Source: `app/helpers/application_helper.rb` (`link_to_wiki`, `link_to_wiki_or_artist`)
- A DText wiki link (`a.dtext-wiki-link`) says what is missing by class: `dtext-wiki-does-not-exist` with a title ("This wiki page does not exist" / "…has been deleted") and a dotted underline when the wiki page is missing or deleted; `dtext-tag-does-not-exist` (no title, no underline) when there is no such tag; `dtext-tag-empty` with the title "This tag has no posts" when the tag has none. A meta wiki (`help:…` and the like) is not checked for a tag. Artist links use `dtext-artist-does-not-exist` the same way. A link to a section (`[[touhou#See also]]`) is checked by the page alone, the section left out (`74d007982`).
  Source: `app/logical/d_text.rb`, `app/javascript/src/styles/common/dtext.scss`; `7feb8b20e`, `f0e30b4b2`, `3e10d7916`
- The alias notice on a wiki page is a `p.fineprint` in `#wiki-page-body`: "This tag has been aliased to" + `a.wiki-link.tag-type-<N>` whose text is the new tag. The same component draws it on artist pages and post searches.
  Source: `app/components/tag_relationships_component/tag_relationships_component.html.erb`, `app/views/wiki_pages/show.html.erb`

### Paginator
- `div.paginator.numbered-paginator` (or `.sequential-paginator`): `a.paginator-prev[rel=prev]` (`data-shortcut="a left"`), `a.paginator-page` (pages other than the first and last are `desktop-only`), `span.paginator-current`, ellipses, `a.paginator-next[rel=next]` (`data-shortcut="d right"`).
  Source: `app/components/numbered_paginator_component/*.erb`, `app/components/sequential_paginator_component/*.erb`
- A delegated click handler on `.paginator-ellipsis` asks "Jump to page:" and navigates; a script's own element with that class needs to stop the click.
  Source: `app/javascript/src/javascripts/paginator_component.js`

### Popup menus
- `div.popup-menu` holds `a.popup-menu-button` and `ul.popup-menu-content`. On the first click tippy takes the `<ul>` into its popper, appended to the button's parent; items added to the `<ul>` before then go with it.
  Source: `app/components/popup_menu_component/popup_menu_component.html.erb`, `app/javascript/src/javascripts/popup_menu_component.js` (`content`, `appendTo: "parent"`)
- A forum post's `…` menu has `a.forum-post-copy-link`, a comment's `a.comment-copy-link` ("Copy Link"). The DText editor, the blacklist, the video player and other components have popup menus of their own.
  Source: `app/components/forum_post_component/forum_post_component.html.erb`, `app/components/comment_component/comment_component.html.erb`, `app/components/dtext_editor_component/dtext_editor_component.html.erb`
- Those Copy Link items, and a DMail's `#dmail-share`, carry the message's own address in `href` and copy it with `x-on:click="$copyLink($event)"` (`Utility.copyLink`).
  Source: the two components above, `app/views/dmails/show.html.erb`, `app/javascript/src/javascripts/utility.js` (`copyLink`)
- Danbooru's page scripts leave a click with Ctrl, ⌘, Shift or Alt held to the browser (`isModifiedClick`): Copy Link, popup menu items (the menu stays open), comment and forum reply and edit links, `data-dialog` links, the blacklist's rules, view original or large, Show / Hide scores.
  Source: `app/javascript/src/javascripts/utility.js` (`isModifiedClick`), `popup_menu_component.js` (`onMenuItemClicked`), `posts.js`, `dialog.js`, `forum_post_component.js`

### Dialogs
- Danbooru's dialogs (the `?` keyboard shortcuts, the flag dialog, saved searches, the note edit window, …) are non-modal `<dialog class="dialog-component">` elements opened with `show()`, moved to `<body>`, z-index from 999 up. Esc closes the front one. Each holds `.dialog-titlebar` (`.dialog-title`, `button.dialog-close-button`), `.dialog-content` and `.dialog-resize-handle`; a `button[name=cancel]` inside closes it, and a closed dialog is removed from the document.
  Source: `app/components/dialog_component/dialog_component.html.erb`, `app/javascript/src/javascripts/dialog.js` (`BASE_Z_INDEX`, `initialize`, `open`, `onKeydown`), `app/views/static/keyboard_shortcuts.js.erb`
- `Danbooru.Dialog.load(url, {method, name, show, cache})` fetches a dialog as a script and returns a promise of the opened `Dialog` (`null` when it only preloaded or the load failed). `show: false` fetches without opening; `cache: true` keeps the HTML in `Dialog.preloaded`, so the next open sends no request. The answer's script runs through `$.globalEval` with the page's CSP nonce.
  Source: `app/javascript/src/javascripts/dialog.js` (`load`, `fetch`, `open`, `preloaded`); `7be4f95eb`
- No jQuery UI dialog is left: the tag edit window is a `Dialog` too. `$.fn.dialog`, `$.fn.button`, `$.fn.disableSelection` and the `.ui-dialog*`, `.ui-button*`, `.ui-icon*`, `.ui-resizable*` and `.ui-widget-overlay` styles are gone; `.ui-front` (z-index 1000) and the autocomplete menu's classes stay.
  Source: `app/javascript/packs/application.js`, `app/javascript/src/javascripts/common.js`, `app/javascript/src/styles/common/jquery_ui_custom.scss`; `b34803c30`

### Tab panels
- A tab panel is `div.tab-panel-component` (Alpine `tabPanel(index, updateUrl)`): `div.tab-list` of `a.tab` links and `div.tab-panels` of `div.tab-panel`, the shown tab and panel carrying `active-tab`; a tab and its panel share a class, the tab's id (by default the tab's name parameterized + `-tab`).
  Source: `app/components/tab_panel_component.rb`, `app/components/tab_panel_component/tab_panel_component.html.erb`, `app/javascript/src/javascripts/tab_panel_component.js`
- A panel given a URL parameter (only the settings page's, `tab`) makes its tabs links to `?tab=<slug>` (the tab's name parameterized: `/settings?tab=advanced`): a click selects the tab and puts that address in the bar with `history.replaceState`, a click with a modifier key is left to the browser, and opening the address shows that tab. Logged out, `/settings?tab=…` goes to the login page and comes back with the tab.
  Source: `app/components/tab_panel_component.rb` (`param_tab`, `tab_url`), `app/javascript/src/javascripts/tab_panel_component.js` (`show`), `app/views/users/edit.html.erb`, `app/controllers/users_controller.rb` (`settings`); `cbaca6aea`, `a9c8add70`

### Keyboard shortcuts
- At load, every element with `data-shortcut="keys"` (space-separated alternatives, e.g. `"a left"`, `"shift+e"`) is bound: the key clicks the first such element that matches `data-shortcut-when` (or focuses it, for a text field). Elements added later are not bound. `g` then a letter goes to a nav link (`g p` posts, `g f` forum, …), in the capture phase.
  Source: `app/javascript/src/javascripts/shortcuts.js` (`initialize_data_shortcuts`, `initialize_nav_shortcuts`, `NAV_KEYS`)
- A shortcut is ignored when the event's `defaultPrevented` is set, during IME composition (`isComposing` or keyCode 229), in a text field, and when the key is pressed inside a `dialog` element (unless the shortcut is bound inside that dialog). Letters match the typed character, or the key's position (`KeyD`) for a non-Latin layout. Exposed as `Danbooru.Shortcuts`.
  Source: `app/javascript/src/javascripts/shortcuts.js` (`isShortcut`, `matchShortcut`)
- Pages with their own Shift+letter shortcuts: the upload page's `#dock-bottom-link` (`shift+b`) and `#dock-left-link` (`shift+l`); `#open-edit-dialog` (`shift+e`).
  Source: `app/components/upload_post_component/upload_post_component.html.erb`, `app/views/posts/partials/show/_edit.html.erb`

### Swipe navigation
- On a post search, a post and a forum topic, at 660px wide or less and unless the user turned mobile gestures off, `document.body` listens to `touchstart` / `touchend` (passive): a quick sideways swipe (60px or more, 0.6 px/ms, more than twice as wide as tall) slides the page off and opens `a[rel~=next]` / `a[rel~=prev]`. Swipes starting in a text field, `[contenteditable]`, a `dialog` or a note being drawn, with text selected, or on a zoomed page do nothing. The body's `touch-action` is set to `pan-y pinch-zoom` unless the page is zoomed or wider than the screen.
  Source: `app/javascript/src/javascripts/swipeable.js`, `app/javascript/src/javascripts/posts.js`, `app/javascript/src/javascripts/forum_post_component.js`

### Artist page and forum topic heading
- An artist's page is `div#c-artists > div#a-show` and has no `<h1>`. The name is `a.heading.text-xl.tag-type-1`, a link to `/posts?tags=<name>`, in a `div.flex.items-center.gap-2` with `span.post-count` after it (the tag's post count, empty without a tag) and the `BANNED` / `DELETED` labels before it. Below come the other names (`a.artist-other-name`), the wiki (`div.artist-wiki.prose`), the URL list, "Edit wiki | Edit artist", then `div.recent-posts` under `h2.recent-posts-header` when the tag has posts. The same component draws the artist excerpt above a post search.
  Source: `app/components/artist_summary_component/artist_summary_component.html.erb`, `app/views/artists/show.html.erb`; `9c6c500`
  Live: 2026-12-30 (UploadBountyHelper), anonymous, `/artists/701755`, danbooru `dbde9fb`
- `/artists/show_or_new?name=<tag>` redirects to `/artists/<id>` when the artist exists; otherwise it draws the same summary for a new record ("This artist entry does not exist").
  Source: `app/controllers/artists_controller.rb` (`ArtistsController#show_or_new`); `dbde9fb`
- A forum topic's title is the `<h1>` directly in `div#c-forum-topics > div#a-show`, with `span.level-topic` or `span.locked-topic` inside it for a private or deleted topic.
  Source: `app/views/forum_topics/show.html.erb`; `dbde9fb`
- Danbooru's own tooltips (user, post, favorites, votes) are tippy.js instances delegated from `body` and put in `#tooltips`: shown after 500 ms, hidden after 125 ms, their HTML fetched when first shown. The user tooltip attaches to any `a.user` not inside `.user-tooltip-name` (also `a.dtext-user-id-link` and `a.dtext-user-mention-link`), reads the id from `data-user-id` or the `/users/<id>` href, loads `/users/<id>?variant=tooltip`, and is off for touch (`touch: false`). A script's own `a.user` link to `/users/<id>` gets it too.
  Source: `app/javascript/src/javascripts/tooltip.js` (`Tooltip`, `createTooltip`), `user_tooltips.js`, `favorites_tooltip_component.js`; `dbde9fb`

### Profile, site map and the 404 page
- The profile's statistics are `table.user-statistics` (rows of `th` / `td`, a "Favorite Groups" row among them); in `#c-users #a-show` its `th` cells are 15% wide and right-aligned.
  Source: `app/components/user_profile_component/user_profile_component.html.erb`, `app/javascript/src/styles/specific/users.scss`
- `/static/site_map` (`#c-static #a-site-map`) has a list headed `<h2>Profile</h2>` (Profile, Settings, Uploads, Dmails, Favorites, Favorite groups, Saved searches, Upgrade account; Login and Sign up when logged out).
  Source: `app/views/static/site_map.html.erb`
- The 404 page is `#c-static > #a-not-found` ("Page not found"). Routing: [session-and-csp.md](session-and-csp.md).
  Source: `app/views/static/not_found.html.erb`

### CSS variables and rules
- Tag colours: `--general-tag-color`, `--artist-tag-color`, `--copyright-tag-color`, `--character-tag-color`, `--meta-tag-color`; also `--text-color`, `--muted-text-color`, `--inverse-text-color`, `--link-color`, `--card-background-color`, `--body-background-color`, `--form-button-*` (text, disabled text, background, border, hover background, hover shadow, active background), per theme.
  Source: `app/javascript/src/styles/base/040_colors.scss`
- Forum labels: `--forum-topic-status-{new,pending,approved,rejected,ignored}-color`, used by `a.topic-status.label` (uppercase, `--text-xxs` = 0.5625rem, 1px border, 0.25rem radius) in `div#c-forum-topics`.
  Source: `app/javascript/src/styles/base/040_colors.scss`, `app/javascript/src/styles/specific/forum.scss`, `app/javascript/src/styles/base/020_base.scss`
- A link to a user has the classes `user` and `user-<level>`, the level's `level_string` in lower case (`user-gold`, `user-contributor`), plus `user-banned`. `a.user-<level>` sets the name's colour (`--user-<level>-color`, per theme), in any place of the page, so a script's own link gets it by the class alone; Approvers and Contributors share the Builder's. `/users.json` gives `level_string` to anyone. Checked at `71337cc` (2027-01-02).
  Source: `app/helpers/application_helper.rb` (`link_to_user`), `app/javascript/src/styles/common/user_styles.css`, `app/policies/user_policy.rb`
- Every `button`, `input[type=button]` and `input[type=submit]` gets the `--form-button-*` look. `button:not(:disabled):hover` / `:active` (specificity 0,2,1) and `button:disabled` (0,1,1) out-rank a single class, so a script's button rules need an id or more classes and must set background, colour, cursor and `box-shadow` themselves.
  Source: `app/javascript/src/styles/common/buttons.scss`
- `table.striped`: a hovered row's background (`table.striped tbody tr:hover`) out-ranks the even-row stripe (`table.striped tr:nth-child(even)`).
  Source: `app/javascript/src/styles/common/tables.scss`
- `[inert]` and `.inert` get `opacity: 0.5`, `pointer-events: none` and `user-select: none`.
  Source: `app/javascript/src/styles/common/utilities.scss`
- `.card-outlined` is a 1px border with a 0.5rem radius (no shadow).
  Source: `app/javascript/src/styles/common/utilities.scss`

## Conflicts
- **`.ui-widget-overlay` and the `?` dialog.** Danbooru-Personal-Favorite-Pages (`CLAUDE.md`, "Hotkeys" and "Danbooru markup the script depends on", final review R31) says jQuery UI's modals, the `?` key's keyboard shortcuts among them, put up `.ui-widget-overlay` and take the focus back, and that `/static/keyboard_shortcuts` loads into a jQuery UI `.ui-dialog`. At `75a7dcc` the `?` dialog is a non-modal `<dialog class="dialog-component">` and no jQuery UI dialog is modal (`5ea9b78`, `3e36f46`, committed 2026-12-15). The source holds; the script's check of `.ui-widget-overlay` is harmless but now finds nothing (since `b34803c30` the class is not even styled). Note that Danbooru's shortcuts are now skipped for keys pressed inside any `<dialog>`. Fixed in Danbooru-Personal-Favorite-Pages 2.7.2 (2026-12-17): the box goes into either window, and the notes say the overlay check now finds nothing. 2.9.2 (2026-12-22) dropped the overlay check and the `.ui-dialog` window, and its notes on the tag edit window follow `8ac39909d` (`<dialog>`, the form in `.dialog-content`) and name `tag_editor_dialog.js` (`4189d9238`) rather than `posts.js`.
- **jQuery UI dialog z-index.** Danbooru-Mobile-Note-Assist (`CLAUDE.md`, "On-image layers stack like Danbooru's notes") gives a jQuery UI dialog 1000. `div.ui-dialog` is `z-index: 999 !important` (also at `bbd9f40`); 1000 is `.ui-front`. Either way it is above the script's on-image layers (≤ 250), so the rule holds. Since `7be4f95eb` the note edit window is no jQuery UI dialog, and since `b34803c30` (live 2026-12-22) no jQuery UI dialog is left at all; Danbooru's own dialogs start at 999, still above those layers.
- **Dark themes.** BottomUpTagRemoval (`CLAUDE.md`, "Theme") detects dark mode by `body[data-current-user-theme="dark"]` only; `halloween_night` is a dark theme too (`040_colors.scss` gives it the dark palette), and `auto` resolves to it on 31 October when easter eggs are on. HighlightImportantTags checks both. Danbooru-Mobile-Note-Assist's light list (`light`, `pumpkin_spice`) is complete.
- **The artist page's heading.** Danbooru-Insights (`src/apps/tag-analytics-app.ts`, `injectAnalyticsButton`) looks for `#c-artists #a-show h1` first. At `dbde9fb` the artist page has no `<h1>` (above), so the button lands through the script's fallback, the parent of `.post-count`. The source holds.
- **Tap highlight.** Danbooru-Personal-Favorite-Pages cites `020_base.scss` for the browser's tap flash; there is no `-webkit-tap-highlight-color` rule in Danbooru's styles at `75a7dcc` or `bbd9f40`. The flash is the browser's default.

## Superseded
- With the `colored_tag_input` beta, `div.colored-tag-input` was round `div.input.post_tag_string`, and a ResizeObserver (`syncLayout`) copied the textarea's size and styles to the overlay, until `80bc0c00c` (2026-12-22, live 2026-12-24).
- The tag edit window was a jQuery UI dialog until `8ac39909d` (2026-12-21, live 2026-12-22): a `div#edit-dialog` made when first opened and wrapped in `.ui-dialog`, with a pin button; shortcuts and swipes also skipped `.ui-dialog`. `b34803c30` then removed jQuery UI's dialog and button widgets and their styles.
- The note edit window was a jQuery UI dialog (`.ui-dialog.note-edit-dialog`) until `7be4f95eb` (2026-12-18); "Add note" was `href="#"` until `0d38dd78e` (2026-12-19).
- The artist commentary was `#artist-commentary` holding `menu#commentary-sections`, an `h2` and sections with the ids `#original-artist-commentary` / `#translated-artist-commentary`, until `6a1e0f84c` and `d4ea27fc6` (2026-12-18); those names are classes now.
- A failed tag-script or quick-edit request (a 403, a 429) showed nothing until `d4ebe3d` (2026-12-17).
- A DText link to a wiki page whose tag does not exist had a title and a dotted underline for the missing tag until `7feb8b20e` (2026-12-18).
- The profile statistics' "User Activity" row (Moderators and above) had an unclosed `<td>` until `c38a6a3` (2026-12-15).
- Copy Link items had `href="#"` and copied with `$copyToClipboard('…')`, so a Ctrl+click opened nothing, until `cb3f566` (2026-12-16); some other links' modified clicks were taken by page scripts until `663b1a9` and `57e5575` (2026-12-16).
- `<body>` had `data-current-user-ip-addr` until `bbd2965` (2026-12-16). The page scripts' `Post.LOW_TAG_COUNT` and `Post.HIGH_TAG_COUNT` were removed in `5265c3a` (2026-12-16).
- The tag counter was `span[data-tag-counter][data-for="#post_tag_string"]` (`tag_counter.js`) until `5ae5759` (2026-12-11), which made the tag box `TagEditorComponent` with `.tag-editor .tag-count`.
- Closing the tag edit dialog ran `$("div.input").has("#post_tag_string").prevAll().show()`, writing `display: block` on hidden elements before the tag box, until `5ae5759` (2026-12-11).
- jQuery UI modal dialogs (`modal: true`, with `.ui-widget-overlay`): the `?` keyboard shortcuts dialog, `Utility.dialog`, the saved-search dialog. Replaced by the non-modal `Dialog` (`dialog.js`) in commits authored 2026-12-05 and committed 2026-12-15 (`5ea9b78`, `3e36f46`, `17d830f`).

## Used by
- Danbooru-Personal-Favorite-Pages: the list page over `#a-not-found`; navbar buttons beside `#nav-more` / in `#main-menu`; logo double tap on `a#app-logo` (`integrations/navbar.ts`); the memo band as `#page`'s first child; `table.user-statistics` (`integrations/profile.ts`); the site map's Profile list; `…` menu item (`integrations/message-menu.ts`); tag memo flags around `.tag-editor`, `.tag-count`, `.colored-tag-input`, `#related-tags-container`, `#edit-dialog`, `#quick-edit-form` (`integrations/tag-flags.ts`); wiki alias notice (`integrations/alias.ts`); `data-shortcut` give-way and `.ui-widget-overlay` (`integrations/hotkeys.ts`); `keepTouches` against `swipeable.js`; `body` attributes `current-user-id`, `show-deleted-posts`, `is-approver` (`model/user.ts`); forum label and tag colour variables, `[inert]` dimming, button rules (`src/styles.css`).
- Danbooru-Mobile-Note-Assist: `section.image-container.note-container`, `#image`, `#notes article`, post meta tags; native conflict guard on `body.mode-translation` and `dialog.note-edit-dialog[open]` (v6.6.0; `.ui-dialog.note-edit-dialog` before), blocking `#translate` and bare N (`state/native-conflict`, `interactions/native-block`); `header#top` (`interactions/layout-watch`); note z-indexes (`config.ts`); theme attribute (Confirm popover palette); button rules (`styles/`, `test/styles.test.ts`).
- Danbooru-Insights: `data-current-user-time-zone`, `data-current-user-level`; `data-current-user-theme` (`ui/theme-palette.ts`, `DANBOORU_DARK_THEMES`); Danbooru's birthday backdrop (`core/seasons.ts`, post #1's day as `is_danbirthday?` reads it); `table.user-statistics` label column (`ensureGrassWrapper`, `keepStatsLabelColumn`).
- MistypedTagFixer: `form#form`, `#post_tag_string`, `#post_old_tag_string`, `li.tag-type-<n>[data-tag-name]`, `span.post-count[title]`, the image container's data, `.tag-editor .tag-count`, `ul.ui-autocomplete` items, `#mode-box`, `#tag-script-field`, `body[data-mode-menu]`, `#quick-edit-form[data-post-id]`, `article.post-preview`, `#notice`, `#a-not-found`, the site map.
- HighlightImportantTags: `body` attributes `postId`, `postUploaderId`, `currentUserId`, `currentUserTheme` (`dark`, `halloween_night`); `#tag-list li[data-tag-name]`, `a.search-tag`, `.post-count`, `#tag-list h3`; `#a-not-found`; `meta[name="csrf-token"]`; Danbooru's `<button>` styling.
- GroupingTags: the autocomplete's jQuery-only `input` event (it listens to `selectionchange` too), the `--<category>-tag-color` variables, the tag box's heading (`label[for="post_tag_string"]` and the span it is in) and the class `toggle-switch` for its on/off switch, `#post_old_tag_string`, `.colored-tag-input` and its overlay (`NativeOverlayMarker`), `.tag-count`, `#tag-list li.tag-type-<n>[data-tag-name]`, `.character-tag-list` and `.general-tag-list` (heading and list).
- BottomUpTagRemoval, GroupingTags: the tag edit form's submit (`form#form`) and `#post_tag_string`; BottomUpTagRemoval's dark-theme check.
- NextRandomPost: `data-current-user-show-deleted-posts`; `Danbooru.notice`.
- UploadBountyHelper: the list's button in `div#c-forum-topics div#a-show > h1`; the artist page's `a.heading` and `.post-count`; user links (`a.user.user-<level>`, `data-user-id`); the theme's colour variables; the dark themes by `data-current-user-theme`.
