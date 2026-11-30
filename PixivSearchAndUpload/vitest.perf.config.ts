import {defineConfig} from 'vitest/config';

// Measurements, not tests: the built userscript's cost in a browser, next
// to the script it replaces. "npm run perf".
export default defineConfig({
  test: {
    include: ['test/perf/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 600_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
