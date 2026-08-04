# 13 — Engineering Philosophy

This chapter states, explicitly and at length, the values that actually shaped this
codebase's decisions — not aspirational values, but ones with real, citable evidence in
the repository's own history of a decision going one way rather than another because of
them.

## Value 1: Determinism by default; AI only where determinism is structurally impossible

This is the single most consequential engineering value in the codebase, and it is not
an assumption — it's a conclusion the project reached empirically, and reversed an
earlier design decision to reach.

The clearest evidence is [`repo-state.md`](repo-state.md), a real architecture-review
document written mid-project specifically to answer "should the Planning engine be
LLM-based, AI-assisted, or deterministic?" Its answer, quoted directly:

> "Deterministic, for the correlation function specifically — and I think this is not a
> close call given what Milestone 5 actually built... Grouping-by-identical-`CodeLocation`
> is strictly better than an LLM guessing from screenshots: it's free, instant, perfectly
> reproducible, and — critically — it's *precise* in a way 'does the AI think these look
> related' structurally cannot be, because it's answering the question Code Intelligence
> was already built to answer with certainty."

And, more pointedly, about the earlier design this reversed:

> "This is worth stating plainly since it reverses an earlier design decision made
> several milestones ago: the case for an AI-based Planner has not survived contact with
> what Milestone 5 actually produced. That's not a failure of the original Addendum — it
> was a reasonable proposal before the evidence existed."

This is the pattern to internalize, not just the specific conclusion: **the decision was
made by testing whether a deterministic signal was actually available, not by assuming
AI is either always necessary or always avoidable.** Before Code Intelligence existed,
an AI-based Planner was a reasonable proposal — there was no deterministic alternative
yet. Once Code Intelligence's `CodeLocation` output existed, the deterministic
alternative was strictly better on every axis that mattered (cost, latency,
reproducibility, and — the deciding one — *precision*, since an LLM's "these look
related" is a guess and identical-location equality is a fact). The project's discipline
is to keep asking this question at every new capability, not to have a permanent
ideological stance either for or against AI.

The same document extends this reasoning to every other candidate use of AI within the
deterministic pipeline and rejects all of them, explicitly:

- **Rationale generation**: "templated and deterministic is sufficient today, given how
  structured the inputs are... I'd only reach for generated language once
  repair-strategy ambiguity is a real, encountered problem, not before."
- **Repair-order sequencing and conflict detection**: "both are graph/set operations
  over already-known data."
- **Repair-strategy selection under genuine ambiguity** (the one candidate use case the
  document takes seriously as a future possibility, not a current need): "I'd treat
  this as explicitly out of scope for the Planning redesign under discussion... and not
  worth designing for speculatively before it's a real, observed problem."

That last quote is itself a second value, covered next.

## Value 2: Don't design for hypothetical future requirements

`LayoutUnderstanding` (see [12-types.md](12-types.md)) is the type system's permanent,
visible artifact of this value: a shape defined for a capability the project explicitly
decided not to build, kept in the codebase specifically as a **decision record**, not
deleted and not implemented. The document's own words on why leaving a "just in case"
capability sitting unused is actively worse than either extreme:

> "A shared type nobody's using isn't neutral — it's a standing invitation for a future
> milestone to 'finish' it without re-asking whether it should exist."

This same discipline shows up in the `ProposedPatch.strategy: 'deterministic' |
'ai-generated'` field (see [18-repair-engine.md](18-repair-engine.md)) — a real, typed
seam for an AI-assisted repair fallback that is deliberately not wired to a model. The
seam exists because a future need for it is plausible enough to design the type
around; the model call doesn't exist because that need hasn't actually arrived yet.
Designing the seam without building the feature is the concrete middle ground this
value implies: leave room, don't speculatively fill it.

## Value 3: Registry-based dispatch over branching conditionals

Every defect-type-specific implementation across Detection, Code Intelligence, Repair,
and Reviewer follows the same pattern: a registry (an ordered array or lookup keyed by
`DetectedIssue['type']`) of independently-implemented, independently-testable
strategies/detectors/resolvers/checks, iterated to find the first (or every) match —
never a `switch (issue.type)` with inline logic per case. This is why adding support for
a new defect type is, in every one of these four engines, "add one new file implementing
the shared interface, register it" rather than "find and modify a central branching
function." See each engine's own chapter (14, 16, 18, 19) for the concrete registry.

## Value 4: Evidence-first, never-fabricate outcomes

Three separate types encode the same underlying value: **an absence of a result is
itself a real, representable result, never null and never silently omitted.**

- `GitHubOutcome`'s `{ kind: 'no-artifact', reason: string }` — "nothing to report" is
  real information about a run, not missing information (see
  [12-types.md](12-types.md), [21-github-engine.md](21-github-engine.md)).
- `RunSummary`'s four separate `*Ids` fields, rather than one undifferentiated "failed"
  list — because *why* a group didn't get verified is itself real evidence a developer
  needs, not noise to collapse away.
- The web layer's own honest-degradation UI copy (see
  [02-project-vision.md](02-project-vision.md), [28-local-vs-cloud.md](28-local-vs-cloud.md)):
  "GitHub sign-in isn't set up on this server yet" instead of exposing
  `AUTH_GITHUB_ID`; "Local Development runs on RenderRight Desktop" instead of a bare
  "unavailable." This is the identical evidence-first value applied to the *product*,
  not just the pipeline's internal data — never let a limitation present itself as
  ambiguous or broken when it can instead present itself as a real, explained fact.

## Value 5: Real verification over reasoned/static verification

Verification's design (see [20-verification-engine.md](20-verification-engine.md)) is
the clearest statement of this value: a patch is never trusted because a diff review
approved it, or because a static analysis reasoned it should work. It's trusted because
a real, separately-provisioned, patched instance of the application was actually booted
and actually re-observed with the same real detectors used to find the defect in the
first place. The Reviewer (see [19-reviewer-engine.md](19-reviewer-engine.md))
deliberately checks only structural plausibility — never claims to confirm the patch
*works*, because confirming that requires actually running it, which is Verification's
job alone.

## Value 6: Additive extension, never rewriting a stable core to serve a new caller

[10-orchestrator.md](10-orchestrator.md)'s account of `RunPipelineOptions` is the
clearest evidence: every capability the web product needed from `runPipeline`
(live streaming, deferred GitHub generation, arbitrary target URLs, OAuth token
overrides) was added as an optional, default-inert parameter, never as a change to the
function's core control flow or its behavior for a caller that doesn't opt in. The CLI
(`core/src/cli/index.ts`) still runs the exact same pipeline it always did, with zero
of these options set, and gets exactly the same behavior it always got.

## Value 7: Real, physical constraints govern the product, not just the code

This value shows up latest in the project's history but is stated at least as strongly
as any other: [28-local-vs-cloud.md](28-local-vs-cloud.md) documents a real course
correction where an earlier implementation tried to make Local Development mode "work"
on a cloud deployment by rendering the server's own filesystem as a browsable tree — a
UI fix for what was actually a networking impossibility (a cloud container has no route
to `localhost` on a developer's laptop, no matter how the picker is implemented). The
resolution wasn't a better picker; it was recognizing the constraint was physical, not
technical-debt, and redesigning the product's own framing around it rather than fighting
it — treating "RenderRight Desktop" and "RenderRight Cloud" as two genuinely different,
equally first-class products rather than one product artificially pretending to be
available everywhere.

## Where AI is used, stated as a summary table

| Stage | Deterministic or AI | Why |
|---|---|---|
| Screenshot capture | Deterministic | Real browser automation, no judgment involved |
| Defect detection | Deterministic | Provable geometric signatures for every currently-handled defect type |
| Source resolution | Deterministic | Real compiler API, not guesswork |
| Grouping / correlation | Deterministic | `CodeLocation` equality is a fact, not an inference — see `repo-state.md` above |
| Repair-order sequencing, conflict detection | Deterministic | Graph/set operations over already-known data |
| Patch generation | Deterministic (AI-assisted path designed, not wired) | A matched structural strategy is provably correct; AI reserved for genuine ambiguity that hasn't yet been observed in practice |
| Structural review | Deterministic | Checking a diff's internal consistency needs no judgment |
| Verification | Deterministic (real re-execution) | "Does it actually work" is answered by running it, not reasoning about it |
| GitHub artifact rendering | Deterministic | Templated content assembly from already-produced evidence |
| **Design Review** | **AI** | Design quality is a genuine, unavoidable subjective judgment call — see [22-design-review-ai.md](22-design-review-ai.md) |

The bottom row is the one deliberate exception, and it's deliberate specifically because
the question it answers ("could this look better?") has no provably-correct answer the
way "is this text overflowing its container?" does. Everywhere else, the absence of AI
is not a limitation this project is working toward removing — it's the considered,
tested, and in one documented case explicitly reversed-into conclusion that determinism
was the better engineering choice.
