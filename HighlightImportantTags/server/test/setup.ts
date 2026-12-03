import {applyD1Migrations} from 'cloudflare:test';
import {env} from 'cloudflare:workers';
import {beforeEach} from 'vitest';

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

beforeEach(async () => {
  await env.DB.batch(
    [
      'important_tags',
      'events',
      'blocks',
      'auth_events',
      'settings',
      'request_counts',
    ].map(t => env.DB.prepare(`DELETE FROM ${t}`)),
  );
});
