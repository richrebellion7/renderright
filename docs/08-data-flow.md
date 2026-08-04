# 08 — Data Flow

This chapter traces how data physically moves through RenderRight, from a browser click
to a live-streamed result. [09-pipeline.md](09-pipeline.md) covers the same territory at
finer grain, function by function; this chapter is the map before that deep dive.

## End-to-end sequence: clicking "Analyze" to seeing live progress

```mermaid
sequenceDiagram
    actor Dev as Developer
    participant Browser
    participant API as POST /api/analyze
    participant Pipeline as web/lib/pipeline.ts
    participant Registry as runRegistry.ts<br/>(in-process)
    participant Store as runStore.ts<br/>(JSON file)
    participant Core as core: runPipeline()
    participant SSE as GET /api/analyze/[runId]/stream

    Dev->>Browser: clicks "Analyze"
    Browser->>API: POST { source, repositoryPath|githubOwner, targetUrl, ... }
    API->>Pipeline: startAnalysis(input, githubAccessToken)
    Pipeline->>Registry: registerRun(runId)
    Pipeline->>Store: save initial RunRecord (status: 'running')
    Pipeline-->>API: { runId }  (returns immediately, does not await the run)
    API-->>Browser: 200 { runId }
    Browser->>Browser: router.push(/analyze/[runId])

    par pipeline actually runs (fire-and-forget from startAnalysis)
        Pipeline->>Core: runPipeline({ onTransition, captureOptions, ... })
        loop every state transition
            Core-->>Pipeline: onTransition(entry)
            Pipeline->>Registry: recordTransition(runId, entry)
            Registry-->>SSE: notify subscribers
        end
        Core-->>Pipeline: RunResult (finalState, summary, verifiedRepairs)
        Pipeline->>Store: save final RunRecord
        Pipeline->>Registry: markRunDone(runId)
    and browser watches live
        Browser->>SSE: EventSource(/api/analyze/[runId]/stream)
        SSE->>Registry: subscribe(runId)
        loop live transitions
            Registry-->>SSE: transition entry
            SSE-->>Browser: SSE event
            Browser->>Browser: EngineeringTimeline re-renders
        end
        Registry-->>SSE: run done
        SSE-->>Browser: close stream
        Browser->>Browser: navigate to results view
    end
```

The critical structural fact this diagram makes visible: **the request that starts a run
and the request that streams it are two separate HTTP requests, coordinated only through
an in-process registry (`runRegistry.ts`)** — there is no database row, no message
queue, no external pub/sub. This is why RenderRight must run as a single, always-on
process (see [05-complete-architecture.md](05-complete-architecture.md) and
[30-deployment.md](30-deployment.md)): if the starting request and the streaming request
ever landed on two different server instances, the streaming request would be
subscribing to a registry that never received the run.

## Data shape transformations through the pipeline

```mermaid
flowchart LR
    A["RunCapture[]<br/>(screenshots + geometry)"] --> B["DetectedIssue[]<br/>(one per observation)"]
    B --> C["LocationResolutionResult[]<br/>(resolved | unresolved, per issue)"]
    C --> D["RepairPlan<br/>{ groups: IssueGroup[],<br/>repairOrder, conflicts, rationale }"]
    D -->|"per group, in repairOrder"| E["ProposedPatch"]
    E --> F["ReviewResult"]
    F -->|"approved"| G["VerificationResult"]
    G -->|"passed"| H["VerifiedRepair<br/>{ group, patch, review, verification }"]
    H --> I["GitHubOutcome<br/>(pull-request | issue | no-artifact)"]
```

Every arrow above is a real, typed function boundary — the exact types are documented
field-by-field in [12-types.md](12-types.md), and the exact function at each arrow is
documented in [09-pipeline.md](09-pipeline.md). No data silently changes shape between
engines; every transformation is an explicit, named function call the orchestrator
makes.

## Where AI enters the data flow (and where it deliberately doesn't)

```mermaid
flowchart TB
    Captures["RunCapture[]<br/>(same captures as the deterministic pipeline)"]
    Captures -->|"explicit user action,<br/>independent of pipeline completion"| DesignReview["Design Review engine"]
    DesignReview --> Recs["DesignRecommendation[]"]
    Recs -->|"user picks one,<br/>clicks Implement"| Implement["implement.ts<br/>(reuses Repair's worktree machinery)"]
    Implement --> PatchAI["ProposedPatch<br/>(strategy: 'ai-generated' path,<br/>see 22-design-review-ai.md)"]
    PatchAI -->|"user confirms"| PR["Real PR, same GitHub engine"]
```

Design Review consumes the *same* `RunCapture[]` the deterministic pipeline already
produced (no separate screenshot pass), but everything downstream of that point is a
parallel, separately-triggered path — it never merges back into `DetectedIssue`,
`IssueGroup`, or any deterministic-pipeline type. See
[13-engineering-philosophy.md](13-engineering-philosophy.md) for why this separation is
treated as load-bearing, not incidental.

## Persistence: what's written where, and when

| Data | Written by | Location | When |
|---|---|---|---|
| Run record (status, transitions, summary, verified repairs) | `web/lib/runStore.ts` | `web/data/runs/<runId>.json` | On run start (initial), on every transition (live update), on completion (final) |
| Captured screenshots | `core`'s Screenshot engine | `core/screenshots/*.png` | During `CAPTURING_BASELINE` and again during `VERIFYING` (a distinct filename per port, see [14-screenshot-engine.md](14-screenshot-engine.md)) |
| Transition log (structured JSON lines) | `core`'s `RunLogger` | `core/logs/run-<timestamp>.log` | One line per transition, always — independent of the web layer entirely |
| BYOK AI settings (encrypted) | `web/lib/aiSettings.ts` | `web/data/settings/ai-provider.json` | On Settings page save |

See [29-storage.md](29-storage.md) for the full storage model and its explicit limits.
