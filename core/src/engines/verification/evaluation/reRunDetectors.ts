// Given an already-confirmed-running URL and a group's recorded observation points,
// captures each point via Screenshot Engine's existing capture function and re-runs
// Detection's existing detector registry against each capture — no new detection
// logic, no environment/process concerns (this module never creates a worktree,
// starts a server, or touches the filesystem beyond what capturing a screenshot
// already does).
import type { Browser } from 'playwright';
import { chromium } from 'playwright';
import type { DetectedIssue, DetectorObservationResult, IssueGroup, RunCapture } from '../../../types/index.js';
import { captureRouteViewport } from '../../screenshot/capture.js';
import { detectorRegistry } from '../../detection/detectorRegistry.js';

export interface ObservationPoint {
  route: string;
  viewport: 'mobile' | 'desktop';
}

/**
 * Expands a group's observationSummary (affectedRoutes + affectedViewports, two
 * separate arrays) into their cross product. Intentionally inclusive rather than
 * exact: if a group's real observations don't happen to cover every combination the
 * cross product implies, the extra points just get checked too — always-correct extra
 * work, never a wrong verdict, and for every real defect in this project the cross
 * product exactly equals the real recorded set (route/viewport are independent axes
 * per known detector).
 */
export function expandObservationPoints(
  observationSummary: IssueGroup['observationSummary'],
): ObservationPoint[] {
  const points: ObservationPoint[] = [];
  for (const route of observationSummary.affectedRoutes) {
    for (const viewport of observationSummary.affectedViewports) {
      points.push({ route, viewport: viewport as 'mobile' | 'desktop' });
    }
  }
  return points;
}

/** One (point, detector) pair's raw fired/not-fired outcome, before baseline comparison. */
export interface RawRegressionPoint {
  route: string;
  viewport: string;
  detectorType: DetectedIssue['type'];
  issuePresent: boolean;
}

export interface ReRunDetectorsResult {
  /** One entry per recorded point, for the type-matching (primary) detector. */
  perObservationResults: DetectorObservationResult[];
  /** One entry per recorded point, per every OTHER registered detector — not yet
   * compared against baseline; see evaluation/compareAgainstBaseline.ts for that. */
  rawRegressionResults: RawRegressionPoint[];
  /** The fresh, post-patch captures themselves — index.ts uses these to pick an
   * afterScreenshot for the final VerificationResult. */
  captures: RunCapture[];
}

/**
 * Captures every (route, viewport) point a group's observationSummary records against
 * the given (already-confirmed-running) base URL, then re-runs every registered
 * Detector against each capture: the type-matching one is the primary pass/fail
 * signal, every other one is a bounded regression check. Zero new detection logic —
 * both the capture mechanism and the detector registry are imported and called
 * directly, never reimplemented.
 */
export async function reRunDetectors(
  baseUrl: string,
  group: IssueGroup,
  primaryDetectorType: DetectedIssue['type'],
): Promise<ReRunDetectorsResult> {
  const points = expandObservationPoints(group.observationSummary);

  const browser: Browser = await chromium.launch({ headless: true });
  const captures: RunCapture[] = [];
  try {
    for (const point of points) {
      captures.push(await captureRouteViewport(baseUrl, point.route, point.viewport, browser));
    }
  } finally {
    await browser.close();
  }

  const perObservationResults: DetectorObservationResult[] = [];
  const rawRegressionResults: RawRegressionPoint[] = [];

  for (const capture of captures) {
    const firedTypes = new Set(detectorRegistry.flatMap((detector) => detector.detect(capture)).map((issue) => issue.type));

    perObservationResults.push({
      route: capture.route,
      viewport: capture.viewport,
      detectorType: primaryDetectorType,
      issuePresent: firedTypes.has(primaryDetectorType),
    });

    for (const detector of detectorRegistry) {
      if (detector.type === primaryDetectorType) continue;
      rawRegressionResults.push({
        route: capture.route,
        viewport: capture.viewport,
        detectorType: detector.type,
        issuePresent: firedTypes.has(detector.type),
      });
    }
  }

  return { perObservationResults, rawRegressionResults, captures };
}
