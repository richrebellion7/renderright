# 09 — The Pipeline: One Complete Run, Traced in Detail

This chapter walks one complete analysis run from the moment a developer clicks
"Analyze" to the moment a Pull Request exists on GitHub, at the level of individual
function calls and state transitions. Every function named below is real and lives at
the file path given. This is the single most detailed chapter in the handbook —
everything else either zooms into one stage of this walk or zooms out to the system
around it.

## 0. Before the pipeline: what the developer already did

By the time `POST /api/analyze` fires, the developer has already, via the landing page
(see [23-ui-architecture.md](23-ui-architecture.md)):

- Chosen Local Development or GitHub Repository mode.
- (Local) Selected a real project folder via the native OS dialog, which the server
  validated (`validateProjectFolder` in `web/lib/localFilesystem.ts`) and turned into a
  `RepositorySummary`. (GitHub) Signed in via OAuth and picked a real repository from
  their account.
- Entered a target URL — a local dev server URL for Local mode, or the repository's
  deployed site URL for GitHub mode.

This produces a `StartAnalysisInput` (`web/lib/types.ts`), a discriminated union on
`source: 'local' | 'github'`, POSTed to `/api/analyze`.

## 1. `POST /api/analyze` — starting the run

`web/app/api/analyze/route.ts` validates the required fields per source (`repositoryPath`
+ `targetUrl` + `urlMode` for local; `githubOwner` + `githubRepoName` + `targetUrl` for
GitHub), resolves a GitHub OAuth access token if one exists
(`getGithubAccessToken()` from `githubSession.ts`, `undefined` if not signed in — this
is fine, GitHub features simply degrade later), and calls `startAnalysis(input,
githubAccessToken)` in `web/lib/pipeline.ts`.

`startAnalysis` does the following, all before returning:

1. Generates a `runId` (`randomUUID()`).
2. For local mode: calls `describeRepository()` (from `localFilesystem.ts`) again on
   the picked path — deriving `repository.capabilityTier`
   (`'full-analysis' | 'visual-detection-only'`, based on whether the folder matches
   RenderRight's own known Playground structure) and the repository's display name.
   For GitHub mode: resolves the repository's own GitHub remote metadata via
   `getRepositoryGithubRemote()` (`web/lib/gitRemote.ts`), and calls
   `detectGithubCapabilityTier()` (`githubSession.ts`) — a **no-clone** check via the
   GitHub Contents API for the same known Playground marker file, so the capability
   tier can be determined without ever cloning an arbitrary repository just to check.
3. Computes `captureOptions` (`{ baseUrl, routes }`) — for a full-analysis-tier
   repository, every route in `ROUTES` (`core/src/engines/screenshot/config.ts`) is
   captured; otherwise only the single route implied by the target URL (via
   `splitTargetUrl`).
4. Calls `registerRun(runId)` (`runRegistry.ts`) — creates the in-process subscriber
   slot the SSE stream will later attach to.
5. Constructs an initial `RunRecord` (status `'running'`, empty `transitions`,
   `designReviewStatus: 'not-started'`) and persists it via `saveRun()`
   (`runStore.ts`) — this is the file a page refresh or the Previous Runs list reads
   before the run finishes.
6. Calls `runPipeline(...)` from `@renderright/core` **without awaiting it** — passing
   `onTransition` (a callback that both calls `recordTransition(runId, entry)` on the
   registry and re-persists the growing `RunRecord`), `captureOptions`,
   `githubConfigOverrides` (the resolved token, for GitHub mode), and
   `stopBeforeGitHub: true` (a v1-productization addition — see below).
7. Returns `{ runId }` to the API route immediately. The actual pipeline keeps running
   in the background of the same Node process.

**Why `stopBeforeGitHub: true` matters**: without it, `runPipeline` would call the
GitHub engine automatically at the end of every run. The web product wants to show the
developer the full results first and let them explicitly trigger GitHub artifact
creation afterward (a separate "Create Pull Request" action) — so the web layer always
passes this flag, and `runPipeline`'s `githubOutcome` becomes an honest
`{ kind: 'no-artifact', reason: 'GitHub artifact generation was deferred...' }`
placeholder for every web-triggered run. The real GitHub call happens later, from a
distinct API route (`web/app/api/analyze/[runId]/pr/route.ts`), using the exact same
`verifiedRepairs` the deferred run already produced — nothing is re-computed.

## 2. `runPipeline()` — the orchestrator takes over

`core/src/orchestrator/stateMachine.ts`'s `runPipeline` is now driving. Every step below
is a real `transition(logger, from, to, event, payload)` call, which both logs a
structured JSON line (to stdout, to `core/logs/run-<timestamp>.log`, and to every live
subscriber including the web layer's `onTransition`) and returns the new `RunState`.

### `INITIALIZING → CAPTURING_BASELINE` (`RUN_START`)

Immediately, before anything else happens.

### `CAPTURING_BASELINE → DETECTING` (`CAPTURE_COMPLETE`)

`captureBaseline(options.captureOptions)` (Screenshot engine,
[14-screenshot-engine.md](14-screenshot-engine.md)) launches a real headless Chromium
via Playwright, visits every route in `captureOptions.routes` at both `mobile` and
`desktop` viewports, takes a real full-page screenshot, and extracts real DOM geometry
for every relevant element — producing `RunCapture[]`. The transition's payload
includes the **full** captures array (not just a count) — a deliberate v1-productization
choice so the web layer's Live Preview panel can render real screenshots and real
detector bounding boxes as the run happens, not just a progress percentage.

### `DETECTING → LOCATING` (`DETECTION_COMPLETE`)

`detectIssues(captures)` (Detection engine, [15-detection-engine.md](15-detection-engine.md))
runs three deterministic detectors (missing-image, text-overflow, horizontal-overflow)
against every capture's geometry, producing `DetectedIssue[]` — one entry per
(route, viewport, defect) observation, not yet deduplicated into logical defects.

### `LOCATING → PLANNING` (`LOCATING_COMPLETE`), with a per-issue side branch to `FAILED_ISSUE`

`locateAll(issues, captures)` (Code Intelligence engine,
[16-code-intelligence.md](16-code-intelligence.md)) resolves every `DetectedIssue` to a
real source-code `CodeLocation` using the TypeScript compiler API, in one batch pass —
**not** per-group, and **not** retry-eligible (AST resolution is deterministic; there's
nothing a retry could change). Each issue resolves to either
`{ status: 'resolved', codeLocation }` or `{ status: 'unresolved', reason }`.

Every `'unresolved'` result fires an **independent** transition, `LOCATING → FAILED_ISSUE`
(event `LOCATION_UNRESOLVED`), right here, for that one issue alone — it never becomes
part of any `IssueGroup`, and this never blocks any other issue's own resolution or the
run's overall progress. `unresolvedIssueIds` accumulates these for the final
`RunSummary`.

### `PLANNING` (`PLAN_COMPLETE`, self-transition)

`planRepairs(issues, resolvedResults)` (Planning engine — physically
`core/src/engines/detection/planner.ts`, see the folder-structure note in
[06-folder-structure.md](06-folder-structure.md) and the full treatment in
[17-planning-engine.md](17-planning-engine.md)) groups the resolved issues by shared
`CodeLocation`, detects conflicts, and computes a repair order, producing a `RepairPlan`.
This transition logs the plan's `groupCount`, `repairOrder`, `conflicts`, and
`rationale` — informational at this stage, but part of the permanent audit trail.

### The per-group loop: `REPAIRING → REVIEWING → VERIFYING`, for each group in `repairOrder`

For every `groupId` in `plan.repairOrder`, in that exact order: the state machine looks
up the real `IssueGroup`, transitions `REPAIRING` (`GROUP_START`), and calls
`processIssueGroup(...)` — a dedicated function (also exported for direct testing) that
drives exactly one group through its own full retry loop, independent of every other
group's loop.

Inside `processIssueGroup`, a `while (true)` loop:

1. **`proposePatch(group, attemptContext)`** (Repair engine,
   [18-repair-engine.md](18-repair-engine.md)). On the very first attempt,
   `attemptContext` is `undefined`. If no registered strategy matches the group's
   structural shape at all (or, on a retry, no *alternative* to the already-tried
   strategy exists), this throws `NoConfidentRepairError`, caught here and routed
   directly to `FAILED_ISSUE` via a dedicated `NO_STRATEGY_MATCHED` event — distinct
   from the retries-exhausted path below, and recorded separately in
   `RunSummary.noStrategyGroupIds`.
2. Transition `REPAIRING → REVIEWING` (`PATCH_PROPOSED`), payload includes the full
   `patch`.
3. **`reviewPatch(patch, group, { forceReject })`** (the Reviewer,
   [19-reviewer-engine.md](19-reviewer-engine.md)) runs a registry of structural checks
   against the (group, patch) pair — never executing the patch, never touching the
   filesystem beyond what the patch's diff header already claims.
4. If **not approved**: if fewer than `MAX_RETRIES_PER_GROUP` (= 2) retries have been
   used, build a `RepairAttemptContext` (`failureReason: 'review-rejected'`,
   `previousStrategyId`, `previousPatchDiff`, `reviewConcerns`), transition
   `REVIEWING → REPAIRING` (`RETRY`), and loop back to step 1 — Repair's retry-avoidance
   logic uses `previousStrategyId` to guarantee it never blindly retries the identical
   strategy. If retries are exhausted, transition to `FAILED_ISSUE`
   (`RETRIES_EXHAUSTED`, `reason: 'review-rejected'`) and stop.
5. If **approved**: transition `REVIEWING → VERIFYING` (`REVIEW_APPROVED`).
6. **`verifyPatch(patch, group, issueType, baselineIssues, baselineCaptures, { forceFail, forceEnvironmentError })`**
   (Verification engine, [20-verification-engine.md](20-verification-engine.md))
   provisions a real, separately-running, patched copy of the application (real
   `git worktree`, real `npm install`, real dev server on an alternate port) and
   re-runs the real detectors against it.
7. If the outcome is `{ kind: 'environment-error' }` — a clean baseline build/start also
   failed, so nothing here is attributable to the patch — transition directly to
   `FAILED_ISSUE` (`ENVIRONMENT_ERROR`). Crucially: **no `RepairAttemptContext` is
   constructed, and the retry loop above is never touched** — an infrastructure failure
   is categorically different from a content failure and must never look like one in the
   audit trail. Recorded in `RunSummary.environmentErrorGroupIds`.
8. If the outcome is a genuine content result and `passed: true`: transition
   `VERIFYING → VERIFIED` (`VERIFICATION_PASSED`), and construct a `VerifiedRepair`
   — `{ group, patch, review: reviewResult, verification: verificationResult }` —
   assembled from exactly the four objects already in scope at this exact moment.
   Nothing here is re-derived; every field is the literal object that already passed
   through review and verification.
9. If `passed: false`: same retry-or-fail-out logic as step 4, but with
   `failureReason: 'verification-failed'`.

This loop is genuinely per-group and genuinely independent — one group's retries,
failures, or successes have zero effect on any other group's own loop. The state machine
processes groups strictly in `repairOrder`, but nothing about one group's outcome
changes what happens to the next.

### `ALL_GROUPS_PROCESSED → PR_GENERATION`

Once every group in `repairOrder` has resolved to `VERIFIED`, `FAILED_ISSUE`,
`NO_STRATEGY`, or `ENVIRONMENT_ERROR`, the state machine transitions to `PR_GENERATION`,
logging every group's final outcome as a map.

### `PR_GENERATION → COMPLETE` (`PR_GENERATION_COMPLETE`)

The `RunSummary` (everything except `githubOutcome`) is assembled by `buildSummary()` —
tallying `verifiedCount`, `failedCount`, and every one of the four distinct group-outcome
ID lists (`failedIssueGroupIds`, `unresolvedIssueIds`, `noStrategyGroupIds`,
`environmentErrorGroupIds`) from the per-group outcomes recorded above. If
`options.stopBeforeGitHub` was set (always true for web-triggered runs, see step 1
above), `githubOutcome` becomes the honest deferral placeholder; otherwise
`generateGithubArtifact(verifiedRepairs, summaryWithoutGithubOutcome, githubConfigOverrides)`
(GitHub engine, [21-github-engine.md](21-github-engine.md)) actually runs, producing a
real `GitHubOutcome`.

The run transitions to `COMPLETE` and `runPipeline` returns a `RunResult` — `finalState`,
the completed `RunSummary`, the log file path, and every `VerifiedRepair` constructed
during the run.

### The one other terminal path: `ERROR`

If anything above throws an error the code doesn't explicitly handle (network failure,
unexpected exception), the outer `try/catch` in `runPipeline` logs
`currentState → ERROR` (`UNEXPECTED_ERROR`) and returns a `RunResult` with an
all-zeros/empty `RunSummary` and an honest `no-artifact` `githubOutcome` explaining the
run terminated unexpectedly. `runPipeline` **always** terminates at `COMPLETE` or
`ERROR` — it never hangs, never loops indefinitely.

## 3. Back in the web layer: what happens after `runPipeline` returns

`startAnalysis`'s background call to `runPipeline` (step 1.6 above) finally resolves.
`web/lib/pipeline.ts` persists the final `RunRecord` (status `'complete'` or `'error'`,
every field of `RunResult` folded in, plus a computed `ExecutiveSummary` — see
[executiveSummary.ts]) and calls `markRunDone(runId)` on the registry, which lets any
still-listening SSE stream close cleanly.

## 4. The browser side, throughout

While all of the above runs, the browser (having navigated to
`/analyze/[runId]` immediately after the initial `POST` returned) holds an
`EventSource` open against `/api/analyze/[runId]/stream`, rendering every transition
live in the `EngineeringTimeline` component (see
[23-ui-architecture.md](23-ui-architecture.md)) — the exact same structured JSON lines
`RunLogger` writes to its log file are what the developer watches scroll by in real
time.

## 5. What happens next, on explicit user action

Once the run reaches `COMPLETE`, the developer reviews mandatory fixes and (if an AI
provider is configured) Design Review suggestions on the results page. Two further,
independent, user-triggered flows exist from here:

- **"Create Pull Request"** (`web/app/api/analyze/[runId]/pr/route.ts`) — calls
  `generateGithubArtifact` directly, using the run's already-persisted
  `verifiedRepairs` and `summary` — this is the deferred call step 1's
  `stopBeforeGitHub: true` set aside.
- **Design Review → Implement** (see [22-design-review-ai.md](22-design-review-ai.md))
  — an entirely separate, AI-driven path triggered independently of the deterministic
  pipeline's own completion.

This is the complete journey — every function call between a developer's click and a
real Pull Request existing on GitHub.
