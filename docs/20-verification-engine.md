# 20 — The Verification Engine

## Purpose: empirical ground truth, not reasoned confidence

Every other gate a `ProposedPatch` passes through before this point is, by design,
non-empirical. The Reviewer (see [19-reviewer-engine.md](19-reviewer-engine.md))
checks structural plausibility against the diff's own text — it never executes
anything and explicitly never claims the patch *works*. Verification exists
specifically to close that gap, and it closes it in exactly one way: it provisions a
real, separately-running, patched instance of the actual application, and re-runs the
same real detectors that found the defect in the first place against that real
instance. Nothing about the verdict is inferred from the diff's shape, from an LLM's
opinion of the diff, or from a pixel-similarity heuristic. It is inferred from
observing a running program.

The engine's own file header (`core/src/engines/verification/index.ts`) states this
as directly as any comment in the codebase does:

> "Real Verification engine (Milestone 9): provisions a genuinely running, patched
> instance of the application (`environment/`), re-observes it and compares against
> the already-computed baseline (`evaluation/`), and returns a `VerificationOutcome`
> the orchestrator branches on. The type-matching Detector re-run against the patched
> instance is the primary pass/fail signal; every other detector is a bounded
> regression check; pixel-diff evidence is deliberately not computed here — it was
> never authoritative even in the pre-Milestone-9 stub, and the real detector-based
> signal this milestone adds is precise and explainable where a generic pixel
> threshold isn't."

This single paragraph is the engine's entire design philosophy, and it is the
clearest single example in the codebase of Value 5 in
[13-engineering-philosophy.md](13-engineering-philosophy.md) — "real verification
over reasoned/static verification." Nothing here is a special case of that value;
Verification's entire reason to exist *is* that value, applied to one specific
question: does this patch, in a genuinely running instance of the app, actually fix
what it claims to fix, without breaking anything else?

The engine is organized into two directories that never cross-contaminate
responsibilities:

- `environment/` — every piece of filesystem, process, port, and browser mechanics:
  `provisionEnvironment.ts`, `serverLifecycle.ts`, `ports.ts`, `baselineComparison.ts`.
- `evaluation/` — pure comparison and re-detection logic that only ever receives an
  already-confirmed-running URL: `reRunDetectors.ts`, `compareAgainstBaseline.ts`.

`index.ts` composes the two without containing any side-effecting logic of its own.

## The full provisioning lifecycle

`provisionEnvironment(patch: ProposedPatch): Promise<ProvisioningResult>`
(`core/src/engines/verification/environment/provisionEnvironment.ts`) is the only
place in the entire pipeline that creates a git worktree, applies a diff, or starts a
server for verification purposes. Its shape:

```ts
export type ProvisioningResult =
  | { kind: 'ready'; baseUrl: string; cleanup: () => Promise<void> }
  | { kind: 'failed'; classification: BaselineComparisonResult; retriesAttempted: number };
```

### Step 1 — worktree creation

`createWorktreeWithDependencies(patch.diff)` (in `serverLifecycle.ts`) creates a real
detached git worktree off the live repository's current `HEAD` — never a hardcoded
historical milestone tag:

```ts
execFileSync('git', ['worktree', 'add', '--detach', worktreeDir, 'HEAD'], {
  cwd: REPO_ROOT,
  stdio: 'pipe',
});
```

The target directory is reserved via `mkdtempSync` and then immediately deleted with
`rmSync` before `git worktree add` runs, purely because `git worktree add` requires
the target path not to already exist — `mkdtempSync` is used only to guarantee a
unique name, not to actually hold the directory open.

Worktrees are **not** created in the OS temp directory. `VERIFY_WORKTREES_ROOT`
resolves to `core/.verify-worktrees/` inside the repository itself, and the comment
explaining why is worth quoting in full, because it documents a real, empirically
confirmed bug rather than a stylistic preference:

> "Deliberately NOT the OS temp dir: confirmed empirically that on this environment,
> the OS temp dir resolves through a Windows short-name path component (a `~1`-style
> 8.3 alias, present because the account's display name contains an apostrophe) that
> breaks Vite/esbuild's module resolution when combined with a junction-linked
> node_modules — real files (e.g. `main.tsx`) get reported as 'does not exist' even
> though they demonstrably do. Placing worktrees inside the repo tree instead (where
> every other tool in this project already runs successfully) avoids the problem
> entirely. Gitignored; always torn down after use regardless."

### Step 2 — "npm install" without an npm install

There is no `npm install` invocation anywhere in the provisioning path. Instead,
`node_modules` and `playground/node_modules` are **linked**, not copied and not
reinstalled, from the already-installed main-repo directories:

```ts
const linkType = process.platform === 'win32' ? 'junction' : 'dir';
symlinkSync(join(REPO_ROOT, 'node_modules'), join(worktreeDir, 'node_modules'), linkType);
```

This is exactly what the doc comment means by "fast and deterministic": since a
patch under verification never touches `package.json` or its dependency tree, a real
install would be pure, repeated, wasted cost. A directory junction on Windows (or a
symlinked directory on POSIX) makes the linked `node_modules` immediately usable by
`npm run dev` with no install step at all.

If `patch.diff` is provided, it's written to `.renderright-verify.patch` inside the
worktree and applied via `git apply`. A failure here is deliberately **not** treated
as a transient infrastructure hiccup — it throws `BuildStartFailure` immediately,
because a patch that fails to apply cleanly against `HEAD` is a fact about the patch,
not about the environment (and, as the comment notes, baseline comparison would
trivially confirm this anyway, since a clean checkout has nothing to apply and always
succeeds at that step).

### Step 3 — server start, on an alternate port

`startServer(worktreeDir, port)` spawns:

```ts
spawn('npm', ['run', 'dev', '--workspace=playground', '--', '--port', String(port), '--strictPort'], {
  cwd: worktreeDir,
  stdio: 'pipe',
  shell: true,
});
```

`--strictPort` is load-bearing: it makes Vite fail outright rather than silently
picking a different port if the allocated port turns out to already be taken —
without it, port pre-allocation (see [ports.ts](#portsts-allocation-and-collision-avoidance)
below) would be advisory rather than actually enforced.

### Step 4 — readiness detection: polling, then a real render check

`waitForAppReady(baseUrl, serverProcess)` is a genuine two-phase readiness strategy —
not a fixed sleep, and not a dedicated `/health` endpoint:

**Phase 1 — HTTP reachability polling.** Every 500ms (`POLL_INTERVAL_MS`), up to a
30-second deadline (`READY_TIMEOUT_MS`), it attempts `fetch(baseUrl, { signal:
AbortSignal.timeout(2000) })`. If the server process exits before reachability is
achieved, it throws `BuildStartFailure` immediately using the buffered exit code and
stderr, rather than waiting out the rest of the timeout.

**Phase 2 — a real browser smoke check**, `smokeCheckRenders(baseUrl)`. This is where
the engine earns its "genuinely render, not just accept HTTP connections" claim. The
doc comment explains why phase 1 alone is insufficient:

> "Confirmed empirically that Vite's dev server serves raw source lazily, so a broken
> component only surfaces as a runtime `pageerror` on real navigation, never as a
> failed HTTP fetch of the page shell."

`attemptSmokeCheck` launches a real headless Chromium via Playwright, navigates to
`baseUrl + '/'` with `waitUntil: 'networkidle'`, collects any `pageerror` events, waits
500ms for async errors to settle, and then checks `document.body.innerText` is
non-empty. Any of the following is a genuine failure: navigation itself throwing, a
collected `pageerror`, or an empty rendered body (the app failed to mount).
`smokeCheckRenders` retries this whole navigation up to 3 times with a 1.5s backoff —
cheap insurance against a cold dev-server's first request being slow — but a failure
that persists across all three attempts is thrown as `BuildStartFailure`. This
internal 3-attempt retry is entirely separate from, and invisible to, the outer
transient-retry budget described below.

### Step 5 — teardown

Whatever the outcome, `teardown(worktreeDir, serverProcess)` (`serverLifecycle.ts`)
runs. It kills the process tree first — `taskkill /pid <pid> /T /F` on Windows (npm
alone would leave the underlying Vite process orphaned), or `process.kill(-pid,
'SIGTERM')` against the process group on POSIX, falling back to `SIGKILL`. It then
removes the worktree with a **retried** filesystem pass:

```ts
const TEARDOWN_RETRY_ATTEMPTS = 10;
const TEARDOWN_RETRY_DELAY_MS = 500;
```

`git worktree remove --force` only cleans up git-tracked content; it has no idea the
`node_modules` junction links exist, so an unconditional `rmSync(worktreeDir, {
recursive: true, force: true })` always runs afterward regardless of whether git's
own removal succeeded. The retry loop exists because of another empirically confirmed
Windows behavior, quoted directly:

> "Confirmed empirically that `taskkill` can return before Windows has actually
> released the killed process's file handles on the worktree directory, so an
> immediate removal attempt can silently fail even though the process really is gone
> a moment later."

If all 10 attempts are exhausted and the directory still exists, `teardown` logs a
warning rather than throwing — not fatal (the next `mkdtempSync` always gets its own
fresh name), but worth surfacing. Finally, `git worktree prune` runs unconditionally,
best-effort, to reconcile git's own worktree registry with whatever filesystem state
resulted.

### The complete lifecycle, sequenced

```mermaid
sequenceDiagram
    participant O as Orchestrator
    participant PE as provisionEnvironment
    participant SL as serverLifecycle
    participant G as git
    participant P as npm/Vite process
    participant B as Headless Chromium

    O->>PE: provisionEnvironment(patch)
    PE->>SL: createWorktreeWithDependencies(patch.diff)
    SL->>G: git worktree add --detach <dir> HEAD
    SL->>SL: junction-link node_modules (no npm install)
    alt patch.diff provided
        SL->>G: git apply .renderright-verify.patch
        Note over SL: apply failure -> BuildStartFailure<br/>(content, not transient)
    end
    PE->>SL: allocateVerificationPort()
    SL-->>PE: ephemeral port
    PE->>SL: startServer(worktreeDir, port)
    SL->>P: spawn npm run dev --port <port> --strictPort
    PE->>SL: waitForAppReady(baseUrl, serverProcess)
    loop poll every 500ms, up to 30s
        SL->>P: fetch(baseUrl)
        alt process exited early
            SL-->>PE: throw BuildStartFailure (exit detail)
        end
    end
    SL->>B: chromium.launch(); page.goto(baseUrl + '/')
    B-->>SL: pageerror? empty body?
    alt render check fails, up to 3 attempts
        SL-->>PE: throw BuildStartFailure (render detail)
    else render succeeds
        SL-->>PE: ready
    end
    PE-->>O: { kind: 'ready', baseUrl, cleanup }
    Note over O: evaluation/ re-runs detectors against baseUrl
    O->>PE: cleanup() [always, via finally]
    PE->>SL: teardown(worktreeDir, serverProcess)
    SL->>P: killProcessTree (taskkill /T /F or SIGTERM/SIGKILL)
    SL->>G: git worktree remove --force
    SL->>SL: rmSync (retried up to 10x / 500ms)
    SL->>G: git worktree prune (best effort)
```

### The retry budget, and why it is separate from everything else

`provisionEnvironment` wraps the whole sequence in a loop bounded by
`MAX_TRANSIENT_RETRIES = 2` (up to 3 total attempts). The comment is explicit about
scope:

> "Small, bounded budget for TRANSIENT infrastructure issues (a flaky worktree
> operation, a port race, a connection hiccup) — entirely internal to this module,
> structurally invisible to the orchestrator (no `RETRY` transition fires for these)
> and never touching Repair's own shared retry counter."

This is a **third, distinct retry mechanism** in the pipeline, layered underneath the
two already documented in [11-state-machine.md](11-state-machine.md) (the
`REPAIRING`/`REVIEWING` retry loop and Repair's own strategy-avoidance logic) and
[09-pipeline.md](09-pipeline.md)'s `MAX_RETRIES_PER_GROUP = 2`. All three counters are
independent: exhausting the internal transient budget never consumes a group's
content-retry budget, and vice versa. Whether a caught error consumes this budget or
routes straight to classification depends entirely on its **type**:

```ts
export class BuildStartFailure extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = 'BuildStartFailure';
  }
}
```

> "Thrown by server-lifecycle mechanics specifically when a provisioned server never
> reaches a genuinely rendering state ... distinct from a plain thrown Error, which
> represents a transient infrastructure failure ... eligible for
> `provisionEnvironment`'s small internal retry budget. A `BuildStartFailure` is never
> retried blindly; it always routes to baseline comparison for classification."

A `BuildStartFailure` on the first attempt short-circuits the retry loop entirely and
goes straight to `classifyBuildFailure`. A plain `Error` (a `git worktree add` race, a
port allocation rejection) is retried, each failed attempt torn down first via
`teardown`. If the transient budget is exhausted without ever throwing a
`BuildStartFailure`, the result is classified `environment-failure` directly, without
a second baseline attempt — the reasoning being that a purely transient condition
that survives three attempts is itself evidence of an infrastructure problem, not a
patch problem.

## `ports.ts`: allocation and collision avoidance

The baseline Playground — the instance every other engine's tests and the
`CAPTURING_BASELINE` stage itself run against — always occupies port 5173 (see
`screenshot/config.ts`'s `PLAYGROUND_BASE_URL`). Verification's provisioned instances
must never collide with it, and, as the file header documents, an earlier design
using a single fixed port (5174) for *verification itself* turned out to be
insufficient too:

> "Vitest runs test files in parallel by default, and more than one of this project's
> test files independently drives real Verification — a fixed, shared port meant
> concurrent attempts (across files, or the patched vs. baseline-classification
> attempt landing at the same moment under load) could collide, and `--strictPort`
> makes a colliding attempt fail outright."

The fix is OS-ephemeral port allocation:

```ts
export async function allocateVerificationPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        server.close();
        reject(new Error('Failed to allocate an ephemeral port: unexpected server address.'));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
  });
}
```

This is the standard "ask the OS for a free port, then release it and reuse the
number" pattern: bind a throwaway `net.Server` to port `0`, read back whatever port
the OS actually assigned, close the probe server, and hand back the number. There is
a small, inherent TOCTOU window between closing the probe and the real dev server
binding the same port — in practice this window is effectively instantaneous, and
`--strictPort` guarantees any real collision surfaces as a loud `BuildStartFailure`
rather than a silent wrong-port success. `ports.test.ts` proves the concurrency claim
directly: three concurrent calls to `allocateVerificationPort()` via `Promise.all`
always yield three distinct ports.

## The classification decision: environment-error vs. content-failure

This is the single most load-bearing piece of logic in the engine, because it decides
whether a failure gets to consume a group's Repair retry budget at all.
[11-state-machine.md](11-state-machine.md)'s table of the four distinct
`FAILED_ISSUE` paths lists "Environment error" as its own row precisely because this
engine treats it as categorically different from every other failure — a group that
hits it never even constructs a `RepairAttemptContext`, because doing so would imply
"try a different patch," and no different patch could possibly fix a broken CI
environment.

The decision itself is deliberately isolated into a pure function,
`classifyFromBaselineOutcome`, specifically so the rule is directly provable rather
than merely implied by a passing integration test:

```ts
export function classifyFromBaselineOutcome(
  baselineSucceeded: boolean,
  patchFailureDetail: string,
): BaselineComparisonResult {
  if (baselineSucceeded) {
    return {
      classification: 'content-failure',
      detail:
        `The patched build/start failed (${patchFailureDetail}), but a clean baseline checkout from the same ` +
        'commit builds and starts successfully — attributable to the patch.',
    };
  }
  return {
    classification: 'environment-failure',
    detail:
      `Both the patched build/start and a clean baseline checkout from the same commit failed to build/start ` +
      `(original failure: ${patchFailureDetail}) — not attributable to the patch.`,
  };
}
```

The reasoning is a single binary fact: if an unpatched checkout of the exact same
commit builds and starts fine, the patched attempt's failure can only be attributable
to the patch. If the unpatched checkout *also* fails, the patched attempt's failure
tells you nothing about the patch at all — it's evidence about the environment, and
attributing it to the patch would be a false accusation the audit trail would then
propagate downstream.

`classifyBuildFailure(patchFailureDetail)` is the real-world driver that produces the
`baselineSucceeded` boolean this pure function consumes. It provisions a **second**,
completely separate worktree from the same `HEAD`, with no patch applied
(`createWorktreeWithDependencies(undefined)` — step 6 of worktree creation is skipped
entirely, since there's nothing to `git apply`), on its own freshly-allocated port —
never assumed to match the patched attempt's port, since that attempt is already torn
down by the time this runs, and other concurrent verification attempts may be using
ports of their own. Unlike `provisionEnvironment`, `classifyBuildFailure` does not
distinguish error kinds — any thrown error from the baseline attempt, whether a
`BuildStartFailure` or a plain transient one, is treated identically as "the baseline
failed":

```ts
try {
  // create worktree, allocate port, start server, waitForAppReady
  baselineSucceeded = true;
} catch {
  baselineSucceeded = false;
} finally {
  await teardown(worktreeDir, serverProcess);
}
return classifyFromBaselineOutcome(baselineSucceeded, patchFailureDetail);
```

Crucially, this whole second cycle is **triggered lazily, only when a patched
build/start has already failed** — never proactively. The file header states the
cost-control rationale directly: "so the common (happy) path never pays for a second
worktree cycle." A passing patch never causes a baseline attempt to run at all.

```mermaid
flowchart TD
    A["Patched worktree build/start"] -->|"succeeds"| B["Proceed to reRunDetectors\n(content check)"]
    A -->|"throws BuildStartFailure"| C["classifyBuildFailure(detail)"]
    A -->|"throws plain Error"| D{"Transient retries\nremaining?"}
    D -->|"yes"| A
    D -->|"no, budget exhausted"| E["classification: environment-failure\n(no second baseline attempt)"]
    C --> F["Provision a SECOND, unpatched\nworktree from the same HEAD"]
    F -->|"baseline build/start succeeds"| G["classification: content-failure\n('attributable to the patch')"]
    F -->|"baseline build/start also fails"| H["classification: environment-failure\n('not attributable to the patch')"]
    G --> I["VerificationOutcome: content-result,\npassed=false, failureCategory=\noriginal-issue-persists\n(routes through ordinary REPAIRING retry)"]
    H --> J["VerificationOutcome: environment-error\n(routes straight to FAILED_ISSUE,\nno RepairAttemptContext, no retry)"]
    E --> J
```

When `classification.classification === 'environment-failure'`, `verifyPatch` returns
`{ kind: 'environment-error', detail, retriesAttempted }` and the orchestrator routes
directly to `FAILED_ISSUE` via the `ENVIRONMENT_ERROR` event — see
[11-state-machine.md](11-state-machine.md)'s state diagram, which draws this exact
edge with the annotation "no retry, no `RepairAttemptContext`." When it's
`content-failure`, `verifyPatch` still returns a genuine, if maximally severe,
`content-result`: `passed: false`, `failureCategory: 'original-issue-persists'`, and
both `perObservationResults` and `regressionCheckResults` empty, because no detector
ever ran — there was nothing running to observe. `beforeScreenshot` and
`afterScreenshot` both fall back to the same baseline capture (via `pickCapture`),
since no post-patch capture exists. This result flows through the ordinary
`REPAIRING` retry path exactly like any other failed content check, because a patch
that doesn't even apply or build is, definitionally, a bad patch.

## Regression checking: three modules, one boundary each

The task of "did the patched instance still have the original problem, and did it
introduce anything new" is deliberately split across three modules with distinct,
non-overlapping responsibilities. It is easy to conflate these, so the exact boundary
matters:

- **`reRunDetectors.ts`** — the only module that touches the network or a browser
  during evaluation. Given an already-confirmed-running `baseUrl` and the group's
  observation points, it captures screenshots/geometry and runs the **entire**
  detector registry against each capture. It produces raw, uncompared data — it has
  no notion of "regression" at all.
- **`compareAgainstBaseline.ts`** — pure, synchronous comparison logic, no I/O. Given
  `reRunDetectors`'s raw per-detector results and the already-computed baseline
  `DetectedIssue[]`, it decides which of the non-primary detector firings are
  genuinely new versus pre-existing.
- **`baselineComparison.ts`** — an entirely different kind of "baseline" comparison,
  confusingly similarly named but operating one layer down: it compares a *build/start
  attempt* (did the server even boot) rather than a *content result* (did a detector
  fire). It lives in `environment/`, not `evaluation/`, and never sees a
  `DetectedIssue` at all.

It's worth being precise about this because the names alone don't disambiguate them:
`baselineComparison.ts` classifies whether a provisioning *failure* is the patch's
fault; `compareAgainstBaseline.ts` classifies whether a provisioning *success*'s
detector firings are the patch's fault. They answer structurally similar questions
("is this attributable to the patch, or was it already true regardless of the
patch?") at two completely different layers of the system, and the engine keeps them
in separate files specifically so neither one's logic has to reason about the other's
concerns.

### `reRunDetectors.ts`: capture and detect, bounded to the group's own points

```ts
export interface ReRunDetectorsResult {
  perObservationResults: DetectorObservationResult[];   // primary detector, per point
  rawRegressionResults: RawRegressionPoint[];            // every OTHER detector, per point
  captures: RunCapture[];                                // fresh post-patch captures
}
```

`expandObservationPoints(observationSummary)` expands `affectedRoutes ×
affectedViewports` into their cross product — deliberately inclusive rather than
exact, since checking a few extra combinations is always-correct extra work and never
a wrong verdict, and for every currently-implemented detector the cross product
happens to exactly equal the group's real recorded observation set.

`reRunDetectors(baseUrl, group, primaryDetectorType)` launches **one** headless
browser for the entire call (not one per point), captures every point via the
Screenshot engine's own existing `captureRouteViewport` function, and for each
capture runs every registered detector exactly once:

```ts
const firedTypes = new Set(
  detectorRegistry.flatMap((detector) => detector.detect(capture)).map((issue) => issue.type),
);
```

The primary detector's result becomes one entry in `perObservationResults`; every
other detector's result becomes one entry in `rawRegressionResults`. Both are derived
from the same `firedTypes` set — no detector is ever invoked twice for the same
capture. This is the literal implementation of "bounded regression check": bounded to
(a) only this group's own recorded observation points, never a whole-app scan, and
(b) the fixed, already-registered set of detector types, never open-ended detection.

### `compareAgainstBaseline.ts`: `isNewRegression`, precisely

```ts
export function compareAgainstBaseline(
  rawRegressionResults: RawRegressionPoint[],
  baselineIssues: DetectedIssue[],
): RegressionCheckResult[] {
  return rawRegressionResults.map((raw) => {
    const existedInBaseline = baselineIssues.some(
      (issue) => issue.route === raw.route && issue.viewport === raw.viewport && issue.type === raw.detectorType,
    );
    return {
      route: raw.route,
      viewport: raw.viewport,
      detectorType: raw.detectorType,
      issuePresent: raw.issuePresent,
      isNewRegression: raw.issuePresent && !existedInBaseline,
    };
  });
}
```

The `baselineIssues` here are not re-derived, re-fetched, or re-detected — they are
the exact `DetectedIssue[]` already computed once, earlier in the *same run*, during
`CAPTURING_BASELINE`/`DETECTING` (see [09-pipeline.md](09-pipeline.md)), threaded all
the way through Planning, Repair, and Review as `baselineIssues` parameters into
`verifyPatch`. This is precisely what makes `isNewRegression` safe: a condition that
already existed in the app before this patch touched anything must never be
misreported as something *this* patch caused. The match is a three-key composite —
`route`, `viewport`, and `type` together — matching on any one or two of those keys
alone is explicitly wrong, and `compareAgainstBaseline.test.ts` proves it directly by
constructing a baseline issue that matches on type and route but not viewport, and
asserting it still counts as a new regression. The `raw.issuePresent &&` guard is
equally deliberate — a non-firing point is never flagged as a regression regardless
of what the baseline contains, since "isNewRegression" only has meaning for a
detector that actually fired.

## Why the primary detector re-run is authoritative and everything else is bounded

The type-matching detector — the one that originally found the defect this group was
formed around — is the sole determinant of `originalIssuePersists`
(`perObservationResults.some((o) => o.issuePresent)`). Every other registered
detector only ever contributes to `newRegressionIntroduced`. This split exists
because the two questions have fundamentally different scopes: "did the fix work" is
a question this specific group's own detector is uniquely positioned to answer with
certainty, since it's the exact tool that classified the original defect. "Did the
fix break something else" has no natural scope limit in principle — but Verification
deliberately does not attempt an unbounded whole-app re-scan to answer it. It checks
only the same observation points this group already touches, with only the detectors
that already exist. A hypothetical defect introduced somewhere the group never
observed is out of scope by design — that would be a different group's concern,
formed (if at all) by the next full pipeline run's own `DETECTING` stage, not by this
verification call reaching outside its own group's boundary.

## Why `pixelDiffScore` is supplementary, never authoritative

`VerificationResult.pixelDiffScore?: number` exists in the shared type contract (see
[12-types.md](12-types.md)) but this engine never populates it — locked in by an
explicit test assertion in `index.test.ts` that it is `undefined` on every real,
passing verification. The shared type's own comment states the rationale directly:

> "Supplementary evidence only — never authoritative, never determines `passed`. A
> detector-based verdict is precise and explainable; a generic pixel threshold isn't,
> now that Detection's detectors exist as real, reusable, deterministic tools."

This is not merely "we haven't gotten around to computing it." A pixel-diff score is
a fuzzy, threshold-dependent signal that can't distinguish *why* two renders differ —
a font-rendering variance, a legitimate visual improvement, and a genuine regression
all move the same number in the same direction. A detector firing or not firing is a
binary, explainable fact tied to the exact geometric rule that flagged the original
defect. Once real detectors exist and can be re-run against a real running instance,
a pixel threshold has nothing left to add that the detector-based verdict doesn't
already provide more precisely — so the field stays in the shared contract (for a
future consumer that might still find some supplementary use for it) but this engine
declines to compute it.

## `VerificationOutcome` and the two test-only injection hooks

```ts
export type VerificationOutcome =
  | { kind: 'content-result'; result: VerificationResult }
  | { kind: 'environment-error'; detail: string; retriesAttempted: number };
```

This is the type the entire engine exists to produce, and its two-armed shape is what
lets the orchestrator branch cleanly without ever conflating "the patch is bad" with
"CI infrastructure is bad." A bare `VerificationResult` would have forced a
`passed: false` environment failure to look structurally identical to a genuine
content failure — exactly the ambiguity `RunSummary`'s four separate `*Ids` fields
(see [12-types.md](12-types.md)) exist to prevent at the summary level, enforced here
at the source.

```ts
export interface VerifyPatchOptions {
  forceFail?: boolean;
  forceEnvironmentError?: boolean;
}
```

Both are read only by the Vitest suite, via `RunPipelineOptions.testOnlyFailure` —
the CLI never sets either. They exist for structurally different reasons:

- **`forceFail`** deterministically exercises the `VERIFYING → RETRY → FAILED_ISSUE`
  path (mirroring `reviewer.ts`'s `ReviewerStubOptions.forceReject` from Milestone
  8). The critical property, stated directly in the source comment: "the real
  provisioning + re-detection still runs in full, the forced failure is layered on
  top of the real result rather than bypassing the check entirely, so the resulting
  `VerificationResult` stays structurally reasoned." Concretely, `verifyPatch` still
  provisions a real worktree, boots a real server, and calls `reRunDetectors` — only
  the final `passed`/`failureCategory`/`explanation` verdict gets overridden, after
  the real `perObservationResults` and `regressionCheckResults` have already been
  computed and are still present on the returned result. `index.test.ts` proves this
  directly: even with `forceFail: true`, `perObservationResults.length` equals the
  group's real `observationCount` — "real observation results are present, not an
  empty stand-in, proving the check wasn't bypassed." `forceFail` never applies to an
  environment-error outcome, since forcing a content check to fail presupposes a
  content check actually ran.
- **`forceEnvironmentError`** is different in kind. There is no safe, fast,
  deterministic way to make a real git-worktree/dev-server sequence genuinely fail on
  demand, so this short-circuits **before any real provisioning is attempted at
  all** — the one and only place in the engine that skips real work rather than
  layering a forced result on top of it. It exists purely so the orchestrator's
  `ENVIRONMENT_ERROR` routing can be exercised deterministically in tests; the real
  classification logic is proven separately and for real, via
  `provisionEnvironment.test.ts` and `baselineComparison.test.ts`'s own integration
  tests against the actual repository.

## Error handling and edge cases

- A patch whose diff fails `git apply` is a `BuildStartFailure`, never a transient
  retry — a malformed diff will fail identically on every attempt, so retrying it is
  pointless; it is routed straight to classification, where a clean baseline
  trivially succeeds (nothing to apply) and the outcome is correctly `content-failure`.
- A server process that exits before ever becoming reachable throws
  `BuildStartFailure` immediately, using the buffered exit code/signal and the last
  1000 characters of stderr — the readiness loop doesn't wait out its own 30-second
  timeout once it already knows the process is dead.
- A worktree operation or port allocation that throws a plain `Error` is treated as
  transient and retried up to `MAX_TRANSIENT_RETRIES`, with every failed attempt torn
  down (worktree removed, any spawned process killed) before the next attempt begins,
  so failed attempts never leak resources into a subsequent retry.
- Whatever the final outcome of a *successful* `provisionEnvironment` call, `index.ts`
  wraps the evaluation phase in `try { ... } finally { await provisioning.cleanup(); }`
  — cleanup runs whether `reRunDetectors`/`compareAgainstBaseline` succeed, throw, or
  the function returns early, so a provisioned environment is never left running past
  the call that created it.
- `teardown` itself never throws even when its own filesystem removal repeatedly
  fails — it logs a warning after exhausting all 10 retry attempts rather than
  propagating an error, because a stubborn worktree, while worth knowing about, isn't
  itself a reason to fail the verification call that already completed.

## How it's tested

- **`index.test.ts`** — a real integration fixture (`captureBaseline` →
  `detectIssues` → `locateAll` → `planRepairs` → `proposePatch`) drives the whole
  engine end to end. Cases: `forceEnvironmentError` short-circuits with zero real
  provisioning attempted; `forceFail` still runs the real provisioning + detection
  pipeline and only overrides the final verdict (proved via a non-empty
  `perObservationResults` matching `observationCount`); a real, valid patch passes
  with correct per-observation coverage and `pixelDiffScore` left `undefined`.
- **`provisionEnvironment.test.ts`** — provisions a genuinely running, reachable,
  patched instance for a real valid patch (asserted via a real `fetch` against
  `result.baseUrl`), with cleanup always run in a `finally` (the test comment notes
  this explicitly: "an assertion failure above must not leak the worktree/server");
  and a deliberately malformed diff proves the `git apply` failure routes to
  `content-failure`, not `environment-failure`.
- **`baselineComparison.test.ts`** — the pure `classifyFromBaselineOutcome` function
  tested directly for both branches (baseline succeeds → content-failure attributable
  to the patch; baseline also fails → environment-failure not attributable), plus a
  real integration test of `classifyBuildFailure` against this repository's actual
  `HEAD` (always buildable, since a clean worktree with no patch has nothing to fail
  on) — proving the real worktree+server+smoke-check sequence runs, not just the pure
  decision function.
- **`compareAgainstBaseline.test.ts`** — pure-function cases: a matching baseline
  issue suppresses a regression flag; an empty baseline lets a firing detector flag
  as new; a non-firing point is never flagged regardless of baseline content; the
  three-key composite match (route + viewport + type together) is required, proved by
  a baseline entry matching on type/route but not viewport still yielding a new
  regression; and a mix of pre-existing and genuinely new regressions across multiple
  points are each classified independently and correctly.
- **`reRunDetectors.test.ts`** — `expandObservationPoints` tested for the full cross
  product, the single-route/single-viewport trivial case, and the empty-axis
  zero-points case; a real integration test against the already-running baseline
  Playground (reused rather than freshly provisioned, to keep the test fast while
  still exercising real capture and the real detector registry) confirms the primary
  detector correctly reports the known baseline defect while every other detector's
  results land in `rawRegressionResults`, never `perObservationResults`.
- **`ports.test.ts`** — three concurrent `allocateVerificationPort()` calls always
  yield three distinct, valid ports; `verificationBaseUrl` formats correctly.

## Performance and cost

The happy path costs, per group, per verification attempt: one `git worktree add`
plus two junction-link operations (cheap — no real `npm install`), one dev-server
boot (bounded by the 30-second readiness timeout, typically much faster), one
headless-Chromium launch reused across every observation point in that call (not
relaunched per point), and a guaranteed teardown pass. The unhappy path — a genuine
`BuildStartFailure` — roughly doubles the cost, since `classifyBuildFailure` performs
a second, complete worktree+server+smoke-check cycle; this only ever happens when the
patched attempt has already failed, so the common case never pays for it.

There is **no caching or reuse of a provisioned environment across `IssueGroup`s**
within the same run. Every call to `verifyPatch` provisions its own fresh worktree,
its own fresh server, on its own fresh port, and tears everything down before
returning — nothing is pooled or shared between groups. This is a deliberate
isolation choice: a stale worktree from one group's verification could never leak
into another group's verdict. The choice is affordable specifically because the
single most expensive step a real provisioning cycle would otherwise pay — dependency
installation — is avoided entirely via the `node_modules` junction-link, which is
what keeps each group's incremental cost "moderate" (a worktree checkout, a dev-server
boot, a handful of headless page loads) rather than prohibitive at the scale of a
multi-group run.

## Why real provisioning over static or pixel-diff-only checking

This engine is the clearest single example in the entire codebase of Value 5 from
[13-engineering-philosophy.md](13-engineering-philosophy.md): real verification over
reasoned verification. The alternative designs were available and explicitly
rejected. A static check could have reasoned about the diff's text — does it touch
the right file, does it look syntactically plausible — but that is exactly what the
Reviewer already does, and the Reviewer deliberately stops short of claiming the
patch *works*, because nothing about reading a diff's text can prove a component
actually renders correctly once applied. A pixel-diff check could have compared
before/after screenshots by similarity threshold — but a generic pixel threshold
cannot explain *why* two renders differ, cannot distinguish a benign rendering
variance from a genuine regression, and cannot say with certainty that the *specific*
defect this group was formed around is actually gone. Real provisioning sidesteps
both limitations by reusing the same deterministic, geometry-based detectors that
found the defect in the first place, pointed at a genuinely running patched instance.
The verdict this produces is precise (a detector either fires or it doesn't) and
explainable (the exact rule that fired is named), which is the entire reason the
engine's own header comment calls a pixel threshold's alternative signal
categorically weaker, not just less convenient.

## What would break it

- **Flaky `npm`/dev-server startup.** Mitigated by `MAX_TRANSIENT_RETRIES` at the
  provisioning layer and the smoke-check's own internal 3-attempt retry, but a
  persistently flaky environment degrades every affected group all the way to
  `environment-error` (`FAILED_ISSUE`) rather than ever reaching a content verdict —
  correctly so, since a content verdict computed on unreliable infrastructure
  wouldn't be trustworthy either.
- **Port exhaustion.** If the OS genuinely runs out of ephemeral ports,
  `allocateVerificationPort` rejects; this is treated as transient, retried up to the
  budget, then classified `environment-failure`.
- **Slow CI / a cold dev-server's first request.** The 30-second `READY_TIMEOUT_MS`
  and the Playwright navigation's 15-second timeout are fixed budgets. A sufficiently
  slow CI runner could exceed them and produce a false `BuildStartFailure` — but
  because the baseline-comparison attempt runs under the identical slow CI
  conditions, it would also fail, correctly downgrading the outcome to
  `environment-error` rather than wrongly blaming the patch. This is precisely the
  failure mode the baseline-comparison design exists to defend against.
- **A repository whose dev server genuinely takes too long to boot**, independent of
  CI load, would hit the same fixed timeouts and would need `READY_TIMEOUT_MS` raised
  — there is no adaptive backoff based on observed boot time.
- **Concurrent verification runs sharing a machine.** Addressed by
  per-attempt ephemeral port allocation and per-attempt worktree isolation
  (`mkdtempSync`) — this is a documented design evolution away from the earlier fixed
  port 5174, driven by an actually-observed Vitest parallel-test collision.
- **Windows-specific path/junction issues.** Worked around by keeping worktrees
  inside the repo tree rather than the OS temp directory, and by using directory
  junctions for `node_modules` rather than symlinks or a real install.
- **Windows file-handle release lag after `taskkill`.** Worked around by `teardown`'s
  10-attempt, 500ms-delay retry loop on the unconditional filesystem removal pass.

## See also

- [05-complete-architecture.md](05-complete-architecture.md)
- [08-data-flow.md](08-data-flow.md)
- [09-pipeline.md](09-pipeline.md)
- [11-state-machine.md](11-state-machine.md)
- [12-types.md](12-types.md)
- [13-engineering-philosophy.md](13-engineering-philosophy.md)
- [18-repair-engine.md](18-repair-engine.md)
- [19-reviewer-engine.md](19-reviewer-engine.md)
- [21-github-engine.md](21-github-engine.md)
- [31-testing.md](31-testing.md)
- [33-performance.md](33-performance.md)
- [34-limitations.md](34-limitations.md)
