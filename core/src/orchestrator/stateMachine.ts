import type { DetectedIssue, IssueGroup, RepairPlan, RunCapture, RunState, RunSummary } from '../types/index.js';
import { RunLogger } from './runLogger.js';
import { captureBaseline } from '../engines/screenshot/index.js';
import { detectIssues } from '../engines/detection/index.js';
import { planRepairs } from '../engines/detection/planner.js';
import { locateCode } from '../engines/codeIntelligence/index.js';
import { proposePatch } from '../engines/repair/index.js';
import { reviewPatch } from '../engines/repair/reviewer.js';
import { verifyPatch } from '../engines/verification/index.js';
import { generatePr } from '../engines/github/index.js';

/**
 * Test-only failure injection, threaded from a Vitest test down into the reviewer
 * or verification stub for a single targeted IssueGroup. Never set by the CLI —
 * production runs always leave this undefined.
 */
export interface RunPipelineOptions {
  testOnlyFailure?: {
    issueGroupId: string;
    stage: 'reviewer' | 'verification';
  };
}

/** What a single IssueGroup's journey through REPAIRING/REVIEWING/VERIFYING resolved to. */
type GroupOutcome = 'VERIFIED' | 'FAILED_ISSUE';

/** Result of running the full pipeline once. */
export interface RunResult {
  finalState: RunState;
  summary: RunSummary;
  logFilePath: string;
}

const MAX_RETRIES_PER_GROUP = 2;

/** Logs a transition and returns the new state, so call sites can chain `currentState = transition(...)`. */
function transition(
  logger: RunLogger,
  fromState: RunState,
  toState: RunState,
  event: string,
  payload: unknown,
): RunState {
  logger.logTransition(fromState, toState, event, payload);
  return toState;
}

/**
 * Drives a single IssueGroup through LOCATING -> REPAIRING -> REVIEWING -> VERIFYING,
 * retrying REPAIRING (shared counter, max 2 retries) on reviewer rejection or
 * verification failure, and degrading to FAILED_ISSUE once retries are exhausted.
 */
async function processIssueGroup(
  group: IssueGroup,
  allIssues: DetectedIssue[],
  captures: RunCapture[],
  logger: RunLogger,
  incomingState: RunState,
  options: RunPipelineOptions,
): Promise<{ finalState: RunState; outcome: GroupOutcome }> {
  let currentState = incomingState;
  const codeLocation = await locateCode(group, allIssues, captures);
  currentState = transition(logger, currentState, 'REPAIRING', 'LOCATE_COMPLETE', {
    groupId: group.id,
    codeLocation,
  });

  let retriesUsed = 0;
  let revisionInstruction: string | undefined;

  while (true) {
    const patch = await proposePatch(group, codeLocation, revisionInstruction);
    currentState = transition(logger, currentState, 'REVIEWING', 'PATCH_PROPOSED', {
      groupId: group.id,
      patch,
    });

    const forceReject =
      options.testOnlyFailure?.issueGroupId === group.id && options.testOnlyFailure.stage === 'reviewer';
    const reviewResult = await reviewPatch(patch, group, { forceReject });

    if (!reviewResult.approved) {
      if (retriesUsed < MAX_RETRIES_PER_GROUP) {
        retriesUsed += 1;
        revisionInstruction = reviewResult.revisionInstruction;
        currentState = transition(logger, currentState, 'REPAIRING', 'RETRY', {
          groupId: group.id,
          reason: 'review-rejected',
          retriesUsed,
          concerns: reviewResult.concerns,
        });
        continue;
      }
      currentState = transition(logger, currentState, 'FAILED_ISSUE', 'RETRIES_EXHAUSTED', {
        groupId: group.id,
        reason: 'review-rejected',
        retriesUsed,
      });
      return { finalState: currentState, outcome: 'FAILED_ISSUE' };
    }

    currentState = transition(logger, currentState, 'VERIFYING', 'REVIEW_APPROVED', { groupId: group.id });

    const forceFail =
      options.testOnlyFailure?.issueGroupId === group.id && options.testOnlyFailure.stage === 'verification';
    const verificationResult = await verifyPatch(patch, group, { forceFail });

    if (verificationResult.passed) {
      currentState = transition(logger, currentState, 'VERIFIED', 'VERIFICATION_PASSED', {
        groupId: group.id,
        verificationResult,
      });
      return { finalState: currentState, outcome: 'VERIFIED' };
    }

    if (retriesUsed < MAX_RETRIES_PER_GROUP) {
      retriesUsed += 1;
      revisionInstruction = `Verification failed: ${verificationResult.explanation}`;
      currentState = transition(logger, currentState, 'REPAIRING', 'RETRY', {
        groupId: group.id,
        reason: 'verification-failed',
        retriesUsed,
        verificationResult,
      });
      continue;
    }

    currentState = transition(logger, currentState, 'FAILED_ISSUE', 'RETRIES_EXHAUSTED', {
      groupId: group.id,
      reason: 'verification-failed',
      retriesUsed,
    });
    return { finalState: currentState, outcome: 'FAILED_ISSUE' };
  }
}

function buildSummary(
  issues: DetectedIssue[],
  plan: RepairPlan,
  groupOutcomes: Map<string, GroupOutcome>,
  prResult: RunSummary['prResult'],
): RunSummary {
  const outcomes = [...groupOutcomes.values()];
  const verifiedCount = outcomes.filter((o) => o === 'VERIFIED').length;
  const failedCount = outcomes.filter((o) => o === 'FAILED_ISSUE').length;
  const failedIssueGroupIds = [...groupOutcomes.entries()]
    .filter(([, outcome]) => outcome === 'FAILED_ISSUE')
    .map(([groupId]) => groupId);

  return {
    totalIssuesDetected: issues.length,
    totalGroups: plan.groups.length,
    repairedCount: verifiedCount,
    verifiedCount,
    failedCount,
    failedIssueGroupIds,
    prResult,
  };
}

/**
 * Runs the full RenderRight pipeline end-to-end against stub engines:
 * INITIALIZING -> CAPTURING_BASELINE -> DETECTING -> PLANNING -> (per group:
 * LOCATING -> REPAIRING -> REVIEWING -> VERIFYING -> VERIFIED | FAILED_ISSUE) ->
 * PR_GENERATION -> COMPLETE, or ERROR if any step throws unexpectedly. Always
 * terminates at COMPLETE or ERROR — never hangs, never loops indefinitely.
 */
export async function runPipeline(options: RunPipelineOptions = {}): Promise<RunResult> {
  const logger = new RunLogger();
  let currentState: RunState = 'INITIALIZING';

  try {
    currentState = transition(logger, currentState, 'CAPTURING_BASELINE', 'RUN_START', {});
    const captures = await captureBaseline();

    currentState = transition(logger, currentState, 'DETECTING', 'CAPTURE_COMPLETE', {
      captureCount: captures.length,
    });
    const issues = await detectIssues(captures);

    currentState = transition(logger, currentState, 'PLANNING', 'DETECTION_COMPLETE', {
      issueCount: issues.length,
    });
    const plan = await planRepairs(issues);

    const groupOutcomes = new Map<string, GroupOutcome>();

    for (const groupId of plan.repairOrder) {
      const group = plan.groups.find((g) => g.id === groupId);
      if (!group) {
        throw new Error(`RepairPlan.repairOrder references unknown group id: ${groupId}`);
      }

      currentState = transition(logger, currentState, 'LOCATING', 'GROUP_START', { groupId: group.id });
      const result = await processIssueGroup(group, issues, captures, logger, currentState, options);
      currentState = result.finalState;
      groupOutcomes.set(group.id, result.outcome);
    }

    currentState = transition(logger, currentState, 'PR_GENERATION', 'ALL_GROUPS_PROCESSED', {
      groupOutcomes: Object.fromEntries(groupOutcomes),
    });
    const prResult = await generatePr();

    currentState = transition(logger, currentState, 'COMPLETE', 'PR_GENERATION_COMPLETE', { prResult });

    return {
      finalState: currentState,
      summary: buildSummary(issues, plan, groupOutcomes, prResult),
      logFilePath: logger.getLogFilePath(),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.logTransition(currentState, 'ERROR', 'UNEXPECTED_ERROR', { message });
    return {
      finalState: 'ERROR',
      summary: {
        totalIssuesDetected: 0,
        totalGroups: 0,
        repairedCount: 0,
        verifiedCount: 0,
        failedCount: 0,
        failedIssueGroupIds: [],
        prResult: null,
      },
      logFilePath: logger.getLogFilePath(),
    };
  }
}
