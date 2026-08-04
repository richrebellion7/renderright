# 06 — Folder Structure

## Top level

```
renderright/
├── core/            @renderright/core — orchestration engine, no UI
├── web/             the Next.js product
├── playground/      the seeded-defect fixture app core/web analyze
├── docs/            this handbook, plus pre-existing architecture docs
├── Dockerfile        single-container production build
├── docker-entrypoint.sh
├── fly.toml         Fly.io deployment config (alternative host)
├── railway.json     Railway deployment config (primary, currently live host)
├── DEPLOYMENT.md    deployment guide (architecture rationale + runbook)
├── README.md        top-level quick-start
├── package.json     npm workspaces root
└── package-lock.json
```

Why three packages and not one: `core` has no framework dependency at all (no React, no
Next.js) and is directly runnable via its own CLI — this is deliberate, so the
deterministic pipeline is testable and usable independent of any web product wrapping
it. `playground` exists purely as test fixture data with a real dev server, not as part
of the product; it ships inside the same monorepo (and the same Docker image, see
[30-deployment.md](30-deployment.md)) because Local Development mode's demo path and
`core`'s own integration tests both need a real, running app to point at, and bundling
one is simpler and more reliable than requiring every developer/CI run to have some
other app available.

## `core/src/` — the engine package

```
core/src/
├── cli/
│   └── index.ts                 # standalone entrypoint: runs the whole pipeline, prints RunSummary
├── orchestrator/
│   ├── stateMachine.ts          # the composition root — runPipeline(), processIssueGroup()
│   └── runLogger.ts             # structured transition logging + live-subscriber mechanism
├── types/
│   └── index.ts                 # every shared contract — see 12-types.md
└── engines/
    ├── screenshot/               # real Playwright capture — see 14-screenshot-engine.md
    ├── detection/                # deterministic defect detection + the Planner — see 15, 17
    │   ├── detectors/            # one file per defect type
    │   ├── shared/                # overflow-measurement helper shared across detectors
    │   └── planner.ts            # grouping/conflict-detection/repair-ordering — see 17-planning-engine.md
    ├── codeIntelligence/          # AST-based source resolution — see 16-code-intelligence.md
    │   ├── resolvers/             # one file per defect type
    │   ├── sourceIndex/           # builds the shared TS-compiler-API index once per process
    │   └── fallback/              # non-AST resolution path
    ├── repair/                    # deterministic patch generation — see 18-repair-engine.md
    │   ├── strategies/             # one file per defect type
    │   ├── reviewer.ts             # the Reviewer — see 19-reviewer-engine.md
    │   └── reviewerChecks/         # one file per structural check
    ├── verification/               # real re-provisioning + re-detection — see 20-verification-engine.md
    │   ├── environment/             # git worktree, npm install, dev server lifecycle, ports
    │   └── evaluation/              # baseline comparison, regression re-run
    ├── github/                     # real PR/Issue creation — see 21-github-engine.md
    │   ├── contentAssembly/         # builds PR/Issue body sections from evidence
    │   ├── rendering/                # markdown rendering
    │   └── octokit/                  # the actual GitHub REST API calls
    └── designReview/                # the one AI-driven engine — see 22-design-review-ai.md
        └── providers/                 # Gemini/Anthropic/OpenAI/OpenRouter adapters
```

**The naming quirk worth flagging explicitly**: the Planning engine's real
implementation, `planner.ts`, physically lives inside `core/src/engines/detection/`,
not in its own top-level `engines/planning/` folder. This is a historical/organizational
artifact from how the engine evolved (Planning was originally conceived as tightly
coupled to Detection's output before Milestone 6's architecture review — see
[`repo-state.md`](repo-state.md) — established it as its own conceptual stage with its
own real algorithm). The state machine still treats Planning as its own distinct
pipeline stage (`PLANNING` is a real `RunState`), and this handbook documents it as its
own chapter ([17-planning-engine.md](17-planning-engine.md)) — but a new engineer
looking for "the Planning engine's folder" should know to look inside `detection/`, not
be confused into thinking it doesn't exist.

**The other naming quirk**: the Reviewer is not its own top-level engine folder either
— `reviewer.ts` and `reviewerChecks/` live inside `core/src/engines/repair/`. Unlike
Planning, this one appears to be a deliberate organizational choice rather than a
historical artifact: the Reviewer's only job is to critique a `ProposedPatch` that
Repair just produced, and it's invoked in the same `processIssueGroup` loop iteration
immediately after `proposePatch` — keeping them physically adjacent mirrors how closely
they're coupled in the control flow, even though `reviewer.ts` is still its own
independently-testable module with its own single entrypoint (`reviewPatch`).

## `core/tests/` — mirrors `core/src/engines/` exactly

Every engine's test folder is named identically to its source folder
(`core/tests/engines/detection/` tests `core/src/engines/detection/`, and so on), plus
top-level integration tests (`core/tests/repair.integration.test.ts`,
`core/tests/reviewer.integration.test.ts`, `core/tests/engines/github.integration.test.ts`)
that exercise a whole engine's real behavior against the real Playground rather than
synthetic fixtures. See [31-testing.md](31-testing.md) for the full testing philosophy
this structure reflects.

## `web/` — the Next.js product

```
web/
├── app/
│   ├── page.tsx                       # landing page — mode selection
│   ├── layout.tsx                     # root layout
│   ├── analyze/[runId]/               # live pipeline view + results
│   ├── runs/                          # run history
│   ├── settings/                      # BYOK AI provider settings
│   └── api/                           # every server route — see 24-api.md
│       ├── analyze/                    # start/stream/result a run, PR/design-review sub-routes
│       ├── auth/[...nextauth]/          # Auth.js catch-all
│       ├── github/                      # session status, repository listing
│       ├── filesystem/                  # native-picker-status, browse-native
│       ├── settings/ai/                 # BYOK read/write/test
│       ├── runs/                        # run history listing
│       └── screenshots/[...path]/       # serves captured screenshot files
├── components/                         # every page-level and shared UI component — see 23-ui-architecture.md
│   └── ui/                              # shadcn/ui-style low-level primitives (Button, Card, Dialog, ...)
├── lib/                                # the orchestration glue between core and the web product
│   ├── pipeline.ts / pipelineStages.ts  # wraps core's runPipeline for the web layer
│   ├── runRegistry.ts / runStore.ts      # live SSE subscriber registry / JSON persistence
│   ├── auth.ts / githubSession.ts        # Auth.js config / OAuth session helpers
│   ├── localFilesystem.ts / nativeFolderPicker.ts  # Local Development mode's real filesystem layer
│   ├── aiSettings.ts / aiProviderCopy.ts  # BYOK storage + user-facing copy
│   ├── designReview.ts / designReviewRegistry.ts / implement.ts  # Design Review web-layer glue
│   └── types.ts                          # web-layer-specific types (re-exports core's, adds its own)
├── data/                                # gitignored runtime data — see 29-storage.md
│   ├── runs/*.json                       # one file per run
│   └── settings/ai-provider.json         # encrypted BYOK settings
└── types/next-auth.d.ts                 # Auth.js module augmentation
```

## `playground/` — the fixture app

```
playground/
├── src/
│   ├── App.tsx / main.tsx
│   ├── pages/Home.tsx, Products.tsx      # the two routes RenderRight analyzes
│   ├── components/                        # ProductCard, ProductGrid, FeatureBadges, Navbar, Hero, Footer
│   └── data/products.ts                   # seeded product data, including the deliberately-broken one
└── vite.config.ts                        # pinned to port 5173, deliberately, not left to Vite's fallback
```

Exactly which components/files contain which of the three seeded defects is documented
authoritatively in [`environment-contract.md`](environment-contract.md) — this handbook
doesn't re-describe them, it cites that file everywhere the defects come up.

## Why this structure, overall

The organizing principle across all three packages is **one folder per pipeline stage,
one file per defect-type-specific implementation within it** (a detector, a resolver, a
repair strategy, a review check — each defect type gets its own file in each relevant
engine, dispatched through a registry rather than a branching `switch`). This is
consistent enough across Detection, Code Intelligence, Repair, and Reviewer that it
reads as a deliberate house convention, not a coincidence — see
[13-engineering-philosophy.md](13-engineering-philosophy.md) for why registry-based
dispatch was chosen over conditional branching, and each engine chapter (14–19) for the
concrete registry in question.
