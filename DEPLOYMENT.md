# RenderRight — Deployment Guide

## Two legitimate production shapes, not one

RenderRight is two things wearing one UI: a **control plane** (repository picker, Settings,
GitHub sign-in, Previous Runs, the Results dashboard) and an **analysis engine** (real
headless-Chromium captures, real `git worktree` + `npm install` + dev-server provisioning
per repair, minutes-long executions). Those two halves have opposite deployment needs —
the control plane wants to be stateless and globally distributed; the engine wants a
persistent filesystem, no execution-time ceiling, and process-level memory that survives
between an SSE subscriber's two separate requests. Vercel's serverless Functions are
built for the first shape and are structurally the wrong tool for the second, regardless
of configuration. This isn't a bug to fix — it's what serverless functions are.

## Recommended: self-hosted (today, works exactly as built)

Run `web/` and `core/` together on any host with a persistent filesystem and no
per-request execution-time ceiling: your own machine, a VM, a Docker container, or a
always-on host like Fly.io/Railway/Render. This is the only deployment shape where
**every** feature in this handoff — Local Mode's folder browser, real repairs, live SSE
streaming, the Implement flow — works with zero compromises, because it's exactly the
architecture the whole pipeline was already built and tested against.

```bash
git clone <this repo>
cd renderright
npm install
cp web/.env.example web/.env.local   # fill in what you want; everything is optional
npm run build --workspace=core
npm run build --workspace=web
npm run start --workspace=web        # or: npm run dev --workspace=web
```

A minimal `Dockerfile` for this shape needs: Node 20+, Playwright's system dependencies
(`npx playwright install --with-deps chromium`), and a writable volume for `core/screenshots/`,
`core/.verify-worktrees/`, `core/.pr-worktrees/`, and `web/data/`.

## What genuinely cannot move to Vercel, and why

1. **The analysis pipeline itself** (`/api/analyze`, its SSE stream, Design Review's
   five calls and its stream, the Implement flow). Each real repair provisions a fresh
   git worktree, runs a real `npm install`, starts a real dev server, and drives
   Playwright against it — commonly 30–90+ seconds *per repair*, several minutes for a
   full run. Vercel Functions cap execution duration (10s/60s by default; up to 800s only
   on Pro/Enterprise plans with Fluid Compute explicitly enabled) — even the generous
   ceiling is not a guarantee for a larger repository with more detected issues. `vercel.json`
   in this repo sets `maxDuration: 800` for every API route so it's configured correctly
   *if* your plan supports it — that config cannot manufacture time a serverless platform
   doesn't offer.
2. **Local Development Mode's folder browser** (`/api/filesystem/browse`). This is not
   a timing problem — it's a security boundary. On a shared, multi-tenant Vercel
   deployment, "browse the server's filesystem" would let any visitor enumerate whatever
   happens to be on that Vercel Function's container. Local Mode is only safe and only
   meaningful when the person browsing *is* the person who owns the machine being
   browsed — i.e., self-hosted, single-user, by design. This constraint is permanent,
   not a Vercel-readiness gap to close later.
3. **The live SSE registries** (`runRegistry.ts`, `designReviewRegistry.ts`). They hold
   in-process memory (`globalThis`-anchored, deliberately, to survive Next.js dev mode's
   per-route module duplication). Vercel routes concurrent requests across many function
   instances with no shared memory — the request that starts a run and the request that
   subscribes to its stream can land on different instances and never see each other.
4. **Local JSON persistence** (`web/data/runs/*.json`, `web/data/settings/*`). Vercel's
   filesystem is ephemeral per-invocation and never shared across instances — anything
   written this way is gone (or invisible to the next request) the moment that container
   recycles.

## If you want a Vercel-hosted control plane anyway

This is a real, well-scoped follow-on project, not a checkbox — don't start it without
budgeting for it:

1. **Replace local JSON persistence** (`web/lib/runStore.ts`, `web/lib/aiSettings.ts`)
   with a real managed store — Vercel Postgres, Neon, Supabase, or similar for run
   records and encrypted provider settings; a real KMS (Vercel's own, or AWS
   KMS/HashiCorp Vault) instead of the current locally-generated encryption key for
   Settings. Both files are already small, self-contained modules with a narrow function
   surface (`saveRun`/`loadRun`/`listRuns`, `saveAiSettings`/`loadAiSettings`) — the swap
   is contained to their internals; no call site elsewhere in the app needs to change.
2. **Replace the in-process SSE registries** with a real pub/sub — Redis (Upstash has a
   Vercel-native integration) or Postgres `LISTEN`/`NOTIFY` — so a stream subscriber on
   one function instance can see events published by a different instance.
3. **Move the analysis engine off Vercel entirely** onto a persistent worker (a small
   VM, Fly.io/Railway app, or container service) that the Vercel-hosted API enqueues jobs
   to and polls/streams from — the same job-queue pattern any long-running-task SaaS
   uses. `core/`'s engines don't need to change at all for this; only `web/lib/pipeline.ts`
   and the SSE plumbing would be replaced with "enqueue a job, stream from the worker"
   instead of "run in-process."
4. **Drop Local Mode from the hosted deployment**, or gate it behind a "connect your own
   machine as an agent" model (a small local relay process the hosted frontend talks to)
   — not "browse the server's disk," ever, for a shared deployment.

None of this is implemented in this pass — it would mean standing up real cloud
infrastructure (a database, a queue, a worker host) this environment has no credentials
for, and Part 9 of this handoff explicitly asks not to rewrite the existing architecture
speculatively. What *is* done: `vercel.json` is configured correctly for what Vercel
does support, the GitHub OAuth / Settings / repo-listing / results-viewing surfaces are
already stateless-request-friendly and would need no further change once items 1–2 above
exist, and this document exists so the next step is a scoped decision, not a surprise.

## Environment variables (self-hosted or Vercel control-plane)

See `web/.env.example` for the full, commented list — every variable there is optional;
the app degrades honestly (never fabricates a result) when one is missing. In short:

| Concern | Variable(s) | Required? |
|---|---|---|
| Local repo picker root | `REPO_ROOTS` | No — sensible default |
| GitHub OAuth | `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, `AUTH_SECRET` | No — GitHub Mode/features just stay disconnected |
| AI provider (self-hosted fallback) | one of `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY` | No — configurable from Settings instead |
| Settings encryption | `SETTINGS_ENCRYPTION_KEY` | No — a local key is generated once if unset |
| GitHub PR/Issue (self-hosted fallback) | `GITHUB_TOKEN`, `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME`, `GITHUB_BASE_BRANCH` | No — connect GitHub via OAuth instead |
