# RenderRight — Deployment Guide

## The architecture decision, and why

RenderRight's analysis engine does real, heavy, stateful work: headless-Chromium
captures, real `git worktree` + `npm install` + dev-server provisioning per repair,
multi-minute pipeline runs, and live SSE streams backed by in-process memory (so a
subscriber's request and the run's own request need to reach the *same* running
process). That rules out serverless functions (Vercel, Netlify Functions, AWS Lambda)
categorically — they're stateless, time-limited, and route concurrent requests across
many separate instances with no shared memory. No amount of configuration changes what
a serverless function fundamentally is.

What this architecture actually needs is exactly what it's had the whole time: **one
persistent, always-on process**, with a real filesystem and no execution-time ceiling.
That's not a compromise — it's the correct, direct match for the workload. So the
production architecture is: **a single Docker container, deployed to a host that runs
persistent containers/VMs (not serverless functions), with a small persistent volume for
run history and captured screenshots.**

## Chosen hosts: Fly.io (primary) or Railway (equally good alternative)

Both run genuine persistent containers with no execution-time limit, both build
directly from this repo's `Dockerfile`, both support persistent volumes, and both have a
usable free/trial tier for a demo deployment. Fly.io is configured here (`fly.toml`) as
the primary target because its volume model maps cleanly onto this app's two real data
directories; `railway.json` is included as a ready equivalent if you'd rather use
Railway (which manages volumes through its dashboard/CLI instead of a static file).

A plain VPS (a DigitalOcean Droplet, Hetzner box, etc.) would also work — same
Dockerfile — but needs you to hand-configure TLS/reverse-proxying/process supervision
that Fly.io and Railway already provide, so it's not the default recommendation.

### Deploying to Fly.io

```bash
# 1. Install the CLI and sign in (opens a browser, uses your existing GitHub/email login)
curl -L https://fly.io/install.sh | sh
fly auth login

# 2. Create the two persistent volumes this app needs (run history/settings, screenshots)
fly volumes create renderright_web_data --size 1 --region iad
fly volumes create renderright_screenshots --size 1 --region iad

# 3. Set secrets (AUTH_SECRET and AUTH_URL are required in practice — see the table below)
fly secrets set AUTH_SECRET="$(openssl rand -base64 33)"
fly secrets set AUTH_URL="https://<your-app-name>.fly.dev"
# fly secrets set AUTH_GITHUB_ID=... AUTH_GITHUB_SECRET=...   (after Part: GitHub OAuth setup, below)

# 4. Deploy — builds the Dockerfile on Fly's remote builder, no local Docker needed
fly deploy
```

`fly.toml` already declares the app name, region, volumes, and a 2GB/2-shared-CPU
machine size (Playwright + concurrent `npm install`s during verification are the
memory-hungry part of this workload; resize with `fly scale vm` if a real run needs more).

### Deploying to Railway

```bash
npm install -g @railway/cli
railway login
railway init
railway up               # builds railway.json's Dockerfile config, deploys
railway domain            # generate a public *.up.railway.app URL first
railway variables --set "AUTH_SECRET=$(openssl rand -base64 33)" --set "AUTH_URL=https://<your-generated-domain>"
```
Add a persistent volume from Railway's dashboard (Service → Settings → Volumes),
mounted at `/app/web/data`. Unlike Fly.io, **Railway allows only one volume per
service** — mount it at `/app/web/data` (run history + BYOK settings) rather than
`/app/core/screenshots`; screenshots won't survive a restart/redeploy on Railway. If
that tradeoff matters for your deployment, use Fly.io instead, which supports both
mounts from `fly.toml` as written.

## What each data directory is for, and why it must persist

| Path | Contents | Consequence if not persisted |
|---|---|---|
| `web/data/runs/*.json` | Every analysis run's full evidence trail | Previous Runs page goes empty on every redeploy/restart |
| `web/data/settings/` | Encrypted BYOK AI provider key + its encryption key | Users have to reconnect their AI provider after every redeploy |
| `core/screenshots/` | Every real captured/verified screenshot | Before/after images in old run records go missing |

None of this needs a database — it's the same "one JSON file per run" design this
project has used from the start, just living on a real persistent volume instead of a
developer's own laptop disk.

## Environment variables

See `web/.env.example` for the full, commented list — every variable is optional; the
app degrades honestly (never fabricates a result) when one is missing.

| Concern | Variable(s) | Required? |
|---|---|---|
| Session signing | `AUTH_SECRET` | Yes, in practice — Auth.js needs this to sign session cookies even before GitHub is connected |
| Canonical public URL | `AUTH_URL` | Yes, in practice — without it, Auth.js falls back to the internal `localhost:<PORT>` origin when building GitHub's OAuth authorize/callback URLs, which breaks the redirect on any host that isn't your own laptop. Set it to your real deployed URL, e.g. `https://renderright-production.up.railway.app`. `trustHost: true` alone (already set in `web/lib/auth.ts`) is not a substitute — it stops Auth.js from *rejecting* the proxied Host header, but doesn't fix what URL it constructs for the GitHub redirect. |
| GitHub OAuth | `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | No — GitHub Mode shows an honest "not configured" message until set |
| AI provider (infra-level fallback) | one of `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY` | No — configurable per-instance from the Settings page instead |
| Settings encryption | `SETTINGS_ENCRYPTION_KEY` | No — a local key is generated once and persisted to the volume if unset |
| GitHub PR/Issue (infra-level fallback) | `GITHUB_TOKEN`, `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME`, `GITHUB_BASE_BRANCH` | No — connect GitHub via OAuth instead |

## GitHub OAuth App setup (do this once you have a real deployed URL)

1. GitHub → Settings → Developer settings → OAuth Apps → New OAuth App.
2. Homepage URL: your deployed URL (e.g. `https://renderright.fly.dev`).
3. Authorization callback URL: `https://<your-deployed-url>/api/auth/callback/github` —
   must match exactly, including scheme.
4. Copy the Client ID and generate a Client Secret.
5. `fly secrets set AUTH_GITHUB_ID=... AUTH_GITHUB_SECRET=...` (or the Railway
   equivalent), then redeploy/restart so the new secrets take effect.

## Local development (unchanged)

```bash
git clone <this repo>
cd renderright
npm install
cp web/.env.example web/.env.local   # fill in what you want; everything is optional
npm run dev --workspace=web           # builds core, then runs the dev server
```

## Appendix: why not Vercel

Vercel was the first platform considered and explicitly ruled out — not from unfamiliarity,
but because its serverless Functions are structurally the wrong tool for this workload:

1. **Execution time.** A real repair (fresh git worktree, `npm install`, dev server,
   Playwright) commonly takes 30–90+ seconds each; a full run is several minutes.
   Vercel Functions cap duration (10s/60s by default, up to 800s only on Pro/Enterprise
   with Fluid Compute explicitly enabled) — not a guarantee for a larger repository.
2. **Local Development mode only exists on a machine with a real desktop.** "Browse for
   Project" asks the server process to open a *native* OS folder dialog on its own
   desktop (Windows/macOS directly, Linux via zenity/kdialog on a real X11/Wayland
   session) — the only way to get a real absolute filesystem path back, since no browser
   API will ever hand a web page one. That only makes sense when the server and the
   user are the same person on the same machine. A shared cloud container has no
   desktop session to open a window on at all, so Local Development mode is
   automatically detected as unavailable there and disabled with an explanation (see
   below) — GitHub Repository mode is the intended way to use a cloud-deployed instance.
3. **In-process SSE registries** (`runRegistry.ts`, `designReviewRegistry.ts`) need the
   request that starts a run and the request that streams it to land on the same
   process. Vercel spreads concurrent requests across many stateless instances with no
   shared memory.
4. **Local JSON persistence** doesn't survive Vercel's ephemeral, per-invocation
   filesystem.

A Vercel-hosted "control plane" (Settings, GitHub OAuth, run history viewing) split from
a separately-hosted worker for the actual pipeline is a legitimate follow-on architecture,
but it's a real project (managed DB, real pub/sub, a job queue) — not something to bolt
on speculatively without needing it. `vercel.json` remains in this repo, configured
correctly for what Vercel *does* support, in case that split is ever pursued.

## Local Development mode on a cloud deployment

Local Development and GitHub Repository are intentionally separate execution modes with
different intended environments:

- **Local Development** is for running RenderRight on your own machine — `npm run dev`
  in a real terminal with a real desktop. "Browse for Project" opens a real native OS
  folder dialog on that same machine and analyzes your actual working copy in place; no
  files are ever uploaded anywhere.
- **GitHub Repository** is for a cloud deployment. It authenticates via OAuth, clones
  the repository you pick server-side, analyzes that clone, and can open real pull
  requests back to it.

A headless cloud container (Railway, Fly.io, any VM with no graphical session) has
nothing for a native folder dialog to open a window on, so `GET
/api/filesystem/native-picker-status` reports it unavailable and the landing page
disables the Local Development card with an explanation rather than offering a button
that could only ever fail. This is a deliberate scope boundary, not a missing feature —
RenderRight doesn't upload or run arbitrary visitor-supplied projects on shared cloud
infrastructure.
