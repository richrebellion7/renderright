// Engine-local types for the Design Review Engine (v1 productization) — the first and
// only place in the entire codebase where an LLM makes a judgment call about what's
// wrong or worth changing. Everywhere else, that judgment remains exactly as
// deterministic as it has been since Milestone 4.
import type { DetectedIssue } from '../../types/index.js';

export type DesignReviewCategory = 'spacing' | 'typography' | 'hierarchy' | 'consistency' | 'visual-balance';

/** Every category a real review walks through, in the fixed order they're actually reviewed. */
export const DESIGN_REVIEW_CATEGORIES: readonly DesignReviewCategory[] = [
  'spacing',
  'typography',
  'hierarchy',
  'consistency',
  'visual-balance',
];

/**
 * One subjective visual/UX recommendation from a single category-scoped Claude call.
 * Renamed from the earlier "Suggestion" concept (Section 6) — a real rename throughout
 * the codebase and product, not just a UI label, so the code and the product agree with
 * each other that this is an expert design review, not a chatbot's opinion.
 */
export interface DesignRecommendation {
  id: string;
  category: DesignReviewCategory;
  title: string;
  description: string;
  reasoning: string;
  affectedComponent?: string;
  severity: 'low' | 'medium' | 'high';
}

/** One category call's real completion event, emitted through RunLogger's subscriber mechanism (Section 6/12). */
export interface DesignReviewCategoryEvent {
  category: DesignReviewCategory;
  status: 'started' | 'completed' | 'failed';
  recommendationCount?: number;
  /** A real, incremental fragment of the model's own streamed reasoning for this category (Additional Product Requirement #9) — never a fabricated typing animation. Present only on 'started'-phase progress ticks, not on 'completed'/'failed'. */
  reasoningDelta?: string;
  errorMessage?: string;
}

/** Notified with every real category-level event as the Design Review Engine runs (mirrors RunLogger.subscribe). */
export type DesignReviewSubscriber = (event: DesignReviewCategoryEvent) => void;

/** DetectedIssue types Design Review should treat as already handled — recommendations must not re-flag anything already fixed deterministically. */
export type AlreadyFixedIssueType = DetectedIssue['type'];
