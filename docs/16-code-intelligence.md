# 16 — Code Intelligence: Turning a Detected Issue Into a Provable Location

Detection (see [15-detection-engine.md](15-detection-engine.md)) answers "is something
wrong here?" with pure geometry. Code Intelligence answers the next question, which is
categorically harder: "where, in the actual source code, does that come from?" This
chapter covers `core/src/engines/codeIntelligence/`, end to end — the batch entrypoint,
the source indexer, all three resolvers, the fallback safety net, and the test suite
that locks all of it against the real Playground app.

The engine's identity is stated in its own header comment, and it's worth opening this
chapter with the same sentence the code opens with, because every design decision below
traces back to it:

> "Real Code Intelligence engine (Milestone 5, batch entrypoint Milestone 6): 100%
> deterministic AST-based source resolution via the TypeScript compiler API — no
> ripgrep, no external shell-out text-search, no LLM/network I/O."

## Purpose and responsibilities

Given a `DetectedIssue` — one observation, at one route and one viewport, of one defect
type — and the `RunCapture[]` array Screenshot produced, Code Intelligence resolves that
issue to a `CodeLocation`: one or more `SourceReference`s pointing at real lines in real
`.tsx`/`.ts` files, a `componentHierarchy` describing every render path from a page down
to the defective component, a `confidence` score, and a `resolutionMethod` recording how
the answer was obtained. It never guesses. It never searches file contents for a string
that merely looks related. It parses real source files with the TypeScript compiler API
and walks the resulting syntax tree until it finds — or definitively fails to find — the
exact node responsible.

This is a deliberate rejection of two easier alternatives that exist elsewhere in the
industry for "find where a UI defect lives in code": text search (grep/ripgrep over the
repo for a class name or string) and LLM inference (asking a model to guess a file/line
from a screenshot and a stack of source files). Both are non-deterministic in the ways
that matter here — text search returns false positives whenever a string appears more
than once for unrelated reasons, and an LLM's answer is a plausible guess, not a proof.
Code Intelligence's answer is always traceable to a specific AST node the compiler's own
parser located, which is why every downstream consumer — Planning, Repair — can treat a
`CodeLocation` as a fact rather than a hint. See
[13-engineering-philosophy.md](13-engineering-philosophy.md)'s Value 1 for the broader
argument this engine is the concrete proof of.

Code Intelligence owns exactly one directory:

```
core/src/engines/codeIntelligence/
  index.ts                     — batch entrypoint (locateAll), per-issue dispatch
  types.ts                     — the Resolver interface
  resolverRegistry.ts          — the array of registered resolvers
  sourceIndex/
    buildSourceIndex.ts        — TS-parses playground/src, builds the SourceIndex
    types.ts                   — SourceIndex / ComponentDefinition / JsxElementRecord
  resolvers/
    missingImage.ts
    textOverflow.ts
    horizontalOverflow.ts
  fallback/
    fallbackLookup.ts          — the defensive, hardcoded safety net
```

## The batch entrypoint: why `locateAll` runs *before* Planning

The single most important structural fact about this engine, and the one most likely to
mislead a reader coming from the pipeline's naive narrative ("detect, then locate a
group, then repair"), is that Code Intelligence does **not** run per-group after
Planning. It runs as one batch pass over *every* `DetectedIssue`, before Planning runs
at all. This was a real architectural reordering at Milestone 6, and the code says so
directly, in the same header comment quoted above:

> "Milestone 6: Planning's grouping algorithm needs every issue's location before it can
> group anything, so LOCATING moved from a per-group, post-Planning step to a batch,
> pre-Planning one (see stateMachine.ts). This entrypoint reflects that: it resolves
> every real DetectedIssue in one pass instead of being invoked once per IssueGroup."

The reason is causal, not stylistic. Planning's whole job is to correlate multiple
`DetectedIssue`s into one `IssueGroup` by noticing they share an identical
`CodeLocation` (specifically, the same `groupingKey`-flagged `SourceReference` — see
[17-planning-engine.md](17-planning-engine.md) for the grouping algorithm itself). But
"share an identical `CodeLocation`" is not knowable until every candidate issue *has* a
`CodeLocation`. A per-group, post-Planning LOCATING step would be circular: Planning
would need locations to form groups, but under the old ordering locations were only
produced once a group already existed. Milestone 6 broke that circularity by moving
LOCATING earlier in the state machine, so that by the time `PLANNING` runs, every
resolvable issue already carries a real `CodeLocation`, and Planning's job is reduced to
a pure grouping/correlation problem over already-resolved data — see
[09-pipeline.md](09-pipeline.md)'s trace of the `LOCATING → PLANNING` transition for
where this sits in the state machine, and [11-state-machine.md](11-state-machine.md) for
the full transition table.

This reordering also explains a detail that would otherwise look strange: `locateAll`
takes `DetectedIssue[]` — Detection's raw, undeduplicated output — not `IssueGroup[]`.
There is no such thing as a "group" yet when `locateAll` runs. It resolves every single
observation independently, including near-duplicate observations of the same underlying
defect at different routes or viewports (Planning's job, downstream, is to notice they
resolved to the same location and collapse them).

```mermaid
flowchart TD
    A["locateAll(issues, captures)"] --> B["getSourceIndex()"]
    B --> C{"cachedIndex\nalready built?"}
    C -- yes --> E["reuse cached SourceIndex"]
    C -- no --> D["buildSourceIndex()\n(parses every playground/src/**/*.tsx)"]
    D --> F["cache as cachedIndex"]
    F --> E
    E --> G["issues.map(issue => resolveIssue(issue, captures, index))"]
    G --> H["for each issue:\nfind matching RunCapture (route + viewport)"]
    H --> I["find matching ElementGeometry (selector)"]
    I --> J["find matching Resolver (issue.type)"]
    J --> K{"both element\nand resolver found?"}
    K -- yes --> L["resolver.resolve(issue, element, index)"]
    K -- no --> M["getFallbackLocation(issue)"]
    L --> N["status: 'resolved'\ncodeLocation"]
    M --> N
    N --> O{"exception thrown\nanywhere above?"}
    O -- yes, caught --> P["status: 'unresolved'\nreason: error.message"]
    O -- no --> Q["LocationResolutionResult[]\nreturned to orchestrator"]
    P --> Q
```

`locateAll`'s own contract, per its doc comment, is strict: it "must complete fully
(every issue attempted) before PLANNING begins — PLANNING never sees a partial result
set." There is no early return, no streaming of partial results, no short-circuit on the
first failure. Every issue in the input array gets exactly one entry in the output
array, always either `{ status: 'resolved', codeLocation }` or
`{ status: 'unresolved', reason }` — see [12-types.md](12-types.md)'s coverage of
`LocationResolutionResult` as a discriminated union, never a nullable `CodeLocation |
null`.

Note also that `locateAll`'s signature is `async`, but nothing inside it actually
awaits anything — `buildSourceIndex` and every resolver's `resolve` are synchronous,
built on `readFileSync`/`ts.createSourceFile`. The `async` keyword is kept purely for
interface uniformity with the other engines' entrypoints (Screenshot's `captureBaseline`
genuinely does await Playwright I/O); Code Intelligence itself does no I/O beyond
synchronous file reads that complete before the function returns.

## `buildSourceIndex.ts`: parsing the real Playground source

This file is the load-bearing implementation of the "real TypeScript compiler API"
claim, and it's worth walking exactly what it does and doesn't do, because both halves
matter.

### Path resolution

```ts
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const PLAYGROUND_SRC_DIR = join(REPO_ROOT, 'playground', 'src');
```

`REPO_ROOT` is derived by walking up five directory levels from this file's own
location. This is a hard commitment worth naming plainly: the engine has exactly one
scan target, the Playground app's own source tree, not an arbitrary consumer project. If
the Playground ever moves, or if this engine were pointed at a different app entirely
without updating this constant, indexing would silently scan the wrong (or a
nonexistent) directory — every resolver would then fail to find its target components
and every issue would quietly degrade to the fallback table, with no error raised. This
is the first entry in the "what would break it" list at the end of this chapter, and
it's a real, load-bearing constraint, not a hypothetical.

`toRepoRelativePath` normalizes every discovered path to a repo-root-relative,
forward-slash string, which matters concretely on Windows (where `path.sep` is `\`):
`ComponentDefinition.filePath` values must match the literal path strings hardcoded in
`fallbackLookup.ts` (e.g. `'playground/src/components/ProductCard.tsx'`) byte-for-byte,
regardless of which OS built the index.

### Discovery and parsing

`findTsxFiles` is a synchronous recursive walk (`readdirSync`/`statSync`) collecting
every `.tsx` file under `playground/src` — no `.gitignore` handling, no `node_modules`
exclusion, because the Playground tree is known to be clean of both.

The actual parse is a single call per file:

```ts
const sourceText = readFileSync(filePath, 'utf8');
const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
```

This is `ts.createSourceFile` — the compiler API's **syntactic-only** parser — not
`ts.createProgram`, not a `LanguageService`, not anything that reads `tsconfig.json` or
resolves imports. The doc comment states the reasoning directly:

> "Parses every playground/src/**/*.tsx file once, via the TypeScript compiler API's
> syntactic parser (ts.createSourceFile — no type-checker/program needed, since this
> milestone only needs JSX structure, not type information)..."

Concretely: there is no cross-file type checking, no symbol binding, no import
resolution anywhere in this engine. `usesComponents` (below) is derived by comparing
JSX tag-name *strings* against a set of known component *name* strings — a textual
match, not a type-system-verified import graph. This is precise, given the scope
("which named components appear as JSX in which other components"), but it is a real
scope boundary: a component imported and rendered under a different local name via `as`
would not be recognized as the same component. The fourth argument to
`ts.createSourceFile` (`setParentNodes = true`) preserves parent pointers on every node,
useful for any future upward AST walk, though none of the three current resolvers use
it. `ts.ScriptKind.TSX` ensures JSX syntax parses correctly.

### The core recursive traversal: `collectJsxElements`

```ts
function collectJsxElements(node: ts.Node, sourceFile: ts.SourceFile, out: JsxElementRecord[]): void {
  if (ts.isJsxElement(node)) {
    out.push(toJsxElementRecord(node.openingElement.tagName.getText(sourceFile), node.openingElement.attributes, node, sourceFile));
  } else if (ts.isJsxSelfClosingElement(node)) {
    out.push(toJsxElementRecord(node.tagName.getText(sourceFile), node.attributes, node, sourceFile));
  }
  ts.forEachChild(node, (child) => collectJsxElements(child, sourceFile, out));
}
```

This walks **every** descendant of a component's function body via `ts.forEachChild`,
checking two TS type-guard predicates at each node — `ts.isJsxElement` (elements with
children, `<div>...</div>`) and `ts.isJsxSelfClosingElement` (`<img ... />`). The
recursive call happens unconditionally after the push, which means it also descends into
prop/attribute initializer expressions, not just element children. The doc comment is
explicit about why this matters:

> "Recursively walks every descendant of `node` (including inside prop/attribute
> values, e.g. `element={<Home />}`, which is a genuine render relationship) collecting
> JSX elements."

This is exactly the mechanism that lets `App.tsx`'s `<Route element={<Home />} />`
register as a real "App renders Home" usage edge — `ts.forEachChild` walks into the
`JsxExpression` wrapping `<Home />` the same way it walks into ordinary children, so a
component referenced as a prop value is discovered identically to one written as a JSX
child.

`getLineRange` converts a node's start/end positions into a 1-indexed, inclusive
`[startLine, endLine]` pair via `sourceFile.getLineAndCharacterOfPosition`, adding 1
because the compiler API's own line numbers are 0-indexed. `extractClassName` reads a
JSX opening element's `className` attribute, returning the literal string when it's a
plain `ts.StringLiteral`, and `null` when it's a dynamic `JsxExpression` (a `cn(...)`
call, a template literal, anything non-static) — with an explicit rationale for treating
that as a hard `null` rather than attempting partial extraction:

> "Dynamic className (JsxExpression, template literal, etc.) — not a static string, so
> genuinely unavailable, not just unhandled. This milestone's 3 known resolvers only
> ever look up elements that do have a static className in the real Playground."

### Component discovery: the closed-world assumption

```ts
function getDefaultExportedFunctionName(statement: ts.Statement): string | null {
  if (!ts.isFunctionDeclaration(statement) || !statement.name) return null;
  const modifiers = ts.getModifiers(statement) ?? [];
  const hasExport = modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const hasDefault = modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
  return hasExport && hasDefault ? statement.name.text : null;
}
```

Only a top-level `ts.FunctionDeclaration` with both `export` and `default` modifiers
counts as a "component." The rationale, quoted directly, is empirical, not aspirational:

> "True for `export default function ComponentName(...) { ... }` — the only pattern
> every real Playground component actually uses (verified against all 8 of them)."

This is a genuine, acknowledged scope boundary, not a TODO: `const Foo = () => {...};
export default Foo;` (arrow-function components), named exports, `React.memo(...)`-wrapped
components, and class components are all structurally invisible to this indexer. It only
scans top-level `sourceFile.statements` — not a recursive scan for function declarations
anywhere in the file — so a component defined inside another function or namespace also
would not be found. See "Performance and limitations," below.

### `buildSourceIndex`, the full two-pass algorithm

```ts
export function buildSourceIndex(): SourceIndex {
  const components = new Map<string, ComponentDefinition>();

  for (const filePath of findTsxFiles(PLAYGROUND_SRC_DIR)) {
    const sourceText = readFileSync(filePath, 'utf8');
    const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

    for (const statement of sourceFile.statements) {
      const componentName = getDefaultExportedFunctionName(statement);
      if (!componentName) continue;

      const jsxElements: JsxElementRecord[] = [];
      collectJsxElements(statement, sourceFile, jsxElements);

      components.set(componentName, {
        componentName,
        filePath: toRepoRelativePath(filePath),
        jsxElements,
        usesComponents: [], // filled in below, once every component name is known
      });
    }
  }

  for (const component of components.values()) {
    const used = new Set<string>();
    for (const element of component.jsxElements) {
      if (components.has(element.tagName)) used.add(element.tagName);
    }
    component.usesComponents = [...used];
  }

  const pageComponentNames = [...components.values()]
    .filter((component) => component.filePath.includes('/pages/'))
    .map((component) => component.componentName);

  return { components, pageComponentNames };
}
```

The two-pass structure is deliberate, not incidental. Pass one parses every file and
registers every component, deferring `usesComponents` to an empty array — deliberately,
because at the point any single file is being parsed, not every component name across
the *whole* Playground is known yet (a component defined later in file-iteration order
might be referenced earlier). Only once every file has been parsed and every component
registered does pass two run, comparing each component's own `jsxElements[].tagName`
against the now-complete `components` map keys, deduplicating via a `Set` (so
`products.map(p => <ProductCard .../>)` — many renders of the same component — counts as
exactly one usage edge, not one per iteration).

`pageComponentNames` is derived purely by filesystem convention: any component whose
`filePath` contains `/pages/`. This is **not** based on `App.tsx`'s routing table — it's
a directory-location convention, and it matters for `findComponentRenderPaths` below.

### Module-level caching, and why it's correct

Back in `index.ts`, the built `SourceIndex` is cached once per process:

```ts
let cachedIndex: SourceIndex | null = null;
function getSourceIndex(): SourceIndex {
  if (!cachedIndex) {
    cachedIndex = buildSourceIndex();
  }
  return cachedIndex;
}
```

> "Built once per process — playground/src can't change mid-run, so re-parsing it more
> than once per run would be redundant. Reused across multiple runPipeline() calls
> within the same process (e.g. in tests) too, which is still correct: the same
> immutable source re-parses to the same index."

Two claims are packed into that comment, worth separating. First, within a single run,
one index build is obviously sufficient — the source tree is static for the run's
duration. Second, and less obvious: the cache is also legitimately reused *across*
separate `runPipeline()` invocations in the same Node process (the common case in the
test suite, and potentially in a long-lived server process too), and this is still
correct, not a leak, precisely because the underlying source is immutable at process
scope — the same bytes parse to the same tree every time, so nothing is lost by skipping
the re-parse. Every resolver invocation, for every issue, across the entire batch,
shares this one `SourceIndex` object; no resolver ever builds its own index.

## The `Resolver` interface and the registry

```ts
export interface Resolver {
  type: DetectedIssue['type'];
  resolve(issue: DetectedIssue, capture: ElementGeometry, index: SourceIndex): CodeLocation;
}
```

`type` is typed as the closed string-literal union `DetectedIssue['type']`
(`'missing-image' | 'text-overflow' | 'horizontal-overflow'`), so the dispatch in
`index.ts` — `resolverRegistry.find((candidate) => candidate.type === issue.type)` — is
a plain equality check against a closed set, not a runtime string comparison against
arbitrary input. `resolve` is a pure, synchronous function: no network I/O, no
filesystem writes, and — per its contract — no throwing as part of its normal behavior.
The expected "couldn't resolve it" outcome is to internally call
`getFallbackLocation(issue)` and return that; throwing is reserved for genuinely
unexpected engine bugs, caught one layer up by `resolveIssue`'s `try/catch`.

The doc comment notes this interface deliberately "mirrors Detection's Detector
interface" — the same registry-of-strategies pattern Value 3 in
[13-engineering-philosophy.md](13-engineering-philosophy.md) names as a cross-engine
convention: every defect-type-specific behavior across Detection, Code Intelligence,
Repair, and the Reviewer is an independently-testable strategy object registered into an
array, never a `switch (issue.type)` with inline logic per case.

Composition happens in one file:

```ts
export const resolverRegistry: Resolver[] = [missingImageResolver, textOverflowResolver, horizontalOverflowResolver];
```

> "Every real Resolver this milestone implements. Adding a future resolver requires only
> a new file under resolvers/ plus one new entry here — no changes to index.ts, which
> iterates this array generically."

This is the concrete extension point covered in "How to extend it," below.

## Each resolver's AST algorithm

```mermaid
flowchart TD
    subgraph "missing-image"
      A1["capture.src (raw <img> src value)"] --> A2{"srcValue present?"}
      A2 -- no --> A3["dataReference = null"]
      A2 -- yes --> A4["parse products.ts fresh\n(ts.createSourceFile, ScriptKind.TS)"]
      A4 --> A5["walk every node;\nfirst ts.StringLiteral\nwith text === srcValue wins"]
      A5 --> A6["dataReference: role 'data',\ngroupingKey:false, editTarget:true"]
      A7["index.components.get('ProductCard')"] --> A8["jsxElements.find(tagName === 'img')"]
      A8 --> A9["templateReference: role 'template',\ngroupingKey:true, editTarget:false"]
      A3 --> A10{"both refs\nnon-null?"}
      A6 --> A10
      A9 --> A10
      A10 -- no --> A11["getFallbackLocation(issue)"]
      A10 -- yes --> A12["CodeLocation:\nconfidence 1.0, method 'ast'"]
    end
```

### `missing-image` — two references, two files

`missingImageResolver.resolve` builds **two** `SourceReference`s from two independent
lookups, and is the only resolver of the three that does its own additional AST parse
outside the shared `SourceIndex`.

The template side, `findTemplateReference`, is a simple lookup against the already-built
index: `index.components.get('ProductCard')`, then `.jsxElements.find((el) => el.tagName
=== 'img')` — the first (and, in the real Playground, only) `<img>` in `ProductCard`'s
JSX.

The data side, `findDataReference`, is different in kind. `products.ts` is a plain `.ts`
file — outside `SourceIndex`'s scope entirely, since `buildSourceIndex` only parses
`.tsx` files. So this resolver does its own small, dedicated parse:

> "products.ts is a .ts file, not .tsx — outside the JSX-oriented SourceIndex (which
> only parses playground/src/**/*.tsx). This resolver does its own small, dedicated AST
> parse of it — still the TypeScript compiler API, still deterministic, no
> ripgrep/text search — to find the exact line of the literal `src` string value."

Concretely: `readFileSync` the file, `ts.createSourceFile(..., ts.ScriptKind.TS)` (note
`TS`, not `TSX` — this is plain TypeScript, no JSX syntax to parse), then a small
recursive `walk(node)` closure that short-circuits on first match, checking
`ts.isStringLiteral(node) && node.text === srcValue` at every node via
`ts.forEachChild`. Every string literal anywhere in `products.ts` is a candidate; the
first exact text match, in document order, wins. If `capture.src` is falsy to begin
with, `dataReference` short-circuits to `null` without even attempting the parse
(`srcValue ? findDataReference(srcValue) : null`).

Both references must be non-null for AST resolution to succeed — this is an all-or-nothing
gate, not a partial result: `if (!dataReference || !templateReference) return
getFallbackLocation(issue);`.

Confidence is `1.0` unconditionally on the AST path, with a rationale that doubles as
the explanation for why confidence is binary everywhere in this engine:

> "Both references are exact AST matches — a literal string match in the data file and
> a unique `<img>` element in the template — with no ambiguity to hedge against, unlike
> overflow detection which is a matter of degree."

### `text-overflow` — a single structural lookup

```ts
resolve(issue: DetectedIssue, _capture: ElementGeometry, index: SourceIndex): CodeLocation {
  const productCard = index.components.get('ProductCard');
  const h3Element = productCard?.jsxElements.find((el) => el.tagName === 'h3');
  if (!productCard || !h3Element) return getFallbackLocation(issue);
  return {
    issueId: issue.id,
    componentName: 'ProductCard',
    references: [{ role: 'template', filePath: productCard.filePath, lineRange: h3Element.lineRange,
      description: 'The <h3> element in ProductCard.tsx that renders product.name.',
      matchedClassNames: h3Element.matchedClassNames, groupingKey: true, editTarget: true }],
    componentHierarchy: findComponentRenderPaths(index, 'ProductCard'),
    confidence: 1.0,
    resolutionMethod: 'ast',
  };
}
```

Note the leading underscore on `_capture: ElementGeometry` — it is genuinely unused. The
resolver finds its target purely by structural pattern (the unique `<h3>` inside
`ProductCard`), never consulting the captured geometry at all, because — per
`ElementGeometry.textContent`'s own doc comment in [12-types.md](12-types.md) —
`ProductCard.tsx` "has exactly one `<h3>`, needing no per-product disambiguation." This
is directly relevant to the limitations section below: the engine currently has no
mechanism to disambiguate *which* `<h3>` if a component ever grew a second one, despite
`ElementGeometry.textContent` existing in the shared type specifically in anticipation
of that future need.

### `horizontal-overflow` — the same shape, a different component

```ts
const featureBadges = index.components.get('FeatureBadges');
const containerElement = featureBadges?.jsxElements.find((el) => el.tagName === 'div');
```

Structurally identical to `text-overflow`, targeting `FeatureBadges`' single container
`<div>` (its inline comment: "FeatureBadges.tsx has exactly one `<div>` — its container —
so tagName alone is unambiguous"). This is the canonical example used throughout the
tests to demonstrate a `componentHierarchy` genuinely containing more than one path (see
below), since `FeatureBadges` is rendered by `Navbar`, which is itself rendered by both
`Home` and `Products`.

## The `groupingKey` / `editTarget` split

Every `SourceReference` carries two independent booleans, `groupingKey` and
`editTarget`, introduced at Milestone 7 to replace an earlier single flag that had
conflated two genuinely different questions (see [12-types.md](12-types.md)'s full
field-by-field treatment of `SourceReference`). The invariant, stated in the shared type
comment and enforced across every resolver and the fallback table alike:

> "Exactly one reference per CodeLocation must be groupingKey: true, and exactly one
> (possibly the same one) must be editTarget: true — resolvers are responsible for
> setting both correctly."

`groupingKey` answers "which reference defines this defect's stable identity, for
Planning's correlation purposes?" `editTarget` answers "which reference should Repair
actually modify?" For `text-overflow` and `horizontal-overflow`, these coincide — the
single template reference is simultaneously the grouping identity and the edit target,
because the Tailwind classes Repair needs to change live on exactly the element that
also defines the defect's identity.

`missing-image` is the case where they genuinely diverge, and it's the canonical example
worth internalizing precisely:

- **`templateReference`** (`ProductCard.tsx`'s `<img>`) → `groupingKey: true, editTarget: false`.
- **`dataReference`** (the literal `src` string in `products.ts`) → `groupingKey: false, editTarget: true`.

The reasoning, quoted from the resolver's own comment:

> "Milestone 7 correction: the data reference is NOT the grouping identity (the
> template is — it's the stable, structurally-reusable location across multiple broken-
> image instances), but it IS the correct edit target — the actual mistake lives here,
> not in the template."

Concretely: `ProductCard.tsx`'s `<img>` is the *same physical code location* for every
product rendered on the page, and across every viewport capture — it's structurally
reused, so it's the right stable identity for Planning to merge multiple broken-image
observations (say, the same product's image, captured broken at both mobile and
desktop) into one `IssueGroup`. But the actual defect — the wrong or missing URL string
— lives in `products.ts`'s data array, a different literal per product, and that is
where Repair must make its edit. Group by the shared template, edit the per-instance
data. This split is directly, exhaustively tested: the integration test's "marks exactly
one reference per CodeLocation as groupingKey and exactly one as editTarget" case
asserts this invariant across every resolved result in a full real run, not just the
missing-image fixtures.

## `componentHierarchy`: finding every render path to a shared component

```mermaid
flowchart TD
    A["findComponentRenderPaths(index, targetName)"] --> B["for each name in index.pageComponentNames"]
    B --> C["search(pageName, path=[], visited=new Set())"]
    C --> D{"component exists\nand not in visited?"}
    D -- no --> Z["return (branch dies)"]
    D -- yes --> E["entry = {componentName, filePath}\nnextPath = [...pathSoFar, entry]"]
    E --> F{"currentName ===\ntargetComponentName?"}
    F -- yes --> G["paths.push(nextPath); return"]
    F -- no --> H["nextVisited = clone(visited).add(currentName)"]
    H --> I["for each usedName in\ncomponent.usesComponents:\nsearch(usedName, nextPath, nextVisited)"]
    G --> J["paths: ComponentHierarchyEntry[][]"]
    I --> J
```

`CodeLocation.componentHierarchy` is `ComponentHierarchyEntry[][]` — an *array of
arrays*, not a single path, because a shared component genuinely can be reached through
more than one parent. `findComponentRenderPaths(index, targetComponentName)` computes
this via a depth-first search starting independently from every entry in
`index.pageComponentNames`:

```ts
function search(currentName: string, pathSoFar: ComponentHierarchyEntry[], visited: Set<string>): void {
  const component = index.components.get(currentName);
  if (!component || visited.has(currentName)) return;
  const entry = { componentName: component.componentName, filePath: component.filePath };
  const nextPath = [...pathSoFar, entry];
  if (currentName === targetComponentName) { paths.push(nextPath); return; }
  const nextVisited = new Set(visited).add(currentName);
  for (const usedName of component.usesComponents) search(usedName, nextPath, nextVisited);
}
```

Two mechanics are worth naming precisely. First, `visited` is cloned, not mutated, at
each recursive step — `new Set(visited).add(currentName)` — which scopes cycle
protection to the *current path only*. This is why the same component can legitimately
appear in multiple independent output paths: `FeatureBadges` is reachable both via
`Home → Navbar → FeatureBadges` and via `Products → Navbar → FeatureBadges`, and one
branch's visited-set never contaminates the other's, because each of the two searches
(one per page) starts with its own fresh empty `Set`. Second, once `currentName` matches
the target, that branch stops descending — even if the target itself renders further
components, they're not explored, because the search's job for that particular path is
already done.

Starting the search from `pageComponentNames` rather than from every graph root is
itself a deliberate choice, not an oversight, and the doc comment explains why directly:

> "Pages, rather than every graph root, are used as starting points because App.tsx's
> routing table (`element={<Home />}`) is itself a genuine usage edge — a true
> graph-root search would prepend 'App' to every path, which is accurate but not a
> meaningful 'component hierarchy' for a human or Repair to reason about; pages are the
> real entry points a defect's blast radius should be described from."

Recall from the traversal section above that `collectJsxElements` walks into JSX prop
values, so `App.tsx`'s `<Route element={<Home />} />` really is picked up as "App uses
Home." A naive "every node with no incoming edge" root search would therefore make
`App` the universal root of every hierarchy path, which is technically correct but adds
a node that tells nobody anything useful — every path would start `['App', 'Home',
...]`. By using the filesystem-derived `pageComponentNames` set as the *only* search
starting points, `App` is skipped, and paths read as `Home → Navbar → FeatureBadges`
— directly meaningful to a human reviewing the run, or to Repair reasoning about blast
radius.

`componentHierarchy` is recomputed fresh on every resolution call (it is not cached
alongside the shared `SourceIndex`), though the underlying DFS is cheap relative to the
one-time cost of building the index itself.

## The fallback resolution path

`fallback/fallbackLookup.ts` exists for exactly one purpose, and its header comment
states the scope precisely:

> "DEFENSIVE SAFETY NET, NOT THE PRIMARY RESOLUTION PATH. Every resolver in this
> milestone resolves against the live AST via the source index; this table only engages
> if that genuinely fails (e.g. the Playground's source has drifted from what a resolver
> expects to find). It's deliberately independent of the source index — hardcoded,
> last-known-good coordinates — so it still works even if buildSourceIndex() itself is
> what failed. Confidence is fixed at 0.3: low enough that nothing downstream should
> treat it as trustworthy as a real AST match, but non-zero because these are genuine
> last-known-good locations, not a pure guess."

`FALLBACK_TABLE` is typed `Record<DetectedIssue['type'], Omit<CodeLocation, 'issueId'>>`
— TypeScript's `Record` over a closed union forces one entry per known issue type at
*compile* time, which is directly relevant to "how to extend it," below: adding a new
`DetectedIssue['type']` without a corresponding fallback entry simply will not compile.
Every entry preserves the same structural decisions the live resolvers make — the
`missing-image` fallback entry keeps the same `groupingKey`/`editTarget` split
(`data` reference `editTarget: true`, `template` reference `groupingKey: true`), and the
`horizontal-overflow` fallback entry hardcodes **both** real render paths
(`Home→Navbar→FeatureBadges` and `Products→Navbar→FeatureBadges`), not just one — so
even the static, last-resort answer models the same shape the dynamic AST answer would
have produced. All hardcoded coordinates were verified against the live Playground
source at the time of writing (e.g. `ProductCard.tsx`'s `<img>` really is lines 11–15).

`getFallbackLocation` itself is a one-line lookup:

```ts
export function getFallbackLocation(issue: DetectedIssue): CodeLocation {
  return { issueId: issue.id, ...FALLBACK_TABLE[issue.type] };
}
```

Trigger conditions, precisely enumerated: from `index.ts`'s `resolveIssue`, when no
matching `RunCapture`/`ElementGeometry` exists for the issue's route/viewport/selector,
or no registered `Resolver` matches `issue.type`; from within a resolver's own
`resolve()`, when its specific AST lookup comes back empty (no matching string literal
in `products.ts`, no `src` value at all, or the target component/element missing from
the index).

One nuance worth flagging precisely, since the header comment's claim is broader than
what the current call-site wiring actually guarantees: `buildSourceIndex()` itself is
called once, in `index.ts`'s `getSourceIndex()`, *outside* any per-issue `try/catch` —
the index is built before the per-issue loop begins. If `buildSourceIndex()` were to
throw (a malformed `.tsx` file the parser chokes on, a filesystem read error), that
exception would propagate out of `locateAll` entirely and reject the whole batch, rather
than being caught and gracefully degrading every issue to its fallback entry. The
header comment's claim of resilience against "even if buildSourceIndex() itself is what
failed" is accurate about the fallback table's *architectural independence* — it has no
import-time or runtime dependency on `SourceIndex` at all — rather than a literal
runtime guarantee against a total index-build failure given the current call-site
placement. Worth keeping in mind as a real, if narrow, gap rather than a designed
guarantee.

## `confidence` and `resolutionMethod`

Across all three resolvers and the fallback table, confidence takes exactly one of two
values, never anything in between: `1.0` for every AST resolution, `0.3`
(`FALLBACK_CONFIDENCE`) for every fallback resolution. There is no partial-confidence
AST outcome anywhere in this engine. The missing-image resolver's comment is the
clearest statement of why this binary scheme is correct rather than a missed
opportunity for finer-grained scoring:

> "Both references are exact AST matches ... with no ambiguity to hedge against, unlike
> overflow detection which is a matter of degree."

`resolutionMethod: 'ast' | 'fallback-lookup'` records which path produced the answer,
and is consumed downstream by anything that wants to distinguish a proven location from
a defensive guess (Planning and Repair currently treat both as valid `'resolved'`
inputs, but the field exists precisely so a future consumer — or a human reviewing a run
— can tell them apart). The integration test's "never engages the fallback path against
the known-good Playground" case asserts every resolved issue in a full real run has
`resolutionMethod: 'ast'` — the fallback path is, in the currently-healthy app, entirely
dormant in production, exercised only by deliberately-broken fixtures in the unit tests.

## Error handling: the `unresolved` branch

`resolveIssue`'s entire body is wrapped in `try/catch`. This is deliberately narrower
than it might first appear: the *routine* "couldn't find a match" case is not an
exception at all — it's handled entirely within the normal control flow, by falling
through to `getFallbackLocation`, and is reported as `status: 'resolved'` (with
`resolutionMethod: 'fallback-lookup'` and lower confidence). The `catch` block exists
only for a genuinely unexpected thrown error — a bug inside a resolver, a malformed
source file that makes the TS parser itself throw, an I/O failure reading a file that
should have existed. Only that produces `status: 'unresolved'`:

```ts
} catch (error) {
  return {
    issueId: issue.id,
    status: 'unresolved',
    reason: `Location resolution failed unexpectedly: ${error instanceof Error ? error.message : String(error)}`,
  };
}
```

The design rationale for having exactly two failure tiers, quoted from the code
directly, names this as "Decision 3":

> "Falls back to the last-known-good lookup table (still a 'resolved' outcome, just
> lower-confidence) when the element or a matching resolver can't be found —
> deterministic AST resolution genuinely either finds the node or it doesn't (Decision
> 3), so a per-issue LOCATING -> FAILED_ISSUE transition is reserved for the one case
> where resolution itself breaks unexpectedly, not for the routine case the fallback
> table already exists to cover."

Downstream, per [09-pipeline.md](09-pipeline.md)'s trace of this transition, every
`'unresolved'` result fires an independent `LOCATING → FAILED_ISSUE` transition
(`LOCATION_UNRESOLVED`) for that one issue alone — it never becomes part of any
`IssueGroup`, and it never blocks any other issue's resolution or the run's overall
progress. `unresolvedIssueIds` accumulates these for the final `RunSummary` (see
[12-types.md](12-types.md)), one of the four categorically distinct ways a group can
fail to reach `VERIFIED`.

## How it's tested

The test suite (`core/tests/engines/codeIntelligence/`) covers this engine at three
distinct levels, deliberately layered:

- **`buildSourceIndex.test.ts`** runs the real indexer against the real Playground
  source (no mocking at all — "Parses the real Playground source directly — no browser,
  no dev server needed"), and locks in real structural facts as a regression suite:
  every known component's real file path; that `main.tsx` (no default-exported function
  component) is correctly excluded; that `Home` and `Products` are the only identified
  page-level entry points; the real line ranges and matched class names for the `<h3>`,
  `<img>`, and `FeatureBadges` container `<div>`; the real component-usage graph edges
  (`Navbar` renders `FeatureBadges`; both `Home` and `Products` render `Navbar` and
  `ProductGrid`; `ProductGrid` renders `ProductCard`); and `findComponentRenderPaths`
  producing exactly the expected 2-path results for both `FeatureBadges` and
  `ProductCard`, plus an empty array for an unknown component name.
- **Per-resolver unit tests** (`missingImage.test.ts`, `textOverflow.test.ts`,
  `horizontalOverflow.test.ts`) use a shared fixture builder,
  `testFixtures.ts`'s `makeMockSourceIndex`, which mirrors the real Playground's six
  relevant components and supports a deliberate `null`-means-omit override convention
  (`{ ProductCard: null }` simulates "component entirely missing from the index"; a full
  replacement object with empty `jsxElements` simulates "component present but its
  target element is missing"). Each file tests the AST happy path (exact reference
  shapes, both hierarchy paths where applicable) and every distinct fallback trigger for
  that resolver. Notably, `missingImage.test.ts`'s AST happy-path test still reads the
  real `products.ts` off disk even though the rest of the `SourceIndex` is mocked, since
  `findDataReference` does its own independent file parse rather than going through the
  (mocked) index at all.
- **`codeIntelligence.integration.test.ts`** is the full end-to-end proof: a real
  `captureBaseline()` → `detectIssues()` → `locateAll()` → `planRepairs()` chain against
  the live Playground app (a 60-second `beforeAll` timeout, since it launches a real
  headless browser under the hood). It asserts, against real data: exactly 2
  missing-image, 4 text-overflow, and 2 horizontal-overflow issues exist in the current
  Playground (8 total); every one resolves via `'ast'`, never `'fallback-lookup'`; the
  `groupingKey`/`editTarget` invariant holds globally, not just per-resolver; and — the
  determinism proof — all 4 real text-overflow observations, after stripping the
  necessarily-unique `issueId` field, deep-equal each other exactly. The same file also
  covers Planning's consumption of `locateAll`'s output directly (correlating the 8 real
  observations into exactly 3 groups with zero conflicts, and producing an identical
  `repairOrder` across repeated runs), since Planning is the engine's most immediate real
  consumer.

## Why deterministic

The case for determinism here isn't asserted, it's demonstrated: every `CodeLocation` a
resolver produces traces back to a specific node the TypeScript compiler's own parser
located — a `ts.StringLiteral` whose `.text` exactly equals a captured value, a
`ts.JsxElement` whose `tagName` exactly equals a target string. There is no similarity
scoring, no fuzzy matching, no model call. Given the same source bytes, the same
resolver called with the same inputs always returns the same output — a property
directly proven by three independent tests (`buildSourceIndex.test.ts`'s hierarchy-path
assertions, `textOverflow.test.ts`'s "exact same reference shape regardless of which
observation triggered it," and the integration test's cross-observation determinism
check). This is the concrete instance [13-engineering-philosophy.md](13-engineering-philosophy.md)
cites as proof that a deterministic signal, once it exists, is strictly better than an
AI guess on every axis that matters for this kind of question — free, instant,
reproducible, and precise in a way "does this look related" cannot be.

## How to extend it: adding a resolver for a new defect type

1. Add the new literal to the `DetectedIssue['type']` union in `core/src/types/index.ts`.
2. Create `core/src/engines/codeIntelligence/resolvers/<newType>.ts`, exporting a
   `const <newType>Resolver: Resolver` with `type: '<newType>'` and a
   `resolve(issue, capture, index)` implementation that: looks up the relevant
   `ComponentDefinition`(s) via `index.components.get(...)`; finds the target
   `JsxElementRecord`(s) via `.find()`/`.filter()` predicates over `jsxElements`; builds
   one or more `SourceReference`s, setting `groupingKey`/`editTarget` correctly per the
   "exactly one of each" invariant (the same reference for both when grouping and
   editing coincide, as with the two overflow resolvers; different references when they
   diverge, as with missing-image); computes `componentHierarchy` via
   `findComponentRenderPaths(index, componentName)`; and returns a `CodeLocation` with
   `confidence: 1.0, resolutionMethod: 'ast'`. On any lookup failure, return
   `getFallbackLocation(issue)` rather than throwing.
3. Add a corresponding entry to `FALLBACK_TABLE` in `fallbackLookup.ts` — the
   `Record<DetectedIssue['type'], ...>` typing makes this non-optional; the file will
   not compile without it. Populate it with real, verified last-known-good coordinates
   and `confidence: FALLBACK_CONFIDENCE`.
4. Register the new resolver in `resolverRegistry.ts`'s array. Per that file's own doc
   comment, this and step 2's new file are the *only* two changes required — `index.ts`
   needs no modification, since it dispatches generically over the registry array by
   `type` equality.
5. Add unit tests mirroring the existing three resolvers' pattern: an AST happy path
   against `makeMockSourceIndex`, plus one fallback test per distinct failure mode
   (target component missing entirely; target component present but the target element
   missing). If the new defect type is producible by the real Playground and Detection
   engine, extend `codeIntelligence.integration.test.ts` to assert it resolves via
   `'ast'` against the live app too.

## Performance and limitations

**Cost profile.** The dominant cost is the one-time `buildSourceIndex()` call: a
recursive directory walk plus one `ts.createSourceFile` syntactic parse per `.tsx` file.
Because there is no type-checker, no `ts.Program`, and no cross-file import resolution,
this scales roughly linearly with the number of `.tsx` files and their total size — a
real, hundreds-of-components repository would mean hundreds of independent, syntax-only
parses, which is considerably cheaper than a full `tsconfig`-driven compilation (no
module resolution graph to build, no type binding). Every resolver invocation after that
is cheap: a `Map.get`, a linear `.find()`/`.filter()` over one component's own
`jsxElements` array, and a DFS over the usage graph for `componentHierarchy` — none of
which re-touches the filesystem or re-parses anything, since the shared `SourceIndex` is
built exactly once per process and reused for every issue in the batch.

**What doesn't scale as cleanly.** `missingImageResolver.findDataReference` parses
`products.ts` fresh, independently, on *every single call* — it is not cached alongside
the shared `SourceIndex` the way the `.tsx` index is. For the current Playground (one
data file, a handful of products), this is negligible; at real-repo scale, with a
resolver pattern of "parse a hardcoded `.ts` file to find a literal value" applied
repeatedly across many missing-image issues in one run, that per-call re-parse cost
would compound. A future extension targeting a larger data-file-per-issue-type pattern
would be well served by caching that parse the same way `buildSourceIndex`'s result is
cached.

**Explicitly acknowledged scope limits, from the code's own comments:**

- **Exactly one scan target.** `REPO_ROOT`/`PLAYGROUND_SRC_DIR` are computed by walking
  a fixed number of directories up from each file's own module URL; the engine has no
  notion of "the current project" beyond this hardcoded Playground path. Pointing it at
  an arbitrary consumer repository is out of scope as written.
- **One component-declaration pattern.** Only `export default function
  ComponentName(...)` is recognized. Arrow-function components, `React.memo`-wrapped
  components, named/multiple exports, and class components are invisible to the
  indexer — verified, not assumed, against all 8 real Playground components at the time
  of writing.
- **No per-instance disambiguation.** All three resolvers use `.find()` — first match
  wins, with no signal raised if more than one candidate exists. If `ProductCard` ever
  grew a second `<h3>`, the resolver would still "succeed," silently pointing at
  whichever one comes first in document order. `ElementGeometry.textContent` exists in
  the shared type specifically anticipating this need but is, as of this writing, "not
  yet consumed by any resolver" (see [12-types.md](12-types.md)).
- **No dynamic className extraction.** `className={cn(...)}` or template-literal
  classNames are not unhandled oversights — they're structurally unavailable to a
  static-string extractor, and the code says so explicitly.
- **No type-level analysis of any kind.** No prop types, no import resolution, no
  cross-file symbol binding beyond simple string-name matching of JSX tag names against
  the component registry. Changing a consumer project's `tsconfig.json` (module
  resolution, path aliases, JSX transform settings) has zero effect on this engine,
  since it never reads that file or resolves imports through it.
- **`componentHierarchy` roots are `pages/`-directory components only**, deliberately
  excluding `App.tsx` and any other graph root, for the reasons detailed above.
- **No AI/LLM/network path exists anywhere in this engine**, by explicit design —
  restated in nearly every file's own header comment as the single non-negotiable
  constraint the rest of the design serves.

## See also

- [04-system-overview.md](04-system-overview.md) — where Code Intelligence sits among
  the pipeline's other engines.
- [08-data-flow.md](08-data-flow.md) — the full shape of data moving through a run,
  including `DetectedIssue[]` in and `LocationResolutionResult[]` out.
- [09-pipeline.md](09-pipeline.md) — the complete traced run, including the exact
  `LOCATING → PLANNING` transition this engine drives.
- [12-types.md](12-types.md) — full reference for `SourceReference`, `CodeLocation`,
  `ComponentHierarchyEntry`, and `LocationResolutionResult`.
- [13-engineering-philosophy.md](13-engineering-philosophy.md) — the determinism-first
  value this engine is the clearest evidence for.
- [15-detection-engine.md](15-detection-engine.md) — the upstream engine whose
  `DetectedIssue[]` output this engine consumes.
- [17-planning-engine.md](17-planning-engine.md) — the downstream engine whose grouping
  algorithm depends entirely on this engine having already run.
- [18-repair-engine.md](18-repair-engine.md) — the engine that consumes
  `references[].editTarget` to know exactly what to edit.
- [34-limitations.md](34-limitations.md) — the project-wide catalog of acknowledged
  scope boundaries this chapter's "Performance and limitations" section feeds into.
