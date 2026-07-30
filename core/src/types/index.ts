/**
 * Shared type contracts exchanged between every RenderRight engine and the orchestrator.
 * Every engine in this milestone is a stub, but the shapes defined here are the real
 * contracts later milestones implement against — only the producing logic changes.
 */

/**
 * Per-element geometry snapshot captured alongside a screenshot. Produced by the
 * Screenshot engine during CAPTURING_BASELINE; consumed by the Detection engine to
 * find geometry-only defects (overflow, image-load failure) without vision calls.
 */
export interface ElementGeometry {
  selector: string;
  boundingRect: {
    x: number;
    y: number;
    width: number;
    height: number;
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  scrollWidth: number;
  clientWidth: number;
  naturalWidth: number | null;
  naturalHeight: number | null;
  computedStyle: {
    flexWrap: string;
    overflow: string;
  };
}

/**
 * A single route+viewport capture: the screenshot file plus every element's geometry.
 * Produced by the Screenshot engine; consumed by the Detection engine.
 */
export interface RunCapture {
  route: string;
  viewport: 'mobile' | 'desktop';
  screenshotPath: string;
  elements: ElementGeometry[];
}

/**
 * A single confirmed visual defect as observed in one route+viewport capture — not a
 * deduplicated logical defect. The same underlying defect commonly produces multiple
 * DetectedIssues (e.g. the same overflowing element observed at both mobile and
 * desktop, or on multiple routes); correlating those into one logical defect is the
 * Planner's job (see IssueGroup), not Detection's — Detection has no code-level or
 * semantic basis for deciding two observations share a root cause, only geometry.
 * Produced by the Detection engine (geometry analysis, optionally corroborated by a
 * vision pass); consumed by the Planner to form IssueGroups and by
 * CodeIntelligence/Repair to locate and fix the underlying code.
 */
export interface DetectedIssue {
  id: string;
  type: 'missing-image' | 'text-overflow' | 'horizontal-overflow';
  route: string;
  viewport: string;
  elementSelector: string;
  geometryEvidence: object;
  visionConfirmation?: object;
  confidence: number;
}

/**
 * A multimodal read of a capture's spatial layout. Produced by the Detection engine's
 * vision/planning pass; consumed by the Planner when grouping issues that share a
 * root cause (e.g. several overlapping elements caused by one missing flex-wrap).
 */
export interface LayoutUnderstanding {
  summary: string;
  spatialRelationships: object[];
}

/**
 * One or more DetectedIssues believed to share a single underlying root cause.
 * Produced by the Planner; consumed by the orchestrator to drive the per-group
 * LOCATING -> REPAIRING -> REVIEWING -> VERIFYING loop.
 */
export interface IssueGroup {
  id: string;
  issueIds: string[];
  hypothesizedRootCause: string;
}

/**
 * The Planner's full output: how issues are grouped, the order groups should be
 * repaired in, and the reasoning behind both. Produced by the Planner; consumed by
 * the orchestrator's PLANNING -> LOCATING transition.
 */
export interface RepairPlan {
  groups: IssueGroup[];
  repairOrder: string[];
  rationale: string;
}

/**
 * Where in the codebase an IssueGroup's root cause lives. Produced by the
 * CodeIntelligence engine during LOCATING; consumed by the Repair engine.
 */
export interface CodeLocation {
  filePath: string;
  lineRange: [number, number];
  matchedClassNames: string[];
  confidence: number;
  resolutionMethod: 'ripgrep' | 'fallback-lookup';
}

/**
 * A candidate code change for an IssueGroup. Produced by the Repair engine during
 * REPAIRING; consumed by the Reviewer (REVIEWING) and, once approved, by Verification.
 */
export interface ProposedPatch {
  diff: string;
  targetFile: string;
  explanation: string;
  rootCauseFlag: boolean;
}

/**
 * The Reviewer's verdict on a ProposedPatch. Produced during REVIEWING; consumed by
 * the orchestrator to decide whether to advance to VERIFYING or retry REPAIRING with
 * revisionInstruction as feedback.
 */
export interface ReviewResult {
  approved: boolean;
  concerns: string[];
  revisionInstruction?: string;
}

/**
 * The outcome of comparing before/after screenshots for a repaired IssueGroup.
 * Produced by the Verification engine during VERIFYING; consumed by the orchestrator
 * to decide whether the group is VERIFIED or should retry REPAIRING / degrade to
 * FAILED_ISSUE.
 */
export interface VerificationResult {
  passed: boolean;
  pixelDiffScore: number;
  beforeScreenshot: string;
  afterScreenshot: string;
  explanation: string;
}

/**
 * The fixture PR result returned by the PR_GENERATION stub. Produced by the GitHub
 * engine; consumed by the orchestrator to populate RunSummary.prResult. Carries no
 * real GitHub API footprint in this milestone.
 */
export interface PrResult {
  prUrl: string;
  branchName: string;
  commitShas: string[];
}

/**
 * Every state the orchestrator's state machine can occupy. Consumed by the
 * orchestrator and by runLogger to label each transition.
 */
export type RunState =
  | 'INITIALIZING'
  | 'CAPTURING_BASELINE'
  | 'DETECTING'
  | 'PLANNING'
  | 'LOCATING'
  | 'REPAIRING'
  | 'REVIEWING'
  | 'VERIFYING'
  | 'VERIFIED'
  | 'FAILED_ISSUE'
  | 'PR_GENERATION'
  | 'COMPLETE'
  | 'ERROR';

/**
 * The final report the CLI prints once a run reaches COMPLETE or ERROR. Produced by
 * the orchestrator as it tallies per-group outcomes across the run.
 */
export interface RunSummary {
  totalIssuesDetected: number;
  totalGroups: number;
  repairedCount: number;
  verifiedCount: number;
  failedCount: number;
  failedIssueGroupIds: string[];
  prResult: PrResult | null;
}
