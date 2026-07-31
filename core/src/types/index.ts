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
  /** The raw `src` attribute value, for <img> elements only (Milestone 5: lets Code
   * Intelligence find the exact source-code literal, e.g. in products.ts, without
   * re-deriving it from the resolved absolute URL the browser reports via `.src`). */
  src?: string;
  /** Full text content, for <h3> elements only (Milestone 5, added alongside `src` for
   * symmetry; not yet consumed by any resolver since ProductCard.tsx has exactly one
   * <h3>, needing no per-product disambiguation — kept for future use). */
  textContent?: string;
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
 * One specific location in source code relevant to an issue's root cause. An issue's
 * root cause is rarely a single line: a missing-image defect is caused by a data value
 * (the literal src string in products.ts) rendered by a template (the <img> in
 * ProductCard.tsx) — both are worth surfacing, so CodeLocation.references holds one or
 * more of these rather than a single file/line pair.
 */
export interface SourceReference {
  /** Whether this reference is the JSX/markup that renders the defect ('template') or
   * the data value that feeds it ('data') — e.g. products.ts vs. ProductCard.tsx for a
   * missing-image defect. Lets a human (or Repair) tell "where it renders" apart from
   * "where the broken value comes from" at a glance. */
  role: 'template' | 'data';
  filePath: string;
  lineRange: [number, number];
  /** Human-readable explanation of what this specific reference is and why it's relevant. */
  description: string;
  /** Static Tailwind classes found on the referenced element, if any — omitted for
   * 'data' references, which aren't JSX elements and have no classes to report. */
  matchedClassNames?: string[];
}

/**
 * One entry in a component render path: which component, and which file defines it.
 * See ComponentHierarchyEntry[][] on CodeLocation for why paths are grouped this way.
 */
export interface ComponentHierarchyEntry {
  componentName: string;
  filePath: string;
}

/**
 * Where in the codebase an IssueGroup's root cause lives. Produced by the
 * CodeIntelligence engine during LOCATING; consumed by the Repair engine.
 */
export interface CodeLocation {
  /** The DetectedIssue this CodeLocation was resolved for. */
  issueId: string;
  /** The component whose source most directly renders the defective element. */
  componentName: string;
  /** Every source-code location relevant to the root cause — see SourceReference. */
  references: SourceReference[];
  /**
   * Every distinct render path from a page-level entry point down to componentName, as
   * an array of arrays: a component reached via more than one parent (e.g. FeatureBadges,
   * rendered inside Navbar, which is itself rendered by both the Home and Products pages)
   * has multiple independent paths, and collapsing them into one would misrepresent the
   * component as having a single fixed place in the render tree when it doesn't. Each
   * inner array is one path, ordered from the entry point to componentName inclusive.
   */
  componentHierarchy: ComponentHierarchyEntry[][];
  confidence: number;
  resolutionMethod: 'ast' | 'fallback-lookup';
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
