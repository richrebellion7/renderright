# Appendix — Architecture Decision Records

Each ADR below documents one real decision found in this repository — the decision, the
alternatives genuinely considered, why they were rejected, and what would have to change
for the decision to be revisited. These are reconstructed from the codebase's own
comments and, where available, real architecture-review documents — not invented
after the fact.

---

## ADR-1: Planning is deterministic, correlating by `CodeLocation` equality, not AI

**Status**: Accepted (reversing an earlier decision).

**Context**: An earlier design (the "Agentic Addendum") proposed an LLM-based Planner to
group related `DetectedIssue`s into logical defects, because at the time no
deterministic signal for "are these related" existed.

**Decision**: Group by whether two issues resolve to the same `CodeLocation` (via each
`SourceReference`'s `groupingKey` flag) — a fact Code Intelligence already computes with
certainty, not an inference.

**Alternatives considered and rejected**: an LLM judging semantic/visual similarity from
screenshots (rejected: non-deterministic, unverifiable, and strictly less precise than a
fact already available); grouping by `DetectedIssue.type` (the original stub's
approach — rejected as a latent bug, not just a limitation: it only produced correct
results because the current fixture happens to have one location per type).

**Consequences**: This decision forced a real reordering of the state machine — Code
Intelligence's `LOCATING` step had to move from per-group/post-Planning to
batch/pre-Planning, since grouping needs every issue's location before it can group
anything.

**Would be revisited if**: a genuinely observed case of one root cause manifesting
across multiple, *different* `CodeLocation`s that `componentHierarchy`-based correlation
also can't resolve — and even then, per the governing document, hierarchy-based
deterministic correlation should be exhausted first.

See [17-planning-engine.md](../17-planning-engine.md), [`repo-state.md`](../repo-state.md).

---

## ADR-2: Repair uses a registry of deterministic strategies, not AI patch generation

**Status**: Accepted, with a designed-but-dormant AI-assisted seam.

**Context**: Every currently-known defect type (missing-image, text-overflow,
horizontal-overflow) has an exact, structurally-verifiable fix.

**Decision**: A registry of `RepairStrategy` implementations, each with a real
structural `matches()` precondition and an AST-located, string-spliced `generate()`.
`ProposedPatch.strategy: 'ai-generated'` exists as a typed seam, unused until Design
Review's Implement flow became its first real producer.

**Alternatives considered and rejected**: generic LLM-based patch generation for every
defect (rejected: unverifiable without real execution, and unnecessary when a
provably-correct deterministic transform already exists for every known case).

**Consequences**: A defect type with no registered strategy fails honestly
(`NoConfidentRepairError`, tallied separately in `RunSummary.noStrategyGroupIds`) rather
than being force-fit or silently ignored.

**Would be revisited if**: a real, observed case of genuine repair-strategy ambiguity
arises (multiple structurally-valid fixes for one defect) — explicitly named in
`repo-state.md` as the one place AI might legitimately help Repair, and explicitly not
designed for until that happens.

See [18-repair-engine.md](../18-repair-engine.md).

---

## ADR-3: Verification re-provisions and re-executes for real, never reasons statically

**Status**: Accepted.

**Context**: A patch that is structurally correct (passes the Reviewer's checks) could
still fail to actually fix the defect, or introduce a regression.

**Decision**: Provision a real, separately-running, patched instance (`git worktree`,
dev server, headless browser) and re-run the same real detectors that found the original
defect against it.

**Alternatives considered and rejected**: a pixel-diff similarity threshold (rejected:
cannot explain *why* two renders differ, cannot distinguish benign rendering variance
from a genuine regression — kept in the type contract as supplementary,
never-authoritative evidence only); trusting the Reviewer's structural approval alone
(rejected: structural consistency and actual correctness are different questions —
see [19-reviewer-engine.md](../19-reviewer-engine.md)'s explicit boundary).

**Consequences**: Verification is the single most expensive stage per group. A
dedicated environment-vs-content failure classification (a second, clean-baseline
provisioning attempt, only run lazily on a failure) exists specifically so
infrastructure failures are never misreported as content failures.

See [20-verification-engine.md](../20-verification-engine.md).

---

## ADR-4: A single persistent Docker container, never serverless

**Status**: Accepted, with Vercel explicitly evaluated and rejected.

**Context**: The product needs real `git worktree` operations, Playwright, multi-minute
pipeline runs, and in-process SSE registries that require the request starting a run and
the request streaming it to land on the same process.

**Decision**: One always-on container, deployed to Railway (primary) or Fly.io
(documented alternative) — both real persistent-container platforms with volume
support.

**Alternatives considered and rejected**: Vercel serverless Functions (rejected on four
independently sufficient grounds: execution-time caps, no shared memory across
instances for the in-process SSE registry, an ephemeral per-invocation filesystem
incompatible with real `git worktree`/JSON persistence, and Local Development mode's
own colocation requirement).

**Consequences**: A `vercel.json` remains in the repo, correctly configured for what
Vercel *does* support, in case a future control-plane/worker-split architecture is ever
deliberately pursued as its own project — not a stepping stone toward one.

See [05-complete-architecture.md](../05-complete-architecture.md), [30-deployment.md](../30-deployment.md).

---

## ADR-5: Local Development mode uses a server-spawned native OS dialog, never a browser API or an in-app filesystem browser

**Status**: Accepted, after two real course corrections.

**Context**: No browser API can return a real absolute filesystem path to JavaScript —
a permanent security boundary, not a temporary gap. An earlier implementation worked
around this by having the server render its own filesystem as a browsable tree — fine
self-hosted, but exposing on a shared/cloud deployment.

**Decision**: The server (which, in Local Development's only coherent use case, shares a
machine with its own user) spawns a genuinely native OS folder dialog
(`FolderBrowserDialog` on Windows, `osascript` on macOS, `zenity`/`kdialog` on Linux) —
exactly how an Electron app like VS Code calls its OS's picker directly rather than
rendering one in the DOM.

**Alternatives considered and rejected**: `showDirectoryPicker()`/`<input webkitdirectory>`
(rejected: cannot return a real path, by design, in every browser); an in-app
server-side directory-browsing UI (rejected: unsafe on any shared/cloud deployment,
inconsistent with "never render a directory-navigation UI" once reconsidered); a
local-agent/companion-process architecture bridging a hosted page to `localhost`
(rejected: disproportionate — a real cross-origin pairing/auth problem and a
mixed-content problem, solving something nobody had actually asked for); an upload
architecture (rejected: would mean running arbitrary uploaded code on shared
infrastructure, and would break the "analyze your real, live working copy" promise).

**Consequences**: Local Development mode is only offered where a real capability check
(`checkNativePickerAvailability`) confirms it can work — never disabled as a UI
after-thought, never silently broken.

See [28-local-vs-cloud.md](../28-local-vs-cloud.md).

---

## ADR-6: RenderRight Desktop and RenderRight Cloud are two equally first-class product surfaces, never one degraded relative to the other

**Status**: Accepted, reversing an earlier "disabled card" implementation.

**Context**: Local Development mode structurally cannot work from a cloud deployment —
a real networking fact (no route from a cloud container to a developer's `localhost`),
not a picker limitation. An earlier implementation reflected this by graying out and
disabling the Local Development mode card on cloud deployments.

**Decision**: Neither mode card is ever visually demoted. A cloud deployment identifies
itself with a small, neutral badge. Selecting Local Development on a cloud deployment
proceeds normally and shows an inviting, neutral panel explaining how to run RenderRight
Desktop instead — never "unavailable," "cannot," or "unsupported."

**Alternatives considered and rejected**: the disabled-card approach itself (rejected on
reconsideration: technically honest but read as a broken product, and inconsistent with
how GitHub Repository mode already handles an analogous "not configured here" case).

**Consequences**: Matches the established pattern of e.g. Docker Desktop vs. Docker Hub,
or VS Code Desktop vs. GitHub Codespaces — two legitimate ways to run the same product,
neither a lesser fallback.

See [02-project-vision.md](../02-project-vision.md), [28-local-vs-cloud.md](../28-local-vs-cloud.md).

---

## ADR-7: BYOK settings are encrypted at rest with a documented, honestly-limited security model

**Status**: Accepted.

**Decision**: AES-256-GCM encryption for the stored API key, with the encryption key
sourced from `SETTINGS_ENCRYPTION_KEY` if set, or auto-generated and persisted in
cleartext hex if not.

**Alternatives considered and rejected**: no encryption at all (rejected — the key
should never sit in plaintext JSON even for a self-hosted tool); requiring
`SETTINGS_ENCRYPTION_KEY` unconditionally (rejected — would add a mandatory setup step
for a single-user self-host that doesn't need it); a real secrets-manager integration
(rejected as premature for the product's current self-hosted scope — explicitly named
as the correct hardening step for anything beyond a personal instance, not built
speculatively ahead of that need).

**Consequences**: explicitly, honestly documented as "not a substitute for a real
secrets manager in true multi-tenant production," rather than oversold.

See [26-byok.md](../26-byok.md), [32-security.md](../32-security.md).

---

## ADR-8: `stopBeforeGitHub` defers PR creation to an explicit user action

**Status**: Accepted.

**Context**: `runPipeline`'s original design (before any web product existed) called the
GitHub engine automatically at the end of every run.

**Decision**: The web layer always passes `stopBeforeGitHub: true`, so a run completes
with an honest `{ kind: 'no-artifact', reason: '...deferred' }` placeholder, and PR
creation happens later via an explicit, separate API call using the same already-produced
`verifiedRepairs`.

**Alternatives considered and rejected**: keeping automatic PR creation and having the
web layer just not show the results until after it happened (rejected — a developer
should be able to review results before a PR is opened on their behalf, not after);
adding a second, web-specific pipeline entrypoint (rejected — an unnecessary
duplication when a single additive option on the existing function accomplishes the same
thing).

**Consequences**: This is the clearest single example of this project's "additive
extension, never rewrite a stable core" value — the CLI's own behavior is completely
unaffected, since it never sets this option.

See [09-pipeline.md](../09-pipeline.md), [10-orchestrator.md](../10-orchestrator.md),
[13-engineering-philosophy.md](../13-engineering-philosophy.md).
