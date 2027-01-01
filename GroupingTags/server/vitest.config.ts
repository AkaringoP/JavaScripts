import {cloudflareTest, readD1Migrations} from '@cloudflare/vitest-plugin';
import {defineConfig} from 'vitest/config';

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  return {
    plugins: [
      cloudflareTest({
        wrangler: {configPath: './wrangler.toml'},
        miniflare: {
          bindings: {TEST_MIGRATIONS: migrations},
          // The tests answer for hit-api themselves.
          serviceBindings: {HIT: () => new Response(null, {status: 500})},
        },
      }),
    ],
    test: {setupFiles: ['./test/setup.ts']},
  };
});
