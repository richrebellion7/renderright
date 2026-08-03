// Web-layer wiring for the Design Review Engine (Phase 3) — mirrors pipeline.ts's
// pattern exactly: start the real engine in the background, stream its real events via
// a registry, persist the final recommendations once all 5 categories complete.
import { runDesignReview } from '@renderright/core/dist/engines/designReview/index.js';
import type { DesignReviewCategoryEvent } from '@renderright/core/dist/engines/designReview/types.js';
import { extractBaselineCaptures } from './extractCaptures';
import { registerDesignReview, recordDesignReviewEvent, markDesignReviewDone } from './designReviewRegistry';
import { resolveAiProvider } from './aiSettings';
import { loadRun, saveRun } from './runStore';
import type { RunRecord } from './types';

/**
 * Starts the real Design Review Engine for an already-completed run, in the background —
 * same non-awaited, stream-then-persist shape as startAnalysis in pipeline.ts. Throws
 * synchronously (before anything starts) if the run isn't in a state Design Review can
 * run against, so the API route can return a clean 400/404 instead of a dangling stream.
 */
export function startDesignReview(runId: string): void {
  const record = loadRun(runId);
  if (!record) {
    throw new Error(`No run found for id "${runId}".`);
  }
  if (record.status !== 'complete') {
    throw new Error(`Run ${runId} has not completed analysis yet — Design Review requires a finished run.`);
  }
  if (record.designReviewStatus === 'running') {
    throw new Error(`Design Review is already running for run ${runId}.`);
  }

  const captures = extractBaselineCaptures(record.transitions);
  registerDesignReview(runId);

  const running: RunRecord = { ...record, designReviewStatus: 'running' };
  saveRun(running);

  const provider = resolveAiProvider();
  if (!provider) {
    // No fabricated call, no thrown error to catch — plain product language (Part 5/6):
    // the honest, deterministic outcome when nothing has been configured yet.
    saveRun({
      ...running,
      designReviewStatus: 'complete',
      designRecommendations: [],
      designReviewError: 'No AI provider has been configured. Connect one from Settings to run Design Review.',
    });
    markDesignReviewDone(runId);
    return;
  }

  const onEvent = (event: DesignReviewCategoryEvent): void => {
    recordDesignReviewEvent(runId, event);
  };

  void runDesignReview(captures, record.verifiedRepairs, provider, onEvent)
    .then((recommendations) => {
      const current = loadRun(runId) ?? running;
      saveRun({ ...current, designReviewStatus: 'complete', designRecommendations: recommendations });
      markDesignReviewDone(runId);
    })
    .catch((error: unknown) => {
      const current = loadRun(runId) ?? running;
      const designReviewError = error instanceof Error ? error.message : String(error);
      saveRun({ ...current, designReviewStatus: 'complete', designRecommendations: [], designReviewError });
      markDesignReviewDone(runId);
    });
}
