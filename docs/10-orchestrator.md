# 10 — The Orchestrator

## What the orchestrator is, precisely

The orchestrator is `core/src/orchestrator/stateMachine.ts` — a single file containing
two exported functions (`runPipeline`, and `processIssueGroup` exported solely for
direct testing) plus their supporting types. It is the **composition root** of the
entire `core` package: the one place that imports more than one engine and calls them in
a specific, meaningful order. [09-pipeline.md](09-pipeline.md) is the narrative trace of
what it does; this chapter is about its design as a piece of software — its
responsibilities, its API surface, and the engineering discipline it enforces.

## Why a single function, not a class or a framework

`runPipeline` is a plain async function, not an instance of some `PipelineOrchestrator`
class, not built on a general-purpose state-machine library. This is a real, considered
choice visible in the code's own shape: the state machine has exactly one entrypoint,
exactly one exit (always `COMPLETE` or `ERROR`), and no persistent object identity
between runs — every call to `runPipeline()` is a fresh, independent execution with its
own `RunLogger`. A stateful class or a workflow-engine abstraction would have added
machinery to manage exactly the kind of long-lived, resumable, multi-instance state this
system deliberately doesn't have: one run, one function call, one result.

## The orchestrator's actual responsibilities

1. **Sequencing.** Deciding what happens after what — `CAPTURING_BASELINE` before
   `DETECTING`, `LOCATING` before `PLANNING`, and so on. No engine knows what runs
   before or after it; only the orchestrator does.
2. **State transition logging.** Every meaningful event in a run's life is a
   `transition()` call, which the orchestrator — never an engine — is responsible for
   issuing.
3. **Per-group retry control.** `processIssueGroup`'s `while (true)` loop, the
   `MAX_RETRIES_PER_GROUP = 2` constant, and the decision of which failures are
   retry-eligible (`review-rejected`, `verification-failed`) versus which are not
   (`NO_STRATEGY_MATCHED`, `ENVIRONMENT_ERROR`) all live here, not in any engine. Repair,
   Reviewer, and Verification each answer one question ("is this patch good," "does this
   patch work") — none of them decides whether to retry; that's the orchestrator's job.
4. **Assembling cross-engine objects.** `VerifiedRepair` — `{ group, patch, review,
   verification }` — is constructed by the orchestrator at the exact moment verification
   passes, from objects that already exist in its own local scope. No engine constructs
   a `VerifiedRepair`; it's explicitly the orchestrator's synthesis of four other
   engines' outputs, and this is enforced by the type system (none of the four
   constituent engines import or reference `VerifiedRepair` at all).
5. **Tallying the final summary.** `buildSummary()` (a private helper in the same file)
   turns a `Map<string, GroupOutcome>` accumulated across the per-group loop into the
   public `RunSummary` shape — this bookkeeping is orchestration-level, not any single
   engine's concern.
6. **Guaranteeing termination.** The outer `try/catch` around the whole function body
   guarantees `runPipeline` always resolves to `COMPLETE` or `ERROR`, never rejects,
   never hangs. This is a real guarantee a caller (the CLI, or the web layer) can rely
   on without its own timeout/fallback logic.

## What the orchestrator deliberately does NOT do

- **It never inspects or modifies an engine's internal logic.** It calls exactly one
  exported function per engine (`captureBaseline`, `detectIssues`, `planRepairs`,
  `locateAll`, `proposePatch`, `reviewPatch`, `verifyPatch`, `generateGithubArtifact`)
  and treats each as an opaque, typed black box.
- **It never re-derives data an engine already produced.** `VerifiedRepair`'s
  construction (point 4 above) is assembly, not re-computation — every field is a direct
  reference to an object an engine returned, never recalculated.
- **It has no concept of a "saved run," a browser, or a live UI.** `RunLogger`'s
  subscriber mechanism (`subscribe`/`logTransition` notifying every subscriber) is the
  only hook the web layer uses to build live streaming on top — the orchestrator itself
  has no idea a subscriber might be a web request; it just calls a callback.

## The `RunPipelineOptions` surface — what a caller can influence, and how narrowly

```ts
export interface RunPipelineOptions {
  testOnlyFailure?:
    | { issueGroupId: string; stage: 'reviewer' | 'verification' | 'verification-environment' }
    | { stage: 'locating'; issueType: DetectedIssue['type'] };
  stopBeforeGitHub?: boolean;
  onTransition?: TransitionSubscriber;
  captureOptions?: CaptureBaselineOptions;
  githubConfigOverrides?: GithubConfigOverrides;
}
```

Every one of these five options is **additive** — each was introduced at a specific
point in the project's history to support a real, specific need, without changing
`runPipeline`'s behavior for any caller that doesn't set it:

- **`testOnlyFailure`** — the *only* way to deterministically exercise certain
  failure-path transitions in tests (real AST resolution against the real Playground
  essentially never fails on its own, real reviewer/verification failures are hard to
  force reliably, and there is no safe way to make real `git worktree` provisioning
  genuinely fail for a test). Never set by the CLI or the web layer — production runs
  always leave it `undefined`. Its `'verification-environment'` variant is unusual: it
  never runs real provisioning at all, existing solely to test the orchestrator's own
  `ENVIRONMENT_ERROR` routing logic in isolation from Verification's actual provisioning
  code (which is separately, directly unit-tested in
  [20-verification-engine.md](20-verification-engine.md)).
- **`stopBeforeGitHub`** — a v1-productization addition letting the web layer show
  results before triggering GitHub artifact creation, rather than it happening
  automatically at the end of every run. See [09-pipeline.md](09-pipeline.md) step 1.
- **`onTransition`** — the live-streaming hook the web layer's SSE implementation is
  built on. Purely additive to `RunLogger`'s existing stdout/file logging — nothing about
  existing behavior changes whether or not a subscriber is attached.
- **`captureOptions`** — lets a caller override which base URL and routes the Screenshot
  engine targets, instead of the fixed Playground URL every prior milestone used. This is
  what makes both Local mode (arbitrary local dev server URL) and GitHub mode (arbitrary
  deployed site URL) possible without changing the Screenshot engine itself.
- **`githubConfigOverrides`** — lets a caller supply a resolved OAuth token (and target
  owner/repo derived from a selected repository) instead of relying on static environment
  variables. See [21-github-engine.md](21-github-engine.md) and
  [27-oauth.md](27-oauth.md).

The pattern across all five: **the orchestrator's core control flow never changed to
support the web product** — every capability the web layer needed was added as an
optional, default-inert parameter. This is the single clearest piece of evidence in the
codebase for the "preserve every existing feature, no rewrites" discipline referenced
throughout this project's own history (see
[13-engineering-philosophy.md](13-engineering-philosophy.md)).

## `RunLogger` — the orchestrator's other half

`core/src/orchestrator/runLogger.ts` is a small, focused class: it creates one
timestamped log file per run (`core/logs/run-<ISO-timestamp>.log`), and its single
public mutating method, `logTransition`, does three things every time it's called —
writes a JSON line to `stdout`, appends the same line to the run's log file, and notifies
every registered subscriber with the same structured `TransitionLogEntry`. It has no
knowledge of what a "state machine" is beyond typing its parameters against `RunState`
— it's a generic, reusable structured-event logger the orchestrator happens to use for
exactly one kind of event.

## How to extend the orchestrator correctly

Any new pipeline stage should be added the same way every existing one was: a new engine
with a single exported entrypoint function, imported into `stateMachine.ts`, called at
the correct point in the sequence, with its inputs/outputs added to
`core/src/types/index.ts` first. The orchestrator should never grow business logic that
belongs inside an engine (e.g., a new kind of defect detection), and an engine should
never grow orchestration logic (e.g., deciding whether to retry) — see
[05-complete-architecture.md](05-complete-architecture.md)'s component ownership map for
the full boundary discipline this implies.
