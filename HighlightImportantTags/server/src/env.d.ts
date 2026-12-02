declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    /** Signs challenges and tokens. Set with `wrangler secret put TOKEN_SECRET`. */
    TOKEN_SECRET: string;
    /** Danbooru user ids of the admins, comma-separated. */
    ADMIN_USER_IDS: string;
    /** Danbooru user id of whoever runs this Worker, for the user agent. */
    OPERATOR_USER_ID: string;
  }
}
