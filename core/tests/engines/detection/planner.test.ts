import { describe, expect, it } from 'vitest';
import { planRepairs } from '../../../src/engines/detection/planner.js';
import type {
  CodeLocation,
  DetectedIssue,
  LocationResolutionResult,
  SourceReference,
} from '../../../src/types/index.js';

type Resolved = Extract<LocationResolutionResult, { status: 'resolved' }>;

function makeIssue(overrides: Partial<DetectedIssue> = {}): DetectedIssue {
  return {
    id: 'issue-1',
    type: 'text-overflow',
    route: '/',
    viewport: 'desktop',
    elementSelector: 'div',
    geometryEvidence: {},
    confidence: 1,
    ...overrides,
  };
}

function makeReference(overrides: Partial<SourceReference> = {}): SourceReference {
  return {
    role: 'template',
    filePath: 'playground/src/components/Widget.tsx',
    lineRange: [10, 20],
    description: 'The widget element.',
    groupingKey: true,
    editTarget: true,
    ...overrides,
  };
}

function makeCodeLocation(issueId: string, overrides: Partial<CodeLocation> = {}): CodeLocation {
  return {
    issueId,
    componentName: 'Widget',
    references: [makeReference()],
    componentHierarchy: [[{ componentName: 'Widget', filePath: 'playground/src/components/Widget.tsx' }]],
    confidence: 1,
    resolutionMethod: 'ast',
    ...overrides,
  };
}

function makeResolved(issue: DetectedIssue, locationOverrides: Partial<CodeLocation> = {}): Resolved {
  return { issueId: issue.id, status: 'resolved', codeLocation: makeCodeLocation(issue.id, locationOverrides) };
}

describe('planRepairs — grouping', () => {
  it('groups issues whose groupingKey reference shares filePath + lineRange into one IssueGroup', async () => {
    const issueA = makeIssue({ id: 'a', route: '/', viewport: 'mobile' });
    const issueB = makeIssue({ id: 'b', route: '/', viewport: 'desktop' });
    const resolvedA = makeResolved(issueA);
    const resolvedB = makeResolved(issueB);

    const plan = await planRepairs([issueA, issueB], [resolvedA, resolvedB]);

    expect(plan.groups).toHaveLength(1);
    expect([...plan.groups[0].issueIds].sort()).toEqual(['a', 'b']);
    expect(plan.repairOrder).toEqual([plan.groups[0].id]);
  });

  it('keeps issues with distinct groupingKey reference locations as separate groups', async () => {
    const issueA = makeIssue({ id: 'a' });
    const issueB = makeIssue({ id: 'b' });
    const resolvedA = makeResolved(issueA, {
      references: [makeReference({ filePath: 'playground/src/components/A.tsx', lineRange: [1, 5] })],
    });
    const resolvedB = makeResolved(issueB, {
      references: [makeReference({ filePath: 'playground/src/components/B.tsx', lineRange: [1, 5] })],
    });

    const plan = await planRepairs([issueA, issueB], [resolvedA, resolvedB]);

    expect(plan.groups).toHaveLength(2);
    expect(plan.groups.map((g) => g.issueIds)).toEqual(
      expect.arrayContaining([expect.arrayContaining(['a']), expect.arrayContaining(['b'])]),
    );
  });

  it('groups by the groupingKey reference, ignoring editTarget references entirely (D1 split)', async () => {
    const issueA = makeIssue({ id: 'a' });
    const issueB = makeIssue({ id: 'b' });
    // Mirrors the real missing-image shape: each issue resolves with a distinct
    // editTarget 'data' reference (different file/line per product) but the SAME
    // groupingKey 'template' reference — grouping must key off groupingKey only and
    // must not be influenced by editTarget varying.
    const resolvedA = makeResolved(issueA, {
      references: [
        makeReference({
          role: 'data',
          filePath: 'playground/src/data/a.ts',
          lineRange: [1, 1],
          groupingKey: false,
          editTarget: true,
        }),
        makeReference({
          role: 'template',
          filePath: 'playground/src/components/Shared.tsx',
          lineRange: [5, 5],
          groupingKey: true,
          editTarget: false,
        }),
      ],
    });
    const resolvedB = makeResolved(issueB, {
      references: [
        makeReference({
          role: 'data',
          filePath: 'playground/src/data/b.ts',
          lineRange: [2, 2],
          groupingKey: false,
          editTarget: true,
        }),
        makeReference({
          role: 'template',
          filePath: 'playground/src/components/Shared.tsx',
          lineRange: [5, 5],
          groupingKey: true,
          editTarget: false,
        }),
      ],
    });

    const plan = await planRepairs([issueA, issueB], [resolvedA, resolvedB]);

    expect(plan.groups).toHaveLength(1);
    expect([...plan.groups[0].issueIds].sort()).toEqual(['a', 'b']);
  });

  it('produces zero groups, an empty repairOrder, and no conflicts for zero resolved issues', async () => {
    const issueA = makeIssue({ id: 'a' });

    const plan = await planRepairs([issueA], []);

    expect(plan.groups).toEqual([]);
    expect(plan.repairOrder).toEqual([]);
    expect(plan.conflicts).toEqual([]);
    expect(plan.rationale.length).toBeGreaterThan(0);
  });
});

describe('planRepairs — group id determinism', () => {
  it('derives the same group id across repeated calls with the same input', async () => {
    const issueA = makeIssue({ id: 'a' });
    const resolvedA = makeResolved(issueA);

    const planOne = await planRepairs([issueA], [resolvedA]);
    const planTwo = await planRepairs([issueA], [resolvedA]);

    expect(planTwo.groups[0].id).toBe(planOne.groups[0].id);
  });

  it('derives the group id from the groupingKey reference file+line content, not a counter', async () => {
    const issueA = makeIssue({ id: 'a' });
    const resolvedA = makeResolved(issueA, {
      references: [makeReference({ filePath: 'playground/src/components/FeatureBadges.tsx', lineRange: [6, 15] })],
    });

    const plan = await planRepairs([issueA], [resolvedA]);

    expect(plan.groups[0].id).toBe('group-featurebadges-6-15');
  });
});

describe('planRepairs — observationSummary', () => {
  it('aggregates affected routes, viewports, and observation count across member issues', async () => {
    const issues = [
      makeIssue({ id: 'a', route: '/', viewport: 'mobile' }),
      makeIssue({ id: 'b', route: '/', viewport: 'desktop' }),
      makeIssue({ id: 'c', route: '/products', viewport: 'mobile' }),
    ];
    const resolved = issues.map((issue) => makeResolved(issue));

    const plan = await planRepairs(issues, resolved);

    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0].observationSummary).toEqual({
      affectedRoutes: ['/', '/products'],
      affectedViewports: ['desktop', 'mobile'],
      observationCount: 3,
    });
  });
});

describe('planRepairs — hypothesizedRootCause', () => {
  it('names the component and groupingKey reference description for a single render path', async () => {
    const issue = makeIssue({ id: 'a' });
    const resolved = makeResolved(issue, {
      componentName: 'Widget',
      references: [makeReference({ description: 'The widget element in Widget.tsx.' })],
      componentHierarchy: [[{ componentName: 'Widget', filePath: 'playground/src/components/Widget.tsx' }]],
    });

    const plan = await planRepairs([issue], [resolved]);

    expect(plan.groups[0].hypothesizedRootCause).toContain('Widget');
    expect(plan.groups[0].hypothesizedRootCause).toContain('The widget element in Widget.tsx.');
    expect(plan.groups[0].hypothesizedRootCause).not.toContain('render path');
  });

  it('names every observed render path when componentHierarchy has more than one path', async () => {
    const issue = makeIssue({ id: 'a' });
    const resolved = makeResolved(issue, {
      componentName: 'FeatureBadges',
      componentHierarchy: [
        [
          { componentName: 'Home', filePath: 'playground/src/pages/Home.tsx' },
          { componentName: 'Navbar', filePath: 'playground/src/components/Navbar.tsx' },
          { componentName: 'FeatureBadges', filePath: 'playground/src/components/FeatureBadges.tsx' },
        ],
        [
          { componentName: 'Products', filePath: 'playground/src/pages/Products.tsx' },
          { componentName: 'Navbar', filePath: 'playground/src/components/Navbar.tsx' },
          { componentName: 'FeatureBadges', filePath: 'playground/src/components/FeatureBadges.tsx' },
        ],
      ],
    });

    const plan = await planRepairs([issue], [resolved]);

    expect(plan.groups[0].hypothesizedRootCause).toContain('Home -> Navbar -> FeatureBadges');
    expect(plan.groups[0].hypothesizedRootCause).toContain('Products -> Navbar -> FeatureBadges');
  });
});

describe('planRepairs — conflict detection', () => {
  it('reports a conflict when two groups share a file with overlapping groupingKey-reference line ranges', async () => {
    const issueA = makeIssue({ id: 'a' });
    const issueB = makeIssue({ id: 'b' });
    const resolvedA = makeResolved(issueA, {
      references: [makeReference({ filePath: 'playground/src/components/Shared.tsx', lineRange: [10, 20] })],
    });
    const resolvedB = makeResolved(issueB, {
      references: [makeReference({ filePath: 'playground/src/components/Shared.tsx', lineRange: [15, 25] })],
    });

    const plan = await planRepairs([issueA, issueB], [resolvedA, resolvedB]);

    expect(plan.groups).toHaveLength(2);
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0].filePath).toBe('playground/src/components/Shared.tsx');
    expect(plan.conflicts[0].groupIds).toEqual(
      expect.arrayContaining([plan.groups[0].id, plan.groups[1].id]),
    );
    expect(plan.conflicts[0].description.length).toBeGreaterThan(0);

    // Detection and reporting only — both groups still proceed independently.
    expect(plan.repairOrder).toHaveLength(2);
    expect(new Set(plan.repairOrder).size).toBe(2);
  });

  it('reports no conflict for two groups in the same file with non-overlapping ranges', async () => {
    const issueA = makeIssue({ id: 'a' });
    const issueB = makeIssue({ id: 'b' });
    const resolvedA = makeResolved(issueA, {
      references: [makeReference({ filePath: 'playground/src/components/Shared.tsx', lineRange: [1, 5] })],
    });
    const resolvedB = makeResolved(issueB, {
      references: [makeReference({ filePath: 'playground/src/components/Shared.tsx', lineRange: [10, 15] })],
    });

    const plan = await planRepairs([issueA, issueB], [resolvedA, resolvedB]);

    expect(plan.conflicts).toEqual([]);
  });

  it('reports no conflict for groups in different files, even with numerically overlapping ranges', async () => {
    const issueA = makeIssue({ id: 'a' });
    const issueB = makeIssue({ id: 'b' });
    const resolvedA = makeResolved(issueA, {
      references: [makeReference({ filePath: 'playground/src/components/A.tsx', lineRange: [1, 20] })],
    });
    const resolvedB = makeResolved(issueB, {
      references: [makeReference({ filePath: 'playground/src/components/B.tsx', lineRange: [1, 20] })],
    });

    const plan = await planRepairs([issueA, issueB], [resolvedA, resolvedB]);

    expect(plan.conflicts).toEqual([]);
  });
});

describe('planRepairs — repairOrder', () => {
  it('sorts groups by observationCount descending, tie-broken by group id ascending', async () => {
    // Group "A.tsx:1-1" gets 1 observation, "B.tsx:1-1" gets 3, "C.tsx:1-1" gets 2 —
    // expected order: B (3), C (2), A (1).
    const issues = [
      makeIssue({ id: 'a1' }),
      makeIssue({ id: 'b1' }),
      makeIssue({ id: 'b2' }),
      makeIssue({ id: 'b3' }),
      makeIssue({ id: 'c1' }),
      makeIssue({ id: 'c2' }),
    ];
    const resolved = [
      makeResolved(issues[0], { references: [makeReference({ filePath: 'playground/src/components/A.tsx', lineRange: [1, 1] })] }),
      makeResolved(issues[1], { references: [makeReference({ filePath: 'playground/src/components/B.tsx', lineRange: [1, 1] })] }),
      makeResolved(issues[2], { references: [makeReference({ filePath: 'playground/src/components/B.tsx', lineRange: [1, 1] })] }),
      makeResolved(issues[3], { references: [makeReference({ filePath: 'playground/src/components/B.tsx', lineRange: [1, 1] })] }),
      makeResolved(issues[4], { references: [makeReference({ filePath: 'playground/src/components/C.tsx', lineRange: [1, 1] })] }),
      makeResolved(issues[5], { references: [makeReference({ filePath: 'playground/src/components/C.tsx', lineRange: [1, 1] })] }),
    ];

    const plan = await planRepairs(issues, resolved);

    expect(plan.repairOrder).toEqual(['group-b-1-1', 'group-c-1-1', 'group-a-1-1']);
  });

  it('breaks a tie in observationCount by group id ascending', async () => {
    const issues = [makeIssue({ id: 'a1' }), makeIssue({ id: 'b1' })];
    const resolved = [
      makeResolved(issues[0], { references: [makeReference({ filePath: 'playground/src/components/Z.tsx', lineRange: [1, 1] })] }),
      makeResolved(issues[1], { references: [makeReference({ filePath: 'playground/src/components/A.tsx', lineRange: [1, 1] })] }),
    ];

    const plan = await planRepairs(issues, resolved);

    // Both groups have observationCount 1 — 'group-a-1-1' sorts before 'group-z-1-1'.
    expect(plan.repairOrder).toEqual(['group-a-1-1', 'group-z-1-1']);
  });
});
