# RenderRight

An npm workspaces monorepo with two packages:

- **`playground/`** — the Lumen Playground: a small, polished-looking React + Tailwind fixture
  app with three precisely seeded, known-location visual defects. It exists to give the rest of
  RenderRight a real, running, broken application to operate against. See
  [`docs/environment-contract.md`](docs/environment-contract.md) for exactly what's broken and where.
- **`core/`** — the RenderRight orchestration engine: the state machine, typed data contracts,
  and (currently stubbed) engines — screenshot capture, detection, code intelligence, repair,
  verification, and GitHub PR generation — that will eventually detect and fix the Playground's
  defects automatically.

## Install

From the repo root:

```
npm install
```

This installs dependencies for both workspace members in one pass.

## Running the Playground

```
npm run dev --workspace=playground
```

Starts the fixture app's dev server on `http://localhost:5173`.

## Running core

```
npm run build --workspace=core
npm run test --workspace=core
npm run start --workspace=core
```

`npm run start --workspace=core` runs the orchestration CLI end-to-end against stub/fixture data
and prints a final run summary.
