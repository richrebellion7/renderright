import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Starts (or reuses) the Playground dev server for the whole run and tears it down
    // after — real-browser captures in screenshot.test.ts need it actually running.
    globalSetup: ['tests/setup/playgroundServer.ts'],
    // Milestone 9: orchestrator integration tests now drive real Verification —
    // provisioning a git worktree, starting a real dev server, and re-capturing/
    // re-detecting per group is genuinely slower than any stub ever was, and a test
    // exercising multiple groups compounds that per-group cost.
    testTimeout: 180_000,
    hookTimeout: 60_000,
  },
});
