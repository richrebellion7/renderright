# 02 — Project Vision

## The two workflows RenderRight exists to serve

RenderRight was designed around exactly two developer workflows. Every product decision
in this codebase — the two-mode landing page, the Local-vs-Cloud architectural split,
the "Repository" and "Website" fields displayed plainly rather than cross-validated —
traces back to keeping these two workflows genuinely first-class, rather than one being
the "real" product and the other a lesser fallback.

### Workflow 1 — Before you push

> A developer is building a frontend locally. They run their app on `localhost`. They
> want RenderRight to inspect the UI, find visual bugs, map them to source code, repair
> them, verify the repairs, let the developer review, and let the developer push.

This is **RenderRight Desktop**, self-hosted, running on the developer's own machine.
Because the RenderRight server process and the developer's browser share one machine in
this workflow, RenderRight can do things a hosted service structurally cannot: open a
real native OS folder dialog to pick the project, read and write the developer's actual
working copy, create real `git worktree`s against the developer's actual repository, and
point Playwright at the developer's actual running `localhost` dev server. Every one of
these capabilities depends on colocation with the developer's machine — see
[28-local-vs-cloud.md](28-local-vs-cloud.md) for why none of them can be faked or
worked around from a remote server.

### Workflow 2 — Once the project exists remotely

> A developer already has a GitHub repository and a deployed website. RenderRight
> connects to GitHub, analyzes the deployed website, and creates Pull Requests
> automatically.

This is **RenderRight Cloud**, the hosted deployment (currently live on Railway; see
[30-deployment.md](30-deployment.md)). Here, RenderRight authenticates via GitHub OAuth,
lets the developer pick a real repository from their own account, analyzes whatever
website they say corresponds to it (displayed plainly, never cross-validated — see
[24-api.md](24-api.md)'s treatment of the `StartAnalysisInput` shape for the `'github'`
source), and — if it verifies a real fix — opens a real Pull Request against that
repository using a real, scoped OAuth token.

## Why both, and why neither is a fallback

It would have been simpler to build only one of these. The repository's own history
shows the temptation to conflate them was real and was deliberately rejected: an earlier
iteration of Local Development mode tried to make itself "work" on the cloud deployment
by exposing a browser-based directory tree of the *server's own filesystem* — which
either meant showing a hosted visitor the container's raw Linux filesystem (`/bin`,
`/etc`, `/usr`), or, on a genuinely multi-tenant deployment, would have meant letting
strangers browse whatever happened to be on that shared container. Both are wrong for
different reasons, and the actual fix wasn't a better picker UI — it was recognizing
that Local Development analyzing a cloud-hosted backend's disk was never going to work,
because a Railway container has no network route to `localhost` on someone's laptop, no
matter how the folder-selection UI is implemented. See
[28-local-vs-cloud.md](28-local-vs-cloud.md) for the full account of this, including the
final product decision: both environments are equally first-class, neither is disabled
or visually demoted relative to the other, and a developer on RenderRight Cloud who
selects Local Development sees an inviting explanation of how to run RenderRight Desktop
instead of a dead end.

## What "first-class" means concretely

Neither workflow is allowed to:

- Silently degrade the other's expectations. Local Development never uploads a
  developer's project anywhere; RenderRight Cloud never claims to analyze a machine it
  cannot reach.
- Expose implementation details as user-facing failure. When GitHub OAuth isn't
  configured on a given deployment, the UI says "GitHub sign-in isn't set up on this
  server yet," never "Missing AUTH_GITHUB_ID." When Local Development isn't available on
  a given deployment, the UI explains why and gives the exact commands to run it
  properly, never a bare "unavailable."
- Assume the other exists. The deterministic pipeline (screenshot through GitHub PR
  creation) works completely with zero AI configured — only Design Review, the one
  intentionally-AI stage, is honestly disabled without a provider key. GitHub features
  (PR/Issue creation) degrade to an honest `{ kind: 'no-artifact', reason }` outcome
  rather than failing the whole run when GitHub isn't connected.

## The end-to-end user journey this vision implies

Concretely, opening a deployed RenderRight instance for the first time should let a
developer, with zero prior knowledge:

1. Choose Local Development or GitHub Repository.
2. (Local) Browse for a project folder via a real native dialog → enter the local dev
   server URL → Analyze. (GitHub) Sign in with GitHub → pick a repository → enter the
   deployed URL → Analyze.
3. Watch a live, real-time Engineering Timeline as the pipeline actually runs.
4. Review the mandatory fixes RenderRight verified.
5. Review AI-generated design suggestions, if an AI provider is configured.
6. Create Pull Requests for whichever of the above the developer wants pushed.

This exact journey is what [09-pipeline.md](09-pipeline.md) traces function-by-function,
and what [23-ui-architecture.md](23-ui-architecture.md) documents screen-by-screen.
