# Appendix — Complete Type Reference

[12-types.md](../12-types.md) is the canonical, field-by-field reference for every
shared `core` type, with full rationale for every field. This appendix is a quick-lookup
index into that chapter, plus the web-layer types it doesn't cover in depth.

## `core/src/types/index.ts` — quick index

| Type | One-line purpose | Full treatment |
|---|---|---|
| `ElementGeometry` | Per-element geometry captured alongside a screenshot | [12-types.md](../12-types.md) |
| `RunCapture` | One route+viewport observation: screenshot + geometry | [12-types.md](../12-types.md) |
| `DetectedIssue` | One confirmed observation, not yet deduplicated | [12-types.md](../12-types.md) |
| `LayoutUnderstanding` | Defined, deliberately unimplemented | [12-types.md](../12-types.md), [34-limitations.md](../34-limitations.md) |
| `IssueGroup` | A root-cause-deduplicated cluster resolved to one `CodeLocation` | [12-types.md](../12-types.md), [17-planning-engine.md](../17-planning-engine.md) |
| `ConflictWarning` | Two groups whose primary references overlap | [12-types.md](../12-types.md) |
| `RepairPlan` | Planning's full output | [12-types.md](../12-types.md) |
| `SourceReference` | One source location, tagged `role`/`groupingKey`/`editTarget` | [12-types.md](../12-types.md), [16-code-intelligence.md](../16-code-intelligence.md) |
| `ComponentHierarchyEntry` | One entry in a component render path | [12-types.md](../12-types.md) |
| `CodeLocation` | Where an `IssueGroup`'s root cause lives | [12-types.md](../12-types.md) |
| `LocationResolutionResult` | Resolved-or-unresolved discriminated union | [12-types.md](../12-types.md) |
| `ProposedPatch` | A candidate real unified diff | [12-types.md](../12-types.md), [18-repair-engine.md](../18-repair-engine.md) |
| `ReviewFinding` | One structural check's verdict | [12-types.md](../12-types.md) |
| `ReviewResult` | The Reviewer's aggregate verdict | [12-types.md](../12-types.md), [19-reviewer-engine.md](../19-reviewer-engine.md) |
| `DetectorObservationResult` | One detector's pass/fail at one point | [12-types.md](../12-types.md) |
| `RegressionCheckResult` | A regression-check observation | [12-types.md](../12-types.md) |
| `VerificationResult` | The empirical verification outcome | [12-types.md](../12-types.md), [20-verification-engine.md](../20-verification-engine.md) |
| `VerifiedRepair` | One group's complete, assembled evidence trail | [12-types.md](../12-types.md) |
| `PrResult` / `IssueResult` | A real PR's or Issue's identity | [12-types.md](../12-types.md) |
| `GitHubOutcome` | Always exactly one of PR / Issue / no-artifact | [12-types.md](../12-types.md), [21-github-engine.md](../21-github-engine.md) |
| `RunState` | Every state the orchestrator can occupy | [11-state-machine.md](../11-state-machine.md) |
| `RunSummary` | The final tallied run report | [12-types.md](../12-types.md) |
| `RepairAttemptContext` | Retry context constructed by the orchestrator | [12-types.md](../12-types.md) |

## Engine-internal types (not shared, scoped to one engine)

| Type | Engine | File |
|---|---|---|
| `RepairStrategy` | Repair | `core/src/engines/repair/types.ts` |
| `NoConfidentRepairError` | Repair | `core/src/engines/repair/types.ts` |
| `ReviewCheck` | Reviewer | `core/src/engines/repair/reviewerChecks/types.ts` |
| `VerificationOutcome`, `VerifyPatchOptions` | Verification | `core/src/engines/verification/types.ts` |
| `GithubConfig`, `GithubConfigOverrides` | GitHub | `core/src/engines/github/octokit/githubClient.ts` |
| `AiProvider`, `ProviderConfig` | Design Review | `core/src/engines/designReview/providers/types.ts` |
| `DesignRecommendation`, `DesignReviewCategoryEvent` | Design Review | `core/src/engines/designReview/types.ts` |
| `ImplementOutcome` | Design Review | `core/src/engines/designReview/implement.ts` |

## `web/lib/types.ts` — web-layer types

Re-exports every core type listed above verbatim, plus:

| Type | Purpose |
|---|---|
| `AiSettingsStatus` | The Settings page's own view of BYOK state — never the real key |
| `RepositorySummary` | One local project folder the native picker can offer |
| `ProjectValidationResult` / `ProjectValidationFailure` / `ProjectValidationSuccess` | `validateProjectFolder`'s return shape |
| `NativePickerStatus` | Gates Local Development mode's own presentation |
| `UrlMode` | `'local-dev' \| 'deployed'` |
| `RepositorySourceMode` | `'local' \| 'github'` |
| `StartAnalysisInput` | The landing page's POST body to `/api/analyze` |
| `HealthScore` | The deterministic Overall UI Health Score |
| `ExecutiveSummary` | The Results page's top-of-page summary card data |
| `RunStatus` / `DesignReviewStatus` | Persisted run/design-review lifecycle status |
| `ImplementRecord` | One recommendation's Implement-flow state |
| `RunRecord` | The full per-run JSON persistence record |

Full field-by-field detail for the web-layer types lives in
[12-types.md](../12-types.md)'s closing section and in [23-ui-architecture.md](../23-ui-architecture.md) /
[24-api.md](../24-api.md) wherever a specific type is actually consumed.
