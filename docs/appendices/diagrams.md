# Appendix — Diagram Index

Every Mermaid diagram in this handbook, collected here for quick navigation. Each
diagram lives in its original chapter — this page is an index, not a duplicate copy, so
diagrams never drift out of sync with the prose around them.

| Diagram | Type | Chapter |
|---|---|---|
| Whole-system architecture (deterministic vs. AI, every zone) | Flowchart | [04-system-overview.md](../04-system-overview.md) |
| RenderRight Desktop vs. RenderRight Cloud deployment shapes | Flowchart | [04-system-overview.md](../04-system-overview.md) |
| Three-zone layering (contracts → engines → orchestration → presentation) | Flowchart | [05-complete-architecture.md](../05-complete-architecture.md) |
| Deterministic/AI boundary | Flowchart | [05-complete-architecture.md](../05-complete-architecture.md) |
| Local-vs-Cloud network boundary | Flowchart | [05-complete-architecture.md](../05-complete-architecture.md) |
| Click-to-live-stream sequence (browser → API → pipeline → SSE) | Sequence | [08-data-flow.md](../08-data-flow.md) |
| Data-shape transformation pipeline (`RunCapture` → `GitHubOutcome`) | Flowchart | [08-data-flow.md](../08-data-flow.md) |
| Where AI enters the data flow (Design Review's parallel path) | Flowchart | [08-data-flow.md](../08-data-flow.md) |
| Complete state machine (every state, every transition) | State diagram | [11-state-machine.md](../11-state-machine.md) |
| Planning's grouping + conflict-detection algorithm | Flowchart | [17-planning-engine.md](../17-planning-engine.md) |
| `proposePatch`'s strategy-selection and generation algorithm | Flowchart | [18-repair-engine.md](../18-repair-engine.md) |
| `reviewPatch`'s check-aggregation algorithm | Flowchart | [19-reviewer-engine.md](../19-reviewer-engine.md) |
| Verification's environment-error vs. content-failure classification | Flowchart | [20-verification-engine.md](../20-verification-engine.md) |
| GitHub PR creation's real API call sequence | Sequence | [21-github-engine.md](../21-github-engine.md) |
| Native OS folder dialog round-trip | Sequence | [28-local-vs-cloud.md](../28-local-vs-cloud.md) |
| GitHub OAuth sign-in flow, including the gating check | Sequence | [27-oauth.md](../27-oauth.md) |
| Landing page mode-selection flow | Flowchart | [23-ui-architecture.md](../23-ui-architecture.md) |
| Component hierarchy | Flowchart | [23-ui-architecture.md](../23-ui-architecture.md) |

## Reading order for the diagrams alone

If you only have time to look at diagrams before reading prose, this order builds
understanding fastest: the whole-system architecture diagram
([04](../04-system-overview.md)), the state machine
([11](../11-state-machine.md)), the data-shape transformation pipeline
([08](../08-data-flow.md)), then whichever engine's own algorithm diagram matches what
you're actually trying to understand or debug.
