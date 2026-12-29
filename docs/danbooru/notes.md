# Notes

Checked against danbooru `dbde9fb` (2026-12-29), the commit the live site runs.

## Facts

### The note
- `x`, `y`, `width`, `height` are integers in the original image's pixels. The note must lie inside the image (`x, y ≥ 0`, `x + width ≤ image_width`, `y + height ≤ image_height`), else "Note must be inside the image".
  Source: `db/structure.sql` (`notes`), `app/models/note.rb` (`Note#validate_note_within_image`)
- At least 10 × 10 px (or the whole image when it is smaller), checked on create and when the size changes.
  Source: `app/models/note.rb` (`MIN_NOTE_SIZE`, `validate_note_size`)
- At most 1200 active notes per post. Only image posts (jpg, gif, png, webp, avif) take notes.
  Source: `app/models/note.rb` (`MAX_NOTES_PER_POST`, `validate_notes_per_post`, `validate_post_can_have_notes`), `app/models/post.rb` (`can_have_notes?`, `is_image?`)
- The body is normalized when assigned: NFC; U+180E, U+200B, U+200C, U+2060, U+FEFF removed (U+200D kept); every `\p{Zs}` and tab made a space; every line break (`\r\n`, `\r`, `\n`, `\v`, `\f`, U+0085, U+2028, U+2029) made CRLF; then stripped.
  Source: `app/models/note.rb` (`normalizes :body`), `config/initializers/core_extensions.rb` (`normalize_whitespace`, `strip_zwsp`, `normalize_spaces`, `normalize_eol`)
- The normalized body must not be blank or invisible and is at most 5000 characters (Ruby `length`: code points, so a line break counts 2), checked on create and when the body changes. A longer note is refused whole (422), never cut.
  Source: `app/models/note.rb` (`validates :body`), `app/logical/visible_string_validator.rb`
- A new or changed body whose HTML the parser gives up on (nested deeper than 40, too many unclosed tags, too many attributes on one element) is refused: "Body HTML is nested too deeply" and the like. So is one with more than 250 tags once parsed ("Body HTML has too many tags (max: 250). Check for unclosed tags"; the parsed HTML can hold more tags than the text), or with more attribute text than twice the body's length.
  Source: `app/models/note.rb` (`validate_body_html`), `app/logical/note_sanitizer.rb` (`parse!`, `MAX_TAGS`), `app/logical/danbooru/html.rb`; `012a8fd21`, `46b528c33`
- A new or changed body with a tag left open or closed in the wrong order is refused: "Body has unclosed or mismatched HTML tags: b, i" (the first 5). `p`, `li`, `rt` and `rp` may stay open, and a closing tag that closes nothing is ignored. A block tag (`blockquote center div h1–h6 hr li ol pre ul`) inside a `p` closes the `p`; when that breaks the tags around it, the message says `div inside p`. A body sent back unchanged is not checked, so an old note with open tags can still be moved, resized, deleted and restored. Copying notes to another post skips this check; when a copy breaks another limit, nothing is copied and an error shows.
  Source: `app/models/note.rb` (`validate_body_tags`, `copy_to`), `app/models/post.rb` (`copy_notes_to`), `app/logical/note_sanitizer.rb` (`tag_errors`, `OPTIONAL_CLOSING_TAGS`, `BLOCK_TAGS`), `test/unit/note_sanitizer_test.rb`; `edad6ab24`, `2e497121e`, `f357e90f6`
- A post's active notes hold at most 100,000 characters in total, checked when a note is created or restored or its body changes: "Post can't have more than 100000 characters of notes in total".
  Source: `app/models/note.rb` (`MAX_NOTES_LENGTH_PER_POST`, `validate_notes_length_per_post`); `7195862f3`
- Deleting is soft: `DELETE /notes/<id>.json` sets `is_active: false`; a PUT with `is_active: true` brings the note back.
  Source: `app/controllers/notes_controller.rb` (`destroy`), `app/policies/note_policy.rb` (`permitted_attributes_for_update`)
- Every saved change to position, size, `is_active` or body makes a note version, but a change by the user who made the note's last version within the hour rewrites that version (its `created_at` stays, `updated_at` moves).
  Source: `app/models/note.rb` (`create_version`, `merge_version?`, `merge_version`)

### Requests
- `/notes.json` is one global list: filter by `search[post_id]`, and `search[is_active]=true` to leave out deleted notes. There is no `/posts/<id>/notes.json`.
  Source: `app/policies/note_policy.rb` (`searchable_attributes`), `config/routes.rb` (`resources :notes`, `resources :posts`)
- Sorted by id, newest first; at most 1000 a page in JSON (200 in HTML). A post with more than 1000 notes needs a second page, `page=b<lowest id>` (see [pagination.md](pagination.md)).
  Source: `app/controllers/notes_controller.rb` (`index`, `max_limit`), `app/logical/concerns/searchable.rb` (`default_order`)
- `POST /notes.json` takes `note[x, y, width, height, body, post_id]` and answers the note; `PUT /notes/<id>.json` takes `note[x, y, width, height, body, is_active]`. A refusal is 422 `{"success": false, "reasons": [...]}`.
  Source: `app/controllers/notes_controller.rb` (`create`, `update`), `app/policies/note_policy.rb` (`permitted_attributes_for_create`, `permitted_attributes_for_update`)
- Notes have HTML pages too: `/notes/new` (takes `note[post_id]` and the other note params) and `/notes/<id>/edit`, a form of position, size and body with the post drawn as on its own page (`section.image-container`, so blacklisted and level-restricted posts stay hidden) and the note's place over it (`svg.note-position-preview` holding one `<rect>`, only when the note has a position and the viewer may see the post) and, on the edit page, a "Deleted" toggle (`note[is_active]`, inverted). An HTML update returns to the edit page. The `/notes` list has an Edit link per note, and a note's pages an Edit link in the secondary links (`data-shortcut="e"`). The JSON answers are unchanged.
  Source: `config/routes.rb` (`resources :notes`), `app/controllers/notes_controller.rb` (`new`, `edit`, `update`), `app/views/notes/_form.html.erb`, `app/components/post_media_component/post_media_component.html.erb`, `app/views/notes/index.html.erb`, `app/views/notes/_secondary_links.html.erb`; `d47b7ec82`, `0d38dd78e`, `4665215ae`, `da06944e4`
- A note saved without `x`, `y`, `width` or `height` fails validation (422 in JSON) as any other invalid note.
  Source: `app/models/note.rb` (`validates … presence`, `validate_note_within_image`); `8a5a1bd44`
- Writing and previewing need an unbanned, unrestricted member, and a post not ban-blocked for the user.
  Source: `app/policies/note_policy.rb` (`create?`, `preview?`), `app/policies/application_policy.rb` (`unbanned?`)
- notes#preview (`GET` or `POST /notes/preview.json`) builds a new note from `note[x, y, width, height, body, post_id]` and validates it as a create, so a body alone is a 422 (position and size missing). Valid, it answers the note with `sanitized_body`. Danbooru's own editor sends the whole note.
  Source: `app/controllers/notes_controller.rb` (`preview`), `app/models/note.rb` (`sanitized_body`), `app/javascript/src/javascripts/notes.js` (`Body#preview_text`)
- A preview refuses HTML that can't be parsed, but does not check for open tags: a body it draws can still be refused when saved. It does not count the post's notes, so it works on a post with 1200.
  Source: `app/models/note.rb` (`validate_body_html`, `validate_body_tags`, `validate_notes_per_post`: `except_on`), `app/controllers/notes_controller.rb` (`preview`); `012a8fd21`, `784672586`, `edad6ab24`
- Preview is limited to 2 a second (burst 60); writes have their own buckets by the user's note history (see [rate-limits.md](rate-limits.md)). A note refused for its HTML counts in the normal write bucket, not in the one for invalid notes, since the HTML is parsed only after the limit is checked.
  Source: `app/policies/note_policy.rb` (`rate_limit_for_preview`, `rate_limit_for_write`), `app/models/note.rb` (`except_on: :rate_limit`); `46b528c33`
- `/note_versions.json` (1000 a page, newest id first) searches `updater_id`, `post_id`, `note_id`, `created_at`, `body`, `version` and the geometry. A version holds the whole note as it was.
  Source: `app/controllers/note_versions_controller.rb` (`index`), `app/policies/note_version_policy.rb`, `db/structure.sql` (`note_versions`)

### NoteSanitizer
- Elements: `code center tn h1–h6 a span div blockquote br p ul li ol em strong small big b i font u s pre ruby rb rt rp rtc sub sup hr wbr`. No `style`, `link`, `img` or `script`.
  Source: `app/logical/note_sanitizer.rb` (`ALLOWED_ELEMENTS`)
- Attributes: `style` and `title` on all; `href` on `a`; `class` on `span`, `div`, `p`; `align` on `div`, `p`; `color` and `size` on `font` (no `face`).
  Source: `app/logical/note_sanitizer.rb` (`ALLOWED_ATTRIBUTES`)
- Classes kept: `note-box-attributes`, `level-1`…`level-5`, `tn`, `tag-type-0/1/3/4/5`; any other class is dropped.
  Source: `app/logical/note_sanitizer.rb` (`ALLOWED_CLASSES`, `sanitize_classes!`)
- `href`: `http`, `https` and relative only; every `a` gets `rel="external noreferrer nofollow"`.
  Source: `app/logical/note_sanitizer.rb` (`sanitize!`: `protocols`, `add_attributes`)
- CSS: a declaration stays only when its property is listed and every value token has an allowed type; otherwise it is dropped whole. Listed among others: `position` (`absolute`, `relative` only), `inset`, `z-index`, `transform` (transform functions), `filter`, `text-shadow`, `-webkit-text-stroke`, `background(-color)`, `border-radius`, `justify-content`, `align-items`, `font-family`, `white-space`. No `url()`, no comments, no at-rules; `var(--x)` only in `color`, `background-color`, `font-family`.
  Source: `app/logical/note_sanitizer.rb` (`ALLOWED_PROPERTIES`, `ALLOWED_FUNCTIONS`, `allowed_css_value?`)
- The value types those effects take: `box-shadow` colors, lengths, math functions and `inset` / `none`; `filter` only `blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate sepia` (or `none`); `z-index` any number, negative included; `inset` lengths, percentages, math functions or `auto`. A length is `0` or a number with one of `px em rem ex ch cap lh rlh vw vh vmin vmax vi vb cm mm q in pt pc`; a negative one passes.
  Source: `app/logical/note_sanitizer.rb` (`ALLOWED_PROPERTIES`, `ALLOWED_FUNCTIONS` `filter_function`, `LENGTH_UNITS`, `allowed_css_value?`)
- Gradients: `linear-gradient`, `radial-gradient`, `conic-gradient` and their `repeating-` forms are allowed in `background`, `background-image`, `border-image` and `-webkit-mask`, with colors, lengths, percentages, numbers, angles, math functions and the keywords `to top bottom left right center circle ellipse … at from`. `background-image: linear-gradient(to bottom, #fd999b, #ff3338)` is kept; a gradient holding `attr()` is dropped.
  Source: `app/logical/note_sanitizer.rb` (`ALLOWED_PROPERTIES`, `ALLOWED_FUNCTIONS` `gradient_function`), `test/unit/note_sanitizer_test.rb`
- Line breaks in the text come out as `<br>`; one inside an attribute (`title="a⏎b"`) stays a line break. So a line feed left in the sanitized HTML belongs to an attribute.
  Source: `app/logical/note_sanitizer.rb` (`sanitize!`, `mark_newlines!`); `735396432`
- A body whose HTML can't be parsed (an old note; a new one is refused) is shown as its source: escaped text with `<br>` for its line breaks.
  Source: `app/models/note.rb` (`sanitized_body`), `app/logical/note_sanitizer.rb` (`sanitize`); `012a8fd21`
- A CSS declaration with functions nested deeper than 5 is dropped; the rest of the style and the body stay.
  Source: `app/logical/note_sanitizer.rb` (`sanitize_style`, `max_css_nesting_depth`), `test/unit/note_sanitizer_test.rb`; run with Sanitize 7.0.4, 2026-12-29
- On the post page each active note is a `#notes article` (section hidden) with `data-id`, `data-x`, `data-y`, `data-width`, `data-height`, `data-body` (the raw body; an HTML parser reads its CRLF as LF) and the sanitized body as content.
  Source: `app/views/posts/show.html.erb`

### Embedded notes
- A post's `has_embedded_notes` is bit 0 of `bit_flags`: JSON shows `bit_flags`, not the name. It is set by `PUT /posts/<id>.json` with `post[has_embedded_notes]` (the edit form's "Embed notes"), searched with `embedded:`, and makes no post version.
  Source: `app/models/post.rb` (`has_bit_flags`, `embedded_matches`, `saved_change_to_watched_attributes?`), `app/policies/post_policy.rb` (`permitted_attributes_for_update`), `app/views/posts/partials/show/_edit.html.erb`
- The post page has `<meta name="post-has-embedded-notes" content="true|false">`; an embedded post also has `div.embedded-notes` in `section.note-container`. notes.js reads the meta tag.
  Source: `app/views/posts/show.html.erb`, `notes.js` (`Note` constructor)
- Embedded boxes go into `div.embedded-notes` (absolute, `inset: 0`, `overflow: hidden`, `contain: paint`, `z-index: 100`), so they are clipped to the image. A box gets `.embedded` and a `div.note-box-inner-border` holding the sanitized body as it is (its line breaks are `<br>` already).
  Source: `app/javascript/src/styles/specific/notes.css`, `notes.js` (`Box` constructor, `Body#set_text`)
- Text scales with the image: `--note-font-size` on `.note-container` is its width over `data-large-width`, in %. Before reading the box settings, `normalize_sizes` rewrites every element's font size in % and its margins, paddings, `letter-spacing` and `line-height` in em through `element.style`, so the browser re-serializes each `style` attribute first.
  Source: `notes.js` (`Box.scale_all`, `Body#display_text`, `Note#normalize_sizes`)
- Only those are rewritten (`letter-spacing`, `line-height`, the four margins and paddings, and the font size). A length anywhere else (`filter: blur()`, `box-shadow`, `text-shadow`, `-webkit-text-stroke`) stays as written, so it grows and shrinks with the image only when it is in `em`; a `px` length is the same on a phone and on a large screen.
  Source: `notes.js` (`Note.NORMALIZE_ATTRIBUTES`, `Note#normalize_sizes`)
- An embedded box does not clip its body: `div.note-box.embedded` sets no `overflow`, so what the body draws past the box (a shadow, a blur, an element placed outside) shows, clipped only by `div.embedded-notes` at the image's edge. `div.note-box-inner-border` is not positioned, so an element of the body with `position: absolute` is placed against the box itself (`div.note-box` is `position: absolute`). The box has a `z-index`, so it is a stacking context: a child at `z-index: -1` paints over the box's background and under the text.
  Source: `notes.css` (`div.embedded-notes`: "Embedded notes may overflow their note box, but not the image"; `div.note-box`, `&.embedded`, `div.note-box-inner-border`), `notes.js` (`Box` constructor)
- An embedded box has a 1 px border, transparent until hovered (then `--note-box-border-color`), outside the note's rectangle (`box-sizing: content-box`), and its background paints under that border too. So a body element at `inset: 0` leaves a 1 px ring of the box's background color around it; to cover the whole box it needs `inset: -1px`. A child at `z-index: -1` paints over the box's border as well as its background (a stacking context paints its own background and borders first), so where it is opaque it hides the hover border.
  Source: `notes.css` (`div.note-box`, `&.embedded`, `&.embedded:hover`)
- Box settings: from the first `.note-box-attributes` element, five properties are copied onto the box: `background-color`, `border-radius`, `transform`, `justify-content`, `align-items`. Each is the first `;`-separated declaration matching `(^| )<name>:` (case-sensitive; a `background` or `place-*` shorthand does not count). A background whose computed color is `rgba(…)` (translucent) is dropped; of `transform` only the first `rotate(…)` is kept. The element's first `level-1`…`level-5` class goes onto the box.
  Source: `notes.js` (`COPY_ATTRIBUTES`, `Box#copy_style_attributes`, `Box#permitted_style_values`)
- Stacking inside the layer: an unhovered box with `level-N` has `z-index: 100 + N`, plain ones 100, a hovered one 200. Boxes are added in the order of the `#notes` articles, which is by note id, oldest first; so of two overlapping boxes on one level the newer note is on top.
  Source: `notes.css` (`&.embedded`), `notes.js` (`Note.load_all`), `app/views/posts/show.html.erb`; `f8a193091`
- A box with a copied `rotate()` (0° too) is kept inside the image: its turned corners must fit, and stop 2 displayed px short of the right and bottom edges; the image size is read with `parseInt` (rounded down). A box found elsewhere is moved there and gets `out-of-bounds` (the unsaved border colour). A turned box larger than the image: "Box too large to be rotated!" and the box is shown unturned.
  Source: `notes.js` (`Box#copy_style_attributes`, `get_min_max_position`, `get_bounding_box`)
- On an embedded post a rotated note that is dragged or resized is saved at that clamped place; arrow-key nudges are not clamped.
  Source: `notes.js` (`Box#place_note`, `key_nudge`)

### Boxes and stacking
- `div.note-box` is `content-box` with a 1 px border outside the note's rectangle; `left`, `top`, `width`, `height` are % of the image.
  Source: `notes.css` (`div.note-box`), `notes.js` (`Box#place_note`)
- `div.note-box` z-index 100, hovered 200; `div.note-body` 150; `div#note-preview` (the box drawn while creating) 250.
  Source: `app/javascript/src/styles/specific/notes.css`
- On a touch screen a box drags only in translation mode and a tap toggles its text (`.viewing`); a mouse drags at any time. A click on `#image` toggles `.hide-notes` on `.note-container`.
  Source: `notes.js` (`Box` constructor, `Box#on_click`, `Note.initialize_all`)

### Danbooru's note editor
- Translation mode is `body.mode-translation`. The "Add note" link `#translate` (`data-shortcut="n"`, only on posts that can have notes; its `href` is `/notes/new?note[post_id]=<id>`) toggles it; shortcuts.js clicks it on a bare `n`. A click with Ctrl, ⌘, Shift or Alt held is left to the browser, which opens the new-note page. In it a drag on `#image` draws a new note, and turning it on fetches the edit window's HTML ahead of use.
  Source: `notes.js` (`TranslationMode`, `Note.initialize_all`), `app/components/post_options_component/post_options_component.html.erb`, `app/javascript/src/javascripts/shortcuts.js` (`initialize_data_shortcuts`)
- The edit window is Danbooru's own dialog, `dialog.dialog-component.note-edit-dialog` (title "Edit note" in `.dialog-title`), not a jQuery UI one. Its HTML comes from `GET /notes/new?note[post_id]=<id>` asked as a script (the answer calls `Danbooru.Dialog.open(…)`) and is kept, so opening it again sends nothing. Inside: a `textarea`, `button.note-save-button`, `.note-preview-button`, `button[name=cancel]`, `.note-delete-button` and `a.note-history-button` (`/note_versions?search[note_id]=<id>`); Ctrl/Cmd+Enter saves.
  Source: `notes.js` (`Note.Edit.show`, `bind`, `TranslationMode.start`), `app/views/notes/new.js.erb`, `app/views/notes/_edit_dialog.html.erb`, `app/components/dialog_component/dialog_component.html.erb`; `7be4f95eb`
- Every `.note-box` on the page gets `.editing` before the window is fetched and loses it on the window's `close` (or when the fetch fails). A click on another note while the window is open switches the window to that note (asking first when the text has unsaved changes; not while a save is under way). A closed window is removed from the document.
  Source: `notes.js` (`Note.Edit.show`, `switchNote`, `bind`), `app/javascript/src/javascripts/dialog.js` (`open`); `7be4f95eb`, `32caebe20`
- A selected box (`.movable`) moves 1 original-image px per arrow key and resizes with Shift+arrows.
  Source: `notes.js` (`Note#select`, `key_nudge`, `key_resize`)

### Fonts
- `fonts.css`, in the site's stylesheet on every page, serves Comic, Mono, Slab Serif, Slab Sans, Narrow, Formal Serif, Print, Hand, Formal Cursive, Blackletter, Scary and Childlike, and the same faces as Comic Sans MS (Comic), Rockwell (Slab Serif), Impact (Slab Sans) and Arial Narrow (Narrow).
  Source: `app/javascript/src/styles/common/fonts.css`, `app/javascript/packs/application.js`
- A note cannot load any other font: no `style` or `link` element, no at-rules, no `url()`.
  Source: `app/logical/note_sanitizer.rb`

## Conflicts
- Danbooru-Mobile-Note-Assist `CLAUDE.md` ("On-image layers stack like Danbooru's notes") gives Danbooru's notes as `div.note-box` 100, hovered 200, `#note-preview` 250. That holds for a post without embedded notes. On an embedded post the native boxes sit inside `div.embedded-notes`, its own stacking context at z-index 100, so their 101–105 and 200 order them only among themselves (`notes.css`). The script's layers outside it compare against 100.

## Superseded
- Until `f8a193091` (2026-12-27, live by 2026-12-29) the `#notes` articles came in no fixed order (`post.notes.active`): editing a note could move it after newer ones, so which of two overlapping notes on one level was on top could change.
- Until 2026-12-29 a note with open or misnested tags, with more than 250 tags, or taking its post past 100,000 characters of notes was saved, and a preview on a post with 1200 notes failed (`edad6ab24`, `46b528c33`, `7195862f3`, `784672586`).
- Until `735396432` (2026-12-25, live by 2026-12-29) the sanitizer kept line breaks and notes.js made every `\n` of the HTML a `<br>` as it drew a note (`Body#set_text`), inside attributes too.
- Until `012a8fd21` (2026-12-27, live by 2026-12-29) a note whose HTML can't be parsed was saved, and its sanitized body was empty.
- Until `42a0b17f8` (2026-12-22) the note styles were in `notes.scss`; the rules are the same in `notes.css`.
- Until `4665215ae` and `da06944e4` (2026-12-20, live 2026-12-22) the note form drew the image inside the SVG (an `<image>` and the `<rect>`), whatever the viewer's blacklist.
- Until `7be4f95eb` (2026-12-18) the edit window was a jQuery UI dialog (`classes: {"ui-dialog": "note-edit-dialog"}`, so `.ui-dialog.note-edit-dialog`), built in the page with no request, and a click on another note while it was open did nothing.
- Until `d47b7ec82` (2026-12-19) notes had no HTML pages of their own (`resources :notes, except: [:new, :edit]`) and "Add note" was `href="#"`. Until `8a5a1bd44` (2026-12-19) a note saved without a position answered 500.
- Until 2026-12-15 Danbooru's editor read `data-body` with jQuery `.data()`, which parsed a body that looked like JSON (`{"a": 1}`, `[ ]`, `null`), so saving it overwrote the body; it now reads `attr("data-body")` (`b8ccdd722`).
- Until 2026-12-15 a `#note-<id>` address naming a note not on the post threw in notes.js and stopped the rest of it (a click on the image no longer toggled notes) (`07e73dc6f`).

## Used by
- Danbooru-Mobile-Note-Assist: `api/notes` (`fetchServerNotes` paging, POST / PUT / DELETE), `utils/note-body.serverNoteBodyLength`, `confirm/close-tags` and `utils/note-tags` (closes open tags before a send), `api/notes.apiPreviewNote` and `state/sanitized-html`, `ui/link-popover.normalizeUrl`, `utils/note-box-attrs` (with `feather`, the Edge slider's soft edge: an empty `position: absolute; inset: 0; z-index: -1` element with a `box-shadow` in `em`), `utils/note-box-attrs/gradient` (the Color row's gradient: an empty `position: absolute; inset: -1px; z-index: -1` element with a `background-image` gradient), `ui/embed-text-soften` (the Soften slider: `filter: blur()` in `em`), `utils/text-shadow`, `utils/embed-geometry.rotatedPositionRange`, `ui/embed-layer`, `ui/embed-preview`, `ui/embed-order` and `ui/embed-layer.paintRank` (paint order), `utils/note-fonts`, `api/posts` and `state/post-embed` (`bit_flags`, `has_embedded_notes`), `state/native-conflict`, `interactions/native-block`, the z-index constants in `config.ts`, `e2e/native-notes.js`.
- Danbooru-Insights: the Grass notes metric (`core/data-manager`, `/note_versions.json` by `updater_id`) and the activity feed's `note` type (`core/analytics-data-manager`).
