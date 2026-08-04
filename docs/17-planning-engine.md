# 17 — The Planning Engine

The Planning engine's real implementation lives at
`core/src/engines/detection/planner.ts` — physically inside the Detection engine's
folder, not in its own `engines/planning/` directory. [06-folder-structure.md](06-folder-structure.md)
explains this as a historical artifact of how the engine evolved (Planning was
originally conceived as tightly coupled to Detection before the architecture review
this chapter is built on established it as its own conceptual stage). The state machine
still treats `PLANNING` as its own real `RunState` (see [11-state-machine.md](11-state-machine.md)),
and this chapter treats it as its own real engine — the folder location is a filesystem
quirk, not a statement about what Planning is.

What Planning *is*: the stage that turns a flat list of raw, redundant observations into
a small number of logical defects, each with a decided repair order and an auditable
explanation for why it exists. Nothing in this chapter is aspirational — every algorithm
described below is the literal, current content of `planner.ts`, and every design
decision is traceable to a real document written before the code, not reverse-justified
after it.

## Purpose

Planning has exactly four jobs, and — per the document that defined them — no more:

- **Correlate raw observations into logical issue groups.** `detectIssues` (see
  [15-detection-engine.md](15-detection-engine.md)) produces one `DetectedIssue` per
  `(route, viewport, defect)` observation — the same real bug commonly shows up several
  times (mobile and desktop, or across routes). Planning's job is to recognize those
  repeats as one thing.
- **Detect conflicts between groups** whose repair targets overlap.
- **Decide repair order**, deterministically, from evidence already on hand.
- **Produce an auditable rationale** per group, explaining why its members were
  correlated.

That's the complete list, and it's worth stating what it implies about Planning's
character: it is a **correlation and sequencing stage, not a reasoning-from-scratch
stage.** The hard question — "was I looking at one bug or three?" — has already been
answered by the time Planning runs, by Code Intelligence's own output. Planning's job is
to notice that answer, not to re-derive it. [`docs/repo-state.md`](repo-state.md), the
architecture-review document that designed this engine, puts it plainly:

> "Planning is a **correlation and sequencing** stage, not a reasoning-from-scratch
> stage — the reasoning it might have needed to do (was I looking at one bug or three?)
> has already been answered by Code Intelligence's output, if Planning is allowed to see
> it."

Just as important is what Planning explicitly does *not* do, per the same document:
source resolution (it never parses source or calls the compiler API — if it needs a
location, it asks Code Intelligence's output for one), patch or diff generation, patch
critique, pixel verification, PR/branch mechanics, the confidence-gated
auto-approve-vs-ask-user policy decision (deferred to a later approval gate, not baked
into correlation logic), and — worth naming because a "smart" implementation might be
tempted toward it — re-examining or second-guessing Detection's own findings. Every
resolved issue Planning receives is treated as a fact to correlate, never a claim to
re-evaluate; the real `planRepairs` doc comment states this in almost the same words.

## The central finding

`repo-state.md` opens by naming one fact as the thing that "should drive almost
everything below" — and it's the single most important sentence in this chapter:

> "The repository briefing contains one fact that should drive almost everything below,
> and I don't think it's been named explicitly yet: **Code Intelligence already solved
> most of Planning's grouping problem, deterministically, as a side effect of doing its
> own job well.**
>
> The evidence is in Section 9 of the briefing: all 4 real text-overflow observations
> resolve to *byte-identical* `CodeLocation` output. That's not a coincidence and it's
> not a narrow fact about this one defect — it's a direct, provable consequence of
> Milestone 5's design (one shared source index per run, deterministic AST resolution).
> It means: **two `DetectedIssue` observations are the same logical defect if and only
> if they resolve to the same `CodeLocation`.** That's a precise, deterministic,
> already-implemented signal — not something Planning needs to reason its way toward
> with an LLM, semantic similarity, or heuristics over screenshots."

This is not merely a convenient shortcut — the document argues it is *strictly better*
than the alternative it displaced:

> "Grouping-by-identical-`CodeLocation` is strictly better than an LLM guessing from
> screenshots: it's free, instant, perfectly reproducible, and — critically — it's
> *precise* in a way 'does the AI think these look related' structurally cannot be,
> because it's answering the question Code Intelligence was already built to answer with
> certainty."

`DetectedIssue`'s own doc comment in `core/src/types/index.ts` encodes exactly this
boundary — see [12-types.md](12-types.md): "the same underlying defect commonly produces
multiple `DetectedIssue`s... correlating those into one logical defect is the Planner's
job, not Detection's — Detection has no code-level or semantic basis for deciding two
observations share a root cause, only geometry." `IssueGroup` exists as its own type
precisely because Detection cannot answer this question and Planning, via Code
Intelligence's output, can.

## Why this required reordering the state machine

The central finding has a structural consequence that isn't optional: if grouping is
defined by `CodeLocation` equality, Planning has nothing to group *on* until every
issue's location has been resolved. That means Code Intelligence's source resolution
must run — in full, as a batch — before Planning, not after it. The original pipeline
order did the opposite: `DETECTING → PLANNING → [per group: LOCATING → ...]`, with
Code Intelligence invoked once per group, inside the per-group retry loop, after
Planning had already decided the groups. `repo-state.md` is direct about why that
ordering doesn't survive contact with the central finding:

> "If grouping should be based on `CodeLocation`, Planning cannot run *before* Code
> Intelligence — it has nothing to group on yet. The current pipeline order
> (`DETECTING → PLANNING → [per group: LOCATING → ...]`) has Code Intelligence running
> *after* Planning, once per group, inside a retry-eligible loop. I don't think that
> ordering survives this review."

And, restated even more sharply in the document's list of hidden architectural problems:

> "**The state machine's current ordering actively works against the best available
> grouping strategy.** This is the biggest one... worth restating as a 'hidden' problem
> in the specific sense that nothing about it is broken *today* — the stub Planner
> doesn't need real `CodeLocation` input, so the ordering issue is invisible until
> Planning goes real."

The proposed fix — and the one actually shipped — was:

> "**Proposed reordering:** `DETECTING → LOCATING (batch, per-observation) → PLANNING →
> [per group: REPAIRING → REVIEWING → VERIFYING]`."

Two details of that reordering matter beyond the headline change. First, **LOCATING
became a single non-retry-eligible batch step**, run once against every raw
`DetectedIssue`, rather than something invoked per-group inside Repair's retry loop:

> "Keeping it inside the per-group retry loop was importing Repair's retry semantics
> into a stage that has no use for them" — AST resolution is deterministic; it either
> finds the node or it doesn't, and "revise and retry" means nothing for a lookup that
> isn't influenced by feedback the way patch generation is.

Second, **Planning's real input contract changed shape** — no longer raw
`DetectedIssue[]` alone (the original design's assumption), but the full
`Array<{ issue: DetectedIssue; codeLocation: CodeLocation }>` (shipped as
`DetectedIssue[]` plus `ResolvedLocation[]`, the `'resolved'` branch of
`LocationResolutionResult` — see [12-types.md](12-types.md)). This is a real change to a
part of the system every prior milestone handoff had gone out of its way to protect —
the document doesn't propose it lightly:

> "This is a real change to a part of the system every prior milestone handoff has gone
> out of its way to protect (the state machine's shape). I'm not proposing it lightly...
> but as designed today, I think the current order actively fights against the
> deterministic-grouping approach that Milestone 5's own output makes possible."

The reordering shipped exactly as proposed. [09-pipeline.md](09-pipeline.md) traces the
resulting live sequence in full: `DETECTING → LOCATING → PLANNING →` the per-group
`REPAIRING → REVIEWING → VERIFYING` loop, with `LOCATING`'s per-issue failures routed
independently to `FAILED_ISSUE` via `LOCATION_UNRESOLVED`, before Planning ever sees
those issues.

## The grouping algorithm, as built

`planner.ts` groups strictly by **grouping-reference `filePath` + `lineRange`
equality** — never by `DetectedIssue.type`. The distinction matters enough that the
file's own header comment states it directly:

```ts
// Real Planning engine (Milestone 6): 100% deterministic grouping, conflict detection,
// repair ordering, and rationale generation — no LLM calls, no external service calls,
// no non-determinism anywhere (no timestamps in IDs, no random ordering). Correlates
// resolved issues into IssueGroups by CodeLocation identity, a signal Code Intelligence
// (Milestone 5) already produces deterministically, rather than by DetectedIssue.type —
// see docs/repo-state.md for why type-based grouping was a latent bug, not just a stub
// limitation.
```

The old stub grouped by first-match-per-`DetectedIssue.type`. `repo-state.md` is
explicit that this was never a safe placeholder — it was a bug that happened not to have
manifested yet, purely because of what the fixture looked like:

> "**Grouping-by-type is a latent bug, not just a stub limitation.** The current Planner
> stub groups by first-match-per-`DetectedIssue.type`, which happens to produce correct
> results *only* because this fixture has exactly one location per type. The moment two
> unrelated components both exhibited, say, text-overflow, type-based grouping would
> incorrectly merge them into one `IssueGroup`. Location-based grouping fixes this
> structurally, not by coincidence."

That's the distinction worth internalizing: a stub limitation is something that stops
being a problem once real logic replaces it. A latent bug is something that produces
*correct output by accident*, on the current fixture, while being *wrong in general* —
and would have silently merged unrelated defects the moment the fixture (or a real
target repository) contained two components with the same defect type. Fixing it wasn't
optional cleanup; it was fixing a correctness defect that the existing test suite
happened not to be able to see.

### Which reference is "the" grouping reference

A `CodeLocation` can carry more than one `SourceReference` — a defect's root cause is
rarely one line. A missing-image defect, for example, is caused by a *data* value (the
broken `src` literal in `products.ts`) rendered by a *template* (the `<img>` in
`ProductCard.tsx`); both are worth surfacing. Grouping has to pick one meaning
deterministically, and `planner.ts` does it via a dedicated field:

```ts
/** The reference Planning groups and conflict-checks by. */
function getGroupingReference(codeLocation: CodeLocation): SourceReference {
  const groupingReference = codeLocation.references.find((reference) => reference.groupingKey);
  if (!groupingReference) {
    throw new Error(`CodeLocation for issue "${codeLocation.issueId}" has no reference marked groupingKey.`);
  }
  return groupingReference;
}
```

This is a hard invariant, enforced by throwing rather than silently falling back to an
arbitrary reference — Code Intelligence is contractually obligated to mark exactly one
reference `groupingKey: true` per `CodeLocation`, and Planning trusts that contract
loudly rather than guessing around a violation of it.

Worth flagging as a piece of the engine's own history: `groupingKey` (paired with a
second boolean, `editTarget`) is a Milestone 7 refinement of what shipped at Milestone 6
as a single `primary: boolean` flag. `docs/milestone-6-repository-briefing.md` — the
factual snapshot taken right after this engine first went real — documents the original,
single-flag shape, and flags the tension it was already sitting on:

> "For the **missing-image** defect specifically: Decision 5 (Milestone 6 architecture
> review, `docs/repo-state.md`) makes the **template** reference (`ProductCard.tsx`)
> primary, and the **data** reference (`products.ts`) non-primary. Repair's stub still
> hardcodes the actual fix against the data file (correct — that's where the bad
> `imageUrl` literal lives). So for this one group, `ProposedPatch.targetFile` (derived
> from the primary reference) and the diff's actual target file are **different files by
> design**."

A single `primary` boolean was being asked to answer two different questions at once —
"which reference defines this group's identity" and "which reference should a repair
actually touch" — and for missing-image those two answers are genuinely different
files. `planner.ts`'s current header comment records the resolution directly:

```ts
// Milestone 7: keys off the reference marked `groupingKey`, not a single flag
// conflating grouping identity with repair target (see SourceReference's doc comment)
// — those are different questions, and Planning only ever cares about the former.
```

Planning reads `groupingKey` exclusively and never touches `editTarget` — that field
belongs to Repair (see [18-repair-engine.md](18-repair-engine.md)). A unit test locks in
the case this split exists to handle — two issues whose `editTarget` (`data`) references
point at two entirely different files, but whose `groupingKey` (`template`) reference is
identical, still land in one group:

```ts
it('groups by the groupingKey reference, ignoring editTarget references entirely (D1 split)', async () => {
  // ... resolvedA's editTarget is data/a.ts, resolvedB's editTarget is data/b.ts,
  // both share the same groupingKey template reference at Shared.tsx:5-5.
  const plan = await planRepairs([issueA, issueB], [resolvedA, resolvedB]);
  expect(plan.groups).toHaveLength(1);
});
```

### The grouping key and the grouping loop

The actual equality test is pure string concatenation:

```ts
/** Stable grouping key string: two resolutions are the same logical defect iff this matches. */
function computeGroupingKey(reference: SourceReference): string {
  return `${reference.filePath}:${reference.lineRange[0]}-${reference.lineRange[1]}`;
}
```

`planRepairs` builds an `issuesById` lookup map, then walks every resolved location once,
computing each one's grouping key and either creating a new `GroupBuilder` or appending
to an existing one in a `Map<string, GroupBuilder>`. This is the entire correlation
algorithm — a single pass, a map keyed on a string, no comparison against every other
issue, no clustering heuristic, nothing probabilistic. A resolved result that references
an issue id Planning doesn't recognize is silently skipped (a defensive no-op for a
data-integrity mismatch that "shouldn't" happen, per the code's own comment), rather than
thrown — the one place in this file that isn't a hard failure.

Each group's canonical `codeLocation` is the *first* resolved result's full
`CodeLocation` for that key — later members joining the same group don't overwrite it.
Once every builder is materialized into a real `IssueGroup`, the array is sorted by
group id (ascending, lexicographic) to give the `groups` field itself a canonical,
deterministic order independent of `repairOrder`.

## Group id generation

Group ids are never counters, never random, and never anything downstream code should
compare against as a literal string. They're a deterministic slug of the grouping
reference's own content:

```ts
/**
 * A deterministic id derived purely from the grouping reference's file+line content —
 * never an incrementing counter, never anything a downstream consumer should hardcode
 * against (every consumer must treat IssueGroup.id as opaque).
 */
function deriveGroupId(reference: SourceReference): string {
  const baseName = reference.filePath.split('/').pop() ?? reference.filePath;
  const slug = baseName.replace(/\.[^.]+$/, '').toLowerCase();
  return `group-${slug}-${reference.lineRange[0]}-${reference.lineRange[1]}`;
}
```

`FeatureBadges.tsx` at lines `[6, 15]` becomes `group-featurebadges-6-15`, locked in by a
unit test that asserts exactly that string. This determinism is what makes the id useful
as a debugging handle across runs and log lines — the *same* defect, resolved on two
different runs against the same repository, gets the *same* id both times, without any
run needing to remember state from a previous one.

`repo-state.md` is explicit that this determinism must never become a coupling point:

> "A real Planning implementation should generate group IDs deterministically from
> content (e.g., a hash of the location's file+line range) rather than any scheme
> downstream code might be tempted to hardcode against — and every downstream consumer
> should treat `IssueGroup.id` as opaque, full stop."

That instruction responds to a real, already-existing coupling smell the same document
flags a few sections later: Repair's stub, at the time of the review, hardcoded patch
content keyed by literal group id strings (`group-flex-overlap`, and similar). Nothing in
`core/src` violates the opaqueness rule today — [09-pipeline.md](09-pipeline.md) notes
`stateMachine.test.ts` now looks group ids up by issue type rather than hardcoding
literals, specifically because ids became content-derived this milestone.

## Conflict detection

Conflict detection exists because Verification applies patches via independent,
concurrent-in-principle per-group worktrees (see
[20-verification-engine.md](20-verification-engine.md)) — two groups whose repair
targets touch the same lines could produce patches that invalidate each other, and
Planning is the only stage that ever sees every group at once, so it's the only stage
positioned to even notice. `repo-state.md` names this as a real gap in the original
design, not a hypothetical one:

> "**No conflict/overlap detection exists between groups.** Given Verification's design
> applies patches via independent per-group worktrees, two groups whose locations
> overlap could produce patches that invalidate each other's line numbers or conflict
> outright. Nothing in the current types or stub Planner acknowledges this is possible.
> This is a real gap, not a hypothetical one, once Repair stops being a stub."

The shipped algorithm is a plain pairwise sweep over every group's grouping reference:

```ts
function rangesOverlap(a: readonly [number, number], b: readonly [number, number]): boolean {
  return a[0] <= b[1] && b[0] <= a[1];
}

/**
 * Pairwise comparison of every group's grouping-reference interval against every other
 * group's — O(n^2), trivially fast at this project's single-digit group counts. Two
 * groups conflict when their grouping references share a filePath and their lineRanges
 * overlap; detection and reporting only, per Decision 7 — conflicted groups still
 * proceed independently through repairOrder.
 */
function detectConflicts(groups: IssueGroup[]): ConflictWarning[] {
  const conflicts: ConflictWarning[] = [];
  for (let i = 0; i < groups.length; i += 1) {
    for (let j = i + 1; j < groups.length; j += 1) {
      const a = getGroupingReference(groups[i].codeLocation);
      const b = getGroupingReference(groups[j].codeLocation);
      if (a.filePath === b.filePath && rangesOverlap(a.lineRange, b.lineRange)) {
        conflicts.push({
          groupIds: [groups[i].id, groups[j].id],
          filePath: a.filePath,
          description: /* ... human-readable overlap description ... */,
        });
      }
    }
  }
  return conflicts;
}
```

Two groups conflict **if and only if** their grouping references share a `filePath` and
their `lineRange`s overlap — `rangesOverlap` is inclusive on both endpoints, so touching
boundaries (`[1,5]` vs `[5,10]`) count as a conflict, not a near-miss. This is
**detection and reporting only.** Nothing in this function or its caller attempts to
merge, reorder, or drop a conflicted group — both groups still proceed independently
through `repairOrder`, exactly as `ConflictWarning`'s own doc comment states (see
[12-types.md](12-types.md)). Whether and how a conflict gets acted on is left to
whatever consumes `RepairPlan.conflicts` downstream — today, nothing does; the
milestone-6 briefing notes it is "logged... but not consumed by anything — still
correctly empty for the real Playground, proven correct via synthetic tests. No consumer
needed yet."

## `repairOrder`

Repair order is a pure sort over already-known evidence, computed once after grouping
and conflict detection are both complete:

```ts
const repairOrder = [...groups]
  .sort((a, b) => {
    const byObservationCount = b.observationSummary.observationCount - a.observationSummary.observationCount;
    return byObservationCount !== 0 ? byObservationCount : compareGroupIds(a, b);
  })
  .map((group) => group.id);
```

Groups are sorted by `observationSummary.observationCount` **descending** — more
corroborating observations first, since more independent observations is itself weak
evidence of higher confidence in the defect being real and well-understood — tie-broken
by group id **ascending**, for full reproducibility across runs when two groups have the
same observation count. `repo-state.md` lists this, alongside conflict detection, among
the operations it considers "fully deterministic — both are graph/set operations over
already-known data (locations, line ranges, observation counts)."

## `hypothesizedRootCause`

The rationale text attached to each group is templated, not generated — assembled
entirely from fields Code Intelligence already computed:

```ts
function buildRootCause(codeLocation: CodeLocation, groupingReference: SourceReference): string {
  let text = `${codeLocation.componentName}: ${groupingReference.description}`;
  if (codeLocation.componentHierarchy.length > 1) {
    const paths = codeLocation.componentHierarchy
      .map((path) => path.map((entry) => entry.componentName).join(' -> '))
      .join('; ');
    text += ` Observed via ${codeLocation.componentHierarchy.length} distinct render paths: ${paths}.`;
  }
  return text;
}
```

The base sentence is always `componentName: description` — both structured, known
values, not vague signals. When the defect's `componentHierarchy` contains more than one
distinct render path (a shared child component reachable from more than one parent — the
canonical example is `FeatureBadges`, rendered inside `Navbar`, itself rendered by both
`Home` and `Products`), the rationale appends a sentence naming every path explicitly,
each rendered as an arrow-joined chain (`Home -> Navbar -> FeatureBadges`). When there's
exactly one path, nothing about "render path" is appended at all — a unit test locks
this in directly (`.not.toContain('render path')`), so a single-path defect's rationale
stays as plain as the underlying evidence.

`repo-state.md` is explicit about why a template, not a model call, is sufficient here:

> "**Rationale text**: templated and deterministic is sufficient today, given how
> structured the inputs are (component name, role, file, hierarchy are all known values,
> not vague signals) — a template like 'N observations across {routes} resolve to
> {component} at {file}:{lines}; grouped because Code Intelligence resolved them to the
> same source location' is accurate, auditable, and costs nothing."

The plan-level `rationale` string (as distinct from each group's `hypothesizedRootCause`)
follows the same discipline — one composed sentence naming the resolved-issue count,
group count, whether conflicts were found, and the exact repair-order rule applied, with
correct singular/plural handling for both "issue(s)" and "group(s)."

## Why not AI — for grouping, rationale, or sequencing

This is worth stating as its own section because the document argues it at length, and
the argument is worth reading in full rather than summarized away. Before Code
Intelligence existed, an AI-based Planner was a reasonable design — there was no
deterministic signal available yet for "are these observations related." `repo-state.md`
names this directly, and is careful to credit the original proposal rather than treat it
as a mistake:

> "The original Agentic Addendum proposed an LLM-based Planner specifically because, at
> the time it was written, there was no deterministic signal available for 'are these
> observations related.' That premise is now false... This is worth stating plainly
> since it reverses an earlier design decision made several milestones ago: **the case
> for an AI-based Planner has not survived contact with what Milestone 5 actually
> produced.** That's not a failure of the original Addendum — it was a reasonable
> proposal before the evidence existed. It's exactly the kind of thing the Repository
> Reality Rule exists to catch."

The document's Section 10 answers "where should AI be used, if anywhere" for Planning
specifically, and rejects every candidate use decisively:

> "**Not for grouping.** Covered at length above — deterministic wins decisively, not
> narrowly.
>
> **Not for rationale generation**, today — templated text is accurate and sufficient
> given how structured the inputs are.
>
> **Not for repair-order sequencing or conflict detection** — both are deterministic
> graph operations."

And its closing summary states the broader lesson, not just the specific verdict:

> "The honest scope for AI in this pipeline, based on everything built so far, is
> narrower than the original Addendum imagined — not because AI turned out to be a bad
> idea, but because deterministic engineering turned out to be unusually well-suited to
> this specific domain, and Milestones 4–5 proved that empirically rather than just
> asserting it."

See [13-engineering-philosophy.md](13-engineering-philosophy.md) for how this specific
reversal became one of the codebase's named engineering values — the pattern to
internalize is not "avoid AI," it's "test whether a deterministic signal is actually
available before reaching for a model," applied consistently rather than as a one-off
ruling.

### The one place AI is left on the table — deliberately not designed for yet

The document does not take an absolute "never AI" stance. It identifies exactly one
candidate — repair-*strategy* selection under genuine ambiguity — and is explicit that
even this one is out of scope for the Planning redesign, not a roadmap item to build
toward:

> "**The one place I'd actually consider it, and only speculatively:** repair-*strategy*
> selection under genuine ambiguity — a case where deterministic evidence identifies a
> location correctly but doesn't determine a unique best fix (the Addendum's original
> 'fix the parent flex container vs. fix each child' scenario is the right shape of
> example, even though in this repository's actual 3 defects that ambiguity doesn't
> currently arise — each defect has exactly one sensible fix location already). That's
> arguably a Repair/Reviewer-boundary concern more than a Planning concern, though, not a
> reason to put AI into Planning itself. I'd treat this as explicitly out of scope for
> the Planning redesign under discussion, worth remembering for whenever Repair stops
> being a stub, and not worth designing for speculatively before it's a real, observed
> problem."

Two things about this passage are worth separating out. First, it locates the candidate
use case at the Repair/Reviewer boundary, not inside Planning at all — even in the
hypothetical future where this becomes real, it wouldn't live in `planner.ts`. Second,
and more important as a general engineering habit: the document explicitly declines to
design for it now, "before it's a real, observed problem." This is the same discipline
[13-engineering-philosophy.md](13-engineering-philosophy.md) documents as "don't design
for hypothetical future requirements" — the same discipline that left `LayoutUnderstanding`
defined-but-unimplemented as a decision record rather than either deleting it or building
it out speculatively (see [12-types.md](12-types.md)). `ProposedPatch.strategy:
'deterministic' | 'ai-generated'` (see [18-repair-engine.md](18-repair-engine.md)) is the
type-level trace of this same restraint: the seam exists because the future need is
plausible enough to shape a type around, but the model call behind it doesn't exist
because the need hasn't actually arrived.

Also worth naming: the harder correlation case this document identifies — one root cause
manifesting across *different* `CodeLocation`s (a shared parent bug independently
affecting several unrelated child components) — is not solved by identical-location
grouping, and the document doesn't pretend it is. But it also isn't automatically an AI
problem:

> "Milestone 5 already produced a second deterministic signal that covers a meaningful
> chunk of this harder case too — `componentHierarchy`. If two groups' locations sit
> under a shared ancestor component, that's a strong, still-fully-deterministic
> hypothesis worth generating before reaching for anything probabilistic. I'd treat AI as
> a last resort for a narrow residual case (locations that share neither identity nor a
> hierarchy relationship, but a human would still recognize as related) — and I'd want to
> see this system actually encounter that case in practice before building for it,
> rather than designing it in speculatively now."

As shipped, `planner.ts` groups strictly by identical grouping reference; it does not yet
attempt hierarchy-based correlation across distinct locations. See "How to extend it"
below for what that would actually require.

## Test results against the real Playground

`docs/milestone-6-repository-briefing.md`, written after this engine first went real,
records the exact, empirically-observed shape of Planning's output against the live
Playground fixture — not a synthetic example, the real 8 raw `DetectedIssue`s produced by
running the real Screenshot and Detection engines against the real app:

> "Against the live Playground: **3 groups**, membership counts **2 (missing-image) / 4
> (text-overflow) / 2 (horizontal-overflow)**, **0 conflicts**, deterministic order
> across repeated runs. Verified by
> `core/tests/engines/codeIntelligence/codeIntelligence.integration.test.ts` and
> `core/tests/orchestrator/stateMachine.test.ts`."

Read against the three canonical seeded defects (see
[`environment-contract.md`](environment-contract.md) and
[06-folder-structure.md](06-folder-structure.md)): the missing product image
(`desk-lamp`), the overflowing product title (`over-ear-headphones`), and the
horizontally-overflowing navbar badge row (`FeatureBadges.tsx`), the 2/4/2 split makes
sense once each is understood as a real correlation, not a guess — missing-image is
observed on 2 (route, viewport) captures, text-overflow on 4, horizontal-overflow on 2,
and every one of those observations for a given defect resolved to the same
`CodeLocation`, so they collapsed into exactly one group apiece, with zero groups' target
line ranges ever overlapping another's. The order is deterministic across repeated
runs because nothing in the algorithm reads a clock, a random source, or an
insertion-order-sensitive structure that isn't itself sorted before being read — the
`groups` array is sorted by group id after materialization, and `repairOrder` is a
second, independent sort layered on top of that.

`docs/milestone-6-repository-briefing.md` also records the test suite's shape at that
point in the project's history: 12 test files, 82 tests, all passing, with
`core/tests/engines/detection/planner.test.ts` contributing 13 new unit tests against
synthetic fixtures (no browser dependency — grouping logic doesn't need a real Playground
to verify). `planner.test.ts` as it exists today (Milestone 7) has grown beyond that
snapshot with the additional `groupingKey`/`editTarget` split coverage described above —
consistent with this handbook's convention of treating milestone briefings as dated
snapshots (per the Repository Reality Rule stated at the top of that document itself),
not standing guarantees.

## Mermaid: grouping and conflict detection

```mermaid
flowchart TD
    A["resolvedLocations: ResolvedLocation[]\n(the 'resolved' branch of LocationResolutionResult,\nproduced by Code Intelligence's batch LOCATING step)"] --> B{"For each resolved result"}
    B --> C["getGroupingReference(codeLocation)\nfind the reference with groupingKey: true\n(throws if none exists — hard invariant)"]
    C --> D["computeGroupingKey(reference)\n= filePath + ':' + lineRange[0] + '-' + lineRange[1]"]
    D --> E{"Key already seen\nin buildersByKey Map?"}
    E -- "no" --> F["Create new GroupBuilder:\nid = deriveGroupId(reference)\ncodeLocation = this result's CodeLocation"]
    E -- "yes" --> G["Append this issue.id to\nthe existing builder's issueIds"]
    F --> H["Push issue.id onto issueIds"]
    G --> Z["Next resolved result"]
    H --> Z
    Z --> B
    B -- "all results consumed" --> I["Materialize every builder into a full IssueGroup:\naffectedRoutes / affectedViewports (deduped, sorted)\nobservationSummary.observationCount = member count\nhypothesizedRootCause = buildRootCause(...)"]
    I --> J["Sort groups by group id (ascending)\n→ canonical 'groups' output order"]
    J --> K["detectConflicts(groups): O(n^2) pairwise sweep"]
    K --> L{"For each pair (i, j)\ni < j"}
    L --> M{"Same filePath AND\nlineRanges overlap\n(inclusive endpoints)?"}
    M -- "yes" --> N["Push ConflictWarning\n{groupIds, filePath, description}\n(reporting only — never auto-resolved)"]
    M -- "no" --> O["No conflict for this pair"]
    N --> P["Next pair"]
    O --> P
    P --> L
    L -- "all pairs checked" --> Q["conflicts: ConflictWarning[]"]
    J --> R["repairOrder = groups sorted by\nobservationCount DESC,\ntie-broken by group id ASC"]
    Q --> S["RepairPlan { groups, repairOrder, rationale, conflicts }"]
    R --> S
```

## How to extend it

**Adding a new defect type** (a fourth entry in `DetectedIssue['type']`, alongside a new
detector under `detection/detectors/` and a new resolver under
`codeIntelligence/resolvers/` — see [15-detection-engine.md](15-detection-engine.md) and
[16-code-intelligence.md](16-code-intelligence.md)) requires **zero changes to
`planner.ts`.** This is a direct consequence of grouping by `CodeLocation` rather than by
`DetectedIssue.type`: Planning never branches on `type` at all, so a new type is invisible
to it — as long as the new resolver produces a `CodeLocation` with exactly one
`groupingKey: true` reference (and, if repair should target a different file than the
one that defines grouping identity, exactly one `editTarget: true` reference too), the
new defect type groups, conflict-checks, and orders correctly on day one. This is the
same registry-based-extension property [13-engineering-philosophy.md](13-engineering-philosophy.md)
documents across Detection, Code Intelligence, Repair, and Reviewer — Planning inherits
it for free precisely *because* it stayed generic over `CodeLocation` shape instead of
special-casing defect types.

**The harder cross-location correlation case** — one root cause manifesting across
genuinely different `CodeLocation`s, not just different observations of the same one —
is the one real limitation identical-location grouping doesn't solve, and
`repo-state.md` names the next deterministic step to reach for before anything
probabilistic: `componentHierarchy`-based correlation. If two groups' locations sit under
a shared ancestor component, that's a strong, still-fully-deterministic hypothesis
(distinct from the identity check `planner.ts` currently performs) worth generating
before ever reaching for a model. Concretely, this would mean a second correlation pass
— after identity-based grouping, not replacing it — that looks for groups whose
`componentHierarchy` entries share a common ancestor `componentName`/`filePath`, and
surfaces that as a weaker, explicitly-labeled hypothesis rather than silently merging
groups the way identity-based grouping does. The document is equally clear that even
this shouldn't be built speculatively: it's the next deterministic tool to reach for
*if and when* the system actually encounters a real instance of the problem, not before.
AI enters this picture, if ever, only as "a last resort for a narrow residual case" —
locations sharing neither identity nor a hierarchy relationship that a human would still
recognize as related — and only once that case has actually been observed in practice.

## Scalability

`repo-state.md`'s Section 8 addresses scalability directly, and the conclusion is that
Planning itself is not where scaling difficulty lives:

> "**Grouping by `CodeLocation` equality scales well** — it's a set/map operation over
> already-computed data, independent of repo size. It gets *more* valuable, not less, as
> issue count grows, since the alternative (semantic/AI-based correlation) would scale in
> cost roughly linearly with issue count while this doesn't.
>
> **Hierarchy-based correlation (the harder case) also scales structurally fine** — it's
> a graph query over a structure Milestone 5 already builds once per run."

Both the shipped grouping algorithm and the not-yet-built hierarchy correlation pass are,
structurally, cheap: a hash-map pass and a graph query, respectively, over data that's
already fully computed by the time Planning runs. `detectConflicts` is the one place with
non-linear complexity — O(n²) over the group count — but the document is explicit that
this is a non-concern at this project's actual scale ("trivially fast at this project's
single-digit group counts," per the function's own doc comment) and, more importantly,
names precisely where the real scaling risk sits instead:

> "**Where scalability genuinely gets harder** is upstream of Planning, in Code
> Intelligence's own resolution precision at real scale (hundreds of components,
> arbitrary unknown repos) — but that's not a new concern this review introduces; it's
> already implicit in Milestone 5's own scoping (AST analysis was explicitly justified
> there for a *small, known* repo)."

The document leaves one concrete, forward-looking instruction for Planning's contract
specifically, in anticipation of that upstream difficulty — don't assume `CodeLocation`
equality will always be an exact-match boolean forever:

> "If Code Intelligence eventually needs to get fuzzier at scale (confidence-weighted
> resolution instead of always-exact AST matches), Planning's grouping function should
> already be shaped to accept 'same location, high confidence' as a graded signal rather
> than a strict boolean — which argues for `CodeLocation` keeping its existing
> `confidence` field meaningfully alive in the grouping decision now, rather than
> Planning silently assuming confidence is always `1.0` the way today's fixture happens
> to make true."

As shipped today, `planner.ts` does treat grouping-key equality as a strict boolean —
`CodeLocation.confidence` is not yet read anywhere in the grouping decision, because
every real resolver currently produces `confidence: 1.0` (see
[16-code-intelligence.md](16-code-intelligence.md)). This is an accurate description of
the current, small-known-repo scope, not a contradiction of the guidance above — it's the
kind of thing worth re-examining specifically once Code Intelligence's own resolution
precision becomes probabilistic rather than always-exact, and not before.

## See also

- [04-system-overview.md](04-system-overview.md) — where Planning sits in the whole system
- [06-folder-structure.md](06-folder-structure.md) — the `planner.ts`-inside-`detection/`
  naming quirk, and the parallel Reviewer-inside-`repair/` quirk
- [08-data-flow.md](08-data-flow.md) — how data shapes change across every pipeline stage
- [09-pipeline.md](09-pipeline.md) — one complete run traced through every transition,
  including the live `LOCATING → PLANNING` sequence this chapter's reordering produced
- [12-types.md](12-types.md) — `IssueGroup`, `ConflictWarning`, `RepairPlan`,
  `SourceReference` (`groupingKey`/`editTarget`), `CodeLocation`, and
  `LocationResolutionResult` in full
- [13-engineering-philosophy.md](13-engineering-philosophy.md) — determinism-by-default
  as a named engineering value, with this engine as its primary evidence
- [15-detection-engine.md](15-detection-engine.md) — the detectors producing the raw
  `DetectedIssue[]` Planning correlates
- [16-code-intelligence.md](16-code-intelligence.md) — the batch `locateAll` resolution
  step Planning now depends on running first
- [18-repair-engine.md](18-repair-engine.md) — the engine that consumes `IssueGroup` and
  `editTarget`, and the deferred AI-repair-strategy seam this chapter's Section 10
  discussion feeds into
- [34-limitations.md](34-limitations.md) — `LayoutUnderstanding` and other documented,
  deliberate non-implementations
- [`docs/repo-state.md`](repo-state.md) — the full architecture-review document this
  chapter quotes throughout; read it directly for the complete reasoning, including
  sections not excerpted here
- [`docs/milestone-6-repository-briefing.md`](milestone-6-repository-briefing.md) — the
  as-built factual snapshot taken immediately after this engine first went real
