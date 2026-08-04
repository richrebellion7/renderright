# 18 — The Repair Engine

## Purpose

The Repair engine's entire public surface is one function:

```ts
export async function proposePatch(group: IssueGroup, attemptContext?: RepairAttemptContext): Promise<ProposedPatch>
```

Given one `IssueGroup` — a root-cause-deduplicated cluster of `DetectedIssue`s already
resolved to a single `CodeLocation` by Code Intelligence (see
[16-code-intelligence.md](16-code-intelligence.md)) — Repair produces exactly one
candidate `ProposedPatch`: a real, applyable unified diff, not a description of a fix or
a suggestion for a human to act on. The file-top comment on `core/src/engines/repair/index.ts`
states the engine's design stance in one sentence:

> "Real Repair engine (Milestone 7): hybrid by design — deterministic-complete for the 3
> known real defects, AI-assisted fallback designed as a real, testable seam (D2) but not
> wired to an actual model this milestone. Registry-driven, no per-type conditional
> branching here — same discipline as Detection's Detectors and Code Intelligence's
> Resolvers; every strategy owns its own AST transform and structural precondition
> check."

Two claims are packed into that comment and both are load-bearing for the rest of this
chapter. First, "hybrid by design" does not mean the engine sometimes calls an LLM today
— it means the shared `ProposedPatch.strategy` type (`'deterministic' | 'ai-generated'`,
see [12-types.md](12-types.md)) has room for a future AI-assisted path, and the engine's
own internals are shaped so that path could be added as a fourth strategy without
touching `proposePatch` itself. Second, "deterministic-complete for the 3 known real
defects" means precisely what it says: every defect type Detection currently knows how
to find (`missing-image`, `text-overflow`, `horizontal-overflow` — see
[15-detection-engine.md](15-detection-engine.md)) has a proven, structurally-verified,
100%-confidence fix registered against it. There is no defect type today for which
Repair falls back to guessing.

Repair's output is not the end of the story. The very next stage, the Reviewer, exists
specifically to critique what Repair claims about its own output — see
[19-reviewer-engine.md](19-reviewer-engine.md) — so everything this chapter describes
about `ProposedPatch`'s fields (`targetFile`, `strategy`, `confidence`, and what the
`diff` actually touches) matters twice: once because it's what gets applied, and again
because it's exactly what the Reviewer holds Repair accountable for a few milliseconds
later in the same pipeline run.

## The registry pattern and precedence order

Repair follows the same architectural discipline as every other defect-type-specific
stage in the codebase (Detection's Detectors, Code Intelligence's Resolvers, and the
Reviewer's own checks) — see [13-engineering-philosophy.md](13-engineering-philosophy.md),
Value 3: a registry of independently-implemented, independently-testable units, iterated
generically, never a `switch (issue.type)` with inline per-case logic.

`core/src/engines/repair/strategyRegistry.ts` is the entire registry:

```ts
export const strategyRegistry: RepairStrategy[] = [
  correctProductImageDataStrategy,
  addTextOverflowHandlingStrategy,
  addFlexWrapStrategy,
];
```

Its doc comment states the precedence rule explicitly:

> "Every real RepairStrategy this milestone implements, in precedence order. Ambiguity
> among multiple valid strategies is resolved by this array's order at registration time,
> not runtime selection (D7) — today each known defect type has exactly one registered
> strategy, so no real precedence conflict exists yet, but repair/index.ts iterates this
> generically (no per-type branching), so adding a future higher-precedence strategy
> requires only a new file plus one new entry here, ordered before whichever strategy it
> should take priority over."

This is **D7**: precedence is a static, readable fact about array order at file-load
time, never a runtime heuristic (a confidence score, a "most specific match wins" rule,
anything computed). Nothing in this codebase currently needs two strategies competing for
the same group, but the mechanism is already generic enough to support it the moment it's
needed — the same "design the seam, don't build what isn't needed yet" discipline
documented in [13-engineering-philosophy.md](13-engineering-philosophy.md), Value 2.

## `proposePatch`'s exact algorithm

The full implementation of `index.ts` is short enough to read as a unit:

```ts
export async function proposePatch(group: IssueGroup, attemptContext?: RepairAttemptContext): Promise<ProposedPatch> {
  const excludedStrategyId = attemptContext?.previousStrategyId;

  const strategy = strategyRegistry.find(
    (candidate) => candidate.issueType !== excludedStrategyId && candidate.matches(group),
  );

  if (!strategy) {
    const reason = attemptContext
      ? `No alternative repair strategy is registered for group "${group.id}" once "${excludedStrategyId}" is ` +
        `excluded after a ${attemptContext.failureReason} on attempt ${attemptContext.attemptNumber} — a ` +
        'deterministic strategy is never blindly retried.'
      : `No registered repair strategy's structural precondition matched group "${group.id}".`;
    throw new NoConfidentRepairError(reason);
  }

  return strategy.generate(group);
}
```

Step by step:

1. **`excludedStrategyId`** is read straight off `attemptContext?.previousStrategyId`. On
   a first attempt the orchestrator calls `proposePatch(group)` with no second argument
   at all, so `attemptContext` is `undefined` and `excludedStrategyId` is `undefined` —
   nothing gets excluded, because no `RepairStrategy.issueType` value is ever literally
   `undefined`.
2. **`strategyRegistry.find(...)`** walks the array in the exact declared order from
   `strategyRegistry.ts` (`correctProductImageDataStrategy`, then
   `addTextOverflowHandlingStrategy`, then `addFlexWrapStrategy`) and returns the first
   candidate for which **both** conditions hold: `candidate.issueType !== excludedStrategyId`
   (retry-avoidance, covered in its own section below) **and** `candidate.matches(group)`
   (the strategy's own structural precondition check, covered per-strategy below). Both
   conditions are evaluated together per candidate — a strategy that would otherwise
   match is skipped outright if its `issueType` is the excluded one; the scan does not
   stop at the first `matches()` success and then separately check exclusion.
3. **If nothing is found**, the reason string branches on whether this was a retry — see
   the `NoConfidentRepairError` section below for the exact two variants.
4. **If a strategy is found**, `strategy.generate(group)` is called and its return value
   is the function's result. `generate` is declared synchronously in the `RepairStrategy`
   interface (`generate(group: IssueGroup): ProposedPatch`, no `Promise`), but because
   `proposePatch` itself is `async`, the plain `ProposedPatch` value returned from
   `generate` is implicitly wrapped in a resolved `Promise` by the language — no
   strategy author needs to think about async at all; every strategy's actual work
   (reading a file, parsing it, string-splicing) is fully synchronous.

```mermaid
flowchart TD
    A["proposePatch(group, attemptContext?)"] --> B["excludedStrategyId = attemptContext?.previousStrategyId"]
    B --> C["scan strategyRegistry in declared order:\ncorrectProductImageData, addTextOverflowHandling, addFlexWrap"]
    C --> D{"candidate.issueType !== excludedStrategyId\nAND candidate.matches(group) ?"}
    D -- "no match found in whole array" --> E{"attemptContext present?"}
    E -- "yes (retry)" --> F["reason: 'No alternative repair strategy is\nregistered for group X once Y is excluded\nafter a &lt;failureReason&gt; on attempt N —\na deterministic strategy is never blindly retried.'"]
    E -- "no (first attempt)" --> G["reason: 'No registered repair strategy's\nstructural precondition matched group X.'"]
    F --> H["throw NoConfidentRepairError(reason)"]
    G --> H
    D -- "first qualifying candidate found" --> I["strategy.generate(group)"]
    I --> J["readRepoFile — live disk read"]
    J --> K["ts.createSourceFile — TSX/TS parse"]
    K --> L["locate exact AST node\n(className literal or imageUrl property)"]
    L --> M{"node located?"}
    M -- "no" --> N["throw plain Error\n(hard failure, not a wrong patch)"]
    M -- "yes" --> O["string-splice new content\naround node.getStart()/getEnd()"]
    O --> P["generateUnifiedDiff / generateNewFileDiff / combineDiffs"]
    P --> Q["return ProposedPatch\nstrategy: 'deterministic', confidence: 1.0"]
```

## `NoConfidentRepairError`: exactly when it's thrown

`NoConfidentRepairError` is defined in `core/src/engines/repair/types.ts`, deliberately
**not** in the shared `core/src/types/index.ts` contract — the file's own header comment
notes "nothing outside repair/ needs these." It is a minimal, named `Error` subclass:

```ts
export class NoConfidentRepairError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'NoConfidentRepairError';
  }
}
```

Its doc comment states exactly the two situations that throw it:

> "Thrown when Repair cannot confidently produce a patch — either no registered
> strategy's matches() returned true for a group's structural shape (first attempt), or
> retry-avoidance (D9) excluded the only strategy that previously matched and no
> alternative exists. A distinct, recognizable type the orchestrator explicitly catches
> and routes to the new REPAIRING -> FAILED_ISSUE edge (D8) — never allowed to bubble up
> as an indistinguishable generic error."

The two reason strings, verbatim from `index.ts`, are not cosmetic — they encode which of
the two situations actually happened, so a developer reading a failed run's log never has
to guess:

- **First-attempt case** (`attemptContext` is `undefined`):
  `` `No registered repair strategy's structural precondition matched group "${group.id}".` ``
- **Retry case** (`attemptContext` is present, and excluding `previousStrategyId` leaves
  nothing else that matches):
  `` `No alternative repair strategy is registered for group "${group.id}" once "${excludedStrategyId}" is excluded after a ${attemptContext.failureReason} on attempt ${attemptContext.attemptNumber} — a deterministic strategy is never blindly retried.` ``

These are exercised by two distinct real test files. `noStrategyMatched.test.ts` builds a
synthetic group referencing a wholly fictional `SomeUnknownComponent.tsx` and asserts
`proposePatch(group)` rejects with `NoConfidentRepairError` — the first-attempt variant,
since no `attemptContext` is passed at all. `retryAvoidance.test.ts` (covered fully
below) drives the second variant, by first succeeding against a real
`horizontal-overflow` group and then retrying with that same group's already-matched
strategy excluded.

The orchestrator (`core/src/orchestrator/stateMachine.ts`) is the sole real caller of
`proposePatch`, and its catch block is exact about which errors it intercepts:

```ts
try {
  patch = await proposePatch(group, attemptContext);
} catch (error) {
  if (error instanceof NoConfidentRepairError) {
    currentState = transition(logger, currentState, 'FAILED_ISSUE', 'NO_STRATEGY_MATCHED', {
      groupId: group.id,
      reason: error.message,
    });
    return { finalState: currentState, outcome: 'NO_STRATEGY' };
  }
  throw error;
}
```

Only `NoConfidentRepairError` is caught and routed to `FAILED_ISSUE` via the dedicated
`NO_STRATEGY_MATCHED` edge, tallied separately in `RunSummary.noStrategyGroupIds` — never
mixed into `failedIssueGroupIds` (the "a strategy DID produce a patch, but review or
verification rejected it every time" bucket, `RETRIES_EXHAUSTED`). Any other error a
strategy's `generate()` throws — a plain `Error` when an expected AST node can't be
located, discussed per-strategy below — is deliberately **re-thrown**, not swallowed.
Repair failing to find a strategy at all is categorically different, and reported
differently, from a strategy that thought it matched but then hit an internal
inconsistency while generating the patch. See [11-state-machine.md](11-state-machine.md)
for the complete table of `FAILED_ISSUE` edges.

## The `RepairStrategy` interface and its `matches()` discipline

`core/src/engines/repair/types.ts` defines the shape every strategy implements:

```ts
export interface RepairStrategy {
  issueType: DetectedIssue['type'];
  matches(group: IssueGroup): boolean;
  generate(group: IssueGroup): ProposedPatch;
}
```

The doc comment on `matches` is the design rule that governs every strategy below, and is
worth quoting in full because it is the exact standard each strategy's test suite proves
against:

> "A real structural precondition check, not a rubber stamp against issueType alone — a
> future issue of the same type but a different structural shape (e.g. missing the
> expected editTarget reference, or pointing at an unexpected file) must correctly fail
> to match rather than being force-fit."

In practice this means no strategy's `matches()` ever checks only "does some
`DetectedIssue` in this group have `type === 'horizontal-overflow'`." Every real
`matches()` implementation inspects the group's `codeLocation.references` — specifically
the one reference flagged `editTarget: true` (see `SourceReference` in
[12-types.md](12-types.md)) — and checks its `role`, `filePath`, and either
`matchedClassNames` or free-text `description` content, so a structurally different group
of the same nominal issue type is correctly rejected rather than force-fit into a fix
that doesn't actually apply to it.

## The three strategies

### `addFlexWrapStrategy` (`issueType: 'horizontal-overflow'`)

File-top comment: "Deterministic strategy for horizontal-overflow: adds `flex-wrap` to
FeatureBadges.tsx's container `<div>`, via a precise TypeScript-Compiler-API-located
className string-literal node — never regex/string-splicing (D3)."

**`matches(group)`** — three independent structural conditions, all required:

```ts
matches(group) {
  const editTarget = getEditTarget(group);
  return (
    editTarget?.role === 'template' &&
    editTarget.filePath === FEATURE_BADGES_FILE &&
    (editTarget.matchedClassNames?.includes('flex') ?? false)
  );
},
```

`role === 'template'`, the exact file path, and the presence of the Tailwind `'flex'`
class in `matchedClassNames` together prove this is genuinely the flex container being
targeted — not merely any element in the right file, and not a data-role reference that
happens to share the file name.

**`generate()`** — fully deterministic against the *live* file (the `group` argument
itself is unused, named `_group`):

1. `readRepoFile(FEATURE_BADGES_FILE)` — a fresh disk read, never content cached on the
   group (see the fileAccess.ts section below).
2. `ts.createSourceFile(FEATURE_BADGES_FILE, originalContent, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)`.
3. A private recursive AST walker, `findContainerDivClassNameLiteral`, uses
   `ts.forEachChild` to find a `ts.isJsxElement(node)` whose opening-tag identifier text
   is `'div'`, then locates its `className` `JsxAttribute` whose initializer is a
   `ts.StringLiteral` — capturing the actual AST node (not its text), so its exact source
   offsets are known via `getStart()`/`getEnd()`. If nothing is found, `generate` throws
   a plain `Error('addFlexWrap: could not locate the container <div> className in ...')`
   — a hard failure rather than a silently wrong patch.
4. `literal.text.split(/\s+/).filter(Boolean)` produces `existingClasses`.
5. An idempotency guard appends `'flex-wrap'` only if not already present:
   `newClasses = existingClasses.includes(FLEX_WRAP_CLASS) ? existingClasses : [...existingClasses, FLEX_WRAP_CLASS]`.
6. The new file content is built by **string slicing around the literal's exact source
   positions** — AST-located, then text-spliced, never a full AST re-print:

   ```ts
   const newContent =
     originalContent.slice(0, literal.getStart(sourceFile)) +
     `"${newClasses.join(' ')}"` +
     originalContent.slice(literal.getEnd());
   ```

7. `generateUnifiedDiff(FEATURE_BADGES_FILE, originalContent, newContent)`.
8. Returns `{ diff, targetFile: FEATURE_BADGES_FILE, explanation, rootCauseFlag: true, strategy: 'deterministic', confidence: 1.0 }`.

The real observed diff line: `-    <div className="flex gap-2 px-4 py-2">` becomes
`+    <div className="flex gap-2 px-4 py-2 flex-wrap">` — every existing class preserved,
one appended.

### `addTextOverflowHandlingStrategy` (`issueType: 'text-overflow'`)

Structurally a near-mirror of `addFlexWrapStrategy` — same discipline, different target,
different tag, different class.

File-top comment: "Deterministic strategy for text-overflow: adds an overflow-handling
Tailwind class to ProductCard.tsx's `<h3>` element, via a precise
TypeScript-Compiler-API-located className string-literal node — never regex/string-splicing (D3)."

`PRODUCT_CARD_FILE = 'playground/src/components/ProductCard.tsx'`,
`OVERFLOW_CLASS = 'truncate'`. `findH3ClassNameLiteral` is the same walker pattern,
matching tag name `'h3'` instead of `'div'`.

**`matches(group)`** uses a different signal than `addFlexWrap` — the reference's
free-text `description` rather than `matchedClassNames`:

```ts
editTarget?.role === 'template' &&
editTarget.filePath === PRODUCT_CARD_FILE &&
editTarget.description.includes('<h3>')
```

Requiring the literal substring `'<h3>'` in `description` (rather than checking a class
list) is deliberate — this reference carries no `matchedClassNames` signal analogous to
`addFlexWrap`'s `'flex'` check, so the strategy leans on Code Intelligence's own
descriptive text instead, and still correctly rejects a `ProductCard.tsx` template
reference whose description names a different element (e.g. `<img>`) — proven by the
test case `'does not match a template reference in ProductCard.tsx that is not the <h3>'`.

`generate()` follows the identical shape: reads the file live, parses `TSX`, locates the
`<h3>` className literal (throwing `Error('addTextOverflowHandling: could not locate the <h3> className in ...')`
if absent), splits/dedupes/appends `'truncate'`, splices the new quoted string in, builds
the diff, and returns the same metadata shape. Real observed diff:
`-          <h3 className="whitespace-nowrap text-base font-semibold text-neutral-900">{product.name}</h3>`
becomes
`+          <h3 className="whitespace-nowrap text-base font-semibold text-neutral-900 truncate">{product.name}</h3>`.

### `correctProductImageDataStrategy` (`issueType: 'missing-image'`)

The most structurally complex of the three — the only strategy that edits a **data**
file rather than a template, the only one that generates a brand-new asset file, and the
only one whose output is a combined multi-file diff.

File-top comment, verbatim:

> "Deterministic strategy for missing-image: corrects products.ts's broken imageUrl AND
> generates a correctly-named local SVG placeholder asset for that product — a single
> multi-file unified diff spanning both changes (D4). Locates the exact broken imageUrl
> string literal via the TypeScript Compiler API (never regex/string-splicing, D3), keyed
> by the editTarget reference's line — the data reference, not the template, per D1: the
> actual mistake lives in products.ts, not ProductCard.tsx."

That last sentence is the crux of how this strategy reconciles the two things a
`missing-image` `CodeLocation` carries: a **template** reference (`ProductCard.tsx`'s
`<img>` — correct, reused code, and the reference Planning treats as the stable
**grouping key**, since it's the one thing every broken-image observation for that
component shares) and a **data** reference (`products.ts` — the literal broken `imageUrl`
string, unique per product, and genuinely where the mistake lives). `SourceReference`'s
`groupingKey`/`editTarget` split exists exactly to let these diverge (see
[12-types.md](12-types.md)): the template is `groupingKey: true` because it's how
Planning recognizes "this is the same underlying defect shape," while the data reference
is `editTarget: true` because it's what actually needs to change. `matches()` reads only
`editTarget`, never `groupingKey` — Repair does not care how the group was formed, only
what it's licensed to edit:

```ts
matches(group) {
  const editTarget = getEditTarget(group);
  return editTarget?.role === 'data' && editTarget.filePath === PRODUCTS_DATA_FILE;
},
```

**`generate(group)`** — the only one of the three strategies that reads `group` rather
than discarding it, because it needs the `editTarget`'s exact `lineRange` to disambiguate
which product's `imageUrl` is broken:

1. Re-fetches `editTarget` and throws `Error('correctProductImageData: group has no editTarget reference.')`
   if absent — a defensive re-check even though `matches` already implies its presence.
2. Reads `PRODUCTS_DATA_FILE` live, parses as `ts.ScriptKind.TS` (not `TSX` — this is a
   plain data file, not JSX).
3. `findBrokenImageUrlProperty(sourceFile, editTarget.lineRange[0])` walks the AST for a
   `ts.PropertyAssignment` named `'imageUrl'` whose initializer is a string literal,
   computes that initializer's 1-based source line via
   `sourceFile.getLineAndCharacterOfPosition(...).line + 1`, and only accepts a match if
   that line equals `targetLine`. This is the exact mechanism that keys the edit to the
   *specific* line named by the reference rather than "the first `imageUrl` in the file"
   — critical, since `products.ts` legitimately contains many `imageUrl` properties, only
   one of which is the broken one this group is about. On a line match, it walks up to
   `node.parent` (the enclosing `ts.ObjectLiteralExpression` — one whole product object)
   and requires sibling `id` and `name` properties, themselves string-literal-valued, to
   both be present before returning a result; otherwise the walk continues.
4. If nothing is found:
   `` `correctProductImageData: could not locate the broken imageUrl property at ${PRODUCTS_DATA_FILE}:${editTarget.lineRange[0]}.` ``
   — proven by the test `'throws a clear error rather than silently producing a wrong
   patch if the editTarget line does not match a real imageUrl property'`, which passes a
   real-but-wrong `lineRange: [1, 1]` (the file's header comment line) and asserts
   `generate` throws.
5. Computes `assetFilePath = ${IMAGES_DIR}/${broken.productId}.svg` and
   `newImageUrl = /images/${broken.productId}.svg`.
6. Splices the new quoted `newImageUrl` in place of the old literal's exact source span
   — the same `getStart()`/`getEnd()` slice pattern as the other two strategies.
7. `productsDiff = generateUnifiedDiff(PRODUCTS_DATA_FILE, originalContent, newProductsContent)`.
8. `assetDiff = generateNewFileDiff(assetFilePath, generatePlaceholderSvg(broken.productName))`
   — `generatePlaceholderSvg` returns a hardcoded template: a 400×300 `<rect>` background
   (`#e2e8f0`), an accent `<rect>` (`#94a3b8`, rounded), and a `<text>` element centered at
   `x=200 y=255` showing the product name, escaped via `escapeXmlText` (a sequential
   `.replace()` chain for `&`, `<`, `>`, `"`, in that order — `&` first, so entities from
   the earlier replacements are never themselves re-escaped). Its own doc comment is
   explicit about the boundary of what a deterministic strategy will and won't attempt:
   "Doesn't attempt to depict the specific product — that requires design judgment, out
   of scope for a deterministic strategy — only the shared structural pattern."
9. Returns `{ diff: combineDiffs(productsDiff, assetDiff), targetFile: PRODUCTS_DATA_FILE, explanation, rootCauseFlag: true, strategy: 'deterministic', confidence: 1.0 }`.

The real-world instance this strategy is built and tested against: line 37 of the actual
`playground/src/data/products.ts` is the desk-lamp product's broken
`imageUrl: '/images/desk-lamp-walnut.svg'`, corrected to `'/images/desk-lamp.svg'`, with
a genuinely new file `playground/public/images/desk-lamp.svg` created, labeled
`Minimalist Desk Lamp`.

## `fileAccess.ts`: reading the target file live

`core/src/engines/repair/fileAccess.ts`'s file-top comment states a discipline every
strategy above depends on (**D6**):

> "Reads a target file's current live content at repair time, given a repo-relative path
> from an editTarget reference (D6). Repair never has file content pre-loaded into it via
> IssueGroup/CodeLocation — it reads live, at the moment it generates a patch, so the
> patch is always computed against the file's actual current state."

`REPO_ROOT` is computed by climbing four directories up from the compiled module's own
location (`join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')` —
`core/src/engines/repair` → `core/src/engines` → `core/src` → `core` → repo root).
`toAbsolutePath` joins `REPO_ROOT` against the repo-relative path's components, splitting
explicitly on `/` (`repoRelativePath.split('/')`) rather than relying on an OS-native
separator, so a forward-slash repo-relative path like `playground/src/data/products.ts`
resolves correctly on Windows as well as POSIX. `readRepoFile` is a plain
`readFileSync(toAbsolutePath(repoRelativePath), 'utf8')`. `repoFileExists` (`existsSync`)
is exported for future strategies' use but not exercised by any of the three current
ones.

No strategy ever reads file content off the `IssueGroup` or `CodeLocation` — those
objects carry only the *coordinates* of what to look at (`filePath`, `lineRange`), never
cached content, so a patch generated an hour into a long-running process is computed
against the file as it exists at that exact moment, not as it existed when Detection ran.

## `diffGeneration.ts`: constructing a real unified diff

`core/src/engines/repair/diffGeneration.ts` is the one shared module every strategy funnels
its before/after content through, so diff formatting exists once, not once per strategy.
Its file-top comment: "this module never inspects or cares about *why* content changed,
only *what* changed, textually."

**`generateUnifiedDiff(filePath, originalContent, newContent, contextLines = 3)`**:

1. Returns `''` immediately if `originalContent === newContent` — a genuine no-op is
   represented as an empty diff, never a diff with a zero-line hunk.
2. Splits both strings into line arrays on `'\n'`.
3. Computes `prefixLen` — a forward scan counting how many leading lines are identical
   between old and new.
4. Computes `suffixLen` — a scan from the end counting identical trailing lines, bounded
   by `Math.min(oldLines.length - prefixLen, newLines.length - prefixLen)` so the prefix
   and suffix windows can never overlap into each other.
5. Derives the changed region's boundaries in both old and new line arrays from
   `prefixLen`/`suffixLen`.
6. Clamps the emitted context window to what's actually available:
   `contextBefore = Math.min(contextLines, prefixLen)`, same pattern for `contextAfter`.
7. Computes the unified-diff hunk header numbers (`hunkOldStart`/`hunkNewStart`,
   0-based, `+1`'d only when emitted; `hunkOldCount`/`hunkNewCount` as changed span plus
   both context windows).
8. Emits standard unified-diff text: `--- a/${filePath}`, `+++ b/${filePath}`, the `@@`
   hunk header, space-prefixed context-before lines, `-`-prefixed removed lines,
   `+`-prefixed added lines, space-prefixed context-after lines — joined with `'\n'` plus
   a trailing `'\n'`.

This is a genuinely **minimal** diff — only common-prefix/common-suffix trimming, not a
general LCS/Myers line-diff algorithm — which the module's own doc comment justifies as
sufficient precisely "because every strategy's transform touches a narrow, single
region," a design assumption that holds for all three current strategies (each edits
exactly one string-literal region) and would need revisiting only if a future strategy
needed to touch multiple, non-adjacent regions of the same file in one call.

**`generateNewFileDiff(filePath, content)`** emits the `/dev/null` convention `git apply`
recognizes for a brand-new file: `--- /dev/null`, `+++ b/${filePath}`, an `@@ -0,0
+1,${N} @@` header, then every content line prefixed `+`. It strips a single trailing
empty string from `content.split('\n')` first — "a trailing '' from a final newline
shouldn't be counted/emitted as its own line," per the inline comment — since a
newline-terminated string produces one extra empty element when split, which is not
itself a real content line.

**`combineDiffs(...diffs: string[])`** is `diffs.filter((diff) => diff.length > 0).join('')`
— concatenating multiple unified-diff blocks into one multi-file diff string (**D4**),
filtering out any empty sub-diff (e.g. `generateUnifiedDiff`'s `''` when a sub-change
turned out to be a no-op) so an accidental no-op section never pollutes the combined
output with a spurious empty block. `correctProductImageDataStrategy` is the only
strategy that calls it, combining its `productsDiff` and `assetDiff` into the one
`ProposedPatch.diff` the Reviewer's `scopeConsistencyCheck` and
`metadataPlausibilityCheck` later parse — see [19-reviewer-engine.md](19-reviewer-engine.md).

## Retry-avoidance in full

**Why it matters, stated plainly by the `index.ts` doc comment:** "retrying a genuinely
deterministic transform would reproduce the identical patch and fail identically (D9)."
A deterministic strategy has no randomness and no memory of having failed before — called
again against the same group and the same (unchanged) file, `addFlexWrapStrategy` would
locate the exact same AST node and emit the byte-identical diff it emitted the first
time. If that diff was already rejected by the Reviewer or failed Verification once,
calling the same strategy again cannot possibly produce a different outcome — it would
simply burn a retry attempt reproducing a known failure. Retry-avoidance exists
specifically to make that blind repetition structurally impossible.

**The exact mechanism:** `RepairAttemptContext.previousStrategyId` — a string in the same
value space as `DetectedIssue['type']` / `RepairStrategy.issueType` (e.g.
`'horizontal-overflow'`) — is compared via strict inequality
(`candidate.issueType !== excludedStrategyId`) against every candidate's `issueType`
during the single `strategyRegistry.find(...)` scan described above. There is no separate
"already tried" history or set accumulated across attempts — only one excluded id per
call, derived fresh from whatever `attemptContext` the orchestrator supplies that time.
Because this milestone registers exactly one strategy per `issueType`, excluding the
previously-tried strategy's `issueType` is *equivalent* to excluding that exact strategy
instance today — but the mechanism itself is generic (an id-based exclusion during the
registry scan, not a strategy-object identity check), so it would naturally generalize if
a future milestone ever registered multiple strategies under the same `issueType`
(excluding by `issueType` would then exclude *all* same-type strategies, not just the one
previously tried — a nuance no current test exercises, since D7 hasn't yet needed
multiple same-type strategies).

`retryAvoidance.test.ts` is the load-bearing proof of this entire mechanism, using a real
`horizontal-overflow` group built to match `addFlexWrapStrategy`:

1. **`produces a real deterministic patch on the first attempt (no attemptContext)`** —
   baseline sanity: `strategy === 'deterministic'`, `confidence === 1.0`, a non-empty
   diff, with no `attemptContext` argument at all.
2. **`does not repeat the identical patch on retry — produces the D8 outcome instead,
   since this milestone registers exactly one strategy per defect type`** — calls
   `proposePatch(group)` once (succeeds), then calls it again with
   `{ attemptNumber: 2, previousStrategyId: 'horizontal-overflow', previousPatchDiff: firstPatch.diff, failureReason: 'review-rejected', reviewConcerns: [...] }`
   and asserts the second call **rejects** with `NoConfidentRepairError`. This is the
   direct proof of the exclusion path: `addFlexWrapStrategy.issueType === 'horizontal-overflow'`
   equals the excluded id, so it's skipped by the scan, and since it is currently the
   *only* registered strategy whose structural shape matches this group, nothing else in
   the registry can take its place.
3. **`also refuses on a retry after a verification failure, not just a review
   rejection`** — the identical shape, but `failureReason: 'verification-failed'` with
   `verificationExplanation` instead of `reviewConcerns`. This proves the exclusion logic
   is entirely agnostic to *why* the previous attempt failed — it keys off
   `previousStrategyId` alone, never `failureReason`.
4. **`excludes by the specific previousStrategyId, not blanket-disabling retries for the
   group`** — the critical negative-space case: passes
   `previousStrategyId: 'missing-image'`, a defect type never actually tried against
   *this* group, and asserts `proposePatch` **succeeds**, returning a real deterministic
   patch. This locks in that exclusion is scoped to the exact named id, not "any retry
   attempt at all disables every strategy for this group" — a subtly different and much
   more destructive behavior the test explicitly rules out.

The orchestrator constructs `RepairAttemptContext` only from a rejected `ReviewResult` or
a failed `VerificationResult` already in scope (see
[10-orchestrator.md](10-orchestrator.md) and [12-types.md](12-types.md)) — Repair never
builds this context itself, and never sees it at all on a group's first pass through
`REPAIRING`.

## `ProposedPatch.strategy`: confirmed deterministic-only

`ProposedPatch.strategy: 'deterministic' | 'ai-generated'` is defined once, in the shared
`core/src/types/index.ts` contract (see [12-types.md](12-types.md)), not duplicated per
engine. Every one of the three real strategies documented above hardcodes
`strategy: 'deterministic'` in its `generate()` return value — there is no code path
anywhere in `core/src/engines/repair/` that ever constructs a `ProposedPatch` with
`strategy: 'ai-generated'`. As of this milestone, that value is reachable only by a
caller manually constructing a `ProposedPatch` object outside the Repair engine (as the
Reviewer's own test fixtures do, to prove the Reviewer's checks are strategy-agnostic —
see [19-reviewer-engine.md](19-reviewer-engine.md)).

The seam is real, not aspirational scaffolding: `strategyFieldValidityCheck` in the
Reviewer explicitly exempts `ai-generated` patches from the `confidence === 1.0`
constraint it enforces on `deterministic` ones, which only makes sense if an
`ai-generated` patch legitimately reporting some other confidence value is an outcome the
system is prepared to receive correctly, not an error case. [13-engineering-philosophy.md](13-engineering-philosophy.md)
frames the underlying intent directly: "The seam exists because a future need for it is
plausible enough to design the type around; the model call doesn't exist because that
need hasn't actually arrived yet." The design-review "Implement" flow documented in
[22-design-review-ai.md](22-design-review-ai.md) is, per the Reviewer's own file
comment, "the first real producer of an ai-generated patch" — and is held to exactly the
same generic Reviewer check registry as a deterministic one, not a lesser standard. See
[34-limitations.md](34-limitations.md) for the honest accounting of what remains
unimplemented.

## Error handling and edge cases

- **No strategy matches at all (first attempt):** `NoConfidentRepairError`, first-attempt
  reason string, routed to `FAILED_ISSUE` / `NO_STRATEGY_MATCHED`.
- **No alternative strategy exists once the previous one is excluded (retry):** the same
  error type, retry reason string, same routing — but tallied identically in
  `RunSummary.noStrategyGroupIds` regardless of which of the two situations produced it;
  the *message* is what distinguishes them for a human reader, not a different summary
  bucket.
- **A matching strategy's `generate()` cannot locate its expected AST node:** a plain
  `Error` (not `NoConfidentRepairError`) — e.g. `addFlexWrap`'s
  `'could not locate the container <div> className in ...'`, or
  `correctProductImageData`'s `'could not locate the broken imageUrl property at
  ${file}:${line}.'`. This is a fail-loud discipline shared by all three strategies:
  rather than force a fix onto a structurally-plausible-but-not-quite-right AST shape, a
  strategy that already declared `matches()` true but then can't find the exact node it
  expected throws immediately. The orchestrator's catch block re-throws any non-
  `NoConfidentRepairError` it receives from `proposePatch` — it is not silently absorbed
  as another `NO_STRATEGY_MATCHED` outcome.
- **A group has no `editTarget` reference at all:** every strategy's `matches()` reads
  `editTarget?.role`/`?.filePath` with optional chaining, so a missing `editTarget`
  simply fails to match (`undefined?.role === 'template'` is `false`) rather than
  throwing — the group falls through to the "no strategy matched" case cleanly.
- **Idempotency:** both class-editing strategies check `existingClasses.includes(...)`
  before appending, so a second, hypothetical invocation against already-patched content
  would not duplicate the class — though in practice `proposePatch` is never called twice
  against the same unmodified file for the same group within one run; this guard exists
  for correctness under the general contract, not because the current pipeline exercises
  it.

## How it's tested

Every strategy has its own unit test file (`addFlexWrap.test.ts`,
`addTextOverflowHandling.test.ts`, `correctProductImageData.test.ts`), each following the
identical shape: a `describe('...matches')` block proving both the true-positive match
and several **deliberately wrong structural shapes** that must correctly fail (directly
proving the `types.ts` doc-comment requirement that `matches()` be "a real structural
precondition check, not a rubber stamp"), and a `describe('...generate')` block asserting
literal diff content, `targetFile`, `rootCauseFlag: true`, `strategy: 'deterministic'`,
`confidence: 1.0`.

- **`addFlexWrap.test.ts`**: matches the real `FeatureBadges.tsx` flex-container group;
  fails to match a group targeting a different file; fails to match a
  `FeatureBadges.tsx` reference whose `matchedClassNames` lacks `'flex'`; fails to match
  a `role: 'data'` reference (the missing-image shape); and asserts the exact generated
  diff adds `"flex-wrap"` while preserving every existing class and formatting.
- **`addTextOverflowHandling.test.ts`**: matches the real `ProductCard.tsx` `<h3>`
  reference; fails on a different file; fails on a `role: 'data'` reference; fails on a
  `ProductCard.tsx` template reference whose `description` names a different element
  (`<img>`, not `<h3>`); asserts the exact generated diff adds `"truncate"`; and a final
  test explicitly named to note that literal double-application idempotency is out of
  scope — it verifies only that no existing class is ever dropped on a single
  application.
- **`correctProductImageData.test.ts`**: matches the real `products.ts` data reference;
  fails on a template-role reference; fails on a data reference pointing at a different
  file (`other.ts` vs `products.ts`); asserts the combined diff contains both the
  `products.ts` correction and the new SVG's `/dev/null` header, content, and the correct
  product name (`Minimalist Desk Lamp`); and asserts `generate` throws a clear error
  (rather than silently producing a wrong patch) when `lineRange` points at a real but
  wrong line — the file's own header-comment line, which is not an `imageUrl` property at
  all.
- **`noStrategyMatched.test.ts`**: two tests against `proposePatch` directly (not a
  specific strategy) — a synthetic group of a wholly unregistered structural shape
  (`SomeUnknownComponent.tsx`) throws `NoConfidentRepairError` without crashing, and that
  error, caught explicitly, proves out as `instanceof NoConfidentRepairError`,
  `.name === 'NoConfidentRepairError'`, and a non-empty `.message` — a real, typed,
  diagnostic-bearing error, never a generic unhandled exception or an empty-message stub.
- **`retryAvoidance.test.ts`** — see the dedicated section above for the full four-test
  walkthrough; this is the file that locks in the exact retry-avoidance invariant: a
  strategy is excluded from a retry scan by the *specific* `previousStrategyId` named in
  `RepairAttemptContext`, regardless of why the prior attempt failed, and exclusion never
  generalizes into "no strategy can ever be tried again for this group."

Beyond the unit level, `core/tests/repair.integration.test.ts` runs Repair against the
**real, live Playground app** with no mocks — a full `captureBaseline()` →
`detectIssues()` → `locateAll()` → `planRepairs()` → `proposePatch()` chain — and asserts
all three real groups produce a `deterministic`, `confidence: 1.0` patch each; that every
generated diff applies cleanly via a real shelled-out `git apply --check`; that the
text-overflow and horizontal-overflow diffs each touch exactly one file (asserting
`.not.toContain('/dev/null')`); and, in a nested `describe` that provisions a disposable
`git worktree` and applies the missing-image patch for real (not just `--check`), that
`products.ts` is genuinely corrected and the new SVG asset is well-formed (balanced
`<svg>`/`</svg>` tags, `xmlns` present, correct dimensions, and the product name visibly
present as label text). This is the ground-truth proof that the three strategies above
are built and tested against exactly the three real defects present in the Playground
today.

## Why deterministic strategies, not generic AI patch generation

The reasoning is stated directly in `index.ts`'s own header: every currently-known defect
type has a proven, 100%-confident, structurally-verifiable fix — "deterministic-complete
for the 3 known real defects." [13-engineering-philosophy.md](13-engineering-philosophy.md)
generalizes this into the codebase's central engineering value (Value 1): determinism by
default, AI reserved for problems that are structurally impossible to solve
deterministically. The architecture-review document `repo-state.md` (quoted at length in
that chapter) makes the same case for Planning's grouping logic, and it applies with
equal force here — a deterministic, AST-located, string-spliced transform is free,
instant, perfectly reproducible, and *provably* correct for the exact structural shape it
targets, whereas an LLM asked to "fix this overflow" would be guessing at a transform an
exact TypeScript Compiler API traversal can locate with certainty. The summary table in
that chapter states the position plainly: "Patch generation | Deterministic (AI-assisted
path designed, not wired) | A matched structural strategy is provably correct; AI
reserved for genuine ambiguity that hasn't yet been observed in practice."

## How to add a new `RepairStrategy`

1. Create a new file under `core/src/engines/repair/strategies/`, implementing the
   `RepairStrategy` interface: an `issueType` matching one of `DetectedIssue['type']`'s
   values, a real structural `matches(group)` precondition (inspecting `editTarget.role`,
   `filePath`, and either `matchedClassNames` or `description` — never `issueType`
   alone), and a `generate(group)` that reads the live file via `readRepoFile`, locates
   the precise AST node via the TypeScript Compiler API, string-splices the new content
   around that node's exact source offsets, and produces a diff via
   `generateUnifiedDiff` / `generateNewFileDiff` / `combineDiffs` as appropriate.
2. Add exactly one new entry to the `strategyRegistry` array in `strategyRegistry.ts`,
   positioned before whichever existing (or future) strategy it should take precedence
   over if there is ever real ambiguity — precedence is pure array order (D7).
3. No changes to `index.ts` are required — `proposePatch` iterates the registry
   generically, with no per-type branching, so a new strategy is live the moment it's
   registered.
4. Write its own `describe('matches')` / `describe('generate')` unit test file following
   the pattern of the three existing ones, including at least one deliberately-wrong
   structural shape per distinguishing condition in `matches()`, to prove the check is
   real rather than a rubber stamp.

## Performance and limitations

Every strategy's cost is dominated by one synchronous disk read and one TypeScript
Compiler API parse of a single file — no network calls, no subprocess, no model
invocation. `proposePatch` itself is `async` only because its interface contract allows a
future strategy (or the `ai-generated` seam) to genuinely await something; every strategy
registered today is fully synchronous under the hood.

The most important limitation is also the most honest one: **a defect type with no
registered strategy is not silently ignored or force-fit onto the nearest match** — it
produces a real `NoConfidentRepairError`, distinctly tallied in
`RunSummary.noStrategyGroupIds`, distinguishable in the summary from every other kind of
failure a group can experience (retries genuinely exhausted, an unresolved location, an
environment failure — see [12-types.md](12-types.md)'s `RunSummary` section and
[13-engineering-philosophy.md](13-engineering-philosophy.md)'s Value 4). A developer
reading a run's summary can tell, at a glance, whether a given group failed because no
strategy exists for its defect type at all (a real coverage gap worth filing as a feature
request) versus because the one strategy that matched kept getting rejected by the
Reviewer or Verification (a harder defect, or a strategy that needs improvement). Repair
never reports success it didn't actually achieve, and it never reports an ambiguous,
undifferentiated failure when a precise one is available.

## See also

- [06-folder-structure.md](06-folder-structure.md)
- [08-data-flow.md](08-data-flow.md)
- [09-pipeline.md](09-pipeline.md)
- [12-types.md](12-types.md)
- [13-engineering-philosophy.md](13-engineering-philosophy.md)
- [15-detection-engine.md](15-detection-engine.md)
- [16-code-intelligence.md](16-code-intelligence.md)
- [17-planning-engine.md](17-planning-engine.md)
- [19-reviewer-engine.md](19-reviewer-engine.md)
- [20-verification-engine.md](20-verification-engine.md)
- [34-limitations.md](34-limitations.md)
