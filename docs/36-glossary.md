# 36 — Glossary

Every term below is defined once, here, and used consistently with this definition
throughout the rest of the handbook. Where a term is a real TypeScript type, its full
field-by-field treatment lives in [12-types.md](12-types.md) — this glossary gives the
one-paragraph version and points there for the rest.

**BYOK (Bring Your Own [AI] Key)** — the pattern by which a user supplies their own AI
provider API key via the Settings page, rather than the product operating its own
AI subscription. See [26-byok.md](26-byok.md).

**CodeLocation** — where in the codebase an `IssueGroup`'s root cause lives: a
`componentName`, one or more `SourceReference`s, a `componentHierarchy`, a `confidence`,
and a `resolutionMethod`. Produced by Code Intelligence. See [12-types.md](12-types.md),
[16-code-intelligence.md](16-code-intelligence.md).

**Core (`core/`, `@renderright/core`)** — the standalone, framework-free orchestration
engine package: the state machine, shared types, and every engine. Has no UI of its own.
See [06-folder-structure.md](06-folder-structure.md).

**Detected Issue** — one confirmed observation of a defect at one route+viewport, before
deduplication into a logical defect. See `DetectedIssue` in
[12-types.md](12-types.md).

**Determinism** — this codebase's default engineering posture: given the same input, a
deterministic stage produces the same output every time, with no model call and no
non-determinism. Contrasted throughout with the one deliberate exception, Design Review.
See [13-engineering-philosophy.md](13-engineering-philosophy.md).

**Design Review** — the one intentionally AI-driven subsystem: five real provider calls
generating subjective design-quality suggestions, entirely separate from the
deterministic pipeline. See [22-design-review-ai.md](22-design-review-ai.md).

**Engine** — one of the eight independently-testable, single-entrypoint modules under
`core/src/engines/`: Screenshot, Detection, Planning, Code Intelligence, Repair,
Reviewer, Verification, GitHub, plus Design Review as a separate, parallel subsystem.

**Environment Contract** — the authoritative description of the Playground fixture's
three seeded defects and where each lives. See
[`environment-contract.md`](environment-contract.md).

**GitHub Engine** — the final deterministic pipeline stage: renders already-produced
evidence into a real Pull Request, a real Issue, or an honest `no-artifact` outcome. See
[21-github-engine.md](21-github-engine.md).

**GitHubOutcome** — the GitHub engine's single, always-present (never null) output type:
`{ kind: 'pull-request' | 'issue' | 'no-artifact', ... }`. See
[12-types.md](12-types.md).

**IssueGroup** — one or more `DetectedIssue`s believed to share a single root cause,
correlated by resolving to the same `CodeLocation`. Produced by Planning. See
[12-types.md](12-types.md), [17-planning-engine.md](17-planning-engine.md).

**Local Development (RenderRight Desktop)** — the self-hosted execution environment,
where the browser and the RenderRight server share one machine, enabling the native
folder picker, real `git worktree` access, and real `localhost` dev-server analysis. See
[28-local-vs-cloud.md](28-local-vs-cloud.md).

**Milestone** — the project's own development-phase naming convention (M1 through M10,
then v1–v3+ "productization" phases). See the appendix milestone timeline.

**Native Folder Picker** — the server-spawned, real OS-native "Select Folder" dialog
(PowerShell `FolderBrowserDialog` on Windows, `osascript` on macOS, `zenity`/`kdialog`
on Linux) that Local Development mode uses instead of any browser-based file picker. See
[28-local-vs-cloud.md](28-local-vs-cloud.md).

**Orchestrator** — `core/src/orchestrator/stateMachine.ts`'s `runPipeline` function: the
composition root that sequences every engine and drives the state machine. See
[10-orchestrator.md](10-orchestrator.md).

**Planning Engine** — the correlation-and-sequencing stage that groups `DetectedIssue`s
into `IssueGroup`s, detects conflicts, and decides repair order — deterministically, by
`CodeLocation` equality, not AI. Physically implemented in
`core/src/engines/detection/planner.ts`. See
[17-planning-engine.md](17-planning-engine.md).

**Playground** — the "Lumen Playground" fixture app (`playground/`), a small React +
Tailwind site with exactly three intentionally seeded visual defects, used as the real,
running target every deterministic engine's tests operate against. See
[`environment-contract.md`](environment-contract.md).

**ProposedPatch** — a candidate code change for an `IssueGroup`: a real unified diff,
produced by the Repair engine (or, for the one AI-generated case, the Design Review
Implement flow). See [12-types.md](12-types.md).

**Repository Reality Rule** — the project's own stated discipline of verifying claims
against the live repository before acting on them, rather than trusting an earlier
design document's description once the code has since diverged. Referenced explicitly
in [`repo-state.md`](repo-state.md) and [`milestone-6-repository-briefing.md`](milestone-6-repository-briefing.md).

**RepairAttemptContext** — structured retry context the orchestrator constructs from a
rejected `ReviewResult` or failed `VerificationResult`, passed back into Repair on a
retry so it knows which strategy to exclude. See [12-types.md](12-types.md).

**RepairPlan** — Planning's complete output: `{ groups, repairOrder, rationale,
conflicts }`. See [12-types.md](12-types.md).

**Reviewer** — the deterministic, structural-consistency-checking stage between Repair
and Verification. Physically implemented inside `core/src/engines/repair/`. See
[19-reviewer-engine.md](19-reviewer-engine.md).

**RenderRight Cloud** — the hosted execution environment (Railway, Fly.io), where
GitHub Repository mode is the intended way to use the product, and Local Development
mode is honestly, gracefully unavailable rather than disabled or broken. See
[28-local-vs-cloud.md](28-local-vs-cloud.md).

**RunCapture** — one route+viewport observation: the screenshot file plus every
relevant element's geometry. Produced by the Screenshot engine. See
[12-types.md](12-types.md).

**RunState** — the closed union of every state the orchestrator's state machine can
occupy (13 total). See [11-state-machine.md](11-state-machine.md).

**RunSummary** — the final report tallying a run's outcome, with four distinct,
non-overlapping ID lists for the four categorically different ways a group can fail to
be verified. See [12-types.md](12-types.md).

**SourceReference** — one specific location in source code relevant to a defect's root
cause, tagged `role: 'template' | 'data'` and carrying the `groupingKey`/`editTarget`
split. See [12-types.md](12-types.md).

**Verification** — the empirical, real-provisioning pipeline stage that actually boots a
patched instance of the application and re-runs the real detectors against it, rather
than trusting a patch on the strength of review alone. See
[20-verification-engine.md](20-verification-engine.md).

**VerifiedRepair** — one repaired `IssueGroup`'s complete evidence trail — `{ group,
patch, review, verification }` — assembled by the orchestrator the moment verification
passes. The GitHub engine's sole unit of evidence for a Pull Request. See
[12-types.md](12-types.md).

**Web (`web/`)** — the Next.js 15 App Router product wrapping `core` into a deployable
web application. See [06-folder-structure.md](06-folder-structure.md),
[23-ui-architecture.md](23-ui-architecture.md).
