// Shared types for the web layer. Types re-exported from @renderright/core are the
// real, already-produced evidence contracts (Section 5 of the v1 handoff) — nothing
// here reinterprets or duplicates their meaning, only adds web-layer-specific shapes
// around them (persistence records, API payloads).
import type { GitHubOutcome, RunCapture, RunSummary, VerifiedRepair } from '@renderright/core/dist/types/index.js';
import type { TransitionLogEntry } from '@renderright/core/dist/orchestrator/runLogger.js';
import type {
  DesignRecommendation,
  DesignReviewCategory,
  DesignReviewCategoryEvent,
} from '@renderright/core/dist/engines/designReview/types.js';
import type { ImplementOutcome } from '@renderright/core/dist/engines/designReview/implement.js';
import type { AiProviderId } from '@renderright/core/dist/engines/designReview/providers/types.js';

export type {
  RunSummary,
  VerifiedRepair,
  TransitionLogEntry,
  DesignRecommendation,
  DesignReviewCategory,
  GitHubOutcome,
  RunCapture,
  DesignReviewCategoryEvent,
  ImplementOutcome,
  AiProviderId,
};

/** The Settings page's own view of provider state — never includes the real key
 * (Part 5 of the v2 handoff: the app never re-displays a stored secret). */
export interface AiSettingsStatus {
  configured: boolean;
  provider?: AiProviderId;
  model?: string;
  apiKeyLastFour?: string;
}

/** One local project folder the native picker can offer (Section 3/10). */
export interface RepositorySummary {
  name: string;
  path: string;
  /** False when the folder has no .git — still a perfectly analyzable project (Part 1,
   * v5 handoff), just one where PR creation and branch detection aren't possible. */
  isGitRepository: boolean;
  /** Null exactly when isGitRepository is false — there is no meaningful "current
   * branch" for a folder that isn't a git repository at all. */
  currentBranch: string | null;
  /**
   * 'full-analysis': the backend's deterministic Code Intelligence/Repair resolvers and
   * strategies genuinely recognize this repository's file structure — the complete
   * pipeline can locate, repair, review, and verify real defects.
   * 'visual-detection-only': Screenshot/Detection still run for real against it, but
   * source-level repair is honestly disabled — Code Intelligence has no resolver for an
   * unrecognized repository's structure, so every detected issue naturally ends up
   * unresolved rather than fabricating a fix.
   */
  capabilityTier: 'full-analysis' | 'visual-detection-only';
  /** A sensible pre-fill guess for the Local Development Server URL field, when one is possible. */
  suggestedLocalUrl?: string;
  /** Best-effort detected frontend framework (Next.js, Vue, React, ...) shown on the
   * repository card. Undefined when package.json exists but no known framework matched —
   * that's not a validation failure, just nothing to label. */
  framework?: string;
}

/** 'not-git' is deliberately not a failure reason — a folder with no .git is still a
 * valid, analyzable selection (Part 1, v5 handoff); see RepositorySummary.isGitRepository
 * for how that's surfaced instead, as an advisory note rather than a rejection. */
export type ProjectValidationFailureReason = 'not-found' | 'not-frontend';

export interface ProjectValidationFailure {
  ok: false;
  reason: ProjectValidationFailureReason;
  message: string;
}

export interface ProjectValidationSuccess {
  ok: true;
  repository: RepositorySummary;
}

/** The result of validating a folder the user picked in Local Development mode's project
 * picker (Part 1, v4 handoff): must exist, be a Git repository, and contain a package.json
 * before it becomes a selectable repository. */
export type ProjectValidationResult = ProjectValidationSuccess | ProjectValidationFailure;

/** Whether this deployment's server process can open a native OS folder dialog at all —
 * gates Local Development mode itself (Part 1, v5 handoff). False on any headless cloud
 * deployment (Railway, Fly.io) with no graphical desktop session; GitHub Repository mode
 * is the intended way to use this app there instead. */
export interface NativePickerStatus {
  available: boolean;
  reason?: string;
}

export type UrlMode = 'local-dev' | 'deployed';

/** The two first-class ways to select a repository (Part 1 of the v2 handoff) — the
 * deterministic pipeline itself never branches on this; it only changes how the
 * repository/target-URL step is populated and where PR/Issue ownership comes from. */
export type RepositorySourceMode = 'local' | 'github';

export type StartAnalysisInput =
  | { source: 'local'; repositoryPath: string; targetUrl: string; urlMode: UrlMode }
  | { source: 'github'; githubOwner: string; githubRepoName: string; githubDefaultBranch: string; targetUrl: string };

/** The deterministic, non-AI Overall UI Health Score (Additional Product Requirement #1). */
export interface HealthScore {
  score: number; // 0-100
  label: 'Excellent' | 'Good' | 'Fair' | 'Needs Attention';
}

/** The deterministically-templated card at the top of the Results page (Section 14-15). */
export interface ExecutiveSummary {
  totalIssuesDetected: number;
  verifiedCount: number;
  designRecommendationCount: number;
  health: HealthScore;
  summarySentence: string;
}

export type RunStatus = 'running' | 'complete' | 'error';
export type DesignReviewStatus = 'not-started' | 'running' | 'complete';

/** One recommendation's Implement-flow state (Phase 4) — keyed by DesignRecommendation.id
 * on RunRecord.implementResults. 'running' persists across the request since Implement
 * involves a real Claude call plus a real worktree/dev-server provisioning cycle. */
export interface ImplementRecord {
  status: 'running' | 'done' | 'error';
  outcome?: ImplementOutcome;
  errorMessage?: string;
  /** Set once the user explicitly confirms opening a PR for this one implemented change. */
  prOutcome?: GitHubOutcome;
}

/**
 * The full per-run JSON persistence record (Section 3/7/19) — everything needed to
 * revisit a completed run's Engineering Timeline and evidence without rerunning the
 * pipeline (the Previous Runs page, Additional Product Requirement #7).
 */
export interface RunRecord {
  runId: string;
  createdAt: string;
  source: RepositorySourceMode;
  /** Populated for source: 'local' only. */
  repositoryPath?: string;
  /** Populated for source: 'github' only — the repository/website relationship is
   * displayed plainly (Part 2 of the v2 handoff); RenderRight never attempts to verify
   * that targetUrl is genuinely this repository's deployment. */
  githubOwner?: string;
  githubRepoName?: string;
  repositoryName: string;
  targetUrl: string;
  urlMode: UrlMode;
  status: RunStatus;
  errorMessage?: string;
  transitions: TransitionLogEntry[];
  finalState?: string;
  summary?: RunSummary;
  verifiedRepairs: VerifiedRepair[];
  executiveSummary?: ExecutiveSummary;
  designReviewStatus: DesignReviewStatus;
  designRecommendations: DesignRecommendation[];
  designReviewError?: string;
  implementResults?: Record<string, ImplementRecord>;
}
