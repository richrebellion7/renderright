// Real Repair engine (Milestone 7): hybrid by design — deterministic-complete for the
// 3 known real defects, AI-assisted fallback designed as a real, testable seam (D2) but
// not wired to an actual model this milestone. Registry-driven, no per-type
// conditional branching here — same discipline as Detection's Detectors and Code
// Intelligence's Resolvers; every strategy owns its own AST transform and structural
// precondition check.
import type { IssueGroup, ProposedPatch, RepairAttemptContext } from '../../types/index.js';
import { strategyRegistry } from './strategyRegistry.js';
import { NoConfidentRepairError } from './types.js';

/**
 * Proposes a code patch for an IssueGroup. On a retry (attemptContext present), never
 * blindly re-invokes the strategy identified by previousStrategyId — retrying a
 * genuinely deterministic transform would reproduce the identical patch and fail
 * identically (D9). Instead looks for any OTHER registered strategy (in precedence
 * order, D7) that structurally matches the group; if none exists — on a first attempt
 * with no matching strategy at all, or on a retry with no alternative — throws
 * NoConfidentRepairError (D8), a distinct, recognizable outcome the orchestrator routes
 * to FAILED_ISSUE via the REPAIRING -> FAILED_ISSUE edge, never blindly retried.
 */
export async function proposePatch(group: IssueGroup, attemptContext?: RepairAttemptContext): Promise<ProposedPatch> {
  const excludedStrategyId = attemptContext?.previousStrategyId;

  const strategy = strategyRegistry.find(
    (candidate) => candidate.issueType !== excludedStrategyId && candidate.matches(group),
  );

  if (!strategy) {
    const reason = attemptContext
      ? `No alternative repair strategy is registered for group "${group.id}" once "${excludedStrategyId}" is ` +
        `excluded after a ${attemptContext.failureReason} on attempt ${attemptContext.attemptNumber} — a ` +
        'deterministic strategy is never blindly retried.'
      : `No registered repair strategy's structural precondition matched group "${group.id}".`;
    throw new NoConfidentRepairError(reason);
  }

  return strategy.generate(group);
}
