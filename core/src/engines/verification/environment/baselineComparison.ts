// Triggered lazily, only when a patched build/start has already failed — never
// proactively, so the common (happy) path never pays for a second worktree cycle.
import type { ChildProcess } from 'node:child_process';
import type { BaselineComparisonResult } from '../types.js';
import { VERIFICATION_BASE_URL, VERIFICATION_PORT } from './ports.js';
import { createWorktreeWithDependencies, startServer, teardown, waitForAppReady } from './serverLifecycle.js';

/**
 * Pure decision logic — trivially unit-testable without any real process/filesystem
 * involvement, separated from the real attempt mechanics below so the classification
 * rule itself is directly provable, not merely implied by a passing integration test.
 */
export function classifyFromBaselineOutcome(baselineSucceeded: boolean, patchFailureDetail: string): BaselineComparisonResult {
  if (baselineSucceeded) {
    return {
      classification: 'content-failure',
      detail:
        `The patched build/start failed (${patchFailureDetail}), but a clean baseline checkout from the same ` +
        'commit builds and starts successfully — attributable to the patch.',
    };
  }
  return {
    classification: 'environment-failure',
    detail:
      `Both the patched build/start and a clean baseline checkout from the same commit failed to build/start ` +
      `(original failure: ${patchFailureDetail}) — not attributable to the patch.`,
  };
}

/**
 * Creates a second, separate worktree from the same HEAD with no patch applied and
 * attempts the same build/start sequence. The patched attempt's server/worktree is
 * already torn down by the time this runs (provisionEnvironment tears down before
 * calling this), so reusing the same verification port is safe — the two attempts
 * never run concurrently.
 */
export async function classifyBuildFailure(patchFailureDetail: string): Promise<BaselineComparisonResult> {
  let worktreeDir: string | undefined;
  let serverProcess: ChildProcess | undefined;
  let baselineSucceeded: boolean;

  try {
    worktreeDir = createWorktreeWithDependencies(undefined);
    serverProcess = startServer(worktreeDir, VERIFICATION_PORT);
    await waitForAppReady(VERIFICATION_BASE_URL, serverProcess);
    baselineSucceeded = true;
  } catch {
    baselineSucceeded = false;
  } finally {
    await teardown(worktreeDir, serverProcess);
  }

  return classifyFromBaselineOutcome(baselineSucceeded, patchFailureDetail);
}
