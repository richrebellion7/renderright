# 34 — Limitations

This chapter consolidates every genuine, acknowledged limitation documented across this
handbook into one honest list. Nothing here is speculative — every entry links to the
chapter where it was originally established, with real evidence (a test, a code comment,
or a directly-observed platform constraint).

## Coverage limitations

- **Exactly three defect categories are currently detectable**: missing-image,
  text-overflow, horizontal-overflow. A defect outside these three produces silent zero
  detections — Detection has no generic "something looks wrong" fallback, by design (see
  [15-detection-engine.md](15-detection-engine.md)). Extending coverage requires adding
  a new detector, resolver, and repair strategy as a matched set (see each engine's own
  "how to extend" section).
- **A defect type with no registered Repair strategy is honestly reported, never
  force-fit.** `NoConfidentRepairError`, tallied separately in
  `RunSummary.noStrategyGroupIds` — see [18-repair-engine.md](18-repair-engine.md).
- **The harder cross-`CodeLocation` correlation case** (one root cause manifesting
  across genuinely different source locations) is not solved by Planning's current
  identical-location grouping, and — per the architecture review that designed
  Planning — is deliberately not designed for speculatively until it's a real, observed
  problem. See [17-planning-engine.md](17-planning-engine.md).

## Type-system residue, kept deliberately

- **`LayoutUnderstanding`** remains defined in `core/src/types/index.ts` but is
  deliberately never implemented — a documented decision record, not an oversight. See
  [12-types.md](12-types.md), [13-engineering-philosophy.md](13-engineering-philosophy.md).
- **`ProposedPatch.strategy: 'ai-generated'`** existed as a typed seam for two full
  milestones before Design Review's Implement flow became its first real producer — a
  deliberate "design the seam, don't build the feature until needed" pattern, not
  dead code. See [18-repair-engine.md](18-repair-engine.md), [22-design-review-ai.md](22-design-review-ai.md).
- **`AlreadyFixedIssueType`** (Design Review's `types.ts`) is exported but never
  referenced anywhere in the engine — a small, real dead-code vestige worth a future
  cleanup pass, distinct from the deliberate seams above.
- **`ProviderAuthError` and `MissingProviderConfigError`** (Design Review) are declared
  and documented but never actually thrown by any provider implementation — the
  behaviors they describe happen through other paths (an SDK's own rejection, an
  explicit `undefined` check), but these specific classes are never constructed.

## A real, unresolved architecture discrepancy

- **`core/src/engines/designReview/categories/` is an empty directory**, despite header
  comments describing "five discrete, real provider calls, one per category." The
  actual implementation is a single parameterized `buildPrompt(category, ...)` function
  plus a lookup table, both living inline in `index.ts` — not a per-category file split.
  This is reported here exactly as found, not glossed over: it should be resolved
  deliberately (delete the stale directory, or actually populate it) by whoever next
  touches this engine. See [22-design-review-ai.md](22-design-review-ai.md).

## Storage and resource-growth limitations

- **No database, no query capability beyond "read every JSON file and sort in
  memory."** Fine at the tool's intended scale, not fine at high-traffic
  multi-tenant scale. See [29-storage.md](29-storage.md).
- **No file locking on `runStore.ts` writes** — a genuine (if not currently
  triggerable, given the run lifecycle's linear shape) last-write-wins race is possible
  if two async completion paths ever wrote the same `runId` concurrently.
- **The in-process live-run registry has no eviction** — `forgetRun` exists, is never
  called, and the registry grows unboundedly for the server process's lifetime. See
  [29-storage.md](29-storage.md), [33-performance.md](33-performance.md).
- **Railway allows only one persistent volume per service** — a real, external platform
  constraint, not a RenderRight design choice. On Railway specifically, only run
  history/settings persist across restarts; captured screenshots in old run records do
  not. Fly.io, configured identically in this repo, doesn't have this limitation. See
  [30-deployment.md](30-deployment.md).

## Security limitations, disclosed rather than hidden

- **The BYOK encryption key, when unset via environment variable, is generated once and
  stored in plaintext hex on the same filesystem it protects** — sufficient for a
  genuinely single-user, single-machine self-host; anyone with filesystem access to the
  data directory can decrypt the key in this case. See [26-byok.md](26-byok.md),
  [32-security.md](32-security.md).
- **The GitHub PR flow has no rollback for a partially-completed operation** — a branch
  pushed successfully followed by a failed `pulls.create` call leaves an orphaned branch
  on the remote with no compensating cleanup. See [21-github-engine.md](21-github-engine.md).
- **No branch-name collision detection** — PR branch names are
  `renderright/fix-<Date.now()>`; two runs completing in the same millisecond (not
  realistically triggerable in normal use, but a real gap) would collide at the git
  level with no retry.

## Product-scope limitations, deliberately drawn

- **Local Development mode only works self-hosted, or on a machine with a real
  graphical desktop session** — not a bug, a physical constraint (see
  [28-local-vs-cloud.md](28-local-vs-cloud.md)). On a headless cloud deployment, it's
  detected and honestly disabled, never silently broken.
- **RenderRight never merges automatically, and never touches the GitHub Git Data API**
  — every code change requires an explicit human "Confirm & Create PR" action. See
  [21-github-engine.md](21-github-engine.md).
- **Design Review's model output is non-deterministic by design** — the one place in
  the entire codebase where that property is accepted rather than engineered away,
  because the underlying question has no single correct, provable answer. See
  [13-engineering-philosophy.md](13-engineering-philosophy.md), [22-design-review-ai.md](22-design-review-ai.md).
- **No caching of AI provider calls** — every Design Review run and every Implement
  action makes genuine, billed API calls, with no memoization even for identical inputs.

## What this list is, and isn't

This is a record of real, currently-true gaps — not a roadmap and not a criticism of the
engineering. Several of these (the AI seams, `LayoutUnderstanding`) are evidence of
disciplined, deliberate scoping rather than incompleteness. Where a limitation is a real
platform constraint (Railway's volume limit) rather than a RenderRight design choice,
this chapter says so explicitly rather than implying it's a fixable software bug.
[35-future-roadmap.md](35-future-roadmap.md) covers which of these, if any, naturally
warrant future work.

## See also

Every chapter this list links into carries the full original context — this chapter is
an index, not a replacement for reading them.
