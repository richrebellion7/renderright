import { describe, expect, it } from 'vitest';
import { compareAgainstBaseline } from '../../../src/engines/verification/evaluation/compareAgainstBaseline.js';
import type { RawRegressionPoint } from '../../../src/engines/verification/evaluation/reRunDetectors.js';
import type { DetectedIssue } from '../../../src/types/index.js';

function makeBaselineIssue(overrides: Partial<DetectedIssue> = {}): DetectedIssue {
  return {
    id: 'issue-missing-image-products-desktop-3',
    type: 'missing-image',
    route: '/products',
    viewport: 'desktop',
    elementSelector: 'img[alt="Minimalist Desk Lamp"]',
    geometryEvidence: {},
    confidence: 1,
    ...overrides,
  };
}

function makeRawPoint(overrides: Partial<RawRegressionPoint> = {}): RawRegressionPoint {
  return {
    route: '/products',
    viewport: 'desktop',
    detectorType: 'missing-image',
    issuePresent: true,
    ...overrides,
  };
}

describe('compareAgainstBaseline', () => {
  it('does not flag a firing detector as a new regression when the same type already fired at the same point in the baseline', () => {
    const baselineIssues = [makeBaselineIssue()];
    const raw = [makeRawPoint()];

    const results = compareAgainstBaseline(raw, baselineIssues);

    expect(results).toHaveLength(1);
    expect(results[0]).toEqual({
      route: '/products',
      viewport: 'desktop',
      detectorType: 'missing-image',
      issuePresent: true,
      isNewRegression: false,
    });
  });

  it('flags a firing detector as a new regression when nothing of that type existed at that point in the baseline', () => {
    const baselineIssues: DetectedIssue[] = [];
    const raw = [makeRawPoint()];

    const results = compareAgainstBaseline(raw, baselineIssues);

    expect(results[0].isNewRegression).toBe(true);
  });

  it('never flags a non-firing point as a regression, baseline or not', () => {
    const baselineIssues = [makeBaselineIssue()];
    const raw = [makeRawPoint({ issuePresent: false })];

    const results = compareAgainstBaseline(raw, baselineIssues);

    expect(results[0].issuePresent).toBe(false);
    expect(results[0].isNewRegression).toBe(false);
  });

  it('matches baseline issues by route, viewport, and type together — not any one alone', () => {
    // Same type and route as the raw point, but a different viewport — must not suppress the regression.
    const baselineIssues = [makeBaselineIssue({ viewport: 'mobile' })];
    const raw = [makeRawPoint({ viewport: 'desktop' })];

    const results = compareAgainstBaseline(raw, baselineIssues);

    expect(results[0].isNewRegression).toBe(true);
  });

  it('handles a mix of pre-existing and genuinely new regressions across multiple points independently', () => {
    const baselineIssues = [makeBaselineIssue({ route: '/', viewport: 'mobile', type: 'horizontal-overflow' })];
    const raw = [
      makeRawPoint({ route: '/', viewport: 'mobile', detectorType: 'horizontal-overflow', issuePresent: true }),
      makeRawPoint({ route: '/products', viewport: 'desktop', detectorType: 'text-overflow', issuePresent: true }),
    ];

    const results = compareAgainstBaseline(raw, baselineIssues);

    expect(results.find((r) => r.route === '/' && r.detectorType === 'horizontal-overflow')?.isNewRegression).toBe(
      false,
    );
    expect(
      results.find((r) => r.route === '/products' && r.detectorType === 'text-overflow')?.isNewRegression,
    ).toBe(true);
  });
});
