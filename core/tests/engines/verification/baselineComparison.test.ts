import { describe, expect, it } from 'vitest';
import {
  classifyBuildFailure,
  classifyFromBaselineOutcome,
} from '../../../src/engines/verification/environment/baselineComparison.js';

describe('classifyFromBaselineOutcome (pure logic)', () => {
  it('classifies as content-failure when a clean baseline checkout succeeds — attributable to the patch', () => {
    const result = classifyFromBaselineOutcome(true, 'git apply failed: does not apply cleanly');

    expect(result.classification).toBe('content-failure');
    expect(result.detail).toContain('attributable to the patch');
    expect(result.detail).toContain('git apply failed: does not apply cleanly');
  });

  it('classifies as environment-failure when a clean baseline checkout also fails — not attributable to the patch', () => {
    const result = classifyFromBaselineOutcome(false, 'Server never became reachable within 30s.');

    expect(result.classification).toBe('environment-failure');
    expect(result.detail).toContain('not attributable to the patch');
    expect(result.detail).toContain('Server never became reachable within 30s.');
  });
});

describe('classifyBuildFailure — real integration against this repository', () => {
  it(
    'classifies as content-failure when a clean checkout from the current HEAD genuinely builds and starts (this repository always does)',
    async () => {
      const result = await classifyBuildFailure('Simulated patch failure for this test.');

      // This repository's HEAD is always in a buildable, startable state — a clean
      // worktree with no patch applied has nothing to fail on. Proves the real
      // worktree + server + smoke-check sequence actually runs, not just the pure
      // decision function above.
      expect(result.classification).toBe('content-failure');
    },
    60_000,
  );
});
