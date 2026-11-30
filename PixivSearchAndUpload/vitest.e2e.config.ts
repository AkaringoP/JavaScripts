import {defineConfig} from 'vitest/config';

// Scenarios: the built userscript in a browser. "npm run test:e2e".
export default defineConfig({
  test: {
    include: ['test/e2e/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
