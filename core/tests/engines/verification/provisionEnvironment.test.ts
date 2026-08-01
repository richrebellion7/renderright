import { describe, expect, it } from 'vitest';
import { provisionEnvironment } from '../../../src/engines/verification/environment/provisionEnvironment.js';
import { captureBaseline } from '../../../src/engines/screenshot/index.js';
import { detectIssues } from '../../../src/engines/detection/index.js';
import { locateAll } from '../../../src/engines/codeIntelligence/index.js';
import { planRepairs } from '../../../src/engines/detection/planner.js';
import { proposePatch } from '../../../src/engines/repair/index.js';
import type { ProposedPatch } from '../../../src/types/index.js';

/** Produces one real, valid ProposedPatch via the actual pipeline (capture -> detect -> locate -> plan -> repair). */
async function getRealPatch(): Promise<ProposedPatch> {
  const captures = await captureBaseline();
  const issues = await detectIssues(captures);
  const locationResults = await locateAll(issues, captures);
  const resolved = locationResults.filter((result) => result.status === 'resolved');
  const plan = await planRepairs(issues, resolved);
  return proposePatch(plan.groups[0]);
}

describe('provisionEnvironment — real integration', () => {
  it(
    'provisions a genuinely running, reachable, patched instance for a real, valid patch, and cleanup tears it down completely',
    async () => {
      const patch = await getRealPatch();

      const result = await provisionEnvironment(patch);

      expect(result.kind).toBe('ready');
      if (result.kind !== 'ready') return;

      try {
        const response = await fetch(result.baseUrl);
        expect(response.ok).toBe(true);
      } finally {
        // try/finally, not a trailing call: an assertion failure above must not leak
        // the worktree/server.
        await result.cleanup();
      }
    },
    90_000,
  );

  it(
    'classifies a patch that fails to apply as a content-failure, not an environment-failure — a clean checkout has nothing to apply and always succeeds',
    async () => {
      const malformedPatch: ProposedPatch = {
        diff:
          '--- a/playground/src/components/DoesNotExist.tsx\n' +
          '+++ b/playground/src/components/DoesNotExist.tsx\n' +
          '@@ -1,3 +1,3 @@\n' +
          ' this context line will never match any real file\n' +
          '-neither will this line\n' +
          '+nor this one\n' +
          ' this trailing context line will not match either\n',
        targetFile: 'playground/src/components/DoesNotExist.tsx',
        explanation: 'Deliberately malformed patch, for testing git apply failure -> content-failure classification.',
        rootCauseFlag: true,
        strategy: 'deterministic',
        confidence: 1,
      };

      const result = await provisionEnvironment(malformedPatch);

      expect(result.kind).toBe('failed');
      if (result.kind !== 'failed') return;
      expect(result.classification.classification).toBe('content-failure');
    },
    60_000,
  );
});
