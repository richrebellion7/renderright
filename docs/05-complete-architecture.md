# 05 — Complete Architecture

This chapter is the detailed companion to [04-system-overview.md](04-system-overview.md)
— where that chapter gave the shape of the system, this one gives every boundary,
every dependency direction, and every reason a boundary is drawn where it is.

## Layering: three concentric zones

RenderRight has exactly three architectural zones, and the dependency direction between
them is strict and one-way:

```mermaid
flowchart TB
    subgraph Zone3["Zone 3 — Presentation (web/)"]
        direction TB
        Pages["Pages & Components"]
        Routes["API Routes"]
        Glue["lib/ orchestration glue"]
    end
    subgraph Zone2["Zone 2 — Orchestration (core/src/orchestrator)"]
        SM["State Machine<br/>(stateMachine.ts)"]
        Logger["RunLogger"]
    end
    subgraph Zone1["Zone 1 — Engines (core/src/engines/*)"]
        E1["8 engines,<br/>each independently importable"]
    end
    subgraph Zone0["Zone 0 — Contracts (core/src/types)"]
        T["Shared type definitions"]
    end

    Zone3 --> Zone2
    Zone2 --> Zone1
    Zone1 --> Zone0
    Zone2 --> Zone0
    Zone3 --> Zone0
```

**Zone 0 (contracts) depends on nothing.** `core/src/types/index.ts` imports no engine
and no orchestrator code — it is pure data-shape definitions, the vocabulary every other
zone shares. See [12-types.md](12-types.md).

**Zone 1 (engines) depends only on Zone 0.** Each of the eight engines
(`core/src/engines/*`) is independently importable and testable, and none of them import
each other directly — the state machine is the only thing that calls more than one
engine, and it does so by importing each engine's single public entrypoint function
(`captureBaseline`, `detectIssues`, `planRepairs`, `locateAll`, `proposePatch`,
`reviewPatch`, `verifyPatch`, `generateGithubArtifact`). This is why, for example,
Verification's real `git worktree` provisioning has zero coupling to how GitHub's PR
creation works, or why Repair's strategy registry has zero coupling to how Detection's
detectors work — an engine only ever knows the shared types, never another engine's
internals.

**Zone 2 (orchestration) depends on Zone 1 and Zone 0.** `stateMachine.ts` is the one
file in the whole `core` package that imports from more than one engine — it's the
composition root. See [10-orchestrator.md](10-orchestrator.md) and
[11-state-machine.md](11-state-machine.md).

**Zone 3 (presentation) depends on Zone 2 and Zone 0, and is the only zone allowed to
depend on Next.js/React/browser-specific concerns.** `web/lib/pipeline.ts` calls
`core`'s `runPipeline` directly (as a real npm workspace dependency, `@renderright/core`)
and adds exactly what a web product needs on top: SSE streaming of live transitions
(`onTransition` callback, additive to `RunLogger`'s existing subscriber mechanism),
per-run JSON persistence, and a deferred-GitHub-generation option so results can be
shown before a PR is created. See [08-data-flow.md](08-data-flow.md) and
[24-api.md](24-api.md).

No zone ever imports "downward and sideways" — an engine never imports the web layer
(the dependency graph would be meaningless if it did, since `core` is a standalone
package usable outside any web context, as the CLI in `core/src/cli/index.ts`
demonstrates), and no two engines import each other.

## The deterministic/AI boundary, drawn as an architecture diagram

```mermaid
flowchart LR
    subgraph Deterministic["Deterministic pipeline — zero AI, zero non-determinism"]
        direction LR
        A["Screenshot"] --> B["Detection"] --> C["Planning"]
        C --> D["Code Intelligence"]
        D --> E["Repair"] --> F["Reviewer"] --> G["Verification"] --> H["GitHub"]
    end
    subgraph AIDriven["AI-driven — the one exception, entirely separate"]
        I["Design Review"]
    end
    H -.->|"no data dependency"| I
    I -.->|"no data dependency"| H
```

Design Review is not wired into the deterministic pipeline's control flow at all — it's
triggered independently, by an explicit user action, against a run's already-captured
screenshots, and its output (`DesignRecommendation[]`) never feeds back into
`DetectedIssue`, `IssueGroup`, or any other deterministic-pipeline type. This separation
is architectural, not incidental — see
[13-engineering-philosophy.md](13-engineering-philosophy.md).

## The Local-vs-Cloud boundary, as an architecture diagram

```mermaid
flowchart TB
    subgraph SelfHosted["Self-hosted process"]
        Browser1["Browser"] <-->|"same machine,<br/>localhost"| Server1["Next.js server<br/>+ core pipeline"]
        Server1 -->|"native OS dialog"| FS["Real local filesystem"]
        Server1 -->|"real HTTP"| LocalApp["Real localhost dev server"]
    end
    subgraph HostedCloud["Hosted (Railway/Fly) process"]
        Browser2["Any visitor's browser"] <-->|"HTTPS, any origin"| Server2["Next.js server<br/>+ core pipeline"]
        Server2 -->|"git clone via OAuth"| GH["GitHub"]
        Server2 -->|"real HTTP"| DeployedApp["Deployed website"]
    end
```

The key structural fact this diagram encodes: in the self-hosted case, `Server1` and
`FS`/`LocalApp` are guaranteed colocated (same machine) by construction — there's no
network hop between them. In the hosted case, `Server2` has no relationship to any
visitor's personal machine at all; its only real targets are things reachable over the
public internet (GitHub, a deployed site). Local Development mode is only offered where
the first diagram's guarantee actually holds — see
[28-local-vs-cloud.md](28-local-vs-cloud.md) for exactly how that's detected
(`checkNativePickerAvailability()`) and surfaced in the UI.

## Component ownership map

| Concern | Owned by | Never touched by |
|---|---|---|
| Whether a defect exists | Detection engine | Everything else |
| Where in source code a defect lives | Code Intelligence engine | Detection, Planning |
| Which observations are "the same" defect | Planning engine (`planner.ts`) | Detection, Code Intelligence |
| What a fix looks like | Repair engine | Reviewer, Verification |
| Whether a patch is structurally sound | Reviewer | Repair, Verification |
| Whether a patch actually works | Verification engine | Repair, Reviewer |
| Whether/how to tell GitHub about it | GitHub engine | Every deterministic engine before it |
| Whether something *could look better* (not broken) | Design Review (AI) | Every deterministic engine |
| Run persistence, live streaming | `web/lib` | `core` (has no concept of "a saved run") |
| Auth, sessions, OAuth tokens | `web/lib/auth.ts`, `githubSession.ts` | `core` (GitHub engine accepts a token as a plain override, never fetches one itself) |

That last row matters architecturally: `core/src/engines/github/octokit/githubClient.ts`
accepts a `GithubConfigOverrides.token` as a plain optional string — it has no idea
what Auth.js is, no idea a browser session exists. The web layer resolves a real OAuth
token and hands it down as data, which is the general pattern for how Zone 3 extends
Zone 1/2 behavior without either zone knowing about the other's existence beyond a typed
parameter.

## Where this architecture is genuinely constrained, and why

- **Single persistent process, not serverless, not microservices.** Verification's real
  `git worktree` provisioning, GitHub's real branch/PR creation, and the web layer's
  in-process SSE subscriber registry (`runRegistry.ts`) all require a real, long-lived
  filesystem and a single process that the request starting a run and the request
  streaming it both land on. See [30-deployment.md](30-deployment.md) for the full
  argument against serverless deployment (Vercel was evaluated and explicitly rejected
  for exactly this reason).
- **No database.** Runs persist as one JSON file per run
  (`web/data/runs/<runId>.json`). This is a deliberate scope decision, not an oversight
  — see [29-storage.md](29-storage.md) for what it costs and when it would need to
  change.
- **No queue, no background workers.** A run executes for its full duration inside the
  same request lifecycle that started it (fired-and-not-awaited from the starting
  route, tracked via the in-memory `runRegistry`). This is only viable because the
  container is always-on — see [30-deployment.md](30-deployment.md).
