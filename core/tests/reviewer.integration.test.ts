import { beforeAll, describe, expect, it } from 'vitest';
import { captureBaseline } from '../src/engines/screenshot/index.js';
import { detectIssues } from '../src/engines/detection/index.js';
import { locateAll } from '../src/engines/codeIntelligence/index.js';
import { planRepairs } from '../src/engines/detection/planner.js';
import { proposePatch } from '../src/engines/repair/index.js';
import { reviewPatch } from '../src/engines/repair/reviewer.js';
import { runPipeline } from '../src/orchestrator/stateMachine.js';
import type { IssueGroup, ProposedPatch, ReviewResult } from '../src/types/index.js';

let groups: IssueGroup[];
let patchesByGroupId: Map<string, ProposedPatch>;
let resultsByGroupId: Map<string, ReviewResult>;

beforeAll(async () => {
  const captures = await captureBaseline();
  const issues = await detectIssues(captures);
  const locationResults = await locateAll(issues, captures);
  const resolved = locationResults.filter((result) => result.status === 'resolved');
  const plan = await planRepairs(issues, resolved);
  groups = plan.groups;

  patchesByGroupId = new Map();
  resultsByGroupId = new Map();
  for (const group of groups) {
    const patch = await proposePatch(group);
    patchesByGroupId.set(group.id, patch);
    resultsByGroupId.set(group.id, await reviewPatch(patch, group));
  }
}, 60_000);

describe('Reviewer engine — real integration against the live Playground (Milestone 8)', () => {
  it('approves all 3 real patches, each with exactly 3 passing findings', () => {
    expect(groups).toHaveLength(3);
    expect(resultsByGroupId.size).toBe(3);

    for (const result of resultsByGroupId.values()) {
      expect(result.approved).toBe(true);
      expect(result.findings).toHaveLength(3);
      expect(result.findings.every((finding) => finding.passed)).toBe(true);
      expect(result.concerns).toEqual([]);
      expect(result.revisionInstruction).toBeUndefined();
    }
  });

  it("correctly approves the missing-image group's multi-file diff via scopeConsistency", () => {
    const group = groups.find((g) => g.codeLocation.references.some((r) => r.role === 'data' && r.editTarget));
    expect(group).toBeDefined();

    const result = resultsByGroupId.get(group!.id)!;
    const scopeFinding = result.findings.find((finding) => finding.checkName === 'scopeConsistency');

    expect(scopeFinding).toBeDefined();
    expect(scopeFinding!.passed).toBe(true);
  });

  it('does not mutate the real groups or patches it reviewed', async () => {
    // Re-running review against the same, still-untouched objects must be idempotent —
    // if reviewPatch had mutated its inputs the first time, findings would differ here.
    for (const group of groups) {
      const patch = patchesByGroupId.get(group.id)!;
      const previous = resultsByGroupId.get(group.id)!;
      const rerun = await reviewPatch(patch, group);
      expect(rerun).toEqual(previous);
    }
  });
});

describe('Reviewer + Repair integration — forced rejection (Acceptance Criterion 10)', () => {
  it('a forced review rejection is structurally reasoned, routes the orchestrator to REPAIRING, and Repair correctly refuses to blindly retry', async () => {
    const group = groups.find((g) =>
      g.codeLocation.references.some((r) => r.filePath === 'playground/src/components/FeatureBadges.tsx'),
    )!;
    expect(group).toBeDefined();

    // Direct, precise check: the ReviewResult itself carries a specific structural
    // finding, not a generic message.
    const patch = patchesByGroupId.get(group.id)!;
    const forcedResult = await reviewPatch(patch, group, { forceReject: true });
    expect(forcedResult.approved).toBe(false);
    const forcedFinding = forcedResult.findings.find((finding) => finding.checkName === 'test-only-forced-rejection');
    expect(forcedFinding).toBeDefined();
    expect(forcedFinding!.passed).toBe(false);
    expect(forcedFinding!.detail.length).toBeGreaterThan(0);
    // The real checks still ran and still passed alongside the forced one.
    expect(forcedResult.findings.filter((finding) => finding.checkName !== 'test-only-forced-rejection').every((finding) => finding.passed)).toBe(true);

    // End-to-end: the orchestrator routes to REPAIRING for a retry, and Repair's own
    // (unmodified) D9 retry-avoidance logic correctly refuses to blindly retry the same
    // deterministic strategy, since no alternative is registered for this defect type.
    const result = await runPipeline({
      testOnlyFailure: { issueGroupId: group.id, stage: 'reviewer' },
    });

    expect(result.finalState).toBe('COMPLETE');
    expect(result.summary.noStrategyGroupIds).toEqual([group.id]);
    expect(result.summary.failedIssueGroupIds).toEqual([]);
  });
});
