# 11 — The State Machine

## Every state

`RunState` (`core/src/types/index.ts`) is a closed union of exactly 13 states:

```ts
export type RunState =
  | 'INITIALIZING'
  | 'CAPTURING_BASELINE'
  | 'DETECTING'
  | 'PLANNING'
  | 'LOCATING'
  | 'REPAIRING'
  | 'REVIEWING'
  | 'VERIFYING'
  | 'VERIFIED'
  | 'FAILED_ISSUE'
  | 'PR_GENERATION'
  | 'COMPLETE'
  | 'ERROR';
```

Two of these — `VERIFIED` and `FAILED_ISSUE` — are **per-group** terminal states reached
inside the per-group loop, not run-level terminal states; the run itself always
continues on to `PR_GENERATION` regardless of how many groups ended in either. Only
`COMPLETE` and `ERROR` are true run-level terminal states.

## The full state diagram

```mermaid
stateDiagram-v2
    [*] --> INITIALIZING
    INITIALIZING --> CAPTURING_BASELINE : RUN_START
    CAPTURING_BASELINE --> DETECTING : CAPTURE_COMPLETE
    DETECTING --> LOCATING : DETECTION_COMPLETE
    LOCATING --> PLANNING : LOCATING_COMPLETE
    LOCATING --> FAILED_ISSUE : LOCATION_UNRESOLVED (per issue, independent)

    PLANNING --> PLANNING : PLAN_COMPLETE (self, logs the plan)

    state "Per-group loop (independent per IssueGroup)" as PerGroup {
        PLANNING --> REPAIRING : GROUP_START
        REPAIRING --> REVIEWING : PATCH_PROPOSED
        REPAIRING --> FAILED_ISSUE : NO_STRATEGY_MATCHED
        REVIEWING --> REPAIRING : RETRY (review-rejected, retries < 2)
        REVIEWING --> FAILED_ISSUE : RETRIES_EXHAUSTED (review-rejected)
        REVIEWING --> VERIFYING : REVIEW_APPROVED
        VERIFYING --> VERIFIED : VERIFICATION_PASSED
        VERIFYING --> REPAIRING : RETRY (verification-failed, retries < 2)
        VERIFYING --> FAILED_ISSUE : RETRIES_EXHAUSTED (verification-failed)
        VERIFYING --> FAILED_ISSUE : ENVIRONMENT_ERROR (no retry, no RepairAttemptContext)
    }

    VERIFIED --> PR_GENERATION : ALL_GROUPS_PROCESSED
    FAILED_ISSUE --> PR_GENERATION : ALL_GROUPS_PROCESSED

    PR_GENERATION --> COMPLETE : PR_GENERATION_COMPLETE

    INITIALIZING --> ERROR : UNEXPECTED_ERROR
    CAPTURING_BASELINE --> ERROR : UNEXPECTED_ERROR
    DETECTING --> ERROR : UNEXPECTED_ERROR
    LOCATING --> ERROR : UNEXPECTED_ERROR
    PLANNING --> ERROR : UNEXPECTED_ERROR
    REPAIRING --> ERROR : UNEXPECTED_ERROR
    REVIEWING --> ERROR : UNEXPECTED_ERROR
    VERIFYING --> ERROR : UNEXPECTED_ERROR
    PR_GENERATION --> ERROR : UNEXPECTED_ERROR

    COMPLETE --> [*]
    ERROR --> [*]
```

(The `UNEXPECTED_ERROR` edges from every state are drawn explicitly to make clear this
is a real, reachable path from anywhere — the outer `try/catch` in `runPipeline` covers
the entire function body, not just specific stages.)

## Reading the diagram: three distinct kinds of edges

**1. Linear, run-level edges** (`INITIALIZING → ... → PLANNING`, then
`PR_GENERATION → COMPLETE`): each fires exactly once per run, in this exact order,
regardless of how many issues or groups exist.

**2. The `LOCATING → FAILED_ISSUE` side-edge**: fires zero or more times, once per issue
that couldn't be resolved to a source location — entirely independent of the per-group
loop below it, since an unresolved issue never becomes part of any group at all.

**3. The per-group loop edges**: this entire sub-region of the diagram executes once,
completely independently, **for every group in `plan.repairOrder`**, sequentially (not
concurrently — see [10-orchestrator.md](10-orchestrator.md)'s notes on why a plain
function rather than concurrent execution). A five-group run walks this sub-diagram five
separate times, each with its own retry counter starting at zero.

## The four distinct ways a group can end at `FAILED_ISSUE`

This is worth stating as its own list because the state diagram alone doesn't make the
distinction visually obvious, and the codebase treats these as categorically different
outcomes (see `RunSummary`'s four separate ID-list fields in
[12-types.md](12-types.md)):

| Outcome | Edge | Meaning | Retry attempted? |
|---|---|---|---|
| Unresolved | `LOCATING → FAILED_ISSUE` | Never even became a group — Code Intelligence couldn't find its source location | N/A — never enters the loop |
| No strategy | `REPAIRING → FAILED_ISSUE` | No registered repair strategy matches this defect's structural shape (or none remains, excluding the one already tried) | No — this fails before any patch exists |
| Retries exhausted | `REVIEWING/VERIFYING → FAILED_ISSUE` | A strategy *did* produce a patch, but it was rejected/failed on every attempt up to the retry limit | Yes — up to 2 retries |
| Environment error | `VERIFYING → FAILED_ISSUE` | Verification's own infrastructure (a clean baseline build/start) failed, so nothing here is attributable to the patch | No — routes out before touching the retry mechanism at all |

## Why the state machine is a directed graph over typed events, not just typed states

Every transition is logged with both a `RunState` pair **and** a named `event` string
(`RUN_START`, `CAPTURE_COMPLETE`, `RETRY`, `NO_STRATEGY_MATCHED`, ...) plus an arbitrary
`payload`. Two different transitions can share the same `(fromState, toState)` pair —
`REVIEWING → REPAIRING` and `VERIFYING → REPAIRING` are both `RETRY` events but mean
different things (`reason: 'review-rejected'` vs. `reason: 'verification-failed'`), and
`VERIFYING → FAILED_ISSUE` covers three genuinely different events
(`RETRIES_EXHAUSTED`, `ENVIRONMENT_ERROR`, and indirectly `NO_STRATEGY_MATCHED` if a
retry's replacement strategy itself doesn't exist). The event name and payload, not just
the state pair, are what make the transition log a complete, unambiguous audit trail —
this is why `TransitionLogEntry` carries both, and why the Engineering Timeline UI
component (see [23-ui-architecture.md](23-ui-architecture.md)) renders the event name
prominently rather than just the state pair.

## A concrete worked example

Given the real Playground fixture (see
[`environment-contract.md`](environment-contract.md)), a real run produces exactly 3
groups (missing-image, text-overflow, horizontal-overflow), and the per-group loop
executes 3 times. In the healthy case (every strategy matches, every review approves on
the first attempt, every verification passes on the first attempt), the full transition
sequence is:

```
INITIALIZING → CAPTURING_BASELINE → DETECTING → LOCATING → PLANNING
  → REPAIRING → REVIEWING → VERIFYING → VERIFIED         (group 1)
  → REPAIRING → REVIEWING → VERIFYING → VERIFIED         (group 2)
  → REPAIRING → REVIEWING → VERIFYING → VERIFIED         (group 3)
  → PR_GENERATION → COMPLETE
```

18 transitions total for a healthy 3-group run with zero retries — this exact count and
sequence is what `core/tests/orchestrator/stateMachine.test.ts`'s happy-path test
asserts against the real Playground (see [31-testing.md](31-testing.md)).

## Where to look when something goes wrong

Every run's complete transition history is available in two equivalent places: the
run's own log file (`core/logs/run-<timestamp>.log`, one JSON line per transition), and
— for a web-triggered run — the persisted `RunRecord.transitions` array
(`web/data/runs/<runId>.json`), which is the exact same data, just also saved alongside
the web layer's own run metadata. Debugging a stuck or unexpected outcome should always
start by reading this transition log in order — it is a complete, faithful record of
every decision the orchestrator made, including every retry and every reason a group
ended up at `FAILED_ISSUE`.
