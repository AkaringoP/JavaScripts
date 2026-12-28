# Uploads

Checked against danbooru `957c3be` (2026-12-27), the commit the live site runs since 2026-12-28.

## Facts

### Starting an upload
- `/uploads/new?url=<address>&ref=<referrer>` fills the "Paste URL" field (`upload[source]`) and the hidden `upload[referer_url]`. When the field starts with `http://` or `https://`, the page submits it at once (`POST /uploads.json`).
  Source: `app/controllers/uploads_controller.rb` (`new`), `app/components/file_upload_component/file_upload_component.html.erb`, `file_upload_component.js` (constructor)
- After submitting, the page asks `/uploads/<id>.json` every 250 ms until the upload is done or has several files, then opens `/uploads/<id>` with the page's other query parameters (`url` and `ref` dropped), replacing the history entry when `url` was given. A failed request is tried again after twice the wait, five tries in all (250 ms to 4 s); then the page stops with the notice "Couldn't check if the upload finished. Go to upload #N to see it." `/uploads/<id>/assets` checks `/upload_media_assets.js` with the same retries.
  Source: `app/javascript/src/javascripts/utility.js` (`Utility.upload_poll_delay`, `poll`, `pollUpload`), `file_upload_component.js` (`pollStatus`), `upload_media_assets.js` (`loadAssets`)
- `/uploads/batch` redirects to `/uploads/new`; a Rails `redirect(path:)` keeps the query.
  Source: `config/routes.rb` (`resources :uploads`, `get :batch`)
- Upload pages need an unbanned, unrestricted member; anyone else gets 403 "Access denied".
  Source: `app/policies/upload_policy.rb` (`create?`), `app/policies/application_policy.rb` (`new?`, `unbanned?`), `app/controllers/application_controller.rb` (`Pundit::NotAuthorizedError`)
- An upload's source must be an http(s) URL of at most 2000 characters, given instead of a file, never with one. It is stored normalized (`Danbooru::URL#to_normalized_s`). Creating uploads has its own rate limit (see [rate-limits.md](rate-limits.md)).
  Source: `app/models/upload.rb` (`normalizes :source`, `validate_source`, `validate_file_and_source`), `app/policies/upload_policy.rb` (`rate_limit_for_create`)
- A pixiv sample address with a date and a page (also the newer `<id>-<hash>_p<N>` names) is turned into the original by trying jpg, png and gif in turn. An artwork address takes every page. A ugoira sample address without a page uploads its first frame as a still. A ugoira zip whose date is older than the work's latest one gives nothing.
  Source: `app/logical/source/url/pixiv.rb` (`candidate_full_image_urls`, `ugoira_frame_url?`), `app/logical/source/extractor/pixiv.rb` (`image_urls`)

### The upload page
- `/uploads/<id>` shows "Processing upload..." and reloads every second while no file is in; the same while its one file loads. With several files it redirects to `/uploads/<id>/assets`, where each preview has `data-is-posted` and a "post #N" link when the file has a post.
  Source: `app/views/uploads/show.html.erb`, `app/components/upload_post_component/upload_post_component.html.erb`, `app/controllers/uploads_controller.rb` (`show`), `app/views/upload_media_assets/_preview.html.erb`
- With one file that already has a post, `/uploads/<id>` redirects to the post with "Duplicate of post #N".
  Source: `app/controllers/uploads_controller.rb` (`show`)
- Otherwise it shows `UploadPostComponent`: `.upload-container[data-media-asset-id]` (Alpine `uploadPostComponent`) around `form#form.upload-form`, which posts to `/posts` with hidden `upload_media_asset_id` and `media_asset_id`. `#post_source` holds the post's source; the button is `input[type="submit"][value="Post"]`.
  Source: `upload_post_component.html.erb`, `app/helpers/application_helper.rb` (`edit_form_for`), `app/logical/danbooru/form_builder.rb` (`submit_button`)
- `/uploads/<id>` reads `post[tag_string]`, `post[rating]`, `post[parent_id]`, `post[source]`, `post[is_pending]` and `post[artist_commentary][…]` from its query to fill the form.
  Source: `app/controllers/uploads_controller.rb` (`show`), `app/policies/post_policy.rb` (`permitted_attributes_for_show`)
- The page loads whole: no Turbo or other in-page navigation in Danbooru; Alpine runs the component.
  Source: `package.json`, `app/javascript` (no Turbo), `upload_post_component.js`
- A submit with no rating picked and no `rating:` in the tags is cancelled with `preventDefault` and `stopPropagation`. Other `submit` listeners on the form, and capture listeners above it, still see it.
  Source: `upload_post_component.js` (`checkRating`)
- `/uploads/<id>.json` and `/upload_media_assets/<id>.json` answer only the uploader and moderators. Their JSON is the record; only the HTML builds the post form.
  Source: `app/policies/upload_policy.rb` (`show?`), `app/policies/upload_media_asset_policy.rb` (`show?`), `app/controllers/upload_media_assets_controller.rb` (`show`)

### Duplicates and similar images
- "Pixel-Perfect Duplicate" is drawn with the page: posts whose file has the same `pixel_hash`.
  Source: `app/components/upload_post_component.rb` (`duplicates`)
- After load the page asks `/iqdb_queries.js?limit=5&search[media_asset_id]=…&search[similarity]=25&search[high_similarity]=50`; the answer fills the Similar tab and un-hides `.upload-duplicate-warning` when a match scores 85 or more. A failed request shows an error notice.
  Source: `upload_post_component.js` (`initializeSimilar`), `app/views/iqdb_queries/show.js.erb`, `app/components/similar_images_component.rb` (`DUPLICATE_THRESHOLD`)
- `/iqdb_queries` (also `.json`, and `/posts/<id>/similar`) takes `url`, `image_url`, `file_url`, `post_id`, `media_asset_id`, `hash`, `limit`, `similarity`, bare or under `search[…]`. It needs an account; 1 search a second, burst 20.
  Source: `app/controllers/iqdb_queries_controller.rb` (`show`), `app/policies/iqdb_client_policy.rb`, `config/routes.rb`
- A search IQDB cannot do is a 422 with the reason (an address that is not one, has no image or several; a file it cannot read), and one it is down for a 503 ("IQDB is unavailable. Try again later."). The HTML page shows the same words as a notice over no matches.
  Source: `app/logical/iqdb_client.rb` (`Error`, `UnavailableError`), `app/controllers/iqdb_queries_controller.rb` (`show`), `app/controllers/application_controller.rb` (`rescue_exception`); `cd20ad48d`, `37ff966df`

### Media assets and posts
- A post belongs to its file by MD5: a media asset `has_one :post` (deleted posts too), and a post's MD5 is unique on create.
  Source: `app/models/media_asset.rb` (`has_one :post`), `app/models/post.rb` (`validates :md5`)
- `/media_assets/<id>.json?only=id,post[id]` tells whether the file has a post, for anyone; `md5`, `pixel_hash`, `file_key` and `variants` are left out when the viewer may not see the image.
  Source: `app/policies/media_asset_policy.rb` (`index?`, `api_attributes`), `app/models/media_asset.rb` (`available_includes`)
- Posting a file that already has a post makes no second post. If the user may edit that post, the form's tags are added to it, its rating replaced by the form's and its parent set when the form gives one ("Duplicate of post #N; merging tags", followed by the edit's warnings, or "Duplicate of post #N; couldn't merge tags: …" when the post refuses the edit); otherwise only "Duplicate of post #N". Either way the user lands on that post.
  Source: `app/controllers/posts_controller.rb` (`create`); `e2f3727a1`
- Posting an upload whose file failed or was deleted is a 422 ("The file isn't available. It may have failed to upload or been deleted. Try uploading it again"); its `/uploads/<id>` page opens.
  Source: `app/models/post.rb` (`validate_media_asset_is_active`), `app/components/upload_post_component/upload_post_component.html.erb`; `5c1d6b5`, `74a7046`

### Sources
- A post's source is `UploadMediaAsset#canonical_url`: the image address when a page address can be derived from it (pixiv), else the extractor's page address, else the stored page address, else the image address.
  Source: `app/models/upload_media_asset.rb` (`canonical_url`), `app/logical/source/README.md`
- So a pixiv post's source is the original image, `i.pximg.net/img-original/img/<date>/<id>_p<N>.<ext>`: page and revision date can be read from it.
  Source: `app/logical/source/url/pixiv.rb` (`page_url`, `full_image_url`)
  Live: 2026-11-30 (PixivSearchAndUpload), anonymous: 197 of the 200 newest pixiv posts had it, the other 3 a ugoira zip
- A post's `pixiv_id` is set on save from any pixiv address with a work id, an artwork page included; `pixiv:<id>,<id>` (or `pixiv_id:`) searches it.
  Source: `app/models/post.rb` (`parse_pixiv_id`, `pixiv` in the metatag search)
- A tweet image (`pbs.twimg.com/media/…`) has no page address of its own and counts as a bad link; its original is `…/media/<file>.<ext>:orig`. Uploaded with the tweet as `ref`, the post's source is `https://x.com/<user>/status/<id>`: no `/photo/N`, no media name. The user name comes from the address, the referrer or Twitter's API.
  Source: `app/logical/source/url/twitter.rb` (`parse`, `page_url`, `bad_link?`), `app/logical/source/extractor/twitter.rb` (`page_url`, `username`, `status_id`)
- twitter.com, x.com, fxtwitter.com, vxtwitter.com, fixupx.com, nitter.net, xcancel.com and others all parse as Twitter; a status address without a user name is `x.com/i/web/status/<id>`.
  Source: `app/logical/source/url/twitter.rb` (`DOMAINS`, `page_url`)
- `source:` matches the stored source case-insensitively as a prefix (`ILIKE value*`), with no normalization: an older post saved as `twitter.com/…` does not match `source:https://x.com/…`. `source:none` finds posts without one.
  Source: `app/models/post.rb` (`source_matches`, `normalize_source`)
- A post's source is at most 1200 characters; a URL is stored as given.
  Source: `app/models/post.rb` (`validates :source`, `normalize_source`)
- `Post#normalized_source` is the parsed source's page address. On the post page `#post-info-source` links it first (text without subdomain) and the raw source as `»`.
  Source: `app/models/post.rb` (`normalized_source`), `app/helpers/posts_helper.rb` (`post_source_tag`), `app/views/posts/show.html.erb`
- `/source.json?url=<address>&ref=<referrer>` gives the extractor's data, `published_at` among it. It needs an account (checked before the URL is read); 20 a minute, burst 50.
  Source: `app/controllers/sources_controller.rb`, `app/policies/source_policy.rb`, `app/logical/source/extractor.rb`
- `/source.json` sends no request to a site Danbooru does not know (a page `Source::Extractor::Null` handles: a Tumblr, Misskey or Carrd on its own domain…), so such a site gives no names, tags, commentary or `published_at`. It does when `upload_media_asset_id` names an upload the user can see whose `canonical_url` is `url`, or `post_id` a visible post whose `source` is `url` letter for letter, and no `ref` is given. Redirects are followed only to the same host or to a site Danbooru has an extractor and a listed domain for.
  Source: `app/controllers/sources_controller.rb` (`#show`, `#known_source?`), `app/logical/source/extractor.rb` (`#fetch_unknown_sites?`, `#can_fetch?`, `#http`), `app/logical/source/extractor/null.rb` (`#sub_extractor`)

### Post versions
- `/post_versions.json?search[is_new]=true` is version 1 of each post (the upload), `false` every later one. Searchable: `updater_id`, `post_id`, `version`, `added_tags`, `removed_tags`, `rating`, `source`, `parent_id`, also `changed_tags` / `any_changed_tags` (at most 100 tags).
  Source: `app/models/post_version.rb` (`search`, `MAX_CHANGED_TAGS`), `app/policies/post_version_policy.rb`
- `/post_versions` can also be searched by its post, the post's uploader and the updater, with those records' own search params: `search[post_tags_match]`, `search[post][…]`, `search[uploader][level]`, `search[updater][level]`; `/pool_versions` by its updater. `search[uploader_name]`, `search[updater_id]`, `search[updater_name]` and `search[post_id]` work as before. A search by uploader can run out of time (500).
  Source: `app/policies/post_version_policy.rb`, `app/policies/pool_version_policy.rb` (`searchable_attributes`), `app/models/post_version.rb` (`has_one :uploader, through: :post`); `3bdd3dc7`, `c9d9f118`
  Live: 2026-12-29 (Danbooru change report): `search[uploader_name]` of an account with many uploads → 500
- A version records only rating, parent, source and tags (`added_tags`, `removed_tags` arrays). It is queued to the archive service after the save, with the saving user as updater: the upload's version 1 names the uploader.
  Source: `db/structure.sql` (`post_versions`), `app/models/post.rb` (`create_version`), `app/models/post_version.rb` (`queue`)
- A search by one `post_id` without `order` is sorted by version, newest first.
  Source: `app/models/post_version.rb` (`search`)

### Other forms filled from the query
- `/dmails/new?dmail[to_name]=…&dmail[to_id]=…&dmail[title]=…&dmail[body]=…` fills the message form; `respond_to_id` (with `forward`) starts a reply instead.
  Source: `app/controllers/dmails_controller.rb` (`new`), `app/policies/dmail_policy.rb` (`permitted_attributes_for_create`)
- `/artists/new` takes `artist[name]`, `artist[other_names_string]`, `artist[url_string]` (and `group_name`), not `artist[source]`. Given a name and no URLs, it fills the rest from the source of the newest post with that tag and an http source. The "Create new artist" link of a source's data passes the name, other names and URLs itself. The post page's warning for a missing artist tag no longer links there ("Artist tag is required. Edit the post to add one. Ask on the forum if you need naming help").
  Source: `app/models/artist.rb` (`.new_with_defaults`), `app/policies/artist_policy.rb` (`#permitted_attributes`), `app/components/source_data_component.rb` (`#new_artist_params`), `app/models/post.rb` (artist tag warning)

## Conflicts
- PixivSearchAndUpload `README.md` and XSearchAndUpload `README.md` ("Danbooru behaviour the script relies on") say a second post of the same file "is refused". It is not made, but when the user may edit the existing post the submitted tags are merged into it, with the rating and parent when given, and the user is sent there (`PostsController#create`). A sniped user who submits anyway edits the other post.
- UploadBountyHelper `CLAUDE.md` ("Per-site mount") says Danbooru's upload pages follow Turbo (`turbo:load`, `turbo:before-visit`). Danbooru has no Turbo at 75a7dcc: every page is a full load, so those listeners never fire; the script's first-load `init()` is what runs. Its `form[action^="/uploads"] button[type="submit"]` also matches nothing (the form posts to `/posts`, the button is an `input`); `findPostButton`'s later candidates find it.
- ExternalScripts `CLAUDE.md` (upload-to-danbooru) says polling `/uploads/<id>.json` or `/upload_media_assets/<id>.json` makes Danbooru build the post form and look up the artist each time. At 75a7dcc only the HTML pages do that; the JSON answers serialize the record. They are still the wrong thing to poll: only the uploader and moderators may read them.

## Superseded
- Until `5c1d6b5` and `74a7046` (2026-12-24, live 2026-12-27) posting an upload whose file had failed was a 500, and so was its page.
- Until `cd20ad48d` and `37ff966df` (2026-12-22, live 2026-12-23) a failed IQDB search answered an empty list.
- Until 2026-12-15 `/post_versions?search[post_id]=N` without `order` was sorted by id, which put some old versions out of order; now by version (`842808605`, merged in `34de3590f`).

- Until 2026-12-15 the upload page asked `/uploads/<id>.json` every `FileUploadComponent.POLL_DELAY` (250 ms) with no retry: one failed request left it stuck or checking for ever (`f96ec32`, `683b689`).
- Until 2026-12-16 `/source.json` fetched pages on any site, following any redirect (`4e69f7a`, `63dbeda`), and `/artists/new` took `artist[source]` and fetched it (`ecbd61c`).

## Used by
- PixivSearchAndUpload: `src/upload.ts` (upload addresses), `src/pixiv-url.ts` (page and revision from a source), `src/lookup/` (`pixiv:` lookups), `src/snipe.ts` and `src/upload-page.ts` (the sniped notice: `.upload-container[data-media-asset-id]`, `#post_source`, `/media_assets/<id>.json`, `submit` on `.upload-form`), the desktop tip's IQDB link.
- XSearchAndUpload: the upload button (`uploads/new?url=&ref=`), lookups by `source:`, `watchUpload()` (the sniped notice).
- ExternalScripts `upload-to-danbooru.user.js`: `initializeDanbooruUpload()`.
- UploadBountyHelper: the Danbooru upload module (`#post_source`, duplicate and pixel-perfect duplicate badges, the Post button).
- PostTimeline: `getSourceUrl()` (`#post-info-source`), the `/source.json` fallback.
- Danbooru-Insights: mintag detection (`buildMintagVersionsUrl`: `is_new`, `added_tags`) and the activity feed's upload and edit types.
- Danbooru-Personal-Favorite-Pages: `SAVABLE_FORM_PATTERN` and `PREFILLED_FORM_PATTERN` (an Add import drops the query of `/uploads/new`, `/uploads/batch` and `/dmails/new`).
