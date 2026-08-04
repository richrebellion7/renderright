# 33 — Performance

## Where the real time in a run actually goes

A full analysis run's wall-clock time is dominated by real I/O and real process
provisioning, not by any deterministic computation — every CPU-bound step (AST parsing,
diff generation, grouping) is fast in absolute terms; every slow step involves a real
browser, a real subprocess, or a real network call.

| Stage | Real cost driver | Approximate scale |
|---|---|---|
| Screenshot capture | Real headless Chromium launch, page navigation, `networkidle` wait, per route × viewport | Seconds per capture point |
| Detection | Pure in-memory geometry comparison | Effectively instant |
| Code Intelligence | One TS Compiler API parse of the project, cached per process | Milliseconds after the first parse |
| Planning | Set/map operations over already-computed data | Effectively instant |
| Repair | One disk read + one AST parse per strategy call | Milliseconds |
| Reviewer | Pure synchronous checks, no I/O | Effectively instant |
| **Verification** | Real `git worktree add`, dev-server boot, headless capture, real re-detection | **The single most expensive stage per group** — seconds to tens of seconds |
| GitHub | Real git operations + one REST call | Seconds |
| Design Review | 5 sequential (never parallelized) real AI provider calls, each carrying the full screenshot set | Seconds to tens of seconds, billed |

## Verification is the dominant per-group cost, and why that cost is accepted

Verification's own chapter ([20-verification-engine.md](20-verification-engine.md))
details the exact provisioning lifecycle: a real `git worktree add`, a `node_modules`
junction-link (explicitly avoiding a real `npm install` per group — the single most
expensive step a naive implementation would otherwise pay), a real dev-server boot
bounded by a 30-second readiness timeout, one headless-Chromium launch reused across
every observation point in that call, and a guaranteed teardown. There is **no caching
or reuse of a provisioned environment across groups within the same run** — every group
gets its own fresh worktree, server, and port, entirely isolated from every other
group's verification. This is a deliberate correctness-over-speed trade-off: a stale
worktree from one group's verification could never leak into another group's verdict.
The unhappy path (a genuine build/start failure) roughly doubles this cost, since a
second, clean-baseline provisioning cycle runs to classify whether the failure is
attributable to the patch — but this only happens when the patched attempt has already
failed, so the common, healthy path never pays for it.

## Design Review's cost is real, billed, and never cached

Every Design Review run makes five real, sequential provider API calls (never batched or
parallelized — this is what makes the five separate `started`/`completed` progress
events genuine rather than one call artificially sliced into five), each carrying the
full set of desktop screenshots as image input. An Implement action adds one more,
larger call (`maxTokens: 4096` versus the category calls' `1024`). Every one of these is
a genuine, billed API call against whichever provider the user configured (see
[26-byok.md](26-byok.md)) — there is no caching and no mocked "free" path in production
use. See [22-design-review-ai.md](22-design-review-ai.md).

## The web layer's own performance characteristics

- **`runStore.ts`'s `saveRun` is a full, synchronous file overwrite** on every call, not
  an incremental append — the entire `RunRecord`, including its full `transitions`
  array, is re-serialized and rewritten each time. For a long, retry-heavy run this can
  mean rewriting a growing JSON payload repeatedly over the run's lifetime. See
  [29-storage.md](29-storage.md).
- **The in-process live-run registry (`runRegistry.ts`) grows unboundedly** — `forgetRun`
  is exported but never called, so every run ever started leaves its full transition
  history resident in process memory for the life of the server. Not a per-request
  performance problem, but a long-running-process memory-growth characteristic worth
  monitoring on a public deployment. See [29-storage.md](29-storage.md).
- **SSE completion is polled, not pushed** — each subscriber runs its own 250ms
  `setInterval` checking whether a run is done, rather than the run's completion
  directly notifying subscribers. New *transitions* are pushed synchronously and
  immediately; only the final "done" signal has up to a 250ms delay.

## What's deliberately NOT optimized, and why that's fine

No response caching, no CDN-fronted screenshot serving, no database query optimization
(there's no database), no connection pooling. None of these matter at the tool's actual
intended scale — a single self-hosted instance or a small-team hosted demo — and adding
them preemptively would be exactly the kind of "designing for hypothetical future
requirements" [13-engineering-philosophy.md](13-engineering-philosophy.md) explicitly
argues against.

## See also

[08-data-flow.md](08-data-flow.md), [20-verification-engine.md](20-verification-engine.md),
[22-design-review-ai.md](22-design-review-ai.md), [29-storage.md](29-storage.md),
[34-limitations.md](34-limitations.md)
