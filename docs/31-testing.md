# 31 — Testing

## Philosophy: real over mocked, wherever real is affordable

The dominant, repeatedly-stated discipline across this codebase's test suites is to
exercise real filesystem operations, real git commands, and a real running browser
wherever the cost of doing so is affordable — rather than mocking the boundary and
hoping the mock matches reality. `web/lib/localFilesystem.test.ts`'s own header comment
states this as an explicit house value, not an incidental choice: "Real filesystem + real
git — the same discipline this project applies everywhere else (no mocked fs for
something this cheap and this security-relevant to get right)."

This shows up concretely everywhere in `core`'s test suite: `screenshot.test.ts` drives
a real headless Chromium against a real running Playground; every engine's own
`*.integration.test.ts` runs the real pipeline (`captureBaseline` → `detectIssues` →
`locateAll` → `planRepairs` → `proposePatch`, etc.) against the live fixture app, not
synthetic data; `repair.integration.test.ts` shells out to real `git apply --check` and
even provisions a real, disposable `git worktree` to apply a real patch; Verification's
own tests provision real environments. Mocking is reserved specifically for what's
genuinely expensive or non-deterministic to run for real — network calls to external AI
providers (in Design Review's tests) and real GitHub API calls (in the GitHub engine's
Octokit tests, where local git operations still run for real and only the final REST
call is mocked).

## `core`'s test suite: organized to mirror `core/src/engines/`

`core/tests/` follows the same folder structure as `core/src/engines/` exactly (see
[06-folder-structure.md](06-folder-structure.md)) — `core/tests/engines/detection/`
tests `core/src/engines/detection/`, and so on — plus a handful of top-level
cross-cutting integration files
(`core/tests/repair.integration.test.ts`, `core/tests/reviewer.integration.test.ts`,
`core/tests/engines/github.integration.test.ts`) that don't belong to any single
engine's own folder because they exercise more than one engine's real interaction.

Within each engine's test folder, the consistent pattern is **narrow unit tests plus one
broader integration test**: e.g. Detection has per-detector unit test files
(`missingImage.test.ts`, `textOverflow.test.ts`, `horizontalOverflow.test.ts`) plus
`detection.integration.test.ts`, which runs the real registry against the real
Playground. This same shape repeats for Code Intelligence, Repair, the Reviewer,
Verification, and GitHub.

## `core/tests/setup/playgroundServer.ts` — the load-bearing test infrastructure piece

Wired in via Vitest's `globalSetup`, this single file auto-spawns (or detects and
reuses) the Playground's real Vite dev server for the duration of the entire `core` test
run, then tears it down afterward with platform-aware process-tree killing
(`taskkill /T /F` on Windows, negative-PID `SIGTERM` elsewhere). This is what makes
`npm run test --workspace=core` self-contained — a developer never has to manually start
the Playground before running the test suite, unlike running `core`'s CLI manually
(`npm run start --workspace=core`), which does require it already running.

`core/vitest.config.ts` sets a deliberately generous `testTimeout: 180_000` /
`hookTimeout: 60_000`, explicitly justified in a comment referencing Verification's real
`git worktree`/dev-server provisioning inside integration tests as "genuinely slower
than any stub ever was."

## Growth over the project's history

Per [`milestone-6-repository-briefing.md`](milestone-6-repository-briefing.md), the
suite stood at 12 test files and 82 tests at that point in the project. By the time
Repair, the Reviewer, Verification, and the GitHub engine were all real (this handbook's
current snapshot), it has grown to 42 test files. This growth tracks the "one
subsystem per milestone becomes real" development rhythm described in
[35-future-roadmap.md](35-future-roadmap.md) and the appendix milestone timeline —
each milestone's own real implementation arrived with its own real test coverage in the
same change, never bolted on retroactively.

## `web`'s test suite: narrow, deliberately

`web`'s own tests are far smaller in scope — three files, co-located directly under
`web/lib/` rather than in a separate test directory, also run via `vitest run`. They
test only security- or correctness-sensitive `lib/` utility modules, never React
components and never API routes directly:

- **`aiSettings.test.ts`** — real AES-256-GCM round-tripping against the real
  `SETTINGS_FILE` path (guarded by clearing state before/after each test), including an
  assertion that neither the API response nor the raw on-disk file ever contains the
  plaintext key. See [26-byok.md](26-byok.md).
- **`localFilesystem.test.ts`** — real filesystem and real `git init` operations
  validating `validateProjectFolder`'s exact rules. See
  [28-local-vs-cloud.md](28-local-vs-cloud.md).
- **`nativeFolderPicker.test.ts`** — a real-platform (not mocked) check of
  `checkNativePickerAvailability()`, deliberately scoped to only meaningfully assert on
  whichever platform is actually running the test.

There is no analogous web-side `globalSetup`/test-server infrastructure to `core`'s
`playgroundServer.ts` — these tests exercise real temp-directory filesystem/git state
and real environment variables directly, never a running Next.js server instance.

## Why this split in testing depth between `core` and `web`

`core` carries the entire deterministic-correctness burden of the product — every claim
this handbook makes about determinism (see
[13-engineering-philosophy.md](13-engineering-philosophy.md)) is only as credible as the
test suite proving it, so it is tested exhaustively, against real data, at both the unit
and integration level. `web`'s job is comparatively thin glue — routing, persistence,
and UI — and its test investment is deliberately concentrated on the few `lib/` modules
where getting something wrong would be a real security or data-integrity problem
(encryption, filesystem validation), not spread evenly across every route or component.

## How confidence is actually achieved

Not through code coverage percentage targets (none are enforced or tracked anywhere in
this repository), but through the specific discipline of testing real behavior against
real dependencies at the boundary that matters most for each subsystem: real Playwright
captures for Screenshot, a real TypeScript compiler pass for Code Intelligence, real
`git apply --check` for Repair's diffs, a real provisioned environment for Verification,
and real (if git-only, mocked-at-the-REST-boundary) operations for the GitHub engine.
Each engine's own chapter (14–22) documents its specific test inventory and what
invariant each test locks in.

## See also

[06-folder-structure.md](06-folder-structure.md), [13-engineering-philosophy.md](13-engineering-philosophy.md),
every engine chapter (14–22) for its own specific test coverage, [26-byok.md](26-byok.md),
[28-local-vs-cloud.md](28-local-vs-cloud.md), appendix: [Milestone Timeline](appendices/milestone-timeline.md)
