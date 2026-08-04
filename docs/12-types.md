# 12 — Shared Types: The Complete Reference

Every type in this chapter lives in `core/src/types/index.ts` unless stated otherwise —
this one file is the vocabulary the entire `core` package shares, and it is imported by
every engine and by the orchestrator, but imports nothing itself (see
[05-complete-architecture.md](05-complete-architecture.md)'s Zone 0). Web-layer-specific
types (`web/lib/types.ts`) are covered at the end of this chapter and are additive —
they re-export these core types and add web-product-specific shapes around them (run
persistence records, API payloads) without ever reinterpreting what a core type means.

The ordering below follows the pipeline's own data flow (see
[08-data-flow.md](08-data-flow.md)) — each type is introduced roughly where it first
appears in a run's life.

## `ElementGeometry`

Per-element geometry captured alongside a screenshot.

```ts
interface ElementGeometry {
  selector: string;
  boundingRect: { x, y, width, height, top, right, bottom, left };
  scrollWidth: number;
  clientWidth: number;
  naturalWidth: number | null;
  naturalHeight: number | null;
  computedStyle: { flexWrap: string; overflow: string };
  src?: string;
  textContent?: string;
}
```

- **`selector`** — how Detection later reports which element the geometry belongs to.
- **`boundingRect`** — the full DOMRect-equivalent; every overflow/geometry check
  Detection performs reads from here.
- **`scrollWidth` / `clientWidth`** — the pair that makes horizontal-overflow detection
  possible: `scrollWidth > clientWidth` on an element with no wrap means content is
  genuinely spilling out.
- **`naturalWidth` / `naturalHeight`** — `null` exactly when an `<img>` failed to load;
  this is how missing-image detection works without ever inspecting network requests.
- **`computedStyle.flexWrap` / `.overflow`** — read directly rather than inferred, so
  Detection's horizontal-overflow logic can distinguish "genuinely not wrapping" from
  "deliberately clipped" without guessing.
- **`src`** — present for `<img>` elements only. Added specifically so Code
  Intelligence can find the exact source-code literal (e.g. in `products.ts`) without
  re-deriving it from the browser's resolved absolute URL.
- **`textContent`** — present for `<h3>` elements only, added alongside `src` for
  symmetry; as of this writing not yet consumed by any resolver (the Playground's
  `ProductCard.tsx` has exactly one `<h3>`, needing no per-product disambiguation) —
  kept for future use, an intentional, acknowledged not-yet-needed field rather than an
  oversight.

Owned by: Screenshot engine. Consumed by: Detection engine.

## `RunCapture`

```ts
interface RunCapture {
  route: string;
  viewport: 'mobile' | 'desktop';
  screenshotPath: string;
  elements: ElementGeometry[];
}
```

One route+viewport observation point: the screenshot file plus every relevant element's
geometry. Owned by: Screenshot engine. Consumed by: Detection engine, and later reused
directly by Verification's regression-check logic (see
[20-verification-engine.md](20-verification-engine.md)) as the baseline to diff a
patched instance against.

## `DetectedIssue`

```ts
interface DetectedIssue {
  id: string;
  type: 'missing-image' | 'text-overflow' | 'horizontal-overflow';
  route: string;
  viewport: string;
  elementSelector: string;
  geometryEvidence: object;
  visionConfirmation?: object;
  confidence: number;
}
```

A single confirmed observation — **not yet a deduplicated logical defect.** The type's
own doc comment is explicit about this boundary: "the same underlying defect commonly
produces multiple `DetectedIssue`s (e.g. the same overflowing element observed at both
mobile and desktop, or on multiple routes); correlating those into one logical defect is
the Planner's job, not Detection's — Detection has no code-level or semantic basis for
deciding two observations share a root cause, only geometry." This single sentence is
the reason `IssueGroup` exists as a separate type at all rather than `DetectedIssue`
simply having a "group id" field Detection itself would have to guess at.

- **`type`** — the closed union of the three currently-implemented defect categories;
  every detector, resolver, repair strategy, and review check is keyed to exactly one of
  these three values via a registry pattern (see
  [13-engineering-philosophy.md](13-engineering-philosophy.md) for why registries, not
  branching).
- **`visionConfirmation`** — optional, present in the type to leave room for a future
  vision-model corroboration pass; as of this writing no detector populates it (every
  real detection this codebase performs is pure geometry).
- **`confidence`** — always `1.0` for the three known deterministic detectors, since a
  matched geometric rule is provably, binarily correct — not a probabilistic estimate.

Owned by: Detection engine. Consumed by: Code Intelligence (to resolve a location),
Planning (to group and to populate `RunSummary.totalIssuesDetected`), and downstream by
Repair/Reviewer/Verification indirectly via the group it ends up in.

## `LayoutUnderstanding` — defined, deliberately unused

```ts
interface LayoutUnderstanding {
  summary: string;
  spatialRelationships: object[];
}
```

This type is a documented dead end, not an oversight. It was originally proposed (in an
earlier design addendum) as the output of a multimodal vision pass meant to feed
Planning's grouping logic. [`repo-state.md`](repo-state.md) — the real, in-repository
architecture-review document this handbook cites throughout — explicitly recommends
**not** implementing it: `ComponentHierarchyEntry[][]` (part of `CodeLocation`, below),
which Code Intelligence already computes deterministically, gives Planning the
structural understanding this type was meant to provide, without a vision call, without
cost, without non-determinism. The type remains in the file as a documented decision
record — see [13-engineering-philosophy.md](13-engineering-philosophy.md) and
[34-limitations.md](34-limitations.md) for why leaving it in, commented as
intentionally unused, was judged better than silently deleting it (an unrecorded
deletion risks a future engineer quietly re-adding it without re-litigating the
decision) or silently implementing it (the anti-pattern this type is a permanent warning
against — "a shared type nobody's using isn't neutral, it's a standing invitation for a
future milestone to 'finish' it without re-asking whether it should exist").

## `IssueGroup`

```ts
interface IssueGroup {
  readonly id: string;
  readonly issueIds: readonly string[];
  readonly codeLocation: CodeLocation;
  readonly hypothesizedRootCause: string;
  readonly observationSummary: {
    readonly affectedRoutes: readonly string[];
    readonly affectedViewports: readonly string[];
    readonly observationCount: number;
  };
}
```

One or more `DetectedIssue`s believed to share a single root cause, plus the one
`CodeLocation` they all resolved to. **Fully `readonly`, and fully self-contained** —
Repair can act on a group without consulting anything else and never needs to know an
underlying `DetectedIssue` existed at all. The immutability is deliberate: it "protects
the audit trail of why a group was formed" — retry bookkeeping (`RepairAttemptContext`,
below) lives in orchestrator-owned, separately-mutable state, never on the group object
itself, so a group's own record of *why it was formed* can never be silently altered by
whatever happens to it later in the pipeline.

- **`id`** — deterministically content-derived (a slug of the location's file + line
  range, e.g. `group-featurebadges-6-15`), never a random UUID and never hardcoded
  against by any downstream code — see
  [17-planning-engine.md](17-planning-engine.md)'s coverage of this as a real,
  previously-existing coupling bug that a real Planning implementation deliberately
  refused to perpetuate.
- **`codeLocation`** — singular, not an array, because a group is *defined* as the set
  of issues sharing exactly one `CodeLocation` — see the grouping algorithm in
  [17-planning-engine.md](17-planning-engine.md).
- **`observationSummary`** — exists specifically to feed the rationale template (see
  below) and future confidence-gating policy without forcing a re-derivation from raw
  `DetectedIssue[]` later in the pipeline, once those are out of scope.

Owned by: Planning engine. Consumed by: Repair, Reviewer, Verification, and — assembled
into `VerifiedRepair` — GitHub.

## `ConflictWarning`

```ts
interface ConflictWarning {
  groupIds: [string, string];
  filePath: string;
  description: string;
}
```

Two groups whose primary source references touch the same file with overlapping line
ranges. **Detection and reporting only** — Planning never attempts to auto-resolve a
conflict or reorder around it; conflicted groups still proceed independently through
`repairOrder`. This exists because Verification applies patches via independent,
concurrent-in-principle per-group worktrees — two patches racing for the same lines is a
real correctness risk Planning is the only stage positioned to even notice, since it's
the only stage that ever sees every group at once.

## `RepairPlan`

```ts
interface RepairPlan {
  groups: IssueGroup[];
  repairOrder: string[];
  rationale: string;
  conflicts: ConflictWarning[];
}
```

Planning's complete output. `repairOrder` is sorted by `observationSummary.observationCount`
descending (more corroborating observations first — weak evidence of higher confidence),
tie-broken by group id ascending for determinism. Owned by: Planning engine. Consumed
by: the orchestrator (drives the per-group loop directly off `repairOrder`).

## `SourceReference`

```ts
interface SourceReference {
  role: 'template' | 'data';
  filePath: string;
  lineRange: [number, number];
  description: string;
  matchedClassNames?: string[];
  groupingKey: boolean;
  editTarget: boolean;
}
```

One specific location in source code relevant to a defect's root cause. A defect's root
cause is rarely a single line — a missing-image defect is caused by a *data value* (the
literal `src` string in `products.ts`) rendered by a *template* (the `<img>` in
`ProductCard.tsx`); both are worth surfacing, hence `CodeLocation.references` holding
one or more of these rather than a single file/line pair.

- **`role`** — lets a human (or Repair) tell "where it renders" apart from "where the
  broken value comes from" at a glance.
- **`groupingKey` / `editTarget`** — a deliberate split (introduced at Milestone 7,
  replacing an earlier single flag that conflated two different questions).
  `groupingKey` defines which reference Planning uses to decide "these observations are
  the same defect." `editTarget` defines which reference Repair should actually modify.
  These are usually the same reference (text-overflow, horizontal-overflow) but not
  always: for missing-image, the **stable grouping identity** is the template reference
  (`ProductCard.tsx`'s `<img>` — correct code, reused across every broken-image
  instance), while the **correct edit target** is the data reference (`products.ts` —
  the actual mistake). Exactly one reference per `CodeLocation` must be
  `groupingKey: true`, and exactly one (possibly the same one) must be
  `editTarget: true` — resolvers set both, and every consumer treats this as a hard
  contract, not a convention.

Owned by: Code Intelligence. Consumed by: Planning (via `groupingKey`), Repair (via
`editTarget`).

## `ComponentHierarchyEntry` and `CodeLocation`

```ts
interface ComponentHierarchyEntry {
  componentName: string;
  filePath: string;
}

interface CodeLocation {
  issueId: string;
  componentName: string;
  references: SourceReference[];
  componentHierarchy: ComponentHierarchyEntry[][];
  confidence: number;
  resolutionMethod: 'ast' | 'fallback-lookup';
}
```

`componentHierarchy` is an **array of arrays** — every distinct render path from a
page-level entry point down to the defective component, not a single path. This shape
matters concretely: a component reached via more than one parent (`FeatureBadges`,
rendered inside `Navbar`, itself rendered by both `Home` and `Products`) genuinely has
multiple independent paths through the render tree, and collapsing them into one would
misrepresent the component as having a single fixed place in the app when it doesn't.
Each inner array is one path, ordered from the entry point to `componentName` inclusive.

`resolutionMethod` records whether AST-based resolution succeeded (`'ast'`) or a
non-AST fallback path was used (`'fallback-lookup'`) — see
[16-code-intelligence.md](16-code-intelligence.md).

Owned by: Code Intelligence. Consumed by: Planning (via `componentHierarchy` for the
harder cross-location correlation case, and `references` for grouping/rationale),
Repair (via `references[].editTarget`).

## `LocationResolutionResult`

```ts
type LocationResolutionResult =
  | { issueId: string; status: 'resolved'; codeLocation: CodeLocation }
  | { issueId: string; status: 'unresolved'; reason: string };
```

The outcome of resolving one `DetectedIssue` during the batch `LOCATING` step —
discriminated union, never a nullable `CodeLocation | null`, so a consumer can never
forget to handle the failure case (TypeScript forces a `status` check before either
branch's fields are accessible). Owned by: Code Intelligence's batch entrypoint.
Consumed by: the orchestrator (routes `'unresolved'` straight to `FAILED_ISSUE`), and
Planning (only ever sees the `'resolved'` subset).

## `ProposedPatch`

```ts
interface ProposedPatch {
  readonly diff: string;
  readonly targetFile: string;
  readonly explanation: string;
  readonly rootCauseFlag: boolean;
  readonly strategy: 'deterministic' | 'ai-generated';
  readonly confidence: number;
}
```

- **`strategy`** — as of this writing, only `'deterministic'` is ever actually produced.
  `'ai-generated'` exists as a real, typed, designed seam for an AI-assisted fallback
  path that is not wired to a model — see
  [18-repair-engine.md](18-repair-engine.md) and
  [34-limitations.md](34-limitations.md).
- **`confidence`** — always `1.0` for a matched deterministic strategy, binary and
  provably correct by construction, the same reasoning Detection and Code Intelligence
  already apply to their own confidence fields. Confidence handling for the AI path is
  explicitly deferred alongside the path itself.

Owned by: Repair engine. Consumed by: Reviewer, Verification, and — once verified —
folded into `VerifiedRepair` for GitHub.

## `ReviewFinding` and `ReviewResult`

```ts
interface ReviewFinding {
  checkName: string;
  passed: boolean;
  detail: string;
}

interface ReviewResult {
  approved: boolean;
  concerns: string[];
  revisionInstruction?: string;
  findings: ReviewFinding[];
}
```

`findings` (added at Milestone 8) is the structured source of truth — one entry per
registered check, not just failures, so the full evidence trail is visible regardless of
the overall verdict. `concerns`/`revisionInstruction` continue to be derived from
`findings` for compatibility with earlier consumers rather than replaced outright — see
[19-reviewer-engine.md](19-reviewer-engine.md) for exactly how the aggregation works.
Owned by: Reviewer. Consumed by: the orchestrator (the `approved` gate) and, on
rejection, folded into `RepairAttemptContext.reviewConcerns`/`reviewFindings` for the
next Repair attempt.

## `DetectorObservationResult`, `RegressionCheckResult`, `VerificationResult`

```ts
interface DetectorObservationResult {
  route: string;
  viewport: string;
  detectorType: DetectedIssue['type'];
  issuePresent: boolean;
}

interface RegressionCheckResult extends DetectorObservationResult {
  isNewRegression: boolean;
}

interface VerificationResult {
  passed: boolean;
  failureCategory?: 'original-issue-persists' | 'new-regression-introduced';
  perObservationResults: DetectorObservationResult[];
  regressionCheckResults: RegressionCheckResult[];
  pixelDiffScore?: number;
  beforeScreenshot: string;
  afterScreenshot: string;
  explanation: string;
}
```

`perObservationResults` (the type-matching detector re-run — the *primary* pass/fail
signal) is deliberately a separate field from `regressionCheckResults` (every *other*
detector, a bounded regression check, not an unbounded whole-app scan).
`isNewRegression` on the latter distinguishes "this detector fires here" from "this
detector fires here **and it didn't fire in the already-computed baseline**" — a
pre-existing, unrelated condition must never be misreported as a regression this
specific patch caused. `pixelDiffScore` is explicitly "supplementary evidence only —
never authoritative, never determines `passed`" — see
[20-verification-engine.md](20-verification-engine.md) for why a detector-based verdict
was chosen over a generic pixel-diff threshold as the authoritative signal.

Owned by: Verification engine. Consumed by: the orchestrator (the `passed` gate, and —
on failure — `RepairAttemptContext.verificationExplanation`), and — once passed —
folded into `VerifiedRepair`.

## `VerifiedRepair`

```ts
interface VerifiedRepair {
  readonly group: IssueGroup;
  readonly patch: ProposedPatch;
  readonly review: ReviewResult;
  readonly verification: VerificationResult;
}
```

The single most important assembled (never independently produced) type in the system.
Constructed by the orchestrator, and only the orchestrator, at the exact moment a
group's verification passes — "the four fields are exactly the objects already in scope
at the `VERIFYING → VERIFIED` transition; nothing here is re-derived or reinterpreted."
This is the GitHub engine's sole unit of evidence for the Pull Request case: **every
field of every `VerifiedRepair` must be traceable somewhere in the rendered output** — a
real, tested invariant (see [21-github-engine.md](21-github-engine.md)'s completeness
guarantee).

## `PrResult`, `IssueResult`, `GitHubOutcome`

```ts
interface PrResult { prUrl: string; branchName: string; commitShas: string[] }
interface IssueResult { issueUrl: string; issueNumber: number }
type GitHubOutcome =
  | ({ kind: 'pull-request' } & PrResult)
  | ({ kind: 'issue' } & IssueResult)
  | { kind: 'no-artifact'; reason: string };
```

`GitHubOutcome` is always exactly one of these three — never `null`. The `'no-artifact'`
variant is itself a representable outcome with a reason, not the absence of one:
"'nothing to report' is real information about the run, not missing information." This
is the same evidence-first discipline the rest of the codebase applies to itself,
turned inward on its own run metadata.

## `RunSummary`

```ts
interface RunSummary {
  totalIssuesDetected: number;
  totalGroups: number;
  repairedCount: number;
  verifiedCount: number;
  failedCount: number;
  failedIssueGroupIds: string[];
  unresolvedIssueIds: string[];
  noStrategyGroupIds: string[];
  environmentErrorGroupIds: string[];
  githubOutcome: GitHubOutcome;
}
```

The four distinct `*Ids` fields are the type-level enforcement of the four categorically
distinct ways a group can end up not verified — see
[11-state-machine.md](11-state-machine.md)'s table of the four `FAILED_ISSUE` paths.
Collapsing these into one list would lose real, load-bearing information: a developer
debugging a run needs to know whether a group failed because no strategy exists at all
(a coverage gap worth filing as a feature request), because retries were genuinely
exhausted (a harder defect, or a strategy that needs improvement), or because
infrastructure failed (an environment problem, unrelated to the patch's quality).

## `RepairAttemptContext`

```ts
interface RepairAttemptContext {
  attemptNumber: number;
  previousStrategyId?: string;
  previousPatchDiff?: string;
  failureReason: 'review-rejected' | 'verification-failed';
  reviewConcerns?: string[];
  reviewFindings?: ReviewFinding[];
  verificationExplanation?: string;
}
```

Constructed by the orchestrator from existing `ReviewResult`/`VerificationResult` shapes
on a retry — neither of those two types changes to accommodate this. Gives Repair's
retry-avoidance logic something structured to pattern-match on (`previousStrategyId`,
compared against candidate strategies' own `issueType`) rather than parsing free text.
`reviewFindings` (Milestone 8) sits alongside the older prose-only `reviewConcerns`
rather than replacing it — the same "enrich, don't replace" discipline applied to
`ReviewResult` itself.

## Web-layer types (`web/lib/types.ts`)

These re-export the core types above verbatim (`RunSummary`, `VerifiedRepair`,
`TransitionLogEntry`, `DesignRecommendation`, `GitHubOutcome`, `RunCapture`, and others)
and add web-product-specific shapes:

- **`RepositorySummary`** — one local project folder the native picker can offer:
  `name`, `path`, `isGitRepository`, `currentBranch: string | null` (null exactly when
  not a git repo — see [28-local-vs-cloud.md](28-local-vs-cloud.md)),
  `capabilityTier`, `suggestedLocalUrl?`, `framework?`.
- **`ProjectValidationResult`** — the discriminated success/failure shape
  `validateProjectFolder` returns, with `ProjectValidationFailureReason` deliberately
  excluding `'not-git'` as a hard failure (see [28-local-vs-cloud.md](28-local-vs-cloud.md)).
- **`NativePickerStatus`** — `{ available: boolean; reason?: string }`, the signal that
  gates Local Development mode's own presentation (see
  [28-local-vs-cloud.md](28-local-vs-cloud.md)).
- **`AiSettingsStatus`** — the Settings page's own view of BYOK provider state, which
  deliberately never includes the real stored key (see [26-byok.md](26-byok.md)).
- **`RunRecord`** — the full per-run JSON persistence record (see
  [29-storage.md](29-storage.md)) — everything needed to revisit a completed run without
  rerunning the pipeline.
- **`StartAnalysisInput`, `UrlMode`, `RepositorySourceMode`** — the landing page's own
  input contract, covered in [23-ui-architecture.md](23-ui-architecture.md) and
  [24-api.md](24-api.md).

The consistent rule across the whole web-layer type file: it never redefines what a core
type *means* — it only adds shapes for concerns core has no reason to know about (a
saved file on disk, a browser session, a native-dialog capability check).
