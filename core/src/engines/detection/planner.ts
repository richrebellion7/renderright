// STUB: will be replaced with real LLM-driven grouping/planning logic in a later
// milestone. Groups DetectedIssues by type into IssueGroups; ignores route/viewport
// granularity and does no real root-cause analysis of its own.
import type { DetectedIssue, IssueGroup, RepairPlan } from '../../types/index.js';

/**
 * Groups DetectedIssues by root cause. The horizontal-overflow defect is kept as its
 * own IssueGroup with a distinct hypothesizedRootCause, separate from the other two
 * (also independent, single-issue groups) — this milestone's 3 known defect types share
 * no code path with each other.
 *
 * Milestone 4 scope note: only the DetectedIssue type literal being matched against
 * ('horizontal-overflow', renamed from 'flex-overlap') and the description text below
 * were updated for the terminology correction. The group's own id ('group-flex-overlap')
 * is left as-is — it's an opaque internal identifier, not "type literal" or "description
 * text", and Milestone 2's orchestrator tests reference it directly via
 * testOnlyFailure.issueGroupId, so renaming it would be a functional change to a file
 * this milestone is only permitted to update cosmetically.
 */
export async function planRepairs(issues: DetectedIssue[]): Promise<RepairPlan> {
  const missingImage = issues.find((issue) => issue.type === 'missing-image');
  const textOverflow = issues.find((issue) => issue.type === 'text-overflow');
  const horizontalOverflow = issues.find((issue) => issue.type === 'horizontal-overflow');

  const groups: IssueGroup[] = [];

  if (horizontalOverflow) {
    groups.push({
      id: 'group-flex-overlap',
      issueIds: [horizontalOverflow.id],
      hypothesizedRootCause:
        'missing flex-wrap on the FeatureBadges container causes it to overflow horizontally at mobile width',
    });
  }
  if (missingImage) {
    groups.push({
      id: 'group-missing-image',
      issueIds: [missingImage.id],
      hypothesizedRootCause:
        'the desk-lamp product references an imageUrl that has no corresponding file in public/images/',
    });
  }
  if (textOverflow) {
    groups.push({
      id: 'group-text-overflow',
      issueIds: [textOverflow.id],
      hypothesizedRootCause:
        "ProductCard renders the product title without truncate/overflow-hidden/line-clamp, so the headphones product's long title overflows its fixed-width card",
    });
  }

  return {
    groups,
    repairOrder: groups.map((group) => group.id),
    rationale:
      'Each of the 3 detected issue types traces to a distinct, single-element root cause with no shared code ' +
      'path, so they are planned as independent groups rather than merged into one repair. They are ordered by ' +
      'blast radius: the horizontal-overflow fix touches a component shared across every page via Navbar, ' +
      'followed by the two page-local content issues (missing image, text overflow), which are unrelated to ' +
      'each other and to the shared-component fix.',
  };
}
