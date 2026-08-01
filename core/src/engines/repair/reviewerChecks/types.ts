// Engine-internal shapes for the Reviewer's check registry. Not part of the shared
// type contracts (core/src/types/index.ts) — nothing outside reviewerChecks/ needs
// these.
import type { IssueGroup, ProposedPatch, ReviewFinding } from '../../../types/index.js';

/**
 * A single, generic structural consistency check run against every deterministic
 * patch, regardless of issue type (D2) — unlike Detection's Detectors, Code
 * Intelligence's Resolvers, or Repair's RepairStrategys, these checks don't vary by
 * defect type, so there is deliberately no per-type registry here.
 */
export interface ReviewCheck {
  checkName: string;
  run(group: IssueGroup, patch: ProposedPatch): ReviewFinding;
}
