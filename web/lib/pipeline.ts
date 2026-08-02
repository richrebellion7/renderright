// The sole integration point between the web layer and core/ (Section 5). Every
// deterministic engine is called exactly as built — this module only parameterizes,
// persists, and streams; it never reinterprets any engine's output.
import { randomUUID } from 'node:crypto';
import { runPipeline } from '@renderright/core/dist/orchestrator/stateMachine.js';
import { generateGithubArtifact } from '@renderright/core/dist/engines/github/index.js';
import { ROUTES } from '@renderright/core/dist/engines/screenshot/config.js';
import type { TransitionLogEntry } from '@renderright/core/dist/orchestrator/runLogger.js';
import { listLocalRepositories } from './repositories';
import { getRepositoryGithubRemote } from './gitRemote';
import { recordTransition, registerRun, markRunDone, getRecordedTransitions } from './runRegistry';
import { loadRun, saveRun } from './runStore';
import { buildExecutiveSummary } from './executiveSummary';
import type { RunRecord, StartAnalysisInput } from './types';

export { listLocalRepositories };

/** Splits a target URL into (origin, pathname) — the single-URL-mode route for a non-Playground repository. */
function splitTargetUrl(targetUrl: string): { baseUrl: string; route: string } {
  const parsed = new URL(targetUrl);
  return { baseUrl: parsed.origin, route: parsed.pathname || '/' };
}

/**
 * Starts a real analysis run in the background and returns immediately with its runId —
 * the run continues executing (this server process stays alive for its duration); the
 * web layer streams its progress via /api/analyze/[runId]/stream and polls/reads its
 * final result via /api/analyze/[runId]/result, both backed by the same runId.
 */
export function startAnalysis(input: StartAnalysisInput): { runId: string } {
  const runId = randomUUID();
  registerRun(runId);

  const repositories = listLocalRepositories();
  const repository = repositories.find((candidate) => candidate.path === input.repositoryPath);
  const isFullAnalysis = repository?.capabilityTier === 'full-analysis';

  const captureOptions = isFullAnalysis
    ? { baseUrl: input.targetUrl, routes: ROUTES }
    : (() => {
        const { baseUrl, route } = splitTargetUrl(input.targetUrl);
        return { baseUrl, routes: [route] };
      })();

  const githubRemote = getRepositoryGithubRemote(input.repositoryPath);
  const githubConfigOverrides = githubRemote ? { owner: githubRemote.owner, repo: githubRemote.repo } : {};

  const record: RunRecord = {
    runId,
    createdAt: new Date().toISOString(),
    repositoryPath: input.repositoryPath,
    repositoryName: repository?.name ?? input.repositoryPath,
    targetUrl: input.targetUrl,
    urlMode: input.urlMode,
    status: 'running',
    transitions: [],
    verifiedRepairs: [],
    designReviewStatus: 'not-started',
    designRecommendations: [],
  };
  saveRun(record);

  const onTransition = (entry: TransitionLogEntry): void => {
    recordTransition(runId, entry);
  };

  // Deliberately not awaited: the pipeline runs for minutes against real infrastructure
  // (Playwright, git worktrees). The HTTP request that triggered this returns
  // immediately with the runId; the client watches progress over SSE.
  void runPipeline({
    stopBeforeGitHub: true,
    onTransition,
    captureOptions,
    githubConfigOverrides,
  })
    .then((result) => {
      const finished: RunRecord = {
        ...record,
        status: result.finalState === 'ERROR' ? 'error' : 'complete',
        finalState: result.finalState,
        summary: result.summary,
        verifiedRepairs: result.verifiedRepairs,
        transitions: [], // superseded by runRegistry's live-recorded transitions, merged below
      };
      // The real source of truth for what happened is runRegistry's own live-recorded
      // transitions (identical to what every SSE subscriber actually saw) — not the
      // stale, empty-transitions JSON written at the very start of this run.
      const withTransitions: RunRecord = { ...finished, transitions: getRecordedTransitions(runId) };
      withTransitions.executiveSummary = buildExecutiveSummary(withTransitions.summary!, 0);
      saveRun(withTransitions);
      markRunDone(runId);
    })
    .catch((error: unknown) => {
      const failed: RunRecord = {
        ...record,
        status: 'error',
        errorMessage: error instanceof Error ? error.message : String(error),
        transitions: getRecordedTransitions(runId),
      };
      saveRun(failed);
      markRunDone(runId);
    });

  return { runId };
}

export function getRunResult(runId: string): RunRecord | undefined {
  return loadRun(runId);
}

/**
 * Triggers GitHub artifact creation for a run whose analysis already completed with
 * stopBeforeGitHub — an explicit user action (the Results page's "Create Pull Request"
 * button), not something that happens automatically at the end of every run (Section 8).
 */
export async function createPullRequestForRun(runId: string): Promise<RunRecord> {
  const record = loadRun(runId);
  if (!record || !record.summary) {
    throw new Error(`Run ${runId} has no completed analysis to create a GitHub artifact from.`);
  }

  const githubRemote = getRepositoryGithubRemote(record.repositoryPath);
  const githubConfigOverrides = githubRemote ? { owner: githubRemote.owner, repo: githubRemote.repo } : {};

  const { githubOutcome: _placeholder, ...summaryWithoutGithubOutcome } = record.summary;
  const githubOutcome = await generateGithubArtifact(record.verifiedRepairs, summaryWithoutGithubOutcome, githubConfigOverrides);

  const updated: RunRecord = { ...record, summary: { ...record.summary, githubOutcome } };
  saveRun(updated);
  return updated;
}
