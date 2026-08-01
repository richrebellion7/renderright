// Real Reviewer engine (Milestone 8): 100% deterministic structural consistency
// checking. Verifies Repair's own claims about its output — declared scope, declared
// strategy/confidence, declared target file — against the group that requested it.
// Never re-derives whether the fix is good (Repair's own correctness proof), never
// performs syntax/type validation (Repair's job), never performs pixel/visual
// comparison (Verification's exclusive domain), and never decides which alternative
// strategy Repair should try next (Repair's own D9 retry-avoidance logic owns that
// entirely). Reads no files, makes no network calls, mutates neither of its inputs.
import type { IssueGroup, ProposedPatch, ReviewFinding, ReviewResult } from '../../types/index.js';
import { checkRegistry } from './reviewerChecks/checkRegistry.js';

/**
 * Test-only failure injection. `forceReject` is read only by the Vitest suite (via
 * RunPipelineOptions.testOnlyFailure) to deterministically exercise the
 * REVIEWING -> RETRY -> FAILED_ISSUE path; the CLI never sets it. Every real check
 * still runs even when forced — the forced rejection is layered on as one additional,
 * clearly-labeled finding, so the resulting ReviewResult stays structurally reasoned
 * rather than becoming a bypassed shortcut.
 */
export interface ReviewerStubOptions {
  forceReject?: boolean;
}

const AI_REVIEW_NOT_IMPLEMENTED_FINDING: ReviewFinding = {
  checkName: 'ai-review-not-implemented',
  passed: false,
  detail:
    'This patch was produced by the AI-assisted repair path. AI-based review is not yet ' +
    'implemented — this is a real, deliberate outcome for this milestone, not a placeholder.',
};

/** Derives the aggregate verdict and the legacy concerns/revisionInstruction fields from findings (D5). */
function buildResult(findings: ReviewFinding[]): ReviewResult {
  const failedFindings = findings.filter((finding) => !finding.passed);
  const approved = failedFindings.length === 0;

  return {
    approved,
    concerns: failedFindings.map((finding) => finding.detail),
    revisionInstruction: approved ? undefined : failedFindings[0].detail,
    findings,
  };
}

/**
 * Reviews a ProposedPatch for internal structural consistency against the claims made
 * by its originating IssueGroup. Branches on patch.strategy (D1): 'deterministic'
 * patches run the full generic check registry, the same checks regardless of issue
 * type (D2) — no per-issue-type branching exists here or anywhere in reviewerChecks/.
 * 'ai-generated' patches route to a distinct, clearly-labeled "not yet implemented"
 * outcome — a real, tested code path, mirroring Repair's own D8 seam exactly, since
 * nothing in the real pipeline produces an ai-generated patch to evaluate yet.
 */
export async function reviewPatch(
  patch: ProposedPatch,
  group: IssueGroup,
  options: ReviewerStubOptions = {},
): Promise<ReviewResult> {
  if (patch.strategy === 'ai-generated') {
    return buildResult([AI_REVIEW_NOT_IMPLEMENTED_FINDING]);
  }

  const findings = checkRegistry.map((check) => check.run(group, patch));

  if (options.forceReject) {
    findings.push({
      checkName: 'test-only-forced-rejection',
      passed: false,
      detail: `Simulated reviewer rejection of the patch to "${patch.targetFile}" (test-only injection).`,
    });
  }

  return buildResult(findings);
}
