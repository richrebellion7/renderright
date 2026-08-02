import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPullRequest } from '../../../../src/engines/github/octokit/createPullRequest.js';
import { captureBaseline } from '../../../../src/engines/screenshot/index.js';
import { detectIssues } from '../../../../src/engines/detection/index.js';
import { locateAll } from '../../../../src/engines/codeIntelligence/index.js';
import { planRepairs } from '../../../../src/engines/detection/planner.js';
import { proposePatch } from '../../../../src/engines/repair/index.js';
import { singleRepairTitle } from '../../../../src/engines/github/titleGeneration.js';
import type { Octokit } from '@octokit/rest';
import type { GithubConfig } from '../../../../src/engines/github/octokit/githubClient.js';
import type { IssueGroup, ProposedPatch, VerifiedRepair } from '../../../../src/types/index.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const PR_WORKTREES_ROOT = join(REPO_ROOT, 'core', '.pr-worktrees');

/** Real groups + real, currently-applicable patches from the actual pipeline against the live Playground. */
async function getRealGroupsAndPatches(count: number): Promise<Array<{ group: IssueGroup; patch: ProposedPatch }>> {
  const captures = await captureBaseline();
  const issues = await detectIssues(captures);
  const locationResults = await locateAll(issues, captures);
  const resolved = locationResults.filter((result) => result.status === 'resolved');
  const plan = await planRepairs(issues, resolved);
  const pairs: Array<{ group: IssueGroup; patch: ProposedPatch }> = [];
  for (const group of plan.groups.slice(0, count)) {
    pairs.push({ group, patch: await proposePatch(group) });
  }
  return pairs;
}

/** review/verification are synthetic-but-structurally-valid stand-ins: createPullRequest never reads their content, only patch.diff/targetFile and group.id/codeLocation. */
function toVerifiedRepair(group: IssueGroup, patch: ProposedPatch): VerifiedRepair {
  return {
    group,
    patch,
    review: { approved: true, concerns: [], findings: [] },
    verification: {
      passed: true,
      perObservationResults: [{ route: '/', viewport: 'desktop', detectorType: 'text-overflow', issuePresent: false }],
      regressionCheckResults: [],
      beforeScreenshot: 'before.png',
      afterScreenshot: 'after.png',
      explanation: 'ok',
    },
  };
}

function makeFakeOctokit(createMock: ReturnType<typeof vi.fn>): Octokit {
  return { rest: { pulls: { create: createMock } } } as unknown as Octokit;
}

function deleteBranch(branchName: string): void {
  try {
    execFileSync('git', ['branch', '-D', branchName], { cwd: REPO_ROOT, stdio: 'pipe' });
  } catch {
    // Best effort — nothing more to do if it's already gone.
  }
}

describe('createPullRequest — real local git, mocked Octokit', () => {
  it(
    'creates one real local commit per VerifiedRepair with the exact single-repair-title commit message, ' +
      'pushes only via the injected pusher (never the real remote), and opens a PR with the exact rendered title/body',
    async () => {
      const pairs = await getRealGroupsAndPatches(2);
      const repairs = pairs.map(({ group, patch }) => toVerifiedRepair(group, patch));

      const createMock = vi.fn().mockResolvedValue({ data: { html_url: 'https://github.com/acme/widgets/pull/7' } });
      const octokit = makeFakeOctokit(createMock);
      const config: GithubConfig = { token: 'fake-token', owner: 'acme', repo: 'widgets', baseBranch: 'main' };
      const pushBranch = vi.fn(); // real network push never happens — this replaces it entirely

      let result;
      try {
        result = await createPullRequest(octokit, config, 'My PR title', 'My PR body', repairs, { pushBranch });

        // The push step never touched the network — it was replaced entirely.
        expect(pushBranch).toHaveBeenCalledTimes(1);
        expect(pushBranch).toHaveBeenCalledWith(expect.any(String), result.branchName);

        // Octokit received exactly the rendered title/body and the real branch/base.
        expect(createMock).toHaveBeenCalledTimes(1);
        expect(createMock).toHaveBeenCalledWith({
          owner: 'acme',
          repo: 'widgets',
          title: 'My PR title',
          body: 'My PR body',
          head: result.branchName,
          base: 'main',
        });
        expect(result.prUrl).toBe('https://github.com/acme/widgets/pull/7');

        // Real local git, verified directly — not merely "some commit was made": exactly
        // one commit per VerifiedRepair, in order, each with the exact single-repair
        // title as its message, and matching the returned commitShas.
        expect(result.commitShas).toHaveLength(repairs.length);
        expect(new Set(result.commitShas).size).toBe(repairs.length);

        const log = execFileSync('git', ['log', result.branchName, '-n', String(repairs.length), '--format=%H%x1f%s'], {
          cwd: REPO_ROOT,
        })
          .toString()
          .trim()
          .split('\n')
          .map((line) => {
            const [sha, subject] = line.split('\x1f');
            return { sha, subject };
          });

        // git log lists newest-first; commitShas was accumulated oldest-first.
        const chronological = [...log].reverse();
        expect(chronological.map((entry) => entry.sha)).toEqual(result.commitShas);
        expect(chronological.map((entry) => entry.subject)).toEqual(repairs.map((repair) => singleRepairTitle(repair)));
      } finally {
        if (result) {
          deleteBranch(result.branchName);
        }
      }
    },
    60_000,
  );

  it(
    'tears down the isolated worktree even when Octokit rejects, and never touches the network',
    async () => {
      const pairs = await getRealGroupsAndPatches(1);
      const repairs = pairs.map(({ group, patch }) => toVerifiedRepair(group, patch));

      const createMock = vi.fn().mockRejectedValue(new Error('simulated API failure'));
      const octokit = makeFakeOctokit(createMock);
      const config: GithubConfig = { token: 'fake-token', owner: 'acme', repo: 'widgets', baseBranch: 'main' };
      const pushBranch = vi.fn();

      const before = new Set(existsWorktreeEntries());

      await expect(createPullRequest(octokit, config, 'title', 'body', repairs, { pushBranch })).rejects.toThrow(
        'simulated API failure',
      );

      const after = existsWorktreeEntries();
      const leftover = after.filter((entry) => !before.has(entry));
      // Clean up any leftover before asserting, so a failing assertion doesn't leak state.
      for (const entry of leftover) {
        try {
          execFileSync('git', ['worktree', 'remove', '--force', join(PR_WORKTREES_ROOT, entry)], {
            cwd: REPO_ROOT,
            stdio: 'pipe',
          });
        } catch {
          // best effort
        }
      }
      expect(leftover).toEqual([]);

      // The branch itself (a git ref, distinct from the worktree directory) is still
      // created before the Octokit call — clean it up so repeated test runs don't
      // accumulate branches in this real repository.
      const branches = execFileSync('git', ['branch', '--list', 'renderright/fix-*'], { cwd: REPO_ROOT })
        .toString()
        .split('\n')
        .map((line) => line.replace('*', '').trim())
        .filter(Boolean);
      for (const branchName of branches) {
        deleteBranch(branchName);
      }
    },
    60_000,
  );
});

function existsWorktreeEntries(): string[] {
  try {
    return readdirSync(PR_WORKTREES_ROOT);
  } catch {
    return [];
  }
}
