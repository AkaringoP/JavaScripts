# Session, CSRF and the Content Security Policy

Checked against danbooru `dcf6114` (2026-12-17), the commit the live site runs.

## Facts

### Content Security Policy
- Every page drawn in the layout carries a CSP (the error page for a malformed request has a stricter one, below). `script-src` is `'self'`, `'wasm-unsafe-eval'`, challenges.cloudflare.com and static.cloudflareinsights.com, with a per-request nonce: an inline `<script>` runs only with that nonce.
  Source: `config/initializers/content_security_policy.rb` (`policy.script_src`, `content_security_policy_nonce_directives`)
- So there is no `'unsafe-inline'` for scripts: inline event handlers (`on*="…"` in HTML strings, `setAttribute('onclick', …)`, d3 `.attr('onclick', …)`) and `javascript:` URLs do nothing. Attach listeners with `addEventListener` instead.
  Source: `config/initializers/content_security_policy.rb` (comment on `content_security_policy_nonce_directives`)
- Inline handlers were already doing nothing on the site on 2026-11-11 (Danbooru-Insights v9.11.4); the nonce directive is present at `bbd9f40` (2026-11-11).
  Live: 2026-11-11 (Danbooru-Insights)
- A userscript that adds its own `<script>` element to the page has no nonce, so the element does not run.
  Source: `config/initializers/content_security_policy.rb` (`script_src`, nonce directives)
- No `'unsafe-eval'` either: `eval`, `new Function` and string `setTimeout` in the page's context are blocked.
  Source: `config/initializers/content_security_policy.rb` (`policy.script_src`)
- `style-src` allows `'self'`, `'unsafe-inline'` and fonts.googleapis.com: injected `<style>` elements and `style="…"` attributes work.
  Source: `config/initializers/content_security_policy.rb` (`policy.style_src`)
- `img-src` allows `'self'`, the image server, `blob:` and `data:`, so `data:` SVGs work in `<img>` and CSS images (masks included).
  Source: `config/initializers/content_security_policy.rb` (`policy.img_src`)
- `connect-src` allows `'self'`, the image server, the reportbooru server and cloudflareinsights.com. A `fetch` made in the page's context to any other host (GitHub, a userscript's own backend) is refused; such requests go through the manager's `GM_xmlhttpRequest`.
  Source: `config/initializers/content_security_policy.rb` (`policy.connect_src`)
- `font-src` is `'self'`, `data:` and fonts.gstatic.com; `frame-src` is `'self'` and challenges.cloudflare.com; `form-action` is `'self'`; `object-src` is `'none'`; violations go to `/csp_reports`.
  Source: `config/initializers/content_security_policy.rb`
- Danbooru's own markup uses Alpine (`x-on:click`, `x-text`, …) through the `@alpinejs/csp` build, which evaluates these attributes without `eval`.
  Source: `package.json` (`@alpinejs/csp`), `app/javascript/packs/application.js`

### CSRF
- Every HTML page drawn in the layout has `<meta name="csrf-param">` and `<meta name="csrf-token">` in its head.
  Source: `app/views/layouts/default.html.erb` (`csrf_meta_tag`)
- A write from the browser (POST, PUT, PATCH, DELETE) needs the session cookie and the token, as the `authenticity_token` parameter or an `X-CSRF-Token` header. Danbooru's own scripts read the token from `meta[name='csrf-token']` and send the header.
  Source: Rails `protect_from_forgery`; `app/javascript/src/javascripts/utility.js`, `file_upload_component.js` (`X-CSRF-Token`)
- Rails' Origin check is on: a write whose `Origin` header is not the site's own fails too. It is turned off only when the server runs with `DANBOORU_REVERSE_PROXY=true`.
  Source: `config/application.rb` (`forgery_protection_origin_check = false` only under that variable; Rails default otherwise)
- A failed CSRF check answers 403; a JSON request gets `{"success": false, "error": "ActionController::InvalidAuthenticityToken", …}`.
  Source: `app/controllers/application_controller.rb` (`rescue_exception`, `render_error_page`), `app/views/static/error.json.erb`
- A request with API authentication skips the CSRF check.
  Source: `app/controllers/application_controller.rb` (`skip_forgery_protection if … has_api_authentication?`)

### API authentication
- API authentication is an `Authorization` header (HTTP Basic, `name:api_key`), or the `login` and `api_key` parameters.
  Source: `app/logical/session_loader.rb` (`has_api_authentication?`, `load_session_for_api`, `authenticate_basic_auth`)
- An API key works only for JSON, XML and Atom requests (an HTML request with one is a 401), and never together with a logged-in session cookie ("Requests can't include both an API key and a login cookie", 401). A script that uses a key must send its requests without the cookie.
  Source: `app/logical/session_loader.rb` (`load_session_for_api`), `app/controllers/application_controller.rb` (`SessionLoader::AuthenticationFailure` → 401)
- A key can be limited to IP addresses and to controller actions; a request outside them is a 403.
  Source: `app/logical/session_loader.rb` (`authenticate_api_key`, `api_key.has_permission?`)
- The XML API is to be turned off on 2027-01-15; from then on JSON is the only API format. Announced, not yet in the code: `master` at `a26eee9` (2026-12-18) still answers `.xml`. Whether Atom feeds go with it is not said. None of the userscripts here asks for XML; a saved page whose address ends in `.xml` will stop opening.
  Live: forum topic #39152 "Notice to Developers: XML API removal" (2026-12-16, locked, by nonamethanks), read 2026-12-18

### The session cookie
- The login session is a Rails cookie store, cookie `_danbooru2_session` by default, `SameSite=Lax`, `Secure` on an https site. No `httponly:` option is set, so Rails' default (HttpOnly) applies and page scripts cannot read it.
  Source: `config/initializers/session_store.rb`, `config/danbooru_default_config.rb` (`session_cookie_name`)
- Because the cookie is `SameSite=Lax`, a request the browser treats as cross-site carries no cookie, and Danbooru answers as to a logged-out visitor. In Firefox a userscript's own `fetch` goes out as the extension, not as the page, and so goes without the cookie: reads come back as for an anonymous visitor (every forum topic unread, two tags a search, Gold-only topics hidden) and writes fail the CSRF check with 403. The page's own `fetch` (`unsafeWindow.fetch`, or `content.fetch` where the manager has it) sends the cookie. Tampermonkey for Firefox for Android has no `content`.
  Live: 2026-12-07 (Danbooru-Personal-Favorite-Pages, from MistypedTagFixer), logged in, Tampermonkey on Firefox for Android
- Objects handed to the page's `fetch` from a Firefox userscript must be the page's own (built with the page's `JSON.parse`): the page cannot read the script's objects.
  Live: 2026-12-07 (Danbooru-Personal-Favorite-Pages, MistypedTagFixer), logged in

### Logged-out and low-level limits
- Database statements stop after 3 s for every account below Gold (anonymous, Restricted and Member alike) and after 9 s from Gold up. A timed-out query answers 500 with `"error": "ActiveRecord::QueryCanceled"` and "The database timed out running your query."
  Source: `app/models/user.rb` (`User.statement_timeout`), `app/logical/session_loader.rb` (`set_statement_timeout`), `app/controllers/application_controller.rb` (`ActiveRecord::QueryCanceled`)
- Searches are limited to 2 terms for anonymous visitors and 3 for Members; see [search-tag-limit.md](search-tag-limit.md). Page limits: [pagination.md](pagination.md).
  Source: `app/models/user.rb` (`User.tag_query_limit`, `User.page_limit`)

### Routes scripts rely on
- Any path no route matches (any method) renders the "Page not found" page with status 404: `#c-static > #a-not-found` inside the normal layout, body classes `c-static a-not-found`. A `.json` path gets a JSON error instead. Markup: [markup.md](markup.md).
  Source: `config/routes.rb` (`match "*other", to: "static#not_found", via: :all`), `app/controllers/static_controller.rb` (`not_found`), `app/views/static/not_found.html.erb`
- The 404 page may show a random post from a configured pool, so `#a-not-found`'s content varies.
  Source: `app/controllers/static_controller.rb` (`page_not_found_pool_id`)
- `/.well-known/change-password` redirects (302) to `/password/edit`; `/maintenance/user/deletion` redirects (301) to `/users/deactivate`.
  Source: `config/routes.rb`
- A request rejected outside a controller (malformed parameters, a cut-off multipart form, an unsupported HTTP method, Client-IP / Forwarded / X-Forwarded-For headers that disagree…) gets its own status, mostly 400, no longer 500. The format comes from the path's extension, not the Accept header: `.json` gives `{"success": false, "error", "message", "backtrace"}`, `.xml` the same, anything else a bare HTML page with no layout (no `<body>` data attributes, no CSRF meta tags, no `#a-not-found`). It is sent with `Cache-Control: no-store` and `Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`.
  Source: `app/logical/exceptions_app.rb` (`ExceptionsApp.call`), `config/initializers/exceptions.rb`, `config/initializers/multipart_errors.rb`, `config/puma.rb` (`lowlevel_error_handler`)

### DMail to yourself
- Sending a DMail creates the recipient's copy and the sender's copy; when sender and recipient are the same user only the sender's copy is saved, already marked read. It is still emailed when the user has DMail emails turned on.
  Source: `app/models/dmail.rb` (`create_split`, `send_email`, `is_recipient?`)
- Sending needs a Member or above who is neither banned nor Restricted; creating has its own rate limit (`dmails:create`, see [rate-limits.md](rate-limits.md)).
  Source: `app/policies/dmail_policy.rb` (`create?`, `rate_limit_for_create`), `app/policies/application_policy.rb` (`unbanned?`)
- The owner can update only `is_read` and `is_deleted`; deleting is a flag (soft delete), the record stays.
  Source: `app/policies/dmail_policy.rb` (`permitted_attributes_for_update`)

## Conflicts
- **Why a Firefox userscript's write fails.** MistypedTagFixer (`CLAUDE.md`) says the request goes without the SameSite=Lax session cookie and the CSRF check answers 403; HighlightImportantTags (`CLAUDE.md`) says it "fails Danbooru's CSRF origin check". The source has both checks (the token needs the session, and Rails' Origin check is on), so either alone gives the 403; neither project recorded which one fired. Both agree on the cure: send the request with the page's own `fetch`.
- **"3-second logged-out limit".** Danbooru-Insights (`CLAUDE.md`, `.claude/rules/sync-strategies.md`, T-508, T-310) calls the 3 s statement timeout the logged-out limit. At `75a7dcc` it applies to every level below Gold, Members included (`User.statement_timeout`); "logged in" escapes it only for Gold and above. The notes' measurements (a logged-in run passing at 7–8 s) fit a Gold+ account.
- **"Danbooru's CSP allows only same-origin requests".** Danbooru-Personal-Favorite-Pages (`CLAUDE.md`, `src/features/sync/github.ts`) says so. `connect-src` also allows the image server, reportbooru and cloudflareinsights.com; for GitHub the conclusion (use `GM_xmlhttpRequest`) holds.

## Superseded
- Until 2026-12-16 a malformed request rejected outside a controller answered 500 (`00d461a`, `f9f9870`, `3af45f2`, `57f1ce0`).
- `script-src` included `'unsafe-eval'` at `bbd9f40` (2026-11-11); it was gone by `317f586` (2026-12-02). The fork's history in between is not available, so the exact commit is unknown.

## Used by
- Danbooru-Insights: architecture test rule 14 (no inline script in markup, delegated listeners in `ui/thumb-fallback.ts`); sync timeouts (T-508 first-post anchor, T-310 layer 3 of the monthly history).
- Danbooru-Personal-Favorite-Pages: `DATA_EXTENSION_PATTERN` (`.json`, `.xml`, `.atom` addresses are saved as API pages; keep `xml` there after the removal so saved ones still read as such); `pageFetch` in `features/danbooru-api.ts`; sync through `GM_xmlhttpRequest` (`features/sync/github.ts`); the list page over the 404 (`list-page/index.ts`, `boot/document-start.ts`); `sanitizeUrl`'s deny rules for `/.well-known/change-password` and `/maintenance/user/deletion`; `data:` SVG mask on phone cards.
- Danbooru-Mobile-Note-Assist: `api/csrf.apiCall` (CSRF token for note, tag and post writes).
- MistypedTagFixer: `pageFetch` / `pageWindow` for edits.
- HighlightImportantTags: `danbooruFetch` (`content.fetch`) for the verification DMail to yourself, deleted afterwards; `meta[name="csrf-token"]`; the `/important_tags` admin page over the 404.
- MistypedTagFixer, HighlightImportantTags: `#a-not-found` (pages of their own drawn over the 404).
