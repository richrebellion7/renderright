# 15 — The Detection Engine

## Scope note: this chapter, not that other folder resident

Before anything else, a scope clarification worth stating plainly rather than leaving a
reader to infer it. As [06-folder-structure.md](06-folder-structure.md) documents
explicitly, the Planning engine's real implementation — `planner.ts` and its exported
`planRepairs` function — physically lives inside `core/src/engines/detection/`, sitting
right next to the files this chapter actually covers. That placement is a historical
artifact of how the engine evolved (Planning started out tightly coupled to Detection's
output, before an architecture review established it as its own conceptual pipeline
stage — see [`repo-state.md`](repo-state.md)), not a statement that Planning and
Detection are the same engine. The state machine treats them as two distinct
`RunState`s (`DETECTING` and `PLANNING`), and this handbook treats them as two distinct
chapters: **this chapter covers only `index.ts`, `types.ts`, `detectorRegistry.ts`,
`confidence.ts`, `shared/overflowMeasurement.ts`, and the three files under
`detectors/`.** `planner.ts` — grouping, conflict detection, repair ordering, rationale
generation — is covered in full in [17-planning-engine.md](17-planning-engine.md). If
you came here looking for how `DetectedIssue`s get correlated into `IssueGroup`s, that's
the chapter you want; keep reading if you want to know how a `DetectedIssue` gets
produced in the first place.

## Purpose and responsibilities

The Detection engine converts `RunCapture[]` — the screenshots-plus-geometry output of
the Screenshot engine (see [14-screenshot-engine.md](14-screenshot-engine.md)) — into
`DetectedIssue[]`: a flat list of individually-observed, geometrically-confirmed
defects. Its entire job is answering one narrow question, repeatedly, for every element
that could plausibly exhibit one of three known defect shapes: **does this specific
element's geometry match this specific defect's known signature, at this specific
route+viewport capture point?** Nothing more.

The engine's own header comment states the design contract directly:

```ts
// Real Detection engine (Milestone 4): 100% deterministic geometry-based detection —
// no LLM calls, no vision model, no network I/O, no non-deterministic functions
// anywhere in this engine. Same exported name/signature the orchestrator has called
// since Milestone 2.
```

### What Detection explicitly does not do

Three boundaries are worth stating as plainly as the purpose above, because each one is
a real responsibility that lives somewhere else in the pipeline, and conflating them
with Detection's job is the most common way to misunderstand this engine:

- **Grouping or correlating observations into logical defects is not Detection's job —
  it's Planning's.** `DetectedIssue`'s own doc comment in `core/src/types/index.ts`
  says this explicitly: "the same underlying defect commonly produces multiple
  `DetectedIssue`s (e.g. the same overflowing element observed at both mobile and
  desktop, or on multiple routes); correlating those into one logical defect is the
  Planner's job, not Detection's — Detection has no code-level or semantic basis for
  deciding two observations share a root cause, only geometry." Concretely: the
  Playground's three seeded defects produce **eight** raw `DetectedIssue` objects across
  four captures (two routes × two viewports), not three — Detection never deduplicates
  across route/viewport, on purpose. See [12-types.md](12-types.md) and
  [17-planning-engine.md](17-planning-engine.md) for how those eight observations later
  correlate down to exactly three `IssueGroup`s.
- **Resolving *where in source code* an issue lives is not Detection's job — it's Code
  Intelligence's.** A `DetectedIssue` carries an `elementSelector` (a DOM-level
  identifier) and a `route`/`viewport` pair, never a file path or line number. Turning
  that into a real `CodeLocation` via the TypeScript compiler API happens entirely
  downstream, in the `LOCATING` state — see
  [16-code-intelligence.md](16-code-intelligence.md).
- **Deciding what to do about an issue is not Detection's job either.** Detection
  produces evidence, not remediation. Repair, Review, and Verification (chapters 18–20)
  all consume `IssueGroup`s built from this evidence, never a raw `DetectedIssue`
  directly.

In short: Detection's surface area stops exactly at "is this geometry consistent with a
known defect, expressed as one observation." Everything about *which* observations
belong together, *where* the fix goes, and *what* the fix looks like is someone else's
stage.

## The registry pattern: `detectorRegistry.ts`

Detection follows the same registry-based-dispatch convention used by every
defect-type-specific stage in this codebase (Detection, Code Intelligence, Repair,
Reviewer — see [13-engineering-philosophy.md](13-engineering-philosophy.md), Value 3):
an ordered array of independently-implemented, independently-testable units, iterated
generically, rather than a `switch` statement branching on `DetectedIssue['type']`.

`core/src/engines/detection/types.ts` defines the local contract every detector
implements:

```ts
/**
 * A single, self-contained geometry-based detection rule for exactly one DetectedIssue
 * type. Local to the Detection engine — not part of the shared type contracts, since
 * nothing outside detection/ needs to know detectors exist as a concept.
 */
export interface Detector {
  type: DetectedIssue['type'];
  detect(capture: RunCapture): DetectedIssue[];
}
```

Two fields. `type` self-identifies which of the three literal `DetectedIssue['type']`
union members (`'missing-image' | 'text-overflow' | 'horizontal-overflow'`) this
detector owns — mostly documentation; `index.ts`'s own dispatch loop never actually
reads it, since it runs every detector against every capture unconditionally rather than
branching on type. `detect(capture)` is a pure, synchronous function from one
`RunCapture` to zero-or-more `DetectedIssue`s — no side effects, no I/O, no shared
mutable state between calls.

`Detector` is deliberately declared as **local** to `detection/` rather than promoted
into the shared `core/src/types/index.ts` contract file. The rationale, from the type's
own doc comment, is that "nothing outside `detection/` needs to know detectors exist as
a concept" — Code Intelligence has its own, separately-defined resolver interface;
Repair has its own strategy interface; each engine's internal dispatch mechanism is a
private implementation detail of that engine, not a shared vocabulary item.

`detectorRegistry.ts` is the single array every real detector gets registered into:

```ts
import type { Detector } from './types.js';
import { missingImageDetector } from './detectors/missingImage.js';
import { textOverflowDetector } from './detectors/textOverflow.js';
import { horizontalOverflowDetector } from './detectors/horizontalOverflow.js';

/**
 * Every real Detector this milestone implements. Adding a future detector requires only
 * a new file under detectors/ plus one new entry here — no changes to index.ts, which
 * iterates this array generically.
 */
export const detectorRegistry: Detector[] = [missingImageDetector, textOverflowDetector, horizontalOverflowDetector];
```

This is the literal, complete mapping of `DetectedIssue['type']` to implementation: each
of the three array entries is a `Detector`-shaped const exported from its own file under
`detectors/`, and the array itself is the only place that knowledge is assembled. There
is no separate lookup table keyed by the `type` string — the array's order is simply the
order the three detectors run in for a given capture (which, since detectors never
interact with or depend on each other's output, has no observable effect on the result).

## `detectIssues`: inputs, outputs, and the dispatch loop

`core/src/engines/detection/index.ts` is the engine's public entrypoint — the only
function the orchestrator and every test call directly:

```ts
export async function detectIssues(captures: RunCapture[]): Promise<DetectedIssue[]> {
  const issues: DetectedIssue[] = [];

  for (const capture of captures) {
    for (const detector of detectorRegistry) {
      issues.push(...detector.detect(capture));
    }
  }

  return issues;
}
```

**Signature:** `detectIssues(captures: RunCapture[]): Promise<DetectedIssue[]>`.

**Algorithm:** a literal nested loop — outer over every `RunCapture` (one per
route×viewport combination the Screenshot engine captured), inner over every registered
`Detector`. Each `(capture, detector)` pair calls `detector.detect(capture)`, and every
returned `DetectedIssue` is spread into a single flat `issues` array. There is no
per-type conditional branching inside this function at all — as its own doc comment
states, "each Detector owns its own matching logic, so this function stays generic
regardless of how many detectors exist." Adding a fourth, fifth, or tenth detector never
requires touching this file.

**Why `async` with no `await` inside it:** the function is declared `async` and returns
a `Promise<DetectedIssue[]>` purely for interface consistency with the orchestrator's
expected contract — every pipeline stage the state machine calls returns a `Promise`,
uniformly, whether or not it does anything actually asynchronous. There is no real
asynchronous work anywhere inside `detectIssues` or any detector it calls: no network
I/O, no file I/O, no timers. The function could be fully synchronous without changing
its behavior in the slightest; it stays `async` so the orchestrator's calling code
doesn't need a special case for "this one stage happens to be synchronous."

### Error handling and edge cases

`detectIssues` itself has no explicit error handling because there is nothing in its own
body that can throw under normal operation — it purely delegates to each detector's
`detect` method, and every one of those methods is written to be equally
exception-free (each is a sequence of comparisons and array builds, never a call that
can fail).

- **Empty `captures` array** → the outer loop body never executes → returns `[]`
  immediately.
- **No detectors registered** (a hypothetical, since the registry is always non-empty in
  practice) → the inner loop body never executes for any capture → returns `[]`.
- **No elements matching a selector a detector cares about** (e.g. a capture with zero
  `<img>` elements) → that detector's own internal loop simply never finds a match and
  returns `[]` for that capture; no error, no special-casing needed at the `detectIssues`
  level.
- **A capture whose `elements` array is empty entirely** → every detector's `find`/loop
  over `capture.elements` iterates zero times → `[]` from every detector for that
  capture.

None of these conditions are treated as errors anywhere in this engine — an absence of a
signal is not a failure, it's simply zero detections, and the engine's contract (`->
DetectedIssue[]`, never `-> DetectedIssue[] | null`) makes that the only representable
outcome for "nothing was found."

## The shared overflow-measurement helper: `shared/overflowMeasurement.ts`

Two of the three detectors (`textOverflow.ts` and `horizontalOverflow.ts`) both need to
answer the same underlying question — "by how much, and how severely, does this
element's content overflow its own box?" — against different elements
(`<h3>` vs. the FeatureBadges container). Rather than each detector re-deriving that
arithmetic independently (and risking the two copies drifting apart over time), both
import a single shared implementation:

```ts
/** The result of measuring how far an element's content overflows its own box. */
export interface OverflowMeasurement {
  scrollWidth: number;
  clientWidth: number;
  overflowPx: number;
  overflowRatio: number;
}

/**
 * Measures how far an element's content overflows its own box. `overflowRatio` is
 * relative to `clientWidth` so severity scales with the element's own size rather than
 * an absolute pixel count (see confidence.ts for why the noise floor and severity
 * scaling deliberately use different units). Guards against clientWidth === 0 so the
 * ratio never becomes Infinity/NaN.
 *
 * Shared by every overflow-based detector (textOverflow.ts, horizontalOverflow.ts) so
 * the overflow math is defined exactly once.
 */
export function measureOverflow(scrollWidth: number, clientWidth: number): OverflowMeasurement {
  const overflowPx = scrollWidth - clientWidth;
  const overflowRatio = clientWidth > 0 ? overflowPx / clientWidth : 0;
  return { scrollWidth, clientWidth, overflowPx, overflowRatio };
}

/** True when a measured overflow exceeds the absolute pixel noise floor. */
export function exceedsNoiseFloor(measurement: OverflowMeasurement, minOverflowPx: number): boolean {
  return measurement.overflowPx > minOverflowPx;
}
```

The exact comparison logic, stated precisely because both detectors below depend on it
verbatim:

- **`overflowPx = scrollWidth - clientWidth`.** A plain subtraction — can in principle
  be negative if `scrollWidth < clientWidth`, though that shouldn't occur in practice
  since `scrollWidth` is defined never to be smaller than `clientWidth` for a
  non-scrolling, non-clipped box.
- **`overflowRatio = clientWidth > 0 ? overflowPx / clientWidth : 0`.** The sole
  `NaN`/`Infinity` guard in the whole measurement pipeline: if `clientWidth` is exactly
  `0` (a degenerate, zero-width element), the ratio is defined to be `0` rather than
  dividing by zero.
- **`exceedsNoiseFloor` is a strict `>` comparison, not `>=`.** `measurement.overflowPx
  > minOverflowPx`. This single strictness choice is directly observable in behavior:
  an overflow of *exactly* `MIN_OVERFLOW_PX` (2px) never triggers a detection; one pixel
  more than that always does, all else being equal. Both `textOverflow.test.ts` and
  `horizontalOverflow.test.ts` lock this exact boundary in with dedicated
  "at the noise floor" / "one pixel above the noise floor" test pairs.

`measureOverflow` and `exceedsNoiseFloor` never read `confidence.ts`'s constants
themselves — the constants are passed in by the caller (each detector), which keeps this
file purely about *measurement*, with severity-to-confidence *scaling* kept entirely in
`confidence.ts`. That separation is deliberate, not incidental — see the next section.

## `confidence.ts`: how confidence scores are computed

`confidence.ts` centralizes the confidence-scoring math shared by the two overflow-based
detectors. Its header comment is one of the most carefully-reasoned in the codebase, and
worth quoting in full because it explains a decision that would otherwise look like an
arbitrary choice of two separate constants instead of one:

```ts
/**
 * Detection confidence tuning shared by every overflow-based detector (textOverflow.ts,
 * horizontalOverflow.ts). Two constants, two different units, deliberately not merged
 * into one:
 *
 * - MIN_OVERFLOW_PX is an absolute pixel value: a noise floor. Sub-pixel/rounding jitter
 *   from font rendering and layout can produce a 1-2px "overflow" on elements that are
 *   not actually broken, regardless of how large or small the element is — the noise
 *   itself doesn't scale with element size, so an absolute floor is the right tool for
 *   filtering it out.
 * - CONFIDENCE_SATURATION_RATIO is relative: how severe an overflow is depends on how
 *   large it is relative to the element's own width, not on some fixed pixel count. A
 *   50px overflow is dramatic on a 100px-wide element and barely noticeable on a
 *   1000px-wide one — severity is inherently scale-relative, so a ratio is the right
 *   tool for scaling it.
 *
 * Conflating these into a single constant would make the noise floor scale incorrectly
 * with element size, or make severity scaling insensitive to element size — both wrong.
 */
```

Constants:

- **`MIN_OVERFLOW_PX = 2`** — "Overflow at or below this many pixels is treated as
  rendering noise, not a real defect." This is the exact value passed into
  `exceedsNoiseFloor` by both overflow detectors.
- **`CONFIDENCE_SATURATION_RATIO = 0.5`** — "The overflow-to-clientWidth ratio at which
  confidence saturates to 1.0. Ratios at or beyond this are maximally confident; ratios
  between 0 and this scale linearly down to `BASELINE_CONFIDENCE`."
- **`BASELINE_CONFIDENCE = 0.5`** (not exported, module-private) — "Confidence assigned
  to a detection that has only just cleared the noise floor."

And the function that turns a measured ratio into a score:

```ts
export function confidenceFromOverflowRatio(ratio: number, saturationRatio: number): number {
  const clamped = Math.min(Math.max(ratio, 0) / saturationRatio, 1);
  return BASELINE_CONFIDENCE + clamped * (1 - BASELINE_CONFIDENCE);
}
```

**Exact algorithm, step by step:** clamp `ratio` to be `>= 0` first (guards a
hypothetical negative ratio), divide by `saturationRatio`, clamp that quotient to `<= 1`,
then linearly interpolate between `BASELINE_CONFIDENCE` (0.5) and `1.0` using that
clamped fraction as the interpolation weight. The output range is therefore always
`[0.5, 1.0]`: any overflow detection that has cleared the noise floor at all is never
scored below 0.5, and any ratio at or beyond the saturation ratio (0.5, i.e. the
overflow is at least half the element's own `clientWidth`) always scores exactly `1.0`.

Worked example, matched against the real test suite's expectation: `scrollWidth = 103`,
`clientWidth = 100` → `overflowRatio = 0.03` → `clamped = min(0.03 / 0.5, 1) = 0.06` →
`confidence = 0.5 + 0.06 * 0.5 = 0.53`. `textOverflow.test.ts`'s
`'computes the exact non-saturated confidence for a modest overflow'` case asserts
exactly this value via `toBeCloseTo(0.53, 10)`.

### Confidence: 1.0 for the matched deterministic rules, and why

This project's stated philosophy (see [12-types.md](12-types.md) and
[13-engineering-philosophy.md](13-engineering-philosophy.md)) is that `DetectedIssue.confidence`
is "always `1.0` for the three known deterministic detectors, since a matched geometric
rule is provably, binarily correct — not a probabilistic estimate." The real code
confirms this, but with an important nuance the general statement glosses over:

- **`missing-image` is always exactly `1.0`**, unconditionally, with no scaling function
  involved at all — see the next section for why.
- **`text-overflow` and `horizontal-overflow` are *not* hardcoded to `1.0`** — they run
  through `confidenceFromOverflowRatio` and can legitimately land anywhere in `[0.5,
  1.0]` depending on how severe the measured overflow is. In the Playground's own real,
  seeded defects, both of these happen to saturate to `1.0` in practice — the headphones
  `<h3>`'s real measured overflow (`scrollWidth 480` vs `clientWidth 286`, per
  `detection.integration.test.ts`'s own comment) comfortably exceeds the 0.5 saturation
  ratio — but that is an empirical fact about *this specific* fixture's geometry, not a
  guarantee the formula bakes in. A more modest overflow (as `textOverflow.test.ts`'s
  103-vs-100 example demonstrates) produces a confidence well below 1.0.

So the precise, code-verified statement is: every detection this engine produces is
"deterministic" in the sense that identical input geometry always produces the identical
confidence value (no randomness, no model call, fully reproducible) — but only
`missing-image` is *categorically* binary. The two overflow detectors encode a
deliberately graded severity signal, scaled by how far past the noise floor the overflow
extends relative to the element's own size, while still never dipping below a 0.5 floor
once any detection has fired at all.

## The three detectors, each in exact detail

All three detectors share the same general shape — read `capture.elements`, filter to a
relevant subset, apply a geometric test, and emit zero-or-one-or-more `DetectedIssue`s —
but each has genuinely different filtering, thresholding, and cardinality behavior.

### `missingImageDetector` (`detectors/missingImage.ts`)

**Owns `type: 'missing-image'`.** Detects broken `<img>` elements — images whose source
failed to load — using the browser-reported `naturalWidth === 0` signal, guarded against
false positives on intentionally tiny elements (e.g. a 1×1 tracking pixel that also
happens to report `naturalWidth === 0` for unrelated reasons).

```ts
export const MIN_RENDERED_SIZE_PX = 10;

function isImgElement(selector: string): boolean {
  return selector.startsWith('img[');
}

export const missingImageDetector: Detector = {
  type: 'missing-image',
  detect(capture: RunCapture): DetectedIssue[] {
    const issues: DetectedIssue[] = [];
    let index = 0;

    for (const element of capture.elements) {
      if (!isImgElement(element.selector)) continue;

      const isBroken = element.naturalWidth === 0;
      const isVisiblySized =
        element.boundingRect.width > MIN_RENDERED_SIZE_PX && element.boundingRect.height > MIN_RENDERED_SIZE_PX;

      if (isBroken && isVisiblySized) {
        issues.push({
          id: `issue-missing-image-${routeSlug(capture.route)}-${capture.viewport}-${index}`,
          type: 'missing-image',
          route: capture.route,
          viewport: capture.viewport,
          elementSelector: element.selector,
          geometryEvidence: {
            naturalWidth: element.naturalWidth,
            naturalHeight: element.naturalHeight,
            elementSelector: element.selector,
          },
          confidence: 1.0,
        });
      }

      index += 1;
    }

    return issues;
  },
};
```

**The exact geometry signals it checks — two conditions, both required:**

1. `element.naturalWidth === 0` — a strict equality check against the browser's own
   image-decoding result. `naturalWidth` is `null` for every non-`<img>` element (see
   [12-types.md](12-types.md)), so this condition is only ever meaningfully `true` for a
   genuinely broken `<img>`; a non-image element can never trip this check even in
   principle, since the selector gate below runs first anyway.
2. `element.boundingRect.width > MIN_RENDERED_SIZE_PX && element.boundingRect.height >
   MIN_RENDERED_SIZE_PX` — both dimensions must strictly exceed 10px. Strict `>`, not
   `>=`: an image rendered at exactly 10×10 is not flagged; one rendered at 11×11 is.
   This is confirmed by `missingImage.test.ts`'s boundary pair
   (`'does not flag a broken image exactly at the size-guard boundary'` /
   `'flags a broken image just above the size-guard boundary'`).

Only an element that is *both* broken *and* visibly sized is flagged — a selector gate
(`isImgElement`, matching only selectors this detector's own upstream extraction code
produces for `<img>` elements, which always start with `img[`) runs first to skip every
non-image element entirely, so a `<h3>` (whose `naturalWidth` is always `null`, never
`0`) can never spuriously match.

**Confidence is a fixed literal `1.0`**, with the rationale embedded directly in the
source as an inline comment:

```ts
// naturalWidth === 0 is reported directly by the browser's own image-decoding
// pipeline once a load has failed — it's a binary, unambiguous fact, not a
// matter of degree like overflow. Combined with the visible-size guard above
// (ruling out intentionally tiny/hidden elements), there's no remaining
// uncertainty to hedge with a lower confidence value.
```

This is the one detector of the three that never imports `confidence.ts` or
`overflowMeasurement.ts` at all — there is no severity gradient for "this image did or
didn't load."

**`id` construction:** `` `issue-missing-image-${routeSlug(capture.route)}-${capture.viewport}-${index}` ``,
where `index` is a per-`<img>` ordinal counter — incremented only when an `<img>`
element is actually visited (the `continue` for non-`<img>` elements skips the
`index += 1` line entirely), so it counts "the Nth image on this page," 0-based, not
"the Nth element overall."

### `textOverflowDetector` (`detectors/textOverflow.ts`)

**Owns `type: 'text-overflow'`.** Detects `<h3>` elements whose text content visibly
escapes its own box.

```ts
export const textOverflowDetector: Detector = {
  type: 'text-overflow',
  detect(capture: RunCapture): DetectedIssue[] {
    const issues: DetectedIssue[] = [];
    let index = 0;

    for (const element of capture.elements) {
      if (!isH3Element(element.selector)) continue;

      const measurement = measureOverflow(element.scrollWidth, element.clientWidth);
      const isVisuallyEscaping = element.computedStyle.overflow === 'visible';

      if (isVisuallyEscaping && exceedsNoiseFloor(measurement, MIN_OVERFLOW_PX)) {
        issues.push({
          id: `issue-text-overflow-${routeSlug(capture.route)}-${capture.viewport}-${index}`,
          type: 'text-overflow',
          route: capture.route,
          viewport: capture.viewport,
          elementSelector: element.selector,
          geometryEvidence: {
            scrollWidth: measurement.scrollWidth,
            clientWidth: measurement.clientWidth,
            overflowPx: measurement.overflowPx,
          },
          confidence: confidenceFromOverflowRatio(measurement.overflowRatio, CONFIDENCE_SATURATION_RATIO),
        });
      }

      index += 1;
    }

    return issues;
  },
};
```

**The exact measurement comparison — two conditions, both required:**

1. `element.computedStyle.overflow === 'visible'` — the crucial "does this actually
   escape the box" guard, with its own rationale comment in the source, quoted here
   because it is the single most important piece of reasoning in this detector:

   ```ts
   // scrollWidth > clientWidth alone doesn't mean the text visually escapes its box:
   // scrollWidth reports the unclipped intrinsic content width regardless of CSS
   // clipping, so a `.truncate`-style fix (overflow: hidden) still measures as
   // "overflowing" even though nothing is visible outside the box. Only `visible` (the
   // default, and the only other value present anywhere in this repository today)
   // lets content actually escape; that's the real condition for this defect.
   ```

   Without this guard, a heading correctly truncated with `overflow: hidden;
   text-overflow: ellipsis` would still measure `scrollWidth > clientWidth` internally
   (the browser still computes the untruncated intrinsic width) and would be
   *incorrectly* flagged as a defect, even though nothing is visually wrong. The guard is
   locked in by a dedicated test: `'does not flag geometry overflow that is clipped
   (overflow: hidden), since the content never visually escapes its box'` — an element
   with `scrollWidth: 200, clientWidth: 100` but `computedStyle.overflow: 'hidden'`
   produces zero detections.
2. `exceedsNoiseFloor(measurement, MIN_OVERFLOW_PX)` — using the shared helper from
   `overflowMeasurement.ts` described above: `measurement.overflowPx > 2`, where
   `measurement = measureOverflow(element.scrollWidth, element.clientWidth)`, i.e.
   `overflowPx = scrollWidth - clientWidth`. Strict `>`, not `>=` — an overflow of
   exactly 2px is not flagged; 3px is.

Both conditions must hold: visually-escaping *and* past the noise floor. An `<h3>` gated
out by a non-`<h3>` selector (`isH3Element`, matching only selectors starting with
`h3:`) never reaches either check.

**Confidence** is `confidenceFromOverflowRatio(measurement.overflowRatio,
CONFIDENCE_SATURATION_RATIO)` — the shared, scaled formula from `confidence.ts`, not a
fixed literal. See the confidence section above for the exact math and the worked
0.53 example.

**`id` construction:** `` `issue-text-overflow-${routeSlug(capture.route)}-${capture.viewport}-${index}` ``,
same per-element-type ordinal-counter pattern as `missingImage.ts`, counting `<h3>`
elements only.

### `horizontalOverflowDetector` (`detectors/horizontalOverflow.ts`)

**Owns `type: 'horizontal-overflow'`.** Detects the FeatureBadges container's own
content spilling past its box at narrow (mobile) viewports, because `flex-wrap: nowrap`
prevents the badges from wrapping to a second line.

This detector's file carries an important corrective header comment — the authoritative
statement of what this defect's real mechanism turned out to be, after an earlier,
incorrect hypothesis (that the badge children physically overlap each other) was
empirically disproven during Milestone 3's real measurement work:

```ts
// Corrected per the real Milestone 3 measurement: the FeatureBadges children never
// physically overlap each other (flex-shrink is blocked by each badge's
// whitespace-nowrap min-content size, so they lay out sequentially with normal gaps).
// The real defect is the container's own content overflowing its box because
// flex-wrap: nowrap prevents the badges from wrapping to a second line. This detector
// therefore checks the container's own scrollWidth/clientWidth — it does NOT implement
// or reference any sibling bounding-box intersection logic.
```

```ts
export const horizontalOverflowDetector: Detector = {
  type: 'horizontal-overflow',
  detect(capture: RunCapture): DetectedIssue[] {
    const container = capture.elements.find((element) => element.selector === FEATURE_BADGES_CONTAINER_SELECTOR);
    if (!container) return [];
    if (container.computedStyle.flexWrap !== 'nowrap') return [];

    const measurement = measureOverflow(container.scrollWidth, container.clientWidth);
    if (!exceedsNoiseFloor(measurement, MIN_OVERFLOW_PX)) return [];

    return [
      {
        id: `issue-horizontal-overflow-${routeSlug(capture.route)}-${capture.viewport}`,
        type: 'horizontal-overflow',
        route: capture.route,
        viewport: capture.viewport,
        elementSelector: container.selector,
        geometryEvidence: {
          flexWrapComputed: container.computedStyle.flexWrap,
          scrollWidth: measurement.scrollWidth,
          clientWidth: measurement.clientWidth,
          overflowPx: measurement.overflowPx,
        },
        confidence: confidenceFromOverflowRatio(measurement.overflowRatio, CONFIDENCE_SATURATION_RATIO),
      },
    ];
  },
};
```

**Structurally different from the other two detectors** in one important way: this is
not a loop over every matching element with a per-instance ordinal — it locates a single
container (`capture.elements.find(el => el.selector ===
FEATURE_BADGES_CONTAINER_SELECTOR)`, importing the exact same selector constant
`domGeometry.ts` uses to identify the container during capture — see
[14-screenshot-engine.md](14-screenshot-engine.md)) and, at most, emits one issue.

**The exact sequence of checks, each an early `return []`:**

1. **Container presence.** `capture.elements.find(...)` — if no element matches the
   FeatureBadges container selector at all, `return []` immediately. This is the only
   one of the three detectors whose very first check is existential rather than a
   filter-and-continue loop.
2. **`container.computedStyle.flexWrap !== 'nowrap'` → `return []`.** Only a
   `nowrap` container can exhibit this specific defect mechanism — a `wrap` container
   that happens to also measure wide is a different (and, per this detector's own
   comment, non-)situation entirely, never this defect, regardless of how much its
   `scrollWidth` exceeds `clientWidth`. `horizontalOverflow.test.ts` locks this in
   directly: a `flexWrap: 'wrap'` container with the exact same overflowing numbers that
   would otherwise trigger a detection produces zero issues.
3. **`measureOverflow(container.scrollWidth, container.clientWidth)` then
   `exceedsNoiseFloor(measurement, MIN_OVERFLOW_PX)` → same `overflowPx > 2` strict
   comparison as `textOverflow.ts`, using the identical shared helper.** If the
   container's own overflow doesn't clear the noise floor, `return []`.
4. Only if all three checks pass does the detector return a single-element array.

**The badge children are never read at all.** Unlike what an "overlap" hypothesis would
require, this detector never inspects `container`'s children's bounding rects, and never
performs any pairwise intersection test. `horizontalOverflow.test.ts` has a dedicated
test making this an explicit, permanent contract:
`'detects purely from the container own scrollWidth/clientWidth, never from sibling
bounding boxes'` — a container that is *not* itself overflowing (`scrollWidth ===
clientWidth`) produces zero detections even when four badge children are present in the
capture, with an explicit comment reiterating "This detector must never implement or
reference sibling bounding-box intersection: that is not the real defect mechanism (see
Milestone 3's finding)."

**Confidence** uses the same `confidenceFromOverflowRatio` formula as `text-overflow`.
Worked example from `horizontalOverflow.test.ts`: `scrollWidth: 489, clientWidth: 390` →
`overflowPx = 99` → `overflowRatio = 99 / 390 ≈ 0.2538` → `clamped = 0.2538 / 0.5 ≈
0.5077` → `confidence = 0.5 + 0.5077 * 0.5 ≈ 0.7538` — verified with `toBeCloseTo(...,
10)`.

**`id` construction:** `` `issue-horizontal-overflow-${routeSlug(capture.route)}-${capture.viewport}` ``
— note there is **no per-instance index suffix** here, unlike the other two detectors,
since structurally there can be at most one FeatureBadges container per capture, making
an ordinal counter unnecessary.

### Pass/fail flow for each detector

```mermaid
flowchart TD
    subgraph MI["missing-image"]
        A0["for each element"] --> A1{"selector starts with img["}
        A1 -- no --> A9["skip"]
        A1 -- yes --> A2{"naturalWidth === 0?"}
        A2 -- no --> A9
        A2 -- yes --> A3{"boundingRect.width > 10\nAND height > 10?"}
        A3 -- no --> A9
        A3 -- yes --> A4["emit DetectedIssue\nconfidence = 1.0"]
    end

    subgraph TO["text-overflow"]
        B0["for each element"] --> B1{"selector starts with h3:"}
        B1 -- no --> B9["skip"]
        B1 -- yes --> B2{"computedStyle.overflow\n=== 'visible'?"}
        B2 -- no --> B9
        B2 -- yes --> B3{"scrollWidth - clientWidth\n> 2px?"}
        B3 -- no --> B9
        B3 -- yes --> B4["emit DetectedIssue\nconfidence = confidenceFromOverflowRatio(...)"]
    end

    subgraph HO["horizontal-overflow"]
        C0["find FeatureBadges container\nin capture.elements"] --> C1{"container found?"}
        C1 -- no --> C9["return []"]
        C1 -- yes --> C2{"flexWrap === 'nowrap'?"}
        C2 -- no --> C9b["return []"]
        C2 -- yes --> C3{"scrollWidth - clientWidth\n> 2px?"}
        C3 -- no --> C9c["return []"]
        C3 -- yes --> C4["emit single-element array\nconfidence = confidenceFromOverflowRatio(...)"]
    end
```

## How it's tested

Detection's test suite spans pure unit tests per detector plus one real, non-mocked
integration test against the live Playground. All live under
`core/tests/engines/detection/`.

### `missingImage.test.ts`

Synthetic fixtures via `makeElement`/`makeCapture` factories (default element: a healthy
300×200 image, `naturalWidth: 400, naturalHeight: 300`). Cases:

- `'flags a broken image with a normal rendered size'` — `naturalWidth/naturalHeight: 0`
  → 1 issue, exact `geometryEvidence` equality check against `{ naturalWidth: 0,
  naturalHeight: 0, elementSelector: 'img[alt="Test Product"]' }`, `confidence: 1.0`.
- `'does not flag a broken image exactly at the size-guard boundary'` — bounding box
  exactly `10×10` → 0 issues (confirms strict `>`, not `>=`).
- `'flags a broken image just above the size-guard boundary'` — `11×11` → 1 issue.
- `'does not flag a normally-loaded image'` — default healthy element → 0 issues.
- `'produces zero detections for a capture with no img elements'` — empty elements array
  → 0 issues.
- `'ignores non-img elements even when naturalWidth is 0'` — an `<h3>`-selector element
  with `naturalWidth: 0` → 0 issues (confirms the selector-prefix gate).

### `textOverflow.test.ts`

Default element: `scrollWidth === clientWidth === 286` (no overflow), `computedStyle.overflow: 'visible'`.

- `'flags a clearly overflowing h3, with exact evidence and saturated confidence'` —
  `scrollWidth: 200, clientWidth: 100` → 1 issue, exact `geometryEvidence: { scrollWidth:
  200, clientWidth: 100, overflowPx: 100 }`, `confidence: 1.0` (ratio of 1.0 comfortably
  saturates past 0.5).
- `'computes the exact non-saturated confidence for a modest overflow'` — `scrollWidth:
  103, clientWidth: 100` → confidence `≈ 0.53`, `toBeCloseTo(0.53, 10)`.
- `'does not flag overflow exactly at the noise floor'` — `scrollWidth = clientWidth +
  MIN_OVERFLOW_PX` → 0 issues.
- `'flags overflow just one pixel above the noise floor'` — `+ MIN_OVERFLOW_PX + 1` → 1
  issue.
- `'produces zero detections for a clean h3 with no overflow'` — `scrollWidth ===
  clientWidth` → 0 issues.
- `'ignores non-h3 elements'` — an `img[...]`-selector element with drastic overflow
  numbers → 0 issues.
- `'does not flag geometry overflow that is clipped (overflow: hidden), since the
  content never visually escapes its box'` — `scrollWidth: 200, clientWidth: 100` with
  `computedStyle.overflow: 'hidden'` → 0 issues.

### `horizontalOverflow.test.ts`

A `makeContainer` factory (default `scrollWidth === clientWidth === 390`, `flexWrap:
'nowrap'`) and a `makeBadgeChild(n)` factory for constructing child elements the
detector is expected to never read.

- `'flags the container when flex-wrap is nowrap and it overflows, with exact evidence
  and confidence'` — `scrollWidth: 489, clientWidth: 390` → 1 issue; exact
  `geometryEvidence` (`flexWrapComputed: 'nowrap', scrollWidth: 489, clientWidth: 390,
  overflowPx: 99`); confidence `≈ 0.7538461538461538` via `toBeCloseTo(..., 10)`.
- `'does not flag when flex-wrap is not nowrap, even if the container is overflowing'` —
  `flexWrap: 'wrap'` with the same overflowing numbers → 0 issues.
- `'does not flag overflow exactly at the noise floor'` / `'flags overflow just one
  pixel above the noise floor'` — same boundary pattern as `textOverflow.test.ts`.
- `'produces zero detections when the container is not overflowing (e.g. desktop)'` —
  `scrollWidth === clientWidth` at `viewport: 'desktop'` override → 0 issues.
- `'produces zero detections when the container element is absent from the capture'` —
  empty elements array → 0 issues.
- `'detects purely from the container own scrollWidth/clientWidth, never from sibling
  bounding boxes'` — container itself not overflowing but four badge children present →
  0 issues.

### `detection.integration.test.ts` — against the real Playground

The one non-synthetic test in the suite: `beforeAll` (60s timeout) calls
`captureBaseline()` (the real Screenshot engine, launching real Playwright against the
live Playground dev server) and feeds the result straight into the real `detectIssues`.
No mocking anywhere in this file.

- `'detects the missing-image issue for the desk-lamp product, at every capture where it
  renders'` — exactly 2 issues (the desk-lamp only renders on `/products`, at both
  viewports — it's the fourth of six products, and Home only features the first three).
  Each has `route === '/products'`, `elementSelector === 'img[alt="Minimalist Desk
  Lamp"]'`, `confidence === 1.0`.
- `'detects the text-overflow issue for the headphones product, at every capture where
  it renders'` — exactly 4 issues (the headphones product is both Home's featured
  product #2 *and* appears in the full six-product `/products` list, so both routes ×
  both viewports). The test's own comment notes the real measured numbers: "Measured
  overflow (scrollWidth 480 vs clientWidth 286) saturates confidence to 1.0" — i.e. the
  saturation to `1.0` here is not special-cased, it's simply what the real severity
  formula produces given this specific fixture's real geometry.
- `'detects horizontal-overflow only at the mobile viewport, never at desktop'` —
  exactly 2 issues (the FeatureBadges container, via Navbar, renders on every page, but
  only overflows at 390px mobile width — never at 1440px desktop). An explicit assertion
  confirms no `horizontal-overflow` issue exists at `viewport === 'desktop'`.
- `'produces no false positives on any other element'` — sweeps every returned issue and
  asserts each matches its expected element by type, throwing if any unexpected `type`
  value ever appears.
- `'represents exactly the 3 known defect types — with the real per-capture total
  documented'` — the single most load-bearing assertion in the file:
  `expect(issues).toHaveLength(8)`, with an extensive in-test comment explaining why 8,
  not the "3 total" an early acceptance criterion described:

  ```ts
  // DISCREPANCY, flagged per this milestone's Repository Reality Rule: the prompt's
  // acceptance criteria describe "exactly 3 DetectedIssue objects total". That does
  // not hold once Detection runs against the real Screenshot Engine's full 4-capture
  // output (2 routes x 2 viewports) — each defect recurs once per capture where the
  // affected element actually renders:
  //   - missing-image (desk-lamp):        /products only, both viewports  -> 2
  //   - text-overflow (headphones h3):    both routes, both viewports     -> 4
  //   - horizontal-overflow (FeatureBadges via Navbar): both routes, mobile only -> 2
  // Total: 8, not 3.
  //
  // Detection intentionally does NOT deduplicate across captures: IssueGroup.issueIds
  // is already typed as string[], specifically so a later, real Planning engine can
  // correlate multiple observations of the same root cause into one group. Collapsing
  // that here would duplicate logic that belongs to Planning (explicitly out of scope
  // for this milestone) and would throw away real route/viewport evidence a later
  // milestone may need.
  ```

  This comment is the clearest, most authoritative statement in the whole codebase of
  the exact cardinality relationship between `DetectedIssue` (per-observation, 8 here)
  and `IssueGroup` (per-logical-defect, 3 here once Planning groups them by shared
  `CodeLocation` — see [17-planning-engine.md](17-planning-engine.md)).

Together, these unit and integration tests are the empirical, code-verified ground truth
for every claim made about each detector's exact thresholds and boundary behavior in
this chapter.

## Why deterministic, not vision/AI

Every one of Detection's three rules is a literal comparison of already-known,
already-computed numbers and strings — `naturalWidth`, `scrollWidth`/`clientWidth`,
`computedStyle.overflow`, `computedStyle.flexWrap` — against fixed thresholds. Nothing
here calls a model, makes a network request, or introduces any source of
non-determinism (no timestamps in generated ids, no randomness anywhere in the
`confidence.ts` math). Given the same `RunCapture[]` input, `detectIssues` produces
byte-identical output every single time.

This is a direct instance of the codebase's first and most consequential engineering
value (see [13-engineering-philosophy.md](13-engineering-philosophy.md), Value 1 and its
summary table): determinism by default, AI reserved only for questions with no
provably-correct answer. "Is this image's `naturalWidth` exactly zero" and "does this
element's `scrollWidth` exceed its `clientWidth` by more than a 2px noise floor" are both
questions with a single, unambiguous, mechanically-checkable answer — there is no
judgment call a vision model could make here that the browser's own layout engine
hasn't already made more precisely, for free, as a side effect of rendering the page.
Detection is exactly the kind of stage this project's engineering philosophy identifies
as *structurally* not needing AI, in contrast to the one stage that genuinely does
(Design Review — see [22-design-review-ai.md](22-design-review-ai.md) — where "could
this look better?" has no provably-correct answer the way "is this text overflowing its
container?" does).

## How to extend: adding a new detector type

The registry pattern (see above) makes this an additive, four-step process that never
touches `index.ts`:

1. **Add the new literal to `DetectedIssue['type']`** in `core/src/types/index.ts` — the
   closed union currently reads `'missing-image' | 'text-overflow' |
   'horizontal-overflow'`; extend it with the new defect category's name.
2. **Create `detectors/<newDefect>.ts`**, exporting a `Detector`-shaped const: `{ type:
   '<new-type>', detect(capture: RunCapture): DetectedIssue[] { ... } }`. If the new
   defect is itself overflow-shaped (some element's content exceeding its own box in
   some dimension), reuse `shared/overflowMeasurement.ts`'s `measureOverflow` /
   `exceedsNoiseFloor` and `confidence.ts`'s `confidenceFromOverflowRatio` rather than
   re-deriving the arithmetic — that's precisely why those two files exist as shared
   modules rather than being inlined into `textOverflow.ts` and `horizontalOverflow.ts`
   directly. If the new defect is binary in nature (like `missing-image`), define its
   own guard conditions and use a fixed `confidence: 1.0`, with an inline comment
   explaining why the signal is unambiguous — following `missingImage.ts`'s own
   precedent.
3. **Add one entry to `detectorRegistry.ts`'s array.** `index.ts` requires zero changes
   — it already iterates the registry generically.
4. **Add unit tests mirroring the existing pattern**: `makeElement`/`makeCapture`
   synthetic-fixture factories, a happy-path flag case with exact `geometryEvidence`
   equality assertions, a boundary-condition pair at whatever noise floor or size guard
   the new detector uses, an ignore-other-element-type test (confirming the new
   detector's selector gate correctly skips elements it shouldn't touch), and a
   zero-elements empty-capture case. If the new defect can plausibly appear in the
   Playground fixture, consider extending `detection.integration.test.ts`'s real,
   non-mocked assertions too — though that requires either a new seeded defect in
   `playground/` or recognizing an existing, previously-unflagged geometry pattern.

Two things this process deliberately does *not* require touching: `index.ts`'s dispatch
loop (already generic over the registry's contents), and any other detector's file (each
one is fully self-contained and never imports another detector).

## What would break it: limitations

The most important limitation to state honestly, because it is easy to read past
without noticing: **Detection is bounded to exactly three known defect categories, and a
defect outside that set produces zero detections — not a warning, not a partial match,
nothing.** There is no generic "something looks visually wrong here" fallback rule and
no catch-all detector. If a real application under analysis has a defect that isn't
shaped like a broken image (`naturalWidth === 0` with a visible size), a visually
escaping overflowing heading (`scrollWidth > clientWidth` past the noise floor, with
`overflow: visible`), or a `flex-wrap: nowrap` container spilling its own content, this
engine will not see it, will not flag it, and will not surface any indication that
something outside its detection surface might be present. This isn't a bug to be fixed
incidentally — it's the direct, honest consequence of a registry of narrow, precise,
individually-verified rules rather than a general-purpose visual-anomaly detector, and
it's the same tradeoff [34-limitations.md](34-limitations.md) documents project-wide:
precision and determinism over broad, uncertain coverage.

Other concrete ways this engine's behavior can break or degrade:

- **A `CodeLocation` (produced downstream by Code Intelligence) missing a `groupingKey:
  true` reference** causes `planner.ts`'s `getGroupingReference` to throw synchronously
  — not a Detection-engine failure directly, but the sharpest failure mode reachable
  from Detection's own output once Planning consumes it (see
  [17-planning-engine.md](17-planning-engine.md)).
- **The FeatureBadges container's selector is a literal Tailwind class-list match**
  (`div.flex.gap-2.px-4.py-2`, defined in `domGeometry.ts` and imported directly by
  `horizontalOverflow.ts`), not a stable test-hook attribute. If that class string ever
  changes in `playground/`'s `FeatureBadges.tsx`, `horizontalOverflowDetector`'s very
  first check (`capture.elements.find(...)`) silently returns `[]` for every capture —
  no error, just an empty result, indistinguishable from "the container genuinely isn't
  overflowing" without independently checking the DOM.
- **Two different detectors both firing on the same underlying element/box** is not
  directly prevented by Detection — each detector is fully independent and has no
  visibility into what any other detector concluded about the same capture. In practice
  this hasn't caused double-counting because the three detectors' selector gates
  (`img[`, `h3:`, and the single container selector) are mutually exclusive by
  construction, but nothing in this engine enforces that exclusivity generically; it's
  a property of the current three detectors' selectors, not a structural guarantee the
  registry provides.
- **Exact numeric test assertions are pinned to the Playground fixture's real,
  current geometry** (e.g. `scrollWidth 480 vs clientWidth 286` for the headphones
  heading). If the Playground's markup, CSS, or seeded product data ever changes, those
  specific integration-test numbers would need updating — though the detectors'
  underlying logic is written against thresholds and guards, not hardcoded values, so
  the detectors themselves would very likely continue functioning correctly even as the
  test's pinned numbers went stale.

## See also

- [04-system-overview.md](04-system-overview.md)
- [08-data-flow.md](08-data-flow.md)
- [09-pipeline.md](09-pipeline.md)
- [12-types.md](12-types.md)
- [13-engineering-philosophy.md](13-engineering-philosophy.md)
- [14-screenshot-engine.md](14-screenshot-engine.md)
- [16-code-intelligence.md](16-code-intelligence.md)
- [17-planning-engine.md](17-planning-engine.md)
- [34-limitations.md](34-limitations.md)
