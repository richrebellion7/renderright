// Deterministic Executive Summary templating (Section 14-15, Additional Product
// Requirement #1) — the same rule-table-driven-text discipline GitHub Engine's title
// generation (Milestone 10) already established, reused here rather than reinvented.
// No AI anywhere in this file: every number and every word is derived transparently
// from RunSummary and the Design Review recommendation count.
import type { ExecutiveSummary, HealthScore, RunSummary } from './types';

/**
 * Transparent scoring formula, stated plainly so it can be audited by reading this
 * function, not a black box:
 *
 * 1. No issues detected at all -> 100 (Excellent) — there is nothing to penalize.
 * 2. Otherwise, start from the group-level resolution rate (verifiedCount / totalGroups,
 *    as a percentage) — the fraction of real defect groups the pipeline actually fixed
 *    and verified. If no group ever formed at all (every issue stayed unresolved at
 *    Locating — the honest "Visual Detection Only" case), this rate is 0: nothing was
 *    fixed, and the score should say so plainly.
 * 3. Subtract up to 20 points for issues that never even became a group (2 points each,
 *    capped) — these are real, un-actioned defects, not merely "in progress".
 * 4. Subtract up to 10 points for outstanding Design Review recommendations (2 points
 *    each, capped) — weighted lightly, since these are optional polish, not bugs.
 * 5. Clamp to [0, 100].
 */
export function computeHealthScore(summary: RunSummary, designRecommendationCount: number): HealthScore {
  if (summary.totalIssuesDetected === 0) {
    return { score: 100, label: 'Excellent' };
  }

  const resolutionRate = summary.totalGroups > 0 ? summary.verifiedCount / summary.totalGroups : 0;
  const baseScore = Math.round(resolutionRate * 100);

  const unresolvedPenalty = Math.min(20, summary.unresolvedIssueIds.length * 2);
  const designPenalty = Math.min(10, designRecommendationCount * 2);

  const score = Math.max(0, Math.min(100, baseScore - unresolvedPenalty - designPenalty));

  let label: HealthScore['label'];
  if (score >= 90) label = 'Excellent';
  else if (score >= 75) label = 'Good';
  else if (score >= 50) label = 'Fair';
  else label = 'Needs Attention';

  return { score, label };
}

/** e.g. "12 issues detected, 9 automatically verified and fixed, 3 design recommendations for your review." */
function summarySentence(totalIssuesDetected: number, verifiedCount: number, designRecommendationCount: number): string {
  return (
    `${totalIssuesDetected} issue(s) detected, ${verifiedCount} automatically verified and fixed, ` +
    `${designRecommendationCount} design recommendation(s) for your review.`
  );
}

export function buildExecutiveSummary(summary: RunSummary, designRecommendationCount: number): ExecutiveSummary {
  return {
    totalIssuesDetected: summary.totalIssuesDetected,
    verifiedCount: summary.verifiedCount,
    designRecommendationCount,
    health: computeHealthScore(summary, designRecommendationCount),
    summarySentence: summarySentence(summary.totalIssuesDetected, summary.verifiedCount, designRecommendationCount),
  };
}
