// Small, enumerable, testable rule table for title (and title-like) text — the same
// discipline this project's registries follow wherever underlying logic genuinely
// varies by case, applied here to a decision table rather than a lookup-by-key
// dispatch. No branching by DetectedIssue['type'] beyond the one fixed label lookup
// below, which exists to produce human-readable text, not to alter behavior.
import type { DetectedIssue, VerifiedRepair } from '../../types/index.js';

const ISSUE_TYPE_LABELS: Record<DetectedIssue['type'], string> = {
  'missing-image': 'missing image',
  'text-overflow': 'text overflow',
  'horizontal-overflow': 'horizontal overflow',
};

const MAX_NAMED_COMPONENTS = 3;

/**
 * The primary detector's type for one VerifiedRepair, read from the already-computed
 * VerificationResult.perObservationResults — the same field Verification (Milestone 9)
 * established as the primary pass/fail signal. Every real VerifiedRepair has at least
 * one entry here (one per recorded observation point); the fallback label exists only
 * so a title can never throw, since it is presentation text, not a load-bearing
 * decision.
 */
function issueTypeLabelFor(repair: VerifiedRepair): string {
  const detectorType = repair.verification.perObservationResults[0]?.detectorType;
  return detectorType ? ISSUE_TYPE_LABELS[detectorType] : 'visual issue';
}

/**
 * Title for exactly one VerifiedRepair. Exported separately (not just as the single-
 * repair branch of generatePrTitle) because createPullRequest.ts reuses this exact
 * template, applied to one repair at a time, as each per-repair commit message — a
 * single-repair title is exactly the right shape for an individual commit message too.
 */
export function singleRepairTitle(repair: VerifiedRepair): string {
  return `Fix ${issueTypeLabelFor(repair)} in ${repair.group.codeLocation.componentName}`;
}

/**
 * Title for the PR case, given one or more VerifiedRepairs — routes to the correct
 * rule-table branch by count and by how many distinct components are involved.
 */
export function generatePrTitle(repairs: readonly VerifiedRepair[]): string {
  if (repairs.length === 0) {
    throw new Error('generatePrTitle requires at least one VerifiedRepair.');
  }
  if (repairs.length === 1) {
    return singleRepairTitle(repairs[0]);
  }

  const distinctComponentNames = [...new Set(repairs.map((repair) => repair.group.codeLocation.componentName))];

  if (distinctComponentNames.length <= MAX_NAMED_COMPONENTS) {
    return `Fix ${repairs.length} visual issues in ${distinctComponentNames.join(', ')}`;
  }
  return `Fix ${repairs.length} visual issues across ${distinctComponentNames.length} components`;
}

/** Title for the Issue case: zero verified repairs, but real issues were detected. */
export function generateIssueTitle(totalIssuesDetected: number): string {
  return `RenderRight: ${totalIssuesDetected} issue(s) detected, none could be safely verified — see details`;
}
