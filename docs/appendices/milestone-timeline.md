# Appendix — Milestone Timeline

Reconstructed from `git log --oneline --all`, `git tag`, and the pre-existing
`docs/repo-state.md` and `docs/milestone-6-repository-briefing.md`. Ten numbered
milestone tags exist (`milestone-1` through `milestone-10`), plus three
productization-phase tags (`productization`, `productization-v2`, `v0.1.0`) — the most
recent "v3 productization" work, described below, has no tag yet as of this handbook's
writing, consistent with this project's own "tagging happens at merge" convention.

## Phase 0 — Playground scaffold (`milestone-1`)

Vite + React + TypeScript + Tailwind scaffold: routing/page shells, `Navbar`,
`FeatureBadges`, `Hero`, `ProductGrid`, `ProductCard`, `Footer`, product data, and local
SVG placeholders. The fixture app's three seeded defects (see
[`environment-contract.md`](../environment-contract.md)) were baked in from this phase's
start, not added later.

## M2 — Orchestration skeleton (`milestone-2`)

npm workspaces monorepo setup (`playground` + `core`), the shared type contracts, the
orchestrator state machine and run logger, the CLI entrypoint, and three stub engines
returning fixture data modeling the known defects. Orchestrator tests, root README, and
`.claude/launch.json` all date to this phase.

## M3 — Real Screenshot Engine (`milestone-3`)

Playwright added as a real dependency; screenshot config and capture logic; in-page DOM
geometry extraction; the Vitest global setup/teardown for the Playground server — this
is where `core/tests/setup/playgroundServer.ts` was born. See
[14-screenshot-engine.md](../14-screenshot-engine.md).

## M4 — Real Detection Engine (`milestone-4`)

Renamed `flex-overlap` → `horizontal-overflow`; shared overflow-measurement helper and
confidence scoring; the three real detectors; detector registry wiring; unit and
integration tests; a later fix correcting horizontal-overflow's semantics ("geometry
overflow alone isn't visual overflow"). See [15-detection-engine.md](../15-detection-engine.md).

## M5 — Real Code Intelligence Engine (`milestone-5`)

The AST-based Playground component source index; the `Resolver` interface plus a
fallback safety net; the three real resolvers; resolver registry wiring; unit and
integration tests; a Repair-stub fix for the new `CodeLocation` shape. See
[16-code-intelligence.md](../16-code-intelligence.md).

## M6 — Real Planning Engine (`milestone-6`)

Shared-type migration; the batch Code Intelligence entrypoint plus `primary` reference
tagging; `LOCATING` repositioned as a top-level batch step ahead of `PLANNING`; the real
deterministic Planning engine (grouping by `CodeLocation`, conflict detection, repair
ordering, templated rationale); [`repo-state.md`](../repo-state.md) and
[`milestone-6-repository-briefing.md`](../milestone-6-repository-briefing.md) both date
to this phase; tests for real Planning and batch `LOCATING`. See
[17-planning-engine.md](../17-planning-engine.md).

## M7 — Real Repair Engine (`milestone-7`)

`SourceReference.primary` split into `groupingKey`/`editTarget`; `fileAccess.ts` and
`diffGeneration.ts`; the `RepairStrategy` contract and three real deterministic
strategies; registry-driven Repair entrypoint; the `REPAIRING → FAILED_ISSUE` edge and
`RepairAttemptContext`; tests; a cleanup pass scrubbing remaining "primary" references
from comments. See [18-repair-engine.md](../18-repair-engine.md).

## M8 — Real Reviewer Engine (`milestone-8`)

`ReviewFinding`, `ReviewResult.findings`, a readonly `ProposedPatch`; the shared
`diffHeaderParsing.ts` helper; three real `ReviewCheck` implementations plus a registry;
the real Reviewer entrypoint; tests. See [19-reviewer-engine.md](../19-reviewer-engine.md).

## M9 — Real Verification Engine (`milestone-9`)

A restructured `VerificationResult`; `environmentErrorGroupIds` and `VerificationOutcome`;
the verification-port constant and a Screenshot-engine capability addition; real
environment provisioning and baseline comparison; the evaluation module
(`reRunDetectors`/`compareAgainstBaseline`); the real Verification entrypoint and
orchestrator branching; two real hardening fixes discovered post-implementation
(ephemeral-port-per-attempt to eliminate a real observed port collision; Windows
worktree-teardown hardening against file-handle release races); tests. See
[20-verification-engine.md](../20-verification-engine.md).

## M10 — Real GitHub Engine (`milestone-10`)

`VerifiedRepair`, `PrResult`, `IssueResult`, `GitHubOutcome`, `RunSummary.githubOutcome`;
`titleGeneration.ts`'s rule table; the content-assembly modules; `renderToMarkdown.ts`;
real Octokit integration (`githubClient`, `createPullRequest`, `createIssue`); the real
`github/index.ts` entrypoint and orchestrator wiring; the full test suite. **This
completes the "one deterministic subsystem per milestone" sequence** — every one of the
eight deterministic engines (Screenshot, Detection, Code Intelligence, Planning, Repair,
Reviewer, Verification, GitHub) is now real, not stubbed. See
[21-github-engine.md](../21-github-engine.md).

## v1 productization (`productization`)

The `web/` Next.js workspace is introduced for the first time. Additive `core` changes
to support the web layer; workspace wiring and a build-config fix; live-preview
evidence; the Design Review Engine's first implementation; Repair's `'ai-generated'`
seam filled in for the first time (Design Review's Implement flow); the first
end-to-end web UI, from repository picker through the Implement action.

## v2 productization (`productization-v2`)

BYOK provider abstraction and GitHub OAuth token support added to `core`. On the web
side: a local folder browser, GitHub OAuth mode, a Settings page, and deployment
preparation.

## v3 productization (current, untagged)

Fixed `tailwind.config.ts`'s `require()` call breaking under Next.js's ESM config
loader; replaced a broken GitHub-sign-in redirect with an honest "GitHub sign-in isn't
set up" message; containerized the product for real deployment (this is where
`Dockerfile`, `docker-entrypoint.sh`, `fly.toml`, `railway.json`, `DEPLOYMENT.md`,
`.dockerignore`, and `.gitattributes` all first appear); fixed Auth.js to trust the
reverse proxy's `Host` header in production; documented the `AUTH_URL` requirement and
Railway's one-volume-per-service limit; replaced Local Mode's raw filesystem tree with a
VS Code-style project picker, then with a real native OS folder dialog; and — the most
recent milestone in this phase — reframed Local Development as "RenderRight Desktop,"
codifying the two-execution-environment product architecture documented in
[28-local-vs-cloud.md](../28-local-vs-cloud.md).

## The one-subsystem-per-milestone pattern, as evidence

This timeline is itself evidence for a claim [13-engineering-philosophy.md](../13-engineering-philosophy.md)
makes about this project's own development discipline: every milestone from M3 through
M10 followed an identical shape — one engine goes from stub to real, with its own real
tests, in the same change, never partially implemented and never left untested. The
`core` package was built and fully tested end-to-end as a standalone CLI tool for ten
full milestones *before* any web UI existed at all — visible directly in the git log,
where every commit up through M10 touches only `core/` and `playground/`, and `web/`
doesn't appear until the v1 productization phase.
