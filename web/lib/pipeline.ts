// The sole integration point between the web layer and core/ (Section 5). Every
// deterministic engine is called exactly as built — this module only parameterizes,
// persists, and streams; it never reinterprets any engine's output.
import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { runPipeline } from '@renderright/core/dist/orchestrator/stateMachine.js';
import { generateGithubArtifact } from '@renderright/core/dist/engines/github/index.js';
import { ROUTES } from '@renderright/core/dist/engines/screenshot/config.js';
import type { TransitionLogEntry } from '@renderright/core/dist/orchestrator/runLogger.js';
import { describeRepository } from './localFilesystem';
import { getRepositoryGithubRemote } from './gitRemote';
import { detectGithubCapabilityTier } from './githubSession';
import { recordTransition, registerRun, markRunDone, getRecordedTransitions } from './runRegistry';
import { loadRun, saveRun } from './runStore';
import { buildExecutiveSummary } from './executiveSummary';
import type { RunRecord, StartAnalysisInput } from './types';

/** Splits a target URL into (origin, pathname) — the single-URL-mode route for a
 * repository the deterministic backend doesn't have resolvers built for. */
function splitTargetUrl(targetUrl: string): { baseUrl: string; route: string } {
  const parsed = new URL(targetUrl);
  return { baseUrl: parsed.origin, route: parsed.pathname || '/' };
}

function captureOptionsFor(isFullAnalysis: boolean, targetUrl: string): { baseUrl: string; routes: readonly string[] } {
  if (isFullAnalysis) return { baseUrl: targetUrl, routes: ROUTES };
  const { baseUrl, route } = splitTargetUrl(targetUrl);
  return { baseUrl, routes: [route] };
}

/**
 * Starts a real analysis run in the background and returns immediately with its runId —
 * the run continues executing (this server process stays alive for its duration); the
 * web layer streams its progress via /api/analyze/[runId]/stream and polls/reads its
 * final result via /api/analyze/[runId]/result, both backed by the same runId.
 *
 * v2: accepts either source mode (Part 1). For 'github', capability tier is determined
 * via a single real GitHub Contents API read (never a local clone — Section 10's
 * no-cloning principle holds), and PR/Issue ownership is the selected repository
 * directly, never derived from a local git remote. `githubAccessToken` — the caller's
 * resolved OAuth session token, when GitHub is connected — is threaded through so any
 * later "Create Pull Request" click authenticates as the real signed-in user, never a
 * self-hosted operator's static token, when one is available.
 */
export async function startAnalysis(input: StartAnalysisInput, githubAccessToken?: string): Promise<{ runId: string }> {
  const runId = randomUUID();
  registerRun(runId);

  let record: RunRecord;
  let captureOptions: { baseUrl: string; routes: readonly string[] };
  let githubConfigOverrides: { token?: string; owner?: string; repo?: string };

  if (input.source === 'local') {
    // Describes exactly the one path the user explicitly picked via the folder browser
    // — no scanning, no repository list to search (Part 1 of the v3 handoff).
    const repository = describeRepository(input.repositoryPath, basename(input.repositoryPath));
    const isFullAnalysis = repository.capabilityTier === 'full-analysis';
    captureOptions = captureOptionsFor(isFullAnalysis, input.targetUrl);

    const githubRemote = getRepositoryGithubRemote(input.repositoryPath);
    githubConfigOverrides = githubRemote
      ? { token: githubAccessToken, owner: githubRemote.owner, repo: githubRemote.repo }
      : { token: githubAccessToken };

    record = {
      runId,
      createdAt: new Date().toISOString(),
      source: 'local',
      repositoryPath: input.repositoryPath,
      repositoryName: repository.name,
      targetUrl: input.targetUrl,
      urlMode: input.urlMode,
      status: 'running',
      transitions: [],
      verifiedRepairs: [],
      designReviewStatus: 'not-started',
      designRecommendations: [],
    };
  } else {
    const isFullAnalysis = githubAccessToken
      ? (await detectGithubCapabilityTier(githubAccessToken, input.githubOwner, input.githubRepoName)) === 'full-analysis'
      : false;
    captureOptions = captureOptionsFor(isFullAnalysis, input.targetUrl);
    githubConfigOverrides = { token: githubAccessToken, owner: input.githubOwner, repo: input.githubRepoName };

    record = {
      runId,
      createdAt: new Date().toISOString(),
      source: 'github',
      githubOwner: input.githubOwner,
      githubRepoName: input.githubRepoName,
      repositoryName: `${input.githubOwner}/${input.githubRepoName}`,
      targetUrl: input.targetUrl,
      urlMode: 'deployed',
      status: 'running',
      transitions: [],
      verifiedRepairs: [],
      designReviewStatus: 'not-started',
      designRecommendations: [],
    };
  }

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
 * `githubAccessToken` — the caller's resolved OAuth session token, when connected —
 * authenticates as the real signed-in user; omitted, this falls back to a self-hosted
 * operator's GITHUB_TOKEN exactly as it always has.
 */
export async function createPullRequestForRun(runId: string, githubAccessToken?: string): Promise<RunRecord> {
  const record = loadRun(runId);
  if (!record || !record.summary) {
    throw new Error(`Run ${runId} has no completed analysis to create a GitHub artifact from.`);
  }

  const githubConfigOverrides =
    record.source === 'github'
      ? { token: githubAccessToken, owner: record.githubOwner, repo: record.githubRepoName }
      : (() => {
          const githubRemote = record.repositoryPath ? getRepositoryGithubRemote(record.repositoryPath) : undefined;
          return githubRemote
            ? { token: githubAccessToken, owner: githubRemote.owner, repo: githubRemote.repo }
            : { token: githubAccessToken };
        })();

  const { githubOutcome: _placeholder, ...summaryWithoutGithubOutcome } = record.summary;
  const githubOutcome = await generateGithubArtifact(record.verifiedRepairs, summaryWithoutGithubOutcome, githubConfigOverrides);

  const updated: RunRecord = { ...record, summary: { ...record.summary, githubOutcome } };
  saveRun(updated);
  return updated;
}
