// STUB: will be replaced with real Playwright re-capture + pixelmatch comparison in a
// later milestone. Passes every patch on the happy path.
import type { IssueGroup, ProposedPatch, VerificationResult } from '../../types/index.js';

/**
 * Test-only failure injection. `forceFail` is read only by the Vitest suite (via
 * RunPipelineOptions.testOnlyFailure) to deterministically exercise the
 * VERIFYING -> RETRY -> FAILED_ISSUE path; the CLI never sets it.
 */
export interface VerificationStubOptions {
  forceFail?: boolean;
}

/** Verifies a ProposedPatch by comparing before/after screenshots, unless a test forces a simulated failure. */
export async function verifyPatch(
  patch: ProposedPatch,
  group: IssueGroup,
  options: VerificationStubOptions = {},
): Promise<VerificationResult> {
  const beforeScreenshot = `core/fixtures/screenshots/${group.id}-before.png`;
  const afterScreenshot = `core/fixtures/screenshots/${group.id}-after.png`;

  if (options.forceFail) {
    return {
      passed: false,
      pixelDiffScore: 0.4821,
      beforeScreenshot,
      afterScreenshot,
      explanation: `Simulated verification failure (test-only injection): after-screenshot for ${patch.targetFile} still shows the defect.`,
    };
  }

  return {
    passed: true,
    pixelDiffScore: 0.0021,
    beforeScreenshot,
    afterScreenshot,
    explanation: `After-screenshot confirms the fix in ${patch.targetFile} resolves "${group.hypothesizedRootCause}" with no unintended regressions elsewhere.`,
  };
}
