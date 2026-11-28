import { defineConfig } from 'vitest/config';

// Unit tests (pure logic in src/). Those in e2e/ belong to Playwright
// (npm run test:e2e) and vitest cannot run them.
export default defineConfig({
  test: {
    // scripts/: tests of the build scripts (e.g. i18n split).
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
  },
});
