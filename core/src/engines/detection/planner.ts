// STUB: will be replaced with real LLM-driven grouping/planning logic in a later
// milestone. Groups the 3 known DetectedIssues into independent IssueGroups.
import type { DetectedIssue, IssueGroup, RepairPlan } from '../../types/index.js';

/**
 * Groups DetectedIssues by root cause. The flex-overlap defect is kept as its own
 * IssueGroup with a distinct hypothesizedRootCause, separate from the other two
 * (also independent, single-issue groups) — this milestone's 3 known defects share
 * no code path with each other.
 */
export async function planRepairs(issues: DetectedIssue[]): Promise<RepairPlan> {
  const missingImage = issues.find((issue) => issue.type === 'missing-image');
  const textOverflow = issues.find((issue) => issue.type === 'text-overflow');
  const flexOverlap = issues.find((issue) => issue.type === 'flex-overlap');

  const groups: IssueGroup[] = [];

  if (flexOverlap) {
    groups.push({
      id: 'group-flex-overlap',
      issueIds: [flexOverlap.id],
      hypothesizedRootCause:
        'missing flex-wrap on the FeatureBadges container causes all 4 badges to overlap at mobile width',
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
      'Each of the 3 detected issues traces to a distinct, single-element root cause with no shared code path, ' +
      'so they are planned as 3 independent, single-issue groups rather than merged into one repair. They are ' +
      'ordered by blast radius: the flex-overlap fix touches a component shared across every page via Navbar, ' +
      'followed by the two page-local content issues (missing image, text overflow), which are unrelated to ' +
      'each other and to the shared-component fix.',
  };
}
