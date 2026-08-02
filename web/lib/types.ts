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
};

/** One locally-checked-out git repository the picker can offer (Section 3/10). */
export interface RepositorySummary {
  name: string;
  path: string;
  currentBranch: string;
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
}

export type UrlMode = 'local-dev' | 'deployed';

export interface StartAnalysisInput {
  repositoryPath: string;
  targetUrl: string;
  urlMode: UrlMode;
}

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
  repositoryPath: string;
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
