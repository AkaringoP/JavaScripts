import {cloudflareTest, readD1Migrations} from '@cloudflare/vitest-plugin';
import {defineConfig} from 'vitest/config';

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  return {
    plugins: [
      cloudflareTest({
        wrangler: {configPath: './wrangler.toml'},
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            TOKEN_SECRET: 'test-secret-of-at-least-32-characters',
            ADMIN_USER_IDS: '10',
          },
          d1Databases: {
            DB: '92b28404-e57b-466f-92ad-864bad4c623d',
            MIGRATION_DB: 'migration-test',
          },
        },
      }),
    ],
    test: {setupFiles: ['./test/setup.ts']},
  };
});
