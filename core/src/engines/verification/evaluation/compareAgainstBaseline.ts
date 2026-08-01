// Pure comparison logic — no capture, no detection, no environment concerns. Given
// fresh regression-check detector results and the already-computed baseline
// DetectedIssue[], determines per point whether a firing detector represents a
// genuine new regression or a pre-existing, unrelated condition that must not be
// misreported as something this patch caused.
import type { DetectedIssue, RegressionCheckResult } from '../../../types/index.js';
import type { RawRegressionPoint } from './reRunDetectors.js';

/**
 * A detector firing post-patch at a (route, viewport) is a new regression only if
 * that same detector type did NOT already fire at that same point in the baseline —
 * if it fired in the baseline too, it's a pre-existing condition unrelated to this
 * group's patch, not something this patch introduced.
 */
export function compareAgainstBaseline(
  rawRegressionResults: RawRegressionPoint[],
  baselineIssues: DetectedIssue[],
): RegressionCheckResult[] {
  return rawRegressionResults.map((raw) => {
    const existedInBaseline = baselineIssues.some(
      (issue) => issue.route === raw.route && issue.viewport === raw.viewport && issue.type === raw.detectorType,
    );

    return {
      route: raw.route,
      viewport: raw.viewport,
      detectorType: raw.detectorType,
      issuePresent: raw.issuePresent,
      isNewRegression: raw.issuePresent && !existedInBaseline,
    };
  });
}
