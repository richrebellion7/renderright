// Shared synthetic fixtures for the GitHub engine's tests. "Fully populated" here means
// fully populated for what a genuine VerifiedRepair can actually contain: verification
// always passed (VerifiedRepair is only ever constructed on the VERIFYING -> VERIFIED
// transition) and review always approved (verification never runs otherwise) — so
// failureCategory and revisionInstruction are genuinely never present on real data, and
// are correctly omitted here rather than forced into an internally-contradictory shape.
// Fields that CAN legitimately vary independent of those invariants (matchedClassNames,
// pixelDiffScore) are populated, to exercise their rendering paths for real.
import type { RunSummary, VerifiedRepair } from '../../../src/types/index.js';

export function makeFullyPopulatedVerifiedRepair(overrides: Partial<VerifiedRepair> = {}): VerifiedRepair {
  return {
    group: {
      id: 'group-productcard-18-18',
      issueIds: ['issue-text-overflow-home-desktop-1', 'issue-text-overflow-products-mobile-1'],
      codeLocation: {
        issueId: 'issue-text-overflow-home-desktop-1',
        componentName: 'ProductCard',
        references: [
          {
            role: 'template',
            filePath: 'playground/src/components/ProductCard.tsx',
            lineRange: [15, 17],
            description: 'The <h3> element rendering product.name.',
            matchedClassNames: ['whitespace-nowrap', 'text-base', 'font-semibold'],
            groupingKey: true,
            editTarget: true,
          },
          {
            role: 'data',
            filePath: 'playground/src/data/products.ts',
            lineRange: [32, 36],
            description: 'The product record supplying the long name string.',
            groupingKey: false,
            editTarget: false,
          },
        ],
        componentHierarchy: [
          [
            { componentName: 'Home', filePath: 'playground/src/pages/Home.tsx' },
            { componentName: 'ProductGrid', filePath: 'playground/src/components/ProductGrid.tsx' },
            { componentName: 'ProductCard', filePath: 'playground/src/components/ProductCard.tsx' },
          ],
          [
            { componentName: 'Products', filePath: 'playground/src/pages/Products.tsx' },
            { componentName: 'ProductGrid', filePath: 'playground/src/components/ProductGrid.tsx' },
            { componentName: 'ProductCard', filePath: 'playground/src/components/ProductCard.tsx' },
          ],
        ],
        confidence: 0.97,
        resolutionMethod: 'ast',
      },
      hypothesizedRootCause:
        'ProductCard: The <h3> element in ProductCard.tsx that renders product.name overflows its container for long titles.',
      observationSummary: {
        affectedRoutes: ['/', '/products'],
        affectedViewports: ['mobile', 'desktop'],
        observationCount: 4,
      },
    },
    patch: {
      diff:
        '--- a/playground/src/components/ProductCard.tsx\n' +
        '+++ b/playground/src/components/ProductCard.tsx\n' +
        '@@ -15,7 +15,7 @@\n' +
        '-          <h3 className="whitespace-nowrap text-base font-semibold text-neutral-900">{product.name}</h3>\n' +
        '+          <h3 className="whitespace-nowrap text-base font-semibold text-neutral-900 truncate">{product.name}</h3>\n',
      targetFile: 'playground/src/components/ProductCard.tsx',
      explanation: 'Added "truncate" to the <h3> element so long product titles truncate instead of overflowing.',
      rootCauseFlag: true,
      strategy: 'deterministic',
      confidence: 1,
    },
    review: {
      approved: true,
      concerns: [],
      findings: [
        { checkName: 'scope-matches-declared-target', passed: true, detail: 'Patch touches exactly the declared target file.' },
        { checkName: 'preserves-existing-classes', passed: true, detail: 'Every pre-existing class name is preserved.' },
      ],
    },
    verification: {
      passed: true,
      perObservationResults: [
        { route: '/', viewport: 'desktop', detectorType: 'text-overflow', issuePresent: false },
        { route: '/', viewport: 'mobile', detectorType: 'text-overflow', issuePresent: false },
        { route: '/products', viewport: 'desktop', detectorType: 'text-overflow', issuePresent: false },
        { route: '/products', viewport: 'mobile', detectorType: 'text-overflow', issuePresent: false },
      ],
      regressionCheckResults: [
        { route: '/', viewport: 'mobile', detectorType: 'horizontal-overflow', issuePresent: true, isNewRegression: false },
        { route: '/products', viewport: 'desktop', detectorType: 'missing-image', issuePresent: true, isNewRegression: true },
      ],
      pixelDiffScore: 0.0021,
      beforeScreenshot: 'core/screenshots/home-desktop.png',
      afterScreenshot: 'core/screenshots/home-desktop-port61661.png',
      explanation:
        'After re-verifying against a real, patched instance, the fix resolves the original defect at all 4 observed points, with no new regressions introduced.',
    },
    ...overrides,
  };
}

export function makeFullyPopulatedRunSummary(overrides: Partial<Omit<RunSummary, 'githubOutcome'>> = {}): Omit<
  RunSummary,
  'githubOutcome'
> {
  return {
    totalIssuesDetected: 8,
    totalGroups: 3,
    repairedCount: 2,
    verifiedCount: 2,
    failedCount: 1,
    failedIssueGroupIds: ['group-featurebadges-6-15'],
    unresolvedIssueIds: ['issue-missing-image-products-mobile-3'],
    noStrategyGroupIds: ['group-navbar-2-2'],
    environmentErrorGroupIds: ['group-productcard-11-15'],
    ...overrides,
  };
}
