import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Starts (or reuses) the Playground dev server for the whole run and tears it down
    // after — real-browser captures in screenshot.test.ts need it actually running.
    globalSetup: ['tests/setup/playgroundServer.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
