// Opens a GitHub Issue for the zero-verified-but-issues-detected case. No git, no
// filesystem operation of any kind — an Issue never represents a proposed code change,
// only a report.
import type { Octokit } from '@octokit/rest';
import type { IssueResult } from '../../../types/index.js';
import type { GithubConfig } from './githubClient.js';

export async function createIssue(octokit: Octokit, config: GithubConfig, title: string, body: string): Promise<IssueResult> {
  const { data } = await octokit.rest.issues.create({
    owner: config.owner,
    repo: config.repo,
    title,
    body,
  });

  return { issueUrl: data.html_url, issueNumber: data.number };
}
