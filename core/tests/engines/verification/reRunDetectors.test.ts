import { describe, expect, it } from 'vitest';
import { expandObservationPoints, reRunDetectors } from '../../../src/engines/verification/evaluation/reRunDetectors.js';
import { PLAYGROUND_BASE_URL } from '../../../src/engines/screenshot/config.js';
import type { IssueGroup } from '../../../src/types/index.js';

function makeGroup(observationSummary: IssueGroup['observationSummary']): IssueGroup {
  return {
    id: 'group-test',
    issueIds: ['issue-1'],
    codeLocation: {
      issueId: 'issue-1',
      componentName: 'Test',
      references: [],
      componentHierarchy: [],
      confidence: 1,
      resolutionMethod: 'ast',
    },
    hypothesizedRootCause: 'test',
    observationSummary,
  };
}

describe('expandObservationPoints', () => {
  it('expands the cross product of affectedRoutes and affectedViewports', () => {
    const group = makeGroup({
      affectedRoutes: ['/', '/products'],
      affectedViewports: ['mobile', 'desktop'],
      observationCount: 4,
    });

    const points = expandObservationPoints(group.observationSummary);

    expect(points).toHaveLength(4);
    expect(points).toEqual(
      expect.arrayContaining([
        { route: '/', viewport: 'mobile' },
        { route: '/', viewport: 'desktop' },
        { route: '/products', viewport: 'mobile' },
        { route: '/products', viewport: 'desktop' },
      ]),
    );
  });

  it('produces a single point for a single route and single viewport', () => {
    const group = makeGroup({ affectedRoutes: ['/products'], affectedViewports: ['mobile'], observationCount: 1 });

    expect(expandObservationPoints(group.observationSummary)).toEqual([{ route: '/products', viewport: 'mobile' }]);
  });

  it('produces zero points when either axis is empty', () => {
    const group = makeGroup({ affectedRoutes: [], affectedViewports: ['mobile'], observationCount: 0 });

    expect(expandObservationPoints(group.observationSummary)).toEqual([]);
  });
});

describe('reRunDetectors — real integration against the already-running baseline Playground', () => {
  it('reports the primary detector as still present, and correctly separates every other detector into raw regression points, for the unpatched baseline', async () => {
    // The global setup already has the real, unpatched Playground running at
    // PLAYGROUND_BASE_URL — reusing it here (rather than provisioning a fresh
    // instance) keeps this test fast while still exercising the real capture +
    // real detector registry, not a mock of either.
    const group = makeGroup({
      affectedRoutes: ['/products'],
      affectedViewports: ['desktop'],
      observationCount: 1,
    });

    const { perObservationResults, rawRegressionResults, captures } = await reRunDetectors(
      PLAYGROUND_BASE_URL,
      group,
      'missing-image',
    );

    expect(captures).toHaveLength(1);
    expect(perObservationResults).toEqual([
      { route: '/products', viewport: 'desktop', detectorType: 'missing-image', issuePresent: true },
    ]);

    // Every other registered detector shows up as a raw regression point, never the
    // primary type itself.
    expect(rawRegressionResults.every((r) => r.detectorType !== 'missing-image')).toBe(true);
    expect(rawRegressionResults.some((r) => r.detectorType === 'text-overflow')).toBe(true);
    expect(rawRegressionResults.some((r) => r.detectorType === 'horizontal-overflow')).toBe(true);
  });
});
