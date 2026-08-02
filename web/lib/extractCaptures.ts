import type { RunCapture, TransitionLogEntry } from './types';

/** The real baseline RunCapture[] already produced by Screenshot Engine this run — read directly from the CAPTURE_COMPLETE transition's own payload (Milestone-orchestrator enrichment), never recaptured. */
export function extractBaselineCaptures(transitions: readonly TransitionLogEntry[]): RunCapture[] {
  const captureEvent = transitions.find((entry) => entry.event === 'CAPTURE_COMPLETE');
  const payload = captureEvent?.payload as { captures?: RunCapture[] } | undefined;
  return payload?.captures ?? [];
}
