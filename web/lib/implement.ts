// Web-layer wiring for the Design Review "Implement" flow (Phase 4) — mirrors
// pipeline.ts's and designReview.ts's pattern: run the real core engine, persist the
// result, never fabricate progress. Implement is synchronous-ish (a single Claude call
// plus one provisioning cycle, not a 5-category streamed sequence), so unlike Design
// Review's own start, this awaits the result directly rather than streaming events.
import { implementRecommendation } from '@renderright/core/dist/engines/designReview/implement.js';
import { generateGithubArtifact } from '@renderright/core/dist/engines/github/index.js';
import type { VerifiedRepair } from '@renderright/core/dist/types/index.js';
import { extractBaselineCaptures } from './extractCaptures';
import { getRepositoryGithubRemote } from './gitRemote';
import { resolveAiProvider } from './aiSettings';
import { loadRun, saveRun } from './runStore';
import type { ImplementRecord, RunRecord } from './types';

function findRecommendation(record: RunRecord, recommendationId: string) {
  return record.designRecommendations.find((candidate) => candidate.id === recommendationId);
}

/**
 * Runs the real Implement flow for one recommendation and persists the outcome on the
 * run record, keyed by recommendation id. Awaited directly (not backgrounded) — the
 * route handler that calls this simply takes longer to respond while the real work
 * (one Claude call, one provisioning cycle) happens, exactly like any other synchronous
 * server action; no separate SSE channel is needed for a single-shot action.
 */
export async function runImplement(runId: string, recommendationId: string): Promise<RunRecord> {
  const record = loadRun(runId);
  if (!record) throw new Error(`No run found for id "${runId}".`);

  const recommendation = findRecommendation(record, recommendationId);
  if (!recommendation) {
    throw new Error(`Run ${runId} has no design recommendation with id "${recommendationId}".`);
  }

  const baselineCaptures = extractBaselineCaptures(record.transitions);

  const provider = resolveAiProvider();
  if (!provider) {
    const entry: ImplementRecord = {
      status: 'error',
      errorMessage: 'No AI provider has been configured. Connect one from Settings to use Implement.',
    };
    const updated: RunRecord = { ...record, implementResults: { ...record.implementResults, [recommendationId]: entry } };
    saveRun(updated);
    return updated;
  }

  let entry: ImplementRecord;
  try {
    const outcome = await implementRecommendation(recommendation, baselineCaptures, provider);
    entry = { status: 'done', outcome };
  } catch (error) {
    entry = { status: 'error', errorMessage: error instanceof Error ? error.message : String(error) };
  }

  const updated: RunRecord = {
    ...record,
    implementResults: { ...record.implementResults, [recommendationId]: entry },
  };
  saveRun(updated);
  return updated;
}

/**
 * Opens a real Pull Request for one already-implemented recommendation — an explicit,
 * separate user action (never automatic), reusing GitHub Engine's existing, unmodified
 * plumbing exactly as Mandatory Fixes' "Create Pull Request" button does. The
 * 'implemented' outcome's group/patch/review are wrapped into a VerifiedRepair-shaped
 * object; `verification.passed` here reflects only "a real, patched instance was
 * provisioned and rendered successfully" (see implement.ts's explanation text) — no
 * detector ran, since none exists for a subjective recommendation. This is why the PR is
 * gated entirely behind an explicit human "Confirm & Create PR" click after reviewing
 * the real before/after evidence, never opened automatically.
 */
export async function confirmImplementPr(
  runId: string,
  recommendationId: string,
  githubAccessToken?: string,
): Promise<RunRecord> {
  const record = loadRun(runId);
  if (!record) throw new Error(`No run found for id "${runId}".`);
  if (!record.summary) throw new Error(`Run ${runId} has no completed analysis summary to attach a PR to.`);

  const entry = record.implementResults?.[recommendationId];
  if (!entry || entry.status !== 'done' || entry.outcome?.kind !== 'implemented') {
    throw new Error(`Recommendation "${recommendationId}" has no successfully implemented change to open a PR for.`);
  }

  const { group, patch, review, beforeScreenshot, afterScreenshot, explanation } = entry.outcome;
  const verifiedRepair: VerifiedRepair = {
    group,
    patch,
    review,
    verification: {
      passed: true,
      perObservationResults: [],
      regressionCheckResults: [],
      beforeScreenshot,
      afterScreenshot,
      explanation,
    },
  };

  const configOverrides =
    record.source === 'github'
      ? { token: githubAccessToken, owner: record.githubOwner, repo: record.githubRepoName }
      : (() => {
          const githubRemote = record.repositoryPath ? getRepositoryGithubRemote(record.repositoryPath) : undefined;
          return githubRemote
            ? { token: githubAccessToken, owner: githubRemote.owner, repo: githubRemote.repo }
            : { token: githubAccessToken };
        })();

  const { githubOutcome: _placeholder, ...summaryWithoutGithubOutcome } = record.summary;
  const prOutcome = await generateGithubArtifact([verifiedRepair], summaryWithoutGithubOutcome, configOverrides);

  const updated: RunRecord = {
    ...record,
    implementResults: { ...record.implementResults, [recommendationId]: { ...entry, prOutcome } },
  };
  saveRun(updated);
  return updated;
}
