# 23 — UI Architecture

This chapter documents `web/app/` and `web/components/` in full: every route, every
component that composes those routes, the design-system primitives underneath them, and
the two data-fetching patterns (SWR and raw `EventSource`) that connect the browser to
the orchestrator described in [09-pipeline.md](09-pipeline.md). Where a decision in this
layer has real product rationale attached to it in a code comment, that comment is quoted
verbatim — this codebase is unusually explicit about *why*, and a lot of that reasoning
would otherwise live only in the head of whoever wrote it.

The stack: Next.js 15 App Router, TypeScript, Tailwind CSS, a shadcn/ui-style component
library built on Radix UI primitives, SWR for request/response data, native
`EventSource` for the two Server-Sent-Events streams, and `next-auth` for GitHub OAuth
session state. Every page in `web/app/` is a `'use client'` component — there are no
Server Components doing data fetching anywhere in this app; every request goes through
either `useSWR` or a plain `fetch`, hitting the Route Handlers documented in
[24-api.md](24-api.md), which are themselves the boundary into `@renderright/core`
(the orchestration engine covered in [10-orchestrator.md](10-orchestrator.md) and
[11-state-machine.md](11-state-machine.md)).

## 1. Root layout and Providers

`web/app/layout.tsx` is the one non-client file in the tree. It exports the page
`metadata` (`title: 'RenderRight'`, `description: 'Deterministic visual-bug detection
and repair, made visible.'` — this exact string reappears verbatim as the landing page's
subtitle) and renders:

```tsx
<html lang="en">
  <body className="min-h-screen bg-background font-sans antialiased">
    <Providers>{children}</Providers>
  </body>
</html>
```

No `next/font` loading happens here — `font-sans` resolves through
`tailwind.config.ts`'s `fontFamily.sans` stack (`Inter, ui-sans-serif, system-ui, ...`),
so Inter is expected to be available globally rather than bundled by this file. There is
no `error.tsx` or `loading.tsx` sibling anywhere in the route tree.

`web/components/Providers.tsx` is deliberately minimal:

```tsx
export function Providers({ children }) {
  return <SessionProvider>{children}</SessionProvider>;
}
```

It exists for exactly one reason: `next-auth/react`'s `SessionProvider`, wrapped once at
the root, is the entire reason `useSession()` works inside `GithubRepoPicker` further
down the tree. See [25-authentication.md](25-authentication.md) and
[27-oauth.md](27-oauth.md) for what that session actually contains.

Every page shares one shell: `<div className="min-h-screen"><TopBar /><main
className="container ...">...</main></div>`. `web/components/TopBar.tsx` is the one
component in this chapter that is *not* `'use client'` — a plain server-renderable
header with a brand mark (`h-2 w-2 rounded-full bg-primary` dot + "RenderRight", linking
to `/`) and three nav links: "New Analysis" (`/`), "Previous Runs" (`/runs`), "Settings"
(`/settings`). There is no active-route highlighting and no sidebar or breadcrumb —
`TopBar` is the only cross-page navigation surface in the product.

## 2. Page inventory

```
/                                  Landing — mode select → repo select → URL → Analyze
/analyze/[runId]                   Live run — SSE timeline + pipeline graph + live preview
/analyze/[runId]/results           Completion screen → tabbed dashboard
/runs                              Previous Runs list (persisted JSON records)
/settings                          AI provider connection management
```

### `/` — `web/app/page.tsx`

The entire mode-selection → repository-selection → target-URL → analyze flow lives in
one client component. Its state and behavior are covered in full in
[§3, the two-mode flow](#3-the-landing-pages-two-mode-flow), below. Data fetching here is
a single `useSWR<NativePickerStatus>('/api/filesystem/native-picker-status', fetcher)`
call, used only to decide whether to show a "Cloud" badge and which branch of
`LocalProjectPicker` to render — the actual native-dialog interaction is a plain `fetch`
inside `LocalProjectPicker` itself, not SWR (it's a one-shot user-triggered action, not
data to keep fresh).

### `/analyze/[runId]` — `web/app/analyze/[runId]/page.tsx`

The live-run page. Next.js 15 passes route params as a `Promise`, unwrapped with React's
`use()` hook: `const { runId } = use(params)`. Two data sources feed this page, and they
hand off to each other exactly once:

- An `EventSource` opened in a `useEffect` against `/api/analyze/[runId]/stream`,
  accumulating `TransitionLogEntry` objects into local `transitions` state as `transition`
  events arrive, and flipping local `streamDone` to `true` on the `done` event (after
  which the source is closed).
- `useSWR<RunRecord>(streamDone ? '/api/analyze/${runId}/result' : null, fetcher, {
  refreshInterval: 0 })` — the SWR key is `null` (meaning: do nothing) for as long as the
  run is still live, and only becomes the real result URL once `streamDone` flips,
  triggering exactly one fetch. There is no polling anywhere on this page — progress is
  carried entirely by the SSE stream, and the final persisted record is fetched exactly
  once, on the stream's own `done` signal.

`displayTransitions = record?.transitions.length ? record.transitions : transitions`:
once the persisted record has loaded, it becomes the source of truth (guarding against
any transitions that arrived in the gap between the stream's `done` event and the SWR
fetch actually resolving); until then, the locally accumulated live array is used. This
same `displayTransitions` array is passed, unmodified, to `PipelineGraph` and
`EngineeringTimeline` — both render purely as a function of it, with no separate
progress model of their own. Once `streamDone`, the header swaps a "Running…" spinner
badge for a `<Button asChild><Link href='/analyze/${runId}/results'>View Results</Link></Button>`.

### `/analyze/[runId]/results` — `web/app/analyze/[runId]/results/page.tsx`

The results dashboard. Two SWR hooks: `useSWR<RunRecord>('/api/analyze/${runId}/result',
fetcher)` (unconditional this time — unlike the live page, there is no reason to defer
this fetch) and `useSWR<AiSettingsStatus>('/api/settings/ai', fetcher)`, used purely to
gate the Design Review call-to-action on whether an AI provider is configured. Every
mutating action on this page follows the same shape — `fetch` a POST, then `await
mutate()` to re-pull the SWR cache rather than optimistically updating local state:
`handleCreatePr` (`POST /api/analyze/[runId]/pr`), `handleStartDesignReview` (`POST
/api/analyze/[runId]/design-review`), `handleStartImplement` (`POST
/api/analyze/[runId]/design-review/[id]/implement`), and `handleConfirmImplementPr`
(`POST /api/analyze/[runId]/design-review/[id]/confirm-pr`, wrapped in a `confirmingPr`
boolean). `handleImplement(recommendation)` is the one purely-local handler — it just
sets `implementDialogRecommendation`, which is what actually opens `ImplementDialog`.

The page renders one of four states, in strict precedence order:

1. `!record` — a full-page centered spinner.
2. `record` but `!record.executiveSummary` — "This run hasn't finished analysis yet."
   with a link back to the live `/analyze/[runId]` timeline. This is a real edge case,
   not defensive-programming boilerplate: it covers the gap between the stream's `done`
   event and the executive summary actually having been computed and persisted.
3. `record.executiveSummary` present but local `showDetails` is still `false` — renders
   `CompletionScreen`.
4. `showDetails === true` — the full tabbed dashboard.

Full composition of state 4 is covered in [§5](#5-the-results-page), below.

### `/runs` — `web/app/runs/page.tsx`

The Previous Runs list. `useSWR<RunRecord[]>('/api/runs', fetcher)`, no route params, no
other data source. The component carries a load-bearing doc comment explaining why this
page requires no special "replay" logic:

> "Previous Runs page (Additional Product Requirement #7): every past analysis, read
> directly from its persisted JSON file — reopening one replays its real Engineering
> Timeline and revisits all of its evidence via `/analyze/[runId]` without rerunning
> anything (that route already falls back to the persisted record once its live SSE
> subscription reports done, which happens immediately for a run no longer in the
> in-memory registry)."

In other words: clicking into an old run from this list still lands on
`/analyze/[runId]`, which still opens a fresh `EventSource`. For a run that finished
minutes or days ago, the server's run registry no longer has an active subscriber slot
for it, so it emits `done` essentially immediately — and the live page's own "fall back
to the persisted `RunRecord` once done" logic, built for the ordinary live-run case,
transparently handles the historical case too. There is no second code path for
"reopen a finished run" anywhere in this codebase; it's the same mechanism, hit from a
different starting condition.

Each row is a `Card` wrapped in a `Link`, routing to `/analyze/[runId]` if the run's
`status` is still `'running'` or `/analyze/[runId]/results` otherwise. `STATUS_VARIANT`
maps `complete|error|running` to badge variants `success|destructive|secondary`;
`HEALTH_LABEL_STYLES` maps `Excellent`/`Good` → `text-success`, `Fair` → `text-warning`,
`Needs Attention` → `text-destructive` (a mapping redefined independently in three
different files — see [§7](#7-the-design-system) for the duplication note).

### `/settings` — `web/app/settings/page.tsx`

The AI Connections page — "the only place a user ever configures Design Review's AI
provider," per its own JSDoc, which continues:

> "Nothing here mentions an environment variable; a not-yet-configured state reads 'No
> AI provider has been configured,' never a missing-variable error."

This is a deliberate framing choice, covered fully in [26-byok.md](26-byok.md): whatever
storage mechanism actually backs this (env var, secret store) is never named in the UI.
The vocabulary is "connection," matching the GitHub OAuth flow's own "Connect GitHub"
language.

Data: `useSWR<AiSettingsStatus>('/api/settings/ai', fetcher)`. A `useEffect` seeds local
`selectedProvider`/`model` state from the server response when it arrives, but
deliberately never seeds `apiKey` — the real secret key is never sent back to the
client at all; `AiSettingsStatus` only ever exposes `apiKeyLastFour`. Three handlers,
each POST/DELETE-then-`mutate()`: `handleTest` (`POST /api/settings/ai/test`),
`handleSave` (`POST /api/settings/ai`, then clears the local `apiKey` field),
`handleRemove` (`DELETE /api/settings/ai`).

The provider picker is driven by `AI_PROVIDER_OPTIONS` in `web/lib/aiProviderCopy.ts` —
four entries (`gemini`, `anthropic`, `openai`, `openrouter`), each with a label, an
optional "Recommended" badge (only `gemini` is marked recommended, with copy noting its
free tier), a description, and a `getKeyUrl` for an external "Get a {label} key" link.
That file's own comment states the same non-leaking principle a second time: "Plain
product copy for each provider — the Settings page never mentions an environment
variable name."

The page repeats, near-verbatim, the same "the deterministic core needs nothing here"
message that also appears on the landing page: *"The deterministic pipeline (detection,
repair, verification, the Engineering Timeline, GitHub) works fully without one — only
Design Review needs this."* This repetition is intentional, not accidental duplication —
see [§7](#7-deliberate-ux-decisions-in-the-codes-own-words).

## 3. The landing page's two-mode flow

`web/app/page.tsx` is the canonical implementation of RenderRight's two execution
environments — Local Development and GitHub Repository — described conceptually in
[28-local-vs-cloud.md](28-local-vs-cloud.md). This section covers the UI flow itself;
for the native-OS-dialog mechanics (per-platform spawn commands, validation rules,
availability detection), see that chapter rather than this one.

### State

| State | Type | Notes |
|---|---|---|
| `mode` | `RepositorySourceMode \| null` (`'local' \| 'github'`) | Nothing selected initially |
| `nativePickerStatus` | `NativePickerStatus` (via SWR) | Whether this server can spawn a native folder dialog |
| `selectedLocalRepo` | `RepositorySummary \| null` | Set only via the native dialog — never a hardcoded or auto-scanned list |
| `urlMode` | `UrlMode` (`'local-dev' \| 'deployed'`) | Default `'local-dev'` |
| `selectedGithubRepo` | `GithubRepositorySummary \| null` | Set only via `GithubRepoPicker` |
| `targetUrl` | `string` | Default `''` |
| `starting` | `boolean` | In-flight state for the Analyze click |

The comment attached to `selectedLocalRepo` is worth quoting directly, because it rules
out three plausible-sounding alternative designs in one sentence: *"Local mode state —
the user explicitly browses and picks one folder; there is no auto-scanned list, no
hardcoded repository, no recent-repositories memory (Part 1)."*

`readyToAnalyze` is derived, not stored: for local mode it's
`Boolean(selectedLocalRepo && targetUrl)`; for GitHub mode,
`Boolean(selectedGithubRepo && targetUrl)`.

### The flow, step by step

```mermaid
flowchart TD
    Start([User lands on /]) --> Probe[useSWR probes\n/api/filesystem/native-picker-status]
    Probe --> Choose{"1. How are you working?\nModeCard × 2"}
    Choose -->|Local Development| SetLocal[mode = 'local'\nclear selectedGithubRepo]
    Choose -->|GitHub Repository| SetGithub[mode = 'github'\nclear selectedLocalRepo\nforce urlMode = 'deployed']

    SetLocal --> LPP["2. Project Folder\nLocalProjectPicker"]
    LPP -->|nativePickerAvailable === undefined| Checking["Checking this environment…"]
    LPP -->|available === false| Desktop["RenderRight Desktop card:\ngit clone instructions"]
    LPP -->|available === true| Browse["Browse for Project\nPOST /api/filesystem/browse-native"]
    Browse -->|cancelled| Browse
    Browse -->|validation failure| BrowseErr[destructive alert + retry]
    Browse -->|ok| RepoCard["RepositoryCard\n(read-only display)"]

    RepoCard --> LocalUrl["3. Target URL\nTabs: Local Dev Server / Deployed URL\nauto-fills from suggestedLocalUrl"]

    SetGithub --> GRP["2. Select a repository\nGithubRepoPicker"]
    GRP -->|no OAuth app configured| OAuthWarn["'GitHub sign-in isn't set up\non this server yet'"]
    GRP -->|not signed in| SignIn["signIn('github')"]
    GRP -->|signed in| RepoList["searchable list of the account's\nreal repositories"]
    RepoList -->|select| GithubUrl["3. Website\nplain text input +\nRepository/Website info grid\n(never cross-validated)"]

    LocalUrl --> Ready{readyToAnalyze}
    GithubUrl --> Ready
    Ready -->|true| Analyze["Analyze button\nPOST /api/analyze"]
    Analyze --> Push["router.push('/analyze/' + runId)"]
```

Numbered UI sections mirror the on-screen headings:

1. **Header.** "RenderRight" title; once `nativePickerStatus` has loaded and reports
   `!available`, a small "Cloud" pill badge (`Cloud` icon) appears next to the title. A
   helper line reiterates the optional-AI framing: *"Detection, repair, and verification
   work out of the box. GitHub and an AI provider are both optional — connect them below
   or later from Settings."*, linking to `/settings`.
2. **"1. How are you working?"** — two `ModeCard`s (`FolderCog` for Local Development,
   `Github` for GitHub Repository) in a `grid sm:grid-cols-2`. Both are always equally
   clickable; see [§7](#7-deliberate-ux-decisions-in-the-codes-own-words) for why that's
   a deliberately enforced invariant rather than an accident.
3. **"2. Project Folder"** (local) / **"2. Select a repository"** (github) — renders
   `LocalProjectPicker` or `GithubRepoPicker` depending on `mode`.
4. **"3. Target URL"** (local, only once `selectedLocalRepo` is set) — a Radix `Tabs`
   pair bound to `urlMode`: "Local Development Server" and "Deployed URL". Switching to
   `local-dev` refills `targetUrl` from `selectedLocalRepo.suggestedLocalUrl` if present;
   switching to `deployed` clears it. Below the tabs is a hand-styled raw `<input>` (this
   file does not use the shadcn `Input` primitive anywhere), with placeholder
   `http://localhost:5173` or `https://your-app.example.com` depending on `urlMode`.
5. **"3. Website"** (github, only once `selectedGithubRepo` is set) — a plain text input
   for the deployed URL, plus a two-column info grid showing "Repository"
   (`selectedGithubRepo.fullName`, `font-mono`) and "Website" (`targetUrl`, truncated).
   The code carries an explicit comment marking this as intentional:
   `{/* Part 2: displayed plainly, never cross-validated against each other. */}` — the
   product never checks that the entered deployed URL is actually where this GitHub
   repository is hosted. It's shown side by side purely so the user can eyeball
   consistency themselves.
6. **Analyze button** — rendered once `mode` is truthy, `size="lg"`,
   `disabled={!readyToAnalyze || starting}`, a spinning `Loader2` while `starting`.

`selectLocalRepo(repository)` sets `selectedLocalRepo` and, if `urlMode === 'local-dev'`
and the repository carries a `suggestedLocalUrl`, auto-fills `targetUrl` from it.
`handleAnalyze()` guards on `readyToAnalyze`, builds a `StartAnalysisInput`
discriminated-union body (`{ source: 'local', repositoryPath, targetUrl, urlMode }` or
`{ source: 'github', githubOwner, githubRepoName, githubDefaultBranch, targetUrl }`),
`POST`s to `/api/analyze`, reads `{ runId }` back, and calls
`router.push('/analyze/${runId}')`. There is no error handling on a failed fetch — if the
POST itself fails, the router simply never navigates and the button becomes clickable
again with no toast or inline error, a real gap worth knowing about rather than assuming
handled.

`LocalProjectPicker` and `GithubRepoPicker` are the two components filling step 2/3; both
are covered fully by [28-local-vs-cloud.md](28-local-vs-cloud.md) (native dialog
mechanics) and [27-oauth.md](27-oauth.md) (OAuth session state) respectively. In brief,
on the UI side: `LocalProjectPicker` branches into three render states —
`nativePickerAvailable === undefined` ("Checking this environment…"), `false` (the
"RenderRight Desktop" card, showing the exact `git clone` / `npm install` / `npm run dev
--workspace=web` commands and confirming `richrebellion7/renderright` as the real GitHub
org/repo), and `true` (the actual "Browse for Project" drop-zone-styled button, which
calls `POST /api/filesystem/browse-native`). A selected local repository renders as a
read-only `RepositoryCard` — never itself clickable, selection only ever happens through
the native dialog — showing a capability-tier badge (`'full-analysis'` vs
`'visual-detection-only'`, success/`CheckCircle2` or secondary/`Eye` respectively), git
branch or a "Not a Git repository" warning, detected framework, and a closing "Ready for
analysis" line shown regardless of tier. `GithubRepoPicker` branches on
`useSWR<GithubSessionStatus>('/api/github/session', fetcher)`'s `oauthConfigured` flag,
then on `useSession()`'s status, then renders a client-side-filterable, scrollable list of
the signed-in account's real repositories (`private` ones tagged with a `Lock` badge) —
its own class comment states the constraint plainly: *"sign in, then pick from the
authenticated account's real repositories — never a typed owner/repo, never a token."*

## 4. The live-analysis-to-results journey

Three components render live pipeline state, all fed from the exact same data:

### `EngineeringTimeline`

Props: `{ transitions: TransitionLogEntry[] }`. This is the single most important
component in the results experience, and its own class JSDoc says so directly:

> "The permanent Engineering Timeline (Section 12/14-15) — a chronological activity feed
> styled after GitHub Actions' job log / Linear's activity feed. Not a loading view that
> gets replaced: this same component renders identically live during a run and when
> revisited afterward (Additional Product Requirement #7), since both read from the exact
> same transitions array (streamed live, or loaded from the persisted JSON record)."

It is instantiated at two call sites — `/analyze/[runId]` (fed the live `transitions`
array accumulated from SSE) and the Results page's Timeline tab (fed
`record.transitions` from the persisted `RunRecord`) — with zero divergent behavior
between them. Local state is just `expanded: Set<number>`, an index-based multi-expand
set. Empty state reads "Waiting for the run to start…"; otherwise each row is a
collapsible `<li>` — chevron, monospace `toLocaleTimeString()` timestamp, `entry.toState`
(red if `'ERROR'`), and the truncated `entry.event`. Expanding a row dumps
`<pre>{JSON.stringify(entry.payload, null, 2)}</pre>` verbatim — full transparency into
the raw transition payload, unmassaged beyond pretty-printing.

### `PipelineGraph`

Props: `{ transitions: TransitionLogEntry[] }`. Comment: *"A compact, at-a-glance graph
of every engine stage — complements the Engineering Timeline rather than replacing it
(Additional Product Requirement #6)."* It calls `deriveStageStatuses(transitions)` from
`web/lib/pipelineStages.ts`, which defines the canonical 8-stage pipeline this graph
renders as numbered circular badges connected by bars:

```
capture → detect → locate → plan → repair → review → verify → github
'Capture' 'Detect' 'Locate' 'Plan' 'Repair' 'Review' 'Verify' 'GitHub'
CAPTURING_BASELINE  DETECTING  LOCATING  PLANNING  REPAIRING  REVIEWING  VERIFYING  PR_GENERATION
```

`deriveStageStatuses` walks the transitions array once: on each transition whose
`toState` matches a known stage, every earlier stage is marked `completed` and that stage
`active`. A `toState === 'COMPLETE'` forces all 8 to `completed`. A `toState === 'ERROR'`
with no later `COMPLETE` marks only the highest-reached stage `failed`, leaving earlier
stages `completed` and later ones `pending`. Its own comment: *"Derives the compact
Pipeline Graph's per-stage status (Additional Product Requirement #6) purely from the
same real transitions the Engineering Timeline already renders — no separate progress
model, no simulated stages."* `pending|active|completed|failed` map to
`bg-secondary`/`bg-primary animate-pulse`/`bg-success`/`bg-destructive` respectively,
with completed/failed stages swapping their number for a `Check`/`X` icon.

### `LivePreviewPanel`

Props: `{ transitions: TransitionLogEntry[] }`. Comment: *"Real pipeline artifacts only
— never a simulated visual (Additional Product Requirement #2)."* All logic lives in
`deriveLivePreview(transitions)` (`web/lib/livePreview.ts`), which scans the transitions
array **backwards**: a `VERIFICATION_PASSED` event, if any exists, always wins and
produces a `{ kind: 'verification', label: 'Verified: {groupId}', before, after }` frame
from the payload's before/after screenshot paths. Failing that, it falls back to the most
recent `CAPTURE_COMPLETE` (plus the most recent `DETECTION_COMPLETE` if present),
producing a `{ kind: 'captures', ... }` frame — for each captured screenshot, it computes
detector bounding-box overlays as percentages of a known viewport size (mobile 390×844,
desktop 1440×900, fallback 1440×900) by matching a `DetectedIssue.elementSelector`
against the capture's own `elements[].selector`. Rendering: no frame → "Waiting for the
first capture…"; `verification` → a success-labeled before/after image pair;
`captures` → up to two screenshots with absolutely-positioned
`border-2 border-destructive bg-destructive/10` boxes drawn at the computed percentage
coordinates, `title={box.issueType}` for a hover tooltip.

Together, these three components mean progress on the live-run page is never a
percentage or a fake progress bar — it is entirely a real-time projection of the same
`transitions` array the persisted `RunRecord` eventually stores, following the state
machine walked in [09-pipeline.md](09-pipeline.md) and
[11-state-machine.md](11-state-machine.md).

## 5. The results page

Once `showDetails` flips to `true`, `ResultsPage` renders a header (`Results —
{record.repositoryName}`; a page-level "Create Pull Request" button gated on
`record.verifiedRepairs.length > 0`, its label flipping to "Pull Request Created" once
`githubOutcome?.kind === 'pull-request'`) followed by a three-tab `Tabs
defaultValue="results"`.

### Results tab

`ExecutiveSummaryCard` (a server component — no hooks, no client state), captioned by
its own comment: *"Deterministically templated — no AI anywhere in this card
(Additional Product Requirement #1)."* It renders a large `tabular-nums` health score
colored by label, `summary.summarySentence` (a backend-generated string, not authored in
this component), and a three-stat grid: Issues Detected, Verified Repairs, Design
Recommendations.

Below it, "Mandatory Fixes (N)" and one `MandatoryFixCard` per `record.verifiedRepairs`
(or a plain "No repairs were automatically verified this run." if empty). Each
`MandatoryFixCard`'s own comment: *"One card per VerifiedRepair — before/after
screenshots + slider, reasoning, code location, confidence, and the full deterministic
'Explain this Fix' reasoning chain (Additional Product Requirement #8)."* Its title is
`{primaryDetectorType} · {repair.group.codeLocation.componentName}`, with a green
"Verified" badge. Body: `repair.group.hypothesizedRootCause`; a responsive two-column
pairing of a static 2×2 before/after screenshot grid against an interactive
`BeforeAfterSlider` fed the same two URLs; a metadata row (`Strategy`, `Confidence`,
`Target` file); a `DiffViewer` of `repair.patch.diff`; and a ghost "Explain this Fix"
toggle revealing `buildFixExplanation(repair)`'s ordered list of `{ stage, summary,
details }` reasoning steps.

`BeforeAfterSlider` (props `{ beforeUrl, afterUrl }`) is a draggable comparison widget:
`position` (0–100) drives a clipped div containing the `before` image (`width:
${position}%`) layered over the full-bleed `after` image, with a `bg-primary` divider
line at `left: ${position}%` and a circular drag handle. Interaction is mouse-only —
`onMouseDown`/`onMouseMove`/`onMouseUp`/`onMouseLeave`, no touch handlers — so it is not
draggable on touch devices, a real gap.

`DiffViewer` (props `{ diff, targetFile }`) wraps the third-party
`react-diff-viewer-continued` package. `splitUnifiedDiff(diff)` reconstructs approximate
before/after file bodies from the unified diff string (skip metadata lines, `-` lines
into `before` only, `+` lines into `after` only, unprefixed context lines into both), then
renders `<ReactDiffViewer oldValue={before} newValue={after} splitView={false}
useDarkTheme={false} .../>` under a header bar showing the monospace `targetFile` name.
`useDarkTheme={false}` is hardcoded — the diff panel does not follow the app's dark theme
even when the CSS variables flip. `DiffViewer` and `BeforeAfterSlider` are the two
"evidence" components reused identically across `MandatoryFixCard` and `ImplementDialog` —
intentionally, so an AI-proposed change that has passed Reviewer and been verified to
build/render is presented with exactly the same visual credibility as a fully
deterministic repair.

### Design Review tab

Branches on `record.designReviewStatus`:

- **`'not-started'`**: an explanatory panel — *"Get expert subjective feedback on
  spacing, typography, hierarchy, consistency, and visual balance — five real,
  category-scoped reviews from your configured AI provider, grounded in this run's
  actual screenshots."* If the AI status SWR reports `!configured`, a message points to
  `/settings` instead of a button; otherwise a "Run Design Review" button (disabled
  while `startingDesignReview`) calls `handleStartDesignReview`.
- **`'running'`**: renders `<DesignReviewPanel runId={runId} onDone={() => mutate()} />`.
- **`'complete'`**: `record.designReviewError` if present (destructive box); "No design
  recommendations were raised for this run." if the array is empty with no error;
  otherwise one `DesignRecommendationCard` per recommendation.

`DesignReviewPanel` (props `{ runId, onDone }`) drives a second, independent
`EventSource` against `/api/analyze/[runId]/design-review/stream` — its own class JSDoc:

> "The Design Review Progress Panel — five real, sequential Claude calls, each shown as
> it genuinely happens (Additional Product Requirement #9). Every reasoning fragment
> rendered here is a real streamed delta from the model; there is no simulated typing
> animation or fabricated delay anywhere in this component."

(Note: the comment names "Claude" specifically even though the actual provider is
whichever of `gemini|anthropic|openai|openrouter` is configured in Settings — see
[26-byok.md](26-byok.md) — most likely because the comment predates or assumes the
multi-provider abstraction, or describes the reference implementation.) State is a
`Record<DesignReviewCategory, CategoryState>` across the fixed sequence `spacing,
typography, hierarchy, consistency, visual-balance`, each starting `pending`. A `category`
SSE event updates one category functionally — critically, `reasoning` is **appended**
(`current.reasoning + data.reasoningDelta`), a genuine token-streaming display, not a
replace. A `done` event closes the source and calls the parent's `onDone` (via an
`onDoneRef` mirror, so the effect never needs `onDone` in its dependency array and never
reconnects the stream on parent re-renders). Rendered per category: a status icon
(`CircleDashed`/spinning `Loader2`/`CheckCircle2`/`XCircle`), a recommendation count once
completed, and — while streaming — a live scrollable preformatted box of the accumulating
reasoning text.

`DesignRecommendationCard` (props `{ recommendation, onImplement }`) carries the sharpest
philosophical line in the whole UI:

> "One card per DesignRecommendation — always clearly marked as a subjective opinion,
> never a detected bug (Section 6). 'Implement' hands off to Phase 4's AI-generated
> repair flow; it is never automatic and never conflated with the deterministic
> Mandatory Fixes above it on the Results page."

Every card carries a hardcoded, always-visible uppercase caption directly under its
title: **"Recommendation, not a bug."** Clicking "Implement" calls `onImplement`, which
`ResultsPage` uses purely to set `implementDialogRecommendation` and open the dialog —
nothing about implementing happens synchronously inside the card itself.

`ImplementDialog` is the most stateful piece of UI in the results experience, built on
Radix `Dialog`. Its `status`/`outcome`/`errorMessage`/`prOutcome` are all controlled from
the parent's `record.implementResults[recommendationId]`, not local state. Its one
`useEffect` exists to solve a specific Radix limitation, documented verbatim:

> "Radix's onOpenChange only fires on user-driven close actions (Esc, overlay click, the
> close button) — it never fires when a parent flips the controlled `open` prop from
> outside, which is how this dialog is opened (clicking 'Implement' sets parent state,
> there is no DialogTrigger). Starting the flow has to react to `open` itself."

A `useRef<string | null>` (not state, to avoid a re-render loop) keyed to
`recommendation.id` guards against re-firing `onStart()` on incidental re-renders while
the dialog stays open for the same recommendation; it resets to `null` on close so a
future reopen (even for the same recommendation) fires `onStart` again. Render branches
on `status`: `idle`/`running` show a spinner and the sentence *"Generating a real code
change, running it through Reviewer's structural checks, and provisioning a patched
instance to confirm it builds and renders. This takes a moment."* — a one-sentence
summary of the actual backend pipeline for this flow (patch generation → Reviewer →
provisioned build/render verification, mirroring [18-repair-engine.md](18-repair-engine.md),
[19-reviewer-engine.md](19-reviewer-engine.md), and
[20-verification-engine.md](20-verification-engine.md)). `error` shows `errorMessage` in
a destructive box. `done` branches again on `outcome.kind`: `'no-code-location'`,
`'patch-generation-failed'`, `'no-op'` each show only `outcome.detail`;
`'review-rejected'` shows the Reviewer's `concerns` plus the rejected `DiffViewer` anyway
(transparency, even on rejection); `'environment-error'` shows the build/render failure
plus the failed patch's `DiffViewer`; `'implemented'` shows a success badge,
`outcome.explanation`, the same Before/After grid + `BeforeAfterSlider` + `DiffViewer`
combo `MandatoryFixCard` uses, and either a link to an already-opened PR or a
**"Confirm & Create Pull Request"** button — the dialog's own doc comment reiterates
that a PR is only ever opened on this explicit click, never automatically.

### Engineering Timeline tab

`<EngineeringTimeline transitions={record.transitions} />` — the same component
instantiated on the live page, fed the persisted array instead of the live one.

### `CompletionScreen`

A pure presentational server-renderable component (props: `{ executiveSummary,
githubOutcome?, onViewDetails }`), gated by `!showDetails`. Comment: *"Shown right after
analysis completes, before navigating to the detailed dashboard (Additional Product
Requirement #10)."* Centered card: a large `CheckCircle2`, "Analysis Complete" / "Here's
what RenderRight found.", a giant health score + label, a 2×2 stat grid (Issues Detected,
Verified Repairs, Design Recommendations, Pull Request Status via
`githubStatusLabel(outcome)` — `undefined` → "Not yet requested", `'pull-request'` →
"Pull Request opened", `'issue'` → "Issue opened", otherwise the outcome's raw `reason`
string), and a full-width "View Full Dashboard" button. This is the first thing a user
sees after a run finishes — a deliberate moment of closure before the denser tabbed
dashboard, rather than dropping the user straight into three tabs of data.

## 6. Component hierarchy overview

```mermaid
flowchart TD
    RootLayout --> Providers["Providers (SessionProvider)"]
    Providers --> Landing["/ LandingPage"]
    Providers --> Analysis["/analyze/[runId] AnalysisPage"]
    Providers --> Results["/analyze/[runId]/results ResultsPage"]
    Providers --> Runs["/runs PreviousRunsPage"]
    Providers --> Settings["/settings SettingsPage"]

    Landing --> TB1[TopBar]
    Landing --> MC[ModeCard × 2]
    Landing --> LPP[LocalProjectPicker]
    LPP --> RC[RepositoryCard]
    Landing --> GRP[GithubRepoPicker]
    Landing --> T1["Tabs (urlMode toggle)"]

    Analysis --> TB2[TopBar]
    Analysis --> PG["PipelineGraph\n(deriveStageStatuses)"]
    Analysis --> ET1[EngineeringTimeline]
    Analysis --> LPV["LivePreviewPanel\n(deriveLivePreview)"]

    Results --> TB3[TopBar]
    Results --> CS["CompletionScreen\n(pre-showDetails)"]
    Results --> T2["Tabs (post-showDetails)"]
    T2 --> ESC[ExecutiveSummaryCard]
    T2 --> MFC["MandatoryFixCard ×N"]
    MFC --> BAS1[BeforeAfterSlider]
    MFC --> DV1[DiffViewer]
    T2 --> DR{"Design Review status"}
    DR -->|not-started| CTA["CTA / Settings link"]
    DR -->|running| DRP[DesignReviewPanel]
    DR -->|complete| DRC["DesignRecommendationCard ×N"]
    DRC -->|Implement click| ID[ImplementDialog]
    ID --> BAS2[BeforeAfterSlider]
    ID --> DV2[DiffViewer]
    T2 --> ET2["EngineeringTimeline\n(same component, persisted data)"]

    Runs --> TB4[TopBar]
    Runs --> Card1["Card / Badge"]

    Settings --> TB5[TopBar]
    Settings --> Card2["Card family / Badge / Button"]
```

`ui/*` primitives (`Badge`, `Button`, the `Card` family, `Dialog*`, `Progress`,
`Tabs*`) sit at the leaves everything above composes from.

## 7. The design system

`web/components/ui/*` follows the standard shadcn/ui "copy into your repo" pattern:
Radix UI primitives wherever real interactivity or accessibility semantics are needed,
variant maps built with `class-variance-authority` (`cva`), and class merging via `cn()`
(`web/lib/utils.ts`):

```ts
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
```

`clsx` resolves conditional/array/object class inputs into one string; `twMerge` then
resolves conflicting Tailwind utilities so a consumer-passed `className` reliably
overrides a component's own defaults. Every component that accepts a `className` prop or
applies conditional styling uses it.

- **`badge.tsx`** — `variant: default | secondary | destructive | success | warning |
  outline`. `success` and `warning` are RenderRight-specific additions on top of stock
  shadcn/ui, added specifically to carry health/status semantics (`runs/page.tsx`,
  `ExecutiveSummaryCard`, `CompletionScreen`, `DesignRecommendationCard`'s severity
  badge, `RepositoryCard`, `SettingsPage`). `Badge` renders as a `<div>`, not a
  `button`/`span`.
- **`button.tsx`** — `variant: default | destructive | outline | secondary | ghost |
  link`, `size: default | sm | lg | icon`. Uses `@radix-ui/react-slot`'s `Slot` for the
  `asChild` pattern (`<Button asChild><Link .../></Button>`, used by the live page's
  "View Results" button).
- **`card.tsx`** — `Card`, `CardHeader`, `CardTitle` (`<h3>`), `CardDescription`,
  `CardContent`, `CardFooter`. `CardFooter` is defined but has no observed consumer
  anywhere in the app — a prepared-but-unused primitive.
- **`dialog.tsx`** — wraps `@radix-ui/react-dialog`. `DialogContent` is centered,
  `max-w-2xl`, `max-h-[90vh] overflow-y-auto` — the scroll ceiling that lets
  `ImplementDialog`'s potentially long before/after-plus-diff content fit. It's the only
  observed consumer of these primitives.
- **`progress.tsx`** — wraps `@radix-ui/react-progress`, animated via `translateX` (the
  standard Radix technique for GPU-accelerated fill animation). Not imported by any page
  or component in the app — superseded in practice by `PipelineGraph`'s discrete stage
  badges and `EngineeringTimeline`'s log entries, but left in the library.
- **`tabs.tsx`** — wraps `@radix-ui/react-tabs`. Used two different ways: the landing
  page uses only `Tabs`/`TabsList`/`TabsTrigger` as a controlled segmented toggle for
  `urlMode` (the actual conditional content is plain JSX, never Radix's
  `TabsContent`); the Results page uses the full `Tabs`/`TabsList`/`TabsTrigger`/
  `TabsContent` set as genuine content panels.

Loading states are uniformly a spinning `Loader2` (`animate-spin`) — never a skeleton,
never the unused `Progress` bar. Numeric values (health scores, stat counts) consistently
carry `tabular-nums` for stable digit alignment; raw technical strings (paths, URLs, run
IDs, timestamps) consistently carry `font-mono`. Icons come exclusively from
`lucide-react`, color-paired by convention with status: destructive =
red/`AlertTriangle`/`XCircle`, success = green/`CheckCircle2`, warning = amber/
`AlertTriangle`. `HEALTH_LABEL_STYLES`/`LABEL_STYLES` (the health-label-to-color mapping)
is reimplemented independently in `runs/page.tsx`, `ExecutiveSummaryCard`, and
`CompletionScreen` rather than shared from one module — a minor, low-risk duplication
worth knowing about if the health-label taxonomy ever changes.

### Theming

`web/app/globals.css` defines the entire theme as HSL-triple CSS custom properties
(consumed as `hsl(var(--x))`), under a header comment: *"Design language (Section 4/13):
neutral palette, single accent, no gradients, no neon. Accent is a single restrained blue
used sparingly (primary actions, active pipeline stage, links) — everything else stays
neutral gray."* Light theme: `--primary: 221 70% 46%`; `--secondary`, `--muted`, and
`--accent` all share the single value `220 14% 96%` — one neutral gray filling three
distinct semantic roles. `--success: 142 65% 34%`, `--warning: 38 92% 42%`,
`--destructive: 0 72% 51%`, `--radius: 0.625rem`.

Dark mode is defined twice, identically: an explicit `:root[data-theme='dark']` opt-in,
and `@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) { ... } }` —
OS-level dark mode applies automatically unless the user has explicitly forced light mode
via `data-theme='light'` (explicit override beats system preference; system preference
is respected by default otherwise).

There is a real mismatch worth flagging to anyone touching this area:
`tailwind.config.ts` sets `darkMode: ['class']` (class-strategy), but `globals.css`
actually switches themes via the `data-theme` attribute and a media query — never a
`.dark` class. Tailwind's `dark:`-prefixed utilities (which require a `.dark` class
ancestor) would not activate under this setup as configured, and in practice no component
in the codebase uses a `dark:` utility at all — theming is carried entirely by the CSS
custom properties reacting to `data-theme`/`prefers-color-scheme`, independent of
Tailwind's own dark-mode machinery. `DiffViewer` is the one component that explicitly
opts out of dark mode altogether (`useDarkTheme={false}`, hardcoded), so the diff panel
will look inconsistent in a dark-themed session. `tailwind.config.ts` wires every
semantic color (`border`, `input`, `ring`, `background`, `foreground`, `primary`,
`secondary`, `destructive`, `muted`, `accent`, `card`, `success`, `warning`, and each
`-foreground` pair) to `hsl(var(--x))`, and derives `borderRadius.lg/md/sm` from the
single `--radius` token.

## 8. Data fetching patterns

Two distinct patterns cover every data need in this app, chosen per the shape of the
data:

**SWR** (`useSWR`) is used for anything that is fetched, cached, and potentially
revalidated — a GET that returns a snapshot of server state. Every page uses it for its
primary data (`RunRecord`, `RunRecord[]`, `AiSettingsStatus`, `NativePickerStatus`,
`GithubSessionStatus`, `GithubRepositorySummary[]`). Two idioms recur:

- **Conditional keying to defer a fetch** — `useSWR(condition ? url : null, fetcher)`.
  The live-run page's result fetch is keyed `null` until `streamDone`; `GithubRepoPicker`
  keys its repository list fetch on `session` so it never calls an authenticated endpoint
  before sign-in. Passing `null` as the key is SWR's built-in "don't fetch yet" signal —
  no manual `enabled` flag or effect gating is needed.
- **`mutate()` after a side-effecting POST/DELETE** — every mutating handler on the
  Results and Settings pages follows `await fetch(url, { method, body })` then `await
  mutate()`, re-pulling the SWR cache from the server rather than optimistically patching
  local state. This means every action's visible effect is confirmed by a real round
  trip, not assumed from the request that triggered it.

**Native `EventSource`** is reserved for the two genuinely long-lived, server-push data
sources: `/api/analyze/[runId]/stream` (the Engineering Timeline) and
`/api/analyze/[runId]/design-review/stream` (Design Review progress). Both are opened
inside a `useEffect`, both accumulate into local component state via named event
listeners (`'transition'`/`'done'` for the first, `'category'`/`'done'` for the second),
and both close the connection on their own `'done'` event as well as on unmount. Neither
has retry/backoff logic on `onerror` — a dropped connection closes silently with no
user-facing error and no reconnect attempt. As documented in
[24-api.md](24-api.md), these are two structurally identical but entirely independent
in-process buffers (`runRegistry.ts` and `designReviewRegistry.ts`), because a run's main
pipeline and its optional, later-triggered Design Review are independent processes with
independent lifecycles — one can be re-run or fail without affecting the other's stream.

SWR is never used for the SSE endpoints, and `EventSource` is never used for anything
else — the two systems don't overlap, and nothing in this codebase polls an endpoint on
an interval as a substitute for either.

## 9. Deliberate UX decisions in the code's own words

A few decisions in this layer are important enough, and explicit enough in their own
comments, to call out on their own:

1. **Neither mode is ever gatekept at selection time.** `ModeCard`'s own comment:
   *"Both modes are equally first-class execution environments (Desktop vs Cloud) —
   neither card is ever disabled or visually demoted. Whether a given environment can
   carry out a given mode right now is surfaced inside that mode's own flow, not by
   gatekeeping selection itself (the same pattern GitHub Repository mode already used,
   before Local Development mode briefly regressed from it)."* This documents a real
   historical regression-and-fix: Local Development mode was once (incorrectly) disabled
   at the card level, and this comment exists specifically to stop that from happening
   again. See [28-local-vs-cloud.md](28-local-vs-cloud.md) for the full architecture this
   protects.
2. **GitHub-repo-to-deployed-URL is never cross-validated**, by explicit design —
   `{/* Part 2: displayed plainly, never cross-validated against each other. */}`.
3. **The persisted-record fallback is what makes "reopen an old run" free.** No special
   code path exists for replaying a finished run — `/analyze/[runId]` always opens an
   `EventSource` and always falls back to the SWR-fetched `RunRecord` once `done` fires,
   whether that happens after ten seconds (a genuinely live run) or effectively
   immediately (a run long gone from the in-memory registry). `EngineeringTimeline` was
   built specifically to be data-source-agnostic between these two cases.
4. **Deterministic vs. subjective is a hard boundary enforced in copy, not just logic.**
   "Deterministically templated — no AI anywhere in this card" (`ExecutiveSummaryCard`),
   "Recommendation, not a bug" (`DesignRecommendationCard`, always visible, uppercase),
   "grounded in this run's actual screenshots" (the Design Review CTA), and "The
   deterministic pipeline ... works fully without [an AI provider] — only Design Review
   needs this" (repeated near-verbatim on both the landing page and Settings). The core
   value proposition — detect, repair, verify — is engineered to require zero AI/API
   keys, and every place Design Review appears in the UI reinforces that it's a clearly
   optional, clearly subjective layer on top, never conflated with the deterministic
   Mandatory Fixes.
5. **PR creation is always a distinct, explicit, terminal action**, never a side effect
   of an earlier step — true both for the page-level "Create Pull Request" (Mandatory
   Fixes, aggregated) and `ImplementDialog`'s "Confirm & Create Pull Request" (one
   Design Review recommendation at a time). A successful build/render verification never
   auto-opens a PR; a human click always sits between "this works" and "this is now
   proposed to the real repository."
6. **Settings never leaks how the AI key is actually stored.** Every not-configured
   state reads as a "connection" gap, never a missing environment variable — deliberately
   matching the vocabulary GitHub OAuth already established.

## See also

[04-system-overview.md](04-system-overview.md), [08-data-flow.md](08-data-flow.md),
[09-pipeline.md](09-pipeline.md), [11-state-machine.md](11-state-machine.md),
[12-types.md](12-types.md), [22-design-review-ai.md](22-design-review-ai.md),
[24-api.md](24-api.md), [25-authentication.md](25-authentication.md),
[26-byok.md](26-byok.md), [27-oauth.md](27-oauth.md), [28-local-vs-cloud.md](28-local-vs-cloud.md)
