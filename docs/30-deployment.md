# 30 — Deployment

## The architecture decision: one persistent container, never serverless

RenderRight is deployed as a single, always-on Docker container — not serverless
functions, not a worker/queue split. This is not a default; it was evaluated against
Vercel specifically and rejected, for reasons that are all independently sufficient on
their own:

1. **Execution time.** A real repair cycle (fresh `git worktree`, `npm install`, dev
   server boot, Playwright capture) commonly takes 30–90+ seconds; a full run is several
   minutes. Serverless function platforms cap execution duration in ways that aren't a
   safe fit for this.
2. **In-process SSE registries require one process.** `runRegistry.ts` and
   `designReviewRegistry.ts` (see [08-data-flow.md](08-data-flow.md),
   [29-storage.md](29-storage.md)) are `globalThis`-anchored, in-memory pub/sub buffers.
   The request that starts a run and the request that streams it **must** land on the
   same process for the `Map` lookup by `runId` to succeed. A serverless platform
   routing these to independent, freshly-cold-started instances would silently break
   every live stream.
3. **Local Development mode needs a real filesystem and, for the native picker, a real
   desktop.** See [28-local-vs-cloud.md](28-local-vs-cloud.md).
4. **`git worktree` operations need a real, persistent `.git` directory** — both
   Verification's environment provisioning and the GitHub engine's PR creation run real
   local git commands against the checked-out repository, not against an ephemeral,
   per-invocation filesystem.

The Dockerfile's own comment states the conclusion directly: "No serverless functions,
no worker split — one always-on process is exactly what this architecture needs."

## The Dockerfile

```dockerfile
FROM mcr.microsoft.com/playwright:v1.62.0-noble
WORKDIR /app
COPY package.json package-lock.json ./
COPY core/package.json core/package.json
COPY web/package.json web/package.json
COPY playground/package.json playground/package.json
RUN npm ci
COPY . .
RUN npm run build --workspace=core
RUN npm run build --workspace=web
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOST=0.0.0.0
ENV PORT=3000
EXPOSE 3000
RUN chmod +x docker-entrypoint.sh
CMD ["./docker-entrypoint.sh"]
```

- **Base image is Microsoft's own official Playwright image**, chosen because it ships
  Chromium plus every system library it needs, pre-installed and version-matched —
  avoiding hand-rolled `apt-get` dependency management for a headless-browser
  dependency tree.
- **The base image tag must exactly match the actually-resolved Playwright npm package
  version, not just satisfy its semver range.** This is a real, previously-caught bug:
  `core/package.json` originally declared `"playwright": "^1.49.1"`, but npm had
  resolved that range to `1.62.0`. A Docker image tagged for a different version than
  what's actually installed causes Playwright's browser launch to fail **at runtime**
  with an executable-not-found error, not at build time — exactly the kind of failure
  that's easy to ship without noticing in CI. The fix: pin `core/package.json`'s
  `playwright` dependency to an **exact** version (no caret), and verify with
  `npm ls playwright` before ever bumping the Dockerfile's `FROM` tag.
- **`COPY . .` deliberately includes `.git`** — Verification's environment provisioning
  and the GitHub engine's PR creation both run real `git worktree` commands against this
  repository's own history, which needs a real `.git` directory to exist, not just a
  working tree. `.dockerignore` excludes build artifacts, `node_modules`, logs, and
  runtime data directories, but never `.git`.
- Dependencies are installed in their own layer (before `COPY . .`) so a source-only
  change doesn't invalidate the slow `npm ci` layer cache.

## `docker-entrypoint.sh`

```sh
#!/bin/sh
set -e
npm run dev --workspace=playground -- --host 0.0.0.0 --port 5173 &
PLAYGROUND_PID=$!
trap 'kill "$PLAYGROUND_PID" 2>/dev/null || true' TERM INT
npm run start --workspace=web &
WEB_PID=$!
wait "$WEB_PID"
```

Starts both the Playground fixture app (needed so Local Development mode's demo path
and the deterministic pipeline's own tests have something real to point at) and the
production Next.js server, in the same container, as sibling background processes.

## Hosting: Railway (primary, currently live) or Fly.io (documented alternative)

Both are real, persistent-container platforms — not serverless — with persistent volume
support. `railway.json` and `fly.toml` are both real, ready-to-deploy configs in the
repo root.

**Deploying to Railway** (the path actually exercised in this project's history):

```bash
npm install -g @railway/cli
railway login
railway init
railway up
railway domain
railway variables --set "AUTH_SECRET=$(openssl rand -base64 33)" --set "AUTH_URL=https://<your-domain>"
```

**A real Railway platform constraint worth knowing in advance**: Railway allows only
**one volume per service**. `fly.toml` mounts two independent volumes (`web/data` for
run history/settings, `core/screenshots` for captured images); on Railway, only one
mount is possible. The higher-value choice is `/app/web/data` (run history + BYOK
settings) — `core/screenshots` not persisting means before/after images in *old* run
records go missing across a restart, a real, acknowledged limitation on this
specific host, not on Fly.io (which supports both mounts as configured).

## Environment variables

| Concern | Variable(s) | Required? |
|---|---|---|
| Session signing | `AUTH_SECRET` | Yes, in practice — Auth.js needs this to sign session cookies even before GitHub is connected |
| Canonical public URL | `AUTH_URL` | Yes, in practice — without it, Auth.js falls back to constructing OAuth redirect URLs from `localhost:<PORT>`, breaking the GitHub OAuth callback on any real deployment. See [27-oauth.md](27-oauth.md)'s Bug 3 for the full incident. `trustHost: true` alone does not substitute for this. |
| GitHub OAuth | `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | No — GitHub Mode shows an honest "not configured" message until set |
| AI provider (infra-level fallback) | one of `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY` | No — configurable per-instance from the Settings page instead |
| Settings encryption | `SETTINGS_ENCRYPTION_KEY` | No — a local key is generated once and persisted to the volume if unset |
| GitHub PR/Issue (infra-level fallback) | `GITHUB_TOKEN`, `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME`, `GITHUB_BASE_BRANCH` | No — connect GitHub via OAuth instead |

## Two real production bugs caught during deployment

- **`UntrustedHost`** and **the `localhost` OAuth redirect bug** — both are Auth.js
  configuration issues specific to running behind a reverse proxy; see
  [27-oauth.md](27-oauth.md) for the full root-cause analysis of both, since they're
  fundamentally OAuth-flow issues, not deployment-infrastructure ones.
- **The Playwright version-pin mismatch** — described above, caught before it could ever
  break a live container.

## Why Vercel specifically was ruled out

Beyond the four architectural reasons at the top of this chapter, Vercel's serverless
Functions model is structurally incompatible with this product's actual workload,
independent of configuration: execution-time caps, no shared memory across concurrently
routed instances, and an ephemeral per-invocation filesystem that can't hold persistent
JSON run records or a real `.git` checkout. A `vercel.json` remains in the repository,
correctly configured for whatever Vercel *does* support, in case a future
control-plane/worker-split architecture is ever deliberately pursued — but that would be
a genuinely new, larger project (a managed database, real pub/sub, a job queue), not
something to bolt on speculatively.

## See also

[05-complete-architecture.md](05-complete-architecture.md), [08-data-flow.md](08-data-flow.md),
[27-oauth.md](27-oauth.md), [28-local-vs-cloud.md](28-local-vs-cloud.md),
[29-storage.md](29-storage.md), [32-security.md](32-security.md), [34-limitations.md](34-limitations.md)
