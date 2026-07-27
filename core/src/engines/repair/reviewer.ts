// STUB: will be replaced with real LLM-driven patch review in a later milestone.
// Approves every patch on the happy path.
import type { IssueGroup, ProposedPatch, ReviewResult } from '../../types/index.js';

/**
 * Test-only failure injection. `forceReject` is read only by the Vitest suite (via
 * RunPipelineOptions.testOnlyFailure) to deterministically exercise the
 * REVIEWING -> RETRY -> FAILED_ISSUE path; the CLI never sets it.
 */
export interface ReviewerStubOptions {
  forceReject?: boolean;
}

/** Reviews a ProposedPatch, approving it unless a test has forced a simulated rejection. */
export async function reviewPatch(
  patch: ProposedPatch,
  group: IssueGroup,
  options: ReviewerStubOptions = {},
): Promise<ReviewResult> {
  if (options.forceReject) {
    return {
      approved: false,
      concerns: [`Simulated reviewer rejection of the patch to ${patch.targetFile} (test-only injection).`],
      revisionInstruction: `Test-only: revise the patch for group ${group.id} and resubmit for review.`,
    };
  }

  return {
    approved: true,
    concerns: [],
  };
}
