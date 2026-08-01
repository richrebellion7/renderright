// Shared server-lifecycle mechanics used by both provisionEnvironment.ts (the patched
// attempt) and baselineComparison.ts (the clean-baseline attempt) — extracted here
// rather than one importing from the other, since provisionEnvironment calls
// baselineComparison to classify a failure, which would make the reverse import
// circular. Every filesystem/process/browser operation in the Verification engine
// lives in this file or its two callers — nothing in evaluation/ touches any of it.
import { chromium, type Browser } from 'playwright';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { BuildStartFailure } from '../types.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
// Deliberately NOT the OS temp dir: confirmed empirically that on this environment,
// the OS temp dir resolves through a Windows short-name path component (a `~1`-style
// 8.3 alias, present because the account's display name contains an apostrophe) that
// breaks Vite/esbuild's module resolution when combined with a junction-linked
// node_modules — real files (e.g. main.tsx) get reported as "does not exist" even
// though they demonstrably do. Placing worktrees inside the repo tree instead (where
// every other tool in this project already runs successfully) avoids the problem
// entirely. Gitignored; always torn down after use regardless.
const VERIFY_WORKTREES_ROOT = join(REPO_ROOT, 'core', '.verify-worktrees');
const READY_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 500;
const PATCH_FILE_NAME = '.renderright-verify.patch';

/**
 * Creates a git worktree from the live repository's current HEAD — never a hardcoded
 * historical milestone tag, those exist only for this project's own milestone
 * tracking, not as a runtime reference point. Links (not copies, not a fresh install)
 * node_modules from the main repo so the worktree can run `npm run dev` immediately —
 * fast and deterministic, since the patch never touches package.json/dependencies.
 * When `patchDiff` is provided, applies it via `git apply`; a patch that fails to
 * apply is treated as a content problem (the patch itself is malformed relative to
 * HEAD), not a transient one — baseline comparison will trivially confirm this, since
 * a clean checkout has nothing to apply and always succeeds at this step.
 */
export function createWorktreeWithDependencies(patchDiff: string | undefined): string {
  if (!existsSync(VERIFY_WORKTREES_ROOT)) {
    mkdirSync(VERIFY_WORKTREES_ROOT, { recursive: true });
  }
  const worktreeDir = mkdtempSync(join(VERIFY_WORKTREES_ROOT, 'wt-'));
  rmSync(worktreeDir, { recursive: true, force: true }); // git worktree add requires the target path not exist

  execFileSync('git', ['worktree', 'add', '--detach', worktreeDir, 'HEAD'], { cwd: REPO_ROOT, stdio: 'pipe' });

  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  symlinkSync(join(REPO_ROOT, 'node_modules'), join(worktreeDir, 'node_modules'), linkType);
  symlinkSync(join(REPO_ROOT, 'playground', 'node_modules'), join(worktreeDir, 'playground', 'node_modules'), linkType);

  if (patchDiff !== undefined) {
    const patchPath = join(worktreeDir, PATCH_FILE_NAME);
    writeFileSync(patchPath, patchDiff, 'utf8');
    try {
      execFileSync('git', ['apply', PATCH_FILE_NAME], { cwd: worktreeDir, stdio: 'pipe' });
    } catch (error) {
      throw new BuildStartFailure(
        `git apply failed: the patch does not apply cleanly to the current HEAD (${
          error instanceof Error ? error.message : String(error)
        }).`,
      );
    }
  }

  return worktreeDir;
}

/** Starts the Playground's dev server inside a worktree, on a fixed, dedicated port. */
export function startServer(worktreeDir: string, port: number): ChildProcess {
  return spawn('npm', ['run', 'dev', '--workspace=playground', '--', '--port', String(port), '--strictPort'], {
    cwd: worktreeDir,
    stdio: 'pipe',
    shell: true,
  });
}

/**
 * Waits for a provisioned server to genuinely render, not just accept HTTP connections
 * — confirmed empirically that Vite's dev server serves raw source lazily, so a broken
 * component only surfaces as a runtime `pageerror` on real navigation, never as a
 * failed HTTP fetch of the page shell. Throws BuildStartFailure (never a plain Error)
 * on any failure here, since none of these represent a transient infrastructure
 * condition — an early process exit, a readiness timeout, a navigation error, a
 * JavaScript pageerror, or an empty rendered root are all genuine build/start failures
 * requiring baseline classification, not a blind retry.
 */
export async function waitForAppReady(baseUrl: string, serverProcess: ChildProcess): Promise<void> {
  let exited = false;
  let exitDetail = '';
  serverProcess.once('exit', (code, signal) => {
    exited = true;
    exitDetail = `process exited (code=${code}, signal=${signal}) before becoming ready`;
  });
  let stderrBuf = '';
  serverProcess.stderr?.on('data', (chunk: Buffer) => {
    stderrBuf += chunk.toString();
  });

  const deadline = Date.now() + READY_TIMEOUT_MS;
  let httpReachable = false;
  while (Date.now() < deadline) {
    if (exited) {
      throw new BuildStartFailure(`${exitDetail}. stderr: ${stderrBuf.slice(-1000)}`);
    }
    try {
      await fetch(baseUrl, { signal: AbortSignal.timeout(2000) });
      httpReachable = true;
      break;
    } catch {
      await delay(POLL_INTERVAL_MS);
    }
  }
  if (!httpReachable) {
    throw new BuildStartFailure(`Server never became reachable at ${baseUrl} within ${READY_TIMEOUT_MS / 1000}s.`);
  }

  await smokeCheckRenders(baseUrl);
}

const SMOKE_CHECK_ATTEMPTS = 3;
const SMOKE_CHECK_RETRY_DELAY_MS = 1500;

/** One navigation attempt: returns a failure detail string, or undefined if the page genuinely rendered. */
async function attemptSmokeCheck(baseUrl: string): Promise<string | undefined> {
  const browser: Browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    try {
      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle', timeout: 15_000 });
    } catch (error) {
      return `Navigation to ${baseUrl}/ failed: ${error instanceof Error ? error.message : String(error)}.`;
    }

    await delay(500); // let any async pageerror settle before checking

    if (pageErrors.length > 0) {
      return `Page rendered with JavaScript error(s): ${pageErrors.join('; ')}`;
    }

    const bodyText = await page.evaluate(() => document.body.innerText);
    if (bodyText.trim().length === 0) {
      return `Page loaded but rendered no visible content at ${baseUrl}/ (app failed to mount).`;
    }

    return undefined;
  } finally {
    await browser.close();
  }
}

/**
 * Real browser navigation + pageerror/empty-root check — the actual "does it render"
 * proof. Retries a small, fixed number of times internally as cheap insurance against
 * a genuinely transient hiccup (a slow first request against a cold dev-server
 * process); only a failure that persists across every attempt is reported as a real
 * BuildStartFailure. (The dominant real-world cause of a false positive here turned
 * out to be structural, not timing — see VERIFY_WORKTREES_ROOT's comment — and this
 * retry alone would not have masked that; it's kept as ordinary defensive margin.)
 */
async function smokeCheckRenders(baseUrl: string): Promise<void> {
  let lastFailureDetail = 'unknown smoke-check failure';

  for (let attempt = 1; attempt <= SMOKE_CHECK_ATTEMPTS; attempt += 1) {
    const failureDetail = await attemptSmokeCheck(baseUrl);
    if (!failureDetail) return;

    lastFailureDetail = failureDetail;
    if (attempt < SMOKE_CHECK_ATTEMPTS) {
      await delay(SMOKE_CHECK_RETRY_DELAY_MS);
    }
  }

  throw new BuildStartFailure(lastFailureDetail);
}

/** Kills the spawned npm process and the vite process it started (npm alone leaves vite orphaned). */
function killProcessTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      // Already exited — nothing to do.
    }
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGKILL');
    }
  }
}

const TEARDOWN_RETRY_ATTEMPTS = 10;
const TEARDOWN_RETRY_DELAY_MS = 500;

/**
 * Guaranteed teardown — always invoked (success or failure path, via caller try/finally
 * or explicit calls in both provisionEnvironment.ts and baselineComparison.ts) so no
 * worktree or server process is ever left dangling across groups. `git worktree
 * remove` only cleans up git-tracked content — it doesn't know about the node_modules
 * junction links this module adds after `git worktree add`, which are left behind as
 * an orphaned (mostly-empty) directory otherwise — so this always finishes with an
 * unconditional filesystem removal pass regardless of whether git's own removal
 * succeeded.
 *
 * Retries that removal pass a few times with a short delay: confirmed empirically that
 * `taskkill` can return before Windows has actually released the killed process's file
 * handles on the worktree directory, so an immediate removal attempt can silently fail
 * even though the process really is gone a moment later.
 */
export async function teardown(worktreeDir: string | undefined, serverProcess: ChildProcess | undefined): Promise<void> {
  if (serverProcess) {
    killProcessTree(serverProcess);
  }
  if (!worktreeDir) return;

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
    // Exhausted every retry — surface this rather than swallowing it silently. Not
    // fatal (mkdtempSync always gives the next attempt its own fresh directory), but a
    // worktree this stubborn is worth knowing about rather than accumulating unnoticed.
    console.warn(
      `renderright: failed to remove verification worktree ${worktreeDir} after ${TEARDOWN_RETRY_ATTEMPTS} attempts; it may need manual cleanup.`,
    );
  }

  try {
    execFileSync('git', ['worktree', 'prune'], { cwd: REPO_ROOT, stdio: 'pipe' });
  } catch {
    // Best effort.
  }
}
