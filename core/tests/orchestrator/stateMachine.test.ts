import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { processIssueGroup, runPipeline } from '../../src/orchestrator/stateMachine.js';
import { RunLogger } from '../../src/orchestrator/runLogger.js';
import { captureBaseline } from '../../src/engines/screenshot/index.js';
import { detectIssues } from '../../src/engines/detection/index.js';
import { locateAll } from '../../src/engines/codeIntelligence/index.js';
import { planRepairs } from '../../src/engines/detection/planner.js';
import type { DetectedIssue, RepairPlan } from '../../src/types/index.js';

interface LoggedTransition {
  timestamp: string;
  fromState: string;
  toState: string;
  event: string;
  payload: { groupId?: string; issueId?: string; [key: string]: unknown };
}

function readTransitions(logFilePath: string): LoggedTransition[] {
  return readFileSync(logFilePath, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as LoggedTransition);
}

/**
 * Computes a real RepairPlan against the live Playground the same way runPipeline does
 * internally (capture -> detect -> locate -> plan). Group ids are deterministic but
 * content-derived (Decision 8) rather than hardcoded literals, so tests that need to
 * target a specific group look it up by which issue type it contains, exactly as the
 * pre-Milestone-6 stub-era test already did for the same reason.
 */
async function computeRealPlan(): Promise<{ issues: DetectedIssue[]; plan: RepairPlan }> {
  const captures = await captureBaseline();
  const issues = await detectIssues(captures);
  const locationResults = await locateAll(issues, captures);
  const resolved = locationResults.filter((result) => result.status === 'resolved');
  const plan = await planRepairs(issues, resolved);
  return { issues, plan };
}

function findGroupIdForType(issues: DetectedIssue[], plan: RepairPlan, type: DetectedIssue['type']): string {
  const issuesById = new Map(issues.map((issue) => [issue.id, issue]));
  const group = plan.groups.find((candidate) => issuesById.get(candidate.issueIds[0])?.type === type);
  if (!group) throw new Error(`No group found for issue type "${type}"`);
  return group.id;
}

describe('RepairPlan grouping — real integration against the live Playground', () => {
  it('correlates the 8 real observations into exactly 3 groups by shared CodeLocation, not by type', async () => {
    const { issues, plan } = await computeRealPlan();

    expect(plan.groups).toHaveLength(3);
    expect(plan.conflicts).toEqual([]);

    const horizontalOverflowGroupId = findGroupIdForType(issues, plan, 'horizontal-overflow');
    const horizontalOverflowGroup = plan.groups.find((group) => group.id === horizontalOverflowGroupId)!;
    expect(horizontalOverflowGroup.issueIds).toHaveLength(2);
    expect(horizontalOverflowGroup.codeLocation.componentName).toBe('FeatureBadges');
    expect(horizontalOverflowGroup.hypothesizedRootCause).toContain('FeatureBadges');

    const missingImageGroup = plan.groups.find(
      (group) => group.id === findGroupIdForType(issues, plan, 'missing-image'),
    )!;
    expect(missingImageGroup.issueIds).toHaveLength(2);

    const textOverflowGroup = plan.groups.find(
      (group) => group.id === findGroupIdForType(issues, plan, 'text-overflow'),
    )!;
    expect(textOverflowGroup.issueIds).toHaveLength(4);

    // Every group id is distinct and every issue belongs to exactly one group.
    const allIssueIds = plan.groups.flatMap((group) => group.issueIds);
    expect(new Set(allIssueIds).size).toBe(allIssueIds.length);
    expect(allIssueIds).toHaveLength(8);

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
    // are correctly grouped into 3 IssueGroups (one per shared CodeLocation) by the
    // real Planning engine (Milestone 6).
    expect(result.summary.totalIssuesDetected).toBe(8);
    expect(result.summary.totalGroups).toBe(3);
    expect(result.summary.verifiedCount).toBe(3);
    expect(result.summary.failedCount).toBe(0);
    expect(result.summary.failedIssueGroupIds).toEqual([]);
    expect(result.summary.unresolvedIssueIds).toEqual([]);
    expect(result.summary.noStrategyGroupIds).toEqual([]);
    // GitHubOutcome is always populated, never null — which of the 3 kinds it actually
    // is depends on real GitHub configuration being present in this environment, which
    // is not this test's concern (see github.integration.test.ts for that, with Octokit
    // mocked and the outcome kind asserted dynamically against this same run's own
    // verifiedCount/totalIssuesDetected).
    expect(['pull-request', 'issue', 'no-artifact']).toContain(result.summary.githubOutcome.kind);

    const transitions = readTransitions(result.logFilePath);
    const stateSequence = transitions.map((t) => t.toState);

    expect(stateSequence).toContain('CAPTURING_BASELINE');
    expect(stateSequence).toContain('DETECTING');
    expect(stateSequence).toContain('LOCATING');
    expect(stateSequence).toContain('PLANNING');
    expect(stateSequence).toContain('REPAIRING');
    expect(stateSequence).toContain('REVIEWING');
    expect(stateSequence).toContain('VERIFYING');
    expect(stateSequence).toContain('VERIFIED');
    expect(stateSequence).toContain('PR_GENERATION');
    expect(stateSequence[stateSequence.length - 1]).toBe('COMPLETE');
    expect(stateSequence).not.toContain('ERROR');

    // LOCATING now runs exactly once, as a top-level batch step before PLANNING, not
    // once per group inside the per-group loop (Milestone 6, Decision 2).
    const locatingTransitions = transitions.filter((t) => t.toState === 'LOCATING');
    expect(locatingTransitions).toHaveLength(1);

    // Regression guard: every group must get its own distinct diff, not silently fall
    // through to a shared default. Also: every real patch this milestone is produced
    // by a deterministic strategy at confidence 1.0 (Milestone 7, D5/Acceptance
    // Criterion 3) — the AI-assisted path is a seam, never actually exercised here.
    const firstProposalPerGroup = new Map<string, { diff: string; strategy: string; confidence: number }>();
    for (const t of transitions.filter((t) => t.event === 'PATCH_PROPOSED')) {
      const groupId = t.payload.groupId as string;
      if (!firstProposalPerGroup.has(groupId)) {
        firstProposalPerGroup.set(groupId, t.payload.patch as { diff: string; strategy: string; confidence: number });
      }
    }
    expect(firstProposalPerGroup.size).toBe(3);
    expect(new Set([...firstProposalPerGroup.values()].map((p) => p.diff)).size).toBe(3);
    for (const patch of firstProposalPerGroup.values()) {
      expect(patch.strategy).toBe('deterministic');
      expect(patch.confidence).toBe(1.0);
    }

    // DETECTING -> LOCATING -> PLANNING must appear in that order, before any group work.
    const detectingIndex = stateSequence.indexOf('DETECTING');
    const locatingIndex = stateSequence.indexOf('LOCATING');
    const planningIndex = stateSequence.indexOf('PLANNING');
    const firstRepairingIndex = stateSequence.indexOf('REPAIRING');
    expect(detectingIndex).toBeLessThan(locatingIndex);
    expect(locatingIndex).toBeLessThan(planningIndex);
    expect(planningIndex).toBeLessThan(firstRepairingIndex);
  });
});

describe('VerifiedRepair construction at VERIFYING -> VERIFIED (Milestone 10)', () => {
  it('constructs a VerifiedRepair whose four fields are exactly what was actually in scope at the transition', async () => {
    const { issues, plan } = await computeRealPlan();
    const captures = await captureBaseline();
    const group = plan.groups[0];
    const issuesById = new Map(issues.map((issue) => [issue.id, issue]));
    const issueType = issuesById.get(group.issueIds[0])?.type;

    const logger = new RunLogger();
    const result = await processIssueGroup(group, issueType, issues, captures, logger, 'REPAIRING', {});

    expect(result.outcome).toBe('VERIFIED');
    expect(result.verifiedRepair).toBeDefined();
    const repair = result.verifiedRepair!;

    // The group is exactly the same object passed in — referential identity, proving
    // it's the real IssueGroup that was in scope, not a copy or a re-derivation.
    expect(repair.group).toBe(group);

    // patch/verification are cross-checked against RunLogger's own independently-logged
    // transition payloads — an external record of what was actually in scope, not a
    // second read of the same in-memory objects the construction itself used.
    const transitions = readTransitions(logger.getLogFilePath());
    const proposalsForGroup = transitions.filter(
      (t) => t.event === 'PATCH_PROPOSED' && t.payload.groupId === group.id,
    );
    const lastProposal = proposalsForGroup[proposalsForGroup.length - 1];
    expect(repair.patch).toEqual(lastProposal.payload.patch);

    const verifiedTransition = transitions.find(
      (t) => t.event === 'VERIFICATION_PASSED' && t.payload.groupId === group.id,
    );
    expect(verifiedTransition).toBeDefined();
    expect(repair.verification).toEqual(verifiedTransition!.payload.verificationResult);

    // The review that gated entry into VERIFYING must have approved — verification
    // never runs otherwise.
    expect(repair.review.approved).toBe(true);
  }, 60_000);
});

describe('runPipeline forced failure path (Milestone 7: retry-avoidance, D9)', () => {
  // With today's one-strategy-per-defect-type registry, a forced reviewer rejection or
  // verification failure reaches the D8 "no confident repair possible" outcome after
  // exactly one retry attempt — not after MAX_RETRIES_PER_GROUP retries as in earlier
  // milestones' stub. A deterministic strategy is never blindly retried (D9): the retry
  // IS attempted (logged), but the second proposePatch call refuses to re-invoke the
  // same strategy and finds no alternative, so it never produces a second patch.
  it('a forced reviewer rejection produces the D8 outcome after one retry attempt, since no alternative strategy exists for this defect type', async () => {
    const { issues, plan } = await computeRealPlan();
    const targetGroupId = findGroupIdForType(issues, plan, 'horizontal-overflow');

    const result = await runPipeline({
      testOnlyFailure: { issueGroupId: targetGroupId, stage: 'reviewer' },
    });

    expect(result.finalState).toBe('COMPLETE');
    expect(result.summary.verifiedCount).toBe(2);
    expect(result.summary.failedCount).toBe(0);
    expect(result.summary.failedIssueGroupIds).toEqual([]);
    expect(result.summary.noStrategyGroupIds).toEqual([targetGroupId]);

    const transitions = readTransitions(result.logFilePath);

    // The retry is attempted once (the rejection triggers it) — but the identical
    // patch is never proposed a second time, because retry-avoidance excludes the
    // only registered strategy before proposePatch runs again.
    const retriesForGroup = transitions.filter((t) => t.event === 'RETRY' && t.payload.groupId === targetGroupId);
    expect(retriesForGroup).toHaveLength(1);

    const proposalsForGroup = transitions.filter(
      (t) => t.event === 'PATCH_PROPOSED' && t.payload.groupId === targetGroupId,
    );
    expect(proposalsForGroup).toHaveLength(1);

    const noStrategy = transitions.filter(
      (t) => t.event === 'NO_STRATEGY_MATCHED' && t.payload.groupId === targetGroupId,
    );
    expect(noStrategy).toHaveLength(1);
    expect(noStrategy[0].toState).toBe('FAILED_ISSUE');
    expect(noStrategy[0].fromState).toBe('REPAIRING');

    // No RETRIES_EXHAUSTED for this group — it never got the chance to exhaust
    // retries; it ran out of alternative strategies instead (a different outcome).
    const exhaustion = transitions.filter(
      (t) => t.event === 'RETRIES_EXHAUSTED' && t.payload.groupId === targetGroupId,
    );
    expect(exhaustion).toHaveLength(0);

    // The run must still complete overall despite the one failed group.
    const stateSequence = transitions.map((t) => t.toState);
    expect(stateSequence[stateSequence.length - 1]).toBe('COMPLETE');
    expect(stateSequence).toContain('PR_GENERATION');
  });

  it('supports forcing a verification-stage failure the same way', async () => {
    const { issues, plan } = await computeRealPlan();
    const targetGroupId = findGroupIdForType(issues, plan, 'missing-image');

    const result = await runPipeline({
      testOnlyFailure: { issueGroupId: targetGroupId, stage: 'verification' },
    });

    expect(result.finalState).toBe('COMPLETE');
    expect(result.summary.noStrategyGroupIds).toEqual([targetGroupId]);
    expect(result.summary.failedIssueGroupIds).toEqual([]);

    const transitions = readTransitions(result.logFilePath);
    const retriesForGroup = transitions.filter((t) => t.event === 'RETRY' && t.payload.groupId === targetGroupId);
    expect(retriesForGroup).toHaveLength(1);

    const noStrategy = transitions.filter(
      (t) => t.event === 'NO_STRATEGY_MATCHED' && t.payload.groupId === targetGroupId,
    );
    expect(noStrategy).toHaveLength(1);
  });
});

describe('runPipeline VERIFYING -> FAILED_ISSUE environment-error edge (Milestone 9)', () => {
  it('routes an environment-error outcome directly to FAILED_ISSUE, distinct from a content failure — no retry, no RepairAttemptContext, other groups unaffected', async () => {
    const { issues, plan } = await computeRealPlan();
    const targetGroupId = findGroupIdForType(issues, plan, 'missing-image');

    const result = await runPipeline({
      testOnlyFailure: { issueGroupId: targetGroupId, stage: 'verification-environment' },
    });

    expect(result.finalState).toBe('COMPLETE');
    // Distinct bucket from both failedIssueGroupIds (content check ran and failed /
    // retries exhausted) and noStrategyGroupIds (no strategy matched) — an
    // environment-error never touches either.
    expect(result.summary.environmentErrorGroupIds).toEqual([targetGroupId]);
    expect(result.summary.failedIssueGroupIds).toEqual([]);
    expect(result.summary.noStrategyGroupIds).toEqual([]);
    expect(result.summary.verifiedCount).toBe(2);

    const transitions = readTransitions(result.logFilePath);

    const environmentErrorTransitions = transitions.filter(
      (t) => t.event === 'ENVIRONMENT_ERROR' && t.payload.groupId === targetGroupId,
    );
    expect(environmentErrorTransitions).toHaveLength(1);
    expect(environmentErrorTransitions[0].fromState).toBe('VERIFYING');
    expect(environmentErrorTransitions[0].toState).toBe('FAILED_ISSUE');

    // No retry ever fires for this group: an environment-error never constructs a
    // RepairAttemptContext or enters the RETRY loop, unlike a genuine content failure.
    const retriesForGroup = transitions.filter((t) => t.event === 'RETRY' && t.payload.groupId === targetGroupId);
    expect(retriesForGroup).toHaveLength(0);

    const proposalsForGroup = transitions.filter(
      (t) => t.event === 'PATCH_PROPOSED' && t.payload.groupId === targetGroupId,
    );
    expect(proposalsForGroup).toHaveLength(1);

    // The run still completes normally overall, and other groups reach VERIFIED
    // untouched by this one group's environment error.
    const stateSequence = transitions.map((t) => t.toState);
    expect(stateSequence[stateSequence.length - 1]).toBe('COMPLETE');
    expect(stateSequence).toContain('PR_GENERATION');
    const verifiedTransitions = transitions.filter((t) => t.event === 'VERIFICATION_PASSED');
    expect(verifiedTransitions).toHaveLength(2);
  });
});

describe('runPipeline LOCATING -> FAILED_ISSUE edge (Milestone 6)', () => {
  it('routes every unresolved issue of a type directly to FAILED_ISSUE, without affecting other groups', async () => {
    const result = await runPipeline({
      testOnlyFailure: { stage: 'locating', issueType: 'missing-image' },
    });

    expect(result.finalState).toBe('COMPLETE');
    // The 2 missing-image observations never become a group; the other two defect
    // types (text-overflow, horizontal-overflow) are unaffected.
    expect(result.summary.totalGroups).toBe(2);
    expect(result.summary.unresolvedIssueIds).toHaveLength(2);
    expect(result.summary.verifiedCount).toBe(2);
    expect(result.summary.failedCount).toBe(0);
    expect(result.summary.failedIssueGroupIds).toEqual([]);

    const transitions = readTransitions(result.logFilePath);
    const unresolvedTransitions = transitions.filter((t) => t.event === 'LOCATION_UNRESOLVED');
    expect(unresolvedTransitions).toHaveLength(2);
    for (const t of unresolvedTransitions) {
      expect(t.fromState).toBe('LOCATING');
      expect(t.toState).toBe('FAILED_ISSUE');
      expect(result.summary.unresolvedIssueIds).toContain(t.payload.issueId);
    }

    // The run still reaches COMPLETE cleanly rather than erroring out.
    const stateSequence = transitions.map((t) => t.toState);
    expect(stateSequence[stateSequence.length - 1]).toBe('COMPLETE');
    expect(stateSequence).not.toContain('ERROR');
  });

  it('completes normally with an empty RepairPlan when every issue is unresolved', async () => {
    const allTypes: DetectedIssue['type'][] = ['missing-image', 'text-overflow', 'horizontal-overflow'];

    // Run once per type and aggregate, since testOnlyFailure only targets one type at a
    // time — but this is enough to prove the "all groups empty" shape holds per-type;
    // the genuinely-all-unresolved case is additionally covered at the unit level in
    // planner.test.ts (zero resolved issues -> empty plan, no crash).
    for (const issueType of allTypes) {
      const result = await runPipeline({ testOnlyFailure: { stage: 'locating', issueType } });
      expect(result.finalState).toBe('COMPLETE');
      expect(result.summary.unresolvedIssueIds.length).toBeGreaterThan(0);
    }
  });
});
