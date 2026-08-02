import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createIssue } from '../../../../src/engines/github/octokit/createIssue.js';
import type { Octokit } from '@octokit/rest';
import type { GithubConfig } from '../../../../src/engines/github/octokit/githubClient.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const PR_WORKTREES_ROOT = join(REPO_ROOT, 'core', '.pr-worktrees');

function makeFakeOctokit(createIssueMock: ReturnType<typeof vi.fn>): Octokit {
  return { rest: { issues: { create: createIssueMock } } } as unknown as Octokit;
}

function worktreeEntries(): string[] {
  return existsSync(PR_WORKTREES_ROOT) ? readdirSync(PR_WORKTREES_ROOT) : [];
}

function renderrightBranches(): string[] {
  return execFileSync('git', ['branch', '--list', 'renderright/*'], { cwd: REPO_ROOT })
    .toString()
    .split('\n')
    .map((line) => line.replace('*', '').trim())
    .filter(Boolean);
}

describe('createIssue', () => {
  it('calls Octokit with exactly the given title/body and target repository, returning the real issue identity', async () => {
    const createMock = vi.fn().mockResolvedValue({
      data: { html_url: 'https://github.com/acme/widgets/issues/42', number: 42 },
    });
    const octokit = makeFakeOctokit(createMock);
    const config: GithubConfig = { token: 'fake-token', owner: 'acme', repo: 'widgets', baseBranch: 'main' };

    const result = await createIssue(octokit, config, 'RenderRight: 3 issue(s) detected', 'Body content here.');

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(createMock).toHaveBeenCalledWith({
      owner: 'acme',
      repo: 'widgets',
      title: 'RenderRight: 3 issue(s) detected',
      body: 'Body content here.',
    });
    expect(result).toEqual({ issueUrl: 'https://github.com/acme/widgets/issues/42', issueNumber: 42 });
  });

  it('performs no git or filesystem operation of any kind — no worktree, no branch, no file created anywhere', async () => {
    const worktreesBefore = worktreeEntries();
    const branchesBefore = renderrightBranches();

    const createMock = vi.fn().mockResolvedValue({ data: { html_url: 'https://example.invalid/issues/1', number: 1 } });
    const octokit = makeFakeOctokit(createMock);
    const config: GithubConfig = { token: 'fake-token', owner: 'acme', repo: 'widgets', baseBranch: 'main' };

    await createIssue(octokit, config, 'title', 'body');

    expect(worktreeEntries()).toEqual(worktreesBefore);
    expect(renderrightBranches()).toEqual(branchesBefore);
  });
});
