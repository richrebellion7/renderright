// Real Verification engine (Milestone 9): provisions a genuinely running, patched
// instance of the application (environment/), re-observes it and compares against the
// already-computed baseline (evaluation/), and returns a VerificationOutcome the
// orchestrator branches on. The type-matching Detector re-run against the patched
// instance is the primary pass/fail signal; every other detector is a bounded
// regression check; pixel-diff evidence is deliberately not computed here — it was
// never authoritative even in the pre-Milestone-9 stub, and the real detector-based
// signal this milestone adds is precise and explainable where a generic pixel
// threshold isn't.
import type { DetectedIssue, IssueGroup, ProposedPatch, RunCapture, VerificationResult } from '../../types/index.js';
import type { VerificationOutcome } from './types.js';
import { provisionEnvironment } from './environment/provisionEnvironment.js';
import { reRunDetectors } from './evaluation/reRunDetectors.js';
import { compareAgainstBaseline } from './evaluation/compareAgainstBaseline.js';

/**
 * Test-only failure injection. `forceFail` is read only by the Vitest suite (via
 * RunPipelineOptions.testOnlyFailure) to deterministically exercise the
 * VERIFYING -> RETRY -> FAILED_ISSUE path; the CLI never sets it. Mirrors reviewer.ts's
 * ReviewerStubOptions.forceReject (Milestone 8): the real provisioning + re-detection
 * still runs in full, the forced failure is layered on top of the real result rather
 * than bypassing the check entirely, so the resulting VerificationResult stays
 * structurally reasoned. Never applies to an environment-error outcome — forcing a
 * content check to fail presupposes a content check actually ran.
 *
 * `forceEnvironmentError` is different in kind: there is no safe, fast, deterministic
 * way to make a real git worktree/dev-server sequence genuinely fail on demand, so this
 * short-circuits before any real provisioning is attempted at all — unlike forceFail,
 * which still runs the real check. It exists purely so the orchestrator's
 * ENVIRONMENT_ERROR routing can be exercised deterministically; real classification
 * logic (content-failure vs. environment-failure) is exercised for real elsewhere, via
 * provisionEnvironment/baselineComparison's own tests.
 */
export interface VerifyPatchOptions {
  forceFail?: boolean;
  forceEnvironmentError?: boolean;
}

function pickCapture(
  group: IssueGroup,
  captures: readonly RunCapture[],
): RunCapture | undefined {
  return captures.find(
    (capture) =>
      group.observationSummary.affectedRoutes.includes(capture.route) &&
      group.observationSummary.affectedViewports.includes(capture.viewport),
  );
}

/**
 * Verifies a ProposedPatch by provisioning a real, patched instance of the application,
 * re-running Detection's registry against every point the group's observationSummary
 * records, and comparing against the already-computed baseline. Returns a
 * VerificationOutcome, not a VerificationResult directly: an environment/infrastructure
 * failure (a clean baseline build also fails to build/start) is a distinct outcome the
 * orchestrator routes straight to FAILED_ISSUE, never through Repair's retry mechanism
 * — see VerificationOutcome and RunSummary.environmentErrorGroupIds.
 */
export async function verifyPatch(
  patch: ProposedPatch,
  group: IssueGroup,
  primaryDetectorType: DetectedIssue['type'],
  baselineIssues: readonly DetectedIssue[],
  baselineCaptures: readonly RunCapture[],
  options: VerifyPatchOptions = {},
): Promise<VerificationOutcome> {
  if (options.forceEnvironmentError) {
    return {
      kind: 'environment-error',
      detail:
        'Simulated environment failure (test-only injection): a clean baseline checkout also failed to build/start.',
      retriesAttempted: 0,
    };
  }

  const provisioning = await provisionEnvironment(patch);

  if (provisioning.kind === 'failed') {
    if (provisioning.classification.classification === 'environment-failure') {
      return {
        kind: 'environment-error',
        detail: provisioning.classification.detail,
        retriesAttempted: provisioning.retriesAttempted,
      };
    }

    // A content-failure classification: the patch itself broke the build/start, while a
    // clean baseline checkout from the same commit succeeds — attributable to the
    // patch, so this is a genuine (if maximally severe) content failure, routed through
    // the ordinary REPAIRING retry path exactly like any other failed content check.
    // No post-patch capture exists to reference, so both screenshot fields fall back to
    // the pre-patch baseline capture, if one is available.
    const baselineCapture = pickCapture(group, baselineCaptures);
    const fallbackScreenshot = baselineCapture?.screenshotPath ?? '';
    const result: VerificationResult = {
      passed: false,
      failureCategory: 'original-issue-persists',
      perObservationResults: [],
      regressionCheckResults: [],
      beforeScreenshot: fallbackScreenshot,
      afterScreenshot: fallbackScreenshot,
      explanation: provisioning.classification.detail,
    };
    return { kind: 'content-result', result };
  }

  try {
    const { perObservationResults, rawRegressionResults, captures } = await reRunDetectors(
      provisioning.baseUrl,
      group,
      primaryDetectorType,
    );
    const regressionCheckResults = compareAgainstBaseline(rawRegressionResults, baselineIssues as DetectedIssue[]);

    const originalIssuePersists = perObservationResults.some((observation) => observation.issuePresent);
    const newRegressionIntroduced = regressionCheckResults.some((check) => check.isNewRegression);

    let passed = !originalIssuePersists && !newRegressionIntroduced;
    let failureCategory: VerificationResult['failureCategory'];
    let explanation: string;

    if (options.forceFail) {
      passed = false;
      failureCategory = 'original-issue-persists';
      explanation = `Simulated verification failure (test-only injection): after-screenshot for ${patch.targetFile} still shows the defect.`;
    } else if (!passed) {
      failureCategory = originalIssuePersists ? 'original-issue-persists' : 'new-regression-introduced';
      explanation = originalIssuePersists
        ? `The original defect ("${group.hypothesizedRootCause}") is still present at ` +
          `${perObservationResults.filter((o) => o.issuePresent).length} of ${perObservationResults.length} ` +
          `observed point(s) after applying the patch to ${patch.targetFile}.`
        : `The patch to ${patch.targetFile} resolves the original defect, but introduces ` +
          `${regressionCheckResults.filter((c) => c.isNewRegression).length} new regression(s) not present in the baseline.`;
    } else {
      explanation =
        `After re-verifying against a real, patched instance, the fix in ${patch.targetFile} resolves ` +
        `"${group.hypothesizedRootCause}" at all ${perObservationResults.length} observed point(s), with no new ` +
        'regressions introduced.';
    }

    const afterCapture = pickCapture(group, captures) ?? captures[0];
    const beforeCapture = baselineCaptures.find(
      (capture) => capture.route === afterCapture?.route && capture.viewport === afterCapture?.viewport,
    );

    const result: VerificationResult = {
      passed,
      failureCategory,
      perObservationResults,
      regressionCheckResults,
      beforeScreenshot: beforeCapture?.screenshotPath ?? '',
      afterScreenshot: afterCapture?.screenshotPath ?? '',
      explanation,
    };
    return { kind: 'content-result', result };
  } finally {
    await provisioning.cleanup();
  }
}
