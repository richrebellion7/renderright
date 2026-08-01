// Engine-internal shapes for the Verification engine. Not part of the shared type
// contracts (core/src/types/index.ts) — nothing outside verification/ needs these.
import type { VerificationResult } from '../../types/index.js';

/**
 * The final outcome of attempting to verify one IssueGroup (Milestone 9). Only ever
 * 'content-result' when a real content check actually ran; 'environment-error' when a
 * running, patched instance could never be provisioned for infrastructure reasons — a
 * clean baseline checkout also failed to build/start, so the failure isn't
 * attributable to the patch. The orchestrator branches on this discriminant: a
 * content-result routes through the existing REPAIRING/FAILED_ISSUE retry logic
 * exactly as before; an environment-error routes directly to FAILED_ISSUE and never
 * constructs a RepairAttemptContext.
 */
export type VerificationOutcome =
  | { kind: 'content-result'; result: VerificationResult }
  | { kind: 'environment-error'; detail: string; retriesAttempted: number };

/**
 * The verdict of comparing a patched build/start attempt against a clean baseline
 * attempt from the same commit, triggered only when the patched attempt fails.
 */
export type BaselineComparisonResult =
  | { classification: 'content-failure'; detail: string }
  | { classification: 'environment-failure'; detail: string };

/**
 * The result of provisioning a running, patched instance of the application to
 * observe. 'ready' carries the confirmed-rendering URL and a teardown callback that
 * must always be invoked (worktree removal + server termination), success or failure.
 * 'failed' carries the already-classified reason a running instance could never be
 * produced — evaluation is never attempted in this case.
 */
export type ProvisioningResult =
  | { kind: 'ready'; baseUrl: string; cleanup: () => Promise<void> }
  | { kind: 'failed'; classification: BaselineComparisonResult; retriesAttempted: number };

/**
 * Thrown by server-lifecycle mechanics specifically when a provisioned server never
 * reaches a genuinely rendering state (process exits early, readiness times out, or a
 * real browser navigation reports a page error / empty root) — distinct from a plain
 * thrown Error, which represents a transient infrastructure failure (a flaky worktree
 * operation, a port race) eligible for provisionEnvironment's small internal retry
 * budget. A BuildStartFailure is never retried blindly; it always routes to baseline
 * comparison for classification.
 */
export class BuildStartFailure extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = 'BuildStartFailure';
  }
}
