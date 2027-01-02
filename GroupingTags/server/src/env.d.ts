declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    /** The entrypoint `Identity` of hit-api (HighlightImportantTags/server). */
    HIT: import('./identity').IdentityService;
  }
}
