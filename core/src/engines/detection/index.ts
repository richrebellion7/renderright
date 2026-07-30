// Real Detection engine (Milestone 4): 100% deterministic geometry-based detection —
// no LLM calls, no vision model, no network I/O, no non-deterministic functions
// anywhere in this engine. Same exported name/signature the orchestrator has called
// since Milestone 2.
import type { DetectedIssue, RunCapture } from '../../types/index.js';
import { detectorRegistry } from './detectorRegistry.js';

/**
 * Runs every registered Detector against every capture and flattens the results. No
 * per-type conditional branching here — each Detector owns its own matching logic, so
 * this function stays generic regardless of how many detectors exist.
 */
export async function detectIssues(captures: RunCapture[]): Promise<DetectedIssue[]> {
  const issues: DetectedIssue[] = [];

  for (const capture of captures) {
    for (const detector of detectorRegistry) {
      issues.push(...detector.detect(capture));
    }
  }

  return issues;
}
