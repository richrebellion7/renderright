import type { DetectedIssue, RunCapture } from '../../types/index.js';

/**
 * A single, self-contained geometry-based detection rule for exactly one DetectedIssue
 * type. Local to the Detection engine — not part of the shared type contracts, since
 * nothing outside detection/ needs to know detectors exist as a concept.
 */
export interface Detector {
  type: DetectedIssue['type'];
  detect(capture: RunCapture): DetectedIssue[];
}
