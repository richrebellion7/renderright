// Engine-internal shapes for the Repair engine. Not part of the shared type contracts
// (core/src/types/index.ts) — nothing outside repair/ needs these.
import type { DetectedIssue, IssueGroup, ProposedPatch } from '../../types/index.js';

/**
 * A single, self-contained deterministic repair rule for exactly one DetectedIssue
 * type. Mirrors Detection's Detector and Code Intelligence's Resolver interfaces —
 * same registry-plus-generic-aggregator discipline.
 */
export interface RepairStrategy {
  issueType: DetectedIssue['type'];
  /**
   * A real structural precondition check, not a rubber stamp against issueType alone —
   * a future issue of the same type but a different structural shape (e.g. missing the
   * expected editTarget reference, or pointing at an unexpected file) must correctly
   * fail to match rather than being force-fit.
   */
  matches(group: IssueGroup): boolean;
  generate(group: IssueGroup): ProposedPatch;
}

/**
 * Thrown when Repair cannot confidently produce a patch — either no registered
 * strategy's matches() returned true for a group's structural shape (first attempt),
 * or retry-avoidance (D9) excluded the only strategy that previously matched and no
 * alternative exists. A distinct, recognizable type the orchestrator explicitly
 * catches and routes to the new REPAIRING -> FAILED_ISSUE edge (D8) — never allowed to
 * bubble up as an indistinguishable generic error.
 */
export class NoConfidentRepairError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'NoConfidentRepairError';
  }
}
