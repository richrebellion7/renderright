# RenderRight Engineering Handbook

This is the internal engineering handbook for RenderRight — not a README, not API
documentation, not a user guide. It exists so that if every engineer who built this
system disappeared tomorrow, a new senior engineer could pick it up, understand every
decision that shaped it, rebuild any part of it, extend it correctly, and defend why it
works the way it does.

Every claim in this handbook is derived from the actual repository as it exists at the
time of writing (branch `v1-productization`, monorepo root
`renderright/`) — not from memory, not from what the system was originally
*planned* to be. Where the code and an earlier design document disagree, the code wins,
and the disagreement is called out explicitly. Where something could not be determined
from the repository itself, that is stated plainly rather than guessed.

## How this handbook is organized

The chapters are numbered in the order a new engineer should read them — each one
assumes everything before it. You do not need to read it end to end in one sitting;
each chapter is self-contained enough to be read on its own once you've read
[04-system-overview.md](04-system-overview.md) and [12-types.md](12-types.md), which
between them establish every vocabulary term the rest of the handbook uses without
re-explaining.

| # | Document | What it covers |
|---|---|---|
| 01 | [Introduction](01-introduction.md) | What RenderRight is, in one page |
| 02 | [Project Vision](02-project-vision.md) | The two workflows RenderRight exists to serve, and why |
| 03 | [Problem Statement](03-problem-statement.md) | The actual problem being solved, and why naive approaches fail |
| 04 | [System Overview](04-system-overview.md) | The whole system, top to bottom, in one diagram and one narrative |
| 05 | [Complete Architecture](05-complete-architecture.md) | Every subsystem, every boundary, every dependency |
| 06 | [Folder Structure](06-folder-structure.md) | Why the repository is organized the way it is |
| 07 | [Tech Stack](07-tech-stack.md) | Every dependency, and why it was chosen |
| 08 | [Data Flow](08-data-flow.md) | How data moves through the system, end to end |
| 09 | [Pipeline](09-pipeline.md) | One complete analysis run, traced in minute detail |
| 10 | [Orchestrator](10-orchestrator.md) | The function that actually drives a run |
| 11 | [State Machine](11-state-machine.md) | Every state, every transition, every edge case |
| 12 | [Types](12-types.md) | Every shared type, field by field, with rationale |
| 13 | [Engineering Philosophy](13-engineering-philosophy.md) | Why deterministic-by-default; where and why AI is used |
| 14 | [Screenshot Engine](14-screenshot-engine.md) | Real browser capture (Playwright) |
| 15 | [Detection Engine](15-detection-engine.md) | Deterministic, geometry-based defect detection |
| 16 | [Code Intelligence Engine](16-code-intelligence.md) | AST-based source resolution |
| 17 | [Planning Engine](17-planning-engine.md) | Grouping, conflict detection, repair ordering |
| 18 | [Repair Engine](18-repair-engine.md) | Deterministic patch generation |
| 19 | [Reviewer](19-reviewer-engine.md) | Structural patch review before verification |
| 20 | [Verification Engine](20-verification-engine.md) | Real re-provisioning and re-detection |
| 21 | [GitHub Engine](21-github-engine.md) | Real PR/Issue creation |
| 22 | [Design Review (AI)](22-design-review-ai.md) | The one intentionally AI-driven subsystem |
| 23 | [UI Architecture](23-ui-architecture.md) | Every page, every component |
| 24 | [API](24-api.md) | Every route, request/response shape |
| 25 | [Authentication](25-authentication.md) | Auth.js, sessions, GitHub OAuth |
| 26 | [BYOK](26-byok.md) | Bring-your-own-AI-key: storage, encryption, degradation |
| 27 | [OAuth](27-oauth.md) | The GitHub OAuth flow specifically, end to end |
| 28 | [Local vs. Cloud](28-local-vs-cloud.md) | The two-execution-environment product architecture |
| 29 | [Storage](29-storage.md) | Run persistence, no database, why |
| 30 | [Deployment](30-deployment.md) | Docker, Railway, Fly.io, environment variables |
| 31 | [Testing](31-testing.md) | Testing philosophy across both workspaces |
| 32 | [Security](32-security.md) | Threat model, what's protected, what isn't |
| 33 | [Performance](33-performance.md) | Real costs, real bottlenecks |
| 34 | [Limitations](34-limitations.md) | What genuinely doesn't work yet, and why |
| 35 | [Future Roadmap](35-future-roadmap.md) | What naturally extends this system |
| 36 | [Glossary](36-glossary.md) | Every term, defined once |

## Appendices

| Appendix | Contents |
|---|---|
| [Architecture Decision Records](appendices/adr/) | Every major decision, alternatives considered, why rejected |
| [Complete Type Reference](appendices/type-reference.md) | Every exported type in the codebase, cross-referenced |
| [Diagrams](appendices/diagrams.md) | Every Mermaid diagram in the handbook, collected in one place |
| [Milestone Timeline](appendices/milestone-timeline.md) | The real, reconstructed build history |

## Documents this handbook builds on, not replaces

Three documents already existed in `docs/` before this handbook and are treated as
primary sources throughout, not superseded:

- [`environment-contract.md`](environment-contract.md) — the exact, authoritative
  description of the Playground fixture app's three seeded defects. Every engine
  chapter that discusses a defect type cites this file rather than re-describing the
  defects from scratch.
- [`repo-state.md`](repo-state.md) — a real architecture-review document written mid-project,
  arguing (successfully) that the Planning engine should be deterministic rather than
  AI-based. This is the single richest source of "why" in the repository and is quoted
  extensively in [13-engineering-philosophy.md](13-engineering-philosophy.md) and
  [17-planning-engine.md](17-planning-engine.md).
- [`milestone-6-repository-briefing.md`](milestone-6-repository-briefing.md) — a factual
  snapshot of the repository immediately after Milestone 6 shipped, useful as a dated
  checkpoint against which later drift can be measured.

## A note on how this handbook was produced

This handbook was written by systematically reading the entire repository — every
engine's source and tests, every web-layer route and component, every deployment and
configuration file — and organizing what was actually found, including the extensive
inline rationale comments the original engineers already left throughout the codebase
(this is an unusually well-documented codebase at the code-comment level; this handbook's
job is to organize and cross-reference that knowledge, not invent it). Nothing in this
handbook is speculative. Where a design decision's rationale could not be found anywhere
in the repository, this handbook says so rather than fabricating one.
