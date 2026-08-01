// Provisions a running, patched instance of the application to observe — the only
// place in the Verification engine (and the whole pipeline) that creates a worktree,
// applies a diff, or starts a server. evaluation/ never touches any of this; it only
// ever receives an already-confirmed-running URL.
import type { ChildProcess } from 'node:child_process';
import type { ProposedPatch } from '../../../types/index.js';
import type { ProvisioningResult } from '../types.js';
import { BuildStartFailure } from '../types.js';
import { classifyBuildFailure } from './baselineComparison.js';
import { allocateVerificationPort, verificationBaseUrl } from './ports.js';
import { createWorktreeWithDependencies, startServer, teardown, waitForAppReady } from './serverLifecycle.js';

// Small, bounded budget for TRANSIENT infrastructure issues (a flaky worktree
// operation, a port race, a connection hiccup) — entirely internal to this module,
// structurally invisible to the orchestrator (no RETRY transition fires for these) and
// never touching Repair's own shared retry counter. A genuine build/start failure
// (BuildStartFailure) is never retried blindly — it goes straight to baseline
// classification instead, since retrying the same broken patch would just fail
// identically.
const MAX_TRANSIENT_RETRIES = 2;

/**
 * Attempts to provision a running, patched instance, retrying transient failures up to
 * MAX_TRANSIENT_RETRIES times. On success, returns the confirmed-rendering URL and a
 * cleanup callback the caller MUST invoke (worktree removal + server termination),
 * success or failure — this function itself guarantees teardown of every attempt it
 * makes internally, but the caller owns teardown of the final successful environment
 * once it's done observing it.
 */
export async function provisionEnvironment(patch: ProposedPatch): Promise<ProvisioningResult> {
  let lastTransientDetail = 'unknown transient failure';

  for (let attempt = 1; attempt <= MAX_TRANSIENT_RETRIES + 1; attempt += 1) {
    let worktreeDir: string | undefined;
    let serverProcess: ChildProcess | undefined;

    try {
      worktreeDir = createWorktreeWithDependencies(patch.diff);
      const port = await allocateVerificationPort();
      const baseUrl = verificationBaseUrl(port);
      serverProcess = startServer(worktreeDir, port);
      await waitForAppReady(baseUrl, serverProcess);

      const readyWorktreeDir = worktreeDir;
      const readyServerProcess = serverProcess;
      return {
        kind: 'ready',
        baseUrl,
        cleanup: () => teardown(readyWorktreeDir, readyServerProcess),
      };
    } catch (error) {
      await teardown(worktreeDir, serverProcess);

      if (error instanceof BuildStartFailure) {
        // Not transient — a genuinely broken build/start never gets fixed by retrying
        // the exact same patch again. Classify definitively instead.
        const classification = await classifyBuildFailure(error.message);
        return { kind: 'failed', classification, retriesAttempted: attempt - 1 };
      }

      lastTransientDetail = error instanceof Error ? error.message : String(error);
      if (attempt > MAX_TRANSIENT_RETRIES) {
        return {
          kind: 'failed',
          classification: { classification: 'environment-failure', detail: lastTransientDetail },
          retriesAttempted: attempt,
        };
      }
      // Otherwise: transient, retry-eligible — loop again.
    }
  }

  // Unreachable — the loop above always returns — but keeps this function's return
  // type exhaustive without an unsafe assertion.
  return {
    kind: 'failed',
    classification: { classification: 'environment-failure', detail: lastTransientDetail },
    retriesAttempted: MAX_TRANSIENT_RETRIES + 1,
  };
}
