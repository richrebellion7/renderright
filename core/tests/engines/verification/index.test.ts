import { describe, expect, it } from 'vitest';
import { verifyPatch } from '../../../src/engines/verification/index.js';
import { captureBaseline } from '../../../src/engines/screenshot/index.js';
import { detectIssues } from '../../../src/engines/detection/index.js';
import { locateAll } from '../../../src/engines/codeIntelligence/index.js';
import { planRepairs } from '../../../src/engines/detection/planner.js';
import { proposePatch } from '../../../src/engines/repair/index.js';
import type { DetectedIssue, IssueGroup, ProposedPatch, RunCapture } from '../../../src/types/index.js';

async function getRealFixture(): Promise<{
  patch: ProposedPatch;
  group: IssueGroup;
  issueType: DetectedIssue['type'];
  issues: DetectedIssue[];
  captures: RunCapture[];
}> {
  const captures = await captureBaseline();
  const issues = await detectIssues(captures);
  const locationResults = await locateAll(issues, captures);
  const resolved = locationResults.filter((result) => result.status === 'resolved');
  const plan = await planRepairs(issues, resolved);
  const group = plan.groups[0];
  const issuesById = new Map(issues.map((issue) => [issue.id, issue]));
  const issueType = issuesById.get(group.issueIds[0])!.type;
  const patch = await proposePatch(group);
  return { patch, group, issueType, issues, captures };
}

describe('verifyPatch — test-only environment-error injection', () => {
  it('returns an environment-error outcome immediately, without attempting any real provisioning', async () => {
    // A minimal, structurally-valid-looking group/patch is enough here — forceEnvironmentError
    // short-circuits before either is ever touched.
    const group: IssueGroup = {
      id: 'group-fake',
      issueIds: ['issue-fake'],
      codeLocation: {
        issueId: 'issue-fake',
        componentName: 'Fake',
        references: [],
        componentHierarchy: [],
        confidence: 1,
        resolutionMethod: 'ast',
      },
      hypothesizedRootCause: 'fake',
      observationSummary: { affectedRoutes: ['/'], affectedViewports: ['desktop'], observationCount: 1 },
    };
    const patch: ProposedPatch = {
      diff: '',
      targetFile: 'playground/src/components/Fake.tsx',
      explanation: 'fake',
      rootCauseFlag: true,
      strategy: 'deterministic',
      confidence: 1,
    };

    const outcome = await verifyPatch(patch, group, 'missing-image', [], [], { forceEnvironmentError: true });

    expect(outcome.kind).toBe('environment-error');
  });
});

describe('verifyPatch — real integration', () => {
  it(
    'runs the real provisioning + detection pipeline even when forceFail is set, and only overrides the final verdict',
    async () => {
      const { patch, group, issueType, issues, captures } = await getRealFixture();

      const outcome = await verifyPatch(patch, group, issueType, issues, captures, { forceFail: true });

      expect(outcome.kind).toBe('content-result');
      if (outcome.kind !== 'content-result') return;
      expect(outcome.result.passed).toBe(false);
      expect(outcome.result.explanation).toContain('Simulated verification failure');
      // The real re-capture/re-detection still ran — real observation results are present,
      // not an empty stand-in, proving the check wasn't bypassed.
      expect(outcome.result.perObservationResults.length).toBe(group.observationSummary.observationCount);
    },
    90_000,
  );

  it(
    'passes a real, valid patch with correct per-observation coverage matching the group\'s recorded observation count',
    async () => {
      const { patch, group, issueType, issues, captures } = await getRealFixture();

      const outcome = await verifyPatch(patch, group, issueType, issues, captures);

      expect(outcome.kind).toBe('content-result');
      if (outcome.kind !== 'content-result') return;
      expect(outcome.result.passed).toBe(true);
      expect(outcome.result.perObservationResults).toHaveLength(group.observationSummary.observationCount);
      expect(outcome.result.perObservationResults.every((o) => !o.issuePresent)).toBe(true);
      expect(outcome.result.pixelDiffScore).toBeUndefined();
    },
    90_000,
  );
});
