import {defineConfig} from 'vitest/config';

// Unit tests: logic that needs no browser. "npm test".
export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
    environment: 'node',
    globals: false,
  },
});
