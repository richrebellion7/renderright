# 24 — API Reference

Every route lives under `web/app/api/`, implemented as Next.js 15 App Router Route
Handlers. None of them use a shared middleware/validation layer — each route validates
its own input inline, and the response shapes are consistent by convention (mostly
`NextResponse.json`) rather than by a shared framework.

## Complete route table

| Route | Method | Purpose | Success | Error(s) |
|---|---|---|---|---|
| `/api/analyze` | POST | Start a new run | `200 { runId }` | `400` invalid/missing fields |
| `/api/analyze/[runId]/stream` | GET | SSE: live Engineering Timeline | `200` SSE stream | — (empty stream + immediate `done` for unknown `runId`) |
| `/api/analyze/[runId]/result` | GET | Fetch the persisted `RunRecord` | `200 RunRecord` | `404` no such run |
| `/api/analyze/[runId]/pr` | POST | Create the whole-run Pull Request | `200 RunRecord` | `500 { error }` |
| `/api/analyze/[runId]/design-review` | POST | Start Design Review for a completed run | `200 { started: true }` | `400 { error }` |
| `/api/analyze/[runId]/design-review/stream` | GET | SSE: Design Review progress | `200` SSE stream | — |
| `/api/analyze/[runId]/design-review/[recommendationId]/implement` | POST | Implement one recommendation | `200 ImplementRecord` | `400 { error }` |
| `/api/analyze/[runId]/design-review/[recommendationId]/confirm-pr` | POST | Open a PR for one implemented recommendation | `200` | `400 { error }` |
| `/api/runs` | GET | List every persisted run, newest first | `200 RunRecord[]` | — |
| `/api/screenshots/[...path]` | GET | Serve a captured screenshot PNG | `200 image/png` | `400`/`404` plain text |
| `/api/auth/[...nextauth]` | GET/POST | Auth.js catch-all | — | — |
| `/api/github/session` | GET | Connection + OAuth-configured status | `200 { connected, user, oauthConfigured }` | — |
| `/api/github/repositories` | GET | List the signed-in user's real repositories | `200 GithubRepositorySummary[]` | — |
| `/api/filesystem/browse-native` | POST | Open the native OS folder dialog | `200 { cancelled }` or validation result | `503` unavailable, `500` open failure |
| `/api/filesystem/native-picker-status` | GET | Cheap capability probe | `200 { available, reason? }` | — |
| `/api/settings/ai` | GET/POST/DELETE | BYOK settings CRUD | `200 AiSettingsStatus` | `400` invalid input |
| `/api/settings/ai/test` | POST | Live connectivity test | `200` test result | `400` invalid input |

## Notable design details

- **`/api/analyze` never awaits the actual pipeline.** `startAnalysis` registers the run
  and fires `runPipeline` without awaiting it, returning `{ runId }` immediately — the
  browser is redirected to `/analyze/[runId]` before the run has done any real work, and
  watches it happen live via the stream route. See [08-data-flow.md](08-data-flow.md).
- **Two SSE routes share one shape but two independent registries.** The Engineering
  Timeline (`analyze/[runId]/stream`, backed by `runRegistry.ts`) and the Design Review
  Progress Panel (`analyze/[runId]/design-review/stream`, backed by
  `designReviewRegistry.ts`) are structurally identical — same `ReadableStream`
  construction, same SSE framing, same `cancel()` → unsubscribe pattern — but are
  entirely separate in-process buffers, since a run's main pipeline and its (optional,
  later-triggered) Design Review are independent processes with independent lifecycles.
- **Error status codes are not fully consistent, and this is worth knowing rather than
  assuming a pattern.** `/api/analyze/[runId]/pr` returns `500` on failure (framed as a
  server-side error); the three Design Review action routes
  (`design-review`, `.../implement`, `.../confirm-pr`) all return `400` (framed as a
  client/state error) for what are structurally similar "this operation couldn't
  complete" failures. A future engineer touching error handling in this area should be
  aware this is an existing inconsistency, not a deliberate convention to preserve.
- **`/api/screenshots/[...path]` has real path-traversal protection**, checked twice: once
  on the raw joined relative-path string (`normalize(...)`, rejecting anything starting
  with or containing `'..'`), and again on the fully resolved absolute path (rejecting
  anything that doesn't start with the computed repo root). It's also the only route in
  the codebase returning plain-text error bodies instead of JSON.
- **`/api/filesystem/browse-native` never lets the client see a real path until the
  native dialog has already closed** — see [28-local-vs-cloud.md](28-local-vs-cloud.md)
  for the full architecture this route implements.
- **`/api/settings/ai` and `/api/settings/ai/test` never return a real API key** — only
  `AiSettingsStatus`'s `apiKeyLastFour`. See [26-byok.md](26-byok.md).
- **`/api/github/session` exists specifically to prevent a bad failure mode**: without
  it, clicking "Sign in with GitHub" with no OAuth App configured would send the browser
  to a real GitHub URL with `client_id=undefined`. See [27-oauth.md](27-oauth.md) for
  the full incident.

## See also

[08-data-flow.md](08-data-flow.md), [09-pipeline.md](09-pipeline.md),
[23-ui-architecture.md](23-ui-architecture.md), [25-authentication.md](25-authentication.md),
[26-byok.md](26-byok.md), [27-oauth.md](27-oauth.md), [28-local-vs-cloud.md](28-local-vs-cloud.md),
[29-storage.md](29-storage.md), [32-security.md](32-security.md)
