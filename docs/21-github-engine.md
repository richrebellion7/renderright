# 21 — The GitHub Engine

The GitHub engine is the pipeline's final stage. By the time it runs, every real defect
this project can detect has already been detected, every fix that could be repaired,
reviewed, and empirically re-verified has already gone through that full loop, and every
group that didn't make it has already been categorized into exactly one of the four
`FAILED_ISSUE` reasons (see [11-state-machine.md](11-state-machine.md)). Nothing left for
this engine to do involves judgment. Its job, stated in its own header comment, is
"deterministic rendering and publication only — no AI, no reasoning, no new evidence."

This chapter walks the engine module by module, in the order data actually flows through
it: routing decision, title rules, content assembly, Markdown rendering, and finally the
real Octokit/git calls that put something on GitHub. It closes with the completeness
guarantee that the rest of the engine exists to serve, how the engine is tested, and what
can make it fail.

Source lives at `core/src/engines/github/`; tests at `core/tests/engines/github/` and
`core/tests/engines/github.integration.test.ts`.

## 1. Purpose: the sole consumer of `VerifiedRepair`

The engine's entire public surface is one function:

```ts
export async function generateGithubArtifact(
  verifiedRepairs: readonly VerifiedRepair[],
  runSummary: Omit<RunSummary, 'githubOutcome'>,
  configOverrides: GithubConfigOverrides = {},
): Promise<GitHubOutcome>
```

`VerifiedRepair` is, per its own class comment (see
[12-types.md](12-types.md)), "the single most important assembled (never independently
produced) type in the system" — constructed by the orchestrator, and only the
orchestrator, at the exact moment a group's verification passes:

> "The four fields are exactly the objects already in scope at the `VERIFYING →
> VERIFIED` transition; nothing here is re-derived or reinterpreted. This is the GitHub
> engine's sole unit of evidence for the Pull Request case: every field of every
> `VerifiedRepair` must be traceable somewhere in the rendered output."

That last sentence is not decoration — it's a tested invariant, covered in full in
[§8](#8-the-completeness-guarantee). Everything upstream of this engine (Screenshot,
Detection, Code Intelligence, Planning, Repair, Review, Verification — see
[09-pipeline.md](09-pipeline.md)) produced *evidence*. This engine's only remaining job
is to make sure none of that evidence is lost, invented, or summarized away on the way
to a real, externally visible GitHub artifact — a Pull Request, an Issue, or an honest
statement that neither was warranted.

`runSummary` is typed `Omit<RunSummary, 'githubOutcome'>` throughout the engine because
`RunSummary.githubOutcome` is exactly what this function is about to produce — a
genuine bootstrapping problem solved at the type level rather than with an optional
field or a runtime check.

## 2. The decision logic: pull request, issue, or no artifact

`index.ts`'s design invariant, stated explicitly in its header comment, is **no
per-issue-type branching anywhere in this file** — the routing decision below is the
only branching this engine does, and none of it depends on *what kind* of defect was
found, only on *how much evidence survived* to this point.

```mermaid
flowchart TD
    A["generateGithubArtifact(verifiedRepairs, runSummary, configOverrides)"] --> B{"runSummary.totalIssuesDetected === 0?"}
    B -- yes --> N1["no-artifact\nreason: 'No issues were detected in this run — nothing to report.'\n(no config load, no Octokit call)"]
    B -- no --> C["loadGithubConfig(process.env, configOverrides)"]
    C -- "throws MissingGitHubConfigError" --> N2["no-artifact\nreason: error.message\n(caught specifically)"]
    C -- "throws anything else" --> R["rethrown — fails the run"]
    C -- "resolves GithubConfig" --> D["createGithubClient(config)"]
    D --> E{"verifiedRepairs.length > 0?"}
    E -- yes --> F["buildPrContent → renderToMarkdown → createPullRequest"]
    F --> G["{ kind: 'pull-request', prUrl, branchName, commitShas }"]
    E -- no --> H{"totalIssuesDetected > 0\n(already known true here)"}
    H --> I["buildIssueContent → renderToMarkdown → createIssue"]
    I --> J["{ kind: 'issue', issueUrl, issueNumber }"]
```

Step by step:

1. **`runSummary.totalIssuesDetected === 0`** → return `{ kind: 'no-artifact', reason:
   'No issues were detected in this run — nothing to report.' }` immediately. No config
   load, no content assembly, no Octokit call of any kind — proven directly by
   `github.test.ts`'s first test, which asserts every one of `loadGithubConfig`,
   `createGithubClient`, `buildPrContent`, `buildIssueContent`, `createPullRequest`, and
   `createIssue` was never called in this branch.
2. Otherwise, call `loadGithubConfig(process.env, configOverrides)`.
   - If it throws `MissingGitHubConfigError`, catch it **by name**, specifically, and
     return `{ kind: 'no-artifact', reason: error.message }`.
   - Any other thrown error is **rethrown**, not swallowed. `github.test.ts` proves this
     directly: a plain `Error('totally unrelated failure')` thrown from
     `loadGithubConfig` causes `generateGithubArtifact` itself to reject with that exact
     message, rather than being misreported as a routine no-artifact outcome.
3. Construct the Octokit client via `createGithubClient(config)`.
4. **`verifiedRepairs.length > 0`** → the Pull Request path: `buildPrContent`,
   `renderToMarkdown`, `createPullRequest`, return `{ kind: 'pull-request', ...prResult
   }`.
5. Otherwise (zero verified repairs, but `totalIssuesDetected > 0` — already known true
   from step 1's negative) → the Issue path: `buildIssueContent`, `renderToMarkdown`,
   `createIssue`, return `{ kind: 'issue', ...issueResult }`.

The one subtle point worth quoting verbatim, because it's easy to get wrong by reading
the field name alone:

> "Precision note on the settled 'at least one attempted repair' condition: this reads
> `runSummary.totalIssuesDetected > 0` (any real defect was found at all), not
> `runSummary.totalGroups > 0` — the latter would incorrectly exclude the case where
> every detected issue failed at source-location resolution before a group ever formed.
> Surfacing anything real that was found, however far it got, is the correct reading of
> the settled decision's intent."

An issue that never made it past LOCATING (see [11-state-machine.md](11-state-machine.md)'s
independent `LOCATING → FAILED_ISSUE` path) never becomes part of any `IssueGroup`, so it
would never be counted by `totalGroups`. But it *was* real evidence of a defect, and the
Issue path exists specifically so that evidence is never silently dropped — it appears in
`failureSummarySection`'s "Issues that could not be located in source" category
(`unresolvedIssueIds`) even when zero groups ever formed at all.

`MissingGitHubConfigError`'s own doc comment explains why it's caught by name rather than
treated as a generic failure:

> "This is a routine runtime condition, not an implementation failure — mirrors
> `NoConfidentRepairError` (Repair) and `BuildStartFailure` (Verification) as a distinct,
> caught-by-name control-flow signal. `github/index.ts` catches this specifically and
> reports it as a deterministic `{ kind: 'no-artifact', reason }` outcome — it must never
> surface as an uncaught exception that crashes the pipeline."

A developer who hasn't configured `GITHUB_TOKEN`/`GITHUB_REPO_OWNER`/`GITHUB_REPO_NAME`
gets an honest, explained `no-artifact` result, not a crashed run — the same
evidence-first discipline the rest of the codebase applies everywhere else (see
[13-engineering-philosophy.md](13-engineering-philosophy.md), Value 4).

`configOverrides` is a v1-productization addition: it lets the web layer supply
owner/repo derived from a selected local repository's own git remote instead of the
fixed environment variables, "additive, defaults to reading purely from the environment
exactly as before when omitted" — the CLI's own behavior is unaffected.

## 3. `titleGeneration.ts` — the title rule table

Titles are the one place this engine reads `DetectedIssue['type']` at all, and only for a
fixed, presentation-only label:

```ts
const ISSUE_TYPE_LABELS: Record<DetectedIssue['type'], string> = {
  'missing-image': 'missing image',
  'text-overflow': 'text overflow',
  'horizontal-overflow': 'horizontal overflow',
};
const MAX_NAMED_COMPONENTS = 3;
```

`issueTypeLabelFor(repair)` reads the detector type off the **first** entry of
`verification.perObservationResults`, falling back to `'visual issue'` if that array is
empty — "the fallback label exists only so a title can never throw, since it is
presentation text, not a load-bearing decision."

`singleRepairTitle(repair)`:

```ts
export function singleRepairTitle(repair: VerifiedRepair): string {
  return `Fix ${issueTypeLabelFor(repair)} in ${repair.group.codeLocation.componentName}`;
}
```

Exported on its own — not just as `generatePrTitle`'s single-repair branch — because
`createPullRequest.ts` reuses this exact template as **each individual commit message**
(`commitEachRepair`), and `groupSection.ts` reuses it as **the group's H2 heading**. One
function, three call sites, the same shape used consistently for "the name of one fix."

`generatePrTitle(repairs)` is the full rule table:

```ts
export function generatePrTitle(repairs: readonly VerifiedRepair[]): string {
  if (repairs.length === 0) {
    throw new Error('generatePrTitle requires at least one VerifiedRepair.');
  }
  if (repairs.length === 1) {
    return singleRepairTitle(repairs[0]);
  }
  const distinctComponentNames = [...new Set(repairs.map((repair) => repair.group.codeLocation.componentName))];
  if (distinctComponentNames.length <= MAX_NAMED_COMPONENTS) {
    return `Fix ${repairs.length} visual issues in ${distinctComponentNames.join(', ')}`;
  }
  return `Fix ${repairs.length} visual issues across ${distinctComponentNames.length} components`;
}
```

| Condition | Output |
|---|---|
| 0 repairs | throws `Error('generatePrTitle requires at least one VerifiedRepair.')` |
| exactly 1 repair | `singleRepairTitle(repairs[0])` → `"Fix {label} in {componentName}"` |
| ≥2 repairs, ≤3 distinct component names | `"Fix {N} visual issues in {A, B, C}"` (deduplicated, comma-joined) |
| ≥2 repairs, >3 distinct component names | `"Fix {N} visual issues across {M} components"` |

`N` is always the raw repair count (`repairs.length`, including duplicate components);
`M` is the deduplicated component-name count. The test suite deliberately separates these
— five repairs across four distinct components produces `"Fix 5 visual issues across 4
components"`, proving `N` and `M` are tracked independently rather than one standing in
for the other.

`generateIssueTitle(totalIssuesDetected)` is the Issue-path title, a fixed one-parameter
template:

```ts
export function generateIssueTitle(totalIssuesDetected: number): string {
  return `RenderRight: ${totalIssuesDetected} issue(s) detected, none could be safely verified — see details`;
}
```

## 4. `contentAssembly/*` — what gets rendered, and from what

Every content-assembly function returns `ContentNode[]`, a deliberately flat
discriminated union — `heading`, `paragraph`, `list`, `image`, `codeBlock` — rather than a
nested section tree:

```ts
export type ContentNode =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'image'; altText: string; url: string }
  | { type: 'codeBlock'; language: string; content: string };
```

"Markdown's own structure is inherently sequential and heading-delimited, so an explicit
nesting layer would add structure the final rendering doesn't need and tests don't
benefit from." `renderToMarkdown.ts` is the only code that interprets `ContentNode`.

### `buildIssueContent.ts`

```ts
export function buildIssueContent(summary: Omit<RunSummary, 'githubOutcome'>): ReportContent {
  return {
    title: generateIssueTitle(summary.totalIssuesDetected),
    nodes: [...failureSummarySection(summary), ...limitationsSection()],
  };
}
```

Takes **only** `RunSummary` — no `VerifiedRepair` at all, because there isn't one in the
Issue case. Body is exactly `failureSummarySection` followed by `limitationsSection`; the
failure summary carries all the real evidence here, since it's the only evidence
available.

### `buildPrContent.ts`

```ts
export function buildPrContent(
  repairs: readonly VerifiedRepair[],
  summary: Omit<RunSummary, 'githubOutcome'>,
): ReportContent {
  return {
    title: generatePrTitle(repairs),
    nodes: [
      ...repairs.flatMap((repair) => groupSection(repair)),
      ...failureSummarySection(summary),
      ...limitationsSection(),
    ],
  };
}
```

Body = one `groupSection` per `VerifiedRepair`, **in caller-given order**, then
`failureSummarySection(summary)`, then `limitationsSection()`. `failureSummarySection`
is included even in the PR case — a PR body can also report other groups that failed
elsewhere in the *same* run, not just the ones it's fixing.

### `failureSummarySection.ts`

Renders `RunSummary`'s four already-categorized failure ID lists to `ContentNode[]` —
never re-derives or re-classifies anything, "GitHub never re-derives or re-classifies a
failure, only renders the categories the orchestrator already computed":

```ts
function categories(summary: Omit<RunSummary, 'githubOutcome'>): FailureCategory[] {
  return [
    { label: 'Groups that exhausted repair/review/verification retries', ids: summary.failedIssueGroupIds },
    { label: 'Issues that could not be located in source', ids: summary.unresolvedIssueIds },
    { label: 'Groups for which no repair strategy could confidently produce a fix', ids: summary.noStrategyGroupIds },
    { label: "Groups whose verification failed for infrastructure reasons unrelated to the patch's content", ids: summary.environmentErrorGroupIds },
  ];
}
```

Only non-empty categories render; if all four are empty, the function returns `[]`
entirely — no stray `## Outstanding issues` heading with nothing under it.

### `groupSection.ts` — the completeness-critical module

This is the single most detailed module in the engine, and the one the completeness
guarantee (§8) hinges on entirely. It renders one `VerifiedRepair` to `ContentNode[]` as
plain "label: value" prose, paragraphs, and lists — never invented, never summarized
away. Its own header comment states the invariant directly: "Every field of
group/patch/review/verification is represented somewhere below."

In order:

1. `H2`: `singleRepairTitle(repair)`.
2. Paragraph: hypothesized root cause, group id, correlated observation count/IDs.
3. Paragraph: resolved detected-issue id, component name, resolution method, location
   confidence.
4. List: the render path for every entry in `group.codeLocation.componentHierarchy`.
5. List: every `SourceReference` in `group.codeLocation.references` — role, file, line
   range, description, matched classes (or literal `'none'`), grouping key, edit target.
6. Paragraph: affected routes, affected viewports, total observation count.
7. `H3 "Repair"`.
8. Paragraph: patch explanation, target file, strategy, confidence, root-cause flag.
9. `codeBlock` (language `diff`): `patch.diff`, **verbatim, unmodified**.
10. `H3 "Reviewer findings"`.
11. Paragraph: `review.approved`.
12. *Conditional* — list of `review.concerns`, only if non-empty.
13. *Conditional* — paragraph with `review.revisionInstruction`, only if defined.
14. List: every `review.findings` entry (`checkName`, `passed`, `detail`).
15. `H3 "Verification evidence"`.
16. Paragraph: `verification.passed`, plus `failureCategory` only if defined, plus
    `verification.explanation`.
17. List: every `verification.perObservationResults` entry (route, viewport, detector
    type, issue-present).
18. List: every `verification.regressionCheckResults` entry (same shape, plus
    `isNewRegression`).
19. *Conditional* — paragraph with `verification.pixelDiffScore`, only if defined,
    explicitly labeled "supplementary evidence only, never determines pass/fail" — the
    same qualifier used on the field's own type-level doc comment (see
    [12-types.md](12-types.md)).
20. Image node: before screenshot.
21. Image node: after screenshot.

The only conditionally-emitted fields — `review.concerns`, `review.revisionInstruction`,
`verification.failureCategory`, `verification.pixelDiffScore` — are conditional because
they're legitimately, structurally optional: a `VerifiedRepair` only exists once
`review.approved` and `verification.passed` are both true, so `revisionInstruction` and
`failureCategory` are genuinely never present on real data, not fields the engine chose
to drop.

### `limitationsSection.ts`

The one content-assembly function with no completeness invariant to satisfy, because it
takes no arguments and renders no per-run evidence at all — fixed, standing content,
identical in every PR and Issue:

```ts
export function limitationsSection(): ContentNode[] {
  return [
    { type: 'heading', level: 2, text: 'Limitations' },
    { type: 'paragraph', text: 'Verification is bounded to the specific route/viewport combinations each defect was actually observed at — it does not exhaustively re-scan the entire application for every possible layout or interaction state.' },
    { type: 'paragraph', text: 'This output requires human review before merging. RenderRight never merges automatically.' },
  ];
}
```

The second paragraph is not just documentation copy — it's a structural fact.
`createPullRequest.ts` only ever calls `octokit.rest.pulls.create`; there is no merge
endpoint call anywhere in this engine, at all.

## 5. `renderToMarkdown.ts` — the mechanical translation layer

Pure `ContentNode[]` → Markdown, with "no evidence-interpretation logic of any kind — this
function could be replaced by a renderer for any other markup... without touching any
evidence-assembly logic in `contentAssembly/`." Note that `ReportContent.title` is
**never** rendered here: GitHub's PR/Issue title is a distinct API field from the body,
so `createPullRequest.ts`/`createIssue.ts` pass `content.title` to Octokit directly and
use this function only for the body string.

```ts
function renderNode(node: ContentNode): string {
  switch (node.type) {
    case 'heading':   return `${'#'.repeat(node.level)} ${node.text}`;
    case 'paragraph': return node.text;
    case 'list':      return node.items.map((item) => `- ${item}`).join('\n');
    case 'image':     return `![${node.altText}](${node.url})`;
    case 'codeBlock': return `\`\`\`${node.language}\n${node.content}\n\`\`\``;
  }
}
export function renderToMarkdown(nodes: readonly ContentNode[]): string {
  return nodes.map(renderNode).join('\n\n');
}
```

- **heading** → `level` `#` characters, a space, `text`. H1 is never actually produced
  in practice; H2 delimits group/section headers, H3 delimits "Repair" / "Reviewer
  findings" / "Verification evidence" subsections.
- **paragraph** → rendered verbatim, unmodified, one line.
- **list** → each item becomes `- {item}`, joined with `\n` — a single contiguous list
  block, no blank lines between items.
- **image** → standard `![alt](url)` syntax.
- **codeBlock** → fenced with the given `language`, used exclusively for `patch.diff`
  with `language: 'diff'`.
- Nodes are joined with a blank line (`'\n\n'`) between each — every node is its own
  Markdown block. An empty node array renders to `''`.

## 6. `octokit/githubClient.ts` — configuration and authentication

`GithubConfig` is the fully-resolved shape every other Octokit-touching module in this
engine receives — none of them read `process.env` or construct their own client:

```ts
export interface GithubConfig {
  readonly token: string;
  readonly owner: string;
  readonly repo: string;
  readonly baseBranch: string;
}
```

Backed by four environment variables: `GITHUB_TOKEN` (required), `GITHUB_REPO_OWNER`
(required), `GITHUB_REPO_NAME` (required), `GITHUB_BASE_BRANCH` (optional, defaults to
`'main'`).

### `GithubConfigOverrides` and the OAuth-token precedence mechanism

```ts
export interface GithubConfigOverrides {
  token?: string;
  owner?: string;
  repo?: string;
  baseBranch?: string;
}
```

This is the mechanism that lets the web layer's resolved GitHub OAuth session token (see
[27-oauth.md](27-oauth.md)) take precedence over a static `GITHUB_TOKEN` environment
variable, added across two productization passes on the same override object:

> "v1 productization: owner/repo (and optionally baseBranch) may be supplied explicitly
> — derived by the web layer from a selected local repository's own `git remote` —
> taking precedence over the corresponding environment variable.
>
> v2 productization (Part 3): `token` may also be supplied explicitly — the web layer's
> resolved GitHub OAuth session token, when the user has connected GitHub, taking
> precedence over `GITHUB_TOKEN`. Users never type a token themselves either way; this
> only changes *where* the web layer sources it from (a signed-in session vs. a
> self-hosted operator's env var), never how it reaches `core/`. Additive throughout:
> omitted entirely, behavior is identical to before any of this existed."

The resolution itself, in `loadGithubConfig`:

```ts
export function loadGithubConfig(env: NodeJS.ProcessEnv = process.env, overrides: GithubConfigOverrides = {}): GithubConfig {
  const token = overrides.token ?? env.GITHUB_TOKEN;
  const owner = overrides.owner ?? env.GITHUB_REPO_OWNER;
  const repo = overrides.repo ?? env.GITHUB_REPO_NAME;
  const missing: string[] = [];
  if (!token) missing.push('GITHUB_TOKEN');
  if (!owner) missing.push('GITHUB_REPO_OWNER');
  if (!repo) missing.push('GITHUB_REPO_NAME');
  if (missing.length > 0) throw new MissingGitHubConfigError(missing);
  return { token: token!, owner: owner!, repo: repo!, baseBranch: overrides.baseBranch ?? (env.GITHUB_BASE_BRANCH || 'main') };
}
```

For each of `token`/`owner`/`repo`: prefer the override, fall back to the matching env
var. `missing` is built from **env-var names**, not override names, even when the value
came from an override slot going unfilled — the error message always speaks in terms a
self-hosted operator setting environment variables would recognize. `baseBranch` uses
`||`, not `??`, against the env var specifically so an empty-string `GITHUB_BASE_BRANCH`
also falls through to `'main'`. `env` is an injectable parameter "so tests can exercise
both the complete and incomplete cases without mutating real process state."

This is precisely the "env fallback preserved for self-hosted/CLI convenience" property:
a self-hosted operator or CLI user who has never touched OAuth continues to work exactly
as before, because every override defaults to `undefined` and every resolution falls
straight through to the environment variable when it does.

### `createGithubClient(config)`

```ts
export function createGithubClient(config: GithubConfig): Octokit {
  return new Octokit({ auth: config.token });
}
```

A bare `@octokit/rest` instance, authenticated via a single `auth` string — no `baseUrl`
override, no retry/throttling plugin. This also transparently covers OAuth tokens: from
Octokit's perspective, `auth` is just a Bearer/token header string, and it doesn't care
whether that string's provenance was a personal access token from an env var or a
resolved OAuth session token from the web layer.

## 7. `octokit/createPullRequest.ts` and `createIssue.ts` — the real API calls

### The PR path: local git plus one Octokit call

`createPullRequest.ts`'s own header comment states its scope precisely: "the only module
in this engine that touches git or the filesystem... Local git handles branch/commit/push;
Octokit is used strictly for the final 'open PR' REST call — no GitHub Git Data API, per
this milestone's stated rationale (proven local git tooling already exists in this
codebase, from Milestone 9)."

Every git operation runs inside an isolated worktree, never the developer's actual
working tree — branch creation, patch application, and commit all happen in a disposable
checkout under `core/.pr-worktrees/` (gitignored), always torn down afterward regardless
of outcome. `PR_WORKTREES_ROOT` is deliberately *inside* the repo tree, not the OS temp
directory — "this environment's OS temp dir resolves through a Windows short-name path
component that breaks tooling combined with this repository's layout," the same fix
Verification independently applied for its own worktrees (see
[20-verification-engine.md](20-verification-engine.md)), reapplied here rather than
imported across an engine boundary.

```mermaid
sequenceDiagram
    participant Idx as index.ts
    participant CPR as createPullRequest.ts
    participant Git as local git (execFileSync)
    participant Remote as GitHub remote
    participant API as GitHub REST API (Octokit)

    Idx->>CPR: createPullRequest(octokit, config, title, body, repairs)
    CPR->>CPR: branchName = "renderright/fix-<Date.now()>"
    CPR->>Git: git worktree add -b <branchName> <worktreeDir> HEAD
    loop for each VerifiedRepair, in order
        CPR->>CPR: write patch.diff to .renderright-pr.patch
        CPR->>Git: git apply --index .renderright-pr.patch
        CPR->>Git: git commit -m "<singleRepairTitle(repair)>"
        CPR->>Git: git rev-parse HEAD
        Git-->>CPR: commit SHA
    end
    CPR->>Remote: git push origin <branchName>
    CPR->>API: octokit.rest.pulls.create({owner, repo, title, body, head: branchName, base: baseBranch})
    API-->>CPR: { html_url, ... }
    CPR->>Git: git worktree remove --force (+ retries, 500ms x10)
    CPR->>Git: git worktree prune
    CPR-->>Idx: { prUrl, branchName, commitShas }
```

Walking it exactly as it happens against the real API:

1. **`branchName = 'renderright/fix-${Date.now()}'`** — millisecond-resolution
   wall-clock naming, no additional randomness suffix, no collision check (see
   [§10](#10-what-would-break-it)).
2. **`createIsolatedWorktree(branchName)`**: creates `PR_WORKTREES_ROOT` if absent, uses
   `mkdtempSync` to reserve a uniquely-named directory, removes it immediately (`git
   worktree add` requires the target path *not* exist — this is a way of getting a
   guaranteed-unique directory name from the OS's own collision avoidance), then runs
   `git worktree add -b <branchName> <worktreeDir> HEAD` from the repo root. **This is
   also where the branch ref itself is created** — before any Octokit call happens.
3. **`commitEachRepair(worktreeDir, repairs)`**, for each repair in the given order:
   a. Write `repair.patch.diff` to `<worktreeDir>/.renderright-pr.patch`.
   b. `git apply --index .renderright-pr.patch` — `--index` stages the change directly.
      On failure, throw with full context (not swallowed — see error handling below);
      `finally`, always remove the patch file regardless of apply success.
   c. `git commit -m <singleRepairTitle(repair)>`.
   d. `git rev-parse HEAD`, trimmed, collected into `commitShas` in processing order.
4. **`pushBranch(worktreeDir, branchName)`** — production runs the real `git push origin
   <branchName>`; tests inject a stub (`CreatePullRequestDependencies.pushBranch`) so the
   real network is never touched by the test suite, while branch creation, patch
   application, and commit are all still exercised for real against the actual
   repository.
5. **`octokit.rest.pulls.create({ owner, repo, title, body, head: branchName, base:
   config.baseBranch })`** — the one and only Octokit REST call in this entire module.
6. Return `{ prUrl: data.html_url, branchName, commitShas }`.
7. **`finally`: `teardownWorktree(worktreeDir)`** runs unconditionally — success, thrown
   error, or Octokit rejection all reach it. Up to 10 attempts, 500ms apart: `git
   worktree remove --force` (swallowed on failure), then `rmSync` (swallowed), break if
   the directory is gone. If all 10 attempts fail, `console.warn` — never throws — noting
   the directory may need manual cleanup. A best-effort `git worktree prune` runs last.
   The retry loop exists because "confirmed empirically in Milestone 9 that
   `taskkill`-adjacent Windows file-handle release can lag slightly behind a killed
   process's exit."

### The Issue path: no git at all

`createIssue.ts` is one function, one Octokit call:

```ts
export async function createIssue(octokit: Octokit, config: GithubConfig, title: string, body: string): Promise<IssueResult> {
  const { data } = await octokit.rest.issues.create({ owner: config.owner, repo: config.repo, title, body });
  return { issueUrl: data.html_url, issueNumber: data.number };
}
```

"No git, no filesystem operation of any kind — an Issue never represents a proposed code
change, only a report." `createIssue.test.ts` proves this by snapshotting
`.pr-worktrees` directory contents and `renderright/*` branches before and after a call,
asserting neither changed.

## 8. The completeness guarantee

The guarantee — "every field of every `VerifiedRepair` must be traceable somewhere in the
rendered output" — is implemented structurally by `groupSection.ts`'s exhaustive
field-by-field walk (§4), and mechanically enforced by
`core/tests/engines/github/completenessHelper.ts`, shared across the unit and
integration test suites.

```ts
export function flattenContentText(nodes: readonly ContentNode[]): string {
  return nodes.map((node) => {
    switch (node.type) {
      case 'heading':   return node.text;
      case 'paragraph': return node.text;
      case 'list':      return node.items.join('\n');
      case 'image':     return `${node.altText} ${node.url}`;
      case 'codeBlock': return node.content;
    }
  }).join('\n');
}

export function collectLeafValues(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return [String(value)];
  if (Array.isArray(value)) return value.flatMap((item) => collectLeafValues(item));
  if (typeof value === 'object') return Object.values(value).flatMap((item) => collectLeafValues(item));
  return [];
}

export function assertEveryFieldRepresented(evidence: unknown, nodes: readonly ContentNode[]): void {
  const contentText = flattenContentText(nodes);
  const leaves = collectLeafValues(evidence).filter((leaf) => leaf.length > 0);
  const missing = [...new Set(leaves.filter((leaf) => !contentText.includes(leaf)))];
  expect(missing, `Field value(s) not found anywhere in the rendered content: ${JSON.stringify(missing)}`).toEqual([]);
}
```

`collectLeafValues` is a fully generic, type-blind deep walk — it doesn't know
`VerifiedRepair`'s shape at all, it just recurses into every object/array and collects
every scalar leaf (string, number, boolean), skipping `undefined`/`null` ("an absent
optional field has no value to represent"). This is precisely why it stays correct as
`VerifiedRepair`'s shape evolves, and why nested arrays like `componentHierarchy:
ComponentHierarchyEntry[][]` are walked correctly with no special-casing at all.

`assertEveryFieldRepresented` flattens the rendered `ContentNode[]` to one searchable
string, deep-collects every leaf out of the given evidence object, and asserts every
distinct non-empty leaf is a **substring** of the flattened text. This is a deliberate,
pragmatic trade-off, not a formal proof:

> A leaf value is "represented" purely by textual presence anywhere in the concatenated
> output — the helper doesn't disambiguate by field identity, only by raw string
> presence. It's cheap, mechanical, and strong enough in practice given
> `groupSection.ts`'s exhaustive, non-lossy field rendering, but it is not a guarantee
> that each field maps to its own distinguishable location — only that no field's
> *value* silently vanished from the render.

Why this guarantee matters: it's the mechanical answer to "did any evidence get dropped
between what Verification proved and what a human reviewer actually sees on GitHub?" A
`VerifiedRepair` represents real, hard-won evidence — a patch that was structurally
reviewed *and* actually re-executed against a live application. If any field of it
silently failed to reach the PR body, a reviewer would be making a merge decision on
less evidence than the pipeline actually produced, with no way to know it. This test
exists so that gap can never open silently.

The check runs at three levels of fidelity: synthetic fixtures in
`buildPrContent.test.ts`/`buildIssueContent.test.ts` (including a second,
structurally-distinct fixture specifically to catch false positives from field overlap);
an ordering-independence variant proving the same fields are findable regardless of
which order repairs or failure categories are supplied in; and, at the top,
`github.integration.test.ts` runs `collectLeafValues` against a **real**
pipeline-produced `VerifiedRepair`, closing the loop from fixture-level unit testing to
genuine end-to-end evidence.

## 9. Error handling

| Condition | Handling |
|---|---|
| `totalIssuesDetected === 0` | Immediate `no-artifact`, not an error at all — no I/O attempted. |
| `MissingGitHubConfigError` from `loadGithubConfig` | Caught **by name**, specifically. Returned as `{ kind: 'no-artifact', reason: error.message }`. Never crashes the run. |
| Any other error from `loadGithubConfig` | Rethrown, not swallowed — fails the run. |
| Auth failure (invalid/expired/insufficiently scoped token) | Not caught specially anywhere. `octokit.rest.pulls.create`/`issues.create` rejects (401/403); the rejection propagates through `generateGithubArtifact` into the orchestrator's top-level `catch`, producing `finalState: 'ERROR'`. |
| Rate limiting | Same path as auth failure — Octokit throws, nothing in this engine catches it specifically. |
| Branch name collision | `Date.now()`-based naming has no uniqueness suffix or retry — `git worktree add -b` would fail at the git level if the same millisecond is reused; this is real, acknowledged, and unmitigated. |
| Patch reapplication failure (`git apply --index`) | Treated as "unexpected, not routine" — thrown with full context, since Verification already proved this exact patch applies cleanly. |
| Windows worktree teardown lag | Mitigated with up to 10 retries at 500ms; if all fail, logged via `console.warn`, never thrown — a leaked worktree directory is a possible, non-fatal outcome. |
| `git push` failure (protected branch, missing permissions) | Not distinguished from any other git failure — `execFileSync` throws synchronously, before Octokit is ever called; the worktree's `finally` teardown still runs. |

The one important structural asymmetry: an auth failure at the `pulls.create` step
specifically happens **after** the branch was created and pushed to the remote. Local
worktree teardown is still guaranteed by `finally`, but the **pushed remote branch is
never rolled back** — there is no compensating `git push --delete` anywhere in this
engine. A failure at exactly this point can leave an orphaned, pushed-but-PR-less branch
on the target repository.

## 10. How it's tested

- **`github.test.ts`** — pure routing/unit test of `generateGithubArtifact`, every
  dependency mocked: the zero-issues short-circuit (no dependency called at all), the
  `MissingGitHubConfigError` → `no-artifact` path, the rethrow-on-unexpected-error path,
  the Issue-routing case, the PR-routing case.
- **`titleGeneration.test.ts`** — every row of the title rule table, including the
  empty-`perObservationResults` fallback and the repair-count-vs-distinct-component-count
  divergence case.
- **`renderToMarkdown.test.ts`** — locks the exact Markdown output for every node type
  and the blank-line join rule, including the empty-array → `''` case.
- **`buildIssueContent.test.ts`** / **`buildPrContent.test.ts`** — the completeness
  invariant against fixtures (via `assertEveryFieldRepresented`), the
  ordering-independence variants, and (PR only) the "omits the failure summary section
  entirely when every category is empty" case.
- **`octokit/createIssue.test.ts`** — asserts the exact Octokit call shape
  (`{owner, repo, title, body}`, no extra fields) and, separately, that no git or
  filesystem operation occurs at all (snapshotting `.pr-worktrees` and `renderright/*`
  branches before/after).
- **`octokit/createPullRequest.test.ts`** — the most realistic of the unit-level tests:
  uses real upstream pipeline stages to get genuine `IssueGroup`/`ProposedPatch` pairs,
  wraps them in synthetic-but-valid `review`/`verification` objects (explicitly
  confirming `createPullRequest.ts` never reads those fields' content, only
  `patch.diff`/`targetFile` and `group.id`/`codeLocation`), injects a mock `pushBranch`
  so the network is never touched, then verifies against the **actual local repository**
  — real `git log` output showing the right SHAs, in the right order, with commit
  subjects matching `singleRepairTitle` exactly — plus a second test proving worktree
  teardown happens even when Octokit rejects.
- **`github.integration.test.ts`** — the highest-fidelity test in the suite: runs the
  real orchestrator (`runPipeline()`) end to end against the live Playground
  application, with only the Octokit-facing modules mocked. Asserts the `GitHubOutcome`
  kind matches what the run actually produced (never hardcoding an expected count — it
  reads `verifiedCount`/`totalIssuesDetected` from the run's own summary, so it stays
  correct as Detection's behavior evolves), and runs the completeness check against a
  genuinely real `VerifiedRepair`, not a fixture.

## 11. Why this engine is deterministic

Every other engine in the pipeline that reaches a judgment call about *whether a defect
exists* or *whether a fix works* answers that question by executing something real —
real browser automation, a real compiler pass, a real re-provisioned application (see
[13-engineering-philosophy.md](13-engineering-philosophy.md), Value 5). By the time
control reaches this engine, every one of those judgment calls has already been made and
already produced typed evidence. There is nothing left to decide about *content* —
only how to render already-decided facts into Markdown and which of three fixed outcomes
applies. The engine's own header comment states this as the whole of its scope:
"deterministic rendering and publication only — no AI, no reasoning, no new evidence."
The GitHub-artifact-rendering row of that chapter's summary table puts it plainly:
"Templated content assembly from already-produced evidence." This is also why the engine
can be exhaustively tested with a substring-based completeness check at all — a
deterministic renderer has no output that isn't a pure function of its input, so "every
input value appears in the output" is a checkable, stable property. An AI-authored
summary would not have this property.

## 12. How to extend it

**Adding a new content section** (e.g., a new evidence category): add a new
`contentAssembly/*.ts` module following the existing pattern — a pure function from
already-existing evidence to `ContentNode[]`, no new evidence-gathering, no dependency on
`process.env` or Octokit. Wire it into `buildPrContent`/`buildIssueContent`'s `nodes`
array. If it renders fields of `VerifiedRepair`, extend the relevant
`assertEveryFieldRepresented` call so the completeness invariant continues to cover it.

**Changing title generation rules**: `titleGeneration.ts`'s rule table is the only place
to touch — it's a small, enumerable, testable function, deliberately isolated so a rule
change (e.g., adjusting `MAX_NAMED_COMPONENTS`, or the wording of the multi-repair
template) doesn't ripple into `contentAssembly/` or `octokit/` at all. `createPullRequest.ts`
reuses `singleRepairTitle` for commit messages, so a change to that specific template
changes commit messages too — a `titleGeneration.test.ts` update should account for both
call sites.

**Supporting a different git hosting provider** (GitLab, Bitbucket, a self-hosted Git
server): the engine's design already isolates the provider-specific surface to exactly
two files — `octokit/githubClient.ts` (client construction and auth) and
`octokit/createPullRequest.ts`/`createIssue.ts` (the actual REST calls). A new provider
would mean: a new client-construction module (a GitLab client analog to
`createGithubClient`), new `createMergeRequest.ts`/`createIssue.ts`-equivalents speaking
that provider's REST API, and — since `createPullRequest.ts`'s git operations
(`worktree add`, `apply`, `commit`, `push`) are already provider-agnostic local git,
none of that logic changes at all. `titleGeneration.ts`, every `contentAssembly/*`
module, and `renderToMarkdown.ts` are entirely provider-independent already — they
produce a title and a Markdown body, with no assumption baked in about which platform
consumes them. `index.ts`'s three-way routing decision (`no-artifact` /
`issue`-equivalent / `pull-request`-equivalent) also carries over unchanged, since it's
evidence-driven, not GitHub-specific. In short: the blast radius of a new provider is
`octokit/` (rename to something provider-neutral, or add a sibling directory) plus a new
`GithubConfig`-equivalent shape; everything upstream of "open the artifact" is reusable
as-is.

## 13. What would break it

- **GitHub API downtime** — indistinguishable, in this engine's own handling, from an
  auth failure or a rate limit: the Octokit call throws, nothing here catches it
  specifically, and it propagates to the orchestrator's generic error handler
  (`finalState: 'ERROR'`).
- **Token scope insufficient** — the token resolves and `createGithubClient` succeeds
  (client construction never validates a token), but `pulls.create`/`issues.create`
  rejects with a 403 at call time. Same propagation as above.
- **Branch already exists** — `git worktree add -b <branchName>` fails at the git level
  if two runs (concurrent, or extremely close in wall-clock time) produce the same
  `Date.now()`-derived branch name; there is no collision detection or retry.
- **Pushed branch with no PR** — an auth/rate-limit failure specifically at the
  `pulls.create` step, after the branch was already pushed, leaves an orphaned branch on
  the remote with no compensating cleanup.
- **A leaked worktree directory** under `core/.pr-worktrees/` — possible, logged (not
  thrown), under sufficiently adverse Windows file-handle conditions even after 10
  teardown retries.
- **Patch reapplication failure** — implies either a `HEAD` desync between the worktree
  and the branch state Verification actually verified against, or genuine diff
  corruption; treated as an unexpected failure and thrown with full context rather than
  silently retried.

## What's explicitly out of scope

No merging, ever — no merge API call exists anywhere in this module, and the rendered
content itself says so ("RenderRight never merges automatically" —
`limitationsSection.ts`). No GitHub Git Data API — branch/commit/push are local git only,
Octokit is reserved strictly for the final `pulls.create`/`issues.create` calls. No
re-scanning or re-classification of failures. No per-issue-type branching or dispatch
beyond the one fixed presentation label in `titleGeneration.ts`. No exhaustive
whole-application re-verification — bounded explicitly to the route/viewport
combinations each defect was actually observed at. And no retry or rollback of a
partially-completed PR (pushed branch, failed `pulls.create`) — a known, documented,
currently-unmitigated gap.

---

## See also

- [04-system-overview.md](04-system-overview.md) — where this engine sits among the
  seven pipeline stages.
- [08-data-flow.md](08-data-flow.md) — how evidence moves between engines end to end.
- [09-pipeline.md](09-pipeline.md) — one complete run traced in detail, including the
  `PR_GENERATION → COMPLETE` transition this engine's output feeds.
- [12-types.md](12-types.md) — `VerifiedRepair`, `RunSummary`, `GitHubOutcome`,
  `PrResult`, `IssueResult`, and every type this engine consumes or produces.
- [13-engineering-philosophy.md](13-engineering-philosophy.md) — the determinism and
  evidence-first values this engine is the clearest downstream expression of.
- [20-verification-engine.md](20-verification-engine.md) — the engine that produces
  `VerificationResult`, the last piece of evidence folded into `VerifiedRepair` before
  this engine ever sees it, and the shared-rationale source for the worktree-location
  fix reused in `createPullRequest.ts`.
- [22-design-review-ai.md](22-design-review-ai.md) — the one AI-driven stage in the
  product, deliberately separate from this deterministic engine.
- [23-ui-architecture.md](23-ui-architecture.md) — the web layer's deferred
  "Create Pull Request" action that calls `generateGithubArtifact` directly, and
  `stopBeforeGitHub`.
- [24-api.md](24-api.md) — `web/app/api/analyze/[runId]/pr/route.ts`,
  the explicit user-triggered call site for this engine from the web product.
- [27-oauth.md](27-oauth.md) — how the GitHub OAuth session token that populates
  `GithubConfigOverrides.token` is actually resolved.
- [10-orchestrator.md](10-orchestrator.md) — the CLI's own, override-free invocation of
  this engine, unaffected by any productization addition described above.
- [31-testing.md](31-testing.md) — this project's overall testing
  posture, of which the completeness-invariant tests described here are one concrete
  instance.
