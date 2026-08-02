// Creates a branch, one commit per VerifiedRepair, pushes it, and opens a PR — the only
// module in this engine that touches git or the filesystem. Every git operation runs
// inside an isolated worktree, never the developer's active working tree: branch
// creation, patch application, and commit all happen in a disposable checkout under
// core/.pr-worktrees/ (gitignored), always torn down afterward regardless of outcome.
// Local git handles branch/commit/push; Octokit is used strictly for the final "open
// PR" REST call — no GitHub Git Data API, per this milestone's stated rationale (proven
// local git tooling already exists in this codebase, from Milestone 9).
import type { Octokit } from '@octokit/rest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import type { PrResult, VerifiedRepair } from '../../../types/index.js';
import type { GithubConfig } from './githubClient.js';
import { singleRepairTitle } from '../titleGeneration.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
// Deliberately not the OS temp dir: Milestone 9 found that this environment's OS temp
// dir resolves through a Windows short-name path component that breaks tooling combined
// with this repository's layout. Placing worktrees inside the repo tree instead avoids
// the problem entirely, same fix, same reasoning as Verification's VERIFY_WORKTREES_ROOT
// — reapplied here rather than imported, since this module has no runtime dependency
// on Verification's engine and duplicating a few lines of git/OS plumbing is preferable
// to crossing an engine boundary for it.
const PR_WORKTREES_ROOT = join(REPO_ROOT, 'core', '.pr-worktrees');
const PATCH_FILE_NAME = '.renderright-pr.patch';
const TEARDOWN_RETRY_ATTEMPTS = 10;
const TEARDOWN_RETRY_DELAY_MS = 500;

function createIsolatedWorktree(branchName: string): string {
  if (!existsSync(PR_WORKTREES_ROOT)) {
    mkdirSync(PR_WORKTREES_ROOT, { recursive: true });
  }
  const worktreeDir = mkdtempSync(join(PR_WORKTREES_ROOT, 'wt-'));
  rmSync(worktreeDir, { recursive: true, force: true }); // git worktree add requires the target path not exist

  execFileSync('git', ['worktree', 'add', '-b', branchName, worktreeDir, 'HEAD'], { cwd: REPO_ROOT, stdio: 'pipe' });
  return worktreeDir;
}

/**
 * Guaranteed teardown, success or failure — the developer's active working tree is
 * never touched by any of the operations above, and this disposable worktree must never
 * outlive this function regardless of what happened inside it. Retries the removal pass
 * a few times with a short delay: confirmed empirically in Milestone 9 that `taskkill`-
 * adjacent Windows file-handle release can lag slightly behind a killed process's exit,
 * and the same lag has been observed for worktree removal generally under load.
 */
async function teardownWorktree(worktreeDir: string): Promise<void> {
  for (let attempt = 1; attempt <= TEARDOWN_RETRY_ATTEMPTS; attempt += 1) {
    try {
      execFileSync('git', ['worktree', 'remove', '--force', worktreeDir], { cwd: REPO_ROOT, stdio: 'pipe' });
    } catch {
      // Fall through to the unconditional cleanup below regardless.
    }
    try {
      rmSync(worktreeDir, { recursive: true, force: true });
    } catch {
      // Best effort — retried below if the directory still exists.
    }
    if (!existsSync(worktreeDir)) break;
    if (attempt < TEARDOWN_RETRY_ATTEMPTS) {
      await delay(TEARDOWN_RETRY_DELAY_MS);
    }
  }

  if (existsSync(worktreeDir)) {
    console.warn(
      `renderright: failed to remove PR worktree ${worktreeDir} after ${TEARDOWN_RETRY_ATTEMPTS} attempts; it may need manual cleanup.`,
    );
  }

  try {
    execFileSync('git', ['worktree', 'prune'], { cwd: REPO_ROOT, stdio: 'pipe' });
  } catch {
    // Best effort.
  }
}

/**
 * Applies and commits each VerifiedRepair's patch, in order, inside the given worktree —
 * one commit per repair, each message generated via titleGeneration's single-repair
 * template applied to that one repair. A patch that fails to reapply here is a genuine,
 * unexpected failure (it already applied cleanly during Verification) — thrown with full
 * context rather than swallowed, per this milestone's failure-visibility requirement;
 * the orchestrator's existing top-level error handling reports it.
 */
function commitEachRepair(worktreeDir: string, repairs: readonly VerifiedRepair[]): string[] {
  const commitShas: string[] = [];

  for (const repair of repairs) {
    const patchPath = join(worktreeDir, PATCH_FILE_NAME);
    writeFileSync(patchPath, repair.patch.diff, 'utf8');
    try {
      execFileSync('git', ['apply', '--index', PATCH_FILE_NAME], { cwd: worktreeDir, stdio: 'pipe' });
    } catch (error) {
      throw new Error(
        `Failed to re-apply the verified patch for "${repair.patch.targetFile}" (group ${repair.group.id}) ` +
          `while assembling the Pull Request — this patch applied cleanly during Verification, so this is an ` +
          `unexpected failure, not a routine one: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      rmSync(patchPath, { force: true });
    }

    execFileSync('git', ['commit', '-m', singleRepairTitle(repair)], { cwd: worktreeDir, stdio: 'pipe' });
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: worktreeDir, stdio: 'pipe' }).toString().trim();
    commitShas.push(sha);
  }

  return commitShas;
}

function defaultPushBranch(worktreeDir: string, branchName: string): void {
  execFileSync('git', ['push', 'origin', branchName], { cwd: worktreeDir, stdio: 'pipe' });
}

/**
 * Injectable seam for the one genuinely network-touching step in this module.
 * Production always uses the default (a real `git push`); tests inject a stub so
 * branch creation, patch application, and commit can be exercised for real against this
 * actual repository without ever reaching the network — per this milestone's testing
 * posture (no real network call anywhere in the required suite).
 */
export interface CreatePullRequestDependencies {
  pushBranch?: (worktreeDir: string, branchName: string) => void;
}

/**
 * Creates a branch in an isolated worktree, commits every VerifiedRepair's patch to it
 * (one commit each), pushes the branch, and opens a PR via Octokit with the given
 * already-rendered title/body. Returns the real PR's identity.
 */
export async function createPullRequest(
  octokit: Octokit,
  config: GithubConfig,
  title: string,
  body: string,
  repairs: readonly VerifiedRepair[],
  deps: CreatePullRequestDependencies = {},
): Promise<PrResult> {
  const pushBranch = deps.pushBranch ?? defaultPushBranch;
  const branchName = `renderright/fix-${Date.now()}`;
  const worktreeDir = createIsolatedWorktree(branchName);

  try {
    const commitShas = commitEachRepair(worktreeDir, repairs);

    pushBranch(worktreeDir, branchName);

    const { data } = await octokit.rest.pulls.create({
      owner: config.owner,
      repo: config.repo,
      title,
      body,
      head: branchName,
      base: config.baseBranch,
    });

    return { prUrl: data.html_url, branchName, commitShas };
  } finally {
    await teardownWorktree(worktreeDir);
  }
}
