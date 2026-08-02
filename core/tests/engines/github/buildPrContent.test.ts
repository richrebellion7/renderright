import { describe, expect, it } from 'vitest';
import { buildPrContent } from '../../../src/engines/github/contentAssembly/buildPrContent.js';
import { assertEveryFieldRepresented, flattenContentText } from './completenessHelper.js';
import { makeFullyPopulatedRunSummary, makeFullyPopulatedVerifiedRepair } from './fixtures.js';
import type { VerifiedRepair } from '../../../src/types/index.js';

/** A second, distinctly different fully-populated VerifiedRepair — deliberately not a
 * shallow variant of the first, so the completeness check can't pass by accident on
 * values the two fixtures happen to share. */
function makeSecondRepair(): VerifiedRepair {
  const base = makeFullyPopulatedVerifiedRepair();
  return {
    ...base,
    group: {
      ...base.group,
      id: 'group-featurebadges-6-15',
      issueIds: ['issue-horizontal-overflow-home-mobile', 'issue-horizontal-overflow-products-mobile'],
      codeLocation: {
        ...base.group.codeLocation,
        componentName: 'FeatureBadges',
        references: [
          {
            role: 'template',
            filePath: 'playground/src/components/FeatureBadges.tsx',
            lineRange: [3, 15],
            description: 'The container <div> wrapping the 4 badge <span> elements.',
            matchedClassNames: ['flex', 'gap-2', 'flex-wrap'],
            groupingKey: true,
            editTarget: true,
          },
        ],
        componentHierarchy: [
          [
            { componentName: 'Home', filePath: 'playground/src/pages/Home.tsx' },
            { componentName: 'Navbar', filePath: 'playground/src/components/Navbar.tsx' },
            { componentName: 'FeatureBadges', filePath: 'playground/src/components/FeatureBadges.tsx' },
          ],
        ],
      },
      hypothesizedRootCause: 'FeatureBadges: The container <div> overflows horizontally on narrow viewports.',
      observationSummary: { affectedRoutes: ['/', '/products'], affectedViewports: ['mobile'], observationCount: 2 },
    },
    patch: {
      ...base.patch,
      diff:
        '--- a/playground/src/components/FeatureBadges.tsx\n' +
        '+++ b/playground/src/components/FeatureBadges.tsx\n' +
        '@@ -3,7 +3,7 @@\n' +
        '-    <div className="flex gap-2 px-4 py-2">\n' +
        '+    <div className="flex gap-2 px-4 py-2 flex-wrap">\n',
      targetFile: 'playground/src/components/FeatureBadges.tsx',
      explanation: 'Added "flex-wrap" so badges wrap to a second line instead of overflowing horizontally.',
    },
    review: {
      approved: true,
      concerns: [],
      findings: [{ checkName: 'diff-applies-cleanly', passed: true, detail: 'The generated diff applies cleanly against HEAD.' }],
    },
    verification: {
      ...base.verification,
      perObservationResults: [
        { route: '/', viewport: 'mobile', detectorType: 'horizontal-overflow', issuePresent: false },
        { route: '/products', viewport: 'mobile', detectorType: 'horizontal-overflow', issuePresent: false },
      ],
      regressionCheckResults: [
        { route: '/', viewport: 'mobile', detectorType: 'text-overflow', issuePresent: true, isNewRegression: false },
      ],
      pixelDiffScore: 0.0034,
      beforeScreenshot: 'core/screenshots/home-mobile.png',
      afterScreenshot: 'core/screenshots/home-mobile-port49559.png',
      explanation: 'Resolves the original defect at both observed points, with no new regressions introduced.',
    },
  };
}

describe('buildPrContent — completeness invariant', () => {
  it('represents every field of every VerifiedRepair somewhere in the rendered content', () => {
    const repair1 = makeFullyPopulatedVerifiedRepair();
    const repair2 = makeSecondRepair();
    const summary = makeFullyPopulatedRunSummary();

    const content = buildPrContent([repair1, repair2], summary);

    assertEveryFieldRepresented(repair1, content.nodes);
    assertEveryFieldRepresented(repair2, content.nodes);
  });

  it('represents every non-empty RunSummary failure category', () => {
    const repair = makeFullyPopulatedVerifiedRepair();
    const summary = makeFullyPopulatedRunSummary();

    const content = buildPrContent([repair], summary);

    assertEveryFieldRepresented(
      {
        failedIssueGroupIds: summary.failedIssueGroupIds,
        unresolvedIssueIds: summary.unresolvedIssueIds,
        noStrategyGroupIds: summary.noStrategyGroupIds,
        environmentErrorGroupIds: summary.environmentErrorGroupIds,
      },
      content.nodes,
    );
  });

  it('omits the failure summary section entirely when every category is empty', () => {
    const repair = makeFullyPopulatedVerifiedRepair();
    const summary = makeFullyPopulatedRunSummary({
      failedIssueGroupIds: [],
      unresolvedIssueIds: [],
      noStrategyGroupIds: [],
      environmentErrorGroupIds: [],
    });

    const content = buildPrContent([repair], summary);

    expect(flattenContentText(content.nodes)).not.toContain('Outstanding issues');
  });
});

describe('buildPrContent — ordering-independence', () => {
  it('every field remains findable regardless of the order VerifiedRepairs are assembled in', () => {
    const repair1 = makeFullyPopulatedVerifiedRepair();
    const repair2 = makeSecondRepair();
    const summary = makeFullyPopulatedRunSummary();

    const forward = buildPrContent([repair1, repair2], summary);
    const reversed = buildPrContent([repair2, repair1], summary);

    assertEveryFieldRepresented(repair1, forward.nodes);
    assertEveryFieldRepresented(repair2, forward.nodes);
    assertEveryFieldRepresented(repair1, reversed.nodes);
    assertEveryFieldRepresented(repair2, reversed.nodes);
  });
});
