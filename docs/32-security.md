# 32 — Security

This chapter consolidates the security-relevant decisions already documented in depth
elsewhere into a single threat-model view. Nothing here is new information — every claim
links back to its full treatment.

## Threat model, stated plainly

RenderRight is designed and documented as a **self-hosted, honest-about-its-own-limits**
tool, not a hardened multi-tenant SaaS product. This is stated explicitly at multiple
points in the codebase's own comments (BYOK's encryption rationale, the Local
Development folder-browsing rationale) rather than left implicit, which matters: a
security reviewer's job here is to confirm the documented model holds, not to discover
an undocumented gap between "described as secure" and "actually secure."

## What's protected, and how

| Asset | Protection | Chapter |
|---|---|---|
| BYOK AI provider API key | AES-256-GCM at rest; never returned to the browser beyond a 4-character suffix | [26-byok.md](26-byok.md) |
| GitHub access token | Never typed by the user; obtained only via real Auth.js OAuth, stored only in a signed JWT session cookie | [25-authentication.md](25-authentication.md), [27-oauth.md](27-oauth.md) |
| Screenshot file serving | Path-traversal protection checked twice (raw relative path and resolved absolute path) | [24-api.md](24-api.md) |
| Local filesystem access | Gated entirely behind a real, user-driven native OS dialog — never an in-app browsable tree, never a path the browser itself supplies | [28-local-vs-cloud.md](28-local-vs-cloud.md) |

## What's explicitly *not* hardened, and why that's disclosed rather than hidden

- **The BYOK encryption key**, when `SETTINGS_ENCRYPTION_KEY` isn't set, is generated
  once and stored in **plaintext hex** on the same filesystem as the data it protects.
  This means anyone with filesystem access to the app's data directory can decrypt the
  stored API key in the no-env-var case. The code's own header comment calls this
  "honest self-hosted-tool security, not a substitute for a real secrets manager in
  true multi-tenant production" — and recommends setting `SETTINGS_ENCRYPTION_KEY` from
  a real secret store as the hardening step for anything beyond a personal instance. See
  [26-byok.md](26-byok.md).
- **Local Development mode's native folder dialog** exposes whatever's on the server's
  own filesystem to whoever is sitting at the keyboard driving that server — by design,
  since this mode only ever makes sense self-hosted, where the person driving the
  browser and the person who owns the machine are the same person. On the current
  public Railway/Fly deployment, this mode is detected as unavailable and disabled
  entirely (no desktop session to spawn a dialog on) rather than silently exposing
  anything — see [28-local-vs-cloud.md](28-local-vs-cloud.md).
- **The GitHub PR flow has no rollback for a partially-completed operation.** If a
  branch is created and pushed but the subsequent `pulls.create` API call fails (auth,
  rate limit), the pushed branch is left orphaned on the remote with no compensating
  `git push --delete`. See [21-github-engine.md](21-github-engine.md).
- **The in-process live-run registry has no eviction.** `forgetRun()` exists but is
  never called anywhere in the codebase — the registry grows by one entry per run,
  unbounded, for the life of the server process. Not an attacker-exploitable
  vulnerability at the tool's intended single-user scale, but a real resource-growth
  characteristic a long-running public instance should be aware of. See
  [29-storage.md](29-storage.md).

## Auth boundary

GitHub sign-in is never a login wall for the product itself — see
[02-project-vision.md](02-project-vision.md). It exists only to obtain a real, scoped
(`read:user repo`) OAuth token used exclusively for repository listing and PR/Issue
creation. `trustHost: true` in Auth.js's config is a deliberate, documented choice for
running behind a TLS-terminating reverse proxy, not a security downgrade — see
[27-oauth.md](27-oauth.md) for the full reasoning and the real production bug it fixed.

## Injection and traversal surfaces reviewed

- **Screenshot path serving** — double-checked path traversal protection, see
  [24-api.md](24-api.md).
- **Repair strategies never use string-based code generation or `eval`** — every
  transform is TypeScript-Compiler-API-located and string-spliced against exact AST node
  offsets, never regex-based find/replace on arbitrary user-influenced content. See
  [18-repair-engine.md](18-repair-engine.md).
- **The GitHub engine never runs the GitHub Git Data API or arbitrary shell commands
  from untrusted input** — every git operation is a fixed, hardcoded command sequence
  (`worktree add`, `apply`, `commit`, `push`) with only the branch name and file paths
  as variable input, and those derive from `Date.now()`/already-validated repo-relative
  paths, never raw user text. See [21-github-engine.md](21-github-engine.md).

## AI-specific considerations

Design Review and the Implement flow are the one place the product hands real
user-supplied credentials to a third party (the chosen AI provider) and later applies an
AI-authored code change. Two mitigations are load-bearing here, both covered in
[22-design-review-ai.md](22-design-review-ai.md): every AI-generated patch is routed
through the **exact same** structural Reviewer checks as a deterministic patch (no
lesser standard), and an AI-generated patch's `confidence` is a fixed, honest `0.5`
label — never a computed score implying false certainty. No AI-generated patch is ever
auto-merged; a human reviews the before/after evidence and explicitly clicks
"Confirm & Create PR."

## See also

[13-engineering-philosophy.md](13-engineering-philosophy.md), [21-github-engine.md](21-github-engine.md),
[22-design-review-ai.md](22-design-review-ai.md), [24-api.md](24-api.md),
[25-authentication.md](25-authentication.md), [26-byok.md](26-byok.md),
[27-oauth.md](27-oauth.md), [28-local-vs-cloud.md](28-local-vs-cloud.md),
[29-storage.md](29-storage.md), [34-limitations.md](34-limitations.md)
