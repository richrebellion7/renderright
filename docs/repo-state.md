# RenderRight — Milestone 6 Architecture Review
**Subject: Planning Engine**
Architecture review only, per your instruction — no implementation guidance, no Claude Code content, no code. This is meant to be argued with, not executed.

---

## Central finding, stated up front

The repository briefing contains one fact that should drive almost everything below, and I don't think it's been named explicitly yet: **Code Intelligence already solved most of Planning's grouping problem, deterministically, as a side effect of doing its own job well.**

The evidence is in Section 9 of the briefing: all 4 real text-overflow observations resolve to *byte-identical* `CodeLocation` output. That's not a coincidence and it's not a narrow fact about this one defect — it's a direct, provable consequence of Milestone 5's design (one shared source index per run, deterministic AST resolution). It means: **two `DetectedIssue` observations are the same logical defect if and only if they resolve to the same `CodeLocation`.** That's a precise, deterministic, already-implemented signal — not something Planning needs to reason its way toward with an LLM, semantic similarity, or heuristics over screenshots.

This single fact reshapes the answers to almost every question you asked, so I'm leading with it rather than burying it in Section 5.

---

## 1. The true responsibilities of Planning, given the repository's current state

- **Correlate raw observations into logical issue groups**, using `CodeLocation` equality (and, for the harder case below, `componentHierarchy` overlap) as the correlation key — not issue `type`, not semantic reasoning, not AI judgment.
- **Detect conflicts between groups** whose target locations overlap — e.g., two groups whose `CodeLocation.references` touch the same file and overlapping line ranges. This isn't in the current design at all (see Section 11), but it's a real responsibility once you consider that Repair will eventually apply patches per group, independently, likely against independent worktrees — two patches racing for the same lines is a correctness problem Planning is the only stage positioned to catch, since it's the only stage that sees all groups at once.
- **Decide repair order**, deterministically, from evidence already available (e.g., group with more corroborating observations first, since more observations is itself weak evidence of higher confidence; or a simple topological ordering if conflicts are detected and can't be merged).
- **Produce an auditable rationale per group** — today, a templated, deterministic explanation is sufficient and preferable (see Section 3), not a required LLM output.
- That's the whole list. Planning is a **correlation and sequencing** stage, not a reasoning-from-scratch stage — the reasoning it might have needed to do (was I looking at one bug or three?) has already been answered by Code Intelligence's output, if Planning is allowed to see it.

---

## 2. What does NOT belong in Planning

- **Source resolution.** Planning must never parse source, call the TypeScript compiler API, or re-derive a file/line location. If it needs a location, it asks Code Intelligence's output for one — it never computes one itself. (This constraint only becomes meaningful once Code Intelligence runs *before* Planning — see Section 5.)
- **Patch/diff generation or repair strategy selection.** That's Repair's job entirely. Planning decides *what should be fixed together*, never *how*.
- **Patch critique.** That's the Reviewer's job. Planning's rationale explains why observations were grouped, not whether a later patch is good.
- **Pixel verification.** Not Planning's concern at all.
- **PR/branch/commit mechanics.** Not Planning's concern at all.
- **The confidence-based auto-approve-vs-ask-user decision.** This was flagged as a future product direction several milestones ago and explicitly deferred to a gate near PR generation. Nothing about this review changes that — Planning can and should *surface* confidence per group, but the policy decision of what confidence threshold triggers a user prompt belongs at the approval gate, not inside grouping logic. Baking it into Planning would couple a product policy to a correlation algorithm for no benefit.
- **Detecting new visual issues.** Obviously Detection's job, but worth stating because a sufficiently "smart" Planning implementation might be tempted to re-examine evidence and second-guess Detection's findings. It shouldn't — that's scope bleed in the other direction.

---

## 3. Should Planning be deterministic, AI-assisted, or AI-driven?

**Deterministic, for the correlation function specifically — and I think this is not a close call given what Milestone 5 actually built.** The original Agentic Addendum proposed an LLM-based Planner specifically because, at the time it was written, there was no deterministic signal available for "are these observations related." That premise is now false. Grouping-by-identical-`CodeLocation` is strictly better than an LLM guessing from screenshots: it's free, instant, perfectly reproducible, and — critically — it's *precise* in a way "does the AI think these look related" structurally cannot be, because it's answering the question Code Intelligence was already built to answer with certainty.

This is worth stating plainly since it reverses an earlier design decision made several milestones ago: **the case for an AI-based Planner has not survived contact with what Milestone 5 actually produced.** That's not a failure of the original Addendum — it was a reasonable proposal before the evidence existed. It's exactly the kind of thing the Repository Reality Rule exists to catch.

Where I'd stop short of "never any AI in Planning, full stop": the harder correlation case — one root cause manifesting across *different* `CodeLocation`s (e.g., a shared parent bug independently affecting several unrelated child components) — isn't solved by identical-location grouping, and isn't automatically solved by anything deterministic either. But notice: Milestone 5 already produced a second deterministic signal that covers a meaningful chunk of this harder case too — `componentHierarchy`. If two groups' locations sit under a shared ancestor component, that's a strong, still-fully-deterministic hypothesis worth generating before reaching for anything probabilistic. I'd treat AI as a last resort for a narrow residual case (locations that share neither identity nor a hierarchy relationship, but a human would still recognize as related) — and I'd want to see this system actually encounter that case in practice before building for it, rather than designing it in speculatively now. Don't default to AI; the deterministic signals you already have are unusually strong for this domain, precisely because Code Intelligence was designed carefully.

**Repair-order sequencing** and **conflict detection**: also fully deterministic — both are graph/set operations over already-known data (locations, line ranges, observation counts).

**Rationale text**: templated and deterministic is sufficient today, given how structured the inputs are (component name, role, file, hierarchy are all known values, not vague signals) — a template like "N observations across {routes} resolve to {component} at {file}:{lines}; grouped because Code Intelligence resolved them to the same source location" is accurate, auditable, and costs nothing. I'd only reach for generated language once repair-strategy ambiguity (see Section 10) is a real, encountered problem, not before.

---

## 4. Challenging the original design's assumptions

| Original assumption | Verdict | Why |
|---|---|---|
| Planning should be LLM-based (Addendum) | **Rejected** for grouping | Superseded by Code Intelligence's deterministic output — see Sections above. |
| Planning runs once, before Code Intelligence (current state machine order) | **Rejected** | See Section 5 — this ordering made sense before Code Intelligence existed to inform grouping; it no longer does. |
| Grouping should reflect semantic/visual similarity | **Revised** | Shared `CodeLocation` is a strictly more precise proxy for "same root cause" than anything semantic-similarity-based could offer, given what's actually available. |
| `IssueGroup` is the right boundary abstraction | **Confirmed**, with enrichment | See Section 6. |
| A multimodal `LayoutUnderstanding` call should feed Planning (Addendum) | **Rejected, recommend formally retiring** | `componentHierarchy` (Milestone 5, deterministic, already computed) gives Planning the structural understanding this was meant to provide, without a vision call, without cost, without non-determinism. The `LayoutUnderstanding` type sitting unused in the shared types file is exactly the kind of the-plan-said-so residue the Repository Reality Rule should clean up rather than eventually implement out of inertia. |
| Confidence-gated auto-approval is Planning-adjacent | **Rejected** | Belongs at a later approval gate, not in correlation logic — see Section 2. |

---

## 5. Inputs and outputs — the contract with Code Intelligence and with Repair

**This is where the central finding has its biggest consequence.** If grouping should be based on `CodeLocation`, Planning cannot run *before* Code Intelligence — it has nothing to group on yet. The current pipeline order (`DETECTING → PLANNING → [per group: LOCATING → ...]`) has Code Intelligence running *after* Planning, once per group, inside a retry-eligible loop. I don't think that ordering survives this review.

**Proposed reordering:** `DETECTING → LOCATING (batch, per-observation) → PLANNING → [per group: REPAIRING → REVIEWING → VERIFYING]`.

Under this ordering:
- **LOCATING becomes a batch step**, run once against all 8 raw `DetectedIssue`s (using the shared source index exactly as Milestone 5 already built it), producing 8 `(issue, CodeLocation)` pairs — not something invoked per-group, and notably **not retry-eligible**, because AST resolution is deterministic: it either finds the node or it doesn't, and "revise and retry" doesn't mean anything for a lookup that isn't influenced by feedback the way patch generation is. Keeping it inside the per-group retry loop was importing Repair's retry semantics into a stage that has no use for them.
- **Planning's real input** becomes the full `Array<{ issue: DetectedIssue; codeLocation: CodeLocation }>` — not raw `DetectedIssue[]` alone, which was the original TDS's assumption and is no longer sufficient given what Planning actually needs to do its job.
- **Planning's output contract to Repair** should be a `RepairPlan` whose `IssueGroup`s are fully self-contained (see Section 6) — Repair should never need to look anything up elsewhere to act on a group.

This is a real change to a part of the system every prior milestone handoff has gone out of its way to protect (the state machine's shape). I'm not proposing it lightly, and it's exactly the kind of thing this review exists to surface before more is built on top of the current order. If there's a reason to keep Code Intelligence per-group and after Planning that I'm not weighing correctly, I'd want to hear it before this goes further — but as designed today, I think the current order actively fights against the deterministic-grouping approach that Milestone 5's own output makes possible.

---

## 6. Should `IssueGroup` remain the primary abstraction?

**Yes — but it needs to carry more than it does today.** I don't think a new abstraction between Code Intelligence and Repair is needed; `IssueGroup` is the right boundary, it's just currently under-specified for what Repair actually needs from it. Right now `IssueGroup` is `{ id, issueIds: string[], hypothesizedRootCause }` — Repair has to separately receive a `CodeLocation` alongside it (per the current per-group `LOCATING → REPAIRING` handoff). Under the reordering in Section 5, grouping *is* defined by shared location, so the location isn't external context Repair happens to also need — it's the thing the group *is*. It should live on the group directly: `IssueGroup { id, issueIds, codeLocation, hypothesizedRootCause, observationSummary }` (the last field covering the affected routes/viewports count, useful for both the rationale template and future confidence-gating policy without forcing a re-derivation from raw issues later).

This directly serves your Section 9 requirement: with the location embedded, **Repair's entire input contract becomes just `IssueGroup`** — it never needs to know an observation existed, never needs to call Code Intelligence, never needs anything Planning-specific. Verification and GitHub need even less. This is a cleaner decoupling than the system has today.

---

## 7. Should Planning modify, enrich, or replace existing shared types?

**Enrich, not replace, and one addition worth naming explicitly:**
- `IssueGroup`: enriched as above (embed `codeLocation`, add an `observationSummary`).
- `RepairPlan`: add a `conflicts` field (or similar) surfacing any detected location-overlap between groups — this doesn't exist today and Section 11 explains why it's a real gap, not a hypothetical one.
- `DetectedIssue` and `CodeLocation` themselves: no change needed — they already carry everything grouping needs (`route`/`viewport` for issue identity, `references`/`lineRange` for location comparison).
- `LayoutUnderstanding`: recommend explicitly deprecating/removing rather than eventually implementing, per Section 4 — carrying a shared type that nothing produces or will produce is worse than not having it, since it silently implies future work that this review argues against.

One coupling worth naming while we're touching types: the briefing notes Repair's stub hardcodes patch content keyed by literal group `id` strings (`group-flex-overlap`, etc.), explicitly flagged as "a legacy literal, deliberately unrenamed." A real Planning implementation should generate group IDs deterministically from content (e.g., a hash of the location's file+line range) rather than any scheme downstream code might be tempted to hardcode against — and every downstream consumer should treat `IssueGroup.id` as opaque, full stop. This isn't Planning's bug to fix in Repair's stub, but Planning's design shouldn't reinforce the coupling that already exists.

---

## 8. Scalability

**Grouping by `CodeLocation` equality scales well** — it's a set/map operation over already-computed data, independent of repo size. It gets *more* valuable, not less, as issue count grows, since the alternative (semantic/AI-based correlation) would scale in cost roughly linearly with issue count while this doesn't.

**Hierarchy-based correlation (the harder case) also scales structurally fine** — it's a graph query over a structure Milestone 5 already builds once per run.

**Where scalability genuinely gets harder** is upstream of Planning, in Code Intelligence's own resolution precision at real scale (hundreds of components, arbitrary unknown repos) — but that's not a new concern this review introduces; it's already implicit in Milestone 5's own scoping (AST analysis was explicitly justified there for a *small, known* repo). The one thing worth designing into Planning's contract *now*, in anticipation of that: don't assume `CodeLocation` equality will always be exact-match forever. If Code Intelligence eventually needs to get fuzzier at scale (confidence-weighted resolution instead of always-exact AST matches), Planning's grouping function should already be shaped to accept "same location, high confidence" as a graded signal rather than a strict boolean — which argues for `CodeLocation` keeping its existing `confidence` field meaningfully alive in the grouping decision now, rather than Planning silently assuming confidence is always `1.0` the way today's fixture happens to make true.

**Dozens of simultaneous issues**: this is exactly what Milestone 5's single-shared-index, resolve-once design already anticipated well (per its own stated cost/performance reasoning) — Planning inherits that benefit for free by running after a batch LOCATING pass rather than forcing repeated resolution per group.

---

## 9. Keeping Repair, Verification, and GitHub decoupled from Planning internals

Addressed concretely in Section 6: with `IssueGroup` enriched to be self-contained, Repair's contract is exactly `IssueGroup` — nothing about how grouping happened, why, or what raw observations existed needs to leak downstream. Verification and GitHub already only touch `ProposedPatch`/`ReviewResult`/`VerificationResult`/`group` references per the current design, which remains correct and doesn't need to change. The one thing worth being disciplined about going forward: **no downstream engine should ever branch on `IssueGroup.id`'s literal value** (per the coupling smell flagged in Section 7) — the contract is the group's *fields*, never its *name*.

---

## 10. Where should AI be used, if anywhere — and where should it explicitly not be

**Not for grouping.** Covered at length above — deterministic wins decisively, not narrowly.

**Not for rationale generation**, today — templated text is accurate and sufficient given how structured the inputs are.

**Not for repair-order sequencing or conflict detection** — both are deterministic graph operations.

**The one place I'd actually consider it, and only speculatively:** repair-*strategy* selection under genuine ambiguity — a case where deterministic evidence identifies a location correctly but doesn't determine a unique best fix (the Addendum's original "fix the parent flex container vs. fix each child" scenario is the right shape of example, even though in this repository's actual 3 defects that ambiguity doesn't currently arise — each defect has exactly one sensible fix location already). That's arguably a Repair/Reviewer-boundary concern more than a Planning concern, though, not a reason to put AI into Planning itself. I'd treat this as explicitly out of scope for the Planning redesign under discussion, worth remembering for whenever Repair stops being a stub, and not worth designing for speculatively before it's a real, observed problem.

**Bottom line:** the honest scope for AI in this pipeline, based on everything built so far, is narrower than the original Addendum imagined — not because AI turned out to be a bad idea, but because deterministic engineering turned out to be unusually well-suited to this specific domain, and Milestones 4–5 proved that empirically rather than just asserting it.

---

## 11. Hidden architectural problems found during this review

- **Grouping-by-type is a latent bug, not just a stub limitation.** The current Planner stub groups by first-match-per-`DetectedIssue.type`, which happens to produce correct results *only* because this fixture has exactly one location per type. The moment two unrelated components both exhibited, say, text-overflow, type-based grouping would incorrectly merge them into one `IssueGroup`. Location-based grouping fixes this structurally, not by coincidence.
- **Implicit "primary reference" assumption already living in Repair.** The briefing notes Repair's stub reads `location.references[0]?.filePath` — silently assuming index 0 is the meaningful one. Nothing in the `CodeLocation`/`SourceReference` contract actually guarantees that. This should be made an explicit, documented contract (either a designated "primary" flag on `SourceReference`, or a guaranteed ordering rule) rather than an assumption baked wordlessly into a consumer.
- **No conflict/overlap detection exists between groups.** Given Verification's design applies patches via independent per-group worktrees, two groups whose locations overlap could produce patches that invalidate each other's line numbers or conflict outright. Nothing in the current types or stub Planner acknowledges this is possible. This is a real gap, not a hypothetical one, once Repair stops being a stub.
- **Group ID coupling.** Already covered in Sections 6–7 — Repair's stub hardcoding against literal `IssueGroup.id` strings is exactly the kind of coupling a real Planning implementation should refuse to perpetuate, even accidentally.
- **`LayoutUnderstanding` is dead weight in the type system.** Nothing produces or consumes it; it exists purely as a remnant of a design decision (the Addendum's multimodal layout pass) that this review argues against reviving. A shared type nobody's using isn't neutral — it's a standing invitation for a future milestone to "finish" it without re-asking whether it should exist.
- **The state machine's current ordering actively works against the best available grouping strategy.** This is the biggest one, already covered in Section 5, but worth restating as a "hidden" problem in the specific sense that nothing about it is broken *today* — the stub Planner doesn't need real `CodeLocation` input, so the ordering issue is invisible until Planning goes real. It would have surfaced as a forced, awkward workaround exactly the way Milestone 5's Step 0.2 already brushed up against it (widening `LOCATING`'s inputs while keeping it inside the per-group loop) rather than being caught and addressed at the root.

---

This is the review. I'd want your read on the reordering proposal in Section 5 specifically before anything else here gets locked in — it's the one recommendation that changes something every prior milestone was careful to preserve, and it's the load-bearing assumption underneath most of the rest of this document.