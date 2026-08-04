# 14 — Screenshot Engine: Real Browser Capture as the Pipeline's Sensor

This chapter covers `core/src/engines/screenshot/` in full: `capture.ts`, `config.ts`,
`domGeometry.ts`, and the public entrypoint `index.ts`, plus the real integration test
that locks in its behavior, `core/tests/engines/screenshot.test.ts`. Everything in this
chapter is the very first engine a run touches — see
[09-pipeline.md](09-pipeline.md)'s `CAPTURING_BASELINE → DETECTING` transition, where
this engine's output becomes Detection's input.

## Purpose

The Screenshot engine solves one narrow, specific problem: turning "a live web
application, running somewhere reachable by HTTP" into a deterministic, fully
serializable snapshot — a real PNG file on disk plus a flat array of plain-object DOM
measurements — that every downstream engine can consume without ever touching a browser
itself. Detection, Code Intelligence, and (transitively, as a diffing baseline)
Verification all depend on this engine having already done the one thing none of them
do: actually launch Chromium, actually navigate to a route, and actually read real
layout numbers back out of a rendered page.

Nothing downstream of this engine ever opens a browser. That is the whole point of
drawing the boundary here — every other engine operates purely on the `RunCapture[]`
this engine produces, which is why Detection's own chapter can truthfully describe
itself as doing "no I/O, no non-deterministic functions anywhere" (see
[13-engineering-philosophy.md](13-engineering-philosophy.md)): all of the I/O and all of
the real-world contact happens exactly once, here, and is fully captured into typed,
JSON-serializable data before anything else runs.

## Responsibilities — and what is explicitly not this engine's job

**Screenshot's job:**

- Launch a real headless Chromium instance via Playwright.
- Navigate to each route the caller asks for, at each configured viewport size.
- Wait for the page to genuinely settle (network idle, not just DOM-loaded).
- Take a real full-page PNG screenshot and write it to disk.
- Run a single, tightly-scoped in-page extraction function that reads back real
  `getBoundingClientRect()` / `getComputedStyle()` / image-decode-state data for a
  bounded, known set of elements.
- Assemble all of that into `RunCapture[]` — one entry per (route, viewport) pair — and
  return it. Nothing more.

**Explicitly not Screenshot's job** (this is Detection's, see
[15-detection-engine.md](15-detection-engine.md)):

- Deciding whether any of the captured geometry represents a defect. Screenshot has no
  concept of "broken" — it reports `naturalWidth: 0` as a fact, the same way it reports
  `naturalWidth: 400`; it never evaluates that fact.
- Any notion of confidence, severity, or thresholds (`MIN_OVERFLOW_PX`,
  `CONFIDENCE_SATURATION_RATIO` — those live in `core/src/engines/detection/confidence.ts`
  and are meaningless to this engine).
- Grouping, correlating, or deduplicating anything across routes/viewports — Screenshot
  produces four independent observation points for a two-route, two-viewport run; it
  never notices that two of them might describe "the same" visual bug.
- Interpreting `computedStyle.flexWrap` or `.overflow` — it reads and reports those two
  string values verbatim; deciding what they *mean* is entirely downstream logic.

This split is a direct instance of the registry/single-responsibility discipline
described in [13-engineering-philosophy.md](13-engineering-philosophy.md): Screenshot is
the sensor, Detection is the rule engine that reads the sensor's output. Neither knows
the other's internals, and the only contract between them is the `RunCapture` /
`ElementGeometry` shapes defined in [12-types.md](12-types.md).

## Public API

### `captureBaseline(options?: CaptureBaselineOptions): Promise<RunCapture[]>`

The one function everything outside this engine is meant to call — defined in
`core/src/engines/screenshot/index.ts`:

```ts
export interface CaptureBaselineOptions {
  baseUrl?: string;
  routes?: readonly string[];
}

export async function captureBaseline(options: CaptureBaselineOptions = {}): Promise<RunCapture[]> {
  if (options.baseUrl === undefined && options.routes === undefined) {
    return captureAllRoutesAndViewports();
  }
  return captureRoutesAndViewports(options.baseUrl ?? PLAYGROUND_BASE_URL, options.routes ?? ROUTES);
}
```

The exported name and signature are unchanged since Milestone 2 — the top-of-file
comment says so explicitly ("same exported function name/signature the orchestrator has
called since Milestone 2, now backed by a live capture of the running Playground app").
`CaptureBaselineOptions` was added in v1 productization as a purely additive,
default-inert extension (see Value 6 in
[13-engineering-philosophy.md](13-engineering-philosophy.md)): call it with no
arguments and you get byte-for-byte the same legacy behavior — every route in `ROUTES`,
against `PLAYGROUND_BASE_URL` — that the CLI and every pre-v1 test still exercise. Pass
`baseUrl` and/or `routes` and the web layer can point the exact same capture mechanics
at a developer's own local dev server or a GitHub repository's deployed URL, with its
own route list, without the underlying engine changing at all. The two options are
independently defaultable — you can override just `routes` and let `baseUrl` fall back
to `PLAYGROUND_BASE_URL`, or vice versa.

### Internal functions worth naming (all in `capture.ts`)

**`captureRouteViewport(baseUrl: string, route: string, viewport: keyof typeof VIEWPORTS, browser?: Browser): Promise<RunCapture>`** — exported, the actual unit of work: one route, one viewport, one `RunCapture`. Optionally accepts an already-open `Browser` instance so a caller looping over many capture points (Verification's `reRunDetectors`, or `captureRoutesAndViewports` itself) doesn't pay for a fresh Chromium launch per point.

**`captureRoutesAndViewports(baseUrl: string, routes: readonly string[]): Promise<RunCapture[]>`** — exported, the v1-productization generalization: reachability check, then a nested loop over every route × every viewport key, sequentially, against one shared browser instance.

**`captureAllRoutesAndViewports(): Promise<RunCapture[]>`** — exported, a thin wrapper: `captureRoutesAndViewports(PLAYGROUND_BASE_URL, ROUTES)`. This is the exact function every pre-v1 caller (and `screenshot.test.ts`, transitively via `captureBaseline()`) exercises.

**`routeSlug(route: string): string`** — internal, not exported. Converts a route path to a filesystem-safe slug.

**`screenshotFileName(route: string, viewport: string, baseUrl: string): string`** — internal, the Milestone 9 naming logic (its own section below).

**`assertReachable(baseUrl: string): Promise<void>`** — internal, the sole network-reachability guard in the engine.

## Internal workflow, end to end

```mermaid
sequenceDiagram
    participant Caller as captureBaseline() caller
    participant Idx as index.ts
    participant Cap as capture.ts
    participant PW as Playwright (chromium)
    participant Page as page.evaluate<br/>(domGeometry.ts)
    participant Disk as core/screenshots/

    Caller->>Idx: captureBaseline(options?)
    Idx->>Cap: captureRoutesAndViewports(baseUrl, routes)
    Cap->>Cap: assertReachable(baseUrl)<br/>fetch() with 3s AbortSignal timeout
    Cap->>PW: chromium.launch({ headless: true })
    loop for each route
        loop for each viewport (mobile, desktop)
            Cap->>PW: browser.newContext({ viewport: VIEWPORTS[v] })
            Cap->>PW: context.newPage()
            Cap->>Page: page.goto(baseUrl + route, { waitUntil: 'networkidle' })
            Cap->>Disk: page.screenshot({ path, fullPage: true })
            Cap->>Page: page.evaluate(extractGeometryInPage, FEATURE_BADGES_CONTAINER_SELECTOR)
            Page-->>Cap: ElementGeometry[]
            Cap->>Cap: context.close()  (inner finally)
            Cap-->>Cap: push RunCapture
        end
    end
    Cap->>PW: browser.close()  (outer finally)
    Cap-->>Idx: RunCapture[]
    Idx-->>Caller: RunCapture[]
```

Walking this in prose, matching `captureRouteViewport`'s real structure:

1. **Ensure the output directory exists.** `SCREENSHOTS_DIR` is computed once at module
   load as `join(CORE_ROOT, 'screenshots')`, where `CORE_ROOT` is derived from
   `import.meta.url` three directories up from `capture.ts` itself — i.e. always
   `core/screenshots/`, regardless of which base URL or route is being captured, and
   regardless of the process's current working directory. `mkdirSync(..., { recursive:
   true })` runs on every call if the directory doesn't already exist.
2. **Decide browser ownership.** `ownsBrowser = !browser`. If the caller passed a
   `Browser` (as `captureRoutesAndViewports` does for every iteration after the first),
   it's reused; otherwise a fresh one is launched with `chromium.launch({ headless: true
   })`.
3. **Open a context sized to the exact viewport.** `activeBrowser.newContext({ viewport:
   VIEWPORTS[viewport] })` — a fresh browser *context* per route+viewport combination
   even when the *browser process* itself is shared, so there's no session/cookie/state
   bleed between captures.
4. **Navigate and wait for network idle.** `page.goto(`${baseUrl}${route}`, { waitUntil:
   'networkidle' })`. This is a deliberate choice over the weaker `'domcontentloaded'` —
   images and fonts need to have actually finished loading (or actually finished
   failing to load, in the seeded missing-image defect's case) before geometry is
   measured, or `naturalWidth`/`naturalHeight` and layout-dependent `scrollWidth` values
   would be unreliable.
5. **Screenshot.** `screenshotFileName(route, viewport, baseUrl)` computes the filename
   (see the Milestone 9 section below), and `page.screenshot({ path:
   absoluteScreenshotPath, fullPage: true })` writes a real PNG — `fullPage: true` means
   the capture covers the entire scrollable page height, not just the initial viewport.
6. **Extract geometry.** `page.evaluate(extractGeometryInPage,
   FEATURE_BADGES_CONTAINER_SELECTOR)` runs the whole extraction function *inside* the
   browser page and marshals its plain-object return value back to Node as JSON —
   covered in full detail below.
7. **Assemble and return.** The `RunCapture` returned has `screenshotPath:
   `core/screenshots/${fileName}`` — a repo-relative path string, deliberately not an
   absolute filesystem path, so the value is portable across machines and safe to
   persist in a `RunRecord` JSON file (see [29-storage.md](29-storage.md)) without
   leaking a developer's local directory structure.
8. **Cleanup, always.** An inner `finally` closes the context after every single
   capture, whether it succeeded or threw. An outer `finally` closes the browser too,
   but only if this call is the one that owns it — a caller-supplied `Browser` is left
   open for the caller to manage and eventually close itself.

## Config constants

`core/src/engines/screenshot/config.ts` is the single source of truth for capture
targets, and its own header comment states the drift risk explicitly:

```ts
// Kept in sync manually with docs/environment-contract.md — if the Playground's route
// list or the widths used for the "mobile"/"desktop" breakpoints ever change there,
// update these constants to match.

export const ROUTES = ['/', '/products'] as const;

export const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
} as const;

export const PLAYGROUND_BASE_URL = 'http://localhost:5173';
```

- **`ROUTES`** — exactly two routes: `/` (Home) and `/products` (Products). This is
  literally the same route list documented in `docs/environment-contract.md`'s routes
  table, which is where the "kept in sync manually" comment gets its authority from —
  that document, not this file, is the actual source of truth for what routes the
  Playground fixture app exposes.
- **`VIEWPORTS`** — exactly two named breakpoints: `mobile` at 390×844 (an iPhone-class
  width/height) and `desktop` at 1440×900. `as const` does real work here: it locks the
  literal widths/heights and locks `'mobile' | 'desktop'` as the exact literal key
  union, which is what lets `captureRouteViewport`'s `viewport: keyof typeof VIEWPORTS`
  parameter type-check against `RunCapture.viewport: 'mobile' | 'desktop'` in
  [12-types.md](12-types.md) with no widening to `string`.
- **`PLAYGROUND_BASE_URL`** — `http://localhost:5173`, matching Vite's dev-server port,
  which `docs/environment-contract.md` confirms is pinned explicitly in
  `playground/vite.config.ts` rather than left to Vite's default-port-fallback
  behavior — the Playground never silently starts on 5174 if 5173 is busy, so this
  constant is safe to hardcode.

Two routes × two viewports = **4 total captures** per baseline run against the
Playground. This exact number is asserted directly in `screenshot.test.ts`
(`expect(captures).toHaveLength(4)`) and is the reason Detection's own integration test
reports "8 total `DetectedIssue`s, not 3" — three seeded defects, but several of them
are independently observable at more than one of the four capture points.

## DOM geometry extraction

`domGeometry.ts` is, in its own words, "the file that decides *which* elements are
geometry-scanned and *what* is captured about each — the actual sensor of the whole
pipeline." It has two properties worth calling out before the algorithm itself, because
both are genuine cross-tool constraints, not style choices.

**It is a browser-context file, not a Node file:**

```ts
/// <reference lib="dom" />
// This file's code runs inside the browser page, not in the Node process — the DOM lib
// reference above is scoped to just this file so the rest of core/ stays Node-only.
```

**It cannot use nested named helper functions**, because of exactly how
`page.evaluate` works:

```ts
// Deliberately has no nested named helper functions: esbuild's dev-mode transform (used
// by both tsx and Vitest) wraps named function declarations in a `__name(...)` call that
// only exists at module scope. Playwright's page.evaluate stringifies just this one
// function and re-runs it in an isolated browser context, so any reference to that
// module-scope helper throws "ReferenceError: __name is not defined". Every rect/style
// extraction below is therefore inlined as a plain object-literal expression instead.
```

This is worth internalizing precisely: `page.evaluate(extractGeometryInPage, ...)` does
not run `extractGeometryInPage` in the Node process at all — Playwright serializes the
function's *source text* and re-executes it as a standalone function body inside the
browser's isolated JS context, stripped of every surrounding module, import, and
closure. Any reference to something esbuild's dev transform silently injected at module
scope (the `__name` wrapper it adds around named function declarations) becomes a
dangling reference once the function is lifted out and re-run alone. The fix is
structural, not a workaround: every rect/style object below is built as an inline
object literal, never factored into a shared local function that `extractGeometryInPage`
would have to call.

### The selector constant

```ts
// The FeatureBadges container has no test-hook attribute (playground/ is never modified),
// so it's identified by its known, literal Tailwind class list instead.
export const FEATURE_BADGES_CONTAINER_SELECTOR = 'div.flex.gap-2.px-4.py-2';
```

This is a cross-module shared constant, imported by `capture.ts` (to pass into
`page.evaluate` as an argument, since the function body can't close over it — see the
`__name` constraint above, which applies equally to closures over outer-scope
variables), by `detectors/horizontalOverflow.ts` directly, and by both
`screenshot.test.ts` and `horizontalOverflow.test.ts`.

### Scoping rationale

```ts
// Scoped deliberately to only the elements the 3 known seeded defects can appear on,
// rather than walking every DOM node: <img> (missing-image), <h3> (text-overflow), and
// the FeatureBadges container + its direct children (flex-overlap). Everything else on
// the page (Navbar text, Hero, Footer, product descriptions/prices/buttons) is outside
// this milestone's detection surface and would just be noise.
```

Note the phrase "flex-overlap" in that comment is stale terminology — the real,
empirically-verified mechanism for the third seeded defect turned out to be
*container-level* overflow (the badge row's own `scrollWidth` exceeding its
`clientWidth`), not sibling elements physically overlapping each other. That correction
is documented explicitly in `horizontalOverflow.ts`'s own header comment (see
[15-detection-engine.md](15-detection-engine.md)); it's flagged here because it's a
real, minor internal-consistency wrinkle in the comment text, not because the extraction
logic itself is wrong — the container and its children are captured correctly either
way, since the extraction function makes no assumption about which specific measurement
Detection will eventually apply to them.

### `extractGeometryInPage(containerSelector: string): ElementGeometry[]`

The algorithm, exactly as implemented:

1. **Every `<img>`** (`document.querySelectorAll('img')`): builds `selector:
   `img[alt="${img.alt}"]``, a full `boundingRect` from `getBoundingClientRect()`
   (`x`, `y`, `width`, `height`, `top`, `right`, `bottom`, `left`), `scrollWidth`,
   `clientWidth`, `naturalWidth`, `naturalHeight`, `computedStyle: { flexWrap, overflow
   }` from `getComputedStyle(img)`, and `src`. The `src` field is deliberately the raw
   attribute, not the resolved property:

   ```ts
   // The raw attribute, not the `.src` property — `.src` resolves to an absolute
   // URL (e.g. "http://localhost:5173/images/x.svg"), but Code Intelligence needs
   // the literal relative-path string as it appears in source (e.g. products.ts).
   src: img.getAttribute('src') ?? undefined,
   ```

2. **Every `<h3>`** (`document.querySelectorAll('h3')`): same rect/scrollWidth/
   clientWidth/computedStyle shape, but `naturalWidth`/`naturalHeight` are forced to
   `null` (not applicable to a non-image element), and `selector` is built from a
   truncated text match: `` `h3:has-text("${fullText.slice(0, 80)}")` `` where
   `fullText = (h3.textContent ?? '').trim()`. The selector is capped at 80 characters,
   but the `textContent` field on the returned object carries the full, untruncated
   string.

3. **The FeatureBadges container and its direct children:** `document.querySelector(containerSelector)`
   — if found, one entry is pushed for the container itself (`selector: containerSelector`
   verbatim, same rect/scrollWidth/clientWidth/computedStyle shape,
   `naturalWidth`/`naturalHeight: null`), then `container.children` is iterated
   index-by-index, each child getting `selector:
   `${containerSelector} > :nth-child(${index + 1})`` and the identical measurement
   shape. If the container isn't found at all, nothing is pushed for it or for any
   children — no error, just silently zero entries from this branch.

4. **Return order:** all `<img>` entries, then all `<h3>` entries, then the container
   (if present), then its children in DOM order. This ordering is not itself
   load-bearing to any consumer (Detection filters by `selector` prefix, not by array
   position), but it is deterministic and stable run to run given identical DOM
   structure.

Nothing in this function throws under any input — a page with zero images, zero
`<h3>`s, and no FeatureBadges container produces an empty array, not an error.

## Data structures

Both types this engine populates are defined once, centrally, in
`core/src/types/index.ts` — see [12-types.md](12-types.md) for the full field-by-field
reference shared across every engine. This section covers only how *this specific
engine* fills each field in.

### `ElementGeometry`

| Field | How Screenshot populates it |
|---|---|
| `selector` | `img[alt="..."]`, `h3:has-text("...")`, the literal `FEATURE_BADGES_CONTAINER_SELECTOR`, or `${selector} > :nth-child(n)` — always one of these four exact shapes, never anything else |
| `boundingRect` | The raw six/eight fields off a real `getBoundingClientRect()` call at capture time |
| `scrollWidth` / `clientWidth` | Read directly off the live DOM element |
| `naturalWidth` / `naturalHeight` | The browser's own image-decode result for `<img>`; `null` for every non-image element |
| `computedStyle.flexWrap` / `.overflow` | Read directly via `getComputedStyle`, never inferred |
| `src` | Present only on `<img>` entries, the raw `src` attribute string |
| `textContent` | Present only on `<h3>` entries, the full trimmed text |

### `RunCapture`

| Field | How Screenshot populates it |
|---|---|
| `route` | The exact route string passed in (e.g. `'/products'`) |
| `viewport` | The exact `'mobile' \| 'desktop'` key used for that capture |
| `screenshotPath` | `core/screenshots/${fileName}` — repo-relative, never absolute |
| `elements` | The full `ElementGeometry[]` returned by `extractGeometryInPage` for that one route+viewport |

One `RunCapture` is one observation point — one route, one viewport, one screenshot, one
geometry snapshot. A full baseline run against the Playground produces exactly four of
them; see [08-data-flow.md](08-data-flow.md)'s data-shape-transformation diagram for
where `RunCapture[]` sits in the larger pipeline.

## The Milestone 9 screenshot naming scheme

`screenshotFileName(route, viewport, baseUrl)` is small but load-bearing — it's the
mechanism that lets Verification (see
[20-verification-engine.md](20-verification-engine.md)) re-run this exact engine against
a separately-provisioned, patched copy of the app, on its own dedicated port, without
ever overwriting the original baseline screenshot it needs to diff against:

```ts
function screenshotFileName(route: string, viewport: string, baseUrl: string): string {
  if (baseUrl === PLAYGROUND_BASE_URL) {
    return `${routeSlug(route)}-${viewport}.png`;
  }
  const port = (() => {
    try {
      return new URL(baseUrl).port || 'unknown';
    } catch {
      return 'unknown';
    }
  })();
  return `${routeSlug(route)}-${viewport}-port${port}.png`;
}
```

- **Baseline captures** (`baseUrl === PLAYGROUND_BASE_URL`, i.e. `http://localhost:5173`)
  get the exact filename they've always gotten — `${routeSlug(route)}-${viewport}.png`,
  e.g. `home-desktop.png` or `products-mobile.png`. This branch's behavior is
  byte-for-byte unchanged from before Milestone 9 existed.
- **Every other base URL** — meaning any Verification capture against a patched
  instance running on its own dedicated port (see
  `verification/environment/ports.ts`) — gets a `-port${port}` suffix appended before
  the extension, e.g. `products-mobile-port5182.png`. The port number is parsed out of
  `baseUrl` with `new URL(baseUrl).port`, defaulting to the literal string `'unknown'`
  if the URL has no explicit port or fails to parse at all (wrapped in a `try/catch`
  specifically so a malformed `baseUrl` degrades to an odd-but-harmless filename rather
  than throwing and aborting the capture).

The practical effect: capturing `/products` at `desktop` against the baseline
Playground and then again against a Verification instance on port 5182 produces two
distinct files, `products-desktop.png` and `products-desktop-port5182.png`, both
sitting in `core/screenshots/` simultaneously. Nothing about `routeSlug` or the rest of
the capture path changes between the two — the naming scheme is the entire mechanism
that prevents the collision.

`routeSlug` itself is simple: `'/'` maps to the literal string `'home'`; any other
route has its leading `/` stripped and every remaining `/` replaced with `-` (so
`/products` becomes `products`, and a hypothetical `/blog/post` would become
`blog-post`).

## Error handling

The Screenshot engine has a small, deliberate set of guards, and is otherwise willing
to let a real failure propagate as a real, informative exception rather than swallowing
it.

- **Unreachable dev server.** `assertReachable(baseUrl)` runs exactly once per
  multi-capture run (inside `captureRoutesAndViewports`, before any browser is
  launched), doing `fetch(baseUrl, { signal: AbortSignal.timeout(3000) })`. Any
  network error or 3-second timeout throws:

  ```
  Cannot reach the dev server at ${baseUrl}. Start it first with "npm run dev
  --workspace=playground" (from the repo root), then retry.
  ```

  This is the one and only network-failure guard in the whole engine, and it exists
  specifically to fail fast with an actionable message instead of letting Playwright's
  own `page.goto` hang or surface an opaque navigation-timeout error later, deeper in
  the call stack, with no hint about what to actually do about it. Note the guard sits
  in the multi-capture entrypoint, not in `captureRouteViewport` itself — a caller
  invoking `captureRouteViewport` directly against a dead server (Verification, for
  instance, calling it in a loop against its own provisioned instance) would instead
  hit Playwright's own navigation timeout.
- **Malformed `baseUrl`** inside `screenshotFileName`'s `new URL()` call is caught and
  degrades to the port string `'unknown'` rather than throwing — a screenshot still
  gets written, just with a less specific filename.
- **No container found, no images, no headings.** None of these are errors at all —
  `extractGeometryInPage` simply produces fewer array entries. There is no
  "element not found" exception path anywhere in this engine; absence of an expected
  element is represented by absence from the array, never by a thrown error or a null
  placeholder entry.
- **Cleanup is unconditional.** Both the browser context (`context.close()`) and,
  where owned, the browser itself (`activeBrowser.close()`) are wrapped in nested
  `finally` blocks, so a thrown navigation error, a screenshot failure, or an
  `evaluate` exception still leaves no dangling Chromium process or open context behind.
  A single route/viewport failure inside `captureRoutesAndViewports`'s loop, however,
  is not individually caught — it propagates out of the whole multi-capture call,
  aborting the remaining routes/viewports in that run (there is no per-capture
  try/catch-and-continue in this engine; a single bad capture fails the whole batch).

## Performance

A full baseline capture is genuinely expensive relative to everything else in the
deterministic pipeline, because it is the only stage that does real, wall-clock-bound
I/O against a real browser: launching Chromium, navigating, waiting for `networkidle`,
and painting a full page, four times over (two routes × two viewports against the
Playground; more for a larger user-selected repository under v1 productization's
`captureRoutesAndViewports`, since the route count is no longer fixed at 2). Every other
deterministic engine downstream — Detection, Planning, the Reviewer — operates purely
on already-captured in-memory data and completes in effectively no time by comparison.

The engine amortizes what cost it can: `captureRoutesAndViewports` launches exactly one
`chromium` browser process for an entire multi-route/multi-viewport run and reuses it
across every capture, paying only for a fresh browser *context* (cheap) per
route/viewport rather than a fresh browser *process* (expensive) each time. Captures
within one run are strictly sequential — a plain nested `for` loop, each iteration
`await`ed before the next starts — not parallelized across routes or viewports, which
keeps peak memory and CPU bounded and keeps result ordering deterministic, at the cost
of total wall-clock time scaling linearly with route count × viewport count. The test
suite's own `beforeAll` gives this a generous 60-second timeout for the Playground's
four captures, which is the practical order of magnitude to expect for a small route
list; a repository with many more routes scales accordingly.

## Testing

`core/tests/engines/screenshot.test.ts` is a real, non-mocked integration test — it
requires the actual Playground dev server to already be running on
`http://localhost:5173` (per `docs/environment-contract.md`), calls `captureBaseline()`
exactly once in a 60-second `beforeAll`, and asserts on genuinely observed browser
output. There is no fixture data, no recorded response, no stub Playwright client
anywhere in this file — every assertion is checked against a live capture.

The six locked-in test cases:

1. **`'captures all 4 route x viewport combinations, each with a real screenshot file on disk'`** —
   `captures.length === 4`; every `screenshotPath` matches
   `/^core\/screenshots\/.+\.png$/` and the file genuinely `existsSync` on disk.
2. **`'scopes captured elements to only img, h3, and the FeatureBadges container/children'`** —
   every element's `selector` starts with `img[`, `h3:`, or the FeatureBadges selector —
   the empirical lock-in of `domGeometry.ts`'s scoping decision.
3. **`'flags naturalWidth === 0 for the desk-lamp image, and no other image, on /products'`** —
   exactly 6 `<img>` elements on `/products`@desktop; the desk-lamp image has
   `naturalWidth === 0` and `naturalHeight === 0`; all other 5 have both `> 0`. This is
   the ground truth for the seeded missing-image defect that Detection's
   `missingImage.ts` unit tests assume.
4. **`'flags scrollWidth > clientWidth for the over-ear-headphones h3, and no other h3, on /products'`** —
   exactly 6 `<h3>` elements; the headphones heading has `scrollWidth > clientWidth`;
   all other 5 have `scrollWidth === clientWidth`. Ground truth for the seeded
   text-overflow defect.
5. **`'shows the FeatureBadges container overflowing its badges at mobile, contained at desktop, flex-wrap: nowrap throughout'`** —
   the most detailed test in the file. Confirms `mobileContainer.scrollWidth >
   mobileContainer.clientWidth` and `desktopContainer.scrollWidth ===
   desktopContainer.clientWidth`; confirms `flexWrap === 'nowrap'` at both viewports;
   confirms exactly 4 mobile badge children with **zero** pairwise bounding-box
   intersections via a local `intersects` helper (axis-aligned rectangle overlap test);
   and confirms the last mobile badge's `right` exceeds the container's `right` (the
   actual spill), while at desktop it stays within (`<= container.right + 0.5`, a small
   tolerance for sub-pixel rounding). The test file embeds the exact empirical
   rationale for why this checks container overflow rather than sibling overlap:

   ```ts
   // Verified directly against the real DOM before writing this test: the badges do NOT
   // physically overlap each other. flex-shrink is blocked by the nowrap text's
   // min-content size, so items lay out sequentially with normal gaps and simply extend
   // past the container's boundary as a group, rather than compressing into one another.
   // The pairwise-intersection check below documents that — it's expected to be empty.
   ```
6. **`'shows no anomaly on any other image or h3 across every captured route x viewport'`** —
   a global sweep over all 4 captures: every non-desk-lamp image has `naturalWidth > 0`;
   every non-headphones heading has `scrollWidth === clientWidth`. This is the negative
   space around the two positive assertions above — proof the extraction isn't
   accidentally flagging anything else.

Together, these six tests are the empirical ground truth that every Detection
unit/integration test downstream assumes without re-verifying — Detection's own tests
trust that these three defects, and only these three, are genuinely observable in the
Playground's real rendered DOM, because this file already proved it against a live
browser.

## Why deterministic

Every measurement this engine produces comes from the browser's own layout and
image-decoding engines — `getBoundingClientRect()`, `getComputedStyle()`,
`scrollWidth`/`clientWidth`, `naturalWidth`/`naturalHeight` — not from a model's
interpretation of a screenshot's pixels. Given the same DOM, the same CSS, and the same
viewport size, Chromium's layout engine produces the same numbers every time; there is
no sampling, no confidence threshold, no vision call anywhere in this engine. This is
what lets every engine downstream (Detection, most concretely) reason about geometry as
fact rather than as an estimate with an associated error bar — see
[13-engineering-philosophy.md](13-engineering-philosophy.md)'s Value 1 and its
summary table, where "Screenshot capture" is listed as deterministic specifically
because it is "real browser automation, no judgment involved." The screenshot PNG
itself exists primarily as human-facing evidence and as Verification's pixel-diff
supplementary signal (see [20-verification-engine.md](20-verification-engine.md)); the
actual detection signal Detection's engine consumes is the `ElementGeometry[]`, which
is numeric and exact, not a rendering a human or a model has to interpret.

## How to extend it

- **Add a new viewport size.** Add a new key to the `VIEWPORTS` const in `config.ts`
  (e.g. `tablet: { width: 768, height: 1024 }`). Because `VIEWPORTS` is declared `as
  const` and `captureRoutesAndViewports` derives its viewport loop from
  `Object.keys(VIEWPORTS)`, every route is automatically captured at the new size with
  no other code change — `captureRouteViewport`'s `viewport: keyof typeof VIEWPORTS`
  parameter type widens automatically too. Remember the header comment's obligation:
  keep the new width/height in sync with `docs/environment-contract.md` if it's meant
  to represent a real Playground breakpoint, not just a Verification-only convenience
  size.
- **Add a new route.** Add the path to `ROUTES` in `config.ts` — same automatic
  propagation through the capture loop. If the route is Playground-specific, it should
  also be added to `docs/environment-contract.md`'s routes table, per the same manual
  sync obligation.
- **Capture a new kind of geometry data.** This is a `domGeometry.ts`-only change:
  extend `ElementGeometry` in [12-types.md](12-types.md)'s source
  (`core/src/types/index.ts`) with the new field, then populate it inline inside
  `extractGeometryInPage` for whichever element loop is relevant — remembering the
  "no nested named helper functions" constraint documented in that file's own header
  comment. If the new data is scoped to a genuinely new *class* of element (not
  `<img>`, `<h3>`, or the FeatureBadges container), add a new
  `document.querySelectorAll(...)` loop following the exact same inline-object-literal
  pattern as the existing two, and update the scoping rationale comment to explain why
  the new element class is now in-scope — this repo's convention throughout is that a
  scoping decision like this is explained, not left implicit.
- **Point the engine at a different app entirely.** No engine change needed at all —
  this is exactly what `CaptureBaselineOptions` (`baseUrl`, `routes`) already exists
  for. A caller with a different target simply passes both.

## What would break it

- **The site under test is unreachable.** Caught explicitly by `assertReachable` for
  any multi-capture run, producing the actionable "Cannot reach the dev server..."
  error described above — but only in the multi-capture entrypoint; a direct
  `captureRouteViewport` call against a dead server instead surfaces Playwright's own,
  less specific navigation-timeout error.
- **The Playwright Chromium binary isn't installed.** `chromium.launch({ headless:
  true })` will throw a Playwright-specific "Executable doesn't exist" error if the
  browser binary hasn't been downloaded (`npx playwright install`) — this engine does
  no preflight check for that condition; it's a hard external dependency the whole
  engine assumes is already satisfied.
- **Port conflicts / wrong dev server on the expected port.** If something other than
  the Playground (or the target app) is listening on the expected port,
  `assertReachable`'s bare `fetch` will still succeed (it only checks reachability, not
  content), and the engine will happily capture whatever page actually responds —
  producing a `RunCapture[]` with geometry for the wrong app entirely, no error raised
  anywhere in this engine. Nothing here validates that the reached server is the
  expected one.
- **A page that never reaches network-idle.** `page.goto(..., { waitUntil:
  'networkidle' })` will hang until Playwright's own default navigation timeout if a
  page has some long-polling connection, a WebSocket, or any other traffic that never
  goes quiet — this engine sets no explicit override on that timeout.
- **A malformed or missing `baseUrl`/route combination passed via
  `CaptureBaselineOptions`.** `routes` defaulting to `ROUTES` and `baseUrl` defaulting
  to `PLAYGROUND_BASE_URL` only happens when the corresponding option is `undefined` —
  an explicitly empty `routes: []` array produces zero captures with no error (the
  route loop simply never executes), which downstream, silently, means Detection
  receives an empty `RunCapture[]` and reports zero issues for a run that captured
  nothing at all.

## See also

- [04-system-overview.md](04-system-overview.md) — where the Screenshot engine sits
  among the other five deterministic engines and Design Review.
- [08-data-flow.md](08-data-flow.md) — the full data-shape transformation chain
  `RunCapture[]` feeds into, and where screenshots are persisted relative to run
  records.
- [09-pipeline.md](09-pipeline.md) — the `CAPTURING_BASELINE → DETECTING` transition
  that calls `captureBaseline` in the context of one complete run.
- [12-types.md](12-types.md) — the full field-by-field reference for `RunCapture` and
  `ElementGeometry`, and every type downstream of them.
- [15-detection-engine.md](15-detection-engine.md) — the engine that consumes this
  one's output and turns geometry into `DetectedIssue[]`.
- [30-deployment.md](30-deployment.md) — operational requirements for running a real
  Chromium/Playwright instance in RenderRight's deployed environments.
