# 07 — Tech Stack

## Root

The root `package.json` declares only an npm workspaces configuration
(`private: true`, `workspaces: ["core", "web", "playground"]`) — no dependencies, no
scripts of its own. Every actual dependency lives in one of the three member packages.

## `core/` — `@renderright/core`

```json
"type": "module",
"dependencies": {
  "@anthropic-ai/sdk": "^0.115.0",
  "@google/generative-ai": "^0.24.1",
  "@octokit/rest": "^22.0.1",
  "openai": "^7.3.0",
  "playwright": "1.62.0"
},
"devDependencies": {
  "@types/node": "...",
  "tsx": "...",
  "typescript": "^5.7.2",
  "vitest": "^2.1.8"
}
```

- **`playwright`** — pinned to an **exact** version (`1.62.0`, no caret), not the usual
  semver range. This is not stylistic; it's the fix for a real bug (see
  [30-deployment.md](30-deployment.md) and the Dockerfile's own comment): the Docker
  base image tag must match the *actually-resolved* Playwright version exactly, and an
  exact pin in `package.json` is what makes that resolution stable and verifiable
  (`npm ls playwright`) rather than drifting silently on every `npm install`.
- **`@anthropic-ai/sdk`, `@google/generative-ai`, `openai`** — the three native SDKs
  backing three of the four BYOK AI providers (the fourth, OpenRouter, reuses the
  `openai` SDK's OpenAI-compatible client rather than needing its own — see
  [22-design-review-ai.md](22-design-review-ai.md)). All three are used exclusively by
  the Design Review engine; no other engine imports any of them.
- **`@octokit/rest`** — the GitHub REST API client backing the GitHub engine's real
  branch/PR/Issue creation.
- **`tsx`** — runs `core/src/cli/index.ts` directly from TypeScript source in
  development, without a separate build step.
- **`vitest`** — the test runner for both `core` and `web`, chosen consistently across
  the whole monorepo.
- **`type: module`** — `core` is pure ESM throughout; every internal import uses
  explicit `.js` extensions (TypeScript's ESM-resolution convention), visible in every
  cross-file import statement in the codebase.

Notably absent: no web framework, no React, nothing browser-specific except Playwright
itself (which drives a real browser but is a Node-side automation library, not a
frontend dependency). This is the concrete evidence for the claim in
[06-folder-structure.md](06-folder-structure.md) that `core` is genuinely usable
standalone.

## `web/` — the Next.js product

```json
"dependencies": {
  "@radix-ui/react-dialog": "^1.1.4",
  "@radix-ui/react-progress": "^1.1.1",
  "@radix-ui/react-slot": "^1.1.1",
  "@radix-ui/react-tabs": "^1.1.2",
  "@renderright/core": "*",
  "class-variance-authority": "...",
  "clsx": "...",
  "lucide-react": "^0.469.0",
  "next": "^15.1.4",
  "next-auth": "^5.0.0-beta.32",
  "react": "^18.3.1",
  "react-diff-viewer-continued": "...",
  "swr": "^2.3.0",
  "tailwind-merge": "^2.6.0"
},
"devDependencies": {
  "tailwindcss": "^3.4.17",
  "tailwindcss-animate": "^1.0.7",
  "typescript": "^5.7.2",
  "vitest": "^2.1.8"
}
```

- **`@renderright/core: "*"`** — resolved via npm workspaces to the local `core/`
  package, not a published registry version. `web/package.json`'s `predev` and
  `prebuild` scripts both run `npm --prefix ../core run build` first, so `core` is
  always freshly rebuilt before `web` starts or builds — the workspace link is live
  source, not a cached artifact.
- **`next: ^15.1.4`** — Next.js 15, App Router (every route in `web/app/` uses the App
  Router's file-based routing and Route Handlers, not the older Pages Router).
- **`next-auth: ^5.0.0-beta.32`** — Auth.js v5 (still in beta at this version), the
  GitHub OAuth implementation. See [25-authentication.md](25-authentication.md) and
  [27-oauth.md](27-oauth.md).
- **`@radix-ui/react-*` + `class-variance-authority` + `clsx` + `tailwind-merge`** — the
  shadcn/ui convention: unstyled, accessible Radix primitives wrapped in
  Tailwind-styled components living under `web/components/ui/`, composed with `cva` for
  variant handling. See [23-ui-architecture.md](23-ui-architecture.md).
- **`swr`** — client-side data fetching for anything not streamed over SSE (session
  status, repository lists, settings).
- **`react-diff-viewer-continued`** — renders `ProposedPatch.diff` as a readable
  side-by-side/unified diff in the Results page's `DiffViewer` component.
- **`lucide-react`** — the icon set used throughout every component.
- **`tailwindcss` + `tailwindcss-animate`** — the styling system; note
  `tailwind.config.ts` genuinely had a real bug fixed this project (a `require()` call
  that broke under Next.js's ESM PostCSS config loader once `web/package.json` declared
  `"type": "module"` — see [30-deployment.md](30-deployment.md)'s account of bugs caught
  during productization).

## `playground/` — the fixture app

```json
"dependencies": {
  "react": "^18.3.1",
  ...
},
"devDependencies": {
  "tailwindcss": "^3.4.15",
  "typescript": "~5.6.2",
  ...
}
```

A deliberately ordinary Vite + React + Tailwind app — nothing about its own stack is
special; what makes it useful is entirely in its content (three seeded defects, see
[`environment-contract.md`](environment-contract.md)), not its tooling. Its dev server
is pinned to port 5173 explicitly in `vite.config.ts` (not left to Vite's
default-port-fallback behavior), because the Screenshot engine's default capture target
assumes that exact port.

## Why Vitest, consistently

Both `core` and `web` use Vitest, not Jest — kept consistent across the monorepo rather
than picking per-package. See [31-testing.md](31-testing.md) for the actual testing
philosophy this enables (real filesystem, real git, real browser, minimal mocking).

## Why TypeScript everywhere, strictly

Every package is TypeScript-first with no JavaScript source files anywhere in `core/src`,
`web/app`, `web/components`, `web/lib`, or `playground/src`. The shared type contracts in
`core/src/types/index.ts` are the backbone the entire system's determinism claims rest on
— see [12-types.md](12-types.md) for why this matters architecturally, not just
stylistically.
