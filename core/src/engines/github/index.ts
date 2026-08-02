// Real GitHub engine (Milestone 10): deterministic rendering and publication only — no
// AI, no reasoning, no new evidence. Reads VerifiedRepair[] and RunSummary (already
// produced by every prior engine + the orchestrator) and produces exactly one
// GitHubOutcome: a Pull Request (at least one verified repair), a GitHub Issue (zero
// verified repairs but real issues were detected), or no artifact at all (nothing was
// detected). No per-issue-type branching anywhere in this file or module.
import type { GitHubOutcome, RunSummary, VerifiedRepair } from '../../types/index.js';
import { MissingGitHubConfigError } from './types.js';
import { createGithubClient, loadGithubConfig, type GithubConfigOverrides } from './octokit/githubClient.js';
import { createPullRequest } from './octokit/createPullRequest.js';
import { createIssue } from './octokit/createIssue.js';
import { buildPrContent } from './contentAssembly/buildPrContent.js';
import { buildIssueContent } from './contentAssembly/buildIssueContent.js';
import { renderToMarkdown } from './rendering/renderToMarkdown.js';

/**
 * Routes a completed run to exactly one GitHubOutcome:
 *
 * 1. Zero issues were detected at all -> { kind: 'no-artifact' } immediately, no content
 *    assembly, no Octokit call whatsoever.
 * 2. Otherwise, GitHub configuration (auth + target repository) is loaded. Missing
 *    configuration is a routine runtime condition, not an implementation failure — it
 *    produces { kind: 'no-artifact', reason } rather than crashing the pipeline.
 * 3. One or more repairs were verified -> a Pull Request.
 * 4. Otherwise (issues were detected, but none were verified) -> a GitHub Issue.
 *
 * Precision note on the settled "at least one attempted repair" condition: this reads
 * runSummary.totalIssuesDetected > 0 (any real defect was found at all), not
 * runSummary.totalGroups > 0 — the latter would incorrectly exclude the case where
 * every detected issue failed at source-location resolution before a group ever formed.
 * Surfacing anything real that was found, however far it got, is the correct reading of
 * the settled decision's intent.
 *
 * v1 productization: configOverrides lets the web layer supply the owner/repo derived
 * from a selected local repository's own git remote (Section 8) instead of the fixed
 * environment variables — additive, defaults to reading purely from the environment
 * exactly as before when omitted (the CLI's own usage is unaffected).
 */
export async function generateGithubArtifact(
  verifiedRepairs: readonly VerifiedRepair[],
  runSummary: Omit<RunSummary, 'githubOutcome'>,
  configOverrides: GithubConfigOverrides = {},
): Promise<GitHubOutcome> {
  if (runSummary.totalIssuesDetected === 0) {
    return { kind: 'no-artifact', reason: 'No issues were detected in this run — nothing to report.' };
  }

  let config;
  try {
    config = loadGithubConfig(process.env, configOverrides);
  } catch (error) {
    if (error instanceof MissingGitHubConfigError) {
      return { kind: 'no-artifact', reason: error.message };
    }
    throw error;
  }
  const octokit = createGithubClient(config);

  if (verifiedRepairs.length > 0) {
    const content = buildPrContent(verifiedRepairs, runSummary);
    const body = renderToMarkdown(content.nodes);
    const prResult = await createPullRequest(octokit, config, content.title, body, verifiedRepairs);
    return { kind: 'pull-request', ...prResult };
  }

  const content = buildIssueContent(runSummary);
  const body = renderToMarkdown(content.nodes);
  const issueResult = await createIssue(octokit, config, content.title, body);
  return { kind: 'issue', ...issueResult };
}
