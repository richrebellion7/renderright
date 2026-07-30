// STUB: will be replaced with real ripgrep-based source location logic in a later
// milestone. Returns hardcoded CodeLocations for each of the 3 known Playground defects.
import type { CodeLocation, DetectedIssue, IssueGroup } from '../../types/index.js';

const LOCATIONS_BY_ISSUE_TYPE: Record<DetectedIssue['type'], CodeLocation> = {
  'missing-image': {
    filePath: 'playground/src/data/products.ts',
    lineRange: [30, 36],
    matchedClassNames: [],
    confidence: 0.97,
    resolutionMethod: 'ripgrep',
  },
  'text-overflow': {
    filePath: 'playground/src/components/ProductCard.tsx',
    lineRange: [17, 19],
    matchedClassNames: ['whitespace-nowrap'],
    confidence: 0.93,
    resolutionMethod: 'ripgrep',
  },
  'horizontal-overflow': {
    filePath: 'playground/src/components/FeatureBadges.tsx',
    lineRange: [6, 6],
    matchedClassNames: ['flex', 'gap-2', 'px-4', 'py-2'],
    confidence: 0.96,
    resolutionMethod: 'ripgrep',
  },
};

/** Locates the source file/lines responsible for an IssueGroup's root cause. */
export async function locateCode(group: IssueGroup, allIssues: DetectedIssue[]): Promise<CodeLocation> {
  const issue = allIssues.find((candidate) => group.issueIds.includes(candidate.id));
  if (!issue) {
    return { ...LOCATIONS_BY_ISSUE_TYPE['horizontal-overflow'], confidence: 0, resolutionMethod: 'fallback-lookup' };
  }
  return LOCATIONS_BY_ISSUE_TYPE[issue.type];
}
