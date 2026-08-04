# 19 — The Reviewer Engine

## Where this lives, and why that's worth explaining

The Reviewer has no top-level folder of its own. Its two source files —
`core/src/engines/repair/reviewer.ts` and `core/src/engines/repair/reviewerChecks/` —
live physically inside `core/src/engines/repair/`, alongside Repair's own
`strategies/`. [06-folder-structure.md](06-folder-structure.md) calls this out as a
deliberate organizational choice, not a historical accident (unlike the Planning
engine's own `planner.ts`, which lives inside `detection/` for genuinely historical
reasons): the Reviewer's only job is to critique the exact `ProposedPatch` that Repair
just produced, and it runs in the very next line of the very same
`processIssueGroup` loop iteration — see [09-pipeline.md](09-pipeline.md)'s per-group
loop walkthrough. Keeping the two physically adjacent mirrors how tightly they're
coupled in control flow, even though `reviewer.ts` remains its own independently
testable module with its own single entrypoint, `reviewPatch`, and its own registry.

This chapter covers the Reviewer only. Repair itself — the `RepairStrategy` registry,
the three deterministic strategies, retry-avoidance, `NoConfidentRepairError` — is
covered in full in [18-repair-engine.md](18-repair-engine.md). The one fact worth
restating here because it defines the Reviewer's entire input surface: **the
Reviewer's input is exactly Repair's `ProposedPatch` output**, paired with the same
`IssueGroup` Repair was given. The Reviewer never sees a `DetectedIssue`, a
`CodeLocation` in isolation, or anything upstream of Repair — only the two objects
already in scope at the moment `proposePatch` returns.

## Purpose: a structural gate, not a correctness gate

The file-top comment on `reviewer.ts` states the Reviewer's scope about as precisely
as a comment can:

> "Real Reviewer engine (Milestone 8): 100% deterministic structural consistency
> checking. Verifies Repair's own claims about its output — declared scope, declared
> strategy/confidence, declared target file — against the group that requested it.
> Never re-derives whether the fix is good (Repair's own correctness proof), never
> performs syntax/type validation (Repair's job), never performs pixel/visual
> comparison (Verification's exclusive domain), and never decides which alternative
> strategy Repair should try next (Repair's own D9 retry-avoidance logic owns that
> entirely). Reads no files, makes no network calls, mutates neither of its inputs."

Concretely, the Reviewer:

- **Never executes the patch.** It never runs `git apply`, never spawns a dev server,
  never invokes the TypeScript compiler against the patched result.
- **Never touches the filesystem beyond what the diff header itself claims.** It parses
  the diff's own `---`/`+++` text; it does not open, read, or stat any file on disk.
  There is no live-file-read step here analogous to Repair's `readRepoFile` (see
  [18-repair-engine.md](18-repair-engine.md)).
- **Never confirms the patch actually fixes anything.** That empirical question —
  does the defect actually disappear when this patch is really applied to a really
  running app? — belongs entirely to Verification, a later, separate stage (see
  [20-verification-engine.md](20-verification-engine.md)), which provisions a real
  `git worktree`, runs a real `npm install`, starts a real dev server, and re-runs the
  real detectors against it.

The Reviewer instead asks a narrower, purely self-referential question: **is this
patch internally consistent with its own claims and the group that requested it?**
Does the diff only touch the files the group said Repair was allowed to touch? Does a
patch calling itself `deterministic` actually report the confidence a deterministic
patch is required to report? Does the patch's own declared `targetFile` field agree
with the file the group's `editTarget` reference names? None of these questions
require running anything — they're answerable by reading two already-in-memory
JavaScript objects and one diff string.

## Why this stage exists at all, given Verification already checks correctness empirically

It would be reasonable to ask: if Verification is going to provision a real
environment and empirically confirm (or refute) that the patch fixes the defect, why
pay for a separate structural-review stage first? Two independent reasons, both
present in the codebase's own reasoning:

1. **Cost asymmetry.** Verification is expensive — a real `git worktree add`, a real
   `npm install`, a real dev server boot on an alternate port, a real Playwright
   re-capture. The Reviewer's entire check registry runs in-process, synchronously,
   against data already sitting in memory, in well under a millisecond. Every patch
   that fails review is a patch that never has to pay Verification's cost at all.
2. **A different class of problem.** Verification answers "does this patch fix the
   defect, without introducing a new one?" — a question about the *rendered result*.
   The Reviewer answers "is this patch's own output self-consistent with what it
   claims to be?" — a question about the *artifact itself*, independent of whether it
   would actually work if applied. A patch can be structurally perfect and still not
   fix the defect (Verification's job to catch); a patch can also be *malformed* in a
   way that has nothing to do with whether the underlying transform was a good idea —
   e.g., a `deterministic`-labeled patch that reports `confidence: 0.6` is an internal
   contradiction in Repair's own output, not a claim about the real world Verification
   would even be positioned to evaluate. Catching that class of bug here, for free,
   before ever reaching Verification, is strictly better than discovering it only
   after paying for a real provisioned environment.

These two stages are complementary, not redundant: the Reviewer is Repair's own
self-consistency audit; Verification is the empirical, executable proof. See "What the
Reviewer explicitly cannot catch" below for the sharpest statement of this boundary.

## The registry pattern: `checkRegistry.ts`

Exactly like Detection's Detectors, Code Intelligence's Resolvers, and Repair's
`RepairStrategy`s, the Reviewer dispatches through a registry rather than a branching
`switch` (see [13-engineering-philosophy.md](13-engineering-philosophy.md) for why
registries are the house convention throughout this codebase). The registry itself:

```ts
// core/src/engines/repair/reviewerChecks/checkRegistry.ts
export const checkRegistry: ReviewCheck[] = [
  scopeConsistencyCheck,
  strategyFieldValidityCheck,
  metadataPlausibilityCheck,
];
```

with the doc comment:

> "Every real ReviewCheck this milestone implements. Run against every deterministic
> patch, in order, regardless of issue type (D2) — reviewer.ts iterates this
> generically, no per-type branching. Adding a future check requires only a new file
> plus one new entry here."

There is one structural difference from every other registry in this codebase worth
calling out explicitly, because it's easy to assume `ReviewCheck` mirrors
`RepairStrategy` and it doesn't. `RepairStrategy` is keyed to a specific
`issueType` and is only ever a candidate via its own `matches(group)` structural
precondition — Repair's registry scan (`strategyRegistry.find(...)`) picks *one*
strategy out of many. `ReviewCheck`, by contrast, has no `issueType` field and no
`matches()` method at all. The doc comment on `reviewerChecks/types.ts` is explicit
about this being deliberate:

> "A single, generic structural consistency check run against every deterministic
> patch, regardless of issue type (D2) — unlike Detection's Detectors, Code
> Intelligence's Resolvers, or Repair's RepairStrategys, these checks don't vary by
> defect type, so there is deliberately no per-type registry here."

Every check in `checkRegistry` runs against *every* patch, unconditionally, every
time. There is no selection step — `reviewPatch` doesn't pick which checks apply, it
runs the whole list and lets each check decide pass or fail on its own terms.

## `reviewPatch`: how `reviewer.ts` aggregates every check's verdict

```ts
// core/src/engines/repair/reviewer.ts
export async function reviewPatch(
  patch: ProposedPatch,
  group: IssueGroup,
  options: ReviewerStubOptions = {},
): Promise<ReviewResult> {
  const findings = checkRegistry.map((check) => check.run(group, patch));

  if (options.forceReject) {
    findings.push({
      checkName: 'test-only-forced-rejection',
      passed: false,
      detail: `Simulated reviewer rejection of the patch to "${patch.targetFile}" (test-only injection).`,
    });
  }

  return buildResult(findings);
}
```

Step by step:

1. `checkRegistry.map((check) => check.run(group, patch))` — every registered check is
   invoked exactly once, synchronously, in registry-declared order
   (`scopeConsistency`, `strategyFieldValidity`, `metadataPlausibility`), producing one
   `ReviewFinding` per check regardless of whether that check passed or failed. This is
   the exact same "run everything, always" discipline `reviewPatch`'s own doc comment
   calls out for `patch.strategy`:

   > "Runs the full generic check registry regardless of patch.strategy or issue type
   > (D2) — no per-issue-type or per-strategy branching exists here or anywhere in
   > reviewerChecks/. Originally 'ai-generated' patches routed to a distinct 'not yet
   > implemented' outcome (Milestone 7); v1 productization fills in that dormant seam
   > — the Design Review Engine's 'Implement' flow is the first real producer of an
   > ai-generated patch, and it is held to exactly the same structural standard as a
   > deterministic one, not a lesser or separate one."

   This is a meaningful piece of history: `ProposedPatch.strategy: 'ai-generated'` was
   designed as a real, typed value from Milestone 7 onward (see
   [12-types.md](12-types.md)), but at that point in the codebase's life nothing ever
   produced one — it was a dormant seam, and at the time an `ai-generated` patch
   reaching the Reviewer would have been routed to a distinct "not yet implemented"
   outcome rather than reviewed for real. By the time of this Reviewer implementation
   (Milestone 8, and confirmed still true through v1 productization), that special
   case is gone entirely: an `ai-generated` patch — now genuinely produced by the
   Design Review Engine's "Implement" flow (see
   [22-design-review-ai.md](22-design-review-ai.md)) — runs through the identical
   `checkRegistry` an ordinary `deterministic` patch does, with exactly one
   accommodation (`strategyFieldValidityCheck` exempting it from the `confidence ===
   1.0` requirement — see below), not a parallel or lesser review path.

2. If `options.forceReject` is set, one synthetic `ReviewFinding` is appended —
   `checkName: 'test-only-forced-rejection'`, always `passed: false` — after the three
   real findings, never in place of them. See "The `forceReject` test-only override"
   below.

3. `buildResult(findings)` derives the aggregate `ReviewResult`:

```ts
// core/src/engines/repair/reviewer.ts
function buildResult(findings: ReviewFinding[]): ReviewResult {
  const failedFindings = findings.filter((finding) => !finding.passed);
  const approved = failedFindings.length === 0;

  return {
    approved,
    concerns: failedFindings.map((finding) => finding.detail),
    revisionInstruction: approved ? undefined : failedFindings[0].detail,
    findings,
  };
}
```

**The aggregation logic is a pure logical AND across every check.** `approved` is
`true` if and only if `failedFindings.length === 0` — every single registered check
(plus the forced-rejection finding, if injected) must pass. There is no partial
credit, no weighting, no "N out of 3 is good enough." A single failing check, of any
kind, rejects the whole patch.

`concerns` is the full array of every failed finding's `detail` string — if two checks
both fail, both details appear. `revisionInstruction` is **only ever the first failed
finding's `detail`**, in registry order — not a synthesized combination of every
failure. Because `checkRegistry`'s declared order is `scopeConsistency`,
`strategyFieldValidity`, `metadataPlausibility`, a patch that fails both
`scopeConsistency` and `metadataPlausibility` reports `scopeConsistency`'s detail as
`revisionInstruction` — registry order doubles as tie-break priority for which single
concern gets surfaced as *the* instruction, even though every failure still appears in
`concerns` and in the full `findings` array.

`findings` — the complete array, passes included — is retained on the result
regardless of the overall verdict. [12-types.md](12-types.md) documents this as the
Milestone 8 addition and the real source of truth: "one entry per registered check,
not just failures, so the full evidence trail is visible regardless of the overall
verdict. `concerns`/`revisionInstruction` continue to be derived from `findings` for
compatibility with earlier consumers rather than replaced outright." A consumer that
wants to know *everything* the Reviewer checked — not just what went wrong — reads
`findings`; a consumer that predates `findings` (or just wants the short version)
still gets a coherent `concerns`/`revisionInstruction` pair computed from it.

### The `ReviewResult`/`ReviewFinding` shapes, for reference

```ts
// core/src/types/index.ts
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

On rejection, `concerns` (and, at Milestone 8, `findings` too, via
`reviewFindings`) is what the orchestrator folds into the next `RepairAttemptContext`
if a retry is attempted — see [18-repair-engine.md](18-repair-engine.md)'s coverage of
`previousStrategyId`-based retry-avoidance and [09-pipeline.md](09-pipeline.md)'s
per-group loop step 4.

## Diagram: how the four findings aggregate into `approved`

```mermaid
flowchart TD
    P["ProposedPatch + IssueGroup"] --> R[reviewPatch]
    R --> C1[scopeConsistencyCheck.run]
    R --> C2[strategyFieldValidityCheck.run]
    R --> C3[metadataPlausibilityCheck.run]
    R -.->|"options.forceReject (test-only)"| C4["synthetic finding:\ntest-only-forced-rejection"]

    C1 --> F["findings: ReviewFinding[]"]
    C2 --> F
    C3 --> F
    C4 -.-> F

    F --> B[buildResult]
    B --> D{"any finding\npassed === false ?"}
    D -->|no, all passed| A1["approved: true\nconcerns: []\nrevisionInstruction: undefined"]
    D -->|yes, one or more failed| A2["approved: false\nconcerns: every failed finding's detail\nrevisionInstruction: FIRST failed finding's detail"]
```

## The four `ReviewCheck` implementations, in exhaustive detail

### 1. `diffHeaderParsing.ts` — a shared parsing helper, not a check

Per the folder listing (`core/src/engines/repair/reviewerChecks/`), `diffHeaderParsing.ts`
is deliberately not itself a `ReviewCheck` and is not registered in `checkRegistry`.
It exports a plain utility function, `parseDiffHeaders`, that other checks (currently
only `scopeConsistencyCheck`) depend on. Its file-top comment states its entire reason
for existing:

> "Parses a unified-diff string's own file headers (---/+++ markers, including the
> /dev/null new-file creation marker) to determine which files a patch touches (D4).
> Reviewer needs no filesystem access to check scope consistency — it never applies
> the diff, never reads current file content; the diff's own text is the complete,
> self-describing source of truth for 'what does this patch claim to touch.'"

```ts
// core/src/engines/repair/reviewerChecks/diffHeaderParsing.ts
export interface DiffTouchedFiles {
  modifiedFiles: string[];
  createdFiles: string[];
}

export function parseDiffHeaders(diff: string): DiffTouchedFiles {
  const lines = diff.split('\n');
  const modifiedFiles: string[] = [];
  const createdFiles: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const oldHeaderLine = lines[i];
    if (!oldHeaderLine.startsWith('--- ')) continue;

    const newHeaderLine = lines[i + 1];
    if (!newHeaderLine || !newHeaderLine.startsWith('+++ ')) continue;

    const oldHeader = oldHeaderLine.slice(4).trim();
    const newHeader = newHeaderLine.slice(4).trim();
    const newPath = newHeader.startsWith('b/') ? newHeader.slice(2) : newHeader;

    if (oldHeader === '/dev/null') {
      createdFiles.push(newPath);
    } else {
      modifiedFiles.push(newPath);
    }
  }

  return { modifiedFiles, createdFiles };
}
```

The algorithm is a pure line scan, not a full diff grammar parser:

1. Split the diff into lines.
2. For every line starting with `'--- '`, look at the very next line. If that next
   line does not start with `'+++ '`, the pair is skipped — this is a defensive guard
   against a hunk-body line that happens to coincidentally start with `--- ` (unlikely
   in practice, but the parser doesn't assume it can't happen).
3. Extract `oldHeader` and `newHeader` by slicing off the four-character `'--- '`/`'+++
   '` prefix and trimming. If `newHeader` starts with the conventional `b/` prefix, it
   is stripped.
4. If `oldHeader === '/dev/null'`, the pair describes a **created** file (per the
   traditional unified-diff convention `git apply` itself recognizes for new-file
   creation — see [18-repair-engine.md](18-repair-engine.md)'s coverage of
   `generateNewFileDiff`), and `newPath` is pushed to `createdFiles`. Every other pair
   describes a **modification** to an existing file, and `newPath` is pushed to
   `modifiedFiles`.

Notably, the parser does not require an `a/` prefix on the old header, and it never
inspects the `@@` hunk line at all — it only cares which files are touched and how,
not the content of the change. This is intentional: the Reviewer's checks that consume
`parseDiffHeaders` only ever need the *set of touched files*, never line-level detail.

### 2. `metadataPlausibility.ts` — is `patch.targetFile` self-consistent with the group?

File-top comment:

> "D3.3 (lightweight): patch.targetFile must match the filePath of the group's primary
> editTarget reference — not a re-derivation of correctness, just confirming the
> patch's own stated metadata isn't self-contradictory."

```ts
// core/src/engines/repair/reviewerChecks/metadataPlausibility.ts
function getPrimaryEditTarget(group: IssueGroup): SourceReference | undefined {
  return group.codeLocation.references.find((reference) => reference.editTarget);
}

export const metadataPlausibilityCheck: ReviewCheck = {
  checkName: 'metadataPlausibility',

  run(group: IssueGroup, patch: ProposedPatch): ReviewFinding {
    const editTarget = getPrimaryEditTarget(group);

    if (!editTarget) {
      return {
        checkName: 'metadataPlausibility',
        passed: false,
        detail: `Group "${group.id}" has no reference marked editTarget — cannot verify patch.targetFile plausibility.`,
      };
    }

    if (patch.targetFile !== editTarget.filePath) {
      return {
        checkName: 'metadataPlausibility',
        passed: false,
        detail:
          `patch.targetFile ("${patch.targetFile}") does not match group "${group.id}"'s primary editTarget ` +
          `reference file ("${editTarget.filePath}").`,
      };
    }

    return {
      checkName: 'metadataPlausibility',
      passed: true,
      detail: `patch.targetFile ("${patch.targetFile}") matches group "${group.id}"'s primary editTarget reference file.`,
    };
  },
};
```

Pass/fail logic, exhaustively:

1. Find the group's primary `editTarget` reference via `.find((reference) =>
   reference.editTarget)` — the same lookup pattern Repair's own strategies use against
   `SourceReference.editTarget` (see [12-types.md](12-types.md)'s coverage of the
   `groupingKey`/`editTarget` split). If no reference is marked `editTarget: true` at
   all, the check fails cleanly rather than throwing — a group with no `editTarget`
   reference is itself a structural anomaly (every real `CodeLocation` resolver sets
   exactly one), and `metadataPlausibilityCheck` treats it as an unverifiable claim,
   not a crash.
2. If a target exists, compare `patch.targetFile` (Repair's own self-reported field on
   `ProposedPatch`) against `editTarget.filePath` (the group's own claim about where
   the fix belongs) by strict string equality. A mismatch fails, naming both values in
   the detail so a human reading the finding doesn't have to go dig up either object.
3. Otherwise, passes, restating the matching file.

This check is explicitly "lightweight" per its own comment — it checks one field
against one field. It does not inspect the diff at all; it only cross-references two
already-declared strings.

### 3. `scopeConsistency.ts` — does the diff's actual scope match the group's declared scope?

File-top comment:

> "D3.1: every file the diff MODIFIES (not creates) must be among the group's
> editTarget-flagged reference file paths. A file the diff CREATES is always
> permitted — it couldn't have been a pre-existing editTarget reference, since it
> didn't exist before Repair ran (e.g. the missing-image strategy's new SVG asset)."

```ts
// core/src/engines/repair/reviewerChecks/scopeConsistency.ts
export const scopeConsistencyCheck: ReviewCheck = {
  checkName: 'scopeConsistency',

  run(group: IssueGroup, patch: ProposedPatch): ReviewFinding {
    const editTargetFilePaths = new Set(
      group.codeLocation.references.filter((reference) => reference.editTarget).map((reference) => reference.filePath),
    );
    const { modifiedFiles } = parseDiffHeaders(patch.diff);

    const offendingFile = modifiedFiles.find((file) => !editTargetFilePaths.has(file));
    if (offendingFile) {
      return {
        checkName: 'scopeConsistency',
        passed: false,
        detail:
          `Diff modifies "${offendingFile}", which is not among group "${group.id}"'s declared ` +
          `editTarget file(s) (${[...editTargetFilePaths].join(', ') || 'none'}).`,
      };
    }

    return {
      checkName: 'scopeConsistency',
      passed: true,
      detail: `Every modified file is among group "${group.id}"'s declared editTarget file(s); created files are unconditionally permitted.`,
    };
  },
};
```

Pass/fail logic, exhaustively:

1. Build `editTargetFilePaths`, a `Set<string>` of file paths from **only** the
   group's `editTarget: true` references — any reference marked `groupingKey: true`
   but `editTarget: false` is deliberately excluded from this set, confirmed by the
   unit test `'only checks against references marked editTarget, ignoring
   groupingKey-only references'`. This matters concretely for the missing-image
   defect shape (see [12-types.md](12-types.md)'s `SourceReference` coverage): the
   `groupingKey` reference (the template — `ProductCard.tsx`) is *correct code*, never
   meant to be edited, while the `editTarget` reference (the data — `products.ts`) is
   where the actual fix belongs. `scopeConsistencyCheck` must key off `editTarget`
   specifically, not `groupingKey`, or it would wrongly permit — or wrongly forbid —
   edits based on the wrong reference.
2. Call `parseDiffHeaders(patch.diff)` and take only `modifiedFiles` — `createdFiles`
   is deliberately never checked against the declared scope, per the file-top comment:
   a file the diff creates couldn't possibly have been declared as an `editTarget` in
   advance, since it didn't exist when the group was formed.
3. Find the first `modifiedFiles` entry not present in `editTargetFilePaths`. If one
   exists, the check fails, naming the offending file and the full declared set (or the
   literal string `'none'` if the set is empty).
4. Otherwise, passes.

The real-world case this check is built to correctly permit is the missing-image
strategy's combined diff (see [18-repair-engine.md](18-repair-engine.md)): it
*modifies* `products.ts` (a declared `editTarget`) and *creates* a brand-new SVG asset
under `playground/public/images/` (never declared, and correctly exempt because it's
in `createdFiles`, not `modifiedFiles`). `reviewer.integration.test.ts` isolates
exactly this finding against the real multi-file patch — see the testing section
below.

### 4. `strategyFieldValidity.ts` — is `ProposedPatch.strategy` internally consistent with `confidence`?

File-top comment:

> "D3.2: if strategy === 'deterministic', confidence must be exactly 1.0 — the same
> binary-correctness reasoning already applied to Detection's and Code Intelligence's
> deterministic outputs. Any other value indicates an internal inconsistency in
> Repair's own output, worth catching here rather than silently trusting it."

```ts
// core/src/engines/repair/reviewerChecks/strategyFieldValidity.ts
export const strategyFieldValidityCheck: ReviewCheck = {
  checkName: 'strategyFieldValidity',

  run(_group: IssueGroup, patch: ProposedPatch): ReviewFinding {
    if (patch.strategy === 'deterministic' && patch.confidence !== 1.0) {
      return {
        checkName: 'strategyFieldValidity',
        passed: false,
        detail: `A deterministic patch must have confidence exactly 1.0, but found ${patch.confidence}.`,
      };
    }

    return {
      checkName: 'strategyFieldValidity',
      passed: true,
      detail: `patch.strategy ("${patch.strategy}") and patch.confidence (${patch.confidence}) are internally consistent.`,
    };
  },
};
```

Pass/fail logic, exhaustively:

1. The `group` parameter is unused entirely (underscore-prefixed, per the codebase's
   convention for a deliberately-ignored parameter kept only to satisfy the shared
   `ReviewCheck.run(group, patch)` signature) — this check reasons purely about the
   patch object's own two fields, `strategy` and `confidence`, against each other.
2. The one and only failure condition: `patch.strategy === 'deterministic' &&
   patch.confidence !== 1.0`. A patch that calls itself deterministic must report
   `confidence` as exactly the literal `1.0` — anything else (`0.99`, `0`, `NaN`,
   etc.) is an internal contradiction, because a deterministic strategy is, by the
   design principle stated throughout this codebase (see
   [18-repair-engine.md](18-repair-engine.md) and
   [13-engineering-philosophy.md](13-engineering-philosophy.md)), binary-correct by
   construction — there is no such thing as a "mostly confident" deterministic
   transform.
3. **Every other combination passes** — critically, this includes any `ai-generated`
   patch at *any* confidence value, including low ones. The 1.0 constraint is
   deliberately scoped to `strategy === 'deterministic'` only; it never applies to
   `ai-generated`. Confirmed directly by the unit test `'does not apply the 1.0
   requirement to an ai-generated patch'`, which asserts a patch with `strategy:
   'ai-generated', confidence: 0.2` passes this check.

This asymmetry is the one place in the entire Reviewer where `patch.strategy`'s value
actually changes a check's behavior — and even here, it isn't per-issue-type
branching (D2 is preserved), it's a single, uniform rule applied identically
regardless of which of the three defect types produced the patch.

## The `forceReject` test-only override

```ts
// core/src/engines/repair/reviewer.ts
export interface ReviewerStubOptions {
  forceReject?: boolean;
}
```

with the doc comment:

> "Test-only failure injection. `forceReject` is read only by the Vitest suite (via
> RunPipelineOptions.testOnlyFailure) to deterministically exercise the
> REVIEWING -> RETRY -> FAILED_ISSUE path; the CLI never sets it. Every real check
> still runs even when forced — the forced rejection is layered on as one additional,
> clearly-labeled finding, so the resulting ReviewResult stays structurally reasoned
> rather than becoming a bypassed shortcut."

Two things are worth being precise about here:

- **`forceReject` never bypasses the real checks.** `reviewPatch` always runs
  `checkRegistry.map(...)` first, unconditionally, exactly as it would with no options
  passed at all. Only *after* the three genuine findings are computed does
  `reviewPatch` conditionally push a fourth, clearly-named synthetic finding
  (`checkName: 'test-only-forced-rejection'`) if `forceReject` is set. A structurally
  perfect patch under `forceReject: true` still has three passing findings *and* one
  failing one — never three findings replaced by a single fake rejection.
- **This mirrors Verification's own `forceFail`/`forceEnvironmentError` pattern**
  (see [20-verification-engine.md](20-verification-engine.md) and
  [09-pipeline.md](09-pipeline.md)'s per-group loop step 6): both engines expose a
  narrow, options-object-scoped, test-only injection point that layers a forced
  failure on top of genuine evaluation rather than short-circuiting evaluation
  entirely. Neither the web product nor the CLI (`RunPipelineOptions.testOnlyFailure`,
  consumed only by the orchestrator's own test-support plumbing) ever sets this in a
  real run — it exists purely so the Vitest suite can deterministically exercise the
  `REVIEWING → RETRY → FAILED_ISSUE` and (transitively) the `REPAIRING`
  retry-avoidance paths against the real Playground fixture, without needing to
  contrive an actually-malformed patch by hand.

`reviewer.integration.test.ts`'s "forced rejection" test group (see below) is the
concrete proof this behaves as documented, including the full end-to-end downstream
consequence through the orchestrator.

## Error handling and edge cases

The Reviewer's error-handling posture is unusually simple compared to Repair or
Verification, precisely because it does nothing that can fail in an interesting way:
no file I/O, no subprocess, no network call, no AST parsing. Every check function is a
plain, total, synchronous function over two already-validated in-memory objects — there
is no `try/catch` anywhere in `reviewer.ts` or `reviewerChecks/` because there is
nothing in this code path expected to throw during normal operation.

The edge cases that do exist are handled as ordinary *failing findings*, never as
thrown exceptions:

- **A group with no `editTarget` reference at all** — `metadataPlausibilityCheck`
  returns a clean `passed: false` finding rather than crashing on an `undefined`
  dereference (confirmed by the unit test `'fails cleanly (not a crash) when the group
  has no reference marked editTarget at all'`).
- **A diff with no recognizable `---`/`+++` header pairs** — `parseDiffHeaders`
  simply returns `{ modifiedFiles: [], createdFiles: [] }`; `scopeConsistencyCheck`
  then has nothing to flag as out-of-scope and passes vacuously. (This isn't directly
  exercised by a dedicated test, but follows directly from the algorithm: an empty or
  malformed diff produces an empty result, not an exception.)
- **A malformed diff-body line that happens to start with `'--- '`** — tolerated by
  `parseDiffHeaders`'s defensive check that the *very next* line must start with
  `'+++ '` before treating the pair as a real header; otherwise it's silently skipped,
  not treated as an error.

`reviewPatch` itself is declared `async` and returns a `Promise<ReviewResult>`, but
nothing inside it actually awaits anything — every check runs synchronously. This
mirrors `proposePatch`'s own shape (see [18-repair-engine.md](18-repair-engine.md)):
the `async` signature exists for interface consistency with the orchestrator's `await
reviewPatch(...)` call site and to leave room for the checks becoming genuinely
asynchronous in the future, not because anything currently awaits.

**Non-mutation** is treated as a load-bearing guarantee, not an incidental property —
`reviewer.ts`'s file-top comment states it explicitly ("mutates neither of its
inputs"), and it's directly asserted by a dedicated unit test (see below) that
deep-clones both `group` and `patch` before calling `reviewPatch` and deep-equals them
after. No check ever assigns into `group` or `patch`; every finding is a freshly
constructed object.

## How it's tested

### `reviewer.test.ts` — aggregation logic, in isolation

Uses shared `makePatch()`/`makeGroup()` fixture builders from
`core/tests/engines/repair/testFixtures.ts` (the same fixtures Repair's own strategy
unit tests use). Test groups:

**`reviewPatch — deterministic path aggregation (D2/D5)`:**
- `runs all 3 registered checks and approves when all pass` — asserts
  `findings.length === 3`, all three passed, three distinct `checkName`s, `concerns:
  []`, `revisionInstruction: undefined`.
- `rejects and derives concerns/revisionInstruction from failed findings when a check
  fails` — uses a patch with a wrong `targetFile`; asserts `approved === false`,
  `concerns` equals the failed findings' `.detail` array, and `revisionInstruction`
  equals the *first* failed finding's detail.

**`reviewPatch — ai-generated patches run the same generic checks (v1 productization)`:**
- `runs all 3 registered checks (no distinct AI-only path) and approves a
  structurally valid ai-generated patch` — `makePatch({ strategy: 'ai-generated' })`
  still produces 3 findings, all passing, proving `strategyFieldValidityCheck` doesn't
  penalize `ai-generated` and no other check special-cases it either.
- `still rejects a structurally invalid ai-generated patch via the same checks a
  deterministic one would fail` — a wrong `targetFile` plus `strategy: 'ai-generated'`
  still fails, via the same `metadataPlausibility`-style path a deterministic patch
  would.

**`reviewPatch — read-only, no mutation of inputs`:**
- `does not mutate its group or patch inputs` — deep-clones both before calling,
  deep-equals both after.
- `forceReject layers one real, labeled finding on top of genuine check results
  rather than bypassing them` — asserts `findings.length === 4` (3 real + 1 forced),
  the first 3 all pass, the 4th is `checkName: 'test-only-forced-rejection'`, `passed:
  false`, and `revisionInstruction` equals the forced finding's detail (since it's the
  only failing one, hence the first).

### Per-check unit tests (`reviewerChecks/*.test.ts`)

**`metadataPlausibility.test.ts`** — three tests directly against
`metadataPlausibilityCheck.run`: passes when `targetFile` matches the primary
`editTarget` reference file; fails, naming both values, when it diverges; fails
cleanly (not a crash) when the group has no `editTarget` reference at all.

**`scopeConsistency.test.ts`** — five tests directly against
`scopeConsistencyCheck.run`: passes when the diff modifies exactly the declared
`editTarget` file; fails, naming the offending file, when the diff modifies a file
outside the declared set; permits a created (new) file even though it's undeclared
(the missing-image shape: a combined diff modifying `products.ts` and creating an
undeclared `new-asset.svg` via a `/dev/null` header passes); still fails a multi-file
diff if *any* modified — not created — file is out of scope (declared file modified
correctly, plus an undeclared file also modified, fails, naming it); and — the most
structurally important case — only checks against references marked `editTarget`,
ignoring `groupingKey`-only references: a group with one `groupingKey: true,
editTarget: false` reference and one `editTarget: true` reference lets a patch that
modifies only the `editTarget` file pass, but a patch that modifies only the
`groupingKey`-only file fails, proving the check is scoped strictly to `editTarget`,
never `groupingKey`.

**`strategyFieldValidity.test.ts`** — three tests: passes when a deterministic patch
has `confidence` exactly `1.0`; fails, naming the actual value found, when a
deterministic patch has any other confidence (`0.5`, asserted present in the detail
string); does not apply the `1.0` requirement to an `ai-generated` patch (`strategy:
'ai-generated', confidence: 0.2` passes).

### `reviewer.integration.test.ts` — what it proves that the unit tests alone don't

This is the same real-pipeline setup `repair.integration.test.ts` uses — a real
`captureBaseline()` → `detectIssues()` → `locateAll()` → `planRepairs()` →
`proposePatch()` run against the real, live Playground app, no mocks — with
`reviewPatch()` additionally called on every one of the three resulting real patches,
plus (in one test) the full orchestrator entrypoint, `runPipeline()`. What the
unit tests above establish only against synthetic fixtures, this test establishes
against the actual codebase's actual defects and actual generated diffs:

- `approves all 3 real patches, each with exactly 3 passing findings` — the baseline
  proof that the checks genuinely accept the genuinely-correct output of every real
  strategy, not just contrived fixture data shaped to pass.
- `correctly approves the missing-image group's multi-file diff via scopeConsistency`
  — isolates the `scopeConsistency` finding specifically for the one real multi-file
  patch in the entire system (`products.ts` correction + new SVG asset creation) and
  asserts it passed. Unit tests prove the "created files are always permitted" rule
  works on synthetic multi-file diffs; this test is the integration-level proof it
  correctly handles the one genuine multi-file diff Repair's real strategies ever
  produce.
- `does not mutate the real groups or patches it reviewed` — re-runs `reviewPatch` on
  the same real objects and asserts byte-for-byte (`toEqual`) identical results,
  proving determinism and non-mutation together against real data, not just fixtures.
- **`Reviewer + Repair integration — forced rejection (Acceptance Criterion 10)`** —
  `a forced review rejection is structurally reasoned, routes the orchestrator to
  REPAIRING, and Repair correctly refuses to blindly retry`. This is the test that
  most justifies calling this file an *integration* test rather than a larger unit
  test, because it proves something no unit test — of the Reviewer alone or of Repair
  alone — can prove in isolation: the real, cross-engine consequence of a rejection.
  It runs in two parts:
  1. Directly calls `reviewPatch(patch, group, { forceReject: true })` on the real
     `horizontal-overflow` group's real patch, and asserts the forced finding is
     present and failing with a non-empty detail, *and* that the three real checks all
     still passed alongside it — confirming `forceReject` layers rather than bypasses,
     against real data.
  2. Then runs the **full orchestrator** via `runPipeline({ testOnlyFailure: {
     issueGroupId: group.id, stage: 'reviewer' } })` and asserts `result.finalState
     === 'COMPLETE'`, `result.summary.noStrategyGroupIds` equals `[group.id]`, and
     `result.summary.failedIssueGroupIds` equals `[]`. This is the true end-to-end
     proof of the chain documented in [18-repair-engine.md](18-repair-engine.md) and
     [11-state-machine.md](11-state-machine.md): a forced review rejection causes the
     orchestrator to construct a `RepairAttemptContext` and retry `REPAIRING` →
     `proposePatch` excludes `'horizontal-overflow'` (the only strategy that matches
     this group's structural shape) → since this milestone registers exactly one
     strategy per defect type, no alternative exists, so `proposePatch` throws
     `NoConfidentRepairError` → the orchestrator catches it and routes to
     `FAILED_ISSUE` via the dedicated `NO_STRATEGY_MATCHED` edge → the group is
     recorded under `noStrategyGroupIds`, **not** `failedIssueGroupIds` — confirming
     these really are the orchestrator's two distinct outcome buckets in a real,
     fully-wired run, not just in isolated unit assertions about each piece.

What the unit tests alone could never show: that a rejection produced by the Reviewer
actually reaches the orchestrator's retry machinery, actually triggers Repair's own
retry-avoidance logic, and actually lands in the *correct* one of `RunSummary`'s four
distinct outcome ID lists — a claim about wiring across three separate modules
(Reviewer, Repair, orchestrator) that no single module's unit tests are positioned to
verify.

## How to add a new `ReviewCheck`

Adding a new structural check requires no changes to `reviewer.ts` itself:

1. Create a new file under `core/src/engines/repair/reviewerChecks/`, e.g.
   `newConcern.ts`.
2. Implement the `ReviewCheck` interface:
   ```ts
   export interface ReviewCheck {
     checkName: string;
     run(group: IssueGroup, patch: ProposedPatch): ReviewFinding;
   }
   ```
   Give it a unique, descriptive `checkName` (used both as the finding's own
   `checkName` field and, implicitly, as this check's identity in test assertions and
   logs). Write `run()` as a pure, total, synchronous function — no file I/O, no
   network calls, no mutation of either parameter — that returns exactly one
   `ReviewFinding` (`{ checkName, passed, detail }`) with a `detail` string that names
   concrete values (file paths, expected vs. actual) rather than a generic message, so
   a failing finding is immediately actionable without cross-referencing other data.
   If the new check needs to reason about which files a diff touches, reuse
   `parseDiffHeaders` from `diffHeaderParsing.ts` rather than writing a second diff
   parser.
3. Add exactly one new entry to the `checkRegistry` array in `checkRegistry.ts`,
   importing the new check and appending (or inserting, if its failure should take
   revisionInstruction priority over an existing check) it into the array.
4. No change to `reviewer.ts` is required — `reviewPatch` iterates `checkRegistry`
   generically, with no per-check branching, so the new check runs against every
   patch, of every strategy and issue type, automatically.
5. Add a dedicated unit test file under `core/tests/engines/repair/reviewerChecks/`
   mirroring the shape of the three existing ones: a true-positive pass case, at least
   one deliberately-wrong-shape failure case with an assertion on the `detail` text
   naming the actual offending value(s), and — if the check has a subtle scoping rule
   analogous to `scopeConsistency`'s `editTarget`-vs-`groupingKey` distinction — an
   explicit test proving the check respects that boundary rather than over- or
   under-applying.

Because `ReviewCheck` has no `matches()`/applicability concept (unlike
`RepairStrategy`), a new check is automatically universal — there is no way to scope
it to only certain issue types without writing that logic inside the check's own
`run()` body, and doing so would go against the check registry's entire design intent,
which — per `reviewerChecks/types.ts`'s own doc comment — is that "these checks don't
vary by defect type, so there is deliberately no per-type registry here."

## What the Reviewer explicitly cannot catch

This is the boundary worth stating as plainly as possible, because it's the answer to
"why do we still need Verification if the Reviewer already checked the patch":

- **Whether the diff's actual code change is semantically or visually correct.** The
  Reviewer never inspects what the diff's added/removed lines actually *do* — only
  which files they claim to touch and whether the patch's own metadata is
  self-consistent. A patch that is structurally flawless by every one of the three
  checks — correct scope, correct confidence, correct target file — but whose actual
  transform is subtly wrong (adds the wrong class name, corrects the wrong property,
  targets the right file but the wrong line) will pass review cleanly. Only
  Verification, by actually applying the patch to a real provisioned copy of the app
  and re-running the real detectors against it, can catch this.
- **Syntax or type errors in the patched file.** The Reviewer never parses the
  patched result with the TypeScript compiler (or any parser) — it only reads the
  diff's own header text via `parseDiffHeaders`. A patch that would fail to compile if
  actually applied passes review as long as its metadata is self-consistent.
- **Whether the diff even applies cleanly.** The Reviewer never runs `git apply` or
  `git apply --check` — it treats the diff text as self-describing and trusts its
  header claims without ever testing them against a real file tree. (Repair's own
  integration test, `repair.integration.test.ts`, is what actually shells out to real
  `git apply --check` — see [18-repair-engine.md](18-repair-engine.md) — but that's a
  property of Repair's test suite, not something the Reviewer itself verifies at
  runtime.)
- **Anything about runtime or rendered behavior.** No browser, no build, no dev
  server, no file I/O of the target files at all. "Reads no files, makes no network
  calls" is not a simplification — it is a literal, complete description of the
  Reviewer's I/O surface.

The dividing line, stated once more for clarity: the Reviewer proves a patch is
*honest about itself* — that its own claimed scope, strategy, confidence, and target
file are mutually consistent with each other and with the group that requested it. It
is entirely possible, and expected in principle, for a patch to be perfectly honest
about itself while still being wrong about the world. Catching *that* — a structurally
perfect patch that simply doesn't fix the defect, or introduces a new one — is
Verification's job alone, and Verification's job alone is exactly why it exists as a
further, separate, more expensive stage rather than being folded into the Reviewer.
See [20-verification-engine.md](20-verification-engine.md) for the full treatment of
what happens once a patch clears this gate.

## See also

- [04-system-overview.md](04-system-overview.md)
- [08-data-flow.md](08-data-flow.md)
- [09-pipeline.md](09-pipeline.md)
- [12-types.md](12-types.md)
- [13-engineering-philosophy.md](13-engineering-philosophy.md)
- [18-repair-engine.md](18-repair-engine.md)
- [20-verification-engine.md](20-verification-engine.md)
- [31-testing.md](31-testing.md)
- [34-limitations.md](34-limitations.md)
