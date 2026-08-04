# 04 — System Overview

## The monorepo, at a glance

RenderRight is an npm workspaces monorepo with three packages:

- **`core/`** — `@renderright/core`. The orchestration engine: a state machine, shared
  TypeScript type contracts, and eight engines (six deterministic, one AI-driven, one —
  the Reviewer — living inside the Repair engine's folder). Has no UI of its own; it's a
  library plus a thin CLI (`core/src/cli/index.ts`) for running the whole pipeline
  standalone against fixture data.
- **`web/`** — the Next.js 15 App Router product. Wraps `core` in a real, deployable web
  application: landing page, live pipeline visualization, results dashboard, Settings
  page (BYOK), GitHub OAuth, run history. This is what a developer or a hosted visitor
  actually uses.
- **`playground/`** — the "Lumen Playground," a small, polished-looking React + Tailwind
  fixture app with exactly three intentionally seeded visual defects (see
  [`environment-contract.md`](environment-contract.md)). It exists purely to give the
  rest of RenderRight a real, running, imperfect application to operate against — every
  deterministic engine's tests run against this real app, not mocked HTML fixtures.

## The system in one diagram

```mermaid
flowchart TB
    subgraph Browser["Developer's Browser"]
        UI["Next.js Web UI<br/>(landing → live timeline → results)"]
    end

    subgraph WebLayer["web/ — Next.js App Router"]
        API["API Routes<br/>(app/api/**)"]
        Lib["lib/ glue<br/>(pipeline.ts, runRegistry.ts,<br/>runStore.ts, auth.ts, ...)"]
        Auth["Auth.js<br/>(GitHub OAuth)"]
        Native["Native Folder Picker<br/>(server-spawned OS dialog)"]
    end

    subgraph CoreLib["core/ — @renderright/core"]
        Orchestrator["Orchestrator<br/>(stateMachine.ts)"]
        Screenshot["Screenshot Engine<br/>(Playwright)"]
        Detection["Detection Engine<br/>+ Planner"]
        CodeIntel["Code Intelligence<br/>(TS Compiler API)"]
        Repair["Repair Engine"]
        Reviewer["Reviewer"]
        Verification["Verification Engine"]
        GitHubEngine["GitHub Engine<br/>(Octokit)"]
        DesignReview["Design Review<br/>(AI, BYOK)"]
    end

    subgraph External["External Systems"]
        PlaygroundApp["Playground fixture app<br/>(or developer's own local app)"]
        GitHubAPI["GitHub REST API"]
        AIProviders["Gemini / Anthropic /<br/>OpenAI / OpenRouter"]
    end

    subgraph Storage["Persistence"]
        RunFiles["web/data/runs/*.json<br/>(one file per run)"]
        Settings["web/data/settings/<br/>(encrypted AI key)"]
    end

    UI <--> API
    API --> Lib
    Lib --> Orchestrator
    Lib --> RunFiles
    Lib --> Settings
    Auth <--> GitHubAPI
    Native -.->|"self-hosted only"| UI

    Orchestrator --> Screenshot --> PlaygroundApp
    Orchestrator --> Detection
    Orchestrator --> CodeIntel
    Orchestrator --> Repair --> Reviewer
    Orchestrator --> Verification --> PlaygroundApp
    Orchestrator --> GitHubEngine --> GitHubAPI
    DesignReview --> AIProviders
    Lib --> DesignReview

    classDef deterministic fill:#1e3a5f,stroke:#4a90d9,color:#fff
    classDef ai fill:#5f3a1e,stroke:#d9904a,color:#fff
    class Screenshot,Detection,CodeIntel,Repair,Reviewer,Verification,GitHubEngine deterministic
    class DesignReview ai
```

Blue boxes are 100% deterministic. The one orange box, Design Review, is the only place
in the entire system an AI model makes a judgment call — see
[13-engineering-philosophy.md](13-engineering-philosophy.md) for why that boundary is
drawn exactly there and nowhere else.

## The two ways RenderRight is deployed

```mermaid
flowchart LR
    subgraph Desktop["RenderRight Desktop (self-hosted)"]
        DevMachine["Developer's own machine:<br/>browser + Next.js server<br/>+ core pipeline, same process tree"]
        LocalRepo["Developer's real<br/>working copy"]
        LocalDev["Developer's real<br/>localhost dev server"]
        DevMachine --> LocalRepo
        DevMachine --> LocalDev
    end

    subgraph Cloud["RenderRight Cloud (hosted, e.g. Railway)"]
        Container["Single persistent<br/>Docker container"]
        ClonedRepo["Repository cloned<br/>server-side via OAuth"]
        DeployedSite["Developer's already-<br/>deployed website"]
        Container --> ClonedRepo
        Container --> DeployedSite
    end

    Desktop -.->|"structurally cannot reach"| Cloud
    Cloud -.->|"structurally cannot reach"| DevMachine
```

The dotted "cannot reach" lines are the entire reason [28-local-vs-cloud.md](28-local-vs-cloud.md)
exists as its own chapter: this isn't a missing feature, it's a real network boundary
that shapes which mode is available where.

## Reading the rest of this handbook against this diagram

- Everything inside `CoreLib` above is documented in chapters 09–22 (pipeline through
  Design Review).
- Everything inside `WebLayer` and `Browser` is documented in chapters 23–29 (UI, API,
  auth, BYOK, OAuth, local-vs-cloud, storage).
- `Storage` and the deployment shape of the whole diagram are documented in chapters
  29–30.
- The shared vocabulary connecting every box — `RunCapture`, `DetectedIssue`,
  `IssueGroup`, `CodeLocation`, `ProposedPatch`, `ReviewResult`, `VerificationResult`,
  `VerifiedRepair`, `GitHubOutcome` — is documented exhaustively in
  [12-types.md](12-types.md), and every one of those types flows left-to-right through
  the diagram above in exactly the order they're introduced there.
