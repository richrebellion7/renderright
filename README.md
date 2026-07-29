# RenderRight

An npm workspaces monorepo with two packages:

- **`playground/`** — the Lumen Playground: a small, polished-looking React + Tailwind fixture
  app with three precisely seeded, known-location visual defects. It exists to give the rest of
  RenderRight a real, running, broken application to operate against. See
  [`docs/environment-contract.md`](docs/environment-contract.md) for exactly what's broken and where.
- **`core/`** — the RenderRight orchestration engine: the state machine, typed data contracts,
  and a mix of real and stubbed engines. The Screenshot engine is real (Playwright-driven,
  capturing the live Playground); detection, code intelligence, repair, reviewer, verification,
  and GitHub PR generation are still stubs returning fixture data, and will become real in later
  milestones.

## Install

From the repo root:

```
npm install
npx playwright install chromium
```

`npm install` installs dependencies for both workspace members in one pass. The Playwright
install step downloads the Chromium browser binary the Screenshot engine drives — it only needs
to be run once (and again after a Playwright version bump).

## Running the Playground

```
npm run dev --workspace=playground
```

Starts the fixture app's dev server on `http://localhost:5173`. The Playground **must already be
running** before you run `core`'s CLI manually (`npm run start --workspace=core`) — the CLI's
Screenshot engine captures the live app and fails fast with a clear error if it isn't reachable.
It does not start or stop the Playground itself; that's out of scope until a later milestone.

## Running core

```
npm run build --workspace=core
npm run test --workspace=core
npm run start --workspace=core
```

`npm run start --workspace=core` runs the orchestration CLI end-to-end — real screenshot capture
against a Playground you've already started, stubbed for every other engine — and prints a final
run summary.

`npm run test --workspace=core` does **not** require a manually-running Playground: a Vitest
`globalSetup` starts (and later tears down) the dev server itself for the duration of the test
run, so the test suite is self-contained.
