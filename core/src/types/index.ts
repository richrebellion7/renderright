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
 * One or more DetectedIssues believed to share a single underlying root cause, plus the
 * one CodeLocation they all resolved to. Produced by the Planner; consumed by the
 * orchestrator to drive the per-group REPAIRING -> REVIEWING -> VERIFYING loop.
 * Fully self-contained (Milestone 6): Repair can act on a group without consulting
 * anything else, and never needs to know an underlying observation existed. Immutable
 * once produced, to protect the audit trail of why a group was formed — retry
 * bookkeeping lives in orchestrator-owned, mutable, per-group execution state, never
 * on the group itself.
 */
export interface IssueGroup {
  readonly id: string;
  readonly issueIds: readonly string[];
  /** Every member issue resolved to this single location, by construction of how
   * groups are formed (see planner.ts) — not an array, since a group is exactly the
   * set of issues sharing one CodeLocation. */
  readonly codeLocation: CodeLocation;
  readonly hypothesizedRootCause: string;
  readonly observationSummary: {
    readonly affectedRoutes: readonly string[];
    readonly affectedViewports: readonly string[];
    readonly observationCount: number;
  };
}

/**
 * A warning that two IssueGroups' groupingKey references touch the same file with
 * overlapping line ranges (Milestone 6). Detection and reporting only — Planning does
 * not attempt to merge, reorder around, or otherwise resolve conflicts automatically;
 * conflicted groups still proceed independently through repairOrder.
 */
export interface ConflictWarning {
  groupIds: [string, string];
  filePath: string;
  description: string;
}

/**
 * The Planner's full output: how issues are grouped, the order groups should be
 * repaired in, the reasoning behind both, and any detected location conflicts between
 * groups. Produced by the Planner; consumed by the orchestrator's PLANNING ->
 * (per-group loop) transition.
 */
export interface RepairPlan {
  groups: IssueGroup[];
  repairOrder: string[];
  rationale: string;
  conflicts: ConflictWarning[];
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
  /**
   * Milestone 7 split (previously a single flag conflating two different questions):
   * `groupingKey` defines which observations Planning merges
   * into one IssueGroup — a stable identity across multiple instances of the same
   * category of defect. `editTarget` defines which reference(s) Repair should actually
   * modify — the true fix location. These are usually the same reference (text-overflow,
   * horizontal-overflow), but not always: for missing-image, the stable grouping
   * identity is the template reference (ProductCard.tsx's <img>, correct code, reused
   * across every broken-image instance), while the correct edit target is the data
   * reference (products.ts, the actual mistake). Exactly one reference per CodeLocation
   * must be groupingKey: true, and exactly one (possibly the same one) must be
   * editTarget: true — resolvers are responsible for setting both correctly.
   */
  groupingKey: boolean;
  editTarget: boolean;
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
 * The outcome of resolving one DetectedIssue during the batch LOCATING step
 * (Milestone 6): either a successfully resolved CodeLocation, or a clearly-reasoned
 * failure. Produced by CodeIntelligence's batch entrypoint; consumed by the
 * orchestrator (to route 'unresolved' results directly to FAILED_ISSUE) and by
 * Planning (to group the 'resolved' subset).
 */
export type LocationResolutionResult =
  | { issueId: string; status: 'resolved'; codeLocation: CodeLocation }
  | { issueId: string; status: 'unresolved'; reason: string };

/**
 * A candidate code change for an IssueGroup. Produced by the Repair engine during
 * REPAIRING; consumed by the Reviewer (REVIEWING) and, once approved, by Verification.
 */
export interface ProposedPatch {
  readonly diff: string;
  readonly targetFile: string;
  readonly explanation: string;
  readonly rootCauseFlag: boolean;
  /** How this patch was produced (Milestone 7). Only 'deterministic' is ever actually
   * produced this milestone — 'ai-generated' exists for the AI-assisted fallback path
   * that is designed as a real, testable seam but not wired to a model this milestone. */
  readonly strategy: 'deterministic' | 'ai-generated';
  /** A matched deterministic strategy always produces 1.0 — binary and provably correct
   * by construction, the same reasoning already applied to Detection's and Code
   * Intelligence's deterministic cases. Confidence handling for the AI path is deferred
   * along with the path itself. */
  readonly confidence: number;
}

/**
 * One structural consistency check's verdict against a single (IssueGroup,
 * ProposedPatch) pair (Milestone 8). Produced by a ReviewCheck; aggregated into
 * ReviewResult.findings — one entry per registered check, not just failures, so the
 * full evidence trail is visible regardless of the overall verdict.
 */
export interface ReviewFinding {
  checkName: string;
  passed: boolean;
  detail: string;
}

/**
 * The Reviewer's verdict on a ProposedPatch. Produced during REVIEWING; consumed by
 * the orchestrator to decide whether to advance to VERIFYING or retry REPAIRING with
 * revisionInstruction as feedback. `findings` (Milestone 8) is the structured,
 * evidence-first source of truth; `concerns`/`revisionInstruction` continue to be
 * derived from it for compatibility with existing consumers.
 */
export interface ReviewResult {
  approved: boolean;
  concerns: string[];
  revisionInstruction?: string;
  findings: ReviewFinding[];
}

/**
 * One recorded (route, viewport) observation point's detector outcome, post-patch.
 * Used both for the type-matching detector's primary pass/fail signal
 * (VerificationResult.perObservationResults) and, with isNewRegression added, for every
 * other detector's bounded regression check (VerificationResult.regressionCheckResults).
 */
export interface DetectorObservationResult {
  route: string;
  viewport: string;
  detectorType: DetectedIssue['type'];
  issuePresent: boolean;
}

/**
 * A regression-check observation: the same detector outcome as
 * DetectorObservationResult, plus whether the issue firing here is a genuine new
 * regression (did not fire in the already-computed baseline DetectedIssue[] at this
 * same point) or a pre-existing, unrelated condition (fired in the baseline too — not
 * this group's concern, and must not be misreported as a regression this patch caused).
 */
export interface RegressionCheckResult extends DetectorObservationResult {
  isNewRegression: boolean;
}

/**
 * The outcome of empirically re-verifying a repaired IssueGroup (Milestone 9): a real,
 * patched instance of the application was provisioned and observed, not reasoned about
 * statically. Produced by the Verification engine during VERIFYING; consumed by the
 * orchestrator to decide whether the group is VERIFIED or should retry REPAIRING /
 * degrade to FAILED_ISSUE. Only ever constructed for genuine content outcomes — an
 * environment/infrastructure failure never reaches this far; see VerificationOutcome
 * (verification engine-local) and RunSummary.environmentErrorGroupIds.
 */
export interface VerificationResult {
  passed: boolean;
  /** Populated only when !passed — which of the two ways a content check can fail. */
  failureCategory?: 'original-issue-persists' | 'new-regression-introduced';
  /** One entry per (route, viewport) the group's observationSummary records, for the
   * type-matching detector — the primary pass/fail signal. The group's original defect
   * is resolved only if issuePresent is false at every one of these. */
  perObservationResults: DetectorObservationResult[];
  /** One entry per (route, viewport) recorded, per every OTHER registered detector — a
   * bounded regression check, not an unbounded whole-app scan. */
  regressionCheckResults: RegressionCheckResult[];
  /** Supplementary evidence only — never authoritative, never determines `passed`. A
   * detector-based verdict is precise and explainable; a generic pixel threshold isn't,
   * now that Detection's detectors exist as real, reusable, deterministic tools. */
  pixelDiffScore?: number;
  beforeScreenshot: string;
  afterScreenshot: string;
  explanation: string;
}

/**
 * One repaired IssueGroup's complete evidence trail, assembled by the orchestrator at
 * the moment its verification passes (Milestone 10) — never constructed by any engine.
 * The four fields are exactly the objects already in scope at the VERIFYING -> VERIFIED
 * transition; nothing here is re-derived or reinterpreted. This is the GitHub engine's
 * sole unit of evidence for the PR case: every field of every VerifiedRepair must be
 * traceable somewhere in the rendered output.
 */
export interface VerifiedRepair {
  readonly group: IssueGroup;
  readonly patch: ProposedPatch;
  readonly review: ReviewResult;
  readonly verification: VerificationResult;
}

/**
 * A real Pull Request's identity, returned once GitHub's real engine (Milestone 10) has
 * pushed a branch and opened a PR via the REST API.
 */
export interface PrResult {
  prUrl: string;
  branchName: string;
  commitShas: string[];
}

/** A real GitHub Issue's identity, returned once GitHub's real engine has opened one via the REST API. */
export interface IssueResult {
  issueUrl: string;
  issueNumber: number;
}

/**
 * The GitHub engine's single outcome for a run (Milestone 10) — always exactly one of
 * these three, never null. Produced by the GitHub engine at PR_GENERATION; consumed by
 * the orchestrator to populate RunSummary.githubOutcome and by the CLI for reporting.
 * 'no-artifact' is itself a representable outcome (with a reason), not the absence of
 * one — "nothing to report" is real information about the run, not missing information.
 */
export type GitHubOutcome =
  | ({ kind: 'pull-request' } & PrResult)
  | ({ kind: 'issue' } & IssueResult)
  | { kind: 'no-artifact'; reason: string };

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
  /** Issues that never became part of any IssueGroup because LOCATING couldn't resolve
   * them (Milestone 6) — distinct from failedIssueGroupIds, which covers groups that
   * were located but exhausted repair/verification retries. */
  unresolvedIssueIds: string[];
  /** Groups for which no registered repair strategy could confidently produce a fix —
   * on the first attempt (no strategy matched the group's structural shape at all) or
   * on a retry (no OTHER strategy exists once the previously-tried one is excluded, per
   * Milestone 7's retry-avoidance rule). Distinct from both unresolvedIssueIds (couldn't
   * even locate the source) and failedIssueGroupIds (review/verification retries were
   * exhausted after a strategy DID produce a patch). */
  noStrategyGroupIds: string[];
  /** Groups whose verification could not be attempted at all because provisioning a
   * patched instance to observe failed for infrastructure reasons — a clean baseline
   * checkout also failed to build/start, so the failure isn't attributable to the
   * patch (Milestone 9). Distinct from failedIssueGroupIds (a genuine content check
   * ran and failed, or was rejected/failed through exhausted retries) — an environment
   * failure never reaches Repair's retry mechanism and never constructs a
   * RepairAttemptContext. */
  environmentErrorGroupIds: string[];
  /** The GitHub engine's outcome for this run (Milestone 10) — always exactly one
   * GitHubOutcome, never null. Replaces the earlier prResult: PrResult | null: "nothing
   * to report" is itself a representable outcome ({ kind: 'no-artifact', reason }), not
   * an absence of one, consistent with this project's evidence-first discipline applied
   * to its own run metadata. */
  githubOutcome: GitHubOutcome;
}

/**
 * Structured context passed into Repair's proposePatch on a retry, constructed by the
 * orchestrator from the existing ReviewResult/VerificationResult shapes (Milestone 7;
 * neither of those two types changes). Gives Repair's retry-avoidance logic (a
 * deterministic strategy must never be blindly retried after a rejection/failure,
 * since it would just reproduce the identical patch) something structured to
 * pattern-match on, rather than parsing a free-text hint.
 */
export interface RepairAttemptContext {
  attemptNumber: number;
  previousStrategyId?: string;
  previousPatchDiff?: string;
  failureReason: 'review-rejected' | 'verification-failed';
  reviewConcerns?: string[];
  /** Structured findings behind a review-rejected failure (Milestone 8), alongside the
   * existing prose-only reviewConcerns — gives Repair's retry-avoidance logic something
   * to pattern-match on beyond free text, without changing the field it already relies
   * on. */
  reviewFindings?: ReviewFinding[];
  verificationExplanation?: string;
}
