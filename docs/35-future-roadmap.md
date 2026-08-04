# 35 — Future Roadmap

This chapter is deliberately conservative. Consistent with
[13-engineering-philosophy.md](13-engineering-philosophy.md)'s Value 2 ("don't design
for hypothetical future requirements"), it does not propose speculative new features —
it identifies where the codebase's own documented seams, explicitly-deferred decisions,
and real architecture-review documents already point, and separates those from genuinely
open-ended possibilities that should wait for a real, observed need before being built.

## Work the codebase has already prepared a seam for

These aren't proposals — they're documented, designed-but-dormant extension points a
future engineer can activate without redesigning anything:

- **A real AI-assisted Repair fallback strategy**, for the narrow case Planning's own
  architecture review identifies as the one place AI might legitimately help: genuine
  repair-strategy ambiguity, where a location resolves correctly but more than one
  sensible fix exists (e.g. "fix the parent flex container vs. fix each child"). The
  `ProposedPatch.strategy: 'ai-generated'` type, the Reviewer's already-generic
  (strategy-agnostic) check registry, and the precedent set by Design Review's Implement
  flow (see [22-design-review-ai.md](22-design-review-ai.md)) mean this could be added
  as a new, lower-precedence entry in `strategyRegistry.ts` without touching
  `proposePatch`'s dispatch logic at all. Per the governing architecture review: "worth
  remembering for whenever Repair stops being a stub, and not worth designing for
  speculatively before it's a real, observed problem" — this remains true today for the
  same reason.
- **Hierarchy-based correlation for the harder cross-location grouping case.**
  `ComponentHierarchyEntry[][]` is already computed deterministically by Code
  Intelligence; Planning's architecture review explicitly names this as the
  strictly-better-than-AI next step once the identical-`CodeLocation` case stops being
  sufficient — "if two groups' locations sit under a shared ancestor component, that's a
  strong, still-fully-deterministic hypothesis worth generating before reaching for
  anything probabilistic." See [17-planning-engine.md](17-planning-engine.md).
- **A second git-hosting-provider engine** (GitLab, Bitbucket, self-hosted Git). The
  GitHub engine's own chapter documents exactly how narrow the provider-specific surface
  already is — `octokit/githubClient.ts` and the two REST-call modules — with
  `titleGeneration.ts`, every `contentAssembly/*` module, and `renderToMarkdown.ts`
  already fully provider-agnostic. See [21-github-engine.md](21-github-engine.md)'s "how
  to extend" section for the exact blast radius.
- **A resolved, non-empty `core/src/engines/designReview/categories/` directory** — or,
  equally legitimately, its deliberate deletion. This is a real, currently-open
  discrepancy (see [34-limitations.md](34-limitations.md)) that should be resolved
  deliberately rather than left ambiguous the next time this engine is touched.

## Directions this handbook's own research surfaced as plausible but explicitly not designed for

- **A RenderRight Desktop packaged application** (Electron or similar), giving the
  self-hosted "RenderRight Desktop" side of [28-local-vs-cloud.md](28-local-vs-cloud.md)
  a real installable identity rather than "clone the repo and run `npm run dev`." This
  was explicitly considered and explicitly deferred during the Local-vs-Cloud redesign
  as "a coherent long-term direction... but a much larger investment (packaging,
  code-signing, auto-update) than the actual problem required" at the time.
- **Registry eviction for `runRegistry.ts`'s live-run buffer** (actually wiring up the
  already-exported but unused `forgetRun`) — a real, low-risk, small-scope fix for the
  unbounded-memory-growth characteristic documented in
  [29-storage.md](29-storage.md)/[34-limitations.md](34-limitations.md), worth doing
  before this product runs as a long-lived, high-traffic public instance rather than a
  personal or small-team deployment.
- **A real secrets-manager integration for BYOK**, for any deployment beyond a personal
  self-host — the codebase's own documentation already names `SETTINGS_ENCRYPTION_KEY`
  sourced from a real secret store as the recommended hardening step; a deeper
  integration (e.g. a cloud KMS) would be the next step up from that, only warranted if
  RenderRight is ever operated as genuine multi-tenant infrastructure rather than
  self-hosted or single-operator-hosted.

## What this roadmap deliberately does not include

Anything not grounded in an actual seam, an actual architecture-review document, or an
actual documented limitation in this codebase. In keeping with the project's own
engineering discipline, this handbook declines to invent a product roadmap — that's a
product-management decision for whoever owns RenderRight next, informed by real user
need, not a documentation exercise's job to predict.

## See also

[13-engineering-philosophy.md](13-engineering-philosophy.md), [17-planning-engine.md](17-planning-engine.md),
[18-repair-engine.md](18-repair-engine.md), [21-github-engine.md](21-github-engine.md),
[22-design-review-ai.md](22-design-review-ai.md), [28-local-vs-cloud.md](28-local-vs-cloud.md),
[34-limitations.md](34-limitations.md)
