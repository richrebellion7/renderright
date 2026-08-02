import type {
  DetectedIssue,
  IssueGroup,
  LocationResolutionResult,
  RepairAttemptContext,
  RepairPlan,
  RunCapture,
  RunState,
  RunSummary,
  VerifiedRepair,
} from '../types/index.js';
import { RunLogger, type TransitionSubscriber } from './runLogger.js';
import { captureBaseline, type CaptureBaselineOptions } from '../engines/screenshot/index.js';
import { detectIssues } from '../engines/detection/index.js';
import { planRepairs } from '../engines/detection/planner.js';
import { locateAll } from '../engines/codeIntelligence/index.js';
import { proposePatch } from '../engines/repair/index.js';
import { NoConfidentRepairError } from '../engines/repair/types.js';
import { reviewPatch } from '../engines/repair/reviewer.js';
import { verifyPatch } from '../engines/verification/index.js';
import { generateGithubArtifact } from '../engines/github/index.js';
import type { GithubConfigOverrides } from '../engines/github/octokit/githubClient.js';

/**
 * Test-only failure injection, threaded from a Vitest test down into the reviewer or
 * verification stub for a single targeted IssueGroup, or applied by the orchestrator
 * itself to simulate a LOCATING resolution failure for every issue of a given type
 * (real AST resolution against the live Playground never actually fails, so this is
 * the only way to exercise the LOCATING -> FAILED_ISSUE edge deterministically). Never
 * set by the CLI — production runs always leave this undefined.
 *
 * 'verification-environment' (Milestone 9) is unlike 'verification': it never runs real
 * provisioning at all, because there is no safe, fast, deterministic way to make a real
 * git worktree/dev-server sequence genuinely fail in a test. It exists solely to
 * exercise the orchestrator's ENVIRONMENT_ERROR routing itself — that a real
 * environment-error VerificationOutcome goes straight to FAILED_ISSUE without ever
 * constructing a RepairAttemptContext or entering the RETRY loop. The classification
 * logic that decides content-failure vs. environment-failure in the first place
 * (classifyFromBaselineOutcome) is separately unit-tested against real provisioning
 * paths in the verification engine's own test suite.
 */
export interface RunPipelineOptions {
  testOnlyFailure?:
    | { issueGroupId: string; stage: 'reviewer' | 'verification' | 'verification-environment' }
    | { stage: 'locating'; issueType: DetectedIssue['type'] };
  /**
   * v1 productization: when true, PR_GENERATION still runs (the run still reaches
   * COMPLETE, every VerifiedRepair/summary field is fully populated) but
   * generateGithubArtifact is never called — githubOutcome is instead a real, honest
   * { kind: 'no-artifact', reason } stating generation was deferred. Lets the web layer
   * show full analysis results first and trigger GitHub artifact creation later, on an
   * explicit user action (Section 8/17), rather than automatically at the end of every
   * run. The same kind of small, optional, additive option Milestone 6 introduced with
   * testOnlyFailure — not a redesign of this function's control flow.
   */
  stopBeforeGitHub?: boolean;
  /** v1 productization: notified with every transition as it happens, in addition to RunLogger's own file/stdout output — the web layer's live Engineering Timeline (Section 12). */
  onTransition?: TransitionSubscriber;
  /** v1 productization: per-run override of Screenshot's target base URL/route list (Section 3/11) — omitted, behavior is identical to every prior milestone (the fixed Playground URL and its full route list). */
  captureOptions?: CaptureBaselineOptions;
  /** v1 productization: per-run override of GitHub Engine's target owner/repo, derived from a selected local repository's own git remote (Section 8) — omitted, behavior is identical to every prior milestone (fixed environment variables). */
  githubConfigOverrides?: GithubConfigOverrides;
}

/** What a single IssueGroup's journey through REPAIRING/REVIEWING/VERIFYING resolved to. */
type GroupOutcome = 'VERIFIED' | 'FAILED_ISSUE' | 'NO_STRATEGY' | 'ENVIRONMENT_ERROR';

/** Result of running the full pipeline once. */
export interface RunResult {
  finalState: RunState;
  summary: RunSummary;
  logFilePath: string;
  /**
   * v1 productization: every VerifiedRepair constructed this run, exposed so callers
   * besides the orchestrator itself (the web layer) can render per-fix evidence
   * (Mandatory Fix cards, "Explain this Fix") and, when stopBeforeGitHub was set,
   * trigger GitHub artifact generation explicitly later using this same evidence.
   * Always present (never undefined) — empty when no group was verified this run.
   */
  verifiedRepairs: VerifiedRepair[];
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
 * Drives a single already-located IssueGroup through REPAIRING -> REVIEWING ->
 * VERIFYING, retrying REPAIRING (shared counter, max 2 retries) on reviewer rejection
 * or verification failure, and degrading to FAILED_ISSUE once retries are exhausted.
 * LOCATING no longer happens here (Milestone 6) — it's a top-level, single-pass,
 * non-retry-eligible step that runs once for the whole run, before PLANNING; every
 * group this function receives already carries its resolved codeLocation.
 *
 * Milestone 7: Repair can also refuse to produce a patch at all — no registered
 * strategy matched the group's structural shape, or (on a retry) no alternative to the
 * already-tried one exists (D8/D9). That's routed directly to FAILED_ISSUE via a
 * dedicated NO_STRATEGY_MATCHED edge, distinct from RETRIES_EXHAUSTED (a strategy DID
 * produce a patch, but review/verification rejected it every time) — see
 * RunSummary.noStrategyGroupIds vs failedIssueGroupIds.
 *
 * Milestone 9: Verification can also fail for infrastructure reasons unrelated to the
 * patch's content — a clean baseline build/start also fails, so a running instance
 * could never be provisioned to observe. That's routed directly to FAILED_ISSUE via a
 * dedicated ENVIRONMENT_ERROR edge, which — unlike a genuine content-check failure —
 * never constructs a RepairAttemptContext and never touches the RETRY loop below; see
 * RunSummary.environmentErrorGroupIds vs failedIssueGroupIds.
 */
// Exported solely for direct testing of VerifiedRepair construction (Milestone 10) —
// runPipeline is still the only real caller; this is a testability seam, not a change
// in who's responsible for driving a group through REPAIRING/REVIEWING/VERIFYING.
export async function processIssueGroup(
  group: IssueGroup,
  issueType: DetectedIssue['type'] | undefined,
  baselineIssues: DetectedIssue[],
  baselineCaptures: RunCapture[],
  logger: RunLogger,
  incomingState: RunState,
  options: RunPipelineOptions,
): Promise<{ finalState: RunState; outcome: GroupOutcome; verifiedRepair?: VerifiedRepair }> {
  let currentState = incomingState;
  let retriesUsed = 0;
  let attemptContext: RepairAttemptContext | undefined;

  while (true) {
    let patch;
    try {
      patch = await proposePatch(group, attemptContext);
    } catch (error) {
      if (error instanceof NoConfidentRepairError) {
        currentState = transition(logger, currentState, 'FAILED_ISSUE', 'NO_STRATEGY_MATCHED', {
          groupId: group.id,
          reason: error.message,
        });
        return { finalState: currentState, outcome: 'NO_STRATEGY' };
      }
      throw error;
    }

    currentState = transition(logger, currentState, 'REVIEWING', 'PATCH_PROPOSED', {
      groupId: group.id,
      patch,
    });

    const forceReject =
      options.testOnlyFailure?.stage === 'reviewer' && options.testOnlyFailure.issueGroupId === group.id;
    const reviewResult = await reviewPatch(patch, group, { forceReject });

    if (!reviewResult.approved) {
      if (retriesUsed < MAX_RETRIES_PER_GROUP) {
        retriesUsed += 1;
        attemptContext = {
          attemptNumber: retriesUsed + 1,
          previousStrategyId: issueType,
          previousPatchDiff: patch.diff,
          failureReason: 'review-rejected',
          reviewConcerns: reviewResult.concerns,
        };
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

    if (issueType === undefined) {
      throw new Error(
        `Group ${group.id} has no resolvable issue type — every member issue is expected to share one ` +
          'DetectedIssue.type by construction of how groups are formed (see planner.ts).',
      );
    }

    const forceFail =
      options.testOnlyFailure?.stage === 'verification' && options.testOnlyFailure.issueGroupId === group.id;
    const forceEnvironmentError =
      options.testOnlyFailure?.stage === 'verification-environment' &&
      options.testOnlyFailure.issueGroupId === group.id;
    const verificationOutcome = await verifyPatch(patch, group, issueType, baselineIssues, baselineCaptures, {
      forceFail,
      forceEnvironmentError,
    });

    if (verificationOutcome.kind === 'environment-error') {
      // Infrastructure failure, not a content failure: a clean baseline build/start also
      // failed, so this is never attributable to the patch. Routes straight to
      // FAILED_ISSUE — no RepairAttemptContext, no RETRY, Repair's retry mechanism is
      // never touched.
      currentState = transition(logger, currentState, 'FAILED_ISSUE', 'ENVIRONMENT_ERROR', {
        groupId: group.id,
        detail: verificationOutcome.detail,
        retriesAttempted: verificationOutcome.retriesAttempted,
      });
      return { finalState: currentState, outcome: 'ENVIRONMENT_ERROR' };
    }

    const verificationResult = verificationOutcome.result;

    if (verificationResult.passed) {
      currentState = transition(logger, currentState, 'VERIFIED', 'VERIFICATION_PASSED', {
        groupId: group.id,
        verificationResult,
      });
      // Milestone 10: assembled from exactly the four objects already in scope at this
      // transition — nothing re-derived, nothing reinterpreted. GitHub's real entrypoint
      // is the sole consumer; every field here must be traceable in its rendered output.
      const verifiedRepair: VerifiedRepair = {
        group,
        patch,
        review: reviewResult,
        verification: verificationResult,
      };
      return { finalState: currentState, outcome: 'VERIFIED', verifiedRepair };
    }

    if (retriesUsed < MAX_RETRIES_PER_GROUP) {
      retriesUsed += 1;
      attemptContext = {
        attemptNumber: retriesUsed + 1,
        previousStrategyId: issueType,
        previousPatchDiff: patch.diff,
        failureReason: 'verification-failed',
        verificationExplanation: verificationResult.explanation,
      };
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

/**
 * Builds every RunSummary field except githubOutcome — that field doesn't exist yet at
 * this point (Milestone 10): the GitHub engine's real entrypoint needs this very summary
 * as one of its own inputs, so the summary is necessarily assembled in two steps. See
 * runPipeline's PR_GENERATION handling below for where githubOutcome is added.
 */
function buildSummary(
  totalIssuesDetected: number,
  plan: RepairPlan,
  groupOutcomes: Map<string, GroupOutcome>,
  unresolvedIssueIds: string[],
): Omit<RunSummary, 'githubOutcome'> {
  const outcomes = [...groupOutcomes.values()];
  const verifiedCount = outcomes.filter((o) => o === 'VERIFIED').length;
  const failedCount = outcomes.filter((o) => o === 'FAILED_ISSUE').length;
  const failedIssueGroupIds = [...groupOutcomes.entries()]
    .filter(([, outcome]) => outcome === 'FAILED_ISSUE')
    .map(([groupId]) => groupId);
  const noStrategyGroupIds = [...groupOutcomes.entries()]
    .filter(([, outcome]) => outcome === 'NO_STRATEGY')
    .map(([groupId]) => groupId);
  const environmentErrorGroupIds = [...groupOutcomes.entries()]
    .filter(([, outcome]) => outcome === 'ENVIRONMENT_ERROR')
    .map(([groupId]) => groupId);

  return {
    totalIssuesDetected,
    totalGroups: plan.groups.length,
    repairedCount: verifiedCount,
    verifiedCount,
    failedCount,
    failedIssueGroupIds,
    unresolvedIssueIds,
    noStrategyGroupIds,
    environmentErrorGroupIds,
  };
}

/**
 * Runs the full RenderRight pipeline end-to-end: INITIALIZING -> CAPTURING_BASELINE ->
 * DETECTING -> LOCATING (batch, single-pass, non-retry-eligible) -> PLANNING -> (per
 * group: REPAIRING -> REVIEWING -> VERIFYING -> VERIFIED | FAILED_ISSUE) ->
 * PR_GENERATION -> COMPLETE, or ERROR if any step throws unexpectedly. Always
 * terminates at COMPLETE or ERROR — never hangs, never loops indefinitely.
 *
 * Milestone 6: LOCATING moved from a per-group, post-Planning step to a top-level,
 * pre-Planning batch step, because Planning's grouping algorithm needs every issue's
 * resolved location before it can group anything. An issue LOCATING can't resolve
 * transitions directly to FAILED_ISSUE (recorded in RunSummary.unresolvedIssueIds) and
 * never becomes part of any IssueGroup — this doesn't block any other issue or group,
 * and a run where every issue is unresolved still completes normally with an empty
 * RepairPlan.
 */
export async function runPipeline(options: RunPipelineOptions = {}): Promise<RunResult> {
  const logger = new RunLogger();
  if (options.onTransition) {
    logger.subscribe(options.onTransition);
  }
  let currentState: RunState = 'INITIALIZING';

  try {
    currentState = transition(logger, currentState, 'CAPTURING_BASELINE', 'RUN_START', {});
    const captures = await captureBaseline(options.captureOptions);

    // v1 productization: the full captures/issues arrays are logged here (not just their
    // counts) so the web layer's Live Preview panel can render real screenshots and real
    // detector bounding boxes — the same "log the real evidence object, not a summary of
    // it" pattern this function already applies everywhere else (e.g. PATCH_PROPOSED
    // logs the full patch, VERIFICATION_PASSED the full verificationResult).
    currentState = transition(logger, currentState, 'DETECTING', 'CAPTURE_COMPLETE', {
      captureCount: captures.length,
      captures,
    });
    const issues = await detectIssues(captures);

    currentState = transition(logger, currentState, 'LOCATING', 'DETECTION_COMPLETE', {
      issueCount: issues.length,
      issues,
    });
    const issuesById = new Map(issues.map((issue) => [issue.id, issue]));
    const rawLocationResults = await locateAll(issues, captures);
    // Test-only: force every issue of a given type to a simulated LOCATING failure.
    // Real AST resolution against the live Playground never actually fails, so this is
    // the only way to deterministically exercise the LOCATING -> FAILED_ISSUE edge.
    const locationResults: LocationResolutionResult[] = rawLocationResults.map((result) => {
      if (
        options.testOnlyFailure?.stage === 'locating' &&
        issuesById.get(result.issueId)?.type === options.testOnlyFailure.issueType
      ) {
        return {
          issueId: result.issueId,
          status: 'unresolved',
          reason: `Simulated LOCATING failure (test-only injection) for issue type "${options.testOnlyFailure.issueType}".`,
        };
      }
      return result;
    });

    const unresolvedIssueIds: string[] = [];
    const resolvedResults: Extract<LocationResolutionResult, { status: 'resolved' }>[] = [];
    for (const result of locationResults) {
      if (result.status === 'unresolved') {
        // Independent per-issue edge, fired directly off LOCATING — an unresolved issue
        // never becomes part of any IssueGroup and never blocks any other issue.
        transition(logger, 'LOCATING', 'FAILED_ISSUE', 'LOCATION_UNRESOLVED', {
          issueId: result.issueId,
          reason: result.reason,
        });
        unresolvedIssueIds.push(result.issueId);
      } else {
        resolvedResults.push(result);
      }
    }

    currentState = transition(logger, currentState, 'PLANNING', 'LOCATING_COMPLETE', {
      resolvedCount: resolvedResults.length,
      unresolvedCount: unresolvedIssueIds.length,
    });
    const plan = await planRepairs(issues, resolvedResults);

    // The plan's groups/conflicts/rationale aren't consumed by anything downstream yet
    // (informational/audit output for now), but must still be logged rather than
    // silently discarded.
    currentState = transition(logger, currentState, 'PLANNING', 'PLAN_COMPLETE', {
      groupCount: plan.groups.length,
      repairOrder: plan.repairOrder,
      conflicts: plan.conflicts,
      rationale: plan.rationale,
    });

    const groupOutcomes = new Map<string, GroupOutcome>();
    const verifiedRepairs: VerifiedRepair[] = [];

    for (const groupId of plan.repairOrder) {
      const group = plan.groups.find((g) => g.id === groupId);
      if (!group) {
        throw new Error(`RepairPlan.repairOrder references unknown group id: ${groupId}`);
      }

      // Every member issue of a group is expected to share one DetectedIssue.type in
      // practice (grouping is by resolved-location equality, but Detection's
      // detectors and Code Intelligence's resolvers are both type-specific, so
      // different types never structurally resolve to the same location for the known
      // real defects) — used only to populate RepairAttemptContext.previousStrategyId
      // on a retry (D10), not to drive any dispatch decision itself.
      const issueType = issuesById.get(group.issueIds[0])?.type;

      currentState = transition(logger, currentState, 'REPAIRING', 'GROUP_START', { groupId: group.id });
      const result = await processIssueGroup(group, issueType, issues, captures, logger, currentState, options);
      currentState = result.finalState;
      groupOutcomes.set(group.id, result.outcome);
      if (result.verifiedRepair) {
        verifiedRepairs.push(result.verifiedRepair);
      }
    }

    currentState = transition(logger, currentState, 'PR_GENERATION', 'ALL_GROUPS_PROCESSED', {
      groupOutcomes: Object.fromEntries(groupOutcomes),
    });
    // githubOutcome doesn't exist until generateGithubArtifact returns, and that call
    // itself needs this very summary as an input — assembled in two steps (Milestone 10).
    const summaryWithoutGithubOutcome = buildSummary(issues.length, plan, groupOutcomes, unresolvedIssueIds);
    // v1 productization: stopBeforeGitHub defers the real call entirely — the run still
    // reaches COMPLETE with every other field fully populated, but githubOutcome
    // honestly reports deferral rather than fabricating or omitting an outcome. The web
    // layer calls generateGithubArtifact itself later, using this same RunResult's
    // verifiedRepairs, on an explicit user action (Section 8/17 of the v1 handoff).
    const githubOutcome = options.stopBeforeGitHub
      ? {
          kind: 'no-artifact' as const,
          reason: 'GitHub artifact generation was deferred (stopBeforeGitHub) — trigger it explicitly when ready.',
        }
      : await generateGithubArtifact(verifiedRepairs, summaryWithoutGithubOutcome, options.githubConfigOverrides);

    currentState = transition(logger, currentState, 'COMPLETE', 'PR_GENERATION_COMPLETE', { githubOutcome });

    return {
      finalState: currentState,
      summary: { ...summaryWithoutGithubOutcome, githubOutcome },
      logFilePath: logger.getLogFilePath(),
      verifiedRepairs,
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
        unresolvedIssueIds: [],
        noStrategyGroupIds: [],
        environmentErrorGroupIds: [],
        githubOutcome: {
          kind: 'no-artifact',
          reason: 'The run terminated with an unexpected error before GitHub artifact generation was reached.',
        },
      },
      logFilePath: logger.getLogFilePath(),
      verifiedRepairs: [],
    };
  }
}
