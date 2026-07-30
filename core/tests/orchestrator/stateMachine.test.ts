import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../../src/orchestrator/stateMachine.js';
import { captureBaseline } from '../../src/engines/screenshot/index.js';
import { detectIssues } from '../../src/engines/detection/index.js';
import { planRepairs } from '../../src/engines/detection/planner.js';

interface LoggedTransition {
  timestamp: string;
  fromState: string;
  toState: string;
  event: string;
  payload: { groupId?: string; [key: string]: unknown };
}

function readTransitions(logFilePath: string): LoggedTransition[] {
  return readFileSync(logFilePath, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as LoggedTransition);
}

describe('RepairPlan grouping', () => {
  it('keeps the horizontal-overflow issue in its own group, separate from the other two', async () => {
    const captures = await captureBaseline();
    const issues = await detectIssues(captures);
    const plan = await planRepairs(issues);

    expect(plan.groups).toHaveLength(3);

    // Detection is real as of Milestone 4 and emits one DetectedIssue per real
    // observation (per route x viewport capture), not one per logical defect — see
    // IssueGroup.issueIds' string[] shape and RunSummary's separate
    // totalIssuesDetected/totalGroups counters, both already designed for this in
    // Milestone 2. planner.ts remains a stub that picks one representative issue per
    // type via .find(), so we assert against a real issue it actually referenced rather
    // than a hardcoded id — the exact id depends on capture/detector iteration order,
    // which is an implementation detail, not part of this test's intent.
    const horizontalOverflowGroup = plan.groups.find((group) => group.id === 'group-flex-overlap');
    expect(horizontalOverflowGroup).toBeDefined();
    expect(horizontalOverflowGroup?.issueIds).toHaveLength(1);

    const referencedIssue = issues.find((issue) => issue.id === horizontalOverflowGroup?.issueIds[0]);
    expect(referencedIssue).toBeDefined();
    expect(referencedIssue?.type).toBe('horizontal-overflow');
    expect(horizontalOverflowGroup?.hypothesizedRootCause).toContain('flex-wrap');

    const otherGroups = plan.groups.filter((group) => group.id !== 'group-flex-overlap');
    expect(otherGroups).toHaveLength(2);
    for (const group of otherGroups) {
      expect(group.issueIds).toHaveLength(1);
      expect(group.issueIds[0]).not.toBe(horizontalOverflowGroup?.issueIds[0]);
    }

    expect(plan.rationale.length).toBeGreaterThan(0);
  });
});

describe('runPipeline happy path', () => {
  it('reaches COMPLETE via PR_GENERATION with every group verified', async () => {
    const result = await runPipeline();

    expect(result.finalState).toBe('COMPLETE');
    // Real Detection (Milestone 4) emits one DetectedIssue per real observation: the
    // real Screenshot Engine captures 2 routes x 2 viewports, and each defect recurs
    // once per capture where the affected element renders — missing-image x2
    // (/products only, both viewports), text-overflow x4 (both routes, both
    // viewports), horizontal-overflow x2 (both routes, mobile only) = 8 total. These
    // are correctly grouped into 3 IssueGroups (one per defect type) by planner.ts.
    expect(result.summary.totalIssuesDetected).toBe(8);
    expect(result.summary.totalGroups).toBe(3);
    expect(result.summary.verifiedCount).toBe(3);
    expect(result.summary.failedCount).toBe(0);
    expect(result.summary.failedIssueGroupIds).toEqual([]);
    expect(result.summary.prResult).not.toBeNull();
    expect(result.summary.prResult?.prUrl).toMatch(/^https:\/\//);

    const transitions = readTransitions(result.logFilePath);
    const stateSequence = transitions.map((t) => t.toState);

    expect(stateSequence).toContain('CAPTURING_BASELINE');
    expect(stateSequence).toContain('DETECTING');
    expect(stateSequence).toContain('PLANNING');
    expect(stateSequence).toContain('LOCATING');
    expect(stateSequence).toContain('REPAIRING');
    expect(stateSequence).toContain('REVIEWING');
    expect(stateSequence).toContain('VERIFYING');
    expect(stateSequence).toContain('VERIFIED');
    expect(stateSequence).toContain('PR_GENERATION');
    expect(stateSequence[stateSequence.length - 1]).toBe('COMPLETE');
    expect(stateSequence).not.toContain('ERROR');
  });
});

describe('runPipeline forced failure path', () => {
  it('retries exactly twice then degrades to FAILED_ISSUE, while the run still reaches COMPLETE', async () => {
    const result = await runPipeline({
      testOnlyFailure: { issueGroupId: 'group-flex-overlap', stage: 'reviewer' },
    });

    expect(result.finalState).toBe('COMPLETE');
    expect(result.summary.verifiedCount).toBe(2);
    expect(result.summary.failedCount).toBe(1);
    expect(result.summary.failedIssueGroupIds).toEqual(['group-flex-overlap']);

    const transitions = readTransitions(result.logFilePath);
    const retriesForGroup = transitions.filter(
      (t) => t.event === 'RETRY' && t.payload.groupId === 'group-flex-overlap',
    );
    expect(retriesForGroup).toHaveLength(2);

    const exhaustion = transitions.filter(
      (t) => t.event === 'RETRIES_EXHAUSTED' && t.payload.groupId === 'group-flex-overlap',
    );
    expect(exhaustion).toHaveLength(1);
    expect(exhaustion[0].toState).toBe('FAILED_ISSUE');

    // The run must still complete overall despite the one failed group.
    const stateSequence = transitions.map((t) => t.toState);
    expect(stateSequence[stateSequence.length - 1]).toBe('COMPLETE');
    expect(stateSequence).toContain('PR_GENERATION');
  });

  it('supports forcing a verification-stage failure the same way', async () => {
    const result = await runPipeline({
      testOnlyFailure: { issueGroupId: 'group-missing-image', stage: 'verification' },
    });

    expect(result.finalState).toBe('COMPLETE');
    expect(result.summary.failedIssueGroupIds).toEqual(['group-missing-image']);

    const transitions = readTransitions(result.logFilePath);
    const retriesForGroup = transitions.filter(
      (t) => t.event === 'RETRY' && t.payload.groupId === 'group-missing-image',
    );
    expect(retriesForGroup).toHaveLength(2);
  });
});
